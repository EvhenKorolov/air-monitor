/* Шар «Росія»: повітряна ситуація над Росією за російськими моніторинговими каналами.
 * Регіони РФ фарбуються за рівнем: жовтий — небезпека БпЛА, червоний — ракетна небезпека,
 * зелений — відбій (година після). Закриті аеропорти — піктограма літака з забороною.
 * Цілі та вибухи малюють спільні TrajectoryLayer / ImpactLayer (дані з data.ru).
 */
const RU_LEVEL_STYLE = {
  red: { color: '#ff3b3b', fill: '#ff3b3b', fillOpacity: 0.32, label: 'Ракетна небезпека' },
  yellow: { color: '#ffc928', fill: '#ffc928', fillOpacity: 0.26, label: 'Небезпека БпЛА' },
  green: { color: '#35d878', fill: '#35d878', fillOpacity: 0.10, label: 'Відбій' },
  none: { color: '#64748b', fill: '#0f172a', fillOpacity: 0.0, label: 'Немає даних' },
};
const RU_VIEW = [[43.0, 21.5], [59.5, 52.0]];      // Україна + європейська частина РФ
const UA_VIEW = [[44.3, 22], [52.5, 40.3]];

const RU_AIRPORT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15.5v-1.6l-7.6-4.6V4.6a1.4 1.4 0 0 0-2.8 0v4.7L3 13.9v1.6l7.6-2.3v4.2l-1.9 1.4v1.3l3.3-.9 3.3.9v-1.3l-1.9-1.4v-4.2Z" fill="currentColor"/><circle cx="12" cy="12" r="10.2" fill="none" stroke="#ef4444" stroke-width="2"/><path d="M5 19 19 5" stroke="#ef4444" stroke-width="2.2"/></svg>';

class RussiaLayer {
  constructor(map, types, opts = {}) {
    this.map = map;
    this.types = types;
    this.url = opts.url || 'ru-regions.geojson?v=1';
    this.onChange = opts.onChange || (() => {});
    this.enabled = false;
    this.data = null;
    this.geo = null;
    this.loading = null;
    map.createPane('ruAreas');
    map.getPane('ruAreas').style.zIndex = 405;          // під українськими областями (420)
    this.renderer = L.svg({ pane: 'ruAreas', padding: 0.3 });
    this.areas = L.layerGroup();
    this.marks = L.layerGroup();
    this.meta = {};
    this.hasData = false;
    this.received = { total: 0, last: 0 };
    this.channels = [];
    this.geoError = '';
    // рядок стану: видно, чи бот узагалі передає дані «Мордору»
    this.status = L.control({ position: 'bottomleft' });
    this.status.onAdd = () => {
      const d = L.DomUtil.create('div', 'ru-status');
      L.DomEvent.disableClickPropagation(d);
      this.statusEl = d;
      this.renderStatus();
      return d;
    };
  }

  renderStatus() {
    const el = this.statusEl;
    if (!el) return;
    const s = this.summary();
    let html, cls = '';
    if (this.geoError) {
      html = `⚠ Не вдалося завантажити межі регіонів РФ (${this.geoError}). Перевірте, що <b>ru-regions.geojson</b> викладено разом із сайтом.`;
      cls = 'is-warn';
    } else if (!this.hasData) {
      html = '⚠ Немає даних моніторингу над РФ — спробуйте пізніше.';
      cls = 'is-warn';
    } else if (!this.received.total) {
      html = '⚠ Бот працює, але ще не отримав жодного повідомлення з каналів РФ' +
        (this.channels.length ? ` (${this.channels.map(c => '@' + c).slice(0, 4).join(', ')}…)` : '') +
        '. Перевірте в лозі бота рядки <b>[MORDOR]</b>: підписку на канали.';
      cls = 'is-warn';
    } else if (!s.regions && !s.targets && !s.impacts && !s.airports) {
      html = `Мордор: зараз без активних тривог і подій · отримано повідомлень: ${this.received.total}` +
        (this.received.last ? `, останнє ${trajAgeText(this.received.last, Date.now())}` : '');
    } else {
      html = `Мордор: небезпека в <b>${s.regions}</b> рег.` + (s.red ? ` (ракетна — <b>${s.red}</b>)` : '') +
        ` · цілей <b>${s.targets}</b> · подій <b>${s.impacts}</b>` + (s.airports ? ` · аеропортів закрито <b>${s.airports}</b>` : '');
    }
    el.className = 'ru-status ' + cls;
    el.innerHTML = html;
  }

