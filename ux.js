/* Дрібниці для зручності: пошук міста / району / області, підказки при першому вході, «Поділитися».
 * app.js викликає amAreaSearch(...), amOnboarding(...), amShare(...) і amReadShareParams().
 */

const amNorm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/['’ʼ`]/g, '').replace(/\s+/g, ' ').trim();

/** Пошук: введіть «Запоріжжя» чи «Пологівський» — і карта переходить туди (ті самі вибори, що й у списках). */
function amAreaSearch(box, entries, onPick) {
  if (!box) return null;
  const items = entries.map(e => ({ ...e, key: amNorm(e.name) }));
  box.classList.add('area-search');
  box.innerHTML = '<input type="search" autocomplete="off" enterkeyhint="search" aria-label="Пошук міста, району чи області" placeholder="🔍 Місто, район або область"><div class="area-search-list" role="listbox" hidden></div>';
  const input = box.querySelector('input'), list = box.querySelector('.area-search-list');
  let found = [], active = -1;
  const find = q => {
    const n = amNorm(q);
    if (n.length < 2) return [];
    const starts = [], inner = [];
    for (const it of items) {
      if (it.key.startsWith(n) || it.key.split(/[\s-]/).some(w => w.startsWith(n))) starts.push(it);
      else if (it.key.includes(n)) inner.push(it);
    }
    const rank = { city: 0, region: 1, district: 2 };
    starts.sort((a, b) => rank[a.kind] - rank[b.kind] || a.key.length - b.key.length);
    return starts.concat(inner).slice(0, 8);
  };
  const close = () => { list.hidden = true; active = -1; };
  const pick = it => { if (!it) return; input.value = ''; close(); input.blur(); onPick(it); };
  const draw = () => {
    list.replaceChildren();
    found.forEach((it, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'area-search-item' + (i === active ? ' is-active' : '');
      b.setAttribute('role', 'option');
      const t = document.createElement('b'); t.textContent = it.name;
      const s = document.createElement('small'); s.textContent = it.hint || '';
      b.append(t, s);
      b.onmousedown = e => e.preventDefault();          // не втрачати фокус до кліку
      b.onclick = () => pick(it);
      list.append(b);
    });
    if (!found.length && amNorm(input.value).length >= 2) {
      const e = document.createElement('div'); e.className = 'area-search-empty'; e.textContent = 'Нічого не знайдено';
      list.append(e);
    }
    list.hidden = !list.childElementCount;
  };
  input.oninput = () => { found = find(input.value); active = found.length ? 0 : -1; draw(); };
  input.onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (found.length) { active = (active + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length; draw(); }
    } else if (e.key === 'Enter') { e.preventDefault(); pick(found[Math.max(0, active)]); }
    else if (e.key === 'Escape') close();
  };
  input.onblur = () => setTimeout(close, 150);
  return { find, pick };
}

/* ---- підказки при першому вході ---- */
const AM_ONBOARD_KEY = 'am-onboard-v1';
const AM_TIPS = [
  { title: 'Що на карті', text: 'Червоні області — тривога або ракетна загроза, жовті — загроза БпЛА, зелені — спокійно. Піктограми — цілі з каналів моніторингу: лінія — шлях і курс, ✓2 — підтвердили кілька каналів, бліді — давно без оновлень.' },
  { title: 'Ваші місця', text: 'Додайте дім, роботу чи батьків у «Місця» (+ Тут або + На карті). Коли ціль поруч чи летить туди — навколо місця з’явиться коло й час підльоту, а вгорі — смуга «⚠ Дім: …».' },
  { title: 'Сповіщення в Telegram', text: 'Натисніть 🔔 біля місця — бот писатиме про тривогу й загрози поруч, навіть коли карта закрита. Не є системою раннього оповіщення: слухайте офіційні сигнали.' },
];

