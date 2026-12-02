'use strict';
const CIVIL_REASON_TYPES=['drone','jet_uav','molniya','banderol','missile','ballistic','kab'];
function civilReasonList(values,fallback){
 const arr=Array.isArray(values)?values:[fallback];
 return CIVIL_REASON_TYPES.filter(x=>arr.includes(x));
}
function civilReasonBadges(state,now=Date.now()){
 if(!state||state.status!=='active')return [];
 const current=civilReasonList(state.threat_types,state.threat_type);
 if(current.length)return current.map(type=>({type,previous:false}));
 if(state.scope==='district')return [];
 const at=state.last_reported_threat_at_ms;
 const previous=Number.isFinite(at)&&now>=at&&now-at<=900000?civilReasonList(state.last_reported_threat_types,state.last_reported_threat_type):[];
 return [{type:'general',previous:false},...previous.map(type=>({type,previous:true}))];
}
function civilMarkerContent(state,types,now=Date.now()){
 const entries=civilReasonBadges(state,now);
 if(!entries.length)entries.push({type:state?.status==='ended'?'clear':state?.status==='active'?'general':'unknown',previous:false});
 const el=document.createElement('span');el.className='civil-badge-group';
 for(const item of entries){
  const t=types[item.type]||types.general,b=document.createElement('span');
  b.className='civil-status-badge glyph-v22'+(item.previous?' previous-reason':'');
  b.dataset.kind=item.type;
  b.dataset.active=String(state?.status==='active'&&!item.previous);
  b.style.setProperty('--status-color',t.color);
  b.style.color=t.color;
  b.title=(item.previous?'Раніше зазначено: ':'')+t.label;
  b.append(iconNode(item.type,t.label,'status-glyph'));
  el.append(b)
 }
 return {el,width:36*entries.length+4*(entries.length-1),height:36,label:entries.map(x=>(x.previous?'Раніше зазначено (не підтверджено повторно): ':'')+(types[x.type]||types.general).label).join(' · ')};
}
function cleanAreaAdvisories(rows,states,districts,cities,now=Date.now()){
 if(!Array.isArray(rows))return [];
 const tables={region:states,district:districts,city:cities},out=[],seen=new Set();
 for(const x of rows){if(!x||!Object.prototype.hasOwnProperty.call(tables,x.scope)||!CIVIL_REASON_TYPES.includes(x.threat_type)||!['current','previous'].includes(x.reported_as)||!Number.isFinite(x.at_ms)||now-x.at_ms<0||now-x.at_ms>900000)continue;
  const table=tables[x.scope],s=Object.prototype.hasOwnProperty.call(table,x.area_name)?table[x.area_name]:null;
  if(!s||s.status!=='active'||s.scope==='district'||(x.scope==='region'?x.area_name:s.region)!==x.region)continue;
  if(s.last_reported_threat_at_ms!==x.at_ms||!civilReasonBadges(s,now).some(b=>b.type===x.threat_type&&b.previous===(x.reported_as==='previous')))continue;
  const key=JSON.stringify([x.scope,x.area_name,x.threat_type]);if(seen.has(key))continue;seen.add(key);
  out.push({scope:x.scope,area_name:x.area_name,region:x.region,threat_type:x.threat_type,at_ms:x.at_ms,reported_as:x.reported_as});
 }
 return out;
}
/* Фільтр типів (спільний для карти та стрічки). Групи: усі БпЛА, усі ракети. */
const THREAT_GROUPS={uav_all:['drone','jet_uav','molniya','fpv','recon','lancet'],missile_all:['missile','cruise','ballistic','banderol'],aviation_all:['tac_avia','mig31','strat_avia']};
function threatFilterMatch(types,f){
 if(!f||f==='all')return true;
 const list=(Array.isArray(types)?types:[types]).filter(t=>t&&t!=='mixed');
 if(f==='general')return !list.length||list.every(t=>t==='general');
 const want=THREAT_GROUPS[f]||[f];
 return list.some(t=>want.includes(t));
}
/** Чи підпадає активний статус території під фільтр карти. */
function stateFilterMatch(state,f){
 if(!f||f==='all')return true;
 if(!state||state.status!=='active')return false;
 const types=[...(Array.isArray(state.threat_types)?state.threat_types:[]),state.threat_type,...civilReasonBadges(state).map(b=>b.type)];
 return threatFilterMatch(types,f);
}
/* ---- Рівні тривоги: червоний / жовтий / зелений ----
 * Жовтий — загроза атаки БпЛА (окремі ударні чи розвідувальні дрони).
 * Червоний — ракетна загроза, комбінована ракетно-дронова атака або масований наліт БпЛА.
 * Зелений — тривоги немає або оголошено відбій. */
const ALERT_LEVELS={
 red:{label:'Червоний рівень',hint:'ракетна / комбінована загроза або масована атака БпЛА',color:'#ff3b3b',theme:'red'},
 yellow:{label:'Жовтий рівень',hint:'загроза атаки БпЛА',color:'#ffc928',theme:'yellow'},
 green:{label:'Тривоги немає',hint:'відбій або тривогу не оголошено',color:'#35d878',theme:'green'},
 unknown:{label:'Немає актуальних даних',hint:'',color:'#8693a5',theme:'gray'}
};
const LEVEL_RED_TYPES=['missile','cruise','ballistic','banderol','kab'];
const LEVEL_DRONE_TYPES=['drone','jet_uav','molniya','fpv','recon','lancet'];
const MASSIVE_DRONES=8;
/** state — статус території; counts — {тип: кількість цілей на цій території}. */
function alertLevel(state,counts=null,offline=false){
 if(offline||!state)return 'unknown';
 if(state.status!=='active')return 'green';
 const c=counts||{};
 const types=[...(Array.isArray(state.threat_types)?state.threat_types:[]),state.threat_type];
 const drones=LEVEL_DRONE_TYPES.reduce((n,t)=>n+(c[t]||0),0);
 if(LEVEL_RED_TYPES.some(t=>c[t]>0||types.includes(t))||drones>=MASSIVE_DRONES)return 'red';
 if(state.level==='red'||state.level==='yellow')return state.level;
 if(drones>0||types.some(t=>LEVEL_DRONE_TYPES.includes(t)))return 'yellow';
 return 'red';   // повітряна тривога без уточнення причини
}
if(typeof module!=='undefined')module.exports={alertLevel,ALERT_LEVELS,civilReasonList,civilReasonBadges,cleanAreaAdvisories,civilMarkerContent,threatFilterMatch,stateFilterMatch,THREAT_GROUPS};
