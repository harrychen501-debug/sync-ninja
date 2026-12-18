'use strict';
// Synthetic events only. No connection to a running DJ app.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'../src/'+name+'.js'),'utf8');
const near=(a,b,tol=.00001)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
let time=3000;
const box=vm.createContext({performance:{now:()=>time},clamp:(x,a,b)=>Math.max(a,Math.min(x,b)),
  $:()=>({checked:false}),invalidate(){},clearTimeout(){},clearTrackMedia(){},syncTrack(){},
  command(){},faderChanged(){},ring(){},scrub(){},lastStats:0});
const run=s=>vm.runInContext(s,box);
run(['live','deckmix','serato'].map(read).join('\n')+'\nselectSerato(true);');
const sample=(deck,rate)=>({deck,entryID:-1000-deck,started:deck,title:'Track '+deck,artist:'Artist',album:'LP',
  duration:320,bpm:120,sequence:1,rate,position:24+deck*101});
const a=sample(0,1),b=sample(1,1),channels=[a,b];
const pos=(x,l=1,r=1)=>({cross:x,up:{0:l,1:r}});
const send=(mixer,dt=20,refresh=true,source='level')=>{
  time+=dt;
  if(refresh)for(const d of channels){d.sequence++;d.position+=dt/1000*d.rate}
  box.packet={state:'paired',tracks:channels,mixer};box.source=source;
  return JSON.parse(run(`seratoRemote(packet);advanceSerato(performance.now());(()=>{
    const v=seratoPairReady()?deckBlend(stDecks,stActive,cross,performance.now(),source,stMixer.weights):null;
    return JSON.stringify({active:stActive,t:stDecks[stActive].time,share:stMixer?.share,card:seratoShares(),visual:v&&(v.b?v.mix:1-v.mix)})
  })()`));
};
const hard=(x,l,r,id)=>{
  const s=send(pos(x,l,r));
  assert.equal(s.active,id);assert.equal(s.visual,null);assert.equal(s.card[id],100);near(s.t,channels[id].position)
};
hard(0,1,1,0);
let s=send(pos(.2));near(s.visual,.2);assert.equal(s.active,0);
s=send(pos(.75));assert.equal(s.active,0);
s=send(pos(.75),110);assert.equal(s.active,0);
s=send(pos(.75),15);assert.equal(s.active,1);near(s.t,b.position);
for(let i=0;i<200;i++){s=send(pos(i%2?.47:.53));assert.equal(s.active,1)}
hard(1,1,1,1);hard(.5,1,0,0);hard(.5,0,1,1);
for(const [x,l,r,want] of [[.5,.25,.75,.75],[.25,.5,1,.4],[.5,.8,.2,.2],[.6,.1,.4,6/7],[.95,.5,.5,.95]]){
  s=send(pos(x,l,r));s=send(pos(x,l,r),900);
  near(s.visual,want);near(s.share,want);assert.equal(s.active,+(want>.5));
  assert.equal(s.card[0]+s.card[1],100)
}
s=send(pos(.5,0,0));assert.equal(s.visual,null);assert.deepEqual(s.card,[0,0]);
run('stLocked=0; followSerato()');s=send(pos(.91));assert.equal(s.active,0);near(s.visual,.91);
run('stLocked=-1; followSerato(performance.now(),true)');assert.equal(run('stActive'),1);
hard(0,1,1,0);hard(1,1,1,1);
b.rate=0;s=send(pos(.8));assert.equal(s.active,0);assert.equal(s.visual,null);const pause=b.position;
s=send(pos(0),20);s=send(pos(0),1260,false);
assert.equal(s.active,0,'a paused cue cannot replace a stale playing deck');
assert.equal(run('stDecks[0].synchronized'),false);
assert.equal(run('stDecks[1].synchronized'),true);
s=send(pos(0));assert.equal(run('stDecks[0].synchronized'),true);
b.rate=1;send(pos(.8));s=send(pos(.8),200);assert.equal(s.active,1);
a.rate=0;s=send(pos(.9));const fixed=a.position;send(pos(.1),30,false);near(run('stDecks[0].time'),fixed);
s=send(pos(.8),1240,false);assert.equal(run('stDecks[1].synchronized'),false);assert.equal(s.visual,null);
a.rate=1;s=send(pos(.7));assert.equal(run('stDecks[1].synchronized'),true);
s=send({cross:1,up:{0:1}});assert.equal(s.card,null);assert.equal(s.visual,null);
s=send({up:{0:.85,1:.15}});near(s.visual,.15);near(s.share,.15);
const c=sample(2,1);channels.push(c);s=send(pos(.5));assert.equal(s.card,null);assert.equal(s.visual,null);
channels.pop();s=send(pos(.5),15,true,'low');assert.equal(s.visual,null);
run('stDecks[0].lowRMS=Array(8000).fill(.33);stDecks[1].lowRMS=Array(8000).fill(.11)');
s=send(pos(.5),16,true,'low');near(s.visual,.25);
run('stDecks[0].lowRMS=stDecks[1].lowRMS=Array(8000).fill(0)');
s=send(pos(.5),16,true,'low');assert.equal(s.visual,null);
run("seratoRemote({state:'offline',tracks:[]})");assert.equal(run('stMixer'),null);assert.equal(run('blendPair'),null);
s=send(null);assert.equal(s.card,null);assert.equal(s.visual,null);
console.log('PASS cuts, 120 ms handoff, centre jitter, low band, locks, missing data, reconnection, timers and C/D isolation');
