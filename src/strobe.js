'use strict';
// Lighting follows the audible transport, independently of the lyric pin,
// the current theme and the A/B visual transition. No autonomous flash timer.
let lightCursor=null,lightSequence=0,lightingClock=false;
function resetStrobe(){
  lightCursor=null;
  broadcast({name:'stop'});
}
function stopStrobe(){
  prefs.strobeEnabled=false;
  resetStrobe();
}
function lightingLead(channels,lead,mixer,ms){
  if(!live&&!serato)return lead.playing&&lead.title?lead:null;
  if(live&&(!connected()||portError))return null;
  let best=null,score=0;
  for(const q of channels){
    if(!q.title||!q.playing||q.needsTitle||q.suspended||!q.at||ms-q.at>500)continue;
    if(serato&&!q.synchronized)continue;
    const gain=live?channelOut(q)*audibleLevel(q,ms):mixer?mixer.weights[q.i]:q===lead?1:0;
    if(!(gain>.001))continue;
    // Keep a stable clock at the centre of an equal-power mix.
    const rank=gain*(lightCursor?.deck===q?1.16:q===lead?1.01:1);
    if(rank>score){best=q;score=rank}
  }
  return best;
}

function strobeStatus(p){
  if(p.blackout)return t('舞台已黑屏','Stage blacked out');
  const status=p.lightFeed;
  if(!status)return t('等待播放','Waiting for playback');
  const prefix=status.deck>=0?deckName(status.deck)+' · ':'';
  const labels={
    bands:t('原曲分频 · 5 ms','Audio bands · 5 ms'),
    phase:t('djay 节拍','djay beat grid'),
    tempo:t('按曲速估拍','Estimated from BPM'),
    level:t('电平突变','Level peaks'),
    needFile:t('需要匹配本地原曲','Local track required'),
    needBeat:t('等待有效节拍','Waiting for a beat'),
    loop:t('循环回跳','Loop returns'),
    needLoop:t('等待循环','Waiting for a loop'),
    unavailable:t('当前来源无循环信号','No loop signal on this source')
  };
  return prefix+labels[status.kind];
}

function lightBeat(q,ms,time){
  const bpm=q.bpm||q.base;
  const grid=time*(q.base||bpm||0)/60;
  if(live&&Number.isFinite(q.phase)&&ms-q.phaseAt<180){
    // OSC can deliver phase, beat number and bar in separate batches.
    // Unwrap the fresh phase near the transport so a late field can't fire twice.
    const phase=q.phase+Math.max(0,ms-q.phaseAt)*(bpm||0)/60000;
    const number=q.bar>0&&q.beat>0?(q.bar-1)*4+q.beat-1:Math.round(grid-phase);
    return {beat:number+phase,kind:'phase'};
  }
  return bpm>0?{beat:grid,kind:'tempo'}:null;
}
// Count beats across a genuine loop, even if that loop is shorter than a beat.
// A seek resets the anchor. Separate OSC bar/phase packets can straddle a
// downbeat, so unwrap each new fraction near the measured playhead advance.
function beatPosition(q,point,prev,step,age,jump,wrapped){
  if(!point||jump||prev.kind!==point.kind)return point?.beat;
  const tempo=q.base||q.bpm||0;
  let delta=step*tempo/60;
  if(wrapped){
    const span=q.a!=null&&q.b>q.a?(q.b-q.a)*tempo/60:q.beats;
    delta=span>0?delta+span:age*(q.bpm||tempo)/60000;
  }
  const estimate=prev.beat+delta;
  if(point.kind==='phase'&&!q.loop){
    return Math.round(estimate-point.beat)+point.beat;
  }
  return estimate;
}

