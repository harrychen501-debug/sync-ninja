// Both actual stage paths. Feed only changed data to check row and style caches.
(async () => {
  if (!location.pathname.endsWith('/stage.html')) return;
  const monitor = window !== parent, role = monitor ? 'monitor' : 'stage';
  const report = (ok,summary) => webkit.messageHandlers.verseTiming.postMessage({role,ok,summary});
  const $ = s => document.querySelector(s), text = el => el?.textContent || '';
  const sweep = el => parseFloat(el.querySelector('.vn-wipe').style.getPropertyValue('--sweep'));
  let context = 'startup', frames = 0, checks = 0, rows, style;
  const equal = (got,expected,label) => {
    checks++;
    if (got !== expected) throw Error(label+' got '+got+' expected '+expected);
  };
  function frame(t, changes={}) {
    const p = {time:123,lyricTime:t,duration:150,playing:true,clock:t,travel:t,
      bpm:122,energy:.84,attack:.5,kick:.22,...changes};
    if (monitor) window.dispatchEvent(new MessageEvent('message',{source:parent,data:{sync:p}}));
    else window.receive('sync',p);
    frames++;
  }
  const base = {back:'black',fx:true,lyricFX:'rgb',clean:true,sungOpacity:42,
    current:'#e3eaff',upcoming:'#aacdef',sung:'#fedbaa',intensity:100};
  const start = () => frame(-3,{rows,design:{...base,style},info:{title:'Timing'}});
  const slot = i => document.querySelectorAll('.vn-cue')[i%2];
  const active = (t,want) => equal(activeCueIndex(rows,t),want,'singing index');
  function blank(t,change) {
    context = style+' blank '+t;
    frame(t,change);
    active(t,-1);
    equal($('#verse').childElementCount,0,'stale lyric');
  }
  function preview(t,i) {
    context = style+' preview '+t;
    frame(t);
    active(t,-1);
    equal(text($('#verse')),rows[i].text,'preview only');
    equal(!!$('.vn-focus,.vn-rgb'),false,'no lead or motion');
    if (style==='ktv') equal(sweep(slot(i)),105,'white preview');
    else equal(text($('.vn-next')),rows[i].text,'small preview');
  }
  function focus(t,i,live,change) {
    context = style+' focus '+t;
    frame(t,change);
    active(t,live ? i : -1);
    const root = style==='ktv' ? slot(i) : $('.vn-focus');
    equal(text(root),rows[i].text,'lead');
    equal(getComputedStyle(root).opacity,'1','lead opacity');
    equal(!!root.querySelector('.vn-rgb'),live && change?.playing!==false,'motion');
    if (!live) {
      if (style==='ktv') equal(sweep(root),-5,'completed sweep');
      else equal(!!root.querySelector('[data-v]:not([data-v=done])'),false,'phrase completion');
    }
    return root;
  }

  try {
    await document.fonts.ready;
    context = 'parser and active lookups';
    equal(activeCueIndex(null,1),-1,'no data');
    equal(activeCueIndex([],1),-1,'empty data');
    rows = parseLyrics('[00:01.00]v1:First line\n[00:02.50] V2： 第二句\n[00:04][v03] Third line\n[00:05]v1:');
    equal(rows.length,3,'singer labels are not lyrics');
    equal(rows.map(r=>r.text).join('/'),'First line/第二句/Third line','remove only singer prefixes');
    equal(rows[2].end,5,'an empty labelled cue still ends the verse');
    rows = parseLyrics('[00:01]v1:<00:02>First <00:03>beat<00:04>\n[00:05]<00:05>V<00:05.1>2： <00:06>时<00:07>间<00:08>');
    equal(rows[0].text,'First beat','word cue after prefix');
    equal(rows[0].words.length,2,'no ghost syllable');
    equal(rows[0].words[0].start,2,'preserve sung start');
    equal(rows[1].text,'时间','multi-word label');
    equal(rows[1].words[1].end,8,'preserve sung end');
    active(1.75,-1);active(2,0);active(5.1,-1);active(6,1);
    rows = parseLyrics('[00:01]V1 is a name\n[00:02]V1.2\n[00:03]A v1: B\n[00:04]V12 engine\n[00:05]Victory');
    equal(rows.map(r=>r.text).join('/'),'V1 is a name/V1.2/A v1: B/V12 engine/Victory','literal V and numbers');
    const cache=cleanCachedCues([{text:'v1:Hello',start:1,end:5,words:[{text:'v1:',start:1,end:2},{text:'Hello',start:2,end:5}]}]);
    equal(cache[0].text,'Hello','pre-existing cache label');
    equal(cache[0].words[0].start,2,'cached word clock');
    context='visible punctuation';
    const raw=parseLyrics('[00:01]<00:01>一起，<00:02>去、<00:03>跳舞。<00:04>')[0];
    const before=JSON.stringify(raw),shown=lyricForDisplay(raw);
    equal(shown.text,'一起去跳舞','remove CJK punctuation');
    equal(shown.words.map(w=>w.start).join(','),'1,2,3','word clocks');
    equal(JSON.stringify(raw),before,'do not mutate parsed lyrics');
    equal(lyricForDisplay({text:"Don't stop,go... 3.5 and 1,000."}).text,"Don't stop go 3.5 and 1,000",'Latin and numbers');
    for(style of ['flow','ktv','cut']){
      rows=[raw];start();frame(2.2);
      equal(text($('#verse')),'一起去跳舞','punctuation on '+style);
    }
    context='harmonies, both parentheses and repeated hyphenated sounds';
    const harmonySource='[00:01]<00:01>跟我<00:01.5>唱<00:02>（和<00:02.5>声）<00:03> 再来<00:04>\n[00:04]<00:04>Go-<00:04.5>Go-<00:05>Go<00:05.5>';
    rows=parseLyrics(harmonySource);
    for(style of ['flow','ktv','center','cut','type','minimal','poem','slogan']){
      start();
      for(const [time,want,i] of [[1.3,'跟我唱',0],[2.01,'和声',1],[3.01,'再来',2],[4.69,'Go',4],[5.01,'Go',5],[1.99,'跟我唱',0],[2.79,'和声',1]]){
        frame(time);
        const selected=style==='ktv'?slot(i):$('.vn-focus');
        equal(text(selected).replace(/\s/g,''),want,'separate harmony '+style+' '+time);
        equal(/[()（）\-]/u.test(text($('#verse'))),false,'hidden delimiters '+style);
      }
    }
    const ttml='<tt xmlns:ttm="http://www.w3.org/ns/ttml#metadata"><body><p begin="1s" end="5s"><span begin="1s" end="2s">Main</span><span ttm:role="x-bg"><span begin="2s" end="3s">Echo</span></span><span ttm:role="x-translation">Translation</span><span begin="3s" end="5s">Next</span></p></body></tt>';
    const voices=displayCues(parseLyrics(ttml));
    equal(voices.map(v=>v.text).join('/'),'Main/Echo/Next','TTML backing voice kept, translation skipped');
    equal(voices[1].words[0].start,2,'TTML harmony time');
    const parallel=displayCues(parseLyrics('<tt><body><p begin="1s" end="3s">Lead</p><p begin="1s" end="3s" role="x-bg">(Reply)</p></body></tt>'));
    equal(parallel.map(v=>v.text).join('/'),'Lead/Reply','parallel backing voice retained');
    context='repeated slogan and playhead';
    style='slogan';
    rows=parseLyrics('[00:01]<00:01>Go, <00:01.40>GO, <00:01.80>go.<00:02.20>\n[00:03]别回头别回头别回头\n[00:06]MOVE\n[00:07]Lean in\n[00:08]Catch the light, cut the noise\n[00:10]');
    start();
    const slogan=(t,index,word,hit=true,changes={})=>{
      frame(t,changes);
      const lead=$('.vn-focus');
      equal(lead?.dataset.phrase,String(index),'phrase at '+t);
      equal(text(lead).replace(/\s/g,''),word.replace(/\s/g,''),'slogan text at '+t);
      equal(lead.classList.contains('vn-hit'),hit,'repeat pulse at '+t);
      equal(getComputedStyle(lead).opacity,'1','slogan opacity');
      return parseFloat(getComputedStyle(lead.querySelector('.vn-copy')).fontSize);
    };
    slogan(1,0,'Go');slogan(1.25,0,'Go',false);slogan(1.40,1,'GO');slogan(1.80,2,'go');
    slogan(1.40,1,'GO',false,{playing:false});slogan(1,0,'Go');
    slogan(3,0,'别回头');slogan(4,1,'别回头');slogan(5,2,'别回头');
    slogan(4,1,'别回头',false,{design:{...base,style,fx:false}});
    const large=slogan(6.1,0,'MOVE',false,{design:{...base,style}});
    const pairSize=slogan(7.1,0,'Lean in',false);
    const small=slogan(8.1,0,'Catch the light',false);
    equal(large>small&&pairSize>small,true,'one and two words scale up');
    slogan(9.25,1,'cut the noise',false);
    rows=parseLyrics('[00:01]Go\n[00:01.5]Go\n[00:02]Go\n[00:02.5]');
    start();
    for(const t of [1,1.5,2])slogan(t,0,'Go');
    context='automatic contrast and manual recovery';
    const realBackdrop=window.sampleLyricBackdrop;
    const auto={...base,style,colorMode:'auto',lyricPalette:['#f81a35','#1c69ef','#7af635']};
    const color=()=>$('#verse').style.getPropertyValue('--vn-now');
    const lum=v=>v.slice(1).match(/../g).map(x=>parseInt(x,16)/255)
      .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
      .reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);
    for(const bg of [0,.11,.178,.181,.4,.82,1]){
      window.sampleLyricBackdrop=()=>bg;
      frame(1,{design:auto,stamp:3200});
      const a=color();
      const light=lum(a);
      equal((Math.max(light,bg)+.05)/(Math.min(light,bg)+.05)>=4.5,true,'contrast '+bg+' '+a);
      frame(1.5,{stamp:3220});
      if(bg===0||bg===1)equal(color()!==a,true,'rotate colors '+bg);
      frame(1.52,{design:{...base,style,colorMode:'manual'}});
      equal(color(),base.current,'restore manual');
    }
    window.sampleLyricBackdrop=realBackdrop;
    context='parser offsets';
    rows = parseLyrics('[offset:+500]\n[00:01.50]入场\n[00:04.50]\n[00:22.50]回来');
    active(.999,-1); active(1,0); active(3.999,0); active(4,-1); active(22,1);
    active(NaN,-1); active(Infinity,-1);
    rows = parseLyrics('[00:01]Verse\n[00:31]Chorus');
    active(5,0); active(15,-1); active(31,1);
    rows = parseLyrics('[00:01]Long note\n[00:21]\n[00:31]Chorus');
    active(20,0); active(21,-1);
    rows = parseLyrics('[00:01]<00:03>First <00:04>words<00:23>\n[00:31]Chorus');
    active(2.99,-1); active(3,0); active(22,0); active(23,-1);
    rows = parseLyrics('WEBVTT\n\n00:00:05.000 --> 00:00:20.000\nHold\n\n00:00:19.000 --> 00:00:19.500\nOverlap');
    active(4.999,-1); active(5,0); active(18.999,0); active(19,1); active(19.5,-1);
    rows = parseLyrics('<tt><body><p begin="1s" end="16s"><span begin="3s" end="4s">你</span><span begin="4.2s" end="6s">好</span></p></body></tt>');
    active(2.9,-1); active(3,0); active(4.1,0); active(6,-1);
    const padded = rows;

    const timed = [[10,13,'甲乙'],[15,18,'丙丁'],[41,43,'戊己'],[43,45,'庚辛']].map(([start,end,text])=>{
      const mid = (start+end)/2;
      return {start,end,text,words:[{start,end:mid,text:text[0]},{start:mid,end,text:text[1]}]};
    });
    const plain = timed.map(({text,start,end})=>({text,start,end,words:[]}));
    for (style of ['flow','center','type','poem','cut','minimal','ktv']) {
      for (rows of [timed,plain]) {
        start();
        blank(-.001); blank(0); blank(8.499);
        preview(8.5,0); preview(9.999,0);
        focus(10,0,true);
        const mid = focus(12,0,true,{playing:false});
        if (style==='ktv') equal(sweep(mid)>0 && sweep(mid)<100,true,'partial sweep');
        else if (rows===timed) equal([...mid.querySelectorAll('.vn-word')].map(el=>el.dataset.v).join(),'done,on','progress');
        focus(13,0,false); focus(13.421,0,false); focus(14.999,0,false);
        focus(15,1,true);
        focus(16,1,true,{playing:false});
        equal(text($('#verse')).includes(timed[2].text),false,'far cue leaked');
        focus(18.5,1,false); blank(19); blank(28); blank(39.49);
        preview(39.5,2); preview(40.999,2);
        focus(41,2,true);
        equal(text($('#verse')).includes(timed[1].text),false,'stale previous');
        focus(42.99,2,true);
        focus(43,3,true); focus(45,3,false); focus(48.2,3,false);
        blank(48.5); blank(95);
        // Reverse across the tail, a contiguous handoff, a long gap and a short pause.
        for (const t of [44.9,43,42.995,42.7]) focus(t,t>=43?3:2,true,{scratch:1,scratchDir:-1});
        preview(40.9,2); blank(34); focus(16.8,1,true);
        focus(14.9,0,false,{scratch:1,scratchDir:-1}); preview(9.85,0); blank(1);
        focus(12,0,true); focus(43.25,3,true); focus(11.2,0,true,{playing:false});
        focus(12,0,true,{time:12,lyricTime:undefined});
        blank(0,{rows:[]});
        focus(15,1,true,{rows});
      }
      rows=padded;
      start(); blank(1); preview(2.999,0); focus(3,0,true); focus(4.1,0,true);
      focus(6.1,0,false); blank(10);
    }
    report(true,frames+' frames, '+checks+' checks passed');
  } catch(e) { report(false,context+' '+String(e)+'\n'+e.stack); }
})();
