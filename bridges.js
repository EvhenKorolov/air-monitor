/* Мости й греблі через Дніпро: перекриття руху за повідомленнями поліції/ОВА/міських каналів.
 * Наближено (zoom ≥ 11) — кожен міст окремо; віддалено — одна піктограма на місто з підсумком.
 * Стани: closed (червоний, шлагбаум), limited (жовтий, одна смуга / обмеження), open (зелений, щойно відкрито).
 */
const BRIDGE_STATUS = {
  closed: { color: '#ef4444', label: 'Рух перекрито', short: 'ПЕРЕКРИТО' },
  limited: { color: '#f59e0b', label: 'Рух обмежено', short: 'ОБМЕЖЕНО' },
  open: { color: '#22c55e', label: 'Рух відновлено', short: 'ВІДКРИТО' },
};
const BRIDGE_RANK = { closed: 3, limited: 2, open: 1 };

function bridgeSvg(kind, status) {
  const deck = kind === 'dam'
    ? '<path d="M3 9h18v3H3z" fill="currentColor"/><path d="M5 12v6M9 12v6M13 12v6M17 12v6" stroke="currentColor" stroke-width="1.6"/><path d="M3 20c2-1.2 3-1.2 5 0s3 1.2 5 0 3-1.2 5 0 2.5 1 3 .6" fill="none" stroke="#7dd3fc" stroke-width="1.3"/>'
    : '<path d="M2 14h20" stroke="currentColor" stroke-width="2"/><path d="M3 14c3-6 6-8 9-8s6 2 9 8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M7 14V9.8M12 14V6.5M17 14V9.8" stroke="currentColor" stroke-width="1.3"/><path d="M2 19c2-1.2 3-1.2 5 0s3 1.2 5 0 3-1.2 5 0 3 1.2 5 0" fill="none" stroke="#7dd3fc" stroke-width="1.3"/>';
  const mark = status === 'closed'
    ? '<g class="br-bar"><rect x="3.5" y="10.2" width="17" height="3.4" rx="1" fill="#ef4444" stroke="#fff" stroke-width=".8"/><path d="M7 10.2l-2 3.4M11 10.2l-2 3.4M15 10.2l-2 3.4M19 10.2l-2 3.4" stroke="#fff" stroke-width="1"/></g>'
    : status === 'limited' ? '<circle cx="19" cy="5" r="4" fill="#f59e0b" stroke="#111" stroke-width=".8"/><path d="M19 2.8v2.8M19 7v.2" stroke="#111" stroke-width="1.4" stroke-linecap="round"/>'
      : '<circle cx="19" cy="5" r="4" fill="#22c55e" stroke="#111" stroke-width=".8"/><path d="M17.2 5l1.3 1.3 2.4-2.6" fill="none" stroke="#fff" stroke-width="1.3"/>';
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${deck}${mark}</svg>`;
}

class BridgeLayer {
  constructor(map) {
    this.map = map;
    this.items = [];
    this.group = L.layerGroup().addTo(map);
    map.on('zoomend', () => this.render());
  }

  update(raw) {
    const ok = v => typeof v === 'string' && v;
    this.items = (Array.isArray(raw) ? raw : []).filter(b => b && BRIDGE_STATUS[b.status]
      && Number.isFinite(Number(b.lat)) && Number.isFinite(Number(b.lon)) && ok(b.name)).map(b => ({
      id: String(b.id || b.name).slice(0, 40), name: String(b.name).slice(0, 60), city: ok(b.city) ? b.city.slice(0, 40) : '',
      kind: b.kind === 'dam' ? 'dam' : 'bridge', status: b.status, lat: Number(b.lat), lon: Number(b.lon),
      since: Number(b.since_ms), updated: Number(b.updated_ms),
      sources: Array.isArray(b.sources) ? b.sources.filter(ok).slice(0, 4) : [],
      snippet: ok(b.snippet) ? b.snippet.slice(0, 160) : '',
    }));
    this.render();
  }

  /** Підсумок для панелі: скільки мостів перекрито в місті. */
  summary(city) {
    const xs = this.items.filter(b => !city || b.city === city);
    return { closed: xs.filter(b => b.status === 'closed').length, limited: xs.filter(b => b.status === 'limited').length, items: xs };
  }

  tip(list, title, now) {
    const worst = list.reduce((a, b) => (BRIDGE_RANK[b.status] > BRIDGE_RANK[a.status] ? b : a));
    const st = BRIDGE_STATUS[worst.status];
    const g = document.createElement('span');
    g.className = 'gt-bridge';
    g.innerHTML = bridgeSvg(worst.kind, worst.status);
    const rows = list.length > 1
      ? list.map(b => ['dot', `${b.name}: ${BRIDGE_STATUS[b.status].label.toLowerCase()}`])
      : [];
    rows.push([['clock', 'з ' + trajClock(worst.since)], ['timer', trajDuration(now - worst.since)]]);
    rows.push(['radio', 'оновлено ' + trajAgeText(worst.updated, now) + (worst.sources.length ? ' · ' + worst.sources.slice(0, 2).map(s => '@' + s).join(' ') : '')]);
    return glassTip({ color: st.color, glyph: g, title, sub: st.label + (worst.city ? ' · ' + worst.city : ''),
      rows, quote: worst.snippet ? '«' + worst.snippet + '»' : '' });
  }

  marker(lat, lon, list, title, tag) {
    const worst = list.reduce((a, b) => (BRIDGE_RANK[b.status] > BRIDGE_RANK[a.status] ? b : a));
    const st = BRIDGE_STATUS[worst.status];
    const box = document.createElement('div');
    box.className = `bridge-badge is-${worst.status}`;
    box.style.setProperty('--br-color', st.color);
    box.innerHTML = bridgeSvg(worst.kind, worst.status);
    const t = document.createElement('span');
    t.className = 'bridge-tag';
    t.textContent = tag;
    box.append(t);
    const m = L.marker([lat, lon], {
      pane: 'impactMarkers', keyboard: false, zIndexOffset: 50,
      icon: L.divIcon({ className: 'bridge-wrap', html: box, iconSize: [28, 28], iconAnchor: [14, 14] }),
    });
    m.bindTooltip(() => this.tip(list, title, Date.now()), { ...GLASS, offset: [0, -14] });
    return m;
  }

  render() {
    this.group.clearLayers();
    if (!this.items.length) return;
    if (this.map.getZoom() >= 11) {
      for (const b of this.items) this.group.addLayer(this.marker(b.lat, b.lon, [b], b.name, BRIDGE_STATUS[b.status].short));
      return;
    }
    const byCity = new Map();
    for (const b of this.items) {
      if (!byCity.has(b.city)) byCity.set(b.city, []);
      byCity.get(b.city).push(b);
    }
    for (const [city, list] of byCity) {
      const lat = list.reduce((s, b) => s + b.lat, 0) / list.length;
      const lon = list.reduce((s, b) => s + b.lon, 0) / list.length;
      const closed = list.filter(b => b.status === 'closed').length;
      const tag = closed ? `ПЕРЕКРИТО ${closed}/${list.length}` : BRIDGE_STATUS[list.some(b => b.status === 'limited') ? 'limited' : 'open'].short;
      // зсув праворуч-вниз, щоб не накривати піктограму міста/цілі
      this.group.addLayer(this.marker(lat - 0.04, lon + 0.09, list, 'Мости ' + (city ? genitiveCity(city) : ''), tag));
    }
  }
}

function genitiveCity(city) {
  return { 'Запоріжжя': 'Запоріжжя', 'Дніпро': 'Дніпра', 'Київ': 'Києва', 'Кременчук': 'Кременчука', "Кам'янське": "Кам'янського", 'Канів': 'Канева' }[city] || city;
}
