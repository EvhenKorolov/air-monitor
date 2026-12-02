/* Шар «Окуповані території»: межа ТОТ за DeepStateMap (бот оновлює щогодини, /api/frontline).
 * Червоне штрихування — окуповано; сіре — статус невідомий («сіра зона»).
 * Шар неінтерактивний, щоб не заважати вибору області кліком.
 */
// Межа ТОТ — власний колір (пурпурний), щоб не плутати з червоною заливкою тривог:
// темна «підкладка» + яскрава лінія поверх — видно і на світлій мапі, і на червоній/жовтій заливці.
const FRONTLINE_STYLE = {
  occupied: { color: '#d946ef', weight: 2.6, opacity: 0.95, fillColor: '#86198f', fillOpacity: 0.13 },
  contested: { color: '#a8a29e', weight: 1.4, opacity: 0.85, fillColor: '#a8a29e', fillOpacity: 0.12, dashArray: '4 4' },
};
const FRONTLINE_CASING = { occupied: { color: '#1e0627', weight: 6, opacity: 0.55, fill: false } };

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
      const status = f && f.properties && f.properties.status;
      const st = FRONTLINE_STYLE[status];
      if (!st || !f.geometry) continue;
      if (FRONTLINE_CASING[status]) {
        L.geoJSON(f, { pane: 'frontline', renderer: this.renderer, interactive: false,
          style: { ...FRONTLINE_CASING[status], className: 'frontline-casing' } }).addTo(this.group);
      }
      L.geoJSON(f, {
        pane: 'frontline', renderer: this.renderer, interactive: false,
        style: { ...st, className: 'frontline-' + f.properties.status },
      }).addTo(this.group);
    }
  }
}
