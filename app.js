'use strict';
const API_URL = 'https://ittusovkaeuserver.herokuapp.com/api/alerts';
const API_BASE = API_URL.replace(/\/alerts\/?$/, '');
const regions = [ ['Вінницька',49.23,28.48],['Волинська',50.75,25.34],['Дніпропетровська',48.46,35.05],['Донецька',48,37.8],['Житомирська',50.25,28.66],['Закарпатська',48.62,22.3],['Запорізька',47.84,35.14],['Івано-Франківська',48.92,24.71],['Київська',50.45,30.52],['Кіровоградська',48.51,32.26],['Луганська',48.57,39.3],['Львівська',49.84,24.03],['Миколаївська',46.97,31.99],['Одеська',46.48,30.73],['Полтавська',49.59,34.55],['Рівненська',50.62,26.25],['Сумська',50.91,34.8],['Тернопільська',49.55,25.59],['Харківська',49.99,36.23],['Херсонська',46.64,32.62],['Хмельницька',49.42,27],['Черкаська',49.44,32.06],['Чернівецька',48.29,25.94],['Чернігівська',51.5,31.29],['АР Крим',44.95,34.1],['м. Київ',50.47,30.61],['м. Севастополь',44.6,33.53] ];
const $=id=>document.getElementById(id), tg=window.Telegram?.WebApp;
function full(){try{tg?.expand();if(tg?.isVersionAtLeast?.('8.0'))tg.requestFullscreen();else if(!tg?.initData)document.documentElement.requestFullscreen?.()?.catch(()=>{});}catch{}}
try{tg?.ready();tg?.expand();tg?.setHeaderColor('#0b1019');if(tg?.isVersionAtLeast?.('8.0'))tg.requestFullscreen();}catch{}
function safe(){document.documentElement.style.setProperty('--safe-top',`${(tg?.safeAreaInset?.top||0)+(tg?.contentSafeAreaInset?.top||0)}px`)}safe();tg?.onEvent?.('safeAreaChanged',safe);tg?.onEvent?.('contentSafeAreaChanged',safe);
$('fullscreen').onclick=full;
const name=r=>r.startsWith('м.')||r==='АР Крим'?r:r+' область';
for(const [r] of regions){const o=document.createElement('option');o.value=r;o.textContent=name(r);$('region').append(o)}$('region').value='Запорізька';
let states={}, updated=0, failed=false, busy=false, lastError='';
// вібрація Telegram при зміні статусу вибраної території; «Тривоги за добу» (ux.js AreaInsights)
let hapticKey=null,hapticStatus=null,areaInsights=null;const tgHaptic=t=>{try{tg?.HapticFeedback?.notificationOccurred?.(t)}catch{}};
/* ?capture=1 — режим запису кадрів для карти-GIF у боті (capture.js): без звуку, геопозиції й живого потоку */
const CAPTURE=/[?&]capture=/.test(location.search);
// вузький екран (телефон, Telegram WebApp): дробовий зум, інакше Україна на старті — дрібна пляма посеред Європи
const NARROW=!CAPTURE&&Math.min(innerWidth,screen.width||innerWidth)<700;
const map=window.L?L.map('map',{minZoom:4,maxZoom:12,preferCanvas:false,zoomSnap:NARROW?0.25:1}).fitBounds([[44.3,22],[52.5,40.3]],NARROW?{padding:[0,0]}:{}):null;
if(map){amPauseWhileMoving(map);amTileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,crossOrigin:'anonymous',attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
if(window.ResizeObserver)new ResizeObserver(()=>map.invalidateSize()).observe($('map'));else window.addEventListener('resize',()=>map.invalidateSize());}else $('map').textContent='Карта недоступна';
// color — колір зон і статусів; mapColor — колір цілей/траєкторій; short — підпис на карті
const TYPES = {
 mixed:{label:'Кілька типів загроз',icon:'mixed',theme:'red',color:'#ff4545',anim:'alert',short:'МІКС'},
 general:{label:'Повітряна тривога',icon:'general',theme:'red',color:'#ff4545',anim:'siren',short:'ЦІЛЬ',mapColor:'#f87171'},
 drone:{label:'Ударний БпЛА',icon:'drone',theme:'orange',color:'#ff9638',anim:'drone',short:'БПЛА'},
 jet_uav:{label:'Реактивний БпЛА',icon:'jet_uav',theme:'red',color:'#ff5a36',anim:'missile',short:'РЕАКТ'},
 molniya:{label:'БпЛА «Молнія»',icon:'molniya',theme:'orange',color:'#ffb020',anim:'drone',short:'МОЛНІЯ'},
 banderol:{label:'Ракета-дрон «Бандероль»',icon:'banderol',theme:'red',color:'#ff4545',anim:'missile',short:'БАНД',mapColor:'#e85dff'},
 cruise:{label:'Крилата ракета',icon:'cruise',theme:'red',color:'#ff4545',anim:'missile',short:'КР',mapColor:'#ff4f7b'},
 missile:{label:'Ракетна небезпека',icon:'missile',theme:'red',color:'#ff4545',anim:'missile',short:'РАКЕТА'},
 ballistic:{label:'Балістична ракета',icon:'ballistic',theme:'red',color:'#ff4545',anim:'alert',short:'БР',mapColor:'#c084fc'},
 kab:{label:'КАБ (керована авіабомба)',icon:'kab',theme:'orange',color:'#ff9638',anim:'explosion',short:'КАБ',mapColor:'#ffd43b'},
 fpv:{label:'FPV-дрон',icon:'fpv',theme:'orange',color:'#ff6b35',anim:'drone',short:'FPV',mapColor:'#4ade80'},
 recon:{label:'Розвідувальний БпЛА',icon:'recon',theme:'orange',color:'#ff9638',anim:'drone',short:'РОЗВ',mapColor:'#38bdf8'},
 lancet:{label:'«Ланцет»',icon:'lancet',theme:'orange',color:'#ff9638',anim:'drone',short:'ЛАНЦ',mapColor:'#2dd4bf'},
 tac_avia:{label:'Тактична авіація (Су-34/35)',icon:'tac_avia',theme:'red',color:'#f97316',anim:'missile',short:'СУ-34',mapColor:'#fb923c'},
 mig31:{label:'МіГ-31К — носій «Кинджалів»',icon:'mig31',theme:'red',color:'#ef4444',anim:'missile',short:'МІГ-31К',mapColor:'#f43f5e'},
 strat_avia:{label:'Стратегічна авіація (Ту-95/160/22М3)',icon:'strat_avia',theme:'red',color:'#a78bfa',anim:'missile',short:'ТУ-95',mapColor:'#a78bfa'},
 clear:{label:'Відбій тривоги',icon:'clear',theme:'green',color:'#35d878',anim:'clear'},
 unknown:{label:'Немає актуальних даних',icon:'unknown',theme:'gray',color:'#8693a5',anim:'default'}
};
function uniqueTypes(types){
 const arr=Array.isArray(types)?types:[types];
 return [...new Set(arr.filter(Boolean).map(t=>Object.prototype.hasOwnProperty.call(TYPES,t)?t:'general'))];
}
function iconGroupNode(types,extraClass=''){
 const box=document.createElement('span');
 box.className=`icon-cluster${extraClass?' '+extraClass:''}`;
 for(const type of uniqueTypes(types))box.append(iconNode((TYPES[type]||TYPES.general).icon,(TYPES[type]||TYPES.general).label));
 return box;
}
let backendTracks=true,analyzerVersion='';
let districts={},cities={},events=[],trackEvents=[],publicAdvisories=[],areaAdvisories=[],trajectories=[];
const ALL_VALID_TYPES=['general','drone','fpv','jet_uav','molniya','banderol','cruise','missile','ballistic','kab','recon','lancet','tac_avia','mig31','strat_avia','mixed'];
const THREAT_TYPES=ALL_VALID_TYPES.filter(t=>t!=='mixed');
const validType=t=>ALL_VALID_TYPES.includes(t)?t:'general';
const selected=()=>$('region').value;
const selectedDistrict=()=>$('district-select').value||null;
const selectedCity=()=>$('city-select').value||null;
function cityOptions(city=null){
 const sel=$('city-select'),r=selected(),d=selectedDistrict();sel.replaceChildren();
 const all=document.createElement('option');all.value='';all.textContent='Без вибору міста';sel.append(all);
 const keys=Object.keys(CITY_CATALOG).filter(c=>CITY_CATALOG[c].region===r&&(!d||CITY_CATALOG[c].district===d)).sort((a,b)=>a.localeCompare(b,'uk'));
 for(const c of keys){const o=document.createElement('option');o.value=c;o.textContent=c;sel.append(o)}
 sel.hidden=!keys.length;sel.value=keys.includes(city)?city:'';
}
function selectArea(region,district=null,city=null){
 if(!regionNames.has(region))return;
 alertSounds.clearPending();
 $('region').value=region;
 const select=$('district-select');select.replaceChildren();
 const all=document.createElement('option');all.value='';all.textContent='Уся область / місто';select.append(all);
 const keys=Object.keys(BOUNDARY_PARENTS).filter(d=>BOUNDARY_PARENTS[d]===region).sort((a,b)=>a.localeCompare(b,'uk'));
 for(const d of keys){const o=document.createElement('option');o.value=d;o.textContent=d;select.append(o)}
 select.hidden=!keys.length;select.value=keys.includes(district)?district:'';cityOptions(city);
}
function getCityState(city,offline=stale()){
 const meta=CITY_CATALOG[city];if(!meta)return {status:'unknown'};
 const own=cities[city];const d=selectedZoneState(states,districts,BOUNDARY_PARENTS,meta.region,meta.district,offline);
 return civilCityState(states[meta.region],d,own,offline);
}
function selectedState(offline=stale()){const c=selectedCity();return c?getCityState(c,offline):selectedZoneState(states,districts,BOUNDARY_PARENTS,selected(),selectedDistrict(),offline)}
const cityLayer=map?L.layerGroup().addTo(map):null;
let placesPanel=null,shelterLayer=null,areaFilter=null,replayMode=false,archiveAt=0;
/** «До вас ~N км · ≈M хв» у підказці цілі — від геопозиції або найближчого збереженого місця. */
function myEta(it){
 if(!placesPanel||typeof amThreatTo!=='function')return null;
 const raw={threat_type:it.type,current_point:it.current,target_point:it.target,speed_kmh:it.speed_kmh};
 const pts=(placesPanel.fix?[{...placesPanel.fix,name:'вас'}]:[]).concat(placesPanel.places.map(p=>({lat:p.lat,lon:p.lon,name:'«'+p.name+'»'})));
 let best=null;
 for(const p of pts){const r=amThreatTo(raw,p,5);if(r&&r.mode!=='far'&&(!best||r.dist<best.r.dist))best={r,p};}
 if(!best)return null;
 const km=best.r.dist<1?Math.round(best.r.dist*1000)+' м':best.r.dist.toFixed(best.r.dist<10?1:0).replace('.',',')+' км';
 return ['target',best.r.mode==='inside'?`⚠ поруч із ${best.p.name}: ${km}`:best.r.mode==='target'?`курс на ${best.p.name}`:`летить до ${best.p.name}: ${km}`+(best.r.eta?` · ≈${best.r.eta} хв`:'')];
}
const trajectoryLayer=map?new TrajectoryLayer(map,TYPES,{validType,icon:(k,l)=>iconNode(k,l),myEta}):null;
/* Звук для НОВИХ загроз на карті: нова ціль (не зміна курсу) або новий вибух / ППО. */
const seenThreatKeys=new Set();let threatsSeeded=false;
/* Озвучення лише того, що зараз НАМАЛЬОВАНО на карті: нові цілі після всіх фільтрів (тип, «На карті: області»,
   «лише на мене») і нові вибухи/влучання/ППО. Раніше бралися всі повідомлення каналів по країні
   (track_events) і всі «вибухи» разом з маркерами ГПВ — звідси «неіснуючі» загрози в озвученні. */
