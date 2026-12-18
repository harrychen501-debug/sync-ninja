'use strict';
// node tests/SeratoSelection.cjs — no Serato process, UI, database or network.
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../src/serato.js'),'utf8');
const song=(deck,start=1000+deck)=>({deck,started:start,title:'Tune '+deck,album:'LP',artist:'Performer',duration:200,bpm:112});
const timer=(deck,t)=>({deck,elapsed:t,remaining:200-t});
function studio(){
  let now=10000;
  const toggle={checked:true};
  const c=vm.createContext({
    performance:{now:()=>now},lastStats:0,$:()=>toggle,
    track:i=>({i,title:'',token:0,playing:false,time:0,rows:[]}),
    clearTimeout(){},clearTrackMedia(){},command(){},syncTrack(){},invalidate(){},
    clamp:(n,lo,hi)=>Math.min(hi,Math.max(lo,n))
  });
  const run=s=>vm.runInContext(s,c);
  run(source+'\nserato=true;stStatus="reading";');
  function load(...tracks){c.tracks=tracks;run('seratoTracks({running:true,tracks})')}
  function frame(readings=[],dt=100,latency=0){
    now+=dt;c.frame={readings,latency,status:'reading'};
    return run('seratoTime(frame);advanceSerato(performance.now());stActive');
  }
  // Start with one deck unambiguously playing.
  load(song(0));
  for(let i=0;i<5;i++)frame([timer(0,40+i*.1)]);
  assert.equal(run('stActive'),0);
  assert.ok(run('stDecks[0].synchronized && stDecks[0].playing'));
  return {run,load,frame};
}
const check=(name,fn)=>{
  try {fn(studio());console.log('PASS',name)}
  catch(e){process.exitCode=1;console.error('FAIL',name,e.message)}
};
check('one duplicate timestamp must not transfer lyrics to a newer paused deck',({load,frame})=>{
  load(song(0),song(1));
  assert.equal(frame([timer(0,40.4),timer(1,0)]),0);
});
check('a brief OCR dropout must not transfer lyrics to a deck without OCR',({load,frame})=>{
  load(song(0),song(2));
  assert.equal(frame([],350),0);
});
check('two moving decks keep the current leader until it stops, or a manual lock wins',({load,frame,run})=>{
  load(song(0),song(1));
  for(let i=0;i<6;i++)assert.equal(frame([timer(0,40.5+i*.1),timer(1,12+i*.1)]),0);
  for(let i=0;i<12;i++)frame([timer(0,41),timer(1,12.6+i*.1)]);
  assert.equal(run('stActive'),1);
  run('stLocked=0');
  assert.equal(frame([timer(0,41),timer(1,13.8)]),0);
});
check('an older queued sample cannot acquire clock lock on a different song',({load,frame,run})=>{
  load({...song(0,1001),title:'Next'});
  frame([timer(0,40.5)],100,.4);
  frame([timer(0,40.6)],100,.4);
  assert.equal(run('!!stDecks[0].synchronized'),false);
});
check('two isolated remaining readings must not snap to the position of another song',({frame,run})=>{
  frame([{deck:0,remaining:50}]);
  frame([{deck:0,remaining:49.9}]);
  assert.ok(run('stDecks[0].time<42'));
});
check('mismatched duration never seeks and valid pairs can recover after a seek',({frame,run})=>{
  for(let i=0;i<3;i++)frame([{deck:0,elapsed:120+i*.1,remaining:70-i*.1}]);
  assert.ok(run('stDecks[0].time<42'));
  for(let i=0;i<4;i++)frame([timer(0,120+i*.1)]);
  assert.ok(run('Math.abs(stDecks[0].time-120.3)<.02'));
});
check('same-second alternate release gets fresh track metadata',({load,run})=>{
  load({...song(0),album:'Alternate',bpm:128});
  assert.equal(run('stDecks[0].album'),'Alternate');
  assert.equal(run('stDecks[0].bpm'),128);
});
check('same song, following a stable timer after a missing frame',({frame,run})=>{
  frame([],200);frame([timer(0,40.7)]);frame([timer(0,40.8)]);
  assert.ok(run('stDecks[0].playing && Math.abs(stDecks[0].time-40.8)<.02'));
});
check('same-second new history entry invalidates the previous timer',({load,run,frame})=>{
  load({...song(0),entryID:103});
  frame([timer(0,0)]);frame([timer(0,.1)]);
  assert.ok(run('stDecks[0].synchronized'));
  load({...song(0),entryID:104});
  assert.ok(!run('stDecks[0].synchronized'));
});
check('unknown history duration requires consistent counter sums',({load,run,frame})=>{
  load({...song(0,2000),duration:0});
  frame([{deck:0,elapsed:15}]);frame([{deck:0,elapsed:15.1}]);
  assert.ok(!run('stDecks[0].synchronized'));
  frame([timer(0,15.2)]);
  frame([{deck:0,elapsed:15.3,remaining:191}]);
  assert.ok(!run('stDecks[0].synchronized'));
  frame([timer(0,15.4)]);frame([timer(0,15.5)]);
  assert.ok(run('stDecks[0].synchronized && stDecks[0].playing'));
});
check('isolated counters can extend a verified timeline but cannot create a seek',({frame,run})=>{
  frame([{deck:0,elapsed:40.5}]);frame([{deck:0,remaining:159.4}]);
  assert.ok(run('Math.abs(stDecks[0].time-40.6)<.01'));
  frame([{deck:0,elapsed:78}]);frame([{deck:0,elapsed:78.1}]);
  assert.ok(run('stDecks[0].time<42'));
});
check('two contradictory pairs clear the previous lyrics, a single error can recover',({frame,run})=>{
  frame([{deck:0,elapsed:30,remaining:130}]);
  assert.ok(run('stDecks[0].synchronized'));
  frame([timer(0,40.6)]);
  assert.ok(run('stDecks[0].synchronized'));
  frame([{deck:0,elapsed:30.1,remaining:129.9}]);frame([{deck:0,elapsed:30.2,remaining:129.8}]);
  assert.ok(!run('stDecks[0].synchronized'));
});
check('a held deck does not overtake another paused deck when it was loaded last',({load,frame})=>{
  load(song(0),song(1));
  for(let i=0;i<10;i++)assert.equal(frame([timer(0,40.4),timer(1,0)]),0);
});
const optical=(run,deck,t=5,name='Fresh title')=>run('seratoTime('+JSON.stringify({
  status:'reading',latency:0,readings:[{deck,elapsed:t,remaining:160-t}],
  labels:[{deck,title:name,artist:'歌手',duration:160}]
})+')');
check('optical B requires repeat and survives session polling while A stays in front',({load,frame,run})=>{
  optical(run,1);assert.equal(run('stDecks[1].title'),'');
  frame([timer(0,40.5)],650);optical(run,1,5.65);
  assert.equal(run('stDecks[1].title'),'Fresh title');
  load(song(0));assert.ok(run('stDecks[1].optical'));
  for(let i=0;i<3;i++)frame([timer(0,40.6+i*.1),{deck:1,elapsed:5.75+i*.1,remaining:154.25-i*.1}]);
  assert.ok(run('stDecks[1].synchronized&&stDecks[0].synchronized&&stActive===0'));
  load(song(0),{...song(1),duration:160,title:'Fresh title',artist:'歌手',entryID:112});
  assert.ok(run('!stDecks[1].optical&&stDecks[1].entryID===112&&stDecks[1].synchronized'));
});
check('stale record may be replaced only by a confirmed visible track with matching timer pair',({load,frame,run})=>{
  load(song(0),song(1));optical(run,1);frame([],750);optical(run,1);
  assert.ok(run('stDecks[1].optical'));
  frame([],150);load(song(0),song(1));assert.ok(run('stDecks[1].optical'));
  load(song(0),{...song(1),title:'Another recording',entryID:15});
  assert.equal(run('stDecks[1].title'),'Another recording');
});
check('no cross-deck leaks, disagreeing labels or stale fallback on clock disable',({frame,run})=>{
  optical(run,1);frame([],750);optical(run,1,10,'Something else');
  assert.equal(run('stDecks[1].title'),'');
  frame([],750);optical(run,1,10,'Something else');
  assert.ok(run('stDecks[1].optical'));
  run("seratoTime({status:'window'})");
  assert.ok(run("!stDecks[1].title&&stDecks[0].title==='Tune 0'&&!stDecks[0].synchronized"));
});
check('mismatched lengths cannot identify B and stale labels expire',({frame,run})=>{
  for(let i=0;i<3;i++){
    frame([],500);
    run("seratoTime({status:'reading',latency:0,labels:[{deck:1,title:'Other song',artist:'Artist',duration:240}],readings:[{deck:1,elapsed:0,remaining:168}]})");
  }
  assert.equal(run('stDecks[1].title'),'');
  optical(run,1);frame([],750);optical(run,1);assert.ok(run('stDecks[1].optical'));
  frame([],3600);assert.equal(run('stDecks[1].title'),'');
});
