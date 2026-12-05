/* Графіки погодинних відключень (ГПВ): діаграма для підказки/спливаючого вікна піктограми ГПВ.
 * Дані: impact.kind === 'power_sched', impact.schedules = { 'YYYY-MM-DD': { queues: { '1.1': [[startMin, endMin], ...] } } }
 * Час у розкладі — київський; «зараз» рахуємо в Europe/Kyiv незалежно від часового поясу пристрою.
 */
const PS_QUEUE_KEY = 'am-power-queue';

function psKyivNow(ts = Date.now()) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ts));
    const g = t => parts.find(p => p.type === t).value;
    return { date: `${g('year')}-${g('month')}-${g('day')}`, min: Number(g('hour')) * 60 + Number(g('minute')) };
  } catch {
    const d = new Date(ts + 2 * 3600 * 1000);
    return { date: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
  }
}

function psMyQueue() {
  try { return window.localStorage?.getItem(PS_QUEUE_KEY) || ''; } catch { return ''; }
}
function psSetMyQueue(q) {
  try { window.localStorage?.setItem(PS_QUEUE_KEY, q || ''); } catch { /* приватний режим */ }
}

const psHhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const psHours = m => (Math.round(m / 30) / 2).toString().replace('.', ',');

/** Розклад на сьогодні (або найближчий наступний / останній відомий). */
function psPick(schedules, now = psKyivNow()) {
  if (!schedules || typeof schedules !== 'object') return null;
  const dates = Object.keys(schedules).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (!dates.length) return null;
  const date = dates.includes(now.date) ? now.date : (dates.find(d => d > now.date) || dates[dates.length - 1]);
  const raw = schedules[date] && schedules[date].queues;
  if (!raw || typeof raw !== 'object') return null;
  const queues = {};
  for (const [q, spans] of Object.entries(raw)) {
    if (!/^[1-6]\.[12]$/.test(q) || !Array.isArray(spans)) continue;
    queues[q] = spans.filter(s => Array.isArray(s) && s.length === 2 && s[0] >= 0 && s[1] <= 1440 && s[0] < s[1])
      .map(s => [Number(s[0]), Number(s[1])]).sort((a, b) => a[0] - b[0]);
  }
  return { date, today: date === now.date, tomorrow: date > now.date, queues, nextDate: dates.find(d => d > date) || null,
    nextQueues: dates.find(d => d > date) ? schedules[dates.find(d => d > date)].queues : null };
}

/** Стан черги зараз: off — світла немає; until — до коли поточний стан; offMin — сумарно без світла за добу. */
function psState(spans, min, isToday, nextSpans) {
  const offMin = spans.reduce((n, s) => n + (s[1] - s[0]), 0);
  if (!isToday) return { off: false, until: null, offMin, future: true };
  const cur = spans.find(s => s[0] <= min && min < s[1]);
  if (cur) {
    // відключення до кінця доби й продовжується з 00:00 завтра
    let end = cur[1];
    if (end === 1440 && Array.isArray(nextSpans) && nextSpans[0] && nextSpans[0][0] === 0) end = 1440 + nextSpans[0][1];
    return { off: true, until: end, offMin };
  }
  const next = spans.find(s => s[0] > min);
  return { off: false, until: next ? next[0] : null, offMin };
}

function psStatusText(st) {
  if (st.future) return `без світла ${psHours(st.offMin)} год`;
  if (st.off) return st.until > 1440 ? `немає до ${psHhmm(st.until)} завтра` : `немає до ${st.until === 1440 ? '24:00' : psHhmm(st.until)}`;
  return st.until == null ? 'світло до 24:00' : `світло до ${psHhmm(st.until)}`;
}

/** Коротка підпис на піктограмі: «ГПВ 2.1: світло до 19:00» або «ГПВ · без світла 5/12». */
function psMarkerLabel(it, now = psKyivNow()) {
  const sc = psPick(it.schedules, now);
  if (!sc) return null;
  const qs = Object.keys(sc.queues);
  const mine = psMyQueue();
  if (mine && sc.queues[mine]) {
    const st = psState(sc.queues[mine], now.min, sc.today, (sc.nextQueues || {})[mine]);
    const hh = m => (m === 1440 ? '24:00' : psHhmm(m));
    return { text: `ГПВ ${mine}: ${st.future ? 'завтра −' + psHours(st.offMin) + ' год' : st.off ? 'немає до ' + hh(st.until) : 'є до ' + (st.until == null ? '24:00' : hh(st.until))}`, off: !st.future && st.off };
  }
  if (!sc.today) return { text: `ГПВ на ${sc.date.slice(8, 10)}.${sc.date.slice(5, 7)}`, off: false };
  const offNow = qs.filter(q => psState(sc.queues[q], now.min, true).off).length;
  return { text: `ГПВ · без світла ${offNow}/${qs.length}`, off: offNow > 0 };
}

