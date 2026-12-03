/* «Області на карті»: користувач обирає області, для яких показуються цілі, траєкторії, вибухи й ППО.
 * Порожній вибір = усі області. Вибір зберігається на пристрої (localStorage).
 * Ціль показується, якщо її поточна позиція АБО ціль/курс — у вибраних областях.
 * Статуси тривог (заливка областей), «Мордор» і сповіщення «Загроза поруч» фільтр НЕ чіпає — безпека важливіша.
 */
const AREA_FILTER_KEY = 'am-area-filter';
const AREA_KYIV = { lat: 50.4501, lon: 30.5234 };

class AreaFilter {
  constructor({ storage, regions, label, boundaries, selected, onChange } = {}) {
    this.storage = storage;
    this.regions = regions || [];              // [[ключ, lat, lon], …]
    this.label = label || (r => r);
    this.boundaries = boundaries || (() => null);
    this.selected = selected || (() => null);
    this.onChange = onChange || (() => {});
    this.set = new Set();
    try {
      const saved = JSON.parse(storage?.getItem(AREA_FILTER_KEY) || '[]');
      const known = new Set(this.regions.map(r => r[0]));
      for (const k of Array.isArray(saved) ? saved : []) if (known.has(k)) this.set.add(k);
    } catch { /* */ }
    this.cache = new Map();
    this.boxes = null;
    this.modal = null;
  }

  get active() { return this.set.size > 0; }

  save() {
    try { this.storage?.setItem(AREA_FILTER_KEY, JSON.stringify([...this.set])); } catch { /* */ }
    this.renderPill();
    this.renderModal();
    this.onChange();
  }

  setAll() { this.set.clear(); this.save(); }
  setOnly(keys) { this.set = new Set(keys.filter(Boolean)); this.save(); }
  toggle(key) { if (this.set.has(key)) this.set.delete(key); else this.set.add(key); this.save(); }

  // ---------- геометрія ----------
  oblastBoxes() {
    const b = this.boundaries();
    if (!b || !b.oblasts || !b.oblasts.size) return null;
    if (this.boxes && this.boxes.size === b.oblasts.size) return this.boxes;
    const boxes = new Map();
    for (const [key, layers] of b.oblasts) {
      let bb = null;
      for (const l of layers) { const lb = l.getBounds?.(); if (lb && lb.isValid()) bb = bb ? bb.extend(lb) : L.latLngBounds(lb.getSouthWest(), lb.getNorthEast()); }
      if (bb) boxes.set(key, { bb, layers });
    }
    this.boxes = boxes;
    return boxes;
  }

  regionAt(lat, lon) {
    const k = lat.toFixed(3) + ',' + lon.toFixed(3);
    if (this.cache.has(k)) return this.cache.get(k);
    let hit = null;
    const boxes = this.oblastBoxes();
    if (boxes && typeof geometryContains === 'function') {
      for (const [key, { bb, layers }] of boxes) {
        if (!bb.contains([lat, lon])) continue;
        if (layers.some(l => geometryContains(l.feature?.geometry, lat, lon))) { hit = key; if (key.startsWith('м.')) break; }
      }
    }
    if (boxes) {                               // кеш лише після завантаження меж
      if (this.cache.size > 5000) this.cache.clear();
      this.cache.set(k, hit);
    }
    return hit;
  }

  matchPoint(p) {
    if (!p) return false;
    const lat = Number(p.lat), lon = Number(p.lon);
    if (this.set.has('м. Київ') && Number.isFinite(lat) && typeof amDistKm === 'function' && amDistKm(AREA_KYIV, { lat, lon }) <= 18) return true;
    if (p.region && this.set.has(p.region)) return true;
    if (p.scope === 'region') return Boolean(p.region && this.set.has(p.region));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    const r = this.regionAt(lat, lon);
    return Boolean(r && this.set.has(r));
  }

