'use strict';
let guidePage='';
function openGuide(){
  showDrawer('guide');
  $('#drawer').setAttribute('aria-labelledby','guideTitle');
  guideSelect('');
}
function endGuide(){
  $('#drawer').removeAttribute('aria-labelledby');
  $('#drawer').classList.remove('guiding');
  guidePage='';
  command('guideFinished');
}
function guideSelect(page){
  guidePage=page;
  if(page==='serato')$('#useSerato').click();
  if(page==='djay'&&!live)mode(true);
  $('#guidePick').hidden=!!page;
  $('#guideSteps').hidden=!page;
  $('#guideFinish').hidden=!page;
  updateGuide();
  $('#drawer').scrollTop=0;
  $('#guideTitle').tabIndex=-1;
  $('#guideTitle').focus({preventScroll:true});
}
function updateGuide(){
  const dj=guidePage==='djay';
  assign($('#guideLang'),t('English','中文'));
  assign($('#guideBack'),guidePage?t('返回','Back'):t('稍后设置','Set up later'));
  assign($('#guideTitle'),!guidePage?t('你用哪款 DJ 软件？','Which DJ app do you use?'):
    dj?t('连接 djay Pro','Connect djay Pro'):t('连接 Serato DJ Pro','Connect Serato DJ Pro'));
  if(!guidePage)return;
  const online=dj?connected()&&!portError:remoteActive();
  const loaded=dj?decks.filter(d=>d.title&&hasPosition(d)&&d.at>0):stDecks.filter(d=>d.title&&d.synchronized);
  const ready=online&&loaded.length>0;
  assign($('#guideOne'),dj?t('在这台 Mac 上打开 djay Pro，进入「设置 → 高级 → OSC」。','On this Mac, open djay Pro and go to Settings → Advanced → OSC.'):
     t('在这台 Mac 上打开 Serato DJ Pro。点右上角齿轮，进入「扩展包 → External Control」。','Open Serato DJ Pro on this Mac. Click the gear, then Expansion Packs → External Control.'));
  assign($('#guideTwo'),dj?t('打开 OSC 发送，填写目标地址和 UDP 端口。','Enable OSC output and enter the destination IP and UDP port.'):
     t('在「可用设备」里选中下方编号，点一次「激活」。已经连接时可以跳过。','Under Available Devices, select this ID and click Activate once. Skip this if already connected.'));
  assign($('#guideCode'),dj?'127.0.0.1    UDP 10000':stDevice||t('正在获取设备编号…','Getting your device ID…'));
  $('#guideCopy').hidden=!dj;
  assign($('#guideThree'),dj?t('播放一首歌。若已经在播放，等下方显示曲名。','Play a track. If one is already playing, wait for the title below.'):
    t('载入歌曲后核对下方曲名。混音时点唱盘可锁定歌词，再点一次恢复自动。','Load a song and check the title below. Click a deck to lock its lyrics during a mix, then again for Auto.'));
  const label=ready?t('已同步','Synced')+' · '+loaded.map(d=>deckName(d.i)+'  '+d.title).join('  /  '):
    online?t('已连接，等待曲目','Connected · Waiting for a track'):
    dj?portError?t('端口 10000 被占用','Port 10000 is busy'):t('等待 OSC 信号','Waiting for OSC'):
    stRemote==='available'?t('已发现设备，等待激活','Device found · Awaiting activation'):
    stRemote==='failed'?t('无法启动 Remote','Remote unavailable'):t('等待 Serato 连接','Waiting for Serato');
  assign($('#guideStatus'),label);
  $('#guideStatus').title=label;
  $('#guideReadout').classList.toggle('ready',!!online);
  assign($('#guideHint'),ready?t('返回控制台，点「显示舞台」打开独立歌词窗口。','In the console, click Show Stage to open the lyrics window.'):
    online?t('看到曲名后即可打开独立舞台。','Once the track appears, open the stage from the console.'):
    dj?portError?t('请退出占用端口的应用，连接将自动重试。','Close the other receiver. SYNC NINJA will retry.'):
      t('检查发送地址、端口，以及 OSC 是否已开启。','Check the destination and make sure OSC is on.'):
      stRemote==='failed'?t('请返回并重新选择 Serato DJ Pro。','Go back and select Serato DJ Pro again.'):
      t('发现设备可能需要十几秒。Remote 连接无需录屏。','Allow a few seconds for discovery. Remote needs no screen capture.'));
  assign($('#guideFinish'),ready?t('进入控制台','Go to console'):t('在控制台继续','Continue to console'));
}
$('#openGuide').onclick=openGuide;
$('#guideDjay').onclick=()=>guideSelect('djay');
$('#guideSerato').onclick=()=>guideSelect('serato');
$('#guideLocal').onclick=()=>chooseSong();
$('#guideBack').onclick=()=>guidePage?guideSelect(''):closeDrawer();
$('#guideFinish').onclick=()=>closeDrawer();
$('#guideLang').onclick=()=>{prefs.lang=t('en','zh');localized();save();updateGuide()};
$('#guideCopy').onclick=()=>$('#copy').click();
