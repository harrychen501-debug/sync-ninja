'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=['cue','live','deckmix','serato'].map(f=>fs.readFileSync('src/'+f+'.js','utf8')).join('\n');
const ctx={$:()=>({}),prefs:{mixSource:'voice'},performance:{now:()=>1000},clamp:(x,a,b)=>Math.max(a,Math.min(b,x)),
  allTracks:()=>decks,command:(action,data)=>messages.push([action,data]),assert};
const messages=[];
vm.createContext(ctx);
const run=s=>vm.runInContext(s,ctx);
run('globalThis.window=globalThis;\n'+source);
const decks=run('decks');
const bin=(token,share,rms)=>({token,block:0,share:Array(384).fill(share),rms:Array(384).fill(rms)});
function pair(){
  run('resetDeckBlend();locked=-1;active=0;cross=.5;');
  decks.forEach((d,i)=>Object.assign(d,{at:995,meterAt:995,hasMeter:true,meter:-6,line:1,ext:1,
    title:'Deck '+i,playing:i<2,found:true,time:2,duration:120,mediaToken:i+1,voice:null,stems:null}));
  ctx.a=bin(1,.2,.08);ctx.b=bin(2,.8,.02);
  run('receiveVoice(a);receiveVoice(b)');
}
const close=(x,y)=>assert.ok(Math.abs(x-y)<.000001,x+' vs '+y);
function blend(ms=1000){run("resetDeckBlend()");return run("deckBlend(decks,0,cross,"+ms+",'voice')")}
pair();
close(blend().mix,.8);
assert.equal(run('chooseDeck(1000,true)'),1);
assert.equal(run('locked=0;chooseDeck(1000,true)'),0);
decks[1].stems={vocals:{mute:1}};
close(blend().mix,0);
decks[1].stems={vocals:{audibleVolume:.5}};
close(blend().mix,2/3);
decks[1].stems={drums:{solo:true}};
close(blend().mix,0);
decks[0].line=0;assert.equal(blend(),null);
pair();
decks[1].time=11;
assert.equal(blend().voice,'pending');close(blend().mix,.5);
decks[1].time=2;decks[1].at=100;assert.equal(blend().voice,'clock');close(blend().mix,.5);
decks[1].at=995;decks[1].found=false;decks[1].voice=null;
assert.equal(blend().voice,'file');
decks[1].mediaToken=8;run('receiveVoice(b)');assert.equal(decks[1].voice,null);
decks[1].meterAt=1;assert.equal(blend(),null);
pair();
ctx.a=bin(1,0,0);ctx.b=bin(2,.003,.0007);run('receiveVoice(a);receiveVoice(b)');
decks[0].line=.5;
assert.equal(blend().voice,'quiet');close(blend().mix,2/3);
pair();
decks[2].playing=decks[3].playing=true;
ctx.c=bin(3,1,.03);ctx.d=bin(4,.03,.004);
run('receiveVoice(c);receiveVoice(d)');
const many=blend();
assert.deepEqual([many.a,many.b].sort(),[1,2]);
pair();
run('requestVoice(decks,1000,true);requestVoice(decks,1100,true);requestVoice(decks,1200,false)');
assert.equal(messages.length,2);
assert.equal(messages[0][1].items.find(q=>q.token===1).block,1);assert.equal(messages[1][1].items.length,0);
run(`Object.assign(stDecks[0],decks[0],{remote:true,synchronized:true});
     Object.assign(stDecks[1],decks[1],{remote:true,synchronized:true});
     stMixer=readSeratoMixer({up:[1,1]});resetDeckBlend()`);
close(run("deckBlend(stDecks,0,.5,1000,'voice',stMixer.weights).mix"),.2);
assert.equal(run('seratoMixLead(stDecks[1],1000,true).i'),0);
assert.equal(run('stMixer=readSeratoMixer({up:[0,1]});seratoMixLead(stDecks[0],1000,false).i'),1);
assert.equal(run('stDecks[1].synchronized=false;deckBlend(stDecks,0,.5,1000,"voice",[1,1])'),null);
console.log('PASS local vocal RMS, meter fraction, solo, fallback, stale responses, locks, four decks and Serato');
const rows=[{start:0,text:'Midnight — The DJ'},{start:1,text:'Artist: The DJ'},
  {start:5,text:'Hello'},{start:12,text:'Midnight'}];
ctx.rows=rows;
const clean=run('withoutIntroCredits(rows,{title:"Midnight",artist:"The DJ"})');
assert.equal(clean[0],rows[2]);assert.equal(clean[1],rows[3]);assert.equal(rows.length,4);
assert.equal(run('withoutIntroCredits([{start:0,text:"Hi",words:[{start:0}]}],{title:"Hi"}).length'),1);
console.log('PASS hidden opening credits, preserved sung words and subsequent title lines');