const PS_NS = 'http://www.w3.org/2000/svg';
function psSvg(tag, attrs, parent) {
  const el = document.createElementNS(PS_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (parent) parent.append(el);
  return el;
}

/** Кільцева діаграма: годин зі світлом / без (у середньому по чергах або для своєї черги). */
function psDonut(offMin, label) {
  const box = document.createElement('div');
  box.className = 'ps-donut';
  const svg = psSvg('svg', { viewBox: '0 0 44 44', width: 64, height: 64, 'aria-hidden': 'true' }, box);
  const r = 17, c = 2 * Math.PI * r, off = Math.max(0, Math.min(1, offMin / 1440));
  psSvg('circle', { cx: 22, cy: 22, r, fill: 'none', stroke: '#22c55e', 'stroke-width': 7 }, svg);
  psSvg('circle', { cx: 22, cy: 22, r, fill: 'none', stroke: '#ef4444', 'stroke-width': 7,
    'stroke-dasharray': `${(c * off).toFixed(2)} ${c.toFixed(2)}`, transform: 'rotate(-90 22 22)' }, svg);
  const t = psSvg('text', { x: 22, y: 25, 'text-anchor': 'middle', 'font-size': 9, 'font-weight': 700, fill: '#fff' }, svg);
  t.textContent = psHours(1440 - offMin);
  const legend = document.createElement('div');
  legend.className = 'ps-donut-legend';
  legend.innerHTML = `<b>${label}</b><span><i class="ps-on"></i>зі світлом <b>${psHours(1440 - offMin)} год</b></span>` +
    `<span><i class="ps-off"></i>без світла <b>${psHours(offMin)} год</b></span>`;
  box.append(legend);
  return box;
}

/** Смуга доби для черги: зелене — світло, червоне — відключення, біла риска — зараз. */
function psBar(spans, nowMin) {
  const svg = psSvg('svg', { viewBox: '0 0 144 10', class: 'ps-bar', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  psSvg('rect', { x: 0, y: 1, width: 144, height: 8, rx: 2, fill: 'rgba(34,197,94,.55)' }, svg);
  for (const [a, b] of spans) psSvg('rect', { x: a / 10, y: 1, width: (b - a) / 10, height: 8, fill: '#ef4444' }, svg);
  for (const h of [36, 72, 108]) psSvg('rect', { x: h - 0.15, y: 1, width: 0.3, height: 8, fill: 'rgba(0,0,0,.45)' }, svg);
  if (nowMin != null) psSvg('rect', { x: nowMin / 10 - 0.6, y: 0, width: 1.2, height: 10, fill: '#fff' }, svg);
  return svg;
}

/** Повний блок розкладу (для підказки й спливаючого вікна). withPicker — список «Моя черга». */
function psScheduleBlock(it, { withPicker = false, onPick = null } = {}) {
  const now = psKyivNow();
  const sc = psPick(it.schedules, now);
  const wrap = document.createElement('div');
  wrap.className = 'ps-block';
  if (!sc) {
    wrap.textContent = 'Розклад по чергах не опубліковано текстом — дивіться сайт обленерго.';
    return wrap;
  }
  const qs = Object.keys(sc.queues);
  const mine = psMyQueue();
  const states = Object.fromEntries(qs.map(q => [q, psState(sc.queues[q], now.min, sc.today, (sc.nextQueues || {})[q])]));
  const avgOff = qs.reduce((n, q) => n + states[q].offMin, 0) / (qs.length || 1);
  const head = document.createElement('div');
  head.className = 'ps-head';
  const dd = `${sc.date.slice(8, 10)}.${sc.date.slice(5, 7)}`;
  if (mine && states[mine]) head.append(psDonut(states[mine].offMin, `Черга ${mine} · ${dd}`));
  else head.append(psDonut(avgOff, `Середньо по чергах · ${dd}`));
  const info = document.createElement('div');
  info.className = 'ps-now';
  if (sc.today) {
    const offNow = qs.filter(q => states[q].off).length;
    info.innerHTML = `Зараз <b>${psHhmm(now.min)}</b>: без світла <b class="${offNow ? 'is-off' : 'is-on'}">${offNow} з ${qs.length}</b> черг`;
    if (mine && states[mine]) info.innerHTML += `<br>Ваша черга ${mine}: <b class="${states[mine].off ? 'is-off' : 'is-on'}">${psStatusText(states[mine])}</b>`;
  } else {
    info.innerHTML = `Розклад на <b>${dd}</b> (${sc.tomorrow ? 'завтра' : 'останній відомий'})`;
  }
  head.append(info);
  wrap.append(head);
  if (withPicker) {
    const row = document.createElement('label');
    row.className = 'ps-pick';
    row.textContent = 'Моя черга: ';
    const sel = document.createElement('select');
    sel.innerHTML = '<option value="">— не обрано —</option>' + qs.map(q => `<option value="${q}">${q}</option>`).join('');
    sel.value = mine && sc.queues[mine] ? mine : '';
    sel.onchange = () => { psSetMyQueue(sel.value); if (onPick) onPick(sel.value); };
    row.append(sel);
    wrap.append(row);
  }
  const axis = document.createElement('div');
  axis.className = 'ps-axis';
  axis.innerHTML = '<span></span><span class="ps-ticks"><i>00</i><i>06</i><i>12</i><i>18</i><i>24</i></span><span></span><span></span>';
  wrap.append(axis);
  const list = document.createElement('div');
  list.className = 'ps-rows';
  const order = mine && sc.queues[mine] ? [mine, ...qs.filter(q => q !== mine)] : qs;
  for (const q of order) {
    const st = states[q];
    const r = document.createElement('div');
    r.className = 'ps-row' + (q === mine ? ' is-mine' : '') + (!st.future && st.off ? ' is-off' : '');
    const name = document.createElement('b');
    name.textContent = q;
    const txt = document.createElement('span');
    txt.className = 'ps-st';
    txt.textContent = psStatusText(st);
    const hrs = document.createElement('span');
    hrs.className = 'ps-h';
    hrs.textContent = st.offMin ? `−${psHours(st.offMin)} год` : '0 год';
    hrs.title = `без світла ${psHours(st.offMin)} год, зі світлом ${psHours(1440 - st.offMin)} год`;
    r.append(name, psBar(sc.queues[q], sc.today ? now.min : null), txt, hrs);
    list.append(r);
  }
  wrap.append(list);
  return wrap;
}

if (typeof module !== 'undefined') module.exports = { psKyivNow, psPick, psState, psStatusText, psHhmm, psHours };
