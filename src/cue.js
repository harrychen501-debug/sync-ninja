// Shared by the deck selector and both lyric displays. Times are track seconds
// after applying the deck's lyric offset. Never advance from a previous frame.
(() => {
  'use strict';
  const rest = 3, hold = 1, preview = 1.5, tail = 3.5;

  // Some LRC and TTML lines include a lead-in or trailing silence around
  // precise word stamps. Keep the binary search ordered even on bad input.
  function startOf(rows, i) {
    const row = rows[i], start = row.words?.[0]?.start;
    return start > row.start && start < row.end && start < (rows[i+1]?.start ?? Infinity)
      ? start : row.start;
  }
  function endOf(row) {
    const last = row.words?.at(-1);
    return last && last.end > last.start && last.end < row.end ? last.end : row.end;
  }

  function latest(rows, t) {
    let lo = 0, hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (startOf(rows, mid) <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }

  // Only change visible punctuation. Keep punctuation in the source for
  // phrase grouping, the user's file, cache and all timing calculations.
  const shownRows=new WeakMap();
  globalThis.lyricForDisplay=row=>{
    if(!row?.text||!/[，。．、､｡,.…]/u.test(row.text))return row;
    if(shownRows.has(row))return shownRows.get(row);
    const words=row.words?.length?row.words:null;
    const input=words?words.map(w=>w.text).join(''):row.text;
    let offset=0;
    function tidy(part){
      const text=part.replace(/[，。．、､｡,.…]/gu,(mark,index)=>{
        const at=offset+index,before=input[at-1]||'',after=input[at+1]||'';
        if(/[.,，．]/.test(mark)&&/\d/.test(before)&&/\d/.test(after))return mark;
        // An unspaced English comma must not join its neighboring words.
        if(/[\p{Script=Latin}\d]/u.test(before)&&/[\p{Script=Latin}\d]/u.test(after))return ' ';
        return '';
      });
      offset+=part.length;
      return text;
    }
    const visible=words?.map(w=>({...w,text:tidy(w.text)}));
    const text=(visible?visible.map(w=>w.text).join(''):tidy(input)).replace(/\s+/g,' ').trim();
    const result={...row,text,words:visible||[]};
    shownRows.set(row,result);
    return result;
  };


  // Also expose the insertion point during an intro or a long break.
  // The floating view can look ahead without changing the vocal leader.
  globalThis.nextCueIndex = (rows,t) =>
    rows?.length && Number.isFinite(t) ? latest(rows,t)+1 : -1;

  // Cues are half-open. On overlapping lines, the newer line takes over
  // permanently. Do not resurrect older lines when the newer one ends.
  globalThis.activeCueIndex = (rows, t) => {
    if (!rows?.length || !Number.isFinite(t)) return -1;
    const i = latest(rows, t);
    return i >= 0 && t < endOf(rows[i]) ? i : -1;
  };

  // Display holds and previews do not count as singing for deck selection.
  globalThis.visibleLyricCue = (rows, t) => {
    if (!rows?.length || !Number.isFinite(t)) return null;
    const index = latest(rows, t);
    const row = rows[index], next = rows[index + 1];
    const nextStart = next ? startOf(rows, index + 1) : Infinity;
    const end = row ? endOf(row) : -Infinity;
    const hasNext = nextStart - end <= rest;
    if (row && (hasNext || t < end + (next ? hold : tail))) {
      const start = startOf(rows,index);
      const hasPast = index > 0 && start - endOf(rows[index - 1]) <= rest;
      return {index, start, end, hasPast, hasNext, singing:t < end, waiting:false};
    }
    if (next && t >= nextStart - preview)
      return {index:index + 1, start:nextStart, end:endOf(next), hasPast:false, hasNext:false, singing:false, waiting:true};
    return null;
  };
})();

// LRC providers sometimes put a title card in timestamped lyric rows.
// Only examine the opening credit block. Never change stored or imported cues.
function withoutIntroCredits(rows,track){
  const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
  const title=normalize(track.title),artist=normalize(track.artist),album=normalize(track.album);
  const plain=normalize((track.title||'').replace(/\s*[\[(（](?:feat\.?|ft\.?|remix|live|radio edit|explicit|original mix)[^\])）]*[\])）]\s*$/i,''));
  const names=new Set([title,plain,artist,album].filter(Boolean));
  const pair=new Set();
  for(const name of [title,plain])if(name&&artist){
    pair.add(name+artist);pair.add(artist+name);pair.add(name+'by'+artist);
  }
  let i=0;
  for(;i<Math.min(8,rows.length);i++){
    const row=rows[i],line=row.text?.trim()||'';
    if(row.start>20)break;
    if(!line)continue;
    const value=normalize(line);
    const label=/^[\[【]?(?:song(?: title)?|title|track|artist|album|performed by|歌名|歌曲|曲名|演唱|歌手|艺人|專輯|专辑)\s*[:：\-]/i;
    if(label.test(line)||pair.has(value))continue;
    if(!row.words?.length&&names.has(value)&&(row.start<=1||i>0))continue;
    break;
  }
  return i?rows.slice(i):rows;
}

