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
};
const IMPACT_TTL_MS = 45 * 60 * 1000;

const IMPACT_SVG = {
  // багатопроменевий спалах + ядро + уламки
  burst: `<svg viewBox="0 0 40 40" aria-hidden="true"><path class="ib-outer" d="M20 1.5l3.4 9.2 8.4-5-2.6 9.4 9.3.4-7.6 5.7 7.2 6.1-9.5.3 2.3 9.3-8.1-5.4-3 9.1-3.4-9.1-8 5.6 2.1-9.4-9.4-.1 7.4-6-7.6-5.5 9.3-.6-2.8-9.3 8.6 5Z"/><path class="ib-inner" d="M20 9l2.4 6.1 5.8-3-2.1 6.2 6.3 1.6-6 2.6 3.7 5.3-6.3-1.1-.5 6.5-3.3-5.6-3.6 5.4-.3-6.5-6.4.9 3.9-5.1-5.8-2.8 6.4-1.4-1.9-6.3 5.7 3.2Z"/><circle class="ib-core" cx="20" cy="20.5" r="4.2"/><path class="ib-debris" d="M6 8l2.5 2.5M33.5 7.5 31 10M35 31l-2.6-2M5 32l2.8-2.2"/></svg>`,
  // ППО: спалах у повітрі + сегмент «щита»
  pvo: `<svg viewBox="0 0 40 40" aria-hidden="true"><path class="ib-outer" d="M20 4l2.6 7.3 6.9-3.6-2.4 7.4 7.7 1-6.8 4.1 5.3 5.6-7.6-.5.4 7.7-5.1-5.9-5.4 5.7.6-7.7-7.6.3 5.5-5.4-6.7-4.3 7.7-.8-2.2-7.5 6.8 3.8Z"/><circle class="ib-core" cx="20" cy="19.5" r="4"/><path class="ib-shield" d="M20 25.5c4.2 1.2 7.5 1.2 10-.2v3.6c0 3.4-4.2 6.4-10 8.1-5.8-1.7-10-4.7-10-8.1v-3.6c2.5 1.4 5.8 1.4 10 .2Z"/></svg>`,
};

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
    setInterval(() => this.tickLabels(), 30000);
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
    const box = document.createElement('div');
    box.className = 'traj-tip';
    const add = (tag, text) => { if (!text) return; const el = document.createElement(tag); el.textContent = text; box.append(el); };
    add('strong', IMPACT_KINDS[it.kind].label + ' · ' + it.label);
    if (it.precision === 'channel') add('div', 'Точне місце не названо — показано місто каналу');
    if (it.precision === 'region') add('div', 'Названо лише область — місце невідоме');
    if (it.cause) add('div', 'Ймовірна причина: ' + ((this.types[it.cause] || {}).label || it.cause));
    add('div', 'Перше повідомлення о ' + (typeof trajClock === 'function' ? trajClock(it.at_ms) : '') + ' · ' + this.ageText(it.updated_ms, now));
    add('div', 'Повідомлень: ' + it.reports + (it.sources.length ? ' · ' + it.sources.map(s => '@' + s).join(', ') : ''));
    if (it.snippet) add('div', '«' + it.snippet + '»');
    return box;
  }

  marker(it, now) {
    const k = IMPACT_KINDS[it.kind];
    const age = now - it.updated_ms;
    const opacity = Math.max(0.35, 1 - 0.65 * Math.min(1, age / IMPACT_TTL_MS));
    const big = it.kind === 'hit' ? 46 : it.kind === 'blast' ? 40 : 34;
    const wrap = document.createElement('span');
    wrap.className = `impact impact-${it.kind}` + (age < 3 * 60000 ? ' is-new' : age < 12 * 60000 ? ' is-recent' : ' is-old')
      + (it.precision !== 'place' ? ' is-vague' : '');
    wrap.style.setProperty('--impact-color', k.color);
    wrap.style.setProperty('--impact-size', big + 'px');
    wrap.style.opacity = opacity.toFixed(2);
    for (const cls of ['impact-wave', 'impact-wave w2', 'impact-glow', 'impact-sparks']) {
      const s = document.createElement('span');
      s.className = cls;
      wrap.append(s);
    }
    const burst = document.createElement('span');
    burst.className = 'impact-burst';
    burst.innerHTML = it.kind === 'pvo' ? IMPACT_SVG.pvo : IMPACT_SVG.burst;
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
    t.textContent = (typeof trajClock === 'function' ? trajClock(it.at_ms) : '') + ' ' + k.short;
    const ago = document.createElement('span');
    ago.textContent = this.ageText(it.updated_ms, now);
    this.labels.push({ el: ago, at: it.updated_ms });
    label.append(t, ago);
    wrap.append(label);
    const m = L.marker([it.lat, it.lon], {
      pane: 'impactMarkers', keyboard: false, zIndexOffset: it.kind === 'hit' ? 50 : 0,
      icon: L.divIcon({ className: 'impact-wrap', html: wrap, iconSize: [big, big], iconAnchor: [big / 2, big / 2] })
    });
    m.bindTooltip(this.tooltip(it, now), { direction: 'top', offset: [0, -big / 2] });
    return m;
  }

  update(rawList, { filter = 'all', offline = false, now = Date.now(), validType } = {}) {
    const show = this.visible && !offline && (filter === 'all' || filter === 'impact');
    const items = show ? (Array.isArray(rawList) ? rawList : [])
      .map(r => impactClean(r, validType)).filter(it => it && now - it.updated_ms <= IMPACT_TTL_MS)
      .sort((a, b) => a.updated_ms - b.updated_ms) : [];
    const sig = JSON.stringify([show, Math.floor(now / 60000), items.map(i => [i.id, i.updated_ms, i.kind, i.reports])]);
    if (sig === this.signature) return items.length;
    this.signature = sig;
    this.group.clearLayers();
    this.labels = [];
    for (const it of items) {
      if (it.precision !== 'place') {
        // місце неточне — показуємо коло невизначеності
        L.circle([it.lat, it.lon], {
          pane: 'impactAreas', renderer: this.renderer, interactive: false, radius: it.radius_km * 1000,
          color: IMPACT_KINDS[it.kind].color, weight: 1.2, opacity: 0.5, fillOpacity: 0.04, dashArray: '2 6'
        }).addTo(this.group);
      }
      this.group.addLayer(this.marker(it, now));
    }
    return items.length;
  }
}

if (typeof module !== 'undefined') module.exports = { impactClean, IMPACT_KINDS };
