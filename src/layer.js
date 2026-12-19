// Every background is a complete scene. The two surfaces are siblings, with
// independent CSS, GPU contexts and deck clocks. Captions live outside both.
(() => {
  'use strict';
  const generated=new Set(['mesh','ascii','warp','tunnel','static','trance','psy','bubble','crush','peach','jelly']);
  const ease=t=>t*t*(3-2*t);
  const smooth=(a,b,x)=>ease(Math.max(0,Math.min(1,(x-a)/(b-a))));
  const styles={mesh:'particles',tunnel:'rays',warp:'rings',static:'scan',ascii:'glyphs',
    trance:'ripples',psy:'mandala',bubble:'bubbles',crush:'hearts',peach:'silk',jelly:'prism',
    vinyl:'zoom',black:'fade',custom:'focus'};
  const pic=src=>src?'url("'+src+'")':'none';
  const tones=['base','primary','secondary','accent','highlight','paper','shadow'];
  function setTone(node,d){
    const art=d.artColors;
    node.classList.toggle('cover-tones',!!d.coverTones);
    node.classList.toggle('sampled',!!art);
    for(const key of tones){
      if(art)node.style.setProperty('--art-'+key,art[key]);
      else node.style.removeProperty('--art-'+key);
    }
  }
  function setMode(node,mode,options){
    for(const key of ['album','vinyl','ascii','psy'])node.classList.toggle(key,mode===key);
    node.classList.toggle('no-lyrics',options.showLyrics===false);
    node.classList.toggle('paper',mode==='trance'||mode==='peach');
    node.classList.toggle('custom-photo',mode==='custom');
    node.classList.toggle('sleeve',mode==='album'&&!!options.albumFit);
    node.classList.toggle('flight',['warp','mesh','tunnel'].includes(mode));
  }
  class Surface {
    constructor(root,second,preview){
      this.root=root;this.preview=preview;
      this.nodes={};
      for(const el of root.querySelectorAll('[id]')){
        const key=el.id;
        this.nodes[key]=el;
        el.classList.add('sn-'+key);
        if(second)el.id='alt-'+key;
      }
      this.clear();
    }
    clear(){
      if(!this.root.hidden || this.track!=null){
        this.root.hidden=true;
        this.root.style.opacity='';
        this.root.style.zIndex='';
        this.root.style.mixBlendMode='';
        this.coverMix(0,{});
        for(const key of ['image','sleeve','label'])this.nodes[key].style.backgroundImage='none';
        this.nodes.resonance.hidden=true;
        this.root.removeAttribute('data-mode');
        this.root.removeAttribute('data-slot');
      }
      this.mode=this.track=this.id=this.view=this.look=this.texture=null;
      this.last=-Infinity;
      this.weight=0;
    }
    // The optional return to album art belongs to each deck, below the
    // selected blend operation. It never replaces or resets the live scene.
    coverMix(amount,d){
      const n=this.nodes;
      const src=amount>0&&this.mode!=='album'&&this.view?.art?.src;
      if(!src){
        if(!n.mixArt.hidden){
          this.scene?.reveal(0);
          this.restore();
          this.root.removeAttribute('data-bridge');
          this.root.removeAttribute('data-renderer');
          this.root.removeAttribute('data-progress');
          n.mixArt.hidden=true;
          n.mixPhoto.style.backgroundImage=n.mixSleeve.style.backgroundImage='none';
          n.mixArt.style.opacity='';
          this.overlay=null;
        }
        return;
      }
      const fit=!!d.albumFit,blur=fit?Math.max(32,d.blur||0):d.blur||0;
      if(this.overlay!==src||this.fit!==fit||this.blur!==blur||this.root.dataset.bridge!==styles[this.mode]||
          this.width!==innerWidth||this.height!==innerHeight){
        this.width=innerWidth;this.height=innerHeight;
        n.mixPhoto.style.backgroundImage=pic(src);
        n.mixSleeve.style.backgroundImage=pic(fit?src:'');
        n.mixSleeve.hidden=!fit;
        n.mixPhoto.style.filter=blur?'blur('+blur+'px)':'';
        n.mixPhoto.style.transform=blur?'scale('+(1+blur*4/Math.max(100,Math.min(innerHeight,innerWidth)))+')':'';
        this.overlay=src;this.fit=fit;this.blur=blur;
      }
      if(this.root.dataset.bridge!==styles[this.mode]){
        if(!generated.has(this.mode))this.scene?.reveal(0);
        this.restore();
      }
      const gpu=generated.has(this.mode)&&this.scene?.reveal(amount,this.view.art.img);
      this.root.dataset.bridge=styles[this.mode];
      this.root.dataset.renderer=gpu?'webgl':'css';
      this.root.dataset.progress=amount.toFixed(4);
      n.mixArt.hidden=false;
      // The shader already contains the art. Hand it off to the full-size
      // DOM image (including fit, shadows and blur) only at the very end.
      let opacity=gpu ? .14*amount+.86*smooth(.58,1,amount):amount;
      if(this.mode==='vinyl'){
        const w=innerWidth,h=innerHeight;
        const size=Math.min(w*.49,h*.94),label=size*.94*.46;
        const x=w*.54-size/2;
        const pull=smooth(.01,.91,amount);
        // Keep both copies of the label registered throughout the zoom.
        // Choose a continuous turn near the initial angle to avoid a jump
        // across 360 degrees. Release it while the stationary sleeve is up.
        const angle=(this.view.time||0)*200;
        this.turnReference??=Math.round(angle/360)*360;
        const degrees=(angle-this.turnReference)*(1-smooth(.08,.51,amount));
        const spin='rotate('+degrees+'deg)';
        n.groove.style.transform=spin;
        if(amount===1)this.turnReference=null;
        const scale=1+(Math.max(w,h)/label-1)*pull;
        // The CSS disc has a 3% inset and a 46% central paper label.
        // Centre the lens on that label, not the middle of the viewport.
        n.record.style.transform='translate('+(-x*pull)+'px,-50%) scale('+scale+')';
        const radius=label*.5*scale;
        const lens=radius+(Math.hypot(w,h)*.51-radius)*smooth(.49,.94,amount);
        n.mixArt.style.clipPath='circle('+lens+'px at '+(w*.5+x*(1-pull))+'px 50%)';
        // A scaled viewport is a rectangle, shorter than the disc in
        // landscape. Extend the photo underneath the entire circular mask.
        const edge=Math.max(w,h);
        const k=Math.min(1,Math.max(label*scale,2*lens)/edge);
        n.mixPhoto.style.inset=((h-edge)/2)+'px '+((w-edge)/2)+'px';
        if(fit)n.mixSleeve.style.opacity=String(smooth(.66,.99,amount));
        n.mixPhoto.style.transform='translate('+(x*(1-pull))+'px,0) '+spin+' scale('+k*(1+blur*4/Math.max(100,Math.min(w,h)))+')';
        opacity=smooth(.12,.79,amount);
      }else if(this.mode==='custom'){
        n.picture.style.transform='scale('+(1+.22*amount)+')';
        n.picture.style.filter='blur('+(15*amount)+'px)';
        n.mixArt.style.filter=amount<1?'blur('+(13*(1-amount))+'px)':'';
        n.mixArt.style.transform='scale('+(1+.14*(1-amount))+')';
      }else if(generated.has(this.mode)&&!gpu&&amount<1){
        // Keep the direction of travel on displays without WebGL 2.
        const arc=4*amount*(1-amount);
        if(this.mode==='psy'||this.mode==='warp')
          n.mixArt.style.transform='scale('+(1+1.45*arc)+') rotate('+(arc*(this.mode==='psy'?67:-29))+'deg)';
        if(this.mode==='mesh'||this.mode==='trance'||this.mode==='bubble')
          n.mixArt.style.clipPath='circle('+(74*Math.sqrt(amount))+'% at center)';
        if(this.mode==='peach'){
          n.mixArt.style.transform='scale('+(1+.29*arc)+') skewY('+(-8*arc)+'deg)';
          n.mixArt.style.filter='blur('+(9*arc)+'px)';
        }
        if(this.mode==='jelly')n.mixArt.style.transform='rotate('+(-23*arc)+'deg) scale('+(1+.76*arc)+')';
        if(this.mode==='crush'){
          const size=(amount*.96+.04)*86;
          n.mixArt.style.clipPath='inset('+(50-Math.min(50,size))+'% round '+(21*arc)+'%)';
        }
        if(this.mode==='tunnel')n.mixArt.style.transform='scale('+(2.3-1.3*amount)+')';
        if(this.mode==='static'||this.mode==='ascii')
          n.mixArt.style.clipPath='inset('+(100*(1-amount))+'% 0 0 0)';
      }else if(gpu||amount===1){
        n.mixArt.style.transform=n.mixArt.style.clipPath=n.mixArt.style.filter='';
      }
      n.mixArt.style.opacity=String(opacity);
    }
    restore(){
      const n=this.nodes;
      n.record.style.transform=n.picture.style.transform=n.picture.style.filter='';
      this.turnReference=null;
      n.mixPhoto.style.inset=n.mixSleeve.style.opacity='';
      n.mixArt.style.transform=n.mixArt.style.clipPath=n.mixArt.style.filter='';
    }
    render(view,design,paired,force){
      const {root,nodes:n,preview}=this;
      const {mode,track,slot,art,artId,custom}=view;
      const vinyl=mode==='vinyl',fit=mode==='album'&&!!design.albumFit;
      const src=mode==='custom'?custom:vinyl||mode==='album'?art?.src:'';
      const image=!!src||vinyl;
      const d={...design,...view,back:mode};
      const sig=[mode,track,artId,design.blur,design.albumFit,design.showLyrics,
        design.coverTones,d.accent,d.artColors?.base,d.artColors?.shadow,d.artColors?.primary,
        d.artColors?.secondary,d.artColors?.highlight,d.artColors?.paper].join('/');
      const changed=this.look!==sig||root.hidden||this.texture!==src;
      this.track=track;this.id=view.id;this.mode=mode;this.view=view;
      if(changed){
        this.texture=src;this.look=sig;root.hidden=false;
        root.dataset.mode=mode;root.dataset.slot=slot;
        setTone(root,d);setMode(root,mode,design);
        n.generative.hidden=!generated.has(mode);
        n.generative.dataset.mode=mode;
        n.picture.hidden=!image;
        n.image.hidden=n.shade.hidden=!src;
        n.image.style.backgroundImage=pic(src);
        n.sleeve.hidden=!fit;n.sleeve.style.backgroundImage=pic(fit?src:'');
        n.record.hidden=!vinyl;n.label.style.backgroundImage=pic(vinyl?src:'');
        if(image)n.picture.style.background='radial-gradient(ellipse at 77% 55%,'+
          (d.accent||'#555555')+'88,'+(d.artColors?.base||'#090a10')+' 69%)';
        if(!image)n.resonance.hidden=true;
      }
      if(image){
        if(changed||force){
          const blur=vinyl?42:fit?Math.max(32,design.blur||0):design.blur||0;
          n.image.style.filter='blur('+blur+'px)';
          n.image.style.transform='scale('+(1+blur*4/Math.max(100,Math.min(innerHeight,innerWidth)))+')';
        }
        if(vinyl)n.groove.style.transform='rotate('+(d.fx&&d.intensity?view.time*200%360:0)+'deg)';
      }
      const stamp=view.stamp;
      if(!changed&&!force&&stamp>=this.last&&stamp-this.last<(preview?30:13))return;
      this.last=stamp;
      const moving=d.fx&&d.intensity>0;
      if(image){
        if(!moving||!src||!(view.playing||view.scratch)){n.resonance.hidden=true;return}
        this.resonate??=makeResonanceRenderer(n.resonance);
        this.resonate(view,d,preview);
        return;
      }
      if(!generated.has(mode))return;
      this.scene??=makeSceneRenderer(n.sky,n.dust);
      const drive=moving?d.intensity*.01:0;
      const gain=x=>Math.min(1,(x||0)*drive);
      this.scene({...view,paired,preview,drive,fx:!!moving,noLyrics:d.showLyrics===false,
        naturalInk:true,
        coverImage:mode==='ascii'?art?.img:null,
        kick:gain(view.kick),attack:gain(view.attack),energy:gain(view.energy),level:gain(view.level),
        scratch:gain(view.scratch),wrap:gain(view.wrap),cue:gain(view.cue),fade:gain(view.fade)});
    }
    pixels(){
      // A platter or a fitted sleeve is made of several DOM elements. For
      // those modes the optional glitch pass only adds transparent accents.
      if(!this.nodes.mixArt.hidden)
        return this.nodes.mixArt.style.opacity==='1'&&!this.fit?this.view?.art?.img:null;
      if(generated.has(this.mode))return this.nodes.dust.style.display==='block'?this.nodes.dust:this.nodes.sky;
      if(this.mode==='album'&&this.nodes.sleeve.hidden)return this.view?.art?.img;
      return null;
    }
  }
  window.ThemeSurface=Surface;
  window.setSceneTone=setTone;
  window.setSceneMode=setMode;
})();