function mapThreatSounds(){
 const now=Date.now(),out=new Set();
 for(const it of trajectoryLayer?.itemsById?.values()||[]){
  const born=Number.isFinite(it.started_ms)?it.started_ms:it.at_ms;
  const keys=['t|'+it.id,'b|'+it.type+'|'+String(it.id).split(':').slice(1).join(':')];   // префікс каналу в id може змінитись при злитті
  if(keys.some(k=>seenThreatKeys.has(k))){keys.forEach(k=>seenThreatKeys.add(k));continue;}
  keys.forEach(k=>seenThreatKeys.add(k));
  if(threatsSeeded&&now-born<5*60000&&now-it.at_ms<5*60000)out.add(ALERT_SOUND_PATTERNS[it.type]?it.type:'general');
 }
 for(const i of impactLayer?.shown||[]){
  if(!['hit','blast','pvo'].includes(i.kind))continue;   // ГПВ та інші маркери — не загрози
  const key='i|'+i.id;if(seenThreatKeys.has(key))continue;seenThreatKeys.add(key);
  if(threatsSeeded&&now-i.updated_ms<5*60000)out.add(i.kind==='pvo'?'pvo':'impact');
 }
 if(seenThreatKeys.size>5000)seenThreatKeys.clear();
 threatsSeeded=true;    // перше завантаження — без звуку, щоб не «вистрілити» всім, що вже на карті
 return SOUND_PRIORITY.filter(t=>out.has(t));
}
let pendingSound=null;
function announceMap(offline){
 if(replayMode||CAPTURE){pendingSound=null;return;}
 const onMap=offline?[]:mapThreatSounds();    // і без нових даних: те, що з'явилось від зміни фільтра, — «бачене»
 if(!pendingSound)return;
 const {sounds,allowed}=pendingSound;pendingSound=null;
 alertSounds.notify(SOUND_PRIORITY.filter(t=>sounds.includes(t)||onMap.includes(t)),[...allowed,...onMap]);
}   // зміни тривоги з останнього знімка API — озвучуються після малювання карти
const impactLayer=map&&typeof ImpactLayer==='function'?new ImpactLayer(map,{types:TYPES}):null;
let impacts=[];let powerMap=null;   // шар «💡 Світло» (power-map.js)
/* Межа тимчасово окупованих територій (frontline.js, дані DeepStateMap через бота) */
const frontlineLayer=map&&typeof FrontlineLayer==='function'?new FrontlineLayer(map,API_URL.replace(/\/alerts\/?$/,'/frontline'),{onStatus:t=>{const el=$('frontline-status');if(el&&t)el.textContent=t;}}):null;
if(frontlineLayer){
 const box=$('frontline-toggle');let on=true;try{on=window.localStorage?.getItem('am-frontline')!=='0'}catch{}
 if(box){box.checked=on;box.onchange=()=>{try{window.localStorage?.setItem('am-frontline',box.checked?'1':'0')}catch{}frontlineLayer.setVisible(box.checked);};}
 frontlineLayer.setVisible(on);frontlineLayer.load();
}
/* Мости й греблі через Дніпро (bridges.js): перекриття руху */
const bridgeLayer=map&&typeof BridgeLayer==='function'?new BridgeLayer(map):null;
/* Шар «Росія» (ru-layer.js): регіони РФ, закриті аеропорти; цілі й вибухи — у спільних шарах. */
const ruLayer=map&&typeof RussiaLayer==='function'?new RussiaLayer(map,TYPES,{onChange:()=>{renderTrajectories();renderImpacts();ruButton();}}):null;
const allTrajectories=()=>ruLayer?trajectories.concat(ruLayer.trajectories()):trajectories;
if(impactLayer)impactLayer.onRedraw=()=>renderImpacts();
function renderImpacts(offline=stale()){if(replayMode)return;if(impactLayer)impactLayer.update(areaFilter&&!CAPTURE?areaFilter.applyImpacts(ruLayer?impacts.concat(ruLayer.impacts()):impacts):(ruLayer?impacts.concat(ruLayer.impacts()):impacts),{filter:mapFilter(),offline,validType,targets:allTrajectories()});trajectoryLayer?.scheduleDeclutter?.();}
function ruButton(){
 const b=$('ru-toggle');if(!b||!ruLayer)return;const on=ruLayer.enabled,s=ruLayer.summary();
 b.setAttribute('aria-pressed',String(on));b.classList.toggle('is-on',on);
 const n=s?s.regions:0,badge=b.querySelector('.ru-badge');
 badge.textContent=s&&n?String(n):'';badge.classList.toggle('is-red',Boolean(s&&s.red));
 b.title=s?`Мордор — небо над Росією: регіонів з небезпекою — ${n}${s.red?` (ракетна — ${s.red})`:''}, цілей — ${s.targets}, подій — ${s.impacts}, закритих аеропортів — ${s.airports}`:'Небо над Росією';
}
if(map&&ruLayer){
 const ctl=L.control({position:'topright'});
 ctl.onAdd=()=>{const b=L.DomUtil.create('button','ru-toggle');b.id='ru-toggle';b.type='button';b.setAttribute('aria-pressed','false');
  b.innerHTML='<span class="ru-tower" aria-hidden="true"><svg viewBox="0 0 20 24"><path d="M4 23V9H2.5V4.5h2v2h2v-2h2v2h3v-2h2v2h2v-2h2V9H16v14Z" fill="#1f1f24" stroke="#ef4444" stroke-width="1.1" stroke-linejoin="round"/><path d="M8 23v-4.5a2 2 0 0 1 4 0V23" fill="#0b0b0e" stroke="#ef4444" stroke-width=".9"/><path d="M7 12.5h1.6v3H7zM11.4 12.5H13v3h-1.6z" fill="#f97316"/></svg></span><span>Мордор</span><span class="ru-badge"></span>';
  L.DomEvent.disableClickPropagation(b);
  b.onclick=()=>{const on=!ruLayer.enabled;try{window.localStorage?.setItem('am-ru',on?'1':'0')}catch{}ruLayer.setEnabled(on);};
  return b;};
 ctl.addTo(map);
 let saved=false;try{saved=window.localStorage?.getItem('am-ru')==='1'}catch{}
 if(saved)ruLayer.setEnabled(true,{fly:false});
}
/** Фільтр «Лише на мене»: цілі поруч або з курсом на геопозицію / збережені місця. */
/* ціль, до якої користувач перейшов кліком по чипу, показуємо 2 хв навіть поза фільтрами («Лише на мене», області) */
const revealIds=new Map();
const revealed=t=>{const until=revealIds.get(String(t?.id));return Boolean(until&&until>Date.now());};
function towardFilter(list){
 const all=list;
 if(areaFilter&&!CAPTURE)list=areaFilter.apply(list);
 const box=$('toward-me');
 if(box&&box.checked&&placesPanel&&typeof amTowardAny==='function'){const pts=placesPanel.points();if(pts.length)list=list.filter(t=>amTowardAny(t,pts));}
 if(revealIds.size){const ids=new Set(list.map(t=>String(t.id)));for(const t of all)if(revealed(t)&&!ids.has(String(t.id)))list=list.concat([t]);}
 return list;
}
function renderTrajectories(offline=stale()){
 if(replayMode)return;
 const filter=mapFilter(),toward=$('toward-me')?.checked,pts=placesPanel?placesPanel.points().length:0;
 const stats=trajectoryLayer?trajectoryLayer.update(towardFilter(allTrajectories()),{filter,offline}):{targets:0,launches:0};
 $('trajectory-count').textContent=offline?'OFFLINE':!backendTracks?'бекенд без парсера каналів':`Цілей: ${stats.targets} · Запусків: ${stats.launches}`+(toward?(pts?' · лише на мене':' · ⚠ увімкніть геопозицію або додайте місце'):'')+(areaFilter?.active?' · області: '+areaFilter.set.size:'');
}
function mapFilter(){return $('trajectory-filter')?.value||'all'}
/* Кількість цілей за типами в кожній області (за поточною позицією, інакше — за ціллю). */
let regionCounts={};
function computeRegionCounts(offline){
 regionCounts={};if(offline)return;
 for(const t of trajectories){
  const p=(t&&(t.current_point||t.target_point))||null,r=p&&p.region;if(!r||!regionNames.has(r))continue;
  const type=validType(t.threat_type),n=Number.isFinite(t.count)&&t.count>0?t.count:1;
  (regionCounts[r]||(regionCounts[r]={}))[type]=(regionCounts[r][type]||0)+n;
 }
}
/** Цілі в межах обраного міста / області: {тип: кількість}. */
function areaCounts(region,city){
 if(!city)return regionCounts[region]||{};
 const out={},key=city.toLowerCase();
 for(const t of trajectories){const p=t&&(t.current_point||t.target_point);if(!p||!String(p.label||'').toLowerCase().startsWith(key))continue;
  const type=validType(t.threat_type);out[type]=(out[type]||0)+(Number.isFinite(t.count)&&t.count>0?t.count:1);}
 return out;
}
/* Область без оголошеної тривоги, але з цілями з моніторингових каналів (шахеди, ракети, КАБи)
   не повинна бути зеленою: будуємо «тривогу за даними моніторингу». */
