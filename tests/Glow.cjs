'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const G=require('../src/glow-engine.js');
const html=fs.readFileSync('src/index.html','utf8');
const back=html.split('id="back"')[1].split('</select>')[0];
const modes=Array.from(back.matchAll(/value="([^"]+)"/g),r=>r[1]).filter(m=>!['genre','random'].includes(m));
assert.deepEqual(modes.sort(),Object.keys(G.specs).sort());
const colors={primary:'#5c21df',secondary:'#11bdca',accent:'#ff3a65'};
const design={fx:true,intensity:100,mixFX:'fade',back:'mesh',artColors:colors,seed:5};
const sample=t=>({stamp:t*1000,clock:t,travel:t,flow:t*.91,flight:t*5.1,time:t,bpm:128,playing:true,
  phase:t*128/60%1,attack:.27,kick:.6,track:'a',seed:11,energy:.42});
function valid(frame){
  const pixels=frame.pixels;
  assert.equal(pixels.length,20);
  assert(pixels.every(x=>/^#[0-9a-f]{6}$/.test(x)));
  assert(new Set(pixels).size<=4);
  return pixels;
}
const outputs=new Set();
for(const back of modes){
  const a=new G.Renderer(),b=new G.Renderer(),d={...design,back};
  const frames=[];
  for(let i=0;i<160;i++){
    const p=sample(i/20);
    const v=valid(a.render(p,d)),w=valid(b.render(p,d,{reverse:true}));
    assert.deepEqual(v,w.slice().reverse());
    frames.push(v.join(''));
    if(back==='black')assert(v.every(c=>c==='#000000'));
  }
  if(!['album','black'].includes(back))assert(new Set(frames).size>5,back);
  outputs.add(frames.join(''));
  const reset=new G.Renderer(),still={...d,fx:false};
  assert.deepEqual(reset.render(sample(4),still).pixels,reset.render(sample(4.7),still).pixels);
}
assert.equal(outputs.size,modes.length);
const d={...design,back:'vinyl'};
const disc=t=>new G.Renderer().render(sample(t),d).pixels;
// The original platter graphic still spins at 200 degrees/s. The strip now
// travels in beats: same head at the next beat, same colors after four.
assert.deepEqual(disc(1.12).map(c=>c==='#000000'),disc(1.12+60/128).map(c=>c==='#000000'));
assert.deepEqual(disc(1.12),disc(1.12+4*60/128));
assert.notDeepEqual(disc(1.2),disc(1.12));
const e=new G.Renderer();
const p=sample(.95);
const forward=e.render(p,d);
assert.deepEqual(e.render({...p,blackout:true},d).pixels,Array(20).fill('#000000'));
assert.deepEqual(e.render(p,d),forward);
for(const back of modes.filter(m=>m!=='black')){
  const spec={...design,back};
  const f=direction=>new G.Renderer().render(p,spec,{direction}).pixels;
  assert.deepEqual(f('up'),f('down').reverse());
  for(const dir of ['in','out','burst'])assert.deepEqual(f(dir),f(dir).reverse());
}
const mix=new G.Renderer();
const alternate={primary:'#ff8814',secondary:'#fd1101',accent:'#fbdd31'};
for(const mixFX of ['fade','add','exclusion','intrusion','cut','rgb']){
  for(const i of Array.from({length:160},(_,n)=>n)){
    const t=i/22,q=sample(t);
    const scenes=[{...q,mode:'tunnel',artColors:colors,artId:1},{...q,track:'b',mode:'psy',artColors:alternate,artId:2}];
    const blend={scenes,beat:t*2,mix:(1-Math.cos(t*2))*.5};
    valid(mix.render({...q,blend},{...d,mixFX,mixCovers:i>=7&&i<78}));
    if(i===75)assert.equal(mix.cover,1);
    if(i===150)assert.equal(mix.cover,0);
  }
}
const hold=new G.Renderer();
const parked={mode:'warp',age:800,light:68};
assert.deepEqual(hold.render(p,d,{},parked).pixels,hold.render({...p,time:99,stamp:1100,track:'next',kick:0},{...design,back:'jelly'}, {},parked).pixels);
assert.notDeepEqual(hold.render(p,d,{},parked).pixels,hold.render(p,d,{},{...parked,age:1300}).pixels);
assert.deepEqual(new G.Renderer().render({...p,mix:0},d).pixels,Array(20).fill('#000000'));
const flash=new G.Renderer();
flash.pulse({...p,light:{flash:1,tint:'white'}});
const strobed=flash.render({...p,stamp:p.stamp+35},{...d,strobeEnabled:true});
assert.deepEqual(strobed.pixels,Array(20).fill('#ffffff'));
assert.deepEqual(flash.render({...p,stamp:p.stamp+160},{...d,strobeEnabled:true}),forward);
assert.deepEqual(new G.Renderer().render(p,d),new G.Renderer().render(p,{...d,current:'#00ff00',colorMode:'manual'}));
console.log('PASS GLOW · '+modes.length+' stage themes, 20 zones, 5 direction overrides, vinyl beat phase, 6 mixes, artwork, blackout, idle and strobe');

// Four beats, including retargeting before the first manual change settles.
{
  const live=new G.Renderer(),q={...sample(0),bpm:120,loaded:['a','b']};
  const opt={source:{slot:0,artId:1,custom:false}};
  const run=(ms,back,extra={})=>{
    const output=live.render({...q,stamp:ms,...extra},{...design,back},opt);
    valid(output);return output;
  };
  const weight=mode=>live.clock.layers.find(s=>s.mode===mode)?.weight||0;
  run(0,'static');run(40,'warp');assert.equal(weight('static'),1);
  run(540,'warp');assert.equal(weight('warp'),.15625);
  run(1040,'warp');assert.equal(weight('warp'),.5);
  run(1070,'static');assert.equal(weight('warp'),.5);
  run(1570,'static');assert.equal(weight('warp'),.421875);
  run(2070,'static');assert.equal(weight('warp'),.25);
  run(2570,'static');run(3070,'static');assert.equal(weight('warp'),0);
  function mix(t,value,style='fade',beat=.6,covers=false) {
    const scenes=[{...q,slot:0,artId:4,mode:'static',artColors:colors},
      {...q,track:'b',slot:1,artId:5,mode:'warp',artColors:alternate}];
    return live.render({...q,stamp:t,blend:{scenes,a:0,b:1,mix:value,beat}},
      {...design,back:'static',mixFX:style,mixCovers:covers},opt);
  }
  mix(3110,.8);assert.equal(weight('warp'),0);
  mix(3610,.8);mix(4110,.8);assert.equal(weight('warp'),.4);
  mix(4610,.8);mix(5110,.8);assert.equal(weight('warp'),.8);
  // Time division is only a hard cut after the sleeve bridge has settled.
  for(let t=5200;t<=7300;t+=50)mix(t,.37,'intrusion',.65,true);
  assert.equal(live.cover,1);
  for(let t=7350;t<=7800;t+=50)mix(t,.37,'intrusion',.7,true);
  assert.equal(weight('warp'),0);
  mix(7850,.37,'intrusion',.24,true);assert.equal(weight('warp'),1);
  mix(7900,.37,'intrusion',.44,true);assert.equal(weight('warp'),0);
  mix(7950,.37,'intrusion',.5,false);
  mix(8450,.37,'intrusion',.5,false);
  const half=live.cover;assert(half>0&&half<1);
  mix(8500,.37,'intrusion',.5,true);assert.equal(live.cover,half);
  mix(9000,.37,'intrusion',.5,true);assert(live.cover>half);
  // The same physical slot loading a different song suppresses old pixels.
  const replace=run(9050,'mesh',{track:'c',loaded:['c',null]});
  assert.equal(weight('mesh'),1);
  assert.deepEqual(replace.pixels,new G.Renderer().render({...q,stamp:9050,track:'c',loaded:['c',null]},
    {...design,back:'mesh'},opt).pixels);
  console.log('PASS GLOW · exact 4-beat stage weights, reversals, time-share cuts, sleeve bridge reversal and deck replacement');
}

// The strip and the projector share the actual tempo and OSC helpers.
{
  const vm=require('node:vm');
  const host={live:true,clamp:(v,a,b)=>Math.max(a,Math.min(v,b))};
  vm.runInNewContext(fs.readFileSync('src/strobe.js','utf8'),host);
  const timing={time:host.lightTime,beat:host.lightBeat,position:host.beatPosition};
  const clock=new G.BeatGrid();
  const a={i:0,time:10,base:120,bpm:150},b={i:1,time:5,base:96,bpm:96};
  const read=(q,ms,extra={})=>clock.read(q,{track:q.i,playing:true,...extra},ms,timing);
  const near=(v,w)=>assert(Math.abs(v-w)<1e-7,v+' vs '+w);
  near(read(a,1000),20);near(read(b,1000),8);
  a.time+=.125;b.time+=.1;
  near(read(a,1100),20.25);near(read(b,1100),8.16);
  a.time=9.5;near(read(a,1116,{scratch:.8,scratchDir:-1}),19);
  a.time=7;near(read(a,1130,{playing:false}),14);
  a.loop=true;a.a=7;a.b=7.25;a.time=7.2;near(read(a,1230),14.4);
  a.time=7.01;a.lastWrap=1280;near(read(a,1280),14.52);
  a.loop=false;a.cueAt=1300;a.time=2.25;near(read(a,1300),4.5);
  a.phase=.99;a.phaseAt=1350;a.bar=2;a.beat=1;near(read(a,1350),4.99);
  a.time+=.02;a.phase=.03;a.phaseAt=1366;near(read(a,1366),5.03);
  clock.clear();assert.equal(clock.history.size,0);
  assert.equal(read({i:2,time:0},1400),null);
  console.log('PASS GLOW · shared OSC phase, base BPM, pitch, cue, scratch, loop return, pause and two independent decks');
}

{
  const strip=(t,bpm,extra={})=>({...sample(t),bpm,attack:0,kick:0,...extra});
  const mask=frame=>frame.pixels.map(c=>c==='#000000'?'0':'1').join('');
  const dark=f=>f.pixels.every(c=>c==='#000000');
  for(const bpm of [80,120,160,180])for(const rate of [.5,1,2,4]){
    const pattern=(turns,extra={})=>new G.Renderer().render(
      strip(60/bpm*turns/rate,bpm,extra),design,{rate,direction:'up'});
    const start=mask(pattern(.14));
    const next=mask(pattern(1.14));
    // The primary head returns each cycle. At fast tempos the thin marker
    // also advances on a separate three-over-four path.
    for(const n of [0,1,2,19])assert.equal(next[n],start[n]);
    assert.equal(mask(pattern(.14+rate*4)),start);
    assert.notEqual(mask(pattern(.49)),start);
    assert.equal(mask(pattern(1.14,{stripBeat:.14/rate})),start);
    const live=new G.Renderer(),on=new Set(),black=new Set();
    for(let i=0;i<480;i++){
      const t=i/120;
      const f=live.render(strip(t,bpm),design,{rate,direction:'up'});
      assert.equal(f.mode,'zones');
      assert(new Set(f.pixels).size<=2);
      f.pixels.forEach((c,j)=>(c==='#000000'?black:on).add(j));
      if(dark(f))assert(f.edge);
    }
    assert.equal(on.size,20);assert.equal(black.size,20);
  }
  // Simulate an unfortunate exact cadence of two writes per 100 ms.
  const phases=new Set();
  for(let i=0;i<40;i++){
    const f=new G.Renderer().render(strip(i*.1,150),design,{rate:4,direction:'up'});
    phases.add(mask(f));
  }
  assert(phases.size>=10,'a fast head must remain readable at a resonant update rate');
  for(const back of modes.filter(x=>x!=='black')){
    const config={...design,back};
    const run=(beat,more={})=>new G.Renderer().render(strip(beat/2,120,more),config,{burst:true});
    assert(run(1).pixels.every(c=>c==='#ffffff'),back);
    assert(dark(run(1.36))&&run(1.36).edge,back);
    assert(dark(run(1.16,{loop:true})),back);
    assert.equal(run(1,{blackout:true}).mode,'off');
    assert.equal(run(1,{playing:false}).edge,false);
    assert.equal(run(1,{mix:0}).pixels[0],'#000000');
    const idle=new G.Renderer().render(strip(.5,120),config,{burst:true},{mode:back,age:300});
    assert(!idle.edge);
  }
  const transient=new G.Renderer();
  const read=(ms,kick,attack,active=true)=>transient.render(
    strip(ms/1000,0,{kick,attack}),design,{burst:active});
  const hit=read(100,1,0);
  assert(hit.edge&&!dark(hit));assert(dark(read(162,1,0)));
  assert(!read(229,1,0).edge,'sustained level must release');
  const hat=read(246,0,1);
  assert(hat.edge&&!dark(hat));assert.notEqual(hat.pixels[0],hit.pixels[0]);
  assert(!read(266,0,1,false).edge,'turning the strip strobe off clears its pulse');
  const stopped=new G.Renderer(),base=strip(.13,120);
  stopped.pulse({...base,light:{flash:1,tint:'white'}});
  assert.deepEqual(stopped.render(base,{...design,strobeEnabled:true},{burst:false}),
    new G.Renderer().render(base,design,{}));
  assert.deepEqual(stopped.render(base,{...design,fx:false},{burst:true}),
    new G.Renderer().render(base,{...design,fx:false},{}));
  console.log('PASS GLOW · 4 tempos × 4 chase rates, all zones, strobe isolation, dark beats, true onsets without a tempo and all themes');
}
