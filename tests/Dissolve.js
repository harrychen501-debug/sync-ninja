// swift tests/Dissolve.swift [path/to/SYNC NINJA.app] from the repository root.
// Feed the production stage and studio monitor identical transport timestamps.
// Nothing in the dissolve depends on the speed of the test machine.
(async () => {
  if (!location.pathname.endsWith('/stage.html')) return;
  const monitor=window!==parent, role=monitor?'monitor':'stage';
  const send=p=>monitor?window.dispatchEvent(new MessageEvent('message',{source:parent,data:{sync:p}})):window.receive('sync',p);
  const report=s=>webkit.messageHandlers.dissolveTest.postMessage(s+' ('+role+')');
  const $=s=>document.querySelector(s), css=el=>getComputedStyle(el);
  const artURL=color=>{
    const c=document.createElement('canvas'); c.width=32; c.height=32;
    const g=c.getContext('2d');g.fillStyle=color;g.fillRect(0,0,32,32);
    return c.toDataURL();
  };
  const host=$('#planes'),layers=()=>Array.from(host.querySelectorAll('.plane:not([hidden])'));
  const lane=i=>layers().find(l=>+l.dataset.slot===i);
  const top=()=>layers().find(l=>l.style.zIndex==='1');
  const near=(x,y)=>Math.abs(+x-y)<.002;
  const pause=ms=>new Promise(r=>setTimeout(r,ms));
  let checks=0,frames=0,stamp=250,topic='';
  const assert=(ok,msg)=>{checks++;if(!ok)throw Error(topic+' '+stamp+' ms '+msg)};
  const base={fx:true,intensity:100,showLyrics:true,clean:true,style:'flow',mixFX:'fade',
    current:'#ffffff',accent:'#457da2',seed:23,lyricFX:'off',mixCovers:false};
  const rows=[{text:'Full strength',start:0,end:9,words:[]}];
  const colors=['#c84726','#3184ef'],covers=colors.map(artURL);
  const photo=artURL('#1c8a53');
  const names=['A','B'];
  function draw(dt,options={}){
    const {modes=['warp','psy'],lead=0,mix=.8,beat=.46,bpm=120,style='fade',
      pair=true,ids=[10,20],loaded=names,enable=false,blackout=false,fx=true,intensity=100,
      clock=stamp/1000,times=[2,5],fit=false}=options;
    stamp+=dt;frames++;
    const scenes=modes.map((mode,i)=>({track:names[i],slot:i,mode,artId:ids[i],seed:i+10,bpm,
      time:times[i],playing:true,clock,travel:times[i],energy:.4,level:.6,kick:.4,accent:'#457da2'}));
    send({...scenes[lead],stamp,loaded,lyricTime:2,rows,duration:12,mix:1,blackout,
      design:{...base,back:modes[lead],mixFX:style,mixCovers:enable,fx,intensity,albumFit:fit},
      info:{title:names[lead],slot:lead,artId:ids[lead],custom:photo},
      blend:pair?{a:0,b:1,mix,beat,clock,scenes}:null});
    assert($('#blackout').hidden===!blackout,'blackout');
    if(blackout)return;
    const text=$('.vn-focus .vn-entire');
    assert(text?.textContent===rows[0].text&&text.dataset.v==='on','caption lost');
    for(let el=text;el;el=el.parentElement){
      const s=css(el);
      assert(s.opacity==='1'&&s.filter==='none'&&s.mixBlendMode==='normal'&&
        s.visibility==='visible'&&s.display!=='none','affected ink '+(el.id||el.className));
    }
    assert(css(text).color==='rgb(255, 255, 255)','wrong caption color');
  }
  function solo(mode,extra={}){
    draw(20,{modes:[mode,mode],pair:false,fx:false,...extra});
    assert(layers().length===1&&!host.dataset.mix&&!host.style.filter&&!layers()[0].style.mixBlendMode,'unclean solo');
    assert(!layers()[0].dataset.bridge,'bridge in solo');
  }
  function expectDirect(){
    assert(layers().length===2&&lane(0).dataset.mode==='warp'&&lane(1).dataset.mode==='psy','wrong backgrounds');
    for(const l of layers()){
      assert(l.querySelector('.sn-picture').hidden&&!l.querySelector('.sn-generative').hidden,'art replaced shader');
      assert(l.querySelector('.sn-image').style.backgroundImage==='none'&&!l.dataset.bridge,'cover in direct mix');
    }
  }
  function weight(b){
    assert(top()&&near(css(top()).opacity,b),'opacity '+top()?.style.opacity+' expected '+b);
  }
  async function testPixels(){
    if(monitor)return;
    // Replace just the two inputs with flat sRGB swatches, retaining the real
    // stacking contexts, compositing properties and WebKit rendering path.
    const style=document.createElement('style');
    style.textContent='.plane > *{display:none!important}.plane[data-slot="0"]{background:'+colors[0]+
      '!important}.plane[data-slot="1"]{background:'+colors[1]+'!important}';
    document.head.appendChild(style);
    const a=[200,71,38],b=[49,132,239];
    const sample=async()=>{
      await pause(30);
      return await new Promise(resolve=>{
        window.samplePixel=resolve;
        webkit.messageHandlers.dissolveTest.postMessage('pixel');
      });
    };
    for(const mode of ['exclusion','fade']){
      const frame=mix=>({style:mode,mix});
      solo('warp');
      draw(0,frame(0));draw(2100,frame(0));
      for(const ratio of [0,.25,.499,.5,.501,.75,1,.5,0]){
        draw(40,frame(ratio));
        const rgb=await sample();
        const expected=a.map((x,i)=>{
          const y=b[i],exclude=x+y-2*x*y/255;
          if(mode==='fade')return x+(y-x)*ratio;
          return ratio<=.5?x+(exclude-x)*2*ratio:y+(exclude-y)*2*(1-ratio);
        });
        assert(expected.every((v,i)=>Math.abs(v-rgb[i])<4),
          mode+' at '+ratio+' sRGB '+rgb+' expected '+expected.map(Math.round));
      }
    }
    style.remove();delete window.samplePixel;
  }
  try{
    await document.fonts.ready;
    topic='pixel compositing';
    await testPixels();
    topic='direct mixes without artwork';
    solo('warp');
    draw(0);expectDirect();weight(0);
    draw(500);expectDirect();weight(.125);
    draw(500,{lead:1});expectDirect();weight(.4);
    draw(500,{lead:1});expectDirect();weight(.675);
    draw(500);expectDirect();weight(.8);
    draw(100,{mix:.26});weight(.26);
    draw(0,{pair:false});weight(.74);
    draw(1000,{pair:false});weight(.87);
    draw(0,{mix:.65});weight(.13);
    draw(1000,{mix:.65});weight(.39);
    draw(1000,{mix:.65});weight(.65);
    draw(0,{pair:false,lead:1});weight(.65);
    draw(2000,{pair:false,lead:1});
    assert(layers().length===1&&lane(1).dataset.mode==='psy','wrong final theme');
    for(const [bpm,length] of [[50,2600],[0,2000],[120,2000],[199,1600]]){
      topic='tempo '+bpm;
      solo('warp');draw(0,{bpm});draw(length/2,{bpm});weight(.4);
      draw(length/2,{bpm:150,lead:1});weight(.8);
    }
    topic='same album, manual theme change';
    solo('static');
    const manual={modes:['ascii','psy'],pair:false};
    draw(15,manual);draw(1000,manual);weight(.5);
    assert(layers().every(l=>l.querySelector('.sn-picture').hidden),'unrequested sleeve');
    draw(1000,manual);
    assert(layers().length===1&&lane(0).dataset.mode==='ascii','did not settle');
    topic='first cover cannot replace the mix';
    send({warm:{slot:0,id:10,src:covers[0]}});
    await pause(130);
    solo('warp');draw(20,{enable:true});draw(2100,{enable:true});expectDirect();
    send({warm:{slot:1,id:20,src:covers[1]}});
    await pause(150);
    draw(1000,{enable:true});
    assert(layers().every(l=>near(l.dataset.progress,.5)),'late decode');
    draw(10,{enable:false});draw(1000,{enable:false});
    assert(layers().every(l=>near(l.dataset.progress,.25)),'toggle reversed abruptly');
    draw(1000);expectDirect();
    topic='clocks and direction';
    const twoVinyl={modes:['vinyl','vinyl'],times:[1.8,2.9]};
    solo('vinyl');draw(20,twoVinyl);draw(2100,twoVinyl);
    const turn=i=>lane(i).querySelector('.sn-groove').style.transform;
    assert(turn(0)!==turn(1),'synchronous discs');
    draw(30,{...twoVinyl,times:[1.6,3.1]});
    assert(turn(0)==='rotate(320deg)'&&turn(1)==='rotate(260deg)','reverse position');
    const bridges={bubble:'bubbles',crush:'hearts',peach:'silk',jelly:'prism',mesh:'particles',warp:'rings',psy:'mandala',trance:'ripples',ascii:'glyphs',
      static:'scan',tunnel:'rays',vinyl:'zoom',custom:'focus',black:'fade'};
    for(const [mode,style] of Object.entries(bridges)){
      topic=mode+' bridge';
      solo(mode);
      const p={modes:[mode,mode],enable:true,mix:.35};
      draw(25,p);draw(1000,p);
      for(const l of layers()){
        assert(l.dataset.bridge===style&&near(l.dataset.progress,.5),'wrong curve '+JSON.stringify(l.dataset));
        assert(!l.querySelector('.sn-mixArt').hidden,'absent bridge');
        if(l.dataset.renderer==='webgl')
          assert(l.querySelector('.sn-sky').getContext('webgl2').getError()===0,'GL error');
        if(mode==='vinyl'){
          assert(l.querySelector('.sn-record').style.transform.includes('scale'),'no zoom');
          const angle=l.querySelector('.sn-groove').style.transform;
          assert(angle&&l.querySelector('.sn-mixPhoto').style.transform.includes(angle),'double label');
        }
        if(mode==='custom')assert(l.querySelector('.sn-picture').style.filter.includes('blur'),'no focus');
      }
      draw(1000,p);
      assert(layers().every(l=>css(l.querySelector('.sn-mixArt')).opacity==='1'),'incomplete cover');
      draw(20,{...p,pair:false,lead:1});draw(1000,{...p,pair:false,lead:1});
      assert(near(lane(1).dataset.progress,.5),'return lost');
      draw(1000,{...p,pair:false,lead:1});
      assert(layers().length===1&&!lane(1).dataset.bridge,'did not restore '+mode);
    }
    // With per-song themes the lyric leader changes halfway through an RGB
    // mix. A beat boundary must not cut across either direction of a bridge.
    for(const [style,modes] of [['rgb',['warp','psy']],['intrusion',['mesh','ascii']],
        ['cut',['vinyl','static']],['tape',['trance','tunnel']]]){
      topic='cover entry with '+style;
      solo(modes[0]);
      const p={style,enable:true,mix:.5,modes,intensity:160};
      draw(0,p);
      for(let i=1;i<=16;i++){
        draw(125,{...p,lead:i<9?0:1,beat:i%2?.02:.82});
        const t=i/16,q=t*t*(3-2*t);
        weight(.5*q);
        assert(layers().every(l=>near(l.dataset.progress,q)),'abrupt cover');
        assert($('#intrusion').hidden,'beat cut before both covers settled');
      }
      draw(20,{...p,beat:.02});draw(280,{...p,beat:.02});
      weight(1);
      assert($('#intrusion').hidden===(style==='cut'),'accent missing');
      draw(40,{...p,beat:.76});
      weight(0);
      topic='cover exit with '+style;
      const end={...p,lead:1,pair:false};
      draw(0,end);
      weight(0);
      let previous=0;
      for(let i=1;i<16;i++){
        draw(125,end);
        const t=i/16,q=t*t*(3-2*t);
        assert(near(lane(1).dataset.progress,1-q),'abrupt return');
        const a=+(lane(1).style.opacity||1);
        assert(a>=previous&&a-previous<.16,'exit exposure jumped '+previous+' → '+a);
        previous=a;
        if(i>1)assert($('#intrusion').hidden,'stuck glitch');
      }
      draw(125,end);
      assert(layers().length===1&&lane(1)&&!lane(1).dataset.bridge,'exit wrong deck');
    }
    topic='rapid fader reversals';
    solo('mesh');
    const shuffle={modes:['mesh','vinyl'],style:'rgb',enable:true,intensity:160,mix:.5};
    draw(20,shuffle);draw(1000,shuffle);
    weight(.25);
    const reverse={...shuffle,pair:false};
    draw(10,reverse);draw(1000,reverse);
    assert(near(lane(0).dataset.progress,.25),'changing direction lost the original cover');
    draw(10,shuffle);
    weight(.125);
    draw(1000,shuffle);
    weight(.3125);
    assert(near(lane(0).dataset.progress,.625),'resuming mix skipped the bridge');
    const off={...shuffle,enable:false,mix:.9};
    draw(15,off);weight(.3125);draw(1000,off);
    assert(near(lane(0).dataset.progress,.3125),'switch did not ease out');
    draw(15,shuffle);
    weight((.9+.3125)*.5);
    topic='manual album round trip';
    solo('psy');
    const album={modes:['album','album'],pair:false};
    draw(10,album);draw(1000,album);
    assert(layers().some(l=>l.dataset.bridge==='mandala'),'manual album entry');
    draw(1000,album);assert(layers().length===1&&lane(0).dataset.mode==='album','album final');
    draw(10,manual);draw(1000,manual);
    assert(layers().some(l=>l.dataset.bridge==='glyphs'),'manual album exit');
    draw(1000,manual);assert(layers().length===1&&!lane(0).dataset.bridge,'stale manual overlay');
    for(const style of ['fade','add','exclusion','intrusion','rgb','tape','cut']){
      topic='mix '+style;
      solo('warp');
      const p={style,mix:.42,beat:.01};
      draw(0,p);draw(2100,p);expectDirect();
      assert(host.dataset.mix===style,'unreported FX');
      if(['intrusion','rgb','tape','cut'].includes(style)){
        weight(1);
        assert($('#intrusion').hidden===(style==='cut'),'wrong beat accent');
        draw(100,{...p,beat:.71});weight(0);
        assert($('#intrusion').hidden,'tail frame');
      }else if(style==='exclusion'){
        weight(.84);assert(css(top()).mixBlendMode==='exclusion','missing exclusion mode');
        draw(20,{...p,mix:.61});weight(.78);
        assert(top()===lane(0),'wrong draw order');
      }else{
        weight(.42);assert(!!host.style.filter===(style==='add'),'unexpected brightness');
      }
      draw(10,{style:'off',pair:false});
      assert(layers().length===1&&!lane(0).style.mixBlendMode&&!host.style.filter,'mix disabled');
      solo('album');
      draw(20,{...album,pair:true,style,fit:true});draw(2100,{...album,pair:true,style,fit:true});
      assert(layers().every(l=>!l.querySelector('.sn-sleeve').hidden&&!l.dataset.bridge),'album doubled');
    }
    topic='invalid deck and recovery';
    draw(15,{enable:true});draw(2100,{enable:true});
    draw(15,{loaded:['A','new'],lead:0});
    assert(!lane(1)&&!host.dataset.mix&&lane(0).dataset.bridge==='rings','stale deck or hard cut');
    assert(!host.querySelector('.plane[hidden] .sn-mixPhoto').style.backgroundImage.includes('data:'),'replaced art survived');
    draw(1000,{loaded:['A','new'],pair:false});
    assert(near(lane(0).dataset.progress,.5),'return after other deck unloaded');
    draw(1000,{loaded:['A','new'],pair:false});
    assert(!lane(0).dataset.bridge,'exit not finished');
    for(const patch of [{fx:false},{intensity:0},{blackout:true}]){
      draw(20,{enable:true});draw(2100,{enable:true});draw(15,patch);
      assert(!host.dataset.mix&&layers().length===(patch.blackout?0:1),'emergency clear');
      assert(!host.querySelector('[data-bridge]')&&$('#intrusion').hidden,'effect still visible');
    }
    draw(15,{ids:[998,999],enable:true});expectDirect();
    assert(!$('#assembly'),'old universal scatter layer');
    topic='real cover brightness';
    for(const [id,fill] of [[78,'#ffffff'],[79,'#000000']]){
      const src=artURL(fill);
      send({warm:{slot:0,id,src}});await pause(100);
      const design={...base,style:'slogan',fx:false,colorMode:'auto',back:'album',lyricPalette:['#ff2040','#2cfa8b','#1485ff']};
      stamp+=700;
      send({stamp,track:'D'+id,time:1.1,lyricTime:1.1,playing:true,rows,mix:1,design,info:{slot:0,artId:id,cover:src,title:'Sleeve'}});
      const dark=fill==='#000000',bg=window.sampleLyricBackdrop(design);
      assert(typeof bg==='number'&&(dark?bg<.02:bg>.6),'sampled backdrop '+bg);
      const c=$('#verse').style.getPropertyValue('--vn-now');
      const channel=c.slice(1).match(/../g).map(v=>parseInt(v,16));
      const brightness=channel[0]*.2126+channel[1]*.7152+channel[2]*.0722;
      assert(dark?brightness>140:brightness<110,'ink on '+fill+' was '+c);
    }
    topic='cover-pigment loop pulse';
    // WKWebViews run offscreen in this suite. Simulate a visible screen.
    Object.defineProperty(document,'hidden',{configurable:true,value:false});
    const flash=$('#strobe');
    const hit=(dt,patch={})=>{
      stamp+=dt;
      const p={time:1,stamp,playing:true,loop:true,mix:1,lyricTime:1,track:'A',...patch};
      if(p.design)p.design.strobeEnabled=true;
      if(p.playing)p.light={key:p.track,loop:p.loop,wrap:!!p.loopFlash,seq:stamp,
        tint:p.loopFlash?.color,width:p.loopFlash?.ms,flash:p.loopFlash?1:0,treble:0,snap:0,sustain:0,phase:0,roll:0};
      send(p);
    };
    const loopFlash={color:'#fe3142',ms:40};
    hit(10,{design:{...base,back:'black',style:'flow'},loopFlash});
    assert(!flash.hidden&&css(flash).backgroundColor==='rgb(254, 49, 66)','wrong flash pigment');
    assert(+css(flash).zIndex<+css($('#verse')).zIndex&&+css(flash).zIndex>+css(host).zIndex||css(host).zIndex==='auto'&&+css(flash).zIndex<+css($('#verse')).zIndex,'flash must sit under lyrics');
    hit(40);assert(flash.hidden,'late end');
    for(const off of [{loop:false},{playing:false},{blackout:true},{mix:0},{design:{...base,back:'black',fx:false}},{track:'B'}]){
      hit(50,{design:{...base,back:'black'},loopFlash});
      assert(!flash.hidden,'missing hit');
      hit(3,off);assert(flash.hidden,'flash stuck '+JSON.stringify(off));
    }
    hit(50,{loopFlash});await pause(95);
    assert(flash.hidden,'a lost clock must not leave a solid frame');
    const detail=$('#lightField'), bg=$('#backdrop');
    const allThemes=['static','ascii','mesh','warp','tunnel','psy','trance','bubble','crush','peach','jelly','vinyl','album','custom','black'];
    const fingerprints=new Set();
    for(const mode of allThemes){
      topic=mode+' lighting';
      const design={...base,back:mode,strobeEnabled:true};
      const trigger=(extra={})=>{
        stamp+=75;
        const light={key:'A',seq:stamp,tint:'white',width:46,flash:0,sustain:0,treble:0,roll:0,snap:0,phase:2,...extra};
        send({stamp,track:'A',time:1,playing:true,mix:1,lyricTime:1,rows,light,design,
          info:{slot:0,artId:10,cover:covers[0],title:'A',custom:photo}});
      };
      trigger({flash:1});
      assert(!flash.hidden&&css(flash).backgroundColor==='rgb(255, 255, 255)'&&css(flash).opacity==='1','white hit');
      assert(bg.style.transform.includes('scale'),'theme recoil');
      trigger({flash:1,tint:'black'});
      assert(!flash.hidden&&css(flash).backgroundColor==='rgb(0, 0, 0)','black hit');
      trigger({treble:1,roll:2,snap:.7});
      assert(!detail.hidden&&flash.hidden,'hat-only should light the theme');
      const data=detail.getContext('2d').getImageData(0,0,detail.width,detail.height).data;
      let lit=0;
      for(let i=3;i<data.length;i+=32)if(data[i]>85)lit++;
      assert(lit>data.length/32*.018,'weak detail '+lit);
      fingerprints.add(lit);
      assert(css($('#verse')).opacity==='1'&&$('.vn-focus .vn-glyphs').textContent===rows[0].text,'current lyric');
      assert(+css(detail).zIndex<+css($('#verse')).zIndex,'treble graphic covered the words');
      trigger({sustain:.9});
      assert(flash.hidden&&detail.hidden&&bg.style.transform,'sustained sub must not retrigger');
      trigger({flash:1,tint:'contrast'});
      assert(!flash.hidden&&['rgb(0, 0, 0)','rgb(255, 255, 255)'].includes(css(flash).backgroundColor),'auto contrast');
      send({name:'stop'});
      assert(flash.hidden&&detail.hidden&&!bg.style.transform,'stop left residual lights');
    }
    assert(fingerprints.size>=12,'missed theme-specific accents');
    hit(100,{design:{...base,back:'mesh'},loopFlash});
    await pause(250);
    assert(flash.hidden&&detail.hidden&&!bg.style.transform,'watchdog on a lost clock');
    delete document.hidden;
    report('PASS '+frames+' frames, '+checks+' checks, theme bridges, blends and 15 strobe themes');
  }catch(e){report('FAIL '+String(e)+' '+e.stack)}
})();
