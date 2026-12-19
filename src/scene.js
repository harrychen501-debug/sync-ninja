// Separate song travel, elapsed play time and accumulated audio flow. Loops
// can return to a cue while secondary fields continue evolving.
window.makeSceneRenderer=(sky,fallback)=>{
  'use strict';
  const modes=['mesh','tunnel','trance','static','ascii','warp','psy','bubble','crush','peach','jelly'];
  const common=`#version 300 es
precision highp float;
precision highp int;
uniform vec2 resolution;
uniform float clockSec, seed, kick, attack, energy, scratch;
uniform int mode;
uniform vec3 accent,inkA,inkB,inkC;
// Keep the scene pigments independent of text contrast. Ink swatches are for
// type and can be almost white, so they cannot safely drive emitted light.
uniform bool cover;
uniform vec3 artBase,artPrimary,artSecondary,artAccent,artHighlight,artPaper,artShadow;
uniform float flight,travel,flowSec,scratchDir,wrap,cue,fade,filterMap,level,drive,bpm,profile;
uniform bool rich;
uniform vec3 dyes[8];
// Hold each pigment across a region. Short transitions avoid muddy bands.
vec3 pigment(float phase){
  float band=fract(phase)*8.;
  int i=int(floor(band))&7;
  return mix(dyes[i],dyes[(i+1)&7],smoothstep(.58,.98,fract(band)));
}
mat2 turn(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
float hash(vec2 x) {
  vec3 p = fract(x.xyx*vec3(.1031,.1030,.0973));
  p += dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
float noise(vec2 p) {
  vec2 s=floor(p);
  vec2 f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(s),hash(s+vec2(1,0)),f.x),
             mix(hash(s+vec2(0,1)),hash(s+vec2(1)),f.x),f.y);
}
float fbm(vec2 p) {
  mat2 m=mat2(1.76,1.17,-1.17,1.76);
  float f=.52*noise(p); p=m*p+2.8;
  f+=.27*noise(p); p=m*p-4.1;
  f+=.14*noise(p); p=m*p;
  return f+.07*noise(p);
}
`;
  // 5 x 7 bitmap alphabet (columns, least significant bit first). Keeping
  // it local makes the GPU and fallback independent of the installed fonts.
  const typeface='.:,-=+!/*()<>?z0123456789X&%#MW@';
  const bitmap=[
    [0,0,96,0,0],[0,0,54,0,0],[0,64,48,0,0],[8,8,8,8,8],
    [20,20,20,20,20],[8,8,62,8,8],[0,0,95,0,0],[32,16,8,4,2],
    [20,8,62,8,20],[0,28,34,65,0],[0,65,34,28,0],[8,20,34,65,0],
    [0,65,34,20,8],[2,1,81,9,6],[68,100,84,76,68],[62,81,73,69,62],
    [0,66,127,64,0],[66,97,81,73,70],[33,65,69,75,49],[24,20,18,127,16],
    [39,69,69,69,57],[60,74,73,73,48],[1,113,9,5,3],[54,73,73,73,54],
    [6,73,73,41,30],[99,20,8,20,99],[54,73,85,34,80],[35,19,8,100,98],
    [20,127,20,127,20],[127,2,12,2,127],[127,32,24,32,127],[62,65,93,85,30]
  ];
  // One small texture per decoded sleeve. RGB is the local ink color and A
  // is the glyph weight. Stretch the middle 96% of the tonal range, then
  // bring back small contours that would be lost in a coarse character grid.
  const maps=new WeakMap(), side=192;
  let plate=null, uploaded=null, sleeveTexture=null, mapSerial=0;
  function readSleeve(img){
    if(!img?.naturalWidth||!img.naturalHeight)return null;
    if(maps.has(img))return maps.get(img);
    const c=document.createElement('canvas');
    c.width=c.height=side;
    const g=c.getContext('2d',{alpha:false,willReadFrequently:true});
    let data;
    try{
      g.imageSmoothingQuality='high';
      g.drawImage(img,0,0,side,side);
      data=g.getImageData(0,0,side,side).data;
    }catch{
      maps.set(img,null);
      return null;
    }
    const lum=new Uint8Array(side*side), hist=new Uint32Array(256);
    for(let i=0,k=0;i<lum.length;i++,k+=4){
      const r=data[k],b=data[k+2],green=data[k+1];
      const y=.2126*r+.7152*green+.0722*b;
      lum[i]=Math.round(y*.68+Math.max(r,green,b)*.32);
      hist[lum[i]]++;
    }
    const quantile=q=>{
      let at=lum.length*q;
      for(let i=0;i<256;i++)if((at-=hist[i])<=0)return i;
      return 255;
    };
    const lo=quantile(.02),hi=quantile(.98);
    const span=Math.max(52,hi-lo),floor=lo-(span-hi+lo)*.5;
    for(let i=0;i<lum.length;i++){
      const edge=i<side||i>=lum.length-side||!(i%side)||i%side===side-1?0:
        Math.abs(4*lum[i]-lum[i-1]-lum[i+1]-lum[i-side]-lum[i+side]);
      const contrast=.77*(lum[i]-floor)/span+.23*lum[i]/255;
      data[4*i+3]=255*(contrast+Math.min(.21,edge*.0021));
    }
    const value={data:new Uint8Array(data.buffer),ratio:img.naturalWidth/img.naturalHeight,id:++mapSerial};
    maps.set(img,value);
    return value;
  }
  function bindSleeve(h){
    // The glyph atlas always occupies unit zero. Keep a complete texture
    // on unit one even when an image has not arrived yet.
    gl.uniform1i(h.sleeve,1);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D,sleeveTexture);
    if(uploaded!==plate){
      if(plate)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,side,side,0,gl.RGBA,gl.UNSIGNED_BYTE,plate.data);
      else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      uploaded=plate;
    }
    gl.activeTexture(gl.TEXTURE0);
  }
  function uploadGlyphs(){
    const atlas=new Uint8Array(256*8);
    bitmap.forEach((columns,i)=>columns.forEach((bits,x)=>{
      for(let y=0;y<7;y++)atlas[256*y+i*8+1+x]=(bits>>y&1)*255;
    }));
    const tex=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,256,8,0,gl.RED,gl.UNSIGNED_BYTE,atlas);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  }
  // Trace one ray per discrete character cell. Domain bending, camera roll and
  // the frequency of the sheet are evaluated on separate time scales.
  const asciiVertex=common+`
out vec4 radiance;
flat out int shape;
out float sizePx;
uniform int pass;
uniform sampler2D sleeve;
uniform float sleeveRatio, noLyrics, naturalInk, artScale, artMotion;
void printSleeve(){
  // Keep an aligned field of glyphs and a second, advection-driven spray.
  // The cover and both layers use CSS background-size:cover, centered.
  float pitch=max(6.,resolution.y/107.);
  float cols=ceil(resolution.x/pitch)+2.;
  float count=cols*ceil(resolution.y/(1.20*pitch));
  bool spray=float(gl_VertexID)>=count;
  float id=mod(float(gl_VertexID),count);
  vec2 cell=vec2(mod(id,cols)-.5,floor(id/cols)+.5);
  vec2 pixel=cell*vec2(pitch,1.20*pitch);
  float fit=max(resolution.y,resolution.x/sleeveRatio)*artScale;
  vec2 extent=vec2(sleeveRatio,1.)*fit;
  vec2 origin=pixel-resolution*.5;
  vec2 uv=origin/extent+.5;
  vec2 q=origin/resolution.y;
  float r=length(q);
  vec2 dir=q/max(r,.001);
  vec2 curl=vec2(-dir.y,dir.x);
  float n=hash(cell+seed);
  float t=travel*.54+flowSec*.82+clockSec*.53+seed;
  float word=hash(cell+floor(t*5.));
  float line=hash(vec2(cell.y,floor(t*7.)+seed));
  float beat=clamp(kick+.42*attack+.78*wrap,0.,1.);
  float hit=clamp(.74*attack+cue+.6*wrap,0.,1.);
  float motion=smoothstep(.58,1.,artMotion)*min(1.45,drive);
  float slice=step(.958-.147*hit-.13*scratch,line);
  vec4 texel=textureLod(sleeve,clamp(uv,.001,.999),0.);
  float v=texel.a;
  float pulse=sin(24.*r-4.2*t+filterMap*2.);
  float drift=sin(7.8*q.y-1.32*t)+cos(14.*q.x+1.1*t);
  float spark=smoothstep(.52,.99,n);
  float phase=fract(.18*flight+.24*flowSec+.13*clockSec+seed+n*.16-.32*r);
  float crest=sin(phase*3.141593);
  float wave=smoothstep(.4,1.,crest)*(.58+.42*sin(t*.6+6.*q.y));
  float slip=(line-.5)*2.;
  vec2 pull=dir*(.032*beat+.008*pulse+.007*level)*smoothstep(.02,.54,r);
  pull+=curl*(.006*drift+.13*scratch*scratchDir+.043*wrap)*smoothstep(.02,.6,r);
  pull.x+=slice*slip*(.042+.12*hit)+scratchDir*scratch*(.015+.105*line);
  if(spray){
    float depth=phase*phase*(.16+.2*energy+.21*beat)+hit*.17;
    pull+=dir*depth*(.3+.98*spark)+curl*(.052*wave*drift+.043*pulse+.082*wrap)*(.16+spark);
    pull.x+=scratchDir*scratch*(.08+.23*spark);
  }else{
    // Strong transients tear narrow bands away from their exact home cells.
    pull+=spark*(dir*(.068*beat+.11*hit)+curl*(.025*wave+.03*hit)*drift);
  }
  pixel+=resolution.y*pull*motion;
  float scan=pow(max(0.,cos(9.8*q.y+2.*t+.34*drift)),36.);
  float w=clamp(v+.072*word+.115*scan+.05*beat-.052,0.,1.);
  float glyph=clamp(floor(31.*w+.95*n),0.,31.);
  if(w>.8)glyph=word>.56?28.:(word>.33?29.:31.);
  if(slice>.5&&word>.34)glyph=15.+floor(word*10.);
  if(w<.1)glyph=floor(n*4.);
  shape=4+int(glyph);
  if(slice>.5&&word>.88&&motion>.1)shape=39;
  vec3 bright=cover?artHighlight:vec3(1.,.97,.91);
  vec3 mid=cover?mix(artPrimary,artSecondary,smoothstep(.19,.77,v)):vec3(.98,.032,.012);
  vec3 dye=mix(mid,bright,smoothstep(.66,1.,w));
  vec3 ink=cover?mix(texel.rgb,dye,.15):(naturalInk>.5?texel.rgb:dye);
  if(rich&&spray)ink=mix(ink,pigment(.48*wave+.29*q.y+.11*t+.12*line),.72);
  ink=mix(ink,bright,.21*scan+.34*hit*spark);
  float strength=.09+1.54*sqrt(w)+.23*beat+.12*level;
  strength*=mix(.48,1.,max(noLyrics,smoothstep(.18,.7,pixel.x/resolution.x)));
  if(spray)strength*=motion*crest*(.11+.47*wave+.38*beat+.34*hit)*(.11+.9*spark)*smoothstep(.06,.5,w);
  radiance=vec4(ink*strength,1.);
  sizePx=pitch*(1.03+.13*w+.13*beat*spark);
  if(spray)sizePx*=.68+phase*.75+beat*.25;
  gl_PointSize=sizePx;
  gl_Position=vec4(pixel/resolution*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}
float sheet(vec3 p,vec4 state,vec3 phase){
  float shell=length(p*vec3(.86,.92,.93))-1.35;
  p.xz=turn(.54*p.y+state.z+p.z*.17)*p.xz;
  p.xy=turn(state.w+.21*p.z)*p.xy;
  p*=state.x;
  p+=phase+.36*sin(1.8*p.zxy+phase.yzx);
  float field=dot(sin(p),cos(p.yzx))+.29*dot(cos(p*2.12),sin(p.zxy*1.42+phase));
  return max(shell,(abs(field+state.y)-.19)/state.x);
}
void main(){
  if(sleeveRatio>0.){printSleeve();return;}
  float pitch=max(7.,resolution.y/69.);
  float columns=ceil(resolution.x/pitch)+2.;
  float id=float(gl_VertexID);
  vec2 cell=vec2(mod(id,columns)-.5,floor(id/columns)+.5);
  vec2 pixel=cell*vec2(pitch,1.32*pitch);
  vec2 u=pixel/resolution;
  float t=travel*.35+flowSec*.12+seed+.056*profile;
  float era=clockSec*.139+seed;
  float morph=noise(vec2(seed+.064*clockSec,1.42+profile));
  float phrase=noise(vec2(seed+.191*flowSec,1.88));
  float pace=clamp((bpm-75.)/90.,0.,1.);
  float n=hash(cell+vec2(seed,4.));
  float line=hash(vec2(cell.y,floor(.62*clockSec)+seed));
  float cut=step(.949-.087*attack,line);
  float grit=hash(cell+floor(t*(3.4+1.2*pace)));
  float offset=(line-.5)*(.071*cut+.24*scratch+.22*cue);
  vec2 q=(u-vec2(.707+.074*sin(.72*era),.5+.078*sin(1.32*era)))*vec2(resolution.x/resolution.y,1.);
  q.x+=offset+scratchDir*.08*scratch;
  q=turn(.17*fade+.082*filterMap)*q;
  q.x+=.13*sin(q.y*4.+t)*(morph-.5);
  q.y+=.16*cos(q.x*4.+era)*(phrase-.5)+.043*attack;
  q*=vec2(.92+.31*morph,1.08-.34*morph);
  q*=2.14-.12*kick-.23*wrap-.08*level;
  vec3 ro=vec3(q,-2.23);
  vec3 ray=normalize(vec3(q*.16,1.));
  vec4 state=vec4(2.67+.81*sin(.73*era)+.39*energy+.79*phrase,
                 .48*sin(t*.442)+.26*filterMap,t*.46,era*.52+.31*scratchDir*scratch);
  vec3 phase=vec3(t*.74,sin(t*.43)*2.,era*.83);
  float depth=.55;
  bool hit=false;
  vec3 surf;
  float closest=10.;
  for(int i=0;i<33;i++){
    surf=ro+depth*ray;
    float d=sheet(surf,state,phase);
    closest=min(closest,d);
    if(d<.018){hit=true;break;}
    depth+=max(.016,d*.40);
    if(depth>3.93)break;
  }
  float ridge=0.,shine=0.,fog=0.;
  if(hit){
    vec2 e=vec2(.012,0.);
    float center=sheet(surf,state,phase);
    vec3 normal=normalize(vec3(sheet(surf+e.xyy,state,phase),
                      sheet(surf+e.yxy,state,phase),sheet(surf+e.yyx,state,phase))-center+.00001);
    vec3 key=normalize(vec3(cos(era*.58),-.78,-.62));
    float diffuse=max(0.,dot(normal,key));
    float rim=1.-abs(dot(ray,normal));
    ridge=.19+.4*rim+.72*diffuse+.12*n;
    shine=smoothstep(.59,.98,diffuse+.21*rim);
    fog=exp(-.67*max(0.,depth-1.));
  }
  float trace=exp(-12.*max(closest,0.));
  float darkSide=smoothstep(.19,.66,u.x+.52*abs(u.y-.5));
  float side=.13+.87*darkSide;
  float density=clamp((ridge*fog+.12*trace)*(.91+.27*level+.09*kick),0.,1.);
  float raw=(1.-smoothstep(.08,.28,density))*(.17*step(.976,n)+.1*step(.885,grit));
  float beam=step(.961,line)*step(.56,hash(vec2(floor(cell.x/12.),cell.y+seed)))*(.22+.48*grit);
  float strength=(density+beam+raw+trace*.1)*side;
  float glyph=clamp(floor(density*25.+(n+grit)*4.-1.),0.,31.);
  if(cut>.5||n>.84)glyph=15.+floor(grit*10.);
  if(density<.08&&beam==0.)glyph=floor(n*5.);
  shape=4+int(glyph);
  vec3 vermilion=cover ? mix(artPrimary,artSecondary,.61*smoothstep(.19,.89,ridge)*fog) : vec3(1.,.033,.018);
  vec3 chalk=cover ? artHighlight : vec3(1.,.97,.93);
  if(cover)vermilion=mix(vermilion,artAccent,.84*smoothstep(.57,1.,density+.27*beam));
  float ice=smoothstep(.39,.86,shine*fog+.25*density+.33*step(.91,n)+.22*attack);
  vec3 color=mix(vermilion, chalk, max(ice,step(.974,line)));
  if(line>.948&&n>.88){
    // A few narrow horizontal breaks, not a screen-wide pulse.
    float stroke=.58+.23*grit;
    pixel.x+=(grit-.5)*pitch*6.;
    shape=39;
    strength=stroke*(.31+.61*density)*side;
    pitch*=2.1+3.8*n;
  }
  sizePx=pitch*1.08;
  radiance=vec4(color*strength*1.51,1.);
  gl_Position=vec4(pixel/resolution*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  gl_PointSize=sizePx;
}`;
  const paperVertex=common+`
out vec2 uv;
void main(){
   vec2 pos=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
   gl_Position=vec4(pos*2.-1.,0.,1.);
   uv=vec2(pos.x,1.-pos.y);
}`;
  const journey=`// One position along the camera track for the entire scene. Every ribbon,
// dust streak and arc is projected relative to this path in world space.
vec2 axis(float distance){
  float m=seed+distance*.102;
  float yaw=sin(m)+.52*sin(m*1.79+1.1);
  float pitch=cos(m*1.17)+.49*cos(m*2.08+seed);
  return vec2(.122*yaw,.091*pitch);
}
vec2 center(float distance){
  return vec2(.064,0.)+axis(distance+11.)+vec2(.085*scratch*scratchDir,.027*filterMap);
}
vec3 plasma(float a, float f){
  float wind=.5+.5*sin(2.*a+.17*f+1.34*sin(a+.081*f)+seed);
  float change=.5+.5*sin(f*.053+seed*.45);
  if(cover){
    vec3 vapor=mix(artPrimary,artSecondary,.82*change*change);
    vec3 flare=mix(artSecondary,artAccent,.35+.65*change);
    vec3 streak=mix(vapor,flare,smoothstep(.28,.64,wind));
    if(rich)streak=mix(streak,pigment(a*.159155+.021*f+.25*wind+.08*change),.86);
    return mix(streak,artHighlight,.47*smoothstep(.9,.999,wind));
  }
  vec3 cobalt=vec3(.082,.29,1.);
  vec3 lava=vec3(1.,.098,.023);
  vec3 blue=mix(cobalt,vec3(.084,.76,.95),change*change);
  vec3 sun=mix(lava,vec3(1.,.29,.048),change);
  vec3 rgb=mix(blue,sun,smoothstep(.22,.52,wind));
  rgb=mix(rgb,vec3(1.,.77,.55),.73*smoothstep(.82,.998,wind));
  return mix(rgb,inkA,.068);
}
`;
  const paperFragment=common+journey+`
// Log-polar projection keeps each corolla locked to its world radius. Crossing
// a beat or reversing the turntable never restarts the flower at the center.
const float tauP=6.28318530718;
float seamP(float x){return abs(fract(x+.5)-.5);}
float threadP(float d,float w){
  d/=w;
  return 1./(1.+d*d);
}
vec3 dyeP(float x){
  if(cover){
    if(rich)return pigment(x+.023*flowSec);
    // For palettes made by earlier versions the
    // short joins keep the filigree distinct even for complementary colors.
    float wheel=fract(x+.3)*3.;
    float amount=smoothstep(.18,.82,fract(wheel));
    if(wheel<1.)return mix(artPrimary,artAccent,amount);
    if(wheel<2.)return mix(artAccent,artSecondary,amount);
    return mix(artSecondary,artPrimary,amount);
  }
  vec3 rgb=.5+.5*cos(tauP*(x+vec3(0.,.667,.333)));
  return .996*rgb*rgb*rgb+.004;
}
vec3 psy(vec2 uv,float grain){
  float clock=clockSec*.31+flowSec*.088;
  float turntable=scratch*scratchDir;
  float t=seed+.174*travel+.11*flowSec+clockSec*.076;
  float dolly=.086*flight+.031*flowSec+.038*kick+.046*wrap;
  float angle=.092*travel+.096*sin(t*1.7)+seed+.17*turntable+.06*cue;
  float n=10.+2.*floor(mod(seed+.32*profile,4.));
  vec2 origin=vec2(.546+.044*sin(clock*.51+seed),.5+.062*sin(t*.88+seed));
  vec2 p=(uv-origin)*vec2(resolution.x/resolution.y,1.);
  p.x+=.041*turntable*(.51+cos(p.y*4.));
  p.y+=p.x*.12*fade;
  p*=1.+.056*cos(clock+p.y*2.)+.09*filterMap;
  float radius=length(p)+.0001;
  float a=atan(p.y,p.x+.00001);
  float s=log2(radius);
  float z=s-dolly;
  float f=.5+.48*cos(.81*t+.33*z);
  float roll=.062*sin(1.95*s+.41*t)+.014*filterMap*s;
  float x=(a-angle+roll)*n/tauP;
  float y=z+.083*sin(.67*t+3.*s);
  // Pointed outer petals and a second counter-rotating violet filigree.
  float phi=x+.098*cos(2.67*y+.62*t);
  float u=2.*seamP(phi),v=2.*seamP(y+.038*cos(phi*tauP));
  float ridge=u+v+.71*u*v+.089*sin(t*1.77+z)*sin(6.283185*v)*u;
  float d=ridge-1.;
  float aa=clamp(.54*fwidth(ridge),.002,.092);
  float da=clamp(.79/(resolution.y*radius),.0005,.057);
  float beam=threadP(d,aa+.006);
  float velvet=threadP(d,.067);
  float chevron=threadP(seamP(d*5.5),min(.24,aa*4.+.017))*(1.-smoothstep(.06,.5,abs(d)));
  float lace=threadP(seamP(d*19.),min(.22,aa*11.+.05))*(1.-smoothstep(.08,.46,abs(d)));
  vec3 flower=dyeP(.863+.047*sin(2.8*v+z+t)+.035*filterMap);
  vec3 frost=mix(dyeP(.512+.052*sin(t*.48+s+2.3*u)),cover?artSecondary:vec3(.015,.89,1.),.45);
  vec3 violet=cover?mix(artShadow,artPrimary,.7):mix(vec3(.35,.019,1.),inkA,.074);
  vec3 ink=(cover?artBase:vec3(.009,.003,.025))+.006*grain;
  float silk=.55+.45*cos(9.*u-6.*v+2.*t);
  ink+=mix(violet,flower,.68+.26*sin(4.18*z-t))*
        (beam*1.05+.47*velvet+.68*chevron+.39*lace)*(.68+.56*silk);
  ink+=frost*threadP(d-.062,.75*aa+.004)*.77;
  float pod=(1.-u)*(1.+.62*(1.-v))+(1.-v);
  float scallop=pod+.024*cos((u-v)*28.+t);
  float arch=threadP(scallop-.714,aa+.006)+.4*threadP(scallop-.631,aa);
  float lace2=threadP(seamP(scallop*11.),min(.17,aa*5.+.023));
  float fines=lace2*smoothstep(.36,.71,pod)*(1.-smoothstep(.78,.94,pod));
  ink+=mix(frost,flower,.45+.43*cos(3.4*y+t))*(arch*.58+.53*fines);
  ink+=frost*(.089+.064*energy)*threadP(pod-.63,.22);
  float outer=(a+.65*angle+.2*sin(.78*s+t))*n/tauP;
  float path=seamP(1.21*z+.264*cos(tauP*outer)+.11*cos(tauP*outer*2.+1.15*clock));
  float ribs=threadP(path,.004+da*2.)+.29*threadP(path-.033,.002+da*1.5);
  ink+=mix(violet,frost,smoothstep(.37,1.,f))*ribs*(.16+.33*sin(u*1.7));
  // Nested, curved lozenges give each petal its own fine lacework.
  vec2 weave=vec2((1.01+.86*v)*(u+.009),v*(1.+1.18*u));
  vec2 mesh=vec2(weave.x+weave.y,weave.x-weave.y)*7.;
  float net=min(seamP(mesh.x),seamP(mesh.y));
  float inside=1.-smoothstep(.52,.9,ridge);
  float web=threadP(net,min(.27,da*10.+.026))*inside;
  ink+=mix(frost,flower,v)*web*(.19+.61*f);
  ink+=violet*threadP(ridge-.54,.013+aa)*.44;
  // Sample a pair of diverging dotted trajectories in each sector at
  // discrete depths. Dot spacing and diameter grow toward the observer.
  float row=floor(y*22.+.5);
  float h=row/22.;
  float advance=(y-h)*.69;
  float spin=(a-angle*.38+.037*cos(t*2.+s*.69)+.019*sin(2.*s+t))*n/tauP;
  float lobe=seamP(h)*2.;
  float form=mix(lobe,.5-.5*cos(lobe*3.14159265),.8*f);
  float spread=.5*form;
  float dist=min(seamP(spin+spread),seamP(spin-spread))*tauP/n;
  float r=length(vec2(dist,advance));
  float crest=1.-smoothstep(.009,.082,seamP(h*2.));
  float bead=.0076+.0084*crest+.002*kick+.002*energy;
  float pixels=clamp(da*.91,.0008,.014);
  float dots=1.-smoothstep(bead-pixels,bead+pixels,r);
  vec3 fluorescent=dyeP(.60+.287*sin(1.78*h+t+.72*row)+.034*filterMap);
  vec3 lime=cover?mix(artAccent,artHighlight,.24):vec3(.67,1.,.08);
  vec3 beadColor=mix(fluorescent,lime,.93*crest);
  float sparkle=threadP(r,.025);
  float halo=threadP(r-bead*1.45,pixels+.0015)*crest;
  ink=mix(ink,.36*ink,threadP(r,bead*1.46));
  ink+=beadColor*((1.34+.24*attack)*dots+.28*sparkle)+mix(frost,flower,f)*halo*.93;
  float wing=seamP(spin);
  float fan=length(vec2((wing-.5*mix(form,1.-form,.19))*tauP/n,advance*.9));
  float spokes=length(vec2((wing-.5*mix(form,1.-form,.34))*tauP/n,advance*.9));
  float little=1.-smoothstep(.005-pixels,.005+pixels,fan);
  float tiny=1.-smoothstep(.003-pixels,.003+pixels,spokes);
  ink+=mix(flower,frost,lobe)*(little+.54*tiny)*smoothstep(.07,.39,abs(form-.5));
  ink+=.57*flower*threadP(r-.022,pixels+.001)*crest;
  // A compact sunburst resolves the otherwise subpixel detail at the pole.
  float pupil=.042+.006*cos(clock*1.76)+.005*level;
  float rays=threadP(seamP((a+.44*angle)*n*2./tauP),.06);
  float pupilD=radius/pupil;
  vec3 iris=mix(lime,frost,min(1.,pupilD*.61))*(.18+.79*rays);
  iris+=flower*threadP(pupilD-1.,.086)+lime*threadP(pupilD-.82,.041);
  iris+=1.14*lime*exp(-3.9*pupilD);
  iris+=frost*threadP(pupilD-1.18+.07*cos(x*tauP),.051);
  iris+=flower*threadP(pupilD-1.37-.09*cos(x*tauP),.061);
  ink=mix(iris,ink,smoothstep(1.,1.65,pupilD));
  float gate=.54+.46*smoothstep(.13,.53,uv.x+.44*abs(uv.y-.5));
  return ink*gate*(.86+.13*level+.12*energy+.09*wrap);
}

vec3 corridor(vec2 p, float grain){
  vec2 q=(p-.5)*vec2(resolution.x/resolution.y,1.)-center(flight);
  float r=length(q)+.0001;
  float z=1./(r+.044);
  float advance=flight+z;
  float phase=advance*.23+seed;
  float bend=.32*sin(phase*.73)+.39*cos(phase*1.07+seed)+.13*filterMap;
  vec2 n=turn(bend)*(q/r);
  float a=atan(n.y,n.x);
  // Irregular layers of slow gas, stretched fibers and receding ripples.
  float billow=noise(4.3*n+vec2(phase*.52,seed));
  float twist=.18*billow+.09*sin(5.*a+phase*.41);
  n=turn(twist)*n;
  float lanes=noise(n*17.+advance*.22);
  float wisp=noise(n*62.+advance*.78);
  float hi=noise(n*208.+advance*.94);
  float rim=sin(5.6*advance-5.*a+6.*lanes+2.*billow);
  float spire=.15+.85*smoothstep(.21,.98,.37*lanes+.19*wisp+.55*billow);
  float fiber=pow(wisp,3.)*.97+.42*hi*hi+.18*lanes+.22;
  float depth=smoothstep(.021,.088,r);
  float drift=exp(-2.68*r);
  float core=exp(-27.*abs(r-.06-.02*billow));
  float wave=pow(max(0.,rim),8.)*smoothstep(.12,.42,r);
  vec3 hue=plasma(a,advance);
  float fog=(.16+.23*drift+.12*wave)*spire*fiber*(.85+.24*energy+.24*kick);
  if(cover){
    vec3 gas=artBase+hue*(fog+.052*core)+artSecondary*(.16*drift);
    gas+=artPrimary*core*(.18+.31*billow);
    return mix(.49*artBase,gas,depth)+.025*(grain-.5);
  }
  vec3 gas=hue*(fog+.052*core)+vec3(.012,.011,.029)+vec3(.019,.055,.14)*drift;
  gas+=vec3(.12,.27,.52)*core*(.24+.43*billow);
  return mix(vec3(.005,.004,.011),gas,depth)+.025*(grain-.5);
}

in vec2 uv;
out vec4 outputColor;
vec3 trance(vec2 p, float grain){
  float t=travel*.25+flowSec*.116+clockSec*.041+seed;
  p+=.07*vec2(scratchDir*scratch+cue*cos(p.y*14.),fade*sin(6.*p.x));
  vec2 u=p-.5;
  u.x*=1.6;
  float edge=smoothstep(.32,.9,length(u*vec2(.98,1.42)));
  vec2 q=u*(3.1+.13*sin(.41*t)+.44*wrap+.19*level);
  q=turn(.31*sin(clockSec*.21)+filterMap*.38+.18*scratchDir*scratch)*q;
  // Layered warp keeps neighboring strands moving together, like an ink wash.
  q+=.59*vec2(sin(q.y*1.8+.4*t),cos(q.x-t*.26));
  q+=.26*vec2(sin(3.*q.y+t),sin(q.x*2.5-.6*t));
  q+=.56*vec2(fbm(q*1.2+vec2(.21*t,8.)),fbm(q*1.32+vec2(5.,-.19*t)));
  float bloom=fbm(q+vec2(23.,t*.21));
  q+=.10*vec2(sin(4.*q.y+t),sin(5.*q.x-.7*t))+.13*(bloom-.5);
  float drift=smoothstep(.25,.66,bloom+.09*energy);
  float weight=clamp(edge*(.36+1.1*drift)+.025,0.,1.);
  float density=min(36.,resolution.y/18.);
  vec2 cell=q*vec2(1.05,.68)*density;
  float n=hash(floor(cell)+seed);
  cell+=.25*(n-.5)+vec2(.012,-.043)*kick+.10*(grain-.5);
  vec2 offset=fract(cell)-.5;
  float diameter=weight*(.18+.27*drift+.13*n+.08*attack);
  float ink=1.-smoothstep(diameter-.09,diameter+.10,length(offset));
  float stripe=1.-smoothstep(diameter*.28,diameter*.65+.06,abs(offset.y));
  ink=mix(ink,stripe,.55*drift);
  ink*=.6+.45*grain;
  vec3 jade=cover?mix(artShadow,artSecondary,.24):vec3(.176,.154,.053)+.06*accent;
  vec3 ochre=cover?mix(artPrimary,artAccent,.29*drift):vec3(.846,.237,.034)+.04*accent;
  if(rich){
    ochre=mix(ochre,pigment(.51*bloom+.27*q.y+.045*t),.89);
    jade=mix(jade,pigment(.21*q.x+.24*drift+.053*t),.36);
  }
  vec3 base=cover?artPaper:vec3(.964,.94,.891);
  vec3 dye=mix(jade,ochre,smoothstep(.49,.83,p.x+.21*(bloom-.6)));
  float pigment=weight*(.07+.91*ink)+max(0.,weight-.6)*.27;
  return mix(base,dye,pigment)+.073*(grain-.5);
}
vec3 staticInk(vec2 p,float grain){
  // Coarse print screen and independent horizontal signal fragments.
  float t=.71*travel+.46*flowSec+.36*clockSec+seed;
  float driftPhase=.48*flowSec+.31*travel+profile;
  p.y+=.009*sin(driftPhase*.51)+.018*wrap+.006*filterMap;
  float row=floor(p.y*247.);
  float slice=floor(p.y*69.);
  float scan=floor(p.y*float(min(680.,resolution.y)));
  float swipe=hash(vec2(row,seed));
  float torn=hash(vec2(slice,seed+14.));
  float drift=sin(t*.52+slice*.94);
  float jump=step(.9,swipe)*(.047+.15*scratch+.06*attack)*sin(floor(t*5.)+row);
  float x=p.x+.024*drift+.07*(torn-.5)+jump
    +.18*scratch*scratchDir*(.26+torn)+cue*.18*swipe+.087*level+.05*wrap-.077*fade
    +.047*sin(driftPhase+p.y*6.+seed)+.1*filterMap*(p.y-.5);
  // A set of broad irregular patches, held through the song's transitions.
  float lane=p.y*(4.87+.48*sin(driftPhase*.24))+.14*sin(.64*t)+.135*sin(p.y*17.+seed+.19*t)+.03*sin(p.y*29.+t*.24);
  float rib=abs(fract(lane)-.5);
  float core=1.-smoothstep(.07,.39,rib);
  float front=smoothstep(.48,.94,x+.08*core);
  float cluster=hash(vec2(floor(p.x*13.+.17*t),floor(p.y*22.)+seed));
  float block=hash(vec2(floor(x*24.-.18*t),slice));
  float power=.59*front+.25*cluster+.2*block+.12*energy+.08*kick;
  vec2 grid=vec2(p.x*124.,p.y*73.);
  float gridRow=floor(grid.y);
  float bend=hash(vec2(gridRow+seed,8.));
  grid.x+=.11*sin(t*.7+gridRow*.11)+step(.81,bend)*.48*sin(t*1.6+bend*21.);
  float point=hash(floor(grid)+seed);
  vec2 dotCoord=fract(grid)-.5;
  float radius=clamp(.018+.31*power+.079*(point-.5),.045,.43);
  float dots=1.-smoothstep(radius-.066,radius+.066,length(dotCoord));
  float stipple=dots*front*(.35+.65*power)*(.5+.55*point+.2*bend);
  // Broken lines have aligned edges, but each plate slips independently.
  float stripe=hash(vec2(floor(scan),seed+96.));
  float axis=x+.047*(swipe-.5)-.022*t;
  float cells=hash(vec2(floor(axis*(28.+floor(83.*torn))),row));
  float bits=hash(vec2(floor(axis*249.),scan));
  float chopped=hash(vec2(floor(axis*11.),row+21.));
  float ink=step(.43,.38*cells+.35*stripe+.15*bits+.12*swipe);
  float line=ink*(.2+.6*stripe+.38*bits)+.14*stripe;
  float bias=.5+.5*sin(floor(lane)*7.9+seed+.38*t);
  float field=.27*core+.33*block+.35*cluster+.24*chopped;
  float burst=smoothstep(.46,.83,field+.11*attack);
  float reach=smoothstep(.45,.9,x+.07*core+.17*(swipe-.5)+.24*(bias-.53));
  float solid=smoothstep(.58,.90,field)*smoothstep(.75,.98,x+.06*core);
  float red=stipple*(1.-.56*burst)+reach*burst*line*1.49+solid*(.13+.58*stripe);
  // Occasional near-white cut. Keep the words' side dark throughout.
  float white=smoothstep(.89,.99,stripe)*smoothstep(.68,.91,block*.65+.35*chopped);
  float cut=white*(.19+.74*cells)*(.15+.85*smoothstep(.44,.62,p.x))*(1.-smoothstep(.56,.88,p.x));
  float metal=(.025+.2*burst)*line*line*(1.-front)*(.32+.51*chopped);
  if(cover){
    vec3 print=artBase+artShadow*(.28*grain)+artHighlight*cut+artSecondary*metal;
    vec3 signal=mix(artPrimary,artSecondary,.64*(1.-core)*block);
    signal=mix(signal,artAccent,.91*smoothstep(.62,1.35,red+.23*stipple));
    if(rich){
      float phase=.099*floor(lane)+.083*floor(axis*7.)+.031*t+.12*bias;
      vec3 run=pigment(phase+.18*cluster);
      signal=mix(signal,run,.62+.32*burst);
      print+=.45*metal*run;
    }
    return print*(1.-.91*clamp(red,0.,1.))+signal*red*(.89+.25*grain);
  }
  vec3 paper=vec3(.012+.045*grain+cut+metal);
  vec3 color=vec3(red*(.89+.25*grain),.002,.001);
  return paper*(1.-.91*clamp(red,0.,1.))+color;
}
void main(){
  float grain=hash(gl_FragCoord.xy);
  vec3 col;
  if(mode==6) col=psy(uv,grain);
  else if(mode==5) col=corridor(uv,grain);
  else if(mode==2) col=trance(uv,grain);
  else if(mode==3) col=staticInk(uv,grain);
  else if(mode==0){
    float d=uv.y+.70*uv.x*uv.x+.18*uv.x-1.12;
    float mist=exp(-abs(d)*3.7)*smoothstep(-.05,1.04,uv.x);
    float haze=noise(uv*7.+vec2(clockSec*.057,seed));
    col=cover ? artBase+.15*artPrimary*mist*(.58+.69*haze)
              : vec3(.013,.018,.023)+vec3(.042,.087,.124)*mist*(.58+.69*haze);
    col+=.015*(grain-.5);
  }else col=(cover?artBase:vec3(.003,.006,.010))+.01*grain;
  outputColor=vec4(col,1.);
}`;

  // A bundle of trails rendered as variable-width camera-facing strips.
  // The far end is reseeded per cell after passing the eye, so no cloud
  // crosses its own wake as a rigid, repeating slab.
  const flightVertex=common+journey+`
out vec3 emission;
out vec2 local;
uniform int pass;
vec2 project(float z,float angle,float radius,float group){
  float world=flight+z;
  float focus=smoothstep(.2,13.,z);
  vec2 path=mix(axis(flight+1.)*.41,center(flight),focus);
  path+=.089*(axis(world+4.)-axis(flight+5.))*z*(1.-focus);
  float roll=.39*sin(world*.23+seed)+.45*cos(world*.162+seed);
  float a=angle-roll+.07*cos(.89*world+angle*2.)+.14*filterMap+.21*scratch*scratchDir;
  float corr=.087*sin(3.*a+world*.47+seed)+.071*cos(4.*a-world*.22+seed);
  radius*=1.+group*corr+.09*kick+.12*wrap+.053*level;
  vec2 q=vec2(cos(a),sin(a))*radius/max(.14,z);
  q+=path+vec2(.058*scratchDir*scratch+.02*fade,.027*cue);
  return q;
}
void main(){
  // 6 vertices make one two-triangle strip segment.
  int corner=gl_VertexID%6;
  int ix=gl_VertexID/6;
  float side=corner==0||corner==3||corner==5 ? -1. : 1.;
  float head=corner==2||corner==4||corner==5 ? 1. : 0.;
  bool gate=pass==1;
  bool warp=mode==5;
  int per=gate ? 144 : pass==2 ? 7 : 1;
  float id=float(ix/per), piece=float(ix%per);
  float layer=hash(vec2(id+seed,float(pass)+28.3));
  float base=hash(vec2(id,seed+6.39));
  float depth=gate ? 15.7 : warp? 17.9 : 12.3;
  float speed=gate ? 1. : .73+.55*layer;
  float advance=flight*speed+base*depth;
  float cycle=floor(advance/depth);
  float depth0=depth-mod(advance,depth);
  vec2 key=vec2(id+seed+float(pass)*77.,cycle+seed);
  vec4 dice=vec4(hash(key+12.7),hash(key+16.71),hash(key+28.3),hash(key+7.86));
  float a=dice.x*6.283185;
  float radius=(.34+1.12*dice.z);
  float thrust=.65*drive+.28*level+.51*kick+.34*wrap+.61*scratch+.27*cue;
  float dist=(.048+.77*pow(dice.w,4.))*(.24+.86*thrust);
  float width=.0009+.0039*pow(dice.y,7.);
  float gain=.42+.78*dice.w;
  float arc=0.;
  if(gate){
    radius=.86+.13*dice.x;
    dist=0.;
    width=.003+.008*pow(dice.z,5.);
    arc=6.283185;
    gain=(.23+.31*dice.w)*(.66+.73*attack+level*.36);
    float bin=floor(piece/(3.+floor(dice.w*13.)));
    gain*=step(.22,hash(vec2(bin+seed,id+cycle)));
  }else if(pass==2){
    radius=.85+.18*dice.z;
    dist=1.34+2.44*dice.w+.94*thrust;
    gain=.15+.59*dice.y;
    width=.0017+.004*dice.y*dice.y;
  }else if(!warp){
    radius=.19+1.68*dice.z;
    width*=.84;
    dist*=.82;
    gain*=.73;
  }
  float u=(piece+head)/float(per);
  float z=depth0+dist*u;
  float angle=a+u*arc;
  float group=gate||pass==2?1.:0.;
  vec2 pos=project(z,angle,radius,group);
  vec2 next=project(z+.013*dist,angle+.013*arc,radius,group);
  vec2 normal=normalize(vec2(next.y-pos.y,pos.x-next.x)+vec2(.0000001));
  float spread=clamp(width*resolution.y/max(.36,z),.68,10.);
  float scale=warp?1.:.8;
  float focus=1.-smoothstep(2.5,depth,z);
  float light=smoothstep(.34,.87,depth0)*(1.-smoothstep(depth*.75,depth,depth0));
  // The distant part stays faint. At the near plane ribbons fly past the
  // viewer with broad highlights; attenuate across the text area.
  light*=.10+.94*focus;
  float ink=smoothstep(.04,.56,length((pos+vec2(.29,0.))*vec2(.94,1.75)));
  light*=warp ? .44+.61*ink : .22+.76*ink;
  vec3 color=plasma(angle,flight+z);
  if(warp){
    float frost=smoothstep(.65,1.,dice.y);
    color=mix(color,cover?artHighlight:vec3(1.,.95,.87),.64*frost);
  }else if(cover){
    color=rich?pigment(.12*angle+.17*dice.x+.015*flight):mix(artPrimary,artSecondary,dice.x);
    color=mix(color,artHighlight,.82*step(.79,dice.y));
    if(dice.x<.12)color=artAccent;
  }else{
    vec3 ice=mix(inkA,inkB,dice.x)*.52+vec3(.21,.33,.49);
    color=mix(ice,vec3(.95,.98,1.),.75*step(.79,dice.y));
    if(dice.x<.12)color=inkC;
  }
  float taper=gate?1.:(pass==2 ? (.51+.49*sin(u*3.14159)) : 1.-.92*u);
  emission=color*light*gain*scale*taper;
  local=vec2(side,gate ? .5 : u);
  pos+=side*normal*spread*2.4/resolution.y;
  gl_Position=vec4(2.*pos*vec2(resolution.y/resolution.x,-1.),0.,1.);
}`;
  const flightFragment=common+`
in vec3 emission;
in vec2 local;
out vec4 outputColor;
void main(){
  float w=abs(local.x);
  float glow=.40*exp(-3.4*w)+1.18*exp(-23.*w*w);
  outputColor=vec4(emission*glow,1.);
}`;

  // One surface parameterization is used for free particles, a sparse
  // triangulation and the little square trackers. No per-frame buffer upload.
  const particleVertex=common+`
uniform int pass;
out vec4 radiance;
flat out int shape;
out float sizePx;
vec4 random4(uint k){
   uvec4 n=k*uvec4(317675629u,747796405u,2891336453u,3266489917u);
   n = (n^(n>>16u))*2246822519u;
   n = (n^(n>>13u))*3266489917u;
   return vec4(n^(n>>16u))*(1./4294967296.);
}
void main(){
   int id=gl_VertexID;
   bool wire=pass==1;
   bool pin=pass>0;
   if(wire){
     int edge=(id>>1)%4;
     int columns=mode==0?48:144;
     id=id/8+((id&1)==1?(edge==0?1:edge==1?columns:edge==2?columns-1:columns+1):0);
   }
   uint key=uint(id)+uint(seed*16000.)+1u;
   vec4 a=random4(key), b=random4(key+52139u);
   float s=seed*.912;
   float t=.48*travel+.31*flowSec+.065*flight;
   float epoch=.23*clockSec+.072*flowSec+profile;
   float pulse=kick*.043+.092*wrap+.047*cue+.044*level;
   float shear=scratch*scratchDir;
   float point=1.;
   vec2 pos;
   vec3 col;
   float lum;
   shape=0;
   if(mode==0){
      // The primary strand rises from the bottom left; its frayed edges split
      // into filaments. Keep the upper left reserved for the words.
      float x=pin?(float(id%48)+a.x*1.52-.73)/47.:a.x*1.23-.125;
      float band=pin?floor(float(id)/864.):floor(b.x*3.);
      float v=pin?((float((id/48)%18)+a.y*1.5-.8)/17.-.5)*2.:(a.y-.5)*2.;
      // Tight family of bright fibers next to the diffuse point cloud.
      bool fiber=!pin&&b.w<.21;
      if(fiber)v=.053*v+.027*sin(9.*x+2.*band+t);
      float x0=x;
      float f=x+t*.11+band*2.12+s;
      float u=pin?v:v*abs(v);
      float w=sin(f*8.+.3*t)*.039+.021*sin(x*16.+s-band*3.-t);
      float arc=.922-.16*x-.495*x*x+.089*sin(4.76*x+epoch);
      arc+=(band-1.)*(.066+.204*x*x)+w;
      float free=noise(vec2(8.*x+s+band,2.*v+.24*t));
      float spread=(.42+.91*x)*(.15+.15*free);
      float y=arc+u*spread+(.015+.004*energy)*sin(15.*x+7.*v+s+band*3.+t);
      x+=.011*sin(v*4.+x*12.+s+t*.7+band)+.012*sin(v*7.+f*7.-t*.6);
      y+=.022*sin(v*4.+x*11.-t*.41+band*2.)+.019*(free-.5);
      y+=pin?.071*(b.z-.5):.006*(b.y-.5)+.03*(b.z-.5)*u*u;
      y+=.014*kick*cos(9.*x+band+s)+scratch*.011*sin(v*12.);
      // Sweep the same strip through a helix, an orbital knot and a turbulent
      // sheet. Projecting the same parameter x0/v preserves its net topology.
      float angle=5.16*x0+band*.53+.65*t+seed+.21*v;
      float phase=angle+.58*sin(4.6*x0+epoch);
      float radians=6.283185*x0+.48*t+.25*band;
      vec3 helix=vec3(x-.5,
         .19*sin(phase*1.63)+u*.28+.11*sin(angle*3.8)+.11*(band-1.),
         .71*cos(angle*1.63)+.23*sin(phase+v)+.09*u);
      helix.xy=turn(.37*sin(epoch*.54)-.27)*helix.xy;
      float radius=.36+.087*sin(phase*3.+epoch)+.12*u+.051*band;
      vec3 knot=vec3(.74*radius*cos(radians),
                     radius*sin(radians),
                     .75*sin(2.*radians-.62*t+1.17*band+v));
      knot.yz=turn(.28*sin(t*.67))*knot.yz;
      knot.x+=.045*sin(2.*radians+epoch);
      float coil=smoothstep(.18,.94,.5+.39*sin(.68*epoch+s)+.21*cos(1.39*epoch+s));
      float arcMix=smoothstep(.24,.88,.48+.36*cos(.729*epoch)+.24*sin(.32*epoch+s));
      vec3 space=mix(helix,knot+vec3(.17,0.,0.),coil);
      space=mix(space,vec3(x-.5,y-.58,.64*sin(phase*1.8+v)),arcMix);
      // Eddies vary with the audio flow. Depth controls projection, glints,
      // brightness, and the amount of parallax on a scratch.
      float depth=space.z;
      float eddy=noise(vec2(4.8*space.x-.54*t,space.y*4.2+depth+.18*t));
      space.xy+=vec2(.06*sin(phase*2.+depth*1.8),.104*(eddy-.5))*
        (.37+energy+.28*drive+.37*abs(filterMap));
      space.xy=turn(.24*filterMap+.15*shear+.21*fade)*space.xy;
      float nearZ=clamp(.5+.48*depth,0.,1.);
      float zoom=1.+.39*depth+pulse*(.5+1.37*nearZ);
      pos=vec2(.5,.566)+space.xy*zoom;
      pos.x+=.09*shear*(nearZ+.3)+cue*.076*sin(14.*pos.y+epoch);
      pos.y+=.035*attack*depth*sin(3.*angle);
      float edge=.13+.87*smoothstep(.12,.47,length((pos-vec2(.265,.49))*vec2(1.28,1.67)));
      float depthLight=.44+1.08*nearZ;
      edge*=depthLight;
      x=pos.x;
      float strength=edge*(.59+.59*x)*(1.12+energy*.36);
      if(wire && gl_VertexID%8>=4)strength*=.48;
      if(wire && ((gl_VertexID/8)%48==47 || (gl_VertexID/8)%48==0 || (gl_VertexID/384)%18==17))strength=0.;
      float tint=.5+.41*sin(2.*phase+depth+.77*t);
      vec3 ice=cover ? mix(artPrimary,artSecondary,tint)
                     : mix(vec3(.52,.74,.96),mix(inkA,inkB,tint),.56);
      if(rich)ice=mix(ice,pigment(.23*phase+.17*depth+.029*t+.15*eddy),.83);
      vec3 glint=cover?artAccent:inkC;
      ice=mix(ice,glint,.46*smoothstep(.69,.96,eddy+.17*attack));
      col=mix(ice,cover?artHighlight:vec3(.95,.98,1.),smoothstep(.51,.88,b.w));
      if(wire){
         col=ice;lum=strength*(.036+.078*b.w);
      }else if(pin&&b.x>.74){
         shape=4+int(floor(31.*fract(.83*b.w+.17*floor(clockSec*2.47+b.z))));
         col=mix(ice,glint,step(.79,b.y));
         point=(9.+7.5*b.z)*(1.+depth*.47+.2*attack);
         lum=strength*(.45+.83*b.y);
      }else if(pin){
         point=1.52+1.98*b.w*b.w;
         lum=strength*(.51+.94*b.y);
         if(b.w>.99){
           shape=1;
           point=3.+5.*b.z;
           col=glint;
           lum=strength*(.83+.25*b.x);
         }else if(b.y>.984 && x>.4){
           shape=2;
           col=cover?artSecondary:mix(vec3(.36,.61,.87),accent,.16);
           point=(18.+46.*b.z)*(1.+.10*kick);
           lum=strength*(.19+.35*b.x);
         }
      }else{
         float spark=pow(a.z,8.);
         float focus=1.-abs(v)*.72;
         point=(1.06+1.72*spark+.35*b.w)*(.84+.56*nearZ);
         lum=strength*focus*(.16+.97*spark)*(.86+.14*sin(5.*a.w+t*6.))*(1.+.46*attack);
         if(fiber)lum*=.96+.53*sin(x*14.+s+2.*band-2.1*t);
      }
   }else {
      float z=pin?(float(id%144)+a.x*1.8-.89)/144.:a.x;
      float v=pin?fract((float(id/144)+a.y*.31)/18.):a.y;
      float d=fract(v+flight*.069);
      float warp=sin(6.28318*d);
      float angle=z*6.28318+t*.28+warp*.34+.39*shear+.19*filterMap;
      angle+=.092*sin(epoch+.31*t+z*25.1);
      vec2 circ=vec2(cos(angle),sin(angle));
      float high=noise(circ*3.7+vec2(seed+1.18*warp,.64*t));
      float curl=noise(circ*8.6+vec2(s-1.92*warp,.23*t));
      float flow=sin(3.*angle+warp+t*.25+s)+.54*sin(7.*angle+2.*warp-t*.13+s);
      float ring=.63+.16*d+.73*d*d+pulse+.07*sin(epoch*.85+angle*2.)+.096*flow+.27*(high-.5)+.13*(curl-.5);
      ring+=.033*sin(angle*21.+warp*3.+high*8.)+.018*kick;
      ring+=.033*(noise(16.*circ+warp*3.+t*.24)-.5);
      ring+=pin?.10*(b.y-.5):(.018+.30*pow(a.z,4.))*(a.w-.5);
      float y=sin(angle)*ring;
      float x=cos(angle)*ring;
      y+=.26*x+.08*sin(6.*x+warp+t*.29)+.043*sin(9.*x+5.*d+s);
      x+=.02*sin(17.*y+flow+seed)+.042*(curl-.5);
      pos=vec2(.5+.545*x+.111*fade*cos(epoch),.5+.439*y+.059*cue*cos(angle*4.));
      float focus=sin(3.1415926*d);
      float shade=smoothstep(.53,.83,length((pos-.5)*vec2(1.88,2.75)));
      float band=smoothstep(.41,.58,noise(vec2(cos(angle)*1.8+warp*1.4,sin(angle)*1.8+s+t*.17)));
      vec3 white=cover?mix(artAccent,artHighlight,b.w):mix(vec3(.5,.66,.92),vec3(1.),b.w);
      vec3 cobalt=cover?mix(artPrimary,artSecondary,high):mix(vec3(.024,.176,1.),inkA,.29)+.046*accent;
      if(rich){
        cobalt=pigment(angle*.159155+.035*warp+.19*high);
        white=mix(pigment(.29+angle*.159155+.22*d),artHighlight,.63*b.w);
      }
      col=mix(cobalt,white,band);
      lum=(.26+1.34*high)*focus*shade*(1.+attack*.32+energy*.09);
      point=1.;
      if(wire){
        lum*=gl_VertexID%8<=1?.27:.023;
      }else if(pin){
        point=1.12+3.18*b.y;
        lum*=.88;
        if(b.y>.99){
          shape=1;point=3.+6.*b.w;col=cover?artAccent:vec3(.82,1.,.16);
        }else if(b.z>.995){
          shape=3;point=21.+12.*b.w;col=cover?artHighlight:vec3(.82,.89,.97);
        }
      }else{
         float spark=pow(b.y,9.);
         point=1.21+2.63*spark+2.8*d*d*d*d;
         lum*=(.29+.92*spark)*(.6+.7*b.z);
      }
   }
   float scale=resolution.y/790.;
   if(wire)lum*=scale;
   else {
      point*=scale;
      lum*=min(1.,point*point);
   }
   sizePx=max(1.,point);
   gl_PointSize=sizePx;
   gl_Position=vec4(pos*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
   radiance=vec4(col*lum,1.);
}`;
  const particleFragment=common+`
in vec4 radiance;
flat in int shape;
in float sizePx;
uniform int pass;
uniform sampler2D glyphs;
out vec4 outputColor;
void main(){
  vec3 color=radiance.rgb;
  if(shape>=4){
    if(shape==39){
      float line=1.-smoothstep(.003,.032,abs(gl_PointCoord.y-.5));
      color*=line;
    }else{
      vec2 cell=gl_PointCoord;
      float letter=texture(glyphs,vec2((float(shape-4)+cell.x)/32.,cell.y)).r;
      color*=letter+.044;
    }
  }else if(pass!=1){
    vec2 uv=abs(gl_PointCoord*2.-1.);
    if(shape==0){
      float r2=dot(uv,uv);
      color*=exp(-2.1*r2);
    }else if(shape>=2){
      float f=max(uv.x,uv.y);
      float rim=smoothstep(1.-3./sizePx,1.-1./sizePx,f);
      color*=shape==2?.31+.21*uv.y+.95*rim:rim;
    }
  }
  outputColor=vec4(color,1.);
}`;
  const gl=sky.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:true,powerPreference:'low-power'});
  const scalar='clockSec flight seed kick attack energy scratch travel flowSec scratchDir wrap cue fade filterMap level drive bpm profile sleeveRatio noLyrics naturalInk artScale artMotion'.split(' ');
  const colorKeys=['base','primary','secondary','accent','highlight','paper','shadow'];
  const colorFields=['accent','inkA','inkB','inkC',...colorKeys.map(k=>'art'+k[0].toUpperCase()+k.slice(1))];
  const fields=[...scalar,'resolution','mode',...colorFields,'cover','pass','sleeve','rich','dyes[0]'];
  function program(vertex,fragment){
    const pr=gl.createProgram();
    for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
      const shader=gl.createShader(type);
      gl.shaderSource(shader,src);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(pr,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(pr);
    if(!gl.getProgramParameter(pr,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(pr));
    const h=Object.fromEntries(fields.map(k=>[k,gl.getUniformLocation(pr,k)]));
    return (mode,params,rgb)=>{
      gl.useProgram(pr);
      gl.uniform2f(h.resolution,sky.width,sky.height);
      gl.uniform1i(h.mode,mode);
      gl.uniform1i(h.cover,rgb.length>4?1:0);
      gl.uniform1i(h.rich,colors8?1:0);
      if(colors8&&h['dyes[0]']!==null)gl.uniform3fv(h['dyes[0]'],uniformDyes);
      for(let i=0;i<rgb.length;i++){
        const color=rgb[i];
        const location=h[colorFields[i]];
        if(location!==null)gl.uniform3f(location,(color>>16)/255,((color>>8)&255)/255,(color&255)/255);
      }
      for(const k of scalar)gl.uniform1f(h[k],params[k]);
      return h;
    };
  }
  let paper,sweets,particles,ascii,streaks,ctx,ready=false,old='';
  let bridge,serial=0,processed=-1;
  function init(){
    bridge=null;processed=-1;
    old='';ready=false;
    if(!gl)return;
    try{
      gl.activeTexture(gl.TEXTURE0);
      uploadGlyphs();
      uploaded=undefined;
      sleeveTexture=gl.createTexture();
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D,sleeveTexture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.activeTexture(gl.TEXTURE0);
      paper=program(paperVertex,paperFragment);
      sweets=null;
      particles=program(particleVertex,particleFragment);
      ascii=program(asciiVertex,particleFragment);
      streaks=program(flightVertex,flightFragment);
      ready=true;
    }catch(e){console.warn('SYNC NINJA using Canvas fallback',String(e))}
  }
  sky.addEventListener('webglcontextlost',e=>{e.preventDefault();ready=false;old=''});
  sky.addEventListener('webglcontextrestored',()=>{init();if(last)paint(last)});
  init();
  function gpu(mode,params,rgb){
    gl.disable(gl.BLEND);
    if(mode>=7){
      sweets??=program(paperVertex,common+window.sweetShader);
      sweets(mode,params,rgb);
      gl.drawArrays(gl.TRIANGLES,0,3);
      return;
    }
    paper(mode,params,rgb);
    gl.drawArrays(gl.TRIANGLES,0,3);
    if(mode===2||mode===3||mode===6)return;
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
    if(mode===4){
      bindSleeve(ascii(mode,params,rgb));
      const pitch=plate?Math.max(6,sky.height/107):Math.max(7,sky.height/69);
      const rowStep=plate?1.2:1.32;
      const layers=plate&&params.drive>0&&params.artMotion>.58?2:1;
      gl.drawArrays(gl.POINTS,0,layers*(Math.ceil(sky.width/pitch)+2)*Math.ceil(sky.height/(rowStep*pitch)));
      return;
    }
    if(mode===0 || mode===1 || mode===5){
      const {pass}=streaks(mode,params,rgb);
      gl.uniform1i(pass,0);
      gl.drawArrays(gl.TRIANGLES,0,(mode===5?11000:mode===0?5300:4200)*6);
      if(mode===5){
        gl.uniform1i(pass,1);gl.drawArrays(gl.TRIANGLES,0,11*144*6);
        gl.uniform1i(pass,2);gl.drawArrays(gl.TRIANGLES,0,690*7*6);
        return;
      }
    }
    const {pass}=particles(mode,params,rgb);
    gl.uniform1i(pass,0);gl.drawArrays(gl.POINTS,0,mode===0?102000:220000);
    gl.uniform1i(pass,1);gl.drawArrays(gl.LINES,0,(mode===0?48*53:144*17)*8);
    gl.uniform1i(pass,2);gl.drawArrays(gl.POINTS,0,48*54);
  }
  // Retain the radial flight and counter-rotation on Macs without WebGL.
  // Build paths in log radius; group all equal-color dots into one fill.
  function petals(ctx,w,h,p,art){
    const {flight,flowSec,seed,travel,clockSec,energy,level,attack,kick,wrap,filterMap}=p;
    const tau=Math.PI*2,t=seed+.174*travel+.11*flowSec+clockSec*.076;
    const n=10+2*Math.floor((seed+.32*p.profile)%4),delta=tau/n;
    const spin=.092*travel+.096*Math.sin(t*1.7)+seed+.17*p.scratch*p.scratchDir+.06*p.cue;
    const glide=.086*flight+.031*flowSec+.038*kick+.046*wrap;
    const cx=w*(.546+.044*Math.sin((clockSec*.31+flowSec*.088)*.51+seed));
    const cy=h*(.5+.062*Math.sin(t*.88+seed));
    const tones=colors8||(art ? [art.primary,art.accent,art.secondary,art.primary,art.secondary,art.highlight]
                    : ['#fc1888','#cc20f5','#5924fa','#078cff','#03ffea','#95fa3e']);
    const color=i=>tones[((i%tones.length)+tones.length)%tones.length];
    const reach=Math.log2(Math.hypot(w/h,1));
    ctx.save();
    ctx.translate(cx,cy);
    ctx.transform(1,0,p.scratch*p.scratchDir*.12,1+.09*filterMap,0,0);
    ctx.globalCompositeOperation='lighter';
    for(let k=Math.floor(-glide-5);k+glide<reach+.5;k++){
      const r=h*2**(k+glide),roll=spin+.045*Math.sin(k*2+t);
      const light=Math.min(1,r/(h*.1))*(.78+.18*level);
      for(let layer=0;layer<4;layer++){
        const scale=1-layer*.129;
        ctx.beginPath();
        for(let j=0;j<n;j++){
          const a=j*delta+roll;
          for(let sample=0;sample<=32;sample++){
            const f=sample*tau/32;
            const u=Math.sin(f)*scale;
            const x=a+delta*.49*Math.cos(f)*scale*(1-.57*Math.abs(u));
            const d=r*2**(.48*u+.047*Math.sin(3*f+t));
            ctx[sample?'lineTo':'moveTo'](d*Math.cos(x),d*Math.sin(x));
          }
        }
        ctx.strokeStyle=color(k+layer);
        ctx.lineWidth=Math.max(.75,h*.0018);
        ctx.globalAlpha=light*(layer?.46:1);
        ctx.stroke();
        if(!layer){
          ctx.globalAlpha=light*.14;
          ctx.lineWidth*=5;ctx.stroke();
        }
      }
      if(r>h*.14){
        ctx.beginPath();
        for(let j=0;j<n;j++){
          const a=j*delta+roll;
          for(let step=-5;step<=5;step++){
            const x=step*.16,b=.47*delta*x,d=.35*(1-Math.abs(x));
            for(const sign of [-1,1]){
              const start=a+b-.12*delta;
              const end=a+b+.12*delta;
              ctx.moveTo(r*2**(-d*sign)*Math.cos(start),r*2**(-d*sign)*Math.sin(start));
              ctx.lineTo(r*2**(d*sign)*Math.cos(end),r*2**(d*sign)*Math.sin(end));
            }
          }
        }
        ctx.strokeStyle=art?art.secondary:'#22dffe';ctx.lineWidth=Math.max(.7,h*.001);
        ctx.globalAlpha=.31;ctx.stroke();
      }
      for(let row=-11;row<11;row++){
        const z=row/22,d=r*2**z;
        const bead=Math.max(.51,d*((row%11===0?.016:.007)+.002*energy+.002*kick));
        const spread=delta*Math.abs(z);
        const a0=spin*.38-.037*Math.cos(2*t+.69*(k+glide+z));
        ctx.beginPath();
        for(let j=0;j<n;j++){
          for(let side=-1;side<2;side+=2){
            const a=j*delta+a0+side*spread;
            const x=d*Math.cos(a),y=d*Math.sin(a);
            ctx.moveTo(x+bead,y);ctx.arc(x,y,bead,0,tau);
          }
        }
        ctx.fillStyle=row%11===0?(art?art.accent:'#b7f827'):color(row+k+Math.floor(t));
        ctx.globalAlpha=Math.min(1,light*(1+.24*attack));ctx.fill();
      }
    }
    ctx.globalAlpha=1;
    ctx.fillStyle=art?art.base:'#070117';ctx.globalCompositeOperation='source-over';
    const rim=h*(.039+.005*level);
    ctx.beginPath();ctx.arc(0,0,rim,0,tau);ctx.fill();
    ctx.strokeStyle=art?art.accent:'#c2fa33';ctx.lineWidth=h*.0015;ctx.stroke();
    ctx.beginPath();
    for(let i=0;i<n*2;i++){
      const ang=i*delta*.5-spin*.44;
      ctx.moveTo(0,0);ctx.lineTo(Math.cos(ang)*rim*.96,Math.sin(ang)*rim*.96);
    }
    ctx.stroke();ctx.restore();
  }
  // Software render path retains the raster, glare and glyph vocabulary
  // without emulating the ray marcher or depending on a graphics context.
  // The software path caches a full-resolution character mosaic once and
  // shifts its rows and fine fragments, avoiding thousands of font calls.
  function printSoftware(p,art,w,h){
    const fit=Math.max(h,w/plate.ratio)*p.artScale,dw=fit*plate.ratio;
    const x0=(w-dw)*.5,y0=(h-fit)*.5;
    const rows=Math.min(196,Math.round(88*fit/h)),cols=Math.max(1,Math.min(288,Math.round(103*dw/h)));
    const colored=!!art||!!p.naturalInk;
    if(!plate.tile||plate.colored!==colored||plate.tile.width!==cols*7||plate.tile.height!==rows*9){
      const tile=document.createElement('canvas');
      tile.width=cols*7;tile.height=rows*9;
      const g=tile.getContext('2d');
      g.font='bold 9px Menlo, monospace';g.textBaseline='top';
      for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
        const index=4*(Math.floor((j+.5)*side/rows)*side+Math.floor((i+.5)*side/cols));
        const px=plate.data,k=px[index+3]/255;
        let glyph=Math.floor(31*k);
        if(k>.8)glyph=(i+j*41)%3?28:31;
        const amp=.35+1.68*Math.sqrt(k);
        g.fillStyle=colored?'rgb('+Math.round(px[index]*amp)+','+Math.round(px[index+1]*amp)+','+Math.round(px[index+2]*amp)+')':k>.77?'#fff2dc':'#ff2114';
        g.globalAlpha=Math.min(1,.06+1.65*k);
        g.fillText(typeface[glyph],i*7,j*9);
      }
      plate.tile=tile;plate.colored=colored;
    }
    const t=p.travel*.41+p.flowSec*.72+p.clockSec*.43+p.seed;
    const hit=Math.min(1,p.attack+p.wrap+p.cue),beat=Math.min(1,p.kick+.4*p.level);
    const dz=Math.min(1.4,p.drive)*Math.min(1,Math.max(0,(p.artMotion-.58)/.42)),tile=plate.tile;
    const rowH=fit/rows;
    for(let j=0;j<rows;j++){
      const pos=j/rows,y=y0+j*rowH;
      const line=Math.sin(124*j+Math.floor(t*5.));
      if(y+rowH<0||y>h)continue;
      const shift=.014*Math.sin(t+pos*8)+.036*beat*Math.sin(t*4+pos*11)+
         .092*p.scratchDir*p.scratch*(1+.42*line)+(line>.95 ? .018+.13*hit : 0);
      const x=x0+h*shift*dz;
      if(dz>0){
        ctx.globalAlpha=.37;
        ctx.drawImage(tile,0,j*9,tile.width,9,x0,y,dw,rowH+.1);
        ctx.globalAlpha=1;
      }
      ctx.drawImage(tile,0,j*9,tile.width,9,x,y,dw,rowH+.1);
      if(dz>0&&line>.14){
        ctx.globalAlpha=Math.min(1,(.19+.34*beat+.35*hit)*dz);
        ctx.drawImage(tile,0,j*9,tile.width,9,x+fit*(.03+.25*hit+.15*beat)*Math.sin(j+t),y,dw,rowH);
        ctx.globalAlpha=1;
      }
    }
  }
  function cpu(mode,p,art){
    const {clockSec:clock,travel,flowSec,flight,seed,energy,kick,attack,level,scratchDir,scratch,wrap,cue,filterMap,fade}=p;
    const t=.32*clock+.43*travel+.49*flowSec;
    ctx ??= fallback.getContext('2d');
    const w=fallback.width,h=fallback.height;
    ctx.fillStyle=art ? (mode===2?art.paper:art.base) : (mode===2?'#f4ede0':'#04060a');
    ctx.fillRect(0,0,w,h);
    if(mode===4&&plate)return printSoftware(p,art,w,h);
    if(mode>=7)return window.sweetCanvas(ctx,w,h,mode,p,art);
    if(mode===6)return petals(ctx,w,h,p,art);
    const pigment=u=>colors8[Math.floor(8*(u-Math.floor(u)))&7];
    let n=(seed*1e7|0)+121;
    const rnd=()=>(n=(Math.imul(1664525,n)+1013904223)>>>0)/4294967296;
    const pitch=Math.max(8,h/57);
    ctx.font='bold '+pitch.toFixed(2)+'px monospace';
    ctx.textBaseline='top';
    if(mode===4){
      const phase=.28*t+seed,jolt=scratch*scratchDir+.4*cue;
      for(let y=0;y<h;y+=pitch*1.22){
        const dy=(y/h-.5)*2;
        const row=rnd();
        const shift=(row-.5)*(.18*jolt+.03*attack);
        for(let x=0;x<w;x+=pitch*.88){
          const dx=(x/w-.69+shift)*3.8;
          const r=Math.hypot(dx,dy);
          const theta=Math.atan2(dy,dx);
          const depth=Math.sin(6.*dx+4.*Math.sin(dy*3+phase)+phase)*Math.cos(dy*7.-phase);
          const d=r+.18*Math.sin(4*theta+phase)+.18*depth-.12*kick-.11*wrap;
          const weight=Math.max(0,Math.min(1,1.45-d))*(1.+.35*level);
          const lit=Math.min(1,weight*(.67+.37*depth+.31*Math.sin(5*theta+r*8-phase)));
          const n=rnd();
          if(n>lit+.41)continue;
          const hot=lit>.79||row>.971;
          ctx.fillStyle=art ? (hot?art.highlight:lit>.48?art.accent:depth>0?art.primary:art.secondary)
                            : (hot?'#fff8e9':'#ff1811');
          ctx.globalAlpha=Math.max(0,Math.min(1,lit+.13*n+.08*attack));
          ctx.fillText(typeface[Math.floor(Math.min(31,lit*26+n*5))],x,y);
          if(row>.971&&n>.59)ctx.fillRect(x,y+pitch*.54,pitch*3,1);
        }
      }
      ctx.globalAlpha=1;
      return;
    }
    if(mode===5 || mode===0 || mode===1){
      const cx=w*.56+h*.106*Math.sin(flight*.1+seed)+scratchDir*scratch*.095*h,
            cy=h*(.5+.085*Math.cos(flight*.127+seed));
      const count=mode===5?3700:1150;
      for(let i=0;i<count;i++){
        const n=rnd(),q=rnd(),v=rnd(),k=rnd();
        const z0=12*v+flight*(.73+.49*n);
        const z=.29+12-(z0-12*Math.floor(z0/12));
        const a=n*6.283185+.46*Math.cos((flight+z)*.24+seed)+Math.floor(z0/12)*1.79;
        const r=(.28+1.13*q)*h*(1+.13*kick+.084*wrap);
        const x=Math.cos(a)*r,y=Math.sin(a)*r;
        const end=z+.086+(.66+.61*level+.25*attack)*Math.pow(k,2);
        ctx.globalAlpha=Math.min(1,.13+.92*k+.19*energy)*(1-z/13);
        const side=Math.sin(a*2+flight*.15+seed)>.03;
        ctx.strokeStyle=colors8&&k<.89?pigment(a*.159+z*.023):art ? (k>.89?art.highlight:q<.12?art.accent:side?art.primary:art.secondary)
                            : (mode!==5?'#a9caff':k>.89?'#fff3da':side?'#ff5020':'#3089ff');
        ctx.lineWidth=Math.max(.55,(.001+.004*k*k)*h/z);
        ctx.beginPath();ctx.moveTo(cx+x/z,cy+y/z);ctx.lineTo(cx+x/end,cy+y/end);ctx.stroke();
      }
      ctx.globalAlpha=1;
      if(mode===5)return;
    }
    const count=mode===3?4600:12500;
    for(let i=0;i<count;i++){
      const u=rnd(),v=rnd(),z=rnd(),f=u*7.+seed+t*.21;
      let x=u,y=v,size=(1+2*z**9)*(h/800),width=size;
      if(mode===0){
        y=1.14-.18*u-.68*u*u+.24*Math.sin(15*v+f)*Math.sin(4.*u+t*.11)+.08*(z-.5)+.045*Math.sin(11*u+v*6.+f);
        const spiral=(.5+.48*Math.sin(t*.31+seed));
        x+=spiral*(.16*Math.sin(10*v+f)+.24*Math.cos(f));
        y+=spiral*(.29*Math.sin(f+5*u+t*.36)-.2)+.039*kick*Math.sin(f);
        ctx.fillStyle=colors8&&z<.91?pigment(.54*u+.51*v+.034*t):art ? (z>.994?art.accent:z>.91?art.highlight:v<.46?art.primary:art.secondary)
                          : (z>.994?'#bdf185':'#93bdec');
        if(z<.003)width=size=h*.05;
      }else if(mode===3){
        x=.4+u*.73+.05*Math.sin(Math.floor(v*32)*13+t);
        y=Math.floor(v*244)/244;
        width*=z>.92?40.:3.;
        ctx.fillStyle=colors8?pigment(.056*Math.floor(y*19)+.051*t+.16*u):art ? (x>.66?(z>.88?art.accent:art.primary):art.secondary)
                          : (x>.66?'#ff2910':'#767572');
      }else{
        const r=.67+v*.64+.14*Math.sin(9*u+t*.2)+.05*z+.018*kick;
        x=.5+.55*Math.cos(u*6.28+t*.071+.3*v)*r;
        y=.5+.4*Math.sin(u*6.28+t*.071+.3*v)*r+.12*Math.sin(f*4+9*v);
        ctx.fillStyle=colors8&&x>.43?pigment(u+.041*t):art ? (mode===2?(x>.65?art.primary:art.shadow):(z>.88?art.highlight:v<.4?art.primary:art.accent))
                          : (mode===2?(x>.65?'#db6022':'#423f25'):(v<.4?'#1e42f2':'#cae1ff'));
      }
      ctx.globalAlpha=.1+.47*z+.12*energy+.1*attack;
      if(mode===0&&z>.969)ctx.fillText(typeface[i%32],x*w,y*h);
      else ctx.fillRect(x*w,y*h,width,size);
    }
    ctx.globalAlpha=1;
  }
  let last=null,colors8=null,uploadedColors='';
  const uniformDyes=new Float32Array(24);
  function paint(p){
    last=p;
    const mode=modes.indexOf(p.mode);if(mode<0)return;
    const width=sky.clientWidth,height=sky.clientHeight;
    if(width<1||height<1)return;
    // Keep cell pitch, line density and the framebuffer stable when another
    // deck joins or leaves. A mid-transition resize looks like a hard cut.
    const total=p.preview?680000:2073600;
    const dpr=Math.min(window.devicePixelRatio||1,Math.sqrt(total/(width*height)));
    const w=Math.max(1,Math.round(width*dpr)),h=Math.max(1,Math.round(height*dpr));
    const motion=p.fx!==false;
    const time=motion?p.time||0:0;
    const role=String(p.profile||'');
    plate=mode===4?readSleeve(p.coverImage):null;
    const params={
      sleeveRatio:plate?.ratio||0,noLyrics:p.noLyrics?1:0,naturalInk:p.naturalInk===false?0:1,
      artScale:p.artScale||1,artMotion:p.artMotion??1,
      flight:motion?(p.flight??(p.travel??time)*6):0,clockSec:motion?(p.clock??time):0,travel:motion?(p.travel??time):0,flowSec:motion?(p.flow??time):0,
      scratchDir:motion?p.scratchDir||0:0,wrap:motion?p.wrap||0:0,cue:motion?p.cue||0:0,
      fade:motion?p.fade||0:0,filterMap:motion?p.filter||0:0,level:motion?p.level||0:0,
      drive:motion?p.drive??1:0,bpm:p.bpm||120,profile:[...role].reduce((n,ch)=>(n*31+ch.charCodeAt(0))%37,0)*.052,seed:(Math.imul((p.seed||0)|0,0x9e3779b1)>>>0)*5.67e-9,
      kick:motion?(p.kick||0):0,attack:motion?(p.attack||0):0,
      energy:motion?(p.energy||0):0,scratch:motion?(p.scratch||0):0
    };
    const rgb=[p.accent,p.palette?.[0],p.palette?.[1],p.palette?.[2]].map(v=>parseInt(String(v||'').replace(/^#/,''),16));
    for(const [i,c] of [0x669feb,0x638aff,0xb9f8ff,0xd7ff65].entries())if(!Number.isFinite(rgb[i]))rgb[i]=c;
    // Include all colors in the frame key for late artwork and paused decks.
    const art=p.artColors&&colorKeys.every(k=>/^#[\da-f]{6}$/i.test(p.artColors[k]))?p.artColors:null;
    if(art)for(const name of colorKeys)rgb.push(parseInt(art[name].slice(1),16));
    colors8=art&&Array.isArray(p.spectrum)&&p.spectrum.length===8&&p.spectrum.every(c=>/^#[a-f0-9]{6}$/i.test(c))?p.spectrum:null;
    const colorKey=colors8?colors8.join(''):'';
    if(colorKey&&colorKey!==uploadedColors){
      for(let i=0;i<8;i++){
        const c=parseInt(colors8[i].slice(1),16);
        uniformDyes[i*3]=(c>>16)/255;
        uniformDyes[i*3+1]=(c>>8&255)/255;
        uniformDyes[i*3+2]=(c&255)/255;
      }
      uploadedColors=colorKey;
    }
    const key=[mode,w,h,plate?.id,rgb,colorKey,...Object.values(params)].join('/');
    if(old===key)return;
    old=key;
    const target=ready?sky:fallback;
    if(target.width!==w||target.height!==h){
      target.width=w;target.height=h;
      if(ready)gl.viewport(0,0,w,h);
    }
    fallback.style.display=ready?'none':'block';
    if(ready){
      try{gpu(mode,params,rgb);serial++;return}
      catch(error){
        console.warn('Canvas scene fallback',String(error));
        ready=false;fallback.width=w;fallback.height=h;fallback.style.display='block';
      }
    }
    cpu(mode,params,art);
  };
  // Motion can pause or the fader can reverse without a fresh GPU frame.
  // Only copy the live input after a genuine draw, never recursively.
  paint.reveal=(amount,img)=>{
    if(!ready||!last||!serial||bridge===false)return false;
    try{
      if(!(amount>0&&amount<1&&img?.naturalWidth)){
        if(bridge){
          if(processed===serial){
            old='';
            paint(last);
          }
          bridge.release();processed=-1;
        }
        return false;
      }
      bridge??=makeCoverBridge(gl);
      bridge(amount,img,modes.indexOf(last.mode),last,serial);
      processed=serial;
      return true;
    }catch(e){
      gl.activeTexture(gl.TEXTURE0);
      if(bridge)bridge.release();
      bridge=false;
      console.warn('Cover transition fallback',String(e));
      return false;
    }
  };
  return paint;
};
