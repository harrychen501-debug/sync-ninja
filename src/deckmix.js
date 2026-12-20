'use strict';

// Measured once in the controller so both WebViews see the same transition.
// Deck order is the order of arrival in the audible mix, independent of
// the lead deck chosen for the transport and the lyrics.
let blendChannels = [], blendPair = null, blendStamp;
function resetDeckBlend() {
  blendChannels = [];
  blendPair = null;
  blendStamp = undefined;
}

// The deck position addresses a local Spleeter mask. Its timebase is independent
// of the lyric offset, current pitch and the two WebViews' render intervals.
const vocalBlockSize=384,vocalFrame=t=>Math.floor(t*44100/1024);
let requestedVoice='',voicePoll=-Infinity;
function requestVoice(channels,ms,enabled){
  if(enabled&&ms>=voicePoll&&ms-voicePoll<120)return;
  voicePoll=ms;
  const items=[];
  if(enabled){
    const ready=channels.filter(d=>d.title&&d.found&&d.mediaToken&&!d.needsTitle&&!d.suspended&&
      Number.isFinite(d.time)&&d.time>=0&&(!d.serato||d.remote&&d.synchronized));
    ready.sort((a,b)=>Number(b.playing)-Number(a.playing));
    // Resolve all playheads before prefetching. Send only positions and
    // opaque media tokens. The controller cannot request arbitrary paths.
    for(const shift of [0,1,-1])for(const d of ready){
      const block=Math.floor(vocalFrame(d.time)/vocalBlockSize)+shift;
      if(block<0||d.duration&&block*vocalBlockSize>=vocalFrame(d.duration)+1)continue;
      const hit=d.voice?.get(block);
      if(hit?.rms||ms<hit?.retry)continue;
      items.push({token:d.mediaToken,block});
    }
  }
  const key=items.map(q=>q.token+'@'+q.block).join(',');
  if(requestedVoice===key)return;
  requestedVoice=key;
  command('voice',{items});
}
function receiveVoice(v){
  const d=allTracks().find(q=>q.mediaToken===v.token&&v.token);
  if(!d||!Number.isInteger(v.block)||v.block<0)return;
  const chunks=d.voice??=new Map();
  if(!v.rms?.length||v.rms.length>vocalBlockSize||v.rms.length!==v.share?.length)
    chunks.set(v.block,{retry:performance.now()+30000});
  else chunks.set(v.block,v);
  // Evict far-away blocks first so scrubbing around a boundary never starves
  // the current block. Longer files do not expand the working set.
  if(chunks.size>10){
    const center=vocalFrame(d.time)/vocalBlockSize;
    const far=[...chunks.keys()].sort((a,b)=>Math.abs(b-center)-Math.abs(a-center))[0];
    chunks.delete(far);
  }
}
function vocalBandAt(d,ms){
  if(!d.at||ms-d.at>500||!Number.isFinite(d.time)||d.time<0||d.duration&&d.time>=d.duration||
     d.remote&&!d.synchronized)return null;
  const end=vocalFrame(d.time);
  let energy=0,ratio=0,count=0;
  // Aggregate about 160 ms of the original audio, not successive UI frames.
  // A loop, reverse scratch or seek therefore lands on the same measurement.
  for(let i=end;i>=Math.max(0,end-6);i--){
    const chunk=d.voice?.get(Math.floor(i/vocalBlockSize)),k=i%vocalBlockSize;
    const rms=chunk?.rms?.[k],share=chunk?.share?.[k];
    if(chunk?.token!==d.mediaToken||!Number.isFinite(rms)||!Number.isFinite(share)){
      if(i===end)return null;
      break;
    }
    energy+=rms*rms;ratio+=share*share;count++;
  }
  const rms=Math.sqrt(energy/count),share=Math.sqrt(ratio/count);
  if(rms<.0015||share<.045)return 0;
  // Neural Mix supplies a control value only. Apply it to an actual estimate.
  return d.remote?rms:share*(vocalGain(d)??1);
}
function vocalBalance(tracks,ms){
  const levels=new Map();
  let any=false;
  for(const d of tracks){
    const value=vocalBandAt(d,ms);
    if(value==null){
      const failed=d.voice?.get(Math.floor(vocalFrame(d.time)/vocalBlockSize))?.retry;
      return {reason:!d.at||ms-d.at>500?'clock':failed||!d.found&&!d.mediaPending?'file':'pending'};
    }
    levels.set(d,value);
    if(value>0)any=true;
  }
  return any?{levels,reason:'active'}:{reason:'quiet'};
}
function voiceMixNote(blend,remote){
  if(blend?.voice==='active')return remote?t('原曲人声 × 混音比例','Vocal level × mixer balance'):
    t('原曲人声占比 × 通道输出','Vocal share × channel level');
  if(!blend)return t('双盘播放时分析本地原曲人声','Uses local vocals when both decks play');
  const fallback=remote?t('混音比例','Mixer balance'):t('整体电平','Overall level');
  const reason=blend.voice==='file'?t('原曲不可用','File unavailable'):
    blend.voice==='clock'?t('等待播放位置','Waiting for position'):
    blend.voice==='quiet'?t('无人声','No vocals'):t('分析人声中','Analyzing vocals');
  return reason+' · '+fallback;
}

