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

function lowBandAt(d) {
  // djay supplies a live channel level so it needs the low-band fraction.
  // Serato has no dB meter here. Use original, unnormalised low-band RMS.
  const bin=Math.floor(d.time*25), values=d.remote?d.lowRMS:d.lowShare;
  if(!d.at||!values||bin<0||bin>=values.length)return null;
  let total=0,count=0;
  for(let i=Math.max(0,bin-3);i<=bin;i++){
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
    if (!c || c.title!==d.title || c.entryID!==d.entryID)
      c=blendChannels[i]={i,title:d.title,entryID:d.entryID};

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
  const keep=c=>blendPair && (c===blendPair.a || c===blendPair.b);
  for (const c of channels) {
    c.weight=c.gain*(measured ? c.env : 1);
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
  const mix=blendPair.mix==null ? target : target+(blendPair.mix-target)*Math.exp(-dt/(source==='low'?80:42));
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
  return {a:a.i,b:b.i,mix,beat,clock:(ms-blendPair.start)/1000};
}
