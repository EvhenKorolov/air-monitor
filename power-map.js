/* Шар «💡 Світло»: будинки, розфарбовані за графіком погодинних відключень (ГПВ).
 * Будинки й адреси — OpenStreetMap (power/<місто>-buildings.json, будує бот: tools/build_power_buildings.py).
 * Черга кожного будинку й офіційний графік ГПВ — бот (/api/power/houses) з даних обленерго;
 * графік із каналів (impacts power_sched) — запасний, якщо на сайті обленерго його немає.
 * «Є світло / немає» — оцінка за графіком, а не вимір: аварійні відключення й пошкодження мереж графік не враховує.
 */
const PM_CITIES = {
  zp: { name: 'Запоріжжя', oblast: 'Запорізька', provider: 'АТ «Запоріжжяобленерго»', center: [47.838, 35.139], zoom: 14,
    bounds: [[47.74, 34.98], [47.95, 35.32]], file: 'power/zp-buildings.json?v=1' },
};
const PM_STATES = {
  on: { color: '#22c55e', label: 'Є світло' },
  off: { color: '#ef4444', label: 'Немає світла' },
  partial: { color: '#f59e0b', label: 'Частково (кілька вводів)' },
  always: { color: '#38bdf8', label: 'Не вимикається за ГПВ' },
  nosched: { color: '#a3a3a3', label: 'Черга відома, графіка немає' },
  unknown: { color: '#475569', label: 'Черга невідома' },
};
const PM_KEY = 'am-power';
const PM_MIN_ZOOM = 11;
const PM_MAX_ZOOM = 18;

/** Зрозумілий текст помилки завантаження (замість «signal is aborted without reason»). */
function pmErrorText(e) {
  if (e && e.name === 'AbortError') return 'сервер не відповів вчасно';
  if (e instanceof TypeError) return 'немає зв’язку з сервером';
  return String((e && e.message) || e);
}

/** Розпакувати контур: [lat0, lon0, dlat, dlon, ...] у 1e-5 градуса → [[lat, lon], ...]. */
function pmDecode(arr) {
  const out = [];
  let lat = 0, lon = 0;
  for (let i = 0; i + 1 < arr.length; i += 2) {
    lat += arr[i]; lon += arr[i + 1];
    out.push([lat / 1e5, lon / 1e5]);
  }
  return out;
}

/** Стан черги зараз за розкладом: {state: on|off|nosched, st} (st — з psState: until, offMin). */
function pmQueueState(q, sc, now) {
  if (!sc) return { state: 'nosched', st: null };
  if (!sc.today) return { state: 'nosched', st: null };
  const spans = sc.queues[q] || [];
  const st = psState(spans, now.min, true, sc.nextQueues && sc.nextQueues[q]);
  return { state: st.off ? 'off' : 'on', st };
}

/** Стан будинку: черги через кому ('' — не вимикається). Кілька вводів: усі вимкнені → off, частина → partial. */
function pmHouseState(info, sc, now) {
  if (!info) return { state: 'unknown', queues: [] };
  const queues = info[0] ? info[0].split(',') : [];
  if (!queues.length) return { state: 'always', queues };
  const per = queues.map(q => ({ q, ...pmQueueState(q, sc, now) }));
  if (per.every(p => p.state === 'nosched')) return { state: 'nosched', queues, per };
  const off = per.filter(p => p.state === 'off').length;
  return { state: off === 0 ? 'on' : off === per.length ? 'off' : 'partial', queues, per };
}

class PowerMap {
  constructor(map, { apiBase, button, storage, getSchedules, getImpacts } = {}) {
    this.map = map;
    this.apiBase = apiBase;
    this.storage = storage;
    this.getSchedules = getSchedules || (() => null);
    this.getImpacts = getImpacts || (() => []);
    this.city = 'zp';
    this.enabled = false;
    this.buttons = [];
    this.buildings = null;      // [{id, street, house, ring}]
    this.houses = null;         // id → [черги, ГАВ, ЗОВА]
    this.meta = null;
    this.layers = new Map();    // id → L.polygon
    this.error = '';
    this.signature = '';
    this.loading = null;
    if (map) {
      map.createPane('powerHouses');
      map.getPane('powerHouses').style.zIndex = 430;
      this.renderer = L.canvas({ pane: 'powerHouses', padding: 0.3 });
      this.group = L.layerGroup();
      map.on('zoomend', () => this.updateVisibility());
    }
    if (button) this.bindButton(button);
    this.timer = null;
  }

