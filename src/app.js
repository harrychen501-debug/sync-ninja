'use strict';
let uid=0;
const replies=new Map();
function command(cmd,data={}){window.webkit?.messageHandlers.stage.postMessage({cmd,...data})}
function request(cmd,data={}){
  if(!window.webkit?.messageHandlers.stage)return Promise.resolve(false);
  return new Promise(resolve=>{const id=++uid;replies.set(id,resolve);command(cmd,{id,...data})});
}
window.fetchText=url=>url.startsWith('https://lrc.red/')?false:request('fetch',{url});

let live=true,local=track(-1),stage={open:false,full:false,screen:0},blackout=false;
let lastFade=-1e4,fadeForce=0,lastFrame=0,lastStats=-1e3,lastSend=0;
let lastRows=null,lastDesign='',lastInfo='',lastCover='',lastVisible=false,started=false,artRev=0;
let artSerial=0,artGeneration=1;
const waitingDecks=decks.map(d=>({...track(d.i),needsTitle:true}));
const current=()=>live?(decks[active].needsTitle?waitingDecks[active]:decks[active]):serato?stDecks[stActive]:local;
const allTracks=()=>live?decks:serato?stDecks:[local];
const monitor=$('#monitor');
function broadcast(value){
  if(stage.open)command('broadcast',{value});
  monitor.contentWindow?.postMessage({sync:value},'*');
}
function invalidate(){lastRows=null;lastInfo='';lastDesign='';lastStats=-1000}
function fmt(t){return [Math.floor(t/60),Math.floor(t%60)].map(n=>String(Math.max(0,n)).padStart(2,'0')).join(':')}
function describe(rows){
  const n=rows.filter(r=>r.words?.length>1).length;
  return n===0?t('逐行','Line sync'):n>=rows.length*.65?t('逐字','Word sync'):t('混合','Mixed sync')
}
function loopPeriod(d){
  if(!d.loop)return 0;
  if(d.a!=null&&d.b>d.a)return (d.b-d.a)*(d.base&&d.bpm?d.base/d.bpm:1);
  if(d.beats>0&&d.bpm>0)return 60*d.beats/d.bpm;
  return d.measured||0;
}
// Send a confirmed return on the same frame as its playhead and sleeve.
// A delayed deck change or an old position must never replay another hit.
function loopFlash(d,p,ms){
  const at=d.lastWrap;
  if(!at||d.shownWrap===at)return;
  d.shownWrap=at;
  if(!(live||d.remote&&d.synchronized)||!d.loop||!d.playing||p.blackout||
      !prefs.fx||!prefs.intensity||!d.title||p.mix<=0||ms-at>135)return;
  const period=loopPeriod(d);
  // Use the actual deck's primary swatch, even under a custom ink, theme,
  // or two-deck palette. Never borrow a sleeve from the other side.
  const color=artSet(artworkFor(d))?.colors.primary||artDirection(d,null).accent;
  p.loopFlash={color,ms:period>0?clamp(period*320,12,92):60};
}
function scrub(d,ms,speed){
  d.scratchAt=ms; d.scratchSpeed=clamp(speed,-6,6);
}
function faderChanged(ms,change){
  const residual=fadeForce*Math.exp(-Math.max(0,ms-lastFade)/110);
  fadeForce=clamp(residual+Math.abs(change)*3,0,1);lastFade=ms
}
function setDeck(n){
  if(active===n)return;
  active=n;candidate=-1;faderChanged(performance.now(),.25);invalidate();
  if(decks[n].title&&!decks[n].key&&decks[n].duration)syncTrack(decks[n]);
}
function blackoutToggle(){
  blackout=!blackout;if(blackout)broadcast({name:'black'});
  $('#resume').hidden=!blackout;$('#black').textContent=blackout?t('恢复舞台  X','Restore stage  X'):t('舞台黑屏  X','Blackout  X');invalidate()
}
$('#resume').onclick=blackoutToggle;
$('#black').onclick=()=>{blackoutToggle();closeDrawer()};
function mode(useDjay,useSerato=false){
  selectSerato(useSerato);
  resetDeckBlend();live=useDjay;fadeForce=0;
  if(live||serato)request('play',{value:false});
  if(live){
    recoveryDeck=null;recoveryNext=0;
    setDeck(chooseDeck(performance.now()));for(const d of decks)if(d.title)syncTrack(d)
  }
  $('#play').hidden=$('#seek').hidden=$('#returnLive').hidden=live||serato;
  $('#decks').hidden=!live&&!serato;refreshArt()
}
async function chooseSong(){
  const meta=await request('pickSong');if(!meta)return;
  if(meta.error){toast(t('无法播放此音频文件','Could not play this audio file'));return}
  local.token++;clearTrackMedia(local);local=Object.assign(track(-1),meta);
  $('#seek').max=local.duration;
  closeDrawer();mode(false);syncTrack(local);togglePlayer(true)
}
async function togglePlayer(playing){
  const ok=await request('play',{value:playing});
  if(!ok)toast(t('未能开始播放','Could not start playback'))
}
$('#play').onclick=()=>togglePlayer(!local.playing);
$('#seek').oninput=e=>{local.time=+e.target.value;command('seek',{time:local.time})};
$('#useSerato').onclick=()=>{
  if(serato&&stRemote==='failed')selectSerato(false);
  mode(false,true)
};
$('#decks').onchange=e=>{if(serato){stLocked=+e.target.value;followSerato(performance.now(),true);lastStats=-1e3;return}locked=+e.target.value;candidate=-1;setDeck(chooseDeck(performance.now(),true))};
for(const id of ['pickSong','openSong','startLocal'])$('#'+id).onclick=chooseSong;
$('#returnLive').onclick=()=>mode(true);$('#useLive').onclick=()=>mode(true);
const requests=new Map();let serial=0;
function clearTrackMedia(d){
  d.rhythm=null;
  requests.delete(d.mediaToken);
  Object.assign(d,{mediaToken:0,visual:null,look:null,motionChoice:null,palette:null,artImage:null,motion:null,scratchAt:0,cueAt:0,rew:0,rewAt:0,pushes:0,surge:0,embedded:false,genre:'',localGenre:'',fileName:'',linked:false,wave:null,attack:null,bass:null,lowShare:null,lowRMS:null,voice:null,found:false,hasMeter:false,cover:'',mediaPending:false,coverPending:false,sidecar:null,embeddedRows:null,manual:false,credit:'',accent:''});
}
function matchFile(d){
  d.rhythm=null;
  if((d.source==='Sidecar'||d.source==='Embedded')&&!d.manual){
    d.rows=[];d.source='';d.sidecar=d.embeddedRows=null;d.state='';lookupLyrics(d)
  }
  requests.delete(d.mediaToken);
  Object.assign(d,{mediaToken:++serial,palette:null,artImage:null,embedded:false,wave:null,bass:null,lowShare:null,lowRMS:null,voice:null,attack:null,fileName:'',linked:false,found:false,mediaPending:true,coverPending:false,sidecar:null,cover:'',localGenre:'',embeddedRows:null,accent:''});
  requests.set(serial,d);
  command('media',{token:serial,title:d.title,artist:d.artist,album:d.album,duration:d.duration,key:keyFor(d),local:d.i===-1,...(d.serato?{seratoDeck:d.i,seratoStart:d.started,seratoEntryID:d.entryID}:{})});
}
function mediaUpdate(v){
  const d=requests.get(v.token);
  if(!d||v.token!==d.mediaToken)return;
  d.found=v.found;d.linked=!!v.linked;
  if(v.name)d.fileName=v.name;
  if(v.genre)d.localGenre=v.genre;
  if(v.cover){d.embedded=true;setCover(d,v.cover)}
  if(v.sidecar||v.timedTags){
    if(v.sidecar){
      try{const file=parseLyrics(v.sidecar);if(file.length)d.sidecar=file}catch{}
    }
    if(v.timedTags&&!d.sidecar?.length){
      let best=0;
      for(const text of v.timedTags){
        let rows;
        try{rows=parseLyrics(text)}catch{continue}
        if(!rows?.length)continue;
        const score=rows.length+rows.filter(r=>r.words?.length>1).length*2;
        if(score>best){d.embeddedRows=rows;best=score}
      }
    }
    const file=localLyrics(d);
    if(file&&file.rows!==d.rows&&!d.manual&&!d.waitCache){d.token++;useResult(d,file,false)}
  }
  if((v.name||!v.found)&&!d.embedded)onlineCover(d);
  if(v.done){
    d.mediaPending=false;requests.delete(v.token);
    if(v.wave?.length){
      d.wave=v.wave;d.attack=v.attack;d.bass=v.bass;d.lowShare=v.lowShare;d.lowRMS=v.lowRMS;
      if(v.rhythm)d.rhythm=decodeRhythm(v.rhythm);
    }
  }
  lastStats=-1e3;
}
async function onlineCover(d){
  const identity=d.mediaToken;
  if(!prefs.artwork||!d.artist||d.embedded||!d.title||d.coverPending)return;
  d.coverPending=true;
  try{
    const cover=await request('artwork',{title:d.title,artist:d.artist,album:d.album,duration:d.duration});
    if(d.mediaToken===identity&&!d.embedded&&prefs.artwork&&typeof cover==='string')setCover(d,cover);
  }finally{
    if(d.mediaToken===identity)d.coverPending=false;
  }
}
function syncTrack(d){
  if(!d.title||d.needsTitle||d.i>=0&&(d.serato?!serato:(!live||!connected())))return;
  const key=keyFor(d);
  if(d.key===key)return;
  d.key=key;d.offset=0;d.manual=false;d.rows=[];d.credit='';d.source='';
  matchFile(d);lookupLyrics(d)
}
function localLyrics(d){
  if(d.sidecar?.length)return {source:'Sidecar',rows:d.sidecar};
  if(d.embeddedRows?.length)return {source:'Embedded',rows:d.embeddedRows};
  return null;
}
async function lookupLyrics(d){
  const token=++d.token,key=keyFor(d);
  const valid=()=>token===d.token&&key===keyFor(d);
  d.state='searching';d.waitCache=true;
  const raw=await request('cache',{key});
  if(!valid())return;
  d.waitCache=false;
  let old;
  if(raw)try{old=JSON.parse(raw)}catch{}
  if(Array.isArray(old?.rows))old.rows=cleanCachedCues(old.rows);
  if(old?.rows?.length){
    d.offset=+old.offset||0;d.manual=!!old.manual||old.source==='Local';
    if(d.manual){useResult(d,old,false);return}
  }
  const file=localLyrics(d);if(file){useResult(d,file,false);return}
  if(old?.rows?.length&&old.source!=='Sidecar'&&old.source!=='Embedded'){useResult(d,old,false);return}
  if(!prefs.online){d.state='off';return}
  if(d.mediaPending)await new Promise(resolve=>setTimeout(resolve,260));
  if(!valid()||!prefs.online)return;
  try{
    const [res]=await lookup({title:d.title,artist:d.artist,album:d.album,duration:d.duration});if(!valid())return;
    if(!res)d.state='none';else useResult(d,res,true)
  }catch{if(valid())d.state='offline'}
}
function useResult(d,result,saveIt){
  d.rows=result.rows;d.source=result.source;d.credit=result.credit||'';d.state='';
  if(saveIt)saveTrack(d);
}
function saveTrack(d){
  if(d.title&&d.rows.length&&keyFor(d)===d.key)request('store',{key:keyFor(d),value:JSON.stringify({rows:d.rows,source:d.source,manual:d.manual,credit:d.credit,offset:d.offset})}).then(ok=>{if(!ok)toast(t('歌词未能保存到本机','Could not save lyrics on this Mac'))})
}
function updateOffset(){const v=current().offset;assign($('#value'),(v>0?'+':'')+v+' ms')}
function offsetBy(ms){
  const d=current();if(!d.rows.length)return;
  d.offset=ms?clamp(d.offset+ms,-60000,60000):0;updateOffset();
  const key=d.key,token=d.token;clearTimeout(d.offsetTimer);
  d.offsetTimer=setTimeout(()=>{if(d.key===key&&token===d.token)saveTrack(d)},220)
}
$$('[data-ms]').forEach(el=>el.onclick=()=>offsetBy(+el.dataset.ms));
function hash(s){
  let n=2166136261;
  for(let i=0;i<s.length;i++)n=Math.imul(n^s.charCodeAt(i),16777619);
  return n>>>0
}
function seedFor(d){return prefs.locked?prefs.lockSeed:(d.title?hash(d.title+d.artist):0)}
function profile(d){
  const genre=d.genre||d.localGenre||'';
  if(/hip.?hop|rap\b|trap|说唱|嘻哈|饶舌|饒舌/i.test(genre))return 'hiphop';
  if(/dance|house|electro|techno|trance|drum.{1,6}bass|dubstep|edm|电子|舞曲/i.test(genre))return 'electronic';
  if(/jazz|folk|ambient|classical|acoustic|民谣|古典|轻音乐/i.test(genre))return 'soft';
  return d.bpm&&d.bpm<76?'soft':d.bpm>=128?'electronic':'pop'
}
// Pre-decode a cued deck in both stage contexts. A freshly opened window
// receives the full payload once before any references can be sent to it.
function warmArt(d){
  if(prefs.privacy||!d.cover||d.artGeneration===artGeneration)return;
  d.artGeneration=artGeneration;
  broadcast({warm:{slot:d.i,id:d.artId,src:d.cover}});
}
function refreshArt(){
  artGeneration++;
  standbyDesk.resend();
  invalidate();
  for(const d of allTracks())if(d!==current()&&d.cover)warmArt(d);
}
async function imagePalette(img,valid){
  try {await img.decode()} catch {if(!img.naturalWidth)return null}
  if(!valid())return null;
  const size=144,c=document.createElement('canvas');c.width=c.height=size;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  if(!ctx)return null;
  ctx.imageSmoothingEnabled=false;
  // Some WK image loaders deliver a decoded image before its pixels are
  // available to a background canvas. Never commit an empty or stale read.
  for(const delay of [0,25,90,250]){
    if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
    if(!valid())return null;
    ctx.drawImage(img,0,0,size,size);
    const pixels=ctx.getImageData(0,0,size,size).data;
    if(pixels.some((v,i)=>i%4===3&&v))return albumPalette(pixels);
  }
  return null;
}
function setCover(d,cover){
  if(d.cover===cover&&d.palette)return;
  d.cover=cover;d.palette=null;d.accent='';d.artId=++artSerial;d.artGeneration=0;d.artImage=null;
  if(!cover)return;
  const img=d.artImage=new Image(),token=d.mediaToken;
  if(d!==current()&&allTracks().includes(d))warmArt(d);
  img.src=cover;
  const valid=()=>d.artImage===img&&d.mediaToken===token;
  imagePalette(img,valid).then(palette=>{
    if(!palette||!valid())return;
    d.palette=palette;d.accent=palette.current;
    if(d===current())showColors();
  });
}
function setCustomImage(src){
  custom=src;customPalette=null;
  const rev=++customRev;
  if(!src)return;
  const img=new Image();img.src=src;
  imagePalette(img,()=>customRev===rev).then(palette=>{
    if(customRev!==rev)return;
    customPalette=palette;
    if(liveTheme==='custom')showColors();
  });
}
function artDirection(d,set){
  const seed=seedFor(d);
  const artColors=set?.colors||null;
  const colors=['#7db2f4','#6d88ca','#8ed8d6','#b7a6e9','#9ccaf1'];
  const accent=artColors?.accent||(d.title?colors[(seed>>>0)%colors.length]:'#83b1ef');
  return {seed,profile:profile(d),accent,artColors,spectrum:artColors?set.spectrum:null,
    palette:artColors?[artColors.primary,artColors.secondary,artColors.accent]:null};
}
// Stage privacy also applies to the monitor. Keep titles and file information
// on the operator side, including the floating lyrics control.
function stageMode(mode){return prefs.privacy&&mode==='album'?'static':mode}
function showTrack(){return prefs.trackInfo===true&&!prefs.privacy}
const filteredIntros=new WeakMap();
function stageCues(d){
  if(!d.rows?.length||showTrack())return d.rows;
  const saved=filteredIntros.get(d);
  if(saved?.source===d.rows&&saved.title===d.title&&saved.artist===d.artist&&saved.album===d.album)return saved.rows;
  const rows=withoutIntroCredits(d.rows,d);
  filteredIntros.set(d,{source:d.rows,title:d.title,artist:d.artist,album:d.album,rows});
  return rows;
}
function styleState(d,set=visibleSet(d),mixFX=prefs.mixFX,lyricFX=lyricEffectFor(d)){
  const style=lyricStyleFor(d),art=artDirection(d,set);
  const {branding,glow,...appearance}=prefs;
  return {...appearance,...displayInk(d,set,style),style,mixFX,lyricFX,back:stageMode(liveTheme),
    coverTones:true,trackInfo:showTrack(),mixCovers:prefs.mixCovers&&!prefs.privacy,
    lyricPalette:prefs.colorMode==='auto'?artSet(artworkFor(d))?.spectrum:null,
    phraseTempo:style==='slogan'?(d.base||Math.round(d.bpm)||0):0,fontRev,...art};
}
// Each deck owns a visual clock, theme and palette, even if its lyrics are
// not leading. A cover is only a texture reference. Never send its bytes at
// frame rate, and never run the lead deck's motion integrator twice.
function sceneTrack(d){
  return d.i+'/'+hash(JSON.stringify([d.title,d.artist,d.entryID??null]));
}
function scenePacket(d,lead,frame,ms){
  const {clock,travel,flow,flight,bpm,phase,energy,level,kick,attack,scratch,scratchDir,wrap,cue,fade}=
    d===lead?frame:signalFor(d,ms);
  return {slot:d.i,track:sceneTrack(d),artId:d.cover&&!prefs.privacy?d.artId:0,mode:stageMode(themeFor(d)),
    time:d.time,playing:d.playing,loop:d.loop,clock,travel,flow,flight,bpm,phase,energy,level,kick,
    attack,scratch,scratchDir,wrap,cue,fade,filter:live?d.filter||0:0,
    ...artDirection(d,artSet(artworkFor(d)))};
}
function frame(ms){
  if(!started||ms-lastFrame<(lightingClock||glowDesk.sync?0:10)||ms<=lastFrame)return;
  lastFrame=ms;
  const link=connected();
  if(live&&link){const now=performance.now();suspendDjay(now);recoverDjay(now);setDeck(chooseDeck(ms))}
  if(lastOnline&&!link)suspendDjay();
  if(serato)advanceSerato(ms);
  const d=current(),ok=!live||link&&hasPosition(d);
  if(themeFor(d)!==liveTheme)applyPrefs();
  const standby=standbyDesk.begin(d,link);
  const p={stamp:ms,time:d.time,lyricTime:d.time+d.offset*.001,duration:d.duration,loop:d.loop&&ok,playing:d.playing&&ok,standby,blackout,...signalFor(d,ms)};
  const lyricFX=lyricEffectFor(d);
  if(live&&ok&&prefs.fx&&prefs.showLyrics&&prefs.intensity>0&&lyricStyleFor(d)!=='ktv'&&['auto','echo'].includes(lyricFX)){
    const echo=echoFor(d);if(echo)p.echo=echo;
  }
  p.filter=live&&prefs.fx&&prefs.intensity>0?d.filter:0;
  // Lyric selection may lag a fader cut. The background follows the open
  // playing channels even while the lyric leader finishes a phrase.
  p.mix=1;
  if(live&&d.playing&&prefs.fx){
    let output=0;
    for(const deck of decks){
      if(!deck.playing||deck.suspended||deck.needsTitle)continue;
      const side=deck.i%2?cross:1-cross;
      output+=deck.line*deck.ext*Math.min(1,2*side);
    }
    p.mix=clamp(output,0,1);
  }
  const channels=serato?stDecks:decks, lead=serato?stActive:active;
  requestVoice(channels,ms,prefs.mixSource==='voice'&&(live&&link||seratoPairReady()));
  const performing=live||serato?channels.some(q=>q.playing&&!q.suspended&&q.title):p.playing;
  if(reportedPlayback!==performing){
    reportedPlayback=performing;command('playState',{playing:performing});
  }
  const mixer=seratoPairReady()?stMixer:null;
  const enabledMix=!standby&&ok&&(live||mixer)&&prefs.mixFX!=='off'&&prefs.fx&&prefs.intensity>0&&(prefs.back!=='black'||(prefs.mixCovers&&!prefs.privacy));
  const blend=enabledMix?deckBlend(channels,lead,cross,ms,prefs.mixSource,mixer?.weights):null;
  if(!enabledMix&&blendPair)resetDeckBlend();
  const pin=serato?stLocked:locked;
  if(blend&&(pin<0||blend.a===lead||blend.b===lead)){
    const a=channels[blend.a],b=channels[blend.b];
    if(stageMode(prefs.back)!=='album'||(a.cover&&b.cover)){
      for(const other of [a,b])if(other!==d)warmArt(other);
      p.blend={...blend,scenes:[scenePacket(a,d,p,ms),scenePacket(b,d,p,ms)]};
    }
  }
  // A handoff may change the lyric leader before the outgoing deck stops.
  // Keep deck identities independent of both the lyrics and late artwork.
  p.track=sceneTrack(d);
  strobeFrame(p,d,channels,mixer,ms);
  p.loaded=channels.map(q=>q?.title&&!q.needsTitle?sceneTrack(q):null);
  const set=stageSet(d,p.blend,channels),style=lyricStyleFor(d);
  if(shownSet?.deck!==d||shownSet.value!==set||shownSet.style!==style){
    shownSet={deck:d,source:artworkFor(d),value:set,style};
    showColors();
  }
  const rows=!ok||serato&&!d.synchronized?silentRows:stageCues(d);
  if(rows!==lastRows){p.rows=lastRows=rows}
  if(d.cover!==lastCover){
    lastCover=d.cover;artRev++;
    standbyDesk.updatePreview();
  }
  const info=[d.i,d.title,d.artist,d.artId,artRev,customRev,prefs.back==='custom',showTrack(),prefs.privacy].join('/');
  if(lastInfo!==info){
    lastInfo=info;liveInk=null;showColors();
    const cached=d.cover&&d.artGeneration===artGeneration;
    p.info={loaded:!!d.title,title:showTrack()?d.title:'',artist:showTrack()?d.artist:'',slot:d.i,
      artId:!prefs.privacy&&d.cover?d.artId:0,cover:cached||prefs.privacy?'':d.cover,
      custom:prefs.back==='custom'?custom:''};
    if(!prefs.privacy&&d.cover)d.artGeneration=artGeneration;
    const el=$('#cover'),art=d.cover?'url("'+d.cover+'")':'none';
    el.classList.toggle('no-art',!d.cover&&!!d.title);
    el.style.backgroundImage=d.title?art:'url("mark.svg")';
    $('#matchArt').hidden=!d.cover;$('#matchArt').style.backgroundImage=art;
  }
  const mixFX=mixEffectFor(p.blend,channels,ms);
  const design=styleState(d,set,mixFX,lyricFX),sig=JSON.stringify(design);
  if(sig!==lastDesign){lastDesign=sig;p.design=design}
  glowDesk.frame(p,design,d);
  if(ms-lastStats>65||link!==lastOnline||p.info||p.design||p.rows){status(d,p,ms,link,mixFX,lyricFX);lastStats=ms}
  if(standbyDesk.send(p)){lastOnline=link;lastVisible=p.blackout;return}
  logoDesk.frame(p);
  const activeFrame=p.playing||p.light||p.scratch||p.design||p.rows||p.info||p.brand||p.blackout!==lastVisible;
  lastVisible=p.blackout;
  if(activeFrame||ms-lastSend>=(!d.title?40:32)){broadcast(p);lastSend=ms}
  lastOnline=link;
}
function raf(ms){requestAnimationFrame(raf);frame(ms)}
function plot(canvas,arr,position,scope=false){
  const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
  const scale=Math.min(devicePixelRatio,2);
  if(canvas.width!==w*scale||canvas.height!==h*scale){canvas.width=w*scale;canvas.height=h*scale}
  const c=canvas.getContext('2d');c.setTransform(scale,0,0,scale,0,0);c.clearRect(0,0,w,h);
  const n=Math.max(1,Math.floor(w/4)),x=position*w;
  if(!arr?.length){
    c.fillStyle='#494c53';c.fillRect(0,h/2-1,w,2);c.fillStyle='#ff3028';c.fillRect(0,h/2-1,x,2);return;
  }
  c.lineWidth=2.15;c.lineCap='round';
  for(let i=0;i<n;i++){
    const start=Math.floor(i*arr.length/n),end=Math.max(start+1,Math.round((i+1)*arr.length/n));
    let v=0;for(let j=start;j<end;j++)if(arr[j]>v)v=arr[j];
    const px=i*w/n+1.5,bar=1+Math.pow(v,.72)*(h*(scope?.37:.44)-2);
    c.strokeStyle=px<=x?'#ff3028':'#c8cdd4';
    c.beginPath();c.moveTo(px,h/2-bar);c.lineTo(px,h/2+bar);c.stroke()
  }
}
const labels={searching:'正在查找歌词…|Finding lyrics…',none:'未找到匹配，点击查找|No match, find lyrics',off:'点击导入歌词|Import lyrics',offline:'服务暂不可用，点击导入|Offline, import lyrics'};
let played=null,prevSource='',history=[];
function status(d,p,ms,link,mixFX,lyricFX){
  const has=!!d.title,visual=d.wave?.length>0,ready=live&&link;
  if(!$('#guide').hidden&&!$('#drawer').hidden)updateGuide();
  document.body.classList.toggle('connected',serato?remoteActive()||stDecks.some(x=>x.synchronized):ready&&!portError&&hasPosition(d));document.body.classList.toggle('error',live&&!!portError);
  $('#seratoDetails').hidden=!serato;$('#djayDetails').hidden=serato;
  $('#useSerato').classList.toggle('selected',serato);
  $('#pickSong').classList.toggle('selected',!serato&&!live);
  assign($('#osc span'),live?'djay':serato?'Serato DJ Pro':t('本地歌曲','Local audio'));
  const state=portError?t('正在重试','Retrying'):link&&(d.needsTitle||!has)?t('等待曲名','Waiting for title'):
    link&&!d.suspended?t('已连接','Connected'):lastOSC?t('等待信号','Waiting for signal'):t('等待连接','Waiting');
  label($('#osc'),t('音频来源','Audio source')+' · '+(live?'djay '+state:serato?'Serato DJ Pro · '+seratoMessage(d):t('本地歌曲','Local audio')));
  assign($('#oscState'),state);$('#useLive').classList.toggle('selected',live);
  const issue=portError?t('端口 10000 暂不可用，正在自动重试。请关闭占用端口的接收器。','Retrying port 10000. Close any other receiver using this port.'):lastOSC&&!link?t('信号中断，保留曲目并等待 djay 恢复发送。','Signal interrupted. Waiting for djay to resume.'):link&&d.suspended?t('正在等待唱盘的播放位置。','Waiting for the deck position.'):link&&(!has||d.needsTitle)?t('正在匹配当前曲目。多盘同时播放时，等待 djay 确认曲名。','Matching track. With multiple decks playing, waiting for titles from djay.'):'';
  assign($('#issue'),issue);$('#issue').hidden=!issue;
  $('#intro').hidden=!standbyDesk.prompt;
  assign($('#welcome'),ready?t('等待载入歌曲','Waiting for a track'):portError?t('OSC 端口不可用','OSC port unavailable'):t('连接 djay Pro','Connect djay Pro'));
  assign($('#connectText'),ready?t('在 djay 播放歌曲，系统将自动识别。','Play a track in djay for automatic recognition.'):portError?issue:t('在「设置 → 高级」中启用 OSC，发送到 127.0.0.1:10000','Settings → Advanced → OSC · 127.0.0.1:10000'));
  if(serato){
    assign($('#welcome'),remoteActive()?t('等待载入歌曲','Waiting for a track'):stOnline?t('连接 Serato','Connect Serato'):t('打开 Serato DJ Pro','Open Serato DJ Pro'));
    assign($('#connectText'),stOnline?remoteHint():t('打开 Serato DJ Pro 5 并载入歌曲。','Open Serato DJ Pro 5 and load a track.'));
  }
  assign($('#title'),d.title||t('未在播放','Not playing'));
  assign($('#artists'),d.artist||(!live?d.name||'':ready?'Deck '+deckName(active):'djay Pro'));
  $('#byline').title=[d.title,d.artist,d.album].filter(Boolean).join(' · ');
  if(d.rows.length&&(d.syncRows!==d.rows||d.syncLang!==prefs.lang)){
    d.syncRows=d.rows;d.syncText=describe(d.rows);d.syncLang=prefs.lang;
  }
  const src=d.rows.length?(d.source==='Embedded'?t('内嵌','Embedded'):d.source==='Sidecar'||d.source==='Local'?t('本地','Local'):d.source)+' · '+d.syncText:has?tr(labels[d.state]||'查找歌词|Find lyrics'):t('等待曲目信息','Waiting for a track');
  assign($('#source'),src);$('#source').title=d.credit?src+' · '+d.credit:src;
  $('#find').disabled=!has;
  for(const el of $$('[data-ms]'))el.disabled=!d.rows.length;
  $('#decks').options[0].textContent=(live&&vocalLeader?t('人声','Vocals'):t('自动','Auto'))+((ready||serato)&&has?' · '+deckName(d.i):'');
  $('#decks').value=serato?stLocked:locked;
  const shares=live?djayShares(ms,prefs.mixSource==='level'?p.blend:null):seratoShares();
  renderDeckbar(live||serato?allTracks():[],d,shares);
  publishMini(d,p,link,shares);
  const missing=has&&!prefs.privacy&&!d.cover&&coverMode();
  const artworkStatus=d.embedded?t('内嵌封面','Embedded cover'):d.cover?t('在线封面','Online art'):
    (d.mediaPending&&!d.fileName||prefs.artwork&&d.coverPending)?t('查找封面…','Finding cover…'):t('未找到封面','No artwork');
  const tip=tr($('#cover').dataset.tip)+(has?' · '+artworkStatus:'');
  if($('#cover').title!==tip)label($('#cover'),tip);
  const visualName=automaticTheme()&&has?$('#back option[value="'+liveTheme+'"]')?.textContent:'';
  assign($('#visualNote'),standbyDesk.note()||(prefs.privacy?t('DJ 隐私模式','DJ privacy'):missing?artworkStatus:visualName||''));
  if(played!==d.playing){played=d.playing;icon($('#play'),played?'pause':'play')}
  if(!live&&!serato&&!$('#seek').matches(':active'))$('#seek').value=d.time;
  assign($('#now'),has&&(!live||hasPosition(d))&&(!serato||d.synchronized)?fmt(d.time):'--:--');assign($('#end'),d.duration?fmt(Math.round(d.duration)):'--:--');
  assign($('#bpm'),(d.bpm>0?String(Math.round(d.bpm)):'—')+' BPM');
  updateOffset();
  const progress=clamp(d.time/(d.duration||Infinity),0,1);
  plot($('#wave'),d.wave,progress);
  const signalId=d.mediaToken+'-'+d.title;
  if(prevSource!==signalId){history=[];prevSource=signalId}
  if(d.hasMeter){history.push(p.energy);if(history.length>90)history.shift()}
  if(!$('#motion').hidden){
    const data=visual?d.wave.slice(Math.max(0,Math.floor(d.time*25)-40),Math.floor(d.time*25)+40):history;
    plot($('#scope'),data,visual?Math.min(40,Math.floor(d.time*25))/(data.length||1):1,true);
    assign($('#signal'),visual?t('原文件音频分析','Original file analysis'):d.hasMeter?t('djay 实时电平','Live djay level'):d.mediaPending?t('正在分析音频…','Analyzing audio…'):d.bpm?t('曲目节拍','Track beat'):t('等待音频','Waiting for audio'));
    const genre=d.genre||d.localGenre;
    assign($('#genre'),genre||(!has?'—':d.bpm?t('按速度适配','Tempo-based'):t('通用','General')));
    assign($('#bassLabel'),visual?t('低频重拍','Bass hit'):t('节拍','Beat'));
    assign($('#hitLabel'),p.echo?'djay FX':visual?t('高频瞬态','Transient'):t('电平突变','Level peak'));
    const fxName=p.echo?'echo':lyricFX==='auto'?
      (lyricStyleFor(d)==='ktv'?'off':({hiphop:'slice',pop:'bounce',soft:'echo',electronic:'rgb'})[profile(d)]):lyricFX;
    const effectOn=prefs.showLyrics&&fxName!=='off';
    assign($('#hitFX'),p.echo?'Echo · '+(+p.echo.beats.toFixed(3))+' '+t('拍','beats'):effectOn?$('#lyricFX option[value="'+fxName+'"]')?.textContent:t('画面响应','Visuals'));
    const length=loopPeriod(d);
    assign($('#loopTime'),length?(length>=1?+length.toFixed(2)+' s':Math.round(length*1000)+' ms'):
      prefs.strobeEnabled&&['auto','loop'].includes(prefs.strobeMode)?t('回跳爆闪','Strobe'):t('跟随时长','Loop length'));
    const blend=p.blend;
    const remoteMix=remoteActive()&&!!stMixer;
    const hasMixer=live||remoteMix,showMix=hasMixer&&prefs.mixFX!=='off';
    $('#mixRow').hidden=!hasMixer;
    $('#loopTime').parentElement.hidden=!(live||remoteActive());
    if(prefs.strobeEnabled)assign($('#strobeFeed'),strobeStatus(p));
    $('#scratchMap').hidden=!(live||remoteActive());
    $('#mixCoversRow').hidden=!showMix||prefs.privacy;
    $('#shareRow').hidden=$('#mixLabel').parentElement.hidden=!showMix;
    assign($('#mixSource option[value="level"]'),remoteMix?t('跟随推子','Fader balance'):t('跟随整体电平','Overall level'));
    assign($('#mixSource option[value="low"]'),remoteMix?t('原曲低频 × 推子','Bass × faders'):t('跟随低频','Low end'));
    let hint='';
    if(remoteMix&&showMix)hint=seratoBlendNote(ms,blend);
    else if(live&&showMix&&stageMode(prefs.back)==='album'&&blendPair&&!blend&&
      [blendPair.a,blendPair.b].some(ch=>!decks[ch.i].cover))
      hint=t('专辑封面主题需要两张封面。','The Album theme needs both covers.');
    else if(live&&showMix&&prefs.mixSource==='voice')hint=voiceMixNote(blend,false);
    else if(live&&showMix&&prefs.mixSource==='low'){
      const readyFiles=decks.filter(x=>x.title&&x.lowShare?.length);
      const lowMissing=!blend&&(!blendPair||[blendPair.a,blendPair.b].some(ch=>lowBandAt(decks[ch.i])==null||ms-decks[ch.i].at>500));
      hint=lowMissing&&(readyFiles.length<2||blendPair)?
        t('等待两盘原文件和播放位置 · 暂停混音特效','Waiting for both files and playheads · Mix FX paused'):
        t('原文件低频 × 通道电平与推子','Track bass × channel levels and faders');
    }
    if(blend&&!prefs.privacy&&prefs.mixCovers&&prefs.back!=='album'&&blend.scenes.some(q=>!q.artId))
      hint=t('封面未齐，继续使用当前主题。','Missing artwork. Mixing live themes.');
    $('#mixNote').hidden=!hint;
    assign($('#mixNote'),hint);
    const continuous=['fade','add','exclusion'].includes(mixFX);
    assign($('#shareLabel'),continuous?t('混合比例','Mix ratio'):t('时长分配','Screen time'));
    const autoMix=['genre','random'].includes(prefs.mixFX);
    const currentFX=autoMix&&blend?$('#mixFX option[value="'+mixFX+'"]')?.textContent:'';
    const pct=blend?Math.round(blend.mix*100):0;
    assign($('#mixName'),currentFX||t('双盘混音','Deck blend'));
    assign($('#mixLabel'),blend?deckName(blend.a)+' '+(100-pct)+'% · '+deckName(blend.b)+' '+pct+'%':$('#mixFX').selectedOptions[0].textContent);
    const states=[p.kick>.32,!!p.echo||p.attack>.32,p.scratch>.07,d.loop,p.level>.20,!!blend];
    $$('.mapping').forEach((el,i)=>el.classList.toggle('active',prefs.fx&&prefs.intensity>0&&states[i]));
  }
  if(!$('#drawer').hidden&&!$('#files').hidden){
    assign($('#matchTitle'),d.title||t('未载入歌曲','No track loaded'));
    assign($('#matchAlbum'),d.album||'');$('#matchAlbum').hidden=!d.album;
    assign($('#matchInfo'),!d.title?t('载入歌曲后可关联原文件。','Load a track to link a file.'):d.fileName?
      [d.fileName,artworkStatus,
        visual?t('已读取波形','Waveform ready'):d.mediaPending?t('正在分析','Analyzing'):t('无波形','No waveform')].join(' · '):
      d.mediaPending?t('查找本地原文件…','Locating original…'):artworkStatus+' · '+t('未匹配到原文件，可手动关联。','No local match. You can link the original file.'));
    $('#linkFile').hidden=!(serato||live)||!has;$('#unlink').hidden=!(serato||live)||!d.linked;
  }
}
let searchId=0,searchTarget=null,searchKey='';
function closeDrawer(){
  if(!$('#drawer').hidden&&!$('#guide').hidden)endGuide();
  $('#drawer').hidden=$('#scrim').hidden=true;searchId++;$('#go').disabled=false;
  for(const e of $$('body>header,body>main,#deckbar,body>footer'))e.inert=false;
  document.activeElement?.blur()
}
function showDrawer(panel){
  $('#proActivation')?.removeAttribute('data-glow');
  if(panel!=='guide'&&!$('#drawer').hidden&&!$('#guide').hidden)endGuide();
  $('#drawer').classList.toggle('guiding',panel==='guide');
  if(panel==='search'&&!current().title){showDrawer('input');return}
  $('#drawer').hidden=$('#scrim').hidden=false;
  for(const e of $$('body>header,body>main,#deckbar,body>footer'))e.inert=true;
  for(const el of $$('#drawer>section'))el.hidden=el.id!==panel;
  $('#drawer').scrollTop=0;lastStats=-1000;
  if(panel==='files')readFolder();
  if(panel==='settings'){reportStage();renderUpdate();command('updateState')}
  if(panel!=='search')return;
  searchTarget=current();searchKey=keyFor(searchTarget);
  const d=searchTarget;
  $('#hits').replaceChildren();$('#qTitle').value=d.title;$('#qArtist').value=d.artist;
  assign($('#context'),t('选中的歌词将随歌曲保存在本机。','The selected lyrics will be saved for this track on this Mac.'));
  $('#qTitle').focus()
}
function applySelection(result){
  if(searchTarget!==current()||searchKey!==keyFor(searchTarget)){
    toast(t('曲目已变化，请重新选择','Track changed. Choose again.'));closeDrawer();return
  }
  const d=searchTarget;d.token++;d.offset=0;d.manual=true;d.waitCache=false;
  clearTimeout(d.autoTimer);if(!d.key){d.key=keyFor(d);matchFile(d)}
  useResult(d,result,true);closeDrawer()
}
$('#query').onsubmit=async e=>{
  e.preventDefault();
  const q={title:$('#qTitle').value.trim(),artist:$('#qArtist').value.trim(),duration:searchTarget.duration};
  if(!q.title)return;
  const n=++searchId,hits=$('#hits');$('#go').disabled=true;assign(hits,t('正在搜索…','Searching…'));
  try{
    const results=await lookup(q,true);
    if(n!==searchId)return;
    hits.replaceChildren();
    if(!results.length)assign(hits,t('没有找到同步歌词，请尝试原始歌名或导入文件。','No synced lyrics. Try the original title or import a file.'));
    for(const result of results){
      const button=document.createElement('button'),sub=document.createElement('small');
      button.textContent=[result.title,result.artist].filter(Boolean).join(' · ');
      sub.textContent=[result.source,describe(result.rows),result.duration?'~'+fmt(Math.round(result.duration)):'',result.credit].filter(Boolean).join('  ·  ');
      button.append(sub);button.onclick=()=>applySelection(result);hits.append(button)
    }
  }catch{if(n===searchId)assign(hits,t('服务暂不可用，请重试或导入本地歌词。','Service unavailable. Retry or import a file.'))}
  finally{if(n===searchId)$('#go').disabled=false}
};
$('#file').onclick=async()=>{
  const n=searchId,file=await request('open');if(!file||n!==searchId)return;
  let rows;try{rows=parseLyrics(file.text)}catch{}
  if(!rows?.length){assign($('#hits'),t('未识别到时间轴。请选择小于 4 MB 的同步歌词文件。','Choose timed lyrics under 4 MB.'));return}
  applySelection({source:'Local',rows})
};
async function readFolder(){
  const path=await request('folder');assign($('#folderPath'),path||t('音乐、下载、桌面及外接磁盘','Music, Downloads, Desktop and external drives'));$('#defaultFolder').disabled=!path
}
for(const [id,cmd] of [['defaultFolder','clearFolder'],['folder','chooseFolder']]){
  $('#'+id).onclick=async()=>{
    if(!await request(cmd))return;
    readFolder();for(const d of allTracks())if(d.title&&(live||serato))matchFile(d)
  }
}
for(const id of ['linkFile','unlink'])$('#'+id).onclick=async()=>{
  const d=current(),key=keyFor(d);
  if(await request(id,{key})&&key===keyFor(d))matchFile(d)
};
const menus={setup:'input',osc:'input',connection:'input',prefs:'settings',find:'search',source:'search',cover:'files',library:'files',byline:'files'};
for(const [id,panel] of Object.entries(menus))$('#'+id).onclick=()=>showDrawer(panel);
$('#copy').onclick=()=>{command('copy',{text:'127.0.0.1'});toast(t('已复制地址','Address copied'))};
$('#rebind').onclick=()=>{portError='';recoveryDeck=null;recoveryNext=0;command('restart');toast(t('正在重新监听','Restarting receiver'))};
$('.close').onclick=$('#scrim').onclick=closeDrawer;
$('#full').onclick=()=>command('full');
$('#showStage').onclick=()=>command('showStage');
$('#stageSwitch').onclick=()=>command('toggleStage');
$('#displays').onchange=e=>command('moveStage',{screen:+e.target.value});
async function reportStage(){
  assign($('#stageSwitch'),stage.open?t('隐藏舞台','Hide stage'):t('显示舞台','Show stage'));
  label($('#full'),stage.full?t('退出全屏 F','Exit full screen F'):t('舞台全屏 F','Full screen F'));
  const all=await request('displays');if(!Array.isArray(all))return;
  const el=$('#displays');el.replaceChildren();
  for(const entry of all)el.add(new Option(entry.name,entry.id));
  el.value=String(stage.screen)
}
let updateInfo={state:'idle'},reportedPlayback;
function renderUpdate(){
  const {state,version,detail,progress}=updateInfo;
  const percent=Number.isFinite(progress)&&progress>=0?' · '+progress+'%':'';
  const [action,caption,status]=({
    idle:['check',t('检查更新','Check for updates'),t('从 GitHub 获取正式版','Stable releases on GitHub')],
    checking:['cancel',t('取消','Cancel'),t('正在检查更新…','Checking for updates…')],
    latest:['check',t('重新检查','Check again'),t('已是最新版本','You’re up to date')],
    available:['install',t('更新并重启','Update & restart'),t('可更新至 ','Version ')+version+t('',' available')],
    downloading:['cancel',t('取消','Cancel'),t('正在下载 ','Downloading ')+version+percent],
    verifying:['',t('校验中','Verifying'),t('正在准备安装','Preparing update')+percent],
    ready:['restart',t('重启安装','Restart to install'),t('更新已就绪，重启会中断舞台','Ready. Restarting interrupts the stage.')],
    installing:['',t('更新中','Updating'),t('即将重启 SYNC NINJA','Restarting SYNC NINJA')],
    incompatible:['check',t('重新检查','Check again'),t('暂无适合这台 Mac 的新版','No compatible update for this Mac')],
    failed:['check',t('重试','Retry'),detail||t('更新未完成','Update failed')]
  })[state]||[];
  if(!caption)return;
  const btn=$('#updateButton'),bar=$('#updateProgress');
  btn.dataset.action=action;btn.disabled=!action;
  btn.classList.toggle('primary',['install','restart'].includes(action));
  assign(btn,caption);assign($('#updateText'),status);
  bar.hidden=!['downloading','verifying'].includes(state);
  if(percent)bar.value=progress;else bar.removeAttribute('value');
}
$('#updateButton').onclick=e=>{
  if(e.detail>1)return;
  const btn=e.currentTarget;
  if(!btn.disabled&&btn.dataset.action)command('updateAction',{action:btn.dataset.action});
};
$('#appInfo').onclick=()=>command('about');
$('#mini').onclick=()=>command('mini');
window.receive=(kind,arg)=>{
  if(kind==='glowState'){glowDesk.receive(arg);return}
  if(kind==='updateStatus'){updateInfo=arg;renderUpdate();return}
  if(kind==='updatePanel'){
    showDrawer('settings');
    $('#updateButton').scrollIntoView({block:'nearest'});return;
  }
  if(kind==='miniVisible'){miniVisible=!!arg;sentMini='';lastStats=-1000}
  if(kind==='miniAction')miniAction(arg);
  if(kind==='answer'){replies.get(arg[0])?.(arg[1]);replies.delete(arg[0])}
  if(kind==='startup'){
    if(arg.version)assign($('#appVersion'),arg.version);
    if(arg.developer)assign($('#appDeveloper'),arg.developer);
    if(arg.serato)mode(false,true);
    if(arg.guide)openGuide();
  }
  if(kind==='osc')ingest(arg);
  if(kind==='oscListening'){portError='';lastStats=-1e3}
  if(kind==='serato')seratoTracks(arg);
  if(kind==='seratoRemote'){
    seratoRemote(arg);
    if(serato&&!$('#drawer').hidden&&!$('#guide').hidden)updateGuide();
  }
  if(kind==='seratoTime')seratoTime(arg);
  if(kind==='media')mediaUpdate(arg);
  if(kind==='voice')receiveVoice(arg);
  if(kind==='player'&&!live&&!serato){local.time=arg.time;local.playing=arg.playing}
  if(kind==='error'){portError=arg;if(live)toast(t('OSC 监听中断，正在自动重试',arg))}
  if(kind==='tick'&&performance.now()-lastFrame>=(lightingClock||glowDesk.sync?0:21))frame(performance.now());
  if(kind==='stageReady'){refreshArt();if(stage.open)reloadFonts()}
  if(kind==='stageState'){
    const opened=!stage.open&&arg.open;
    stage=arg;reportStage();invalidate();if(opened){refreshArt();reloadFonts()}
  }
  if(kind==='blackout')blackoutToggle();
  if(kind==='toggleHold')standbyDesk.toggle();
  if(kind==='toggleLyrics')$('#showLyrics').click();
  if(kind==='menu'){closeDrawer();$('#'+arg)?.click()}
};
window.addEventListener('message',e=>{
  if(e.source!==monitor.contentWindow)return;
  if(e.data?.monitorReady){refreshArt();reloadFonts()}
  if(prefs.colorMode==='auto'&&e.data?.track===sceneTrack(current())){
    const ink=e.data.liveInk;
    if(ink===null||ink&&Object.keys(tones).every(k=>/^#[0-9a-f]{6}$/i.test(ink[k]))){
      liveInk=ink?{current:ink.current,upcoming:ink.upcoming,sung:ink.sung}:null;
      showColors();
    }
  }
});
monitor.addEventListener('load',refreshArt);
window.addEventListener('keydown',e=>{
  if(e.metaKey||e.altKey||e.ctrlKey)return;
  const code=e.key.toLowerCase();
  if(e.key==='Escape'){closeDrawer();return}
  if(e.target.tagName==='INPUT'&&e.target.type==='text')return;
  if(code==='x'&&!e.repeat){blackoutToggle();return}
  if(!$('#drawer').hidden)return;
  if(code==='['||code===']'){offsetBy(code==='['?-100:100);return}
  if(/INPUT|SELECT/.test(e.target.tagName)&&e.key.startsWith('Arrow'))return;
  if(!live&&!serato&&['ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault();command('seek',{time:local.time+(e.key==='ArrowLeft'?-5:5)});return
  }
  if(e.repeat)return;
  const target=({f:'full',h:'clean',l:'showLyrics',s:'hold'})[code]||(!live&&!serato&&code===' '?'play':null);
  if(target){e.preventDefault();$('#'+target).click()}
});
async function start(){
  try{
    const obj=JSON.parse(await request('pref')||'{}');
    Object.assign(prefs,obj);
    // The earlier default was an oblique display face. Keep new custom
    // selections, including explicit Smiley Sans choices made after this upgrade.
    if(obj.zhFontVersion!==1&&obj.zhFont==='Smiley Sans')prefs.zhFont='PingFang SC';
    prefs.zhFontVersion=1;
    // v1.2 kept the active light-paper inks in the dark palette slots.
    if(!obj.colorMode&&obj.back==='trance'){
      prefs.paperColors={current:prefs.current,upcoming:prefs.upcoming,sung:prefs.sung};
      Object.assign(prefs,obj.darkColors||themeInks.static);
    }
    // Old cover transitions were independent of the selected dual-deck effect.
    delete prefs.transition;
    prefs.trackInfo=obj.trackInfo===true;prefs.privacy=obj.privacy===true;
    if(!['level','low','voice'].includes(prefs.mixSource))prefs.mixSource='level';
    // The previous default always inserted two album covers. Start the new
    // mixer in Crossfade for that default. Other chosen effects stay selected.
    if(prefs.mixFX==='subtract')prefs.mixFX='exclusion';
    if(!['auto','random','off','kinetic',...textEffects].includes(prefs.lyricFX))prefs.lyricFX='auto';
    prefs.mixCovers=obj.mixCovers===true;
    if((obj.mixVersion!==2&&prefs.mixFX==='intrusion')||
       !Array.from($('#mixFX').options).some(o=>o.value===prefs.mixFX))prefs.mixFX='fade';
    prefs.mixVersion=2;
    delete prefs.seed;delete prefs.reduce;delete prefs.autoPalette;delete prefs.darkColors;
    // Older builds saved 'theme' on every scene change, even when a user
    // explicitly chose cover matching. Reset that inherited default once.
    if(obj.paletteVersion!==2||!['theme','manual','cover','auto'].includes(prefs.colorMode)){
      prefs.colorMode=prefs.manualBase='cover';
    }
    if(!['cover','theme','auto'].includes(prefs.manualBase))prefs.manualBase='cover';
    prefs.paletteVersion=2;delete prefs.lockPalette;delete prefs.lockAccent;
    if(!fixedStyles.includes(prefs.style)&&!automaticStyle())prefs.style='flow';
  }catch{}
  restoreStrobe();
  fonts=await request('fonts')||{};
  setCustomImage(await request('cache',{key:'studio-image'})||'');
  if(!custom&&prefs.back==='custom')prefs.back='static';
  await standbyDesk.load();
  glowDesk.load();
  localized();reloadFonts();started=true;command('ready');requestAnimationFrame(raf)
}
start();

// Send layout changes only. AppKit takes the original mouse event and owns
// the drag lifecycle; no JS mousemove loop or per-frame window repositioning.
function dragRegions(){
  const bounds=el=>{const {x,y,width,height}=el.getBoundingClientRect();return [x,y,width,height]};
  const regions=$('#drawer').hidden?[$('body>header'),$('#viewport')].map(bounds):[];
  command('regions',{regions,controls:$$('body>header button,#viewport button').map(bounds)});
}
const dragObserver=new ResizeObserver(dragRegions);
for(const el of $$('body>header,body>header button,#viewport,#viewport button,#intro,#drawer'))dragObserver.observe(el);
window.addEventListener('resize',dragRegions);
window.addEventListener('load',dragRegions);
