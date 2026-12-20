const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const ctx=vm.createContext({});ctx.window=ctx;
for(const file of ['lyrics','cue'])vm.runInContext(fs.readFileSync('src/'+file+'.js','utf8'),ctx);
const row=(text,start=2,end=8)=>({text,start,end,words:[]});
const split=s=>Array.from(ctx.displayCues([row(s)]),r=>ctx.lyricForDisplay(r).text);
const ordered=cues=>assert.ok(cues.every((r,i)=>r.end>r.start&&(!i||r.start>cues[i-1].start)));
for(const [line,parts] of [
  ['風從海上來（聽到了嗎）跟我走',['風從海上來','聽到了嗎','跟我走']],
  ['(Oh) stay here (echo) (again)',['Oh','stay here','echo','again']],
  ['天光（嘿）（一起） 到这边',['天光','嘿','一起','到这边']],
  ['Here ( ) we go',['Here','we go']],
  ['Go-GO-go',['Go','GO','go']],
  ['走－走－走',['走','走','走']],
  ['啦‑啦‑啦',['啦','啦','啦']],
  ['跟我来-跟我来-跟我来',['跟我来','跟我来','跟我来']],
  ['Go - go - go',['Go','go','go']],
  ['sing go - GO - go tonight',['sing','go','GO','go','tonight']],
  ['唱吧 啦 － 啦 － 啦 一起走',['唱吧','啦','啦','啦','一起走']],
  ['sing hey\u200b−\u200bhey−hey now',['sing','hey','hey','hey','now']],
  ['I hear no way-no way-no way tonight',['I hear','no way','no way','no way','tonight']],
  ['say stand up  —  stand  up — stand up now',['say','stand up','stand  up','stand up','now']],
  ['等一等—走吧',['等一等','走吧']],
  ['No way-no way-no way',['No way','no way','no way']],
  ['D-d-dance',['D','d','dance']],
  ['Oh-o-o',['Oh','o','o']],
  ['sing la-la-la tonight',['sing','la','la','la','tonight']],
  ['We sing (哎-哎-哎) again',['We sing','哎','哎','哎','again']],
  ['快走-走-走到明天',['快走','走','走','到明天']],
  ['well-known T-shirt hip-hop 24-7 3.5',['well-known T-shirt hip-hop 24-7 3.5']],
  ['--',[''].filter(Boolean)],
  ['独唱（背景未闭合',['独唱','背景未闭合']]
])assert.deepEqual(split(line),parts,line);
const raw=ctx.parseLyrics('[00:01]<00:01>听<00:01.4>见 <00:02>（回<00:02.3>声）<00:03> 跟我来<00:04>\n[00:04]<00:04>go-<00:04.5>go-<00:04.8>go<00:05.3>');
const before=JSON.stringify(raw);
const out=ctx.displayCues(raw);
ordered(out);
assert.deepEqual(Array.from(out,x=>x.text),['听见','回声','跟我来','go','go','go']);
assert.deepEqual(Array.from(out,x=>x.start),[1,2,3,4,4.5,4.8]);
assert.deepEqual(Array.from(out,x=>x.end),[2,3,4,4.5,4.8,5.3]);
assert.equal(out[1].backing,true);
assert.equal(out[1].words[1].start,2.3);
assert.equal(ctx.displayCues(raw),out);
assert.equal(JSON.stringify(raw),before);
for(const [time,index] of [[1,0],[1.999,0],[2,1],[3,2],[4.6,4],[4.9,5],[1.5,0],[2.9,1],[4.8,5],[4.499,3]]){
  assert.equal(ctx.visibleLyricCue(out,time).index,index);
}
const continuous=ctx.displayCues([row('嘿-嘿-嘿'),row('next',8,10)]);
assert.deepEqual(Array.from(continuous,x=>x.start),[2,4,6,8]);
const whole=ctx.displayCues([{...row('Na-Na-Na'),words:[{text:'Na-Na-Na',start:3,end:6}]}]);
assert.deepEqual(Array.from(whole,x=>x.start),[3,4,5]);
assert.deepEqual(Array.from(whole,x=>x.end),[4,5,6]);
const spaced=[{...row('第一句 第二句'),words:[{text:'第一句',start:3,end:4},{text:'第二句',start:4,end:5}]}];
const repaired=ctx.displayCues(spaced);
assert.equal(repaired[0].words.map(w=>w.text).join(''),'第一句 第二句');
assert.equal(spaced[0].words[1].text,'第二句');
const noMarks=[{...row('跟我 （走-走-走） 回家'),words:['跟我','走','走','走','回家'].map((text,i)=>({text,start:2+i,end:2.7+i}))}];
const fixed=ctx.displayCues(noMarks);
assert.deepEqual(Array.from(fixed,x=>x.text),['跟我','走','走','走','回家']);
assert.deepEqual(Array.from(fixed,x=>x.start),[2,3,4,5,6]);
assert.deepEqual(Array.from(fixed,x=>x.end),[2.7,3.7,4.7,5.7,6.7]);
assert.equal(fixed[3].backing,true);
assert.equal(noMarks[0].words.map(w=>w.text).join(''),'跟我走走走回家');
const local=ctx.displayCues(ctx.parseLyrics('1\n00:00:01.000 --> 00:00:07.000\nOne (two) three'));
assert.equal(local.length,3);assert.equal(local[2].end,7);
const gap=ctx.displayCues([row('主唱（和声）',2,11),row('下一句',5,9)]);
assert.equal(gap[1].end,5);ordered(gap);
// In the wild a provider may put spaces on only one side of a dash and
// leave the joiners out of the word stamps. Exercise the whole cue path.
const spaces=['',' ','　','\u00a0','\u200b'];
let variants=0;
for(const dash of ['-','–','—','‑','‐','−','－','﹣','―','‒','--']){
  for(const l of spaces)for(const r of spaces)for(const hook of ['go','嘿','大声唱','別回頭','na','Yeah','再來','no way']){
    const expected=['Start',hook,hook,hook,'End'];
    const source=row('Start（'+expected.slice(1,-1).join(l+dash+r)+'）End',1,6);
    const stamped=expected.map((text,i)=>({text,start:1+i,end:1.28+i}));
    for(const words of [stamped,[],[{...source}]]){
      const input={...source,words},original=JSON.stringify(input);
      const display=ctx.displayCues([input]);
      assert.deepEqual(Array.from(display,x=>x.text),expected);
      assert.equal(display[2].backing,true);
      assert.equal(JSON.stringify(input),original);
      if(words===stamped)assert.deepEqual(Array.from(display,x=>x.start),[1,2,3,4,5]);
      ordered(display);
      for(let i=display.length-1;i>=0;i--)assert.equal(ctx.visibleLyricCue(display,display[i].start).index,i);
      variants++;
    }
  }
}
console.log('PASS '+variants+' combinations of dashes, whitespace, repeated phrases and cue timing');
console.log('PASS parenthetical backing vocals • dash repeats • compound words • exact and interpolated cue times • reversible seek • untouched source');
