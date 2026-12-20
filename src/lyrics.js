// Timed lyric import for the local stage. All returned times are track seconds.
// Keep original words as text. Consumers should render with textContent.
(() => {
  'use strict';
  const finite = Number.isFinite;
  const ms = v => Math.round(v * 1000) / 1000;

  function clock(raw) {
    if (!raw) return NaN;
    const s = raw.trim().replace(',', '.');
    const unit = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(s);
    if (unit) return +unit[1] * ({ms: .001, s: 1, m: 60, h: 3600}[unit[2]] || 1);
    if (!/^(?:\d+:){1,2}\d{1,2}(?:\.\d+)?$/.test(s)) return NaN;
    return s.split(':').reduce((total, v) => total * 60 + +v, 0);
  }

  // Some providers serialize their singer IDs as the first piece of each
  // cue. Strip only a delimited label at the start. A literal "V1" in a
  // lyric, a version number and the word that follows the cue stay intact.
  const voiceLabel=/^[\s\u200b\u200e\u200f]*(?:v\d{1,3}\s*[:：]|\[v\d{1,3}\]\s*[:：]?)[\s\u200b\u200e\u200f]*/i;
  function stripVoice(row) {
    const words=row.words;
    const text=words?.length ? words.map(w=>w.text).join('') : row.text;
    const tag=voiceLabel.exec(text);
    if(!tag)return row;
    let n=tag[0].length;
    row.text=text.slice(n);
    if(words?.length){
      // The marker may have its own timestamp or span several word tokens.
      // Drop those tokens and keep the original start/end of the sung ones.
      let i=0;
      while(i<words.length && n>=words[i].text.length) n-=words[i++].text.length;
      if(i)words.splice(0,i);
      if(n&&words.length)words[0].text=words[0].text.slice(n);
    }
    return row;
  }
  // Cached rows can have been imported by an earlier build. Only normalize
  // the decoded copy, leaving the original file and saved offsets untouched.
  window.cleanCachedCues=rows=>rows.map(stripVoice).filter(r=>r.text?.trim());

  // Empty LRC cues terminate the previous line. For simultaneous translations
  // give preference to a word-timed original, otherwise keep the first text.
  function finish(cues) {
    const rows = [];
    for (const row of cues.filter(r => finite(r.start)).sort((a,b) => a.start - b.start)) {
      row.start = Math.max(0, ms(row.start));
      stripVoice(row);
      row.text = row.text.trim();
      const prev = rows[rows.length - 1];
      if (prev && row.start === prev.start) {
        if(prev.text&&row.text&&!!prev.backing!==!!row.backing){
          // Simultaneous TTML paragraphs can be a lead/backing pair instead
          // of translations. Keep both voices in the same source interval.
          const lead=row.backing?prev:row,bg=row.backing?row:prev;
          const text=lead.text+' '+bg.text;
          const end=Math.max(lead.end||0,bg.end||0)||NaN;
          rows[rows.length-1]={start:lead.start,end,text,words:[]};
        }else if (!prev.text || (!prev.words.length && row.words.length)) rows[rows.length - 1] = row;
      } else rows.push(row);
    }
    rows.forEach((row, i) => {
      const w = row.words;
      const last = w[w.length - 1];
      // A start-only LRC can go straight from the verse to the next chorus.
      // Treat an unmarked gap longer than 12 s like the end of a verse.
      // Explicit ends, empty termination stamps and timed long notes win.
      const next = rows[i+1];
      const gap = next?.text && next.start - (last?.start ?? row.start) > 12;
      row.end = ms(finite(row.end) && row.end > row.start ? row.end :
        (next && !gap ? next.start : last ? last.start + 1 : row.start + 5));
      if (last && last.start >= row.end) row.end = ms(last.start + 1);
      if (!w.length) return;
      w[0].text = w[0].text.trimStart();
      last.text = last.text.trimEnd();
      for (let j = 0; j < w.length; j++) {
        const word = w[j];
        word.start = ms(Math.max(row.start, word.start));
        const limit = w[j+1]?.start ?? row.end;
        word.end = ms(finite(word.end) && word.end > word.start ? word.end : limit);
        if (word.end <= word.start) word.end = ms(word.start + .001);
      }
      row.text = w.map(word => word.text).join('');
    });
    return rows.filter(r => r.text && r.end > r.start);
  }

  function lrc(source) {
    // Positive offsets bring cues forward (e.g. +500 displays a half-second earlier).
    const offset = Number(source.match(/\[offset\s*:\s*([+-]?\d+)\s*\]/i)?.[1] || 0) / 1000;
    const stamp = s => clock(s.replace(/^(\d+:\d{1,2}):(\d{1,3})$/, '$1.$2')) - offset;
    const rows = [];
    let total = 0;
    for (const raw of source.split('\n')) {
      const line = raw.trim();
      const times = [];
      const leading = /\[(\d{1,5}:\d{1,2}(?:[.,:]\d{1,3})?)\]\s*/y;
      let match, at = 0;
      while ((match = leading.exec(line))) {
        times.push(stamp(match[1]));
        at = leading.lastIndex;
      }
      if (!times.length) continue;
      const body = line.slice(at);
      // Repeated leading timestamps duplicate the same refrain, including word offsets.
      total += times.length * (body.length + 1);
      if (total > 4_000_000 || rows.length + times.length > 30_000) return [];
      const tokens = body.split(/[<\[](\d{1,5}:\d{1,2}(?:[.,:]\d{1,3})?)[>\]]/g);
      for (const start of times) {
        const words = [];
        let end = NaN;
        if (tokens.length > 1) {
          let from = start;
          for (let j = 0; j < tokens.length; j += 2) {
            const text = tokens[j];
            const until = j+1 < tokens.length ? stamp(tokens[j+1]) + start - times[0] : NaN;
            if (text.trim()) {
              words.push({start: from, end: until, text});
            } else if (words.length) {
              words[words.length-1].text += text;
              if (!finite(until)) end = from;
            }
            from = until;
          }
        }
        rows.push({start, end, text: words.length ? words.map(w => w.text).join('') : body, words});
      }
    }
    return finish(rows);
  }

  function ttml(source) {
    // Only interpret plain TTML XML, never custom entities or DTDs.
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) return [];
    const xml = new DOMParser().parseFromString(source, 'application/xml');
    if (xml.getElementsByTagNameNS('*','parsererror').length) return [];
    const body = xml.getElementsByTagNameNS('*','body')[0];
    if (!body) return [];
    const rows = [];
    const attr = (node, name) => Array.from(node.attributes)
      .find(a => a.localName === name)?.value || '';
    const backing = node => /(?:^|\s)(?:x-)?(?:bg|background)(?:\s|$)/i.test(attr(node,'role'));
    const aux = node => /(?:^|\s)(?:x-)?(?:translation|roman|romanization|transliteration)(?:\s|$)/i.test(attr(node, 'role'))
      || /^(?:text|textContainer|delimiter)$/.test(attr(node, 'ruby'))
      || ['rt','rp','metadata'].includes(node.localName);
    function interval(node, fallback) {
      const start = clock(node.getAttribute('begin'));
      const stop = clock(node.getAttribute('end'));
      const dur = clock(node.getAttribute('dur'));
      return {start, end: finite(stop) ? stop : (finite(start) ? start : fallback) + dur};
    }
    for (const p of body.getElementsByTagNameNS('*', 'p')) {
      if (aux(p)) continue;
      const words = [];
      let prefix = '', curr = null;
      function append(s, segment) {
        if (!s) return;
        if (segment && s.trim()) {
          if (segment !== curr) {
            words.push({...segment, text: prefix + s});
            prefix = '';
            curr = segment;
            return;
          }
        }
        if (words.length) words[words.length-1].text += s;
        else prefix += s;
      }
      function walk(el, segment, level) {
        if (level > 64) return;
        // An explicit background-vocal span may omit its parentheses.
        // Preserve it as a phrase while still excluding translation metadata.
        const wrap=backing(el)&&!/^\s*[（(]/u.test(el.textContent);
        if(wrap)append('(',null);
        for (const child of el.childNodes) {
          if (child.nodeType === 3 || child.nodeType === 4) {
            const value = child.data;
            // Ignore indentation. A deliberate inline space between spans counts.
            if (!value.trim() && value.includes('\n')) continue;
            append(value.replace(/\s+/g, ' '), segment);
          } else if (child.nodeType === 1 && !aux(child)) {
            if (child.localName === 'br') { append(' ', null); continue; }
            const timing = interval(child);
            walk(child, finite(timing.start) ? timing : segment, level+1);
          }
        }
        if(wrap)append(')',null);
      }
      walk(p, null, 0);
      const span = interval(p, words[0]?.start);
      const start = finite(span.start) ? span.start : words[0]?.start;
      const end = finite(span.end) ? span.end : words[words.length-1]?.end;
      const text = words.length ? words.map(w => w.text).join('') : prefix;
      if (text.trim()) rows.push({start, end, text, words,...(backing(p)?{backing:true}:{})});
    }
    return finish(rows);
  }

  function subtitles(source) {
    const rows = [];
    for (const block of source.split(/\n[ \t]*\n+/)) {
      const parts = block.trim().split('\n');
      const at = parts.findIndex(s => s.includes('-->'));
      if (at < 0) continue;
      const timing = parts[at].match(/^\s*([\d:,.]+)\s*-->\s*([\d:,.]+)/);
      if (!timing) continue;
      const text = parts.slice(at + 1).join(' ').replace(/<[^>]+>/g,'')
        .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
      rows.push({start: clock(timing[1]), end: clock(timing[2]), text, words: []});
    }
    return finish(rows);
  }

  window.parseLyrics = function parseLyrics(input) {
    if (typeof input !== 'string' || input.length > 4_000_000) return [];
    const source = input.replace(/\r\n?/g, '\n').trim();
    if (!source) return [];
    if (source.startsWith('<')) return ttml(source);
    if (/^[ \t]*[\d:,.]+[ \t]*-->/m.test(source)) return subtitles(source);
    return lrc(source);
  };
})();
