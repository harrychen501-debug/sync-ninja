// Exercise stage.js (including the monitor message path) and the shipped verse.css.
// Judge the real glyph run and all its compositing parents, excluding effect copies.
(async () => {
  if (!location.pathname.endsWith('/stage.html')) return;
  const monitor = window !== parent, role = monitor ? 'monitor' : 'stage';
  const report = (ok, summary) => webkit.messageHandlers.cleartext.postMessage({role,ok,summary});
  const errors = new Set();
  let count = 0, frames = 0, context = 'initial', style;
  function expect(condition, reason) {
    count++;
    if (!condition) errors.add(context+' '+reason);
  }
  const $ = s => document.querySelector(s);
  const css = el => getComputedStyle(el);
  const same = (x,y) => Math.abs(x-y)<.001;
  const compact = s => s.replace(/\s+/gu, '');
  const rgb = hex => 'rgb('+hex.slice(1).match(/../g).map(x => parseInt(x,16)).join(', ')+')';
  const normal = {current:'#f12a48',upcoming:'#a2b1cc',sung:'#f3f4fc',sungOpacity:15};
  const cover = {current:'#99cef8',upcoming:'#e1ace4',sung:'#dbf5a3',sungOpacity:85};
  const text = ['夜色飞旋','Let the rhythm drift across the horizon and circle back','最后一行'];
  // There is a rest after the end of each line, including the final phrase.
  const timed = text.map((s,i) => {
    const chunks = s.includes(' ') ? s.match(/\S+\s*/g) : [...s];
    const start = i*4+1, step = 3/chunks.length;
    return {text:s,start,end:start+3,words:chunks.map((text,n) =>
      ({text,start:start+step*n,end:start+step*(n+1)}))};
  });
  const plain = timed.map(({words,...row}) => ({...row,words:[]}));
  // The "cover" swatches are sent as an already extracted palette like app.js.
  const art = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  let design, rows;
  function frame(t, extra={}, change={}) {
    frames++;
    design = {...design,...change};
    const p = {rows,design,info:{title:'Line check',cover:art},time:t,lyricTime:t,duration:21,
      playing:false,mix:1,clock:t,travel:t,bpm:124,energy:.62,kick:.43,attack:.48,...extra};
    if (monitor) window.dispatchEvent(new MessageEvent('message',{source:parent,data:{sync:p}}));
    else window.receive('sync',p);
  }
  function visibility(root,selector) {
    const runs = [...root.querySelectorAll(selector)];
    expect(runs.length>0,'empty glyphs');
    const visited = new Set();
    for (const run of runs) {
      for (let el=run;el&&!visited.has(el);el=el.parentElement) {
        visited.add(el);
        const s = css(el), name = el.className||el.id||el.tagName;
        expect(s.opacity==='1',name+' opacity '+s.opacity);
        expect(s.display!=='none'&&s.visibility==='visible',name+' invisible');
        expect(!s.filter.includes('opacity('),name+' filter '+s.filter);
        const mask = s.maskImage||s.webkitMaskImage;
        expect(mask==='none',name+' has a mask');
      }
      const s = css(run);
      expect(s.color.startsWith('rgb(')&&s.webkitTextFillColor.startsWith('rgb('),'translucent ink');
      if (style==='ktv') {
        expect(s.color==='rgb(255, 255, 255)','KTV white');
        expect(getComputedStyle(run,'::after').color==='rgb(16, 77, 255)','KTV blue');
      } else {
        const waiting = run.dataset.v==='wait', invert = style==='type'&&!waiting;
        const ink = invert ? s.backgroundColor : s.color;
        expect(ink===rgb(waiting?design.upcoming:design.current),'wrong '+run.dataset.v+' ink '+ink);
      }
    }
  }
  function focus(i) {
    const ktv = style==='ktv';
    const root = ktv ? document.querySelectorAll('.vn-cue')[i%2] : $('.vn-focus');
    if (!root) throw new Error('No focus node');
    expect(compact(root.textContent)===compact(rows[i].text),'incorrect line '+root.textContent);
    visibility(root,ktv ? '.vn-wipe' : '.vn-word,.vn-entire');
    if (i===1) expect(root.querySelectorAll(ktv?'.vn-wipe':'.vn-line').length>1,'test line did not wrap');
  }
  function past(i) {
    if (style!=='flow'&&style!=='ktv') return;
    const root = style==='flow'?$('.vn-past'):document.querySelectorAll('.vn-cue')[i%2];
    expect(compact(root.textContent)===compact(rows[i].text),'incorrect prior phrase');
    expect(same(+css(root).opacity,design.sungOpacity/100),'past opacity '+css(root).opacity);
  }
  function base() {
    design = {style,back:'black',clean:true,fx:false,reduce:false,intensity:100,
      zhFont:'PingFang SC',enFont:'Space Grotesk',size:136,accent:'#304018',...normal};
  }

  try {
    await document.fonts.ready;
    for (style of ['flow','center','type','poem','cut','minimal','ktv']) {
      for (rows of [timed,plain]) {
        base();
        const name = style+(rows===timed?' words':' lines');
        function draw(label,t,i,flags,patch) {
          context = name+' '+label;
          frame(t,flags,patch);
          focus(i);
        }
        draw('mid',2.18,0);
        if (style!=='ktv'&&rows===timed)
          for (const v of ['done','on','wait']) expect(!!$('.vn-focus [data-v='+v+']'),'missing '+v);
        if (style==='ktv') {
          const sweep = parseFloat($('.vn-cue .vn-wipe').style.getPropertyValue('--sweep'));
          expect(sweep>0&&sweep<100,'no partial blue sweep');
        }
        draw('paused',2.18,0,{mix:.26});
        draw('palette',2.21,0,{mix:.35},{...cover,back:'album',coverTones:true});
        draw('phrase rest',4.6,0);
        draw('new line',5.08,1);
        past(0);
        draw('wrapped mid',6.52,1,{playing:true,mix:.53},{...normal,back:'black',fx:true});
        if(style==='flow') past(0);
        draw('scratch',2.4,0,{playing:true,scratch:1,scratchDir:-1,mix:.31});
        draw('rest again',4.95,0,{mix:0});
        draw('next rest',8.57,1);
        draw('last begins',9.04,2,{},{sungOpacity:42});
        past(1);
        draw('last sustained',11.45,2);
        draw('last ended',15.2,2);
        draw('backwards seek',6.46,1,{playing:true,scratch:.8,scratchDir:-1});
      }
    }

    // Use the real WAAPI timeline in a paused state. Sampling the first 2/3
    // covers the motion phase; no wall clock or visible window is necessary.
    style='flow';
    for (rows of [timed,plain]) {
      base();
      context = rows===timed?'scroll words':'scroll lines';
      frame(4.93,{playing:true},{fx:true,sungOpacity:42});
      frame(5.03,{playing:true});
      focus(1);
      const old = $('.vn-past'), animations = old.getAnimations({subtree:true});
      if (!animations.length) throw Error('No outgoing animation');
      const duration = Math.max(...animations.map(a=>a.effect.getComputedTiming().endTime));
      animations.forEach(a=>a.pause());
      function sample(progress) {
        for (const a of animations) a.currentTime=duration*progress;
        return {opacity:+css(old).opacity,rect:old.getBoundingClientRect()};
      }
      const first = sample(0);
      for (const step of [0,.12,.36,.57,.66]) {
        const sampleAt = sample(step);
        expect(sampleAt.opacity===1,'dim during movement at '+step);
        focus(1);
      }
      const fade = sample(.84), end = sample(1);
      expect(fade.opacity>.42&&fade.opacity<1,'missing delayed fade');
      expect(same(fade.rect.top,end.rect.top)&&same(fade.rect.height,end.rect.height),'still moving while fading');
      expect(first.rect.top>end.rect.top && first.rect.height>end.rect.height,'missing slide/shrink');
      expect(same(end.opacity,.42),'past failed to settle');
      animations.forEach(a=>a.cancel());
      past(0);
      // A seek while the next scroll is still active must cancel it.
      frame(8.97,{playing:true});
      frame(9.02,{playing:true});
      focus(2);
      frame(6.21,{playing:true,scratch:1,scratchDir:-1});
      focus(1);
      past(0);
    }

    // Exercise the explicit menu options, the fallback genre mapping and
    // live mode changes without rebuilding the lyric rows.
    const profiles = {hiphop:'slice',electronic:'rgb',pop:'bounce',soft:'echo'};
    const loud = {playing:true,mix:.38,energy:.82,kick:.71,attack:.83,phase:.04};
    for (style of ['flow','center','type','poem','cut','minimal','ktv']) {
      for (rows of [timed,plain]) {
        base();
        const layer=()=> $('.vn-motion');
        function fx(mode,i=0) {
          focus(i);
          const node=style==='ktv'?document.querySelectorAll('.vn-cue')[i%2].querySelector('.vn-motion'):layer();
          const before = getComputedStyle(node.querySelector('.vn-line'),'::before');
          const enabled=mode!=='off';
          expect(enabled?node.classList.contains('vn-'+mode):node.className==='vn-motion','wrong effect '+node.className);
          expect(enabled ? css(node).transform!=='none' : css(node).transform==='none','stale transform');
          if (['slice','rgb','echo'].includes(mode)) {
            expect(before.content!=='none' && Number(before.opacity)>0,mode+' copy missing');
            expect(before.transform!=='none',mode+' offset missing');
            expect(Number(css(node.querySelector('.vn-wipe,.vn-glyphs')).zIndex)>Number(before.zIndex),'covered ink');
          } else expect(before.content==='none','stale effect layer');
          expect(document.querySelectorAll('.vn-motion:is(.vn-slice,.vn-echo,.vn-rgb,.vn-bounce)').length===(enabled?1:0),'multiple effects');
          return node.style.cssText;
        }
        for(const [profile,mode] of Object.entries(profiles)) {
          context=style+' '+profile;
          frame(2.18,loud,{fx:true,lyricFX:'auto',profile});
          fx(style==='ktv'?'off':mode);
        }
        for(const mode of Object.values(profiles)){
          context=style+' '+mode;
          frame(2.18,loud,{fx:true,lyricFX:mode,reduce:false,intensity:100});
          const high=fx(mode);
          frame(2.18,loud,{intensity:28});
          expect(fx(mode)!==high,'intensity ignored');
          frame(2.18,{...loud,scratch:.82,scratchDir:-1},{intensity:100});
          const reverse=fx(mode);
          frame(2.18,{...loud,scratch:.82,scratchDir:1});
          expect(fx(mode)!==reverse,'direction ignored');
          frame(2.18,{playing:false});
          fx('off');
          for(const patch of [{fx:false},{intensity:0},{lyricFX:'off'}]){
            frame(2.18,loud,{lyricFX:mode,intensity:100,reduce:false,fx:true});
            fx(mode);
            frame(2.18,loud,patch);
            fx('off');
          }
          frame(5.04,loud,{lyricFX:mode});
          fx(mode,1);
          frame(2.18,loud);
          fx(mode);
        }
        if(style==='flow') {
          frame(4.98,loud,{lyricFX:'off'});
          frame(5.07,loud);
          fx('off',1);
          expect($('.vn-past').getAnimations().length>0,'off interrupted lyric scrolling');
        }
      }
    }
    const summary = frames+' frames '+count+' checks, '+errors.size+' failures';
    report(!errors.size,summary+'\n'+[...errors].slice(0,14).join('\n'));
  } catch(e) { report(false,context+' '+String(e)+'\n'+e.stack); }
})();
