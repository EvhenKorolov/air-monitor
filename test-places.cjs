const assert = require('assert');
const { amDistKm, amThreatTo, amTowardAny, placeDeepLink } = require('./places.js');
const { shelterParse, shelterQuery } = require('./shelters.js');
const home = { lat: 47.84, lon: 35.14 };
const t = (cur, tgt, extra = {}) => ({ id: 'x', threat_type: 'drone', speed_kmh: 180,
  current_point: cur && { lat: cur[0], lon: cur[1], label: 'A' }, target_point: tgt && { lat: tgt[0], lon: tgt[1], label: 'B', role: 'target' }, ...extra });

assert(Math.abs(amDistKm({ lat: 50.45, lon: 30.52 }, { lat: 49.84, lon: 24.03 }) - 468) < 5);
assert.strictEqual(amThreatTo(t([47.86, 35.16]), home, 5).mode, 'inside');
const a = amThreatTo(t([48.2, 35.6], [47.8, 35.1]), home, 5);
assert.strictEqual(a.mode, 'approach');
assert(a.eta >= 15 && a.eta <= 25, 'ETA ~ 53 км / 180 км/год ≈ 18 хв: ' + a.eta);
assert.strictEqual(amThreatTo(t([48.2, 35.6], [48.6, 36.2]), home, 5).mode, 'far');       // летить геть
assert.strictEqual(amThreatTo(t(null, [47.85, 35.15]), home, 5).mode, 'target');
assert.strictEqual(amThreatTo(t([47.86, 35.16], null, { threat_type: 'tac_avia' }), home, 5), null);   // літаки — не «загроза поруч»
assert(amTowardAny(t([48.2, 35.6], [47.8, 35.1]), [home]));
assert(!amTowardAny(t([50.4, 30.5], [50.5, 30.6]), [home]));
assert.strictEqual(placeDeepLink('mybot', { name: 'Дім', lat: 47.84, lon: 35.14 }), 'https://t.me/mybot?start=p_478400_351400_h');
assert.strictEqual(placeDeepLink(null, { name: 'Дім', lat: 1, lon: 1 }), null);
assert(/bomb_shelter/.test(shelterQuery(47.8, 35.1)));
const sh = shelterParse({ elements: [
  { type: 'node', id: 1, lat: 47.8, lon: 35.1, tags: { amenity: 'shelter', shelter_type: 'bomb_shelter', 'addr:street': 'Соборний', 'addr:housenumber': '1' } },
  { type: 'way', id: 2, center: { lat: 47.81, lon: 35.11 }, tags: { railway: 'station', station: 'subway', name: 'Театральна' } },
  { type: 'node', id: 3, lat: 47.8, lon: 35.1, tags: {} },
] });
assert.strictEqual(sh.length, 2);
assert.strictEqual(sh[0].addr, 'Соборний, 1');
assert(sh[1].metro);
console.log('places/shelters: OK');
