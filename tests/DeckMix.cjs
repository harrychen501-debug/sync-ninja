'use strict';
// Run with node tests/DeckMix.cjs. All messages stay inside a JS VM.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=['live','deckmix'].map(s=>fs.readFileSync(path.join(__dirname,'../src/'+s+'.js'),'utf8')).join('\n');
function harness() {
  let ms=1000;
  const context=vm.createContext({
    performance:{now:()=>ms},live:true,
    setTimeout(){},clearTimeout(){},clearTrackMedia(d){d.hasMeter=false},
    syncTrack(){},faderChanged(){},clamp:(v,a,b)=>Math.max(a,Math.min(v,b))
  });
  const evaluate=s=>vm.runInContext(s,context);
  evaluate(source+'\nfunction setDeck(n){active=n}');
  function send(events={},dt=16) {
    ms+=dt;
    context.batch=Object.entries(events).map(([key,value])=>{
      const [channel,label]=key.split('/');
      const leaf=({on:'playback/playing',name:'song/title',line:'lineFader',ext:'externalLineFader',meter:'meter'})[label];
      const part=leaf?.includes('/') ? '' : 'mixer/';
      const address=key==='cross' ? 'mixer/crossfader' : part+'turntable'+('ABCD'.indexOf(channel)+1)+'/'+leaf;
      return ['/djay/'+address,value];
    });
    return evaluate('ingest(batch);deckBlend(decks,active,cross,performance.now())');
  }
  return {send,evaluate};
}
const pair=(state,a,b)=>{
  assert.ok(state);assert.equal(state.a,a);assert.equal(state.b,b);
  assert.ok(Number.isFinite(state.clock)&&state.clock>=0);
  assert.ok(state.mix>0&&state.mix<1);
};
const near=(actual,expect,delta=1e-6)=>assert.ok(Math.abs(actual-expect)<delta,actual+' expected '+expect);
const start={'A/name':'one','B/name':'two','A/on':1,'B/on':1};

{
  const {send,evaluate}=harness();
  assert.equal(send({'A/name':'one','B/name':'two','A/on':1,cross:.5}),null);
  // A deck in cue may have its pre-fader meter well above the other one.
  assert.equal(send({'B/on':1,'B/meter':-1,'A/meter':-6,'B/line':0}),null);
  assert.equal(send({'B/line':1,'B/ext':0}),null);
  assert.equal(send({'B/ext':1,cross:0}),null);
  const early=send({cross:.01,'B/meter':-6});pair(early,0,1);
  assert.ok(early.mix<.02);
  assert.equal(send({'B/on':0}),null);
  const equal=send({'B/on':1,cross:.5});pair(equal,0,1);near(equal.mix,.5);
  const hard=send({cross:1});assert.equal(hard,null);assert.equal(evaluate('active'),1);
  const other=send({cross:.9});pair(other,1,0);near(other.mix,.1);
  assert.equal(send({'A/line':0}),null);
  assert.equal(send({'A/line':1,'A/meter':-120}),null);
  console.log('PASS headphone cue, hard cuts, low-level entry and reverse arrival order');
}
{
  const {send,evaluate}=harness();
  assert.equal(send({...start,cross:0}),null);
  let s=send({cross:.25});
  pair(s,0,1);near(s.mix,.25);near(s.clock,0);
  const expected=[.5,.75,.98,.52,.14,.75];
  for (let n=0;n<expected.length;n++) {
    const previous=s, x=expected[n];
    s=send({cross:x});pair(s,0,1);
    assert.ok(Math.abs(s.mix-previous.mix)<Math.abs(x-previous.mix));
    for(let i=0;i<30;i++) s=send();
    pair(s,0,1);near(s.mix,x,.00001);near(s.clock,(n+1)*.496);
    if(x===.75)assert.equal(evaluate('active'),1);
  }
  s=send({'A/line':.8,'A/ext':.5,'B/line':.1,cross:.5},1000);
  near(s.mix,.2);
  s=send({'A/meter':-25},1000);near(s.mix,.2);
  s=send({'B/meter':-25},1000);near(s.mix,.2);
  assert.equal(send({'A/on':0}),null);
  console.log('PASS active-deck changes, reversals, clock continuity, line × external × cross, missing meters');
}
{
  const {send,evaluate}=harness();
  let s=send({...start,'A/meter':-6,'B/meter':-12.02059991328});
  pair(s,0,1);near(s.mix,1/3);
  // Preserve identity through a kick and a brief silence, release sustained silence.
  s=send({'B/meter':0});assert.ok(s.mix>1/3&&s.mix<.43);
  s=send({'B/meter':-110});pair(s,0,1);
  s=send({},110);pair(s,0,1);
  assert.equal(send({},79),null);
  s=send({'B/meter':-6});pair(s,0,1);near(s.clock,0);
  s=send({},1800);near(s.mix,.5,.0001);
  s=send({'B/name':'replacement'});pair(s,0,1);near(s.clock,0);
  s=send({},3400);pair(s,0,1);near(s.clock,0);
  evaluate('resetDeckBlend()');
  s=send();pair(s,0,1);near(s.clock,0);
  console.log('PASS dB conversion, transient smoothing, silence, title changes, reset');
}
{
  const {send}=harness();
  let s=send({'A/name':'one','A/on':1,'C/name':'three','C/on':1,'C/line':.5,cross:.2});
  pair(s,0,2);near(s.mix,1/3);
  s=send({'B/name':'two','B/on':1,'B/line':.51,cross:.5});pair(s,0,2);
  s=send({'B/line':.95});pair(s,0,1);near(s.clock,0);
  s=send({'D/name':'four','D/on':1,cross:1});pair(s,1,3);
  s=send({'B/on':0,'A/on':0,cross:.5});pair(s,3,2);
  s=send({'C/on':0});assert.equal(s,null);
  console.log('PASS same-side mixes and stable dominant pair across three and four playing decks');
}
