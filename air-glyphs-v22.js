'use strict';
const ICON_SVGS=Object.freeze({
 sound_on:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3z"/><path d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></svg>`,
 sound_off:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3zM16 9l5 6m0-6-5 6"/></svg>`,
 mixed:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 14H4L12 3z"></path><path d="M12 9v4"></path><circle cx="12" cy="16.5" r=".9" fill="currentColor" stroke="none"></circle></svg>`,
 general:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17v-5a5 5 0 0 1 10 0v5z" fill="currentColor" fill-opacity=".20"/><path d="M6 17h12v3H6z" fill="currentColor" fill-opacity=".12"/><path d="M12 2v2.5M3 6l2 2M21 6l-2 2M2 12h2M20 12h2"/><path d="M10 14v-2a2 2 0 0 1 2-2" stroke="currentColor" stroke-opacity=".85"/></svg>`,
 drone:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="8" r="2.4"></circle><circle cx="17" cy="8" r="2.4"></circle><circle cx="7" cy="16" r="2.4"></circle><circle cx="17" cy="16" r="2.4"></circle><path d="M9 8h6M7 10.4V13.6M17 10.4V13.6M9 16h6"></path><rect x="10" y="10" width="4" height="4" rx="1.1"></rect></svg>`,
 fpv:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6.5" cy="7.5" r="2.2"></circle><circle cx="17.5" cy="7.5" r="2.2"></circle><circle cx="6.5" cy="16.5" r="2.2"></circle><circle cx="17.5" cy="16.5" r="2.2"></circle><path d="M8.5 9 12 12l3.5-3M8.5 15 12 12l3.5 3"></path><circle cx="12" cy="12" r="2"></circle></svg>`,
 jet_uav:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 13.2 21 12l-6.2 4.1-.8 3.2-2.4-2.1-3 .8 1.6-3.3L3 13.2Z"></path><path d="m10.8 11 2.4-5.3 1.7 4.8"></path></svg>`,
 molniya:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"></circle><path d="M13.2 5.8 9 12h3l-1.2 6.2L15 12h-3l1.2-6.2Z" fill="currentColor" fill-opacity=".12"></path><path d="M13.2 5.8 9 12h3l-1.2 6.2L15 12h-3l1.2-6.2Z"></path></svg>`,
 banderol:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="7" width="14" height="10" rx="2"></rect><path d="M9 7v10"></path><path d="M5 10h14"></path><path d="M12 10v7"></path></svg>`,
 missile:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.8 4.5c2.7 1.1 4.6 3 5.7 5.7l-4.1 4.1-5.7-5.7 4.1-4.1Z"></path><path d="M10.7 8.6 6.2 13.1"></path><path d="m8.6 15.3-1.9 1.9"></path><path d="m5.9 12.4 1.7 1.7"></path><path d="M14.7 9.3 18 6"></path><path d="M6.2 17.8 4 20l2.6-.6L6 16.8Z" fill="currentColor" fill-opacity=".14"></path></svg>`,
 ballistic:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 17c1.7-5.2 5.4-8.4 11.2-10"></path><path d="m14.2 5.4 2.8 1.5-2.2 2.2"></path><path d="M15.8 12.2c0 3.3-2.4 6.1-5.8 6.8"></path><circle cx="9" cy="19" r="2.2"></circle></svg>`,
 kab:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h3"></path><path d="M14.5 7.2 18 4.4"></path><path d="M8 8.5c0-2 1.6-3.5 3.6-3.5h.8A5.6 5.6 0 0 1 18 10.6c0 4.3-2.7 7.9-6 9.4-3.3-1.5-6-5.1-6-9.4A2.7 2.7 0 0 1 8 8.5Z"></path><path d="M12 10.2v3.1"></path><circle cx="12" cy="16.4" r=".8" fill="currentColor" stroke="none"></circle></svg>`,
 clear:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.5 19 7v5.8c0 3.3-2.2 6.2-7 7.7-4.8-1.5-7-4.4-7-7.7V7l7-2.5Z"></path><path d="m8.8 12.4 2.1 2.1 4.4-4.7"></path></svg>`,
 unknown:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7"></circle><path d="M12 8.2a2.6 2.6 0 0 1 2.6 2.5c0 1.5-1.4 2.1-2.2 2.8-.5.4-.8.9-.8 1.6"></path><circle cx="12" cy="17.6" r=".8" fill="currentColor" stroke="none"></circle></svg>`
});
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
function iconHtml(key,label=''){
 const name=Object.prototype.hasOwnProperty.call(ICON_SVGS,key)?key:'general';
 return `<span class="air-icon air-icon-${name}" aria-hidden="true"${label?` title="${escapeHTML(label)}"`:''}>${ICON_SVGS[name]}</span>`;
}
function iconNode(key,label='',extraClass=''){
 const wrap=document.createElement('span');
 wrap.className=`air-icon-wrap${extraClass?' '+extraClass:''}`;
 wrap.innerHTML=iconHtml(key,label);
 const node=wrap.firstElementChild;
 if(extraClass)node.classList.add(...extraClass.split(/\s+/).filter(Boolean));
 return node;
}

window.AIR_MONITOR_ICON_NODE=iconNode;
