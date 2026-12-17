// Optional beat accents. Read the selected live scene only during a burst.
// The two background surfaces own the actual mix and stay underneath.
(() => {
  'use strict';
  const surfaces = new WeakMap();
  const preview = window !== window.parent;
  const limit = (x,max=1) => Math.max(0,Math.min(max,x));
  const frac = x => x-Math.floor(x);
  function rand(x) {
    x=Math.imul(x^(x>>>16),0x7feb352d);
    x=Math.imul(x^(x>>>15),0x846ca68b);
    return ((x^(x>>>16))>>>0)/4294967296;
  }
  function raster(w,h) {
    const c=document.createElement('canvas');
    c.width=w;c.height=h;
    return c;
  }
  // Keep the glyph texture independent of the colors. A blend can change
  // the palette at every cut without ever re-rasterizing text.
  let atlas,signalMask;
  function makeAtlas(mask=false) {
    const map=raster(768,384),g=map.getContext('2d');
    g.font='bold 11px Menlo, monospace';g.textBaseline='top';
    const chars='00111010:/:=>+?*$#!%<~^#';
    const [bar,base,glint,dark,light,text,dim]=mask?
      ['#fff','#070707','#fff','#111','#fff','#fff','#888']:
      ['#fe160d','#030406d9','#fff8df','#160508','#fff3df','#ff2517','#8a0a04'];
    for(let i=0;i<24;i++){
      const y=i*16,reverse=i%3===0;
      g.fillStyle=reverse?bar:base;
      g.fillRect(0,y,map.width,15);
      for(let j=0;j<112;j++){
        const f=rand(i*725+j+3);
        g.fillStyle=reverse?(f>.94?glint:dark):(f>.91?light:f>.36?text:dim);
        g.fillText(chars[Math.floor(f*chars.length)],j*7,y+1);
        if(f>.55)g.fillRect(j*7,y+13,2+12*f,1);
      }
    }
    return map;
  }
  // Update two small, fixed-size textures in place, only for a new tint.
  // The artwork itself never passes through this color treatment.
  const bits={},snow={};
  function tinted(cache,source,color){
    if(cache.color===color&&cache.map)return cache.map;
    const map=cache.map??=raster(source.width,source.height);
    const g=map.getContext('2d');
    g.globalCompositeOperation='copy';
    g.drawImage(source,0,0);
    g.fillStyle=color;
    if(cache===bits){
      g.globalCompositeOperation='multiply';
      g.fillRect(0,0,map.width,map.height);
    }else{
      // Tint the tracking snow more strongly while retaining scanline alpha.
      g.globalCompositeOperation='source-atop';
      g.globalAlpha=.24;
      g.fillRect(0,0,map.width,512);
      g.globalAlpha=.49;
      g.fillRect(0,512,map.width,32);
      g.globalAlpha=1;
    }
    cache.color=color;
    return map;
  }
  // Glitch the plate that is already visible. No pixel in this pass can
  // come from the other deck, even in the first frame after a cut.
  function corrupt(ctx,frame,clock,force,art,spectrum) {
    const w=frame.width,h=frame.height;
    const unit=Math.max(1,h/840);
    const tick=Math.floor(clock*29.8),stamp=Math.floor(clock*15.1);
    const cap=Math.max(1,Math.round(unit));
    const energy=limit(force);
    // Dislocate narrow scan bands. The undamaged plate underneath fills
    // the open side of each displaced copy, avoiding black edges.
    for(let i=0;i<28;i++){
      const k=i*10531+tick*7919;
      const y=Math.floor(h*rand(k+195));
      const height=Math.min(h-y,Math.ceil((.8+rand(k+1)**5*27)*unit));
      const dx=Math.round((rand(k+2)-.5)*w*force*(.035+.22*rand(k+3)));
      if(!dx)continue;
      const y0=limit(y+Math.round((rand(k+8)-.5)*force*h*.044),h-height);
      ctx.drawImage(frame,0,y0,w,height,dx,y,w,height);
      if(rand(k+9)>.74){
        ctx.globalAlpha=energy*.5;
        ctx.fillStyle=rand(k+10)>.5?(art?.accent||'#ff1204'):(art?.base||'#000002');
        ctx.fillRect(dx,y,w,cap);
        ctx.globalAlpha=1;
      }
    }
    // Stacks of light and dark fragments recur for a few frames at a time.
    // Their positions have no relationship to the mixer position.
    const codes=art?tinted(bits,signalMask??=makeAtlas(true),art.primary):(atlas??=makeAtlas());
    for(let i=0;i<8;i++){
      const key=i*37511+stamp*3001,k=key+tick*1009;
      const x=Math.round((.07+.86*rand(key+7))*w);
      const y=Math.round((i+.07+.86*rand(key+14))*h/8);
      const len=Math.round((.06+.23*rand(k+51))*w);
      const left=x-Math.floor(len*.5);
      // A packet holds its hue while its individual fragments break up.
      const detail=spectrum?.[3+(i+stamp)%5];
      ctx.fillStyle=(i%2&&detail)||art?.secondary||'#ff1206';
      ctx.globalAlpha=energy*.26;
      ctx.fillRect(left,y,len,cap*6);
      ctx.globalAlpha=energy*.89;
      ctx.fillRect(left,y,len*.83,cap);
      ctx.fillRect(left+len*.22,y+cap*4,len*.78,cap);
      for(let j=0;j<17;j++){
        const p=rand(k+97+j),q=rand(k+127+j);
        ctx.fillStyle=p>.93?(art?.highlight||'#ffe7da'):q>.69?(art?.shadow||'#070307'):
          (q<.32&&detail)||art?.accent||'#ff160a';
        ctx.fillRect(left+p*len,y+(j%7)*cap*2,cap*2+q*q*.29*len,cap*(q>.86?3:1));
      }
      ctx.globalAlpha=energy;
      const rows=Math.floor(rand(key+20)*4);
      const ah=Math.max(4,Math.round((7+11*rand(key+24)**2)*h/790));
      for(let j=0;j<rows;j++){
        const aw=Math.round(41+181*rand(k+14+j));
        const ay=Math.floor(rand(k+25+j)*8)*3+(j%2);
        const ax=Math.floor(rand(k+83+j)*500);
        const dx=left+Math.round((.04+.47*rand(k+91+j))*len);
        ctx.drawImage(codes,ax,16*ay,aw,15,dx,y+cap*4+(j-1)*(ah+1),Math.round(aw*ah/15),ah);
      }
    }
    ctx.globalAlpha=1;
  }
  // Split the selected cover itself. A multiply against an opaque primary
  // zeroes the other two channels; additive composition restores their sum.
  // Reuse storage, but refresh the pixels for every beat of a live theme.
  function separate(frame,reuse) {
    return ['#f00','#0f0','#00f'].map((primary,i)=>{
      const {width:w,height:h}=frame;
      const map=reuse?.[i]||raster(w,h),g=map.getContext('2d',{alpha:false});
      g.globalCompositeOperation='copy';
      g.drawImage(frame,0,0);
      g.globalCompositeOperation='multiply';
      g.fillStyle=primary;
      g.fillRect(0,0,w,h);
      return map;
    });
  }
  // Clamp to the source edge. Never sample a previous frame, even at the
  // open end of a scan line or during rapid changes in direction.
  function shift(ctx,map,y,h,dx) {
    const w=map.width;
    dx=Math.max(1-w,Math.min(w-1,Math.round(dx)));
    ctx.drawImage(map,0,y,w,h,dx,y,w,h);
    if(dx)ctx.drawImage(map,dx>0?0:w-1,y,1,h,dx>0?0:w+dx,y,Math.abs(dx),h);
  }
  function neutral(color){
    const n=parseInt(color.slice(1),16),r=n>>16,g=(n>>8)&255,b=n&255;
    return Math.max(r,g,b)-Math.min(r,g,b)<7;
  }
  function rgb(ctx,source,clock,force,side,art) {
    const {width:w,height:h}=source.map;
    // A monochrome record uses luminance echoes instead of foreign primaries.
    const mono=art&&neutral(art.primary)&&neutral(art.secondary)&&neutral(art.accent);
    const channels=mono?null:(source.channels=separate(source.map,source.channels));
    const tick=Math.floor(clock*30);
    const spread=side*w*.021*force;
    ctx.save();
    ctx.imageSmoothingEnabled=false;
    ctx.drawImage(mono?source.map:channels[1],0,0);
    if(mono)ctx.globalAlpha=.29;
    else ctx.globalCompositeOperation='lighter';
    // Keep green registered and shift the two outer channels in opposite
    // directions. A few wider bent stripes follow the switch transient.
    const rows=Math.min(13,h);
    for(let i=0;i<rows;i++){
      const k=101*tick+547*i;
      const y=Math.floor(i*h/rows),height=Math.floor((i+1)*h/rows)-y;
      const extent=spread*(.72+rand(k+7)**5*1.52+.18*Math.sin(i+clock*23));
      shift(ctx,mono?source.map:channels[0],y,height,extent);
      shift(ctx,mono?source.map:channels[2],y,height,-extent*(.8+.32*rand(k+2)));
    }
    ctx.restore();
  }

  // The upper part of the texture carries alternating scan lines, the
  // bottom 32 rows are coarser head-switch noise. Build it once per view.
  let tapeGrain;
  function tapeTexture() {
    const map=raster(1024,544),g=map.getContext('2d');
    const data=g.createImageData(map.width,map.height),p=data.data;
    for(let i=0;i<p.length;i+=4) {
      const row=i>>>12,noise=rand((i>>>2)+47);
      const tracking=row>=512, dark=!tracking && row%2;
      const gray=dark?0:Math.round(noise*255);
      p[i]=p[i+1]=p[i+2]=gray;
      p[i+3]=tracking?255:dark?42+noise*47:6+noise*29;
    }
    g.putImageData(data,0,0);
    return map;
  }
  function tape(ctx,frame,clock,force,art,spectrum) {
    const {width:w,height:h}=frame;
    const tick=Math.floor(clock*30),gain=limit(force);
    const head=frac(clock*1.68+.23),edge=Math.floor(head*h);
    tapeGrain??=tapeTexture();
    const noise=art?tinted(snow,tapeGrain,art.secondary):tapeGrain;
    ctx.save();
    ctx.imageSmoothingEnabled=false;
    // Slow horizontal time-base drift interrupted by a travelling fold.
    const strips=Math.min(h,72);
    for(let i=0;i<strips;i++){
      const y=Math.floor(i*h/strips),height=Math.floor((i+1)*h/strips)-y;
      const d=i/strips-head;
      const fold=Math.exp(-Math.abs(d)*33)*(d<0?-.55:1);
      const drift=.003*Math.sin(i*.23+clock*14)+.002*(rand(i+tick*79)-.5);
      const dx=Math.round(w*force*(drift+fold*(.055+.04*rand(i+tick*53))));
      if(dx)shift(ctx,frame,y,height,dx);
    }
    // Delayed luma ghost, interlacing and a broken band of tracking snow.
    ctx.globalAlpha=.21*gain;
    ctx.drawImage(frame,Math.round(w*.011*force),0);
    ctx.globalAlpha=gain;
    const sx=Math.floor(rand(tick+3)*128),sy=Math.floor(rand(tick+7)*15)*2;
    ctx.drawImage(noise,sx,sy,896,Math.min(h,480),0,0,w,h);
    ctx.globalAlpha=.74*gain;
    const band=Math.ceil(h*(.009+.018*gain));
    ctx.drawImage(noise,sx,512,896,32,0,edge,w,band);
    if(spectrum){
      // Tint only the narrow tracking band, retaining the grain texture.
      const key=w+spectrum.join('');
      if(key!==snow.bandKey){
        const stripe=ctx.createLinearGradient(0,0,w,0);
        for(let i=0;i<5;i++)stripe.addColorStop(i/4,spectrum[i+3]);
        snow.stripe=stripe;
        snow.bandKey=key;
      }
      ctx.fillStyle=snow.stripe;
      ctx.globalAlpha=.25*gain;
      ctx.fillRect(0,edge,w,band);
      ctx.globalAlpha=.74*gain;
    }
    const pixel=Math.max(1,Math.round(h/825));
    for(let i=0;i<48;i++) {
      const k=tick*2361+i*97;
      const y=edge+Math.floor((rand(k)-.36)*h*.046);
      const light=rand(k+2);
      ctx.fillStyle=light>.74&&spectrum?spectrum[3+(i+tick)%5]:
        light>.42?(art?.accent||'#f0f2eb'):(art?.shadow||'#060909');
      ctx.fillRect(Math.floor(w*rand(k+3)),y,Math.ceil(w*(.008+.16*rand(k+4)**3)),pixel);
    }
    ctx.restore();
  }
  window.paintInterference=(canvas,layer,blend,phase,design,weight)=>{
    const m=limit(blend.mix),incoming=phase<m;
    const span=incoming?m:1-m,age=incoming?phase:phase-m;
    const width=Math.min(.18,.035+.43*span);
    if(m<=0||m>=1||age>=width)return;
    const v=layer.view,clock=blend.clock||0,style=design.mixFX;
    const pulse=Math.max(v.kick||0,v.attack||0,v.fade||0,v.wrap||0);
    const force=limit(design.intensity*.01,1.6)*(1-age/width)**1.23*(.84+.49*limit(pulse));
    if(force<.025)return;
    const cw=canvas.parentElement.clientWidth,ch=canvas.parentElement.clientHeight;
    if(!cw||!ch)return;
    const scale=Math.min(devicePixelRatio||1,Math.sqrt((preview?460000:1350000)/(cw*ch)));
    const w=Math.max(1,Math.round(cw*scale)),h=Math.max(1,Math.round(ch*scale));
    let state=surfaces.get(canvas);
    if(!state||canvas.width!==w||canvas.height!==h){
      canvas.width=w;canvas.height=h;
      const map=raster(w,h);
      state={ctx:canvas.getContext('2d'),map,g:map.getContext('2d')};
      surfaces.set(canvas,state);
    }
    const {ctx,map,g}=state,source=layer.pixels();
    const art=v.artColors,spectrum=v.spectrum;
    ctx.clearRect(0,0,w,h);
    g.clearRect(0,0,w,h);
    if(source){
      const x=source.naturalWidth||source.width,y=source.naturalHeight||source.height;
      if(!x||!y)return;
      const fit=Math.max(w/x,h/y);
      g.drawImage(source,(w-x*fit)*.5,(h-y*fit)*.5,x*fit,y*fit);
    }else if(style==='rgb'){
      // Vinyl and custom photos are live DOM compositions. Accents on them
      // are transparent scan lines. Never replace the disc with its label.
      const colors=art?[art.primary,art.highlight,art.secondary]:['#ff3652','#55ff9c','#5aa5ff'];
      for(let i=0;i<35;i++){
        const r=Math.floor(clock*18)*37+i;
        ctx.fillStyle=colors[i%3];
        ctx.fillRect(rand(r)*w,rand(r+97)*h,rand(r+48)*w*.42,Math.max(1,h*.004));
      }
    }
    if(style==='rgb'){
      if(source)rgb(ctx,state,clock,force,incoming?1:-1,art);
    }
    else if(style==='tape')tape(ctx,map,clock,force,art,spectrum);
    else corrupt(ctx,map,clock,force,art,spectrum);
    canvas.hidden=false;
    canvas.style.opacity=String(limit(weight*(design.showLyrics===false ? .95 : .69)*Math.min(1,force*4)));
  };
})();
