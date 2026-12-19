'use strict';
let serato=false,stActive=0,stLocked=-1,stOnline=false,stStatus='off';
const stDecks=Array.from({length:4},(_,i)=>({...track(i),serato:true})),silentRows=[];
let stRemote='off',stDevice='',stFeed=[];
function remoteActive(){return serato&&stRemote==='paired'}

// The Remote positions are control positions, not post-EQ audio meters. Keep
// them separate from djay's dB readings. A stationary knob has no expiry.
let stMixer=null,stCandidate=null;
function readSeratoMixer(raw){
  const valid=x=>Number.isFinite(x)&&x>=0&&x<=1;
  const a=raw?.up?.[0],b=raw?.up?.[1];
  if(!valid(a)||!valid(b))return null;
  const hasCross=valid(raw.cross);
  // The centre detents in the 8-bit feed can be 127/255 or 128/255.
  const x=hasCross&&Math.abs(raw.cross-.5)>.002?raw.cross:.5;
  const weights=[a*(1-x),b*x].map(v=>v<.002?0:v);
  const total=weights[0]+weights[1];
  return {weights,hasCross,share:total?weights[1]/total:null};
}
function seratoPairReady(){
  // DJ Pro 5's two mixer lanes are not a map of four independent decks.
  // Never invent an assignment when C or D is playing.
  return !!(remoteActive()&&stMixer&&!stDecks.some(d=>d.i>=2&&d.playing));
}
function seratoShares(){
  if(!seratoPairReady()||!stDecks[0].title||!stDecks[1].title)return null;
  if(stMixer.share==null)return [0,0];
  const b=Math.round(100*stMixer.share);
  return [100-b,b];
}
function seratoBlendNote(ms,blend){
  const pair=stDecks.slice(0,2);
  if(!seratoPairReady())return t('当前只收到 A、B 两盘的推子。','Faders available for decks A and B only.');
  if(!prefs.fx||!prefs.intensity)return t('动效已关闭，唱盘仍可自动切换。','Effects are off. Auto deck selection still works.');
  if(prefs.back==='black')return t('纯黑背景不显示混音特效。','Mix FX are hidden on a black background.');
  if(!pair.every(d=>d.playing))return t('A、B 两盘同时播放时自动混合主题。','Play A and B together to mix themes.');
  if(!prefs.privacy&&prefs.back==='album'&&!pair.every(d=>d.cover))return t('等待两张封面，歌词切换不受影响。','Waiting for both covers. Lyrics are unaffected.');
  if(prefs.mixSource==='voice')return voiceMixNote(blend,true);
  if(stLocked>=0)return t('歌词已锁定。再点一次该唱盘恢复自动。','Lyrics locked. Click that deck again for Auto.');
  if(prefs.mixSource==='low'){
    if(pair.some(d=>lowBandAt(d)==null||ms-d.at>500))
      return t('等待两盘原文件和播放位置 · 暂停混音特效','Waiting for both files and playheads · Mix FX paused');
    return t('低频影响画面比例，歌词仍跟随推子。','Bass affects visuals. Lyrics follow faders.');
  }
  return stMixer.hasCross?t('按横推和竖推位置分配画面。','Based on channel faders and the crossfader.'):
    t('按两盘竖推位置分配画面。','Based on channel faders.');
}
function seratoMixLead(old,ms,immediate){
  const [a,b]=stDecks;
  let share=stMixer.share;
  if(typeof prefs!=='undefined'&&prefs.mixSource==='voice'&&share>0&&share<1){
    const levels=vocalBalance([a,b],ms).levels;
    if(levels){
      const left=levels.get(a)*stMixer.weights[0],right=levels.get(b)*stMixer.weights[1];
      share=right/(left+right);
    }
  }
  const held=old===a||old===b;
  if(share==null){stCandidate=null;return held?old:a}
  const next=share>.5?b:a;
  // Commit cuts immediately. A short hold and a narrow centre band keep
  // vocals on a single timeline while a DJ rides the faders around 50/50.
  if(!held||immediate||stMixer.share===0||stMixer.share===1){stCandidate=null;return next}
  if(next===old||Math.abs(share-.5)<.035){stCandidate=null;return old}
  if(stCandidate?.deck!==next)stCandidate={deck:next,since:ms};
  if(ms-stCandidate.since<120)return old;
  stCandidate=null;
  return next;
}
function remoteHint(){
  if(stRemote==='failed')return t('本机 Remote 未能启动，请重新选择 Serato。','Remote could not start. Reselect Serato.');
  if(stRemote==='available')return t('已发现设备，请在 Serato 的「外部控制」中点一次「激活」。','Device found. Click Activate once in External Control.');
  if(stRemote==='paired')return t('已接收唱盘数据。请在 Serato 载入歌曲。','Deck data received. Load a song in Serato.');
  return t('在 Serato 打开「设置 → 扩展包 → External Control」。','In Serato, open Setup → Expansion Packs → External Control.');
}
// Window labels supplement the active session. Require two independently
// captured matches and a duration consistent with the timers whenever present.
let stHistory=[],stChanged=[],stOptical=[],stPending=[],stSerial=0;
function resetLabels(){stOptical=[];stPending=[]}
function labelName(v){return v.title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')}
function readLabels(labels,readings,at){
  if(!stOnline||!Array.isArray(labels))return;
  for(let deck=0;deck<2;deck++){
    const v=labels.find(x=>x.deck===deck);
    const pair=readings.find(x=>x.deck===deck);
    const length=pair?.elapsed+pair?.remaining;
    if(!v?.title?.trim()||!labelName(v)||!(v.duration>0)||
       (Number.isFinite(length)&&Math.abs(length-v.duration)>1.15)){
      stPending[deck]=null;continue;
    }
    const same=x=>x&&labelName(x)===labelName(v)&&Math.abs(x.duration-v.duration)<.15;
    const old=stOptical[deck],prev=stPending[deck];
    if(same(old)){old.seen=at;if(Number.isFinite(length))old.verified=true}
    else if(same(prev)&&at>prev.seen&&at-prev.seen<2200){
      stOptical[deck]={deck,seen:at,entryID:-(++stSerial),started:0,optical:true,
        verified:Number.isFinite(length),title:v.title,artist:v.artist===prev.artist?v.artist||'':'',album:'',duration:v.duration,bpm:v.bpm||0};
    }
    stPending[deck]={...v,seen:at};
  }
  reconcileSerato();
}
function trackForSlot(i){
  if(remoteActive())return stFeed.find(v=>v.deck===i);
  const db=stHistory.find(e=>e.deck===i),screen=stOptical[i];
  if(!screen)return db;
  if(!db?.title)return screen;
  // Keep full session names and file IDs over abbreviated screen text. Only
  // displace a stale record after its duration disagrees with the actual pair.
  if(db.duration>0 && Math.abs(screen.duration-db.duration)>1.15 &&
     screen.verified && screen.seen>=stChanged[i])return screen;
  return db;
}
function clearTimer(d){
  d.clockPoint=d.pendingTime=null;
  d.playing=d.synchronized=false;
  d.lastPair=d.lastMotion=-Infinity;
  d.contradictions=0;
  d.time=0;
}
function clearSeratoDeck(d){
  d.token++;clearTimeout(d.autoTimer);clearTrackMedia(d);
  stDecks[d.i]={...track(d.i),serato:true};
}
function selectSerato(on){
  if(on===serato)return;
  serato=on;stHistory=[];resetLabels();stRemote=on?'starting':'off';stDevice='';stFeed=[];
  stMixer=stCandidate=null;
  stActive=0;stLocked=-1;stOnline=false;stStatus='off';
  $('#seratoClock').checked=false;
  stDecks.forEach(clearSeratoDeck);
  command('seratoSource',{enabled:on});
}
function followSerato(ms=performance.now(),immediate=false){
  let next=stLocked;
  if(next>=0)stCandidate=null;
  else if(seratoPairReady()&&stDecks[0].playing&&stDecks[1].playing){
    next=seratoMixLead(stDecks[stActive],ms,immediate).i;
  }else{
    stCandidate=null;
    const old=stDecks[stActive];
    // History gives load order but no mix or cue levels. A loaded deck must
    // not take over from a locked clock, even when both platters are paused.
    const list=stDecks.filter(d=>d.title).sort((a,b)=>b.started-a.started||(b.entryID||0)-(a.entryID||0));
    const timed=list.filter(d=>d.synchronized);
    const mix=seratoPairReady()?stMixer:null;
    const open=d=>d.playing&&(!mix||mix.weights[d.i]>0);
    const lead=old.synchronized && open(old) ? old : timed.find(open);
    if(remoteActive()&&!lead)timed.sort((a,b)=>a.i-b.i);
    // A timed-out playing deck must not yield its lyrics to a paused cue.
    // Keep its identity but clear the visible line until a real clock returns.
    const keep=old.synchronized || old.remote&&old.title&&old.clockPoint?.rate;
    next=(lead || (keep && old) || timed[0] || list[0])?.i??0;
  }
  if(next!==stActive){stActive=next;invalidate()}
}
function seratoTracks(data){
  if(!serato)return;
  if(remoteActive())return;
  stOnline=data.running;
  for(let i=0;i<2;i++){
    const a=stHistory.find(v=>v.deck===i),b=data.tracks.find(v=>v.deck===i);
    if(a?.entryID!==b?.entryID||a?.started!==b?.started||a?.title!==b?.title)stChanged[i]=performance.now();
  }
  stHistory=stOnline?data.tracks:[];
  if(!stOnline)resetLabels();
  reconcileSerato();
}
// The local Remote feed supersedes both asynchronous fallbacks. Only a new
// playhead for this slot may move its clock, even during a four-deck mix.
function seratoRemote(packet){
  if(!serato)return;
  const was=remoteActive(),changed=stRemote!==packet.state;
  stRemote=packet.state;stDevice=packet.deviceID||stDevice;
  if(changed)lastStats=-1e3;
  if(!remoteActive()){
    stMixer=stCandidate=null;
    if(was){
      resetDeckBlend();
      stFeed=[];stHistory=[];resetLabels();stDecks.forEach(clearSeratoDeck);
      stLocked=-1;invalidate();
    }
    return;
  }
  if(!was){
    resetDeckBlend();
    if($('#seratoClock').checked){
      $('#seratoClock').checked=false;
      command('seratoClock',{enabled:false});
    }
    stStatus='off';stHistory=[];resetLabels();invalidate();
  }
  stOnline=true;
  const mixer=readSeratoMixer(packet.mixer);
  if(!!stMixer!==!!mixer){resetDeckBlend();stCandidate=null;lastStats=-1e3}
  if(mixer&&stMixer&&seratoPairReady()){
    const delta=Math.max(...mixer.weights.map((v,i)=>Math.abs(v-stMixer.weights[i])));
    if(delta>.001)faderChanged(performance.now(),delta);
  }
  stMixer=mixer;
  stFeed=(packet.tracks||[]).map(entry=>({artist:'',album:'',duration:0,bpm:0,...entry,remote:true}));
  reconcileSerato();
  const at=performance.now();
  for(const row of stFeed){
    const d=stDecks[row.deck];
    if(!d?.remote||d.entryID!==row.entryID)continue;
    if(!row.loop)d.lastWrap=d.shownWrap=d.measured=d.loopSpan=0;
    d.loop=!!row.loop;d.beats=row.beats>0?row.beats:0;
    if(!Number.isFinite(row.position)||d.remoteSeq===row.sequence)continue;
    const previous=d.clockPoint;
    const rate=Number.isFinite(row.rate)?row.rate:0;
    const seconds=row.position;
    d.remoteSeq=row.sequence;
    d.at=at;
    d.clockPoint={at,seconds,rate};
    d.synchronized=true;d.playing=Math.abs(rate)>.0001;
    d.base=d.bpm>0&&rate>.2&&rate<3?d.bpm/rate:d.bpm;
    d.time=Math.max(0,seconds);
    const priorSpan=d.loopSpan;
    const length=d.loop&&d.beats>0&&d.base>0?60*d.beats/d.base:0;
    d.loopSpan=rate>0?length:0;
    if(previous){
      const elapsed=(at-previous.at)/1000;
      const delta=seconds-previous.seconds;
      // Loop and roll report a beat length but no absolute in/out pair.
      // Reject transport seeks and reverse scratching, including on pause.
      const resized=length>0&&priorSpan>length*1.1&&
        Math.abs(elapsed*previous.rate-delta-priorSpan)<=Math.min(.04,priorSpan*.22);
      if(d.loop&&rate>0&&previous.rate>0&&elapsed<.45&&delta<-.003&&
         (resized||!length||(-delta<=length+.022&&-delta>length*.12))){
        if(d.lastWrap&&at>d.lastWrap+15)d.measured=(at-d.lastWrap)/1000;
        d.lastWrap=at;
      }else if(Math.abs(delta-elapsed*previous.rate)>.38)d.cueAt=at;
    }
    if(rate<-.01||rate>1.8)scrub(d,at,rate);
  }
  followSerato(at,!was);
}
function reconcileSerato(){
  for(const d of stDecks){
    const v=trackForSlot(d.i);
    if(!v?.title){
      if(d.title){if(stLocked===d.i)stLocked=-1;clearSeratoDeck(d)}
      continue;
    }
    if(d.remote&&v.remote&&d.entryID===v.entryID&&d.started===v.started&&d.title===v.title&&d.artist===v.artist){
      if(v.bpm>0)d.bpm=v.bpm;
      if((!d.duration&&v.duration>0)||(!d.album&&v.album)){
        if(v.duration>0)d.duration=v.duration;
        if(v.album)d.album=v.album;
        // Only the cache key changes. Never reload the waveform or clear a
        // manual choice when the duration arrives from the original file.
        d.key=keyFor(d);
        if(d.manual)saveTrack(d);
        else if(d.source!=='Sidecar'&&d.source!=='Embedded')lookupLyrics(d);
      }
      continue;
    }
    if(d.entryID===v.entryID&&d.started===v.started&&d.title===v.title&&d.artist===v.artist&&
        d.album===v.album&&d.duration===v.duration){
      d.bpm=d.base=v.bpm;
      continue;
    }
    const sameTrack=d.optical&&!v.optical&&labelName(d)===labelName(v)&&Math.abs(d.duration-v.duration)<1.15;
    clearSeratoDeck(d);
    const fresh=stDecks[d.i];
    Object.assign(fresh,{title:v.title,artist:v.artist,album:v.album,duration:v.duration,bpm:v.bpm,
      base:v.bpm,remote:!!v.remote,optical:!!v.optical,started:v.started,entryID:v.entryID,loaded:true,validAfter:performance.now()});
    clearTimer(fresh);
    if(sameTrack&&d.synchronized){
      for(const field of ['clockPoint','lastMotion','lastObserved','lastPair','time','playing','synchronized'])fresh[field]=d[field];
    }
    syncTrack(fresh);lastStats=-1e3;
  }
  if(!remoteActive()){followSerato();lastStats=-1e3}
}
// Both counters must appear together in two compatible frames before a new
// lock or a seek. A lone number may only extend an already verified timeline.
function observeSerato(d,r,at){
  if(!d?.title || !Number.isFinite(at) || at<d.validAfter || at<=d.lastObserved)return;
  d.lastObserved=at;
  const len=d.duration, elapsed=Number.isFinite(r.elapsed), remaining=Number.isFinite(r.remaining);
  const paired=elapsed&&remaining;
  const seconds=elapsed?r.elapsed:remaining&&len>0?len-r.remaining:NaN;
  const total=paired?seconds+r.remaining:null;
  if(!Number.isFinite(seconds)||seconds<-.12||(len>0&&seconds>len+.12)||
      (paired&&(r.remaining<0||total<=0||(len>0&&Math.abs(total-len)>1.15)))){
    // A new song can appear in the window before its history row is written.
    if(paired){
      d.pendingTime=null;
      if(++d.contradictions>=2)clearTimer(d);
    }
    return;
  }
  const point={at,seconds:Math.max(0,seconds),total};
  const compatible=prev=>{
    if(!prev)return false;
    const dt=(at-prev.at)/1000,delta=point.seconds-prev.seconds;
    return dt>0 && dt<=.85 && delta>=-.035 && delta<=dt*2.4+.055 &&
      (total==null||prev.total==null||Math.abs(total-prev.total)<.4);
  };
  let previous=d.clockPoint;
  const continuous=d.synchronized && compatible(previous);
  if(!paired && (!continuous || at-d.lastPair>800 || d.contradictions))return;
  if(paired)d.contradictions=0;
  if(!continuous){
    previous=d.pendingTime;
    if(!compatible(previous)){d.pendingTime=point;return}
  }
  const dt=(at-previous.at)/1000, delta=point.seconds-previous.seconds;
  d.pendingTime=null;
  if(paired)d.lastPair=at;
  d.synchronized=true;
  // A repeated frame is not evidence that the DJ handed the song over.
  // Stop extrapolating immediately, allow a short hold before changing lead.
  const moved=delta>.012;
  if(moved)d.lastMotion=at;
  else if(!continuous)d.lastMotion=-Infinity;
  d.playing=moved || at-d.lastMotion<300;
  const speed=moved?clamp(delta/dt,.45,2):0;
  point.rate=moved&&previous.rate?previous.rate*.65+speed*.35:speed;
  d.clockPoint=point;d.time=point.seconds;
}
function seratoTime(v){
  if(!serato||remoteActive()||!$('#seratoClock').checked)return;
  stStatus=v.status;
  if(v.status!=='reading'){
    $('#seratoClock').checked=false;resetLabels();reconcileSerato();
    stDecks.forEach(clearTimer);
  }else if(v.latency>=0&&v.latency<.5){
    const at=performance.now()-v.latency*1000;
    readLabels(v.labels,v.readings,at);
    for(const row of v.readings)if(row.deck===0||row.deck===1)observeSerato(stDecks[row.deck],row,at);
  }
  lastStats=-1e3;
}
function advanceSerato(ms){
  if(stOptical.some(v=>v&&ms-v.seen>3400)){
    stOptical=stOptical.map(v=>v&&ms-v.seen<=3400?v:null);reconcileSerato();
  }
  for(const d of stDecks)if(d.synchronized){
    const point=d.clockPoint, age=Math.max(0,(ms-point.at)/1000);
    if(d.remote){
      // Pauses can be silent indefinitely. A missing stream while moving
      // must not extrapolate into a different lyric or trigger another wrap.
      if(point.rate!==0&&age>1.2){d.synchronized=d.playing=false;continue}
      d.time=Math.max(0,point.seconds+point.rate*Math.min(.16,age));
      continue;
    }
    if(age>.85){clearTimer(d);continue}
    if(!d.contradictions)d.time=Math.min(d.duration||Infinity,point.seconds+point.rate*Math.min(.24,age));
    if(ms-d.lastMotion>320)d.playing=false;
  }
  followSerato(ms);
}
function seratoMessage(d){
  const paired=remoteActive();
  $('#remoteID').hidden=!stDevice||paired;
  assign($('#remoteID'),stDevice);
  $('#opticalOptions').hidden=paired;
  $('#pairInstructions').hidden=paired;
  $('#remoteNote').hidden=!paired;
  if(paired)assign($('#remoteNote'),(seratoPairReady()?
    t('双盘播放时，歌词跟随推子占比更高的唱盘。占比按推子位置计算，不含增益和 EQ。','During a mix, lyrics follow the stronger fader share. Percentages exclude gain and EQ.'):
    t('Remote 直接同步唱盘。未收到对应推子时，双盘播放会保留当前歌词。','Remote syncs deck timing. Without matching faders, the current lyrics stay on during a mix.'))+
    t('点唱盘可锁定歌词，再点一次恢复自动。',' Click a deck to lock lyrics, then again for Auto.'));
  const state=paired?t('Remote 已连接','Remote connected'):stRemote==='available'?t('等待激活','Activate in Serato'):!stOnline?t('等待启动','Waiting'):!d.title?t('等待曲目记录','Waiting for tracks'):
    d.synchronized?t('时间已同步','Timer synced'):t('已读曲目','Track data');
  const hint={
    off:'时间识别已关闭，仅显示曲目信息。|Timer reading is off. Track details only.',
    permission:'请在系统设置中允许 SYNC NINJA 录屏，重新打开应用后再启用。|Allow Screen Recording in System Settings and reopen the app.',
    window:'请打开 Serato 主窗口，恢复双盘垂直布局后重试。|Show the Serato window in Vertical view and try again.',
    error:'未能读取 Serato 窗口，请重新启用。|Could not read Serato. Enable timer reading again.',
    starting:'正在连接 Serato 窗口…|Connecting to Serato…',
    reading:'等待识别双盘计时。请保持 Serato 窗口可见。|Waiting for timers. Keep the Serato window visible.'
  };
  assign($('#seratoState'),state);
  assign($('#clockInfo'),!d.synchronized&&stStatus==='off'?remoteHint():d.synchronized?stDecks.filter(q=>q.synchronized).map(q=>'Deck '+deckName(q.i)+'  '+fmt(q.time)).join('   /   '):tr(hint[stStatus]||hint.error));
  return state;
}
$('#seratoClock').onchange=e=>{
  if(!serato||remoteActive())return;
  const enabled=e.target.checked;
  stStatus=enabled?'starting':'off';stDecks.forEach(clearTimer);
  resetLabels();reconcileSerato();command('seratoClock',{enabled});invalidate();
};