function lightTime(q,ms){
  let time=Math.max(0,q.time);
  // Bridge the short gaps between OSC time packets. Never free-run past a
  // stop, through a loop boundary or while the platter is moving by hand.
  if(live&&!q.loop&&q.at&&ms-q.advancedAt<180&&!(ms-q.scratchAt<250)){
    const rate=q.bpm&&q.base?q.bpm/q.base:1;
    time+=clamp(ms-q.at,0,65)*.001*rate;
  }
  return time;
}
function strobeFrame(p,lead,channels,mixer,ms){
  const enabled=prefs.fx&&prefs.intensity>0&&prefs.strobeEnabled&&!p.blackout&&!p.standby;
  const q=enabled&&p.mix>0?lightingLead(channels,lead,mixer,ms):null;
  if(lightingClock!==!!q){
    lightingClock=!!q;
    command('lightingClock',{active:lightingClock});
  }
  if(!q||!Number.isFinite(q.time)){
    lightCursor=null;
    return;
  }
  const mode=prefs.strobeMode, time=lightTime(q,ms), hop=Math.floor(time*200);
  const bands=q.rhythm?.length>hop*8?q.rhythm:null;
  const beat=lightBeat(q,ms,time);
  const key=sceneTrack(q)+'/'+q.mediaToken;
  const prev=lightCursor;
  const fresh=!prev||prev.deck!==q||prev.key!==key||prev.mode!==mode||prev.bands!==bands;
  const age=fresh?0:ms-prev.stamp;
  const step=fresh?0:time-prev.time;
  const wrapped=!fresh&&q.loop&&q.lastWrap&&q.lastWrap!==prev.wrap;
  const rate=q.bpm&&q.base?q.bpm/q.base:1;
  const jump=fresh||age>220||age<0||(!wrapped&&
    (step<-.018||step>Math.max(.1,age*.001*rate+.065)||q.cueAt!==prev.cue));
  const position=beatPosition(q,beat,prev,step,age,jump,wrapped);
  const state=lightCursor={deck:q,key,mode,bands,stamp:ms,time,hop,wrap:q.lastWrap,cue:q.cueAt,
    rise:q.rise,beat:position,kind:beat?.kind};
  const interval=mode==='beat'?Number(prefs.strobeEvery):1;
  const index=beat?Math.floor(position/interval+1e-6):null;
  const tracking=!jump&&index!=null&&beat.kind===prev.kind;
  const crossing=tracking&&index>prev.index;
  state.index=tracking?Math.max(index,prev.index):index;
  const inLoop=live||q.remote;
  const followBeat=mode==='beat'||mode==='auto'&&!bands;
  const kind=mode==='loop'?(!inLoop?'unavailable':q.loop?'loop':'needLoop'):
    followBeat?(beat?.kind||(mode==='auto'&&q.hasMeter?'level':'needBeat')):bands?'bands':'needFile';
  p.lightFeed={deck:q.i,kind};

  // Consume real wrap reports exactly once. In Smart mode, the loop start
  // takes priority over simultaneous kick/beat events on the same frame.
  if(!fresh&&(mode==='auto'||mode==='loop')&&wrapped)loopFlash(q,p,ms);
  const wrap=!!p.loopFlash;
  const drive=prefs.intensity/100;
  const low=mode==='auto'||mode==='bass'?prefs.strobeLow/100:0;
  const high=mode==='auto'||mode==='hats'?prefs.strobeHigh/100:0;
  const drum=q.stems?.drums;
  const drums=live&&(drum?.mute||drum?.level===0||drum?.audibleVolume===0)?0:1;
  const lowGain=live?1+(q.lowEQ||0):1;
  const highGain=drums*(live?1+(q.highEQ||0):1);
  let kick=0,hat=0,body=0,sub=0,roll=0;
  if(bands&&!followBeat&&mode!=='loop'){
    // Read *all* arrivals between display frames, even with Mini on top.
    // A cue/seek is a new address, never a burst of the skipped bar.
    const start=wrapped?Math.max(0,Math.floor((q.a??time)*200)):
      jump?hop:prev.hop+1;
    const first=jump||wrapped?Math.max(start,hop-Math.ceil(age/5*rate)-1):start;
    const edges=rhythmPeaks(bands,first,hop);
    if(!jump&&!wrapped)state.hop=Math.max(prev.hop,hop);
    kick=edges.kick*lowGain*drums;
    hat=edges.high*highGain;
    body=mode==='auto'?edges.body*highGain:0;
    roll=high&&highGain?edges.count:0;
    sub=bands[hop*8+3]/255*lowGain;
    if(live&&q.stems?.bass?.mute)sub=0;
  }
  const peak=!beat&&kind==='level'&&!jump&&q.rise&&q.rise!==prev.rise&&ms-q.rise<110;
  const beatHit=followBeat&&crossing;
  const full=wrap?1:beatHit?(mode==='beat'?1:lowGain):peak?lowGain*q.surge:kick;
  // Apply the user's gain *after* the attack curve. Above 100%, push
  // geometric response and detail density even if the light is pure white.
  const power=(x,gain,boost)=>Math.min(1,Math.sqrt(Math.max(0,x))*boost)*drive*gain;
  const flash=power(full,wrap||mode==='beat'?1:low,1.42);
  const treble=power(hat,high,1.49);
  const snap=power(body,high,1.18);
  const sustain=Math.min(1.6,sub*drive*low);
  const hit=flash>0||treble>0||snap>0;
  const gridMs=60000*interval/(q.bpm||q.base||120);
  if(hit)lightSequence++;
  const color=prefs.strobeColor;
  let tint=color;
  if(color==='cover')tint=p.loopFlash?.color||artSet(artworkFor(q))?.colors.primary||artDirection(q,null).accent;
  if(color==='alternate')tint=lightSequence%2?'white':'black';
  p.light={key,tint,seq:lightSequence,flash,treble,snap,sustain,roll,loop:!!q.loop,wrap,
    width:p.loopFlash?.ms??Math.min(55,gridMs*.33),phase:position??time};
}
