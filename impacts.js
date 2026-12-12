'use strict';
/*
 * Вибухи, влучання та робота ППО з повідомлень каналів («💥 Суми — вибухи», «Приліт в Одесі», «Гучно»).
 * Дані — поле `impacts` API: {kind: hit|blast|pvo, label, lat, lon, radius_km, precision, cause, reports, sources, at_ms, updated_ms}.
 * precision: place — названо місце; channel — «Вибух» у міському каналі (місто каналу); region — лише область.
 */
const IMPACT_KINDS = {
  hit: { label: 'Влучання / приліт', color: '#ff3b1f', short: 'ВЛУЧАННЯ' },
  blast: { label: 'Вибухи', color: '#ff8a1f', short: 'ВИБУХИ' },
  pvo: { label: 'Працює ППО', color: '#38bdf8', short: 'ППО' },
  power: { label: 'Аварійне відключення світла', color: '#facc15', short: 'БЕЗ СВІТЛА' },
  power_sched: { label: 'Графіки погодинних відключень', color: '#a3a3a3', short: 'ГПВ' },
};
const IMPACT_TTL_BY_KIND = { power: 6 * 3600 * 1000, power_sched: 14 * 3600 * 1000 };   // знеструмлення тримається годинами
const impactTtl = it => IMPACT_TTL_BY_KIND[it.kind] || IMPACT_TTL_MS;
const IMPACT_TTL_MS = 45 * 60 * 1000;
const IMPACT_LABEL_RANK = { hit: 5, blast: 4, pvo: 3, power: 2, power_sched: 1 };

/** Чий підпис лишати, коли підписи перекриваються: влучання > вибухи > ППО > світло > ГПВ, далі — свіжіше. */
function impactLabelPriority(it, now) {
  const ageMin = Math.max(0, (now - (it.updated_ms || 0)) / 60000);
  return (IMPACT_LABEL_RANK[it.kind] || 0) * 10000 + (it.intercept ? 500 : 0) - Math.min(ageMin, 9999) + Math.min(it.reports || 0, 50);
}

const IMPACT_SVG = {
  // багатопроменевий спалах + ядро + уламки
  burst: `<svg viewBox="0 0 40 40" aria-hidden="true"><path class="ib-outer" d="M20 1.5l3.4 9.2 8.4-5-2.6 9.4 9.3.4-7.6 5.7 7.2 6.1-9.5.3 2.3 9.3-8.1-5.4-3 9.1-3.4-9.1-8 5.6 2.1-9.4-9.4-.1 7.4-6-7.6-5.5 9.3-.6-2.8-9.3 8.6 5Z"/><path class="ib-inner" d="M20 9l2.4 6.1 5.8-3-2.1 6.2 6.3 1.6-6 2.6 3.7 5.3-6.3-1.1-.5 6.5-3.3-5.6-3.6 5.4-.3-6.5-6.4.9 3.9-5.1-5.8-2.8 6.4-1.4-1.9-6.3 5.7 3.2Z"/><circle class="ib-core" cx="20" cy="20.5" r="4.2"/><path class="ib-debris" d="M6 8l2.5 2.5M33.5 7.5 31 10M35 31l-2.6-2M5 32l2.8-2.2"/></svg>`,
  // ППО: спалах у повітрі + сегмент «щита»
  // знеструмлення: блискавка в жовтому колі
  power: `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16" fill="#111827" stroke="#facc15" stroke-width="2.5"/><path d="M22.5 6 11 22.5h7.5L16.5 34 29 16.5h-7.6Z" fill="#facc15" stroke="#78350f" stroke-width="1"/></svg>`,
  // графіки: годинник + блискавка
  power_sched: `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="15" fill="#111827" stroke="#a3a3a3" stroke-width="2.2"/><path d="M20 9.5V20l6 4" fill="none" stroke="#e5e5e5" stroke-width="2.2" stroke-linecap="round"/><path d="M29 18.5 23.5 27h3.7l-1.4 6.5 6.2-9h-3.8Z" fill="#facc15" stroke="#78350f" stroke-width=".8"/></svg>`,
  pvo: `<svg viewBox="0 0 40 40" aria-hidden="true"><path class="ib-outer" d="M20 4l2.6 7.3 6.9-3.6-2.4 7.4 7.7 1-6.8 4.1 5.3 5.6-7.6-.5.4 7.7-5.1-5.9-5.4 5.7.6-7.7-7.6.3 5.5-5.4-6.7-4.3 7.7-.8-2.2-7.5 6.8 3.8Z"/><circle class="ib-core" cx="20" cy="19.5" r="4"/><path class="ib-shield" d="M20 25.5c4.2 1.2 7.5 1.2 10-.2v3.6c0 3.4-4.2 6.4-10 8.1-5.8-1.7-10-4.7-10-8.1v-3.6c2.5 1.4 5.8 1.4 10 .2Z"/></svg>`,
};

