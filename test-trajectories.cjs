const assert=require('node:assert/strict');
const {normalizeTrajectory,groupLaunchSites,trajMatchesFilter,trajAgeOpacity}=require('./trajectories.js');
const vt=t=>['drone','missile','ballistic','kab','jet_uav','general'].includes(t)?t:'general';

// Запуск + ціль
const a=normalizeTrajectory({id:'1',threat_type:'drone',launch_point:{label:'Курськ',lat:51.73,lon:36.19,role:'launch'},target_point:{label:'Суми',lat:50.9,lon:34.8,role:'target'},points:[],at_ms:1},vt);
assert.equal(a.launch.label,'Курськ');assert.equal(a.target.label,'Суми');assert.equal(a.current,null);

// Старий формат: лише points з ролями
const b=normalizeTrajectory({threat_type:'missile',points:[{label:'Крим',lat:45.3,lon:34.5,role:'launch'},{label:'Херсон',lat:46.6,lon:32.6,role:'current'},{label:'Миколаїв',lat:46.97,lon:31.99,role:'target'}]},vt);
assert.deepEqual([b.launch.label,b.current.label,b.target.label],['Крим','Херсон','Миколаїв']);

// Заглушка «центр України» не малюється
assert.equal(normalizeTrajectory({threat_type:'drone',points:[{label:'Повітряний простір України',lat:49,lon:32,role:'current'}]},vt),null);
// Некоректні координати відкидаються
assert.equal(normalizeTrajectory({points:[{lat:'x',lon:1}]},vt),null);

// Однакові точки запуску об'єднуються
const sites=groupLaunchSites([a,{...a,type:'missile',at_ms:5}]);
assert.equal(sites.length,1);assert.equal(sites[0].count,2);assert.equal(sites[0].last_at,5);

assert.ok(trajMatchesFilter(a,'all'));assert.ok(trajMatchesFilter(a,'drone'));assert.ok(!trajMatchesFilter(a,'kab'));
assert.equal(trajAgeOpacity(1000,1000),1);assert.ok(trajAgeOpacity(0,50*60*1000)<0.4);
console.log('trajectories ok');