const MONITOR_LEVEL_TYPES=[...LEVEL_RED_TYPES,...LEVEL_DRONE_TYPES];
function monitorState(key){
 const c=regionCounts[key];if(!c)return null;
 const kinds=MONITOR_LEVEL_TYPES.filter(t=>c[t]>0);if(!kinds.length)return null;
 return {status:'active',scope:'monitor',threat_types:kinds,threat_type:kinds.length>1?'mixed':kinds[0],level:null,started_at_ms:null,ended_at_ms:null};
}
/** Стан для карти/панелі: офіційний статус, а якщо тривоги немає — дані моніторингу. */
function effectiveState(state,key){
 if(stale()||(state&&state.status==='active'))return state;
 return monitorState(key)||state;
}
function mapStates(){const out={...states};for(const k of Object.keys(regionCounts)){const m=effectiveState(states[k],k);if(m)out[k]=m;}return out;}
function levelOf(state,key,isDistrict){
 const offline=stale();
 if(!offline&&!isDistrict&&key&&state&&state.status!=='active'){const m=monitorState(key);if(m)return alertLevel(m,regionCounts[key],false);}
 if(!offline&&state&&state.status==='unknown')return 'green';   // онлайн і тривоги немає
 return alertLevel(state,isDistrict?null:regionCounts[key]||null,offline);
}
function renderCities(offline){
 if(!cityLayer)return;cityLayer.clearLayers();if(offline)return;
 const f=mapFilter();
 for(const [c,meta] of Object.entries(CITY_CATALOG)){
  if(!cities[c]||cities[c].status==='unknown')continue;
  const st=getCityState(c,false);
  if(f!=='all'&&!stateFilterMatch(st,f))continue;
  // без піктограм тривоги — лише маленька точка кольору рівня
  const lv=ALERT_LEVELS[alertLevel(st,areaCounts(meta.region,c))]||ALERT_LEVELS.unknown;
  const m=L.circleMarker([meta.lat,meta.lng],{radius:st.status==='active'?5:3.5,color:'#0b1019',weight:1.5,fillColor:lv.color,fillOpacity:.95}).addTo(cityLayer);
  if(st.status==='active'){const label=document.createElement('span');label.textContent=c+' · '+lv.label+' · '+(TYPES[st.threat_type]||TYPES.general).label;m.bindTooltip(label);}
  m.on('click',()=>{ownLocation?.manualSelection();selectArea(meta.region,meta.district,c);render()});
 }
}
function regionStatusText(a){return a.status==='active'&&a.scope==='district'?'Тривога в частині області':view(a).label;}