function amOnboarding(storage, { force = false } = {}) {
  try { if (!force && storage?.getItem(AM_ONBOARD_KEY)) return null; } catch { /* приватний режим */ }
  const wrap = document.createElement('div');
  wrap.className = 'am-onboard';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-label', 'Як користуватися картою');
  let i = 0;
  const done = () => { try { storage?.setItem(AM_ONBOARD_KEY, '1'); } catch { /* */ } wrap.remove(); };
  const draw = () => {
    const tip = AM_TIPS[i];
    wrap.innerHTML = '';
    const card = document.createElement('div'); card.className = 'am-onboard-card';
    const step = document.createElement('small'); step.textContent = `Підказка ${i + 1} з ${AM_TIPS.length}`;
    const h = document.createElement('b'); h.textContent = tip.title;
    const p = document.createElement('p'); p.textContent = tip.text;
    const row = document.createElement('div'); row.className = 'am-onboard-actions';
    const skip = document.createElement('button'); skip.type = 'button'; skip.className = 'is-ghost'; skip.textContent = 'Пропустити';
    skip.onclick = done;
    const next = document.createElement('button'); next.type = 'button'; next.className = 'is-primary';
    next.textContent = i < AM_TIPS.length - 1 ? 'Далі' : 'Зрозуміло';
    next.onclick = () => { if (i < AM_TIPS.length - 1) { i += 1; draw(); } else done(); };
    row.append(skip, next);
    card.append(step, h, p, row);
    wrap.append(card);
    next.focus();
  };
  draw();
  document.body.append(wrap);
  return wrap;
}

