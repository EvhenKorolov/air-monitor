/* Панелі «Статистика» і «Стан системи» (модальні вікна поверх карти).
 * Статистика — /api/stats: цілі за типами, активність по годинах, перехоплення, тривалість тривог.
 * Стан системи — /api/health: канали, межа ТОТ, офіційні тривоги, історія, сповіщення бота.
 */
const AM_GROUP_LABELS = { drones: 'БпЛА', missiles: 'Ракети', kab: 'КАБ', aviation: 'Авіація', other: 'Інше' };

function amEl(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function amMinutes(min) {
  if (!Number.isFinite(min)) return '—';
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} год ${String(m).padStart(2, '0')} хв` : `${m} хв`;
}

function amAgo(ms, now = Date.now()) {
  if (!ms) return 'ніколи';
  const m = Math.round((now - ms) / 60000);
  if (m < 1) return 'щойно';
  if (m < 60) return m + ' хв тому';
  if (m < 48 * 60) return Math.round(m / 60) + ' год тому';
  return Math.round(m / 1440) + ' дн тому';
}

class AmModal {
  constructor(title) {
    this.root = amEl('div', 'am-modal');
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    const card = amEl('div', 'am-modal-card');
    const head = amEl('div', 'am-modal-head');
    this.title = amEl('b', null, title);
    this.tools = amEl('span', 'am-modal-tools');
    const close = amEl('button', 'am-modal-close', '✕');
    close.type = 'button';
    close.setAttribute('aria-label', 'Закрити');
    close.onclick = () => this.close();
    head.append(this.title, this.tools, close);
    this.body = amEl('div', 'am-modal-body');
    card.append(head, this.body);
    this.root.append(card);
    this.root.addEventListener('click', e => { if (e.target === this.root) this.close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !this.root.hidden) this.close(); });
    document.body.append(this.root);
  }
  open() { this.root.hidden = false; if (typeof window !== 'undefined' && !(window.amModals ||= []).includes(this)) window.amModals.push(this); }
  close() { this.root.hidden = true; }
}

/** Горизонтальні смуги: [{label, value, text, glyph}] — одна величина, один колір. */
function amBars(rows, { color = '#60a5fa', unit = '' } = {}) {
  const box = amEl('div', 'am-bars');
  const max = Math.max(1, ...rows.map(r => r.value));
  for (const r of rows) {
    const row = amEl('div', 'am-bar-row');
    row.title = `${r.label}: ${r.text ?? r.value + unit}`;
    const lab = amEl('span', 'am-bar-label');
    if (r.glyph) lab.append(r.glyph);
    lab.append(document.createTextNode(r.label));
    const track = amEl('span', 'am-bar-track');
    const bar = amEl('span', 'am-bar');
    bar.style.width = Math.max(2, r.value / max * 100) + '%';
    bar.style.background = r.color || color;
    track.append(bar);
    row.append(lab, track, amEl('span', 'am-bar-value', r.text ?? String(r.value)));
    box.append(row);
  }
  return box;
}

/** Стовпчики по годинах доби (SVG) з підказкою при наведенні. */
function amHourly(values, { color = '#f59e0b', nowHour = null } = {}) {
  const W = 480, H = 120, pad = { l: 26, b: 18, t: 8, r: 4 };
  const max = Math.max(1, ...values);
  const bw = (W - pad.l - pad.r) / 24;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'am-hourly');
  svg.setAttribute('role', 'img');
  const mk = (tag, attrs) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  const yMax = [2, 4, 6, 10, 20, 30, 40, 50, 100, 200, 300, 500, 1000, 2000, 5000].find(v => v >= max) || Math.ceil(max / 1000) * 1000;
  for (const f of [0, 0.5, 1]) {
    const y = pad.t + (H - pad.t - pad.b) * (1 - f);
    svg.append(mk('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y, class: 'am-grid' }));
    const t = mk('text', { x: pad.l - 4, y: y + 3, class: 'am-axis', 'text-anchor': 'end' });
    t.textContent = Math.round(yMax * f);
    svg.append(t);
  }
  values.forEach((v, h) => {
    const x = pad.l + h * bw;
    const hgt = (H - pad.t - pad.b) * v / yMax;
    const g = mk('g', {});
    const hit = mk('rect', { x, y: pad.t, width: bw, height: H - pad.t - pad.b, fill: 'transparent' });
    const bar = mk('rect', { x: x + 1, y: H - pad.b - hgt, width: Math.max(1, bw - 2), height: Math.max(v ? 2 : 0, hgt), rx: 2,
      fill: color, opacity: h === nowHour ? 1 : 0.8 });
    const tip = mk('title', {});
    tip.textContent = `${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59 — ${v}`;
    g.append(hit, bar, tip);
    svg.append(g);
    if (h % 3 === 0) {
      const t = mk('text', { x: x + bw / 2, y: H - 4, class: 'am-axis', 'text-anchor': 'middle' });
      t.textContent = String(h).padStart(2, '0');
      svg.append(t);
    }
  });
  return svg;
}

class StatsPanel {
  constructor(apiBase, { types, icon, label } = {}) {
    this.url = apiBase + '/stats';
    this.types = types || {};
    this.icon = icon || (() => null);
    this.label = label || (r => r);
    this.modal = new AmModal('📊 Статистика');
    this.hours = 24;
    const sel = amEl('select', 'am-modal-select');
    for (const [v, t] of [[24, 'За добу'], [72, '3 доби'], [168, 'Тиждень']]) {
      const o = amEl('option', null, t); o.value = v; sel.append(o);
    }
    sel.onchange = () => { this.hours = Number(sel.value); this.load(); };
    this.modal.tools.append(sel);
  }

  async open() { this.modal.open(); await this.load(); }

  async load() {
    const body = this.modal.body;
    body.replaceChildren(amEl('div', 'caption', 'Завантаження…'));
    try {
      const r = await fetch(this.url + '?hours=' + this.hours, { cache: 'no-store' });
      if (!r.ok) throw Error('HTTP ' + r.status);
      this.render(await r.json());
    } catch (e) {
      body.replaceChildren(amEl('div', 'caption', 'Статистика недоступна: ' + (e.message || e) + '. Можливо, бот ще не оновлено.'));
    }
  }

  render(s) {
    const body = this.modal.body;
    body.replaceChildren();
    const kinds = Object.entries(s.kinds || {}).sort((a, b) => b[1].count - a[1].count);
    const total = kinds.reduce((n, [, v]) => n + v.count, 0);
    const imp = s.impacts || {};
    const tiles = amEl('div', 'am-tiles');
    const tile = (v, l) => { const t = amEl('div', 'am-tile'); t.append(amEl('b', null, String(v)), amEl('span', null, l)); return t; };
    const alertRows = Object.entries(s.alerts || {});
    const alertMin = alertRows.reduce((n, [, v]) => n + v.minutes, 0);
    tiles.append(tile(total, 'цілей виявлено'), tile(imp.pvo || 0, 'перехоплень ППО'), tile((imp.hit || 0) + (imp.explosion || 0), 'вибухів / влучань'),
      tile(alertRows.filter(([, v]) => v.active).length, 'областей під тривогою'));
    body.append(tiles);
    const trackH = s.track_hours || 24;
    if (s.hours > trackH) body.append(amEl('div', 'caption', `Цілі й вибухи — за останні ${trackH} год (історія цілей зберігається добу); тривоги — за ${s.hours / 24} діб.`));
    if (s.history_since_ms && s.to_ms - s.history_since_ms < trackH * 3600e3 - 600e3)
      body.append(amEl('div', 'caption', 'Дані збираються з ' + new Date(s.history_since_ms).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv' }) + ' (після перезапуску бота).'));

    body.append(amEl('h4', null, 'Цілі за типами'));
    if (kinds.length) {
      body.append(amBars(kinds.map(([k, v]) => {
        const t = this.types[k] || this.types.general || {};
        return { label: t.label || k, value: v.count, text: v.count + (v.tracks !== v.count ? ` (${v.tracks} груп)` : ''), glyph: this.icon(k), color: t.mapColor || t.color };
      })));
      body.append(amEl('div', 'caption', 'За повідомленнями моніторингових каналів; одна група може враховуватися кілька разів, якщо канали описують її по-різному.'));
    } else body.append(amEl('div', 'caption', 'Цілей за цей період не зафіксовано.'));

    const hourly = s.hourly || {};
    const sum = Array.from({ length: 24 }, (_, h) => Object.values(hourly).reduce((n, arr) => n + (arr[h] || 0), 0));
    if (sum.some(Boolean)) {
      body.append(amEl('h4', null, 'Активність по годинах (Київ)'));
      const nowH = Number(new Date().toLocaleString('en-GB', { timeZone: 'Europe/Kyiv', hour: '2-digit', hour12: false })) % 24;
      body.append(amHourly(sum, { nowHour: nowH }));
      const parts = Object.entries(hourly).map(([g, arr]) => `${AM_GROUP_LABELS[g] || g}: ${arr.reduce((a, b) => a + b, 0)}`);
      body.append(amEl('div', 'caption', 'Нові цілі за годиною появи · ' + parts.join(' · ')));
    }

    const dirs = (s.directions || []).filter(x => x && x.label && x.count > 0);
    if (dirs.length) {
      body.append(amEl('h4', null, 'Найчастіші напрямки за добу'));
      body.append(amBars(dirs.map(x => ({
        label: x.label, value: x.count,
        text: x.count + ' · ' + Object.entries(x.groups || {}).sort((a, b) => b[1] - a[1]).map(([g, n]) => `${AM_GROUP_LABELS[g] || g} ${n}`).join(', '),
        color: '#f59e0b',
      }))));
      body.append(amEl('div', 'caption', 'Куди летіли цілі за останньою відомою точкою призначення. Кожна ціль — один раз.'));
    }

    const causes = Object.entries(s.by_cause || {}).filter(([, v]) => v.pvo + v.hit > 0);
    if (causes.length) {
      body.append(amEl('h4', null, 'Перехоплення за повідомленнями'));
      body.append(amBars(causes.map(([k, v]) => {
        const t = this.types[k] || this.types.general || {};
        const share = Math.round(v.pvo / (v.pvo + v.hit) * 100);
        return { label: t.label || k, value: share, text: `${share}% · збито ${v.pvo}, влучань ${v.hit}`, glyph: this.icon(k), color: '#34d399' };
      })));
      body.append(amEl('div', 'caption', 'Частка «мінус / збито» серед усіх згадок про долю цілі. Не офіційна статистика ПС ЗСУ.'));
    }

    body.append(amEl('h4', null, `Тривалість тривог по областях · ${s.hours === 24 ? 'доба' : s.hours / 24 + ' діб'}`));
    const alerts = alertRows.sort((a, b) => b[1].minutes - a[1].minutes);
    if (alerts.length) {
      body.append(amBars(alerts.slice(0, 27).map(([k, v]) => ({
        label: this.label(k) + (v.active ? ' 🔴' : ''), value: v.minutes,
        text: `${amMinutes(v.minutes)} · ${v.count}×`, color: '#f87171',
      }))));
      body.append(amEl('div', 'caption', 'Сумарний час тривоги (зокрема частково — у районах). 🔴 — тривога триває зараз.'));
    } else body.append(amEl('div', 'caption', 'Даних про тривоги за цей період ще немає.'));
  }
}

class StatusPanel {
  constructor(apiBase) {
    this.url = apiBase + '/health';
    this.modal = new AmModal('🩺 Стан системи');
    this.data = null;
    const again = amEl('button', 'am-modal-select', 'Оновити');
    again.type = 'button';
    again.onclick = () => this.load();
    this.modal.tools.append(again);
  }

  async fetch() {
    const r = await fetch(this.url, { cache: 'no-store' });
    if (!r.ok) throw Error('HTTP ' + r.status);
    this.data = await r.json();
    return this.data;
  }

  async open() { this.modal.open(); await this.load(); }

  async load() {
    const body = this.modal.body;
    body.replaceChildren(amEl('div', 'caption', 'Перевірка…'));
    try { this.render(await this.fetch()); } catch (e) {
      body.replaceChildren(amEl('div', 'am-health-bad', 'Сервер не відповідає: ' + (e.message || e)),
        amEl('div', 'caption', 'Бот на Heroku вимкнений, перезапускається або ще не оновлений до версії з /api/health.'));
    }
  }

  /** «Самонавчання розбору»: тіньовий розбір Gemini і розмітка спірних випадків (services/ai_label.py). */
  renderLearning(a, now) {
    const body = this.modal.body;
    if (!a) return;
    body.append(amEl('h4', null, '🧠 Самонавчання розбору'));
    const check = (ok, title, detail, warn = false) => {
      const row = amEl('div', 'am-check ' + (ok ? 'is-ok' : warn ? 'is-warn' : 'is-bad'));
      row.append(amEl('span', 'am-check-dot', ok ? '✓' : warn ? '!' : '✕'), amEl('b', null, title), amEl('span', null, detail));
      body.append(row);
    };
    if (!a.enabled) { check(false, 'Тіньовий розбір Gemini', 'вимкнено (AI_SHADOW=0)', true); return; }
    const pause = a.backoff_s > 0 ? ` · пауза через ліміт ще ${Math.ceil(a.backoff_s / 60)} хв` : '';
    check(!a.backoff_s, 'Тіньовий розбір Gemini',
      `розібрано ${a.done} · у черзі ${a.queue} · запитів за годину ${a.calls_last_hour}${pause}`, true);
    const L = a.labeling;
    if (!L) return;
    const v = L.verdicts || {}, lab = L.labels || {};
    const total = Object.values(v).reduce((x, y) => x + y, 0);
    const agree = v.agree || 0;
    const disputed = total - agree;
    if (!total) { check(true, 'Розмітка', `за ${L.days} дн. журнал ще порожній`, true); return; }
    const pct = Math.round(agree / total * 100);
    check(pct >= 80, 'Збіг регулярок і ШІ', `${pct}% з ${total} повідомлень за ${L.days} дн. · спірних: ${disputed}`, true);
    const auto = (lab.auto_regex || 0) + (lab.auto_ai || 0);
    const manual = (lab.regex || 0) + (lab.ai || 0) + (lab.none || 0);
    check(L.pending === 0, 'Розмітка спірних',
      `вручну: ${manual} · автоматично: ${auto} · чекають: ${L.pending}` +
      (L.digest_sent_ms ? ` · добірку надіслано ${amAgo(L.digest_sent_ms, now)}` : ` · добірка щодня о ${L.hour}:00`), true);
    const rows = [
      { label: 'Вірно регулярки', value: lab.regex || 0, color: '#60a5fa' },
      { label: 'Вірно ШІ', value: lab.ai || 0, color: '#a78bfa' },
      { label: 'Обидва неправі', value: lab.none || 0, color: '#f87171' },
      { label: 'Авто: регулярки', value: lab.auto_regex || 0, color: '#93c5fd' },
      { label: 'Авто: ШІ', value: lab.auto_ai || 0, color: '#c4b5fd' },
    ].filter(r => r.value);
    if (rows.length) body.append(amBars(rows));
    body.append(amEl('div', 'caption',
      `Регулярки вирішують, що потрапляє на карту; Gemini паралельно розбирає частину повідомлень. Спірні випадки адмін ` +
      `розмічає в боті, а якщо ${L.auto_channels}+ інших канали за ±${L.window_min} хв повідомили те саме — мітка ставиться сама. ` +
      `Розмічені приклади — основа для виправлення регулярок.`));
  }

  render(h) {
    const body = this.modal.body;
    body.replaceChildren();
    const now = h.now_ms || Date.now();
    const check = (ok, title, detail, warn = false) => {
      const row = amEl('div', 'am-check ' + (ok ? 'is-ok' : warn ? 'is-warn' : 'is-bad'));
      row.append(amEl('span', 'am-check-dot', ok ? '✓' : warn ? '!' : '✕'), amEl('b', null, title), amEl('span', null, detail));
      body.append(row);
    };
    check(h.telegram?.healthy, 'Telegram-клієнт', h.telegram?.healthy ? 'підключено, перевірено ' + amAgo(h.telegram.verified_at_ms, now) : 'немає зв’язку — дані не оновлюються');
    check(true, 'Аналізатор', `v${h.analyzer_version} · працює ${amMinutes(h.uptime_min)} · активних цілей: ${h.tracks?.active ?? 0}`);
    const fl = h.frontline || {};
    check(fl.ready, 'Межа окупованих територій', fl.ready ? `DeepStateMap · ${fl.features} контурів · ${amAgo(fl.loaded_at_ms, now)}` : 'ще не завантажена з DeepStateMap', true);
    const off = h.official || {};
    if (!off.enabled) check(false, 'Офіційні тривоги (alerts.in.ua)', 'вимкнено: задайте ALERTS_IN_UA_TOKEN на Heroku', true);
    else check(off.fresh, 'Офіційні тривоги (alerts.in.ua)', off.fresh ? `оновлено ${amAgo(off.fetched_at_ms, now)} · областей з тривогою: ${off.active_oblasts.length}` : 'не оновлюється' + (off.error ? ': ' + off.error : ''));
    const hist = h.history || {};
    check(hist.frames > 0, 'Історія за добу', hist.frames ? `${hist.frames} кадрів з ${new Date(hist.since_ms).toLocaleTimeString('uk-UA', { timeZone: 'Europe/Kyiv', hour: '2-digit', minute: '2-digit' })}` : 'ще порожня', true);
    const n = h.notify;
    if (n) check(!n.error, 'Сповіщення в боті', n.error ? n.error : `@${n.bot_username || '—'} · місць: ${n.places}, користувачів: ${n.users}, надіслано за добу: ${n.sent_24h}` + (n.errors ? `, помилок: ${n.errors}` : ''));
    else check(false, 'Сповіщення в боті', 'модуль не запущено', true);
    check(true, 'Живий потік', `підключено переглядачів: ${h.sse_clients ?? 0}`);
    const sys = h.system;
    if (sys && sys.memory_mb != null) {
      const pct = Math.round(sys.memory_mb / (sys.memory_limit_mb || 512) * 100);
      const disk = Object.entries(sys.disk || {}).filter(([, v]) => v.files).map(([k, v]) => `${k}: ${v.files} ф., ${v.mb} МБ`).join(' · ');
      check(pct < 85, 'Пам’ять сервера', `${sys.memory_mb} з ${sys.memory_limit_mb} МБ (${pct}%)` + (pct >= 85 ? ' — ризик R14, карта в боті малюється спрощено' : '') + (disk ? ` · тимчасові файли — ${disk}` : ''), pct < 100);
    }

    this.renderLearning(h.ai_shadow, now);

    const chans = (h.channels || []).slice().sort((a, b) => (a.ru - b.ru) || ((a.age_min ?? 1e9) - (b.age_min ?? 1e9)));
    body.append(amEl('h4', null, `Канали (${chans.length})`));
    const table = amEl('div', 'am-chan-table');
    for (const c of chans) {
      const row = amEl('div', 'am-chan is-' + c.state);
      row.append(amEl('span', 'am-chan-dot'), amEl('span', 'am-chan-name', '@' + c.name + (c.ru ? ' · РФ' : '')),
        amEl('span', 'am-chan-age', c.last_ms ? amAgo(c.last_ms, now) : 'немає повідомлень'), amEl('span', 'am-chan-n', String(c.messages || 0)));
      table.append(row);
    }
    body.append(table);
    body.append(amEl('div', 'caption', 'Зелений — повідомлення за останні 3 год; жовтий — за добу; сірий — довше або жодного з моменту запуску (канал міг не публікувати). Число — повідомлень з моменту запуску.'));
  }
}

if (typeof module !== 'undefined') module.exports = { amMinutes, amAgo };
