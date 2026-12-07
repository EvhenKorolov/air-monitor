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
const TRAJ_TTL_MS = 32 * 60 * 1000;   // бекенд сам прибирає цілі за типом (Shahed — 30 хв без згадок); тут — запобіжник від застарілих даних
const TRAJ_SAME_PLACE_DEG = 0.02;
const TRAJ_STACK_PX = 52;          // однакові цілі ближче за це на екрані — одна стопка «×N»
const TRAJ_STACK_MAX_ZOOM = 10;    // з цього масштабу стопки розкриваються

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
const TRAJ_RU_COLOR = '#60a5fa';
// над Росією летять українські засоби — власні піктограми й назви замість «Шахед»
const TRAJ_RU_NAMES = {
  // тип не названо в повідомленні — без припущень про модель
  drone: { label: 'Ударний БпЛА', short: 'БПЛА', icon: 'ua_fp1' },
  jet_uav: { label: 'Реактивний БпЛА', short: 'РЕАКТ', icon: 'ua_bars' },
  missile: { label: 'Ракета', short: 'РАКЕТА', icon: 'ua_neptune' },
};
// модель ударного БпЛА противника, якщо канал її назвав (бекенд: model_key) — підпис і бейдж
const TRAJ_UA_MODELS = {
  shahed: { label: 'Ударний БпЛА «Шахед»', short: 'ШАХЕД' },
  gerbera: { label: 'БпЛА-імітатор «Гербера»', short: 'ГЕРБЕРА' },
  garpiya: { label: 'Ударний БпЛА «Гарпія»', short: 'ГАРПІЯ' },
  italmas: { label: 'Ударний БпЛА «Італмас»', short: 'ІТАЛМАС' },
};
// модель з повідомлення (бекенд: model_key) → піктограма й підпис
const TRAJ_RU_MODELS = {
  fp1: { label: 'FP-1 / FP-2 (Fire Point)', short: 'FP-1', icon: 'ua_fp1' },
  liutyi: { label: 'БпЛА «Лютий»', short: 'ЛЮТИЙ', icon: 'ua_liutyi' },
  bober: { label: 'БпЛА «Бобер»', short: 'БОБЕР', icon: 'ua_liutyi' },
  bars: { label: 'Ракето-дрон «Барс»', short: 'БАРС', icon: 'ua_bars' },
  peklo: { label: 'Ракето-дрон «Пекло»', short: 'ПЕКЛО', icon: 'ua_bars' },
  palianytsia: { label: 'Ракето-дрон «Паляниця»', short: 'ПАЛЯНИЦЯ', icon: 'ua_bars' },
  flamingo: { label: 'Крилата ракета FP-5 «Фламінго»', short: 'ФЛАМІНГО', icon: 'ua_flamingo' },
  neptune: { label: 'Крилата ракета «Нептун»', short: 'НЕПТУН', icon: 'ua_neptune' },
};

function impactZone(item, now = Date.now()) {
  if (item && item.ru) return null;          // над Росією зони ураження не малюємо
  const z = IMPACT_ZONES[item.type];
  const t = item.target;
  if (!z || !t || t.role !== 'target' || t.scope === 'region') return null;
  const area = Number.isFinite(t.area_km) ? Math.min(Math.max(t.area_km, 0), 12) : 0;
  const coreKm = Math.max(z.core, area * 0.6 + z.core * 0.6);
  // Зона перераховується «на льоту» (кожну хвилину й з кожним повідомленням):
  //  • далека ціль — оголошений напрямок ще може змінитися → відхилення ширше;
  //    що ближче ціль до об'єкта, то вужче (для балістики/КАБ майже не залежить — короткий політ);
  //  • давно не було оновлень — ширше (ціль могла змінити курс);
  //  • підтвердили кілька каналів — трохи вужче.
  let k = 1;
  const c = item.current;
  if (c && !['ballistic', 'kab'].includes(item.type)) {
    const dist = trajDistanceKm(c, t);
    k *= 0.75 + Math.min(1, dist / 120) * 0.6;            // 0,75 поруч з ціллю … 1,35 за 120+ км
  }
  const ageMin = Number.isFinite(item.at_ms) ? Math.max(0, (now - item.at_ms) / 60000) : 0;
  k *= 1 + Math.min(1, ageMin / 20) * 0.4;                  // до +40 % за 20 хв без оновлень
  if ((item.sources || []).length >= 2) k *= 0.85;
  if (item.inferred) k *= 1.3;
  k = Math.max(0.6, Math.min(2, k));
  const dev = z.dev * k;
  return { coreKm: coreKm * Math.min(1.25, Math.max(0.85, k)), outerKm: coreKm + dev, factor: k };
}

function trajDistanceKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function trajPoint(p, role) {
  if (!p || typeof p !== 'object') return null;
  const lat = Number(p.lat), lon = Number(p.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const label = String(p.label ?? '').trim() || '—';
  const out = { lat, lon, label, role: role || p.role || 'waypoint' };
  if (p.scope === 'region' || p.scope === 'bearing') out.scope = p.scope;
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
  let target = trajPoint(raw.target_point, raw.target_point && raw.target_point.role === 'strike' ? 'strike' : 'target') || byRole('target', 'projected', 'strike');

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
    model: typeof raw.model === 'string' ? raw.model.slice(0, 16) : null,
    inferred: raw.inferred === true,
    ru: raw.country === 'RU',
    modelKey: typeof raw.model_key === 'string' && /^[a-z0-9]{2,16}$/.test(raw.model_key) ? raw.model_key : null,
    speed_kmh: Number.isFinite(Number(raw.speed_kmh)) && Number(raw.speed_kmh) > 0 ? Math.round(Number(raw.speed_kmh)) : null,
    speed_measured: raw.speed_measured === true,
    sources: Array.isArray(raw.sources) ? raw.sources.filter(x => typeof x === 'string').slice(0, 6) : [],
    direction: typeof raw.direction === 'string' ? raw.direction : '',
    snippet: typeof raw.snippet === 'string' ? raw.snippet : '',
    // маршрут: послідовні повідомлені позиції цілі (бекенд, до 40 точок)
    path: (Array.isArray(raw.path) ? raw.path : []).map(p => {
      const q = trajPoint(p, 'waypoint');
      if (!q) return null;
      q.at_ms = Number(p.at_ms) || NaN;
      return q;
    }).filter(Boolean).slice(-40)
  };
}

