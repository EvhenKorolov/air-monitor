/* Макет «карта на весь екран» — однаковий на телефоні й комп’ютері.
 * Комп’ютер (≥ 800 px): зліва зверху — плаваюча картка «Обстановка» (статус, вибір області, таймер),
 *   унизу — смуга-легенда, над нею — панель із вкладками Місця · Шари · Стрічка.
 * Телефон: усе в одній висувній шторці знизу з вкладками Огляд · Місця · Шари · Стрічка.
 * Карта займає весь екран; зверху — компактна напівпрозора панель із назвою й кнопками,
 * знизу — висувна панель із трьома положеннями (згорнута / половина / повна) і вкладками:
 *   Огляд · Місця · Шари · Стрічка.
 * Наявні елементи сторінки ПЕРЕНОСЯТЬСЯ (а не копіюються), тож увесь код app.js працює як раніше.
 * На ширшому екрані (поворот планшета) все повертається на свої місця.
 */
(() => {
  'use strict';
  const MQ = window.matchMedia(/[?&]classic\b/.test(location.search) ? '(max-width: 0px)' : 'all');   // ?classic — старий макет
  const WIDE = window.matchMedia('(min-width: 800px)');
  const $ = id => document.getElementById(id);
  const q = sel => document.querySelector(sel);
  const TABS = [
    ['overview', 'Огляд', '<path d="M4 13h4v7H4zM10 4h4v16h-4zM16 9h4v11h-4z"/>'],
    ['places', 'Місця', '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21Z"/><circle cx="12" cy="10" r="2.3"/>'],
    ['layers', 'Шари', '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/>'],
    ['feed', 'Стрічка', '<path d="M5 6h14M5 12h14M5 18h9"/>'],
  ];
  let moves = [], sheet = null, float = null, legend = null, state = 'peek', tab = 'overview', active = false, drag = null, suppressClick = false;
  let desktop = false;
  let peekToggle = null, npSlot = null, lgOpenBtn = null;
  const themed = new Set();

  function move(node, target) {
    if (!node || !target) return;
    moves.push([node, node.parentNode, node.nextSibling]);
    target.append(node);
  }

  function build() {
    sheet = document.createElement('aside');
    sheet.id = 'm-sheet';
    sheet.setAttribute('aria-label', 'Панель інформації');
    sheet.innerHTML = '<div class="m-grab" role="button" tabindex="0" aria-label="Розгорнути або згорнути панель"><span></span></div>' +
      '<div class="m-peek"></div><nav class="m-tabs" role="tablist"></nav><div class="m-panes"></div>';
    const tabs = sheet.querySelector('.m-tabs'), panes = sheet.querySelector('.m-panes');
    for (const [key, label, icon] of TABS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.tab = key;
      b.setAttribute('role', 'tab');
      b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg><span>${label}</span>`;
      b.onclick = () => { setTab(key); if (state === 'peek') setState('half'); };
      tabs.append(b);
      const pane = document.createElement('section');
      pane.className = 'm-pane';
      pane.dataset.pane = key;
      pane.setAttribute('role', 'tabpanel');
      panes.append(pane);
    }
    document.body.append(sheet);
    return sheet;
  }

  function pane(key) { return sheet.querySelector(`.m-pane[data-pane="${key}"]`); }

  /** Плаваюча картка «Обстановка» (комп’ютер): згортається до рядка статусу. */
  function buildFloat() {
    float = document.createElement('aside');
    float.id = 'm-float';
    float.setAttribute('aria-label', 'Обстановка у вибраній області');
    float.innerHTML = '<div class="mf-head"><div class="mf-status"></div><button type="button" class="mf-toggle" aria-label="Згорнути або розгорнути">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg></button></div>' +
      '<div class="mf-body"><div class="mf-col mf-main"></div><div class="mf-row mf-time"></div><div class="mf-foot"></div></div>';
    let collapsed = false;
    try { collapsed = localStorage.getItem('am-float-collapsed') === '1'; } catch { /* */ }
    const set = v => {
      collapsed = v;
      float.classList.toggle('is-collapsed', v);
      float.querySelector('.mf-toggle').setAttribute('aria-expanded', String(!v));
      try { localStorage.setItem('am-float-collapsed', v ? '1' : '0'); } catch { /* */ }
      measure();
    };
    float.querySelector('.mf-toggle').onclick = () => set(!collapsed);
    float.querySelector('.mf-status').onclick = () => { if (collapsed) set(false); };
    set(collapsed);
    return float;
  }

  /** Смуга внизу екрана (комп’ютер): кнопка «Легенда карти» + короткі кольори рівнів тривоги. */
  function buildLegend() {
    legend = document.createElement('footer');
    legend.id = 'm-legend';
    legend.setAttribute('aria-label', 'Легенда карти');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lg-toggle';
    btn.setAttribute('aria-controls', 'lg-panel');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/></svg>'
      + '<span>Легенда карти</span><svg class="lg-chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>';
    btn.onclick = () => setLegendOpen(lgPanel?.hidden);
    const mini = document.createElement('div');
    mini.className = 'lg-mini';
    mini.setAttribute('aria-hidden', 'true');
    mini.innerHTML = '<span><i style="background:#ff3b3b"></i>Ракети / атака</span><span><i style="background:#ffc928"></i>БпЛА</span>'
      + '<span><i style="background:#35d878"></i>Спокійно</span><span><i class="lg-mini-conf">✓2</i>2+ канали</span>';
    legend.append(btn, mini);
    return legend;
  }

  /* ---------- легенда карти: згорнуте меню з групами ---------- */
  const LG_KEY = 'am-legend-open';
  let lgPanel = null;
  function buildLegendPanel() {
    lgPanel = document.createElement('section');
    lgPanel.id = 'lg-panel';
    lgPanel.className = 'lg-panel';
    lgPanel.hidden = true;
    lgPanel.setAttribute('role', 'dialog');
    lgPanel.setAttribute('aria-label', 'Легенда карти');
    lgPanel.innerHTML = '<header class="lg-head"><b>Легенда карти</b><button type="button" class="lg-close" aria-label="Закрити легенду">'
      + '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>'
      + '<div class="lg-groups">'
      + '<section class="lg-group" data-g="areas"><h4>Статус областей</h4></section>'
      + '<section class="lg-group" data-g="targets"><h4>Типи цілей</h4></section>'
      + '<section class="lg-group" data-g="marks"><h4>Позначки на карті</h4></section></div>';
    lgPanel.querySelector('.lg-close').onclick = () => setLegendOpen(false);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && lgPanel && !lgPanel.hidden) setLegendOpen(false); });
    document.addEventListener('pointerdown', e => {     // телефон: дотик поза легендою — закрити
      if (!lgPanel || lgPanel.hidden || desktop) return;
      if (lgPanel.contains(e.target) || e.target.closest?.('.lg-map-toggle,.lg-open-btn')) return;
      setLegendOpen(false);
    }, true);
    return lgPanel;
  }

  function fillLegend() {
    if (!lgPanel) buildLegendPanel();
    document.body.append(lgPanel);
    syncTheme(lgPanel);
    const g = k => lgPanel.querySelector(`[data-g="${k}"]`);
    const tl = $('trajectory-legend');
    move(tl?.querySelector('.legend-levels'), g('areas'));
    move(q('#widget > .legend-row'), g('areas'));
    move($('threat-key'), g('targets'));
    move(tl?.querySelector('.trajectory-legend-items'), g('marks'));
  }

  function setLegendOpen(open, remember = true) {
    if (!lgPanel) return;
    lgPanel.hidden = !open;
    document.body.classList.toggle('lg-open', !!open);
    for (const b of document.querySelectorAll('.lg-toggle,.lg-map-toggle,.lg-open-btn')) {
      b.setAttribute('aria-expanded', String(!!open));
      b.classList.toggle('is-on', !!open);
    }
    if (remember && desktop) { try { localStorage.setItem(LG_KEY, open ? '1' : '0'); } catch { /* */ } }
  }
  window.amSheet = { expanded: () => active && state !== 'peek', collapse: () => setState('peek') };
  window.amLegend = { toggle: () => setLegendOpen(lgPanel ? lgPanel.hidden : false), open: () => setLegendOpen(true) };

  function syncTheme(el) {
    const widget = $('widget');
    if (!widget || !el) return;
    themed.add(el);
    const sync = () => {
      for (const t of themed) {
        for (const c of [...t.classList]) if (c.startsWith('theme-')) t.classList.remove(c);
        for (const c of widget.classList) if (c.startsWith('theme-')) t.classList.add(c);
      }
    };
    sync();
    if (!widget.dataset.themeObserved) {
      widget.dataset.themeObserved = '1';
      new MutationObserver(sync).observe(widget, { attributes: true, attributeFilter: ['class'] });
    }
  }

  function placeMobile(peek) {
    // згорнута панель: статус обраної області + чипи цілей (клік — переліт до цілі)
    move(q('.sidebar > .header'), peek);
    // кнопка-шеврон у плашці статусу: згорнути панель до самої плашки (і віджета «Зараз грає») або розгорнути «Огляд»
    if (!peekToggle) {
      peekToggle = document.createElement('button');
      peekToggle.type = 'button';
      peekToggle.className = 'mp-toggle';
      peekToggle.setAttribute('aria-label', 'Згорнути або розгорнути огляд');
      peekToggle.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>';
      peekToggle.onclick = e => { e.stopPropagation(); if (state === 'peek') { setTab('overview'); setState('half'); } else setState('peek'); };
    }
    q('#m-sheet .m-peek > .header')?.append(peekToggle);
    // місце для віджета «Зараз грає» — одразу під плашкою тривоги (now-playing.js переносить його сюди)
    if (!npSlot) { npSlot = document.createElement('div'); npSlot.className = 'm-np-slot'; }
    peek.append(npSlot);
    move($('area-filter-pill'), peek);
    move($('me-threat'), peek);
    move($('threat-counts'), peek);
    const ov = pane('overview');
    move(q('.region-controls'), ov);
    move(q('.sidebar > .threat'), ov);
    move($('public-advisories'), ov);
    move($('area-reasons'), ov);
    move($('region-summary'), ov);
    move(q('.sidebar > .timer'), ov);
    move($('area-history'), ov);
    move(q('.sidebar > .stats'), ov);
    move($('updated'), ov);
    move(q('.sidebar > .notice'), ov);
    const pl = pane('places');
    move($('places'), pl);
    move(q('.location-panel'), pl);
    const ly = pane('layers');
    fillLegend();
    if (!lgOpenBtn) {
      lgOpenBtn = document.createElement('button');
      lgOpenBtn.type = 'button';
      lgOpenBtn.className = 'lg-open-btn';
      lgOpenBtn.setAttribute('aria-controls', 'lg-panel');
      lgOpenBtn.innerHTML = '<span aria-hidden="true">🗺</span> Легенда карти: кольори, цілі, позначки';
      lgOpenBtn.onclick = () => setLegendOpen(true);
    }
    ly.append(lgOpenBtn);
    move(q('.tool-grid'), ly);
    move($('trajectory-legend'), ly);
    move(q('.sidebar > .controls'), ly);
    move($('sound-note'), ly);
    move(q('.map-info'), ly);
    for (const n of document.querySelectorAll('#widget > .caption, #widget > #notice')) move(n, ly);
    move(q('#sheet-content .sheet-grid'), pane('feed'));
  }

  function placeDesktop(peek) {
    if (!float) buildFloat();
    if (!legend) buildLegend();
    document.body.append(float, legend);
    syncTheme(float);
    if (window.ResizeObserver && !legend.dataset.ro) {
      legend.dataset.ro = '1';
      const ro = new ResizeObserver(() => remeasure());
      ro.observe(legend);
      ro.observe(float);
    }
    // картка «Обстановка» зліва зверху
    move(q('.sidebar > .header'), float.querySelector('.mf-status'));
    const main = float.querySelector('.mf-main');
    move(q('.region-controls'), main);
    move(q('.sidebar > .threat'), main);
    move($('public-advisories'), main);
    move($('area-reasons'), main);
    move($('region-summary'), main);
    const time = float.querySelector('.mf-time');
    move(q('.sidebar > .timer'), time);
    move(q('.sidebar > .stats'), time);
    move($('area-history'), main);
    const foot = float.querySelector('.mf-foot');
    move($('updated'), foot);
    move(q('.sidebar > .notice'), foot);
    // легенда: згорнуте меню над смугою внизу (статуси областей, типи цілей, позначки)
    const tl = $('trajectory-legend');
    fillLegend();
    // нижня панель: фільтр областей + чипи цілей + вкладки
    move($('area-filter-pill'), peek);
    move($('me-threat'), peek);
    move($('threat-counts'), peek);
    const pl = pane('places');
    move($('places'), pl);
    move(q('.location-panel'), pl);
    const ly = pane('layers');
    move(q('.tool-grid'), ly);
    move(tl, ly);
    move(q('.sidebar > .controls'), ly);
    move($('sound-note'), ly);
    move(q('.map-info'), ly);
    for (const n of document.querySelectorAll('#widget > .caption, #widget > #notice')) move(n, ly);
    move(q('#sheet-content .sheet-grid'), pane('feed'));
  }

  function enter() {
    if (active) return;
    active = true;
    moves = [];
    if (!sheet) build(); else document.body.append(sheet);
    const peek = sheet.querySelector('.m-peek');
    desktop = WIDE.matches;
    sheet.classList.toggle('is-wide', desktop);
    if (desktop) placeDesktop(peek); else placeMobile(peek);
    document.body.classList.add('m-layout');
    document.body.classList.toggle('m-desktop', desktop);
    let lgWas = false;
    try { lgWas = desktop && localStorage.getItem(LG_KEY) === '1'; } catch { /* */ }
    setLegendOpen(lgWas, false);
    syncTheme(sheet);
    if (desktop && tab === 'overview') tab = 'layers';
    setTab(tab);
    setState('peek', true);
    measure();
    refreshMap();
  }

  function leave() {
    if (!active) return;
    active = false;
    for (let i = moves.length - 1; i >= 0; i--) {
      const [node, parent, next] = moves[i];
      if (next && next.parentNode === parent) parent.insertBefore(node, next); else parent.append(node);
    }
    moves = [];
    peekToggle?.remove();
    npSlot?.remove();
    lgOpenBtn?.remove();
    setLegendOpen(false, false);
    lgPanel?.remove();
    document.body.classList.remove('m-layout', 'm-desktop');
    sheet?.remove();
    float?.remove();
    legend?.remove();
    sheet?.style.removeProperty('height');
    refreshMap();
  }

  let fitted = false;
  function refreshMap() {
    const m = (typeof map !== 'undefined' && map) || window.map;
    if (!m) return;
    const run = () => {
      try { m.invalidateSize({ pan: false }); } catch { /* */ }
      // перший показ: карта створювалась під старий макет — заново вписуємо Україну у видиму частину
      if (!fitted && active) {
        fitted = true;
        try { m.fitBounds([[44.3, 22], [52.5, 40.3]], { animate: false, paddingTopLeft: [0, 50], paddingBottomRight: [0, heights().peek] }); } catch { /* */ }
      }
    };
    run();
    setTimeout(run, 60);
  }

  function setTab(key) {
    tab = key;
    if (!sheet) return;
    for (const b of sheet.querySelectorAll('.m-tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === key));
    for (const p of sheet.querySelectorAll('.m-pane')) p.hidden = p.dataset.pane !== key;
    const p = pane(key);
    if (p) p.scrollTop = 0;
  }

  function heights() {
    // усе, що над вкладками-панелями (ручка, статус, вкладки) — висота згорнутої шторки
    const peekH = sheet.querySelector('.m-panes').offsetTop + safeBottom();
    const top = (q('.app-header')?.getBoundingClientRect().bottom || 50) + 8;
    const full = Math.max(peekH + 80, window.innerHeight - top);
    if (desktop) {
      // комп’ютер: широка панель над легендою, вміст розкладено колонками — без вертикальної прокрутки
      const half = Math.min(full, peekH + Math.max(220, Math.min(300, Math.round(window.innerHeight * 0.3))));
      return { peek: peekH, half, full: half };
    }
    return { peek: peekH, half: Math.min(full, Math.max(peekH + 120, Math.round(window.innerHeight * 0.52))), full };
  }

  function safeBottom() {
    return parseFloat(getComputedStyle(sheet).paddingBottom) || 0;
  }

  function setState(next, instant = false) {
    if (next === 'full' && WIDE.matches) next = 'half';
    state = next;
    if (!sheet) return;
    sheet.dataset.state = next;
    if (instant) sheet.classList.add('is-dragging');
    sheet.style.height = heights()[next] + 'px';
    if (instant) requestAnimationFrame(() => sheet.classList.remove('is-dragging'));
    sheet.querySelector('.m-grab').setAttribute('aria-expanded', String(next !== 'peek'));
    sheet.querySelector('.m-panes').inert = next === 'peek';
    fitFloat();
  }

  /** Висоти верхньої панелі й згорнутої шторки — для відступів кнопок карти, банерів, панелі повтору. */
  function measure() {
    if (!active) return;
    const root = document.documentElement.style;
    root.setProperty('--m-top', Math.round(q('.app-header')?.getBoundingClientRect().bottom || 52) + 'px');
    root.setProperty('--m-peek', heights().peek + 'px');
    root.setProperty('--m-legend', (desktop && legend ? legend.getBoundingClientRect().height : 0) + 'px');
    root.setProperty('--m-float-w', (desktop && float ? Math.round(float.getBoundingClientRect().width) : 0) + 'px');
    if (!drag) sheet.style.height = heights()[state] + 'px';
    fitFloat();
  }

  /** Картка «Обстановка» не повинна залазити під нижню панель: на низьких екранах ховаємо другорядне. */
  function fitFloat() {
    if (!desktop || !float || float.classList.contains('is-collapsed')) return;
    const legendH = legend ? legend.getBoundingClientRect().height : 0;
    const sheetH = drag ? sheet.getBoundingClientRect().height : heights()[state];
    const top = float.getBoundingClientRect().top;
    const avail = Math.max(120, window.innerHeight - legendH - 8 - sheetH - 10 - top);
    float.style.maxHeight = avail + 'px';
    float.classList.remove('is-compact', 'is-squeezed');
    const head = float.querySelector('.mf-head'), body = float.querySelector('.mf-body');
    const need = () => head.offsetHeight + body.scrollHeight + 30;      // відступи картки + проміжок
    if (need() > avail) float.classList.add('is-compact');
    if (need() > avail) float.classList.add('is-squeezed');
  }

  // ---------- перетягування шторки ----------
  function onDown(e) {
    if (!active || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag = { id: e.pointerId, y: e.clientY, h: sheet.getBoundingClientRect().height, moved: false, t: performance.now() };
    const tg = window.Telegram?.WebApp;
    if (tg?.isVerticalSwipesEnabled && tg.disableVerticalSwipes) { try { tg.disableVerticalSwipes(); drag.tg = true; } catch { /* */ } }
  }
  function onMove(e) {
    if (!drag || drag.id !== e.pointerId) return;
    const dy = drag.y - e.clientY;
    if (!drag.moved && Math.abs(dy) < 8) return;
    if (!drag.moved) {
      drag.moved = true;
      sheet.classList.add('is-dragging');
      try { window.getSelection()?.removeAllRanges(); } catch { /* */ }
    }
    const h = heights();
    sheet.style.height = Math.max(h.peek, Math.min(h.full, drag.h + dy)) + 'px';
  }
  function onUp(e) {
    if (!drag || drag.id !== e.pointerId) return;
    const d = drag;
    drag = null;
    if (d.tg) { try { window.Telegram.WebApp.enableVerticalSwipes(); } catch { /* */ } }
    sheet.classList.remove('is-dragging');
    if (!d.moved) return;
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 50);
    const h = heights(), cur = sheet.getBoundingClientRect().height;
    const v = (d.y - e.clientY) / Math.max(1, performance.now() - d.t);      // px/мс, + вгору
    let next;
    if (Math.abs(v) > 0.6) next = v > 0 ? (cur > h.half ? 'full' : 'half') : (cur < h.half ? 'peek' : 'half');
    else next = ['peek', 'half', 'full'].reduce((a, b) => Math.abs(h[b] - cur) < Math.abs(h[a] - cur) ? b : a);
    setState(next);
  }

  function wire() {
    const grab = sheet.querySelector('.m-grab'), peek = sheet.querySelector('.m-peek');
    for (const el of [grab, peek]) el.addEventListener('pointerdown', onDown);
    // рух і відпускання слухаємо на всьому вікні: палець швидко виходить за межі ручки
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    grab.addEventListener('click', () => { if (!suppressClick) setState(state === 'peek' ? 'half' : 'peek'); });
    grab.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setState(state === 'peek' ? 'half' : 'peek'); }
      if (e.key === 'ArrowUp') setState(state === 'peek' ? 'half' : 'full');
      if (e.key === 'ArrowDown') setState(state === 'full' ? 'half' : 'peek');
    });
    peek.addEventListener('click', e => {
      if (suppressClick) { e.stopPropagation(); e.preventDefault(); return; }
      // клік по чипу цілі / статусу: чип — показує ціль на карті (шторку згортаємо), статус — розгортає
      if (e.target.closest('.threat-count-chip')) { if (!WIDE.matches) setState('peek'); return; }
      if (!e.target.closest('button, select, a, input, [role="button"]')) setState(state === 'peek' ? 'half' : 'peek');
    }, true);
    // дії, що показують щось на карті, згортають шторку, щоб карту було видно
    sheet.addEventListener('click', e => {
      if (suppressClick) return;
      if (!WIDE.matches && e.target.closest('.place-main, .shelter-row, #replay-toggle, [data-act="pick"], #shelter-toggle, .event[data-id]')) setTimeout(() => setState('peek'), 50);
    });
    // клік по порожній карті при розгорнутій шторці — згортаємо
    $('map')?.addEventListener('pointerdown', () => { if (active && state !== 'peek' && !WIDE.matches) setState('peek'); });
  }

  function apply() {
    if (MQ.matches) { enter(); if (!sheet.dataset.wired) { sheet.dataset.wired = '1'; wire(); } }
    else leave();
  }

  // зміни розміру вмісту згорнутої шторки (з’явилися чипи цілей) — перераховуємо висоти
  let raf = 0;
  const remeasure = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure); };
  window.addEventListener('resize', remeasure);
  window.visualViewport?.addEventListener('resize', remeasure);
  MQ.addEventListener ? MQ.addEventListener('change', apply) : MQ.addListener(apply);
  WIDE.addEventListener?.('change', () => { if (active) { leave(); enter(); } });
  apply();
  if (window.ResizeObserver && sheet) new ResizeObserver(remeasure).observe(sheet.querySelector('.m-peek'));
  if (window.ResizeObserver) { const h = q('.app-header'); if (h) new ResizeObserver(remeasure).observe(h); }
  window.amMobileSheet = { setState: s => active && setState(s), setTab: t => active && setTab(t), get state() { return state; },
    get npSlot() { return active && !desktop ? npSlot : null; } };
})();