function lowBandAt(d) {
  // djay supplies a live channel level so it needs the low-band fraction.
  // Serato has no dB meter here. Use original, unnormalised low-band RMS.
  const bin=Math.floor(d.time*25), values=d.remote?d.lowRMS:d.lowShare;
  if(!d.at||!values||bin<0||bin>=values.length)return null;
  let total=0,count=0;
  const end=Math.floor(d.time*200)*8;
  if(d.rhythm?.length>end){
    // Four adjacent 40 ms windows, sliding every 5 ms. The integration
    // length stays constant so a held bass note doesn't pump the mix.
    for(let j=end;j>=Math.max(0,end-3*64);j-=64){
      const value=d.remote?(d.rhythm[j+6]+256*d.rhythm[j+7])/65535:d.rhythm[j+5]/255;
      total+=value*value;count++;
    }
  }else for(let i=Math.max(0,bin-3);i<=bin;i++){
    total+=values[i]*values[i];count++;
  }
  // A control weight, not an assumed post-EQ dB reading.
  const low=Math.sqrt(total/count);
  if(d.remote)return low<.0005?0:low;
  const stem=d.stems?.bass;
  const bass=stem?.mute?0:stem?.audibleVolume??stem?.level??1;
  return low<.005 ? 0 : low*(1+(d.lowEQ||0))*bass;
}
function deckBlend(decks, active, cross, ms, source, faderWeights=null) {
  if (ms < blendStamp || ms - blendStamp > 3000) resetDeckBlend();
  const dt = ms - (blendStamp ?? ms);
  blendStamp = ms;
  const unit = (v,fallback) => Number.isFinite(v) ? Math.min(1,Math.max(0,v)) : fallback;
  const x = unit(cross,.5);
  const channels = [];
  for (let i=0; i<decks.length; i++) {
    const d=decks[i];
    if (!d?.playing||d.suspended||d.needsTitle||
        (faderWeights&&(!d.remote||!d.synchronized||!Number.isFinite(faderWeights[i])))) {
      blendChannels[i]=null;continue;
    }
    let c=blendChannels[i];
    if (!c || c.title!==d.title || c.entryID!==d.entryID || c.token!==d.mediaToken)
      c=blendChannels[i]={i,title:d.title,entryID:d.entryID,token:d.mediaToken};

    // Pre-listening may have a loud channel meter even with the output shut.
    // An explicit cut always wins over the release time of a level meter.
    const gain=faderWeights?faderWeights[i]:unit(d.line,1)*unit(d.ext,1)*(i%2 ? x : 1-x);
    const metered=!faderWeights && d.hasMeter && Number.isFinite(d.meter);
    if (source && !faderWeights && (!metered || d.meterAt!=null && ms-d.meterAt>500)) {
      blendChannels[i]=null;
      continue;
    }
    if (metered) {
      const db=Math.min(12,d.meter);
      const level=db>-65 ? 10**(db/20) : 0;
      if (level>0) c.lastSound=ms;
      const tau=level>c.env ? 75 : 185;
      c.env=c.env==null || !dt ? level : level+(c.env-level)*Math.exp(-dt/tau);
    } else {
      c.env=c.lastSound=undefined;
    }
    const open=c.since!=null;
    const audible=!metered || (c.env>0 && ms-c.lastSound<=(open ? 175 : 0));
    if (gain < (faderWeights||open ? .002 : .004) || !audible) {
      c.since=undefined;
      continue;
    }
    c.since ??= ms;
    c.gain=gain;
    channels.push(c);
  }
  if (channels.length<2) { blendPair=null; return null; }

  // Compare amplitudes in the same units. A missing meter is unknown, never
  // 0 dB or digital silence. Fall back to the mixer controls in that case.
  const measured=channels.every(c=>c.env>0);
  // Never compare a measured voice on one side with a full mix on the other.
  const voice=source==='voice'?vocalBalance(channels.map(c=>decks[c.i]),ms):null;
  const keep=c=>blendPair && (c===blendPair.a || c===blendPair.b);
  for (const c of channels) {
    c.weight=c.gain*(measured ? c.env : 1)*(voice?.levels?.get(decks[c.i])??1);
    // Small hysteresis in three- or four-deck sets prevents a single hit
    // on the third channel from replacing one of the two visible covers.
    c.rank=c.weight*(keep(c) ? 1.22 : 1);
  }
  channels.sort((a,b)=>b.rank-a.rank || a.since-b.since || a.i-b.i);
  let [a,b]=channels;
  if (keep(a) && keep(b)) {
    ({a,b}=blendPair);
  } else {
    if (keep(b) || (!keep(a) && (b.since<a.since || (b.since===a.since && b.i===active)))) {
      [a,b]=[b,a];
    }
    blendPair={a,b,start:ms};
  }
  let wa=a.weight,wb=b.weight;
  if(source==='low'){
    const la=lowBandAt(decks[a.i]),lb=lowBandAt(decks[b.i]);
    // No estimated beat or full-band substitute when the files are unavailable.
    if(la==null || lb==null || ms-decks[a.i].at>500 || ms-decks[b.i].at>500){
      blendPair.mix=null;blendPair.beat=null;
      return null;
    }
    wa*=la;wb*=lb;
    if(wa+wb<1e-7){blendPair.mix=null;blendPair.beat=null;return null}
  }
  if(blendPair.source!==source){blendPair.mix=null;blendPair.source=source}
  const target=wb/(wa+wb);
  const mix=blendPair.mix==null ? target : target+(blendPair.mix-target)*Math.exp(-dt/(source==='voice'?105:source==='low'?80:42));
  blendPair.mix=mix;
  // Keep one beat clock for this pair even when the lyric deck changes.
  // Follow fresh OSC phase gently. Short loops and scratches must never
  // freeze one of the two full-frame exposures.
  const master=decks[a.i],bpm=master.bpm||decks[b.i].bpm||master.base||120;
  const rate=bpm/60000;
  const follows=master.phase!=null && ms-master.phaseAt<180 && !master.loop;
  const reference=follows ? (master.phase+(ms-master.phaseAt)*rate)%1 : (master.time||0)*rate*1000%1;
  let beat=blendPair.beat==null ? reference : (blendPair.beat+dt*rate)%1;
  if(follows){
    const drift=(reference-beat+1.5)%1-.5;
    beat+=Math.max(-dt*rate*.15,Math.min(dt*rate*.15,drift*(1-Math.exp(-dt/150))));
  }
  blendPair.beat=beat=(beat+1)%1;
  return {a:a.i,b:b.i,mix,beat,...(voice?{voice:voice.reason}:{}),clock:(ms-blendPair.start)/1000};
}
