try{
  started=false;
  const pause=ms=>new Promise(done=>setTimeout(done,ms));
  const ok=(value,why)=>{if(!value)throw Error(why)};
  receive('startup',{guide:false,serato:false,version:'1.7.1',developer:'DJ LOOP CHOKE'});
  const messages=[],original=window.command;
  window.command=(cmd,args)=>cmd==='glow'?messages.push(JSON.parse(JSON.stringify(args))):original(cmd,args);
  let stamp=Math.max(10000,performance.now()+200);
  const tick=()=>{started=true;frame(stamp+=68);started=false};
  const button=id=>$('#'+id).click();
  const change=(el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}))};
  const pop=op=>{const m=messages.pop();ok(m?.op===op,op+' '+JSON.stringify(m));return m};
  const pick=mode=>$('#glowModes [data-mode='+mode+']').click();
  const phase=(v,more={})=>receive('glowState',{session:1,phase:v,choices:[],name:'',recent:false,error:'',active:'',waiting:false,on:true,...more});
  tick();button('glowTab');tick();
  ok(prefs.lyricFX==='kinetic'&&$('#lyricFX').value==='kinetic','kinetic selector restore');
  ok(prefs.glow.gain===100&&!prefs.glow.active&&prefs.glow.ink.length===20,'invalid saved settings');
  ok(!$('#glow').hidden&&$('#stage').hidden&&$('#motion').hidden,'GLOW tab');
  const zones=$$('#glowStrip i');
  ok(zones.length===20&&zones.every(z=>/^#[a-f0-9]{6}$/i.test(z.dataset.hex)),'standby preview');
  ok(!messages.length&&$('#glowRun').hidden,'preview must be passive');
  for(let lang=0;lang<2;lang++){
    for(const mode of ['paint','follow','music','solid']){
      pick(mode);tick();
      const panel=$('#inspector'),nav=$('nav.segment');
      ok(panel.scrollWidth<=panel.clientWidth+1&&nav.scrollWidth<=nav.clientWidth+1,'overflow '+prefs.lang+' '+mode);
      for(const b of $$('#glow button,nav.segment button'))if(b.offsetWidth)
        ok(b.scrollWidth<=b.clientWidth+2,'button width '+b.textContent);
    }
    button('lang');
  }
  pick('follow');tick();button('glowLink');pop('scan');
  phase('scanning',{choices:[{token:'temporary',name:'P06C'}]});
  $('#glowScan button').click();ok(pop('connect').choice==='temporary','choice');
  phase('ready',{name:'P06C',micGain:76,brightness:31,automatic:true,recent:true});tick();
  ok(!messages.length,'connect must not write');
  ok($('#glowDeviceName').textContent==='SYNC NINJA GLOW'&&$('#glowSetup').hidden,'product identity');
  ok($('#glowAuto').checked&&!$('#glowFlash').checked&&$('#glowRate').options.length===4,'connection and speed defaults');
  button('glowAuto');ok(pop('automatic').enabled===false,'auto opt out');
  change($('#glowRate'),'4');ok(prefs.glow.rate===4,'rate follows preferences');
  button('glowFlash');ok($('#glowFlash').checked&&!prefs.strobeEnabled&&!prefs.glow.burst,'local flash only');
  ok(!messages.length,'unarmed changes must not write');
  if(window.branding){
    ok(!$('#glowRedeem').hidden,'gift access');
    button('glowRedeem');
    ok($('#proCode').offsetWidth&&$('#glowGift').offsetHeight&&document.activeElement===$('#proCode'),'gift code focus');
    ok(!$('#proActivation .payment').offsetWidth&&!$('#proActivation .dispatch').offsetWidth,'gift has no payment');
    closeDrawer();button('proEntry');
    ok($('#proActivation .payment').offsetWidth&&!$('#glowGift').offsetWidth,'regular purchase unchanged');
    closeDrawer();
  }else ok($('#glowRedeem').hidden,'core has no dead activation button');
  button('glowGo');ok(pop('start').pixels.length===20,'initial strip');
  phase('ready',{active:'follow'});
  for(let i=0;i<5;i++){await pause(45);tick()}
  ok(messages.some(m=>m.op==='frame'),'active standby');
  messages.length=0;
  button('typeTab');blackoutToggle();tick();
  ok(pop('frame').mode==='off','blackout');
  blackoutToggle();tick();ok(pop('frame').mode==='zones','restore');
  button('glowTab');
  button('glowGo');pop('freeze');phase('ready');tick();
  ok(!glowDesk.sync&&!$('#glowFlash').checked,'pause stops fast refresh and disarms flash');
  messages.length=0;pick('paint');
  const before=prefs.glow.ink.slice();
  $('#glowChips button:last-child').click();
  const ink=$('#glowColor').value;
  zones[3].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  ok(prefs.glow.ink[3]===ink&&prefs.glow.ink[4]===before[4]&&ink!==before[3],'one zone');
  button('glowFill');ok(prefs.glow.ink.every(p=>p===ink),'fill');button('glowUndo');button('glowUndo');
  ok(JSON.stringify(prefs.glow.ink)===JSON.stringify(before),'undo');
  ok(!messages.length,'unarmed paint cannot write');
  button('glowGo');ok(pop('start').kind==='paint','paint start');phase('ready',{active:'paint'});
  pick('music');ok(pop('start').mode==='music','hardware sound');
  phase('ready',{active:'music',music:true,micGain:76,brightness:100});
  ok($('#glowMicGain').value==='76'&&$('#glowMicValue').textContent==='76%','hardware mic reading');
  const drag=(id,n)=>{
    const el=$('#'+id);el.value=n;el.dispatchEvent(new Event('input',{bubbles:true}));
  };
  messages.length=0;
  for(const n of [75,70,68,50,23]){drag('glowMicGain',n);tick()}
  phase('ready',{active:'music',waiting:true,micGain:76,brightness:100});
  ok(!messages.length&&$('#glowMicGain').value==='23','drag coalesced through status update');
  change($('#glowMicGain'),'23');
  const micMessage=pop('frame');
  ok(micMessage.micGain===23&&micMessage.gain===100,'gain independent from brightness');
  phase('ready',{active:'music',music:true,micGain:23,brightness:100});tick();tick();
  ok(!messages.length,'confirmed sound has no continuous writes');
  button('glowGo');ok(pop('start').micGain===23,'explicit microphone restart');
  pick('solid');ok(new Set(pop('start').pixels).size===1,'solid');
  phase('ready',{active:'solid'});button('glowOff');pop('powerOff');phase('ready',{on:false});
  button('glowLink');pop('disconnect');phase('idle',{session:2});
  phase('ready',{active:'follow'});tick();
  ok($('#glowRun').hidden&&!messages.length,'stale connection ignored');
  phase('ready',{session:3,active:'',music:true,brightness:16,micGain:76});
  ok(!messages.length&&!glowDesk.sync,'passive reconnect');
  pick('music');const resumed=pop('start');
  ok(resumed.gain===16&&resumed.micGain===76,'read device brightness on reconnect');
  phase('ready',{session:3,active:'music',music:true,brightness:16,micGain:76});
  drag('glowMicGain',23);change($('#glowMicGain'),'23');
  const sensitivity=pop('frame');ok(sensitivity.micGain===23&&sensitivity.gain===16,'device brightness isolated');
  ok(!('glow' in styleState(current())),'private paint data sent to audience');
  return 'PASS GLOW controls · startup, passive previews, 2 languages, selection, blackout, painting, undo, gain, gift entry, passive reconnect and stale sessions';
}catch(error){return 'FAIL '+error.message+' '+error.stack}