// Зенітна ракета (носом угору), для анімації пострілу ППО
const SAM_SVG = `<svg viewBox="0 0 16 24" aria-hidden="true"><path d="M8 1c1.4 1.3 2 3 2 4.8V17H6V5.8C6 4 6.6 2.3 8 1Z" fill="#dcfce7" stroke="#14532d" stroke-width=".8"/><path d="M6 13.5 3.4 17.2v1.4L6 17.4M10 13.5l2.6 3.7v1.4L10 17.4M6 7.4 4.8 9.2M10 7.4l1.2 1.8" fill="none" stroke="#22c55e" stroke-width="1.2" stroke-linecap="round"/><path d="M6.8 17.4 8 23l1.2-5.6Z" fill="#fde047"/></svg>`;
// Мі-8, вид згори (носом угору): фюзеляж, підвісні баки, хвостова балка. Гвинт — окремий шар, що крутиться
const HELI_SVG = `<svg viewBox="0 0 60 100" aria-hidden="true"><g stroke="#10150c" stroke-width="1" stroke-linejoin="round"><path d="M27.6 56h4.8L31.6 91h-3.2Z" fill="#6b7350"/><path d="M21 82.5h18l-1.5 4.2h-15Z" fill="#59613f"/><path d="M29 86h2l.6 10h-3.2Z" fill="#59613f"/><path d="M33.4 90v9" stroke="#c9cfae" stroke-width="1.3" stroke-linecap="round"/><rect x="17.6" y="34" width="5.6" height="20" rx="2.6" fill="#59613f"/><rect x="36.8" y="34" width="5.6" height="20" rx="2.6" fill="#59613f"/><path d="M30 8c5.4 0 8 4.6 8 10.500V48c0 6-3 11.500-8 11.500S22 54 22 48V18.500C22 12.600 24.600 8 30 8Z" fill="#7d8660"/></g><path d="M22.500 27c4-2 7 1 8.500 4s-2 6-4.500 5.500-3 3-4 2.500ZM37.500 41c-4-.5-6.500 2-6 5s4 3.500 3.500 7.500c1.800-2 2.500-4 2.500-6Z" fill="#454d31"/><path d="M24 17.500C24.200 12.500 26.500 10 30 10s5.800 2.500 6 7.500l-3.200 2h-5.600Z" fill="#8fd3ee" stroke="#10150c" stroke-width=".8"/><path d="M30 10v9.500" stroke="#10150c" stroke-width=".8"/><rect x="25.600" y="25" width="3.700" height="10" rx="1.600" fill="#3a4129"/><rect x="30.700" y="25" width="3.700" height="10" rx="1.600" fill="#3a4129"/><path d="M28.100 66h3.800l-.1 3h-3.600Z" fill="#38bdf8"/><path d="M28.200 69h3.600l-.1 3h-3.400Z" fill="#fde047"/></svg>`;
const ROTOR_SVG = `<svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="38" fill="#e5e7eb" fill-opacity=".07" stroke="#e5e7eb" stroke-opacity=".22" stroke-width=".8"/><g stroke="#e8ecd8" stroke-opacity=".5" stroke-width="1.8" stroke-linecap="round"><path d="M40 40V2.500M40 40 75.700 28.400M40 40 62 70.300M40 40 18 70.300M40 40 4.300 28.400"/></g><circle cx="40" cy="40" r="3.600" fill="#1c2114" stroke="#c9cfae"/></svg>`;
// сектори вогню бортових стрільців — праворуч і ліворуч
const SECTOR_SVG = `<svg viewBox="0 0 150 150" aria-hidden="true"><g fill="#f59e0b" fill-opacity=".17" stroke="#fbbf24" stroke-opacity=".55" stroke-width="1"><path d="M84 68 131.700 30.700A72 72 0 0 1 131.700 119.300L84 82A11 11 0 0 0 84 68Z"/><path d="M66 68 18.300 30.700A72 72 0 0 0 18.300 119.300L66 82A11 11 0 0 1 66 68Z"/></g></svg>`;
const HELI_TYPES = new Set(['drone', 'jet_uav', 'recon', 'molniya']);   // по «Шахедах» і літакових БпЛА; ракети й КАБ — зенітна ракета
const HELI_MAX = 5;                                          // одночасно на карті, щоб не захаращувати
const HELI_LOOP_MS = 9000;
const PVO_LINK_MS = 15 * 60 * 1000;   // постріли малюємо лише для свіжих повідомлень про ППО
const PVO_REACH_KM = 50;

