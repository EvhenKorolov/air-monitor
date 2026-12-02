'use strict';
/*
 * Піктограми типів загроз (24×24, колір = currentColor).
 * Літальні апарати намальовані НОСОМ ВГОРУ: на карті значок повертається за курсом цілі
 * (див. DIRECTIONAL_GLYPHS і trajectories.js).
 */
const ICON_SVGS=Object.freeze({
 sound_on:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3z"/><path d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></svg>`,
 sound_off:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3zM16 9l5 6m0-6-5 6"/></svg>`,
 mixed:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 14H4L12 3z" fill="currentColor" fill-opacity=".15"/><path d="M12 9v4"/><circle cx="12" cy="16.2" r=".9" fill="currentColor" stroke="none"/></svg>`,
 general:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17v-5a5 5 0 0 1 10 0v5z" fill="currentColor" fill-opacity=".2"/><path d="M6 17h12v3H6z" fill="currentColor" fill-opacity=".12"/><path d="M12 2v2.5M3 6l2 2M21 6l-2 2M2 12h2M20 12h2"/><path d="M10 14v-2a2 2 0 0 1 2-2"/></svg>`,
 // Ударний БпЛА Shahed-136 / «Герань-2»: дельта-крило, кілі на кінцях крил, штовхальний гвинт
 drone:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.6 13.3 6.4 20.6 16.9v1.5l-7.2-1.6-.5 2.4h-1.8l-.5-2.4-7.2 1.6v-1.5L10.7 6.4Z" fill="currentColor" fill-opacity=".22"/><path d="M3.4 14.6v4.4M20.6 14.6v4.4"/><path d="M9.6 21.3h4.8"/><path d="M12 7v9" stroke-opacity=".55"/></svg>`,
 // Реактивний БпЛА «Герань-3»: дельта + турбореактивний двигун зверху, вихлоп
 jet_uav:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.4 13.3 6.3 20.6 16.6v1.5l-7.2-1.6H10.6l-7.2 1.6v-1.5L10.7 6.3Z" fill="currentColor" fill-opacity=".18"/><rect x="10.3" y="10.5" width="3.4" height="7.6" rx="1.4" fill="currentColor" fill-opacity=".45"/><path d="M3.4 14.3v4.2M20.6 14.3v4.2"/><path d="M11 19.6l-.7 2.6M12 19.6v3M13 19.6l.7 2.6"/></svg>`,
 // БпЛА «Молнія»: простий планер з прямим крилом + блискавка
 molniya:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.6 4.2 12 2.6l1.4 1.6V19h-2.8Z" fill="currentColor" fill-opacity=".2"/><path d="M3 10.2h18M7.6 19h8.8"/><path d="M18.6 12.4 16.8 16h2.3l-1.7 3.6" stroke-width="1.4"/></svg>`,
 // Ракета-дрон «Бандероль»: корпус крилатої ракети, стріловидні крила, хвостові площини, бандаж
 banderol:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.3c1.2 1 1.7 2.6 1.7 4.3V19h-3.4V6.6c0-1.7.5-3.3 1.7-4.3Z" fill="currentColor" fill-opacity=".22"/><path d="M10.3 10.4 4.2 14.2v1.2l6.1-2M13.7 10.4l6.1 3.8v1.2l-6.1-2"/><path d="M10.3 17.2 8 20.4h8l-2.3-3.2"/><path d="M10.3 7.6h3.4M10.3 9h3.4" stroke-width="1.1"/></svg>`,
 // Крилата ракета (Х-101, «Калібр»): довгий тонкий корпус, пряме розкладне крило, хрестоподібний хвіст
 cruise:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 1.6c.9.8 1.3 2.1 1.3 3.5v14.2h-2.6V5.1c0-1.4.4-2.7 1.3-3.5Z" fill="currentColor" fill-opacity=".22"/><path d="M10.7 11.6 2.8 12.8v1l7.9-.4M13.3 11.6l7.9 1.2v1l-7.9-.4"/><path d="M10.7 17.8 8.2 21.2M13.3 17.8l2.5 3.4M12 19.3v3"/></svg>`,
 // Ракета (тип не уточнено)
 missile:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2c2 2 3 4.6 3 7.6V17H9V9.6C9 6.6 10 4 12 2Z" fill="currentColor" fill-opacity=".22"/><path d="M9 12.6 6 17v2l3-1.6M15 12.6l3 4.4v2l-3-1.6"/><path d="M10.6 19.2 12 22.4l1.4-3.2"/><circle cx="12" cy="9" r="1.2"/></svg>`,
 // Балістична ракета: траєкторія-дуга + бойова частина, що падає, точка ураження
 ballistic:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.8 20.6C4.6 9 13 3.6 18 10.4" stroke-dasharray="2.2 2.2"/><path d="m17.2 9.6 3.4 1.1-1.3 5.6-2.6-.8Z" fill="currentColor" fill-opacity=".45"/><path d="M15.4 21.2h7M18.9 18.4v1.2"/></svg>`,
 // КАБ з модулем планування (УМПК): корпус бомби, розкладні крила, хвостове оперення
 kab:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.6c1.8 0 2.7 2.4 2.7 5.6v7.4c0 2.2-1.2 3.6-2.7 3.6s-2.7-1.4-2.7-3.6V8.2c0-3.2.9-5.6 2.7-5.6Z" fill="currentColor" fill-opacity=".24"/><path d="M9.3 9.6 2.8 13.2v1.1l6.5-2.2M14.7 9.6l6.5 3.6v1.1l-6.5-2.2"/><path d="M10.2 18.6 8.4 21.6h7.2l-1.8-3"/></svg>`,
 // FPV-дрон: квадрокоптер з камерою
 fpv:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.3 7.3l9.4 9.4M16.7 7.3l-9.4 9.4"/><circle cx="6" cy="6" r="2.7"/><circle cx="18" cy="6" r="2.7"/><circle cx="6" cy="18" r="2.7"/><circle cx="18" cy="18" r="2.7"/><rect x="9.6" y="9.6" width="4.8" height="4.8" rx="1.2" fill="currentColor" fill-opacity=".3"/><circle cx="12" cy="9" r=".9" fill="currentColor" stroke="none"/></svg>`,
 // Розвідувальний БпЛА (Орлан, ZALA, Суперкам): планер з верхнім крилом + «око»
 recon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.1 3.4 12 2.4l.9 1V19h-1.8Z" fill="currentColor" fill-opacity=".2"/><path d="M2.6 8.4h18.8M8.4 19h7.2"/><path d="M7.4 14.2c2.6-2.8 6.6-2.8 9.2 0-2.6 2.8-6.6 2.8-9.2 0Z" fill="currentColor" fill-opacity=".15"/><circle cx="12" cy="14.2" r="1.3" fill="currentColor" stroke="none"/></svg>`,
 // «Ланцет»: тандемні Х-подібні крила
 lancet:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 3.6 12 2.4l1 1.2v16.6h-2Z" fill="currentColor" fill-opacity=".25"/><path d="M6.6 6.2 17.4 10.4M17.4 6.2 6.6 10.4"/><path d="M5.6 14.2l12.8 5M18.4 14.2l-12.8 5"/></svg>`,
 // Су-34/35: фронтовий бомбардувальник — переднє горизонтальне оперення, стріловидне крило, два кілі
 tac_avia:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" aria-hidden="true"><path d="M12 1.4c1.2 0 1.9 1.3 1.9 3.1l.2 3 2.1-.5v1.1l-2 .9.4 3.3 7.3 4.6v1.6l-6.9-1.8.3 3 2.6 2.1v.9l-3.2-.8-.7.9h-4l-.7-.9-3.2.8v-.9l2.6-2.1.3-3-6.9 1.8v-1.6l7.3-4.6.4-3.3-2-.9V7l2.1.5.2-3c0-1.8.7-3.1 1.9-3.1Z" fill="currentColor" fill-opacity=".28"/><path d="M10.4 17.6 9.6 15M13.6 17.6l.8-2.6" stroke-opacity=".7"/><path d="M11 3.6h2" stroke-width="1.6"/></svg>`,
 // МіГ-31К: великий перехоплювач з «Кинджалом» під фюзеляжем
 mig31:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" aria-hidden="true"><path d="M12 1.2c1 0 1.6 1.4 1.6 3.2l.3 5.4 7.6 5.6v1.7l-7.3-2.2.4 4.4 2.9 1.6v1l-3.6-.6-.6 1h-2.6l-.6-1-3.6.6v-1l2.9-1.6.4-4.4-7.3 2.2v-1.7l7.6-5.6.3-5.4c0-1.8.6-3.2 1.6-3.2Z" fill="currentColor" fill-opacity=".28"/><path d="M12 7.8c.7.6.9 1.4.9 2.3v6.1h-1.8v-6.1c0-.9.2-1.7.9-2.3Z" fill="#fde047" stroke="#7c2d12" stroke-width=".7"/></svg>`,
 // Ту-95МС: стратегічний бомбардувальник — довге стріловидне крило, 4 турбогвинтові двигуни
 strat_avia:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" aria-hidden="true"><path d="M12 1.3c.9 0 1.4 1 1.4 2.6v6.6l9.1 4.3v1.5l-9.1-2.6v5.2l2.8 1.7v1.1l-3.4-.8h-1.6l-3.4.8v-1.1l2.8-1.7v-5.2l-9.1 2.6v-1.5l9.1-4.3V3.9c0-1.6.5-2.6 1.4-2.6Z" fill="currentColor" fill-opacity=".26"/><path d="M15.6 10.4v-2M19 12v-2M8.4 10.4v-2M5 12v-2" stroke-width="1.6" stroke-linecap="round"/><path d="M14.6 8.2h2M18 9.8h2M7.4 8.2h2M4 9.8h2" stroke-width="1" stroke-linecap="round"/></svg>`,
 // ---- Українські далекобійні засоби (шар «Мордор»), носом угору ----
 // FP-1 / FP-2 (Fire Point): тонкий фюзеляж, пряме високорозташоване крило, V-подібне хвостове оперення, штовхальний гвинт
 ua_fp1:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.2c.8 0 1.2.9 1.2 2.2V18h-2.4V4.4c0-1.3.4-2.2 1.2-2.2Z" fill="currentColor" fill-opacity=".25"/><path d="M10.8 8.4 2.4 9.4v1.6l8.4-.6M13.2 8.4l8.4 1v1.6l-8.4-.6" fill="currentColor" fill-opacity=".18"/><path d="M10.8 16.4 7.4 19.6M13.2 16.4l3.4 3.2"/><path d="M9.4 21.2h5.2" stroke-width="1.7"/></svg>`,
 // «Лютий» / «Бобер»: класичний планер — пряме крило, горизонтальне оперення й кіль, тягнучий гвинт у носі
 ua_liutyi:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.8 2.2h6.4" stroke-width="1.7"/><path d="M12 3c1 0 1.5 1 1.5 2.4V19h-3V5.4C10.5 4 11 3 12 3Z" fill="currentColor" fill-opacity=".25"/><path d="M10.5 9.2 2.2 10.6v1.8l8.3-.8M13.5 9.2l8.3 1.4v1.8l-8.3-.8" fill="currentColor" fill-opacity=".18"/><path d="M10.5 17.6 6.8 18.8v1.4l3.7-.6M13.5 17.6l3.7 1.2v1.4l-3.7-.6"/></svg>`,
 // Ракета-дрон «Барс» / «Пекло» / «Паляниця»: обтічний корпус, стріловидні крила, турбореактивний двигун знизу-ззаду
 ua_bars:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 1.8c1 .9 1.5 2.4 1.5 4.1V17h-3V5.9c0-1.7.5-3.2 1.5-4.1Z" fill="currentColor" fill-opacity=".25"/><path d="M10.5 9 4 14.4v1.4l6.5-2.6M13.5 9l6.5 5.4v1.4l-6.5-2.6" fill="currentColor" fill-opacity=".18"/><rect x="10.1" y="14.2" width="3.8" height="5.2" rx="1.6" fill="currentColor" fill-opacity=".5"/><path d="M11 19.6 12 22.4l1-2.8" stroke-width="1.2"/></svg>`,
 // FP-5 «Фламінго»: великий корпус крилатої ракети, пряме крило, двигун-гондола зверху в хвостовій частині
 ua_flamingo:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 1.4c1.4 1 2 2.8 2 4.8v13.2h-4V6.2c0-2 .6-3.8 2-4.8Z" fill="currentColor" fill-opacity=".25"/><path d="M10 9.4 2.6 11.2v1.6l7.4-1M14 9.4l7.4 1.8v1.6l-7.4-1" fill="currentColor" fill-opacity=".18"/><path d="M12 13.4c1.6 0 2.4.8 2.4 2v5.4H9.6v-5.4c0-1.2.8-2 2.4-2Z" fill="currentColor" fill-opacity=".55"/><path d="M8.2 20.8h7.6"/></svg>`,
 // «Нептун» (наземна версія): тонкий корпус, хрестоподібні крила посередині й стабілізатори в хвості
 ua_neptune:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 1.6c.9.8 1.3 2.2 1.3 3.7V19.6h-2.6V5.3c0-1.5.4-2.9 1.3-3.7Z" fill="currentColor" fill-opacity=".25"/><path d="M10.7 9.6 6.6 13v1.2l4.1-1.6M13.3 9.6l4.1 3.4v1.2l-4.1-1.6"/><path d="M10.7 17.4 8 20.8v1l2.7-1.2M13.3 17.4l2.7 3.4v1l-2.7-1.2"/><path d="M12 6.4v2.4" stroke-opacity=".6"/></svg>`,
 // Вибух / влучання (для стрічки)
 impact:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M12 1.8l2 5.4 5-3-1.6 5.6 5.5.3-4.5 3.4 4.3 3.6-5.6.2 1.4 5.5-4.8-3.2L12 23l-2-5.4-4.8 3.3 1.3-5.6-5.6-.1 4.4-3.5L.8 8.4l5.5-.4-1.6-5.5 5.1 3Z" fill="currentColor" fill-opacity=".25"/><circle cx="12" cy="12.2" r="2.6" fill="currentColor"/></svg>`,
 clear:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.5 19 7v5.8c0 3.3-2.2 6.2-7 7.7-4.8-1.5-7-4.4-7-7.7V7l7-2.5Z"/><path d="m8.8 12.4 2.1 2.1 4.4-4.7"/></svg>`,
 unknown:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7"/><path d="M12 8.2a2.6 2.6 0 0 1 2.6 2.5c0 1.5-1.4 2.1-2.2 2.8-.5.4-.8.9-.8 1.6"/><circle cx="12" cy="17.6" r=".8" fill="currentColor" stroke="none"/></svg>`
});
/** Піктограми, які мають «ніс» і можуть повертатися за курсом. */
const DIRECTIONAL_GLYPHS=new Set(['ua_fp1','ua_liutyi','ua_bars','ua_flamingo','ua_neptune','drone','jet_uav','molniya','banderol','cruise','missile','kab','recon','lancet','tac_avia','mig31','strat_avia']);
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
function iconHtml(key,label=''){
 const name=Object.prototype.hasOwnProperty.call(ICON_SVGS,key)?key:'general';
 return `<span class="air-icon air-icon-${name}" aria-hidden="true"${label?` title="${escapeHTML(label)}"`:''}>${ICON_SVGS[name]}</span>`;
}
function iconNode(key,label='',extraClass=''){
 const wrap=document.createElement('span');
 wrap.innerHTML=iconHtml(key,label);
 const node=wrap.firstElementChild;
 if(extraClass)node.classList.add(...extraClass.split(/\s+/).filter(Boolean));
 return node;
}
if(typeof module!=='undefined')module.exports={ICON_SVGS,DIRECTIONAL_GLYPHS};
