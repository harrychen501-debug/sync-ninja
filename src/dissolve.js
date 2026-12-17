// One composition, two live backgrounds. The base stays opaque. Its partner
// fades directly over it so the middle never drops through to black.
(() => {
  'use strict';
  const clamp=x=>Math.min(1,Math.max(0,x));
  const ease=x=>x*x*(3-2*x);
  const lengthOf=p=>Math.min(2600,Math.max(1600,240000/(p.bpm>0?p.bpm:120)));
  const steady=style=>['fade','add','exclusion'].includes(style);
  class ThemeMixer {
    constructor(root,first,glitch,monitor){
      const other=first.cloneNode(true);
      other.id='interference';
      root.appendChild(other);
      this.host=root;
      this.layers=[new ThemeSurface(first,false,monitor),new ThemeSurface(other,true,monitor)];
      this.glitch=glitch;
      this.reset();
    }
    reset(){
      for(const layer of this.layers)layer.clear();
      this.glitch.hidden=true;
      this.host.style.filter='';
      this.last=this.job=null;
      this.strength=0;this.exclusion=false;
      this.cover=0;this.coverJob=null;
      this.bridgeStart=this.settledAt=this.accentTail=null;
      this.host.removeAttribute('data-mix');
    }
    partner(layer){return this.layers[layer===this.layers[0]?1:0]}
    find(view){return this.layers.find(l=>l.id===view.id)}
    dominant(){return this.layers[1].weight>this.layers[0].weight?this.layers[1]:this.layers[0]}
    // A change of deck or direction takes the exact last visible weight as
    // its start. Fader changes, BPM edits and lyric handoffs never restart it.
    interpolate(key,top,target,p,drive){
      if(this.job?.key!==key){
        this.job={key,start:p.stamp,duration:lengthOf(p),from:top.weight,drive:this.strength};
      }
      const j=this.job;
      const t=ease(clamp((p.stamp-j.start)/j.duration));
      this.strength=j.drive+(drive-j.drive)*t;
      this.progress=t;
      return clamp(j.from+(target-j.from)*t);
    }
    covers(p,d,visible,immediate=false){
      const to=visible?1:0;
      if(immediate||to===this.cover){
        this.cover=to;this.coverJob=null;
      }else{
        if(this.coverJob?.to!==to)
          this.coverJob={to,from:this.cover,start:p.stamp,duration:lengthOf(p)};
        const j=this.coverJob;
        const t=ease(clamp((p.stamp-j.start)/j.duration));
        this.cover=t===1?to:j.from+(to-j.from)*t;
      }
      for(const layer of this.layers)layer.coverMix(this.cover,d);
    }
    // Cut-style mixes are discontinuous by design. Never use the beat
    // selector itself as the target of an unfinished cover transition.
    // Keep a continuous share until the sleeves have actually settled.
    beatGate(p,transition,top,track,visible){
      if(transition){
        const last=this.bridgeStart;
        if(!last||last.visible!==visible||last.track!==track)
          this.bridgeStart={stamp:p.stamp,duration:lengthOf(p),track,visible,weight:top.weight};
        this.settledAt=null;
        return 0;
      }
      if(this.bridgeStart){
        this.settledAt??=p.stamp;
        const t=ease(clamp((p.stamp-this.settledAt)/230));
        if(t>=1)this.bridgeStart=null;
        return t;
      }
      return 1;
    }
    releaseAccent(now){
      if(this.glitch.hidden)return;
      this.accentTail??={when:now,alpha:Number(this.glitch.style.opacity)};
      const t=clamp((now-this.accentTail.when)/155);
      this.glitch.style.opacity=String(this.accentTail.alpha*(1-ease(t)));
      if(t===1){this.glitch.hidden=true;this.accentTail=null}
    }
    show(bottom,top,t){
      bottom.weight=1-t;top.weight=t;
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
    single(layer,view,d,force){
      this.partner(layer).clear();
      this.host.style.filter='';
      this.host.removeAttribute('data-mix');
      this.job=null;this.strength=0;this.exclusion=false;
      layer.root.style.zIndex='';layer.root.style.opacity='';layer.root.style.mixBlendMode='';
      layer.render(view,d,false,force);layer.weight=1;
    }
    update(lead,duo,p,d,force=false){
      const now=p.stamp;
      const animate=!!(d.fx&&d.intensity>0&&!p.blackout&&(lead.mode!=='black'||d.mixCovers||this.cover>0)&&lead.hasSong&&
        Number.isFinite(now)&&(this.last==null||now>=this.last));
      const fadingOut=this.cover>0&&(!duo||!d.mixCovers||d.mixFX==='off');
      if(animate&&fadingOut&&lead.art)this.releaseAccent(now);
      else{this.glitch.hidden=true;this.accentTail=null}
      if(!animate){
        this.bridgeStart=this.settledAt=null;
        if(p.blackout)this.reset();
        else{
          this.single(this.find(lead)||this.layers[0],lead,d,force);
          this.covers(p,d,false,true);
        }
        this.last=now;return;
      }
      const elapsed=now-(this.last??now);
      this.last=now;
      if(duo&&d.mixFX!=='off'){
        const [va,vb]=duo,style=d.mixFX||'fade',b=p.blend;
        const oldA=this.find(va),oldB=this.find(vb);
        const lo=oldA||(oldB?this.partner(oldB):this.dominant()),hi=this.partner(lo);
        const entry=lo.weight+hi.weight===0;
        const ratio=clamp(b.mix);
        const phase=((b.beat??b.clock*2)%1+1)%1;
        const useCovers=!!(d.mixCovers&&va.art&&vb.art&&va.mode!=='album'&&vb.mode!=='album');
        const transition=useCovers?this.cover<1:this.cover>0;
        const beat=Number(phase<ratio);
        const power=style==='add'?Math.min(.8,d.intensity*.0068):0;
        this.exclusion=style==='exclusion';
        if(entry){
          const start=useCovers?Number(lead.slot===vb.slot):steady(style)?ratio:beat;
          hi.weight=start;lo.weight=1-start;this.strength=power;
        }
        // If one deck is replaced, remove its old pixels immediately.
        if(!entry&&(!oldA||!oldB)){
          if(oldA){hi.weight=0;lo.weight=1}
          if(oldB){hi.weight=1;lo.weight=0}
        }
        const gate=this.beatGate(p,transition,hi,vb.track,useCovers);
        const target=steady(style)?ratio:ratio+(beat-ratio)*gate;
        const key=['mix',va.id,vb.id,style].join('|');
        let alpha=this.interpolate(key,hi,target,p,power);
        if(gate===0&&this.bridgeStart){
          const start=this.bridgeStart;
          const origin=start.weight;
          const local=ease(clamp((now-start.stamp)/start.duration));
          // A newly decoded pair can join a mix already in progress. Ease
          // from its last exposure rather than switching at decode time.
          alpha=origin+(ratio-origin)*local;
        }
        if(gate<1){
          // Meter spikes and fast reversals must not change a whole frame
          // while the two surfaces are still moving into or out of artwork.
          const step=elapsed/480;
          alpha=Math.max(hi.weight-step,Math.min(hi.weight+step,alpha));
        }
        lo.render(va,d,true,force);
        hi.render(vb,d,true,force);
        this.host.dataset.mix=style;
        this.show(lo,hi,alpha);
        // Cover mode is opt-in. Require a matched, decoded pair; a single
        // late sleeve must never pop into a mix between generated themes.
        this.covers(p,d,useCovers);
        if(!steady(style)&&style!=='cut'&&gate>0){
          const selected=beat?hi:lo;
          const weight=selected.weight*this.progress*gate;
          if(weight>.002)paintInterference(this.glitch,selected,b,phase,d,weight);
        }
        return;
      }

      // Solo, manual theme changes and the tail of a live mix use the same
      // surfaces. A replacement track in the same slot must never inherit
      // the old track's artwork, even when its file is still decoding.
      this.bridgeStart=this.settledAt=null;
      const ready=this.find(lead);
      const old=ready?this.partner(ready):this.dominant();
      const next=ready||(old.weight?this.partner(old):old);
      const stale=old.view&&(old.view.slot===lead.slot&&old.view.track!==lead.track||
        old.view.slot>=0&&p.loaded&&p.loaded[old.view.slot]!==old.track);
      const stopped=this.host.hasAttribute('data-mix')&&d.mixFX==='off';
      if(old.weight<=0||(old.mode==='black'&&!this.cover)||!old.view?.hasSong||stale||stopped){
        this.single(next,lead,d,force);
        // Unloading the outgoing deck must not skip the still-valid
        // incoming deck's return from its own sleeve.
        this.covers(p,d,false,!lead.art||(!ready&&!!stale));return;
      }
      this.host.removeAttribute('data-mix');
      const t=this.interpolate('solo|'+old.id+'|'+lead.id,next,1,p,0);
      if(t>=1-1e-6){this.single(next,lead,d,true);this.covers(p,d,false);return}
      // Both styles of a manual change follow the same clock, including a
      // reverse scratch. Never extrapolate a stopped deck's playhead.
      if(old.track===lead.track){
        old.render({...lead,mode:old.mode,id:old.id,custom:old.view.custom},d,true,force);
      }
      next.render(lead,d,true,force);
      if(old.track===lead.track&&lead.art&&(old.mode==='album'||lead.mode==='album')){
        // A deliberate manual trip to or from Album uses the same bridge
        // as the optional cover mix. Never bridge unrelated tracks.
        const entering=lead.mode==='album',amount=entering?t:1-t;
        const theme=entering?old:next,album=entering?next:old;
        this.exclusion=false;
        this.cover=0;this.coverJob=null;
        album.coverMix(0,d);
        theme.coverMix(amount,d);
        this.show(theme,album,ease(clamp((amount-.76)/.24)));
        theme.weight=1-amount;album.weight=amount;
      }else{
        this.show(old,next,t);
        this.covers(p,d,false);
      }
    }
  }
  window.ThemeMixer=ThemeMixer;
})();
