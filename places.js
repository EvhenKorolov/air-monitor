/* «Мої місця»: дім, робота, батьки… (до 5, зберігаються на пристрої).
 * Для кожного місця — статус тривоги його області / району, найближча загроза з відстанню
 * й підлітним часом, кнопка «показати» і «🔔 У бот» (сповіщення в Telegram, коли сайт закритий).
 * Тут же — спільні геофункції: відстань, «летить у бік точки», фільтр «Лише на мене».
 */
const PLACES_KEY = 'am-places';
const PLACES_MAX = 5;
const PLACE_NAMES = { h: 'Дім', w: 'Робота', p: 'Батьки', s: 'Школа', o: 'Місце' };
const AM_AVIA = ['tac_avia', 'mig31', 'strat_avia'];

function amDistKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Відстань (км) від точки p до відрізка a→b і частка шляху t ∈ [0,1] найближчої точки. */
function amSegDistKm(p, a, b) {
  const k = Math.cos(p.lat * Math.PI / 180);
  const ax = (a.lon - p.lon) * 111.32 * k, ay = (a.lat - p.lat) * 110.57;
  const bx = (b.lon - p.lon) * 111.32 * k, by = (b.lat - p.lat) * 110.57;
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
  return { km: Math.hypot(ax + t * dx, ay + t * dy), t };
}

const amPt = p => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon)) ? { lat: +p.lat, lon: +p.lon, label: p.label, role: p.role, scope: p.scope } : null;

/**
 * Наскільки ціль загрожує точці: {dist, eta, mode}
 *  mode 'inside' — ціль у радіусі; 'approach' — лінія курсу проходить поруч; 'target' — курс саме сюди.
 * null — не загрожує.
 */
function amThreatTo(t, point, radiusKm = 5) {
  if (!t || AM_AVIA.includes(t.threat_type) || t.country === 'RU') return null;
  const cur = amPt(t.current_point) || (t.position && t.position.role !== 'target' ? amPt(t.position) : null);
  const tgt = amPt(t.target_point);
  const speed = Number(t.speed_kmh) > 0 ? Number(t.speed_kmh) : null;
  const eta = km => speed ? Math.max(1, Math.round(km / speed * 60)) : null;
  if (cur && cur.scope !== 'region') {
    const d = amDistKm(point, cur);
    if (d <= radiusKm) return { dist: d, eta: 0, mode: 'inside' };
    if (tgt && tgt.role !== 'strike') {
      const s = amSegDistKm(point, cur, tgt);
      if (s.t > 0 && s.km <= Math.max(radiusKm, 8) && d <= 400) return { dist: d, eta: eta(d), mode: 'approach' };
    }
    return { dist: d, eta: null, mode: 'far' };
  }
  if (tgt && tgt.scope !== 'region' && tgt.role !== 'strike') {
    const d = amDistKm(point, tgt);
    if (d <= Math.max(radiusKm, 10)) return { dist: d, eta: null, mode: 'target' };
  }
  return null;
}

/** Фільтр «Лише на мене»: ціль поруч (≤50 км) з будь-якою з точок або її курс проходить ≤25 км від неї. */
function amTowardAny(t, points) {
  for (const p of points) {
    const r = amThreatTo(t, p, 25);
    if (r && (r.mode !== 'far' || r.dist <= 50)) return true;
  }
  return false;
}

function placesLoad(storage) {
  try {
    const rows = JSON.parse(storage?.getItem(PLACES_KEY) || '[]');
    return Array.isArray(rows) ? rows.filter(p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon)).slice(0, PLACES_MAX) : [];
  } catch { return []; }
}

function placeDeepLink(bot, p) {
  if (!bot) return null;
  const code = Object.entries(PLACE_NAMES).find(([, n]) => n === p.name)?.[0] || 'o';
  return `https://t.me/${bot}?start=p_${Math.round(p.lat * 1e4)}_${Math.round(p.lon * 1e4)}_${code}`;
}

