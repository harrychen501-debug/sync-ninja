'use strict';
// Drive the actual lighting clock with irregular display samples. No I/O to decks.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'../src',f+'.js'),'utf8');
const app=read('app');
const loop=app.slice(app.indexOf('function loopPeriod'),app.indexOf('function scrub'));
const box={clamp:(v,a,b)=>Math.min(b,Math.max(a,v)),atob,live:false,serato:false,command(){},broadcast(){},
  connected:()=>true,portError:'',hash:s=>s,channelOut:q=>q.gain,audibleLevel:q=>q.meter>-65?1:0,
  artSet:()=>({colors:{primary:'#184cee'}}),artworkFor:()=>[],sceneTrack:q=>q.i+'/'+q.title,
  prefs:{fx:true,intensity:100,strobeEnabled:true,strobeMode:'auto',strobeLow:100,strobeHigh:100,
    strobeColor:'contrast',strobeEvery:'1'}};
vm.createContext(box);
vm.runInContext([read('motion'),read('strobe'),loop].join('\n'),box);
const pref=box.prefs;
let ms=1000;
const track=i=>({title:'Set '+i,i,time:0,playing:true,meter:-9,gain:1,bpm:140,synchronized:true});
const a=track(0),b=track(1);
function frame(time,dt=1000/60,options={}){
  ms+=dt;
  const {decks=[a],mixer=null,stale=false,blackout=false,mix=1}=options;
  for(const q of decks){q.time=time;q.at=ms-(stale?650:0)}
  const p={mix,stamp:ms,blackout};
  box.strobeFrame(p,a,decks,mixer,ms);
  return p;
}
const mark=(data,i,k,v=255)=>{data[i*8+k]=v};
const bytes=new Uint8Array(200*6*8);
const hats=Array.from({length:32},(_,i)=>Math.round((.25+60/140/8*i)*200));
for(const hop of hats)mark(bytes,hop,1);
for(const hop of [55,139,200,344])mark(bytes,hop,0);
mark(bytes,310,2);
for(let i=200;i<253;i++)mark(bytes,i,3,205);
const packed=Buffer.from(bytes).toString('base64');
a.rhythm=box.decodeRhythm(packed);
assert.equal(a.rhythm.length,bytes.length);
assert.equal(box.decodeRhythm('garbage'),null);
for(const hz of [30,60,120]){
  box.resetStrobe();
  let hi=0,k=0,mid=0,sub=0;
  for(let i=0;i<=2*hz;i++){
    const p=frame(i/hz,1000/hz);
    assert.equal(p.lightFeed.kind,'bands');
    hi+=p.light.roll;k+=+(p.light.flash>0);mid+=+(p.light.snap>0);sub+=+(p.light.sustain>.7);
  }
  assert.equal(hi,32);assert.equal(k,4);assert.equal(mid,1);
  assert.ok(sub>0);
  console.log('PASS',hz,'Hz · 32/32 hats, 4/4 kicks, snare edge and sustained sub');
}
box.resetStrobe();frame(0);
assert.ok(!frame(2.01).light.flash,'no skipped beats on seek');
assert.ok(!frame(.245).light.treble);
assert.equal(frame(.25).light.treble,1);
assert.equal(frame(.25).light.treble,0,'same playhead');
pref.strobeLow=0;assert.equal(frame(.275).light.flash,0);
pref.strobeHigh=0;assert.equal(frame(.31).light.treble,0);
pref.strobeLow=pref.strobeHigh=100;
for(const mode of ['bass','hats']){
  pref.strobeMode=mode;frame(.235);
  const p=frame(.29,55);
  assert.equal(p.light.flash,+(mode==='bass'));
  assert.equal(p.light.treble,+(mode==='hats'));
}
pref.strobeMode='auto';frame(.2);
const p=frame(.32,120);
assert.equal(p.light.roll,2,'multiple arrivals between frames');
assert.equal(p.light.flash,1,'simultaneous kick');
assert.equal(frame(.33,16,{blackout:true}).light,undefined);
assert.equal(frame(.34,16,{mix:0}).light,undefined);
a.playing=false;assert.equal(frame(.35).light,undefined);
a.playing=true;pref.strobeEnabled=false;assert.equal(frame(.36).light,undefined);
pref.strobeEnabled=true;
pref.intensity=0;assert.equal(frame(.37).light,undefined);pref.intensity=100;
pref.fx=false;assert.equal(frame(.38).light,undefined);pref.fx=true;
console.log('PASS independent bands, simultaneous hits, offsets, jumps, stop and master switches');
for(const source of ['djay','serato','local']){
  box.live=source==='djay';box.serato=source==='serato';
  a.remote=box.serato;
  a.rhythm=null;
  pref.strobeMode='hats';
  assert.equal(frame(0).lightFeed.kind,'needFile');
  assert.equal(frame(.23).light.treble,0);
  pref.strobeMode='beat';
  pref.strobeEvery='0.125';
  pref.strobeColor='alternate';
  box.resetStrobe();
  const exact=[];
  for(let i=0;i<=120;i++){
    if(box.live){a.phase=i/60*140/60%1;a.phaseAt=ms+1000/60}
    const p=frame(i/60);
    if(p.light.flash)exact.push(p.light.tint);
  }
  assert.equal(exact.length,37);
  assert.ok(exact.every((v,i)=>!i||exact[i-1]!==v));
  assert.ok(!frame(30).light.flash,'no synthetic burst on jump');
  console.log('PASS',source,'· all 37 beat subdivisions in 2 s at 140 BPM');
}
delete a.phase;delete a.phaseAt;
box.live=true;box.serato=false;
pref.strobeMode='auto';pref.strobeEvery='1';
a.rhythm=bytes;
a.gain=0;b.gain=1;
const pair={decks:[a,b]};
assert.equal(frame(1,20,pair).lightFeed.deck,1);
a.gain=1;b.gain=0;
assert.equal(frame(1,20,pair).lightFeed.deck,0);
assert.equal(frame(1,20,{stale:true}).light,undefined);
a.meter=-80;assert.equal(frame(1).light,undefined);
a.meter=-10;a.lowEQ=-1;frame(.245);assert.equal(frame(.29,45).light.flash,0);
a.highEQ=-1;frame(.245);assert.equal(frame(.26).light.treble,0);
a.lowEQ=a.highEQ=0;
box.live=false;box.serato=true;
a.remote=true;
assert.equal(frame(1,20,{...pair,mixer:{weights:[0,.7]}}).lightFeed.deck,1);
assert.equal(frame(1,20,{...pair,mixer:{weights:[0,0]}}).light,undefined);
pref.strobeColor='cover';pref.strobeMode='loop';
a.loop=true;a.beats=.125;a.bpm=120;
frame(.5);a.lastWrap=ms+22;
const wrap=frame(.45,22);
assert.equal(wrap.light.tint,'#184cee');assert.equal(wrap.light.width,20);assert.equal(wrap.light.flash,1);
assert.equal(frame(.45).light.flash,0);
a.synchronized=false;assert.equal(frame(.49).light,undefined);
console.log('PASS DJ source handoff, closed channels, EQ, loop and loss of sync');
for(const phase of [false,true]){
  box.live=phase;box.serato=!phase;
  pref.strobeMode='beat';pref.strobeEvery='1';pref.strobeColor='contrast';
  a.remote=!phase;a.synchronized=true;a.beats=.25;a.a=0;a.b=.125;
  box.resetStrobe();
  let fired=[];
  for(let i=0;i<=100;i++){
    if(i%5===0)a.lastWrap=ms+25;
    if(phase){a.phase=(i%5)*.05;a.phaseAt=ms+25}
    if(frame((i%5)*.025,25).light.flash)fired.push(i);
  }
  assert.deepEqual(fired,[20,40,60,80,100],'continuous quarter-beat loop clock');
}
box.live=box.serato=false;
pref.strobeMode='auto';a.loop=false;a.rhythm=bytes;
for(const gain of [0,50,100,160]){
  pref.strobeLow=gain;pref.strobeHigh=100-gain/2;
  box.resetStrobe();frame(.24);
  const mixed=frame(.29,50);
  assert.equal(mixed.light.flash,gain/100);
  assert.equal(mixed.light.treble,(100-gain/2)/100);
}
console.log('PASS independent gains up to 160% and continuous clock across short loops');