/** Маршрут цілі: точка вильоту → повідомлені позиції → поточна позиція.
 *  Як і на бекенді (route_add): кроки ближчі за 6 км — те саме місце (райони одного міста), а повернення
 *  до вже пройденої точки обрізає «петлю» — без зигзагів «Запоріжжя ↔ Шевчик ↔ Олександрівський». */
const TRAJ_ROUTE_STEP_KM = 6;
function trajRoute(it) {
  let out = [];
  const add = (p, replace = false) => {
    if (!p) return;
    const back = out.findLastIndex ? out.findLastIndex(q => trajKm(q, p) < TRAJ_ROUTE_STEP_KM)
      : out.map(q => trajKm(q, p) < TRAJ_ROUTE_STEP_KM).lastIndexOf(true);
    if (back >= 0) {
      out = out.slice(0, back + 1);
      // поточна позиція замінює збіжну точку (крім точки вильоту), щоб «Зараз» показувало свіже місце й час
      if (replace && !(back === 0 && out[0] === it.launch)) out[back] = { ...p, at_ms: Number.isFinite(p.at_ms) ? p.at_ms : it.at_ms, _now: true };
      return;
    }
    out.push(replace ? { ...p, at_ms: Number.isFinite(p.at_ms) ? p.at_ms : it.at_ms, _now: true } : p);
  };
  add(it.launch);
  for (const p of it.path || []) add(p);
  add(it.current, true);
  return out;
}

/**
 * Шлях плавного переміщення піктограми з попередньої показаної точки prev у нову позицію:
 * уздовж повідомленого маршруту (route), якщо prev на ньому, інакше — по прямій.
 * → { pts: [[lat, lon], ...], prefix: [[lat, lon], ...] } — prefix: уже пройдена частина маршруту до prev.
 */
function trajMovePath(prev, route, pos) {
  const P = p => [p.lat, p.lon];
  if (!Array.isArray(route) || route.length < 2) return { pts: [P(prev), P(pos)], prefix: [] };
  let k = -1, best = Infinity;
  route.forEach((q, i) => { const d = trajKm(q, prev); if (d < best) { best = d; k = i; } });
  if (best > 30 || k >= route.length - 1) return { pts: [P(prev), P(pos)], prefix: route.slice(0, -1).map(P) };
  const mid = route.slice(k + 1, -1).map(P);
  return { pts: [P(prev), ...mid, P(pos)], prefix: route.slice(0, k + 1).map(P) };
}

/** Точка на ламаній pts за часткою f довжини (0…1) і індекс відрізка. */
function trajAlong(pts, f) {
  const seg = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], (pts[i][1] - pts[i - 1][1]) * Math.cos(pts[i][0] * Math.PI / 180));
    seg.push(d); total += d;
  }
  if (!total) return { p: pts[pts.length - 1], i: pts.length - 1 };
  let left = Math.max(0, Math.min(1, f)) * total;
  for (let i = 0; i < seg.length; i++) {
    if (left <= seg[i] || i === seg.length - 1) {
      const t = seg[i] ? Math.min(1, left / seg[i]) : 1;
      const a = pts[i], b = pts[i + 1];
      return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], i: i + 1 };
    }
    left -= seg[i];
  }
  return { p: pts[pts.length - 1], i: pts.length - 1 };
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

