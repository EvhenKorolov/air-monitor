'use strict';
const API_URL = 'https://ittusovkaeuserver.herokuapp.com/api/alerts';
const regions = [ ['Вінницька',49.23,28.48],['Волинська',50.75,25.34],['Дніпропетровська',48.46,35.05],['Донецька',48,37.8],['Житомирська',50.25,28.66],['Закарпатська',48.62,22.3],['Запорізька',47.84,35.14],['Івано-Франківська',48.92,24.71],['Київська',50.45,30.52],['Кіровоградська',48.51,32.26],['Луганська',48.57,39.3],['Львівська',49.84,24.03],['Миколаївська',46.97,31.99],['Одеська',46.48,30.73],['Полтавська',49.59,34.55],['Рівненська',50.62,26.25],['Сумська',50.91,34.8],['Тернопільська',49.55,25.59],['Харківська',49.99,36.23],['Херсонська',46.64,32.62],['Хмельницька',49.42,27],['Черкаська',49.44,32.06],['Чернівецька',48.29,25.94],['Чернігівська',51.5,31.29],['АР Крим',44.95,34.1],['м. Київ',50.47,30.61],['м. Севастополь',44.6,33.53] ];
const $=id=>document.getElementById(id), tg=window.Telegram?.WebApp;
function full(){try{tg?.expand();if(tg?.isVersionAtLeast?.('8.0'))tg.requestFullscreen();else if(!tg?.initData)document.documentElement.requestFullscreen?.()?.catch(()=>{});}catch{}}
try{tg?.ready();tg?.expand();tg?.setHeaderColor('#0b1019');if(tg?.isVersionAtLeast?.('8.0'))tg.requestFullscreen();}catch{}
function safe(){document.documentElement.style.setProperty('--safe-top',`${(tg?.safeAreaInset?.top||0)+(tg?.contentSafeAreaInset?.top||0)}px`)}safe();tg?.onEvent?.('safeAreaChanged',safe);tg?.onEvent?.('contentSafeAreaChanged',safe);
$('fullscreen').onclick=full;
const name=r=>r.startsWith('м.')||r==='АР Крим'?r:r+' область';
for(const [r] of regions){const o=document.createElement('option');o.value=r;o.textContent=name(r);$('region').append(o)}$('region').value='Запорізька';
let states={}, updated=0, failed=false, busy=false, lastError='';
const map=window.L?L.map('map',{minZoom:4,maxZoom:12,preferCanvas:false}).fitBounds([[44.3,22],[52.5,40.3]]):null;
if(map){L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:12,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
 // Підписи населених пунктів окремим шаром ПОВЕРХ заливки тривог (інакше під червоним їх погано видно)
 map.createPane('labels');map.getPane('labels').style.zIndex=428;map.getPane('labels').classList.add('leaflet-labels-pane');
 L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}{r}.png',{pane:'labels',maxZoom:12,subdomains:'abcd',attribution:'© <a href="https://carto.com/attributions">CARTO</a>'}).addTo(map);if(window.ResizeObserver)new ResizeObserver(()=>map.invalidateSize()).observe($('map'));else window.addEventListener('resize',()=>map.invalidateSize());}else $('map').textContent='Карта недоступна';
