const wait=ms=>new Promise(ok=>setTimeout(ok,ms)),note=v=>webkit.messageHandlers.result.postMessage(v);
let n=0;
const ck=(v,e)=>{n++;if(!v)throw new Error(e)};
try{
 $('#osc').click();$('#useSerato').click();closeDrawer();$('#motionTab').click();
 started=false;
 receive('startup',{guide:false,serato:false,version:'1.6.0',developer:'DJ LOOP CHOKE'});
 for(const en of [false,true]){
   if((prefs.lang==='en')!==en)$('#lang').click();
   $('#prefs').click();await wait(80);
   const content=$('#appInfo').innerText;
   ck(content.includes('DJ LOOP CHOKE')&&content.includes(en?'Developed by':'开发者')&&content.includes('1.6.0'),'credit text '+content);
   ck(!$('#settings').hidden&&!$('#drawer').hidden,'settings visible');
   const drawer=$('#drawer');
   drawer.scrollTop=drawer.scrollHeight;
   const c=$('#appInfo').getBoundingClientRect(),dr=drawer.getBoundingClientRect();
   ck(c.bottom<=dr.bottom+1&&c.top>=dr.top&&drawer.scrollWidth<=drawer.clientWidth+1,'credit fits '+[c.bottom,c.top,dr.bottom,dr.top]);
   const actions=[
     ['idle','check'],['checking','cancel'],['latest','check'],['available','install'],['downloading','cancel'],
     ['verifying',''],['ready','restart'],['installing',''],['failed','check'],['incompatible','check']
   ];
   for(const [state,action] of actions){
     receive('updateStatus',{state,version:'2.0.0',progress:45});
     const btn=$('#updateButton'),bar=$('#updateProgress');
     ck(btn.dataset.action===action&&btn.disabled===!action&&btn.textContent.length>0,'update action '+state);
     ck(bar.hidden===!['downloading','verifying'].includes(state),'progress '+state);
     ck(drawer.scrollWidth<=drawer.clientWidth+1&&btn.getBoundingClientRect().right<=dr.right,'update button fits '+state);
   }
   receive('updateStatus',{state:'idle'});
   await wait(70);closeDrawer();
 }
 if(prefs.lang==='en')$('#lang').click();
 stage.open=true;
 let ms=Math.max(10000,lastFrame+200);
 Object.defineProperty(performance,'now',{value:()=>ms,configurable:true});
 ck(!prefs.trackInfo&&!prefs.privacy&&prefs.clean,'default audience layout');
 const brand=$('.credits .brand'),signature=$('.credits .author');
 await Promise.all([brand.decode(),signature.decode()]);
 ck(brand.naturalWidth&&signature.naturalWidth&&brand.offsetLeft<signature.offsetLeft&&
   signature.getBoundingClientRect().right<=$('#osc').getBoundingClientRect().left,'left credit overlaps');
 ck(!prefs.strobeEnabled&&$('#strobeSettings').hidden,'strobe starts disarmed');
 const settings={trackInfo:false,privacy:false,style:'flow',back:'album',mixFX:'cut',mixSource:'level',showLyrics:true,fx:true,intensity:100,clean:false,lyricFX:'off',colorMode:'cover',
   strobeEnabled:false,strobeMode:'auto',strobeColor:'contrast',strobeHigh:100,strobeLow:100};
 const tick=(dt=40)=>{
   ms+=dt;started=true;lastStats=-1000;frame(ms);started=false;
 };
 const output=async()=>{await wait(32);return await request('inspectStage')};
 const small=()=>request('miniSnapshot');
 const click=async key=>{ck(await request('miniClick',{key}),'missing button '+key);await wait(20);tick()};
 function choose(id,v){const el=$('#'+id);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}))}
 function solid(col){const c=document.createElement('canvas');c.width=c.height=92;const g=c.getContext('2d');g.fillStyle=col;g.fillRect(0,0,92,92);return c.toDataURL()}
 const imgs=['#ff2822','#2466ff','#14e451','#fdd501'].map(solid);
 const names=['悬浮城市 (Club Edit)','Night Signal','Northern Lights','銀河沒有邊緣'];
 const words=['一束光划过城市的天际','Into the neon night','On the other side','在日出的時候'];
 const baseRow=(deck)=>({deck,title:names[deck],artist:'Artist '+deck,album:'Studio',duration:250,entryID:-20-deck,started:120,bpm:120,position:deck===0?146:18,rate:1,sequence:1,loop:false,beats:1});
 const seed=d=>{
   const i=d.i;
   d.rows=[{start:0,end:200,text:i===0?'一束光，划过城市的天际。':words[i]+'.',words:[]},{start:200,end:249,text:'Second, '+i+'.',words:[]}];
   d.source='Local';d.manual=true;d.waitCache=false;d.offset=0;
   setCover(d,imgs[i]); d.bass=Array(6400).fill(.25);d.attack=Array(6400).fill(.26);d.wave=Array(6400).fill(.68);
   d.lowRMS=Array(6400).fill(i===1?.25:.75);d.lowShare=Array(6400).fill(i===1?.25:.75)
 };
 // Exercise the real async path without copying songs or metadata into tests.
 const file=track(0);file.title='Local cues';file.artist='Studio';file.mediaToken=++serial;
 requests.set(file.mediaToken,file);
 const tags=['untimed text','[00:01.00]First','[00:01.00]v1:First\n[00:02.00]v2:Second'];
 const sendMedia=(values={})=>mediaUpdate({token:file.mediaToken,found:true,...values});
 file.waitCache=true;
 sendMedia({timedTags:tags});
 ck(file.embeddedRows.length===2&&!file.rows.length,'queue timed tags for cache');
 await lookupLyrics(file);
 ck(file.source==='Embedded'&&file.rows.length===2&&file.rows[0].text==='First'&&file.rows[1].text==='Second','offline timed tags');
 sendMedia({sidecar:'[00:03.00]Written separately'});
 ck(file.source==='Sidecar'&&file.rows[0].text==='Written separately','sidecar wins');
 sendMedia({timedTags:tags});
 ck(file.source==='Sidecar','do not replace a sidecar');
 file.manual=true;file.source='Local';file.rows=[{text:'Manually chosen'}];
 sendMedia({timedTags:tags,sidecar:'[00:05.00]Other'});
 ck(file.source==='Local'&&file.rows[0].text==='Manually chosen','manual lyrics take priority');
 sendMedia({done:true});
 sendMedia({timedTags:tags,cover:'invalid'});
 ck(!file.cover&&!requests.has(file.mediaToken),'ignore stale media');
 let previewWorks=false;
 const sent=broadcast;
 let hits=[];
 broadcast=p=>{if(p.loopFlash)hits.push({time:p.stamp,track:p.track,...p.loopFlash});sent(p)};
 for(const djay of [false,true]){
   const label=djay?'djay':'Serato',source=djay?'useLive':'useSerato';
   $('#'+source).click();closeDrawer();
   Object.assign(prefs,settings);applyPrefs();refreshArt();
   const events=[baseRow(0),baseRow(1)];
   let crossAt=.28,up=[1,1],levels=[-9,-9,-12,-12],inputs=true;
   const emit=(dt=40,metadata=false)=>{
     ms+=dt;
     if(djay){
       const batch=[];
       const add=(path,v)=>batch.push(['/djay/'+path,v]);
       if(inputs)add('mixer/crossfader',crossAt);
       for(const r of events){
         const i=r.deck,tt='turntable'+(i+1)+'/';
         if(metadata){
           add(tt+'song/loaded',1);
           for(const k of ['title','artist','album','bpm','duration'])add(tt+'song/'+k,r[k]);
         }
         if(inputs)add('mixer/'+tt+'lineFader',up[i]??1);
         add('mixer/'+tt+'meter',levels[i]);
         add(tt+'playback/playing',r.rate!==0?1:0);
         add(tt+'playback/bpm',120);
         add(tt+'loop/active',r.loop?1:0);
         add(tt+'loop/beats',r.beats);
         if(r.bounds&&r.loop){
           add(tt+'loop/inTime',72);add(tt+'loop/outTime',72+.5*r.beats);
         }
         add(tt+'playback/time',r.position);
       }
       receive('osc',batch);
     }else{
       events.forEach(r=>r.sequence++);
       receive('seratoRemote',{state:'paired',tracks:events,mixer:inputs?{cross:crossAt,up:{0:up[0],1:up[1]}}:{}});
     }
     tick(0)
   };
   const settle=()=>{for(let i=0;i<6;i++)emit(55)};
   emit(40,true);await wait(35);allTracks().filter(q=>q.title).forEach(seed);
   $('#mini').click();await wait(45);settle();await wait(95);tick();
   await wait(100);settle();await wait(135);emit();
   const first=await small();const render=await output(),prev=await request('inspectPreview');
   note('Checking '+label);
   ck(miniVisible&&first.source===label&&first.decks.length===2,'panel source');
   ck(first.active===0&&first.isLyric&&first.line===words[0]&&first.following.join('')==='Second 0','panel A');
   ck(!render.title&&!render.header&&!render.idle&&!render.idleTitle&&render.timeline&&
     render.text===words[0]&&!render.hidden,'title hidden, timeline independent');
   const rowsA=current().rows;
   current().rows=[{start:0,end:220,text:names[0]+' - Artist 0'}];emit();
   for(const view of [await output(),await request('inspectPreview')])
     ck(!view.header&&!view.idle&&!view.title&&!view.idleTitle&&!view.text,'metadata leaked');
   current().rows=[];$('#trackInfo').click();emit();
   const idle=await output();
   ck(idle.idle&&idle.idleTitle===names[0],'opted-in intro');
   current().rows=rowsA;emit();
   ck((await output()).title===names[0],'title enabled');
   $('#privacy').click();emit();
   for(const view of [await output(),await request('inspectPreview')])
     ck(!view.header&&!view.idleTitle&&!view.title&&view.layers.every(l=>!l.cover&&l.mode==='static')&&
       view.tip&&$('#trackInfo').disabled,'privacy purge '+JSON.stringify(view));
   ck(current().cover===imgs[0]&&$('#title').textContent===names[0],'privacy must keep DJ controls');
   $('#privacy').click();emit();await wait(80);settle();
   ck((await output()).title===names[0]&&!$('#trackInfo').disabled,'privacy restored');
   ck($('#titlePolicy').getBoundingClientRect().right<=$('#offset').getBoundingClientRect().left,'title overlap');
   ck(first.decks[1].share===28,'initial %');
   ck(!$('#mixRow').hidden&&!$('#scratchMap').hidden&&$('#decks').value==='-1','menus');
   await wait(70);
   ck(!!prev,'missing preview');if(prev){previewWorks=true;ck(prev.line===words[0]&&!prev.hidden,'preview A')}
   crossAt=.82;settle();
   const second=await small(),paint=await output();
   ck(second.active===1&&second.line===words[1]&&second.following.join('')==='Second 1'&&paint.text===words[1]&&!paint.hidden,'B switch');
   ck(second.decks[0].share===18&&second.decks[1].share===82,'switch split')
   const which=async (index,key,locked=-1)=>{
     await wait(25);
     const m=await small(),out=await output(),preview=await request('inspectPreview');
     ck(m.active===index&&m.pinned===locked&&current().i===index,key+' leader '+JSON.stringify([m.active,m.pinned,current().i]));
     ck(out.title===names[index]&&out.text===words[index]&&preview.title===out.title&&preview.line===out.line&&m.line===out.line,key+' align '+JSON.stringify([m.line,out,preview]));
     ck(m.following.join('')==='Second '+index,key+' next cue for selected deck');
     ck($('#decks').value===String(locked),key+' lock');
   };
   await which(1,'B');
   await click('track0');await which(0,'manual',0);
   await click('advance');ck((await small()).offset===100&&current().offset===100,'+100 ms');
   await click('delay');await click('delay');ck((await small()).offset===-100,'-100 ms');
   await click('reset');ck((await small()).offset===0,'reset offset');
   await click('lyrics');ck(!prefs.showLyrics&&!(await output()).lyrics&&!(await request('inspectPreview')).lyrics&&!(await small()).lyrics&&!(await small()).following.length,'hide');
   await click('lyrics');await which(0,'show',0);
   ck(!(await small()).strobe&&!!(await small()).canStrobe,'Mini disarmed');
   await click('strobe');
   ck($('#strobeEnabled').checked&&(await small()).strobe&&!$('#strobeSettings').hidden,'Mini → Console strobe');
   ck(!$('#flashHint').hidden&&!!$('#flashHint').offsetWidth,'warning next to main switch');
   const checkStill=async mode=>{
     for(const x of [await output(),await request('inspectPreview')]){
       ck(x.standby&&x.centered&&x.readyLogo&&!x.flashing&&!x.liveMark&&!x.timeline&&!x.header&&!x.idle&&
         !x.lyrics&&!x.text&&x.layers.length===1&&x.layers[0].mode===mode,'incorrect standby '+mode+' '+JSON.stringify(x));
     }
   };
   ck(!standbyDesk.manual&&$('#stillMode').options.length===15,'independent standby defaults');
   ck(!$('#brandLive').checked&&!(await small()).brand,'no overlay by default');
   await click('brand');settle();
   ck($('#brandLive').checked&&(await output()).liveMark&&(await request('inspectPreview')).liveMark,'Mini enables free overlay');
   $('#brandLive').click();settle();
   ck(!(await small()).brand&&!(await output()).liveMark,'main disables overlay');
   await click('hold');settle();
   await checkStill('static');
   ck($('#brandLive').checked&&(await small()).brand&&(await output()).showLogo,'standby starts with a logo');
   await click('brand');settle();
   ck(!$('#brandLive').checked&&!(await output()).showLogo&&!(await request('inspectPreview')).showLogo,'standby toggle');
   $('#brandLive').click();settle();
   ck((await output()).showLogo&&$('#brandLive').checked,'restore just standby logo');
   ck(!lightingClock&&prefs.strobeEnabled&&($('#hold').getAttribute('aria-pressed')==='true')&&(await small()).hold,'hold stopped stage clock');
   ck((await small()).line===words[0]&&current().playing,'private cue still follows audio');
   choose('stillMode','album');emit();await wait(60);await checkStill('album');
   $('#privacy').click();emit();await checkStill('static');
   $('#privacy').click();emit();await wait(60);await checkStill('album');
   choose('stillMode','psy');emit();await checkStill('psy');
   $('#stillLight').value=53;$('#stillLight').dispatchEvent(new Event('input'));emit();
   ck((await output()).dim==='0.53','independent standby brightness');
   receive('stageReady',true);emit();await checkStill('psy');
   $('#black').click();emit();ck((await output()).black,'blackout beats hold');
   $('#resume').click();emit();await checkStill('psy');
   choose('stillMode','static');emit();
   const kept=prefs.back;
   receive('toggleHold',true);settle();await wait(65);emit();
   ck(!standbyDesk.manual&&!($('#hold').getAttribute('aria-pressed')==='true')&&!(await small()).hold&&!(await output()).standby,'resume via stage key');
   ck(!$('#brandLive').checked&&!(await small()).brand&&!(await output()).liveMark,'restore independent logo state');
   ck(prefs.back===kept&&prefs.showLyrics&&prefs.strobeEnabled,'live settings retained');
   await which(0,'live return',0);
   const originalCues=current().rows,at=current().time;
   current().rows=[{start:at-1.5,end:at+2.5,text:'听见（回声）继续',words:[
     {start:at-1.5,end:at-.2,text:'听见'},{start:at-.2,end:at+.9,text:'（回声）'},{start:at+.9,end:at+2.5,text:'继续'}
   ]}];
   emit();
   const background=await small();
   ck(background.line==='回声'&&background.following[0]==='继续'&&(await output()).text==='回声','stage/Mini backing voice sync');
   current().rows=originalCues;emit();
   for(const mode of ['beat','bass','hats','loop','auto']){
     choose('strobeMode',mode);
     ck($('#strobeEvery').parentElement.hidden===(mode!=='beat'),'beat intervals');
     ck($('#strobeLow').parentElement.hidden===!['auto','bass'].includes(mode),'low gain visibility');
     ck($('#strobeHigh').parentElement.hidden===!['auto','hats'].includes(mode),'high gain visibility');
   }
   $('#strobeEnabled').click();tick();
   ck(!(await small()).strobe&&$('#strobeSettings').hidden,'Console → Mini strobe');
   await click('strobe');
   await click('fx');ck(!prefs.fx&&(await output()).hidden&&(await request('inspectPreview')).hidden&&!(await small()).fx,'FX off');
   ck(!prefs.strobeEnabled&&$('#strobeEnabled').disabled&&!(await small()).canStrobe,'master FX stops lamps');
   await click('auto');await which(1,'Auto');
   crossAt=.12;settle();await which(0,'FX off auto');
   await click('fx');settle();ck(prefs.fx&&!(await output()).hidden&&!(await request('inspectPreview')).hidden&&(await small()).fx,'FX on');
   await click('track1');await which(1,'manualB',1);
   await click('track1');await which(0,'releaseB');
   receive('blackout',true);tick();
   ck((await output()).black&&(await small()).blackout&&!(await small()).following.length,'black');
   await click('line');ck(!(await output()).black&&!blackout,'restore');
   const old=await small();crossAt=1;emit();
   receive('miniAction',{name:'delay',i:old.active,token:old.token});tick();
   ck(current().i===1&&allTracks().every(d=>d.offset===0),'nudge race');
   crossAt=0;emit();await which(0,'hard cut');
   crossAt=.5;up=[.15,.85];settle();await which(1,'upfaders');
   up=[.8,.2];settle();await which(0,'upfaders return');
   up=[1,1];settle();
   for(const effect of ['fade','intrusion','rgb','tape','cut','add','exclusion','off']){
     choose('mixFX',effect);emit();
     await wait(80);emit();
     const box=await output(), prev=await request('inspectPreview');
     ck(box.hidden===(effect==='off')&&prev.hidden===box.hidden,'layer '+effect+' '+JSON.stringify([box,prev]));
     ck(prefs.mixFX===effect&&$('#shareRow').hidden===(effect==='off'),'setting '+effect);
     if(effect!=='off')ck([box,prev].every(x=>x.mode===effect&&x.layers.length===2&&
       x.layers.every(l=>l.cover&&l.mode==='album')&&x.layers.some(l=>l.alpha===1)),'album layers '+effect);
   }
   choose('mixFX','fade');
   const pair=async (wanted,msg,vinyl=false)=>{
     const both=[await output(),await request('inspectPreview')];
     for(const view of both){
       ck(view.layers.length===2&&view.mode==='fade'&&view.layers.every((q,i)=>q.slot===i&&q.mode===wanted[i]&&
         (i===1&&vinyl?q.record&&q.cover:q.shader&&!q.cover)),label+' '+msg+' '+JSON.stringify(view.layers));
     }
     ck(both[0].layers.every((s,i)=>Math.abs(s.alpha-both[1].layers[i].alpha)<.002),msg+' stage/preview match');
     return both[0].layers;
   };
   choose('back','warp');settle();
   await pair(['warp','warp'],'manual theme');
   const art=allTracks().slice(0,2).map(d=>d.cover);
   for(const d of allTracks().slice(0,2))setCover(d,'');
   emit();await pair(['warp','warp'],'missing artwork');
   allTracks()[0].localGenre='Hip Hop';allTracks()[1].localGenre='Psytrance';
   choose('back','genre');settle();await pair(['ascii','psy'],'automatic styles');
   allTracks().slice(0,2).forEach((d,i)=>setCover(d,art[i]));await wait(85);settle();
   await pair(['ascii','psy'],'late art');
   choose('style','slogan');choose('colorMode','auto');settle();
   const slogan=JSON.parse(lastDesign);
   ck(slogan.style==='slogan'&&slogan.colorMode==='auto'&&slogan.lyricPalette?.length===8,'slogan with eight cover colors');
   ck(slogan.phraseTempo>0,'tempo for phrases');
   await wait(160);
   ck(!!liveInk?.current&&$('#colors input').value===liveInk.current.toLowerCase(),'automatic color swatches');
   choose('colorMode','manual');settle();
   ck(JSON.parse(lastDesign).current===$('#colors input').value,'keep live color when going manual');
   choose('style','flow');choose('colorMode','cover');settle();
   // The controller selects, both displays render. Keep that choice through
   // a lyric handoff, a fast fader reversal and an isolated missing meter.
   for(const [tag,effect] of [['Rap','intrusion'],['R&B','tape'],['Goa Trance','exclusion'],
     ['Techno','rgb'],['Ambient','fade'],['Dance Pop','add'],['Heavy Metal','cut']])
     ck(byGenre({genre:tag})===effect,'genre '+tag);
   choose('lyricFX','auto');choose('mixFX','genre');settle();
   const channels=allTracks();
   const genreMix=byGenre(channels[blendPair.b.i]);
   const left=channels[0],right=channels[1];
   ck(JSON.parse(lastDesign).lyricFX==='auto'&&['electronic','hiphop'].includes(JSON.parse(lastDesign).profile),'genre captions');
   ck((await output()).mode===genreMix&&(await request('inspectPreview')).mode===genreMix,'genre mix');
   ck($('#mixName').textContent===$('#mixFX option[value="'+genreMix+'"]').textContent,'resolved mix name');
   choose('lyricFX','random');choose('mixFX','random');settle();
   const pick=JSON.parse(lastDesign),lyricA=lyricEffectFor(left),lyricB=lyricEffectFor(right);
   ck(lyricA!==lyricB&&[lyricA,lyricB].every(q=>textEffects.includes(q)),'random per track');
   ck(mixEffects.includes(pick.mixFX)&&pick.lyricFX===lyricEffectFor(current()),'random selections');
   for(const swap of [.8,.2,.5]){
     crossAt=swap;settle();
     const fx=JSON.parse(lastDesign);
     ck(fx.mixFX===pick.mixFX&&fx.lyricFX===(current().i===0?lyricA:lyricB),'fixed draws through a swap');
     ck((await output()).mode===pick.mixFX&&(await request('inspectPreview')).mode===pick.mixFX,'same draw in both displays');
   }
   const options=JSON.parse(await request('pref'));
   ck(options.lyricFX==='random'&&options.mixFX==='random','persist mode instead of one draw');
   crossAt=0;emit();crossAt=.5;emit();
   ck(JSON.parse(lastDesign).mixFX===pick.mixFX,'brief meter gap');
   crossAt=0;emit();settle();settle();settle();crossAt=.5;settle();
   ck(JSON.parse(lastDesign).mixFX!==pick.mixFX,'new mix must draw again');
   choose('lyricFX','off');choose('mixFX','fade');settle();
   const swatches=(await output()).layers.map(l=>l.tint);
   ck(swatches.length===2&&swatches[0]&&swatches[0]!==swatches[1],'each deck has a palette');
   const palette=JSON.stringify(artDirection(current(),visibleSet(current())));
   for(const mode of ['theme','auto','manual','cover']){
     choose('colorMode',mode);settle();
     ck(JSON.stringify(artDirection(current(),visibleSet(current())))===palette,'color selector changed art direction');
     for(const view of [await output(),await request('inspectPreview')])
       ck(view.layers.every((l,i)=>l.tint===swatches[i]),'lyric color leaked to mix '+mode);
   }
   const covers=$('#mixCovers');
   ck(!covers.checked&&!$('#mixCoversRow').hidden,'direct scenes by default');
   covers.click();emit();settle();settle();settle();
   const mid=await pair(['ascii','psy'],'per-deck bridge');
   ck(covers.checked&&mid[0].bridge==='glyphs'&&mid[1].bridge==='mandala'&&
      mid.every(q=>q.progress>.43&&q.progress<.57),'composed transitions '+JSON.stringify(mid));
   ck(JSON.parse(await request('pref')).mixCovers===true,'remember cover choice');
   covers.click();emit();for(let i=0;i<7;i++)settle();
   ck((await pair(['ascii','psy'],'back to direct')).every(q=>!q.bridge),'remove overlays');
   ck(!JSON.parse(await request('pref')).mixCovers,'restore direct choice');
   allTracks()[1].localGenre='Jazz';settle();await pair(['ascii','vinyl'],'vinyl and generated',true);
   allTracks().slice(0,2).forEach(d=>{d.localGenre=''});
   choose('back','album');
   choose('mixFX','add');choose('mixSource','low');settle();
   ck($('#mixLabel').textContent.includes('75%')&&$('#mixLabel').textContent.includes('25%')&&!(await output()).hidden,'low '+$('#mixLabel').textContent);
   const loadKey=djay?'lowShare':'lowRMS';
   const low=allTracks()[1][loadKey];allTracks()[1][loadKey]=null;emit();
   ck(!$('#mixLabel').textContent.includes('%'),'no fabricated bass');
   allTracks()[1][loadKey]=low;choose('mixSource','level');settle();
   ck($('#mixLabel').textContent.includes('50%'),'level '+$('#mixLabel').textContent);
   for(const d of allTracks().slice(0,2)){
     const block=Math.floor(vocalFrame(d.time)/vocalBlockSize);
     const value=d.i===0?.1:.9;
     receiveVoice({token:d.mediaToken,block,share:Array(384).fill(value),rms:Array(384).fill(.1*value)});
   }
   choose('mixSource','voice');settle();settle();settle();
   ck($('#mixLabel').textContent.includes('90%')&&current().i===1,'vocal transition '+label+' '+$('#mixLabel').textContent);
   allTracks()[1].voice=null;settle();settle();
   ck($('#mixLabel').textContent.includes('50%'),'no vocal sample restores level');
   choose('mixSource','level');settle();
   if(djay){
     inputs=false;
     levels=[-32,-4,-10,-10];settle();settle();
     await which(1,'meter only B');const sharesB=await small();ck(sharesB.decks[1].share>=90&&sharesB.meter,'meter B');
     levels=[-5,-37,-10,-10];settle();settle();
     await which(0,'meter only A');const sharesA=await small();ck(sharesA.decks[0].share>=90&&sharesA.meter,'meter A');
     levels=[-9,-9,-12,-12];inputs=true;settle();
     receive('osc',[['/djay/turntable1/neuralmix/vocals/mute',1],['/djay/turntable2/neuralmix/vocals/mute',0]]);
     settle();await which(1,'live stem mute');
     receive('osc',[['/djay/turntable1/neuralmix/vocals/mute',0]]);
   }else{
     inputs=false;emit();ck((await small()).decks.every(d=>d.share<0)&&$('#mixRow').hidden,'missing Remote faders');
     inputs=true;emit();
   }
   note('PASS '+label+' controls, auto+lock, lyric offsets, master switches, shuffle and genre, 7 mix FX, off and three weight modes · '+n);

   // Verify a cue jump changes visible lines without clock drift on pause.
   crossAt=0;up=[1,1];events[1].rate=0;events[0].position=205.32;
   emit();
   const jumped=await output();
   ck(!(await small()).following.length&&(await small()).line==='Second 0'&&jumped.line==='Second 0'&&(await request('inspectPreview')).line===jumped.line,label+' cue jump '+jumped.line);
   events[0].rate=0;emit();
   const pause=await small();tick(760);const late=await small();
   ck(pause.decks[0].time===late.decks[0].time&&!late.decks[0].playing,'pause drift');
   events[0].rate=1;events[0].position=72;emit();
   await which(0,'seek back');
   const original=allTracks()[0].rows;
   allTracks()[0].rows=Array.from({length:18},(_,i)=>({start:70+i*3,end:73+i*3,text:'Cue '+i,words:[]}));
   emit();
   const list=await small();
   ck(list.line==='Cue 0'&&list.following.length===11&&list.following[10]==='Cue 11','bounded lookahead');
   events[0].position=110;emit();const endWindow=await small();
   ck(endWindow.line==='Cue 13'&&endWindow.following.join('|')==='Cue 14|Cue 15|Cue 16|Cue 17','late seek');
   events[0].position=55;emit();const intro=await small();
   ck(!intro.isLyric&&intro.following[0]==='Cue 0','intro shows first upcoming cue');
   events[0].position=72;allTracks()[0].rows=original;emit();
   await which(0,'lookahead after rewind');
   // The first part of the Album-to-Vinyl zoom intentionally keeps the
   // label upright. Observe scratch direction on the fully exposed record.
   choose('back','vinyl');events[0].rate=0;
   emit();for(let j=0;j<7;j++)settle();
   events[0].rate=1;events[0].position=72.2;emit(200);
   const readyDisc=await output(),angle=readyDisc.rotate;
   ck(readyDisc.layers.length===1&&readyDisc.layers[0].record&&!readyDisc.layers[0].bridge,'vinyl settled');
   events[0].rate=-1;events[0].position=72.15;emit(50);events[0].position=72.10;emit(50);
   const dir=signalFor(current(),ms).scratchDir,rotated=(await output()).rotate;
   const degrees=rotation=>Number(rotation.slice(7,-4));
   ck(dir<0&&Math.abs(degrees(angle)-degrees(rotated)-20)<.01,
      'negative jog '+dir+' '+angle+' → '+rotated);
   events[0].rate=2.5;events[0].position=72.23;emit(50);events[0].position=72.36;emit(50);
   ck(signalFor(current(),ms).scratchDir>0,'positive jog');
   choose('strobeMode','loop');choose('strobeColor','cover');
   await click('strobe');emit(24);
   hits=[];
   events[0].rate=1;events[0].loop=true;events[0].position=72.48;emit(100);
   events[0].position=72.01;emit(50);
   ck(current().lastWrap===ms&&loopPeriod(current())===.5&&signalFor(current(),ms).wrap>.8,'half-second loop');
   const sleeve=artSet(artworkFor(current())).colors.primary;
   ck(hits.length===1&&hits[0].color===sleeve&&hits[0].ms===92,'single primary flash on real return');
   tick(18);tick(18);
   ck(hits.length===1,'duplicate frame must not flash again');
   choose('colorMode','theme');
   for(const [beats,span,width] of [[.5,.25,80],[.25,.125,40],[.125,.0625,20]]){
     events[0].beats=beats;
     events[0].position=72+span-.012;emit(span*1000-25);
     events[0].position=72.004;emit(25);
     ck(hits.at(-1).ms===width&&hits.at(-1).time===ms&&hits.at(-1).color===sleeve,'follow loop length '+span);
   }
   // A DJ halves a loop *on* the return, before the first position
   // of the new cycle arrives. There must be one hit, never zero or two.
   events[0].bounds=true;events[0].beats=1;
   for(const beats of [.5,.25,.125]){
     const oldLength=.5*events[0].beats;
     events[0].position=72+oldLength-.021;emit(68);
     const before=hits.length;
     events[0].beats=beats;events[0].position=72.004;emit(25);
     ck(hits.length===before+1&&hits.at(-1).ms===beats*160,'missed the downbeat on loop halving '+beats);
     tick(17);ck(hits.length===before+1,'duplicate resize hit');
   }
   const count=hits.length;
   events[0].beats=.0625;
   events[0].position=42;emit(35);
   ck(hits.length===count,'seeking is not a return');
   events[0].rate=0;events[0].position=41.95;emit(35);
   events[0].rate=1;$('#fx').click();
   events[0].position=42.055;emit(35);events[0].position=42.003;emit(25);
   $('#fx').click();tick(18);
   ck(hits.length===count,'pause, effects off and stale returns');
   ck(!(await small()).strobe&&!prefs.strobeEnabled,'no re-arming via master');
   events[0].loop=false;events[0].beats=1;emit(50);
   choose('colorMode','cover');
   ck(!current().loop&&signalFor(current(),ms).wrap===0,'loop exit');
   choose('back','album');
   events.push(baseRow(2),baseRow(3));events[2].rate=events[3].rate=0;
   emit(55,true);await wait(45);
   allTracks().slice(2).forEach(seed);emit();
   ck((await small()).decks.length===4&&$$('#deckbar button').length===4,'four decks');
   await click('track3');await which(3,'D lock',3);
   await click('track2');await which(2,'C lock',2);
   await click('auto');await which(0,'auto from C');
   events[2].rate=1;events[3].rate=1;emit();
   if(!djay)ck((await small()).decks.every(d=>d.share<0)&&!seratoPairReady(),'no fake C/D percentages');
   await wait(70);
   events.splice(2);
   if(djay)receive('osc',[['/djay/turntable3/song/loaded',0],['/djay/turntable4/song/loaded',0]]);
   emit();ck((await small()).decks.length===2,'remove empty decks');
   // Old async responses must not insert stale art or change a replacement.
   const outgoing=current(),oldArt=outgoing.artId,oldMedia=outgoing.mediaToken;
   const prevAction=await small();
   choose('stillMode','vinyl');$('#hold').click();emit();await checkStill('vinyl');
   const standbyAngle=(await output()).rotate;
   await wait(240);
   ck((await output()).rotate!==standbyAngle,'standby vinyl stopped while covered');
   await request('outputVisibility',{open:false});
   const parked=(await output()).rotate;
   await wait(135);
   ck((await output()).rotate===parked,'closed output still drawing');
   await request('outputVisibility',{open:true});
   await wait(95);
   ck((await output()).rotate!==parked,'reopened output stopped');
   events[0].entryID-=500;events[0].title='New cover';events[0].position=33;
   emit(40,true);await wait(80);emit();
   receive('media',{token:oldMedia,done:true,found:true,cover:imgs[0]});
   ck(current().title==='New cover'&&!current().cover,'old artwork leaked');
   seed(current());setCover(current(),imgs[2]);emit();
   receive('miniAction',{name:'advance',i:prevAction.active,token:prevAction.token});
   ck(current().offset===0&&current().artId!==oldArt&&current().cover===imgs[2],'replacement race');
   await checkStill('vinyl');
   choose('stillMode','static');$('#hold').click();emit();
   ck(!(await output()).standby&&(await output()).title==='New cover','resume with current metadata');
   events[0].entryID--;events[0].title=names[0];emit(40,true);await wait(75);seed(current());emit();
   await which(0,'replacement');
   const rows=current().rows;
   current().rows=[];current().state='none';tick();
   const missing=await small();ck(missing.canFind&&!missing.canAdjust&&!missing.isLyric,'search entry');
   current().rows=rows;tick();
   ck((await small()).line===words[0],'restored lyric');
   if(djay){
     tick(3250);
     const lost=await small();ck(!lost.connected&&!lost.canAdjust&&!lost.isLyric&&lost.decks.every(d=>!d.playing&&d.time==='--:--'),'djay loss');
   }else{
     tick(1300);const lost=await small();
     ck(!lost.canAdjust&&!lost.isLyric&&lost.active===0&&!(await output()).text,'Remote stale clock');
     receive('seratoRemote',{state:'searching',tracks:[]});tick();
     ck(!(await small()).connected&&!stMixer&&!(await small()).decks.length,'Remote loss');
   }
   ck((await output()).standby&&!standbyDesk.manual,'automatic standby on signal loss');
   emit(45,true);await wait(80);if(!current().rows.length)seed(current());
   emit();await which(0,'recovery');
   $('#lang').click();emit();
   ck(!(await small()).zh&&$('#mini span').textContent==='Mini','English');
   await small();await wait(70);
   ck($('header').scrollWidth<=$('header').clientWidth+1,'English header overflows');
   $('#lang').click();emit();
   ck((await small()).zh&&$('#mini span').textContent==='浮窗','Chinese');
   await click('expand');
   ck(!miniVisible&&stage.open,'restore control or stage state');
   const before=current().offset;
   receive('miniAction',{name:'advance',i:current().i,token:miniToken(current())});ck(current().offset===before,'hidden action');
   note('PASS '+label+' cueing, jog both ways, loop, four decks, replacement, lost signal and recovery, language, restore · '+n);

 }
 return 'PASS '+n+' controls and sources, preview '+previewWorks;
}catch(e){return 'FAIL '+String(e)+' '+e.stack}