  matchTrack(t) {
    if (!this.active || !t) return true;
    if (t.country === 'RU' || t.ru) return true;    // «Мордор» керується своєю кнопкою
    const pts = [t.current_point, t.position && t.position.role !== 'target' ? t.position : null, t.target_point, t.next_point];
    if (Array.isArray(t.points) && t.points.length) pts.push(t.points[t.points.length - 1]);
    if (pts.some(p => this.matchPoint(p))) return true;
    // ціль без жодної точки (лише «повітряна тривога» в області) — за областю повідомлення
    return Boolean(t.region && this.set.has(t.region));
  }

  apply(list) { return this.active ? list.filter(t => this.matchTrack(t)) : list; }

  applyImpacts(list) {
    if (!this.active) return list;
    return list.filter(i => i && (i.country === 'RU' || i.ru || this.matchPoint(i)));
  }

  // ---------- інтерфейс ----------
  /** Плашка над картою: «Області: 3 ✕» — клік відкриває вибір, хрестик скидає. */
  bindPill(el) {
    this.pill = el;
    if (!el) return;
    el.innerHTML = '<span class="ap-text"></span><span class="ap-clear" role="button" tabindex="0" aria-label="Показати всі області">✕</span>';
    el.addEventListener('click', e => {
      if (e.target.closest('.ap-clear')) { e.stopPropagation(); this.setAll(); return; }
      this.open();
    });
    el.querySelector('.ap-clear').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); this.setAll(); } });
    this.renderPill();
  }

  summary() {
    if (!this.active) return 'Усі області';
    const names = [...this.set];
    return names.length <= 2 ? names.join(', ') : `${names.length} області`;
  }

  renderPill() {
    if (this.pill) {
      this.pill.hidden = !this.active;
      const t = this.pill.querySelector('.ap-text');
      if (t) t.textContent = '🗺 На карті: ' + this.summary();
      this.pill.title = this.active ? 'Цілі показано лише для: ' + [...this.set].map(k => this.label(k)).join(', ') + '. Натисніть, щоб змінити.' : '';
    }
    if (this.button) {
      this.button.textContent = '🗺 Області: ' + (this.active ? this.set.size : 'усі');
      this.button.setAttribute('aria-pressed', String(this.active));
    }
  }

  bindButton(el) { this.button = el; if (el) el.onclick = () => this.open(); this.renderPill(); }

  open() {
    if (!this.modal && typeof AmModal === 'function') {
      this.modal = new AmModal('🗺 Області на карті');
      this.modal.root.classList.add('am-area-modal');
    }
    if (!this.modal) return;
    this.renderModal(true);
    this.modal.open();
  }

  renderModal(force = false) {
    if (!this.modal || (!force && this.modal.root.hidden)) return;
    const body = this.modal.body;
    body.replaceChildren();
    const intro = document.createElement('div');
    intro.className = 'caption';
    intro.textContent = 'Цілі, траєкторії, вибухи та ППО показуються лише для вибраних областей (за поточною позицією цілі або її курсом). Заливка тривог, «Мордор» і сповіщення «Загроза поруч» працюють для всієї країни.';
    const quick = document.createElement('div');
    quick.className = 'af-quick';
    const btn = (text, fn, on) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = fn; if (on) b.classList.add('is-on'); quick.append(b); };
    btn('Усі області', () => this.setAll(), !this.active);
    const sel = this.selected();
    if (sel) btn('Лише ' + this.label(sel), () => this.setOnly([sel]), this.set.size === 1 && this.set.has(sel));
    const grid = document.createElement('div');
    grid.className = 'af-grid';
    for (const [key] of [...this.regions].sort((a, b) => this.label(a[0]).localeCompare(this.label(b[0]), 'uk'))) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'af-chip' + (this.set.has(key) ? ' is-on' : '');
      b.setAttribute('aria-pressed', String(this.set.has(key)));
      b.textContent = this.label(key);
      b.onclick = () => this.toggle(key);
      grid.append(b);
    }
    const foot = document.createElement('div');
    foot.className = 'caption';
    foot.textContent = this.active ? `Вибрано: ${this.set.size}. Порожній вибір — усі області.` : 'Зараз показуються цілі по всій країні. Натисніть на області, щоб залишити лише їх.';
    body.append(intro, quick, grid, foot);
  }
}

if (typeof module !== 'undefined') module.exports = { AreaFilter };