function get(r){return states[r]||{status:'unknown'}}
function stale(){if(archiveAt)return false;return failed||!updated||Date.now()-updated>120000||updated>Date.now()+60000}
function kind(a){return a.status==='active'?validType(a.threat_type):a.status==='ended'?'clear':'unknown'}
function view(a){return TYPES[kind(a)]||TYPES.general}
function format(ms){if(!Number.isFinite(ms)||ms<0)return '—';let s=Math.floor(ms/1000);return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':')}
function dateText(ms){return Number.isFinite(ms)?new Date(ms).toLocaleString('uk-UA',{timeZone:'Europe/Kyiv'}):'Час невідомий'}
function timer(){const a=selectedState();$('timer-value').textContent=a.status==='active'?format(Date.now()-a.started_at_ms):a.status==='ended'?format(a.ended_at_ms-a.started_at_ms):'—'}
function row(text,subtitle,color,iconTypes=null){const e=document.createElement('div');e.className='event';const main=document.createElement('div');main.className='event-main';main.style.color=color;if(iconTypes)main.append(iconGroupNode(iconTypes,'event-glyphs'));const label=document.createElement('span');label.className='event-main-text';label.textContent=text;main.append(label);const small=document.createElement('small');small.textContent=subtitle;e.append(main,small);return e}
/** «Цілі в області»: піктограма + кількість за кожним типом і загальна сума. */
/** Цілі обраного типу в обраній області / місті — для переходу до них на карті. */
function areaTargets(type,region,city){
 const key=city?city.toLowerCase():null;
 return trajectories.filter(t=>{
  if(!t||validType(t.threat_type)!==type)return false;
  const p=t.current_point||t.target_point;if(!p)return false;
  return key?String(p.label||'').toLowerCase().startsWith(key):p.region===region;
 }).sort((a,b)=>(b.updated_ms||b.at_ms||0)-(a.updated_ms||a.at_ms||0));
}
const chipCycle={};
function focusThreat(type){
 const list=areaTargets(type,selected(),selectedCity());if(!list.length||!trajectoryLayer)return;
 // повторні кліки — по черзі до кожної цілі цього типу
 const i=(chipCycle[type]=((chipCycle[type]??-1)+1)%list.length);
 // фільтр карти може ховати цей тип — скидаємо на «усі»
 const f=$('trajectory-filter');if(f&&f.value!=='all'&&!trajMatchesFilter({type,types:[type]},f.value)){f.value='all';rememberSelect('trajectory-filter','am-map-filter');renderTrajectories();}
 const id=String(list[i].id??list[i].key??'');
 if(!trajectoryLayer.focus(id)){
  revealIds.set(id,Date.now()+120000);renderTrajectories();
  if(!trajectoryLayer.focus(id)){
   // маркера немає (немає точної позиції / застаріла) — просто показуємо місце з повідомлення
   const t=list[i],p=[t.current_point,t.position,t.target_point].find(q=>q&&Number.isFinite(q.lat)&&Number.isFinite(q.lon));
   if(p&&map)map.flyTo([p.lat,p.lon],Math.max(map.getZoom(),p.scope==='region'?8:9),{duration:.7});
  }
 }
 if(window.innerWidth<900)$('map')?.scrollIntoView({behavior:'smooth',block:'center'});
}
function renderAreaCounts(counts,offline,where){
 const box=$('threat-counts');if(!box)return;box.replaceChildren();
 const order=['ballistic','cruise','missile','banderol','kab','jet_uav','drone','molniya','fpv','lancet','recon','general','mig31','tac_avia','strat_avia'];
 const rows=offline?[]:order.filter(t=>counts[t]>0);
 box.hidden=!rows.length;if(!rows.length)return;
 const head=document.createElement('div');head.className='threat-counts-head';
 const total=rows.reduce((n,t)=>n+counts[t],0);
 head.textContent='Цілі: '+where+' · всього '+total;box.append(head);
 const list=document.createElement('div');list.className='threat-counts-list';
 // на телефоні заголовок схований — коротка позначка, чого стосуються числа («Запорізька:»)
 const wh=document.createElement('span');wh.className='threat-counts-where';wh.textContent=String(where).replace(/\s+область$/,'')+':';wh.title=head.textContent;list.append(wh);
 for(const t of rows){const v=TYPES[t]||TYPES.general,chip=document.createElement('span');chip.className='threat-count-chip';chip.style.setProperty('--chip-color',v.mapColor||v.color);chip.title=v.label;
  chip.append(iconNode(v.icon,v.label,'threat-count-glyph'));const n=document.createElement('b');n.textContent=counts[t];const l=document.createElement('span');l.textContent=v.short||v.label;chip.append(n,l);
  chip.setAttribute('role','button');chip.tabIndex=0;chip.title=v.label+' — показати на карті'+(counts[t]>1?' (повторний клік — наступна)':'');
  chip.onclick=()=>focusThreat(t);chip.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();focusThreat(t);}};
  list.append(chip);}
 box.append(list);
}
function renderPublicAdvisories(offline){
 const panel=$('public-advisories'),list=$('advisory-icons');
 list.replaceChildren();
 const active=offline?[]:publicAdvisories;
 panel.hidden=!active.length;
 for(const type of active){
  const v=TYPES[type]||TYPES.general,chip=document.createElement('span');
  chip.className='advisory-chip';chip.style.setProperty('--advisory-color',v.color);
  chip.append(iconNode(v.icon,v.label,'advisory-glyph'));
  const text=document.createElement('span');text.textContent=v.label;chip.append(text);
  list.append(chip);
 }
}
function renderAreaReasons(offline){
 const panel=$('area-reasons'),list=$('area-reason-list');list.replaceChildren();
 const scope=selectedCity()?'city':selectedDistrict()?'district':'region',key=selectedCity()||selectedDistrict()||selected();
 const rows=offline?[]:cleanAreaAdvisories(areaAdvisories,states,districts,cities).filter(x=>x.scope===scope&&x.area_name===key);
 for(const x of rows){const v=TYPES[x.threat_type]||TYPES.general,previous=x.reported_as==='previous';const item=row(v.label,(previous?'Раніше зазначено, не підтверджено повторно · ':'Зазначено в оголошенні · ')+dateText(x.at_ms),v.color,x.threat_type);if(previous)item.classList.add('previous-area-reason');list.append(item)}
 panel.hidden=!rows.length;
}
function render(){
 const offline=stale(),district=selectedDistrict(),city=selectedCity();let a=selectedState(offline),v=view(a),s=a.status;const region=offline?{status:'unknown'}:get(selected());
 computeRegionCounts(offline);
 if(!offline&&!district&&!city&&a.status!=='active'){const m=monitorState(selected());if(m){a=m;v=view(a);s='active';}}
 const counts=areaCounts(selected(),city);
 const lvKey=city?alertLevel(a,counts,offline):levelOf(a,district||selected(),Boolean(district)),lv=ALERT_LEVELS[lvKey];
 $('widget').className='theme-'+lv.theme;
 $('status-text').textContent=s==='active'?(a.scope==='monitor'?'Загроза за даними моніторингу':!district&&a.scope==='district'?'Тривога в частині області':'Повітряна тривога')+' · '+lv.label:s==='ended'?'Відбій тривоги':offline?'Немає актуальних даних':'Тривоги немає';
 $('status-badge').textContent=s==='active'?(lvKey==='red'?'ЧЕРВОНИЙ':'ЖОВТИЙ'):s==='ended'?'ВІДБІЙ':offline?'НЕВІДОМО':'ЗЕЛЕНИЙ';
 renderAreaCounts(counts,offline,city?city:name(selected()));
 const activeIcons=s==='active'&&Array.isArray(a.threat_types)&&a.threat_types.length?a.threat_types:[kind(a)];
 const hero=$('threat-icon'),heroType=activeIcons.length>1?'mixed':activeIcons[0];
 if(hero.dataset.glyph!==heroType){hero.replaceChildren(iconNode(heroType,TYPES[heroType].label));hero.dataset.glyph=heroType;}
 hero.className='icon anim-'+v.anim;
 $('threat-text').textContent=city||district||name(selected());
 const summary=$('region-summary');
 const ownRows=offline?[]:Object.values(districts).filter(x=>x.region===selected());
 const activeDistricts=ownRows.filter(x=>x.status==='active').length,endedDistricts=ownRows.filter(x=>x.status==='ended').length;
 const cityRows=offline?[]:Object.keys(cities).filter(c=>cities[c].region===selected());
 const cityActive=cityRows.filter(c=>getCityState(c,false).status==='active').length;
 summary.hidden=!city&&!district&&!ownRows.length&&!cityRows.length;
 const regionLv=ALERT_LEVELS[levelOf(region,selected(),false)];
 summary.textContent=((district||city)?name(selected())+' · '+(region.status==='active'?regionStatusText(region)+' ('+regionLv.label.toLowerCase()+')':regionStatusText(region)):'Окремі повідомлення районів і міст')
  +(ownRows.length?' · Райони: тривога '+activeDistricts+', відбій '+endedDistricts:'');
 if(cityRows.length)summary.textContent+=' · Міста: '+cityRows.length+' (тривога в '+cityActive+')';
 if(!city&&!district&&region.status==='unknown'&&(endedDistricts||cityRows.length))summary.textContent+=' · Відбій усієї області не підтверджено';

 const reasonUnknown=s==='active'&&kind(a)==='general'&&!Object.keys(counts).length;
 const multiLabels=s==='active'&&Array.isArray(a.threat_types)&&a.threat_types.length>1?a.threat_types.map(t=>(TYPES[t]||TYPES.general).label).join(' + '):v.label;
 const previousReason=reasonUnknown&&a.last_reported_threat_type&&Number.isFinite(a.last_reported_threat_at_ms)?' · Раніше зазначено: '+(TYPES[a.last_reported_threat_type]||TYPES.general).label+' ('+dateText(a.last_reported_threat_at_ms)+', не підтверджено повторно)':'';
 $('threat-caption').textContent=(s==='active'?lv.hint+' · ':'')+multiLabels+(reasonUnknown?' · Причину не вказано':'')+(!city&&!district&&s==='active'&&a.scope==='district'?' · частина області':'')+(a.scope==='monitor'?' · офіційної тривоги в даних немає, цілі виявлено моніторинговими каналами':'')+previousReason+(city?' · статус міста або ширшої території':'')+(!city&&district&&s!=='unknown'&&a===region?' · за статусом області':'');
 {const adv=$('threat-advice');if(adv){const t=!offline&&s==='active'&&typeof amAdvice==='function'?amAdvice([...activeIcons,...Object.keys(counts||{})]):null;adv.textContent=t?'⚡ '+t:'';adv.hidden=!t;}}
 {const k=city||district||selected();if(!offline&&!replayMode&&!CAPTURE){if(hapticKey===k&&hapticStatus&&hapticStatus!==s){if(s==='active')tgHaptic('warning');else if(hapticStatus==='active'&&s==='ended')tgHaptic('success');}hapticKey=k;hapticStatus=s;}}
 areaInsights?.render({region:selected(),district,city});
 $('live-label').textContent=offline?'НЕАКТУАЛЬНО':archiveAt?'АРХІВ':s==='active'?'LIVE':'СТАТУС';$('mode').textContent=offline?'OFFLINE':archiveAt?'АРХІВ':'ONLINE';
 const ab=$('archive-banner');if(ab){ab.hidden=!archiveAt;if(archiveAt)ab.textContent='⚠ Немає зв’язку з сервером — показано останні відомі дані на '+dateText(archiveAt)+'. Обстановка могла змінитися!';}$('mode').dataset.online=String(!offline);
 $('updated').textContent=(updated?'Зв’язок перевірено: '+dateText(updated):'Немає даних')+(updated&&!backendTracks?' · ⚠ бекенд застарілий: оновіть бота, щоб бачити цілі з каналів':'');
 $('active').textContent=offline?'—':Object.values(states).filter(a=>a.status==='active').length;
 $('known').textContent=offline?'—':Object.values(states).filter(a=>a.status!=='unknown').length;
 renderPublicAdvisories(offline);
 renderAreaReasons(offline);
 if(boundaryMap&&!replayMode)boundaryMap.render({states:offline?states:mapStates(),districts,offline,selected:selected(),selectedDistrict:district,filter:mapFilter(),levelOf});
 if(!replayMode)renderCities(offline);
 renderTrajectories(offline);
 placesPanel?.render();
 shelterLayer?.setAlert(!offline&&s==='active');
 renderImpacts(offline);
 const d=$('districts'),districtScroll=d.scrollTop;d.replaceChildren();
 if(!offline)Object.entries(districts).filter(([,x])=>x.region===selected()).sort((a,b)=>a[0].localeCompare(b[0],'uk')).forEach(([label,x])=>{const v=view(x),badges=civilReasonBadges(x);d.append(row(label,v.label+(badges.some(b=>b.previous)?' · є раніше зазначені причини':''),v.color,badges.length?badges.map(b=>b.type):kind(x)))});
 if(!offline)Object.entries(cities).filter(([c,x])=>x.region===selected()).sort((a,b)=>a[0].localeCompare(b[0],'uk')).forEach(([c,x])=>{const state=getCityState(c,false),v=view(state),badges=civilReasonBadges(state),item=row(c,v.label+' · місто',v.color,badges.length?badges.map(b=>b.type):kind(state));item.tabIndex=0;item.setAttribute('role','button');const choose=()=>{ownLocation?.manualSelection();selectArea(x.region,CITY_CATALOG[c].district,c);render()};item.onclick=choose;item.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose()}};d.append(item)});
 if(!d.children.length)d.textContent='Немає окремих актуальних оголошень для районів і міст';
 d.scrollTop=districtScroll;
 renderFeed(offline);
 announceMap(offline);
 $('notice').textContent=offline?(lastError?'API OFFLINE: '+lastError:'Немає актуального зв’язку'):'Оголошені статуси адміністративних територій за повідомленнями каналів. Невідомий статус не означає відбій.';
 timer();
}