  async load() {
    if (this.geo) return this.geo;
    if (!this.loading) {
      this.loading = fetch(this.url, { cache: 'force-cache' }).then(r => {
        if (!r.ok) throw Error('HTTP ' + r.status);
        return r.json();
      }).then(g => (this.geo = g)).catch(e => { this.loading = null; throw e; });
    }
    return this.loading;
  }

  async setEnabled(on, { fly = true } = {}) {
    this.enabled = Boolean(on);
    if (this.enabled) {
      try { await this.load(); this.geoError = ''; } catch (e) { this.geoError = String(e.message || e); console.error('[RU LAYER]', e); }
      this.areas.addTo(this.map);
      this.marks.addTo(this.map);
      this.status.addTo(this.map);
      if (fly) this.map.flyToBounds(RU_VIEW, { duration: 0.8 });
    } else {
      this.areas.remove();
      this.marks.remove();
      this.status.remove();
      if (fly) this.map.flyToBounds(UA_VIEW, { duration: 0.8 });
    }
    this.render();
    this.onChange(this.enabled);
  }

  /** Сирі дані API → безпечний вигляд. */
  update(raw, meta = {}) {
    const ok = raw && typeof raw === 'object';
    this.hasData = Boolean(ok);
    this.meta = meta || {};
    const rec = ok && raw.received && typeof raw.received === 'object' ? Object.values(raw.received) : [];
    this.received = {
      total: rec.reduce((n, r) => n + (Number(r && r.count) || 0), 0),
      last: rec.reduce((m, r) => Math.max(m, Number(r && r.last_ms) || 0), 0),
    };
    this.channels = ok && Array.isArray(raw.channels) ? raw.channels.filter(c => typeof c === 'string').slice(0, 12) : [];
    const regions = {};
    if (ok && raw.regions && typeof raw.regions === 'object') {
      for (const [name, r] of Object.entries(raw.regions)) {
        if (!r || typeof r !== 'object') continue;
        regions[name] = {
          status: r.status === 'active' ? 'active' : 'ended',
          level: ['red', 'yellow', 'green'].includes(r.level) ? r.level : 'green',
          types: Array.isArray(r.threat_types) ? r.threat_types.filter(t => typeof t === 'string').slice(0, 4) : [],
          models: Array.isArray(r.models) ? r.models.filter(m => typeof m === 'string' && /^[a-z0-9]{2,16}$/.test(m)).slice(0, 4) : [],
          started: Number(r.started_at_ms), updated: Number(r.updated_at_ms), ended: Number(r.ended_at_ms),
          label: typeof r.label === 'string' ? r.label.slice(0, 60) : name,
          sources: Array.isArray(r.sources) ? r.sources.filter(s => typeof s === 'string').slice(0, 4) : [],
        };
      }
    }
    const list = k => (ok && Array.isArray(raw[k]) ? raw[k] : []);
    this.data = {
      regions,
      trajectories: list('trajectories').map(t => ({ ...t, country: 'RU' })),
      impacts: list('impacts').map(i => ({ ...i, country: 'RU' })),
      airports: list('airports').filter(a => a && Number.isFinite(Number(a.lat)) && Number.isFinite(Number(a.lon))),
    };
    this.render();
    this.renderStatus();
  }

  /** Цілі/події шару для спільних TrajectoryLayer / ImpactLayer (порожньо, коли шар вимкнено). */
  trajectories() { return this.enabled && this.data ? this.data.trajectories : []; }
  impacts() { return this.enabled && this.data ? this.data.impacts : []; }

