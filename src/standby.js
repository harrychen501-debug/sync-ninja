'use strict';
// The controller owns the latch and one stable set of visual inputs. A new stage
// window receives those inputs, even after the decks have changed underneath.
const standbyDesk=(()=>{
  const modes=[...generatedThemes,'vinyl','album','custom','black'];
  const menu=$('#stillMode');
  for(const item of $('#back').options)if(modes.includes(item.value))menu.append(item.cloneNode(true));
  let picture='',frozen,holding=false,dirty=true,showPrompt=false;
  let sentStill=null,startedAt=0;
  let lastMode='',lastPrivacy,manual=false;
  const range=(k,initial)=>{
    const input=$('#'+k),value=Number(prefs[k]);
    input.value=prefs[k]=Number.isFinite(value)?clamp(value,+input.min,+input.max):initial;
    const apply=()=>{
      prefs[k]=+input.value;
      assign($('#'+k+'Value'),input.value+'%');
      input.style.setProperty('--pct',(input.value-input.min)/(input.max-input.min)*100+'%');
    };
    apply();
    input.oninput=()=>{apply();changed(false,true)};
    input.onchange=save;
  };
  async function load(){
    picture=await request('cache',{key:'standby-image'})||'';
    if(!modes.includes(prefs.stillMode)||prefs.stillMode==='custom'&&!picture)prefs.stillMode='static';
    menu.value=prefs.stillMode;
    manual=prefs.manualHold=prefs.manualHold===true;
    range('stillSize',32);range('stillLight',72);
    await window.branding?.load();
    logoDesk.prepare();
  }
  function snapshot(d){
    const mode=prefs.stillMode,allow=!prefs.privacy&&!!d?.title;
    // Only themes explicitly based on a sleeve can include track artwork.
    const cover=allow&&['album','vinyl','ascii'].includes(mode)?d.cover:'';
    const custom=mode==='custom'?picture:'';
    const missing=(mode==='album'&&!cover)||(mode==='custom'&&!custom);
    return {mode:missing?'static':mode,cover:cover||'',custom:custom||'',missing};
  }
  function config(){
    const old=sentStill;
    const source={...(frozen||snapshot(current())),logo:logoDesk.stillLogo()};
    sentStill=source;
    const packet={startedAt,mode:source.mode,light:prefs.stillLight,size:prefs.stillSize,showLogo:logoDesk.standby};
    // The same bitmap can be several MB. Sliders send numbers only.
    for(const key of ['logo','cover','custom'])if(source[key]!==old?.[key])packet[key]=source[key];
    return packet;
  }
  const compact=matchMedia('(max-height:795px)');
  function expand(button,on){
    button.setAttribute('aria-expanded',String(on));
    document.getElementById(button.getAttribute('aria-controls')).hidden=!on;
  }
  function groups(){
    expand($('#playRow .snHead'),!compact.matches||!holding);
    expand($('#holdRow .snHead'),!compact.matches||holding);
  }
  compact.addEventListener('change',groups);
  for(const button of $$('#stage [aria-controls]')){
    button.onclick=()=>{
      const open=button.getAttribute('aria-expanded')!=='true';
      if(open&&compact.matches&&button.matches('.snHead')){
        for(const sibling of $$('#stage button.snHead'))if(sibling!==button)expand(sibling,false);
      }
      expand(button,open);
      if(open)document.getElementById(button.getAttribute('aria-controls')).scrollIntoView({block:'nearest'});
    };
  }
  function localize(){
    document.body.classList.toggle('onStandby',holding);
    $('#hold').setAttribute('aria-pressed',String(manual));
    assign($('#hold span'),manual?t('退出待机','End standby'):t('待机','Standby'));
    label($('#hold'),manual?t('退出待机 S','End standby S'):t('切换待机画面 S','Toggle standby S'));
    assign($('label[for=back]'),holding?t('播放主题','Playback theme'):t('主题','Theme'));
    $('#playRow .snTag').hidden=holding;
    $('#holdRow .snTag').hidden=!holding;
    $('#stillChoose').hidden=prefs.stillMode!=='custom';
    $('#stillLight').disabled=prefs.stillMode==='black';
    $('#holdHint').hidden=prefs.stillMode!=='album'||!(frozen?frozen.missing:prefs.privacy||!current().cover);
    logoDesk.localize();
    $('#holdRow .snHead').dataset.preview=menu.selectedOptions[0]?.textContent||'';
    $('#playRow .snHead').dataset.preview=$('#placeName').textContent;
  }
  function inspector(){
    groups();localize();dirty=true;
  }
  function note(){
    if(!holding)return '';
    const title=frozen?.missing?t('电波','Signal'):menu.selectedOptions[0]?.textContent;
    return (manual?t('待机中','Standby'):t('自动待机','Auto standby'))+(title?' · '+title:'');
  }
  function changed(refresh=false,adjusting=false){
    if(refresh)frozen=holding?snapshot(current()):null;
    dirty=true;lastStats=-1000;if(!adjusting)localize();
  }
  function toggle(){
    manual=prefs.manualHold=!manual;
    if(manual)resetStrobe();
    changed();save();
  }
  $('#hold').onclick=toggle;
  async function selectImage(){
    const result=await request('background',{standby:true});
    if(!result)return false;
    if(!await request('store',{key:'standby-image',value:result})){
      toast(t('待机图片未能保存','Unable to save standby image'));return false;
    }
    picture=result;return true;
  }
  $('#stillChoose').onclick=async()=>{if(await selectImage())changed(true)};
  menu.onchange=async()=>{
    const mode=menu.value;
    if(mode==='custom'&&!picture&&!await selectImage()){menu.value=prefs.stillMode;return}
    prefs.stillMode=mode;changed(true);save();
  };
  function begin(d,link){
    const off=!d.title||(live&&(!link||!!portError))||(serato&&!stOnline&&!remoteActive()&&!d.synchronized);
    const active=manual||off;
    const refresh=lastMode!==prefs.stillMode||lastPrivacy!==prefs.privacy;
    lastMode=prefs.stillMode;lastPrivacy=prefs.privacy;
    if(active!==holding){
      holding=active;if(holding)startedAt=Date.now();
      frozen=holding?snapshot(d):null;
      // A fresh visual clock goes straight to today's cue. Never replay the
      // previous mix or its strobe tail, even if the old title is identical.
      resetDeckBlend();refreshArt();inspector();
    }else if(refresh)changed(true);
    const prompt=!d.title&&!manual&&!blackout&&$('#stage').hidden;
    if(prompt!==showPrompt){showPrompt=prompt;dirty=true;lastStats=-1000}
    return holding;
  }
  function send(p){
    if(!holding)return false;
    if(dirty||p.blackout!==lastVisible){
      broadcast({standby:true,still:config(),blackout:p.blackout,prompt:showPrompt});
      dirty=false;
    }
    return true;
  }
  return {load,localize,inspector,toggle,begin,send,changed,note,get holding(){return holding},get manual(){return manual},
    get glow(){return holding&&frozen?{scene:frozen,age:Date.now()-startedAt,light:prefs.stillLight}:null},
    get prompt(){return showPrompt},resend(){dirty=true;sentStill=null;logoDesk.invalidate()},
    updatePreview(){if(!holding&&prefs.stillMode==='album')localize()}};
})();
