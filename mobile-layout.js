/* Макет «карта на весь екран» — однаковий на телефоні й комп’ютері.
 * На комп’ютері шторка — плаваюча картка зліва (420 px), на телефоні — на всю ширину знизу.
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
  let moves = [], sheet = null, state = 'peek', tab = 'overview', active = false, drag = null, suppressClick = false;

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

  function enter() {
    if (active) return;
    active = true;
    moves = [];
    if (!sheet) build(); else document.body.append(sheet);
    const peek = sheet.querySelector('.m-peek');
    // згорнута панель: статус обраної області + чипи цілей (клік — переліт до цілі)
    move(q('.sidebar > .header'), peek);
    move($('threat-counts'), peek);
    const ov = pane('overview');
    move(q('.region-controls'), ov);
    move(q('.sidebar > .threat'), ov);
    move($('public-advisories'), ov);
    move($('area-reasons'), ov);
    move($('region-summary'), ov);
    move(q('.sidebar > .timer'), ov);
    move(q('.sidebar > .stats'), ov);
    move($('updated'), ov);
    move(q('.sidebar > .notice'), ov);
    const pl = pane('places');
    move($('places'), pl);
    move(q('.location-panel'), pl);
    const ly = pane('layers');
    move(q('.tool-grid'), ly);
    move($('trajectory-legend'), ly);
    move(q('.sidebar > .controls'), ly);
    move($('sound-note'), ly);
    move(q('.map-info'), ly);
    move(q('#widget > .legend-row'), ly);
    for (const n of document.querySelectorAll('#widget > .caption, #widget > #notice')) move(n, ly);
    move(q('#sheet-content .sheet-grid'), pane('feed'));
    document.body.classList.add('m-layout');
    // кольори статусу (--a) задає тема #widget — шторка поза ним, тож дзеркалимо клас теми
    const widget = $('widget');
    if (widget && !sheet.dataset.themeSync) {
      sheet.dataset.themeSync = '1';
      const sync = () => {
        for (const c of [...sheet.classList]) if (c.startsWith('theme-')) sheet.classList.remove(c);
        for (const c of widget.classList) if (c.startsWith('theme-')) sheet.classList.add(c);
      };
      sync();
      new MutationObserver(sync).observe(widget, { attributes: true, attributeFilter: ['class'] });
    }
    setTab(tab);
    setState(WIDE.matches ? 'half' : 'peek', true);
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
    document.body.classList.remove('m-layout');
    sheet?.remove();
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
    if (WIDE.matches) {
      // комп’ютер: широка панель унизу, вміст розкладено колонками — без вертикальної прокрутки
      const half = Math.min(full, peekH + Math.max(230, Math.min(330, Math.round(window.innerHeight * 0.34))));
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
  }

  /** Висоти верхньої панелі й згорнутої шторки — для відступів кнопок карти, банерів, панелі повтору. */
  function measure() {
    if (!active) return;
    const root = document.documentElement.style;
    root.setProperty('--m-top', Math.round(q('.app-header')?.getBoundingClientRect().bottom || 52) + 'px');
    root.setProperty('--m-peek', heights().peek + 'px');
    if (!drag) sheet.style.height = heights()[state] + 'px';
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
  WIDE.addEventListener?.('change', () => { if (active) { setState(WIDE.matches ? 'half' : 'peek', true); measure(); refreshMap(); } });
  apply();
  if (window.ResizeObserver && sheet) new ResizeObserver(remeasure).observe(sheet.querySelector('.m-peek'));
  if (window.ResizeObserver) { const h = q('.app-header'); if (h) new ResizeObserver(remeasure).observe(h); }
  window.amMobileSheet = { setState: s => active && setState(s), setTab: t => active && setTab(t), get state() { return state; } };
})();
