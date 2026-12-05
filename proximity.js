/* Режим «Загроза поруч»: коло радіусом N км (типово 5) навколо вашої геопозиції.
 * Коло рухається разом з вами (оновлення GPS). Якщо всередині з'являється ціль (поточна позиція
 * дрона/ракети/КАБ…) або свіжий вибух/влучання — окремий звук, вібрація, банер і піктограма на карті.
 * Кожна ціль сповіщає один раз; повторно — якщо вийшла з кола й повернулася через 10+ хв.
 */
const PROX_KEY = 'am-proximity';
const PROX_RADIUS_KEY = 'am-proximity-km';
const PROX_IMPACT_WINDOW_MS = 10 * 60 * 1000;
const PROX_REARM_MS = 10 * 60 * 1000;

function proxDistanceKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

class ProximityGuard {
  constructor(map, { types, sounds, tg, onFocus } = {}) {
    this.map = map;
    this.types = types || {};
    this.sounds = sounds;
    this.tg = tg;
    this.onFocus = onFocus || (() => {});
    this.fix = null;
    this.threats = [];          // поточні цілі/події всередині кола
    this.seen = new Map();      // id → {inside, leftAt, alertedAt}
    this.items = { trajectories: [], impacts: [] };
    let on = true, km = 5;
    try { on = window.localStorage?.getItem(PROX_KEY) !== '0'; km = Number(window.localStorage?.getItem(PROX_RADIUS_KEY)) || 5; } catch { /* приватний режим */ }
    this.enabled = on;
    this.radiusKm = [3, 5, 10, 15].includes(km) ? km : 5;
    this.circle = null;
    this.badge = null;
    this.banner = document.getElementById('proximity-banner');
    map.on('ownlocation', e => { this.fix = { lat: e.lat, lon: e.lon }; this.check(); });
    map.on('ownlocationlost', () => { this.fix = null; this.clearDraw(); this.setBanner(null); });
    this.bindControls();
  }

  bindControls() {
    const box = document.getElementById('proximity-toggle');
    const sel = document.getElementById('proximity-radius');
    if (box) {
      box.checked = this.enabled;
      box.onchange = () => {
        this.enabled = box.checked;
        try { window.localStorage?.setItem(PROX_KEY, this.enabled ? '1' : '0'); } catch { /* */ }
        if (!this.enabled) { this.clearDraw(); this.setBanner(null); } else this.check();
      };
    }
    if (sel) {
      sel.value = String(this.radiusKm);
      sel.onchange = () => {
        this.radiusKm = Number(sel.value) || 5;
        try { window.localStorage?.setItem(PROX_RADIUS_KEY, String(this.radiusKm)); } catch { /* */ }
        this.seen.clear();
        this.check();
      };
    }
    if (this.banner) this.banner.onclick = () => { const t = this.threats[0] || this.approach; if (t) this.onFocus(t); };
  }

  /** Нові дані API: цілі (лише над Україною) і вибухи/влучання. */
  update(trajectories, impacts) {
    this.items = { trajectories: Array.isArray(trajectories) ? trajectories : [], impacts: Array.isArray(impacts) ? impacts : [] };
    this.check();
  }

  candidates(now) {
    const out = [];
    for (const t of this.items.trajectories) {
      if (!t || t.country === 'RU') continue;
      const p = t.current_point || t.position;
      // без поточної позиції відомий лише курс — «ціль на ваше місто» теж важлива: беремо точку цілі
      const q = p && Number.isFinite(Number(p.lat)) ? p : null;
      const tgt = t.target_point && Number.isFinite(Number(t.target_point.lat)) && t.target_point.scope !== 'region' ? t.target_point : null;
      if (q && q.scope !== 'region') out.push({ id: 'T' + t.id, kind: 'target', type: t.threat_type, lat: +q.lat, lon: +q.lon, label: q.label, raw: t });
      else if (tgt) out.push({ id: 'C' + t.id, kind: 'course', type: t.threat_type, lat: +tgt.lat, lon: +tgt.lon, label: tgt.label, raw: t });
    }
    for (const i of this.items.impacts) {
      if (!i || i.country === 'RU' || !['blast', 'hit', 'pvo'].includes(i.kind) || i.precision !== 'place') continue;
      if (now - Number(i.updated_ms) > PROX_IMPACT_WINDOW_MS) continue;
      out.push({ id: 'I' + i.id, kind: 'impact', type: i.kind, lat: +i.lat, lon: +i.lon, label: i.label, raw: i });
    }
    return out;
  }

