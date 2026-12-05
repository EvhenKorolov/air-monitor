const assert = require('assert');
Object.assign(global, require('./power-schedule.js'));
const { pmDecode, pmHouseState, pmQueueState, pmErrorText } = require('./power-map.js');

// розпакування контуру: дельти в 1e-5 градуса
assert.deepStrictEqual(pmDecode([4783800, 3513900, 10, -5, -10, 0]), [[47.838, 35.139], [47.8381, 35.13895], [47.838, 35.13895]]);

const now = { date: '2026-12-05', min: 14 * 60 };
const sc = psPick({ '2026-12-05': { queues: { '3.1': [[12 * 60, 16 * 60]], '4.2': [[0, 4 * 60]], '6.1': [[13 * 60, 15 * 60]] } } }, now);
assert.strictEqual(pmQueueState('3.1', sc, now).state, 'off');
assert.strictEqual(pmQueueState('4.2', sc, now).state, 'on');
assert.strictEqual(pmQueueState('5.1', sc, now).state, 'on');            // черги немає в графіку — сьогодні без відключень
assert.strictEqual(pmQueueState('3.1', null, now).state, 'nosched');

assert.strictEqual(pmHouseState(['3.1', '', ''], sc, now).state, 'off');
assert.strictEqual(pmHouseState(['4.2', '', ''], sc, now).state, 'on');
assert.strictEqual(pmHouseState(['3.1,4.2', '', ''], sc, now).state, 'partial');
assert.strictEqual(pmHouseState(['3.1,6.1', '', ''], sc, now).state, 'off');
assert.strictEqual(pmHouseState(['', '7', ''], sc, now).state, 'always');
assert.strictEqual(pmHouseState(undefined, sc, now).state, 'unknown');
assert.strictEqual(pmHouseState(['3.1', '', ''], null, now).state, 'nosched');

// графік лише на завтра — сьогоднішній стан невідомий
const tomorrow = psPick({ '2026-12-06': { queues: { '3.1': [[0, 60]] } } }, now);
assert.strictEqual(pmHouseState(['3.1', '', ''], tomorrow, now).state, 'nosched');
const abort = new Error('signal is aborted without reason'); abort.name = 'AbortError';
assert.strictEqual(pmErrorText(abort), 'сервер не відповів вчасно');
assert.strictEqual(pmErrorText(new TypeError('Failed to fetch')), 'немає зв’язку з сервером');
assert.strictEqual(pmErrorText(new Error('дані ще завантажуються')), 'дані ще завантажуються');
console.log('power-map: ok');
