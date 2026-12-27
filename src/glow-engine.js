'use strict';
// GLOW renders the resolved stage scenes, never a second genre/random draw.
// Pixel 0 is the first protocol address. Orientation is applied exactly once,
// after compositing, so a reversal also works in the middle of a transition.
const GlowEngine=(()=>{
  const count=20, tau=Math.PI*2, black=[0,0,0], white=[255,255,255];
  const sat=x=>Math.max(0,Math.min(1,+x||0)), wrap=x=>x-Math.floor(x);
  const wave=t=>.5+.5*Math.cos(t*tau);
  const rand=x=>wrap(Math.sin(x*12.9898+78.233)*43758.5453);
  const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
  const gain=(a,k)=>a.map(v=>Math.min(255,v*k));
  const color=h=>/^#[a-f0-9]{6}$/i.test(h)?[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)):null;
  const hex=c=>'#'+c.map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('');
  const light=c=>Math.max(...c);
  const radiant=(c,floor)=>light(c)>0?gain(c,Math.max(1,floor/light(c))):[floor,floor,floor];
  const ring=(x,head)=>Math.abs(wrap(x-head+.5)-.5);
  const sample=f=>Array.from({length:count},(_,i)=>f(i,(i+.5)/count));
  const overlay=(a,b,k)=>k<=0?a:k>=1?b:a.map((v,i)=>mix(v,b[i],k));
  const specs={
    static:['脉冲扫描|Pulse scan','#ff291a','#c60931','#ff9459'],
    ascii:['字符跳码|Bit shift','#00f5ae','#0473df','#bafa6c'],
    mesh:['多点星爆|Starbursts','#32d9fa','#3436d2','#da66ff'],
    warp:['向心加速|Gravity well','#787aff','#2c18db','#63fff5'],
    tunnel:['光速扩散|Light speed','#13c8ff','#0920b9','#fa76d7'],
    psy:['万花镜像|Kaleidoscope','#da00f8','#16ffba','#b0ff28'],
    trance:['双向潮汐|Twin tides','#8999ff','#f470c1','#4cfff5'],
    bubble:['上升气泡|Rising bubbles','#ff6fcf','#943aff','#88ecff'],
    crush:['双重心跳|Double heartbeat','#ff407f','#ab134b','#ffb3d0'],
    peach:['渐变呼吸|Soft bloom','#ffc69d','#fd745e','#fff0c5'],
    jelly:['交错跳拍|Disco bounce','#c37aff','#fc449e','#57f9f0'],
    vinyl:['唱片追光|Platter chase','#ff4138','#7227ef','#fff2ac'],
    album:['封面分色|Sleeve colors','#ff5631','#821857','#ffaa55'],
    custom:['画面取色|Image wash','#668aff','#4d2086','#ff98ce'],
    black:['熄灯|Lights out','#000000','#000000','#000000']
  };
  function palette(s){
    const def=specs[s.mode]||specs.static, set=s.artColors;
    const main=color(set?.primary)||color(s.palette?.[0])||color(def[1]);
    const other=color(set?.secondary)||color(s.palette?.[1])||color(def[2]);
    const accent=color(set?.accent)||color(s.palette?.[2])||color(def[3]);
    return [radiant(main,145),radiant(other,105),radiant(accent,185)];
  }
  // Use the same deck time as the strobe analyzer. A source beat is the unit
  // of distance, so a tempo edit changes the rate without multiplying pitch
  // twice. A cue or a scratch can deliberately move the head backwards.
  class BeatGrid {
    constructor(){ this.history=new Map() }
    clear(){ this.history.clear() }
    read(deck, value, ms, helpers) {
      const key=value.track, prev=this.history.get(deck.i);
      const tempo=Number(deck.base||deck.bpm)||0;
      const playing=!!value.playing, scratch=value.scratch>.015;
      const time=playing&&!scratch?helpers.time(deck,ms):Number(deck.time)||0;
      const point=scratch&&tempo?{kind:'tempo',beat:time*tempo/60}:helpers.beat(deck,ms,time);
      const age=prev?ms-prev.stamp:0,step=prev?time-prev.time:0;
      const wrapped=!!(prev&&deck.loop&&deck.lastWrap&&deck.lastWrap!==prev.wrap);
      const jump=!prev||prev.key!==key||age<0||age>300||scratch||!playing||
        (!wrapped&&(step<-.025||step>Math.max(.15,age*.003+.045)||prev.cue!==deck.cueAt));
      let beat=helpers.position(deck,point,prev,step,age,jump,wrapped);
      if(!playing&&!scratch&&prev&&prev.key===key&&Math.abs(step)<.0001)beat=prev.beat;
      if(!Number.isFinite(beat))beat=null;
      this.history.set(deck.i,{key,stamp:ms,time,kind:point?.kind,beat,wrap:deck.lastWrap,cue:deck.cueAt});
      return beat;
    }
  }
  function position(s){
    if(Number.isFinite(s.stripBeat))return s.stripBeat;
    if(s.bpm>0&&Number.isFinite(s.time))return s.time*(s.base||s.bpm)/60;
    return (s.travel??s.time??0)*1.85;
  }
  // In motion a moving band and the dark space behind it require at most
  // two acknowledged color writes. Every zone remains independently addressed.
  // No matter how short the gap, darkness is an RGB value, never a power cycle.
  function liveScene(s,design,direction,rate) {
    const [main,second,accent]=palette(s);
    const b=position(s), cycle=b*rate, head=wrap(cycle), tick=Math.floor(cycle);
    const phase=wrap(b), quarter=Math.floor(4*b+1e-6);
    const strength=sat((design.intensity??100)*.01);
    const low=Math.max(sat(s.kick),sat(s.wrap),sat(s.cue))*strength;
    const high=sat(s.attack)*strength, energy=sat(s.energy);
    const impact=Math.max(low,high*.7), seed=(s.seed||0)%9829;
    const dir=s.scratchDir<0&&s.scratch>.01?-1:1;
    const inks=[main,accent,main,second];
    const tone=inks[((tick%4)+4)%4];
    let lit=high>.74?accent:low>.7?main:tone;
    const width=.17+.075*energy+.15*impact;
    const band=(x,h=head,w=width)=>wrap((h-x)*dir)<w;
    const mirror=x=>Math.abs(2*x-1);
    const spray=(x,h,n=3)=>Math.abs(Math.abs(wrap(x*n)-.5)-h*.5)<.104+impact*.07;
    let mask;
    switch(s.mode){
      case 'static':
        mask=(i,x)=>band(x)||low>.64&&band(x,wrap(head+.5),.14);break;
      case 'ascii':{
        const n=Math.floor(cycle*6);
        mask=i=>rand((i+1)*31+seed+17*n)>.69-.24*high-.16*low||
          (i+Math.abs(n))%10===0;break;
      }
      case 'mesh':{
        const points=[0,1,2].map(j=>(j+.17+.66*rand(seed+17*tick+9*j))/3);
        mask=(i,x)=>points.some(c=>Math.abs(ring(x,c)-head*.207)<.046+.027*high);break;
      }
      case 'warp':
        mask=(i,x)=>band(1-mirror(x)**.72,head,width+.046);break;
      case 'tunnel':
        mask=(i,x)=>band(mirror(x),head,width+.07);break;
      case 'psy':
        mask=(i,x)=>band(wrap(2.35*mirror(x)+.05*Math.sin(i*.55)),head,.37+.20*impact);break;
      case 'trance':
        mask=(i,x)=>band(x,head,.18+.07*impact)||band(1-x,wrap(head+.18),.19+.08*high);break;
      case 'bubble':
        mask=(i,x)=>ring(x,head)<.095||ring(x,wrap(cycle*.5+.24))<.075+high*.048||
          ring(x,wrap(cycle*1.5+.56))<.05;break;
      case 'crush':{
        const p=wrap(cycle);
        const beat=Math.max((1-p)**5,.83*(1-wrap(p-.32))**6,low);
        lit=beat>.5?accent:main;
        mask=(i,x)=>mirror(x)<.11+beat*.89;break;
      }
      case 'peach':
        lit=wrap(cycle*.5)<.5?accent:main;
        mask=(i,x)=>Math.abs(mirror(x)-(.1+.72*wave(head+.5)))<.28+.10*impact;break;
      case 'jelly':
        mask=i=>((Math.floor(i/2)+Math.floor(cycle*4))%3+3)%3===0||
          high>.65&&i%2===Math.abs(tick%2);break;
      case 'vinyl':
        mask=(i,x)=>band(x,head,width+.025)||band(x,wrap(head+.5),.065+.06*high);break;
      case 'album':
        lit=tick%2?second:main;
        mask=(i,x)=>(tick%2?1-x:x)<.32+.57*(1-head)+.10*low;break;
      case 'custom':
        mask=(i,x)=>band(wrap(x*2),head,.3+.27*impact);break;
      default:mask=()=>true;
    }
    switch(direction){
      case 'up':mask=(i,x)=>band(x);break;
      case 'down':mask=(i,x)=>band(1-x);break;
      case 'in':mask=(i,x)=>band(1-mirror(x),head,width+.055);break;
      case 'out':mask=(i,x)=>band(mirror(x),head,width+.055);break;
      case 'burst':mask=(i,x)=>spray(x,head);break;
    }
    // A 150 BPM quarter-beat chase can line up exactly with a 50 ms
    // command cadence. Keep the fast head and add a quieter moving marker
    // that traverses the strip three times per bar. It shares the lit
    // color, so the extra motion costs no additional Bluetooth writes.
    if(rate>=2&&s.bpm*rate>=280){
      const guide=wrap(b*.75-.14), fast=mask;
      const lane=direction!=='theme'?direction:
        ({warp:'in',tunnel:'out',psy:'out',trance:'in',crush:'out',peach:'out',mesh:'burst'}[s.mode]||'up');
      const anchor=lane==='burst'?(i,x)=>spray(x,guide):
        (i,x)=>band(lane==='in'?1-mirror(x):lane==='out'?mirror(x):lane==='down'?1-x:x,guide,.104);
      mask=(i,x)=>fast(i,x)||anchor(i,x);
    }
    // Change accent at the beat, add live kicks and hats above the moving
    // shape, and leave a clean, genuinely black rest before the next downbeat.
    const meter=sat(s.level), down=phase<.13;
    const emphasis=down||impact>.66||s.wrap>.35||s.cue>.55;
    const rest=s.bpm>0&&phase>=.855&&strength>.36&&!s.scratch&&impact<.81;
    const tint=emphasis?mix(lit,white,.12+.21*high):lit;
    const peak=radiant(tint,255);
    const rgb=gain(peak,emphasis?1:.68+.32*Math.round(Math.max(energy,meter,impact)*3)/3);
    if(rest)return sample(()=>black);
    const gated=direction==='theme'&&s.mode!=='vinyl'&&s.bpm>0&&!s.scratch;
    const punch=gated&&(s.wrap>.72||s.cue>.86||low>.87&&phase<.155);
    const hot=gated&&high>.78&&quarter%2!==0;
    return sample((i,x)=>punch||mask(i,x)||hot&&(i+quarter)%3===0?rgb:black);
  }
  function scene(s,design,direction='theme',rate=1){
    const mode=s.mode||'static';
    if(mode==='black')return sample(()=>black);
    const run=design.fx!==false&&(design.intensity??100)>0;
    if(run&&(s.playing||s.scratch>.015)){
      const active=liveScene(s,design,direction,rate);
      if(design.intensity>=60||design.intensity==null)return active;
      const dim=scene(s,{fx:false,intensity:0},direction);
      return overlay(dim,active,sat(design.intensity/60));
    }
    const [main,second,accent]=palette(s);
    const t=run?(s.travel??s.time??0):0;
    // Standby breathes without the beat grid or any high-contrast gates.
    // At a paused deck the image stays still at its transport position.
    const slow=s.track==='standby';
    if(slow&&run){
      const move={...s,playing:true,stripBeat:t*.35,bpm:0,seed:17};
      const shapes=liveScene(move,{fx:true,intensity:100},direction,1);
      return shapes.map((c,i)=>mix(gain(second,.18),light(c)?c:main,
        (.25+.18*wave(i*.056-t*.18))+(light(c)?.42:0)));
    }
    const anchor=run?wrap(position(s)):0;
    return sample((i,x)=>{
      const pos=wrap((direction==='down'?1-x:x)-anchor);
      return pos<.18?gain(accent,.72):pos<.53?gain(main,.57):pos<.8?gain(second,.46):gain(second,.1);
    });
  }

  // Two overlapping backgrounds can temporarily create up to 16 colors.
  // Reduce only at the output boundary, retaining the brightest highlights.
  function pack(colors){
    const encoded=colors.map(hex);
    if(new Set(encoded).size<=4)return encoded;
    const d2=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
    const leaders=[colors.reduce((a,b)=>light(a)>light(b)?a:b)];
    while(leaders.length<4){
      let best=-1,point;
      for(const c of colors){
        const dist=Math.min(...leaders.map(l=>d2(l,c)));
        if(dist>best){best=dist;point=c}
      }
      leaders.push(point);
    }
    const classes=colors.map(c=>{
      const dist=leaders.map(v=>d2(c,v));
      return dist.indexOf(Math.min(...dist));
    });
    const groups=leaders.map((l,j)=>{
      const members=colors.filter((_,i)=>classes[i]===j);
      return hex(members.length?l.map((_,i)=>members.reduce((s,c)=>s+c[i],0)/members.length):l);
    });
    return classes.map(u=>groups[u]);
  }
  function compose(a,b,exclusion,share,strength){
    const t=sat(share);
    if(exclusion){
      const excluded=a.map((v,i)=>v.map((c,j)=>c+b[i][j]-2*c*b[i][j]/255));
      return overlay(t>.5?b:a,excluded,2*Math.min(t,1-t));
    }
    const amount=1+strength*(4*t*(1-t))**2;
    const merged=overlay(a,b,t);
    return amount>1?merged.map(v=>gain(v,amount)):merged;
  }
  function stillScene(view){
    const time=5.125+Math.max(0,view.age||0)*.001;
    return {mode:view.mode,track:'standby',time,seed:17,travel:time,clock:time,
      flow:time*.54,flight:time*3.88,artColors:view.colors};
  }
  const Clock=typeof module!=='undefined'&&module.exports?require('./timeline.js'):globalThis.SceneTimeline;
  class StripSurface{
    clear(){this.id=this.mode=this.track=this.view=null;this.weight=0;this.amount=0}
    render(view){this.view=view;this.id=view.id;this.track=view.track;this.mode=view.mode}
    coverMix(amount){this.amount=amount}
  }
  function view(s,d,o){
    const art=!!s.artId&&!d.privacy,custom=o.source?.custom!==false;
    const mode=(s.mode==='custom'&&!custom||s.mode==='album'&&o.source&&!art)?'static':s.mode;
    return {...s,mode,id:s.track+'|'+mode,art,hasSong:true,custom:mode==='custom'?o.custom:null};
  }
  class Renderer{
    constructor(){
      this.clock=new Clock([new StripSurface(),new StripSurface()]);
      this.clear();
    }
    get cover(){return this.clock.cover}
    clear(){
      this.clock.reset();this.last=0;this.flash=null;this.onset=null;this.privacy=null;
    }
    // Remember even a one-tick loop return between two BLE frames.
    pulse(p){
      const hit=p.light;
      if(!hit&&!p.loopFlash||p.blackout||p.standby)return;
      const amount=Math.max(sat(hit?.flash),sat(hit?.treble),sat(hit?.snap),p.loopFlash?1:0);
      if(!amount)return;
      this.flash={stamp:p.stamp,tint:hit?.tint||p.loopFlash?.color,amount,
        width:Math.max(42,Math.min(78,hit?.width||p.loopFlash?.ms||55)),track:p.track};
    }
    // Independent GLOW accents use the actual transient envelope. A sustained
    // high level is not a stream of new hits. This also works without a BPM.
    detectHit(s,p,ms){
      const prev=this.onset?.track===s.track?this.onset:null;
      const hat=sat(s.attack),kick=sat(s.kick),wrap=sat(s.wrap);
      this.onset={track:s.track,hat,kick,wrap};
      const low=kick>.71&&kick-(prev?.kick||0)>.24;
      const high=hat>.68&&hat-(prev?.hat||0)>.24;
      const loop=wrap>.6&&wrap-(prev?.wrap||0)>.24;
      if(!(low||high||loop))return;
      const ink=palette(s)[high&&!low?2:0];
      this.flash={stamp:ms,tint:low&&high?'white':hex(radiant(ink,255)),amount:1,
        width:high?44:54,track:p.track,local:true};
    }
    render(p,d,options={},still=null){
      const ms=p.stamp||0;
      if(ms<this.last||ms-this.last>900){
        const hit=this.flash;
        this.clear();
        if(hit&&ms>=hit.stamp&&ms-hit.stamp<=hit.width)this.flash=hit;
      }
      this.last=ms;
      const direct=options.direction||'theme';
      const rate=[.5,1,2,4].includes(options.rate)?options.rate:1;
      const moving=d.fx!==false&&d.intensity>0;
      const source=options.source||{};
      const {track,playing,time,loop,clock,travel,flow,flight,bpm,phase,energy,level,kick,attack,
        scratch,scratchDir,wrap:turn,cue,fade}=p;
      const lead=still?stillScene(still):view({track,slot:source.slot,artId:source.artId,playing,time,loop,stripBeat:p.stripBeat,base:p.base,
        clock,travel,flow,flight,bpm,phase,energy,level,kick,attack,scratch,scratchDir,wrap:turn,cue,fade,
        mode:d.back,seed:d.seed,artColors:d.artColors,palette:d.palette},d,options);
      const pair=(!still&&moving&&d.mixFX!=='off'&&p.blend?.scenes?.length===2)?p.blend.scenes:null;
      const dual=pair&&pair[0].track!==pair[1].track&&pair.every(s=>
        (s.mode!=='black'||d.mixCovers)&&(!p.loaded||p.loaded[s.slot]===s.track)&&
        (s.mode!=='album'||s.artId&&!d.privacy));
      const duo=dual?pair.map(s=>view(s,d,options)):null;
      const modes=duo?duo.map(s=>s.mode):[lead.mode];
      if(d.privacy&&!this.privacy)this.clock.reset();
      this.privacy=d.privacy;
      if(still||p.blackout)this.clock.reset();
      else this.clock.update(duo?.find(v=>v.slot===lead.slot)||lead,duo,p,d);
      if(p.blackout||modes.every(m=>m==='black')&&this.cover===0&&!duo){
        this.flash=null;this.onset=null;
        return {mode:'off',pixels:sample(()=>'#000000'),modes};
      }
      let pixels;
      if(still){
        pixels=scene(lead,{fx:true,intensity:100},direct).map(c=>gain(c,sat((still.light??72)*.01)));
      }else{
        const draw=layer=>{
          const s=layer.view;
          const base=scene(s.custom?{...s,artColors:s.custom}:s,d,direct,rate);
          // During a manual Album transition the layer weights already
          // express the amount. Never count that bridge a second time.
          if(this.cover<=0||!s.art)return base;
          return overlay(base,scene({...s,mode:'album'},d,direct,rate),layer.amount);
        };
        const [a,b]=this.clock.layers;
        pixels=a.weight<=0?draw(b):b.weight<=0?draw(a):
          compose(draw(a),draw(b),this.clock.exclusion,b.weight,this.clock.strength);
      }
      let edge=false;
      const pulsing=!still&&moving&&(playing||duo?.some(v=>v.playing))&&p.mix!==0;
      const src=duo?this.clock.dominant().view:lead;
      const local=pulsing&&options.burst&&src?.playing&&src.mode!=='black'&&!src.scratch;
      if(local&&!d.strobeEnabled)this.detectHit(src,p,ms);
      else this.onset=null;
      const effect=this.flash, elapsed=effect?ms-effect.stamp:Infinity;
      const hasFlash=pulsing&&effect&&effect.track===p.track&&options.burst!==false&&elapsed>=0&&
        (effect.local?local&&!d.strobeEnabled:d.strobeEnabled);
      if(hasFlash&&elapsed<=effect.width){
        const dim=effect.tint==='black'||effect.tint==='contrast'&&['trance','peach'].includes(lead.mode);
        const high=dim?black:color(effect.tint)||white;
        const tint=effect.amount>=.5?high:gain(high,.42+effect.amount);
        pixels=sample(()=>tint);edge=true;
      }else if(hasFlash&&elapsed<=effect.width+42&&effect.amount>=.38){
        pixels=sample(()=>black);edge=true;
      }else{
        this.flash=null;
        if(local&&src.bpm>0){
          const b=position(src), sub=src.attack>.68||src.wrap>.3||src.loop||Math.floor(b)%4===3?4:2;
          const phase=wrap(b*sub), n=Math.floor(b*sub);
          const [primary,,accent]=palette(src);
          // Hold a hard dark interval between hits, including consecutive hats.
          if(phase>=.55){ pixels=sample(()=>black);edge=true }
          else if(n%sub===0||src.kick>.62||src.wrap>.3||src.attack>.68){
            pixels=sample(()=>n%sub===0?white:radiant(n%2?accent:primary,255));edge=true;
          }
        }
      }
      if(!still&&p.mix!=null&&p.mix<1)pixels=pixels.map(c=>gain(c,sat(p.mix)));
      const packed=pack(pixels);
      if(options.reverse)packed.reverse();
      const uniform=packed.every(c=>c===packed[0]);
      return {mode:'zones',pixels:packed,modes,edge:edge||uniform&&(pulsing||packed[0]==='#000000')};
    }
  }
  return {Renderer,BeatGrid,count,specs,scene,pack,compose};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=GlowEngine;