/* ---- «Скляні» підказки: компактна картка з піктограмами замість суцільного тексту ---- */
const TIP_ICONS = {
  dot: '<circle cx="12" cy="12" r="3.6" fill="currentColor"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.3"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  launch: '<path d="M12 3c2.5 2 3.6 5 3.6 8.2V16H8.4v-4.8C8.4 8 9.5 5 12 3Z"/><path d="M9.5 19.5 12 22l2.5-2.5M8.4 13 6 16v2M15.6 13 18 16v2"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 1.5M9.5 2.8h5M12 2.8V6"/>',
  speed: '<path d="M4 15a8 8 0 1 1 16 0"/><path d="m12 15 4-5"/><circle cx="12" cy="15" r="1.3" fill="currentColor"/>',
  zone: '<circle cx="12" cy="12" r="8.5" stroke-dasharray="3 2.4"/><circle cx="12" cy="12" r="4" fill="currentColor" fill-opacity=".35"/>',
  radio: '<path d="M5 19a10 10 0 0 1 0-14M19 5a10 10 0 0 1 0 14M8 16a5.5 5.5 0 0 1 0-8M16 8a5.5 5.5 0 0 1 0 8"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/>',
  count: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6v.4"/>',
};
function tipIcon(name) {
  const s = document.createElement('span');
  s.className = 'gt-ic';
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${TIP_ICONS[name] || TIP_ICONS.info}</svg>`;
  return s;
}
/**
 * opts: {color, glyph (HTMLElement), title, sub, rows: [[icon, text] | [[icon,text],[icon,text]]], quote, note}
 * Рядок-масив з двох пар — два факти в одному рядку (час + тривалість, швидкість + ETA).
 */
function glassTip({ color = '#94a3b8', glyph = null, title = '', sub = '', rows = [], quote = '', note = '' }) {
  const box = document.createElement('div');
  box.className = 'gt';
  box.style.setProperty('--gt-c', color);
  const head = document.createElement('div');
  head.className = 'gt-head';
  if (glyph) { const g = document.createElement('span'); g.className = 'gt-glyph'; g.append(glyph); head.append(g); }
  const ht = document.createElement('div');
  const b = document.createElement('b'); b.textContent = title; ht.append(b);
  if (sub) { const sm = document.createElement('small'); sm.textContent = sub; ht.append(sm); }
  head.append(ht);
  box.append(head);
  const grid = document.createElement('div');
  grid.className = 'gt-rows';
  const cell = ([icon, text]) => { const c = document.createElement('span'); c.className = 'gt-cell'; c.append(tipIcon(icon)); const t = document.createElement('span'); t.textContent = text; c.append(t); return c; };
  for (const r of rows) {
    if (!r) continue;
    const row = document.createElement('div');
    row.className = 'gt-row';
    if (Array.isArray(r[0])) { for (const part of r) if (part && part[1]) row.append(cell(part)); }
    else if (r[1]) row.append(cell(r));
    if (row.children.length) grid.append(row);
  }
  if (grid.children.length) box.append(grid);
  if (note) { const n = document.createElement('div'); n.className = 'gt-note'; n.textContent = note; box.append(n); }
  if (quote) { const q = document.createElement('div'); q.className = 'gt-quote'; q.textContent = quote; box.append(q); }
  return box;
}
const GLASS = { className: 'glass-tip', direction: 'top', opacity: 1 };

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
  if (!it.speed_kmh || it.inferred) return null;
  const from = it.current, to = it.target && it.target.role === 'target' ? it.target : null;
  let eta = null;
  if (from && to) {
    const km = trajKm(from, to);
    if (km > 1) eta = Math.max(1, Math.round(km / it.speed_kmh * 60));
  }
  return { kmh: it.speed_kmh, measured: it.speed_measured, eta };
}

/**
 * Наскільки ціль важлива для показу повної плашки: спершу ті, що скоро долетять (ETA),
 * далі свіжіші (недавно оновлені) й групи з кількох штук.
 */
function trajPriority(it, now) {
  const sp = trajSpeedInfo(it);
  const ageMin = Number.isFinite(it.at_ms) ? Math.max(0, (now - it.at_ms) / 60000) : 60;
  return (sp && sp.eta ? 1000 - Math.min(sp.eta, 90) * 10 : 0) + Math.max(0, 300 - ageMin * 10) + Math.min(it.count || 1, 10);
}

/** Жадібне групування точок екрана: усе, що ближче min px від будь-якого члена групи, — одна група. */
function trajClusters(items, min) {
  const used = new Set(), out = [];
  const sorted = [...items].sort((a, b) => a.x - b.x || a.y - b.y);
  for (const a of sorted) {
    if (used.has(a)) continue;
    const group = [a]; used.add(a);
    for (let k = 0; k < group.length; k++) {
      for (const b of sorted) {
        if (!used.has(b) && Math.hypot(b.x - group[k].x, b.y - group[k].y) < min) { group.push(b); used.add(b); }
      }
    }
    out.push(group);
  }
  return out;
}

/**
 * Стопки: у кожній екранній групі однакові цілі (той самий тип/модель) зводяться до одного значка —
 * найважливішого, з лічильником. → { leaders: [{o, members, total}], hidden: Set }
 */
function trajStacks(clusters, keyOf, prio, countOf) {
  const leaders = [], hidden = new Set();
  for (const g of clusters) {
    const byKey = new Map();
    for (const o of g) { const k = keyOf(o); (byKey.get(k) || byKey.set(k, []).get(k)).push(o); }
    for (const members of byKey.values()) {
      if (members.length < 2) continue;
      members.sort((a, b) => prio(b) - prio(a));
      leaders.push({ o: members[0], members, total: members.reduce((s, o) => s + countOf(o), 0) });
      members.slice(1).forEach(o => hidden.add(o));
    }
  }
  return { leaders, hidden };
}

/** Надійність: скільки каналів незалежно повідомили про ціль. */
function trajReliability(it) {
  const n = (it.sources || []).length;
  return n >= 3 ? `підтверджено ${n} каналами` : n === 2 ? 'підтверджено 2 каналами' : n === 1 ? '1 джерело, не підтверджено' : 'джерело невідоме';
}

function trajAgeText(at, now) {
  if (!Number.isFinite(at)) return 'час невідомий';
  const min = Math.max(0, Math.round((now - at) / 60000));
  return min < 1 ? 'щойно' : `${min} хв тому`;
}

/** Прозорість від віку повідомлення: свіже — 1, на межі TTL — 0.35. */
// скільки бекенд тримає ціль без нових згадок (services/track_parser.THREAT_TTL_MIN) — бліднення під кожен тип:
// балістика «живе» 8 хв, шахед — 30, тож за 7 хв балістика вже майже зникла, а шахед — ще свіжий
const TRAJ_TYPE_TTL_MIN = { ballistic: 8, kab: 10, cruise: 20, missile: 15, banderol: 15, drone: 30, jet_uav: 15,
  molniya: 15, fpv: 10, lancet: 10, recon: 20, general: 15, tac_avia: 25, mig31: 40, strat_avia: 90 };

function trajTtlMs(type) {
  return Math.min(TRAJ_TTL_MS, (TRAJ_TYPE_TTL_MIN[type] || 20) * 60000);
}

/** Частка «життя» цілі, що минула без нових згадок: 0 — щойно, 1 — ось-ось зникне. */
function trajAgeShare(at, now, type) {
  if (!Number.isFinite(at)) return 0.5;
  return Math.min(1, Math.max(0, (now - at) / (type ? trajTtlMs(type) : TRAJ_TTL_MS)));
}

function trajAgeOpacity(at, now, type) {
  if (!Number.isFinite(at)) return 0.6;
  return 1 - 0.65 * trajAgeShare(at, now, type);
}

class TrajectoryLayer {
  constructor(map, types, { validType, icon, myEta } = {}) {
    this.map = map;
    this.myEta = myEta || null;          // (ціль) → рядок «до вас ~N км · ≈M хв» або null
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
    /* розведення піктограм, що перекриваються на екрані (на кожному масштабі своє) */
    this.map = map;
    this.leaders = L.layerGroup().addTo(map);
    let dt = null;
    const later = () => { clearTimeout(dt); dt = setTimeout(() => this.declutter(), 60); };
    map.on('zoomend moveend', later);
    this.scheduleDeclutter = later;   // інші шари (вибухи, ГПВ) кличуть після свого оновлення
    window.addEventListener('resize', later);
    /* «Маршрут цілі»: клік по значку — точка вильоту, пройдений шлях з часом кожної позиції, курс */
    map.createPane('trajectoryRoute');
    map.getPane('trajectoryRoute').style.zIndex = 635;
    this.routeRenderer = L.svg({ pane: 'trajectoryRoute', padding: 0.5 });
    this.routeLayer = L.layerGroup().addTo(map);
    this.routeId = null;
    map.on('click', () => this.hideRoute());
  }

  /**
   * Цілі, чиї значки на екрані перекриваються (ближче ~46 px), розводяться віялом навколо спільного центру,
   * а від кожного значка до справжньої позиції тягнеться тонка лінія-«виноска». Так будь-яку ціль можна
   * навести чи натиснути окремо. Перераховується після кожного оновлення й зміни масштабу.
   */
  declutter() {
    const map = this.map;
    if (!map || !this.markerById) return;
    this.leaders.clearLayers();
    const all = [];
    for (const m of this.markerById.values()) {
      if (!this.group.hasLayer(m) || !m.getElement()) continue;
      const el = m.getElement();
      el.style.display = '';
      el.querySelector('.target-badge')?.classList.remove('is-brief', 'is-stack');
      const cnt = el.querySelector('.target-count');
      if (cnt) cnt.textContent = cnt.dataset.own || '';
      m._amStack = null;
      const ll = m.getLatLng(), p = map.latLngToContainerPoint(ll);
      all.push({ m, ll, x: p.x, y: p.y });
    }
    // 1. Стопки: однакові цілі, що на екрані майже в одній точці, — один значок «×N» (клік — наблизити)
    let items = all;
    if (map.getZoom() < TRAJ_STACK_MAX_ZOOM) {
      const keyOf = o => { const it = o.m._amItem || {}; return [it.type, it.model || '', it.ru ? 'ru' : ''].join('|'); };
      const { leaders, hidden } = trajStacks(trajClusters(all, TRAJ_STACK_PX), keyOf, o => o.m._amPri || 0,
        o => (o.m._amItem && o.m._amItem.count) || 1);
      for (const o of hidden) { o.m.getElement().style.display = 'none'; o.m.closeTooltip?.(); }
      for (const { o, members, total } of leaders) {
        o.m._amStack = members.map(x => x.m);
        const el = o.m.getElement();
        el.querySelector('.target-badge')?.classList.add('is-stack');
        const cnt = el.querySelector('.target-count');
        if (cnt) cnt.textContent = '×' + total;
      }
      items = all.filter(o => !hidden.has(o));
    }
    // 2. Віяло: різні цілі, що перекриваються, розводимо навколо спільного центру
    const MIN = 46;                                   // значок 34 px + відступ
    const clusters = trajClusters(items, MIN);
    const moved = [];                                 // [{o, dx, dy}] — для виносок
    for (const g of clusters) {
      if (g.length < 2) { const [o] = g; this.shift(o.m, o.m._amBase || [0, 0]); continue; }
      const cx = g.reduce((s, o) => s + o.x, 0) / g.length, cy = g.reduce((s, o) => s + o.y, 0) / g.length;
      const n = g.length, ring = Math.min(n, 10), r = Math.max(44, (ring * 74) / (2 * Math.PI));
      g.sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
      g.forEach((o, i) => {
        const layerNo = Math.floor(i / 10), rr = r + layerNo * 62, cnt = Math.min(10, n - layerNo * 10);
        const ang = (2 * Math.PI * (i % 10)) / cnt - Math.PI / 2 + layerNo * 0.3;
        const tx = cx + rr * Math.cos(ang), ty = cy + rr * Math.sin(ang);
        this.shift(o.m, [Math.round(tx - o.x), Math.round(ty - o.y)]);
        moved.push(o);
      });
      this.leaders.addLayer(L.circleMarker([map.containerPointToLatLng([cx, cy]).lat, map.containerPointToLatLng([cx, cy]).lng],
        { pane: 'trajectoryLines', renderer: this.renderer, interactive: false, radius: 3, color: '#e2e8f0', weight: 1, fillOpacity: 0.6, opacity: 0.7 }));
    }
    this.avoidObstacles(items, moved);
    this.fitCards(items);
    for (const o of new Set(moved)) {
      const [dx, dy] = o.m._amShift || [0, 0], base = o.m._amBase || [0, 0];
      if (Math.hypot(dx - base[0], dy - base[1]) < 3) continue;
      const end = map.containerPointToLatLng([o.x + dx, o.y + dy]);
      this.leaders.addLayer(L.polyline([o.ll, end], { pane: 'trajectoryLines', renderer: this.renderer, interactive: false,
        color: '#e2e8f0', weight: 1, opacity: 0.55, dashArray: '2 3', className: 'traj-leader' }));
    }
  }

  /**
   * Повна плашка (час, таймер, швидкість) — лише там, де вона ні на що не лягає; черга — за важливістю
   * (скоро долетить, свіжа). Решта цілей — значок і короткий чип «→ N хв»; усе інше видно при наведенні/дотику.
   */
  fitCards(items) {
    const map = this.map, box = map.getContainer().getBoundingClientRect();
    if (map.getContainer().classList.contains('traj-compact')) return;
    const rel = r => ({ l: r.left - box.left, t: r.top - box.top, r: r.right - box.left, b: r.bottom - box.top });
    const hit = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    const taken = [];
    for (const o of items) {                           // значки й підписи всіх видимих цілей
      const el = o.m.getElement();
      for (const sel of ['.target-badge', '.target-tag', '.target-count']) {
        const q = el.querySelector(sel);
        if (q && q.offsetWidth) taken.push({ ...rel(q.getBoundingClientRect()), own: el });
      }
    }
    for (const el of map.getContainer().querySelectorAll('.impact-label, .launch-site')) {
      if (el.offsetWidth) taken.push(rel(el.getBoundingClientRect()));
    }
    const order = [...items].sort((a, b) => (b.m._amPri || 0) - (a.m._amPri || 0));
    for (const o of order) {
      const el = o.m.getElement(), card = el.querySelector('.target-time');
      if (!card || !card.offsetWidth) continue;
      const r = rel(card.getBoundingClientRect()), pad = { l: r.l - 3, t: r.t - 3, r: r.r + 3, b: r.b + 3 };
      const off = r.r > box.width || r.b > box.height || r.t < 0;
      if (off || taken.some(q => q.own !== el && hit(pad, q))) el.querySelector('.target-badge').classList.add('is-brief');
      else taken.push(r);
    }
  }

  /**
   * Значок цілі разом з її плашками (час, швидкість, підпис) не повинен лягати на інші об'єкти карти —
   * вибухи/влучання з підписами, відключення світла, ППО тощо. Такі цілі відсуваються по спіралі
   * на найближче вільне місце (з виноскою до справжньої позиції). Працює на будь-якому масштабі.
   */
  avoidObstacles(items, moved) {
    const map = this.map, box = map.getContainer().getBoundingClientRect();
    const own = new Set(items.map(o => o.m.getElement()));
    const rectOf = el => {          // об'єднання прямокутників елемента й видимих нащадків (підписи часто виходять за значок)
      let r = el.getBoundingClientRect(), l = r.left, t = r.top, rr = r.right, b = r.bottom;
      for (const c of el.querySelectorAll('*')) {
        const q = c.getBoundingClientRect();
        if (!q.width || !q.height) continue;
        l = Math.min(l, q.left); t = Math.min(t, q.top); rr = Math.max(rr, q.right); b = Math.max(b, q.bottom);
      }
      return { l: l - box.left, t: t - box.top, r: rr - box.left, b: b - box.top };
    };
    const obstacles = [];
    for (const el of map.getContainer().querySelectorAll('.leaflet-marker-icon')) {
      if (own.has(el) || el.closest('.leaflet-trajectoryRoute-pane')) continue;
      if (!el.offsetWidth && !el.offsetHeight) continue;
      const pane = el.closest('.leaflet-pane');
      if (pane && getComputedStyle(pane).display === 'none') continue;
      const r = rectOf(el);
      if (r.r < 0 || r.b < 0 || r.l > box.width || r.t > box.height) continue;
      obstacles.push({ l: r.l - 4, t: r.t - 4, r: r.r + 4, b: r.b + 4 });
    }
    if (!obstacles.length) return;
    const hit = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    const placed = [];               // значки вже розставлених цілей (без плашок — щоб огляд не «розлітався»)
    for (const o of items) {
      const el = o.m.getElement(); if (!el) continue;
      const [sx, sy] = o.m._amShift || [0, 0];
      const fr = rectOf(el), px = o.x + sx, py = o.y + sy;
      const fp = { l: fr.l - px, t: fr.t - py, r: fr.r - px, b: fr.b - py };      // слід відносно центру значка
      const at = (x, y) => ({ l: x + fp.l, t: y + fp.t, r: x + fp.r, b: y + fp.b });
      const icon = (x, y) => ({ l: x - 20, t: y - 20, r: x + 20, b: y + 20 });
      const free = (x, y) => !obstacles.some(q => hit(at(x, y), q)) && !placed.some(q => hit(icon(x, y), q));
      let best = [px, py];
      if (!free(px, py)) {
        search: for (const rad of [36, 56, 78, 102, 128, 158, 190]) {
          const steps = Math.max(12, Math.round(rad / 6));
          for (let k = 0; k < steps; k++) {
            // спершу в бік від найближчої перешкоди — менше стрибків
            const a = (2 * Math.PI * k) / steps - Math.PI / 2;
            const x = px + rad * Math.cos(a), y = py + rad * Math.sin(a);
            if (x < 10 || y < 10 || x > box.width - 10 || y > box.height - 10) continue;
            if (free(x, y)) { best = [x, y]; break search; }
          }
        }
        if (best[0] !== px || best[1] !== py) {
          this.shift(o.m, [Math.round(best[0] - o.x), Math.round(best[1] - o.y)]);
          moved.push(o);
        }
      }
      placed.push(icon(best[0], best[1]));
    }
  }

  showRoute(id, { refresh = false } = {}) {
    const it = this.itemsById?.get(id);
    if (!it) { if (refresh) this.hideRoute(); return; }
    this.routeId = id;
    const map = this.map, v = this.style(it.type, it), route = trajRoute(it);
    this.routeLayer.clearLayers();
    const base = { pane: 'trajectoryRoute', renderer: this.routeRenderer, interactive: false, lineCap: 'round', lineJoin: 'round' };
    if (route.length >= 2) {
      const ll = route.map(p => [p.lat, p.lon]);
      L.polyline(ll, { ...base, color: v.color, weight: 9, opacity: 0.22 }).addTo(this.routeLayer);
      L.polyline(ll, { ...base, color: v.color, weight: 3.5, opacity: 0.95, className: 'traj-route' }).addTo(this.routeLayer);
    }
    const from = it.current || it.launch;
    if (from && it.target)
      L.polyline([[from.lat, from.lon], [it.target.lat, it.target.lon]], { ...base, color: v.color, weight: 2, opacity: 0.8, dashArray: '6 6' }).addTo(this.routeLayer);
    route.forEach((p, i) => {
      const isLaunch = p === it.launch, isNow = !!p._now;
      const html = `<span class="route-dot${isLaunch ? ' is-launch' : ''}${isNow ? ' is-now' : ''}" style="--c:${v.color}">${isLaunch ? '⬤' : i}</span>`;
      const m = L.marker([p.lat, p.lon], { pane: 'trajectoryRoute', keyboard: false, interactive: false,
        icon: L.divIcon({ className: 'route-dot-wrap', html, iconSize: [18, 18], iconAnchor: [9, 9] }) });
      const t = Number.isFinite(p.at_ms) ? trajClock(p.at_ms) : (isLaunch && Number.isFinite(it.started_ms) ? trajClock(it.started_ms) : '');
      const tip = document.createElement('span');
      tip.textContent = `${isLaunch ? 'Виліт · ' : ''}${p.label ?? ''}${t ? ' · ' + t : ''}`;
      if (!isNow) m.bindTooltip(tip,
        { permanent: true, direction: 'auto', offset: [10, 0], className: 'route-label', pane: 'trajectoryRoute' });
      this.routeLayer.addLayer(m);
    });
    this.routePanel(it, route, v);
    if (!refresh) {
      const pts = route.concat(it.target ? [it.target] : []).map(p => [p.lat, p.lon]);
      const narrow = innerWidth <= 760;   // панель зверху (мобільний) або справа (десктоп)
      const pad = narrow ? { paddingTopLeft: [30, 290], paddingBottomRight: [30, 210] } : { paddingTopLeft: [380, 80], paddingBottomRight: [360, 140] };
      if (pts.length >= 2) map.flyToBounds(pts, { ...pad, maxZoom: 9, duration: 0.6 });
      else if (pts.length) map.flyTo(pts[0], Math.max(map.getZoom(), 8), { duration: 0.6 });
    }
  }

  hideRoute() {
    this.routeId = null;
    this.routeLayer?.clearLayers();
    if (this.panel) this.panel.hidden = true;
    document.body.classList.remove('route-open');
  }

  routePanel(it, route, v) {
    if (!this.panel) {
      this.panel = document.createElement('section');
      this.panel.className = 'route-panel';
      this.panel.setAttribute('aria-label', 'Маршрут цілі');
      document.body.append(this.panel);
    }
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const rows = route.map((p, i) => {
      const isLaunch = p === it.launch, isNow = !!p._now;
      const t = Number.isFinite(p.at_ms) ? trajClock(p.at_ms) : (isLaunch && Number.isFinite(it.started_ms) ? trajClock(it.started_ms) : '—');
      return `<li class="${isLaunch ? 'is-launch' : isNow ? 'is-now' : ''}"><b>${t}</b><span>${isLaunch ? 'Виліт: ' : isNow ? 'Зараз: ' : ''}${esc(p.label)}</span></li>`;
    });
    if (it.target) rows.push(`<li class="is-target"><b>→</b><span>${it.target.role === 'strike' ? 'Пуски по: ' : 'Курс на '}${esc(it.target.label)}</span></li>`);
    const km = route.length >= 2 ? Math.round(route.slice(1).reduce((s, p, i) => s + trajKm(route[i], p), 0)) : 0;
    const label = (this.types[it.type] || this.types.general || {}).label || 'Ціль';
    this.panel.style.setProperty('--c', v.color);
    this.panel.innerHTML = `<div class="route-head"><span class="route-badge">Маршрут</span><b>${esc(label)}${it.count ? ' ×' + it.count : ''}</b>
      <button type="button" class="route-close" aria-label="Закрити">✕</button></div>
      <div class="route-sub">${route.length ? `${route.length} ${route.length === 1 ? 'точка' : route.length < 5 ? 'точки' : 'точок'}` : 'позиції невідомі'}${km ? ' · пройдено ≈' + km + ' км' : ''}${it.launch ? '' : ' · точка вильоту невідома'}</div>
      <ol class="route-list">${rows.join('')}</ol>`;
    this.panel.querySelector('.route-close').onclick = () => this.hideRoute();
    this.panel.hidden = false;
    document.body.classList.add('route-open');
  }

  /** Зсунути значок на [dx, dy] px від справжньої точки (через відступи іконки — позицію Leaflet не чіпаємо). */
  shift(m, [dx, dy]) {
    const el = m.getElement(), a = m.options.icon.options.iconAnchor || [17, 17];
    if (!el) return;
    const base = m._amBase || [0, 0];
    // iconAnchor вже містить «базовий» зсув (17 - base); прибираємо його й ставимо новий
    el.style.marginLeft = (-(a[0] + base[0]) + dx) + 'px';
    el.style.marginTop = (-(a[1] + base[1]) + dy) + 'px';
    m._amShift = [dx, dy];
    const tip = m.getTooltip?.();
    if (tip) tip.options.offset = [dx, dy - 20];
  }

  style(type, it = null) {
    const v = this.types[type] || this.types.general;
    // цілі над Росією (шар «Росія») — свій синій колір, щоб не плутати із загрозами для України
    if (it && it.ru) return { ...v, ...(TRAJ_RU_NAMES[type] || TRAJ_RU_NAMES.drone), ...(TRAJ_RU_MODELS[it.modelKey] || {}), color: TRAJ_RU_COLOR };
    if (it && type === 'drone' && TRAJ_UA_MODELS[it.modelKey]) return { ...v, ...TRAJ_UA_MODELS[it.modelKey], color: v.mapColor || v.color };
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
    m.bindTooltip(glassTip({
      color, title: 'Точка запуску', sub: site.point.label,
      rows: [['launch', kinds], [['count', site.count > 1 ? `${site.count} цілей звідси` : '1 ціль'], ['clock', trajAgeText(site.last_at, now)]]]
    }), { ...GLASS, offset: [0, -12] });
    return m;
  }

  targetMarker(it, pos, heading, offset, opacity, now) {
    const v = this.style(it.type, it);
    const wrap = document.createElement('span');
    wrap.className = 'target-badge anim-' + it.type + (it.ru ? ' is-ru' : '') + ((it.sources || []).length >= 2 ? ' is-confirmed' : '') + (pos.role === 'target' ? ' is-course-only' : '')
      + (Number.isFinite(it.at_ms) && now - it.at_ms < 5 * 60000 ? ' is-fresh' : '')
      + (trajAgeShare(it.at_ms, now, it.type) >= 0.6 ? ' is-aging' : '');
    wrap.style.setProperty('--marker-color', v.color);
    wrap.style.opacity = opacity.toFixed(2);
    const nsrc = (it.sources || []).length;
    if (nsrc >= 2) {
      // «✓3» — про ціль незалежно повідомили 3 канали
      const conf = document.createElement('span');
      conf.className = 'target-conf';
      conf.textContent = '✓' + nsrc;
      conf.title = trajReliability(it);
      wrap.append(conf);
    }
    // «12′» — скільки хвилин тому було останнє повідомлення (лише коли ціль уже не свіжа)
    const ageMin = Number.isFinite(it.at_ms) ? Math.floor((now - it.at_ms) / 60000) : NaN;
    if (ageMin >= 10) {
      const age = document.createElement('span');
      age.className = 'target-age';
      age.textContent = ageMin >= 120 ? Math.floor(ageMin / 60) + 'г' : ageMin + '′';
      age.title = 'Останнє повідомлення ' + ageMin + ' хв тому';
      wrap.append(age);
    }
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
    tag.textContent = (it.ru ? v.short : (it.model || v.short) || '').toUpperCase();
    if (it.inferred) wrap.classList.add('is-inferred');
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
    // короткий варіант замість плашки, коли поруч тісно: лише скільки хвилин до цілі
    const brief = document.createElement('span');
    brief.className = 'target-brief';
    brief.textContent = sp && sp.eta ? '→ ' + sp.eta + ' хв' : '';
    wrap.append(brief);
    this.timers.push({ el: timer, start: it.started_ms });
    const cnt = document.createElement('span');
    cnt.className = 'target-count';
    cnt.dataset.own = it.count ? '×' + it.count : '';
    cnt.textContent = cnt.dataset.own;
    wrap.append(cnt);

    const m = L.marker([pos.lat, pos.lon], {
      pane: 'trajectoryMarkers', zIndexOffset: 200, keyboard: false,
      icon: L.divIcon({ className: 'target-badge-wrap', html: wrap, iconSize: [34, 34], iconAnchor: [17 - offset[0], 17 - offset[1]] })
    });
    const avia = ['tac_avia', 'mig31', 'strat_avia'].includes(it.type);
    const where = pos.role === 'target' ? `Курс на ${pos.label} · позиція невідома`
      : pos.role === 'launch' ? `Запуск: ${pos.label}` : pos.label + (it.inferred && !/орієнтовно/.test(pos.label) ? ' (орієнтовно)' : '');
    const course = it.target && pos !== it.target
      ? (it.target.role === 'strike' ? 'Пуски по: ' + it.target.label
        : it.target.role === 'projected' ? 'Напрямок: ' + (it.direction || it.target.label) : 'Курс на ' + it.target.label)
      : '';
    const z = impactZone(it, now);
    const glyph = this.icon ? this.icon(v.icon, '') : null;
    m.bindTooltip(glassTip({
      color: v.color, glyph,
      title: (it.model ? it.model + ' · ' : '') + v.label,
      sub: [it.count ? `${it.count} шт.` : '', it.sources.length ? (it.sources.length > 1 ? `${it.sources.length} канали: ` : 'канал ') + it.sources.map(x => '@' + x).join(' ') : ''].filter(Boolean).join(' · '),
      rows: [
        ['pin', where],
        course ? [it.target.role === 'strike' ? 'zone' : 'target', course] : null,
        it.launch && pos !== it.launch ? ['launch', 'Звідки: ' + it.launch.label] : null,
        [['clock', 'виявлено ' + trajClock(it.started_ms)], ['timer', trajDuration(now - it.started_ms)]],
        sp ? [['speed', `${sp.measured ? '' : '≈'}${sp.kmh} км/год`], ['target', sp.eta ? `до цілі ~${sp.eta} хв` : (sp.measured ? 'виміряна' : 'типова')]] : null,
        z ? ['zone', `ураження ≈${z.coreKm.toFixed(1)} км · відхилення до ${z.outerKm.toFixed(0)} км` +
          (z.factor > 1.08 ? ' (ширше: ціль далеко / давно без оновлень)' : z.factor < 0.92 ? ' (уточнено: ціль близько)' : '')] : null,
        this.myEta ? this.myEta(it) : null,
        ['radio', trajReliability(it) + ' · оновлено ' + trajAgeText(it.at_ms, now) + (Number.isFinite(it.at_ms) ? ' (' + trajClock(it.at_ms) + ')' : '')],
      ],
      note: avia && it.inferred ? 'Позиція літака орієнтовна: за напрямком пусків'
        : it.ru ? 'Дані російських моніторингових каналів — не перевірені' : '',
      quote: it.snippet ? '«' + it.snippet + '»' : ''
    }), { ...GLASS, offset: [offset[0], offset[1] - 20] });
    return m;
  }

  /** Кола ймовірного ураження й відхилення; однакові цілі одного типу об'єднуються в одну зону. */
  drawZones(items, now) {
    const groups = new Map();
    for (const it of items) {
      const z = impactZone(it, now);
      if (!z) continue;
      const key = it.type + '|' + it.target.lat.toFixed(2) + ',' + it.target.lon.toFixed(2);
      const g = groups.get(key) || { it, z, n: 0, fresh: -Infinity };
      g.n += it.count || 1;
      g.fresh = Math.max(g.fresh, it.at_ms);
      groups.set(key, g);
    }
    for (const { it, z, fresh } of groups.values()) {
      const v = this.style(it.type, it);
      const op = trajAgeOpacity(fresh, now, it.type);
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
    if (typeof CAPTURE !== 'undefined' && CAPTURE) return false;   // запис кадрів для бота: кадри вже інтерпольовані
    return !document.hidden && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      && !this.map.getContainer().classList.contains('no-zone-pulse') && !document.documentElement.classList.contains('eco');
  }

  addMover(it, from, to, heading) {
    const v = this.style(it.type, it);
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

  /* ---- Плавне переміщення цілей між оновленнями (замість стрибків) ---- */
  startGlides(list) {
    this.glides = list;
    if (!list.length) return;
    this.leaders.clearLayers();               // виноски перерахуються, коли піктограми долетять
    const t0 = performance.now();
    for (const g of list) g.t0 = t0;
    const step = now => {
      if (this.glides !== list) return;        // нове оновлення перервало анімацію
      let left = 0;
      for (const g of list) {
        const f = Math.min(1, (now - g.t0) / g.dur);
        const e = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;   // ease-in-out
        const { p, i } = trajAlong(g.pts, e);
        g.mk.setLatLng(p);
        g.passed?.setLatLngs([...g.prefix, ...g.pts.slice(0, i), p]);
        if (g.course) g.course.setLatLngs([p, g.courseTo]);
        if (f < 1) left++;
      }
      if (left) requestAnimationFrame(step);
      else { this.glides = []; this.declutter(); }
    };
    requestAnimationFrame(step);
  }

  syncLoop() {
    const run = this.motionAllowed() && this.movers.length > 0;
    for (const m of this.movers) m.box.hidden = !run;
    if (run && !this.raf) this.raf = requestAnimationFrame(n => this.frame(n));
    else if (!run && this.raf) { cancelAnimationFrame(this.raf); this.raf = null; }
  }

  /** Перемальовує шар лише коли змінилися дані, фільтр або минула хвилина. */
  /** Перелетіти до цілі (клік по піктограмі в панелі «Цілі»): наблизити, підсвітити, показати підказку. */
  focus(id) {
    const mk = this.markerById && this.markerById.get(id);
    if (!mk) return false;
    this.focusId = id;
    this.focusAt = Date.now();
    const ll = mk.getLatLng();
    const zoom = Math.max(this.map.getZoom(), 9);
    this.map.once('moveend', () => {
      const cur = this.markerById.get(id);        // за час польоту шар міг перемалюватися
      if (cur) this.highlight(cur);
    });
    this.map.flyTo(ll, zoom, { duration: 0.7 });
    return true;
  }

  highlight(mk) {
    const el = mk.getElement && mk.getElement();
    const badge = el && el.querySelector('.target-badge');
    if (badge) {
      badge.classList.remove('is-focus');
      void badge.offsetWidth;
      badge.classList.add('is-focus');
    }
    if (mk.getTooltip()) mk.openTooltip();
  }

  update(rawList, { filter = 'all', offline = false, now = Date.now() } = {}) {
    const items = offline ? [] : (Array.isArray(rawList) ? rawList : [])
      .map(t => normalizeTrajectory(t, this.validType))
      .filter(t => t && trajMatchesFilter(t, filter) && !(now - t.at_ms > TRAJ_TTL_MS));

    const signature = JSON.stringify([offline, filter, this.showZones, Math.floor(now / 60000), items.map(t => [t.id, t.at_ms])]);
    if (signature === this.signature) return this.stats;
    // де піктограми зараз на екрані (зокрема посеред анімації) — звідти й полетять до нових позицій
    const prevPos = new Map();
    for (const [id, mk] of this.markerById || []) { const ll = mk.getLatLng(); prevPos.set(id, { lat: ll.lat, lon: ll.lng }); }
    const glides = [];
    const glideOn = this.motionAllowed() && !document.hidden;
    this.markerById = new Map();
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
      const v = this.style(it.type, it);
      const opacity = trajAgeOpacity(it.at_ms, now, it.type);
      const line = { pane: 'trajectoryLines', renderer: this.renderer, color: v.color, interactive: false, lineCap: 'round', lineJoin: 'round' };

      // Пройдений шлях: запуск → поточна позиція.
      const route = trajRoute(it);
      const prev = glideOn && pos === it.current ? prevPos.get(it.id) : null;
      const moveKm = prev ? trajKm(prev, pos) : 0;
      const glide = prev && moveKm > 0.3 && moveKm < 400 ? { ...trajMovePath(prev, route, pos), km: moveKm } : null;
      let passedLine = null, courseLine = null, courseTo = null;
      if (route.length >= 2) {
        passedLine = L.polyline(glide ? [...glide.prefix, glide.pts[0]] : route.map(p => [p.lat, p.lon]),
          { ...line, weight: 3, opacity: 0.85 * opacity, className: 'traj-passed' }).addTo(this.group);
        for (const p of route.slice(1, -1))   // проміжні повідомлені точки
          L.circleMarker([p.lat, p.lon], { pane: 'trajectoryLines', renderer: this.renderer, interactive: false, radius: 2.5,
            color: v.color, weight: 1, fillColor: v.color, fillOpacity: 0.9 * opacity, opacity: 0.9 * opacity }).addTo(this.group);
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
        const strike = it.target.role === 'strike';   // напрямок пусків КАБ з літака — не політ самого літака
        courseLine = L.polyline([[from.lat, from.lon], [to.lat, to.lon]],
          { ...line, weight: strike ? 2 : 2.5, opacity: 0.9 * opacity, className: strike ? 'traj-strike' : 'traj-course' }).addTo(this.group);
        courseTo = [to.lat, to.lon];
        this.group.addLayer(this.arrowHead(to, heading, v.color, opacity));
        if (opacity > 0.5 && !strike) this.addMover(it, from, to, heading);
      } else if (it.launch && it.current) {
        heading = this.screenAngle(it.launch, it.current);
      }

      const mk = this.targetMarker(it, pos, heading, offsets[i], opacity, now);
      if (glide) {
        mk.setLatLng(glide.pts[0]);
        glides.push({ mk, pts: glide.pts, prefix: glide.prefix, passed: passedLine, course: from === it.current ? courseLine : null, courseTo,
          dur: Math.min(3200, 1400 + glide.km * 12) });
      }
      mk._amBase = offsets[i];
      mk._amItem = it;
      mk._amPri = trajPriority(it, now);
      mk.on('click', e => {
        L.DomEvent.stop(e);
        const st = mk._amStack;
        if (st && st.length > 1) {         // стопка: наблизити, щоб цілі розійшлися
          const z = this.map.getZoom();
          this.map.flyToBounds(L.latLngBounds(st.map(m => m.getLatLng())).pad(0.4),
            { maxZoom: Math.max(z + 2, TRAJ_STACK_MAX_ZOOM), duration: 0.6 });
          return;
        }
        this.showRoute(it.id);
      });
      this.markerById.set(it.id, mk);
      this.group.addLayer(mk);
      if (this.focusId === it.id && now - this.focusAt < 8000) this.highlight(mk);
    });

    this.stats = { targets: items.length, launches: sites.length };
    this.itemsById = new Map(items.map(it => [it.id, it]));
    this.declutter();
    this.startGlides(glides);
    if (this.routeId) this.showRoute(this.routeId, { refresh: true });
    this.syncLoop();
    return this.stats;
  }
}

if (typeof module !== 'undefined') module.exports = { trajMovePath, trajAlong, trajPriority, trajClusters, trajStacks, trajRoute, normalizeTrajectory, groupLaunchSites, trajMatchesFilter, trajAgeOpacity, impactZone, IMPACT_ZONES };
