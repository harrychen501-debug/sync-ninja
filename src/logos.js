'use strict';
// One selection for both outputs. Only the placement, size and visibility
// depend on which picture is on screen. Never persist image data in prefs.
const logoDesk=(()=>{
  const stock={key:'default',name:'SYNC NINJA',src:'logo.svg'};
  const assets=()=>window.branding?.assets()||[];
  const selected=()=>assets().find(x=>x.key===settings.pick)||stock;
  const ranges=[['markSize','size',14],['markAlpha','alpha',95],['markMargin','margin',5]];
  let settings,shownKey=null,dirty=true,lastTrack=null,lastTime=null,elapsed=0,index=0;
  function layout(key=selected().key){
    if(!settings.layout[key]){
      settings.layout[key]={place:2,size:14,alpha:95,margin:5,shadow:true,motion:'still'};
    }
    return settings.layout[key];
  }
  function prepare(){
    const saved=prefs.branding||{};
    const pick=saved.pick==='default'?stock.key:saved.still||saved.pick||stock.key;
    settings=prefs.branding={live:saved.live===true,standby:saved.standby!==false,pick,
      cycle:['song','15','30','60'].includes(saved.cycle)?saved.cycle:'off',layout:{}};
    for(const item of [stock,...assets()]){
      const old=saved.layout?.[item.key]||{},data=layout(item.key);
      if(Number.isInteger(old.place))data.place=clamp(old.place,0,8);
      for(const [id,k,fallback] of ranges){
        const input=$('#'+id);
        data[k]=Number.isFinite(old[k])?clamp(Math.round(old[k]),+input.min,+input.max):fallback;
      }
      if(['pulse','breathe','scratch'].includes(old.motion))data.motion=old.motion;
      data.shadow=old.shadow!==false;
    }
    if(selected()===stock)settings.pick=stock.key;
    rewind();
  }
  const currentKey=()=>standbyDesk.holding?'standby':'live';
  const visible=()=>!!settings?.[currentKey()];
  function rewind(){lastTrack=lastTime=null;index=elapsed=0;dirty=true}
  function commit(){dirty=true;standbyDesk.changed();save()}
  function toggle(){
    if(!settings)return;
    settings[currentKey()]=!visible();rewind();commit();
  }
  function select(key){settings.pick=key;rewind();commit()}
  function remove(key){
    delete settings.layout[key];
    if(key===settings.pick)settings.pick=stock.key;
    if(assets().length<2)settings.cycle='off';
    rewind();commit();
  }
  function rangeValue(el){
    el.style.setProperty('--pct',(el.value-el.min)/(el.max-el.min)*100+'%');
    assign($('#'+el.id+'Value'),el.value+'%');
  }
  function localize(){
    if(!settings)return;
    const all=[stock,...assets()],logo=selected(),menu=$('#badgePick');
    const signature=JSON.stringify(all.map(x=>[x.key,x.name]));
    if(menu.dataset.items!==signature){
      menu.replaceChildren(...all.map(x=>new Option(x.name,x.key)));
      menu.dataset.items=signature;
    }
    menu.value=logo.key;menu.disabled=all.length===1;
    const img=$('#badgeThumb');
    if(img.getAttribute('src')!==logo.src)img.src=logo.src;
    assign($('#badgeName'),logo===stock?t('默认','Default'):logo.name);
    $('#brandLive').checked=visible();
    label($('#switchLogo'),standbyDesk.holding?t('待机时显示 Logo','Show logo on standby'):t('播放时显示 Logo','Show logo during playback'));
    $('#markCycle').value=settings.cycle;
    $('#cycleRow').hidden=logo===stock||all.length<3;
    const data=layout();
    $('#markMotion').value=data.motion;$('#markShadow').checked=data.shadow;
    for(const button of $$('#placement button')){
      const i=+button.dataset.place;
      const name=t(['左上角','正上方','右上角','左侧','居中','右侧','左下角','正下方','右下角'][i],
        ['Top left','Top center','Top right','Center left','Center','Center right','Bottom left','Bottom center','Bottom right'][i]);
      label(button,name);button.setAttribute('aria-pressed',String(i===data.place));
      if(i===data.place)assign($('#placeName'),name);
    }
    for(const [id,k] of ranges){const el=$('#'+id);el.value=data[k];rangeValue(el)}
    window.branding?.localize();
  }
  for(let i=0;i<9;i++){
    const b=document.createElement('button');
    b.dataset.place=i;
    b.onclick=()=>{layout().place=i;commit()};
    $('#placement').append(b);
  }
  for(const [id,k] of ranges){
    const el=$('#'+id);
    el.oninput=()=>{layout()[k]=+el.value;rangeValue(el);dirty=true};
    el.onchange=save;
  }
  $('#brandLive').onchange=toggle;
  $('#markShadow').onchange=e=>{layout().shadow=e.target.checked;commit()};
  $('#markMotion').onchange=e=>{layout().motion=e.target.value;commit()};
  $('#badgePick').onchange=e=>select(e.target.value);
  $('#markCycle').onchange=e=>{settings.cycle=e.target.value;rewind();commit()};
  function frame(p){
    if(!settings?.live){
      if(dirty||shownKey){p.brand={key:''};shownKey='';dirty=false}
      return;
    }
    const logos=assets(),{pick,cycle}=settings;
    let item=selected();
    if(item!==stock&&logos.length>1&&cycle!=='off'){
      if(!p.blackout&&p.playing){
        if(cycle==='song'&&lastTrack!==null&&lastTrack!==p.track)index++;
        if(+cycle>0&&lastTime!==null){
          elapsed+=clamp(p.stamp-lastTime,0,200);
          if(elapsed>=+cycle*1000){elapsed%=+cycle*1000;index++}
        }
        lastTime=p.stamp;lastTrack=p.track;
      }else lastTime=null;
      item=logos[(logos.findIndex(x=>x.key===pick)+index)%logos.length];
    }
    if(shownKey===item.key&&!dirty)return;
    p.brand={key:item.key,...layout(item.key)};
    if(shownKey!==item.key)p.brand.src=item.src;
    shownKey=item.key;dirty=false;
  }
  return {prepare,localize,visible,toggle,select,remove,frame,
    get pick(){return settings?.pick},get standby(){return settings?.standby!==false},
    stillLogo(){return selected()===stock?'':selected().src},
    reload(){prepare();commit()},clear(){settings.layout={};settings.cycle='off';select(stock.key)},
    invalidate(){shownKey=null;dirty=true;lastTime=null}};
})();
