'use strict';
// Only the control window owns the radio. The monitor, second window and Mini
// never create additional connections. Persistent settings cannot arm a strip.
const glowDesk=(()=>{
  const panel=$('#glow'), engine=new GlowEngine.Renderer(), grid=new GlowEngine.BeatGrid();
  const timing={time:lightTime,beat:lightBeat,position:beatPosition};
  const rate=$('#glowRate'), flash=$('#glowFlash'), mic=$('#glowMicGain');
  let micGain=51,micEdit=false,burst=false,rateActive=false;
  let soundBrightness=null;
  const brightness=()=>kind==='music'&&soundBrightness!==null?soundBrightness:settings.gain;
  const status={session:0,phase:'idle',active:'',choices:[]};
  const pixels=Array.from({length:GlowEngine.count},(_,i)=>{
    const point=document.createElement('i');point.dataset.index=String(i);$('#glowStrip').appendChild(point);return point;
  });
  const chips=['#ff3226','#ff943c','#ffe7c5','#00e7ad','#3082ff','#cc42ff'];
  const directions=$('#glowDirection');
  const send=(op,options={})=>command('glow',{op,session:status.session,...options});
  const defaults={direction:'theme',reverse:false,gain:45,rate:1,color:'#ff3226'};
  let settings={...defaults},kind='follow',last=-1e5,latest=null,signature='',sent='',hold=null;
  let idlePicture='',idleColors=null,holdRead=0;
  const undo=[],strip=$('#glowStrip');
  let stroke=null;
  const errors={
    '未找到灯带，请检查电源并断开其他控制端':'No strip found. Check power and disconnect other controllers.',
    '未取得蓝牙权限，请检查系统设置':'Allow Bluetooth in System Settings.',
    '蓝牙连接中断，请重试':'Connection interrupted. Try again.',
    '灯没有响应，请重试':'Strip did not respond. Try again.',
    '请确认 GLOW 已通电，并断开其他控制端':'Check power and disconnect other controllers.',
    '请先打开 Mac 蓝牙':'Turn on Bluetooth on your Mac.',
    '请在系统设置的「隐私与安全性 → 蓝牙」允许访问':'Allow Bluetooth in System Settings → Privacy & Security.',
    '这台 Mac 不支持低功耗蓝牙':'This Mac does not support Bluetooth LE.',
    '蓝牙正在重启，请稍后重试':'Bluetooth is restarting. Try again shortly.',
    '连接失败，请先退出手机端 App':'Connection failed. Disconnect other controllers.',
    '连接已中断，请重新连接':'Connection lost. Reconnect the strip.',
    '找不到灯光服务':'No compatible lighting service.',
    '控制接口不匹配':'Incompatible strip controls.',
    '无法接收灯的反馈':'Strip notifications unavailable.',
    '读取失败，请重试':'Unable to read SYNC NINJA GLOW. Try again.',
    '灯体未确认拾音模式，请重新连接':'Sound mode was not confirmed. Reconnect the light.',
    '灯体未确认拾音增益，请重试':'Mic gain was not confirmed. Try again.',
    '灯光指令发送失败':'The strip did not accept a command.'
  };
  function load(){
    const v=prefs.glow||{};
    settings=prefs.glow={
      ink:Array.isArray(v.ink)&&v.ink.length===GlowEngine.count&&v.ink.every(s=>/^#[0-9a-f]{6}$/i.test(s))?
        v.ink.slice():pixels.map((_,i)=>chips[Math.min(5,Math.floor(i*.3))]),
      direction:Array.from(directions.options).some(x=>x.value===v.direction)?v.direction:'theme',
      rate:[.5,1,2,4].includes(v.rate)?v.rate:1,
      gain:clamp(Math.round(Number(v.gain))||defaults.gain,1,100),reverse:v.reverse===true,
      color:/^#[0-9a-f]{6}$/i.test(v.color)?v.color:defaults.color
    };
    directions.value=settings.direction;$('#glowReverse').checked=settings.reverse;
    $('#glowColor').value=settings.color;$('#glowGain').value=settings.gain;
    rate.value=String(settings.rate);flash.checked=burst=false;
    micLabel();gainLabel();send('status');
  }
  function gainLabel(){
    const value=brightness();
    $('#glowGain').value=value;
    assign($('#glowValue'),value+'%');
    $('#glowGain').style.setProperty('--pct',((value-1)/99*100)+'%');
  }
  function micLabel(){
    mic.value=micGain;
    assign($('#glowMicValue'),status.phase==='ready'?micGain+'%':'—');
    mic.style.setProperty('--pct',((micGain-1)/99*100)+'%');
  }
  function updateClock(){
    // Mini can occlude the control window and suspend requestAnimationFrame.
    const fast=status.phase==='ready'&&status.active==='follow';
    if(fast!==rateActive){rateActive=fast;command('glowClock',{active:fast})}
  }
  function receive(message){
    if(!message||message.session<status.session)return;
    const newSession=status.session!==message.session;
    if(newSession||!message.active)sent='';
    if(newSession||message.phase!=='ready'){
      micEdit=false;burst=flash.checked=false;engine.clear();grid.clear();
      status.music=false;status.on=false;status.brightness=null;
      soundBrightness=null;micGain=51;micLabel();
    }
    if(message.phase==='ready'&&!message.waiting&&Number.isInteger(message.brightness)&&
       (!message.active||message.active!=='music'||soundBrightness===null)){
      soundBrightness=clamp(message.brightness,1,100);
      if(kind==='music')gainLabel();
    }
    if(Number.isInteger(message.micGain)&&!micEdit&&!message.waiting){
      micGain=clamp(message.micGain,1,100);
    }
    Object.assign(status,message);
    if(!micEdit)micLabel();
    updateClock();localize();
  }
  function localize(){
    const ready=status.phase==='ready',busy=['scanning','choose','connecting'].includes(status.phase);
    const active=ready&&status.active, same=active===kind;
    const phase=tr(({idle:'未连接|Disconnected',error:'未连接|Disconnected',scanning:'正在搜索…|Searching…',
      choose:'选择灯带|Select a strip',connecting:'连接中…|Connecting…',
      ready:status.waiting?'正在应用…|Applying…':!status.on?'已连接 · 灯灭|Connected · Off':
        active==='follow'?'联动中|Following':status.music?'拾音中|Sound active':active==='solid'?'单色已开启|Solid active':active==='paint'?'逐点已开启|Paint active':'已连接|Connected'})[status.phase]||'未连接|Disconnected');
    assign($('#glowStatus'),status.retrying&&!ready?t('自动重连中…','Reconnecting…'):phase);
    panel.dataset.phase=status.phase;
    $('#glowTab').classList.toggle('lit',!!active);
    assign($('#glowLink'),ready?t('断开','Disconnect'):busy||status.retrying?t('取消','Cancel'):status.recent?t('重连','Reconnect'):t('连接','Connect'));
    assign($('#glowDeviceName'),ready||busy||status.recent?'SYNC NINJA GLOW':t('蓝牙连接','Bluetooth'));
    $('#glowAnother').hidden=!status.recent||ready||busy||status.retrying;
    $('#glowAuto').checked=status.automatic!==false;
    $('#glowReconnect').hidden=busy&&!status.recent;
    membership();
    $('#glowHero').classList.toggle('paired',ready);
    const err=status.error;
    $('#glowError').hidden=!err;
    if(err)assign($('#glowError'),t(err,errors[err]||'Check the strip and try again.'));
    const list=$('#glowScan');
    list.hidden=!status.choices?.length;
    list.replaceChildren();
    for(const choice of status.choices||[]){
      const b=document.createElement('button'),a=document.createElement('span');
      a.textContent=t('连接','Connect')+' ›';
      b.textContent='SYNC NINJA GLOW'+(status.choices.length>1?' · '+choice.name.slice(-4):'');
      b.appendChild(a);
      b.onclick=()=>send('connect',{choice:choice.token});list.append(b);
    }
    $('#glowRun').hidden=!ready;
    $('#glowGo').disabled=!!(status.waiting||same&&['paint','solid'].includes(kind)&&status.on);
    assign($('#glowGo'),kind==='follow'?(same?t('暂停联动','Pause sync'):t('开始联动','Start sync')):
      kind==='paint'?(same?t('逐点已开启','Paint active'):t('应用分段','Apply zones')):
      kind==='solid'?(same?t('单色已开启','Solid active'):t('应用单色','Apply color')):
      (status.waiting?t('正在确认…','Checking…'):same?t('重新开启拾音','Restart sound'):t('开启拾音','Start sound mode')));
    $('#glowOff').disabled=!!(ready&&!status.on&&!active&&!status.waiting);
    for(const button of $$('#glowModes button')){
      const on=kind===button.dataset.mode;
      button.classList.toggle('active',on);button.setAttribute('aria-pressed',String(on));
    }
    $('#glowFollow').hidden=kind!=='follow';$('#glowSolid').hidden=!['paint','solid'].includes(kind);
    $('#glowTools').hidden=kind!=='paint';$('#glowUndo').disabled=!undo.length;
    strip.classList.toggle('brushing',kind==='paint');
    for(const [i,el] of pixels.entries()){
      if(kind==='paint'){
        el.setAttribute('role','button');el.tabIndex=0;
        label(el,t('第 '+(i+1)+' 段','Zone '+(i+1))+' · '+settings.ink[i]);
      }else{
        for(const name of ['role','tabindex','title','aria-label'])el.removeAttribute(name);
      }
    }
    $('#glowMic').hidden=$('#glowMicControl').hidden=kind!=='music';
    mic.disabled=!ready;
    flash.disabled=prefs.fx===false||prefs.intensity===0;
    if(flash.disabled)burst=flash.checked=false;
    for(const id of ['glowStrip','glowIndices','glowPattern'])$('#'+id).hidden=kind==='music';
    assign($('#glowMonitorTag'),kind==='music'?'MIC':t('20 段预览','20 ZONES'));
    for(const [i,b] of $$('#glowChips button').entries()){
      b.classList.toggle('active',settings.color===chips[i]);
      label(b,t('颜色 ','Color ')+chips[i]);
    }
    $('#glowSetup').hidden=ready||busy||!!status.recent;
    $('#glowTip').hidden=!ready;
    const hint=active?kind==='music'?t('拾音由灯带独立运行，断开后仍会继续。','Sound mode runs on the strip even after disconnection.'):
      t('断开连接会保留当前灯光。','The strip keeps its last state when disconnected.'):
      t('连接不会改变灯光。点「开始联动」跟随舞台，点「拾音」启用灯体麦克风。','Connecting keeps the current light. Start sync to follow the stage, or select Sound for the built-in mic.');
    assign($('#glowTip'),hint);
    last=-1e5;signature='';
    if(!panel.hidden)renderLast(false,true);
  }
  function standby(view){
    if(!view)return null;
    const s=view.scene,src=s.custom||s.cover||'';
    if(src!==idlePicture){
      idlePicture=src;idleColors=null;const token=++holdRead;
      if(src){
        const img=new Image();img.src=src;
        imagePalette(img,()=>token===holdRead).then(p=>{
          if(token===holdRead&&p)idleColors=artSet(p)?.colors;
        }).catch(()=>{});
      }
    }
    return {age:view.age,mode:s.mode,light:view.light,colors:idleColors};
  }
  function paint(result,p){
    const names=result.modes.map(m=>$('#back option[value="'+m+'"]')?.textContent||m);
    let title=Array.from(new Set(names)).join(' + ');
    let note=settings.direction==='theme'?tr(GlowEngine.specs[result.modes[0]]?.[0]||GlowEngine.specs.static[0]):directions.selectedOptions[0].textContent;
    if(names.length===2)note=t('双盘混音','Mix')+'  '+Math.round(100*(1-p.blend.mix))+' / '+Math.round(100*p.blend.mix);
    if(p.standby)title=t('待机 · ','Standby · ')+title;
    if(result.mode==='off')note=t('熄灯','Lights out');
    if(p.blackout)title=t('舞台黑屏','Blackout');
    if(kind==='solid'){title=t('单色常亮','Solid color');note=settings.color.toUpperCase()}
    if(kind==='paint'){
      title=t('逐点配色','Paint zones');
      note=t('选好颜色，点按或拖过上方的灯点。','Pick a color, then click or drag above.');
    }
    if(kind==='music')title=t('灯体拾音','Sound reactive');
    const bpm=kind==='follow'&&!p.standby&&p.bpm>0?Math.round(p.bpm):0;
    const badge=kind==='music'?'MIC':bpm?bpm+' BPM':t('20 段预览','20 ZONES');
    assign($('#glowMonitorTag'),badge);
    assign($('#glowLabel'),title);$('#glowLabel').title=title;
    assign($('#glowPattern'),note);
    if(kind==='music')return;
    const value=result.pixels.join('')+settings.gain;
    if(signature===value)return;
    signature=value;
    const dim=.36+.64*Math.sqrt(settings.gain*.01);
    $('#glowStrip').style.filter='brightness('+dim.toFixed(2)+')';
    for(let i=0;i<pixels.length;i++){
      const rgb=result.pixels[i],el=pixels[i];
      if(el.dataset.hex===rgb)continue;
      el.style.setProperty('--gl',rgb);
      el.style.setProperty('--shine',rgb==='#000000'?'0':'1');
      el.dataset.hex=rgb;
    }
  }
  function renderLast(start=false,previewOnly=false){
    if(!latest)return;
    const {p,d,source}=latest;
    let result;
    if(kind==='follow'){
      const custom=customPalette&&artSet(customPalette)?.colors;
      result=engine.render(p,d,{...settings,custom,source,burst}, p.standby?standby(standbyDesk.glow):null);
    }else if(kind==='solid')result={mode:'zones',modes:[],pixels:Array(GlowEngine.count).fill(settings.color)};
    else if(kind==='paint')result={mode:'zones',modes:[],pixels:settings.ink};
    else result={mode:'music',modes:[]};
    if(!panel.hidden)paint(result,p);
    if(previewOnly||stroke||micEdit||status.phase!=='ready'||!start&&status.active!==kind)return;
    const payload={kind,mode:result.mode,gain:brightness()};
    if(result.mode==='zones'){payload.pixels=result.pixels;if(result.edge)payload.edge=true}
    if(kind==='music')payload.micGain=micGain;
    const key=JSON.stringify(payload);
    if(start||sent!==key){sent=key;send(start?'start':'frame',payload)}
  }
  function frame(p,d,deck){
    const source={slot:deck.i,artId:!d.privacy&&deck.cover?deck.artId:0,custom:!!custom};
    latest={p,d,source};
    if(panel.hidden&&!status.active)return;
    if(kind!=='follow'){
      if(!signature&&kind!=='music')renderLast();
      return;
    }
    if(!d.fx||!d.intensity){
      if(burst)burst=flash.checked=false;
      flash.disabled=true;
    }else if(flash.disabled)flash.disabled=false;
    engine.pulse(p);
    const transition=hold!==p.standby||p.blackout!==latestBlack||p.design||p.info||!!p.blend!==paired;
    // Active motion uses the display tick. The BLE transport coalesces to its
    // own measured response rate. Only a parked preview can idle at 20 Hz.
    if(!transition&&!p.playing&&!p.scratch&&!p.blend&&p.stamp-last<50)return;
    last=p.stamp;hold=p.standby;latestBlack=p.blackout;paired=!!p.blend;
    if(!p.standby&&!p.blackout){
      const lead=grid.read(deck,p,p.stamp,timing);
      const info={...p,stripBeat:lead,base:deck.base};
      if(p.blend?.scenes){
        const channels=allTracks();
        info.blend={...p.blend,scenes:p.blend.scenes.map(s=>{
          const q=channels[s.slot];
          return {...s,base:q?.base,stripBeat:s.slot===deck.i?lead:
              q?grid.read(q,s,p.stamp,timing):null};
        })};
      }
      latest.p=info;
    }else grid.clear();
    renderLast();
  }
  let latestBlack=false,paired=false;
  $('#glowLink').onclick=()=>send(!status.retrying&&['idle','error'].includes(status.phase)?status.recent?'connect':'scan':'disconnect');
  $('#glowAnother').onclick=()=>send('scan');
  $('#glowAuto').onchange=e=>send('automatic',{enabled:e.target.checked});
  // GLOW bundles reuse the signed edition’s existing activation flow.
  // A Bluetooth name is never proof of purchase.
  const activation=$('#proActivation');
  function membership(){
    $('#glowRedeem').hidden=!window.branding||!activation;
    const paired=status.phase==='ready';
    assign($('#glow .glowOffer'),paired?(activation?.hidden?t('Pro 已激活','Pro is active'):t('购灯赠送 SYNC NINJA Pro','Pro included with GLOW')):
      t('硬件另购 · 随灯赠送 Pro 激活码','Sold separately · Pro code included'));
    assign($('#glowRedeem'),activation?.hidden?t('管理 Pro','Manage Pro'):t('兑换 Pro','Redeem Pro'));
  }
  if(activation){
    activation.prepend($('#glowGiftTemplate').content.cloneNode(true));
    new MutationObserver(membership).observe(activation,{attributeFilter:['hidden']});
  }
  $('#glowRedeem').onclick=()=>{
    if(!window.branding||!activation)return;
    window.branding.open();
    if(!activation.hidden){
      activation.dataset.glow='gift';
      $('#proCode')?.focus({preventScroll:true});
    }
  };
  $('#glowGo').onclick=()=>{
    if(status.active==='follow'&&kind==='follow'){
      burst=flash.checked=false;
      send('freeze');
    }
    else renderLast(true);
  };
  $('#glowOff').onclick=()=>{burst=flash.checked=false;send('powerOff')};
  for(const el of $$('#glowModes button'))el.onclick=()=>{
    if(el.dataset.mode===kind)return;
    kind=el.dataset.mode;engine.clear();grid.clear();
    burst=flash.checked=false;micEdit=false;
    if(kind==='music'&&status.active&&status.active!=='music')soundBrightness=settings.gain;
    gainLabel();localize();
    // Selecting Sound is an explicit action. Connecting alone is passive.
    if(status.active||kind==='music'&&status.phase==='ready')renderLast(true);
  };
  function commit(before){
    if(before.some((v,i)=>v!==settings.ink[i])){
      undo.push(before);if(undo.length>24)undo.shift();
      save();localize();renderLast();
    }
  }
  function brush(e){
    if(!stroke||e.pointerId!==stroke.id)return;
    const i=clamp(Math.floor((e.clientX-stroke.x)*20/stroke.width),0,19);
    const from=stroke.i??i;
    for(let j=Math.min(i,from);j<=Math.max(i,from);j++)settings.ink[j]=settings.color;
    stroke.i=i;renderLast();
  }
  strip.onpointerdown=e=>{
    if(kind!=='paint'||e.button!==0||stroke)return;
    const bounds=strip.getBoundingClientRect();
    stroke={id:e.pointerId,x:bounds.left,width:bounds.width,before:settings.ink.slice()};
    strip.setPointerCapture(e.pointerId);brush(e);
  };
  strip.onpointermove=brush;
  strip.onpointerup=strip.onlostpointercapture=strip.onpointercancel=e=>{
    if(!stroke||e.pointerId!==stroke.id)return;
    const before=stroke.before;stroke=null;
    if(e.type==='pointercancel'){settings.ink=before;renderLast();return}
    commit(before);
  };
  strip.onkeydown=e=>{
    if(kind!=='paint'||!['Enter',' '].includes(e.key)||e.target.dataset.index==null)return;
    e.preventDefault();e.stopPropagation();
    const before=settings.ink.slice();
    settings.ink[Number(e.target.dataset.index)]=settings.color;commit(before);
  };
  $('#glowFill').onclick=()=>{
    const before=settings.ink.slice();settings.ink.fill(settings.color);commit(before);
  };
  $('#glowUndo').onclick=()=>{
    if(!undo.length)return;
    settings.ink=undo.pop();save();localize();renderLast();
  };
  mic.oninput=e=>{micEdit=true;micGain=+e.target.value;micLabel()};
  mic.onchange=()=>{
    micEdit=false;
    if(kind==='music'&&status.phase==='ready')renderLast(status.active!=='music');
  };
  rate.onchange=()=>{settings.rate=Number(rate.value);renderLast();save()};
  flash.onchange=()=>{burst=flash.checked;engine.flash=null;engine.onset=null;renderLast()};
  $('#glowGain').oninput=e=>{
    if(kind==='music')soundBrightness=+e.target.value;
    else settings.gain=+e.target.value;
    gainLabel();if(kind!=='music')renderLast();
  };
  $('#glowGain').onchange=()=>{if(kind==='music')renderLast();save()};
  directions.onchange=()=>{settings.direction=directions.value;renderLast();save()};
  $('#glowReverse').onchange=e=>{settings.reverse=e.target.checked;renderLast();save()};
  $('#glowColor').oninput=e=>{settings.color=e.target.value;localize();renderLast()};
  $('#glowColor').onchange=save;
  for(const color of chips){
    const b=document.createElement('button');b.style.background=color;
    b.onclick=()=>{settings.color=$('#glowColor').value=color;localize();renderLast();save()};
    $('#glowChips').appendChild(b);
  }
  return {frame,localize,load,receive,get sync(){return rateActive}};
})();