class PlacesPanel {
  constructor(map, { box, storage, areaOf, statusOf, types, tg, onFocus, onChange, botUsername } = {}) {
    this.map = map;
    this.box = box;
    this.storage = storage;
    this.areaOf = areaOf || (() => null);
    this.statusOf = statusOf || (() => null);
    this.types = types || {};
    this.tg = tg;
    this.onFocus = onFocus || (() => {});
    this.onChange = onChange || (() => {});
    this.botUsername = botUsername || (() => null);
    this.places = placesLoad(storage);
    this.fix = null;
    this.items = { trajectories: [], impacts: [] };
    this.picking = false;
    this.layer = map ? L.layerGroup().addTo(map) : null;
    if (map) {
      map.on('ownlocation', e => { this.fix = { lat: e.lat, lon: e.lon }; this.renderHead(); });
      map.on('ownlocationlost', () => { this.fix = null; this.renderHead(); });
      map.on('click', e => { if (this.picking) { this.picking = false; this.map.getContainer().classList.remove('is-picking'); this.askName(e.latlng.lat, e.latlng.lng); } });
    }
    this.render();
  }

  save() {
    try { this.storage?.setItem(PLACES_KEY, JSON.stringify(this.places)); } catch { /* приватний режим */ }
    this.onChange();
  }

  /** Точки для фільтра «Лише на мене»: геопозиція + збережені місця. */
  points() {
    return (this.fix ? [this.fix] : []).concat(this.places.map(p => ({ lat: p.lat, lon: p.lon })));
  }

  update(trajectories, impacts) {
    this.items = { trajectories: trajectories || [], impacts: impacts || [] };
    this.render();
  }

  add(lat, lon, name) {
    if (this.places.length >= PLACES_MAX) return false;
    const dup = this.places.find(p => amDistKm(p, { lat, lon }) < 0.15);
    if (dup) dup.name = name; else this.places.push({ id: Date.now().toString(36), name, lat: +lat.toFixed(5), lon: +lon.toFixed(5) });
    this.save();
    this.render();
    return true;
  }

  remove(id) {
    this.places = this.places.filter(p => p.id !== id);
    this.save();
    this.render();
  }

  /** Невеликий вибір назви прямо в панелі (без системних prompt — у Telegram WebView вони незручні). */
  askName(lat, lon) {
    const form = this.box?.querySelector('.places-name');
    if (!form) { this.add(lat, lon, 'Місце'); return; }
    form.hidden = false;
    form.replaceChildren();
    const hint = document.createElement('span');
    hint.textContent = 'Назва місця:';
    form.append(hint);
    for (const n of Object.values(PLACE_NAMES)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = n;
      b.onclick = () => { form.hidden = true; this.add(lat, lon, n); };
      form.append(b);
    }
    const cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'is-ghost'; cancel.textContent = 'Скасувати';
    cancel.onclick = () => { form.hidden = true; };
    form.append(cancel);
  }

  renderHead() {
    const b = this.box?.querySelector('[data-act="here"]');
    if (b) { b.disabled = !this.fix; b.title = this.fix ? 'Зберегти поточну геопозицію' : 'Спершу увімкніть «Моя геопозиція»'; }
  }

  nearest(p) {
    let best = null;
    for (const t of this.items.trajectories) {
      const r = amThreatTo(t, p, 5);
      if (!r || (r.mode === 'far' && r.dist > 60)) continue;
      const score = r.mode === 'inside' ? r.dist : r.mode === 'target' ? 5 + r.dist : r.mode === 'approach' ? 10 + r.dist : 100 + r.dist;
      if (!best || score < best.score) best = { ...r, score, t };
    }
    return best;
  }

  threatText(n) {
    if (!n) return { text: 'Поруч загроз не видно', cls: 'is-calm' };
    const v = this.types[n.t.threat_type] || this.types.general || {};
    const what = (v.short || v.label || 'Ціль') + (n.t.count > 1 ? ' ×' + n.t.count : '');
    const km = n.dist < 1 ? Math.round(n.dist * 1000) + ' м' : n.dist.toFixed(n.dist < 10 ? 1 : 0).replace('.', ',') + ' км';
    if (n.mode === 'inside') return { text: `⚠ ${what} за ${km}`, cls: 'is-danger' };
    if (n.mode === 'target') return { text: `⚠ ${what}: курс сюди`, cls: 'is-danger' };
    if (n.mode === 'approach') return { text: `${what} летить сюди · ${km}` + (n.eta ? ` · ≈${n.eta} хв` : ''), cls: 'is-warn' };
    return { text: `${what} за ${km}`, cls: 'is-far' };
  }