/* ---- Стрічка оголошень: офіційні тривоги + виявлені цілі, фільтр за типом ---- */
const FEED_LIMIT=40;
function eventTypes(x){
 const k=kind(x);
 const list=x.threat_types.length?x.threat_types:[k];
 return k==='mixed'?[...new Set(['mixed',...list])]:list;
}
function feedMatches(x,f){
 if(f==='all')return true;
 const k=kind(x),types=eventTypes(x);
 if(f==='clear')return k==='clear';
 if(f==='mixed')return k==='mixed'||x.threat_types.length>1;
 if(k==='clear')return false;
 return threatFilterMatch(types,f);
}
function trackRow(x){
 const v=TYPES[x.threat_type]||TYPES.general;
 const head=(x.threat_type==='general'?'Повітряна ціль (тип не вказано)':v.label)+(x.count>1?' ×'+x.count:'');
 const where=x.target?'→ '+x.target:x.current?'позиція: '+x.current:x.place;
 const parts=[dateText(x.at_ms)];
 if(x.launch)parts.push('запуск: '+x.launch);
 if(x.target&&x.current)parts.push('зараз: '+x.current);
 if(x.region)parts.push(name(x.region));
 if(x.channel)parts.push('@'+x.channel);
 const item=row(head+' · '+where,parts.join(' · '),v.mapColor||v.color,x.threat_type);
 item.classList.add('feed-track');
 return item;
}
function alertRow(x){
 const v=view(x),types=eventTypes(x).filter(t=>t!=='mixed');
 const labels=x.threat_types.length?x.threat_types.map(t=>(TYPES[t]||TYPES.general).label).join(' / '):v.label;
 const area=x.place||x.city||x.district||name(x.region);
 const sub=dateText(x.at_ms)+((x.district||x.place)?' · '+name(x.region):'')+(x.source==='alert'?' · офіційне попередження':'');
 return row(labels+' · '+area,sub,v.color,types.length?types:kind(x));
}
function impactRow(x){
 const k=IMPACT_KINDS[x.kind];
 const parts=[dateText(x.updated_ms)];
 if(x.reports>1)parts.push(x.reports+' повідомл.');
 if(x.cause)parts.push('від: '+(TYPES[x.cause]||TYPES.general).label);
 if(x.precision==='channel')parts.push('місце не названо');
 if(x.sources.length)parts.push('@'+x.sources[0]);
 const item=row(k.label+' · '+x.label,parts.join(' · '),k.color,'impact');
 item.classList.add('feed-impact');
 return item;
}
function impactFeedRows(){return typeof impactClean==='function'?impacts.map(r=>impactClean(r,validType)).filter(Boolean).map(x=>({...x,at_ms:x.updated_ms})):[]}
function renderFeed(offline){
 const feed=$('feed'),scroll=feed.scrollTop,f=$('filter').value||'all';
 feed.replaceChildren();
 if(!offline){
  const booms=impactFeedRows().filter(x=>f==='all'||f==='impact'||(x.cause&&threatFilterMatch([x.cause],f))).map(x=>({x,kind:'impact'}));
  const merged=[...(f==='impact'?[]:[...events.map(x=>({x,kind:'alert'})),...trackEvents.map(x=>({x,kind:'track'}))].filter(({x})=>feedMatches(x,f))),...booms]
   .sort((a,b)=>b.x.at_ms-a.x.at_ms).slice(0,FEED_LIMIT);
  for(const {x,kind} of merged)feed.append(kind==='track'?trackRow(x):kind==='impact'?impactRow(x):alertRow(x));
 }
 if(!feed.children.length)feed.textContent=offline?'Немає актуального зв’язку':'Немає актуальних повідомлень за цим фільтром';
 feed.scrollTop=scroll;
 const total=offline?0:events.length+trackEvents.length+impacts.length;
 const label=$('feed-count');if(label)label.textContent=f==='all'?String(total):feed.querySelectorAll('.event').length+' з '+total;
}
const storage=(()=>{try{return window.localStorage}catch{return null}})();
function restoreSelect(id,key){const el=$(id);try{const v=storage?.getItem(key);if(v&&[...el.options].some(o=>o.value===v))el.value=v;}catch{}}
function rememberSelect(id,key){try{storage?.setItem(key,$(id).value)}catch{}}

function decorateStaticUi(){
 const keyBox=$('threat-key');
 if(keyBox){keyBox.replaceChildren();for(const t of ['drone','jet_uav','molniya','banderol','cruise','missile','ballistic','kab','fpv','recon','lancet','tac_avia','mig31','strat_avia']){const v=TYPES[t],chip=document.createElement('span');chip.className='threat-key-item';chip.style.color=v.mapColor||v.color;chip.title=v.label;chip.append(iconNode(t,v.label,'threat-key-glyph'));const tx=document.createElement('span');tx.className='tk-short';tx.textContent=v.short;chip.append(tx);const full=document.createElement('small');full.className='tk-label';full.textContent=v.label;chip.append(full);keyBox.append(chip);}}
 const heading=$('public-advisory-heading');
 if(heading){heading.replaceChildren();heading.append(iconNode('mixed','Загальні попередження','legend-glyph'));heading.append(document.createTextNode(' Загальні попередження'));}
 const legend=[['legend-alert','missile'],['legend-warning','drone'],['legend-clear','clear'],['legend-unknown','unknown']];
 for(const [id,type] of legend){const el=$(id);if(!el)continue;const text=el.textContent;el.replaceChildren();el.append(iconNode(type,TYPES[type].label,'legend-glyph'));el.append(document.createTextNode(' '+text));}
}

const alertSounds=new AlertSounds({button:$('sound'),note:$('sound-note'),unlockButton:$('sound-unlock'),documentRef:document,voiceBase:CAPTURE?'':API_BASE,
 storage:(()=>{try{return window.localStorage}catch{return null}})(),contextFactory:()=>{const C=window.AudioContext||window.webkitAudioContext;return C?new C():null}});
