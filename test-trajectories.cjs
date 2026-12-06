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
// Розвантаження карти: групи на екрані, стопки однакових цілей, пріоритет плашок
const {trajClusters,trajStacks,trajPriority}=require('./trajectories.js');
const pts=[{x:0,y:0,k:'kab',p:1},{x:30,y:0,k:'kab',p:5},{x:60,y:0,k:'drone',p:2},{x:300,y:0,k:'kab',p:1}];
const cl=trajClusters(pts,46);
assert.equal(cl.length,2);assert.equal(cl.find(g=>g.length===3).length,3);   // ланцюжок 0–30–60 — одна група
const st=trajStacks(cl,o=>o.k,o=>o.p,()=>2);
assert.equal(st.leaders.length,1);assert.equal(st.leaders[0].o,pts[1]);assert.equal(st.leaders[0].total,4);
assert.ok(st.hidden.has(pts[0])&&!st.hidden.has(pts[2])&&!st.hidden.has(pts[3]));
const now=10*60000,base={speed_kmh:600,current:{lat:47,lon:35},target:{lat:47.5,lon:35,role:'target'},at_ms:now};
assert.ok(trajPriority(base,now)>trajPriority({...base,speed_kmh:null},now));      // з ETA — важливіша
assert.ok(trajPriority({...base,speed_kmh:null},now)>trajPriority({...base,speed_kmh:null,at_ms:0},now)); // свіжа — важливіша
// Підписи подій: влучання важливіше за ГПВ, свіжіше — за старе
const {impactLabelPriority}=require('./impacts.js');
const t0=60*60000;
assert.ok(impactLabelPriority({kind:'hit',updated_ms:0},t0)>impactLabelPriority({kind:'power_sched',updated_ms:t0},t0));
assert.ok(impactLabelPriority({kind:'blast',updated_ms:t0},t0)>impactLabelPriority({kind:'blast',updated_ms:0},t0));
console.log('trajectories ok');
