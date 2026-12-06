'use strict';
/* Sounds represent announced civil warnings, not actual object positions. */
/* Кожен тип загрози має свій впізнаваний звук (синтез Web Audio, без файлів). */
const ALERT_SOUND_PATTERNS=Object.freeze({
 general:{wave:'sine',notes:[[520,660,.20],[660,520,.20],[520,660,.20]]},                       // сирена
 drone:{wave:'sawtooth',gain:.06,notes:[[150,158,.22],[150,158,.22],[150,158,.30]]},             // «мопед» Shahed
 jet_uav:{wave:'triangle',notes:[[420,1250,.42],[1250,760,.20]]},                                 // реактивний свист
 molniya:{wave:'sine',notes:[[740,740,.09],[980,980,.09],[1240,1240,.13]]},
 banderol:{wave:'triangle',notes:[[420,420,.23],[680,680,.10],[420,420,.23]]},
 cruise:{wave:'sawtooth',gain:.06,notes:[[260,560,.55],[560,380,.30]]},                           // гул крилатої ракети
 missile:{wave:'triangle',notes:[[480,820,.35],[480,820,.35]]},
 ballistic:{wave:'square',gain:.07,notes:[[1150,1150,.10],[1150,1150,.10],[1150,1150,.10],[1150,1150,.10],[650,1250,.28]]}, // швидкі сигнали
 kab:{wave:'sine',notes:[[1500,320,.95]]},                                                        // свист падіння
 fpv:{wave:'square',gain:.05,notes:[[920,960,.05],[920,960,.05],[920,960,.05],[920,960,.05],[920,960,.05]]},
 recon:{wave:'sine',notes:[[880,880,.12],[1320,1320,.16]]},
 lancet:{wave:'square',gain:.06,notes:[[640,420,.12],[640,420,.12],[640,420,.12]]},
 impact:{noise:{duration:.9,cutoff:850},wave:'sine',gain:.16,notes:[[95,38,.55]]},              // вибух: шум + глухий удар
 pvo:{wave:'square',gain:.06,notes:[[520,1550,.10],[520,1550,.10],[880,1880,.14]]},               // постріли ППО
 tac_avia:{noise:{duration:.7,cutoff:500},wave:'sawtooth',gain:.05,notes:[[220,140,.6]]},   // гул реактивного літака
 mig31:{noise:{duration:.8,cutoff:700},wave:'sawtooth',gain:.06,notes:[[300,160,.5],[900,900,.08],[900,900,.08]]},
 strat_avia:{wave:'sawtooth',gain:.05,notes:[[95,105,.45],[95,105,.45]]},                    // гул турбогвинтів
 mixed:{wave:'sine',notes:[[500,750,.17],[850,550,.17],[500,900,.22]]},
 clear:{wave:'sine',notes:[[440,440,.16],[554,554,.16],[660,660,.28]]},
 // «Загроза поруч» (≤ N км від вашої позиції): різка трійна сирена — відрізняється від усіх інших
 proximity:{wave:'square',gain:.11,notes:[[1400,700,.28],[1400,700,.28],[1400,700,.28],[1800,1800,.12],[1800,1800,.12]]}
});
/* Голосові оголошення: назва загрози замість (після короткого сигналу) звичайних тонів.
   Кліпи — нейроголос з бота (<API>/voice/<ключ>.mp3); якщо бот недоступний — український голос
   пристрою (speechSynthesis); якщо й його немає — старі сигнали. Тексти = services/voice_clips.py. */