/* ---- коротке спливаюче повідомлення ---- */
function amToast(text, ms = 2200) {
  const t = document.createElement('div');
  t.className = 'am-toast'; t.setAttribute('role', 'status'); t.textContent = text;
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

/* ---- «Поділитися»: посилання на поточний вигляд ---- */

/** Параметри посилання ?r=область&d=район&c=місто&ll=lat,lon&z=zoom → {region, district, city, center, zoom} або null. */
function amReadShareParams(search) {
  const P = new URLSearchParams(search || '');
  if (!P.has('r') && !P.has('ll')) return null;
  const ll = (P.get('ll') || '').split(',').map(Number);
  const z = Number(P.get('z'));
  return {
    region: (P.get('r') || '').replace(/\s+область$/i, '').trim() || null, district: P.get('d') || null, city: P.get('c') || null,
    center: ll.length === 2 && ll.every(Number.isFinite) && Math.abs(ll[0]) <= 90 && Math.abs(ll[1]) <= 180 ? ll : null,
    zoom: Number.isFinite(z) && z >= 4 && z <= 12 ? z : null,
  };
}

function amShareUrl(base, { region, district, city, center, zoom }) {
  const P = new URLSearchParams();
  if (region) P.set('r', region);
  if (district) P.set('d', district);
  if (city) P.set('c', city);
  if (center) P.set('ll', center.map(x => x.toFixed(3)).join(','));
  if (Number.isFinite(zoom)) P.set('z', String(Math.round(zoom * 4) / 4));
  return base.split(/[?#]/)[0] + '?' + P.toString();
}

/** Поділитися: зі знімком карти (системне меню телефона) → системне меню → Telegram (WebApp) → копіювання.
 * image — async () => Blob PNG (share-image.js) або null. */
async function amShare({ url, text, tg, toast, image }) {
  let file = null;
  if (image && typeof File === 'function') {
    toast?.('Готуємо знімок карти…', 1500);
    try { file = new File([await image()], `air-monitor-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.jpg`, { type: 'image/jpeg' }); } catch (e) { console.warn('[AIR MONITOR SHARE]', e); }
  }
  if (file && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Air Monitor', text: text + '\n' + url }); return 'shared-image'; }
    catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
      // поки малювали знімок, браузер «забув» натискання (Safari) — просимо натиснути ще раз
      if (e && e.name === 'NotAllowedError') { amShareAgain(file, text, url); return 'ask-again'; }
    }
  }
  if (file && !tg?.initData && !navigator.canShare) {          // комп’ютер: зберегти знімок + скопіювати посилання
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = file.name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    try { await navigator.clipboard.writeText(text + '\n' + url); } catch { /* */ }
    toast?.('Знімок карти збережено, посилання скопійовано', 2600);
    return 'downloaded';
  }
  try {
    if (navigator.share && !tg?.initData) { await navigator.share({ title: 'Air Monitor', text, url }); return 'shared'; }
  } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  if (tg?.openTelegramLink) {
    tg.openTelegramLink('https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(text));
    return 'telegram';
  }
  try { await navigator.clipboard.writeText(text + '\n' + url); toast?.('Посилання скопійовано'); return 'copied'; } catch { /* */ }
  window.prompt('Скопіюйте посилання:', url);
  return 'prompt';
}

function amShareAgain(file, text, url) {
  document.querySelector('.am-share-again')?.remove();
  const box = document.createElement('div');
  box.className = 'am-toast am-share-again';
  box.setAttribute('role', 'status');
  const b = document.createElement('button'); b.type = 'button'; b.textContent = '📤 Поділитися знімком';
  b.onclick = async () => { box.remove(); try { await navigator.share({ files: [file], title: 'Air Monitor', text: text + '\n' + url }); } catch { /* */ } };
  box.append('Знімок готовий ', b);
  document.body.append(box);
  setTimeout(() => box.remove(), 12000);
}

/* ---- 1. Що робити зараз: одна дія під тип загрози ---- */
const AM_ADVICE = [
  [['ballistic'], 'Балістика: негайно в укриття — підліт 1–3 хв. Без укриття — лягти на підлогу подалі від вікон.'],
  [['mig31'], 'МіГ-31К у повітрі: можливий «Кинджал» — до укриття негайно, не чекайте вибухів.'],
  [['cruise', 'missile', 'banderol'], 'Ракетна загроза: прямуйте в укриття. Не стійте біля вікон, не знімайте ППО.'],
  [['kab'], 'КАБ: укриття або кімната без вікон; вибухи можуть тривати серіями.'],
  [['tac_avia'], 'Тактична авіація: можливі пуски КАБ і ракет — будьте в укритті.'],
  [['strat_avia'], 'Стратегічна авіація: можливі масовані пуски ракет — підготуйтеся до укриття.'],
  [['jet_uav'], 'Реактивні БпЛА швидші за шахеди: не зволікайте, правило двох стін.'],
  [['drone', 'molniya', 'lancet', 'fpv', 'recon'], 'БпЛА: правило двох стін, тримайтеся подалі від вікон, не виходьте на вулицю.'],
  [['general'], 'Повітряна тривога: прямуйте до укриття й стежте за оновленнями.'],
];
/** Порада за списком типів загроз (найнебезпечніший — першим) або null. */
function amAdvice(types) {
  const set = new Set(types || []);
  for (const [keys, text] of AM_ADVICE) if (keys.some(k => set.has(k))) return text;
  return null;
}

/* ---- 5. Кнопка «Назад» Telegram: закриває відкрите вікно, а не весь застосунок ---- */
/** layers — [{open: () => bool, close: () => void}] у порядку «верхній — перший». */
function amTelegramBack(tg, layers) {
  const bb = tg?.BackButton;
  if (!bb || !tg?.isVersionAtLeast?.('6.1')) return null;
  const top = () => layers.find(l => { try { return l.open(); } catch { return false; } });
  bb.onClick(() => { const l = top(); if (l) l.close(); sync(); });
  let shown = false;
  const sync = () => { const want = Boolean(top()); if (want !== shown) { shown = want; want ? bb.show() : bb.hide(); } };
  setInterval(sync, 400);
  sync();
  return { sync };
}

/* ---- 6. «На головний екран» (Telegram 8.0+) ---- */
function amHomeScreen(tg, button, toast) {
  if (!button) return;
  button.hidden = true;
  if (!tg?.isVersionAtLeast?.('8.0') || typeof tg.addToHomeScreen !== 'function') return;
  const show = status => { button.hidden = status === 'added' || status === 'unsupported'; };
  try { tg.checkHomeScreenStatus?.(show); } catch { show('unknown'); }
  button.onclick = () => { try { tg.addToHomeScreen(); } catch { /* */ } };
  tg.onEvent?.('homeScreenAdded', () => { button.hidden = true; toast?.('Карту додано на головний екран'); });
}

/* ---- 8–9. Перемикачі режимів: кольори для дальтоніків, економ ---- */
/** Кнопка з кількома станами, що зберігаються. states — [[значення, підпис], ...]. */
function amCycle(button, storage, key, states, onChange) {
  let v = states[0][0];
  try { const saved = storage?.getItem(key); if (states.some(s => s[0] === saved)) v = saved; } catch { /* */ }
  const draw = () => { const s = states.find(x => x[0] === v) || states[0]; if (button) { button.textContent = s[1]; button.setAttribute('aria-pressed', String(v !== states[0][0])); } onChange(v); };
  if (button) button.onclick = () => { const i = states.findIndex(x => x[0] === v); v = states[(i + 1) % states.length][0]; try { storage?.setItem(key, v); } catch { /* */ } draw(); };
  draw();
  return { get: () => v };
}

/** Економ «авто»: увімкнути при заряді ≤ 20 % без зарядки (де браузер це повідомляє). */
function amEcoAuto(apply) {
  if (!navigator.getBattery) { apply(false); return; }
  navigator.getBattery().then(bat => {
    const upd = () => apply(!bat.charging && bat.level <= 0.2);
    bat.addEventListener('levelchange', upd);
    bat.addEventListener('chargingchange', upd);
    upd();
  }).catch(() => apply(false));
}

/* ---- 10. Тихо вночі ---- */
/** true, якщо зараз 23:00–06:59 за Києвом. */
function amIsNight(now = new Date()) {
  const h = Number(now.toLocaleString('en-GB', { timeZone: 'Europe/Kyiv', hour: '2-digit', hour12: false })) % 24;
  return h >= 23 || h < 7;
}

/* ---- 11–12. Історія тривог області за добу й активні напрямки ---- */
function amDurText(min) {
  min = Math.max(0, Math.round(min));
  if (min < 60) return min + ' хв';
  const h = Math.floor(min / 60), m = min % 60;
  return h + ' год' + (m ? ' ' + m + ' хв' : '');
}

/** Відрізки смужки за 24 год: [{left %, width %, active}] з spans [[start, end|null]]. */
function amSpanBars(spans, now, dayMs = 24 * 3600e3) {
  const from = now - dayMs;
  return (spans || []).map(([s, e]) => {
    const a = Math.max(from, s), b = Math.min(now, e == null ? now : e);
    if (!(b > a)) return null;
    return { left: (a - from) / dayMs * 100, width: Math.max(0.6, (b - a) / dayMs * 100), active: e == null };
  }).filter(Boolean);
}

/** Ключ журналу тривог бота для вибраної території: область / 'd:район' / 'c:місто'.
 * alerts — дані /api/stats: якщо бот ще не веде журнал районів і міст, повертаємо область. */
function amAreaKey(area, label = r => r, alerts = null) {
  const perArea = !alerts || Object.keys(alerts).some(k => k.includes(':'));
  if (perArea && area.city) return { key: 'c:' + area.city, title: area.city };
  if (perArea && area.district) return { key: 'd:' + area.district, title: area.district };
  return { key: area.region, title: label(area.region) };
}

/* ---- 2. «Поки вас не було»: коротка зведена після перерви ---- */
const AM_SEEN_KEY = 'am-last-seen';
const AM_AWAY_MIN = 60;            // показуємо після перерви від 1 год

function amClock(ms) {
  return new Date(ms).toLocaleTimeString('uk-UA', { timeZone: 'Europe/Kyiv', hour: '2-digit', minute: '2-digit' });
}

/** Тривоги території з моменту since: {count, minutes, active, activeFrom, lastEnd} з spans бота. */
function amAwayAlerts(row, since, now) {
  const out = { count: 0, minutes: 0, active: false, activeFrom: null, lastEnd: null };
  for (const [s, e] of row?.spans || []) {
    const end = e == null ? now : e;
    if (end <= since) continue;
    out.count++;
    out.minutes += (Math.min(now, end) - Math.max(since, s)) / 60000;
    if (e == null) { out.active = true; out.activeFrom = s; } else if (!out.lastEnd || e > out.lastEnd) out.lastEnd = e;
  }
  return out;
}

/** Текст зведеної (рядки) — окремо від DOM, щоб перевіряти тестами. */
function amAwayLines(stats, area, since, now, label = r => r) {
  const { key, title } = amAreaKey(area, label, stats?.alerts);
  const hasSpans = Object.values(stats?.alerts || {}).some(r => Array.isArray(r?.spans));
  const lines = [];
  if (hasSpans) {
    const a = amAwayAlerts(stats.alerts[key], since, now);
    const n = a.count, word = n === 1 ? 'тривога' : n >= 2 && n <= 4 ? 'тривоги' : 'тривог';
    let t = n ? `${title}: ${n} ${word}, разом ${amDurText(a.minutes)}` : `${title}: тривог не було`;
    if (a.active) t += ` · тривога триває з ${amClock(a.activeFrom)}`;
    else if (a.lastEnd) t += ` · відбій о ${amClock(a.lastEnd)}`;
    lines.push(t);
  }
  const targets = Object.values(stats?.kinds || {}).reduce((n, v) => n + (v.count || 0), 0);
  const imp = stats?.impacts || {};
  if (targets) {
    const dirs = (stats.directions || []).filter(x => x.region === area.region);
    lines.push(`По Україні: ${targets} цілей` + (imp.pvo ? `, збито/перехоплено ${imp.pvo}` : '')
      + (dirs.length ? ` · на вашу область: ${dirs.slice(0, 3).map(x => x.label + ' ' + x.count).join(', ')}` : ''));
  }
  return lines;
}

/** Запам'ятовує, коли карту востаннє бачили, і після перерви показує зведену. getArea() → {region, district, city}. */
function amAwaySummary({ apiBase, storage, getArea, label, onShow }) {
  const read = () => { try { return Number(storage?.getItem(AM_SEEN_KEY)) || 0; } catch { return 0; } };
  const mark = () => { try { storage?.setItem(AM_SEEN_KEY, String(Date.now())); } catch { /* */ } };
  const check = async since => {
    const now = Date.now(), gap = now - since;
    if (!since || gap < AM_AWAY_MIN * 60000) return;
    const hours = Math.max(1, Math.min(24, Math.ceil(gap / 3600e3)));
    try {
      const r = await fetch(apiBase + '/stats?hours=' + hours, { cache: 'no-store' });
      if (!r.ok) return;
      const lines = amAwayLines(await r.json(), getArea(), Math.max(since, now - 24 * 3600e3), now, label);
      if (lines.length) amAwayCard(`Поки вас не було · ${amDurText(Math.min(gap, 24 * 3600e3) / 60000)}${gap > 24 * 3600e3 ? '+' : ''}`, lines, onShow);
    } catch { /* немає мережі — без зведеної */ }
  };
  let hiddenAt = 0;
  const first = read();
  setTimeout(() => check(first), 2500);          // дати завантажитись вибору території
  mark();
  setInterval(() => { if (!document.hidden) mark(); }, 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); mark(); }
    else if (hiddenAt) { const since = hiddenAt; hiddenAt = 0; mark(); check(since); }
  });
}

