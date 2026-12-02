'use strict';
/*
 * Траєкторії, точки запуску та позиції повітряних цілей.
 *
 * Дані беруться з поля `trajectories` API (/api/alerts). Для кожної траєкторії:
 *   launch  — точка запуску (launch_point або точка з role="launch");
 *   current — остання повідомлена позиція (current_point / role="current"|"waypoint"|"area");
 *   target  — куди летить ціль (target_point / role="target"|"projected").
 *
 * Малюється:
 *   launch → current   суцільна лінія  (пройдений шлях);
 *   current → target   пунктир + стрілка (курс / вектор руху);
 *   піктограма цілі    в останній відомій позиції зі стрілкою напрямку;
 *   точки запуску      окремий маркер, однакові місця об'єднуються.
 */
const TRAJ_FALLBACK_LABEL = 'Повітряний простір України';
const TRAJ_TTL_MS = 50 * 60 * 1000;   // бекенд сам прибирає цілі за типом (Shahed — 45 хв); тут лише захист від застарілих даних
const TRAJ_SAME_PLACE_DEG = 0.02;

/*
 * Зони можливого ураження (км). Оцінка для цивільних, НЕ прогноз точки влучання:
 *   core — ймовірна зона ураження навколо оголошеної цілі (додається до радіуса забудови пункту);
 *   dev  — радіус можливого відхилення: маневр на підльоті, похибка наведення, уламки після перехоплення.
 */
const IMPACT_ZONES = {
  ballistic: { core: 3, dev: 10 },
  cruise: { core: 3, dev: 12 },
  missile: { core: 3, dev: 12 },
  kab: { core: 2, dev: 8 },
  banderol: { core: 2, dev: 8 },
  jet_uav: { core: 2, dev: 7 },
  drone: { core: 1.5, dev: 5 },
  molniya: { core: 1, dev: 4 },
  lancet: { core: 0.5, dev: 2 },
};

/** {coreKm, outerKm} для цілі або null, якщо зону малювати не варто. */
function impactZone(item) {
  const z = IMPACT_ZONES[item.type];
  const t = item.target;
  if (!z || !t || t.role !== 'target' || t.scope === 'region') return null;
  const area = Number.isFinite(t.area_km) ? Math.min(Math.max(t.area_km, 0), 12) : 0;
  const coreKm = Math.max(z.core, area * 0.6 + z.core * 0.6);
  return { coreKm, outerKm: coreKm + z.dev };
}

