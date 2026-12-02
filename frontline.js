/* Шар «Окуповані території»: межа ТОТ за DeepStateMap (бот оновлює щогодини, /api/frontline).
 * Червоне штрихування — окуповано; сіре — статус невідомий («сіра зона»).
 * Шар неінтерактивний, щоб не заважати вибору області кліком.
 */
const FRONTLINE_STYLE = {
  occupied: { color: '#ef4444', weight: 1.6, opacity: 0.85, fillColor: '#a52714', fillOpacity: 0.2 },
  contested: { color: '#bcaaa4', weight: 1, opacity: 0.6, fillColor: '#bcaaa4', fillOpacity: 0.14, dashArray: '3 4' },
};

class FrontlineLayer {
  constructor(map, url, opts = {}) {
    this.map = map;
    this.url = url;
    this.onStatus = opts.onStatus || (() => {});
    this.visible = true;
    this.data = null;
    map.createPane('frontline');
    map.getPane('frontline').style.zIndex = 426;           // над районами (420), під траєкторіями (430)
    map.getPane('frontline').style.pointerEvents = 'none';
    this.renderer = L.svg({ pane: 'frontline', padding: 0.4 });
    this.group = L.layerGroup().addTo(map);
    this.timer = null;
    if (map.attributionControl) {
      map.attributionControl.addAttribution('Лінія фронту: <a href="https://deepstatemap.live" target="_blank" rel="noopener">DeepStateMap</a>');
    }
  }

  async load() {
    try {
      const r = await fetch(this.url, { cache: 'no-cache' });
      if (!r.ok) throw Error('HTTP ' + r.status);
      const g = await r.json();
      if (!g || !Array.isArray(g.features)) throw Error('некоректні дані');
      this.data = g;
      this.render();
      this.onStatus(this.status());
    } catch (e) {
      console.warn('[FRONTLINE]', e);
      this.onStatus(this.data ? this.status() : 'Лінія фронту недоступна (' + String(e.message || e) + ')');
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.load(), (this.data ? 30 : 5) * 60 * 1000);
  }

  status() {
    const d = this.data;
    if (!d) return '';
    const t = Number(d.updated_ms) || Number(d.fetched_ms);
    const when = t ? new Date(t).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
    return `Лінія фронту: DeepStateMap, оновлено ${when}`;
  }

  setVisible(on) {
    this.visible = Boolean(on);
    this.render();
  }

  render() {
    this.group.clearLayers();
    if (!this.visible || !this.data) return;
    for (const f of this.data.features) {
      const st = FRONTLINE_STYLE[f && f.properties && f.properties.status];
      if (!st || !f.geometry) continue;
      L.geoJSON(f, {
        pane: 'frontline', renderer: this.renderer, interactive: false,
        style: { ...st, className: 'frontline-' + f.properties.status },
      }).addTo(this.group);
    }
  }
}
