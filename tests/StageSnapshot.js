const $=s=>document.querySelector(s);
const layers=Array.from(document.querySelectorAll('.plane:not([hidden])'));
const layerInfo=layers.map(l=>({
  mode:l.dataset.mode,slot:+l.dataset.slot,
  bridge:l.dataset.bridge||'',progress:Number(l.dataset.progress||0),blend:getComputedStyle(l).mixBlendMode,
  alpha:Number(getComputedStyle(l).opacity),z:Number(getComputedStyle(l).zIndex)||0,
  cover:!l.querySelector('.sn-picture').hidden&&!l.querySelector('.sn-image').hidden&&l.querySelector('.sn-image').style.backgroundImage!=='none',
  shader:!l.querySelector('.sn-generative').hidden,
  record:!l.querySelector('.sn-record').hidden,
  rotate:l.querySelector('.sn-groove').style.transform,
  tint:l.style.getPropertyValue('--art-primary')
})).sort((a,b)=>a.slot-b.slot);
const text=$('.vn-focus .vn-glyphs')?.textContent||'';
const box=$('#waiting').getBoundingClientRect();
const centered=Math.abs(box.x+box.width/2-innerWidth/2)<1&&Math.abs(box.y+box.height/2-innerHeight/2)<1;
return {standby:!$('#still').hidden,centered,showLogo:!$('#waiting').hidden,readyLogo:$('#waiting').naturalWidth>0,
  flashing:!$('#strobe').hidden||!$('#lightField').hidden||!$('#intrusion').hidden,
  liveMark:!!$('#liveMark')&&!$('#liveMark').hidden,
  dim:$('#backdrop').style.opacity,header:!$('header').hidden,idle:!$('#idle').hidden,idleTitle:$('#idle h1').textContent,
  timeline:!$('footer').hidden,lyrics:!$('#verse').hidden,black:!$('#blackout').hidden,rotate:layerInfo.find(l=>l.record)?.rotate||'',
  line:text,title:$('header b').textContent,text,hidden:!$('#planes').dataset.mix,mode:$('#planes').dataset.mix||'',
  layers:layerInfo,tip:getComputedStyle(document.body).getPropertyValue('--art-primary').trim()};