const VOICE_PHRASES=Object.freeze({
 attention:'Увага!',general:'Повітряна тривога.',drone:'Ударні безпілотники.',jet_uav:'Реактивний безпілотник.',
 molniya:'Безпілотник типу «Молнія».',banderol:'Ракета-дрон «Бандероль».',cruise:'Крилаті ракети.',missile:'Ракетна небезпека.',
 ballistic:'Загроза балістики! Негайно в укриття.',kab:'Керовані авіабомби.',fpv:'Ударні ЕфПіВі-дрони.',recon:'Розвідувальний безпілотник.',
 lancet:'Барражуючий боєприпас «Ланцет».',impact:'Повідомлення про вибухи.',pvo:'Працює протиповітряна оборона.',
 tac_avia:'Активність тактичної авіації.',mig31:'Зліт МіГ-31К. Загроза ракет «Кинджал».',strat_avia:'Активність стратегічної авіації.',
 mixed:'Комбінована атака.',clear:'Відбій тривоги.',proximity:'Увага! Загроза поруч з вами.'
});
const VOICE_KEY='air-monitor.sound.voice.v1';
const NIGHT_KEY='air-monitor.sound.night.v1';   // «Тихо вночі»: 23:00–07:00 лише загрози поруч / вашим місцям
const CHIME={wave:'sine',gain:.09,notes:[[880,880,.12],[660,660,.18]]};
const SOUND_PRIORITY=['proximity','ballistic','mig31','cruise','missile','impact','tac_avia','strat_avia','jet_uav','banderol','kab','drone','molniya','fpv','lancet','recon','pvo','mixed','general','clear'];
const SOUND_MAX_PER_BATCH=3;
const SOUND_KEY='air-monitor.sound.enabled.v1';
function soundTypes(state){
 if(state?.status!=='active')return [];
 const listed=Array.isArray(state.threat_types)?state.threat_types.filter(t=>SOUND_PRIORITY.includes(t)&&t!=='clear'):[];
 if(listed.length)return [...new Set(listed)];
 return [SOUND_PRIORITY.includes(state.threat_type)&&state.threat_type!=='clear'?state.threat_type:'general'];
}
/* Тривога у вибраній області: початок → «Повітряна тривога» (+ «балістика», якщо оголошена), кінець → «Відбій».
   Типи загроз з тексту оголошень області окремо не озвучуються — назви звучать для цілей, видимих на карті. */
