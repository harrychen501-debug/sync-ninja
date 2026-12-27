// Lyrics for both the independent screen and the studio monitor. All timing is
// sampled from the playhead, including while seeking or reversing a record.
(() => {
  'use strict';
  const host = document.getElementById('verse');
  const ruler = document.createElement('canvas').getContext('2d');
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
  const noStart = /^[\p{Pe}\p{Pf}、。，．？！…：；’”.,?!:;%％〜～ー]/u;
  const noEnd = /[\p{Ps}\p{Pi}‘“]$/u;
  const si = new Map();
  const clamp = (x, lo=0, hi=1) => Math.max(lo, Math.min(hi, +x || 0));
  const node = (name, parent) => {
    const el = document.createElement('div');
    el.className = 'vn-' + name;
    parent?.appendChild(el);
    return el;
  };
  const family = name => '"' + String(name).replace(/["\\\n\r]/g, '') + '"';
  const automatic = {hiphop:'slice',electronic:'rgb',pop:'bounce',soft:'echo'};
  const lyricEffects = new Set([...Object.values(automatic),'off']);
  const formats = {
    // Size is constrained by both dimensions, so very wide screens stay usable.
    // Width, height, leading, tracking, weight, left inset. Negative inset = center.
    flow:    [.078, .136, 1.15, -.036, 750,  .069],
    center:  [.063, .124, 1.04, -.044, 780, -.094],
    type:    [.096, .169, 1.02, -.052, 750,  .068],
    poem:    [.069, .125, 1.30,  .045, 400, -.075],
    cut:     [.126, .214, 1.09, -.027, 630,  .066],
    slogan:  [.49,  .645, 1.03, -.032, 760, -.072],
    minimal: [.052, .091, 1.18, -.018, 520, -.078]
  };
  let previousRows, previousIndex = -1, previousTime = -Infinity;
  let layoutKey, colorKey, score, focus, moving, tokens, entire, latest;
  let dirty = true, scrolling = [];

  // Keep offsets into the joined text, since a syllable marker need not be a
  // word break. Neither "dan<...>cing" nor a timed "New York" may lose timing.
  function lineData(row, timed, source=false) {
    if(!source)row=lyricForDisplay(row);
    if (!timed || !(row.words?.length > 1))
      return {text: row.text.replace(/[\s\u200b]+/gu, ' ').trim(), runs: []};
    const runs = [];
    let text = '';
    for (const word of row.words) {
      let part = word.text.replace(/[\s\u200b]+/gu, ' ');
      if (text.endsWith(' ')) part = part.trimStart();
      const begin = text.length;
      text += part;
      if (part.trim()) runs.push({
        from: begin + Number(part.startsWith(' ')),
        to: text.length - Number(part.endsWith(' ')), word
      });
    }
    return {text, runs};
  }

  // Prefer spaces and punctuation first. For continuous Chinese or Japanese,
  // use the system dictionary. Never split a Latin word at a timing marker.
  function cuts(text) {
    const out = new Map();
    for (const m of text.matchAll(/ /g)) out.set(m.index+1, 0);
    if (cjk.test(text) || /\p{Script=Thai}/u.test(text)) {
      const lang = /[\u3040-\u30ff]/.test(text) ? 'ja' : /\p{Script=Thai}/u.test(text) ? 'th' : 'zh';
      if (Intl.Segmenter && !si.has(lang)) si.set(lang, new Intl.Segmenter(lang, {granularity:'word'}));
      if (si.has(lang)) {
        for (const {index,segment} of si.get(lang).segment(text)) {
          const end = index+segment.length;
          if (end >= text.length || text[end] === ' ' || out.has(end)) continue;
          if (lang === 'th' || cjk.test(segment) || cjk.test(text[end]) || /[，、；。！？…]/u.test(segment))
            out.set(end, /[，、；。！？…]$/u.test(segment) ? 0 : .009);
        }
      } else {
        for (const m of text.matchAll(new RegExp(cjk, 'gu'))) out.set(m.index+m[0].length, .009);
      }
    }
    // Do not borrow just the first character of a new Chinese phrase or
    // strand its last character before an authored space. A space itself
    // is always a candidate, including when the next word starts with 的.
    const hasSpace=cjk.test(text)&&text.includes(' ');
    const orphan=at=>{
      if(!hasSpace||text[at-1]===' ')return false;
      const left=text.slice(Math.max(0,at-6),at),right=text.slice(at,at+6);
      return /(?:^| )\p{Script=Han}\p{M}*$/u.test(left)||/^\p{Script=Han}\p{M}*(?: |$)/u.test(right);
    };
    const list = [...out.keys()].sort((a,b) => a-b).filter(at =>
      at > 0 && at < text.length && !noEnd.test(text.slice(Math.max(0,at-2),at).trimEnd()) &&
      !noStart.test(text[at]) && !/^\p{M}/u.test(text[at]) && !orphan(at));
    // Bound the cost of malformed single-line imports without discarding text.
    const stride = Math.ceil(list.length/140) || 1;
    const phraseBreaks = /[,，、；。！？…]/u.test(text);
    return list.filter((_,i) => i % stride === 0).map(at => {
      if(hasSpace&&text[at-1]===' ')return {at,penalty:0,space:true};
      let penalty = out.get(at) || 0;
      if (phraseBreaks && penalty) penalty += .029;
      if (/[了的着过吗呢吧啊]/.test(text[at])) penalty += .032;
      if (/^\p{L}[，、；。！？…]/u.test(text.slice(at,at+2))) penalty += .075;
      if (/\b(?:a|an|the) $/i.test(text.slice(Math.max(0,at-5),at))) penalty += .021;
      return {at, penalty};
    }).concat({at: text.length, penalty: 0});
  }

  // Split at word boundaries, never at an arbitrary syllable marker. Keep
  // original rows untouched so Mini, deck selection and other layouts can
  // still refer to the entire sentence.
  // A repeated hook has priority over the normal minimum hold. Compare
  // whole Latin words and individual CJK characters, keeping string offsets
  // so a three-character chant works even without intervening spaces.
  function repeatsIn(text){
    const out=new Map();
    if(text.length>6000)return out;
    const tokens=[...text.matchAll(/[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]\p{M}*|[\p{Script=Latin}\p{M}\p{N}]+(?:[’'-][\p{Script=Latin}\p{M}\p{N}]+)*|[\p{L}\p{M}]+/gu)];
    if(tokens.length<3||tokens.length>400)return out;
    const keys=tokens.map(m=>m[0].toLowerCase().normalize('NFC'));
    for(let i=0;i<tokens.length;){
      let count=0,width=1;
      for(;width<=6&&i+width*3<=tokens.length;width++){
        let j=i+width;
        while(j<tokens.length&&keys[j]===keys[i+(j-i)%width])j++;
        count=Math.floor((j-i)/width);
        if(count>=3)break;
      }
      if(count<3){i++;continue}
      for(let n=0;n<count;n++){
        const start=i===0?0:tokens[i].index;
        i+=width;
        const end=tokens[i]?.index??text.length;
        out.set(start,end);
      }
    }
    return out;
  }
  function chantRow(rows,i){
    const key=r=>r?.text?.toLowerCase().replace(/[\s\p{P}]/gu,'');
    const row=key(rows[i]);
    if(!row||row.length>35)return false;
    let count=1;
    for(const step of [-1,1]){
      let j=i+step;
      while(count<3&&key(rows[j])===row&&Math.abs(rows[j].start-rows[j-step].start)<3){
        j+=step;count++;
      }
    }
    return count>=3;
  }

  const phraseCache=new WeakMap();
  function makePhrases(row,cue,tempo){
    const {text,runs}=lineData(row,true,true),begin=cue.start,end=cue.end;
    const repeat=repeatsIn(text);
    if(row.backing&&!repeat.size){
      const units=cjk.test(text)?[...text].length*.53:text.split(/\s+/u).length;
      return [{text,hit:false,start:begin,end,units,number:0}];
    }
    const raw=new Set([0,...cuts(text).map(p=>p.at)]);
    for(const [a,b] of repeat){
      for(const k of raw)if(k>a&&k<b)raw.delete(k);
      raw.add(a);raw.add(b);
    }
    const points=[...raw].sort((a,b)=>a-b);
    const count=points.length-1;
    const beat=tempo>0?60/clamp(tempo,55,210):0;
    const target=beat?clamp(beat*2,.63,1.24):.94;
    const minTime=clamp((beat||.48)*.67,.28,.48);
    const parts=[],dur=[0],units=[0];
    let run=0;
    for(let i=0;i<count;i++){
      const lo=points[i],hi=points[i+1],word=text.slice(lo,hi).trim();
      const at=lo+Number(text[lo]===' ');
      while(run<runs.length-1&&runs[run].to<=at)run++;
      const r=runs[run],cjkSize=word.match(new RegExp(cjk,'gu'))?.length||0;
      const stop=/[。！？；，、…,:;!?。.]$/u.test(word);
      const chars=[...word.replace(/[，。．、､｡,.…!?！？;；]/gu,'')].length;
      // Weight untimed words by likely length. A real timestamp always wins.
      dur.push(dur[i]+(cjkSize?cjkSize:clamp(Math.sqrt(chars)*.84,1,3))+(stop && !repeat.has(lo) ? .65 : 0));
      units.push(units[i]+(cjkSize?cjkSize*.53:1));
      const frac=r?clamp((at-r.from)/(r.to-r.from)):0;
      const start=r?r.word.start+(r.word.end-r.word.start)*frac:NaN;
      const gap=run>0&&r&&frac===0?r.word.start-runs[run-1].word.end:0;
      parts.push({word,stop,start,gap,inside:frac>0});
    }
    const times=[begin];
    for(let i=1;i<count;i++){
      let t=parts[i].start;
      if(!Number.isFinite(t)){
        t=begin+(end-begin)*dur[i]/dur[count];
        if(beat&&!repeat.size){
          const subdivision=beat/2;
          const grid=begin+Math.round((t-begin)/subdivision)*subdivision;
          if(Math.abs(grid-t)<.125)t=grid;
        }
      }
      times.push(clamp(t,times[i-1],end));
    }
    times.push(end);
    const cost=Array(count+1).fill(Infinity),jump=[];
    cost[count]=0;
    for(let i=count-1;i>=0;i--){
      if(repeat.has(points[i])){cost[i]=cost[i+1];jump[i]=i+1;continue}
      let crossed=0;
      for(let j=i+1;j<=Math.min(count,i+14);j++){
        if(repeat.has(points[j-1]))break;
        const last=parts[j-1],next=parts[j],span=times[j]-times[i];
        const size=units[j]-units[i];
        const authored=next&&text[points[j]-1]===' '&&cjk.test(last.word)&&cjk.test(next.word);
        const ending=last.stop||next?.gap>.22||authored;
        let price=.62+Math.pow(size-2.22,2)*.54+Math.max(0,size-3)**2;
        price+=Math.min(3,Math.abs(span/target-1))**2*.62+crossed;
        if(span<minTime)price+=12+60*(minTime-span);
        if(next&&!ending){
          // Keep articles, contractions, prepositions and particles with
          // their partners. A short standalone exclamation is intentional.
          if(/^(a|an|the|to|my|your|our|their|his|her|in|on|at|of|and|or|for|with|i|i'm|i’ll|we|it's)$/i.test(last.word))price+=7;
          if(/^[的了呢吗吧啊着过地得子们麼嘛啦呀]/u.test(next.word)||/[在把被向的与和就很最让]$/u.test(last.word))price+=6;
          if(next.inside)price+=1.9;
          if(cjk.test(last.word)&&size<.9)price+=3;
        }
        if(count<=2&&next&&!ending)price+=10;
        if(j===count&&i>0&&size<=1&&!parts[i-1].stop)price+=1.1;
        price+=cost[j];
        if(price<cost[i]){cost[i]=price;jump[i]=j}
        if(ending)crossed+=6;
      }
    }
    const out=[];
    for(let i=0;i<count;){
      const j=jump[i]||count;
      const phrase=text.slice(points[i],points[j]).trim();
      const hit=repeat.has(points[i]);
      out.push({text:hit?phrase.replace(/[,，、；;]+$/u,''):phrase,hit,start:times[i],end:times[j],units:units[j]-units[i],number:out.length});
      i=j;
    }
    return out;
  }
  function sloganAt(rows,cue,t,tempo){
    const row=rows[cue.index];
    let entry=phraseCache.get(row);
    if(!entry||entry.tempo!==tempo||entry.start!==cue.start||entry.end!==cue.end){
      entry={tempo,start:cue.start,end:cue.end,list:makePhrases(row,cue,tempo)};
      if(entry.list.length===1&&chantRow(rows,cue.index))entry.list[0].hit=true;
      phraseCache.set(row,entry);
    }
    const list=entry.list;
    let i=0;
    while(i+1<list.length&&list[i+1].start<=t)i++;
    return list[i];
  }
  function punch(phrase,p,t,motion,design){
    if(!focus)return;
    const k=motion&&p.playing&&design.lyricFX!=='off'?Math.min(motion,1.25):0;
    const length=phrase.hit?clamp((phrase.end-phrase.start)*.62,.045,.19):clamp((phrase.end-phrase.start)*.27,.075,.16);
    const q=clamp((t-phrase.start)/length);
    const pulse=!!(k&&phrase.hit&&q<.40);
    if(focus.classList.contains('vn-hit')!==pulse)focus.classList.toggle('vn-hit',pulse);
    if(!k||q===1){focus.style.transform='';return}
    // The deck clock drives the attack. Rewinding and looping retrigger it.
    const hit=(1-q)**2*(.33-1.25*q);
    const size=1-k*hit*(phrase.hit?1.26:1);
    focus.style.transform='translateY('+(2.4*k*(1-q)**3)+'vh) scale('+size+')';
  }

  // For each possible number of rows, minimize deviation from equal measured
  // widths. Only shrink the font after comparing those balanced layouts.
  function balance(text, width, height, px, leading, tracking, caps, lines) {
    const measure = s => {
      const rendered = caps ? s.toUpperCase() : s;
      return ruler.measureText(rendered).width / 100 + tracking * rendered.length;
    };
    const full = measure(text);
    if (full*px <= width && px*leading <= height)
      return {px, spans:[[0,text.length]]};
    const points=cuts(text);
    const spaces=points.filter(p=>p.space||p.at===text.length);
    if(spaces.length>1&&spaces.length<points.length){
      // First try only the breaks chosen by the lyricist. The dictionary
      // remains available inside an unusually long, unspaced phrase.
      const natural=fitLines(text,spaces,measure,full,width,height,px,leading,lines);
      if(natural.px>=px*.86)return natural;
      const flexible=fitLines(text,points,measure,full,width,height,px,leading,lines);
      if(natural.spans.length>1&&natural.quality>=flexible.quality*.78)return natural;
      return flexible;
    }
    return fitLines(text,points,measure,full,width,height,px,leading,lines);
  }
  function fitLines(text,points,measure,full,width,height,px,leading,lines){
    const n = points.length;
    const end = [0], start = [0];
    let last = 0;
    for (const {at} of points) {
      const part = text.slice(last,at);
      end.push(start.at(-1) + measure(part.trimEnd()));
      start.push(end.at(-1) + (part.endsWith(' ') ? measure(' ') : 0));
      last = at;
    }
    const costs = Array(n+1).fill(Infinity);
    costs[0] = 0;
    const back = [];
    const explicit=points.some(p=>p.space);
    let best;
    for (let count=1; count<=Math.min(lines,n); count++) {
      // Sum of squares minimizes variance for any fixed row count.
      const split = back[count] = Array(n+1);
      for (let j=n; j>=count; j--) {
        let cost = Infinity;
        for (let i=count-1; i<j; i++) {
          const next = costs[i] + ((end[j]-start[i])/Math.max(1,full))**2;
          if (next < cost) { cost = next; split[j] = i; }
        }
        costs[j] = cost + points[j-1].penalty + (explicit&&j<n&&!points[j-1].space ? .044 : 0);
      }
      let j=n, widest=0, spans=[];
      for (let k=count;k>0;k--) {
        const i = back[k][j];
        widest = Math.max(widest, end[j]-start[i]);
        spans.unshift([i ? points[i-1].at : 0, points[j-1].at]);
        j = i;
      }
      const size = Math.min(px, width/Math.max(.1,widest), height/(leading*count));
      // Avoid moving a single word onto a second line for a tiny size gain.
      const quality = size * Math.pow(.92, count-1);
      if (!best || quality > best.quality) best = {quality, px:size, spans};
      if (size===px) break;
    }
    return best;
  }

  function paintText(line, data, from, to) {
    const {text, runs} = data;
    if (text[from]===' ') from++;
    if (text[to-1]===' ') to--;
    const copy = text.slice(from,to);
    line.dataset.copy = copy;
    const glyphs = node('glyphs', line);
    if (!runs.length) {
      glyphs.textContent = copy;
      glyphs.classList.add('vn-entire');
      return;
    }
    let cursor = from;
    for (const run of runs) {
      const a = Math.max(from,run.from), b = Math.min(to,run.to);
      if (a>=b) continue;
      if (a>cursor) glyphs.append(text.slice(cursor,a));
      const item = document.createElement('span');
      item.className='vn-word';
      item.dataset.copy = item.textContent = text.slice(a,b);
      glyphs.append(item);
      const seconds = (run.word.end - run.word.start) / (run.to-run.from);
      tokens.push({item, begin:run.word.start + (a-run.from)*seconds,
        length: Math.max(.001,(b-a)*seconds)});
      cursor = b;
    }
    if (cursor<to) glyphs.append(text.slice(cursor,to));
  }

  function layoutLine(group, row, active, style, design, w, h, space, familyList) {
    const text = lineData(row,active);
    const han = cjk.test(text.text), caps = style==='cut'||style==='slogan';
    let [x,y,leading,tracking,weight] = formats[style];
    const scale = clamp(design.size ?? 100, 60, 160) / 100;
    const sideArt = design.back === 'vinyl' || design.sideArt;
    if (han) {
      tracking = style==='poem' ? .107 : .011;
      leading = Math.max(leading,1.16);
    }
    if(style==='slogan'){
      if(han){tracking=-.018;leading=1.10}
      const count=row.units;
      if(count>2.3){x=.26;y=.32}
      else if(count>1.18){x=.39;y=.47}
    }
    if (!active) { x = .029; y = .052; weight = 530; leading = 1.2; }
    let stretch = 1;
    if (style==='flow' && han) {
      if (/Smiley|得意/i.test(design.zhFont)) {
        // The bundled display face has a single narrow master. Avoid the
        // synthetic bold offset WebKit would otherwise place beside each glyph.
        stretch = active ? 1.16 : 1.08;
        tracking = .029;
        group.style.fontSynthesis='none';
        group.style.transformOrigin='left center';
        group.style.transform='scaleX('+stretch+')';
        if (active) group.style.webkitTextStroke='.012em currentColor';
      }
    }
    if (caps) group.style.textTransform = 'uppercase';
    const size = Math.min(w*x,h*y) * (active ? scale : Math.sqrt(scale)) * (sideArt ? .82 : 1);
    const height = h * (!active ? .103 : style==='flow' ? .37 : style==='slogan' ? .625 : .65);
    group.style.fontWeight = weight;
    group.style.lineHeight = leading;
    group.style.letterSpacing = tracking+'em';
    ruler.font = weight+' 100px '+familyList;
    const fitted = balance(text.text,space/stretch,height,size,leading,tracking,caps,!active ? 2 : style==='flow' ? 4 : 6);
    group.style.fontSize = fitted.px+'px';
    for (const [a,b] of fitted.spans) paintText(node('line', group),text,a,b);
    return {group, px:fitted.px, height, stretch};
  }

  function cancelScroll() {
    for (const animation of scrolling) animation.cancel();
    scrolling=[];
  }

  // An imported western face may also contain Chinese glyphs. Limit it to
  // non-CJK ranges when the two selectors differ, otherwise the first family
  // would override the Chinese choice even in mixed-language lines.
  const restrictedFaces = new WeakMap();
  function chooseFonts(design) {
    for (const face of document.fonts) {
      if (!/^SN[a-f0-9]{20}$/.test(face.family)) continue;
      const limit = face.family===design.enFont && design.enFont!==design.zhFont;
      if (limit && !restrictedFaces.has(face)) {
        restrictedFaces.set(face,face.unicodeRange);
        face.unicodeRange='U+0000-2E7F, U+A000-ABFF, U+E000-F8FF, U+FB00-FDFF, U+FE70-FEFF, U+10000-1FFFF';
      } else if (!limit && restrictedFaces.has(face)) {
        face.unicodeRange=restrictedFaces.get(face);
        restrictedFaces.delete(face);
      }
    }
  }

  // Use the same fallback list in the measurement canvas, the displayed
  // words and the karaoke wipe. Missing glyphs must not change line breaks.
  function lyricFamilies(d,style) {
    const zh=d.zhFont||(style==='poem'?'Songti SC':'PingFang SC');
    const serif=/Songti|Serif|Kaiti|宋体|楷体/i.test(zh);
    const en=d.enFont||(['cut','slogan'].includes(style)?'Oswald':style==='poem'?'Georgia':style==='ktv'?'Helvetica Neue':'Space Grotesk');
    return [...new Set([en,zh,serif?'Noto Serif CJK TC':'Noto Sans CJK TC',
      'PingFang HK','PingFang TC','PingFang SC','Hiragino Sans','Plangothic P1','Plangothic P2','Apple Symbols'])].map(family).join(', ')+', sans-serif';
  }

  function rebuild(rows,cue,style,design,scroll,phrase) {
    const {index,waiting,hasPast,hasNext} = cue;
    cancelScroll();
    chooseFonts(design);
    const w=innerWidth, h=innerHeight;
    const sideArt = design.back==='vinyl' || design.sideArt, left = sideArt || formats[style][5] > 0;
    const margin = sideArt ? .069 : Math.abs(formats[style][5]);
    const width = w*(1-margin-(sideArt ? .48 : style==='cut' ? .32 : style==='type' ? .25 : margin));
    const fonts = lyricFamilies(design,style);
    tokens = [];
    score = node('score');
    score.classList.add('vn-'+style);
    score.classList.toggle('vn-left',left);
    score.classList.toggle('vn-paper',(design.back==='trance'||design.back==='peach'));
    Object.assign(score.style, {left:w*margin+'px', width:width+'px', fontFamily:fonts});
    const groups = [];
    const add = (name, row, active=false) => {
      const el = node('group',score);
      el.classList.add('vn-'+name);
      if (active) { focus=el; moving=node('motion',focus); }
      const content = node('copy',active ? moving : el);
      groups.push({...layoutLine(content,row,active,style,design,w,h,width*.976,fonts),el});
    };
    if (waiting) {
      add('next',phrase||rows[index]);
      focus=moving=null;
      entire=[];
    } else {
      if (style==='flow' && hasPast) add('past',rows[index-1]);
      add('focus',phrase||rows[index],true);
      if(phrase)focus.dataset.phrase=String(phrase.number);
      if (style==='flow' && hasNext) add('next',rows[index+1]);
      entire = [...focus.querySelectorAll('.vn-entire')];
    }
    host.replaceChildren(score);
    // Last safety check against the real shaped run, including fallback fonts,
    // letter spacing and imported fonts with unusually wide glyphs.
    const measurements = groups.map(({group,height,stretch}) => {
      const actual = Math.max(...[...group.querySelectorAll('.vn-glyphs')].map(el=>el.offsetWidth));
      const headroom = width*.99/Math.max(1,actual*stretch);
      return {headroom, fit:Math.min(1, headroom, (height+1)/Math.max(1,group.offsetHeight))};
    });
    groups.forEach(({group,px},i) => {
      if (measurements[i].fit<.995) group.style.fontSize = px*measurements[i].fit+'px';
    });
    if (!scroll) return;
    const duration = Math.min(345, Math.max(105,(rows[index].end-rows[index].start)*320));
    const flow = style==='flow';
    groups.forEach(({el},i) => {
      // The entering context line stays clear of the transport bar, and a long
      // outgoing phrase never scales beyond its allotted width.
      const y = flow && !el.classList.contains('vn-next') ? h*.137 : h*.032;
      let zoom = 1;
      if (flow && el===focus) zoom = .62;
      if (el.classList.contains('vn-past')) zoom = clamp(measurements[i].headroom,1,1.38);
      // Hold the outgoing line at full opacity until the roll has finished.
      // Ending the effect restores the live slider value on the small line.
      if (el.classList.contains('vn-past')) scrolling.push(el.animate(
        [{opacity:1},{opacity:'var(--vn-sung-alpha)'}],
        {delay:duration,duration:duration*.4,fill:'backwards',easing:'ease-out'}));
      scrolling.push(el.animate([
        {transform:'translateY('+y+'px) scale('+zoom+')'},
        {transform:'none'}
      ],{duration,easing:'cubic-bezier(.19,.74,.19,1)'}));
    });
  }

  // A manual ink may be darker than the paper theme, or darker than the
  // photograph itself. Pick the outline per ink, once per palette change.
  function luminance(color) {
    const hex=color.slice(1);
    const rgb=parseInt(hex.length===3?hex.replace(/./g,x=>x+x):hex,16);
    const linear=byte=>{
      const x=byte/255;
      return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
    };
    return .2126*linear(rgb>>16)+.7152*linear((rgb>>8)&255)+.0722*linear(rgb&255);
  }
  function contrastInk(ink,art) {
    const light=luminance(ink)+.05;
    // Prefer an album-derived dark or light neutral. If the palette would
    // lose contrast, choose the stronger of pure black and white.
    if(light*light>=.05*1.05)
      return art?.base&&light/(luminance(art.base)+.05)>=4.5?art.base:'#000';
    return art?.highlight&&(luminance(art.highlight)+.05)/light>=4.5?art.highlight:'#fff';
  }
  // Keep the selected hue for a whole phrase. If a moving background
  // genuinely changes from dark to light, correct luminance, not hue.
  let adaptive=null;
  const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  const validColor=v=>/^#[0-9a-f]{6}$/i.test(v);
  function fitContrast(hex,background,primary){
    const lum=luminance(hex),dark=background<.179;
    const limit=dark?Math.max(primary ? .49 : .35,4.51*(background+.05)-.05):
      Math.min(primary ? .089 : .138,(background+.05)/4.51-.05);
    if(dark?lum>=limit:lum<=limit)return hex;
    const values=rgb(hex),to=dark?255:0;
    let a=0,b=1,answer=dark?'#ffffff':'#000000';
    for(let i=0;i<9;i++){
      const k=(a+b)/2;
      const v='#'+values.map(c=>Math.round(c+(to-c)*k).toString(16).padStart(2,'0')).join('');
      if(dark?luminance(v)>=limit:luminance(v)<=limit){b=k;answer=v}else a=k;
    }
    return answer;
  }
  function automaticInk(design,cue,phrase,p){
    if(design.colorMode!=='auto'){adaptive=null;return design}
    const key=[p.track,design.seed,design.back,design.style,cue.index,cue.start,phrase?.number,
      design.sideArt,design.albumFit,design.lyricPalette?.join(''),design.current,design.sungOpacity,
      window.sampleLyricBackdrop?.revision].join('|');
    const now=Number.isFinite(p.stamp)?p.stamp:performance.now();
    const fresh=adaptive?.key!==key;
    if(!fresh&&now>=adaptive.checked&&now-adaptive.checked<340)return adaptive.colors;
    let bg;
    try{bg=window.sampleLyricBackdrop?.(design)}catch{}
    if(!Number.isFinite(bg))bg=(design.back==='trance'||design.back==='peach') ? .85 : .03;
    if(!fresh){
      adaptive.checked=now;
      // Ignore isolated flashes, beats and small oscillations near the cutoff.
      const y=luminance(adaptive.colors.current);
      const ratio=(Math.max(y,bg)+.05)/(Math.min(y,bg)+.05);
      if(ratio>=3.6){adaptive.pending=false;return adaptive.colors}
      if(!adaptive.pending){adaptive.pending=true;return adaptive.colors}
    }
    const swatches=[...new Set((design.lyricPalette||design.spectrum||[]).filter(validColor))];
    if(!swatches.length)swatches.push(...[design.current,design.upcoming,design.sung].filter(validColor));
    if(!swatches.length)swatches.push('#ffffff');
    // Preserve chromatic variety when pale or monochrome swatches dominate.
    const vivid=swatches.filter(hex=>{
      const v=rgb(hex);return Math.max(...v)-Math.min(...v)>35;
    });
    const colors=vivid.length>=3?vivid:swatches,n=colors.length;
    const offset=((design.seed||0)>>>0)+cue.index+(phrase?.number||0);
    const ink=(step,main=false)=>fitContrast(colors[(offset+step)%n],bg,main);
    const current=ink(0,true);
    let upcoming=ink(1),sung=ink(2),best=-1;
    for(let i=1;i<n;i++){
      const color=ink(i),v=rgb(color);
      const distance=rgb(current).reduce((s,c,k)=>s+(c-v[k])**2,0);
      if(distance>best){best=distance;upcoming=color}
    }
    if(sung===upcoming&&n>2)sung=ink(1);
    const result={...design,current,upcoming,sung};
    adaptive={key,checked:now,colors:result,pending:false};
    if(window!==parent)parent.postMessage({liveInk:{current,upcoming,sung},track:p.track},'*');
    return result;
  }

  function updateColors(design) {
    const current = design.current || '#91b3ff';
    const accent = design.sung || current;
    const alpha = clamp(design.sungOpacity ?? 42, 15, 85)/100;
    const upcoming = design.upcoming || '#b1b3ba';
    const key = [design.colorMode,accent,current,upcoming,alpha,design.artColors?.base,design.artColors?.highlight].join('|');
    if (colorKey === key) return;
    colorKey = key;
    for(const [name,value] of [['--cover-ink',current],['--next-ink',upcoming],['--echo-ink',accent]]){
      if(design.colorMode==='auto')host.style.setProperty(name,value);
      else host.style.removeProperty(name);
    }
    host.style.setProperty('--vn-alt',accent);
    host.style.setProperty('--vn-sung-alpha',String(alpha));
    host.style.setProperty('--vn-now',current);
    host.style.setProperty('--vn-future',upcoming);
    host.style.setProperty('--vn-inverse',contrastInk(current,design.artColors));
    host.style.setProperty('--vn-future-edge',contrastInk(upcoming,design.artColors));
  }

  function timing(t,row) {
    const tone = t<row.start ? 'wait' : t>=row.end ? 'done' : 'on';
    for (const el of entire) if (el.dataset.v!==tone) el.dataset.v=tone;
    for (const token of tokens) {
      const v = t<token.begin ? 'wait' : t>=token.begin+token.length ? 'done' : 'on';
      if (token.item.dataset.v!==v) token.item.dataset.v=v;
    }
  }

  // Motion is isolated from the roll animation and the lyric ink. Only the
  // current row can own an effect, including during a two-row karaoke handoff.
  let activeLayer, activeEffect, upright=false;
  function clearMotion() {
    if (!activeLayer) return;
    activeLayer.removeAttribute('style');
    activeLayer.classList.remove('vn-'+activeEffect);
    activeLayer=null;
  }
  // Paper-thin scan bands. The fragment widths move independently of the
  // uncut letterforms. This never hides the original progress or adds a flash.
  function bands(y, thickness, secondary, width, span) {
    const a=y.toFixed(1)+'%', b=(y+thickness).toFixed(1)+'%';
    const c=secondary.toFixed(1)+'%', d=(secondary+width).toFixed(1)+'%';
    const extent=span.toFixed(1)+'%';
    return 'polygon(-5% '+a+',105% '+a+',105% '+b+',-5% '+b+',-5% '+c+
      ','+extent+' '+c+','+extent+' '+d+',-5% '+d+')';
  }
  function drive(p, design, power, t, style, layer) {
    const classic=style==='ktv';
    const mode=p.echo&&!classic&&design.lyricFX==='auto'?'echo':lyricEffects.has(design.lyricFX) ? design.lyricFX :
      classic ? 'off' : Object.hasOwn(automatic,design.profile) ? automatic[design.profile] : 'bounce';
    if (!layer || !power || mode==='off' || !p.playing) {
      clearMotion();
      return;
    }
    if (layer!==activeLayer || mode!==activeEffect) {
      clearMotion();
      activeLayer=layer;
      activeEffect=mode;
      layer.classList.add('vn-'+mode);
      upright=cjk.test(layer.textContent);
    }

    // The platter runs in either direction. The independent flow clock keeps
    // repeated loop hits from drawing the exact same pattern at each wrap.
    const clock=Number.isFinite(p.clock)?p.clock:t;
    const travel=Number.isFinite(p.travel)?p.travel:t;
    const flow=Number.isFinite(p.flow)?p.flow:travel;
    const tempo=clamp(p.bpm,45,210)/60;
    const phase=p.phase==null ? (travel*tempo%1+1)%1 : clamp(p.phase);
    const energy=.64*clamp(p.energy)+.36*clamp(p.level??p.energy);
    const kick=clamp(p.kick), onset=clamp(p.attack), cue=clamp(p.cue), fade=clamp(p.fade);
    const repeat=p.loop ? clamp(.34/(p.period||1)) : 0;
    const wrap=clamp(p.wrap)*(.85+.42*repeat);
    const filter=clamp(p.filter,-1,1);
    const turn=clamp(p.scratchDir,-1,1);
    const drag=clamp(p.scratch)*(.56+.44*Math.abs(turn));
    const direction=turn<0?-1:1;
    const bend=power*drag*direction;
    const oscillator=flow*2.13 + travel*.87 + clock*.64 + filter*1.7;
    const hit=.68*kick+.57*onset+.7*wrap+.52*cue+.33*fade;
    const pulse=power*(hit+.38*energy+.82*drag+.16*Math.abs(filter)*energy);
    const css=layer.style;
    const em=x=>x.toFixed(3)+'em';
    const move=(x,y,skew=0,sx=1,sy=1)=>{
      if(upright)skew=0;
      // Karaoke rows sit closer together. Keep their outlines from colliding.
      css.transform='translate3d('+x.toFixed(3)+'vw,'+(y*(classic?.41:1)).toFixed(3)+
        'vh,0) skewX('+skew.toFixed(2)+'deg) scale('+sx.toFixed(4)+','+sy.toFixed(4)+')';
    };

    if(mode==='bounce') {
      // The beat phase controls rebound, the transient controls launch. The
      // active syllable moves a little farther than the rest of the line.
      const spring=p.bpm ? energy*Math.exp(-phase*4.2)*Math.cos(phase*8.7) : 0;
      const lift=clamp(power*(.85*kick+.75*spring+.41*onset+.76*wrap+.5*cue+.21*fade+.42*drag),-.48,1.3);
      const stretch=clamp(lift*.055,-.028,.06);
      move(.87*bend,-1.52*lift,-2.3*bend,1-stretch*.38,1+stretch);
      if (!classic && tokens.length) css.setProperty('--vn-rise',em(-.094*lift));
      return;
    }

    if(mode==='rgb') {
      // Opposite cyan/red separation with a rotating offset, not a tint on
      // the base glyphs. A reverse scratch flips the two channels.
      const spread=clamp(pulse*.105,0,.144)*(classic?1.5:1);
      const angle=.64*Math.sin(oscillator)+filter*.42;
      move(.64*bend,-.57*clamp(hit*power),-1.5*bend);
      css.setProperty('--vn-dx',em(direction*spread*Math.cos(angle)));
      css.setProperty('--vn-dy',em(spread*Math.sin(angle)));
      css.setProperty('--vn-split',clamp(pulse*1.24,0,classic?.96:.77).toFixed(3));
      return;
    }

    if(mode==='echo') {
      if(p.echo){
        const beat=clamp(p.echo.phase), wet=clamp(p.echo.wet)*power;
        const tail=wet*(1-beat)**1.6;
        css.setProperty('--vn-dx',em((.04+.42*beat)*wet));
        css.setProperty('--vn-dy',em((.02+.15*beat)*wet));
        css.setProperty('--vn-split',clamp(.9*tail,0,.7).toFixed(3));
        move(.8*bend,-.45*tail,-.8*bend);
        return;
      }
      // Staggered print impressions drift with the record. The long axis of
      // the trail follows the signed scratch and is steered by the filter.
      const reach=clamp(pulse,0,1.44);
      const dx=clamp(.094*Math.cos(oscillator*.68)+.051*filter-.16*drag*direction,-.143,.143)*(classic?1.45:1);
      const dy=.085+.04*Math.sin(oscillator*.73);
      move(.96*bend,-.67*reach,-1.3*bend);
      css.setProperty('--vn-dx',em(dx*reach));
      css.setProperty('--vn-dy',em(dy*reach));
      css.setProperty('--vn-split',clamp(pulse*.64,0,.66).toFixed(3));
      return;
    }

    // Quantize only the signal tears. Scroll, syllable progress and the
    // other modes continue to update at the incoming display rate.
    const step=Math.floor(travel*(8+2*tempo)+clock*5+flow*3+(design.seed||0)%103);
    const hop=Math.sin(step*5.527), tick=Math.cos(step*3.239);
    const force=clamp(power*(.26*energy+.97*onset+.44*kick+drag+.77*wrap+
      .73*cue+.45*fade+.23*Math.abs(filter)*energy),0,1.52);
    move(clamp(force*hop*.54+.83*bend,-1.44,1.44),.28*force*tick,
      clamp(force*hop*1.75-3.7*bend,-4,4));
    const a=30+10*Math.sin(oscillator*1.4)+hop*6;
    const b=66+9*Math.cos(oscillator*2.1)+tick*6;
    const reach=56+40*Math.sin(oscillator*.88+filter);
    const side=drag ? direction : tick>0 ? 1 : -1;
    const offset=clamp(side*force*(.179+.061*Math.abs(hop))+bend*.11,-.41,.41);
    css.setProperty('--vn-mask-a',bands(a,2.5+force*5.4,b+5,1+force*2.4,reach));
    css.setProperty('--vn-mask-b',bands(b-1,2+force*8,a+9,1+force*3.3,112-reach));
    css.setProperty('--vn-shift',em(offset));
    css.setProperty('--vn-return',em(-offset*(1.05+.5*Math.cos(oscillator))));
    css.setProperty('--vn-split',clamp(force*1.18,0,.95).toFixed(3));
  }

  // The two fixed positions exchange the lead line on alternate phrases.
  // Compute sweep stops once, using actual shaped advances (not character
  // counts), then sample directly from transport time in either direction.
  let ktvRows=[];
  function retro(rows,cue,t,d,p,power) {
    const i=cue.index;
    const hold=cue.hasPast && (i===rows.length-1 || t-cue.start<Math.min(.38,(cue.end-cue.start)*.21));
    const first=hold?i-1:i, last=!hold && cue.hasNext ? i+1 : i;
    const sig=['ktv',last,d.size,d.zhFont,d.enFont,d.fontRev,d.clean].join('|');
    if (dirty||previousRows!==rows||previousIndex!==first||layoutKey!==sig) {
      cancelScroll();chooseFonts(d);
      previousRows=rows;previousIndex=first;layoutKey=sig;dirty=false;
      const board=node('ktv'),w=innerWidth,h=innerHeight;
      const families=lyricFamilies(d,'ktv');
      board.style.fontFamily=families;
      board.style.bottom=d.clean?'8.7vh':'13.2vh';
      const slots=[node('cue',board),node('cue',board)];
      host.replaceChildren(board);ktvRows=[];
      const size=Math.min(.05*w,.092*h)*clamp(d.size??100,60,160)/100;
      ruler.font='900 100px '+families;
      for(let n=first;n<=last;n++){
        const row=rows[n],slot=slots[n%2],data=lineData(row,true);
        const fit=balance(data.text,w*.795,h*.167,size,1.17,.012,false,2);
        slot.style.fontSize=fit.px+'px';
        const layer=node('motion',slot), lines=[];
        for(let [a,b] of fit.spans){
          while(a<b&&data.text[a]===' ')a++;
          while(b>a&&data.text[b-1]===' ')b--;
          if(b<=a)continue;
          const line=node('line',layer), el=node('wipe',line);
          line.dataset.copy=el.dataset.copy=el.textContent=data.text.slice(a,b);
          lines.push({el,a,b});
        }
        if(!lines.length)continue;
        let total=0,scale=1;
        for(const l of lines){
          l.width=l.el.getBoundingClientRect().width;
          l.left=total;total+=l.width;scale=Math.min(scale,.818*w/Math.max(1,l.width));
        }
        if(scale<1)slot.style.transform='scale('+scale+')';
        const stops=[{time:row.start,pos:0}];
        if(data.runs.length){
          const locate=(index)=>{
            for(const l of lines){
              if(index<=l.a)return l.left;
              if(index>l.b)continue;
              const range=document.createRange();
              range.setStart(l.el.firstChild,0);range.setEnd(l.el.firstChild,index-l.a);
              return l.left+Math.min(l.width,range.getBoundingClientRect().width/scale);
            }
            return total;
          };
          for(const run of data.runs){
            const start=Math.max(stops.at(-1).time,run.word.start);
            stops.push({time:start,pos:locate(run.from)},{time:Math.max(start+.001,run.word.end),pos:locate(run.to)});
          }
        }
        stops.push({time:Math.max(stops.at(-1).time,row.end),pos:total});
        ktvRows.push({index:n,slot,layer,lines,stops,total});
      }
    }
    let leadLayer;
    for(const {index,slot,layer,lines,stops,total} of ktvRows){
      if(index===i)leadLayer=layer;
      slot.style.opacity=index<i?String(clamp(d.sungOpacity??42,15,85)/100):'1';
      let x=index<i || (index===i && t>=cue.end) ? total : 0;
      if(index===i && cue.singing && t>cue.start){
        if(stops.length===2) x=total*(t-cue.start)/(cue.end-cue.start);
        else for(let k=1;k<stops.length;k++){
          const b=stops[k];if(t>b.time)continue;
          const a=stops[k-1];
          x=a.pos+(b.pos-a.pos)*clamp((t-a.time)/Math.max(.001,b.time-a.time));break;
        }
      }
      for(const l of lines){
        const f=clamp((x-l.left)/Math.max(.1,l.width));
        if(l.done===f)continue;
        l.done=f;l.el.style.setProperty('--sweep',f<=0?'105%':f>=1?'-5%':((1-f)*100).toFixed(2)+'%');
      }
    }
    drive(p,d,power,t,'ktv',leadLayer);
  }

  let kinetic=null;
  function composeKinetic(p,rows,cue,d,t,power){
    const i=cue.index;
    const sig=['kinetic',p.track,d.seed,d.style,d.back,d.sideArt,d.size,d.zhFont,d.enFont,
      d.fontRev,d.clean,d.trackInfo,d.privacy,cue.waiting].join('|');
    if(!kinetic||dirty||previousRows!==rows||previousIndex!==i||layoutKey!==sig){
      cancelScroll();clearMotion();chooseFonts(d);
      ktvRows=[];tokens=[];focus=moving=null;
      const data=lineData(rows[i],true);
      kinetic=NinjaKinetic.build({host,design:d,cue,data,points:cuts(data.text),
        fonts:lyricFamilies(d,d.style),paint:paintText});
      score=kinetic.stage;
      entire=[...score.querySelectorAll('.vn-entire')];
      previousRows=rows;previousIndex=i;layoutKey=sig;dirty=false;
    }
    timing(t,cue);
    kinetic.sample(t,p,power);
    previousTime=t;
  }

  window.drawVerse = (p,rows,design) => {
    latest = [p,rows,design];
    const t = Number.isFinite(p.lyricTime) ? p.lyricTime : p.time;
    const cue = visibleLyricCue(rows,t);
    if (!cue) {
      if(adaptive&&window!==parent)parent.postMessage({liveInk:null,track:p.track},'*');
      adaptive=null;
      if (previousRows) {
        cancelScroll(); clearMotion(); host.replaceChildren();
        previousRows=score=focus=moving=kinetic=null;
        ktvRows=[]; tokens=[]; entire=[];
        previousIndex=-1; previousTime=-Infinity;
      }
      return;
    }
    const power = !design.fx ? 0 : clamp((design.intensity??100)*.01,0,1.6);
    if(design.lyricFX==='kinetic'&&power>0){
      updateColors(automaticInk(design,cue,null,p));
      composeKinetic(p,rows,cue,design,t,power);
      return;
    }
    kinetic=null;
    const motion = cue.singing ? power : 0;
    if(design.style==='ktv'){updateColors(automaticInk(design,cue,null,p));retro(rows,cue,t,design,p,motion);return}
    ktvRows=[];
    const {index,waiting} = cue;
    const style = Object.hasOwn(formats,design.style) ? design.style : 'flow';
    const phrase=style==='slogan'?sloganAt(rows,cue,t,design.phraseTempo||0):null;
    const signature = [style,waiting,phrase?.number,phrase?.text,design.back,design.sideArt,design.size,design.zhFont,design.enFont,design.fontRev].join('|');
    updateColors(automaticInk(design,cue,phrase,p));
    const same = previousRows===rows && signature===layoutKey && !dirty;
    const jump = t-previousTime;
    if (!same || index!==previousIndex) {
      const scroll = !phrase && same && cue.hasPast && power>0 && p.playing && index===previousIndex+1 && jump>0 && jump<.52;
      rebuild(rows,cue,style,design,scroll,phrase);
      previousRows=rows; previousIndex=index; layoutKey=signature;
      dirty=false;
    }
    if (!power || !p.playing || jump<0 || jump>.52) cancelScroll();
    previousTime=t;
    if(phrase&&!waiting)punch(phrase,p,t,motion,design);
    if (!waiting) timing(t,phrase||cue);
    drive(p,design,motion,t,style,moving);
  };

  function refresh() {
    if (dirty) return;
    dirty=true;
    requestAnimationFrame(() => { if (dirty && latest) window.drawVerse(...latest); });
  }
  window.addEventListener('resize',refresh);
  document.fonts?.addEventListener('loadingdone',refresh);
  document.fonts?.addEventListener('loadingerror',refresh);
})();
