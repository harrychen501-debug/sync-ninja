'use strict';
(()=>{
const monitor=parent!==window;
const $=s=>document.querySelector(s),clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const send=(cmd,data={})=>window.webkit?.messageHandlers.stage.postMessage({cmd,...data});
const set=(el,v)=>{if(el.textContent!==v)el.textContent=v};
const fmt=t=>[Math.floor(t/60),Math.floor(t%60)].map(n=>String(Math.max(0,n)).padStart(2,'0')).join(':');
const mixer=new ThemeMixer($('#planes'),$('#mixBase'),$('#intrusion'),monitor);
const artwork=new Map(),loading=new Set();
let rows=[],design={},info={},previous,canFlash=false,flashTimer,lastArt;
const hideFlash=()=>{clearTimeout(flashTimer);$('#strobe').hidden=true};
function effect(p){
  if(p.name==='black'){
    $('#blackout').hidden=false;
    mixer.reset();
  }
  if(p.name==='stop'||p.name==='black'){canFlash=false;hideFlash();return}
  if(!design.fx||!design.intensity||!$('#blackout').hidden)return;
  if(p.name==='loop'&&canFlash&&!document.hidden&&!monitor){
    hideFlash();$('#strobe').hidden=false;flashTimer=setTimeout(hideFlash,clamp(p.period*270,18,80));
  }
}
function preload({slot,id,src}){
  if(!src||!id)return;
  const old=artwork.get(slot);
  if(old?.id===id&&old.src===src)return;
  const img=new Image();
  artwork.set(slot,{id,src,img});
  img.onload=()=>{
    if(!previous||artwork.get(slot)?.img!==img||previous.blackout||!$('#blackout').hidden)return;
    // Refresh the actual deck, even if its lyrics are currently on the other side.
    if((info.slot===slot&&info.artId===id)||
       previous.blend?.scenes?.some(v=>v.slot===slot&&v.artId===id))
      paint(previous,true);
  };
  img.src=src;
}
async function font(item){
  if(!item.data||!/^SN[a-f0-9]{20}$/.test(item.key))return;
  try {
    if(loading.has(item.key))return;loading.add(item.key);
    const face=new FontFace(item.key,'url(data:font/ttf;base64,'+item.data+')');
    await face.load();document.fonts.add(face);
    design.fontRev=(design.fontRev||0)+1;
    if(previous && design.showLyrics!==false)drawVerse(previous,rows,design);
  } catch {loading.delete(item.key)}
}
function heading(){
  const body=document.body;
  const fit=design.back==='album'&&info.cover&&design.albumFit;
  design.sideArt=design.back==='vinyl'||!!fit;
  setSceneTone(body,design);
  setSceneMode(body,design.back,design);
  body.classList.toggle('manual-ink',design.colorMode==='manual');
  body.style.setProperty('--cover-ink',design.current);
  body.style.setProperty('--next-ink',design.upcoming);
  body.style.setProperty('--echo-ink',design.sung);
  $('#art').hidden=!info.cover||!!fit;
  if(lastArt!==info.cover){
    lastArt=info.cover;
    $('#art').style.backgroundImage=info.cover?'url("'+info.cover+'")':'none';
  }
  set($('header b'),info.title||'');set($('header span'),info.artist||'');
  set($('#idle h1'),info.title||'');set($('#idle p'),info.artist||'');
}
function scene(v,p){
  const art=artwork.get(v.slot);
  const current=art&&v.artId&&art.id===v.artId&&art.img.complete&&art.img.naturalWidth?art:null;
  const custom=v.mode==='custom'?info.custom:null;
  const missing=(v.mode==='album'&&!current)||(v.mode==='custom'&&!custom);
  const mode=missing?'static':v.mode;
  return {...v,mode,id:v.track+'|'+mode,stamp:p.stamp,hasSong:!!info.title,custom,art:current};
}
function paint(p,force=false){
  if(p.blackout||!design.back)return;
  const pair=p.blend?.scenes;
  const valid=!!(pair&&pair.length===2&&pair[0].track!==pair[1].track&&
    pair.every((v,i)=>v.slot===(i?p.blend.b:p.blend.a)&&
      (!p.loaded||p.loaded[v.slot]===v.track)&&(v.mode!=='black'||design.mixCovers)));
  let duo=valid?pair.map(v=>scene(v,p)):null;
  // Only the explicit Album theme depends on two decoded sleeves. Other
  // scenes may use cover colors or an ASCII texture, but always remain scenes.
  if(duo&&pair.some((v,i)=>v.mode==='album'&&!duo[i].art))duo=null;
  let lead=duo?.find(v=>v.slot===info.slot);
  if(!lead){
    const {time,playing,loop,clock,travel,flow,flight,bpm,energy,level,kick,attack,scratch,
      scratchDir,wrap,cue,fade,filter}=p;
    const {seed,profile,accent,artColors,palette,spectrum}=design;
    lead=scene({slot:info.slot,track:p.track||[info.slot,info.title].join('/'),artId:info.artId,
      mode:design.back,time,playing,loop,clock,travel,flow,flight,bpm,energy,level,kick,attack,
      scratch,scratchDir,wrap,cue,fade,filter,seed,profile,accent,artColors,palette,spectrum},p);
  }
  mixer.update(lead,duo,p,design,force);
}
function sync(p){
  if(p.warm){preload(p.warm);return}
  if(p.font){font(p.font);return}
  if(p.name){effect(p);return}
  previous=p;
  if(p.rows)rows=p.rows;
  if(p.design)design=p.design;
  if(p.info){
    info=p.info;
    if(info.artId){
      if(info.cover)preload({slot:info.slot,id:info.artId,src:info.cover});
      else if(artwork.get(info.slot)?.id===info.artId)info.cover=artwork.get(info.slot).src;
    }
  }
  if(!design.back)return;
  if(p.info||p.design)heading();
  $('#blackout').hidden=!p.blackout;
  canFlash=p.loop&&p.playing&&!p.blackout&&design.fx&&design.intensity>0;
  if(!canFlash)hideFlash();
  if(p.blackout){mixer.reset();return}
  const wait=!info.title;
  const lyrics=design.showLyrics!==false;
  $('#verse').hidden=!lyrics;
  $('#idle').hidden=!lyrics||wait||!!rows.length;
  $('#waiting').hidden=monitor||!wait;
  $('header').hidden=design.clean||wait||!rows.length;
  $('footer').hidden=design.clean||wait||!p.duration;
  if(!design.clean){
    set($('#now'),fmt(p.time));set($('#end'),fmt(Math.round(p.duration)));
    $('#progress').style.transform='scaleX('+clamp(p.time/(p.duration||Infinity),0,1)+')';
  }
  drawVerse(p,lyrics?rows:null,design);
  const mix=String(p.mix??1);
  $('#screen').style.setProperty('--mix',mix);
  $('#backdrop').style.opacity=mix;
  paint(p,!!p.design||!!p.info);
}
window.addEventListener('resize',()=>{if(previous&&$('#blackout').hidden)paint(previous,true)});
window.addEventListener('visibilitychange',()=>{if(document.hidden)hideFlash()});
if(monitor){
  window.addEventListener('message',e=>{if(e.source===parent&&e.data?.sync)sync(e.data.sync)});
  parent.postMessage({monitorReady:true},'*');
}else{
  window.receive=(name,value)=>{if(name==='sync')sync(value)};
  window.addEventListener('keydown',e=>{
    if(e.metaKey||e.repeat)return;
    if(e.key.toLowerCase()==='x'){hideFlash();send('blackout')}
    if(e.key.toLowerCase()==='f')send('full');
    if(e.key.toLowerCase()==='l'&&!e.ctrlKey&&!e.altKey)send('toggleLyrics');
  });
  window.addEventListener('dblclick',()=>send('full'));
  send('stageReady');
}
})();