function warningSoundChanges(before,after,oldPublic=[],newPublic=[]){
 const oldTypes=soundTypes(before),newTypes=soundTypes(after),out=new Set();
 const freshStart=after?.status==='active'&&before?.status==='active'&&Number.isFinite(before.started_at_ms)&&Number.isFinite(after.started_at_ms)&&after.started_at_ms>before.started_at_ms;
 const started=after?.status==='active'&&(before?.status!=='active'||freshStart);
 if(started)out.add('general');
 if(newTypes.includes('ballistic')&&(started||!oldTypes.includes('ballistic')))out.add('ballistic');
 if(before?.status==='active'&&after?.status==='ended')out.add('clear');
 for(const t of newPublic)if(t!=='clear'&&SOUND_PRIORITY.includes(t)&&!oldPublic.includes(t))out.add(t);
 return SOUND_PRIORITY.filter(t=>out.has(t));
}
class AlertSounds{
 constructor({button,note,unlockButton,contextFactory,storage,documentRef,voiceBase}){
  this.button=button;this.note=note;this.unlockButton=unlockButton;
  this.voiceBase=voiceBase?String(voiceBase).replace(/\/$/,''):'';this.clips=new Map();this.voiceOn=true;
  try{this.voiceOn=storage?.getItem(VOICE_KEY)!=='off'}catch{}
  if(documentRef&&button?.parentNode){            // перемикач «Озвучення загроз» під кнопкою звуку
   const v=documentRef.createElement('button');v.type='button';v.id='sound-voice';button.after(v);this.voiceButton=v;
   v.onclick=()=>{this.voiceOn=!this.voiceOn;try{storage?.setItem(VOICE_KEY,this.voiceOn?'on':'off')}catch{}this.render();
    if(this.voiceOn&&this.enabled){this.unlock();this.safePlay(['general'])}};
   this.nightQuiet=false;try{this.nightQuiet=storage?.getItem(NIGHT_KEY)==='on'}catch{}
   const n=documentRef.createElement('button');n.type='button';n.id='sound-night';v.after(n);this.nightButton=n;
   n.title='З 23:00 до 07:00 за Києвом — звук і голос лише про загрози поруч із вами чи вашими місцями';
   n.onclick=()=>{this.nightQuiet=!this.nightQuiet;try{storage?.setItem(NIGHT_KEY,this.nightQuiet?'on':'off')}catch{}this.render();};
  }
  this.doc=documentRef;this.storage=storage;this.contextFactory=contextFactory;this.context=null;this.enabled=true;this.pending=new Map();this.nodes=new Set();this.nextAt=0;this.unavailable=false;
  try{this.enabled=storage?.getItem(SOUND_KEY)!=='off'}catch{}
  this.button.onclick=()=>this.setEnabled(!this.enabled);
  this.unlockButton.onclick=()=>{if(this.enabled)this.unlock()};
  const gesture=e=>{if(!this.enabled||this.ready||e.isTrusted===false||[this.button,this.unlockButton].some(el=>el===e.target||el.contains?.(e.target)))return;this.unlock()};
  this.doc?.addEventListener('click',gesture,true);
  this.doc?.addEventListener('keydown',gesture,true);
  this.doc?.addEventListener('visibilitychange',()=>{if(this.doc.hidden){this.pending.clear();this.stop()}else this.render()});
  this.render();
 }
 get ready(){return this.context?.state==='running'}
 render(){
  if(this.voiceButton){this.voiceButton.textContent=`🗣 Озвучення загроз: ${this.voiceOn?'увімкнено':'вимкнено'}`;
   this.voiceButton.setAttribute('aria-pressed',String(this.voiceOn));this.voiceButton.hidden=!this.enabled;}
  if(this.nightButton){this.nightButton.textContent=`🌙 Тихо вночі (23–07): ${this.nightQuiet?'увімкнено':'вимкнено'}`;
   this.nightButton.setAttribute('aria-pressed',String(this.nightQuiet));this.nightButton.hidden=!this.enabled;}
  this.button.textContent=this.enabled?'Звук: увімкнено':'Звук: вимкнено';
  if(typeof iconNode==='function'&&this.button.prepend)this.button.prepend(iconNode(this.enabled?'sound_on':'sound_off'));
  this.button.setAttribute('aria-pressed',String(this.enabled));
  this.unlockButton.hidden=!this.enabled||this.ready||this.unavailable;
  this.note.textContent=!this.enabled?'Звукові сповіщення вимкнено.':this.unavailable?'Звук недоступний у цьому браузері.':this.ready?'Звук активний у відкритому застосунку.': 'Звук увімкнено. Для відтворення торкніться екрана або натисніть «Активувати звук».';
 }
 setEnabled(value){
  this.enabled=Boolean(value);try{this.storage?.setItem(SOUND_KEY,this.enabled?'on':'off')}catch{}
  if(!this.enabled){this.pending.clear();this.stop()}else this.unlock();this.render();
 }
 async unlock(){
  if(!this.enabled||this.unavailable)return false;
  try{
   if(!this.context||this.context.state==='closed'){
    this.context=this.contextFactory();if(!this.context){this.unavailable=true;this.render();return false}
    this.context.onstatechange=()=>{this.render();if(this.ready&&this.enabled)this.flush()};
   }
   // resume() must be called synchronously from the user's gesture on iOS/Android.
   this.primeSpeech();
   if(!this.ready)await this.context.resume();
   this.preloadVoice();
   this.render();if(this.ready&&this.enabled)this.flush();return Boolean(this.ready&&this.enabled);
  }catch{this.render();return false}
 }
 notify(types,allowed){
  if(!this.enabled||this.doc?.hidden)return;
  const now=Date.now();
  for(const [t,at] of this.pending)if(!allowed.includes(t)||now-at>30000)this.pending.delete(t);
  for(const t of types)if(ALERT_SOUND_PATTERNS[t]&&allowed.includes(t))this.pending.set(t,now);
  if(this.ready)this.flush();else if(types.length)this.render();
 }
 clearPending(){this.pending.clear()}
 flush(){
  if(!this.enabled||!this.ready||this.doc?.hidden)return;
  const now=Date.now(),types=SOUND_PRIORITY.filter(t=>this.pending.has(t)&&now-this.pending.get(t)<=30000);
  this.pending.clear();this.safePlay(types);
 }
 safePlay(types){try{this.play(types)}catch(e){this.stop();console.warn("[AIR MONITOR AUDIO]",e);this.render()}}
 play(types){
  if(!this.enabled||!this.ready||this.doc?.hidden)return;
  if(!types.length)return;
  // «Тихо вночі»: лише те, що загрожує вам або вашим місцям
  if(this.nightQuiet&&!types.includes('proximity')&&typeof amIsNight==='function'&&amIsNight())return;
  const list=[...new Set(types)].filter(t=>ALERT_SOUND_PATTERNS[t]).slice(0,SOUND_MAX_PER_BATCH);
  if(!list.length)return;
  if(this.voiceOn)this.announce(list).catch(e=>{console.warn('[AIR MONITOR VOICE]',e);this.beep(list)});
  else this.beep(list);
 }
 /* ---------- голос ---------- */
 voiceKeys(list){return list[0]==='clear'||list[0]==='proximity'?list:['attention',...list]}
 clip(key){
  if(!this.voiceBase||!VOICE_PHRASES[key]||typeof fetch!=='function')return Promise.resolve(null);
  let p=this.clips.get(key);
  if(!p){
   p=fetch(`${this.voiceBase}/voice/${key}.mp3`).then(r=>r.ok?r.arrayBuffer():null)
    .then(b=>b&&this.context?new Promise((ok,no)=>{const q=this.context.decodeAudioData(b,ok,no);q?.then?.(ok,no)}):null)
    .catch(()=>null).then(buf=>{if(!buf)setTimeout(()=>this.clips.delete(key),60000);return buf||null});
   this.clips.set(key,p);
  }
  return p;
 }
 preloadVoice(){
  if(this._preloaded||!this.voiceOn||!this.voiceBase)return;this._preloaded=true;
  const keys=Object.keys(VOICE_PHRASES);let i=0;
  const next=()=>{if(i<keys.length)this.clip(keys[i++]).finally(()=>setTimeout(next,150))};
  setTimeout(next,4000);   // після першого рендеру карти
 }
 ukVoice(){
  const s=globalThis.speechSynthesis;if(!s?.getVoices)return null;
  const vs=s.getVoices();return vs.find(v=>/^uk/i.test(v.lang)&&/natural|neural|online|google/i.test(v.name))||vs.find(v=>/^uk/i.test(v.lang))||null;
 }
 primeSpeech(){   // iOS: перше speak() має пролунати в обробнику дотику
  const s=globalThis.speechSynthesis;if(!s||this._primed||typeof SpeechSynthesisUtterance!=='function')return;
  try{const u=new SpeechSynthesisUtterance(' ');u.volume=0;s.speak(u);this._primed=true;s.getVoices()}catch{}
 }
 async announce(list){
  const c=this.context,keys=this.voiceKeys(list);
  let at=Math.max(c.currentTime+.025,this.nextAt);
  if(at-c.currentTime>12)return;                       // не накопичувати довгу чергу
  // короткий сигнал уваги одразу (для «поруч» — різка сирена), голос — слідом
  at=this.tones(list[0]==='proximity'?ALERT_SOUND_PATTERNS.proximity:CHIME,at);
  this.nextAt=at+.1;
  const bufs=await Promise.race([Promise.all(keys.map(k=>this.clip(k))),new Promise(r=>setTimeout(()=>r(null),3500))]);
  if(!this.enabled||this.doc?.hidden)return;
  if(bufs&&bufs.every(Boolean)){
   at=Math.max(c.currentTime+.05,at+.08);
   for(const b of bufs){
    const src=c.createBufferSource(),g=c.createGain();src.buffer=b;g.gain.value=1;
    src.connect(g);g.connect(c.destination);this.nodes.add(src);
    src.onended=()=>{this.nodes.delete(src);src.disconnect();g.disconnect()};src.start(at);at+=b.duration+.12;
   }
   this.nextAt=at;return;
  }
  const s=globalThis.speechSynthesis,v=this.ukVoice();
  if(s&&v&&typeof SpeechSynthesisUtterance==='function'){
   const u=new SpeechSynthesisUtterance(keys.map(k=>VOICE_PHRASES[k]).join(' '));
   try{u.voice=v}catch{}u.lang=v.lang||'uk-UA';u.rate=1.02;u.volume=1;
   setTimeout(()=>{if(this.enabled&&!this.doc?.hidden)s.speak(u)},Math.max(0,(at-c.currentTime)*1000));
   this.nextAt=at+keys.length*1.6;return;
  }
  this.beep(list,at);                                   // немає жодного голосу — звичайні сигнали
 }
 tones(p,at){
  const c=this.context;
  for(const [start,end,duration] of p.notes){
   const o=c.createOscillator(),g=c.createGain();o.type=p.wave;
   o.frequency.setValueAtTime(start,at);o.frequency.linearRampToValueAtTime(end,at+duration);
   g.gain.setValueAtTime(.001,at);g.gain.linearRampToValueAtTime(p.gain||.10,at+.018);g.gain.exponentialRampToValueAtTime(.001,at+duration);
   o.connect(g);g.connect(c.destination);this.nodes.add(o);
   o.onended=()=>{this.nodes.delete(o);o.disconnect();g.disconnect()};o.start(at);o.stop(at+duration+.01);at+=duration+.085;
  }
  return at;
 }
 /* ---------- звичайні сигнали ---------- */
 beep(list,from){
  const c=this.context;let at=from??Math.max(c.currentTime+.025,this.nextAt);
  // Bound the queue: never build a long backlog of delayed warnings.
  if(at-c.currentTime>7)return;
  for(const type of list){
   const p=ALERT_SOUND_PATTERNS[type];if(!p)continue;
   if(p.noise){
    // вибух: білий шум, що згасає, через НЧ-фільтр
    const len=Math.floor(c.sampleRate*p.noise.duration),buf=c.createBuffer(1,len,c.sampleRate),d=buf.getChannelData(0);
    for(let i=0;i<len;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/len,2.2);
    const src=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();
    src.buffer=buf;f.type='lowpass';f.frequency.setValueAtTime(p.noise.cutoff,at);f.frequency.exponentialRampToValueAtTime(120,at+p.noise.duration);
    g.gain.setValueAtTime(.42,at);g.gain.exponentialRampToValueAtTime(.001,at+p.noise.duration);
    src.connect(f);f.connect(g);g.connect(c.destination);this.nodes.add(src);
    src.onended=()=>{this.nodes.delete(src);src.disconnect();f.disconnect();g.disconnect()};src.start(at);src.stop(at+p.noise.duration+.02);
   }
   for(const [start,end,duration] of p.notes){
    const o=c.createOscillator(),g=c.createGain();o.type=p.wave;
    o.frequency.setValueAtTime(start,at);o.frequency.linearRampToValueAtTime(end,at+duration);
    g.gain.setValueAtTime(.001,at);g.gain.linearRampToValueAtTime(p.gain||.10,at+.018);g.gain.exponentialRampToValueAtTime(.001,at+duration);
    o.connect(g);g.connect(c.destination);this.nodes.add(o);
    o.onended=()=>{this.nodes.delete(o);o.disconnect();g.disconnect()};o.start(at);o.stop(at+duration+.01);at+=duration+.085;
   }
   at+=p.noise?Math.max(.1,p.noise.duration-.4):.23;
  }
  this.nextAt=at;
 }
 stop(){for(const o of this.nodes){try{o.stop()}catch{}}this.nodes.clear();this.nextAt=0;try{globalThis.speechSynthesis?.cancel()}catch{}}
}
if(typeof module!=='undefined')module.exports={VOICE_PHRASES,ALERT_SOUND_PATTERNS,SOUND_PRIORITY,SOUND_MAX_PER_BATCH,soundTypes,warningSoundChanges,AlertSounds};
