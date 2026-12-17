// Sample once per image. The three karaoke roles retain the hues of the cover
// but use separate lightness bands to keep their order on the shaded stage.
'use strict';
(() => {
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const linear = Float64Array.from({length:256}, (_,i) => {
    const v=i/255;
    return v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4;
  });
  function lab(bin) {
    const {w}=bin, r=bin.r/w, g=bin.g/w, b=bin.b/w;
    const l=Math.cbrt(.41222147*r + .53633254*g + .05144599*b);
    const m=Math.cbrt(.21190350*r + .68069955*g + .10739696*b);
    const s=Math.cbrt(.08830246*r + .28171884*g + .62997870*b);
    return {w, L:.21045426*l+.79361779*m-.00407205*s,
      a:1.97799850*l-2.42859221*m+.45059371*s,
      b:.02590404*l+.78277177*m-.80867577*s};
  }

  // Keep the source hue stable when a lightened swatch leaves the sRGB gamut.
  function tint(source,L,C) {
    const scale = source.C < .006 ? 0 : C/source.C;
    const a=source.a*scale, b=source.b*scale;
    let lo=0, hi=1, best=[L**3,L**3,L**3];
    for (let i=0;i<11;i++) {
      const f=i ? (lo+hi)/2 : 1;
      const l=(L+f*(.39633778*a+.21580376*b))**3;
      const m=(L-f*(.10556135*a+.06385417*b))**3;
      const s=(L-f*(.08948418*a+1.29148555*b))**3;
      const rgb=[4.07674166*l-3.30771159*m+.23096993*s,
        -1.26843800*l+2.60975740*m-.34131940*s,
        -.00419609*l-.70341861*m+1.70761470*s];
      if (rgb.some(c => c < 0 || c > 1)) hi=f;
      else { best=rgb; lo=f; if (i===0) break; }
    }
    return '#'+best.map(v => {
      const srgb=v<=.0031308 ? v*12.92 : 1.055*v**(1/2.4)-.055;
      return Math.round(255*srgb).toString(16).padStart(2,'0');
    }).join('');
  }
  const chroma=(x,y)=> (x.a-y.a)**2+(x.b-y.b)**2;
  const distance=(x,y)=> (x.L-y.L)**2+1.7*chroma(x,y);
  // Chord length on the hue circle. Compare directions only for colored samples.
  const hueGap=(x,y)=>Math.hypot(x.a/x.C-y.a/y.C,x.b/x.C-y.b/y.C);
  function strongest(xs, score) {
    let winner=xs[0], max=-Infinity;
    for (const x of xs) {
      const s=score(x);
      if (s>max) {winner=x; max=s;}
    }
    return winner;
  }

  function clusters(rgba) {
    // Compress similar samples before clustering. Work only on visible pixels.
    const bins=new Map();
    let total=0;
    for(let i=0;i+3<rgba.length;i+=4) {
      if (rgba[i+3]<24) continue;
      let r=rgba[i],g=rgba[i+1],b=rgba[i+2];
      const w=rgba[i+3]/255;
      // JPEG chroma fringes in deep shadows can appear saturated in OKLab.
      if(Math.max(r,g,b)-Math.min(r,g,b)<=6)r=g=b=Math.round((r+2*g+b)/4);
      const key=((r>>4)<<8)|((g>>4)<<4)|(b>>4);
      let p=bins.get(key);
      if (!p) {p={r:0,g:0,b:0,w:0}; bins.set(key,p);}
      p.r+=w*linear[r]; p.g+=w*linear[g]; p.b+=w*linear[b]; p.w+=w;
      total+=w;
    }
    if (!total) return [];
    const points=Array.from(bins.values(), lab);
    // Weighted farthest-point seeds capture small accents on neutral sleeves.
    let centers=[strongest(points,p=>p.w)];
    for (const p of points) {p.nearest=Infinity;p.weight=Math.cbrt(p.w);}
    while (centers.length<24) {
      const last=centers[centers.length-1];
      let next,score=0;
      for(const p of points) {
        p.nearest=Math.min(p.nearest,distance(p,last));
        if(p.nearest<.0012)continue;
        const value=p.nearest*p.weight;
        if(value>score){score=value;next=p;}
      }
      if (!next) break;
      centers.push(next);
    }
    for (let round=0;round<5;round++) {
      const sums=centers.map(()=>({L:0,a:0,b:0,w:0}));
      let changed=false;
      for(const p of points) {
        let nearest=0, best=Infinity;
        for(let i=0;i<centers.length;i++) {
          const d=distance(centers[i],p);
          if (d<best) {best=d;nearest=i;}
        }
        if(p.cluster!==nearest){p.cluster=nearest;changed=true;}
        const sum=sums[nearest];
        sum.L+=p.L*p.w; sum.a+=p.a*p.w; sum.b+=p.b*p.w; sum.w+=p.w;
      }
      if(!changed)break;
      centers=sums.filter(p=>p.w);
      for(const p of centers) {p.L/=p.w;p.a/=p.w;p.b/=p.w;}
    }
    for(const p of centers) {p.C=Math.hypot(p.a,p.b);p.w/=total;}
    // Retain small accents (a 5x5 patch at 144px) while filtering out specks.
    const floor=clamp(4/total,.0012,.006);
    return centers.filter(p=>p.w>=floor);
  }

  // Keep the original OKLab clusters out of the three public lyric swatches.
  // Stage colors use the source chroma, before bright text is gamut-mapped.
  const samples=new WeakMap();
  function select(colors) {
    const vivid=colors.filter(c=>c.C>=.012);
    if (!vivid.length) {
      // A black-and-white sleeve needs tonal separation, not an invented hue.
      const gray={L:colors.reduce((s,c)=>s+c.L*c.w,0),C:0,a:0,b:0};
      return {primary:gray,secondary:gray,accent:gray};
    }
    const strength=c=>(.018+Math.min(.22,c.C))*(.28+.72*Math.sqrt(c.w));
    // Compare hue directions apart from brightness and saturation, so a
    // lighter copy of the main color cannot crowd out a smaller second hue.
    const separation=(x,y)=>Math.min(1,hueGap(x,y)/.83);
    const primary=strongest(vivid,strength);
    const secondary=strongest(vivid,c=>strength(c)*separation(c,primary));
    const third=strongest(vivid,c=>strength(c)*Math.min(separation(c,primary),separation(c,secondary)));
    const accent=Math.min(separation(third,primary),separation(third,secondary))>.36
      ? third : secondary.L>primary.L ? secondary : primary;
    return {primary,secondary,accent};
  }

  function swatch(hex) {
    const c=parseInt(hex.slice(1),16);
    const point=lab({r:linear[c>>16],g:linear[c>>8&255],b:linear[c&255],w:1});
    point.C=Math.hypot(point.a,point.b);
    return point;
  }
  // Also accept palettes that have been serialized without their source image.
  function sampleFor(palette) {
    let sample=samples.get(palette);
    if(!sample){
      const colors=[palette.current,palette.upcoming,palette.sung].map(swatch);
      for(const p of colors)p.w=1/3;
      sample={colors,...select(colors)};
      samples.set(palette,sample);
    }
    return sample;
  }

  window.artColorsFor=palette=>{
    if(!palette)return null;
    const sample=sampleFor(palette);
    if(sample.art)return sample.art;
    const {primary:p,secondary:q,accent:a}=sample;
    // Preserve the tint of pastels and the punch of vivid sleeves. Distinct
    // levels still give a single-color cover highlights, depth and shadows.
    return sample.art={
      base:tint(p,.114+.035*p.L,Math.min(.04,p.C*.50)),
      primary:tint(p,.565+.19*p.L,Math.min(.25,p.C*1.28+Math.min(.028,p.C))),
      secondary:tint(q,.425+.245*q.L,Math.min(.235,q.C*1.42+Math.min(.023,q.C))),
      accent:tint(a,.736+.134*a.L,Math.min(.225,a.C*1.55)),
      highlight:tint(a,.962,Math.min(.066,a.C*.58)),
      paper:tint(p,.959,Math.min(.037,p.C*.3)),
      shadow:tint(p,.222,Math.min(.078,p.C*.8))
    };
  };

  // Rank unused cover colors by hue diversity first, then by the actual
  // separation of the displayed sRGB colors after gamut mapping.
  function extendSpectrum(result,candidates,minimum) {
    const shown=result.map(swatch);
    while(result.length<8) {
      let winner,score=0;
      for(const c of candidates){
        let d=Infinity,h=c.C>=.018?1:0;
        for(const p of shown){
          d=Math.min(d,distance(c,p));
          if(h&&p.C>=.018)h=Math.min(h,hueGap(c,p));
        }
        if(d<minimum**2)continue;
        const value=(h>.32?1:0)+.58*h+Math.sqrt(d)+.16*Math.sqrt(c.w);
        if(value>score){score=value;winner=c;}
      }
      if(!winner)break;
      result.push(winner.hex);
      shown.push(winner);
    }
  }
  window.albumSpectrum=palette=>{
    if(!palette||typeof palette!=='object')return null;
    if(!samples.has(palette)&&![palette.current,palette.upcoming,palette.sung]
      .every(v=>/^#[0-9a-f]{6}$/i.test(v)))return null;
    const sample=sampleFor(palette);
    if(sample.spectrum)return sample.spectrum;
    const art=window.artColorsFor(palette);
    const result=[art.primary,art.secondary,art.accent];
    const used=new Set([sample.primary,sample.secondary,sample.accent]);
    const candidates=[];
    function add(c,L){
      const hex=tint(c,L,c.C>=.012?c.C:0);
      candidates.push({...swatch(hex),hex,w:c.w||0});
    }
    for(const c of sample.colors){
      if(!used.has(c))add(c,clamp(c.L,.28,.92));
    }
    extendSpectrum(result,candidates,.07);
    if(result.length<8){
      // Limited-color art and serialized palettes use tonal steps of the
      // measured colors. Monochrome sleeves remain entirely achromatic.
      candidates.length=0;
      for(const c of used){
        for(let i=0;i<=10;i++)add(c,.25+.07*i);
      }
      extendSpectrum(result,candidates,.001);
    }
    return sample.spectrum=result;
  };

  // Resolve dark and pale scenes independently from the same original hues.
  window.readableInk=(palette,paper=false)=>{
    const sample=sampleFor(palette);
    const side=paper?'onPaper':'onDark';
    if(sample[side])return sample[side];
    const {primary:p,secondary:q,accent:a}=sample;
    // Reserve distinct lightness ranges for the three lyric roles. When
    // two source tints collapse near white, prefer a different sampled hue
    // for the sweep instead of copying a bright background pigment.
    const current=tint(p,paper ? .255 : .869,Math.min(.165,p.C*1.36));
    const upcoming=tint(q,paper ? .398 : .741,Math.min(.122,q.C*1.14));
    const focus=swatch(current),next=swatch(upcoming);
    const sweep=c=>tint(c,paper ? .502 : .970,Math.min(paper ? .14 : .068,c.C*1.20));
    let sung=sweep(a);
    if(sample.colors.length>3&&a.C>.012){
      const score=hex=>{
        const c=swatch(hex);
        return Math.min(distance(c,focus),distance(c,next));
      };
      let best=score(sung);
      if(best<.019)for(const c of sample.colors){
        if(c.C<.025)continue;
        const hex=sweep(c),gap=score(hex);
        if(gap>best+.003){sung=hex;best=gap}
      }
    }
    return sample[side]={current,upcoming,sung};
  };

  window.albumPalette = rgba => {
    const colors=clusters(rgba || []);
    const {primary,secondary,accent}=select(colors);
    const palette=primary.C ? {
      sung:tint(accent,.965,Math.min(.061,accent.C*.76)),
      current:tint(primary,clamp(.805+.17*(primary.L-.60),.774,.855),Math.min(.229,primary.C*1.42)),
      upcoming:tint(secondary,.685,Math.min(.085,secondary.C*.70))
    } : {sung:'#ffffff',current:'#c9c9c9',upcoming:'#9b9b9b'};
    samples.set(palette,{colors,primary,secondary,accent});
    return palette;
  };
})();