decorateStaticUi();
if(!CAPTURE)alertSounds.unlock();else alertSounds.setEnabled?.(false);
function cleanTypes(list,fallback,status){if(status!=='active')return [];const arr=Array.isArray(list)&&list.length?list:[fallback];return [...new Set(arr.filter(t=>THREAT_TYPES.includes(t)&&t!=='general'))];}
function clean(a){return {status:['active','ended','unknown'].includes(a?.status)?a.status:'unknown',scope:a?.scope==='district'?'district':null,threat_type:validType(a?.threat_type),threat_types:civilReasonList(a?.threat_types,a?.threat_type),last_reported_threat_types:civilReasonList(a?.last_reported_threat_types,a?.last_reported_threat_type),last_reported_threat_type:CIVIL_REASON_TYPES.concat(['mixed']).includes(a?.last_reported_threat_type)?a.last_reported_threat_type:null,last_reported_threat_at_ms:Number.isFinite(a?.last_reported_threat_at_ms)?a.last_reported_threat_at_ms:NaN,started_at_ms:Number.isFinite(a?.started_at_ms)?a.started_at_ms:NaN,ended_at_ms:Number.isFinite(a?.ended_at_ms)?a.ended_at_ms:NaN,official:['active','partial','none'].includes(a?.official)?a.official:null,source:a?.source==='official'?'official':null}}
const regionNames=new Set(regions.map(([r])=>r));
async function fetchAlerts(){const c=new AbortController(),timeout=setTimeout(()=>c.abort(),15000);try{const response=await fetch(API_URL,{cache:'no-store',signal:c.signal});if(!response.ok)throw Error('HTTP '+response.status);return await response.json()}finally{clearTimeout(timeout)}}
async function refresh(){
 if(busy)return;busy=true;$('refresh').disabled=true;$('refresh').setAttribute('aria-busy','true');
 try{applyData(await fetchAlerts());}
 catch(e){failData(e)}finally{busy=false;$('refresh').disabled=false;$('refresh').setAttribute('aria-busy','false');render()}
}
function failData(e){alertSounds.clearPending();failed=true;loadArchive();lastError=e.name==='AbortError'?'Час очікування API вичерпано':e instanceof TypeError?'Мережева помилка або CORS':String(e.message||e);console.error('[AIR MONITOR]',e)}
/* Офлайн: останній знімок у localStorage, щоб без мережі (знеструмлення, метро) бачити хоча б останню обстановку. */
const ARCHIVE_KEY='am-last-snapshot';let archiveSavedAt=0;
function saveArchive(data){if(Date.now()-archiveSavedAt<60000)return;archiveSavedAt=Date.now();try{storage?.setItem(ARCHIVE_KEY,JSON.stringify(data));}catch{try{storage?.removeItem(ARCHIVE_KEY)}catch{}}}
function loadArchive(){
 if(archiveAt)return;let data=null;try{data=JSON.parse(storage?.getItem(ARCHIVE_KEY)||'null')}catch{}
 if(!data||!Number.isFinite(data.updated_at_ms)||Date.now()-data.updated_at_ms>24*3600e3)return;
 try{applyData(data,{archive:true});archiveAt=data.updated_at_ms;}catch(e){console.warn('[AIR MONITOR] архів',e)}
}
/** Застосувати знімок API (з опитування або з живого потоку). */
function applyData(data,{archive=false}={}){
  if(!data||typeof data!=='object')throw Error('Некоректний JSON API');
  if(data._healthy===false)throw Error('HTTP 503');
  if(!Number.isFinite(data.updated_at_ms)||!data.regions||typeof data.regions!=='object'||Array.isArray(data.regions))throw Error('Некоректний JSON API');
  if(!archive&&(!data.updated_at_ms||Date.now()-data.updated_at_ms>120000||data.updated_at_ms>Date.now()+60000))throw Error('Дані API застаріли або час пристрою відрізняється');
  if(!archive){archiveAt=0;saveArchive(data);}
  const previousArea=selectedState(false),previousPublic=publicAdvisories.slice(),next={};for(const [r] of regions)next[r]=clean(data.regions[r]);
  const nextDistricts={};if(data.districts&&typeof data.districts==='object'&&!Array.isArray(data.districts))for(const [d,x] of Object.entries(data.districts))if(x&&regionNames.has(x.region))nextDistricts[d]={...clean(x),region:x.region};
  const nextCities={};if(data.cities&&typeof data.cities==='object'&&!Array.isArray(data.cities))for(const [c,x] of Object.entries(data.cities)){const m=Object.prototype.hasOwnProperty.call(CITY_CATALOG,c)?CITY_CATALOG[c]:null;if(m&&x&&m.region===x.region&&m.district===x.district)nextCities[c]={...clean(x),region:m.region,district:m.district};}
  const nextEvents=Array.isArray(data.events)?data.events.filter(x=>x&&regionNames.has(x.region)&&['active','ended'].includes(x.status)&&Number.isFinite(x.at_ms)).map(x=>({...clean(x),threat_types:cleanTypes(x.threat_types,x.threat_type,x.status),region:x.region,district:typeof x.district==='string'?x.district:null,city:Object.prototype.hasOwnProperty.call(CITY_CATALOG,x.city)?x.city:null,place:typeof x.place==='string'?x.place.slice(0,80):null,source:x.source==='alert'?'alert':null,at_ms:x.at_ms})).sort((a,b)=>b.at_ms-a.at_ms):[];
  const str=v=>typeof v==='string'&&v?v.slice(0,90):null;
  backendTracks=Array.isArray(data.track_events);analyzerVersion=typeof data.analyzer_version==='string'?data.analyzer_version.slice(0,40):'';
  trackEvents=Array.isArray(data.track_events)?data.track_events.filter(x=>x&&Number.isFinite(x.at_ms)&&str(x.place)).map(x=>({event:x.event==='course'?'course':'new',status:'active',threat_type:validType(x.threat_type),threat_types:[validType(x.threat_type)],count:Number.isFinite(x.count)?x.count:null,region:regionNames.has(x.region)?x.region:null,place:str(x.place),launch:str(x.launch),current:str(x.current),target:str(x.target),channel:typeof x.channel==='string'?x.channel.replace(/[^\w]/g,'').slice(0,40):null,at_ms:x.at_ms})):[];
  publicAdvisories=Array.isArray(data.public_advisories)?[...new Set(data.public_advisories.map(x=>x?.threat_type).filter(x=>CIVIL_REASON_TYPES.includes(x)))]:[];
  areaAdvisories=cleanAreaAdvisories(data.area_advisories,next,nextDistricts,nextCities);
  trajectories=Array.isArray(data.trajectories)?data.trajectories:[];
  impacts=Array.isArray(data.impacts)?data.impacts:[];
  ruLayer?.update(data.ru,{version:analyzerVersion});proximity?.update(trajectories,impacts);if(placesPanel)placesPanel.items={trajectories,impacts};ruButton();bridgeLayer?.update(data.bridges);powerMap?.onData();
  states=next;districts=nextDistricts;cities=nextCities;events=nextEvents;updated=data.updated_at_ms;failed=archive;lastError=archive?lastError:'';
  if(archive)return;
  const currentArea=selectedState(false);
  const sounds=warningSoundChanges(previousArea,currentArea,previousPublic,publicAdvisories);
  const allowed=['general',...soundTypes(currentArea),...publicAdvisories];
  if(currentArea.status==='ended')allowed.push('clear');
  pendingSound={sounds,allowed};
}
/* Живі оновлення: Server-Sent Events (/api/alerts/stream) — бот надсилає знімок одразу після
   кожного нового повідомлення. Якщо потік недоступний — запасне опитування раз на 15 с. */
