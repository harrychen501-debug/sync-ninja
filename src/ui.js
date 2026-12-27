'use strict';
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const assign=(el,v)=>{if(el.textContent!==v)el.textContent=v};
const icons={
 hold:'<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M10 9v6m4-6v6" stroke-width="2.4"/>',
 bolt:'<path d="M14.2 2 4.5 13.5h6.4L9.8 22l9.7-12h-6.4z" fill="currentColor"/>',
 mini:'<rect x="2" y="4" width="20" height="16" rx="3"/><rect x="11" y="11" width="8" height="6" rx="1" fill="currentColor" stroke="none"/>',
 monitor:'<rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8m-4-3v3"/>',
 search:'<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
 sliders:'<path d="M4 7h3m6 0h7M4 17h7m6 0h3"/><circle cx="10" cy="7" r="3"/><circle cx="14" cy="17" r="3"/>',
 full:'<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>',
 close:'<path d="m6 6 12 12m0-12L6 18"/>',
 play:'<path d="M6 4v16l13-8Z"/>',
 pause:'<rect x="5" y="4" width="4" height="16" rx=".7"/><rect x="15" y="4" width="4" height="16" rx=".7"/>',
 mute:'<path d="M3 9h4l5-5v16l-5-5H3Zm13 1 5 5m0-5-5 5"/>',
 sound:'<path d="M3 9h4l5-5v16l-5-5H3Zm13-1q4 4 0 8m3-11q6 7 0 14"/>',
 clean:'<rect width="19" height="15" x="2.5" y="4.5" rx="2"/><path d="M7 10h10m-7 4h4"/>',
 back:'<path d="M20 12H4m6-6-6 6 6 6"/>',
 open:'<path d="M3 18V5h7l2 2h8v3M3 19h16l3-8H6Z"/>',
 radio:'<circle cx="12" cy="12" r="2"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4m8.4-8.4a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>'
};
function icon(el,name){
  el.querySelector('svg')?.remove();
  el.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 24 24" aria-hidden="true">'+icons[name]+'</svg>');
}
Object.assign(icons,{
 gear:'<circle cx="12" cy="12" r="3.4"/><path d="M9.5 2h5l.7 2.6 1.9.9 2.5-.8 2.4 4.2-1.9 1.9v2.4l1.9 1.9-2.4 4.2-2.5-.8-1.9.9-.7 2.6h-5l-.7-2.6-1.9-.9-2.5.8L2 15.1l1.9-1.9v-2.4L2 8.9l2.4-4.2 2.5.8 1.9-.9Z"/>',
 down:'<path d="m5 9 7 7 7-7"/>',arrow:'<path d="M3 12h18m-6-6 6 6-6 6"/>',plus:'<path d="M4 12h16M12 4v16"/>',
 spark:'<path d="M10.2 3c.9 6 2.1 8.2 8.2 9.6-6.1.6-7.5 3.4-8.2 9.2-.8-5.8-2.3-8-8.2-9.2C8 11.1 9.3 9.3 10.2 3ZM19 2v6m-3-3h6"/>',
 folder:icons.open,copy:'<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M16 5q0-2-2-2H5Q3 3 3 5v9q0 2 2 2"/>',
 text:'<rect x="2" y="4" width="20" height="16" rx="4"/><path d="M6 9h12M6 14h8"/>',
 lock:'<rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V6a5 5 0 0 1 10 0v4"/>',
 unlock:'<rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V6a5 5 0 0 1 10 0"/>'
});
$$('[data-ico]').forEach(el=>icon(el,el.dataset.ico));
const prefs={lang:'zh',back:'static',style:'flow',size:100,zhFont:'PingFang SC',zhFontVersion:1,enFont:'Space Grotesk',sung:'#ffffff',current:'#ff3028',upcoming:'#b1b3ba',
  strobeEnabled:false,strobeMode:'auto',strobeColor:'contrast',strobeEvery:'1',strobeLow:100,strobeHigh:100,
  showLyrics:true,trackInfo:false,privacy:false,lyricFX:'auto',mixFX:'fade',mixCovers:false,mixVersion:2,mixSource:'level',fx:true,intensity:100,blur:0,albumFit:false,colorMode:'cover',paletteVersion:2,manualBase:'cover',sungOpacity:42,online:true,artwork:true,clean:true,locked:false};
