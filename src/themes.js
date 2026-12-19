'use strict';

// The two displays receive one resolved theme from the control window. Cache
// the random draw on the loaded track so a scratch, tempo edit or mixer cut
// cannot reroll it. Preloaded decks only draw when they first reach the mix.
const automaticTheme=()=>prefs.back==='genre'||prefs.back==='random';
const generatedThemes=['mesh','ascii','warp','tunnel','static','trance','psy','bubble','crush','peach','jelly'];
const paperTheme=mode=>mode==='trance'||mode==='peach';
let lastRandom='',liveTheme='static';
function themeFor(d){
  if(!automaticTheme())return prefs.back;
  if(!d.title)return 'static';
  if(!d.visual || d.visual.title!==d.title)d.visual={title:d.title};
  const state=d.visual;
  if(prefs.back==='random'){
    if(!state.choice){
      const choices=d.cover?[...generatedThemes,'vinyl']:generatedThemes;
      const pool=choices.filter(name=>name!==lastRandom);
      state.choice=pool[Math.floor(Math.random()*pool.length)];
    }
    lastRandom=state.choice;
    return state.choice;
  }
  // Prefer tagged genre. Use original tempo rather than the pitch-shifted
  // deck tempo. A late local tag or image can refine the initial fallback.
  if(!state.tempo && (d.base||d.bpm))state.tempo=d.base||d.bpm;
  const bpm=d.base||state.tempo||0;
  const genre=(d.genre||'')+' '+(d.localGenre||'');
  const key=genre+'|'+bpm+'|'+!!d.cover;
  if(state.key===key)return state.back;
  state.key=key;
  let back;
  if(/hip.?hop|rap\b|trap|grime|drill|说唱|嘻哈|饶舌|饒舌/i.test(genre))back='ascii';
  else if(/\b(?:psy(?:chedelic)?[\s-]*trance|goa(?:[\s-]*trance)?|darkpsy|forest[\s-]*psy|full[\s-]*on[\s-]*psy|psy)\b|迷幻舞曲/i.test(genre))back='psy';
  else if(/trance|psychedel|迷幻/i.test(genre))back='trance';
  else if(/bubblegum|kawaii|city[ -]?pop|甜心|泡泡糖/i.test(genre))back='bubble';
  else if(/chiptune|8[ -]?bit|hyper[ -]?pop|k[ -]?pop|j[ -]?pop|韩流|韓流/i.test(genre))back='crush';
  else if(/dream[ -]?pop|bedroom[ -]?pop|soft[ -]?pop|bossa[ -]?nova|梦幻流行|夢幻流行/i.test(genre))back='peach';
  else if(/nu[ -]?disco|future[ -]?funk|french[ -]?house|dance[ -]?pop|新迪斯科/i.test(genre))back='jelly';
  else if(/techno|dubstep|hardstyle|drum.{1,6}bass|dnb|edm|hardcore|电音/i.test(genre))back='warp';
  else if(/house|dance|electro|garage|舞曲|电子/i.test(genre))back=bpm>=132?'warp':'tunnel';
  else if(/metal|rock|punk|industrial|摇滚|重金属/i.test(genre))back='static';
  else if(/jazz|soul|r[ &]+n?[ &]*b\b|funk|disco|blues|爵士|放克/i.test(genre))back=d.cover?'vinyl':'mesh';
  else if(/ambient|classical|lo.?fi|folk|acoustic|轻音乐|民谣|古典/i.test(genre))back='mesh';
  else if(/pop|流行/i.test(genre))back=bpm>=124?'tunnel':'mesh';
  else back=bpm>=132?'warp':bpm>=118?'tunnel':bpm>=90?'ascii':'mesh';
  return state.back=back;
}
// Derive all three inks in the control window. Keep them stable within the
// theme, even as the spectrum, flashes and playhead change every frame.
const themeInks={
  static:{current:'#fff5ec',upcoming:'#ffaea0',sung:'#ff452f'},
  ascii: {current:'#fff8f3',upcoming:'#ffb5a4',sung:'#ff5339'},
  mesh:  {current:'#e5ffff',upcoming:'#8dcce5',sung:'#41ddeb'},
  tunnel:{current:'#e9f5ff',upcoming:'#96beff',sung:'#4d9eff'},
  warp:  {current:'#f5fbff',upcoming:'#9cd9fe',sung:'#56bcff'},
  psy:   {current:'#f5ffdc',upcoming:'#8aeae4',sung:'#ef78ff'},
  trance:{current:'#192721',upcoming:'#77442b',sung:'#c45524'},
  bubble:{current:'#fffaff',upcoming:'#e3d2ff',sung:'#ffa4de'},
  crush: {current:'#fff5fc',upcoming:'#ffd7d0',sung:'#ff77ac'},
  peach: {current:'#3e1437',upcoming:'#772e51',sung:'#993052'},
  jelly: {current:'#fff8fd',upcoming:'#ccecff',sung:'#ffb8ed'},
  black: {current:'#ffffff',upcoming:'#bec5d1',sung:'#8494b5'},
  vinyl: {current:'#f3f7fc',upcoming:'#b0c4df',sung:'#84a3d6'}
};
// Style automation is independent of the background and never changes a
// manually selected font. Retain per-deck choices through cue and scratch.
const fixedStyles=['flow','center','ktv','type','poem','cut','minimal','slogan'];
const automaticStyle=()=>['genre','energy','random'].includes(prefs.style);
let lastStyle='';
function lyricStyleFor(d){
  if(!automaticStyle())return prefs.style;
  if(!d.title)return 'flow';
  if(!d.look||d.look.key!==keyFor(d))d.look={key:keyFor(d)};
  const look=d.look;
  if(prefs.style==='random'){
    if(!look.choice){
      const choices=fixedStyles.filter(v=>v!==lastStyle);
      look.choice=choices[Math.floor(Math.random()*choices.length)];
    }
    return lastStyle=look.choice;
  }
  const genre=(d.genre||'')+' '+(d.localGenre||'');
  const byGenre=/hip.?hop|trap|rap\b|metal|rock|punk|嘻哈|说唱|摇滚/i.test(genre)?'cut':
    /classical|folk|古典|民谣/i.test(genre)?'poem':
    /ambient|jazz|氛围|爵士/i.test(genre)?'minimal':
    /ballad|抒情/i.test(genre)?'center':
    /disco|funk|breakbeat|放克/i.test(genre)?'type':
    /techno|psy|trance|house|dance|electro|edm|舞曲|电子/i.test(genre)?'center':'flow';
  if(prefs.style!=='energy'||!d.wave?.length)return byGenre;
  // The local decoder measures 25 bins per second. Resolve at line boundaries
  // only, using a window around each cue to ignore isolated drum hits.
  const time=d.time+d.offset*.001;
  const n=activeCueIndex(d.rows,time);
  if(n<0)return look.energy||byGenre;
  if(look.row===d.rows[n]&&look.wave===d.wave)return look.energy;
  const start=Math.floor((d.rows[n].start-d.offset*.001)*25);
  let sum=0,hits=0,count=0;
  for(let i=Math.max(0,start-30);i<Math.min(d.wave.length,start+70);i++){
    sum+=d.wave[i];hits+=d.attack?.[i]||0;count++;
  }
  const energy=sum/count,impact=hits/count;
  look.row=d.rows[n];look.wave=d.wave;
  return look.energy=!count?byGenre:energy<.23?'minimal':energy<.4?'center':
    energy>.65&&impact>.18?'cut':energy>.58?'type':'flow';
}
// The default is attached to the song, independent of scene selection and
// composition lock. Keep manual overrides local to the current scene.
function colorBase(mode=prefs.colorMode){
  const source=mode==='manual'?prefs.manualBase||'cover':mode;
  return source==='auto'?'cover':source;
}
function artworkFor(d){
  return d.cover&&d.palette||null;
}
function mixColor(a,b,t){
  if(a===b||t===0)return a;
  if(t===1)return b;
  const x=parseInt(a.slice(1),16),y=parseInt(b.slice(1),16);
  // Interpolate in linear light to retain ink contrast during a mix.
  const channel=shift=>{
    const u=((x>>shift)&255)/255,v=((y>>shift)&255)/255;
    const linear=n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4;
    const m=linear(u)*(1-t)+linear(v)*t;
    return Math.round(255*(m<=.0031308?12.92*m:1.055*m**(1/2.4)-.055)).toString(16).padStart(2,'0');
  };
  return '#'+channel(16)+channel(8)+channel(0);
}
function mixSwatches(a,b,t){
  const result={};
  for(const k of Object.keys(a))result[k]=mixColor(a[k],b[k],t);
  return result;
}
const artSets=new WeakMap();
function artSet(palette){
  if(!palette)return null;
  if(!artSets.has(palette)){
    const colors=artColorsFor(palette);
    artSets.set(palette,{colors,spectrum:albumSpectrum(palette),dark:readableInk(palette),light:readableInk(palette,true)});
  }
  return artSets.get(palette);
}
let mixColors=null,shownSet=null;
function stageSet(d,blend,channels=decks){
  const single=artSet(artworkFor(d));
  if(!blend)return single;
  const a=artSet(artworkFor(channels[blend.a])),b=artSet(artworkFor(channels[blend.b]));
  if(!a||!b||a===b)return single;
  if(mixColors?.a!==a||mixColors.b!==b)mixColors={a,b,steps:[]};
  // Follow the actual measured share, never the rapid A/B exposure changes.
  const step=Math.round(blend.mix*48),t=step/48;
  return mixColors.steps[step]??={
    colors:mixSwatches(a.colors,b.colors,t),
    spectrum:a.spectrum.map((h,i)=>mixColor(h,b.spectrum[i],t)),
    dark:mixSwatches(a.dark,b.dark,t),
    light:mixSwatches(a.light,b.light,t)
  };
}
function visibleSet(d){
  return shownSet?.deck===d&&shownSet.source===artworkFor(d)?shownSet.value:artSet(artworkFor(d));
}
function suggestedInk(d,mode=prefs.colorMode,set=visibleSet(d)){
  if(colorBase(mode)==='cover'&&set)return paperTheme(liveTheme)?set.light:set.dark;
  const image=colorBase(mode)==='cover'&&liveTheme==='custom'?customPalette:null;
  if(image)return readableInk(image,false);
  return themeInks[liveTheme]||(liveTheme==='album'?themeInks.static:themeInks.black);
}
function manualInk(){
  if(!paperTheme(liveTheme))return prefs;
  return prefs.paperColors??={...themeInks.trance};
}
function displayInk(d,set=visibleSet(d),style=lyricStyleFor(d)){
  if(prefs.colorMode==='manual'){
    const {current,upcoming,sung}=manualInk();
    return {current,upcoming,sung};
  }
  if(style==='ktv'){
    if(colorBase()==='cover'&&set){
      const c=set.colors;
      return {current:mixColor(c.shadow,c.primary,.34),upcoming:c.highlight,sung:c.accent};
    }
    return {current:'#104dff',upcoming:'#ffffff',sung:'#ffffff'};
  }
  return suggestedInk(d,prefs.colorMode,set);
}