  summary() {
    const d = this.data;
    if (!d) return null;
    const active = Object.values(d.regions).filter(r => r.status === 'active');
    return {
      regions: active.length,
      red: active.filter(r => r.level === 'red').length,
      targets: d.trajectories.length,
      impacts: d.impacts.length,
      airports: d.airports.length,
    };
  }

  regionTip(name, r, now) {
    const st = r ? RU_LEVEL_STYLE[r.status === 'active' ? r.level : 'green'] : RU_LEVEL_STYLE.none;
    // над Росією — українські засоби: модель, якщо її названо в повідомленнях, інакше загальна назва (без «Shahed»)
    const ruName = t => (typeof TRAJ_RU_NAMES !== 'undefined' && TRAJ_RU_NAMES[t]) ? TRAJ_RU_NAMES[t].label : ((this.types[t] || {}).label || t);
    const named = r && r.models && typeof TRAJ_RU_MODELS !== 'undefined' ? r.models.map(m => TRAJ_RU_MODELS[m] && TRAJ_RU_MODELS[m].label).filter(Boolean) : [];
    const kinds = named.length ? named.join(', ') : (r && r.types.length ? r.types.map(ruName).join(', ') : '');
    const rows = r ? [
      r.status === 'active'
        ? [['clock', 'з ' + trajClock(r.started)], ['timer', trajDuration(now - r.started)]]
        : ['clock', 'відбій о ' + trajClock(r.ended)],
      kinds ? ['info', kinds] : null,
      ['radio', 'оновлено ' + trajAgeText(r.updated, now) + (r.sources.length ? ' · ' + r.sources.slice(0, 2).map(s => '@' + s).join(' ') : '')],
    ] : [];
    return glassTip({
      color: st.color, title: (r && r.label) || name, sub: st.label + ' · Росія', rows,
      note: r ? 'За повідомленнями російських моніторингових каналів' : '',
    });
  }

  render() {
    this.areas.clearLayers();
    this.marks.clearLayers();
    if (!this.enabled || !this.geo) return;
    const now = Date.now();
    const regions = (this.data && this.data.regions) || {};
    for (const f of this.geo.features || []) {
      const name = f.properties && f.properties.name;
      const r = regions[name];
      const st = r ? RU_LEVEL_STYLE[r.status === 'active' ? r.level : 'green'] : RU_LEVEL_STYLE.none;
      const active = r && r.status === 'active';
      const layer = L.geoJSON(f, {
        pane: 'ruAreas', renderer: this.renderer, interactive: Boolean(r),
        style: {
          color: st.color, weight: active ? 1.6 : 0.8, opacity: active ? 0.9 : 0.45,
          fillColor: st.fill, fillOpacity: st.fillOpacity, dashArray: active ? null : '3 4',
          className: 'ru-area' + (active ? ' is-active level-' + r.level : ''),
        },
      });
      if (r) layer.bindTooltip(() => this.regionTip(name, r, Date.now()), { ...GLASS, sticky: true });
      layer.addTo(this.areas);
    }
    for (const a of (this.data && this.data.airports) || []) {
      const box = document.createElement('span');
      box.className = 'ru-airport';
      box.innerHTML = RU_AIRPORT_SVG;
      const m = L.marker([Number(a.lat), Number(a.lon)], {
        pane: 'impactMarkers', keyboard: false,
        icon: L.divIcon({ className: 'ru-airport-wrap', html: box, iconSize: [22, 22], iconAnchor: [11, 11] }),
      });
      const g = document.createElement('span');
      g.innerHTML = RU_AIRPORT_SVG;
      m.bindTooltip(glassTip({
        color: '#ef4444', glyph: g, title: 'Аеропорт закрито', sub: String(a.label || '').slice(0, 60),
        rows: [[['clock', 'з ' + trajClock(Number(a.at_ms))], ['timer', trajDuration(now - Number(a.at_ms))]]],
        note: 'Обмеження Росавіації — зазвичай через атаку БпЛА',
      }), GLASS);
      m.addTo(this.marks);
    }
  }
}