  bindButton(b) {
    if (!b) return;
    this.buttons.push(b);
    b.addEventListener('click', () => this.toggle());
    this.syncButtons();
  }

  syncButtons() {
    for (const b of this.buttons) {
      b.setAttribute('aria-pressed', String(this.enabled));
      b.classList.toggle('is-on', this.enabled);
    }
  }

  restore() {
    let saved = false;
    try { saved = this.storage?.getItem(PM_KEY) === '1'; } catch { /* приватний режим */ }
    if (!saved) return;
    this.setEnabled(true, { fly: false });
    // мобільний макет при першому показі заново вписує Україну — летимо до міста трохи згодом
    setTimeout(() => { if (this.enabled) this.flyToCity({ duration: 0.8 }); }, 900);
  }

  flyToCity({ duration = 1.2 } = {}) {
    const city = PM_CITIES[this.city];
    const b = L.latLngBounds(city.bounds);
    if (this.map.getZoom() < 12 || !b.contains(this.map.getCenter())) this.map.flyTo(city.center, city.zoom, { duration });
  }

  toggle() { this.setEnabled(!this.enabled); }

  setEnabled(on, { fly = true } = {}) {
    if (!this.map || on === this.enabled) return;
    this.enabled = on;
    try { this.storage?.setItem(PM_KEY, on ? '1' : '0'); } catch { /* приватний режим */ }
    document.body.classList.toggle('is-power', on);
    this.syncButtons();
    if (on) {
      this.map.setMaxZoom(PM_MAX_ZOOM);
      this.showPanel();
      if (fly) this.flyToCity();
      this.load().then(() => this.render()).catch(() => this.renderPanel());
      clearInterval(this.timer);
      this.timer = setInterval(() => this.tick(), 60000);
    } else {
      clearInterval(this.timer);
      this.timer = null;
      this.group?.remove();
      this.panel?.remove();
      this.panel = null;
      if (this.map.getZoom() > 12) this.map.setZoom(12);
      this.map.setMaxZoom(12);
    }
  }

  async load() {
    if (this.loading) return this.loading;
    const city = PM_CITIES[this.city];
    this.loading = (async () => {
      try {
        if (!this.buildings) {
          const r = await fetch(city.file);
          if (!r.ok) throw Error('будинки: HTTP ' + r.status);
          const data = await r.json();
          this.buildings = (data.b || []).filter(x => Array.isArray(x) && x.length >= 4)
            .map(([id, street, house, enc]) => ({ id, street, house, ring: pmDecode(enc) }))
            .filter(b => b.ring.length >= 3);
          this.attribution = data.attribution || '';
        }
        await this.fetchHouses();
        this.error = '';
      } catch (e) {
        this.error = pmErrorText(e);
        throw e;
      } finally {
        this.loading = null;
      }
    })();
    return this.loading;
  }

  async fetchHouses() {
    // сервер бота після перезапуску (деплой, нічний рестарт дино) може відповідати до ~30 с
    const c = new AbortController(), t = setTimeout(() => c.abort(), 35000);
    try {
      const r = await fetch(`${this.apiBase}/power/houses?city=${this.city}`, { signal: c.signal });
      const data = await r.json().catch(() => null);
      if (!r.ok || !data || !data.houses) throw Error(data?.error || 'черги: HTTP ' + r.status);
      this.houses = data.houses;
      this.meta = data;
      this.fetchedAt = Date.now();
    } finally { clearTimeout(t); }
  }

  /** Повторна спроба після помилки: кнопка «Повторити» в панелі й щохвилинний таймер. */
  retry() {
    if (!this.enabled || this.loading) return;
    this.error = '';
    this.renderPanel();
    this.load().then(() => this.render()).catch(() => this.renderPanel());
  }

  tick() {
    if (!this.enabled) return;
    if (!this.layers.size || !this.houses) { this.retry(); return; }
    if (!this.fetchedAt || Date.now() - this.fetchedAt > 10 * 60000) this.fetchHouses().then(() => this.recolor(true)).catch(() => {});
    this.recolor();
  }

  /** Викликає app.js після кожного знімка API: графік міг оновитися. */
  onData() { if (this.enabled) this.recolor(); }

