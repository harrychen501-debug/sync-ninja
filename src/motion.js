'use strict';
// One compact buffer per track. Every 8 bytes describe a 5 ms audio hop.
// The overview arrays remain at 25 Hz for drawing the whole song cheaply.
function decodeRhythm(base64){
  try{
    let data;
    if(Uint8Array.fromBase64)data=Uint8Array.fromBase64(base64);
    else {
      const raw=atob(base64);
      data=new Uint8Array(raw.length);
      for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i);
    }
    return data.length&&data.length%8===0?data:null;
  }catch{return null}
}
function rhythmPeaks(data,first,last){
  let kick=0,high=0,body=0,count=0;
  for(let j=Math.max(0,first)*8,end=Math.min(data.length,(last+1)*8);j<end;j+=8){
    kick=Math.max(kick,data[j]);
    high=Math.max(high,data[j+1]);
    body=Math.max(body,data[j+2]);
    if(data[j+1])count++;
  }
  return {kick:kick/255,high:high/255,body:body/255,count};
}
// Both WKWebViews receive the very same integrated state. Transport time is
// for lyrics and the platter. Independent simulation time survives loop wraps.
function signalFor(d,ms){
  const sat=x=>Math.max(0,Math.min(1,x));
  const since=t=>t?Math.max(0,ms-t):Infinity;
  const hit=(t,release)=>Math.exp(-since(t)/release);
  const speed=d.base&&d.bpm?clamp(d.bpm/d.base,.3,3):1;
  const bpm=clamp(d.bpm||d.base||0,0,320);
  const phase=d.phase==null?((d.time*bpm/60)%1+1)%1:sat(d.phase);
  const motion=d.motion??(d.motion={stamp:ms,clock:0,flow:0,flight:0,travel:0,level:0,energy:0,
    fast:0,floor:0,kick:0,attack:0,rate:1});
  const m=motion,dt=clamp((ms-m.stamp)*.001,0,.125);
  m.stamp=ms;
  const lerp=(a,b,tau)=>a+(b-a)*(1-Math.exp(-dt/tau));
  const jog=(live||d.remote)&&since(d.scratchAt)<325;
  const scratch=jog?sat(.55+.24*Math.abs(d.scratchSpeed))*Math.pow(1-sat((since(d.scratchAt)-50)/275),1.65):0;
  const scratchDir=jog?Math.sign(d.scratchSpeed)*sat(.5+.22*Math.abs(d.scratchSpeed)):0;
  const active=d.playing||scratch>.01;
  const i=Math.floor(Math.max(d.time,0)*25),reverse=scratch&&scratchDir<0;
  const sample=arr=>Math.max(arr?.[i]||0,(arr?.[i+(reverse?1:-1)]||0)*.52);
  const hasFile=d.wave?.length>i;
  const meter=d.hasMeter?sat((d.meter+58)/54):0;
  const hop=Math.floor(Math.max(d.time,0)*200);
  const precise=d.rhythm?.length>hop*8;
  const level=precise?d.rhythm[hop*8+4]/255:hasFile?d.wave[i]:0;
  const from=m.hop!=null&&Math.abs(hop-m.hop)<=Math.ceil(dt*200*speed)+4?m.hop:hop;
  const peaks=precise?rhythmPeaks(d.rhythm,Math.min(from,hop),Math.max(from,hop)):null;
  m.hop=hop;
  const rawLevel=d.hasMeter?Math.pow(meter,1.45):level;
  const gain=d.hasMeter?sat((d.meter+68)/33):1;
  const env=active?(hasFile?level*gain:rawLevel):0;
  m.level=lerp(m.level,active?rawLevel:0,rawLevel>m.level?.026:.16);
  m.fast=lerp(m.fast,env,.035);
  m.floor=lerp(m.floor,env,.45);
  // Local transients follow the audio sample being heard. Live OSC levels
  // also shape the field, including for songs with complete offline analysis.
  const surge=sat(3.4*(m.fast-m.floor));
  const meterHit=(d.surge||0)*hit(d.rise,72);
  const beat=bpm?Math.pow(1-phase,7)*gain:0;
  const low=hasFile?Math.max((peaks?.kick??sample(d.bass))*gain,beat*.32*env):Math.max(beat,meterHit*.75);
  const top=hasFile?Math.max((peaks?Math.max(peaks.high,peaks.body):sample(d.attack))*gain,meterHit*.58):meterHit;
  m.kick=active?Math.max(m.kick*Math.exp(-dt/.097),sat(1.16*low+.14*surge)):0;
  m.attack=active?Math.max(m.attack*Math.exp(-dt/.062),sat(1.15*top+.19*surge)):0;
  m.energy=lerp(m.energy,active?sat(env*.75+m.level*.25+surge*.18):0,.069);
  const period=loopPeriod(d);
  const wrap=active&&d.loop?hit(d.lastWrap,clamp(period*290||130,25,280)):0;
  const cue=active?hit(d.cueAt,185):0;
  const fade=(live||d.remote)&&active?fadeForce*hit(lastFade,180):0;
  const enabled=prefs.fx&&prefs.intensity>0;
  if(enabled&&(active||!d.title)){
    const strength=prefs.intensity*.01;
    const jogSpeed=clamp(d.scratchSpeed||0,-4,4);
    const target=(d.playing||!d.title?speed:0)*(1-scratch)+jogSpeed*scratch;
    m.rate=lerp(m.rate,target,scratch?.018:.078);
    m.clock+=dt;
    m.travel+=dt*m.rate;
    // Turbulent drift integrates the entire performance. Repeated samples of
    // an identical loop can never reset the field or the typographic pattern.
    const drive=.66*m.level+.52*m.energy+.84*m.kick+.41*m.attack+.46*wrap+fade*.85+cue*.77;
    m.flow+=dt*(.54+strength*(drive+.8*scratch+.27*Math.abs(d.filter||0)));
    // Integrate the camera separately so a loop jump never rewinds the tunnel.
    // Jogging reverses the same trajectory, without resetting any particles.
    const throttle=(.38+.62*strength)*(2.8+Math.min(bpm,180)*.009)
      +strength*(2.2*m.level+1.7*m.energy+3.1*m.kick+3.6*wrap+2.7*cue+1.5*fade);
    m.flight+=dt*m.rate*throttle;
  }
  const visible=enabled&&active;
  return {clock:m.clock,travel:m.travel,flow:m.flow,flight:m.flight,phase,bpm,
    level:visible?m.level:0,energy:visible?m.energy:0,kick:visible?m.kick:0,attack:visible?m.attack:0,
    scratch:visible?scratch:0,scratchDir:visible?scratchDir:0,scratchSpeed:visible&&jog?sat(Math.abs(d.scratchSpeed)/4):0,wrap:visible?wrap:0,
    cue:visible?cue:0,fade:visible?fade:0,period};
}
