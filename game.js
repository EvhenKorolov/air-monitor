'use strict';
/*
 * Game Mode — аркада «Оборона області» в стилі Air Monitor.
 * Лише симуляція: вигадані хвилі цілей над вибраною областю, ігрові характеристики зброї,
 * умовні пускові за краєм карти. Реальні дані моніторингу в грі не використовуються —
 * на час гри шари з реальними цілями ховаються.
 *
 * Керування: обери засіб унизу → торкнись цілі (кулемет, ЗРК), точки (зенітка), місця патрулювання
 * (гелікоптер, винищувач) або умовної пускової (РСЗО, балістичний удар).
 */
(function(){
const KM_LAT=111.2;
const rnd=(a,b)=>a+Math.random()*(b-a);
const pick=a=>a[Math.floor(Math.random()*a.length)];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

/* Цілі: швидкість — ігрові км/с, hp — «міцність», dmg — шкода об'єкту, low — низьковисотна */
const THREATS={
 drone:{label:'Ударний БпЛА',color:'#ff9638',speed:7,hp:1,reward:10,score:100,dmg:12,low:true,r:13},
 jet_uav:{label:'Реактивний БпЛА',color:'#ff5a36',speed:15,hp:2,reward:22,score:220,dmg:18,low:true,r:13},
 kab:{label:'КАБ',color:'#ffd43b',speed:12,hp:2,reward:16,score:160,dmg:20,low:false,r:12},
 cruise:{label:'Крилата ракета',color:'#ff4f7b',speed:20,hp:3,reward:32,score:320,dmg:26,low:true,r:13},
 ballistic:{label:'Балістична ракета',color:'#c084fc',speed:48,hp:4,reward:60,score:600,dmg:40,low:false,r:14},
};

/* Засоби (ігрові числа): range — км від найближчого об'єкта; vs — по яких цілях працює */
const WEAPONS=[
 {id:'gun',name:'Кулемет',icon:'🔫',kind:'hitscan',range:36,dmg:1,cost:0,unlock:0,ammo:240,per:3,pack:[120,25],vs:['drone','jet_uav','kab','cruise'],chance:.75,cd:.12,hint:'Торкнись цілі поруч з об\'єктом'},
 {id:'flak',name:'Зенітна гармата',icon:'💥',kind:'shell',range:55,dmg:2,cost:0,unlock:160,ammo:30,per:1,pack:[20,40],vs:['drone','jet_uav','kab','cruise'],blast:7,cd:.45,hint:'Торкнись точки — снаряд вибухне там'},
 {id:'sam',name:'ЗРК ближньої дії',icon:'🚀',kind:'missile',range:90,dmg:3,cost:0,unlock:420,ammo:10,per:1,pack:[6,90],vs:['drone','jet_uav','kab','cruise'],speed:38,cd:.6,hint:'Торкнись цілі — ракета наведеться'},
 {id:'lr',name:'ЗРК дальньої дії',icon:'🛰',kind:'missile',range:190,dmg:6,cost:0,unlock:950,ammo:6,per:1,pack:[4,180],vs:['jet_uav','kab','cruise','ballistic'],speed:70,cd:.9,hint:'Єдиний засіб проти балістики'},
 {id:'heli',name:'Гелікоптер',icon:'🚁',kind:'unit',range:16,dmg:1,cost:0,unlock:650,ammo:2,per:1,pack:[1,150],vs:['drone','jet_uav','cruise'],speed:9,life:32,fire:.35,hint:'Торкнись місця патрулювання'},
 {id:'jet',name:'Винищувач',icon:'✈',kind:'unit',range:26,dmg:2,cost:0,unlock:1300,ammo:2,per:1,pack:[1,260],vs:['drone','jet_uav','cruise','kab'],speed:30,life:26,fire:.5,hint:'Торкнись району — він сам знайде цілі'},
 {id:'mlrs',name:'РСЗО',icon:'🎆',kind:'strike',range:9999,cost:0,unlock:750,ammo:2,per:1,pack:[2,160],speed:55,hint:'Торкнись умовної пускової за краєм карти'},
 {id:'brm',name:'Балістичний удар',icon:'☄',kind:'strike',range:9999,cost:0,unlock:1600,ammo:1,per:1,pack:[1,260],speed:110,big:true,hint:'Знищує пускову разом із сусідньою'},
];

function svgImage(key,color){
 const svg=(typeof ICON_SVGS!=='undefined'&&ICON_SVGS[key])||'';
 const img=new Image();
 if(svg)img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg.replace(/currentColor/g,color).replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" '));
 return img;
}

function ringsOf(layers){
 const out=[];
 const walk=x=>{if(!x)return;if(Array.isArray(x)&&x.length&&x[0]&&typeof x[0].lat==='number'){out.push(x.map(p=>[p.lat,p.lng]));return;}if(Array.isArray(x))x.forEach(walk);};
 for(const l of layers||[])walk(l.getLatLngs?.());
 return out;
}
function inRing(lat,lng,ring){let c=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [ay,ax]=ring[i],[by,bx]=ring[j];if((ay>lat)!==(by>lat)&&lng<(bx-ax)*(lat-ay)/(by-ay)+ax)c=!c;}return c;}
const inside=(lat,lng,rings)=>rings.some(r=>inRing(lat,lng,r));

class AirDefenseGame{
 constructor(opts){
  this.o=opts;this.map=opts.map;this.open_=false;this.imgs={};
  for(const [k,t] of Object.entries(THREATS))this.imgs[k]=svgImage(k,t.color);
  try{this.best=+localStorage.getItem('am-game-best')||0;}catch{this.best=0;}
 }
 get isOpen(){return this.open_;}

 /* ── підготовка поля ── */
 area(){
  const key=this.o.selected?.()||'';
  const b=this.o.boundaries?.();
  let rings=[],name='Україна';
  if(key&&b?.oblasts?.get(key)){rings=ringsOf(b.oblasts.get(key));name=this.o.label?.(key)||key;}
  if(!rings.length&&b?.oblasts){for(const [k,ls] of b.oblasts)if(k!=='АР Крим'&&k!=='м. Севастополь')rings.push(...ringsOf(ls));}
  if(!rings.length)rings=[[[52.3,22.2],[52.3,40.2],[45.2,40.2],[45.2,22.2]]];
  let s=90,n=-90,w=180,e=-180;for(const r of rings)for(const [la,lo] of r){s=Math.min(s,la);n=Math.max(n,la);w=Math.min(w,lo);e=Math.max(e,lo);}
  return {key,name,rings,s,n,w,e,lat0:(s+n)/2};
 }
 kmPerLon(){return KM_LAT*Math.cos(this.A.lat0*Math.PI/180);}
 distKm(a,b){const dy=(a.lat-b.lat)*KM_LAT,dx=(a.lon-b.lon)*this.kmPerLon();return Math.hypot(dx,dy);}
 randInside(){const A=this.A;for(let i=0;i<400;i++){const lat=rnd(A.s,A.n),lon=rnd(A.w,A.e);if(inside(lat,lon,A.rings))return {lat,lon};}return {lat:A.lat0,lon:(A.w+A.e)/2};}
 makeObjects(){
  const A=this.A,list=[];
  const cat=typeof CITY_CATALOG!=='undefined'?CITY_CATALOG:{};
  const cities=Object.entries(cat).filter(([,m])=>m.lat&&(A.key?m.region===A.key:true)&&inside(m.lat,m.lng,A.rings));
  cities.sort(()=>Math.random()-.5);
  for(const [c,m] of cities.slice(0,A.key?4:6))list.push({name:c.replace(/^м\. /,''),lat:m.lat,lon:m.lng,hp:100});
  while(list.length<3){const p=this.randInside();list.push({name:'Об\'єкт '+(list.length+1),lat:p.lat,lon:p.lon,hp:100});}
  return list;
 }
 makeLaunchers(){
  /* умовні пускові — у видимій частині карти поза областю, ближче до сходу; не реальні місця */
  const A=this.A,V=this.vb||{s:A.s,n:A.n,w:A.w,e:A.e+(A.e-A.w)*.4},out=[];
  const dLat=V.n-V.s,dLon=V.e-V.w;
  for(let i=0;i<3;i++){
   const band=[V.s+dLat*(.12+.27*i),V.s+dLat*(.3+.27*i)];let best=null;
   for(let k=0;k<300;k++){const lat=rnd(band[0],band[1]),lon=rnd(V.w+dLon*.55,V.e-dLon*.07);
    if(inside(lat,lon,A.rings))continue;const sc=lon;if(!best||sc>best.lon)best={lat,lon};}
   if(!best)best={lat:(band[0]+band[1])/2,lon:V.e-dLon*.08};
   out.push({lat:best.lat,lon:best.lon,alive:true,cool:rnd(4,9),id:i});
  }
  return out;
 }

 /* ── відкриття / закриття ── */
 open(){
  if(this.open_||!this.map)return;this.open_=true;
  this.A=this.area();
  document.body.classList.add('game-on');
  const m=this.map;this.saved={center:m.getCenter(),zoom:m.getZoom()};
  for(const h of ['dragging','touchZoom','doubleClickZoom','scrollWheelZoom','boxZoom','keyboard'])m[h]?.disable();
  const A=this.A,wide=innerWidth>innerHeight,padLon=(A.e-A.w)*(wide?.42:.14);
  m.invalidateSize({animate:false});
  m.fitBounds([[A.s,A.w],[A.n,A.e+padLon]],{paddingTopLeft:[20,wide?80:120],paddingBottomRight:[20,wide?110:120],animate:false});
  const vb=m.getBounds();this.vb={s:vb.getSouth(),n:vb.getNorth(),w:vb.getWest(),e:vb.getEast()};
  this.buildUI();
  this.reset();
  this.showIntro();
  this.last=performance.now();this.raf=requestAnimationFrame(t=>this.loop(t));
  this.onResize=()=>this.resize();window.addEventListener('resize',this.onResize);this.resize();
 }
 close(){
  if(!this.open_)return;this.open_=false;cancelAnimationFrame(this.raf);
  window.removeEventListener('resize',this.onResize);
  this.root?.remove();this.root=null;
  document.body.classList.remove('game-on');
  const m=this.map;for(const h of ['dragging','touchZoom','doubleClickZoom','scrollWheelZoom','boxZoom','keyboard'])m[h]?.enable();
  if(this.saved)m.setView(this.saved.center,this.saved.zoom,{animate:false});
  this.o.onClose?.();
 }

 reset(){
  this.level=1;this.wave=0;this.score=0;this.money=150;this.kills=0;
  this.objects=this.makeObjects();this.launchers=this.makeLaunchers();
  this.inv={};for(const w of WEAPONS)this.inv[w.id]={unlocked:w.unlock===0,ammo:w.unlock===0?w.ammo:0};
  this.weapon='gun';this.threats=[];this.shots=[];this.units=[];this.fx=[];this.spawnQueue=[];
  this.paused=true;this.levelKills=0;this.levelTotal=0;this.cool={};
  this.updateHUD();this.updateBar();
 }

 /* ── хвилі ── */
 levelTypes(){const L=this.level;const t=['drone'];if(L>=2)t.push('jet_uav','kab');if(L>=3)t.push('cruise');return t;}
 startWave(){
  this.wave++;
  const L=this.level,n=3+L*2+this.wave*2,types=this.levelTypes();
  const q=[];for(let i=0;i<n;i++)q.push({at:i*rnd(.7,1.6)/Math.min(2.2,1+L*.15),type:pick(types)});
  this.spawnQueue=q;this.waveClock=0;this.levelTotal+=n;
  this.ballisticOn=L>=4;
  for(const l of this.launchers){l.cool=rnd(5,11)/Math.min(2,1+(L-4)*.2);}
  this.paused=false;this.toast(`🌊 Рівень ${L} · хвиля ${this.wave}/5`);
  this.updateHUD();
 }
 spawn(type,from){
  const T=THREATS[type],A=this.A,L=this.level;
  const target=pick(this.objects.filter(o=>o.hp>0))||this.objects[0];
  let s=from;
  if(!s){const V=this.vb||{s:A.s,n:A.n,w:A.w,e:A.e},side=Math.random(),dLat=V.n-V.s,dLon=V.e-V.w;
   /* цілі з'являються біля країв видимої карти: схід, північ або південь */
   s=side<.55?{lat:rnd(V.s+dLat*.1,V.n-dLat*.1),lon:V.e-dLon*rnd(.01,.05)}:side<.8?{lat:V.n-dLat*rnd(.01,.05),lon:rnd(V.w+dLon*.35,V.e)}:{lat:V.s+dLat*rnd(.01,.05),lon:rnd(V.w+dLon*.35,V.e)};}
  const hpMul=1+Math.floor((L-1)/2)*.5;
  this.threats.push({type,lat:s.lat,lon:s.lon,sx:s.lat,sy:s.lon,tlat:target.lat+rnd(-.03,.03),tlon:target.lon+rnd(-.05,.05),
   speed:T.speed*(1+.1*(L-1))*rnd(.85,1.15),hp:Math.ceil(T.hp*hpMul),maxhp:Math.ceil(T.hp*hpMul),trail:[],wob:rnd(0,6.28),id:Math.random()});
 }

 /* ── цикл ── */
 loop(t){
  if(!this.open_)return;
  const dt=Math.min(.05,(t-this.last)/1000);this.last=t;
  if(!this.paused)this.step(dt);
  this.draw();
  this.raf=requestAnimationFrame(x=>this.loop(x));
 }
 step(dt){
  this.waveClock+=dt;
  while(this.spawnQueue.length&&this.spawnQueue[0].at<=this.waveClock)this.spawn(this.spawnQueue.shift().type);
  if(this.ballisticOn)for(const l of this.launchers){if(!l.alive)continue;l.cool-=dt;if(l.cool<=0&&this.spawnQueue.length+this.threats.length>0){l.cool=rnd(7,13);this.spawn('ballistic',{lat:l.lat,lon:l.lon});this.fx.push({k:'launch',lat:l.lat,lon:l.lon,t:0,life:.8});this.toast('⚠ Пуск балістики! Удар у відповідь — РСЗО або балістичний удар');}}
  for(const k in this.cool)this.cool[k]=Math.max(0,this.cool[k]-dt);
  const kpl=this.kmPerLon();
  /* цілі */
  for(const th of this.threats){
   const dy=(th.tlat-th.lat)*KM_LAT,dx=(th.tlon-th.lon)*kpl,d=Math.hypot(dx,dy);
   const step=th.speed*dt;th.wob+=dt*2;
   th.ang=Math.atan2(dx,dy);
   if(d<=step){th.hit=true;continue;}
   const wob=th.type==='drone'||th.type==='cruise'?Math.sin(th.wob)*.25:0;
   const ux=dx/d,uy=dy/d,px=-uy*wob,py=ux*wob;
   th.lat+=(uy+py)*step/KM_LAT;th.lon+=(ux+px)*step/kpl;
   th.trail.push([th.lat,th.lon]);if(th.trail.length>26)th.trail.shift();
  }
  for(const th of this.threats.filter(x=>x.hit)){
   const o=this.objects.reduce((a,b)=>this.distKm(th,a)<this.distKm(th,b)?a:b);
   o.hp=Math.max(0,o.hp-THREATS[th.type].dmg);
   this.fx.push({k:'boom',lat:th.tlat,lon:th.tlon,t:0,life:1.1,big:true});this.shake=.35;
  }
  this.threats=this.threats.filter(x=>!x.hit&&!x.dead);
  /* снаряди */
  for(const s of this.shots){
   if(s.kind==='missile'&&s.target&&!s.target.dead&&this.threats.includes(s.target)){s.tlat=s.target.lat;s.tlon=s.target.lon;}
   const dy=(s.tlat-s.lat)*KM_LAT,dx=(s.tlon-s.lon)*kpl,d=Math.hypot(dx,dy),st=s.speed*dt;
   s.trail.push([s.lat,s.lon]);if(s.trail.length>18)s.trail.shift();
   if(d<=st||d<1){s.done=true;this.impact(s);continue;}
   s.lat+=dy/d*st/KM_LAT;s.lon+=dx/d*st/kpl;s.ang=Math.atan2(dx,dy);
  }
  this.shots=this.shots.filter(s=>!s.done);
  /* авіація */
  for(const u of this.units){
   u.life-=dt;u.cd=Math.max(0,u.cd-dt);const W=WEAPONS.find(w=>w.id===u.w);
   const prey=this.threats.filter(t=>W.vs.includes(t.type)).sort((a,b)=>this.distKm(u,a)-this.distKm(u,b))[0];
   const goal=prey&&this.distKm(u,prey)<W.range*3?prey:{lat:u.plat+Math.sin(u.life)*.08,lon:u.plon+Math.cos(u.life)*.12};
   const dy=(goal.lat-u.lat)*KM_LAT,dx=(goal.lon-u.lon)*kpl,d=Math.hypot(dx,dy)||1,st=Math.min(d,W.speed*dt);
   u.lat+=dy/d*st/KM_LAT;u.lon+=dx/d*st/kpl;u.ang=Math.atan2(dx,dy);
   if(prey&&u.cd<=0&&this.distKm(u,prey)<=W.range){u.cd=W.fire;this.fx.push({k:'tracer',a:{lat:u.lat,lon:u.lon},b:{lat:prey.lat,lon:prey.lon},t:0,life:.18,c:'#7dd3fc'});if(Math.random()<.8)this.damage(prey,W.dmg);}
  }
  this.units=this.units.filter(u=>u.life>0);
  for(const f of this.fx)f.t+=dt;this.fx=this.fx.filter(f=>f.t<f.life);
  if(this.shake)this.shake=Math.max(0,this.shake-dt);
  /* кінець хвилі / гри */
  if(!this.objects.some(o=>o.hp>0))return this.gameOver();
  if(!this.spawnQueue.length&&!this.threats.length&&!this.shots.some(s=>s.kind!=='strike'))this.waveDone();
  this.updateHUD();
 }
 damage(th,n){
  if(th.dead)return;th.hp-=n;
  this.fx.push({k:'spark',lat:th.lat,lon:th.lon,t:0,life:.25});
  if(th.hp<=0){
   th.dead=true;const T=THREATS[th.type];
   this.kills++;this.levelKills++;this.score+=T.score*this.level;this.money+=T.reward;
   this.fx.push({k:'pvo',lat:th.lat,lon:th.lon,t:0,life:.9});
   this.fx.push({k:'float',lat:th.lat,lon:th.lon,t:0,life:1.1,txt:`+${T.reward}₴`});
   this.threats=this.threats.filter(x=>x!==th);
  }
 }
 impact(s){
  const W=WEAPONS.find(w=>w.id===s.w);
  if(s.kind==='strike'){
   const hit=this.launchers.filter(l=>l.alive&&(Math.hypot((l.lat-s.tlat)*KM_LAT,(l.lon-s.tlon)*this.kmPerLon())<(W.big?120:25)));
   this.fx.push({k:'boom',lat:s.tlat,lon:s.tlon,t:0,life:1.3,big:true});
   for(const l of hit){l.alive=false;this.score+=800*this.level;this.money+=120;this.fx.push({k:'float',lat:l.lat,lon:l.lon,t:0,life:1.4,txt:'Пускову знищено +120₴'});}
   if(!hit.length)this.toast('Промах — пускова поза зоною удару');
   return;
  }
  if(s.kind==='shell'){
   this.fx.push({k:'flak',lat:s.tlat,lon:s.tlon,t:0,life:.6});
   for(const th of [...this.threats])if(W.vs.includes(th.type)&&this.distKm(th,{lat:s.tlat,lon:s.tlon})<=W.blast)this.damage(th,W.dmg);
   return;
  }
  if(s.target&&!s.target.dead&&this.threats.includes(s.target)){
   this.fx.push({k:'flak',lat:s.tlat,lon:s.tlon,t:0,life:.5});
   if(Math.random()<.9)this.damage(s.target,W.dmg);
  }
 }
 waveDone(){
  if(this.paused)return;this.paused=true;
  if(this.wave>=5)return this.levelDone();
  this.money+=25+this.level*10;
  this.panel(`<h3>Хвилю ${this.wave}/5 відбито</h3><p>Збито за рівень: <b>${this.levelKills}</b> із ${this.levelTotal} · бонус +${25+this.level*10}₴</p>`,
   [['🛒 Магазин',()=>this.shop(()=>this.startWave())],['▶ Наступна хвиля',()=>this.startWave()]]);
 }
 levelDone(){
  const need=Math.ceil(this.levelTotal*.6),ok=this.levelKills>=need;
  if(ok){
   const bonus=100*this.level;this.money+=bonus;
   this.panel(`<h3>🏅 Рівень ${this.level} пройдено!</h3><p>Збито ${this.levelKills} із ${this.levelTotal} (потрібно ${need}) · бонус +${bonus}₴</p><p class="g-note">Далі — більше цілей, вони швидші й міцніші${this.level+1===4?'. З\'являться пуски балістики!':''}.</p>`,
    [['🛒 Магазин',()=>this.shop(()=>this.nextLevel())],['▶ Рівень '+(this.level+1),()=>this.nextLevel()]]);
  }else{
   this.panel(`<h3>Рівень не зараховано</h3><p>Збито ${this.levelKills} із ${this.levelTotal}, а потрібно щонайменше ${need}. Спробуй ще раз — гроші й зброя лишаються.</p>`,
    [['🛒 Магазин',()=>this.shop(()=>this.retryLevel())],['↻ Повторити рівень',()=>this.retryLevel()]]);
  }
 }
 nextLevel(){this.level++;this.wave=0;this.levelKills=0;this.levelTotal=0;for(const l of this.launchers){l.alive=true;}
  /* між рівнями місто відбудовують: зруйновані — 40, решта +25 */
  for(const o of this.objects)o.hp=o.hp>0?Math.min(100,o.hp+25):40;this.toast('🛠 Об\'єкти частково відновлено');this.startWave();}
 retryLevel(){this.wave=0;this.levelKills=0;this.levelTotal=0;for(const o of this.objects)o.hp=Math.max(o.hp,60);for(const l of this.launchers)l.alive=true;this.startWave();}
 gameOver(){
  this.paused=true;
  if(this.score>this.best){this.best=this.score;try{localStorage.setItem('am-game-best',String(this.score));}catch{}}
  this.panel(`<h3>Оборону прорвано</h3><p>Рівень ${this.level}, хвиля ${this.wave}/5 · збито ${this.kills} · очки <b>${this.score.toLocaleString('uk')}</b></p><p class="g-note">Рекорд: ${this.best.toLocaleString('uk')}</p>`,
   [['↻ Почати знову',()=>{this.reset();this.startWave();}],['✕ Вийти',()=>this.close()]]);
 }

 /* ── постріли ── */
 nearestObject(p){return this.objects.filter(o=>o.hp>0).sort((a,b)=>this.distKm(p,a)-this.distKm(p,b))[0];}
 pickThreat(x,y,W){
  let best=null,bd=46;
  for(const th of this.threats){if(W&&!W.vs.includes(th.type))continue;const p=this.pt(th.lat,th.lon),d=Math.hypot(p.x-x,p.y-y);if(d<bd){bd=d;best=th;}}
  return best;
 }
 tap(x,y){
  if(this.paused)return;
  const W=WEAPONS.find(w=>w.id===this.weapon),inv=this.inv[W.id];
  if(!inv.unlocked)return this.toast('Засіб ще не відкрито — загляни в магазин');
  if(inv.ammo<W.per)return this.toast(`${W.icon} ${W.name}: немає боєприпасів`);
  if(this.cool[W.id]>0)return;
  const ll=this.map.containerPointToLatLng([x-this.mapOff.x,y-this.mapOff.y]),p={lat:ll.lat,lon:ll.lng};
  if(W.kind==='strike'){
   const l=this.launchers.filter(q=>q.alive).sort((a,b)=>this.distKm(p,a)-this.distKm(p,b))[0];
   if(!l)return this.toast('Активних пускових немає');
   const from=this.objects[0];this.use(W);
   this.shots.push({kind:'strike',w:W.id,lat:from.lat,lon:from.lon,tlat:p.lat,tlon:p.lon,speed:W.speed,trail:[]});
   this.toast(`${W.icon} ${W.name}: пуск!`);return;
  }
  if(W.kind==='unit'){
   if(!inside(p.lat,p.lon,this.A.rings))return this.toast('Патрулювати можна лише над своєю областю');
   const from=this.nearestObject(p)||this.objects[0];this.use(W);
   this.units.push({w:W.id,lat:from.lat,lon:from.lon,plat:p.lat,plon:p.lon,life:W.life,cd:0,ang:0});
   this.toast(`${W.icon} ${W.name} вилетів на патрулювання`);return;
  }
  const th=W.kind==='shell'?null:this.pickThreat(x,y,W);
  if(W.kind!=='shell'&&!th){const any=this.pickThreat(x,y,null);return this.toast(any?`${W.name} не дістає ${THREATS[any.type].label.toLowerCase()}`:W.hint);}
  const aim=th||p,o=this.nearestObject(aim);
  if(!o||this.distKm(o,aim)>W.range)return this.toast(`Поза дальністю (${W.range} км від об'єкта)`);
  this.use(W);
  if(W.kind==='hitscan'){
   this.fx.push({k:'tracer',a:o,b:{lat:th.lat,lon:th.lon},t:0,life:.16,c:'#fde68a'});
   const chance=W.chance-Math.max(0,(THREATS[th.type].speed-8)/60);
   if(Math.random()<chance)this.damage(th,W.dmg);else this.fx.push({k:'miss',lat:th.lat,lon:th.lon,t:0,life:.3});
  }else if(W.kind==='shell'){
   this.shots.push({kind:'shell',w:W.id,lat:o.lat,lon:o.lon,tlat:p.lat,tlon:p.lon,speed:60,trail:[]});
  }else{
   this.shots.push({kind:'missile',w:W.id,lat:o.lat,lon:o.lon,tlat:th.lat,tlon:th.lon,target:th,speed:W.speed,trail:[]});
  }
 }
 use(W){this.inv[W.id].ammo-=W.per;this.cool[W.id]=W.cd||0;this.updateBar();}

 /* ── малювання ── */
 pt(lat,lon){const p=this.map.latLngToContainerPoint([lat,lon]);return {x:p.x+this.mapOff.x,y:p.y+this.mapOff.y};}
 resize(){
  const c=this.cv,dpr=Math.min(2,window.devicePixelRatio||1);
  c.width=innerWidth*dpr;c.height=innerHeight*dpr;c.style.width=innerWidth+'px';c.style.height=innerHeight+'px';
  this.ctx.setTransform(dpr,0,0,dpr,0,0);
  const r=this.map.getContainer().getBoundingClientRect();this.mapOff={x:r.left,y:r.top};
 }
 draw(){
  const g=this.ctx,W=innerWidth,H=innerHeight;g.clearRect(0,0,W,H);
  const r=this.map.getContainer().getBoundingClientRect();this.mapOff={x:r.left,y:r.top};
  g.save();
  if(this.shake){g.translate(rnd(-4,4)*this.shake*3,rnd(-4,4)*this.shake*3);}
  g.fillStyle='rgba(6,10,18,.46)';g.fillRect(-20,-20,W+40,H+40);
  /* область */
  g.beginPath();for(const ring of this.A.rings){ring.forEach(([la,lo],i)=>{const p=this.pt(la,lo);i?g.lineTo(p.x,p.y):g.moveTo(p.x,p.y);});g.closePath();}
  g.fillStyle='rgba(53,216,120,.07)';g.fill('evenodd');g.lineWidth=2;g.strokeStyle='rgba(125,211,252,.85)';g.shadowColor='#38bdf8';g.shadowBlur=12;g.stroke();g.shadowBlur=0;
  /* пускові */
  for(const l of this.launchers){const p=this.pt(l.lat,l.lon);g.globalAlpha=l.alive?1:.35;
   g.strokeStyle=l.alive?'#c084fc':'#64748b';g.lineWidth=2;g.beginPath();g.arc(p.x,p.y,11,0,7);g.stroke();
   g.beginPath();g.moveTo(p.x-6,p.y+5);g.lineTo(p.x,p.y-7);g.lineTo(p.x+6,p.y+5);g.stroke();
   g.font='600 10px system-ui';g.fillStyle=l.alive?'#e9d5ff':'#94a3b8';g.textAlign='center';g.fillText(l.alive?'пускова':'знищено',p.x,p.y+24);g.globalAlpha=1;}
  /* об'єкти */
  for(const o of this.objects){const p=this.pt(o.lat,o.lon),alive=o.hp>0,c=o.hp>60?'#35d878':o.hp>30?'#ffc928':'#ff3b3b';
   const W0=WEAPONS.find(w=>w.id===this.weapon);
   if(alive&&W0&&W0.range<999){const rr=Math.abs(this.pt(o.lat+W0.range/KM_LAT,o.lon).y-p.y);g.setLineDash([4,6]);g.strokeStyle='rgba(125,211,252,.25)';g.lineWidth=1;g.beginPath();g.arc(p.x,p.y,rr,0,7);g.stroke();g.setLineDash([]);}
   g.fillStyle=alive?c:'#475569';g.shadowColor=c;g.shadowBlur=alive?14:0;g.beginPath();g.arc(p.x,p.y,6,0,7);g.fill();g.shadowBlur=0;
   g.font='700 11px system-ui';g.textAlign='center';g.fillStyle='#e2e8f0';g.fillText(o.name,p.x,p.y-12);
   g.fillStyle='rgba(15,23,42,.8)';g.fillRect(p.x-18,p.y+10,36,4);g.fillStyle=c;g.fillRect(p.x-18,p.y+10,36*o.hp/100,4);}
  /* цілі */
  for(const th of this.threats){const T=THREATS[th.type],p=this.pt(th.lat,th.lon);
   g.strokeStyle=T.color;g.globalAlpha=.55;g.lineWidth=2;g.setLineDash([5,5]);g.beginPath();th.trail.forEach(([la,lo],i)=>{const q=this.pt(la,lo);i?g.lineTo(q.x,q.y):g.moveTo(q.x,q.y);});g.stroke();g.setLineDash([]);g.globalAlpha=1;
   const tp=this.pt(th.tlat,th.tlon);g.globalAlpha=.18;g.beginPath();g.moveTo(p.x,p.y);g.lineTo(tp.x,tp.y);g.stroke();g.globalAlpha=1;
   const pulse=1+Math.sin(performance.now()/180+th.wob)*.08;
   g.fillStyle='rgba(12,16,24,.82)';g.strokeStyle=T.color;g.lineWidth=2;g.shadowColor=T.color;g.shadowBlur=14;g.beginPath();g.arc(p.x,p.y,T.r*pulse,0,7);g.fill();g.stroke();g.shadowBlur=0;
   const img=this.imgs[th.type];if(img.complete&&img.naturalWidth){g.save();g.translate(p.x,p.y);g.rotate(th.ang||0);g.drawImage(img,-T.r*.8,-T.r*.8,T.r*1.6,T.r*1.6);g.restore();}
   if(th.maxhp>1){g.fillStyle='rgba(15,23,42,.85)';g.fillRect(p.x-12,p.y+T.r+3,24,3);g.fillStyle=T.color;g.fillRect(p.x-12,p.y+T.r+3,24*th.hp/th.maxhp,3);}}
  /* снаряди */
  for(const s of this.shots){const p=this.pt(s.lat,s.lon),c=s.kind==='strike'?'#a78bfa':s.kind==='shell'?'#fde68a':'#7dd3fc';
   g.strokeStyle=c;g.lineWidth=s.kind==='strike'?3:2;g.globalAlpha=.7;g.beginPath();s.trail.forEach(([la,lo],i)=>{const q=this.pt(la,lo);i?g.lineTo(q.x,q.y):g.moveTo(q.x,q.y);});g.stroke();g.globalAlpha=1;
   g.fillStyle='#fff';g.shadowColor=c;g.shadowBlur=12;g.beginPath();g.arc(p.x,p.y,s.kind==='strike'?4:3,0,7);g.fill();g.shadowBlur=0;}
  /* авіація */
  for(const u of this.units){const p=this.pt(u.lat,u.lon),Wu=WEAPONS.find(w=>w.id===u.w);g.save();g.translate(p.x,p.y);
   g.fillStyle='rgba(12,16,24,.85)';g.strokeStyle='#38bdf8';g.lineWidth=2;g.shadowColor='#38bdf8';g.shadowBlur=12;g.beginPath();g.arc(0,0,13,0,7);g.fill();g.stroke();g.shadowBlur=0;
   g.font='15px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillText(Wu.icon,0,1);g.restore();
   g.fillStyle='#7dd3fc';g.fillRect(p.x-12,p.y+16,24*u.life/Wu.life,3);}
  /* ефекти (як на сайті: вибух — помаранчевий спалах, ППО — зелений) */
  for(const f of this.fx){const k=f.t/f.life;
   if(f.k==='tracer'){const a=this.pt(f.a.lat,f.a.lon),b=this.pt(f.b.lat,f.b.lon);g.strokeStyle=f.c;g.globalAlpha=1-k;g.lineWidth=2;g.beginPath();g.moveTo(a.x,a.y);g.lineTo(b.x,b.y);g.stroke();g.globalAlpha=1;continue;}
   const p=this.pt(f.lat,f.lon);
   if(f.k==='boom'||f.k==='flak'||f.k==='launch'){const R=(f.big?46:22)*(.4+k),col=f.k==='launch'?'192,132,252':'255,150,56';
    const gr=g.createRadialGradient(p.x,p.y,0,p.x,p.y,R);gr.addColorStop(0,`rgba(255,245,200,${.95*(1-k)})`);gr.addColorStop(.35,`rgba(${col},${.8*(1-k)})`);gr.addColorStop(1,`rgba(${col},0)`);
    g.fillStyle=gr;g.beginPath();g.arc(p.x,p.y,R,0,7);g.fill();
    g.strokeStyle=`rgba(${col},${.7*(1-k)})`;g.lineWidth=2;g.beginPath();g.arc(p.x,p.y,R*1.25,0,7);g.stroke();}
   else if(f.k==='pvo'){g.strokeStyle=`rgba(53,216,120,${1-k})`;g.lineWidth=3;g.shadowColor='#35d878';g.shadowBlur=14;g.beginPath();g.arc(p.x,p.y,8+30*k,0,7);g.stroke();g.shadowBlur=0;
    for(let i=0;i<6;i++){const a=i*1.047+f.lat;g.beginPath();g.moveTo(p.x+Math.cos(a)*10*k,p.y+Math.sin(a)*10*k);g.lineTo(p.x+Math.cos(a)*26*k,p.y+Math.sin(a)*26*k);g.stroke();}}
   else if(f.k==='spark'){g.fillStyle=`rgba(253,230,138,${1-k})`;g.beginPath();g.arc(p.x,p.y,4+6*k,0,7);g.fill();}
   else if(f.k==='miss'){g.fillStyle=`rgba(148,163,184,${1-k})`;g.font='700 11px system-ui';g.textAlign='center';g.fillText('мимо',p.x,p.y-18-10*k);}
   else if(f.k==='float'){g.fillStyle=`rgba(53,216,120,${1-k})`;g.font='800 13px system-ui';g.textAlign='center';g.fillText(f.txt,p.x,p.y-20-26*k);}}
  g.restore();
 }

 /* ── інтерфейс ── */
 buildUI(){
  const root=document.createElement('div');root.className='am-game';root.innerHTML=`
   <canvas class="g-canvas"></canvas>
   <div class="g-top glass-tip"><div class="g-title">🎮 Оборона: <b>${this.A.name}</b></div>
    <div class="g-stats"><span>Рівень <b data-k="level"></b></span><span>Хвиля <b data-k="wave"></b>/5</span><span>⭐ <b data-k="score"></b></span><span>💰 <b data-k="money"></b>₴</span><span>🎯 <b data-k="kills"></b></span></div>
    <div class="g-actions"><button data-a="pause" title="Пауза">⏸</button><button data-a="shop" title="Магазин">🛒</button><button data-a="exit" title="Вийти">✕</button></div></div>
   <div class="g-bar"></div><div class="g-toast" hidden></div><div class="g-panel" hidden></div>`;
  document.body.append(root);this.root=root;
  this.cv=root.querySelector('.g-canvas');this.ctx=this.cv.getContext('2d');
  const tapH=e=>{const t=e.changedTouches?.[0]||e;this.tap(t.clientX,t.clientY);e.preventDefault();};
  this.cv.addEventListener('pointerdown',tapH);
  root.querySelector('[data-a=pause]').onclick=()=>{if(!this.root.querySelector('.g-panel').hidden)return;this.paused=true;this.panel('<h3>⏸ Пауза</h3>',[['▶ Продовжити',()=>{this.paused=false;}],['🛒 Магазин',()=>this.shop(()=>{this.paused=false;})]]);};
  root.querySelector('[data-a=shop]').onclick=()=>{if(!this.root.querySelector('.g-panel').hidden)return;const was=this.paused;this.paused=true;this.shop(()=>{this.paused=was&&this.wave>0?was:false;if(this.wave===0)this.paused=true;});};
  root.querySelector('[data-a=exit]').onclick=()=>this.close();
  this.keyH=e=>{if(e.key==='Escape')this.close();const n=+e.key;if(n>=1&&n<=WEAPONS.length)this.selectWeapon(WEAPONS[n-1].id);};
  root.tabIndex=-1;root.addEventListener('keydown',this.keyH);root.focus();
 }
 selectWeapon(id){const inv=this.inv[id];if(!inv.unlocked)return this.toast('Засіб ще не відкрито — загляни в магазин 🛒');this.weapon=id;this.updateBar();this.toast(WEAPONS.find(w=>w.id===id).hint);}
 updateBar(){
  const bar=this.root?.querySelector('.g-bar');if(!bar)return;
  bar.replaceChildren(...WEAPONS.map((w,i)=>{const inv=this.inv[w.id],b=document.createElement('button');
   b.className='g-w'+(this.weapon===w.id?' is-on':'')+(inv.unlocked?'':' is-locked');b.title=w.hint;
   b.innerHTML=`<span class="g-wi">${w.icon}</span><span class="g-wn">${w.name}</span><span class="g-wa">${inv.unlocked?inv.ammo:'🔒 '+w.unlock+'₴'}</span>`;
   b.onclick=()=>this.selectWeapon(w.id);return b;}));
 }
 updateHUD(){
  if(!this.root)return;const set=(k,v)=>{const el=this.root.querySelector(`[data-k=${k}]`);if(el)el.textContent=v;};
  set('level',this.level);set('wave',Math.max(1,this.wave));set('score',this.score.toLocaleString('uk'));set('money',this.money);set('kills',this.kills);
 }
 toast(msg){const t=this.root?.querySelector('.g-toast');if(!t)return;t.textContent=msg;t.hidden=false;clearTimeout(this.tt);this.tt=setTimeout(()=>{t.hidden=true;},1800);}
 panel(html,buttons){
  const p=this.root.querySelector('.g-panel');p.innerHTML=`<div class="g-card glass-tip">${html}<div class="g-btns"></div></div>`;
  const box=p.querySelector('.g-btns');for(const [label,fn] of buttons){const b=document.createElement('button');b.textContent=label;b.onclick=()=>{p.hidden=true;fn();};box.append(b);}
  p.hidden=false;
 }
 showIntro(){
  this.panel(`<h3>🎮 Game Mode — оборона області</h3>
   <p>Вигадані хвилі цілей летять на об'єкти в області <b>${this.A.name}</b>. Збивай їх, заробляй ₴ і відкривай нові засоби. На рівні 5 хвиль; щоб пройти рівень, збий щонайменше 60% цілей.</p>
   <p class="g-note">Обери засіб унизу (або клавіші 1–8) і торкайся карти. З 4-го рівня з умовних пускових за краєм карти стартує балістика — її збиває лише ЗРК дальньої дії, а пускові можна знищити РСЗО чи балістичним ударом. Це гра: цілі й характеристики вигадані, реальні дані моніторингу на час гри приховано.</p>
   <p class="g-note">Рекорд: ${this.best.toLocaleString('uk')}</p>`,[['▶ Почати',()=>this.startWave()],['✕ Вийти',()=>this.close()]]);
 }
 shop(done){
  const render=()=>{
   const rows=WEAPONS.map(w=>{const inv=this.inv[w.id];
    if(!inv.unlocked)return `<div class="g-shop-row"><span>${w.icon} ${w.name}<small>${w.hint}</small></span><button data-u="${w.id}" ${this.money<w.unlock?'disabled':''}>Відкрити · ${w.unlock}₴</button></div>`;
    return `<div class="g-shop-row"><span>${w.icon} ${w.name}<small>є: ${inv.ammo}</small></span><button data-b="${w.id}" ${this.money<w.pack[1]?'disabled':''}>+${w.pack[0]} · ${w.pack[1]}₴</button></div>`;}).join('');
   const dmg=this.objects.some(o=>o.hp>0&&o.hp<100);
   this.panel(`<h3>🛒 Магазин · 💰 ${this.money}₴</h3><div class="g-shop">${rows}
    <div class="g-shop-row"><span>🛠 Ремонт об'єктів<small>+40 міцності кожному</small></span><button data-r="1" ${!dmg||this.money<120?'disabled':''}>120₴</button></div></div>`,[['Готово',()=>{this.updateBar();this.updateHUD();done?.();}]]);
   const p=this.root.querySelector('.g-panel');
   p.querySelectorAll('[data-u]').forEach(b=>b.onclick=e=>{e.stopPropagation();const w=WEAPONS.find(x=>x.id===b.dataset.u);if(this.money<w.unlock)return;this.money-=w.unlock;this.inv[w.id]={unlocked:true,ammo:w.ammo};render();});
   p.querySelectorAll('[data-b]').forEach(b=>b.onclick=e=>{e.stopPropagation();const w=WEAPONS.find(x=>x.id===b.dataset.b);if(this.money<w.pack[1])return;this.money-=w.pack[1];this.inv[w.id].ammo+=w.pack[0];render();});
   p.querySelectorAll('[data-r]').forEach(b=>b.onclick=e=>{e.stopPropagation();if(this.money<120)return;this.money-=120;for(const o of this.objects)if(o.hp>0)o.hp=Math.min(100,o.hp+40);render();});
  };
  render();
 }
}

window.AirDefenseGame=AirDefenseGame;
if(typeof module!=='undefined')module.exports={AirDefenseGame,THREATS,WEAPONS,inside,ringsOf};
})();
