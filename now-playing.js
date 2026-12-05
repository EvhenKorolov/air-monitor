'use strict';
/*
 * Віджет «Зараз грає» — поточний трек зі Spotify (той самий, що бот публікує в сторіс Telegram).
 * Дані: бот → /api/now_playing (оновлюється кожні 5 с опитуванням Spotify; тут — запит раз на 10 с).
 * Показує обкладинку або Spotify Canvas (кліп), назву, виконавця, альбом, прогрес, анімований еквалайзер,
 * кнопку 30-секундного прев'ю (якщо знайдено) і посилання на трек у Spotify.
 */
(function(){
const fmt=ms=>{const s=Math.max(0,Math.floor((ms||0)/1000));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;};
const el=(tag,cls,html)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(html!=null)e.innerHTML=html;return e;};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const NOTE='<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M9 18.5A2.5 2.5 0 1 1 6.5 16c.5 0 1 .15 1.5.4V5.6l11-2.1v12a2.5 2.5 0 1 1-1.5-2.3V7.4L9.5 9.1v9.4z"/></svg>';

class NowPlayingWidget{
 constructor(apiBase,{button,storage}={}){
  this.url=apiBase+'/now_playing';this.btn=button;this.storage=storage;this.data=null;this.uri=null;
  this.root=el('section','np-card');this.root.hidden=true;this.root.setAttribute('aria-label','Зараз грає');
  this.root.innerHTML=`<div class="np-head"><span class="np-badge">${NOTE}<span>Зараз грає</span></span><span class="np-src">Spotify</span><button type="button" class="np-pin" aria-label="Закріпити під меню" title="Закріпити під меню / відкріпити">📌</button><button type="button" class="np-close" aria-label="Закрити" title="Закрити">✕</button></div>
   <div class="np-body"><div class="np-art"><img alt="" decoding="async"><video muted loop playsinline preload="none"></video><div class="np-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></div></div>
   <div class="np-meta"><div class="np-title">—</div><div class="np-artist"></div><div class="np-album"></div></div></div>
   <div class="np-progress"><div class="np-bar"><i></i></div><div class="np-times"><span class="np-cur">0:00</span><span class="np-state"></span><span class="np-dur">0:00</span></div></div>
   <div class="np-actions"><button type="button" class="np-preview" hidden>▶ Прев'ю 30 с</button><a class="np-open" target="_blank" rel="noopener" hidden>Відкрити в Spotify ↗</a></div>
   <div class="np-empty" hidden>Зараз нічого не грає</div>`;
  document.body.append(this.root);
  this.$=s=>this.root.querySelector(s);
  this.audio=new Audio();this.audio.preload='none';
  this.audio.addEventListener('ended',()=>this.setPreviewBtn(false));this.audio.addEventListener('pause',()=>this.setPreviewBtn(false));
  this.$('.np-close').onclick=()=>this.toggle(false);
  this.$('.np-preview').onclick=()=>{if(this.audio.paused){this.audio.play().then(()=>this.setPreviewBtn(true)).catch(()=>{});}else this.audio.pause();};
  this.btn&&(this.btn.onclick=()=>this.toggle());
  /* розташування: «закріплено під меню» (dock) або вільно на карті (float) — перетягуванням за заголовок */
  this.mode='dock';this.pos=null;
  try{const st=JSON.parse(this.storage?.getItem('am-np-pos')||'null');if(st){this.mode=st.mode||'dock';this.pos=st.pos||null;}}catch{}
  this.$('.np-pin').onclick=()=>{this.mode=this.mode==='dock'?'float':'dock';if(this.mode==='float'&&!this.pos){const r=this.root.getBoundingClientRect();this.pos={x:r.left,y:r.top};}this.save();this.place();};
  this.initDrag();
  addEventListener('resize',()=>this.place());
  setTimeout(()=>this.place(),1500);   /* макет телефону будується після завантаження сторінки */
  if(window.ResizeObserver){this.ro=new ResizeObserver(()=>this.place());const watch=()=>{const f=document.getElementById('m-float');if(f&&f!==this.watched){this.watched=f;this.ro.observe(f);}};watch();setInterval(watch,3000);}
  let on=false;try{on=this.storage?.getItem('am-now-playing')==='1';}catch{}
  if(on)this.toggle(true);
 }
 save(){try{this.storage?.setItem('am-np-pos',JSON.stringify({mode:this.mode,pos:this.pos}));}catch{}}
 place(){
  const r=this.root,st=r.style;
  /* телефон: віджет живе в шторці під плашкою тривоги, а не на карті */
  const slot=window.amMobileSheet?.npSlot;
  if(slot){if(r.parentNode!==slot)slot.append(r);r.classList.add('in-sheet');st.left=st.top=st.width=st.right=st.bottom='';return;}
  if(r.classList.contains('in-sheet')){r.classList.remove('in-sheet');document.body.append(r);}r.classList.toggle('is-docked',this.mode==='dock');r.classList.toggle('is-floating',this.mode==='float');
  this.$('.np-pin').setAttribute('aria-pressed',this.mode==='dock'?'true':'false');
  if(r.hidden)return;
  if(this.mode==='dock'){
   const f=document.getElementById('m-float'),fr=f&&f.getClientRects().length&&getComputedStyle(f).visibility!=='hidden'?f.getBoundingClientRect():null;   /* fixed-елемент: offsetParent завжди null */
   if(fr&&fr.width>0&&innerWidth>=800){st.left=fr.left+'px';st.top=(fr.bottom+10)+'px';st.width=fr.width+'px';st.right='auto';st.bottom='auto';}
   else{st.left=st.top=st.width=st.right=st.bottom='';}   /* телефон: під шапкою (CSS) */
   return;
  }
  const w=Math.min(340,innerWidth-16),h=r.offsetHeight||200;
  const x=Math.max(8,Math.min(innerWidth-w-8,this.pos?.x??innerWidth-w-16)),y=Math.max(8,Math.min(innerHeight-h-8,this.pos?.y??136));
  st.left=x+'px';st.top=y+'px';st.width=w+'px';st.right='auto';st.bottom='auto';
 }
 initDrag(){
  const head=this.$('.np-head');let d=null;
  head.addEventListener('pointerdown',e=>{if(e.target.closest('button')||this.root.classList.contains('in-sheet'))return;const r=this.root.getBoundingClientRect();
   d={dx:e.clientX-r.left,dy:e.clientY-r.top,sx:e.clientX,sy:e.clientY,moved:false};head.setPointerCapture?.(e.pointerId);});
  head.addEventListener('pointermove',e=>{if(!d)return;
   if(!d.moved&&Math.hypot(e.clientX-d.sx,e.clientY-d.sy)<6)return;
   if(!d.moved){d.moved=true;this.mode='float';this.root.classList.add('is-dragging');}
   this.pos={x:e.clientX-d.dx,y:e.clientY-d.dy};this.place();e.preventDefault();});
  const end=()=>{if(d?.moved){this.root.classList.remove('is-dragging');this.save();}d=null;};
  head.addEventListener('pointerup',end);head.addEventListener('pointercancel',end);
 }
 toggle(force){
  const on=force??this.root.hidden;this.root.hidden=!on;
  this.btn?.setAttribute('aria-pressed',on?'true':'false');this.btn?.classList.toggle('is-on',on);
  try{this.storage?.setItem('am-now-playing',on?'1':'0');}catch{}
  clearInterval(this.poll);clearInterval(this.tick);
  if(on){requestAnimationFrame(()=>this.place());this.load();this.poll=setInterval(()=>this.load(),10000);this.tick=setInterval(()=>this.advance(),1000);}
  else{this.audio.pause();this.$('video').pause();}
 }
 async load(){
  try{const r=await fetch(this.url,{cache:'no-store'});if(!r.ok)throw new Error(r.status);this.apply(await r.json());}
  catch{this.root.classList.add('is-offline');}
 }
 setPreviewBtn(playing){const b=this.$('.np-preview');b.textContent=playing?'⏸ Пауза':"▶ Прев'ю 30 с";b.classList.toggle('is-on',playing);}
 apply(d){
  this.root.classList.remove('is-offline');this.data=d;this.at=Date.now();
  const t=d&&d.track,empty=!t;
  this.root.classList.toggle('is-empty',empty);this.$('.np-empty').hidden=!empty;
  this.root.classList.toggle('is-playing',!!(d&&d.playing));
  if(empty){this.$('.np-title').textContent='—';this.$('.np-artist').textContent='';this.$('.np-album').textContent='';
   this.$('.np-open').hidden=true;this.$('.np-preview').hidden=true;this.$('.np-state').textContent='';this.audio.pause();return;}
  const key=t.spotify_url||t.title+t.artist,changed=key!==this.uri;this.uri=key;
  this.$('.np-title').textContent=t.title||'—';this.$('.np-artist').textContent=t.artist||'';this.$('.np-album').textContent=t.album||'';
  this.$('.np-title').title=t.title||'';
  const open=this.$('.np-open');open.hidden=!t.spotify_url;if(t.spotify_url)open.href=t.spotify_url;
  this.$('.np-state').textContent=d.playing?'грає':'пауза';
  this.dur=t.duration_ms||0;this.prog=t.progress_ms||0;this.renderProgress();
  if(changed){
   const img=this.$('img');if(t.cover_url){img.crossOrigin='anonymous';img.onload=()=>this.tint(img);img.src=t.cover_url;}
   this.audio.pause();this.audio.removeAttribute('src');this.setPreviewBtn(false);
   this.canvasUrl=null;this.$('video').removeAttribute('src');this.root.classList.remove('has-canvas');
  }
  /* Canvas і прев'ю бот шукає у фоні — можуть з'явитися з наступним оновленням */
  const v=this.$('video');
  if(t.canvas_url&&t.canvas_url!==this.canvasUrl){this.canvasUrl=t.canvas_url;v.src=t.canvas_url;
   v.oncanplay=()=>{this.root.classList.add('has-canvas');v.play().catch(()=>{});};v.onerror=()=>this.root.classList.remove('has-canvas');v.load();}
  const pb=this.$('.np-preview');pb.hidden=!t.preview_url;
  if(t.preview_url&&this.audio.getAttribute('src')!==t.preview_url&&this.audio.paused)this.audio.src=t.preview_url;
 }
 advance(){if(!this.data?.track||!this.data.playing)return;this.prog=Math.min(this.dur||Infinity,this.prog+1000);this.renderProgress();
  if(this.dur&&this.prog>=this.dur)this.load();}
 renderProgress(){const p=this.dur?Math.min(1,this.prog/this.dur):0;this.$('.np-bar i').style.width=(p*100).toFixed(2)+'%';
  this.$('.np-cur').textContent=fmt(this.prog);this.$('.np-dur').textContent=fmt(this.dur);}
 /* колір підсвічування — середній колір обкладинки (якщо браузер дозволяє прочитати пікселі) */
 tint(img){
  try{const c=document.createElement('canvas');c.width=c.height=16;const g=c.getContext('2d');g.drawImage(img,0,0,16,16);
   const px=g.getImageData(0,0,16,16).data;let r=0,gr=0,b=0,n=0;
   for(let i=0;i<px.length;i+=4){const mx=Math.max(px[i],px[i+1],px[i+2]),mn=Math.min(px[i],px[i+1],px[i+2]);if(mx<40||mx-mn<18)continue;r+=px[i];gr+=px[i+1];b+=px[i+2];n++;}
   if(!n)return;r/=n;gr/=n;b/=n;const k=200/Math.max(r,gr,b);
   this.root.style.setProperty('--np-c',`${Math.round(Math.min(255,r*k))},${Math.round(Math.min(255,gr*k))},${Math.round(Math.min(255,b*k))}`);
  }catch{this.root.style.removeProperty('--np-c');}
 }
}
window.NowPlayingWidget=NowPlayingWidget;
})();
