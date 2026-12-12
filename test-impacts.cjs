'use strict';
const assert = require('assert');
const { pvoGoal, pickHelis } = require('./impacts.js');
const now = 1e12, types = { drone: { label: 'БпЛА' } };
const ev = (o) => ({ kind: 'pvo', lat: 47.8, lon: 35.1, updated_ms: now, intercept: false, ...o });
const drone = { lat: 47.9, lon: 35.2, type: 'drone' }, jet = { lat: 47.81, lon: 35.11, type: 'jet_uav' };

const down = ev({ intercept: true, cause: 'drone' });
assert.strictEqual(pvoGoal(down, [jet], types).label, 'БпЛА');
assert.strictEqual(pvoGoal(ev(), [drone, jet], types), jet);                       // найближча
assert.strictEqual(pvoGoal(ev(), [{ lat: 50, lon: 30, type: 'drone' }], types), null);

assert.strictEqual(pickHelis([down], [], types, now).size, 1);
assert.strictEqual(pickHelis([ev()], [drone], types, now).size, 1);
assert.strictEqual(pickHelis([ev()], [jet], types, now).size, 1);
assert.strictEqual(pickHelis([ev()], [{ ...jet, type: 'kab' }], types, now).size, 0);
assert.strictEqual(pickHelis([ev({ intercept: true, cause: 'cruise' })], [], types, now).size, 0);
assert.strictEqual(pickHelis([{ ...down, ru: true }], [], types, now).size, 0);    // не над Росією
assert.strictEqual(pickHelis([{ ...down, updated_ms: now - 16 * 60000 }], [], types, now).size, 0);
assert.strictEqual(pickHelis([{ ...down, kind: 'blast' }], [], types, now).size, 0);
assert.strictEqual(pickHelis([ev(), ev({ lat: 47.85 })], [drone], types, now).size, 1);   // один на ціль
const many = Array.from({ length: 9 }, (_, i) => ({ ...down, lat: 47 + i / 5, updated_ms: now - i * 1000 }));
const picked = pickHelis(many, [], types, now);
assert.strictEqual(picked.size, 5);
assert(picked.has(many[0]) && !picked.has(many[8]));                               // найсвіжіші
console.log('impacts: ok');
