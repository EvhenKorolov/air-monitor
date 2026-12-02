/* «Повтор» обстановки за останні 24 год: повзунок часу, відтворення, швидкість.
 * Дані — /api/history (кадри раз на 30 с при змінах; кожна версія цілі передається один раз).
 * Поки відкрито повтор, живі оновлення карти призупинено (дані продовжують надходити у фоні).
 */
const REPLAY_SPEEDS = [[60, '×60'], [300, '×300'], [900, '×900']];

class ReplayController {
  constructor(apiBase, { bar, onEnter, onFrame, onExit } = {}) {
    this.url = apiBase + '/history';
    this.bar = bar;
    this.onEnter = onEnter || (() => {});
    this.onFrame = onFrame || (() => {});
    this.onExit = onExit || (() => {});
    this.active = false;
    this.data = null;
    this.t = 0;
    this.playing = false;
    this.speed = 300;
    this.timer = null;
    this.build();
  }

  build() {
    const b = this.bar;
    if (!b) return;
    b.innerHTML = '<button type="button" class="rp-play" aria-label="Відтворити">▶</button>' +
      '<div class="rp-mid"><input type="range" class="rp-range" min="0" max="1000" value="1000" aria-label="Час повтору">' +
      '<div class="rp-info"><b class="rp-time">—</b><span class="rp-stat"></span></div><div class="rp-ticks"></div></div>' +
      '<select class="rp-speed" aria-label="Швидкість"></select><button type="button" class="rp-close">Наживо ✕</button>';
    this.playBtn = b.querySelector('.rp-play');
    this.range = b.querySelector('.rp-range');
    this.timeEl = b.querySelector('.rp-time');
    this.statEl = b.querySelector('.rp-stat');
    this.ticks = b.querySelector('.rp-ticks');
    const sp = b.querySelector('.rp-speed');
    for (const [v, t] of REPLAY_SPEEDS) { const o = document.createElement('option'); o.value = v; o.textContent = t; sp.append(o); }
    sp.value = String(this.speed);
    sp.onchange = () => { this.speed = Number(sp.value); };
    this.playBtn.onclick = () => this.toggle();
    this.range.oninput = () => { this.pause(); this.seek(this.fromRange(Number(this.range.value))); };
    b.querySelector('.rp-close').onclick = () => this.exit();
  }

  async open() {
    if (this.active) return;
    this.active = true;
    this.bar.hidden = false;
    this.timeEl.textContent = 'Завантаження історії…';
    this.statEl.textContent = '';
    this.onEnter();
    try {
      const r = await fetch(this.url + '?hours=24', { cache: 'no-store' });
      if (!r.ok) throw Error('HTTP ' + r.status);
      this.data = await r.json();
    } catch (e) {
      this.timeEl.textContent = 'Історія недоступна';
      this.statEl.textContent = (e.message || String(e)) + ' — можливо, бот ще не оновлено';
      return;
    }
    const frames = (this.data.frames || []).slice().sort((a, b) => a.t - b.t);
    this.data.frames = frames;
    if (!frames.length) { this.timeEl.textContent = 'Історія ще порожня'; this.statEl.textContent = 'Кадри з’являться за кілька хвилин роботи бота'; return; }
    this.start = frames[0].t;
    this.end = Math.max(frames[frames.length - 1].t, Date.now() - 60000);
    this.drawTicks();
    this.seek(this.start + (this.end - this.start) * 0.0);
    this.play();
  }

  fromRange(v) { return this.start + (this.end - this.start) * v / 1000; }

  /** Мітки активності на шкалі: висота — кількість цілей у кадрі. */
  drawTicks() {
    this.ticks.replaceChildren();
    const fr = this.data.frames, N = 120, bins = new Array(N).fill(0);
    for (const f of fr) {
      const i = Math.min(N - 1, Math.floor((f.t - this.start) / (this.end - this.start || 1) * N));
      bins[i] = Math.max(bins[i], f.v.length);
    }
    const max = Math.max(1, ...bins);
    for (const n of bins) {
      const s = document.createElement('i');
      s.style.height = (n ? 15 + 85 * n / max : 0) + '%';
      this.ticks.append(s);
    }
  }

  frameAt(t) {
    const fr = this.data.frames;
    let lo = 0, hi = fr.length - 1, best = 0;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (fr[mid].t <= t) { best = mid; lo = mid + 1; } else hi = mid - 1; }
    return fr[best];
  }

  seek(t) {
    if (!this.data || !this.data.frames.length) return;
    this.t = Math.max(this.start, Math.min(this.end, t));
    this.range.value = String(Math.round((this.t - this.start) / (this.end - this.start || 1) * 1000));
    const f = this.frameAt(this.t);
    const trajectories = f.v.map(k => this.data.versions[k]).filter(Boolean);
    const impacts = (this.data.impacts || []).filter(i => {
      const at = i.updated_ms || i.at_ms || 0;
      return at <= this.t && this.t - at <= 30 * 60000;
    });
    const d = new Date(this.t);
    this.timeEl.textContent = d.toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const ua = trajectories.filter(x => !x.ru).length;
    this.statEl.textContent = `цілей: ${ua} · вибухів/ППО (30 хв): ${impacts.length} · областей з тривогою: ${Object.keys(f.r || {}).length}`;
    this.onFrame({ t: this.t, trajectories, impacts, regions: f.r || {} });
  }

  play() {
    if (this.playing || !this.data) return;
    if (this.t >= this.end) this.t = this.start;
    this.playing = true;
    this.playBtn.textContent = '❚❚';
    this.playBtn.setAttribute('aria-label', 'Пауза');
    let last = performance.now();
    this.timer = setInterval(() => {
      const nowP = performance.now(), dt = nowP - last;
      last = nowP;
      const next = this.t + dt * this.speed;
      if (next >= this.end) { this.seek(this.end); this.pause(); return; }
      this.seek(next);
    }, 250);
  }

  pause() {
    this.playing = false;
    clearInterval(this.timer);
    this.timer = null;
    if (this.playBtn) { this.playBtn.textContent = '▶'; this.playBtn.setAttribute('aria-label', 'Відтворити'); }
  }

  toggle() { if (this.playing) this.pause(); else this.play(); }

  exit() {
    this.pause();
    this.active = false;
    this.data = null;
    if (this.bar) this.bar.hidden = true;
    this.onExit();
  }
}
