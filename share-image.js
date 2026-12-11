/* Знімок видимої частини карти для «Поділитися»: тайли, зони тривог, траєкторії, піктограми цілей
 * і шапка з назвою території, статусом і часом. Малюється в браузері (без сервера) — PNG-Blob.
 * Тайли OpenStreetMap віддають CORS-заголовок, тому app.js вмикає для них crossOrigin.
 */

/** CSS-фільтр тайлів (темна тема) вручну — для браузерів без ctx.filter (Safari). */
function amTileFilterPixels(ctx, w, h, filter) {
  const num = (name, def) => { const m = filter.match(new RegExp(name + '\\(([\\d.]+)')); return m ? Number(m[1]) : def; };
  const gray = num('grayscale', 0), inv = num('invert', 0), bri = num('brightness', 1), con = num('contrast', 1);
  if (!gray && !inv && bri === 1 && con === 1) return;
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], b = d[i + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r += (l - r) * gray; g += (l - g) * gray; b += (l - b) * gray;
    // invert + hue-rotate(180deg) ≈ інверсія яскравості зі збереженням відтінку
    if (inv) {
      const L0 = 0.2126 * r + 0.7152 * g + 0.0722 * b, L1 = L0 + (255 - 2 * L0) * inv, k = L1 - L0;
      r += k; g += k; b += k;
    }
    r = ((r * bri - 128) * con) + 128; g = ((g * bri - 128) * con) + 128; b = ((b * bri - 128) * con) + 128;
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
  ctx.putImageData(img, 0, 0);
}

function amLoadImage(src) {
  return new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });
}