function trajPoint(p, role) {
  if (!p || typeof p !== 'object') return null;
  const lat = Number(p.lat), lon = Number(p.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const label = String(p.label ?? '').trim() || '—';
  const out = { lat, lon, label, role: role || p.role || 'waypoint' };
  if (p.scope === 'region') out.scope = 'region';
  const area = Number(p.area_km);
  if (Number.isFinite(area) && area > 0) out.area_km = Math.min(area, 30);
  return out;
}

function trajSamePlace(a, b) {
  return Boolean(a && b) && Math.abs(a.lat - b.lat) < TRAJ_SAME_PLACE_DEG && Math.abs(a.lon - b.lon) < TRAJ_SAME_PLACE_DEG;
}

/** Приводить сирий об'єкт API до {launch, current, target, ...}. Повертає null, якщо малювати нічого. */
function normalizeTrajectory(raw, validType = t => t || 'general') {
  if (!raw || typeof raw !== 'object') return null;
  const pts = (Array.isArray(raw.points) ? raw.points : []).map(p => trajPoint(p)).filter(Boolean);
  const byRole = (...roles) => pts.find(p => roles.includes(p.role)) || null;

  const launch = trajPoint(raw.launch_point, 'launch') || byRole('launch');
  let current = trajPoint(raw.current_point, 'current') || byRole('current', 'waypoint', 'area');
  let target = trajPoint(raw.target_point, 'target') || byRole('target', 'projected');

  // Заглушка бекенду «центр України» — не реальна позиція.
  if (current && current.label === TRAJ_FALLBACK_LABEL) current = null;
  if (current && launch && trajSamePlace(current, launch)) current = null;
  if (target && trajSamePlace(target, current || launch)) target = null;
  if (!launch && !current && !target) return null;

  const type = validType(raw.threat_type);
  const types = [...new Set((Array.isArray(raw.threat_types) ? raw.threat_types : [type]).map(validType))];
  const at = Number(raw.at_ms);
  return {
    id: String(raw.id ?? raw.key ?? `${type}:${(target || current || launch).label}`),
    type,
    types: types.length ? types : [type],
    launch, current, target,
    at_ms: Number.isFinite(at) ? at : NaN,
    started_ms: Number.isFinite(Number(raw.started_ms)) && Number(raw.started_ms) > 0 ? Math.min(Number(raw.started_ms), Number.isFinite(at) ? at : Infinity) : (Number.isFinite(at) ? at : NaN),
    course_text: typeof raw.course_text === 'string' ? raw.course_text : '',
    count: Number.isFinite(raw.count) && raw.count > 1 ? Math.min(raw.count, 99) : null,
    speed_kmh: Number.isFinite(Number(raw.speed_kmh)) && Number(raw.speed_kmh) > 0 ? Math.round(Number(raw.speed_kmh)) : null,
    speed_measured: raw.speed_measured === true,
    sources: Array.isArray(raw.sources) ? raw.sources.filter(x => typeof x === 'string').slice(0, 6) : [],
    direction: typeof raw.direction === 'string' ? raw.direction : '',
    snippet: typeof raw.snippet === 'string' ? raw.snippet : ''
  };
}

function trajMatchesFilter(item, filter) {
  if (!filter || filter === 'all') return true;
  if (typeof threatFilterMatch === 'function') return threatFilterMatch([item.type, ...item.types], filter);
  return item.type === filter || item.types.includes(filter);
}

/** Об'єднує однакові точки запуску з різних траєкторій. */
function groupLaunchSites(items) {
  const sites = new Map();
  for (const it of items) {
    if (!it.launch) continue;
    const key = it.launch.lat.toFixed(2) + ',' + it.launch.lon.toFixed(2);
    const s = sites.get(key) || { point: it.launch, types: new Set(), count: 0, last_at: NaN };
    s.types.add(it.type);
    s.count++;
    if (!(s.last_at >= it.at_ms)) s.last_at = it.at_ms;
    sites.set(key, s);
  }
  return [...sites.values()];
}

/** «14:32» за київським часом. */
function trajClock(ms) {
  if (!Number.isFinite(ms)) return '--:--';
  try { return new Date(ms).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' }); }
  catch { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
}

/** Скільки існує загроза: «0:45», «12:07», «1:05:30». */
function trajDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(sec).padStart(2, '0');
}

/** Відстань по прямій (км). */
function trajKm(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** «≈185 км/год», «до цілі ~7 хв» для цілі з відомою швидкістю. */
function trajSpeedInfo(it) {
  if (!it.speed_kmh) return null;
  const from = it.current, to = it.target && it.target.role === 'target' ? it.target : null;
  let eta = null;
  if (from && to) {
    const km = trajKm(from, to);
    if (km > 1) eta = Math.max(1, Math.round(km / it.speed_kmh * 60));
  }
  return { kmh: it.speed_kmh, measured: it.speed_measured, eta };
}

function trajAgeText(at, now) {
  if (!Number.isFinite(at)) return 'час невідомий';
  const min = Math.max(0, Math.round((now - at) / 60000));
  return min < 1 ? 'щойно' : `${min} хв тому`;
}

/** Прозорість від віку повідомлення: свіже — 1, на межі TTL — 0.35. */
function trajAgeOpacity(at, now) {
  if (!Number.isFinite(at)) return 0.6;
  const k = Math.min(1, Math.max(0, (now - at) / TRAJ_TTL_MS));
  return 1 - 0.65 * k;
}

class TrajectoryLayer {
  constructor(map, types, { validType, icon } = {}) {
    this.map = map;
    this.types = types;
    this.validType = validType || (t => (types[t] ? t : 'general'));
    this.icon = icon;
    this.signature = '';
    this.stats = { targets: 0, launches: 0 };

    map.createPane('trajectoryLines');
    map.getPane('trajectoryLines').style.zIndex = 430;      // над контурами районів (420)
    map.createPane('impactZones');
    map.getPane('impactZones').style.zIndex = 425;       // під лініями траєкторій
    map.getPane('impactZones').style.pointerEvents = 'none';
    this.zoneRenderer = L.svg({ pane: 'impactZones', padding: 0.3 });
    this.showZones = true;
    map.createPane('trajectoryMarkers');
    map.getPane('trajectoryMarkers').style.zIndex = 640;    // над бейджами статусів (600), під власною позицією (650)
    this.renderer = L.svg({ pane: 'trajectoryLines', padding: 0.3 });
    this.group = L.layerGroup().addTo(map);
    this.movers = [];
    this.timers = [];
    this.raf = null;
    setInterval(() => this.tickTimers(), 1000);
    this.lastFrame = 0;
    document.addEventListener('visibilitychange', () => this.syncLoop());
    window.matchMedia?.('(prefers-reduced-motion: reduce)')?.addEventListener?.('change', () => this.syncLoop());
    // кнопка «Пульсація» вмикає/вимикає і рух піктограм
    new MutationObserver(() => this.syncLoop()).observe(map.getContainer(), { attributes: true, attributeFilter: ['class'] });
    // на дрібному масштабі — компактні значки без підписів
    const compact = () => map.getContainer().classList.toggle('traj-compact', map.getZoom() < 7);
    map.on('zoomend', compact);
    compact();
  }

  style(type) {
    const v = this.types[type] || this.types.general;
    return { ...v, color: v.mapColor || v.color };
  }

  /** Кут на екрані (у градусах, 0 = праворуч, за годинниковою), не залежить від масштабу. */
  screenAngle(a, b) {
    const p1 = this.map.project([a.lat, a.lon], 0), p2 = this.map.project([b.lat, b.lon], 0);
    return Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI;
  }

  tooltip(lines) {
    const box = document.createElement('div');
    box.className = 'traj-tip';
    lines.filter(Boolean).forEach((text, i) => {
      const row = document.createElement(i === 0 ? 'strong' : 'div');
      row.textContent = text;
      box.append(row);
    });
    return box;
  }

  arrowHead(at, angle, color, opacity) {
    const html = `<span class="traj-arrow" style="transform:rotate(${angle.toFixed(1)}deg);color:${color};opacity:${opacity.toFixed(2)}">`
      + '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3 14 8 2 13 5 8Z" fill="currentColor"/></svg></span>';
    return L.marker([at.lat, at.lon], {
      pane: 'trajectoryMarkers', interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'traj-arrow-wrap', html, iconSize: [16, 16], iconAnchor: [8, 8] })
    });
  }

  launchMarker(site, now) {
    const color = site.types.size === 1 ? this.style([...site.types][0]).color : this.style('mixed').color;
    const html = `<span class="launch-site" style="--launch-color:${color}"><span class="launch-site-core"></span></span>`;
    const m = L.marker([site.point.lat, site.point.lon], {
      pane: 'trajectoryMarkers', zIndexOffset: 100, keyboard: false,
      icon: L.divIcon({ className: 'launch-site-wrap', html, iconSize: [26, 26], iconAnchor: [13, 13] })
    });
    const kinds = [...site.types].map(t => this.style(t).label).join(', ');
    m.bindTooltip(this.tooltip([
      'Точка запуску: ' + site.point.label,
      kinds,
      (site.count > 1 ? `Цілей з цього району: ${site.count} · ` : '') + 'останнє: ' + trajAgeText(site.last_at, now)
    ]), { direction: 'top', offset: [0, -12] });
    return m;
  }

  targetMarker(it, pos, heading, offset, opacity, now) {
    const v = this.style(it.type);
    const wrap = document.createElement('span');
    wrap.className = 'target-badge anim-' + it.type + (pos.role === 'target' ? ' is-course-only' : '')
      + (Number.isFinite(it.at_ms) && now - it.at_ms < 5 * 60000 ? ' is-fresh' : '');
    wrap.style.setProperty('--marker-color', v.color);
    wrap.style.opacity = opacity.toFixed(2);
    if (Number.isFinite(heading)) {
      const dir = document.createElement('span');
      dir.className = 'target-heading';
      dir.style.transform = `rotate(${heading.toFixed(1)}deg)`;
      wrap.append(dir);
    }
    if (this.icon) {
      const glyph = this.icon(v.icon, v.label);
      // силует носом угору → повертаємо за курсом (кут екрана 0° = схід, тому +90°)
      if (Number.isFinite(heading) && typeof DIRECTIONAL_GLYPHS !== 'undefined' && DIRECTIONAL_GLYPHS.has(v.icon)) {
        glyph.style.transform = `rotate(${(heading + 90).toFixed(1)}deg)`;
      }
      wrap.append(glyph);
    }
    const tag = document.createElement('span');
    tag.className = 'target-tag';
    tag.textContent = v.short || '';
    wrap.append(tag);
    // час виявлення + лічильник тривалості (оновлюється щосекунди без перемальовування шару)
    const clock = document.createElement('span');
    clock.className = 'target-time';
    const found = document.createElement('span');
    found.className = 'target-found';
    found.textContent = trajClock(it.started_ms);
    const timer = document.createElement('span');
    timer.className = 'target-timer';
    timer.textContent = trajDuration(now - it.started_ms);
    clock.append(found, timer);
    const sp = trajSpeedInfo(it);
    if (sp) {
      const speed = document.createElement('span');
      speed.className = 'target-speed' + (sp.measured ? ' is-measured' : '');
      speed.textContent = (sp.measured ? '' : '≈') + sp.kmh + ' км/г' + (sp.eta ? ' · ' + sp.eta + ' хв' : '');
      clock.append(speed);
    }
    wrap.append(clock);
    this.timers.push({ el: timer, start: it.started_ms });
    if (it.count) {
      const cnt = document.createElement('span');
      cnt.className = 'target-count';
      cnt.textContent = '×' + it.count;
      wrap.append(cnt);
    }

    const m = L.marker([pos.lat, pos.lon], {
      pane: 'trajectoryMarkers', zIndexOffset: 200, keyboard: false,
      icon: L.divIcon({ className: 'target-badge-wrap', html: wrap, iconSize: [34, 34], iconAnchor: [17 - offset[0], 17 - offset[1]] })
    });
    const where = pos.role === 'target'
      ? `Курс на ${pos.label} (поточна позиція не вказана)`
      : pos.role === 'launch' ? `Запуск: ${pos.label}` : `Позиція: ${pos.label}`;
    const course = it.target && pos !== it.target
      ? (it.target.role === 'projected' ? 'Напрямок: ' + (it.direction || it.target.label) : 'Курс на ' + it.target.label)
      : '';
    m.bindTooltip(this.tooltip([
      it.types.map(t => this.style(t).label).join(' + ') + (it.count ? ` · ${it.count} шт.` : ''),
      where,
      course,
      it.launch && pos !== it.launch ? 'Звідки: ' + it.launch.label : '',
      (sp => sp ? `Швидкість ${sp.measured ? '' : '≈'}${sp.kmh} км/год (${sp.measured ? 'за зміною позиції в повідомленнях' : 'типова для цього типу'})`
        + (sp.eta ? ` · до цілі ≈ ${sp.eta} хв` : '') : '')(trajSpeedInfo(it)),
      (z => z ? `Зона можливого ураження ≈ ${z.coreKm.toFixed(1)} км, відхилення до ${z.outerKm.toFixed(0)} км (орієнтовно)` : '')(impactZone(it)),
      'Виявлено о ' + trajClock(it.started_ms) + ' · останнє оновлення: ' + trajAgeText(it.at_ms, now) + (it.sources.length ? ' · джерела: ' + it.sources.map(x => '@' + x).join(', ') : ''),
      it.snippet ? '«' + it.snippet + '»' : ''
    ]), { direction: 'top', offset: [offset[0], offset[1] - 20] });
    return m;
  }

  /** Кола ймовірного ураження й відхилення; однакові цілі одного типу об'єднуються в одну зону. */
  drawZones(items, now) {
    const groups = new Map();
    for (const it of items) {
      const z = impactZone(it);
      if (!z) continue;
      const key = it.type + '|' + it.target.lat.toFixed(2) + ',' + it.target.lon.toFixed(2);
      const g = groups.get(key) || { it, z, n: 0, fresh: -Infinity };
      g.n += it.count || 1;
      g.fresh = Math.max(g.fresh, it.at_ms);
      groups.set(key, g);
    }
    for (const { it, z, fresh } of groups.values()) {
      const v = this.style(it.type);
      const op = trajAgeOpacity(fresh, now);
      const c = [it.target.lat, it.target.lon];
      const base = { pane: 'impactZones', renderer: this.zoneRenderer, interactive: false, color: v.color, fillColor: v.color };
      L.circle(c, { ...base, radius: z.outerKm * 1000, weight: 1.4, opacity: 0.55 * op, fillOpacity: 0.05 * op, dashArray: '6 6', className: 'impact-outer impact-' + it.type }).addTo(this.group);
      L.circle(c, { ...base, radius: z.coreKm * 1000, weight: 1.8, opacity: 0.8 * op, fillOpacity: 0.17 * op, className: 'impact-core impact-' + it.type }).addTo(this.group);
    }
  }

  setZonesVisible(on) {
    this.showZones = Boolean(on);
    this.signature = '';
  }

  tickTimers() {
    if (document.hidden || !this.timers.length) return;
    const now = Date.now();
    for (const t of this.timers) t.el.textContent = trajDuration(now - t.start);
  }

  /* ---- Рухомі піктограми: силует летить уздовж лінії курсу від позиції до цілі ---- */
  motionAllowed() {
    return !document.hidden && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      && !this.map.getContainer().classList.contains('no-zone-pulse');
  }

  addMover(it, from, to, heading) {
    const v = this.style(it.type);
    const box = document.createElement('span');
    box.className = 'traj-mover';
    box.style.setProperty('--marker-color', v.color);
    if (this.icon) {
      const g = this.icon(v.icon, '');
      if (typeof DIRECTIONAL_GLYPHS !== 'undefined' && DIRECTIONAL_GLYPHS.has(v.icon)) g.style.transform = `rotate(${(heading + 90).toFixed(1)}deg)`;
      box.append(g);
    }
    const marker = L.marker([from.lat, from.lon], {
      pane: 'trajectoryMarkers', interactive: false, keyboard: false, zIndexOffset: 150,
      icon: L.divIcon({ className: 'traj-mover-wrap', html: box, iconSize: [22, 22], iconAnchor: [11, 11] })
    });
    const speed = { ballistic: 2600, kab: 3400, cruise: 4200, missile: 4200, banderol: 4600, jet_uav: 5200, fpv: 4000 }[it.type] || 7000;
    this.movers.push({ marker, box, from, to, period: speed, phase: Math.random() });
    this.group.addLayer(marker);
  }

  frame(now) {
    this.raf = null;
    if (!this.motionAllowed() || !this.movers.length) return;
    if (now - this.lastFrame >= 33) {          // ~30 кадрів/с достатньо
      this.lastFrame = now;
      for (const m of this.movers) {
        const t = ((now / m.period) + m.phase) % 1;
        const lat = m.from.lat + (m.to.lat - m.from.lat) * t, lon = m.from.lon + (m.to.lon - m.from.lon) * t;
        m.marker.setLatLng([lat, lon]);
        m.box.style.opacity = Math.min(1, t * 6, (1 - t) * 6).toFixed(2);
      }
    }
    this.raf = requestAnimationFrame(n => this.frame(n));
  }

  syncLoop() {
    const run = this.motionAllowed() && this.movers.length > 0;
    for (const m of this.movers) m.box.hidden = !run;
    if (run && !this.raf) this.raf = requestAnimationFrame(n => this.frame(n));
    else if (!run && this.raf) { cancelAnimationFrame(this.raf); this.raf = null; }
  }

  /** Перемальовує шар лише коли змінилися дані, фільтр або минула хвилина. */
  update(rawList, { filter = 'all', offline = false, now = Date.now() } = {}) {
    const items = offline ? [] : (Array.isArray(rawList) ? rawList : [])
      .map(t => normalizeTrajectory(t, this.validType))
      .filter(t => t && trajMatchesFilter(t, filter) && !(now - t.at_ms > TRAJ_TTL_MS));

    const signature = JSON.stringify([offline, filter, this.showZones, Math.floor(now / 60000), items.map(t => [t.id, t.at_ms])]);
    if (signature === this.signature) return this.stats;
    this.signature = signature;
    this.group.clearLayers();
    this.movers = [];
    this.timers = [];

    const sites = groupLaunchSites(items);
    for (const site of sites) this.group.addLayer(this.launchMarker(site, now));

    // Позиції цілей: розводимо піктограми, що стоять в одній точці.
    const slots = new Map();
    const placed = [];
    for (const it of items) {
      const pos = it.current || it.launch || it.target;
      const key = pos.lat.toFixed(2) + ',' + pos.lon.toFixed(2);
      // Якщо ціль стоїть у точці запуску — резервуємо центр під маркер запуску.
      const list = slots.get(key) || (pos === it.launch ? [-1] : []);
      list.push(placed.length);
      slots.set(key, list);
      placed.push({ it, pos });
    }
    const offsets = new Array(placed.length).fill([0, 0]);
    for (const idx of slots.values()) {
      if (idx.length < 2) continue;
      const r = 18 + 3 * idx.length;
      idx.forEach((p, i) => {
        if (p < 0) return;
        const a = (2 * Math.PI * i) / idx.length - Math.PI / 2;
        offsets[p] = [Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))];
      });
    }

    if (this.showZones) this.drawZones(items, now);

    placed.forEach(({ it, pos }, i) => {
      const v = this.style(it.type);
      const opacity = trajAgeOpacity(it.at_ms, now);
      const line = { pane: 'trajectoryLines', renderer: this.renderer, color: v.color, interactive: false, lineCap: 'round', lineJoin: 'round' };

      // Пройдений шлях: запуск → поточна позиція.
      if (it.launch && it.current) {
        L.polyline([[it.launch.lat, it.launch.lon], [it.current.lat, it.current.lon]],
          { ...line, weight: 3, opacity: 0.85 * opacity, className: 'traj-passed' }).addTo(this.group);
      }

      // Курс: від останньої відомої точки до цілі / вектора.
      const from = it.current || it.launch;
      let heading = NaN;
      if (from && it.target) {
        heading = this.screenAngle(from, it.target);
        // курс «на область» — лише короткий вектор (~40 км) у її бік, а не лінія до центру області
        let to = it.target;
        if (it.target.scope === 'region') {
          const km = trajKm(from, it.target), k = km > 40 ? 40 / km : 1;
          to = { ...it.target, lat: from.lat + (it.target.lat - from.lat) * k, lon: from.lon + (it.target.lon - from.lon) * k };
        }
        L.polyline([[from.lat, from.lon], [to.lat, to.lon]],
          { ...line, weight: 2.5, opacity: 0.9 * opacity, className: 'traj-course' }).addTo(this.group);
        this.group.addLayer(this.arrowHead(to, heading, v.color, opacity));
        if (opacity > 0.5) this.addMover(it, from, to, heading);
      } else if (it.launch && it.current) {
        heading = this.screenAngle(it.launch, it.current);
      }

      this.group.addLayer(this.targetMarker(it, pos, heading, offsets[i], opacity, now));
    });

    this.stats = { targets: items.length, launches: sites.length };
    this.syncLoop();
    return this.stats;
  }
}

if (typeof module !== 'undefined') module.exports = { normalizeTrajectory, groupLaunchSites, trajMatchesFilter, trajAgeOpacity, impactZone, IMPACT_ZONES };
