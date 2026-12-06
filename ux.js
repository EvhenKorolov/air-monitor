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

/** Поділитися: системне меню (телефон) → Telegram (WebApp) → копіювання в буфер з підказкою. */
async function amShare({ url, text, tg, toast }) {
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

if (typeof module !== 'undefined') module.exports = { amNorm, amReadShareParams, amShareUrl, AM_TIPS };
