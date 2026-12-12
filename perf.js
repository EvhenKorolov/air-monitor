/* Швидкодія карти на звичайних ПК і Android (заміри: панорамування 15 → ~55 кадрів/с).
 *
 * 1. Тайли з «вшитим» фільтром теми: CSS-фільтр (grayscale/invert/hue-rotate) на всій панелі тайлів
 *    браузер перераховує на кожному кадрі руху карти. Тут фільтр застосовується один раз — коли тайл
 *    малюється на canvas. Де canvas-фільтра немає (старий Safari) — як раніше, CSS-фільтр.
 * 2. Під час руху / зуму карти нескінченні анімації піктограм ставляться на паузу (клас am-moving).
 * 3. Легкий режим (am-lite) для всього, крім iPhone / iPad / Mac: без розмиття фону (backdrop-filter)
 *    над картою — воно перераховується щоразу, коли під ним щось рухається. Примусово: localStorage
 *    am-lite = '1' або '0'.
 */
(() => {
  const root = document.documentElement;
  let forced = null;
  try { forced = localStorage.getItem('am-lite'); } catch { /* */ }
  const apple = /iPhone|iPad|iPod|Macintosh|Mac OS X/.test(navigator.userAgent);
  const weak = (navigator.deviceMemory && navigator.deviceMemory <= 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
  if (forced === '1' || (forced !== '0' && (!apple || weak))) root.classList.add('am-lite');
})();

/** true, якщо canvas справді застосовує CSS-фільтри (Chrome, Edge, Firefox). Перевіряємо пікселем: у Safari
 *  (iPhone) такої властивості немає, але присвоєне значення «запам'ятовується» на об'єкті — карта лишалась світлою. */
const AM_CANVAS_FILTER = (() => {
  try {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const c = cv.getContext('2d');
    if (!('filter' in c)) return false;
    c.filter = 'invert(1)';
    c.fillStyle = '#fff';
    c.fillRect(0, 0, 1, 1);
    const px = c.getImageData(0, 0, 1, 1).data;
    return px[3] === 255 && px[0] < 40;
  } catch { return false; }
})();

/** Поточний фільтр тайлів за темою — з тих самих CSS-правил (.leaflet-tile-pane), через прихований зразок. */
function amTileFilter() {
  let probe = document.getElementById('am-tile-probe');
  if (!probe) {
    probe = document.createElement('div');
    probe.id = 'am-tile-probe';
    probe.className = 'leaflet-tile-pane';
    probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none';
    document.body.append(probe);
  }
  const f = getComputedStyle(probe).filter;
  return f && f !== 'none' ? f : 'none';
}

/** Шар тайлів OSM: з canvas-фільтром, якщо можна, інакше звичайний L.tileLayer. */
function amTileLayer(url, options) {
  if (!AM_CANVAS_FILTER || !window.L) return L.tileLayer(url, options);
  document.documentElement.classList.add('am-baked');
  const Baked = L.TileLayer.extend({
    createTile(coords, done) {
      const size = this.getTileSize();
      const cv = document.createElement('canvas');
      cv.width = size.x; cv.height = size.y;
      cv.complete = false;     // Leaflet (_abortLoading) прибирає «недовантажені» тайли — як у <img>
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => {
        const ctx = cv.getContext('2d');
        ctx.filter = this._amFilter || 'none';
        ctx.drawImage(img, 0, 0, size.x, size.y);
        cv._amImg = img;         // для перефарбовування при зміні теми без повторного завантаження
        cv.complete = true;
        done(null, cv);
      };
      img.onerror = e => done(e, cv);
      img.src = this.getTileUrl(coords);
      return cv;
    },
  });
  const layer = new Baked(url, options);
  layer._amFilter = amTileFilter();
  // тема змінилась (день / ніч / світла) — перемальовуємо тайли з новим фільтром
  new MutationObserver(() => {
    const f = amTileFilter();
    if (f === layer._amFilter) return;
    layer._amFilter = f;
    // перефарбовуємо наявні тайли (redraw() у Leaflet ламається на дробовому зумі телефона)
    for (const t of Object.values(layer._tiles || {})) {
      const cv = t.el, img = cv && cv._amImg;
      if (!img) continue;
      const ctx = cv.getContext('2d');
      ctx.filter = 'none';
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.filter = f;
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return layer;
}

/** Пауза анімацій піктограм на час руху карти. */
function amPauseWhileMoving(map) {
  if (!map) return;
  const box = map.getContainer();
  let timer = 0;
  map.on('movestart zoomstart', () => { clearTimeout(timer); box.classList.add('am-moving'); });
  map.on('moveend zoomend', () => { clearTimeout(timer); timer = setTimeout(() => box.classList.remove('am-moving'), 180); });
}

if (typeof module !== 'undefined') module.exports = { amTileFilter };