  /** Графік на сьогодні: офіційний з сайту обленерго (через бот) має пріоритет над графіком із каналів. */
  schedule(now = psKyivNow()) {
    const merged = { ...(this.getSchedules(PM_CITIES[this.city].oblast) || {}), ...(this.meta?.schedules || {}) };
    const sc = Object.keys(merged).length ? psPick(merged, now) : null;
    if (sc) sc.source = merged[sc.date]?.source || 'канали';
    return sc;
  }

  render() {
    if (!this.enabled || !this.buildings) return;
    if (!this.layers.size) {
      for (const b of this.buildings) {
        const poly = L.polygon(b.ring, { renderer: this.renderer, pane: 'powerHouses', weight: 0.6, fillOpacity: 0.75, color: '#0b1019' });
        poly.bindPopup(() => this.popup(b), { className: 'glass-popup power-popup', maxWidth: 300, autoPan: true });
        if (window.matchMedia?.('(hover: hover)').matches)
          poly.bindTooltip(() => this.tooltip(b), { sticky: true, direction: 'top', className: 'power-tip' });
        this.layers.set(b.id, poly);
        poly.addTo(this.group);
      }
    }
    this.signature = '';
    this.recolor();
    this.updateVisibility();
  }

  updateVisibility() {
    if (!this.enabled || !this.map) return;
    const show = this.map.getZoom() >= PM_MIN_ZOOM && this.layers.size;
    if (show && !this.map.hasLayer(this.group)) this.group.addTo(this.map);
    if (!show && this.map.hasLayer(this.group)) this.group.remove();
    this.renderPanel();
  }

  recolor(force = false) {
    if (!this.enabled || !this.layers.size) { this.renderPanel(); return; }
    const now = psKyivNow(), sc = this.schedule(now);
    const sig = `${now.date} ${now.min} ${sc ? sc.date + JSON.stringify(sc.queues) : '-'} ${this.fetchedAt}`;
    if (!force && sig === this.signature) return;
    this.signature = sig;
    const counts = { on: 0, off: 0, partial: 0, always: 0, nosched: 0, unknown: 0 };
    for (const b of this.buildings) {
      const s = pmHouseState(this.houses && this.houses[b.id], sc, now);
      counts[s.state]++;
      const c = PM_STATES[s.state].color;
      this.layers.get(b.id)?.setStyle({ fillColor: c, color: s.state === 'unknown' ? '#334155' : '#0b1019',
        fillOpacity: s.state === 'unknown' ? 0.35 : 0.78 });
    }
    this.counts = counts;
    this.renderPanel();
  }

  /* ---------- підказки ---------- */
  describe(b) {
    const now = psKyivNow(), sc = this.schedule(now);
    const info = this.houses && this.houses[b.id];
    const s = pmHouseState(info, sc, now);
    const lines = [];
    if (s.state === 'unknown') lines.push('Черга для цієї адреси не знайдена в даних обленерго.');
    else if (s.state === 'always') lines.push('За даними обленерго будинок не вимикається за графіками ГПВ.');
    else {
      lines.push(`Черга ГПВ: ${s.queues.join(', ')}`);
      for (const p of s.per || []) {
        if (p.state === 'nosched') lines.push(`${p.q}: графік на сьогодні ще не оголошено`);
        else lines.push(`${p.q}: ${psStatusText(p.st)}`);
      }
    }
    if (info && info[1]) lines.push(`Черга аварійних відключень (ГАВ): ${info[1]}`);
    if (info && info[2]) lines.push(`Живлення в години: ${info[2]}`);
    return { title: `${b.street}, ${b.house}`, state: s.state, lines };
  }

  tooltip(b) {
    const d = this.describe(b);
    const box = document.createElement('div');
    const t = document.createElement('b'); t.textContent = d.title; box.append(t);
    const s = document.createElement('div');
    s.textContent = PM_STATES[d.state].label + (d.lines[0] ? ' · ' + d.lines[0] : '');
    box.append(s);
    return box;
  }

