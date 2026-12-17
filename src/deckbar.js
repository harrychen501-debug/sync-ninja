// A deck card only changes the lyrics/source selector. Transport belongs to
// the connected DJ application. Keep the same button alive during each song.
(() => {
  'use strict';
  const bar=document.getElementById('deckbar');
  const selector=document.getElementById('decks');
  const cards=new Map();
  const text=(el,v)=>{if(el.textContent!==v)el.textContent=v};
  const display=(el,visible)=>{if(el.hidden===visible)el.hidden=!visible};
  const attr=(el,key,value)=>{if(el.getAttribute(key)!==value)el.setAttribute(key,value)};
  const timestamp=seconds=>{
    const s=Math.max(0,Math.floor(seconds));
    return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
  };

  function create(i) {
    const button=document.createElement('button');
    button.type='button';
    button.dataset.deck=i;
    button.innerHTML=`<span class="db-body">
      <span class="db-art"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l11-3v12M9 10l11-3"/><ellipse cx="6" cy="18" rx="3" ry="2.6"/><ellipse cx="17" cy="15" rx="3" ry="2.6"/></svg></span>
      <b class="db-id"></b>
      <span class="db-song">
        <b class="db-title" dir="auto"></b>
        <span class="db-focus"></span>
        <span class="db-lock" hidden><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.8"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg></span>
      </span>
      <span class="db-byline"><span class="db-artist" dir="auto"></span><span class="db-share" hidden></span></span>
      <span class="db-stats">
        <span class="db-play" aria-hidden="true"></span>
        <span class="db-bpm"></span>
        <span class="db-rail" aria-hidden="true"><i></i></span>
        <span class="db-clock"><span class="db-now"></span><span class="db-end"></span></span>
        <span class="db-sync" hidden></span>
      </span>
    </span>`;
    const part=name=>button.querySelector('.db-'+name);
    const card={button,cover:null};
    for(const name of ['art','id','title','focus','lock','artist','share','play','bpm','rail','now','end','sync'])card[name]=part(name);
    card.progress=card.rail.firstElementChild;
    text(card.id,deckName(i));
    button.addEventListener('click',()=>{
      selector.value=selector.value===String(i)?'-1':String(i);
      selector.dispatchEvent(new Event('change',{bubbles:true}));
    });
    cards.set(i,card);
    return card;
  }
  function update(c,d,selected,shares) {
    const current=selected?.i===d.i, followed=current&&prefs.showLyrics!==false&&!d.suspended&&(!d.serato||d.synchronized);
    const pinned=selector.value===String(d.i);
    const synced=!d.suspended&&(!d.serato||!!d.synchronized);
    const timed=synced&&Number.isFinite(d.time);
    const length=timed&&Number.isFinite(d.duration)&&d.duration>0;
    const bpm=d.bpm>0?d.bpm:d.base;
    const speed=Number.isFinite(bpm)&&bpm>0?Math.round(bpm)+' BPM':'';
    const state=d.suspended?t('等待信号','Waiting for signal'):synced?(d.playing?t('播放中','Playing'):t('已暂停','Paused')):t('计时未同步','Timing not synced');
    const action=pinned?t('点击恢复自动跟随','Click to follow automatically'):
      t('点击锁定此盘','Click to lock to this deck');
    const btn=c.button;
    if(c.cover!==(d.cover||'')) {
      c.cover=d.cover||'';
      c.art.style.backgroundImage=d.cover?'url("'+d.cover+'")':'none';
      c.art.classList.toggle('db-empty',!d.cover);
    }
    btn.classList.toggle('db-followed',followed);
    attr(btn,'aria-current',String(current));
    attr(btn,'aria-pressed',String(pinned));
    text(c.title,d.title);
    text(c.artist,d.artist||'');
    const share=shares?.[d.i];
    const balance=Number.isFinite(share)?t('占比 ','Share ')+share+'%':'';
    const detail=balance?(shares.basis==='meters'?t('电平占比 ','Level '):t('推子占比 ','Fader '))+share+'%':'';
    display(c.share,!!balance);
    text(c.share,balance);
    text(c.focus,t('歌词','Lyrics'));
    display(c.focus,followed);
    display(c.lock,pinned);
    display(c.play,synced);
    c.play.classList.toggle('db-playing',synced&&!!d.playing);
    text(c.bpm,speed);
    display(c.bpm,!!speed);
    text(c.sync,synced?'':state);
    display(c.sync,!synced);
    text(c.now,timed?timestamp(d.time):'');
    text(c.end,length?' / '+timestamp(Math.round(d.duration)):'');
    display(c.now.parentElement,timed);
    display(c.rail,length);
    if(length){
      const scale='scaleX('+Math.min(1,Math.max(0,d.time/d.duration)).toFixed(4)+')';
      if(c.scale!==scale)c.progress.style.transform=c.scale=scale;
    }
    const label=['Deck '+deckName(d.i),d.title,d.artist,speed,state,detail,
      followed?t('歌词跟随','Lyric source'):'',pinned?t('已锁定','Locked'):''].filter(Boolean).join(' · ');
    attr(btn,'title',label+' — '+action);
    attr(btn,'aria-label',label+' · '+action);
  }

  window.renderDeckbar=(tracks,selected,shares=null)=>{
    const visible=tracks.filter(d=>d.i>=0&&d.i<4&&!d.needsTitle&&d.title?.trim()).sort((a,b)=>a.i-b.i);
    for(const [id,card] of cards){
      if(!visible.some(d=>d.i===id)){card.button.remove();cards.delete(id)}
    }
    display(bar,visible.length>0);
    if(!visible.length)return;
    attr(bar,'role','group');
    attr(bar,'aria-label',t('已载入的唱盘','Loaded decks'));
    visible.forEach((d,index)=>{
      const card=cards.get(d.i)||create(d.i);
      if(bar.children[index]!==card.button)bar.insertBefore(card.button,bar.children[index]||null);
      update(card,d,selected,shares);
    });
  };
})();
