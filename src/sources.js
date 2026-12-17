// Online lyric lookup. All requests use the app's HTTPS allowlist and rate-limit handling.
(() => {
  'use strict';
  const amll = 'https://api.amll.dev/v1/lyrics/';
  const red = 'https://lrc.red/';
  const lib = 'https://lrclib.net/api/search?';
  const text = s => typeof s === 'string' ? s.trim() : '';
  const list = a => Array.isArray(a) ? a.filter(e => typeof e === 'string' && e.trim()) : [];
  const norm = s => text(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  // Bilingual stage names occur in ID3 tags as well as in artist fields.
  const namesakes = new Map([
    ['softlipa','蛋堡'],['softlipa蛋堡','蛋堡'],['蛋堡softlipa','蛋堡'],
    ['namewee','黃明志'],['黄明志','黃明志'],['jaychou','周杰倫'],['周杰伦','周杰倫'],
    ['easonchan','陳奕迅'],['陈奕迅','陳奕迅'],['jjlin','林俊傑'],['林俊杰','林俊傑'],
    ['gem','鄧紫棋'],['邓紫棋','鄧紫棋'],['gem鄧紫棋','鄧紫棋'],['gem邓紫棋','鄧紫棋']
  ]);
  const sameArtist = (a,b) => {
    if (!a || !b) return false;
    if (a===b) return true;
    const tokens = s=>s.split(/[()（）]/).map(norm).filter(x=>x.length>1);
    const equivalents = s=>tokens(s).map(n=>namesakes.get(n)||n);
    return equivalents(a).some(k=>equivalents(b).includes(k));
  };
  const single = s => text(s).split(/\s+(?:feat\.?|ft\.?|x|&|and|with|\/)\s+|[,，、;；]/i)[0].trim();
  const title = s => text(s).replace(/\.(?:mp3|m4a|mp4|aiff?|flac|wav|ogg|aac)$/i,'')
    .replace(/(?:\s*[（(\[]\s*|\s+)(?:feat|ft)\.?\s+([^()（）\[\]]+)[)）\]]?$/i,
      (full,guest) => /\b(?:mix|remix|edit|live|extended)\b/i.test(guest) ? full : '').trim();
  const seconds = n => Number.isFinite(+n) && +n > 0 ? +n : 0;
  const words = rows => rows.reduce((n,r) => n + (r.words.length > 1 ? 1 : 0),0);
  const parse = s => { try { return window.parseLyrics(s); } catch { return []; } };
  const encode = encodeURIComponent;
  const byRank = (a,b) => b.rank - a.rank;
  const pending = new Map();
  function request(url) {
    if (!pending.has(url)) {
      const promise = Promise.resolve().then(() => window.fetchText(url))
        .catch(() => false).finally(() => pending.delete(url));
      pending.set(url, promise);
    }
    return pending.get(url);
  }

  // Some catalogs label performances only on the album. Don't load a live,
  // remixed or alternate arrangement over the original solely on a title match.
  function version(s) {
    return [
      /\b(?:remix(?:es)?|rmx|mashup|bootleg|rework)\b|混音/i,
      /\blive\b|演唱[会會]|[现現][场場]/i,
      /\b(?:acoustic|unplugged)\b|不插[电電]/i,
      /\b(?:instrumental|karaoke)\b|伴奏|纯音乐/i,
      /\b(?:extended|edit|sped up|slowed|nightcore)\b|加速版|慢速版/i
    ].map(re => Number(re.test(s))).join('');
  }

  function qualify(q, item, manual) {
    const names = item.names.map(t => norm(title(t)));
    const idx = names.indexOf(norm(q.title));
    const sameName = idx !== -1;
    const artists = item.artists.map(norm);
    const exactArtist = !!q.artist && (artists.includes(norm(q.artist)) ||
      norm(item.artists.join(' ')) === norm(q.artist));
    const artistOK = exactArtist || !!q.artist && sameArtist(single(item.artists[0]),single(q.artist));
    const albumOK = !!q.album && item.albums.some(a => norm(a) === norm(q.album));
    const known = q.duration && item.duration;
    const gap = known ? Math.abs(item.duration - q.duration) : 0;
    // Stage names may differ across writing systems. Require a separate
    // artist credit, the release name and a close track length in that case.
    const credits = s => text(s).split(/[,，、;；]| +(?:&|feat[.]?|with|x|and|\/) +/i).map(norm).filter(Boolean);
    const guest = credits(q.artist).some(n => item.artists.flatMap(credits).includes(n));
    const aliasOK = guest && albumOK && known && gap < 1.25;
    const display = item.names[Math.max(0,idx)];
    const sameVersion = version(q.title + ' ' + q.album) === version(display + ' ' + (item.albums[0] || ''));
    if (!display || (!manual && (!sameName || !sameVersion || gap > 3 ||
      !(artistOK || aliasOK || (!q.artist && albumOK && known))))) return null;
    const rank = Number(sameName)*100 + Number(sameVersion)*36 + Number(artistOK)*50 +
      Number(exactArtist)*4 + Number(albumOK)*5 + (known ? 10 - Math.min(gap,40) : 0);
    return {...item, title:display, artist:item.artists.join(' / '), rank, albumOK};
  }

  // LRCLIB Lyricsfile uses integer milliseconds. Read only the documented plain
  // fields with JSON types and reject YAML object aliases, tags and oversized lists.
  function yamlRows(raw) {
    if (typeof raw !== 'string' || !raw || raw.length > 1_500_000 ||
        /(?:^|[\s\[{,])(?:[&*][\w-]+|!\S*)\s/m.test(raw)) return [];
    try {
      const doc = window.jsyaml.load(raw, {schema:window.jsyaml.JSON_SCHEMA});
      if (!Array.isArray(doc?.lines) || doc.lines.length > 5000) return [];
      const source = doc.lines.filter(line => text(line?.text) && Number.isFinite(line.start_ms) && line.start_ms >= 0)
        .sort((a,b) => a.start_ms - b.start_ms);
      return source.map((line,i) => {
        const start = line.start_ms / 1000;
        const end = line.end_ms > line.start_ms ? line.end_ms / 1000 :
          (source[i+1]?.start_ms / 1000 || start + 5);
        let words = [];
        if (Array.isArray(line.words) && line.words.length > 1 && line.words.length < 1024) {
          words = line.words.map((w,j) => ({
            text:typeof w?.text === 'string' ? w.text : '',
            start:w?.start_ms / 1000,
            end:(w?.end_ms ?? line.words[j+1]?.start_ms ?? end*1000)/1000
          }));
          // A single CJK word often contains a whole line. Leave that line
          // untimed at word level. Never infer per-syllable times from text alone.
          if (!words.every((w,k) => w.text && w.start >= start && w.end > w.start && w.end <= end+.05 &&
                     (!k || w.start >= words[k-1].start)) ||
              words.map(w=>w.text).join('').trim() !== line.text.trim()) words = [];
        }
        return {start,end,text:words.length ? words.map(w=>w.text).join('') : line.text.trim(),words};
      }).filter(r => Number.isFinite(r.end) && r.end > r.start);
    } catch { return []; }
  }

  function result(item, rows, credit = '', duration = item.duration) {
    if (!rows.length) return null;
    const count = words(rows);
    const priority = {AMLL:3, 'LRC.RED':2, LRCLIB:1}[item.source];
    return {
      rank:item.rank + (count ? 50 + 10*count/rows.length : 0) + priority*13,
      data:{title:item.title,artist:item.artist,source:item.source,duration,rows,credit}
    };
  }

  // TTML body duration is occasionally only the last vocal's end. Use the
  // release's ISRC duration when available, otherwise allow a short outro.
  function bodyDuration(xml) {
    const s = xml.match(/<(?:\w+:)?body\b[^>]*\bdur\s*=\s*["']([\d.:]+)s?["']/i)?.[1];
    return s ? seconds(s.split(':').reduce((n,x) => n*60 + Number(x),0)) : 0;
  }

  window.lookup = async function lookup(track, manual = false) {
    const q = {title:title(track?.title),artist:text(track?.artist),album:text(track?.album),
               duration:seconds(track?.duration)};
    if (!norm(q.title) || (!manual && !q.artist && !(q.album && q.duration))) return [];
    const musician = single(q.artist);
    let ok = 0;
    async function search(url, extract) {
      try {
        const raw = await request(url);
        if (!raw) return [];
        const hits = extract(JSON.parse(raw));
        if (!Array.isArray(hits)) return [];
        ++ok;
        return hits.slice(0,30).filter(r => r && typeof r === 'object');
      } catch { return []; }
    }

    const ranked = items => items.map(c=>qualify(q,c,manual)).filter(Boolean).sort(byRank);
    const amllList = search(amll + 'search?musicName=' + encode(q.title) +
      (musician ? '&artistName='+encode(musician) : '') + '&pageSize=8', data => data.data?.items);
    const redList = search(red + 'search.json?q=' + encode([q.title,musician].filter(Boolean).join(' ')), data=>data.hits);
    const redItems = redList.then(hits => hits.filter(h => /^[A-Za-z0-9]{12}$/.test(text(h.isrc)))
      .map(h => ({source:'LRC.RED',names:list([h.title]),artists:list([h.artist]),albums:list([h.album]),
                  duration:seconds(h.duration),isrc:text(h.isrc).toUpperCase()})));

    async function fromAMLL() {
      const candidates = ranked((await amllList).filter(h => Number.isSafeInteger(h.id) && h.id > 0)
        .map(h => ({source:'AMLL', names:list(h.musicNames),artists:list(h.artistNames),
          albums:list(h.albumNames),duration:0,hit:h})));
      return Promise.all(candidates.slice(0,manual ? 3 : 1).map(async c => {
        try {
          const data = JSON.parse(await request(amll + 'get?id=' + c.hit.id))?.data;
          const xml = data?.lyrics;
          if (!xml || (data.id && data.id !== c.hit.id)) return null;
          const rows = parse(xml);
          if (!rows.length) return null;
          const ids = list(data.isrcs || c.hit.isrcs).map(s=>s.toUpperCase());
          const release = ids.length ? (await redItems).find(r=>ids.includes(r.isrc)) : null;
          const declared = bodyDuration(xml);
          const duration = release?.duration || declared;
          const last = rows[rows.length-1].end;
          if (!manual && q.duration) {
            if (last > q.duration+3 || (release?.duration && Math.abs(q.duration-duration)>3)) return null;
            if (!release?.duration && (declared > q.duration+3 ||
                q.duration - Math.max(declared,last) > (c.albumOK ? 42 : 24))) return null;
          }
          const credit = list(data.authorUsernames || c.hit.authorUsernames).join(', ');
          return result(c, rows, credit, duration);
        } catch { return null; }
      }));
    }

    async function fromRed() {
      const candidates = ranked(await redItems).slice(0,manual ? 3 : 1);
      return Promise.all(candidates.map(async c => {
        const rows = parse(await request(red + 's/' + c.isrc + '.ttml'));
        return result(c,rows);
      }));
    }

    async function fromLib(broad = false) {
      const hits = await search(lib + 'track_name=' + encode(q.title) +
        (musician && !broad ? '&artist_name=' + encode(musician) : ''), data => data);
      const candidates = ranked(hits.filter(h => !h.instrumental && (h.syncedLyrics || h.hasWordSync))
        .map(h => ({source:'LRCLIB',names:list([h.trackName || h.name]),artists:list([h.artistName]),
          albums:list([h.albumName]),duration:seconds(h.duration),hit:h})));
      const existing = new Set();
      const out = [];
      for (const c of candidates) {
        const h = c.hit;
        const key = h.hasWordSync ? h.lyricsfile : h.syncedLyrics;
        if (key && existing.has(key)) continue;
        existing.add(key);
        let rows = h.hasWordSync ? yamlRows(h.lyricsfile) : [];
        if (!rows.length || !words(rows)) {
          const lrc = parse(h.syncedLyrics);
          if (lrc.length) rows = lrc;
        }
        if (!rows.length) continue;
        const last = rows[rows.length-1];
        if (!manual && q.duration && last.start > q.duration+1) continue;
        out.push(result(c,rows));
        if (out.length >= 8) break;
      }
      if (!out.length && !broad && musician && (manual || q.duration || q.album)) return fromLib(true);
      return out;
    }

    // Start TTML searches together. Avoid the larger LRCLIB request when
    // a good word-timed match has already been found.
    const a = fromAMLL();
    const b = fromRed();
    const all = [];
    if (manual) {
      const lists = await Promise.all([a,b,fromLib()]);
      all.push(...lists.flat());
    } else {
      for (const candidates of [a,b]) {
        all.push(...await candidates);
        const best = all.find(r => r && words(r.data.rows)>0);
        if (best) return [best.data];
      }
      all.push(...await fromLib());
    }
    if (!ok) throw new Error('Lyrics service offline');
    const unique = new Set();
    return all.filter(Boolean).sort(byRank).filter(r => {
      const {source,title,artist,duration,rows} = r.data;
      const key = [source,title,artist,Math.round(duration),rows[0].start,words(rows)].join('|');
      if (unique.has(key)) return false;
      unique.add(key);
      return true;
    }).slice(0,manual ? 9 : 1).map(r=>r.data);
  };
})();
