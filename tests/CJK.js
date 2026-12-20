// Exercise the actual stage scripts, including the iframe monitor.
(async()=>{
  if(!location.pathname.endsWith('/stage.html'))return;
  const monitor=parent!==window,role=monitor?'monitor':'stage';
  const report=(ok,message)=>webkit.messageHandlers.cjkTest.postMessage({role,ok,message});
  const $=s=>document.querySelector(s),all=(node,s)=>[...node.querySelectorAll(s)];
  const sans='Noto Sans CJK TC',serif='Noto Serif CJK TC',latin='Space Grotesk';
  const sample='聽喺啲嘅咗嘢嚟冇廣東話靚唔點解麵轉聲';
  let checks=0,frames=0,context='startup',familySignature='';
  const assert=(ok,text)=>{checks++;if(!ok)throw Error(context+' '+text)};
  const normalize=s=>s.replace(/\s+/g,'');
  function tick(t,patch){
    const p={stamp:++frames*31,time:t,lyricTime:t,playing:true,duration:120,clock:t,travel:t,bpm:125,mix:.45,...patch};
    if(monitor)window.dispatchEvent(new MessageEvent('message',{data:{sync:p},source:parent}));
    else window.receive('sync',p);
  }
  function signature(families,text){
    const c=document.createElement('canvas');c.width=1300;c.height=90;
    const g=c.getContext('2d');g.font='700 58px '+families;g.fillText(text,3,65);
    const bytes=g.getImageData(0,0,c.width,c.height).data;
    let hash=31,count=0;
    for(let i=3;i<bytes.length;i+=4){hash=Math.imul(hash^bytes[i],16777619);count+=Number(bytes[i]>0)}
    assert(count>Math.min(1700,text.length*90),'empty glyphs '+families);
    return hash;
  }
  function geometry(node){
    for(const el of all(node,'.vn-glyphs,.vn-wipe')){
      const r=el.getBoundingClientRect();
      assert(r.width>0&&r.height>0&&r.left>=-1&&r.right<=innerWidth+1&&
        r.top>=-1&&r.bottom<=innerHeight+1,'clipped run '+el.textContent+' '+JSON.stringify(r)+' @ '+innerWidth+'x'+innerHeight);
    }
  }
  const strings=[
    ['廣','東','話','喺','度','響','緊，',' turn ','it ','up'],
    ['夜','燈','亮','起，','我','哋','一','齊','唱','呢','首','歌',' every ','single ','night'],
    ['點','解','佢','話','冇','嘢','嘅？',' Stay ','with ','me，','唔','好','走','住','喎']
  ];
  const rows=strings.map((parts,i)=>({text:parts.join(''),start:i*5,end:(i+1)*5,
    words:parts.map((text,k)=>({text,start:5*i+5*k/parts.length,end:5*i+5*(k+1)/parts.length}))}));
  try{
    const results={};
    for(const name of [sans,serif,latin,'Smiley Sans']){
      context='loading '+name;
      const query='700 58px "'+name+'"';
      const faces=await document.fonts.load(query,name===latin?'English':sample);
      assert(faces.length>0&&faces.some(f=>f.status==='loaded'&&f.family.replace(/["']/g,'')===name),'no file-backed face '+faces.length);
      assert(document.fonts.check(query,name===latin?'English':sample),'document.fonts.check failed');
      results[name]=signature('"'+name+'"',name===latin?'English phrases':sample);
    }
    await document.fonts.ready;
    assert(results[sans]!==results[serif],'serif and sans rasterized identically');
    const styles=['flow','type','center','cut','poem','minimal','ktv'];
    const families=[[sans,sans],[serif,serif],['Smiley Sans',sans],['Unavailable Serif',serif],['Unavailable',sans]];
    for(const style of styles)for(const [zhFont,fallback] of families)for(const size of [100,160]){
      const design={style,zhFont,enFont:latin,back:'black',size,fx:false,clean:true,lyricFX:'off',showLyrics:true,
        current:'#fffcfa',upcoming:'#bddbff',sung:'#e8fff0',sungOpacity:42};
      context=style+' '+zhFont+' '+size;
      tick(.01,{design,rows,info:{title:'繁體 · 夜燈',artist:'廣東話'}});
      const board=$('#verse .vn-score,#verse .vn-ktv');
      assert(board,'missing lyric board');
      const stack=getComputedStyle(board).fontFamily;
      assert(stack.includes(zhFont)&&stack.includes(fallback)&&stack.includes(latin),'incorrect font list '+stack);
      assert(stack.indexOf(latin)<stack.indexOf(zhFont)&&stack.indexOf(zhFont)<=stack.indexOf(fallback),'font order '+stack);
      if(familySignature!==stack&&size===100&&style==='flow'){
        if(zhFont!=='Smiley Sans')assert(signature(stack,sample)===results[fallback],'wrong CJK display face '+stack);
        else{
          // Some traditional characters are absent in the narrow display
          // face. Their raster must match the bundled fallback exactly.
          const used=new Set();
          for(const glyph of '中文廣東話聽聲喎啲咗嘅冇'){
            const id=signature(stack,glyph);
            if(id===signature('"'+sans+'"',glyph))used.add('fallback');
            else if(id===signature('"Smiley Sans"',glyph))used.add('primary');
            else throw Error('unexpected glyph '+glyph);
          }
          assert(used.has('primary')&&used.has('fallback'),'mixed glyph fallback did not run');
        }
        assert(signature(stack,'English phrases')===results[latin],'lost Latin face '+stack);
        familySignature=stack;
      }
      for(const [i,row] of rows.entries()){
        let last=0;
        for(const fraction of [.025,.28,.57,.83,.975,.45]){
          const t=row.start+fraction*(row.end-row.start);
          context=style+' '+zhFont+' '+size+' '+i+' @ '+t;
          tick(t);
          const lead=style==='ktv'?document.querySelectorAll('.vn-cue')[i%2]:$('.vn-focus');
          assert(lead&&normalize(lead.textContent)===normalize(row.text.replace(/[，,。]/g,"")),'lost visible text '+lead?.textContent);
          assert(getComputedStyle(lead).opacity==='1','current row dimmed');
          geometry($('#verse'));
          if(style==='ktv'){
            const wipes=all(lead,'.vn-wipe');
            const progress=wipes.reduce((sum,el)=>{
              const f=Math.min(1,Math.max(0,1-parseFloat(el.style.getPropertyValue('--sweep'))/100));
              return sum+f*el.getBoundingClientRect().width;
            },0);
            assert(progress>0&&(fraction===.45?progress<last:progress>last),'stalled karaoke wipe '+progress+' vs '+last);
            last=progress;
          }else{
            const words=all(lead,'.vn-word');
            const expected=row.words.findIndex(v=>v.start<=t&&t<v.end);
            assert(words.length===row.words.length&&expected>=0,'lost timed word '+words.length);
            assert(words.every((el,k)=>el.dataset.v===(k<expected?'done':k===expected?'on':'wait')),'out of sync '+words.map(w=>w.dataset.v));
          }
        }
      }
    }
    for(const style of styles)for(const join of [' ','　','  ','\u00a0','\u200b']){
      const design={style,zhFont:sans,enFont:latin,back:'black',size:158,fx:false,clean:true,
        lyricFX:'off',showLyrics:true,current:'#ffffff',upcoming:'#bddbff',sung:'#e8fff0',sungOpacity:42};
      // The KTV lane reserves less height and legitimately fits a short
      // sentence on a single line. Use a sentence long enough to require two.
      const first=style==='ktv'?'我們相約直到天色慢慢亮了':'天色慢慢亮了';
      const second=style==='ktv'?'我們沿著海岸出發一起看日出':'我們沿著海岸出發';
      const text=first+join+second;
      const words=[...text].map((text,i)=>({start:i*.22,end:(i+1)*.22,text}));
      context='explicit Chinese whitespace '+style+' '+join.charCodeAt(0);
      tick(1.2,{design,rows:[{start:0,end:5,text,words}],info:{title:'Gap'}});
      const lead=$('#verse .vn-focus,#verse .vn-cue');
      const lines=all(lead,'.vn-line').map(l=>l.dataset.copy);
      assert(lines.join('').replace(/[\s\u200b]/g,'')===first+second,'lost characters '+lines);
      assert(!lines.some(l=>l.endsWith('了 我')||l.startsWith('了 我')),'orphan by the gap '+lines);
      if(lines.length===2)assert(lines[0]===first&&lines[1]===second,'ignored the space '+lines.join('/'));
      if(style==='flow'||style==='ktv')assert(lines.length===2,'expected two lines '+lines);
      geometry(lead);
    }
    report(true,innerWidth+'×'+innerHeight+' '+frames+' frames, '+checks+' checks. Font loading, whitespace-first wrapping, mixed Latin/Cantonese, fallback, clipping and reverse progress.');
  }catch(e){report(false,context+' '+e+' '+e.stack)}
})();