  render() {
    if (!this.box) return;
    if (!this.box.dataset.ready) {
      this.box.dataset.ready = '1';
      this.box.innerHTML = '<div class="places-head"><span>⭐ Мої місця</span><span class="places-actions">' +
        '<button type="button" data-act="here">+ Тут</button><button type="button" data-act="pick">+ На карті</button></span></div>' +
        '<div class="places-name" hidden></div><div class="places-list"></div>' +
        '<div class="caption places-note">Зберігаються лише на цьому пристрої. «🔔» — сповіщення від бота, навіть коли карта закрита.</div>';
      this.box.querySelector('[data-act="here"]').onclick = () => { if (this.fix) this.askName(this.fix.lat, this.fix.lon); };
      this.box.querySelector('[data-act="pick"]').onclick = () => {
        if (this.places.length >= PLACES_MAX) return;
        this.picking = !this.picking;
        this.map?.getContainer().classList.toggle('is-picking', this.picking);
        this.box.querySelector('[data-act="pick"]').textContent = this.picking ? 'Клацніть на карті…' : '+ На карті';
        if (this.picking && window.innerWidth < 900) document.getElementById('map')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
    }
    this.renderHead();
    const pick = this.box.querySelector('[data-act="pick"]');
    if (pick && !this.picking) pick.textContent = '+ На карті';
    const list = this.box.querySelector('.places-list');
    list.replaceChildren();
    if (!this.places.length) {
      const e = document.createElement('div');
      e.className = 'places-empty';
      e.textContent = 'Додайте дім, роботу чи батьків — бачитимете тривогу й загрози поруч з ними.';
      list.append(e);
    }
    const bot = this.botUsername();
    for (const p of this.places) {
      const area = this.areaOf(p.lat, p.lon);
      const st = area ? this.statusOf(area) : null;
      const near = this.threatText(this.nearest(p));
      const row = document.createElement('div');
      row.className = 'place-row';
      row.style.setProperty('--place-color', st?.color || '#8693a5');
      const main = document.createElement('button');
      main.type = 'button'; main.className = 'place-main';
      main.title = 'Показати на карті';
      main.innerHTML = '<span class="place-dot"></span>';
      const txt = document.createElement('span'); txt.className = 'place-text';
      const name = document.createElement('b'); name.textContent = p.name;
      const sub = document.createElement('small');
      sub.textContent = (st ? st.label : 'статус невідомий') + (area ? ' · ' + (area.district || area.region) : '');
      const thr = document.createElement('small'); thr.className = 'place-threat ' + near.cls; thr.textContent = near.text;
      txt.append(name, sub, thr);
      main.append(txt);
      main.onclick = () => this.onFocus(p);
      row.append(main);
      const link = placeDeepLink(bot, p);
      if (link) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'place-btn'; b.textContent = '🔔'; b.title = 'Сповіщення в Telegram-боті для цього місця';
        b.onclick = () => { try { if (this.tg?.openTelegramLink) this.tg.openTelegramLink(link); else window.open(link, '_blank', 'noopener'); } catch { window.open(link, '_blank', 'noopener'); } };
        row.append(b);
      }
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'place-btn'; del.textContent = '✕'; del.title = 'Видалити місце';
      del.onclick = () => this.remove(p.id);
      row.append(del);
      list.append(row);
    }
    this.draw();
  }

  draw() {
    if (!this.layer) return;
    this.layer.clearLayers();
    for (const p of this.places) {
      const html = `<span class="place-pin"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6-4.5-4.2 6.1-.8Z" fill="#facc15" stroke="#1f2937" stroke-width="1.3" stroke-linejoin="round"/></svg></span>`;
      const m = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: 'place-pin-wrap', html, iconSize: [22, 22], iconAnchor: [11, 11] }), keyboard: false, zIndexOffset: 300 });
      m.bindTooltip(p.name, { direction: 'top', offset: [0, -10] });
      m.on('click', () => this.onFocus(p));
      this.layer.addLayer(m);
    }
  }
}

if (typeof module !== 'undefined') module.exports = { amDistKm, amSegDistKm, amThreatTo, amTowardAny, placeDeepLink, PLACE_NAMES };