const STREAM_URL=API_URL.replace(/\/+$/,'')+'/stream';
let liveSource=null,liveOn=false,pollTimer=null,liveErrors=0;
function startPolling(){if(!pollTimer)pollTimer=setInterval(refresh,15000);}
function stopPolling(){if(pollTimer){clearInterval(pollTimer);pollTimer=null;}}
function liveBadge(){const b=$('live-badge');if(b){b.classList.toggle('is-live',liveOn);b.textContent=liveOn?'НАЖИВО':'ОПИТУВАННЯ';b.title=liveOn?'Дані надходять одразу після повідомлень каналів':'Живий потік недоступний — оновлення кожні 15 с';}}
function startLive(){
 if(typeof EventSource!=='function'){startPolling();liveBadge();return;}
 try{liveSource=new EventSource(STREAM_URL);}catch(e){startPolling();liveBadge();return;}
 liveSource.addEventListener('snapshot',ev=>{
  liveErrors=0;if(!liveOn){liveOn=true;stopPolling();liveBadge();}
  try{applyData(JSON.parse(ev.data));}catch(e){failData(e)}
  render();
 });
 liveSource.onerror=()=>{
  liveErrors++;if(liveOn){liveOn=false;liveBadge();}startPolling();
  // браузер перепідключається сам; після серії невдач — пауза хвилину й нова спроба
  if(liveErrors>=5){liveSource.close();liveSource=null;setTimeout(()=>{liveErrors=0;startLive();},60000);}
 };
}
selectArea(selected());
let ownLocation=null;
const boundaryMap=map?new CivilBoundaryMap(map,regions,TYPES,{onSelect:(r,d)=>{ownLocation?.manualSelection();selectArea(r,d);render()}}):null;
if(boundaryMap)boundaryMap.load();else $('geometry-status').textContent='Карта недоступна';
/* «Загроза поруч» (proximity.js): коло N км навколо геопозиції, що рухається разом з вами */
const proximity=map&&typeof ProximityGuard==='function'?new ProximityGuard(map,{types:TYPES,sounds:alertSounds,tg,onFocus:c=>{
 if(c.kind==='impact')map.flyTo([c.lat,c.lon],Math.max(map.getZoom(),11),{duration:.7});
 else if(!trajectoryLayer?.focus(String(c.raw.id??c.raw.key??'')))map.flyTo([c.lat,c.lon],Math.max(map.getZoom(),11),{duration:.7});
}}):null;
if(map&&boundaryMap&&!CAPTURE){ownLocation=new OwnLocation(map,boundaryMap,tg,{parents:BOUNDARY_PARENTS,label:name,onSelect:(r,d)=>{selectArea(r,d);render();}});ownLocation.start();}else{$('locate').disabled=true;$('location-status').textContent='Карта недоступна';}
/* Вибір області / району / міста у списку — карта переходить до вибраної території (з урахуванням панелей поверх карти) */
function areaBounds(key,level){
 const arr=key&&(level==='district'?boundaryMap?.raions:boundaryMap?.oblasts)?.get(key);if(!arr||!arr.length)return null;
 let b=null;for(const l of arr){const lb=l.getBounds?.();if(lb&&lb.isValid())b=b?b.extend(lb):L.latLngBounds(lb.getSouthWest(),lb.getNorthEast());}
 return b;
}
function focusSelection(){
 if(!map)return;
 try{if(window.innerWidth<800)window.amMobileSheet?.setState('peek');}catch{}
 const css=getComputedStyle(document.documentElement),px=n=>parseFloat(css.getPropertyValue(n))||0;
 const wide=window.innerWidth>=800&&document.body.classList.contains('m-layout');
 const opts={paddingTopLeft:[(wide?px('--m-float-w'):0)+24,px('--m-top')+24],paddingBottomRight:[24,px('--m-peek')+(wide?px('--m-legend'):0)+24],duration:.8,maxZoom:11};
 const c=selectedCity(),meta=c&&CITY_CATALOG[c];
 if(meta&&Number.isFinite(meta.lat)){const b=L.latLng(meta.lat,meta.lon).toBounds(16000);map.flyToBounds(b,{...opts,maxZoom:12});return;}
 const r=selected(),d=selectedDistrict();
 const b=areaBounds(d,'district')||areaBounds(r,'oblast');
 if(b){map.flyToBounds(b,opts);return;}
 const row=regions.find(([k])=>k===r);
 if(row)map.flyToBounds(L.latLng(row[1],row[2]).toBounds(r.startsWith('м.')?30000:200000),opts);
}
$('region').onchange=()=>{ownLocation?.manualSelection();selectArea(selected());render();focusSelection();};$('district-select').onchange=()=>{alertSounds.clearPending();ownLocation?.manualSelection();cityOptions();render();focusSelection();};$('city-select').onchange=()=>{alertSounds.clearPending();ownLocation?.manualSelection();render();focusSelection();};$('filter').onchange=()=>{rememberSelect('filter','am-feed-filter');renderFeed(stale());};
/* ux.js: пошук території, посилання «Поділитися», підказки при першому вході */
if(typeof amAreaSearch==='function'&&!CAPTURE){
 const entries=[...regions.map(([r])=>({kind:'region',name:name(r),hint:'область',region:r})),
  ...Object.entries(BOUNDARY_PARENTS).map(([d,r])=>({kind:'district',name:d,hint:name(r),region:r,district:d})),
  ...Object.entries(CITY_CATALOG).map(([c,m])=>({kind:'city',name:c,hint:[m.district,name(m.region)].filter(Boolean).join(' · '),region:m.region,district:m.district||null,city:c}))];
 amAreaSearch($('area-search'),entries,it=>{alertSounds.clearPending();ownLocation?.manualSelection();selectArea(it.region,it.district,it.city);render();focusSelection();});
}
if(typeof amReadShareParams==='function'&&!CAPTURE){
 const sp=amReadShareParams(location.search);
 if(sp){if(sp.region&&regionNames.has(sp.region)){ownLocation?.manualSelection();selectArea(sp.region,sp.district,sp.city);render();}
  if(map&&sp.center)setTimeout(()=>map.setView(sp.center,sp.zoom||9),300);else if(sp.region)setTimeout(focusSelection,300);}
}
if($('share'))$('share').onclick=()=>{
 const c=map?.getCenter(),where=selectedCity()||selectedDistrict()||name(selected());
 const url=amShareUrl(location.href,{region:selected(),district:selectedDistrict(),city:selectedCity(),center:c?[c.lat,c.lng]:null,zoom:map?.getZoom()});
 const status=$('status-text')?.textContent||'',lvColor=getComputedStyle($('status-badge')||document.body).color;
 amShare({url,text:'Air Monitor · '+where+': '+status,tg,toast:amToast,
  image:map&&typeof amMapImage==='function'?()=>amMapImage(map,{title:where,status,color:lvColor,url}):null});
};
if(typeof amOnboarding==='function'&&!CAPTURE)setTimeout(()=>amOnboarding(storage),1500);
(()=>{const box=$('boom-toggle');if(!box)return;try{box.checked=storage?.getItem('am-boom')!=='0'}catch{}
 impactLayer?.setVisible(box.checked);
 box.onchange=()=>{try{storage?.setItem('am-boom',box.checked?'1':'0')}catch{}impactLayer?.setVisible(box.checked);renderImpacts();};})();
(()=>{const box=$('impact-toggle');if(!box)return;try{box.checked=storage?.getItem('am-impact')!=='0'}catch{}
 trajectoryLayer?.setZonesVisible(box.checked);
 box.onchange=()=>{try{storage?.setItem('am-impact',box.checked?'1':'0')}catch{}trajectoryLayer?.setZonesVisible(box.checked);renderTrajectories();};})();
restoreSelect('filter','am-feed-filter');restoreSelect('trajectory-filter','am-map-filter');
$('trajectory-filter').onchange=()=>{rememberSelect('trajectory-filter','am-map-filter');render();};
$('trajectory-reset').onclick=()=>{$('trajectory-filter').value='all';rememberSelect('trajectory-filter','am-map-filter');render();};
/* ---- Мої місця, укриття, повтор, статистика, стан системи, тема, офлайн ---- */
let botUsername=null;
if(map&&typeof PlacesPanel==='function'){
 placesPanel=new PlacesPanel(map,{box:$('places'),storage,tg,types:TYPES,botUsername:()=>botUsername,
  areaOf:(lat,lon)=>boundaryMap?localArea(boundaryMap,lat,lon,BOUNDARY_PARENTS):null,
  statusOf:area=>{const off=stale();if(off)return ALERT_LEVELS.unknown;const zone=selectedZoneState(states,districts,BOUNDARY_PARENTS,area.region,area.district,off);
   const lv=area.district?levelOf(zone,area.district,true):levelOf(zone,area.region,false);
   const st=lv==='green'&&!area.district?monitorState(area.region):null;
   return st?{...ALERT_LEVELS[levelOf(st,area.region,false)],label:'Загроза за моніторингом'}:{...ALERT_LEVELS[lv],label:zone.status==='active'?'Тривога · '+ALERT_LEVELS[lv].label.toLowerCase():ALERT_LEVELS[lv].label};},
  onFocus:p=>{map.flyTo([p.lat,p.lon],Math.max(map.getZoom(),11),{duration:.7});if(window.innerWidth<900)$('map')?.scrollIntoView({behavior:'smooth',block:'center'});},
  onChange:()=>renderTrajectories()});
}
/* «Області на карті»: показувати цілі лише для вибраних областей */
if(typeof AreaFilter==='function'){
 areaFilter=new AreaFilter({storage,regions,label:name,boundaries:()=>boundaryMap,selected:()=>selected(),
  onChange:()=>{if(replayMode&&replay?.active){replay.seek(replay.t);}else{renderTrajectories();renderImpacts();}}});
 areaFilter.bindButton($('area-filter-toggle'));areaFilter.bindPill($('area-filter-pill'));
 /* Game Mode — аркада-симуляція над вибраною областю (game.js); реальні шари на час гри ховаються */
 if(window.AirDefenseGame&&map&&$('game-toggle')){
  const game=new AirDefenseGame({map,selected:()=>selected(),boundaries:()=>boundaryMap,label:name,
   onClose:()=>{try{render();}catch{}}});
  window.amGame=game;
  /* ?game=1 (кнопка «🎮 Игра» у боті) — одразу відкрити гру, щойно завантажаться межі областей */
  if(new URLSearchParams(location.search).has('game')){let started=false;
   const go=()=>{if(started)return;started=true;try{if(window.innerWidth<800)window.amMobileSheet?.setState('peek');}catch{}game.open();};
   map.once('civilboundariesloaded',()=>setTimeout(go,300));setTimeout(go,4000);}
  $('game-toggle').onclick=()=>{try{if(window.innerWidth<800)window.amMobileSheet?.setState('peek');}catch{}game.open();};
 }else if($('game-toggle'))$('game-toggle').hidden=true;
 // межі областей вантажаться асинхронно — після них перемальовуємо з точним фільтром
 map?.on('civilboundariesloaded',()=>{areaFilter.cache.clear();areaFilter.boxes=null;if(areaFilter.active){renderTrajectories();renderImpacts();}});
}
/* «Зараз грає» — трек зі Spotify, як у сторіс бота (now-playing.js) */
if(typeof NowPlayingWidget==='function'&&!CAPTURE&&$('np-toggle'))window.amNowPlaying=new NowPlayingWidget(API_BASE,{button:$('np-toggle'),storage});
else if($('np-toggle'))$('np-toggle').hidden=true;
if(map&&typeof ShelterLayer==='function')shelterLayer=new ShelterLayer(map,{button:$('shelter-toggle'),box:$('shelters'),storage});
// шар «💡 Світло»: будинки за графіком ГПВ — кнопка на карті й у панелі інструментів
if(map&&typeof PowerMap==='function'&&!CAPTURE){
 powerMap=new PowerMap(map,{apiBase:API_BASE,button:$('power-toggle'),storage,
  getSchedules:oblast=>(impacts.find(i=>i&&i.kind==='power_sched'&&i.oblast===oblast&&i.schedules)||{}).schedules||null,
  getImpacts:()=>impacts});
 const ctl=L.control({position:'topright'});
 ctl.onAdd=()=>{const b=L.DomUtil.create('button','ru-toggle power-map-toggle');b.type='button';b.id='power-map-toggle';
  b.title='Світло: будинки за графіком відключень (ГПВ)';b.innerHTML='<span aria-hidden="true">💡</span><span>Світло</span>';
  L.DomEvent.disableClickPropagation(b);return b;};
 ctl.addTo(map);powerMap.bindButton($('power-map-toggle'));powerMap.restore();
}else if($('power-toggle'))$('power-toggle').hidden=true;
// кнопка «Легенда» на карті (телефон; на комп’ютері — смуга внизу). Меню будує mobile-layout.js
if(map&&!CAPTURE){const ctl=L.control({position:'topright'});
 ctl.onAdd=()=>{const b=L.DomUtil.create('button','ru-toggle lg-map-toggle');b.type='button';b.id='legend-map-toggle';
  b.title='Легенда карти';b.setAttribute('aria-controls','lg-panel');b.setAttribute('aria-expanded','false');
  b.innerHTML='<span aria-hidden="true">🗺</span><span>Легенда</span>';b.onclick=()=>window.amLegend?.toggle();
  L.DomEvent.disableClickPropagation(b);return b;};
 ctl.addTo(map);}