const t=(zh,en)=>prefs.lang==='zh'?zh:en;
const tr=s=>t(...s.split('|'));
const label=(el,text)=>{el.title=text;el.setAttribute('aria-label',text)};
let toastTimer,fonts={},custom='',customPalette=null,customRev=0,fontRev=0;
function toast(msg){clearTimeout(toastTimer);assign($('#toast'),msg);$('#toast').style.opacity=1;toastTimer=setTimeout(()=>$('#toast').style.opacity=0,2450)}
function save(){request('pref',{value:JSON.stringify(prefs)})}
function localized(){
  document.documentElement.lang=t('zh-Hans','en');
  for(const el of $$('[data-t]'))assign(el,tr(el.dataset.t));
  for(const el of $$('[data-tip]'))label(el,tr(el.dataset.tip));
  assign($('#lang'),t('中 / EN','EN / 中'));
  $('#qTitle').placeholder=t('歌名','Song title');$('#qArtist').placeholder=t('艺人','Artist');
  command('locale',{lang:prefs.lang});
  fillFonts();drawColors();applyPrefs();reportStage();renderUpdate();standbyDesk.localize();glowDesk.localize();lastStats=-1000;
}
const fontChoices={zhFont:[['PingFang SC','苹方黑体','PingFang SC'],['Smiley Sans','得意黑','Smiley Sans'],['Noto Sans CJK TC','Noto 黑体 · 繁','Noto Sans TC'],['Noto Serif CJK TC','Noto 宋体 · 繁','Noto Serif TC'],['Songti SC','宋体','Songti'],['Kaiti SC','楷体','Kaiti'],['Hiragino Sans GB','冬青黑体','Hiragino Sans']],
  enFont:[['Space Grotesk'],['Oswald'],['Helvetica Neue'],['Avenir Next'],['Futura'],['Georgia'],['Menlo']]};