// color — колір зон і статусів; mapColor — колір цілей/траєкторій; short — підпис на карті
const TYPES = {
 mixed:{label:'Кілька типів загроз',icon:'mixed',theme:'red',color:'#ff4545',anim:'alert',short:'МІКС'},
 general:{label:'Повітряна тривога',icon:'general',theme:'red',color:'#ff4545',anim:'siren',short:'ЦІЛЬ',mapColor:'#f87171'},
 drone:{label:'Ударний БпЛА (Shahed)',icon:'drone',theme:'orange',color:'#ff9638',anim:'drone',short:'ШАХЕД'},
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
const trajectoryLayer=map?new TrajectoryLayer(map,TYPES,{validType,icon:(k,l)=>iconNode(k,l)}):null;
/* Звук для НОВИХ загроз на карті: нова ціль (не зміна курсу) або новий вибух / ППО. */
const seenThreatKeys=new Set();let threatsSeeded=false;
function newThreatSounds(){
 const now=Date.now(),f=mapFilter(),out=new Set();
 for(const e of trackEvents){
  const key='t|'+e.threat_type+'|'+e.place+'|'+e.at_ms;if(seenThreatKeys.has(key))continue;seenThreatKeys.add(key);
  if(threatsSeeded&&e.event==='new'&&now-e.at_ms<5*60000&&threatFilterMatch([e.threat_type],f))out.add(ALERT_SOUND_PATTERNS[e.threat_type]?e.threat_type:'general');
 }
 const boomOn=$('boom-toggle')?.checked!==false&&(f==='all'||f==='impact');
 for(const i of impacts){
  if(!i||!i.id)continue;const key='i|'+i.id;if(seenThreatKeys.has(key))continue;seenThreatKeys.add(key);
  if(threatsSeeded&&boomOn&&now-(i.updated_ms||i.at_ms)<5*60000)out.add(i.kind==='pvo'?'pvo':'impact');
 }
 if(seenThreatKeys.size>5000)seenThreatKeys.clear();
 threatsSeeded=true;    // перше завантаження — без звуку, щоб не «вистрілити» всім, що вже на карті
 return SOUND_PRIORITY.filter(t=>out.has(t));
}
const impactLayer=map&&typeof ImpactLayer==='function'?new ImpactLayer(map,{types:TYPES}):null;
let impacts=[];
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
function renderImpacts(offline=stale()){if(impactLayer)impactLayer.update(ruLayer?impacts.concat(ruLayer.impacts()):impacts,{filter:mapFilter(),offline,validType,targets:allTrajectories()});}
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
function renderTrajectories(offline=stale()){
 const filter=mapFilter();
 const stats=trajectoryLayer?trajectoryLayer.update(allTrajectories(),{filter,offline}):{targets:0,launches:0};
 $('trajectory-count').textContent=offline?'OFFLINE':!backendTracks?'бекенд без парсера каналів':`Цілей: ${stats.targets} · Запусків: ${stats.launches}`;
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
function stale(){return failed||!updated||Date.now()-updated>120000||updated>Date.now()+60000}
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
 if(!trajectoryLayer.focus(id)){renderTrajectories();trajectoryLayer.focus(id);}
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
 $('live-label').textContent=offline?'НЕАКТУАЛЬНО':s==='active'?'LIVE':'СТАТУС';$('mode').textContent=offline?'OFFLINE':'ONLINE';$('mode').dataset.online=String(!offline);
 $('updated').textContent=(updated?'Зв’язок перевірено: '+dateText(updated):'Немає даних')+(analyzerVersion?' · аналізатор '+analyzerVersion:'')+(updated&&!backendTracks?' · ⚠ бекенд застарілий: оновіть бота, щоб бачити цілі з каналів':'');
 $('active').textContent=offline?'—':Object.values(states).filter(a=>a.status==='active').length;
 $('known').textContent=offline?'—':Object.values(states).filter(a=>a.status!=='unknown').length;
 renderPublicAdvisories(offline);
 renderAreaReasons(offline);
 if(boundaryMap)boundaryMap.render({states:offline?states:mapStates(),districts,offline,selected:selected(),selectedDistrict:district,filter:mapFilter(),levelOf});
 renderCities(offline);
 renderTrajectories(offline);
 renderImpacts(offline);
 const d=$('districts'),districtScroll=d.scrollTop;d.replaceChildren();
 if(!offline)Object.entries(districts).filter(([,x])=>x.region===selected()).sort((a,b)=>a[0].localeCompare(b[0],'uk')).forEach(([label,x])=>{const v=view(x),badges=civilReasonBadges(x);d.append(row(label,v.label+(badges.some(b=>b.previous)?' · є раніше зазначені причини':''),v.color,badges.length?badges.map(b=>b.type):kind(x)))});
 if(!offline)Object.entries(cities).filter(([c,x])=>x.region===selected()).sort((a,b)=>a[0].localeCompare(b[0],'uk')).forEach(([c,x])=>{const state=getCityState(c,false),v=view(state),badges=civilReasonBadges(state),item=row(c,v.label+' · місто',v.color,badges.length?badges.map(b=>b.type):kind(state));item.tabIndex=0;item.setAttribute('role','button');const choose=()=>{ownLocation?.manualSelection();selectArea(x.region,CITY_CATALOG[c].district,c);render()};item.onclick=choose;item.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose()}};d.append(item)});
 if(!d.children.length)d.textContent='Немає окремих актуальних оголошень для районів і міст';
 d.scrollTop=districtScroll;
 renderFeed(offline);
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
 if(keyBox){keyBox.replaceChildren();for(const t of ['drone','jet_uav','molniya','banderol','cruise','missile','ballistic','kab','fpv','recon','lancet','tac_avia','mig31','strat_avia']){const v=TYPES[t],chip=document.createElement('span');chip.className='threat-key-item';chip.style.color=v.mapColor||v.color;chip.title=v.label;chip.append(iconNode(t,v.label,'threat-key-glyph'));const tx=document.createElement('span');tx.textContent=v.short;chip.append(tx);keyBox.append(chip);}}
 const heading=$('public-advisory-heading');
 if(heading){heading.replaceChildren();heading.append(iconNode('mixed','Загальні попередження','legend-glyph'));heading.append(document.createTextNode(' Загальні попередження'));}
 const legend=[['legend-alert','missile'],['legend-warning','drone'],['legend-clear','clear'],['legend-unknown','unknown']];
 for(const [id,type] of legend){const el=$(id);if(!el)continue;const text=el.textContent;el.replaceChildren();el.append(iconNode(type,TYPES[type].label,'legend-glyph'));el.append(document.createTextNode(' '+text));}
}