function amAwayCard(title, lines, onShow) {
  document.querySelector('.am-away')?.remove();
  const card = document.createElement('section');
  card.className = 'am-away';
  card.setAttribute('role', 'status');
  const head = document.createElement('div'); head.className = 'am-away-head';
  const h = document.createElement('b'); h.textContent = '👋 ' + title;
  const x = document.createElement('button'); x.type = 'button'; x.className = 'am-away-close'; x.setAttribute('aria-label', 'Закрити');
  x.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  x.onclick = () => card.remove();
  head.append(h, x);
  card.append(head);
  for (const l of lines) { const p = document.createElement('div'); p.textContent = l; card.append(p); }
  document.body.append(card);
  setTimeout(() => card.isConnected && card.classList.add('is-leaving'), 40000);
  setTimeout(() => card.remove(), 40600);
  onShow?.(card);
}

class AreaInsights {
  constructor(apiBase, { box, label = r => r, types = {} } = {}) {
    this.url = apiBase + '/stats?hours=168';
    this.box = box;
    this.label = label;
    this.types = types;
    this.data = null;
    this.region = null;
    if (!box) return;
    this.load();
    setInterval(() => this.load(), 5 * 60000);
  }

  async load() {
    try {
      const r = await fetch(this.url, { cache: 'no-store' });
      if (!r.ok) throw Error('HTTP ' + r.status);
      this.data = await r.json();
    } catch { /* старий бот або немає мережі — блок просто не показуємо */ }
    this.render(this.region);
  }

