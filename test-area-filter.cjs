const assert = require('assert');
global.amDistKm = require('./places.js').amDistKm;
const { AreaFilter } = require('./area-filter.js');
const store = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } };
const regions = [['Запорізька', 47.8, 35.1], ['Харківська', 50, 36.2], ['м. Київ', 50.45, 30.5]];
let changes = 0;
const f = new AreaFilter({ storage: store, regions, onChange: () => changes++ });
const t = (region, extra = {}) => ({ id: 'x', threat_type: 'drone', current_point: { lat: 47.9, lon: 35.2, region }, ...extra });
assert.strictEqual(f.active, false);
assert.strictEqual(f.apply([t('Запорізька')]).length, 1);                   // нічого не вибрано — усе видно
f.toggle('Харківська');
assert.deepStrictEqual(JSON.parse(store.d['am-area-filter']), ['Харківська']);
assert.strictEqual(changes, 1);
assert.strictEqual(f.apply([t('Запорізька')]).length, 0);
// курс на вибрану область — показуємо
assert.strictEqual(f.apply([t('Запорізька', { target_point: { lat: 49.9, lon: 36.2, region: 'Харківська', role: 'target' } })]).length, 1);
// «Мордор» не фільтрується
assert.strictEqual(f.apply([t('Запорізька', { country: 'RU' })]).length, 1);
// Київ — за відстанню від центру
f.setOnly(['м. Київ']);
assert.strictEqual(f.apply([{ id: 'k', current_point: { lat: 50.47, lon: 30.6 } }]).length, 1);
assert.strictEqual(f.applyImpacts([{ lat: 47.8, lon: 35.1, region: 'Запорізька' }, { lat: 50.44, lon: 30.5 }]).length, 1);
// відновлення з localStorage, невідомі ключі відкидаються
store.d['am-area-filter'] = JSON.stringify(['Запорізька', 'Марс']);
assert.deepStrictEqual([...new AreaFilter({ storage: store, regions }).set], ['Запорізька']);
f.setAll();
assert.strictEqual(f.active, false);
console.log('area-filter: OK');