  popup(b) {
    const d = this.describe(b);
    const box = document.createElement('div');
    box.className = 'pm-pop';
    const head = document.createElement('div'); head.className = 'pm-pop-head';
    const dot = document.createElement('span'); dot.className = 'pm-dot'; dot.style.background = PM_STATES[d.state].color;
    const t = document.createElement('b'); t.textContent = d.title;
    head.append(dot, t);
    const st = document.createElement('div'); st.className = 'pm-pop-state'; st.textContent = PM_STATES[d.state].label;
    box.append(head, st);
    for (const l of d.lines) { const p = document.createElement('div'); p.textContent = l; box.append(p); }
    const note = document.createElement('small');
    note.textContent = 'Оцінка за графіком ГПВ. Аварійні відключення графік не враховує.';
    box.append(note);
    return box;
  }

  /* ---------- панель легенди ---------- */
  showPanel() {
    if (this.panel || !this.map) return;
    const ctl = L.control({ position: 'bottomright' });   // ліворуч на вузьких екранах карту перекриває бічна панель
    ctl.onAdd = () => {
      const el = L.DomUtil.create('div', 'power-panel');
      L.DomEvent.disableClickPropagation(el);
      L.DomEvent.disableScrollPropagation(el);
      this.panelEl = el;
      return el;
    };
    ctl.addTo(this.map);
    this.panel = ctl;
    this.renderPanel();
  }

  renderPanel() {
    const el = this.panelEl;
    if (!this.panel || !el) return;
    const city = PM_CITIES[this.city];
    el.replaceChildren();
    const head = document.createElement('div'); head.className = 'pm-head';
    const title = document.createElement('b'); title.textContent = `💡 Світло · ${city.name}`;
    const close = document.createElement('button'); close.type = 'button'; close.className = 'pm-close';
    close.setAttribute('aria-label', 'Вимкнути шар світла'); close.textContent = '✕';
    close.onclick = () => this.setEnabled(false);
    head.append(title, close);
    el.append(head);
    const line = (text, cls) => { const d = document.createElement('div'); if (cls) d.className = cls; d.textContent = text; el.append(d); return d; };
    if (this.error && !this.layers.size) {
      line('Дані недоступні: ' + this.error, 'pm-warn');
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pm-retry'; b.textContent = 'Повторити';
      b.onclick = () => this.retry();
      el.append(b);
      line('Нова спроба — автоматично щохвилини.', 'pm-src');
      return;
    }
    if (!this.layers.size) { line(this.loading ? 'Завантаження будинків…' : 'Очікування даних…'); return; }
    if (this.error) line('Черги не оновилися: ' + this.error, 'pm-warn');
    if (this.map.getZoom() < PM_MIN_ZOOM) line('Наблизьте карту до міста, щоб побачити будинки.');
    const sc = this.schedule();
    if (!sc) line('Графік ГПВ для області ще не отримано з каналів.', 'pm-warn');
    else if (!sc.today) line(`Графік на сьогодні ще не оголошено (є на ${sc.date.slice(8, 10)}.${sc.date.slice(5, 7)}).`, 'pm-warn');
    else {
      const offQ = Object.keys(sc.queues).filter(q => pmQueueState(q, sc, psKyivNow()).state === 'off').sort();
      line(offQ.length ? `Зараз вимкнено черги: ${offQ.join(', ')}` : 'Зараз жодна черга не вимкнена за графіком.');
    }
    const emergency = (this.getImpacts() || []).some(i => i && i.kind === 'power' && i.oblast === city.oblast);
    if (emergency) line('⚠ В області аварійні відключення — графік може не діяти.', 'pm-warn');
    const legend = document.createElement('div'); legend.className = 'pm-legend';
    for (const [key, s] of Object.entries(PM_STATES)) {
      const n = this.counts ? this.counts[key] : 0;
      if (!n && key !== 'on' && key !== 'off') continue;
      const row = document.createElement('span');
      const i = document.createElement('i'); i.style.background = s.color;
      row.append(i, document.createTextNode(`${s.label}${this.counts ? ' — ' + n : ''}`));
      legend.append(row);
    }
    el.append(legend);
    const src = [];
    if (this.meta?.provider) src.push('черги: ' + this.meta.provider);
    if (sc) src.push('графік: ' + sc.source);
    src.push('будинки: © OpenStreetMap');
    line(src.join(' · '), 'pm-src');
    line('Оцінка за графіком, не фактичний стан мережі.', 'pm-src');
  }
}

if (typeof module !== 'undefined') module.exports = { pmDecode, pmQueueState, pmHouseState, pmErrorText, PM_CITIES, PM_STATES };
