'use strict';
(()=>{
const monitor=parent!==window;
const $=s=>document.querySelector(s),clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const send=(cmd,data={})=>window.webkit?.messageHandlers.stage.postMessage({cmd,...data});
const set=(el,v)=>{if(el.textContent!==v)el.textContent=v};
const fmt=t=>[Math.floor(t/60),Math.floor(t%60)].map(n=>String(Math.max(0,n)).padStart(2,'0')).join(':');
const mixer=new ThemeMixer($('#planes'),$('#mixBase'),$('#intrusion'),monitor);
const artwork=new Map(),loading=new Set();
let rows=[],design={},info={},previous,flashTimer,flashTrack,flashUntil=0,lastArt;
const strobe=$('#strobe');
function hideFlash(){
  if(!flashTimer&&strobe.hidden)return;
  clearTimeout(flashTimer);flashTimer=null;flashTrack=null;
  strobe.hidden=true;
}
function effect(p){
  if(p.name==='black'){
    $('#blackout').hidden=false;
    mixer.reset();
  }
  hideFlash();
}
function pulse(p){
  if(!p.playing||!p.loop||p.blackout||!design.fx||!design.intensity||p.mix===0||document.hidden){
    hideFlash();return;
  }
  if(flashTrack!==p.track||p.stamp>=flashUntil)hideFlash();
  const flash=p.loopFlash;
  if(!flash||!/^#[0-9a-f]{6}$/i.test(flash.color)||!Number.isFinite(flash.ms))return;
  hideFlash();
  const span=clamp(flash.ms,12,92);
  flashTrack=p.track;flashUntil=p.stamp+span;
  strobe.style.backgroundColor=flash.color;
  strobe.hidden=false;
  // Timer only extinguishes the pulse. No ticker can continue after signal loss.
  flashTimer=setTimeout(hideFlash,span);
}
function preload({slot,id,src}){
  if(!src||!id)return;
  const old=artwork.get(slot);
  if(old?.id===id&&old.src===src)return;
  const img=new Image();
  artwork.set(slot,{id,src,img});
  img.onload=()=>{
    if(!previous||artwork.get(slot)?.img!==img||previous.blackout||!$('#blackout').hidden)return;
    sampleBackdrop.revision++;
    // Refresh the actual deck, even if its lyrics are currently on the other side.
    if((info.slot===slot&&info.artId===id)||
       previous.blend?.scenes?.some(v=>v.slot===slot&&v.artId===id)){
      paint(previous,true);
      if(design.colorMode==='auto'&&design.showLyrics!==false)drawVerse(previous,rows,design);
    }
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
const hasSong=()=>info.loaded??!!info.title;
const showTrack=()=>design.trackInfo===true&&!design.privacy;
function heading(){
  const body=document.body;
  const fit=design.back==='album'&&info.cover&&design.albumFit;
  design.sideArt=design.back==='vinyl'||!!fit;
  setSceneTone(body,design);
  setSceneMode(body,design.back,design);
  body.classList.toggle('manual-ink',design.colorMode==='manual');
  body.classList.toggle('auto-ink',design.colorMode==='auto');
  body.style.setProperty('--cover-ink',design.current);
  body.style.setProperty('--next-ink',design.upcoming);
  body.style.setProperty('--echo-ink',design.sung);
  const badge=showTrack()&&!fit?info.cover:'';
  $('#art').hidden=!badge;
  if(lastArt!==badge){
    lastArt=badge;
    $('#art').style.backgroundImage=badge?'url("'+badge+'")':'none';
  }
  const title=showTrack()?info.title||'':'',artist=showTrack()?info.artist||'':'';
  set($('header b'),title);set($('header span'),artist);
  set($('#idle h1'),title);set($('#idle p'),artist);
}
function scene(v,p){
  const art=!design.privacy&&artwork.get(v.slot);
  const current=art&&v.artId&&art.id===v.artId&&art.img.complete&&art.img.naturalWidth?art:null;
  const custom=v.mode==='custom'?info.custom:null;
  const missing=(v.mode==='album'&&!current)||(v.mode==='custom'&&!custom);
  const mode=missing?'static':v.mode;
  return {...v,mode,id:v.track+'|'+mode,stamp:p.stamp,hasSong:hasSong(),custom,art:current};
}
// Downsample the visible layers only when a caption changes or the scene
// needs a contrast check. No screen capture and no full-resolution readback.
let probe,planeProbe,customImage;
function thumbnail(){
  const c=document.createElement('canvas');
  c.width=36;c.height=20;
  return c.getContext('2d',{willReadFrequently:true});
}
function sampleBackdrop(design){
  const g=probe??=thumbnail(),u=planeProbe??=thumbnail();
  if(!g||!u)return null;
  const w=g.canvas.width,h=g.canvas.height;
  const fill=(c,color)=>{c.fillStyle=color;c.fillRect(0,0,w,h)};
  const draw=(image,cover=false)=>{
    if(!image||!(image.naturalWidth||image.width))return;
    if(!cover){u.drawImage(image,0,0,w,h);return}
    const iw=image.naturalWidth||image.width,ih=image.naturalHeight||image.height;
    const r=Math.max(innerWidth/iw,innerHeight/ih),sw=innerWidth/r,sh=innerHeight/r;
    u.drawImage(image,(iw-sw)/2,(ih-sh)/2,sw,sh,0,0,w,h);
  };
  const photo=(image,shade)=>{
    draw(image,true);
    fill(u,'rgba(2,3,6,'+shade+')');
  };
  const list=mixer.layers.filter(l=>!l.root.hidden&&l.view)
    .sort((a,b)=>Number(a.root.style.zIndex)-Number(b.root.style.zIndex));
  if(!list.length)return null;
  fill(g,'#000');
  for(const l of list){
    const n=l.nodes,art=l.view.art?.img;
    fill(u,'#000');
    if(l.mode==='custom'||l.mode==='album'||l.mode==='vinyl'){
      if(l.mode==='custom'&&l.view.custom&&customImage?.src!==l.view.custom){
        customImage=new Image();
        customImage.onload=()=>{sampleBackdrop.revision++};
        customImage.src=l.view.custom;
      }
      const image=l.mode==='custom'?customImage:art;
      if(image?.naturalWidth)photo(image,.16);
      if(!n.resonance.hidden)draw(n.resonance);
    }else if(l.mode!=='black'){
      draw(n.dust.style.display==='block'?n.dust:n.sky);
      if(l.mode==='psy')fill(u,'rgba(4,2,17,.46)');
      if(l.mode==='ascii')fill(u,'rgba(0,0,0,.25)');
    }
    if(art&&!n.mixArt.hidden){
      u.save();u.globalAlpha=Number(n.mixArt.style.opacity||1);
      draw(art,true);fill(u,'rgba(2,3,6,.16)');u.restore();
    }
    g.save();
    g.globalCompositeOperation=l.root.style.mixBlendMode==='exclusion'?'exclusion':'source-over';
    g.globalAlpha=Number(l.root.style.opacity||1);
    g.drawImage(u.canvas,0,0);g.restore();
  }
  const data=g.getImageData(0,0,w,h).data;
  const lin=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
  const values=[],ktv=design.style==='ktv';
  const right=design.sideArt?17:design.style==='cut'?24:33;
  const gain=(Number($('#backdrop').style.opacity||1))*
    (Number(mixer.host.style.filter.match(/brightness\(([\d.]+)/)?.[1])||1);
  const component=x=>lin(Math.min(1,x*gain/255));
  for(let y=ktv?12:5;y<(ktv?18:15);y++){
    for(let x=3;x<right;x++){
      const i=(y*w+x)*4;
      values.push(.2126*component(data[i])+.7152*component(data[i+1])+.0722*component(data[i+2]));
    }
  }
  values.sort((a,b)=>a-b);
  return values[Math.floor(values.length/2)];
}
sampleBackdrop.revision=0;
window.sampleLyricBackdrop=sampleBackdrop;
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
  if(p.design){
    if(p.design.privacy&&!design.privacy){
      artwork.clear();
      mixer.reset(); // Discard both a dissolving sleeve and any frozen mix frame.
      sampleBackdrop.revision++;
    }
    design=p.design;
  }
  if(p.info){
    info=p.info;
    if(info.artId&&!design.privacy){
      if(info.cover)preload({slot:info.slot,id:info.artId,src:info.cover});
      else if(artwork.get(info.slot)?.id===info.artId)info.cover=artwork.get(info.slot).src;
    }
  }
  if(!design.back)return;
  if(p.info||p.design)heading();
  $('#blackout').hidden=!p.blackout;
  pulse(p);
  if(p.blackout){mixer.reset();return}
  const wait=!hasSong();
  const lyrics=design.showLyrics!==false;
  $('#verse').hidden=!lyrics;
  $('#idle').hidden=!showTrack()||!lyrics||wait||!!rows.length;
  $('#waiting').hidden=monitor||!wait;
  $('header').hidden=!showTrack()||wait||(lyrics&&!rows.length);
  $('footer').hidden=design.clean||wait||!p.duration;
  if(!design.clean){
    set($('#now'),fmt(p.time));set($('#end'),fmt(Math.round(p.duration)));
    $('#progress').style.transform='scaleX('+clamp(p.time/(p.duration||Infinity),0,1)+')';
  }
  const mix=String(p.mix??1);
  $('#screen').style.setProperty('--mix',mix);
  $('#backdrop').style.opacity=mix;
  paint(p,!!p.design||!!p.info);
  drawVerse(p,lyrics?rows:null,design);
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
