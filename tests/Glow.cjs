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
assert.deepEqual(disc(1.12),disc(1.12+360/200));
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
console.log('PASS GLOW · '+modes.length+' stage themes, 20 zones, 5 direction overrides, vinyl phase, 6 mixes, artwork, blackout, idle and strobe');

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