function fillFonts(){
  for(const [k,list] of Object.entries(fontChoices)){
    const sel=$('#'+k);sel.replaceChildren();
    for(const [name,zh,en] of list)sel.add(new Option(zh?t(zh,en):name,name));
    for(const [key,label] of Object.entries(fonts))sel.add(new Option(label,key));
    if(!Array.from(sel.options).some(o=>o.value===prefs[k]))prefs[k]=list[0][0];
    sel.value=prefs[k];
  }
  $('#manageFont').hidden=!Object.keys(fonts).length;
}
const loaded=new Map();
async function ensureFont(key,force=false){
  if(!fonts[key]||(!force&&loaded.has(key)))return;
  if(!loaded.has(key))loaded.set(key,request('loadFont',{key}).then(async data=>{
    if(!data)throw Error();
    const face=new FontFace(key,'url(data:font/ttf;base64,'+data+')');await face.load();
    return data;
  }));
  try{const data=await loaded.get(key);fontRev++;broadcast({font:{key,data}})}
  catch{loaded.delete(key);toast(t('字体文件无法读取','Unable to load font'));return false}
  return true;
}
function reloadFonts(){for(const k of new Set([prefs.zhFont,prefs.enFont]))ensureFont(k,true)}
$('#importFont').onclick=async()=>{
  const entry=await request('addFont');if(!entry)return;
  if(entry.error)return toast(t('请选择小于 36 MB 的有效字体','Choose a valid font under 36 MB'));
  fonts[entry.key]=entry.label;
  const valid=await ensureFont(entry.key,true);
  if(valid===false){delete fonts[entry.key];request('removeFont',{key:entry.key});return}
  prefs.zhFont=prefs.enFont=entry.key;
  fillFonts();applyPrefs();save();toast(t('已添加并应用字体','Font added and applied'));
};
function listFonts(){
  $('#fontList').replaceChildren();
  for(const [key,name] of Object.entries(fonts)){
    const line=document.createElement('div');line.className='line';line.textContent=name;
    const b=document.createElement('button');b.textContent=t('移除','Remove');line.append(b);
    b.onclick=async()=>{
      await request('removeFont',{key});delete fonts[key];loaded.delete(key);
      fillFonts();applyPrefs();save();if(Object.keys(fonts).length)listFonts();else closeDrawer();
    };
    $('#fontList').append(line);
  }
}
$('#manageFont').onclick=()=>{listFonts();showDrawer('fontManager')};
// "sung" is the echo ink. Only the previous line uses sungOpacity.
const tones={current:'当前|Current',upcoming:'待唱|Next',sung:'残影|Echo'};
const coverMode=()=>liveTheme==='album'||liveTheme==='vinyl';
let liveInk=null;
function selectedInk(){
  return prefs.colorMode==='auto'&&liveInk?liveInk:displayInk(current());
}
function chooseColor(key,color){
  const inks=manualInk();
  if(prefs.colorMode!=='manual'){
    // Preserve the two untouched swatches when starting from an automatic palette.
    prefs.manualBase=prefs.colorMode;Object.assign(inks,selectedInk());
    prefs.colorMode='manual';
  }
  inks[key]=color;applyPrefs();save();
}
function swatch(key){
  const button=document.createElement('button');
  button.onclick=()=>chooseColor(key,button.dataset.color);
  return button;
}
function showColors(){
  const d=current(),set=visibleSet(d),style=lyricStyleFor(d);
  if(prefs.colorMode!=='auto'||!prefs.showLyrics||!d.rows?.length)liveInk=null;
  const tonesNow=liveInk||displayInk(d,set,style);
  const art=colorBase()==='cover'?set?.colors:null;
  $('#autoRow').hidden=$('#colors').hidden=$('#palette').hidden=false;
  $('#classicInk').hidden=style!=='ktv'||['manual','auto'].includes(prefs.colorMode)||!!art;
  $('#currentStyle').hidden=!automaticStyle();
  if(automaticStyle())assign($('#currentStyle'),$('#style option[value="'+style+'"]').textContent);
  $$('.trio i').forEach((el,i)=>el.style.backgroundColor=tonesNow[Object.keys(tones)[i]]);
  // Use the automatic inks for the presets. The additional cover samples
  // below them only change a lyric role when the user picks one.
  const choice=prefs.colorMode==='manual'?suggestedInk(d):tonesNow;
  const spectrum=art&&set.spectrum?.length===8?set.spectrum:[];
  const choices=[choice.current,choice.upcoming,choice.sung,
    art?(paperTheme(liveTheme)?art.shadow:art.highlight):paperTheme(liveTheme)?'#111416':'#ffffff',
    art?art.primary:paperTheme(liveTheme)?'#1245a5':'#ff3028'];
  for(const el of $$('.swatches')){
    const key=el.dataset.key,v=tonesNow[key],strip=el.querySelector('.spectrum');
    if(strip.childElementCount!==spectrum.length){
      strip.hidden=!spectrum.length;
      strip.replaceChildren(...spectrum.map(()=>swatch(key)));
    }
    const raw=prefs.colorMode==='manual'?spectrum.indexOf(v):-1;
    const selected=raw<0?choices.indexOf(v):choices.length+raw;
    el.querySelectorAll('button').forEach((b,i)=>{
      const sample=i>=choices.length;
      const color=sample?spectrum[i-choices.length]:choices[i];
      if(b.dataset.color!==color){
        b.dataset.color=color;b.style.setProperty('--chip',color);
        label(b,tr(tones[key])+' · '+(sample?t('封面取色','Cover sample')+' ':'')+color);
      }
      const active=i===selected;
      if(b.getAttribute('aria-pressed')!==String(active)){
        b.classList.toggle('active',active);
        b.setAttribute('aria-pressed',String(active));
      }
    });
    const input=el.querySelector('input');if(input.value!==v)input.value=v;
  }
}
function drawColors(){
  $('#colors').replaceChildren();
  for(const [key,word] of Object.entries(tones)){
    const row=document.createElement('div');row.className='line';row.textContent=tr(word);
    const samples=document.createElement('div');samples.className='swatches';samples.dataset.key=key;
    for(let i=0;i<5;i++)samples.append(swatch(key));
    const input=document.createElement('input');input.type='color';input.value=prefs[key];label(input,tr(word)+' · '+t('自定颜色','Custom color'));
    input.oninput=()=>chooseColor(key,input.value);samples.append(input);
    const strip=document.createElement('div');strip.className='spectrum';strip.hidden=true;
    samples.append(strip);
    row.append(samples);$('#colors').append(row);
  }
}
$('#palette').onclick=()=>{
  prefs.colorMode=prefs.manualBase='cover';prefs.sungOpacity=42;applyPrefs();save();
};
const controls=['showLyrics','trackInfo','privacy','lyricFX','mixFX','mixSource','mixCovers','size','blur','intensity','sungOpacity','style','zhFont','enFont','fx','online','artwork','clean','back','colorMode'];
const strobeControls=['strobeEnabled','strobeMode','strobeColor','strobeEvery','strobeLow','strobeHigh'];
controls.push(...strobeControls);
function restoreStrobe(){
  // Remember the look, not a live lighting cue, when a new session opens.
  prefs.strobeEnabled=false;
  for(const k of strobeControls.slice(1)){
    const el=$('#'+k);
    if(el.type==='range'){
      prefs[k]=Number.isFinite(prefs[k])?clamp(Math.round(prefs[k]),0,160):100;
    }else{
      const valid=Array.from(el.options).find(o=>o.value===String(prefs[k]));
      prefs[k]=valid?.value||(k==='strobeEvery'?'1':el.options[0].value);
    }
  }
}
function strobeControlsState(){
  const disabled=!prefs.fx||!prefs.intensity;
  const trigger=prefs.strobeMode;
  $('#strobeEnabled').disabled=disabled;
  $('#strobeSettings').hidden=!prefs.strobeEnabled;
  $('#strobeEvery').parentElement.hidden=trigger!=='beat';
  $('#strobeLow').parentElement.hidden=!['auto','bass'].includes(trigger);
  $('#strobeHigh').parentElement.hidden=!['auto','hats'].includes(trigger);
  $('#strobeTitle').title=disabled?t('请先开启动效并调高强度','Turn on Effects and raise Intensity'):'';
}
let colorScene='';
function applyPrefs(){
  liveTheme=themeFor(current());
  // Manual ink lasts for one theme. A selected palette source follows the song.
  const scene=prefs.back+'/'+liveTheme;
  if(colorScene && colorScene!==scene && prefs.colorMode==='manual'){
    prefs.colorMode=prefs.manualBase;save()
  }
  colorScene=scene;
  for(const k of controls){
    const el=$('#'+k);
    if(el.type==='checkbox')el.checked=prefs[k];
    else el.value=prefs[k];
    if(el.type==='range'){
      el.style.setProperty('--pct',(el.value-el.min)/(el.max-el.min)*100+'%');
      assign($('#'+k+'Value'),prefs[k]+(k==='blur'?' px':'%'));
    }
  }
  strobeControlsState();
  $('#kineticNote').hidden=prefs.lyricFX!=='kinetic';
  $('#trackInfo').disabled=$('#mixCovers').disabled=prefs.privacy;
  if(prefs.privacy)$('#trackInfo').checked=$('#mixCovers').checked=false;
  label($('#titlePolicy'),prefs.privacy?t('DJ 隐私模式已开启','DJ privacy mode is on'):
    t('控制舞台上的歌名与艺人','Show track and artist on stage'));
  const continuous=['fade','add','exclusion'].includes(prefs.mixFX);
  assign($('#shareLabel'),continuous?t('混合比例','Mix ratio'):t('时长分配','Screen time'));
  showColors();
  const generated=generatedThemes.includes(liveTheme);
  $('#albumLayout').hidden=liveTheme!=='album';
  for(const b of $$('#albumLayout button')){
    const selected=(b.id==='albumFit')===prefs.albumFit;
    b.classList.toggle('active',selected);b.setAttribute('aria-pressed',String(selected))
  }
  $('#replace').hidden=prefs.back!=='custom';$('#lock').hidden=!generated;
  icon($('#lock'),prefs.locked?'lock':'unlock');$('#lock').classList.toggle('active',prefs.locked);
  label($('#lock'),prefs.locked?t('解锁构图，随歌曲变化','Unlock layout for each song'):t('锁定当前构图','Lock current layout'));
  $('#intro').classList.toggle('paper',paperTheme(liveTheme));
  lastStats=-1000;
}
for(const k of controls){
  const el=$('#'+k);
  if(el.type==='range'){
    el.oninput=()=>{
      prefs[k]=+el.value;
      if(k==='intensity'&&!prefs.intensity)stopStrobe();
      applyPrefs()
    };el.onchange=save;continue;
  }
  el.onchange=async()=>{
    const v=el.type==='checkbox'?el.checked:el.value;
    if(k==='back'&&v==='custom'&&!custom&&!await chooseImage()){el.value=prefs.back;return}
    if(k==='colorMode'&&v==='manual'&&prefs.colorMode!=='manual'){
      prefs.manualBase=prefs.colorMode;
      Object.assign(manualInk(),selectedInk());
    }
    prefs[k]=v;
    if((k==='fx'||k==='strobeEnabled')&&!v)stopStrobe();
    if(k==='strobeMode'||k==='strobeEvery'||k==='strobeColor')resetStrobe();
    if(k==='privacy')refreshArt();
    if(k==='style'&&!automaticStyle()){
      const def=({flow:['PingFang SC','Space Grotesk'],ktv:['PingFang SC','Helvetica Neue'],cut:['PingFang SC','Oswald'],slogan:['PingFang SC','Oswald'],center:['PingFang SC','Space Grotesk'],type:['PingFang SC','Helvetica Neue'],poem:['Songti SC','Georgia'],minimal:['PingFang SC','Avenir Next']})[v];
      if(!fonts[prefs.zhFont])prefs.zhFont=def[0];
      if(!fonts[prefs.enFont])prefs.enFont=def[1];
    }
    if(k==='zhFont'||k==='enFont')ensureFont(v);
    if(k==='online')for(const d of allTracks())if(d.title&&!d.rows.length)lookupLyrics(d);
    if(k==='artwork')for(const d of allTracks())if(d.title&&!d.embedded){
      if(v)onlineCover(d);else setCover(d,'');
    }
    applyPrefs();save()
  };
}
async function chooseImage(){
  const data=await request('background');if(!data)return false;
  setCustomImage(data);
  const ok=await request('store',{key:'studio-image',value:data});
  if(!ok)toast(t('自选图片未能保存','Could not save the image'));
  return true
}
for(const b of $$('#albumLayout button'))b.onclick=()=>{prefs.albumFit=b.id==='albumFit';applyPrefs();save()};
$('#replace').onclick=chooseImage;
$('#lock').onclick=()=>{const design=styleState(current());prefs.lockSeed=design.seed;prefs.locked=!prefs.locked;applyPrefs();save()};
$('#lang').onclick=()=>{prefs.lang=t('en','zh');localized();save()};
for(const k of ['type','motion','stage','glow'])$('#'+k+'Tab').onclick=()=>{
  for(const item of ['type','motion','stage','glow']){$('#'+item).hidden=item!==k;$('#'+item+'Tab').classList.toggle('active',item===k)}
  standbyDesk.inspector();
  if(k==='glow')glowDesk.localize();
  $('#inspector').scrollTop=0;lastStats=-1000;
};