async function amSvgImage(svg, color) {
  const c = svg.cloneNode(true);
  const r = svg.getBoundingClientRect();
  c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  c.setAttribute('width', r.width);
  c.setAttribute('height', r.height);
  c.removeAttribute('style');
  if (color) c.setAttribute('color', color);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(c)], { type: 'image/svg+xml' }));
  try { return await amLoadImage(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

/** JPEG видимої карти. head — {title, status, color}. */
async function amMapImage(map, { title = '', status = '', color = '#ff3b3b', url = '' } = {}) {
  const box = map.getContainer(), R = box.getBoundingClientRect();
  const W = Math.round(R.width), H = Math.round(R.height), scale = Math.min(2, window.devicePixelRatio || 1);
  const headH = 64, footH = 30;
  const cv = document.createElement('canvas');
  cv.width = W * scale; cv.height = (H + headH + footH) * scale;
  const ctx = cv.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#0b1019';
  ctx.fillRect(0, 0, W, H + headH + footH);

  // 1. тайли (окреме полотно — щоб застосувати фільтр теми лише до них)
  const tiles = document.createElement('canvas');
  tiles.width = W * scale; tiles.height = H * scale;
  const tc = tiles.getContext('2d');
  tc.scale(scale, scale);
  tc.fillStyle = getComputedStyle(box).backgroundColor || '#142030';
  tc.fillRect(0, 0, W, H);
  const pane = box.querySelector('.leaflet-tile-pane');
  const filter = pane ? getComputedStyle(pane).filter : 'none';
  const native = 'filter' in tc && filter && filter !== 'none';
  if (native) tc.filter = filter;
  // тайли — <img> або <canvas> (perf.js: фільтр теми вже «вшитий», тоді фільтр панелі — none)
  for (const img of box.querySelectorAll('.leaflet-tile-pane .leaflet-tile-loaded')) {
    const r = img.getBoundingClientRect();
    if (r.right < R.left || r.left > R.right || r.bottom < R.top || r.top > R.bottom) continue;
    try { tc.drawImage(img, r.left - R.left, r.top - R.top, r.width, r.height); } catch { /* */ }
  }
  tc.filter = 'none';
  if (!native && filter && filter !== 'none') {
    try { tc.setTransform(1, 0, 0, 1, 0, 0); amTileFilterPixels(tc, tiles.width, tiles.height, filter); } catch { /* тайли без CORS */ }
  }
  ctx.drawImage(tiles, 0, headH, W, H);

  // 2. векторні шари (зони тривог, межі, траєкторії, зони ураження) — у порядку панелей
  const svgs = [...box.querySelectorAll('.leaflet-pane > svg, .leaflet-pane svg.leaflet-zoom-animated')]
    .filter((s, i, a) => a.indexOf(s) === i)
    .sort((a, b) => (Number(getComputedStyle(a.closest('.leaflet-pane')).zIndex) || 0) - (Number(getComputedStyle(b.closest('.leaflet-pane')).zIndex) || 0));
  for (const svg of svgs) {
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    try { ctx.drawImage(await amSvgImage(svg), r.left - R.left, r.top - R.top + headH, r.width, r.height); } catch { /* */ }
  }

  // 3. піктограми цілей, вибухів і точок запуску: кружок кольору цілі + силует
  const icons = [...box.querySelectorAll('.leaflet-marker-pane .leaflet-marker-icon, .leaflet-pane .leaflet-marker-icon')]
    .filter((e, i, a) => a.indexOf(e) === i && e.offsetParent !== null);
  for (const el of icons) {
    const boom = el.querySelector('.impact');
    if (boom) {                                  // вибух / ППО: світна пляма (силует там розфарбований CSS)
      const r = boom.getBoundingClientRect();
      const cx = r.left - R.left + r.width / 2, cy = r.top - R.top + r.height / 2 + headH;
      if (cx < 0 || cx > W || cy < headH || cy > headH + H) continue;
      const pvo = boom.classList.contains('is-intercept') || /pvo/.test(boom.className);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 11);
      g.addColorStop(0, '#fff'); g.addColorStop(0.25, pvo ? '#86efac' : '#ffd43b'); g.addColorStop(0.55, pvo ? '#22c55e' : '#ff8a1f'); g.addColorStop(1, 'rgba(255,59,31,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.fill();
      continue;
    }
    const badge = el.querySelector('.target-badge, .traj-launch, .launch-site') || el;
    const glyph = badge.querySelector('svg');
    if (!glyph) continue;
    const r = badge.getBoundingClientRect();
    const cx = r.left - R.left + r.width / 2, cy = r.top - R.top + r.height / 2 + headH;
    if (cx < -20 || cx > W + 20 || cy < headH - 20 || cy > headH + H + 20) continue;
    const cs = getComputedStyle(badge);
    const col = (cs.getPropertyValue('--marker-color') || '').trim() || cs.color || '#ff9638';
    const op = Number(cs.opacity) || 1;
    ctx.globalAlpha = Math.max(0.35, op);
    const rad = Math.max(9, Math.min(17, r.width / 2));
    if (badge.classList.contains('target-badge')) {
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(11,16,25,.88)'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.stroke();
    }
    try {
      const gr = glyph.getBoundingClientRect();
      const img = await amSvgImage(glyph, col);
      ctx.save();
      const tr = getComputedStyle(glyph).transform;
      ctx.translate(gr.left - R.left + gr.width / 2, gr.top - R.top + gr.height / 2 + headH);
      if (tr && tr !== 'none') { const m = new DOMMatrix(tr); ctx.transform(m.a, m.b, m.c, m.d, 0, 0); }
      const gw = glyph.width?.baseVal?.value || gr.width, gh = glyph.height?.baseVal?.value || gr.height;
      ctx.drawImage(img, -gw / 2, -gh / 2, gw, gh);
      ctx.restore();
    } catch { /* */ }
    const cnt = el.querySelector('.target-count');
    if (cnt && cnt.textContent) {
      ctx.font = '800 10px system-ui, sans-serif';
      const tw = ctx.measureText(cnt.textContent).width + 8;
      ctx.fillStyle = '#0b1019'; ctx.strokeStyle = col; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect?.(cx + rad - 6, cy - rad - 6, tw, 15, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.fillText(cnt.textContent, cx + rad - 2, cy - rad + 5);
    }
    ctx.globalAlpha = 1;
  }

  // 4. шапка й підпис
  ctx.fillStyle = '#0b1019';
  ctx.fillRect(0, 0, W, headH);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 5, headH);
  ctx.fillStyle = '#fff';
  ctx.font = '800 17px system-ui, -apple-system, sans-serif';
  ctx.fillText(title, 16, 26, W - 32);
  ctx.fillStyle = color;
  ctx.font = '650 13px system-ui, -apple-system, sans-serif';
  ctx.fillText(status, 16, 47, W - 150);
  ctx.fillStyle = '#9fb0c5';
  ctx.font = '600 12px system-ui, -apple-system, sans-serif';
  const when = new Date().toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  ctx.textAlign = 'right';
  ctx.fillText(when, W - 14, 47);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0b1019';
  ctx.fillRect(0, headH + H, W, footH);
  ctx.fillStyle = '#8fa3bb';
  ctx.font = '600 11px system-ui, -apple-system, sans-serif';
  ctx.fillText('AIR MONITOR · ' + (url || location.host + location.pathname).replace(/^https?:\/\//, '').slice(0, 90), 12, headH + H + 19, W - 24);

  return await new Promise((ok, fail) => {
    try { cv.toBlob(b => (b ? ok(b) : fail(Error('toBlob'))), 'image/jpeg', 0.9); } catch (e) { fail(e); }
  });
}

if (typeof module !== 'undefined') module.exports = { amTileFilterPixels };