(()=>{const box=$('toward-me');if(!box)return;try{box.checked=storage?.getItem('am-toward')==='1'}catch{}
 box.onchange=()=>{try{storage?.setItem('am-toward',box.checked?'1':'0')}catch{}renderTrajectories();};})();
// панель повтору й банер офлайну — поверх самої карти (а не під легендою)
if(map)for(const id of ['replay-bar','archive-banner']){const el=$(id);if(el){$('map').append(el);L.DomEvent.disableClickPropagation(el);L.DomEvent.disableScrollPropagation(el);}}
/* Повтор за 24 год */
function replayStates(codes){const out={};for(const [r] of regions)out[r]=clean(codes[r]?{status:'active',threat_type:codes[r]==='y'?'drone':'general',threat_types:codes[r]==='y'?['drone']:[]}:{status:'unknown'});return out;}
const replay=map&&typeof ReplayController==='function'?new ReplayController(API_BASE,{bar:$('replay-bar'),
 onEnter:()=>{replayMode=true;document.body.classList.add('is-replay');$('replay-toggle')?.setAttribute('aria-pressed','true');cityLayer?.clearLayers();},
 onFrame:f=>{
  const list=f.trajectories.filter(t=>t.country!=='RU'||ruLayer?.enabled),filter=mapFilter();
  trajectoryLayer?.update(towardFilter(list),{filter,offline:false,now:f.t});
  impactLayer?.update(areaFilter&&!CAPTURE?areaFilter.applyImpacts(f.impacts):f.impacts,{filter,offline:false,now:f.t,validType,targets:list});
  const codes=f.regions;
  boundaryMap?.render({states:replayStates(codes),districts:{},offline:false,selected:selected(),selectedDistrict:null,filter:'all',
   levelOf:(st,key,isDistrict)=>isDistrict?'green':codes[key]==='y'?'yellow':codes[key]?'red':'green'});
 },
 onExit:()=>{replayMode=false;document.body.classList.remove('is-replay');$('replay-toggle')?.setAttribute('aria-pressed','false');trajectoryLayer&&(trajectoryLayer.signature='');impactLayer&&(impactLayer.signature='');render();}}):null;
if($('replay-toggle'))$('replay-toggle').onclick=()=>{if(!replay)return;if(replay.active)replay.exit();else{replay.open();if(window.innerWidth<900)$('map')?.scrollIntoView({behavior:'smooth',block:'center'});}};
const statsPanel=typeof StatsPanel==='function'?new StatsPanel(API_BASE,{types:TYPES,icon:k=>iconNode(k,(TYPES[k]||TYPES.general).label,'am-bar-glyph'),label:name}):null;
const statusPanel=typeof StatusPanel==='function'?new StatusPanel(API_BASE):null;
if(typeof AreaInsights==='function'&&!CAPTURE){areaInsights=new AreaInsights(API_BASE,{box:$('area-history'),label:name,types:TYPES});areaInsights.render({region:selected(),district:selectedDistrict(),city:selectedCity()});
 if(typeof amAwaySummary==='function')amAwaySummary({apiBase:API_BASE,storage,label:name,getArea:()=>({region:selected(),district:selectedDistrict(),city:selectedCity()})});}
if($('stats-toggle'))$('stats-toggle').onclick=()=>statsPanel?.open();
if($('status-toggle'))$('status-toggle').onclick=()=>statusPanel?.open().then(()=>{const u=statusPanel.data?.notify?.bot_username;if(u&&u!==botUsername){botUsername=u;placesPanel?.render();}});
// ім'я бота для кнопки «🔔 У бот» — з /api/health (тихо, один раз; повтор через 2 хв при помилці)
(function fetchBot(){statusPanel?.fetch().then(h=>{botUsername=h?.notify?.bot_username||null;placesPanel?.render();}).catch(()=>setTimeout(fetchBot,120000));})();
/* Нічна тема: звичайна → нічна → авто (21:00–07:00 за Києвом) */
const THEMES=[['day','☀ Тема: звичайна'],['night','🌙 Тема: нічна'],['auto','🌓 Тема: авто'],['light','🌤 Тема: світла карта']];
let themeMode='day',themeSaved=false;try{const t=storage?.getItem('am-theme');if(t&&THEMES.some(x=>x[0]===t)){themeMode=t;themeSaved=true}}catch{}
// у Telegram без власного вибору — як тема Telegram (світла → світла карта) і стежимо за її зміною
if(!themeSaved&&tg?.initData&&tg.colorScheme==='light')themeMode='light';
tg?.onEvent?.('themeChanged',()=>{if(!themeSaved&&tg?.initData){themeMode=tg.colorScheme==='light'?'light':'day';applyTheme();}});
function applyTheme(){
 const h=Number(new Date().toLocaleString('en-GB',{timeZone:'Europe/Kyiv',hour:'2-digit',hour12:false}))%24;
 const night=themeMode==='night'||(themeMode==='auto'&&(h>=21||h<7));
 document.documentElement.dataset.theme=themeMode==='light'?'light':night?'night':'day';
 const b=$('theme-toggle');if(b){const t=THEMES.find(x=>x[0]===themeMode)||THEMES[0];b.textContent=t[1];b.setAttribute('aria-pressed',String(night));}
 try{tg?.setHeaderColor(night?'#05070b':'#0b1019')}catch{}
}
if($('theme-toggle'))$('theme-toggle').onclick=()=>{const i=THEMES.findIndex(x=>x[0]===themeMode);themeMode=THEMES[(i+1)%THEMES.length][0];try{storage?.setItem('am-theme',themeMode)}catch{}themeSaved=true;applyTheme();};
applyTheme();setInterval(applyTheme,5*60000);
/* Кольори для дальтоніків, економ-режим, «На головний екран», кнопка «Назад» Telegram (ux.js) */
let ecoMode=null,ecoAuto=false;
function applyEco(){const v=ecoMode?ecoMode.get():'auto',on=v==='on'||(v==='auto'&&ecoAuto);document.documentElement.classList.toggle('eco',on);
 const b=$('eco-toggle');if(b&&v==='auto')b.textContent='🔋 Економ: авто'+(ecoAuto?' (увімк. — мало заряду)':'');}
if(typeof amCycle==='function'&&!CAPTURE){
 amCycle($('cb-toggle'),storage,'am-cb',[['off','👁 Кольори: звичайні'],['on','👁 Кольори: для дальтоніків']],v=>document.documentElement.classList.toggle('cb-mode',v==='on'));
 ecoMode=amCycle($('eco-toggle'),storage,'am-eco',[['auto','🔋 Економ: авто'],['on','🔋 Економ: увімкнено'],['off','🔋 Економ: вимкнено']],applyEco);
 amEcoAuto(on=>{ecoAuto=on;applyEco();});
 amHomeScreen(tg,$('home-toggle'),amToast);
 amTelegramBack(tg,[
  {open:()=>Boolean(document.querySelector('.am-onboard')),close:()=>document.querySelector('.am-onboard')?.remove()},
  {open:()=>Boolean(document.querySelector('.am-away')),close:()=>document.querySelector('.am-away')?.remove()},
  {open:()=>(window.amModals||[]).some(m=>!m.root.hidden),close:()=>(window.amModals||[]).filter(m=>!m.root.hidden).forEach(m=>m.close())},
  {open:()=>{const p=$('lg-panel');return Boolean(p&&!p.hidden)},close:()=>window.amLegend?.toggle()},
  {open:()=>Boolean(replay?.active),close:()=>replay.exit()},
  {open:()=>Boolean(window.amSheet?.expanded()),close:()=>window.amSheet.collapse()},
 ]);
 window.addEventListener('am-place-threat',e=>{tgHaptic('error');if(!replayMode)alertSounds.safePlay(['proximity',e.detail?.type||'general']);});
}else if($('home-toggle'))$('home-toggle').hidden=true;
/* PWA: застосунок працює й відкривається без мережі (останній знімок — у localStorage) */
if(!CAPTURE&&'serviceWorker' in navigator&&location.protocol==='https:')window.addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
$('refresh').onclick=refresh;
if(!CAPTURE){refresh();setInterval(timer,1000);startPolling();startLive();liveBadge();setInterval(render,30000);setInterval(()=>proximity?.check(),30000);}
