/* Режим запису кадрів для карти-GIF у Telegram-боті: index.html?capture=1&lat=…&lon=…&km=30&min=30&frames=24&places=…
 * Сторінка показує лише карту (ті самі піктограми, траєкторії, вибухи, ППО, зони, ТОТ, що й у застосунку)
 * у квадраті ±km навколо місць і програє останні min хвилин з /api/history.
 * Бот (services/air_capture.py) викликає window.amCapture.show(i) і знімає скриншот кожного кадру.
 */
(() => {
  'use strict';
  if (typeof CAPTURE === 'undefined' || !CAPTURE || !map) return;
  const P = new URLSearchParams(location.search);
  const lat = Number(P.get('lat')), lon = Number(P.get('lon'));
  const km = Math.max(5, Math.min(150, Number(P.get('km')) || 30));
  const minutes = Math.max(5, Math.min(180, Number(P.get('min')) || 30));
  const count = Math.max(1, Math.min(60, Number(P.get('frames')) || 24));
  const title = P.get('title') || '';
  const places = (P.get('places') || '').split(';').map(s => {
    const [name, la, lo, r] = s.split('|');
    return { name: name || 'Місце', lat: Number(la), lon: Number(lo), r: Number(r) || 5 };
  }).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon));
  const state = { status: 'loading', error: null, frames: [], times: [] };
  const api = window.amCapture = { get status() { return state.status; }, get error() { return state.error; }, count, show, cardSize: null };
  document.body.classList.add('is-capture');
  // режим «картка тривоги» (&card=<base64url JSON>): карта вписана в картку з описом — для повідомлень у чат
  let card = null, cardClock = null;
  try {
    const raw = P.get('card');
    if (raw) {
      const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
      const bytes = Uint8Array.from(atob(b64 + '==='.slice((b64.length + 3) % 4)), c => c.charCodeAt(0));
      card = JSON.parse(new TextDecoder().decode(bytes));
    }
  } catch { card = null; }
  if (card) buildCard(card);

  // ---- вигляд карти: квадрат ±km навколо центру ----
  const cLat = Number.isFinite(lat) ? lat : places.length ? places.reduce((a, p) => a + p.lat, 0) / places.length : 48.5;
  const cLon = Number.isFinite(lon) ? lon : places.length ? places.reduce((a, p) => a + p.lon, 0) / places.length : 31.2;
  const dLat = km / 111.0, dLon = km / (111.32 * Math.cos(cLat * Math.PI / 180));
  map.options.maxZoom = 14;
  map.invalidateSize({ pan: false });
  map.fitBounds([[cLat - dLat, cLon - dLon], [cLat + dLat, cLon + dLon]], { animate: false, padding: [0, 0] });

  // ---- місця: зірки (як у «Мої місця») + коло радіуса сповіщень ----
  if (placesPanel && !card) {
    placesPanel.places = places.map((p, i) => ({ id: 'c' + i, name: p.name, lat: p.lat, lon: p.lon }));
    placesPanel.draw();
  }
  for (const p of places) {
    L.circle([p.lat, p.lon], { radius: p.r * 1000, color: '#ffffff', weight: 2, opacity: .7, dashArray: '6 6', fill: false, interactive: false }).addTo(map);
    L.marker([p.lat, p.lon], { interactive: false, keyboard: false, zIndexOffset: 900,
      icon: L.divIcon({ className: 'cap-place-label', html: `<span>${p.name.replace(/[<>&]/g, '')}</span>`, iconSize: [0, 0], iconAnchor: [0, 26] }) }).addTo(map);
  }

  // ---- картка тривоги: той самий «скляний» дизайн, що й підказка цілі на карті (glassTip) ----
  function buildCard(c) {
    document.body.classList.add('is-card');
    const LV = { red: ['#ff3b3b', 'червоний рівень'], yellow: ['#ffc928', 'жовтий рівень'], green: ['#35d878', ''] };
    const [color, levelText] = LV[c.level] || LV.red;
    const end = c.status === 'end';
    document.body.style.setProperty('--cc', color);
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const clock = ms => (typeof trajClock === 'function' ? trajClock(ms) : new Date(ms).toLocaleTimeString('uk-UA', { timeZone: 'Europe/Kyiv', hour: '2-digit', minute: '2-digit' }));
    const dur = ms => (typeof trajDuration === 'function' ? trajDuration(ms) : String(Math.round(ms / 60000)) + ' хв');
    let glyph;
    const mainType = (c.counts && c.counts[0] && c.counts[0].type) || 'general';
    if (!end && typeof iconNode === 'function') glyph = iconNode((TYPES[mainType] || TYPES.general).icon, '');
    else {
      glyph = document.createElement('span');
      glyph.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>';
      glyph = glyph.firstChild;
    }
    // started_ms немає — картка «загроза поруч» без оголошеної тривоги: рядка з часом початку не показуємо
    const rows = end && !c.started_ms ? [
      [['clock', 'відбій о ' + clock(c.ended_ms || Date.now())]],
    ] : end ? [
      [['clock', `${clock(c.started_ms)} – ${clock(c.ended_ms)}`], ['timer', 'тривалість ' + dur((c.ended_ms || Date.now()) - c.started_ms)]],
    ] : c.started_ms ? [
      [['clock', 'оголошено ' + clock(c.started_ms)], ['timer', dur(Date.now() - c.started_ms)]],
    ] : [];
    if (c.reason) rows.push(['info', c.reason]);
    rows.push(['radio', 'за повідомленнями моніторингових каналів · станом на ' + clock(c.updated_ms || Date.now())]);
    const tip = glassTip({
      color, glyph,
      title: c.city || '',
      sub: c.sub || (end ? 'Відбій повітряної тривоги' : 'Повітряна тривога · ' + levelText),
      rows,
      note: c.note || (end ? 'Загрозу знято. Будьте уважні — тривога може повторитися.' : 'Прямуйте в укриття.'),
      quote: c.quote || '',
    });
    tip.classList.add('cc-gt');
    // загрози за типами — компактні «чипи» в стилі підказки (піктограма + кількість + тип)
    const chips = el('div', 'cc-chips');
    for (const x of c.counts || []) {
      const v = TYPES[x.type] || TYPES.general;
      const chip = el('span', 'cc-chip');
      chip.style.setProperty('--chip', v.mapColor || v.color || '#e5e7eb');
      if (typeof iconNode === 'function') chip.append(iconNode(v.icon, v.label, 'cc-chip-glyph'));
      chip.append(el('b', null, String(x.n)), el('span', null, x.label || v.short || v.label));
      chips.append(chip);
    }
    if (c.pvo) { const ch = el('span', 'cc-chip is-pvo'); ch.append(el('b', null, String(c.pvo)), el('span', null, 'ППО / збито')); chips.append(ch); }
    if (c.booms) { const ch = el('span', 'cc-chip is-boom'); ch.append(el('b', null, String(c.booms)), el('span', null, 'вибухи')); chips.append(ch); }
    const rowsBox = tip.querySelector('.gt-rows');
    if (chips.children.length) (rowsBox ? rowsBox.after(chips) : tip.append(chips));
    const frame = el('div', 'cc-map');
    // анімована картка (frames > 1): час кадру й шкала поверх карти
    if (count > 1) {
      cardClock = el('div', 'cc-clock');
      cardClock.innerHTML = '<b></b><i class="cc-bar"><i></i></i><span>зараз</span>';
      frame.append(cardClock);
    }
    const quote = tip.querySelector('.gt-quote');
    tip.insertBefore(frame, tip.querySelector('.gt-note') || quote || null);
    const root = el('div', 'cc-card leaflet-tooltip glass-tip');
    root.style.setProperty('--gt-c', color);
    root.append(tip);
    document.body.append(root);
    const wrap = document.querySelector('.mapwrap');
    if (wrap) frame.append(wrap);
  }

  // ---- верхня плашка: назва, час; нижня — шкала часу ----
  const hud = document.createElement('div');
  hud.className = 'cap-hud';
  hud.innerHTML = '<div class="cap-top"><b class="cap-title"></b><span class="cap-time"></span></div>' +
    '<div class="cap-bottom"><span class="cap-from"></span><i class="cap-bar"><i></i></i><span>зараз</span></div>' +
    '<div class="cap-credit">© OpenStreetMap · DeepStateMap · Air Monitor</div>';
  hud.querySelector('.cap-title').textContent = title || places.map(p => p.name).join(', ') || 'Обстановка';
  document.body.append(hud);
  const timeEl = hud.querySelector('.cap-time'), barEl = hud.querySelector('.cap-bar > i');

  const fmt = ms => new Date(ms).toLocaleTimeString('uk-UA', { timeZone: 'Europe/Kyiv', hour: '2-digit', minute: '2-digit' });
  const codeOf = r => !r || r.status !== 'active' ? null : r.level === 'red' ? 'r' : r.level === 'yellow' ? 'y' : r.scope === 'district' ? 'd' : 'a';

  async function load() {
    const now = Date.now(), from = now - minutes * 60000;
    const [hist, live] = await Promise.all([
      fetch(API_BASE + '/history?hours=' + Math.ceil(minutes / 60 + 0.3), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetchAlerts().catch(() => null),
    ]);
    const frames = ((hist && hist.frames) || []).filter(f => f.t >= from - 15 * 60000).sort((a, b) => a.t - b.t)
      .map(f => ({ t: f.t, tracks: f.v.map(k => hist.versions[k]).filter(v => v && !v.ru), regions: f.r || {} }));
    if (live && Number.isFinite(live.updated_at_ms)) {
      const regions = {};
      for (const [k, r] of Object.entries(live.regions || {})) { const c = codeOf(r); if (c) regions[k] = c; }
      frames.push({ t: now, tracks: (live.trajectories || []).filter(t => t && t.country !== 'RU'), regions, live: true });
    }
    const impacts = ((hist && hist.impacts) || []).concat((live && live.impacts) || [])
      .filter(i => i && !['power', 'power_sched'].includes(i.kind));
    // шлях кожної цілі: (час, позиція) — для плавного руху між повідомленнями й лінії «пройдений шлях»
    const paths = new Map();
    for (const f of frames) for (const t of f.tracks) {
      const p = t.current_point && Number.isFinite(t.current_point.lat) && t.current_point.scope !== 'region' ? t.current_point : null;
      if (!p) continue;
      const at = t.updated_ms || t.at_ms || f.t, seq = paths.get(String(t.id)) || [];
      const last = seq[seq.length - 1];
      if (!last || ((last.p.lat !== p.lat || last.p.lon !== p.lon) && at >= last.t)) seq.push({ t: at, p });
      paths.set(String(t.id), seq);
    }
    const start = frames.length ? Math.max(from, Math.min(frames[0].t, now)) : now;
    state.times = count === 1 || now - start < 60000 ? [now] : Array.from({ length: count }, (_, i) => start + (now - start) * i / (count - 1));
    state.frames = frames; state.impacts = impacts; state.paths = paths;
    hud.querySelector('.cap-from').textContent = '−' + Math.round((now - start) / 60000) + ' хв';
    api.count = state.times.length;
  }

  function interp(seq, t) {
    if (!seq || !seq.length) return null;
    if (t <= seq[0].t) return seq[0].p;
    for (let i = 1; i < seq.length; i++) {
      const a = seq[i - 1], b = seq[i];
      if (t <= b.t) { const k = (t - a.t) / Math.max(1, b.t - a.t); return { ...b.p, lat: a.p.lat + (b.p.lat - a.p.lat) * k, lon: a.p.lon + (b.p.lon - a.p.lon) * k }; }
    }
    return seq[seq.length - 1].p;
  }

  function show(i) {
    const t = state.times[Math.max(0, Math.min(state.times.length - 1, i))] ?? Date.now();
    let f = null;
    for (const x of state.frames) if (x.t <= t + 1) f = x;
    f = f || state.frames[0] || { t, tracks: [], regions: {} };
    const tracks = f.tracks.map(tr => {
      const seq = (state.paths.get(String(tr.id)) || []).filter(s => s.t <= t + 1);
      const cur = interp(seq, t);
      if (!cur) return tr;
      return { ...tr, current_point: { ...(tr.current_point || {}), ...cur }, points: seq.map(s => s.p).concat([cur]), updated_ms: Math.min(t, tr.updated_ms || t) };
    });
    const impacts = state.impacts.filter(x => { const at = x.updated_ms || x.at_ms || 0; return at <= t && t - at <= 20 * 60000; });
    replay?.onFrame({ t, trajectories: tracks, impacts, regions: f.regions || {} });
    timeEl.textContent = fmt(t);
    barEl.style.width = (state.times.length > 1 ? (i / (state.times.length - 1)) * 100 : 100) + '%';
    if (cardClock) {
      cardClock.hidden = state.times.length < 2;
      cardClock.querySelector('b').textContent = fmt(t);
      cardClock.querySelector('.cc-bar > i').style.width = barEl.style.width;
    }
    return new Promise(res => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(res, 120))));
  }

  function tilesLoaded(timeout = 12000) {
    return new Promise(res => {
      let layer = null;
      map.eachLayer(l => { if (l instanceof L.TileLayer) layer = l; });
      if (!layer) return res();
      const done = () => res();
      if (!layer._loading) return setTimeout(done, 300);
      layer.once('load', () => setTimeout(done, 300));
      setTimeout(done, timeout);
    });
  }

  function boundariesLoaded(timeout = 15000) {
    return new Promise(res => {
      if (boundaryMap && boundaryMap.loaded && boundaryMap.loaded.oblast) return res();
      map.once('civilboundariesloaded', () => res());
      setTimeout(res, timeout);
    });
  }

  (async () => {
    try {
      replay?.onEnter();
      await Promise.all([load(), boundariesLoaded(), tilesLoaded()]);
      await show(0);
      await tilesLoaded(4000);
      if (card) {
        const r = document.querySelector('.cc-card').getBoundingClientRect();
        api.cardSize = { w: Math.ceil(r.width + r.left * 2), h: Math.ceil(r.bottom + r.top) };
      }
      state.status = 'ready';
    } catch (e) {
      state.error = String(e && e.message || e);
      state.status = 'error';
    }
  })();
})();
