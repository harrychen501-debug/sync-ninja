'use strict';
// Run node tests/Low.cjs. Two temporary WAVs are generated, analyzed
// through the actual LocalMedia callback and removed without playback. No
// user library, OSC socket, network, device or UI is involved.
const {execFileSync}=require('node:child_process'),fs=require('node:fs');
const vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const src=path.resolve(__dirname,'../src');
const read=name=>fs.readFileSync(path.join(src,name+'.js'),'utf8');
const folder=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'sync-ninja-fixtures-'));
let media;
try {
  const binary=path.join(folder,'measure');
  execFileSync('swiftc',['-swift-version','5',path.join(src,'LocalMedia.swift'),path.join(src,'Rhythm.swift'),path.join(__dirname,'Low.swift'),'-o',binary],{cwd:folder,timeout:60000});
  media=JSON.parse(execFileSync(binary,[],{cwd:folder,encoding:'utf8',timeout:12000}));
} finally {fs.rmSync(folder,{recursive:true,force:true})}
assert.equal(media.length,2);
for(const [n,d] of media.entries()){
  const low=d.lowShare[n?62:12],high=d.lowShare[n?12:62];
  assert.ok(low>.8&&high<.005);
  assert.equal(d.lowShare[162],0);
  assert.ok(d.lowShare[187]>.8,'energy ratio lost on the quieter track');
  console.log('PASS',n?'48 kHz stereo antiphase':'44.1 kHz mono','60 Hz',low.toFixed(6),'5400 Hz',high.toFixed(6));
}
const app=read('app');
const callbacks=app.slice(app.indexOf('const requests=new Map()'),app.indexOf('async function onlineCover'));
assert.ok(callbacks.includes('function mediaUpdate'));
const source=[read('live'),read('motion'),read('deckmix'),callbacks,'let lastStats=0;function setDeck(i){active=i}'].join('\n');
function harness(){
  let ms=1000;
  const box=vm.createContext({performance:{now:()=>ms},live:true,media,atob,
    command(){},faderChanged(){},clearTimeout(){},setTimeout(){},syncTrack(){},
    clamp:(x,l,h)=>Math.max(l,Math.min(x,h))});
  const run=code=>vm.runInContext(code,box);
  run(source);
  function send(packets={},dt=16){
    ms+=dt;
    box.batch=[];
    for(const [slot,fields] of Object.entries(packets)){
      const n=slot==='A'?1:2;
      for(const [field,value] of Object.entries(fields)){
        const mixer=['meter','lineFader','externalLineFader','eq/low'].includes(field);
        box.batch.push(['/djay/'+(mixer?'mixer/':'')+'turntable'+n+'/'+field,value]);
      }
    }
    run('ingest(batch)');
  }
  const query=(mode='low')=>run("deckBlend(decks,active,cross,performance.now(),'"+mode+"')");
  const load=i=>run('matchFile(decks['+i+']);mediaUpdate({...media['+i+'],token:decks['+i+'].mediaToken})');
  const base={'playback/playing':1,'playback/bpm':120,'playback/phase':.26};
  send({A:{...base,'song/title':'A'},B:{...base,'song/title':'B'}});
  function step(pos,params={},dt=900,mode='low'){
    const common={meter:-6};
    if(pos!=null)common['playback/time']=pos;
    send({A:{...common,...params.A},B:{...common,...params.B}},dt);
    assert.equal(run('cross'),.5,'crossfader moved');
    return query(mode);
  }
  return {run,send,step,query,load};
}
function share(s,want,tol=.0015) {
  assert.ok(s,'missing pair');
  assert.ok(Number.isFinite(s.beat)&&s.beat>=0&&s.beat<1);
  const value=s.b===1?s.mix:1-s.mix;
  assert.ok(Math.abs(value-want)<tol,'B fraction '+value+' expected '+want);
  return value;
}
{
  const {query,step,send,load}=harness();
  assert.equal(step(.5),null,'no files');
  share(query('level'),.5);
  load(0);assert.equal(query(),null,'missing B file');
  load(1);
  const a=share(query(),0),b=share(step(2.5),1);
  share(query('level'),.5);
  assert.equal(step(8.5),null,'position past EOF');
  share(query('level'),.5);
  share(step(4.5),.5);
  send({A:{meter:-6,'playback/time':4.54},B:{meter:-6}},501);
  assert.equal(query(),null,'stale B playhead');
  share(query('level'),.5);
  send({B:{'playback/time':4.55}});
  share(query(),.5);
  send({A:{'playback/time':4.61,meter:-6},B:{'playback/time':4.61}},501);
  assert.equal(query(),null,'stale meter in low mode');
  assert.equal(query('level'),null,'stale meter in level mode');
  send({B:{'song/title':'C',meter:-6,'playback/time':4.54}});
  assert.equal(query(),null,'stale analysis leaked to next song');
  share(query('level'),.5);
  console.log('PASS opposed tones B shares',a.toFixed(5),b.toFixed(5),'missing, replaced, past EOF, stale playhead and stale meter');
}
{
  const {step,query,load}=harness();
  load(0);load(1);
  share(step(4.5),.5);
  share(step(4.5,{B:{'eq/low':-1}}),0);
  share(query('level'),.5);
  share(step(4.5,{A:{'eq/low':-1},B:{'eq/low':0}}),1);
  assert.equal(step(4.5,{B:{'eq/low':-1}}),null,'both low EQs off');
  share(query('level'),.5);
  share(step(4.5,{A:{'eq/low':0},B:{'eq/low':1}}),2/3);
  share(step(4.5,{B:{'eq/low':0}}),.5);
  assert.equal(step(6.6),null,'silent bins');
  share(query('level'),.5);
  console.log('PASS incoming/outgoing low-EQ kill, both EQs shut, boost and silent bins');
}
for(const mode of ['low','level']){
  const {step,load}=harness();
  if(mode==='low'){load(0);load(1)}
  const move=(a,b,extra={})=>step(4.5,{A:{lineFader:a},B:{lineFader:b,...extra}},900,mode);
  assert.equal(move(1,0),null);
  share(move(1,.25),.2);
  share(move(1,.5),1/3);
  share(move(1,1),.5);
  share(move(.25,1),.8);
  share(move(.25,1,{externalLineFader:.25}),.5);
  assert.equal(move(0,1),null);
  console.log('PASS fixed center crossfader, vertical fader and external fader',mode);
}
{
  const {step,query,load}=harness();
  assert.equal(step(null,{A:{'playback/time':1}}),null);
  load(0);load(1);assert.equal(query(),null,'never received a B position');
  share(query('level'),.5);
  share(step(4.4,{B:{meter:-12.02059991328}},2000,'level'),1/3);
  assert.equal(step(5.64),null,'two high-only tracks triggered low mode via filter leakage');
  console.log('PASS unavailable position, independent full-band dB conversion and high-only rejection');
}
