'use strict';
// A snapshot of the controller, never a second transport. No artwork or full
// lyric documents are sent to the native utility panel.
let miniVisible=false, sentMini='';
const miniToken=q=>hash(JSON.stringify([q.i,q.title,q.artist,q.entryID,q.mediaToken,q.token]));
function publishMini(d,p,link,shares){
  if(!miniVisible)return;
  const connected=live?link&&!portError:serato?remoteActive()||stDecks.some(x=>x.synchronized):!!d.title;
  const timed=q=>live?connected&&hasPosition(q)&&!!q.at:!serato||q.synchronized;
  const decks=allTracks().filter(q=>q.title&&!q.needsTitle).map(q=>{
    const ready=timed(q)&&Number.isFinite(q.time);
    const bpm=q.bpm||q.base||0;
    return {i:q.i,token:miniToken(q),title:q.title.slice(0,260),artist:q.artist.slice(0,160),
      playing:ready&&q.playing,time:ready?fmt(q.time):'--:--',
      progress:ready&&q.duration>0?Math.round(clamp(q.time/q.duration,0,1)*210):-1,
      share:shares?.[q.i]??-1,bpm:bpm>0?Math.round(bpm):0};
  });
  const ok=!!(d.title&&timed(d));
  const show=ok&&prefs.showLyrics&&!blackout&&Number.isFinite(p.lyricTime);
  const rows=show?displayCues(d.rows):[];
  const cue=show?visibleLyricCue(rows,p.lyricTime):null;
  const clean=row=>(lyricForDisplay(row)?.text||'').replace(/[\s\u200b]+/g,' ').trim().slice(0,340);
  const lyric=cue?clean(rows[cue.index]):'';
  // Keep one small look-ahead window. A seek or a deck change replaces
  // the whole snapshot together, including the final empty tail.
  const from=!show?-1:cue?cue.index+1:nextCueIndex(rows,p.lyricTime);
  const following=from<0?[]:rows.slice(from,from+11).map(clean);
  const canFind=ok&&prefs.showLyrics&&!blackout&&!d.rows.length&&d.state!=='searching';
  const line=blackout?t('舞台已黑屏','Stage blacked out'):
    !connected?(live||serato?t('等待连接','Waiting for connection'):t('打开歌曲','Open a song')):
    !d.title?t('等待载入歌曲','Waiting for a track'):!ok?t('等待同步','Waiting for timing'):
    !prefs.showLyrics?t('歌词已关闭','Lyrics off'):lyric||
    (d.rows.length?t('间奏','Instrumental'):canFind?t('查找或导入歌词','Find or import lyrics'):$('#source').textContent);
  const state={meter:shares?.basis==='meters',zh:prefs.lang==='zh',source:live?'djay':serato?'Serato':t('本地','Local'),connected,
    active:d.i,token:miniToken(d),pinned:live?locked:serato?stLocked:-1,decks,
    canFind:!!canFind,following,line:String(line||'').slice(0,340),isLyric:!!lyric,offset:d.offset,
    canAdjust:ok&&!!d.rows.length,lyrics:!!prefs.showLyrics,fx:!!prefs.fx,blackout,
    hold:standbyDesk.manual,canBrand:true,brand:logoDesk.visible(),
    strobe:!!prefs.strobeEnabled,canStrobe:!!(prefs.fx&&prefs.intensity)};
  const serialized=JSON.stringify(state);
  if(serialized!==sentMini){sentMini=serialized;command('miniState',{state})}
}
function miniAction(a){
  if(!miniVisible||!a)return;
  const d=current(),idx=a.i;
  switch(a.name){
    case 'auto':case 'deck':{
      if(!live&&!serato)return;
      const item=allTracks().find(q=>q.i===idx);
      if(a.name==='deck'&&(!item?.title||item.needsTitle||miniToken(item)!==a.token))return;
      const menu=$('#decks');
      menu.value=String(a.name==='auto'||(live?locked:stLocked)===idx?-1:idx);
      menu.dispatchEvent(new Event('change',{bubbles:true}));break;
    }
    case 'delay':case 'reset':case 'advance':
      // Never apply a queued nudge to the next song or to a new lead deck.
      if(idx!==d.i||a.token!==miniToken(d)||!d.rows.length)return;
      offsetBy(a.name==='reset'?0:a.name==='delay'?-100:100);break;
    case 'find':
      if(idx===d.i&&d.title&&miniToken(d)===a.token&&!d.rows.length)command('miniFind');
      break;
    case 'lyrics':$('#showLyrics').click();break;
    case 'hold':standbyDesk.toggle();break;
    case 'brand':logoDesk.toggle();break;
    case 'fx':$('#fx').click();break;
    case 'strobe':$('#strobeEnabled').click();break;
    case 'restoreStage':if(blackout)blackoutToggle();break;
    default:return;
  }
  lastStats=-1000;
}