function geoKm(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Ціль, по якій працює ППО: збита — сама подія, інакше найближча активна в межах PVO_REACH_KM. */
function pvoGoal(it, targets, types = {}) {
  if (it.intercept) return { lat: it.lat, lon: it.lon, type: it.cause, label: (types[it.cause] || {}).label || 'ціль', next: it.toward };
  let goal = null, best = Infinity;
  for (const t of targets) {
    const d = geoKm(it, t);
    if (d < best && d <= PVO_REACH_KM) { best = d; goal = t; }
  }
  return goal;
}

/** Біля яких подій ППО малювати Мі-8: найсвіжіші, лише по дронах над Україною, по одному на ціль → Map(подія → ціль). */
function pickHelis(items, targets, types, now) {
  const out = new Map(), seen = new Set();
  const fresh = items.filter(it => it.kind === 'pvo' && !it.ru && now - it.updated_ms <= PVO_LINK_MS)
    .sort((a, b) => b.updated_ms - a.updated_ms);
  for (const it of fresh) {
    if (out.size >= HELI_MAX) break;
    const goal = pvoGoal(it, targets, types);
    if (!goal || !HELI_TYPES.has(goal.type)) continue;
    const key = goal.lat.toFixed(2) + ',' + goal.lon.toFixed(2);
    if (seen.has(key)) continue;
    seen.add(key);
    out.set(it, goal);
  }
  return out;
}

function impactClean(raw, validType) {
  if (!raw || typeof raw !== 'object' || !IMPACT_KINDS[raw.kind]) return null;
  const lat = Number(raw.lat), lon = Number(raw.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const at = Number(raw.at_ms), upd = Number(raw.updated_ms);
  const str = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : '');
  return {
    id: str(raw.id, 80) || `${raw.kind}:${lat.toFixed(3)},${lon.toFixed(3)}`,
    kind: raw.kind,
    label: str(raw.label, 80) || '—',
    lat, lon,
    radius_km: Number.isFinite(Number(raw.radius_km)) ? Math.min(Math.max(Number(raw.radius_km), 0.5), 60) : 2,
    precision: ['place', 'channel', 'region'].includes(raw.precision) ? raw.precision : 'place',
    cause: raw.cause && validType ? validType(raw.cause) : null,
    reports: Number.isFinite(Number(raw.reports)) ? Math.max(1, Math.min(99, Number(raw.reports))) : 1,
    sources: Array.isArray(raw.sources) ? raw.sources.filter(x => typeof x === 'string').map(x => x.replace(/[^\w]/g, '').slice(0, 40)).slice(0, 6) : [],
    snippet: str(raw.snippet, 160),
    // ГПВ: розклад по чергах { 'YYYY-MM-DD': { queues: { '1.1': [[хв, хв], ...] } } }
    schedules: raw.kind === 'power_sched' && raw.schedules && typeof raw.schedules === 'object' ? raw.schedules : null,
    // перехоплення конкретної цілі каналу («мінус», «збили»): ціль і куди вона летіла
    intercept: raw.intercept === true,
    ru: raw.country === 'RU',
    toward: raw.toward && Number.isFinite(Number(raw.toward.lat)) && Number.isFinite(Number(raw.toward.lon))
      ? { lat: Number(raw.toward.lat), lon: Number(raw.toward.lon), label: str(raw.toward.label, 60) } : null,
    count: Number.isFinite(Number(raw.count)) ? Math.max(1, Math.min(50, Number(raw.count))) : 1,
    at_ms: Number.isFinite(at) ? at : NaN,
    updated_ms: Number.isFinite(upd) ? upd : (Number.isFinite(at) ? at : NaN),
  };
}

class ImpactLayer {
  constructor(map, { types = {} } = {}) {
    this.map = map;
    this.types = types;
    this.visible = true;
    this.signature = '';
    this.labels = [];
    map.createPane('impactMarkers');
    map.getPane('impactMarkers').style.zIndex = 636;   // над бейджами статусів, під цілями (640)
    map.createPane('impactAreas');
    map.getPane('impactAreas').style.zIndex = 424;
    map.getPane('impactAreas').style.pointerEvents = 'none';
    this.renderer = L.svg({ pane: 'impactAreas', padding: 0.3 });
    this.group = L.layerGroup().addTo(map);
    this.shots = [];
    this.raf = null;
    this.lastFrame = 0;
    setInterval(() => this.tickLabels(), 30000);
    document.addEventListener('visibilitychange', () => this.syncLoop());
    new MutationObserver(() => this.syncLoop()).observe(map.getContainer(), { attributes: true, attributeFilter: ['class'] });
    // підписи, що налізають один на одного, ховаємо (лишається піктограма; деталі — у підказці)
    map.on('zoomend moveend', () => this.declutterLabels());
    window.addEventListener('resize', () => this.declutterLabels());
  }

  /**
   * Підписи подій («09:34 ВИБУХИ», «ГПВ – без світла» …) не повинні лягати один на одного й на чужі піктограми.
   * Йдемо від найважливішої події: якщо її підпис перекриває вже показаний підпис або піктограму іншої
   * події — ховаємо його. Викликається до розстановки цілей (trajectories.js враховує видимі підписи).
   */
  declutterLabels() {
    const map = this.map, cont = map.getContainer();
    const ms = [];
    this.group.eachLayer(l => { if (l._amImpact && l.getElement()) ms.push(l); });
    for (const m of ms) m.getElement().querySelector('.impact')?.classList.remove('is-quiet');
    if (cont.classList.contains('traj-compact') || !ms.length) return;
    const box = cont.getBoundingClientRect();
    const rel = el => { const r = el.getBoundingClientRect(); return { l: r.left - box.left, t: r.top - box.top, r: r.right - box.left, b: r.bottom - box.top }; };
    const hit = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    // перешкоди — уже показані підписи й піктограми важливіших подій (важливий підпис може лягти
    // на піктограму менш важливої події, але не навпаки)
    const kept = [];
    const now = Date.now();
    ms.sort((a, b) => impactLabelPriority(b._amImpact, now) - impactLabelPriority(a._amImpact, now));
    for (const m of ms) {
      const burst = m.getElement().querySelector('.impact-burst');
      if (burst && burst.offsetWidth) kept.push({ ...rel(burst), own: m });
      const label = m.getElement().querySelector('.impact-label');
      if (!label || !label.offsetWidth) continue;
      const r = rel(label);
      if (r.r < 0 || r.b < 0 || r.l > box.width || r.t > box.height) continue;
      const pad = { l: r.l - 2, t: r.t - 2, r: r.r + 2, b: r.b + 2 };
      if (kept.some(q => q.own !== m && hit(pad, q))) m.getElement().querySelector('.impact').classList.add('is-quiet');
      else kept.push({ ...r, own: m });
    }
  }

  setVisible(on) { this.visible = Boolean(on); this.signature = ''; }

  ageText(ms, now) {
    const min = Math.max(0, Math.round((now - ms) / 60000));
    return min < 1 ? 'щойно' : `${min} хв тому`;
  }

  tickLabels() {
    const now = Date.now();
    for (const l of this.labels) l.el.textContent = this.ageText(l.at, now);
  }

  tooltip(it, now) {
    const k = IMPACT_KINDS[it.kind];
    const g = document.createElement('span');
    g.className = 'gt-burst';
    g.innerHTML = (IMPACT_SVG[it.kind] || IMPACT_SVG.burst);
    const heli = it.heli ? 'Гвинтокрил на карті умовний: чим саме працювала ППО, у повідомленні не вказано' : '';
    const note = it.precision === 'channel' ? 'Місце не названо — показано місто каналу'
      : it.precision === 'region' ? 'Названо лише область — точне місце невідоме' : '';
    const cause = it.kind === 'power' || it.kind === 'power_sched' ? '' : it.ru ? (it.cause === 'missile' ? 'ракетний удар' : 'атака БпЛА')
      : it.cause ? ((this.types[it.cause] || {}).label || it.cause) : '';
    return glassTip({
      color: it.intercept ? '#22c55e' : k.color, glyph: g,
      title: it.intercept ? 'Ціль збито (ППО)' : k.label, sub: it.label,
      rows: [
        it.intercept ? ['target', (it.count > 1 ? it.count + '× ' : '') + (cause || 'ціль') + (it.toward ? ' · летіла на ' + it.toward.label : '')]
          : cause ? ['info', 'ймовірно від: ' + cause] : null,
        [['clock', 'перше о ' + trajClock(it.at_ms)], ['timer', this.ageText(it.updated_ms, now)]],
        ['radio', `${it.reports} повідомл.` + (it.sources.length ? ' · ' + it.sources.slice(0, 3).map(s => '@' + s).join(' ') : '')],
      ],
      note: [note, heli].filter(Boolean).join('. ') || (it.ru ? 'Над Росією · за повідомленнями каналів' : ''), quote: it.snippet ? '«' + it.snippet + '»' : ''
    });
  }

  marker(it, now) {
    const k = IMPACT_KINDS[it.kind];
    const age = now - it.updated_ms;
    const opacity = Math.max(0.35, 1 - 0.65 * Math.min(1, age / impactTtl(it)));
    const big = it.kind === 'hit' ? 46 : it.kind === 'blast' ? 40 : 34;
    const wrap = document.createElement('span');
    wrap.className = `impact impact-${it.kind}` + (it.intercept ? ' is-intercept' : '') + (it.ru ? ' is-ru' : '') + (age < 3 * 60000 ? ' is-new' : age < 12 * 60000 ? ' is-recent' : ' is-old')
      + (it.precision !== 'place' ? ' is-vague' : '');
    wrap.style.setProperty('--impact-color', k.color);
    wrap.style.setProperty('--impact-size', big + 'px');
    wrap.style.opacity = opacity.toFixed(2);
    for (const cls of ['impact-wave', 'impact-wave w2', 'impact-glow', 'impact-sparks']) {
      const s = document.createElement('span');
      s.className = cls;
      wrap.append(s);
    }
    if (it.intercept && it.cause && typeof iconNode === 'function') {
      // збита ціль: її піктограма, перекреслена
      const kill = document.createElement('span');
      kill.className = 'impact-kill';
      kill.style.setProperty('--kill-color', (this.types[it.cause] || {}).mapColor || (this.types[it.cause] || {}).color || '#f87171');
      kill.append(iconNode(it.cause, ''));
      wrap.append(kill);
    }
    const burst = document.createElement('span');
    burst.className = 'impact-burst';
    burst.innerHTML = (IMPACT_SVG[it.kind] || IMPACT_SVG.burst);
    wrap.append(burst);
    if (it.reports > 1) {
      const n = document.createElement('span');
      n.className = 'impact-count';
      n.textContent = '×' + it.reports;
      wrap.append(n);
    }
    const label = document.createElement('span');
    label.className = 'impact-label';
    const t = document.createElement('b');
    const short = it.intercept ? 'ЗБИТО' + (it.cause && this.types[it.cause] && this.types[it.cause].short ? ' · ' + this.types[it.cause].short : '') : k.short;
    const ps = it.kind === 'power_sched' && it.schedules && typeof psMarkerLabel === 'function' ? psMarkerLabel(it) : null;
    t.textContent = ps ? ps.text : (typeof trajClock === 'function' ? trajClock(it.at_ms) : '') + ' ' + short;
    if (ps) wrap.classList.toggle('ps-off-now', ps.off);
    const ago = document.createElement('span');
    ago.textContent = this.ageText(it.updated_ms, now);
    this.labels.push({ el: ago, at: it.updated_ms });
    label.append(t, ago);
    wrap.append(label);
    const m = L.marker([it.lat, it.lon], {
      pane: 'impactMarkers', keyboard: false, zIndexOffset: it.kind === 'hit' ? 50 : 0,
      icon: L.divIcon({ className: 'impact-wrap', html: wrap, iconSize: [big, big], iconAnchor: [big / 2, big / 2] })
    });
    m._amImpact = it;
    if (it.kind === 'power_sched' && it.schedules && typeof psScheduleBlock === 'function') {
      // ГПВ: діаграма годин зі світлом / без і смуги доби для кожної черги; клік — вибір своєї черги
      const build = picker => {
        const src = it.sources.length ? ' · @' + it.sources[it.sources.length - 1] : '';
        const tip = glassTip({ color: '#facc15', glyph: (() => { const g = document.createElement('span'); g.className = 'gt-burst'; g.innerHTML = IMPACT_SVG.power_sched; return g; })(),
          title: 'Графіки погодинних відключень', sub: it.label,
          rows: [['radio', 'оновлено о ' + trajClock(it.updated_ms) + src]] });
        tip.classList.add('gt-wide');
        tip.querySelector('.gt-quote')?.remove();
        tip.append(psScheduleBlock(it, { withPicker: picker, onPick: () => { this.signature = ''; m.closePopup(); this.onRedraw?.(); } }));
        return tip;
      };
      // висока підказка — збоку від піктограми (над нею не вміщується біля верхнього краю карти)
      m.bindTooltip(() => build(false), { ...GLASS, className: 'glass-tip glass-wide', direction: 'auto', offset: [big / 2, 0] });
      m.bindPopup(() => build(true), { className: 'glass-popup', maxWidth: 380, minWidth: 300, closeButton: true, autoPan: true });
      m.on('popupopen', () => m.closeTooltip());
    } else {
      m.bindTooltip(this.tooltip(it, now), { ...GLASS, offset: [0, -big / 2] });
    }
    return m;
  }

  /** Позиції активних цілей (там, де стоїть їхня піктограма). */
  targetPositions(targets, validType) {
    if (typeof normalizeTrajectory !== 'function') return [];
    return (Array.isArray(targets) ? targets : []).map(t => normalizeTrajectory(t, validType)).filter(Boolean)
      .map(t => {
        const pos = t.current || t.target || t.launch;
        const next = t.current && t.target ? t.target : null;   // куди летить — звідти й зустрічає ППО
        return { ...pos, type: t.type, label: (this.types[t.type] || {}).label || t.type, next };
      })
      .filter(p => Number.isFinite(p.lat) && p.role !== 'launch');
  }

  /* ---- Мі-8 поруч із дроном: сектори вогню й черги. Лише ілюстрація — реальних гвинтокрилів у даних немає.
     Уся сцена — один маркер, рухається CSS-анімацією transform/opacity (без requestAnimationFrame). ---- */
  addHeli(it, goal, now) {
    let deg = -50;                                           // курс невідомий — умовно на північний захід
    if (goal.next && geoKm(goal, goal.next) > 1) {
      const a = this.map.project([goal.lat, goal.lon], 0), b = this.map.project([goal.next.lat, goal.next.lon], 0);
      deg = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI + 90;
    }
    const scene = document.createElement('span');
    scene.className = 'heli-scene' + (it.intercept ? ' is-pass' : ' is-escort');
    scene.style.setProperty('--course', deg.toFixed(1) + 'deg');
    // летить з протилежного від піктограми «ППО» боку, щоб не ховатися під нею (у збитої цілі підпис знизу — летить згори)
    const g = this.map.project([goal.lat, goal.lon], 0), e = this.map.project([it.lat, it.lon], 0), dy = it.intercept ? 1 : e.y - g.y, rad = deg * Math.PI / 180;
    if ((e.x - g.x) * Math.cos(rad) + dy * Math.sin(rad) < 0) scene.style.setProperty('--side', '-1');
    // фаза від годинника: після перемальовування шару рух продовжується, а не починається спочатку
    scene.style.setProperty('--phase', -(now % (HELI_LOOP_MS * 2)) + 'ms');
    scene.innerHTML = '<span class="heli-unit"><span class="heli-sector">' + SECTOR_SVG + '</span><span class="heli-fire"><i></i></span>'
      + '<span class="heli-body">' + HELI_SVG + '</span><span class="heli-rotor">' + ROTOR_SVG + '</span></span>'
      + (it.intercept ? '<span class="heli-hit"></span>' : '');
    this.group.addLayer(L.marker([goal.lat, goal.lon], {
      pane: 'impactMarkers', interactive: false, keyboard: false, zIndexOffset: -400,
      icon: L.divIcon({ className: 'heli-wrap', html: scene, iconSize: [0, 0], iconAnchor: [0, 0] })
    }));
  }

  /* ---- Постріли ППО: зелений пунктир від позиції ППО до цілі + ракета, що летить по ньому ---- */
  addShot(it, goal, now) {
    if (now - it.updated_ms > PVO_LINK_MS) return;
    // ціль поряд не відома — стріляємо в точку вибуху в повітрі
    const to = goal ? { lat: goal.lat, lon: goal.lon } : { lat: it.lat, lon: it.lon };
    // Позиція ППО умовна (~18 км від цілі): назустріч цілі з боку, куди вона летить,
    // інакше — з боку місця, де повідомили про ППО. Точне місце батареї невідоме.
    const SHOT_KM = 18;
    let ref = goal && goal.next ? goal.next : (geoKm(it, to) > 2 ? it : null);
    let dLat, dLon;
    if (ref) { dLat = ref.lat - to.lat; dLon = (ref.lon - to.lon) * Math.cos(to.lat * Math.PI / 180); }
    else { dLat = -0.6; dLon = -0.8; }
    const len = Math.hypot(dLat, dLon) || 1;
    const kmLat = SHOT_KM / 111, kmLon = SHOT_KM / (111 * Math.cos(to.lat * Math.PI / 180));
    const from = { lat: to.lat + dLat / len * kmLat, lon: to.lon + (dLon / len) * kmLon };
    L.polyline([[from.lat, from.lon], [to.lat, to.lon]], {
      pane: 'impactAreas', renderer: this.renderer, interactive: false, color: '#22c55e', weight: 2.2,
      opacity: 0.9, dashArray: '5 7', lineCap: 'round', className: 'pvo-line'
    }).addTo(this.group);
    // приціл перехоплення на цілі
    const ring = document.createElement('span');
    ring.className = 'pvo-intercept';
    this.group.addLayer(L.marker([to.lat, to.lon], {
      pane: 'impactMarkers', interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'pvo-intercept-wrap', html: ring, iconSize: [30, 30], iconAnchor: [15, 15] })
    }));
    // ракета
    const p1 = this.map.project([from.lat, from.lon], 0), p2 = this.map.project([to.lat, to.lon], 0);
    const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI + 90;
    const box = document.createElement('span');
    box.className = 'pvo-missile';
    box.innerHTML = SAM_SVG;
    box.firstElementChild.style.transform = `rotate(${ang.toFixed(1)}deg)`;
    const marker = L.marker([from.lat, from.lon], {
      pane: 'impactMarkers', interactive: false, keyboard: false, zIndexOffset: 300,
      icon: L.divIcon({ className: 'pvo-missile-wrap', html: box, iconSize: [16, 24], iconAnchor: [8, 12] })
    });
    this.group.addLayer(marker);
    if (goal) {
      const tip = glassTip({ color: '#22c55e', title: it.intercept ? 'Перехоплення' : 'Працює ППО', sub: it.label,
        rows: [['target', (it.intercept ? 'збито: ' : 'по цілі: ') + goal.label]],
        note: 'Позиція ППО умовна — місця батарей у повідомленнях немає' });
      L.polyline([[from.lat, from.lon], [to.lat, to.lon]], { pane: 'impactAreas', renderer: this.renderer, opacity: 0, weight: 14 })
        .bindTooltip(tip, { ...GLASS, sticky: true }).addTo(this.group);
    }
    this.shots.push({ marker, box, from, to, period: 2200, phase: Math.random() });
  }

  motionAllowed() {
    return !document.hidden && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      && !this.map.getContainer().classList.contains('no-zone-pulse');
  }

  frame(now) {
    this.raf = null;
    if (!this.motionAllowed() || !this.shots.length) return;
    if (now - this.lastFrame >= 33) {
      this.lastFrame = now;
      for (const s of this.shots) {
        const t = ((now / s.period) + s.phase) % 1;
        const e = t * t * (3 - 2 * t) * 0.15 + t * 0.85;   // легке прискорення на старті
        s.marker.setLatLng([s.from.lat + (s.to.lat - s.from.lat) * e, s.from.lon + (s.to.lon - s.from.lon) * e]);
        s.box.style.opacity = Math.min(1, t * 8, (1 - t) * 10).toFixed(2);
      }
    }
    this.raf = requestAnimationFrame(n => this.frame(n));
  }

  syncLoop() {
    const run = this.motionAllowed() && this.shots.length > 0;
    for (const s of this.shots) s.box.hidden = !run;
    if (run && !this.raf) this.raf = requestAnimationFrame(n => this.frame(n));
    else if (!run && this.raf) { cancelAnimationFrame(this.raf); this.raf = null; }
  }

  update(rawList, { filter = 'all', offline = false, now = Date.now(), validType, targets = [] } = {}) {
    const show = this.visible && !offline && (filter === 'all' || filter === 'impact');
    const items = show ? (Array.isArray(rawList) ? rawList : [])
      .map(r => impactClean(r, validType)).filter(it => it && now - it.updated_ms <= impactTtl(it))
      .sort((a, b) => a.updated_ms - b.updated_ms) : [];
    this.shown = items;   // для озвучення: лише те, що реально на карті
    const goals = items.some(i => i.kind === 'pvo') ? this.targetPositions(targets, validType) : [];
    const sig = JSON.stringify([show, Math.floor(now / 60000), items.map(i => [i.id, i.updated_ms, i.kind, i.reports]),
      goals.map(g => [g.lat.toFixed(3), g.lon.toFixed(3)])]);
    if (sig === this.signature) return items.length;
    this.signature = sig;
    this.group.clearLayers();
    this.labels = [];
    this.shots = [];
    const helis = pickHelis(items, goals, this.types, now);
    for (const it of items) {
      it.heli = helis.has(it);
      if (it.precision !== 'place' && it.kind !== 'power_sched') {
        // місце неточне — показуємо коло невизначеності
        L.circle([it.lat, it.lon], {
          pane: 'impactAreas', renderer: this.renderer, interactive: false, radius: it.radius_km * 1000,
          color: IMPACT_KINDS[it.kind].color, weight: 1.2, opacity: 0.5, fillOpacity: 0.04, dashArray: '2 6'
        }).addTo(this.group);
      }
      this.group.addLayer(this.marker(it, now));
      if (it.heli) this.addHeli(it, helis.get(it), now);
      else if (it.kind === 'pvo') this.addShot(it, pvoGoal(it, goals, this.types), now);
    }
    this.declutterLabels();
    this.syncLoop();
    return items.length;
  }
}

if (typeof module !== 'undefined') module.exports = { pvoGoal, pickHelis, impactClean, impactLabelPriority, IMPACT_KINDS, geoKm };