  check(now = Date.now()) {
    if (!this.enabled || !this.fix) { this.clearDraw(); return; }
    const inside = [];
    for (const c of this.candidates(now)) {
      const d = proxDistanceKm(this.fix, c);
      if (d <= this.radiusKm) inside.push({ ...c, distKm: d });
    }
    inside.sort((a, b) => a.distKm - b.distKm);
    // нові входження в коло → сповіщення
    const fresh = [];
    const ids = new Set(inside.map(c => c.id));
    for (const c of inside) {
      const s = this.seen.get(c.id);
      if (!s || (!s.inside && now - (s.leftAt || 0) > PROX_REARM_MS)) fresh.push(c);
      this.seen.set(c.id, { inside: true, leftAt: null, alertedAt: s && s.inside ? s.alertedAt : now });
    }
    for (const [id, s] of this.seen) {
      if (!ids.has(id) && s.inside) this.seen.set(id, { ...s, inside: false, leftAt: now });
      if (!ids.has(id) && !s.inside && now - (s.leftAt || 0) > 3 * PROX_REARM_MS) this.seen.delete(id);
    }
    this.threats = inside;
    this.draw();
    // ще не в колі, але летить у ваш бік (≤ 80 км) — попередження з підлітним часом
    this.approach = null;
    if (!inside.length && typeof amThreatTo === 'function') {
      for (const t of this.items.trajectories) {
        const r = amThreatTo(t, this.fix, this.radiusKm);
        if (r && (r.mode === 'approach' || r.mode === 'target') && r.dist <= 80 && (!this.approach || r.dist < this.approach.distKm)) {
          const p = t.current_point || t.target_point || {};
          this.approach = { id: 'A' + t.id, kind: r.mode === 'target' ? 'course' : 'approach', type: t.threat_type, lat: +p.lat, lon: +p.lon,
            label: p.label, raw: t, distKm: r.dist, eta: r.eta };
        }
      }
      if (this.approach && !this.seen.has(this.approach.id)) {
        this.seen.set(this.approach.id, { inside: false, leftAt: now, alertedAt: now });
        try { navigator.vibrate?.([200, 100, 200]); } catch { /* */ }
        try { this.tg?.HapticFeedback?.notificationOccurred?.('warning'); } catch { /* */ }
      }
    }
    this.setBanner(inside[0] || this.approach || null, inside.length);
    if (fresh.length) this.alarm(fresh[0]);
  }

  label(c) {
    if (c.kind === 'impact') return { blast: 'Вибух', hit: 'Влучання', pvo: 'Робота ППО' }[c.type] || 'Вибух';
    return (this.types[c.type] || {}).label || 'Ціль';
  }

  alarm(c) {
    this.sounds?.safePlay?.(['proximity', c.kind === 'impact' ? (c.type === 'pvo' ? 'pvo' : 'impact') : c.type]);   // «Загроза поруч» + що саме
    try { navigator.vibrate?.([400, 150, 400, 150, 800]); } catch { /* */ }
    try { this.tg?.HapticFeedback?.notificationOccurred?.('error'); } catch { /* */ }
    const el = this.banner;
    if (el) { el.classList.remove('is-flash'); void el.offsetWidth; el.classList.add('is-flash'); }
  }

  setBanner(c, n = 0) {
    const el = this.banner;
    if (!el) return;
    if (!c) { el.hidden = true; return; }
    el.hidden = false;
    const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const what = esc(this.label(c));
    el.classList.toggle('is-warn', c.kind === 'approach');
    if (c.kind === 'approach') {
      el.innerHTML = `<b>↗ Летить у ваш бік</b><span>${what} · ${c.distKm.toFixed(0)} км від вас` + (c.eta ? ` · ≈${esc(c.eta)} хв` : '') +
        ` · зараз: ${esc(c.label) || '—'}</span><small>Курс проходить поруч із вашою геопозицією. Будьте готові до укриття. Натисніть — показати.</small>`;
      return;
    }
    const where = esc(c.kind === 'course' ? `курс на ${c.label}` : c.label);
    el.innerHTML = `<b>⚠ Загроза поруч</b><span>${what} · ${c.distKm < 1 ? Math.round(c.distKm * 1000) + ' м' : c.distKm.toFixed(1).replace('.', ',') + ' км'} від вас · ${where}` +
      (n > 1 ? ` · ще ${n - 1}` : '') + '</span><small>У радіусі ' + this.radiusKm + ' км. Прямуйте в укриття. Натисніть — показати на карті.</small>';
  }

  draw() {
    if (!this.enabled || !this.fix) { this.clearDraw(); return; }
    const pos = [this.fix.lat, this.fix.lon];
    const danger = this.threats.length > 0;
    const style = { pane: 'ownAccuracy', interactive: false, radius: this.radiusKm * 1000, weight: danger ? 2.4 : 1.4,
      color: danger ? '#ef4444' : '#38bdf8', dashArray: danger ? null : '6 6', fillColor: danger ? '#ef4444' : '#38bdf8',
      fillOpacity: danger ? 0.1 : 0.03, className: 'prox-circle' + (danger ? ' is-danger' : '') };
    if (!this.circle) this.circle = L.circle(pos, style).addTo(this.map);
    else { this.circle.setLatLng(pos); this.circle.setRadius(this.radiusKm * 1000); this.circle.setStyle(style); }
    this.circle.getElement?.()?.classList.toggle('is-danger', danger);      // className Leaflet не оновлює в setStyle
    if (danger) {
      const html = `<span class="prox-badge"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 22.5 21h-21Z" fill="#ef4444" stroke="#fff" stroke-width="1.3" stroke-linejoin="round"/><path d="M12 9v5.5M12 17.4v.2" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg><b>${this.threats.length}</b></span>`;
      const icon = L.divIcon({ className: 'prox-badge-wrap', html, iconSize: [30, 30], iconAnchor: [15, 40] });
      if (!this.badge) this.badge = L.marker(pos, { icon, pane: 'ownPosition', interactive: false, keyboard: false }).addTo(this.map);
      else { this.badge.setLatLng(pos); this.badge.setIcon(icon); }
    } else if (this.badge) { this.badge.remove(); this.badge = null; }
  }

  clearDraw() {
    if (this.circle) { this.circle.remove(); this.circle = null; }
    if (this.badge) { this.badge.remove(); this.badge = null; }
  }
}
