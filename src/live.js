'use strict';
// Keep independent transports, especially for decks being cued in headphones.
const deckName=i=>'ABCD'[i];
function track(i) {
  return {i,title:'',artist:'',album:'',duration:0,bpm:0,playing:false,played:null,loop:false,beats:0,a:null,b:null,base:0,cover:'',
    filter:0,line:1,ext:1,meter:-300,time:0,at:0,rew:0,rewAt:0,phase:null,beat:0,loaded:false,
    key:'',token:0,rows:[],source:'',offset:0,state:'',lastChange:0,autoTimer:0};
}
const decks=[0,1,2,3].map(track);
let cross=.5,lastOSC=0,locked=-1,active=0,candidate=-1,candidateAt=0,portError='',lastOnline=false;
const connected=()=>lastOSC>0 && performance.now()-lastOSC<3000;
function keyFor(d){return JSON.stringify([d.title,d.artist,d.album,Math.round(d.duration)])}
// The vocal stem describes the mixer, not a detector of live singing.
function vocalGain(d){
  const v=d.stems?.vocals;
  if(v?.mute||v?.level===0||v?.audibleVolume===0)return 0;
  if(!v?.solo&&d.stems&&Object.values(d.stems).some(stem=>stem.solo))return 0;
  return v?.audibleVolume??v?.level??(v?.mute===0||v?.solo?1:null);
}
let vocalLeader=false;
const channelOut=d=>d.line*d.ext*(d.i%2?cross:1-cross);
const hasPosition=d=>!d.suspended&&!d.needsTitle;
// djay's level feed works even on a hot join, before any control moves.
// Use only fresh channel readings; paused or silent decks have no audio share.
function djayShares(ms,blend){
  if(!connected()||portError)return null;
  const rows=decks.filter(d=>d.title&&hasPosition(d)&&d.playing);
  if(rows.length<2||!rows.every(d=>d.hasMeter&&Number.isFinite(d.meterAt)&&ms-d.meterAt<500))return null;
  if(rows.length===2&&blend){
    const shares=[];
    shares[blend.b]=Math.round(100*blend.mix);
    shares[blend.a]=100-shares[blend.b];
    shares.basis='meters';
    return shares;
  }
  const weights=rows.map(d=>{
    const gain=channelOut(d);
    if(gain<.002||d.meter<=-65&&!(ms-d.lastSound<175))return 0;
    return gain*10**((d.envelope??d.meter)/20);
  });
  const sum=weights.reduce((a,b)=>a+b,0);
  if(!sum)return null;
  const shares=[];
  // Cumulative rounding keeps three- and four-deck totals at 100%.
  let running=0,previous=0;
  rows.forEach((d,k)=>{
    running+=weights[k];
    const pct=Math.round(100*running/sum);
    shares[d.i]=pct-previous;previous=pct;
  });
  shares.basis='meters';
  return shares;
}
function audibleLevel(d,ms){
  // The meter is pre-fader. Never let the headphone cue win with the line shut.
  if(!d.hasMeter||ms-d.meterAt>650)return 1;
  if(d.meter<=-65&&!(ms-d.lastSound<170))return 0;
  // Soft weighting and a short release keep the lead stable between syllables.
  return clamp(((d.envelope??d.meter)+62)/54,.08,1.12);
}
function chooseDeck(ms,immediate=false){
  vocalLeader=false;
  if(locked>=0){candidate=-1;return locked}
  const now=decks[active];
  const ready=decks.filter(d=>d.title&&hasPosition(d));
  const open=ready.filter(d=>d.playing&&channelOut(d)>.002);
  const heard=open.filter(d=>audibleLevel(d,ms)>0);
  const voices=heard.filter(d=>vocalGain(d)!==0);
  // If every vocal stem is off the DJ may be playing a karaoke instrumental.
  const list=voices.length?voices:heard.length?heard:open;
  if(!list.length){
    candidate=-1;
    if(now.title&&!hasPosition(now))return active;
    return (ready.includes(now)?now:ready[0]||now).i;
  }
  vocalLeader=voices.length>0&&heard.length>1&&heard.some(d=>vocalGain(d)!=null&&vocalGain(d)!==vocalGain(voices[0]));
  // A manual lock or closed channel always wins. In voice mode a loud
  // instrumental with a timed lyric cue cannot steal a measured vocal.
  const levels=typeof prefs!=='undefined'&&prefs.mixSource==='voice'&&heard.length>=2&&heard.every(d=>d.hasMeter&&ms-d.meterAt<=500)
    ?vocalBalance(heard,ms).levels:null;
  if(levels)vocalLeader=true;
  const weight=d=>levels?channelOut(d)*10**((d.envelope??d.meter)/20)*levels.get(d):
    channelOut(d)*(voices.length?vocalGain(d)??1:1)*(heard.length?audibleLevel(d,ms):1);
  const peak=Math.max(...list.map(weight));
  // The measured output must be material. A lyric line on a faint outgoing
  // channel does not override a clear handoff on the mixer.
  const singing=list.filter(d=>weight(d)>=peak*.30&&d.rows?.length&&activeCueIndex(d.rows,d.time+d.offset*.001)>=0);
  const options=!levels&&singing.length?singing:list;
  let best=options.includes(now)?now:options[0];
  for(const d of options)if(weight(d)>weight(best))best=d;
  if(immediate||!list.includes(now)||best===now){
    candidate=-1;return best.i;
  }
  if(options.includes(now)&&weight(best)<weight(now)*1.22){candidate=-1;return active}
  if(candidate!==best.i){candidate=best.i;candidateAt=ms}
  return ms-candidateAt>155?candidate:active;
}
function suspendDjay(staleAt){
  if(staleAt==null)recoveryDeck=null;
  let lost=false;
  for(const d of decks){
    if(!d.title||d.suspended)continue;
    if(staleAt!=null&&(!d.at||staleAt-d.at<3000))continue;
    lost=true;
    d.suspended={time:d.time,at:d.at,playing:d.playing};
    Object.assign(d,{playing:false,played:null,hasMeter:false,envelope:null,lastSound:null,
      lastWrap:0,measured:0,loopSpan:0,scratchAt:0,cueAt:0,rise:0,rew:0,pushes:0,phase:null});
  }
  if(!lost)return;
  candidate=-1;vocalLeader=false;
  if(live){resetDeckBlend();fadeForce=0;broadcast({name:'stop'});invalidate()}
}
function resumePosition(d,seconds,ms){
  const prev=d.suspended;
  if(!prev)return;
  const gap=(ms-prev.at)/1000,delta=seconds-prev.time;
  const rate=d.base>0&&d.bpm>0?d.bpm/d.base:1;
  const inLoop=d.loop&&d.a!=null&&d.b>d.a&&seconds>=d.a-.1&&seconds<=d.b+.1;
  const plausible=prev.at>0&&gap<90&&(!d.duration||seconds<d.duration+.5)&&
    (Math.abs(delta)<.6||Math.abs(delta-gap*rate)<.65+gap*.12||inLoop);
  if(!prev.confirmed&&!plausible)d.needsTitle=true;
  d.suspended=null;d.at=0;
  d.playing=d.played??(prev.playing&&Math.abs(delta)>.001);
  d.moving=ms;
}
function forgetSong(d){
  clearTimeout(d.autoTimer);clearTimeout(d.offsetTimer);
  const genre=d.genre;
  clearTrackMedia(d);
  Object.assign(d,{genre,key:'',state:'',source:'',rows:[],offset:0,artKey:'',looking:false,
    lastWrap:0,shownWrap:0,measured:0,loopSpan:0,waitCache:false,token:d.token+1});
}
function unloadDeck(d){
  forgetSong(d);
  const channel={line:d.line,ext:d.ext,filter:d.filter,lowEQ:d.lowEQ,token:d.token};
  for(const key of Object.keys(d))if(key!=='i')delete d[key];
  Object.assign(d,track(d.i),channel);
}
function echoFor(d){
  if(!d.playing || !d.effects || !(d.bpm>0))return null;
  const effect=Object.values(d.effects).find(s=>s.active&&/echo|delay/i.test(s.type||'')&&s.dryWet>0&&s.parameterIsStepped&&s.parameterSteppedValue>0);
  if(!effect)return null;
  const beats=effect.parameterSteppedValue;
  const position=d.phase!=null&&d.beat>0&&d.bar>0?
    (d.bar-1)*4+(d.beat-1)+d.phase:d.time*(d.base||d.bpm)/60;
  return {wet:effect.dryWet,beats,phase:((position/beats)%1+1)%1};
}
// djay sends transport continuously but may only send a title on load.
// NowPlaying contains ONE current song, with no deck number. Use it only
// when there is one advancing deck and the live timing agrees with the file.
let recoveryPending=false, recoveryNext=0, recoveryDeck=null, recoverySince=0, recoveryEpoch=0;
function recoveryTarget(now){
  let target=null;
  for(const d of decks){
    if(!d.at||d.suspended||now-d.at>440||!d.playing||d.played===false)continue;
    if(target)return null;
    target=d;
  }
  return target?.advancedAt&&now-target.advancedAt<270?target:null;
}
function recoverDjay(now){
  const d=recoveryTarget(now);
  if(!live||!d||d.title&&!d.needsTitle&&(!d.recovered||now-d.recovered.at>15000)){
    recoveryDeck=null;return;
  }
  if(recoveryDeck!==d){recoveryDeck=d;recoveryEpoch++;recoverySince=now;recoveryNext=now+320;return}
  if(recoveryPending||now<recoveryNext||now-recoverySince<320)return;
  const epoch=recoveryEpoch,token=d.token,sourceTitle=d.title,previous=d.recovered;
  recoveryNext=now+(previous?1450:620);
  recoveryPending=true;
  request('djayNowPlaying').then(meta=>{
    const stamp=performance.now();
    if(!meta?.title||!Number.isFinite(meta.duration)||meta.duration<=0||!Number.isFinite(meta.modified)||
       !live||!connected()||epoch!==recoveryEpoch||recoveryDeck!==d||recoveryTarget(stamp)!==d||d.token!==token||
       d.title!==sourceTitle||d.recovered!==previous||d.title&&!d.needsTitle&&!previous)return;
    const age=(Date.now()-meta.modified)/1000;
    if(age<-.5||d.time<-.5||d.time>meta.duration+1.2)return;
    // Do not attach the previous history entry while the next song is
    // starting. Allow for slower pitch, brief pauses and time rounding.
    if(age>Math.min(meta.duration*1.65+12,Math.max(0,d.time)*1.65+12))return;
    if(previous&&!d.needsTitle&&meta.modified<=previous.modified)return;
    if(!d.needsTitle&&!previous){
      if(d.duration&&Math.abs(d.duration-meta.duration)>1.25)return;
      if(d.artist&&meta.artist&&d.artist!==meta.artist)return;
      if(d.album&&meta.album&&d.album!==meta.album)return;
    }
    if(decks.some(other=>other!==d&&other.title===meta.title&&
        (!other.artist||!meta.artist||other.artist===meta.artist)))return;
    if(!d.needsTitle&&d.title===meta.title&&d.artist===meta.artist&&d.album===meta.album&&
        Math.abs(d.duration-meta.duration)<1.25)return;
    const preserve=!d.needsTitle&&!previous;
    forgetSong(d);
    if(!preserve){d.genre='';d.base=0}
    d.title=meta.title;d.artist=meta.artist||(preserve?d.artist:'');
    d.album=meta.album||(preserve?d.album:'');
    d.duration=preserve&&d.duration?d.duration:meta.duration;
    d.needsTitle=false;d.recovered={modified:meta.modified,at:stamp};
    setDeck(chooseDeck(stamp,true));
    syncTrack(d);invalidate();
  }).finally(()=>{recoveryPending=false});
}
function ingest(batch) {
  const ms=performance.now();
  if(!batch.length){if(live&&connected())setDeck(chooseDeck(ms));return}
  if(!batch.some(([address])=>/^\/djay\/(?:mixer\/crossfader|(?:mixer\/)?turntable[1-4]\/)/.test(address)))return;
  if(lastOSC)suspendDjay(connected()?ms:undefined);
  lastOSC=ms;portError='';
  const changed=new Set();
  for (const [address,v] of batch){
    if(address==='/djay/mixer/crossfader'&&Number.isFinite(+v)){if(live&&Math.abs(+v-cross)>.001)faderChanged(ms,+v-cross);cross=clamp(+v,0,1);continue}
    const match=address.match(/^\/djay\/(mixer\/)?turntable([1-4])\/(.+)$/);
    if(!match)continue;
    if(!match[3].startsWith('song/')&&!Number.isFinite(+v)&&!/^fx\/[1-3]\/type$/.test(match[3]))continue;
    const d=decks[+match[2]-1], name=match[3], show=live && active===d.i;
    if(match[1]){
      if(name==='eq/low')d.lowEQ=clamp(+v,-1,1);
      if(name==='eq/high')d.highEQ=clamp(+v,-1,1);
      if(name==='filter/position')d.filter=clamp(+v,-1,1);
      if(show&&name==='lineFader'&&Math.abs(d.line-v)>.001)faderChanged(ms,+v-d.line);
      if(show&&name==='externalLineFader'&&Math.abs(d.ext-v)>.001)faderChanged(ms,+v-d.ext);
      if(name==='lineFader')d.line=clamp(+v,0,1);
      if(name==='externalLineFader')d.ext=clamp(+v,0,1);
      if(name==='meter'){
        const old=d.meter,dt=ms-d.meterAt;
        const level=clamp(+v,-65,12);
        d.envelope=d.hasMeter&&dt>0&&dt<650?level+(d.envelope-level)*Math.exp(-dt/(level>d.envelope?70:185)):level;
        if(+v>-65)d.lastSound=ms;
        d.meter=+v;d.hasMeter=true;d.meterAt=ms;
        if(d.playing && old>-90 && +v-old>2 && +v>-48){d.rise=ms;d.surge=clamp((+v-old)/9,0,1)}
      }
      continue;
    }
    if(name.startsWith('neuralmix/')){
      const parts=name.split('/'),stem=parts[1],field=parts[2];
      if(['vocals','harmonic','drums','bass'].includes(stem)&&['mute','solo','level','audibleVolume'].includes(field)){
        const state=(d.stems??={})[stem]??={};
        state[field]=clamp(+v,0,field==='audibleVolume'?2:1);
      }
      continue;
    }
    if(name.startsWith('fx/')){
      const parts=name.split('/'),slot=parts[1],field=parts[2];
      if(['1','2','3'].includes(slot)&&['type','active','dryWet','parameterIsStepped','parameterSteppedValue'].includes(field)){
        const state=(d.effects??={})[slot]??={};
        state[field]=field==='type'?String(v).slice(0,70):+v;
      }
      continue;
    }
    if(name.startsWith('song/')){
      const key=name.slice(5);
      if(key==='title'&&d.recovered){
        if(String(v).trim()!==d.title){
          if(!d.recovered.artist)d.artist='';
          if(!d.recovered.album)d.album='';
          if(!d.recovered.duration)d.duration=0;
        }
        d.recovered=null;
      }else if(d.recovered&&['artist','album','duration'].includes(key)){
        d.recovered[key]=true;
      }
      if(key==='loaded'){
        if(!+v)unloadDeck(d);
        d.loaded=!!+v;changed.add(d);
      }else if(['title','artist','album','duration'].includes(key)){
        const value=key==='duration'?Math.max(+v||0,0):String(v).trim().slice(0,512);
        if(key==='title'&&value){
          if(d.suspended)d.suspended.confirmed=true;
          if(d.needsTitle){d.needsTitle=false;changed.add(d)}
        }
        if(value!==d[key]){
          d[key]=value;changed.add(d);
          // Invalidate old requests immediately, including same-title remixes.
          if(key==='title'||d.key&&keyFor(d)!==d.key)forgetSong(d);
        }
      }else if(key==='genre'){d.genre=String(v).trim().slice(0,90)}else if(key==='bpm'){d.base=clamp(+v||0,0,2000);if(!d.bpm)d.bpm=d.base}
      continue;
    }
    switch(name){
      case 'playback/playing': d.played=!!+v;d.playing=!d.suspended&&d.played;break;
      case 'playback/bpm': d.bpm=+v;break;
      case 'playback/bar':d.bar=+v;break;
      case 'playback/beat': d.beat=+v;break;
      case 'playback/phase': d.phase=clamp(+v,0,1);d.phaseAt=ms;break;
      case 'loop/inTime':d.a=+v;break;
      case 'loop/outTime':d.b=+v;break;
      case 'loop/beats': d.beats=+v;break;
      case 'loop/active':
        if(!+v){
          if(show&&d.loop)broadcast({name:'stop'});
          d.a=null;d.b=null;d.lastWrap=d.shownWrap=d.measured=d.loopSpan=0;
        }
        d.loop=!!+v;break;
      case 'playback/time': {
        if(!Number.isFinite(+v))break;
        resumePosition(d,+v,ms);
        const delta=+v-d.time, dt=(ms-d.at)/1000;
        const span=d.loop&&d.a!=null&&d.b>d.a?d.b-d.a:0;
        const tempo=d.base||d.bpm;
        const length=span||(d.loop&&d.beats>0&&tempo>0?60*d.beats/tempo:0);
        if(d.at && dt<.32){
          if(delta>.001&&delta<.65)d.advancedAt=ms;
          if(d.played===null) {
            if(Math.abs(delta)>.001){d.playing=true;d.moving=ms}
            else if(ms-(d.moving||0)>240)d.playing=false;
          }
          let wrapped=false;
          if(d.loop && d.playing){
            const rate=d.base&&d.bpm?d.bpm/d.base:1;
            // On a length change the preceding sample still belongs to
            // the old interval. Accept it only if it completes that cycle
            // and arrives near the start of the new one.
            const resized=length>0&&d.loopSpan>length*1.1&&delta<0&&
              Math.abs(dt*rate-delta-d.loopSpan)<=Math.min(.04,d.loopSpan*.22)&&
              (!span||Math.abs(d.a-d.loopIn)<.02&&+v>=d.a-.012&&+v<=d.a+span*.55);
            const inside=!span||d.time>=d.a-.012 && d.time<=d.b+.012 && +v>=d.a-.012 && +v<=d.b+.012;
            const crossing=span?d.time>=d.a+span*.45&&+v<=d.a+span*.55:true;
            // At short subdivisions, consecutive packets can straddle an
            // entire cycle yet show a positive delta. Require both bounds
            // and a full cycle of missing transport time to count that case.
            const skipped=span&&dt*rate>=span*.82&&Math.abs(dt*rate-delta-span)<span*.24;
            wrapped=!!resized||!!inside&&(length?
              (crossing&&delta<-.2*length&&-delta<=length+.012)||skipped:delta<-.025);
            if(wrapped){
              if(d.lastWrap&&ms>d.lastWrap+15)d.measured=(ms-d.lastWrap)/1000;
              d.lastWrap=ms;
            }
          }
          if(!wrapped && Math.abs(delta)>Math.max(.68,dt*5)){
            if(d.playing)d.cueAt=ms;
            d.rew=0;d.scratchAt=0;d.pushes=0;
          }else if(!wrapped && Math.abs(delta)>.0025){
            // Multiple samples distinguish a jog from a single seek. Continue
            // to follow the forward stroke after a pull-back, even on pause.
            const speed=delta/Math.max(dt,1/100);
            if(delta<0){
              d.rew=ms-d.rewAt<150?d.rew+1:1;d.rewAt=ms;
              if(d.rew>=2)scrub(d,ms,speed);
            }else{
              const fast=dt>.006&&speed>2.05*Math.max(1,d.base&&d.bpm?d.bpm/d.base:1);
              d.pushes=(!d.playing||fast)?(d.pushes||0)+1:0;
              if(d.pushes>=2 || (d.rew>=2&&ms-d.rewAt<115))scrub(d,ms,speed);
            }
          }else if(wrapped){
            d.rew=0;d.scratchAt=0;d.pushes=0;
          }
        }
        d.loopSpan=d.playing?length:0;d.loopIn=d.a;
        d.time=+v;d.at=ms;
      }break;
    }
  }
  // A full unload releases the pin, a reload in the same batch preserves it.
  if(locked>=0&&changed.has(decks[locked])&&!decks[locked].title&&!decks[locked].loaded)locked=-1;

  if(live)setDeck(chooseDeck(ms));
  for(const d of changed){
    clearTimeout(d.autoTimer);
    if(!d.title||!live||d.needsTitle)continue;
    // Do the lookup as soon as this OSC batch has a usable identity, including
    // a deck currently in cue. Only wait for incomplete metadata fragments.
    if(d.duration&&d.artist&&d.loaded)syncTrack(d);
    else d.autoTimer=setTimeout(()=>syncTrack(d),d.duration?35:180);
  }
}
