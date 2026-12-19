// Premultiplied, transparent pass over the backdrop. The artwork and disc
// themselves stay in CSS, so this shader never has to upload a cover image.
window.makeResonanceRenderer=canvas=>{
  'use strict';
  const vert=`#version 300 es
  out vec2 uv;
  void main(){
    vec2 q=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
    gl_Position=vec4(q*2.-1.,0.,1.);
    uv=vec2(q.x,1.-q.y);
  }`;
  const frag=`#version 300 es
  precision highp float;
  in vec2 uv;
  out vec4 outColor;
  uniform vec4 transport,action,signal,shape;
  uniform vec3 disc,ink,pearl,trace,rim;
  uniform vec3 tones[5];
  float hash(vec2 p){
    vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
    a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
  }
  float noise(vec2 p){
    vec2 a=floor(p),b=fract(p);b=b*b*(3.-2.*b);
    return mix(mix(hash(a),hash(a+vec2(1,0)),b.x),
               mix(hash(a+vec2(0,1)),hash(a+vec2(1)),b.x),b.y);
  }
  // Distance to a luminous line, smoothed to the physical pixel footprint.
  float glint(float x,float w){
    float d=x/w;
    return 1./(1.+d*d);
  }
  float facets(float wave,float pitch,float width){
    return glint((fract(wave/pitch+.5)-.5)*pitch,width);
  }
  void main(){
    float clock=transport.x;
    float travel=transport.y;
    float flow=transport.z;
    float seed=transport.w;
    float jog=action.x;
    float cue=action.y;
    float wrap=action.z;
    float fade=action.w;
    float level=signal.x;
    float energy=signal.y;
    float kick=signal.z;
    float hit=signal.w;
    float filterAmt=shape.x;
    float gain=shape.y;
    float aspect=shape.z;
    float pixel=shape.w;
    float spin=.28*travel+.13*flow+seed+.57*filterAmt+.47*jog;
    float drift=.18*clock+.21*flow+seed;
    float transient=max(max(abs(jog),cue),hit*.56);
    // Sparse displaced scan bands, keyed to performance events only.
    float row=floor(uv.y*194.);
    float code=hash(vec2(row,seed+floor(clock*5.)));
    float torn=smoothstep(.924,1.,code)*transient;
    vec2 point=(uv-vec2(disc.x,.5))*vec2(aspect,1.);
    point.x+=torn*(.084+.18*jog)+.044*fade;
    float radius=length(point);
    vec2 dir=point/max(.001,radius);
    float angle=atan(point.y,point.x+.00001);
    // Advect several concentric filaments in a folding annulus. The two
    // fields move on different clocks, even when the same phrase is looped.
    vec2 orbit=dir+point*.61;
    float swell=sin(angle*3.+spin)*.036+.023*cos(angle*5.-.71*drift);
    vec2 eddy=vec2(noise(orbit*2.78+vec2(-spin*.76,drift*.41)),
                   noise(orbit.yx*3.13+vec2(spin*.37,drift*.62)))-.5;
    float billow=noise(orbit*5.3+1.55*eddy+vec2(-drift*.39,spin));
    float warp=dot(eddy,vec2(.14,.081))+.027*(billow-.5);
    float bend=swell+warp*(.68+.49*energy+.51*abs(jog));
    float lane=radius-disc.y+bend-.019*level-.016*kick;
    float fold=lane+.057*sin(9.*lane+3.*angle+drift)+.018*eddy.x;
    float aa=clamp(.56*fwidth(lane),pixel*.56,pixel*2.65);
    float pressure=.61+.21*energy+.18*level+.22*hit;
    float veil=exp(-13.*abs(lane));
    float tide=.5+.5*cos(angle*3.+spin*.73+eddy.y*4.);
    float wavelet=.36*facets(fold,.021,aa*.82)+.21*facets(lane+.006*eddy.y,.011,aa*.56);
    // A slight split on either side of the pale core gives a spectral edge.
    // When a palette is available both edges stay within the cover's gamut.
    bool album=disc.z>.5, sampled=disc.z>1.5;
    vec3 base=mix(ink,trace,.31+.19*filterAmt+.16*sin(3.*angle+drift));
    vec3 cold=album?mix(base,trace,.68):mix(base,vec3(.17,.72,1.),.51);
    vec3 warm=album?mix(ink,rim,.78):mix(ink,vec3(1.,.19,.49),.41);
    // Vary the edges with the filament's moving creases. The center line
    // and the broad glow keep the record's main colors.
    if(sampled){
      vec3 braid=mix(tones[0],tones[1],tide);
      cold=mix(cold,braid,.21+.29*billow);
      warm=mix(warm,tones[2],.44-.22*billow);
    }
    float split=.0032+.0028*tide+.011*abs(jog)+.004*hit;
    vec3 fringe=cold*glint(lane-split,aa)+warm*glint(lane+split,aa);
    vec3 whites=album?pearl:mix(pearl,vec3(1.),.54);
    vec3 threads=whites*glint(lane,aa*1.24)*.83+fringe*.59;
    threads+=mix(cold,ink,tide)*wavelet*veil;
    threads+=.38*base*glint(fold-.048,aa)*tide;
    threads+=.055*base*exp(-45.*abs(lane));
    threads*=pressure*(.35+.68*tide);
    // Each falling envelope sweeps a narrow travelling front out from the
    // record. At zero energy its contribution is exactly transparent.
    float low=sqrt(kick);
    float turn=sqrt(wrap);
    float front=radius+.47*bend-disc.y;
    float outer=front-.43*(1.-low)+.055;
    float crest=front-.56*(1.-turn)+.028;
    vec3 wave=mix(base,whites,.43)*low*glint(outer,aa*2.1);
    wave+=mix(cold,whites,.54)*turn*(glint(crest,aa*1.76)+.37*glint(crest-.018,aa));
    wave+=.16*low*base*exp(-68.*abs(outer));
    // The occasional spark follows a tangled strand. No screen-wide pulse.
    vec2 cell=uv*vec2(aspect,1.)*148.;
    vec2 id=floor(cell);
    float particle=hash(id+seed);
    float star=step(.951,particle)*glint(length(fract(cell)-.5),.162);
    float shimmer=.19+.81*pow(.5+.5*sin(particle*933.+2.8*flow),3.);
    vec3 spark=whites;
    if(sampled){
      vec3 fleck=mix(tones[3],tones[4],fract(particle*83.));
      spark=mix(whites,fleck,.74-.24*shimmer);
    }
    vec3 dust=spark*shimmer*star*exp(-7.*abs(lane))*(.74+hit);
    float packet=step(.65,hash(vec2(floor(uv.x*18.+travel),row)));
    float line=step(.52,hash(vec2(floor(uv.y*531.),seed)));
    vec3 broken=torn*packet*line*mix(ink,spark,code)*.63;
    float border=smoothstep(.02,.54,abs(uv.y-.5));
    float side=smoothstep(.26,.79,uv.x);
    float quiet=smoothstep(.006,.33,level+energy+kick+hit+abs(jog)+wrap+fade+cue+abs(filterAmt));
    float opacity=quiet*gain*(.025+.975*max(side,border*.83))*(1.+.39*fade);
    vec3 c=(threads+wave*.72+dust+broken)*opacity;
    float alpha=max(c.r,max(c.g,c.b));
    float a=min(.83,alpha);
    outColor=vec4(c*(a/max(alpha,.0001)),a);
  }`;
  let gl,uniforms,failed=false,previous='';
  const tones=new Float32Array(15);
  let uploaded='';
  const hide=()=>{canvas.hidden=true;previous=''};
  function prepare(){
    gl=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,
      stencil:false,preserveDrawingBuffer:true,powerPreference:'low-power'});
    if(!gl)throw Error('No WebGL 2');
    const program=gl.createProgram();
    for(const [type,source] of [[gl.VERTEX_SHADER,vert],[gl.FRAGMENT_SHADER,frag]]){
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const names=['transport','action','signal','shape','disc','ink','pearl','trace','rim'];
    uniforms=Object.fromEntries(names.map(k=>[k,gl.getUniformLocation(program,k)]));
    uniforms.tones=gl.getUniformLocation(program,'tones[0]');
    uploaded='';
  }
  function tone(key,value,defaultHex){
    const rgb=/^#[0-9a-f]{6}$/i.test(value)?parseInt(value.slice(1),16):defaultHex;
    gl.uniform3f(uniforms[key],(rgb>>16)/255,((rgb>>8)&255)/255,(rgb&255)/255);
  }
  if(canvas){
    canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();failed=true;hide()});
    canvas.addEventListener('webglcontextrestored',()=>{uniforms=null;failed=false;previous=''});
  }
  return (p,d,preview)=>{
    if(!canvas)return;
    if(failed||p.blackout||d.fx===false||!(d.intensity>0)||(!p.playing&&!p.scratch))return hide();
    if(!uniforms){
      try{prepare()}catch(e){failed=true;hide();console.warn('Artwork overlay disabled',String(e));return}
    }
    // Compute size from the parent, also when the canvas is currently hidden.
    const w=canvas.parentElement.clientWidth,h=canvas.parentElement.clientHeight;
    if(!w||!h)return hide();
    const scale=Math.min(devicePixelRatio||1,Math.sqrt((preview?790000:2200000)/(w*h)));
    const W=Math.max(1,Math.round(w*scale)),H=Math.max(1,Math.round(h*scale));
    const aspect=w/h,record=d.back==='vinyl',sleeve=d.back==='album'&&d.albumFit;
    const radius=record?Math.min(.245*aspect,.47):sleeve?Math.min(.185*aspect,.34):.359;
    const x=record?1.04-radius/aspect:sleeve?.931-radius/aspect:.808;
    const gain=Math.min(1.6,d.intensity*.01);
    const params=[p.clock||0,p.travel??p.time??0,p.flow??p.clock??0,((d.seed||0)>>>0)*3.537e-9,
      (p.scratch||0)*(p.scratchDir||1),p.cue||0,p.wrap||0,p.fade||0,
      p.level||0,p.energy||0,p.kick||0,p.attack||0,p.filter||0,gain,aspect,1/H];
    const art=d.artColors;
    const ink=art?.primary||d.accent||'#7db2f4',pearl=art?.highlight||'#fcfaff',trace=art?.secondary||'#b8caf9';
    const palette=art&&Array.isArray(d.spectrum)&&d.spectrum.length===8&&
      d.spectrum.every(c=>/^#[a-f\d]{6}$/i.test(c))?d.spectrum.join(''):'';
    const key=[W,H,x,radius,ink,pearl,trace,art?.accent,palette,...params].join('/');
    if(!canvas.hidden&&previous===key)return;
    previous=key;
    if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H;gl.viewport(0,0,W,H)}
    gl.uniform4fv(uniforms.transport,params.slice(0,4));
    gl.uniform4fv(uniforms.action,params.slice(4,8));
    gl.uniform4fv(uniforms.signal,params.slice(8,12));
    gl.uniform4fv(uniforms.shape,params.slice(12));
    if(palette&&palette!==uploaded){
      for(let i=0;i<5;i++){
        const rgb=parseInt(d.spectrum[i+3].slice(1),16);
        tones[i*3]=(rgb>>16)/255;
        tones[i*3+1]=(rgb>>8&255)/255;
        tones[i*3+2]=(rgb&255)/255;
      }
      gl.uniform3fv(uniforms.tones,tones);
      uploaded=palette;
    }
    gl.uniform3f(uniforms.disc,x,radius+(record?.073:sleeve?.122:.018),palette?2:art?1:0);
    tone('ink',ink,0x94b9ff);
    tone('pearl',pearl,0xffffff);
    tone('trace',trace,0xadcfff);
    if(art)tone('rim',art.accent,0xffffff);
    gl.drawArrays(gl.TRIANGLES,0,3);
    canvas.hidden=false;
  };
};
