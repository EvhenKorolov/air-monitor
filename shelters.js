/* Укриття поруч: бомбосховища, укриття й станції метро з OpenStreetMap (Overpass API).
 * Шукаємо в радіусі 2 км від геопозиції (або центру карти), найближчі — у списку з відстанню.
 * Під час тривоги в області кнопка підсвічується, а найближче укриття виділяється на карті.
 * Дані OSM неповні: офіційний перелік — у застосунках міста / «Дія».
 */
const SHELTER_RADIUS_M = 2000;
const SHELTER_CACHE_KEY = 'am-shelters';
const SHELTER_ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

function shelterQuery(lat, lon, r = SHELTER_RADIUS_M) {
  const a = `(around:${r},${lat.toFixed(5)},${lon.toFixed(5)})`;
  return `[out:json][timeout:20];(` +
    `nwr["shelter_type"="bomb_shelter"]${a};` +
    `nwr["bunker_type"="bomb_shelter"]${a};` +
    `nwr["assembly_point:bombing"="yes"]${a};` +
    `nwr["emergency"="shelter"]${a};` +
    `node["railway"="station"]["station"="subway"]${a};` +
    `);out center 120;`;
}

function shelterParse(data) {
  const out = [];
  const seen = new Set();
  for (const e of (data && data.elements) || []) {
    const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const t = e.tags || {};
    const metro = t.railway === 'station' || t.station === 'subway';
    const key = lat.toFixed(4) + ',' + lon.toFixed(4);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: e.type + e.id, lat, lon, metro,
      name: t.name || t['name:uk'] || (metro ? 'Станція метро' : 'Укриття'),
      addr: [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(', '),
      access: t.access || null, capacity: t.capacity || null, hours: t.opening_hours || null,
    });
  }
  return out;
}

class ShelterLayer {
  constructor(map, { button, box, storage } = {}) {
    this.map = map;
    this.button = button;
    this.box = box;
    this.storage = storage;
    this.enabled = false;
    this.items = [];
    this.origin = null;
    this.fix = null;
    this.alert = false;
    this.layer = map ? L.layerGroup() : null;
    this.loading = false;
    if (map) {
      map.on('ownlocation', e => {
        this.fix = { lat: e.lat, lon: e.lon };
        if (this.enabled && (!this.origin || amDistKm(this.origin, this.fix) > 1)) this.load(this.fix);
        else this.render();
      });
    }
    if (button) button.onclick = () => this.toggle();
  }

  toggle() {
    this.enabled = !this.enabled;
    this.button?.setAttribute('aria-pressed', String(this.enabled));
    if (!this.enabled) { this.layer?.remove(); if (this.box) this.box.hidden = true; return; }
    this.layer?.addTo(this.map);
    if (this.box) this.box.hidden = false;
    const at = this.fix || (this.map ? { lat: this.map.getCenter().lat, lon: this.map.getCenter().lng } : null);
    if (at) {
      if (!this.fix && this.map.getZoom() < 11) this.map.setView([at.lat, at.lon], 13);
      this.load(at);
    }
  }

  /** Тривога в області користувача — кнопка «Укриття» пульсує. */
  setAlert(on) {
    this.alert = Boolean(on);
    this.button?.classList.toggle('is-alert', this.alert);
  }

  cacheGet(at) {
    try {
      const c = JSON.parse(this.storage?.getItem(SHELTER_CACHE_KEY) || 'null');
      if (c && Date.now() - c.t < 7 * 864e5 && amDistKm(c.at, at) < 0.5) return c.items;
    } catch { /* */ }
    return null;
  }

