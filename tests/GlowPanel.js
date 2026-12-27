try{
  started=false;
  const pause=ms=>new Promise(done=>setTimeout(done,ms));
  const ok=(value,why)=>{if(!value)throw Error(why)};
  receive('startup',{guide:false,serato:false,version:'1.7.0',developer:'DJ LOOP CHOKE'});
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
  phase('ready');tick();ok(!messages.length,'connect must not write');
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
  phase('ready',{active:'music',music:true});
  pick('solid');ok(new Set(pop('start').pixels).size===1,'solid');
  phase('ready',{active:'solid'});button('glowOff');pop('powerOff');phase('ready',{on:false});
  button('glowLink');pop('disconnect');phase('idle',{session:2});
  phase('ready',{active:'follow'});tick();
  ok($('#glowRun').hidden&&!messages.length,'stale connection ignored');
  ok(!('glow' in styleState(current())),'private paint data sent to audience');
  return 'PASS GLOW controls · startup, passive previews, 2 languages, selection, blackout, painting, undo, sound and stale sessions';
}catch(error){return 'FAIL '+error.message+' '+error.stack}