  /** area — {region, district, city} (вибір у меню) або назва області. */
  render(area) {
    if (typeof area === 'string') area = { region: area };
    this.region = area || {};
    const box = this.box, d = this.data;
    if (!box || !area) return;
    const { key, title } = amAreaKey(area, this.label, d?.alerts);
    const row = d?.alerts?.[key];
    const all = (d?.directions || []).filter(x => x && x.label && x.count > 0);
    const local = all.filter(x => x.region === area.region);
    const dirs = local.length ? local : all;
    // старий бот (без spans) — смужку не малюємо, щоб не показати «не було» замість «невідомо»
    const hasSpans = Object.values(d?.alerts || {}).some(r => Array.isArray(r?.spans));
    if (!d || (!hasSpans && !row?.count && !dirs.length)) { box.hidden = true; return; }
    box.hidden = false;
    box.replaceChildren();
    const now = d.to_ms || Date.now();
    if (hasSpans) {
      const head = document.createElement('div'); head.className = 'ah-head';
      const t = document.createElement('b'); t.textContent = 'Тривоги за добу · ' + title;
      head.append(t);
      const bars = amSpanBars(row?.spans, now);
      const total = bars.reduce((n, x) => n + x.width, 0) / 100 * 24 * 60;
      const sm = document.createElement('small');
      sm.textContent = bars.length ? `${bars.length} · разом ${amDurText(total)}` : 'не було';
      head.append(sm);
      const track = document.createElement('div'); track.className = 'ah-track';
      track.setAttribute('role', 'img');
      track.setAttribute('aria-label', bars.length ? `Тривоги за 24 години: ${bars.length}, разом ${amDurText(total)}` : 'За 24 години тривог не було');
      for (const x of bars) {
        const s = document.createElement('i');
        s.className = x.active ? 'is-active' : '';
        s.style.left = x.left.toFixed(2) + '%';
        s.style.width = x.width.toFixed(2) + '%';
        track.append(s);
      }
      const ticks = document.createElement('div'); ticks.className = 'ah-ticks';
      const hourNow = Number(new Date(now).toLocaleString('en-GB', { timeZone: 'Europe/Kyiv', hour: '2-digit', hour12: false })) % 24;
      for (const back of [24, 18, 12, 6, 0]) {
        const sp = document.createElement('span');
        sp.textContent = back ? String((hourNow - back + 24) % 24).padStart(2, '0') + ':00' : 'зараз';
        ticks.append(sp);
      }
      box.append(head, track, ticks);
    }
    if (row && row.count) {
      const avg = row.minutes / row.count;
      const p = document.createElement('div'); p.className = 'ah-avg';
      p.textContent = `Середня тривога тут за тиждень: ${amDurText(avg)} · найдовша ${amDurText(row.longest_min || 0)}`;
      box.append(p);
    }
    if (dirs.length) {
      const p = document.createElement('div'); p.className = 'ah-dirs';
      const b = document.createElement('b');
      b.textContent = local.length ? '🧭 Цілі на цю область за добу: ' : '🧭 По Україні за добу найчастіше на: ';
      p.append(b, dirs.slice(0, 4).map(x => `${x.label} ${x.count}`).join(' · '));
      p.title = 'Цілі за добу за останньою відомою точкою призначення';
      box.append(p);
    }
  }
}

if (typeof module !== 'undefined') module.exports = { amNorm, amReadShareParams, amShareUrl, AM_TIPS, amAdvice, amSpanBars, amDurText, amIsNight, amAreaKey, amAwayAlerts, amAwayLines };
