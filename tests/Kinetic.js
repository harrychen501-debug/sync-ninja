(async()=>{
  if(!location.pathname.endsWith('/stage.html'))return;
  const done=text=>webkit.messageHandlers.result.postMessage(text);
  const find=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s));
  let checks=0,context='initialization';
  const ok=(v,why)=>{checks++;if(!v)throw Error(why)};
  try{
    await document.fonts.ready;
    const scene={style:'flow',back:'black',fx:true,lyricFX:'kinetic',seed:0,size:100,showLyrics:true,clean:true,
      zhFont:'PingFang SC',enFont:'Space Grotesk',current:'#fff6f2',upcoming:'#d6d1fa',sung:'#ff6244',intensity:100};
    const frame=(t,more={})=>{
      const p={time:t,lyricTime:t,stamp:1000*t,duration:200,playing:true,bpm:126,kick:.38,attack:.72,track:'local',...more};
      if(window===parent)window.receive('sync',p);
      else window.dispatchEvent(new MessageEvent('message',{source:parent,data:{sync:p}}));
    };
    const words=['Follow ','the ','paper ','moon ','across ','electric ','skies'];
    const sheet=Array.from({length:9},(_,i)=>{
      const start=i*5+3;
      return {start,end:start+4,text:words.join(''),words:words.map((text,j)=>({start:start+j*.56,end:start+(j+1)*.56,text}))};
    });
    const layout=()=>find('.vn-kinetic')?.dataset.layout;
    const groups=()=>all('.kn-piece').map(el=>el.dataset.copy);
    const fonts=()=>all('.kn-piece').map(el=>el.style.transform).join('|');
    const glyphs=()=>all('.kn-piece .vn-glyphs');
    const visible=(text,side=false)=>{
      const els=glyphs();
      ok(els.length>0&&els.length<=6,'group count');
      ok(els.map(el=>el.textContent).join('').replace(/\s/g,'')===text.replace(/[\s,，。]/g,''),'lost text '+groups());
      for(const el of els){
        const r=el.getBoundingClientRect();
        ok(r.width>0&&r.height>0&&r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1,
          'edge '+layout()+' '+JSON.stringify(r));
        if(side)ok(r.right<innerWidth*.542,'crosses vinyl');
        for(let q=el;q&&q.id!=='verse';q=q.parentElement)ok(getComputedStyle(q).opacity==='1','dimmed foreground');
      }
    };
    const seen=new Set();
    for(const size of [60,100,160]){
      const d={...scene,size};
      frame(1,{rows:sheet,design:d,info:{title:'Night',loaded:true}});
      ok(!find('.vn-kinetic'),'intro');
      for(let i=0;i<8;i++){
        const row=sheet[i],at=row.start;
        for(const r of [-.14,.01,.18,.65,1.04,1.85,2.7,3.55,3.93]){
          context=[size,i,r,innerWidth,innerHeight].join(' ');
          frame(at+r);
          const present=r<0&&i>0?sheet[i-1]:row;
          visible(present.text);
          if(r>=0)seen.add(layout());
          ok(groups().every(g=>words.join('').includes(g)),'joining words');
          if(r===.65){
            ok(find('.vn-word[data-v=on]')?.textContent==='the','timed word mismatch');
            const earlier=fonts();frame(at+2.6);ok(earlier!==fonts(),'no internal movement');
            frame(at+r,{playing:false});ok(earlier===fonts(),'seek drift');
          }
        }
      }
    }
    ok(seen.size>=6,'fixed layout '+Array.from(seen));
    const singles=Array.from({length:4},(_,i)=>({text:'Ignite',start:i*3+2,end:i*3+4.7,words:[]}));
    const short=new Set();
    for(const r of singles){
      frame(r.start+.83,{rows:singles,design:scene});
      visible(r.text);short.add(layout());
    }
    ok(short.size===4,'solo variety');
    const phrases=['聽見星光 漫過每一條街','夜色 逐漸亮起 城市開始呼吸','不必偷偷追趕讓燈光越過山海','바람 따라 춤을 춰',
      '夜を越えて 光の先へ','Neon lights over the rooftop','Every other word is a little bit longer until it finds a different place to land',
      'One more turn with the lights， 仍然亮著。','Overdrive','A supercalifragilisticexpialidocious carousel'];
    for(let i=0;i<8;i++)for(const text of phrases){
      context=i+' '+text;
      const sample=[{start:1,end:5,text,words:[]}];
      const d={...scene,seed:i,style:i%2?'ktv':'slogan',size:i%3?160:100,clean:!(i%2),trackInfo:true};
      frame(2,{design:d,rows:sample});
      // Use the same visible space that the album/record reserves.
      drawVerse({time:2,stamp:2000,track:'side',playing:true},sample,{...d,sideArt:true});
      visible(text,true);
      if(text.includes(' ')&&text!=='One more turn with the lights， 仍然亮著。'){
        ok(groups().join(' ')===text,'mid-word cut '+groups());
      }
    }
    frame(4.25,{design:scene,rows:sheet});
    ok(!!find('.vn-kinetic'),'restore');
    frame(4.25,{design:{...scene,fx:false}});
    ok(!find('.vn-kinetic')&&!!find('.vn-flow'),'master switch');
    frame(4.25,{design:{...scene,lyricFX:'off'}});
    ok(!find('.vn-kinetic'),'lyric effect off');
    frame(4.25,{design:scene});frame(4.25,{design:{...scene,showLyrics:false}});
    ok(find('#verse').hidden&&!find('.kn-piece'),'hide lyrics');
    frame(4.25,{design:scene});frame(55);
    ok(!find('.vn-kinetic'),'long rest');
    done('PASS '+innerWidth+'×'+innerHeight+' · '+seen.size+' layouts + '+short.size+' solos · '+checks+' coverage, timing, seek, typography, language and visibility checks');
  }catch(e){done('FAIL '+context+' · '+e.message+' '+e.stack)}
})();