  async load(at) {
    this.origin = at;
    const cached = this.cacheGet(at);
    if (cached) { this.items = cached; this.render(); return; }
    if (this.loading) return;
    this.loading = true;
    this.status('Пошук укриттів поруч…');
    let lastErr = null;
    for (const url of SHELTER_ENDPOINTS) {
      try {
        const c = new AbortController(), timer = setTimeout(() => c.abort(), 25000);
        const resp = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(shelterQuery(at.lat, at.lon)),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: c.signal });
        clearTimeout(timer);
        if (!resp.ok) throw Error('HTTP ' + resp.status);
        this.items = shelterParse(await resp.json());
        try { this.storage?.setItem(SHELTER_CACHE_KEY, JSON.stringify({ t: Date.now(), at, items: this.items })); } catch { /* */ }
        lastErr = null;
        break;
      } catch (e) { lastErr = e; }
    }
    this.loading = false;
    if (lastErr) { this.status('Не вдалося завантажити укриття (OpenStreetMap недоступний). Спробуйте пізніше.'); return; }
    this.render();
  }

  status(text) {
    if (!this.box) return;
    this.box.replaceChildren();
    const s = document.createElement('div');
    s.className = 'caption';
    s.textContent = text;
    this.box.append(s);
  }

  render() {
    if (!this.enabled || !this.layer) return;
    const from = this.fix || this.origin;
    const rows = this.items.map(s => ({ ...s, d: from ? amDistKm(from, s) : null })).sort((a, b) => (a.d ?? 0) - (b.d ?? 0));
    this.layer.clearLayers();
    rows.forEach((s, i) => {
      const best = i === 0 && this.fix;
      const html = `<span class="shelter-pin${s.metro ? ' is-metro' : ''}${best ? ' is-best' : ''}">${s.metro ? 'М' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11 12 4l9 7v9H3Z" fill="currentColor"/><path d="M9 20v-5h6v5" fill="#0b1019"/></svg>'}</span>`;
      const m = L.marker([s.lat, s.lon], { icon: L.divIcon({ className: 'shelter-pin-wrap', html, iconSize: [22, 22], iconAnchor: [11, 11] }), keyboard: false, zIndexOffset: best ? 250 : 100 });
      // назва й адреса — з OpenStreetMap (їх може редагувати будь-хто): лише textContent, рядок Leaflet вставив би як HTML
      const tip = document.createElement('span');
      tip.textContent = `${s.name}${s.addr ? ' · ' + s.addr : ''}${s.d != null ? ' · ' + this.km(s.d) : ''}`;
      m.bindTooltip(tip, { direction: 'top', offset: [0, -10] });
      this.layer.addLayer(m);
    });
    if (!this.box) return;
    this.box.replaceChildren();
    const head = document.createElement('div');
    head.className = 'shelters-head';
    head.textContent = rows.length ? `Укриття в радіусі ${SHELTER_RADIUS_M / 1000} км: ${rows.length}` : 'Поруч укриттів у OpenStreetMap не знайдено';
    this.box.append(head);
    for (const s of rows.slice(0, 5)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'shelter-row';
      b.innerHTML = `<span>${s.metro ? 'Ⓜ' : '🛡'}</span>`;
      const t = document.createElement('span');
      t.textContent = s.name + (s.addr ? ' · ' + s.addr : '');
      const d = document.createElement('b');
      d.textContent = s.d != null ? this.km(s.d) + (s.d < 3 ? ` · ~${Math.max(1, Math.round(s.d / 5 * 60))} хв пішки` : '') : '';
      b.append(t, d);
      b.onclick = () => this.map.flyTo([s.lat, s.lon], Math.max(this.map.getZoom(), 16), { duration: 0.6 });
      this.box.append(b);
    }
    const note = document.createElement('div');
    note.className = 'caption';
    note.textContent = this.fix ? 'Відстань від вашої геопозиції. Дані OpenStreetMap можуть бути неповними — перевіряйте офіційний перелік укриттів міста.'
      : 'Пошук від центру карти — увімкніть геопозицію для точнішого результату. Дані OpenStreetMap можуть бути неповними.';
    this.box.append(note);
  }

  km(d) { return d < 1 ? Math.round(d * 1000) + ' м' : d.toFixed(1).replace('.', ',') + ' км'; }
}

if (typeof module !== 'undefined') module.exports = { shelterQuery, shelterParse };
