'use strict';
// GLOW renders the resolved stage scenes, never a second genre/random draw.
// Pixel 0 is the first protocol address. Orientation is applied exactly once,
// after compositing, so a reversal also works in the middle of a transition.
const GlowEngine=(()=>{
  const count=20, tau=Math.PI*2, black=[0,0,0], white=[255,255,255];
  const sat=x=>Math.max(0,Math.min(1,+x||0)), wrap=x=>x-Math.floor(x);
  const smooth=x=>{x=sat(x);return x*x*(3-2*x)};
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
  // One motion vocabulary per background. A scene maps all addresses to
  // four independently colored roles: air, tail, body and leading edge.
  function scene(s,design,direction='theme'){
    const mode=s.mode||'static';
    if(mode==='black')return sample(()=>black);
    const strength=design.fx===false?0:sat((design.intensity??100)*.01);
    const run=strength>0;
    const t=run?(s.travel??s.time??0):.64, f=run?(s.flight??t*4):2.1;
    const flow=run?s.flow??t:.83, clock=run?s.clock??t:1;
    const k=sat(s.kick)*strength,h=sat(s.attack)*strength,e=sat(s.energy)*strength;
    const loop=sat(s.wrap)*strength, cue=sat(s.cue)*strength;
    const hit=Math.max(k,loop,cue*.78);
    const seed=(s.seed||0)%9829;
    const bar=t*Math.max(.8,Math.min(3,(s.bpm||112)/60));
    const beat=run&&s.bpm&&s.phase!=null?s.phase:wrap(bar);
    const [main,second,accent]=palette(s);
    const spin=(a,b,r)=>mix(a,b,smooth(r));
    const head=spin(accent,white,.08+.35*Math.max(hit,h));
    const base=.55+.17*strength+.15*e+.36*hit;
    let ink=[gain(second,.09+.08*e),gain(second,.56+.14*e),gain(main,base),head];
    let role;
    // A narrow head is never less than one lamp. Tail width follows bass.
    const chase=(u,size=.055)=>u<size?3:u<size+.10+hit*.05?2:u<size+.27?1:0;
    const halo=(d,w)=>d<w?3:d<w*1.85?2:d<w*3.2?1:0;
    switch(mode){
      case 'static': {
        const head=wrap(t*.49+flow*.09);
        role=(i,x)=>chase(wrap(head-x),.07+.09*hit); break;
      }
      case 'ascii': {
        const tick=Math.floor(t*5+flow), phase=wrap(t*5+flow);
        ink[3]=mix(accent,white,.18+h*.7);
        role=i=>{
          const v=rand(Math.floor((i+tick)/2)*71+seed+Math.floor(tick/9)*31);
          return v>.87-.26*h&&i%2===tick%2?3:v>.64-hit*.32?2:v>.42&&phase<.73?1:0;
        }; break;
      }
      case 'mesh': {
        // Several expanding fronts with independent origins and lifetimes.
        const p=flow*.79+t*.32;
        const waves=[0,1,2].map(j=>{
          const age=wrap(p+j/3);
          return [rand(Math.floor(p+j/3)*17+j*13+seed),age*(.18+.17*e)];
        });
        role=(i,x)=>halo(Math.min(...waves.map(([o,r])=>Math.abs(Math.abs(x-o)-r))),.024+.017*h);break;
      }
      case 'warp': {
        const pos=wrap(f*.114);
        role=(i,x)=>chase(wrap(pos-(1-Math.pow(Math.abs(x*2-1),.72))),.11+.045*hit);break;
      }
      case 'tunnel': {
        const pos=wrap(f*.137);
        role=(i,x)=>chase(wrap(pos-Math.abs(x*2-1)),.118+.055*hit); break;
      }
      case 'psy': {
        const m=wave(flow*.26);
        ink=[gain(second,.17),spin(main,second,m),spin(second,accent,m),spin(accent,main,m)];
        role=(i,x)=>Math.floor(4*wrap(2.44*Math.abs(2*x-1)+t*.52+.18*Math.sin(tau*(x-.5)*4)*Math.sin(flow)));
        break;
      }
      case 'trance': {
        const a=wave(t*.27),b=wave(flow*.21);
        ink=[gain(second,.24),gain(spin(main,second,a),.56),spin(accent,main,b),spin(head,main,a)];
        role=(i,x)=>Math.min(3,Math.floor(4*(.56*wave(x-t*.29)+.44*wave(1.5*x+flow*.34)))); break;
      }
      case 'bubble': {
        const bubbles=[wrap(t*.28),wrap(.41+t*.43),wrap(.8+t*.64)];
        ink[1]=spin(second,accent,.27);
        role=(i,x)=>halo(Math.min(...bubbles.map(u=>ring(x,u))),.035+.025*hit); break;
      }
      case 'crush': {
        const pulse=Math.max(Math.pow(1-beat,4),.74*Math.pow(1-wrap(beat-.28),6),hit);
        ink=[gain(second,.17+pulse*.12),gain(second,.48+pulse*.21),gain(main,.62+pulse*.36),mix(main,white,.22+.6*pulse)];
        role=(i,x)=>halo(Math.abs(x-.5),.035+.15*pulse); break;
      }
      case 'peach': {
        const breath=.64+.25*wave(clock*.16)+.11*k;
        ink=[second,spin(second,main,.62),main,spin(main,accent,.76)].map(c=>gain(mix(c,white,.20),breath));
        role=(i,x)=>Math.min(3,Math.floor(wave(x*.56+flow*.13)*4)); break;
      }
      case 'jelly': {
        const pos=Math.floor(wrap(bar*.5)*4);
        ink[2]=spin(main,accent,beat*.72);
        role=(i,x)=>(Math.floor(i/2)+pos+(i%2===0&&h>.5?1:0))%4;break;
      }
      case 'vinyl': {
        // Same physical 200 degrees per track second as layer.js. Seeking,
        // scratching backwards and loop returns reposition the needle.
        const pos=wrap((run?(s.time||0):0)*200/360);
        role=(i,x)=>chase(wrap((s.scratchDir<0?-1:1)*(pos-x)),.062+.035*hit);break;
      }
      case 'album':
        ink=[gain(second,.47),gain(main,base*.84),gain(main,base),gain(accent,.79+h*.21)];
        role=(i,x)=>x<.15?0:x<.33?1:x<.8?2:3;break;
      case 'custom':
        ink=[second,spin(second,main,.6),main,accent].map(c=>gain(c,.72+.12*wave(t*.15)+.14*hit));
        role=(i,x)=>Math.min(3,Math.floor(x*4));break;
      default:role=()=>2;
    }
    if(direction!=='theme'){
      const lead=wrap(t*.48+flow*.1);
      if(direction==='up'||direction==='down')
        role=(i,x)=>chase(wrap(lead-(direction==='up'?x:1-x)),.063+hit*.05);
      if(direction==='in'||direction==='out')
        role=(i,x)=>chase(wrap(lead-(direction==='out'?Math.abs(2*x-1):1-Math.abs(2*x-1))),.115+.04*hit);
      if(direction==='burst')
        role=(i,x)=>halo(Math.abs(Math.abs(wrap(x*3)-.5)-lead*.5),.088+.04*h);
    }
    return sample((i,x)=>ink[role(i,x)]||ink[2]);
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
      this.clock.reset();this.last=0;this.flash=null;this.privacy=null;
    }
    // Remember even a one-tick loop return between two BLE frames.
    pulse(p){
      const hit=p.light;
      if(!hit&&!p.loopFlash||p.blackout||p.standby)return;
      const amount=Math.max(sat(hit?.flash),sat(hit?.treble),sat(hit?.snap),p.loopFlash?1:0);
      if(!amount)return;
      this.flash={stamp:p.stamp,tint:hit?.tint||p.loopFlash?.color,amount,
        width:Math.max(62,Math.min(124,hit?.width||p.loopFlash?.ms||80)),track:p.track};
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
      const moving=d.fx!==false&&d.intensity>0;
      const source=options.source||{};
      const {track,playing,time,loop,clock,travel,flow,flight,bpm,phase,energy,level,kick,attack,
        scratch,scratchDir,wrap:turn,cue,fade}=p;
      const lead=still?stillScene(still):view({track,slot:source.slot,artId:source.artId,playing,time,loop,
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
        this.flash=null;
        return {mode:'off',pixels:sample(()=>'#000000'),modes};
      }
      let pixels;
      if(still){
        pixels=scene(lead,{fx:true,intensity:100},direct).map(c=>gain(c,sat((still.light??72)*.01)));
      }else{
        const draw=layer=>{
          const s=layer.view;
          const base=scene(s.custom?{...s,artColors:s.custom}:s,d,direct);
          // During a manual Album transition the layer weights already
          // express the amount. Never count that bridge a second time.
          if(this.cover<=0||!s.art)return base;
          return overlay(base,scene({...s,mode:'album'},d,direct),layer.amount);
        };
        const [a,b]=this.clock.layers;
        pixels=a.weight<=0?draw(b):b.weight<=0?draw(a):
          compose(draw(a),draw(b),this.clock.exclusion,b.weight,this.clock.strength);
      }
      const effect=this.flash;
      if(effect&&effect.track===p.track&&d.strobeEnabled&&moving&&!still&&ms-effect.stamp<=effect.width){
        const dim=effect.tint==='black'||effect.tint==='contrast'&&['trance','peach'].includes(lead.mode);
        const high=dim?black:color(effect.tint)||white;
        pixels=pixels.map(c=>mix(c,high,effect.amount));
      }else this.flash=null;
      if(!still&&p.mix!=null&&p.mix<1)pixels=pixels.map(c=>gain(c,sat(p.mix)));
      const packed=pack(pixels);
      if(options.reverse)packed.reverse();
      return {mode:'zones',pixels:packed,modes};
    }
  }
  return {Renderer,count,specs,scene,pack,compose};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=GlowEngine;