const alertSounds=new AlertSounds({button:$('sound'),note:$('sound-note'),unlockButton:$('sound-unlock'),documentRef:document,
 storage:(()=>{try{return window.localStorage}catch{return null}})(),contextFactory:()=>{const C=window.AudioContext||window.webkitAudioContext;return C?new C():null}});
decorateStaticUi();
alertSounds.unlock();
function cleanTypes(list,fallback,status){if(status!=='active')return [];const arr=Array.isArray(list)&&list.length?list:[fallback];return [...new Set(arr.filter(t=>THREAT_TYPES.includes(t)&&t!=='general'))];}
function clean(a){return {status:['active','ended','unknown'].includes(a?.status)?a.status:'unknown',scope:a?.scope==='district'?'district':null,threat_type:validType(a?.threat_type),threat_types:civilReasonList(a?.threat_types,a?.threat_type),last_reported_threat_types:civilReasonList(a?.last_reported_threat_types,a?.last_reported_threat_type),last_reported_threat_type:CIVIL_REASON_TYPES.concat(['mixed']).includes(a?.last_reported_threat_type)?a.last_reported_threat_type:null,last_reported_threat_at_ms:Number.isFinite(a?.last_reported_threat_at_ms)?a.last_reported_threat_at_ms:NaN,started_at_ms:Number.isFinite(a?.started_at_ms)?a.started_at_ms:NaN,ended_at_ms:Number.isFinite(a?.ended_at_ms)?a.ended_at_ms:NaN}}
const regionNames=new Set(regions.map(([r])=>r));
async function fetchAlerts(){const c=new AbortController(),timeout=setTimeout(()=>c.abort(),15000);try{const response=await fetch(API_URL,{cache:'no-store',signal:c.signal});if(!response.ok)throw Error('HTTP '+response.status);return await response.json()}finally{clearTimeout(timeout)}}
async function refresh(){
 if(busy)return;busy=true;$('refresh').disabled=true;$('refresh').setAttribute('aria-busy','true');
 try{applyData(await fetchAlerts());}
 catch(e){failData(e)}finally{busy=false;$('refresh').disabled=false;$('refresh').setAttribute('aria-busy','false');render()}
}
function failData(e){alertSounds.clearPending();failed=true;lastError=e.name==='AbortError'?'Час очікування API вичерпано':e instanceof TypeError?'Мережева помилка або CORS':String(e.message||e);console.error('[AIR MONITOR]',e)}
/** Застосувати знімок API (з опитування або з живого потоку). */
function applyData(data){
  if(!data||typeof data!=='object')throw Error('Некоректний JSON API');
  if(data._healthy===false)throw Error('HTTP 503');
  if(!Number.isFinite(data.updated_at_ms)||!data.regions||typeof data.regions!=='object'||Array.isArray(data.regions))throw Error('Некоректний JSON API');
  if(!data.updated_at_ms||Date.now()-data.updated_at_ms>120000||data.updated_at_ms>Date.now()+60000)throw Error('Дані API застаріли або час пристрою відрізняється');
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
  ruLayer?.update(data.ru,{version:analyzerVersion});proximity?.update(trajectories,impacts);ruButton();bridgeLayer?.update(data.bridges);
  states=next;districts=nextDistricts;cities=nextCities;events=nextEvents;updated=data.updated_at_ms;failed=false;lastError='';
  const currentArea=selectedState(false);
  const sounds=warningSoundChanges(previousArea,currentArea,previousPublic,publicAdvisories);
  const fresh=newThreatSounds();
  sounds.push(...fresh.filter(t=>!sounds.includes(t)));
  const allowed=[...soundTypes(currentArea),...publicAdvisories,...fresh];
  if(currentArea.status==='ended')allowed.push('clear');
  alertSounds.notify(sounds,allowed);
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
if(map&&boundaryMap){ownLocation=new OwnLocation(map,boundaryMap,tg,{parents:BOUNDARY_PARENTS,label:name,onSelect:(r,d)=>{selectArea(r,d);render();}});ownLocation.start();}else{$('locate').disabled=true;$('location-status').textContent='Карта недоступна';}
$('region').onchange=()=>{ownLocation?.manualSelection();selectArea(selected());render();};$('district-select').onchange=()=>{alertSounds.clearPending();ownLocation?.manualSelection();cityOptions();render();};$('city-select').onchange=()=>{alertSounds.clearPending();ownLocation?.manualSelection();render();};$('filter').onchange=()=>{rememberSelect('filter','am-feed-filter');renderFeed(stale());};
(()=>{const box=$('boom-toggle');if(!box)return;try{box.checked=storage?.getItem('am-boom')!=='0'}catch{}
 impactLayer?.setVisible(box.checked);
 box.onchange=()=>{try{storage?.setItem('am-boom',box.checked?'1':'0')}catch{}impactLayer?.setVisible(box.checked);renderImpacts();};})();
(()=>{const box=$('impact-toggle');if(!box)return;try{box.checked=storage?.getItem('am-impact')!=='0'}catch{}
 trajectoryLayer?.setZonesVisible(box.checked);
 box.onchange=()=>{try{storage?.setItem('am-impact',box.checked?'1':'0')}catch{}trajectoryLayer?.setZonesVisible(box.checked);renderTrajectories();};})();
restoreSelect('filter','am-feed-filter');restoreSelect('trajectory-filter','am-map-filter');
$('trajectory-filter').onchange=()=>{rememberSelect('trajectory-filter','am-map-filter');render();};
$('trajectory-reset').onclick=()=>{$('trajectory-filter').value='all';rememberSelect('trajectory-filter','am-map-filter');render();};
$('refresh').onclick=refresh;refresh();setInterval(timer,1000);startPolling();startLive();liveBadge();setInterval(render,30000);setInterval(()=>proximity?.check(),30000);
