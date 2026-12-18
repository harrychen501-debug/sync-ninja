'use strict';
// Synthetic events only. No connection to a running DJ app.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'../src/'+name+'.js'),'utf8');
let ms=10000;
const context=vm.createContext({performance:{now:()=>ms},live:true,
 clamp:(n,l,h)=>Math.min(h,Math.max(l,n)),setTimeout(){},clearTimeout(){},
 clearTrackMedia(){},syncTrack(){},faderChanged(){},scrub(){},ring(){},invalidate(){},broadcast(){}});
const run=s=>vm.runInContext(s,context);
run(['cue','live','deckmix'].map(read).join('\n')+'\nfunction setDeck(i){if(active!==i)candidate=-1;active=i}');
const deck=(i,key)=>'/djay/turntable'+i+'/'+key,mixer=(i,key)=>'/djay/mixer/turntable'+i+'/'+key;
function send(items=[],a=-6,b=-6,dt=20){
  ms+=dt;
  context.rows=items.concat([1,2].flatMap((i,j)=>[[deck(i,'playback/time'),ms/1000+30*j],[mixer(i,'meter'),j?b:a]]));
  return JSON.parse(run(`ingest(rows);(()=>{
    const w=deckBlend(decks,active,cross,performance.now(),'level');
    return JSON.stringify({active,shares:djayShares(performance.now(),w),visual:w&&(w.b?w.mix:1-w.mix),cross,lines:decks.slice(0,2).map(d=>d.line)})
  })()`))
}
let s=send([1,2].flatMap(i=>[[deck(i,'song/title'),'Channel '+i],[deck(i,'playback/playing'),1]]));
assert.deepEqual(s.shares,[50,50]);
for(let k=0;k<75;k++)s=send([],-4,-24);
assert.equal(s.active,0);assert.deepEqual(s.shares,[91,9]);
for(let k=0;k<75;k++)s=send([],-24,-4);
assert.equal(s.active,1);assert.deepEqual(s.shares,[9,91]);
for(let k=0;k<20;k++)s=send([],-300,-300);
assert.equal(s.shares,null);assert.equal(s.visual,null);
for(let k=0;k<75;k++)s=send();
assert.deepEqual(s.shares,[50,50]);
ms+=530;assert.equal(run('djayShares(performance.now())'),null);
console.log('PASS djay level-only lead, 20 dB amplitude ratio, silence, stale meter and recovery');
