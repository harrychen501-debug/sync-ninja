const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const read=name=>fs.readFileSync('src/'+name+'.js','utf8');
const app=read('app');
const source=['globalThis.window=globalThis;',read('lyrics'),read('cue'),read('live'),app.slice(app.indexOf('function clearTrackMedia'),app.indexOf('function updateOffset'))].join('\n');
function studio(){
  let ms=1000,cache=[],ids=0;
  const c=vm.createContext({clearTimeout(){},setTimeout(){},live:true,fadeForce:0,
    performance:{now:()=>ms},syncTrack(){},broadcast(){},invalidate(){},resetDeckBlend(){},scrub(){},ring(){},faderChanged(){},
    prefs:{online:false},requests:new Map(),serial:0,command(){},request(cmd,data){if(cmd==='cache')return new Promise(res=>cache.push(res));return Promise.resolve(false)},
    clamp:(n,a,b)=>Math.min(b,Math.max(a,n))});
  const run=s=>vm.runInContext(s,c);
  run(source+'\nfunction setDeck(i){if(active!==i)candidate=-1;active=i}');
  const send=(items,dt=20)=>{
    ms+=dt;
    c.batch=Object.entries(items).map(([key,value])=>{
      const [letter,...addr]=key.split('/');
      const mixer=['lineFader','externalLineFader','meter'].includes(addr[0]);
      return ['/djay/'+(key==='cross'?'mixer/crossfader':(mixer?'mixer/':'')+'turntable'+('ABCD'.indexOf(letter)+1)+'/'+addr.join('/')),value]
    });
    return run('ingest(batch);active');
  };
  const song=(letter,seconds,db=-5)=>send({[letter+'/song/loaded']:1,[letter+'/song/title']:letter,[letter+'/song/artist']:'Artist',
    [letter+'/song/duration']:240,[letter+'/playback/playing']:1,[letter+'/playback/time']:seconds,[letter+'/meter']:db});
  return {run,send,song,cache};
}
const lyric=i=>'decks['+i+'].rows=[{start:20,end:25,text:"A"}]';
async function main(){
  {
    const {song,run,send}=studio();
    song('A',21);song('B',0,-120);
    run(lyric(0)+';'+lyric(1));
    const values={'A/neuralmix/vocals/level':1,'B/neuralmix/vocals/level':1,'A/lineFader':.77};
    send(values);assert.equal(send(values,200),0);
    send({'B/meter':-2});assert.equal(send({'B/meter':-2},180),0);
    send({'B/playback/time':21,'A/playback/time':27});assert.equal(send({'A/meter':-2,'B/meter':-2},180),1);
    run('decks[0].offset=-4000;decks[1].offset=-2000;');
    send({'A/meter':-2});assert.equal(send({'A/meter':-2},180),0);
    assert.equal(send({'A/lineFader':0}),1);
    assert.equal(send({'A/lineFader':1,'B/externalLineFader':0}),0);
    console.log('PASS active cue vs intro, low meter, offsets and hard cuts');
  }
  {
    const {song,run,send}=studio();
    song('A',21);song('B',10);
    send({'A/lineFader':.42,'B/neuralmix/drums/solo':1});assert.equal(send({'B/meter':-4},250),0);
    assert.equal(send({'B/neuralmix/drums/solo':0,'A/neuralmix/vocals/mute':1}),1);
    song('D',22);song('C',5);run(lyric(3));
    send({'D/meter':-5});assert.equal(send({'D/meter':-5},240),3);
    run('locked=1');assert.equal(send({'B/playback/playing':0}),1);
    assert.equal(send({'B/song/loaded':0}),3);
    assert.equal(run('locked'),-1);assert.equal(run('decks[1].stems'),undefined);
    console.log('PASS incomplete stem data, solo, mute, 4 decks, manual pin and unload');
  }
  {
    const {song,run,send}=studio();
    song('A',42);run(lyric(0)+';decks[0].cover="art"');
    const token=run('decks[0].token');
    send({'A/meter':-6},3850);
    assert.ok(run('decks[0].suspended&&!decks[0].playing&&decks[0].cover==="art"'));
    send({'A/playback/time':45.87});assert.ok(run('hasPosition(decks[0])&&decks[0].playing&&decks[0].rows.length'));
    assert.equal(run('decks[0].token'),token);
    send({'A/playback/time':3},4200);assert.ok(run('decks[0].needsTitle&&!hasPosition(decks[0])'));
    send({'A/song/title':'Fresh'});assert.ok(run('hasPosition(decks[0])&&!decks[0].rows.length&&!decks[0].cover'));
    send({'A/playback/time':4});send({'A/playback/time':4},3200);
    assert.ok(run('hasPosition(decks[0])&&!decks[0].playing'));
    send({'A/playback/time':4.1});assert.ok(run('decks[0].playing'));
    console.log('PASS OSC dropout preserves media, resume, ambiguous seek quarantine and paused clock recovery');
  }
  {
    const {run,send,song,cache}=studio();
    song('A',22);
    assert.equal(cache.length,1);
    send({'A/song/artist':'Someone else'});
    assert.equal(cache.length,2);
    cache[0]('{"rows":[{"text":"wrong track"}]}');await new Promise(setImmediate);
    assert.equal(run('decks[0].rows.length'),0);
    cache[1]('{"rows":[{"text":"v1:correct track"}]}');await new Promise(setImmediate);
    assert.equal(run('decks[0].rows[0].text'),'correct track');
    console.log('PASS same-title change ignores old async lyric cache');
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});