// Pick once in the controller. Neither WebView rolls its own effects.
// A short loss of the meter or a crossfader bounce is still the same mix.
const textEffects=['slice','rgb','echo','bounce'];
const mixEffects=['fade','intrusion','rgb','tape','cut','add','exclusion'];
const chooseOther=(pool,last)=>{
  const options=pool.filter(x=>x!==last);
  return options[Math.floor(Math.random()*options.length)];
};
let previousTextFX='',previousMixFX='',activeMixChoice=null;
function lyricEffectFor(d){
  if(prefs.lyricFX!=='random')return prefs.lyricFX;
  if(!d.title)return 'off';
  const key=sceneTrack(d);
  if(d.motionChoice?.key!==key){
    const value=chooseOther(textEffects,previousTextFX);
    previousTextFX=value;
    d.motionChoice={key,value};
  }
  return d.motionChoice.value;
}
function byGenre(d){
  const genre=(d.genre||'')+' '+(d.localGenre||'');
  if(/hip.?hop|rap\b|trap|drill|grime|嘻哈|说唱|饒舌|饶舌/i.test(genre))return 'intrusion';
  if(/trance|goa|psychedel|迷幻/i.test(genre))return 'exclusion';
  if(/rock|metal|punk|hardcore|hardstyle|摇滚|重金属/i.test(genre))return 'cut';
  if(/r[ &]+n?[ &]*b\b|soul|funk|jazz|lo.?fi|disco|放克|爵士/i.test(genre))return 'tape';
  if(/house|garage|dance|pop|舞曲|流行/i.test(genre))return 'add';
  if(/ambient|classical|folk|acoustic|ballad|民谣|古典|轻音乐|抒情/i.test(genre))return 'fade';
  if(!genre.trim()&&!d.bpm&&!d.base)return 'fade';
  return ({hiphop:'intrusion',electronic:'rgb',pop:'add',soft:'fade'})[profile(d)]||'fade';
}
function mixEffectFor(blend,channels,ms){
  const option=prefs.mixFX;
  if(option!=='genre'&&option!=='random'){
    activeMixChoice=null;
    return option;
  }
  if(!blend){
    if(activeMixChoice&&ms-activeMixChoice.seen>650)activeMixChoice=null;
    return activeMixChoice?.effect||'fade';
  }
  const incoming=channels[blend.b];
  const key=[sceneTrack(channels[blend.a]),sceneTrack(incoming)].sort().join('|');
  const item=activeMixChoice;
  if(!item||item.key!==key||item.option!==option||ms<item.seen||
    (ms-item.seen>650&&blend.clock<.01)){
    const effect=option==='random'?chooseOther(mixEffects,previousMixFX):byGenre(incoming);
    previousMixFX=effect;
    activeMixChoice={key,option,effect,seen:ms};
  }
  activeMixChoice.seen=ms;
  return activeMixChoice.effect;
}
