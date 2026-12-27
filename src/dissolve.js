// Browser compositing for the shared two-scene timeline. Projection and
// hardware consume identical weights without sharing any GPU resources.
(() => {
  'use strict';
  const clamp=x=>Math.min(1,Math.max(0,x));
  const ease=x=>x*x*(3-2*x);
  class ThemeMixer extends SceneTimeline {
    constructor(root,first,glitch,monitor){
      const other=first.cloneNode(true);
      other.id='interference';
      root.appendChild(other);
      super([new ThemeSurface(first,false,monitor),new ThemeSurface(other,true,monitor)]);
      this.host=root;
      this.glitch=glitch;
      this.reset();
    }
    reflect(){
      if(this.style)this.host.dataset.mix=this.style;
      else this.host.removeAttribute('data-mix');
    }
    clearComposite(layer){
      this.host.style.filter='';
      if(layer){
        layer.root.style.zIndex='';layer.root.style.opacity='';layer.root.style.mixBlendMode='';
      }
    }
    hideAccent(){this.glitch.hidden=true}
    accent(selected,b,phase,d,weight){paintInterference(this.glitch,selected,b,phase,d,weight)}
    releaseAccent(now){
      if(this.glitch.hidden)return;
      this.accentTail??={when:now,alpha:Number(this.glitch.style.opacity)};
      const t=clamp((now-this.accentTail.when)/155);
      this.glitch.style.opacity=String(this.accentTail.alpha*(1-ease(t)));
      if(t===1){this.glitch.hidden=true;this.accentTail=null}
    }
    composite(bottom,top,t){
      // Exclusion is symmetric: B(Cb,Cs) = Cb + Cs - 2*Cb*Cs. At equal
      // levels composite the two opaque scenes. On the other half of the
      // fader, exchange the stacking order and fade back to the pure B image.
      // Keep the musical weights independent from the draw order.
      if(this.exclusion&&t>.5)[bottom,top]=[top,bottom];
      const alpha=this.exclusion?2*Math.min(t,1-t):t;
      bottom.root.style.zIndex='0';bottom.root.style.opacity='';
      bottom.root.style.mixBlendMode='';
      top.root.style.zIndex='1';top.root.style.opacity=String(alpha);
      top.root.style.mixBlendMode=this.exclusion?'exclusion':'';
      const k=this.strength*(4*t*(1-t))**2;
      this.host.style.filter=k<.0001||this.exclusion?'':'brightness('+(1+k).toFixed(4)+')';
    }
  }
  window.ThemeMixer=ThemeMixer;
})();
