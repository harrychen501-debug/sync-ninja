'use strict';
(()=>{
const tau=2*Math.PI, sat=x=>Math.max(0,Math.min(1,x));
const ink=c=>/^#[a-f0-9]{6}$/i.test(c);
const rgb=(c,a)=>'rgba('+[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)).join(',')+','+a+')';

// An event stamps a new, deterministic pattern. No free-running loop, no
// audio analysis in the stage, no copies of the cover or rendered lyrics.
function accents(ctx,mode,v,main,art,w,h){
  let seed=(v.seq*2654435761)>>>0;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const u=Math.min(w,h),angle=(v.seq*.381966%1)*tau;
  const power=Math.max(v.treble,v.snap,v.flash*.85);
  const centerX=mode==='vinyl'?1.04*w-Math.min(.49*w,.94*h)/2:w*.5;
  const centerY=h*.5;
  const use=(i)=>i%3===0?art:main;
  function line(x,y,r,s,color,width){
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(r,s);
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  function arc(x,y,r,a,b,width,color){
    ctx.beginPath();ctx.arc(x,y,r,a,b);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  function flare(x,y,r,color,alpha){
    const g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,rgb(color,alpha));g.addColorStop(.18,rgb(color,alpha*.54));
    g.addColorStop(1,rgb(color,0));ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);
  }
  ctx.save();
  ctx.globalAlpha=sat(power);
  // Each incoming hat illuminates a different edge. Simultaneous attacks
  // within one refresh address different fixtures rather than disappearing.
  const lamps=Math.max(1,v.roll)+Math.ceil(Math.max(0,power-1)*2);
  for(let j=0;j<lamps;j++){
    const a=angle+j*tau/lamps;
    const x=(.5+Math.cos(a)*.51)*w,y=(.5+Math.sin(a)*.51)*h;
    flare(x,y,.87*u,main,.94);
    flare(x,y,.32*u,art,.97);
  }
  if(v.snap){
    for(let i=0;i<8;i++){
      const y=random()*h;
      ctx.fillStyle=use(i);
      ctx.fillRect(w*(random()*.52-.24),y,w*(.54+.42*random()),(i===0?.047:.002+.009*random())*u);
    }
  }
  ctx.translate(centerX,centerY);
  if(mode==='ascii'||mode==='static'){
    // Data strips on Signal, enlarged bitmap glyphs on ASCII Flux.
    ctx.transform(1,0,-.18,1,0,0);
    const unit=Math.max(3,Math.round(u/100));
    for(let i=0;i<22;i++){
      const y=Math.round((random()-.5)*h/unit)*unit;
      const x=(random()-.7)*w;
      const len=w*(.05+.46*random());
      ctx.fillStyle=use(i);
      if(mode==='static'){
        ctx.fillRect(x,y,len,unit*(i%4===0?2.6:.42));
        for(let k=0;k<len;k+=unit*1.5)
          ctx.fillRect(x+k,y+3.4*unit,unit*.8,unit*.74);
      }else{
        ctx.font='900 '+Math.round(unit*(i%3?2.8:5))+'px monospace';
        const chars='▓▒█/01#=+▂';
        let lineText='';
        for(let k=0;k<len;k+=unit*2.7)lineText+=chars[Math.floor(random()*chars.length)];
        ctx.fillText(lineText,x,y);
      }
    }
  }else if(mode==='mesh'||mode==='warp'||mode==='tunnel'){
    // Sparks escaping from one plane, spiral spokes or a pulled starfield.
    const dust=mode==='mesh',spiral=mode==='warp';
    const rays=dust?390:spiral?116:82;
    if(spiral)ctx.rotate(angle);
    for(let i=0;i<rays;i++){
      const a=spiral?i*tau/rays:random()*tau;
      const t=random(),r=(.155+.81*t)*u;
      const end=r+u*(dust?.014:spiral?.18:.34)*(.38+random());
      const bend=spiral?.09:0,x=Math.cos(a)*r,y=Math.sin(a)*r;
      const width=u*(dust?.0012+.003*t:.001+random()*.007);
      line(x,y,Math.cos(a+bend)*end,Math.sin(a+bend)*end,use(i),width);
      if(dust&&i%5===0){
        flare(x,y,.018*u,main,.93);
        line(x-.012*u,y,x+.012*u,y,main,.0014*u);
        line(x,y-.012*u,x,y+.012*u,main,.0014*u);
      }
    }
    if(spiral)for(let i=0;i<3;i++)arc(0,0,u*(.18+i*.059),0,tau,u*(i?.002:.012),use(i+1));
  }else if(mode==='vinyl'||mode==='psy'||mode==='jelly'){
    const vinyl=mode==='vinyl',psy=mode==='psy';
    const count=vinyl?6:psy?16:10;
    ctx.rotate(angle);
    const rad=vinyl?Math.min(.49*w,.94*h)*.5*v.scale:.455*u;
    for(let i=0;i<count;i++){
      ctx.rotate(tau/count);
      if(vinyl){
        for(let j=0;j<6;j++){
          const r=rad*(.32+.67*random());
          arc(0,0,r,0,.23+.48*random(),u*(.001+random()*.007),use(j));
        }
        line(rad*.32,0,rad,0,main,u*.004);
      }else if(psy){
        const depth=i%2?.66:1;
        ctx.beginPath();
        ctx.moveTo(.23*rad,0);
        ctx.quadraticCurveTo(.6*rad,-.19*rad,rad*depth,0);
        ctx.quadraticCurveTo(.6*rad,.19*rad,.23*rad,0);
        ctx.fillStyle=rgb(use(i%2),.28);ctx.fill();
        ctx.strokeStyle=main;ctx.lineWidth=u*.004;ctx.stroke();
        for(let j=0;j<6;j++){
          const x=rad*(.38+j*.139);
          arc(x,0,.004*u,0,tau,.004*u,use(j));
        }
      }else{
        // Refracted edges on three faces of a tumbling glass prism.
        ctx.save();
        ctx.translate(rad*(.67+random()*.54),0);
        ctx.rotate(random()*tau);
        const size=u*(.039+random()*.064),dx=size*Math.sqrt(.75);
        for(let face=0;face<3;face++){
          ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(dx,-size*.5);
          ctx.lineTo(dx,size*.5);ctx.lineTo(0,size);ctx.closePath();
          ctx.fillStyle=rgb(face===2?art:main,[.73,.24,.55][face]);ctx.fill();
          ctx.strokeStyle=main;ctx.lineWidth=.003*u;ctx.stroke();
          ctx.rotate(tau/3);
        }
        ctx.restore();
      }
    }
    if(vinyl)arc(0,0,rad,0,tau,.011*u,main);
  }else if(mode==='bubble'||mode==='crush'){
    for(let i=0;i<(mode==='bubble'?18:36);i++){
      const x=(random()-.5)*w,y=(random()-.5)*h;
      if(mode==='bubble'){
        const r=(.018+.17*random())*u;
        arc(x,y,r,0,tau,.003*u,use(i));arc(x,y,r*.91,3.28,4.63,.011*u,main);
        flare(x-r*.58,y-r*.64,.056*u,main,.99);
      }else{
        const cell=u*(.005+.009*random());
        ctx.fillStyle=use(i);
        for(const [k,half] of [0,0,2,0,0].entries()){
          ctx.fillRect(x-half*cell,y+(k-2)*cell,(half*2+1)*cell,cell);
        }
      }
    }
  }else if(mode==='peach'||mode==='trance'){
    // Specular folds travel in opposite directions on consecutive beats.
    const sign=v.seq%2?1:-1;
    ctx.rotate(Math.sin(angle)*.48);
    for(let i=-8;i<=8;i++){
      ctx.beginPath();
      for(let j=0;j<=96;j++){
        const x=(j/96-.5)*w*1.4;
        const y=u*(.28*Math.sin(x/w*(mode==='peach'?6:13)+angle+i*.16)+i*.026)*sign;
        if(j)ctx.lineTo(x,y);else ctx.moveTo(x,y);
      }
      ctx.lineWidth=u*(i%5?.002:.015);
      ctx.strokeStyle=use(i);ctx.stroke();
    }
  }else{
    // Album, custom photography and pure black use hard-edged light blades.
    const count=mode==='black'?5:mode==='custom'?8:3;
    ctx.rotate((v.seq%2?1:-1)*(.21+random()*.25));
    for(let i=0;i<count;i++){
      const x=(random()-.5)*w;
      ctx.fillStyle=use(i);ctx.fillRect(x,-h,u*(.005+.043*random()),h*2);
      flare(x,(random()-.5)*h,.38*u,main,.98);
    }
    if(mode==='album'){
      const y=.45*h*Math.sin(angle);
      line(-w,y,w,y,main,.008*u);
      flare(.34*w*Math.cos(angle),y,.46*u,main,.98);
    }
  }
  ctx.restore();
}

window.StageLighting=class {
  constructor(preview,read){
    this.preview=preview;
    this.read=read;
    this.flash=document.querySelector('#strobe');
    this.detail=document.querySelector('#lightField');
    this.background=document.querySelector('#backdrop');
    this.stop();
  }
  clearFlash(){
    clearTimeout(this.flashTimer);this.flashTimer=0;
    this.flash.hidden=true;
    this.flash.style.opacity='';
    this.flash.style.backgroundColor='';
  }
  clearDetail(){
    clearTimeout(this.detailTimer);this.detailTimer=0;
    this.detail.hidden=true;
  }
  neutral(){
    clearTimeout(this.motionTimer);this.motionTimer=0;
    this.background.style.transform='';
    this.background.style.transformOrigin='';
    this.kick=this.hat=this.snap=0;
  }
  stop(){
    this.clearFlash();this.clearDetail();this.neutral();
    this.key=null;this.ordinal=-1;this.last=0;this.sample=null;this.wrap=false;
  }
  frame(p,d){
    const v=p.light;
    if(!v||!d.strobeEnabled||!d.fx||!d.intensity||p.blackout||p.mix===0||document.hidden){
      if(this.key!==null)this.stop();
      return;
    }
    if(this.key!==v.key||this.wrap&&!v.loop){this.stop();this.key=v.key}
    const dt=Math.max(0,p.stamp-this.last);
    this.last=p.stamp;
    const hit=this.ordinal!==v.seq&&(v.flash||v.treble||v.snap);
    this.kick=Math.max(this.kick*Math.exp(-dt/86),hit?v.flash:0);
    this.hat=Math.max(this.hat*Math.exp(-dt/32),hit?v.treble:0);
    this.snap=Math.max(this.snap*Math.exp(-dt/42),hit?v.snap:0);
    const drive=this.kick+this.hat+this.snap+v.sustain;
    let zoom=1;
    if(drive>.01){
      const dir=v.seq%2?1:-1;
      const bass=v.sustain*(.025+.018*Math.sin(v.phase*tau*1.5));
      zoom+=bass+this.kick*(d.back==='vinyl'?.23:.135)+.035*this.hat+.066*this.snap;
      const twist=d.back==='vinyl'?0:this.snap*dir*2.2+this.kick*(d.back==='psy'?dir*5:0);
      this.background.style.transformOrigin=d.back==='vinyl'?'calc(104% - min(24.5vw, 47vh)) 50%':'';
      this.background.style.transform='scale('+zoom+') skewX('+twist+'deg)';
      clearTimeout(this.motionTimer);
      this.motionTimer=setTimeout(()=>this.neutral(),190);
    }else if(this.motionTimer)this.neutral();
    if(this.flashTimer&&p.stamp>=this.flashUntil)this.clearFlash();
    if(this.detailTimer&&p.stamp>=this.detailUntil)this.clearDetail();
    if(!hit)return;
    this.ordinal=v.seq;
    if(v.tint==='contrast'&&(!this.sample||this.sample.mode!==d.back||p.stamp-this.sample.at>=300)){
      let luminance=null;
      try{luminance=this.read(d)}catch{}
      const light=luminance==null?['trance','peach'].includes(d.back):luminance>.19;
      this.sample={at:p.stamp,mode:d.back,ink:light?'#000000':'#ffffff'};
    }
    const color=ink(v.tint)?v.tint:v.tint==='black'?'#000000':
      v.tint==='contrast'?this.sample.ink:'#ffffff';
    // Full-screen impact, cut hard. Expiry timers may only turn lights OFF.
    if(v.flash){
      this.clearFlash();
      this.wrap=v.wrap;
      this.flash.style.backgroundColor=color;
      this.flash.style.opacity=String(sat(v.flash));
      this.flash.hidden=false;
      this.flashUntil=p.stamp+v.width;
      this.flashTimer=setTimeout(()=>this.clearFlash(),v.width);
    }
    const w=innerWidth,h=innerHeight;
    if(!w||!h)return;
    const ratio=Math.min(devicePixelRatio||1,(this.preview?1000:1920)/Math.max(w,h));
    const surface=this.detail;
    if(surface.width!==Math.round(w*ratio)||surface.height!==Math.round(h*ratio)){
      surface.width=Math.round(w*ratio);surface.height=Math.round(h*ratio);
    }
    const ctx=this.ctx??=surface.getContext('2d');
    if(!ctx)return;
    ctx.setTransform(surface.width/w,0,0,surface.height/h,0,0);ctx.clearRect(0,0,w,h);
    const accent=ink(d.artColors?.accent)?d.artColors.accent:ink(d.accent)?d.accent:'#ff4337';
    accents(ctx,d.back,{...v,scale:zoom},color,accent,w,h);
    surface.hidden=false;
    const width=v.flash?Math.min(v.width*1.95,v.width+42):v.snap?46:26;
    clearTimeout(this.detailTimer);
    this.detailUntil=p.stamp+width;
    this.detailTimer=setTimeout(()=>this.clearDetail(),width);
  }
  boost(scene){
    if(this.key===null)return scene;
    // Increase the theme's own shader response, never the lyric alpha or clock.
    scene.kick=Math.max(scene.kick||0,this.kick);
    scene.attack=Math.max(scene.attack||0,this.hat,this.snap);
    scene.fade=Math.max(scene.fade||0,this.snap*.78);
    return scene;
  }
};
})();