// The stage and Mini use the same derived cue sheet. The DJ's vocal selector,
// source file, cache, and offset calculations continue to use the original.
(() => {
  'use strict';
  const cache=new WeakMap();
  const marker=/[()（）﹙﹚\p{Pd}−]/u;
  const open=/[(（﹙]/u,close=/[)）﹚]/u;
  const han=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
  const sung=/[\p{L}\p{N}\p{S}]/u;
  const weight=text=>Math.max(1,text.match(/[\p{L}\p{N}\p{S}]/gu)?.length||0);
  const fold=s=>s.normalize('NFKC').toLowerCase();

  // Separate line text and word stamps may differ only in whitespace,
  // parentheses or joiners. Align using sung characters before slicing.
  function restoreGaps(row){
    if(!row.words?.length||!marker.test(row.text)&&!/[\s\u200b]/u.test(row.text))return row;
    const raw=row.words.map(w=>w.text).join('');
    if(raw===row.text)return row;
    const plain=s=>s.replace(/[\s\u200b()（）﹙﹚\p{Pd}−]/gu,'');
    if(plain(raw)!==plain(row.text))return marker.test(row.text)?{...row,words:[]}:row;
    let at=0;
    const words=[];
    for(const w of row.words){
      const count=plain(w.text).length;
      if(!count)continue;
      const from=at;
      let n=0;
      while(at<row.text.length&&n<count)if(!/[\s\u200b()（）﹙﹚\p{Pd}−]/u.test(row.text[at++]))n++;
      if(at>from)words.push({...w,text:row.text.slice(from,at)});
    }
    if(words.length&&at<row.text.length)words.at(-1).text+=row.text.slice(at);
    return {...row,words};
  }

  // Recognize a repeated hook even if its first/last syllable is joined
  // directly to surrounding Han text. Keep lexical hyphens and number ranges.
  function joiner(text,a,b){
    const prefix=text.slice(Math.max(0,a-96),a),suffix=text.slice(b,b+96);
    const l=prefix.replace(/[\s\u200b]+$/u,''),r=suffix.replace(/^[\s\u200b]+/u,'');
    const end=a-prefix.length+l.length,start=b+suffix.length-r.length;
    const left=l.match(/[\p{L}\p{N}\p{M}’']+$/u)?.[0]||'';
    const right=r.match(/^[\p{L}\p{N}\p{M}’']+/u)?.[0]||'';
    if(left&&right&&/\p{L}/u.test(left)&&fold(left)===fold(right))return [end-left.length,start+right.length];
    if(left&&right){
      // D-d-dance and oh-o-o have a partial syllable next to a repeated
      // pair. Don't leave that last (or first) dash on the screen.
      const before=l.slice(0,-left.length).match(/([\p{L}\p{M}]+)[\p{Pd}−]$/u)?.[1];
      const after=r.slice(right.length).match(/^[\p{Pd}−]([\p{L}\p{M}]+)/u)?.[1];
      if((before&&fold(before)===fold(left))||(after&&fold(after)===fold(right)))return [];
    }
    if(left&&right&&/\s/u.test(l)&&/\s/u.test(r)){
      const before=l.split(/[^\p{L}\p{M}\p{N}'’\s]/u).at(-1);
      const after=r.split(/[^\p{L}\p{M}\p{N}'’\s]/u)[0];
      const lhs=[...before.matchAll(/\S+/gu)],rhs=[...after.matchAll(/\S+/gu)];
      for(let n=Math.min(lhs.length,rhs.length,8);n>1;n--){
        const x=before.slice(lhs.at(-n).index),y=after.slice(0,rhs[n-1].index+rhs[n-1][0].length);
        if(fold(x.replace(/\s+/gu,' '))===fold(y.replace(/\s+/gu,' ')))return [end-x.length,start+y.length];
      }
    }
    if(han.test(left)&&han.test(right)){
      const x=[...left],y=[...right];
      for(let i=Math.min(12,x.length,y.length);i>0;i--){
        const m=x.slice(-i).join(''),n=y.slice(0,i).join('');
        if(fold(m)===fold(n))return [end-m.length,start+n.length];
      }
      return [];
    }
    if(han.test(left)||han.test(right))return [];
    if(/^\d+$/u.test(left)&&/^\d+$/u.test(right))return null;
    return !l||!r||end!==a||start!==b||/[)）﹚]$/u.test(l)||/^[(（﹙]/u.test(r)||/[—–―]/u.test(text.slice(a,b))||b-a>1?[]:null;
  }

  function pieces(text){
    const out=[];
    let depth=0,at=0;
    function push(end){
      let a=at,b=end;
      while(a<b&&/[\s\u200b]/u.test(text[a]))a++;
      while(b>a&&/[\s\u200b]/u.test(text[b-1]))b--;
      if(b>a&&sung.test(text.slice(a,b)))out.push({a,b,backing:depth>0});
      at=end;
    }
    const points=new Map();
    // Keep the two edges of each separator distinct. The separator itself
    // never gets a cue or a fraction of an untimed line.
    for(const match of text.matchAll(/[()（）﹙﹚]|[\p{Pd}−]+/gu)){
      const a=match.index,b=a+match[0].length;
      if(open.test(match[0])||close.test(match[0])){points.set(a,{b,paren:match[0]});continue}
      const cut=joiner(text,a,b);
      if(!cut)continue;
      points.set(a,{b});
      for(const k of cut){
        // Never manufacture an isolated non-repeating Chinese character
        // beside a hook merely to give the repeated sound its own cue.
        const rest=k<a?text.slice(Math.max(0,k-5),k):text.slice(k,k+5);
        if(k<a?/(?:^|[\s（(])\p{Script=Han}$/u.test(rest):/^\p{Script=Han}(?:[\s）)]|$)/u.test(rest))continue;
        if(!points.has(k))points.set(k,{b:k});
      }
      if(points.size>800)break;
    }
    if(!points.size)return null;
    for(const [a,v] of [...points].sort((x,y)=>x[0]-y[0])){
      if(a<at)continue;
      push(a);
      if(v.paren)depth=Math.max(0,depth+(open.test(v.paren)?1:-1));
      at=v.b;
    }
    push(text.length);
    return out;
  }

  function derive(row,next){
    if(!marker.test(row.text))return [row];
    const ranges=pieces(row.text);
    if(!ranges)return [row];
    if(!ranges.length)return [];
    const groups=ranges.map(({a,b,backing})=>({
      text:row.text.slice(a,b),words:[],...(backing?{backing:true}:{})
    }));
    // Intersect timed words with the visible ranges. A word belonging to
    // only one phrase keeps its exact start and end, including held notes.
    let offset=0,part=0;
    for(const word of row.words||[]){
      const end=offset+word.text.length,fragments=[];
      while(part<ranges.length&&ranges[part].b<=offset)part++;
      for(let i=part;i<ranges.length&&ranges[i].a<end;i++){
        const chunk=row.text.slice(Math.max(offset,ranges[i].a),Math.min(end,ranges[i].b));
        if(chunk.trim())fragments.push({i,chunk,n:weight(chunk)});
        else if(chunk&&groups[i].words.length)groups[i].words.at(-1).text+=chunk;
      }
      const total=fragments.reduce((s,f)=>s+f.n,0);
      let units=0;
      const time=n=>n===0?word.start:n===total?word.end:word.start+(word.end-word.start)*n/total;
      for(const f of fragments){
        const start=time(units);units+=f.n;
        groups[f.i].words.push({...word,text:f.chunk,start,end:time(units)});
      }
      offset=end;
    }
    const limit=Math.min(row.end,next?.start??Infinity);
    const exact=groups.every((g,i)=>{
      const first=g.words[0],last=g.words.at(-1);
      return first&&last.end>first.start&&first.start>=row.start&&first.start<limit&&
        (!i||first.start>groups[i-1].words[0].start);
    });
    if(exact){
      for(const group of groups){
        group.start=group.words[0].start;group.end=group.words.at(-1).end;
      }
    }else{
      // No reliable per-phrase timing. Divide just this cue by sung units.
      // A long break, another line or an adjacent translation stays untouched.
      const total=groups.reduce((s,g)=>s+weight(g.text),0);
      let n=0;
      for(const g of groups){
        g.start=row.start+(limit-row.start)*n/total;
        n+=weight(g.text);
        g.end=n===total?limit:row.start+(limit-row.start)*n/total;
        g.words=[];
      }
    }
    return groups;
  }
  globalThis.displayCues=rows=>{
    if(!rows?.length)return rows||[];
    if(cache.has(rows))return cache.get(rows);
    const out=[];
    let changed=false;
    for(let i=0;i<rows.length;i++){
      const row=restoreGaps(rows[i]);
      const parts=derive(row,rows[i+1]);
      if(parts.length!==1||parts[0]!==rows[i])changed=true;
      out.push(...parts);
    }
    const value=changed?out:rows;
    cache.set(rows,value);
    return value;
  };
})();
