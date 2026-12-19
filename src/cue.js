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
