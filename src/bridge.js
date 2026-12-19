// Local to one deck. Read the already rendered linear motion field on the GPU,
// never the stage, its captions, the other deck, or a previously blended frame.
// The same progress coordinate works in either direction.
window.makeCoverBridge = gl => {
  'use strict';
  const shared=`#version 300 es
precision highp float;
precision highp int;
uniform sampler2D liveFrame, sleeve;
uniform vec2 sizePx, fit;
uniform float amount, seed, pulse;
uniform int kind;
const float PI=3.14159265;
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
float hash(vec2 q){
  vec3 a=fract(vec3(q.xyx)*vec3(.1031,.1030,.0973)+seed*.033);
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
vec3 art(vec2 uv){return texture(sleeve,(uv-.5)*fit+.5).rgb;}
vec3 live(vec2 uv){return texture(liveFrame,uv).rgb;}
vec2 reflectEdges(vec2 p){return 1.-abs(mod(p,2.)-1.);}
`;
  const vert=shared+`
void main(){
  vec2 p=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
  gl_Position=vec4(p*2.-1.,0.,1.);
}`;
  const frag=shared+`
out vec4 result;
void main(){
  vec2 uv=gl_FragCoord.xy/sizePx;
  float t=amount;
  if(t<=0.){result=vec4(live(uv),1.);return;}
  vec2 aspect=vec2(sizePx.x/sizePx.y,1.);
  vec2 p=(uv-.5)*aspect;
  float r=length(p),a=atan(p.y,p.x+.00001);
  float mid=4.*t*(1.-t),swell=mid*(1.+.13*pulse);
  vec2 v=uv,w=uv;
  vec3 col;
  if(kind==0){
    // Particle cloud. Luminous grains arrive before the image fills the gaps.
    float cell=hash(floor(gl_FragCoord.xy/max(3.,sizePx.y/178.)));
    float settle=smoothstep(.28,.89,t-.13*cell+.11*r);
    vec2 q=(floor(uv*sizePx/5.)+.5)*5./sizePx;
    col=mix(live(uv)*(1.-.71*mid),mix(art(q),art(uv),smoothstep(.51,.88,t)),settle);
  }else if(kind==1){
    // Hyperspace. The image rides down the vanishing lines of the star field.
    float beam=hash(vec2(floor(185.*a),1.));
    float f=smoothstep(.05,.93,t+.32*r-.28*beam);
    vec2 d=p/aspect*mid;
    vec3 trails=vec3(0.);
    for(int i=0;i<7;i++){
      float k=float(i)/6.;
      trails+=mix(live(uv-d*(.65*k)),art(uv-d*(.08+.44*k)),f);
    }
    col=trails/7.+pow(beam,8.)*swell*.48*(art(uv)+.07);
  }else if(kind==2){
    // Trance. Two refracted wave fronts intersect across the paper field.
    vec2 origin=p-vec2(.18,-.04);
    float d=length(origin),wave=sin(r*49.-12.*t)+.6*sin(d*58.-17.*t);
    vec2 bend=(p/max(r,.01)+origin/max(d,.01)*.32)*swell*.037*wave/aspect;
    float f=smoothstep(-.45,.45,t*1.95-.34-r+.046*wave);
    col=mix(live(reflectEdges(uv-bend)),art(reflectEdges(uv+bend)),f);
    col+=.09*swell*pow(abs(wave)*.625,4.);
  }else if(kind==3){
    // Signal. Horizontal scan lines register one band at a time.
    float row=floor(gl_FragCoord.y/max(2.,sizePx.y/173.));
    float h=hash(vec2(row,1.));
    float edge=t*1.46-.21-.10*uv.y+.10*uv.x+.39*(h-.5);
    float f=smoothstep(.02,.72,edge);
    float slip=(h-.5)*.4*swell*pow(hash(vec2(floor(row/4.),7.)),2.);
    vec2 off=vec2(slip,0.);
    col=mix(live(reflectEdges(uv-off)),art(reflectEdges(uv+off)),f);
    col+=vec3(.30,.19,.08)*swell*pow(max(0.,1.-abs(edge-.39)*12.),4.);
  }else if(kind==4){
    // ASCII. Cell positions and pitch match the artwork glyph renderer.
    float pitch=max(6.,sizePx.y/107.);
    vec2 grid=vec2(pitch,pitch*1.2);
    vec2 id=floor(gl_FragCoord.xy/grid);
    vec2 cell=(id+.5)*grid/sizePx;
    vec3 c=art(cell);
    float h=hash(id),ink=dot(c,vec3(.2126,.7152,.0722));
    float f=smoothstep(.03,.67,t+.25*ink-.39*h-.04);
    vec2 q=fract(gl_FragCoord.xy/grid)-.5;
    float square=1.-smoothstep(.31+.20*f,.52,max(abs(q.x),abs(q.y)));
    col=mix(live(uv),mix(c,art(uv),smoothstep(.47,.91,t)),f*mix(square,1.,t));
    col+=.12*swell*c*step(.85,h);
  }else if(kind==5){
    // Time tunnel. Pass through successive rings of the destination image.
    float z=log(.017+r);
    float ring=fract(2.16*z+3.6*t+.055*sin(8.*a));
    float lens=swell*(.47+.35*cos(ring*6.283));
    vec2 q=rot(.64*lens)*p*(1.-.67*lens);
    vec2 frame=reflectEdges(.5+q/aspect);
    float f=smoothstep(.00,.60,t+.18-.51*r-.12*ring);
    col=mix(live(frame),art(frame),f);
    col+=swell*.36*exp(-ring*39.)*(.16+art(uv));
  }else if(kind==7){
    // Expanding soap lenses focus the sleeve inside each moving rim.
    vec2 cell=floor(p*3.6);
    float h=hash(cell);
    vec2 q=fract(p*3.6)-.5+.17*(vec2(h,hash(cell+2.))-.5);
    float d=length(q),edge=t*(.88+.26*h)-d;
    vec2 lens=q/aspect*mid*(.094+.044*h);
    col=mix(live(reflectEdges(uv+lens)),art(reflectEdges(uv-lens)),smoothstep(-.094,.12,edge));
    col+=swell*exp(-abs(edge)*43.)*vec3(1.,.72,.93)*.54;
  }else if(kind==8){
    // Pixel hearts grow in staggered rows, then the artwork resolves.
    vec2 cell=floor(p*4.1);
    float h=hash(cell+3.);
    vec2 q=(floor((fract(p*4.1)-.5)*17.)+.5)/17.;
    q.y-=.09;
    q.x=abs(q.x);
    float heart=length(q-vec2(.19,.085))-.224;
    heart=min(heart,max(q.x-.33,q.x*.94-q.y-.37));
    float edge=heart-t*.90+.13+.18*h;
    vec2 grid=sizePx/(1.+swell*max(3.,sizePx.y/105.));
    vec2 sheet=(floor(uv*grid)+.5)/grid;
    col=mix(live(uv),art(sheet),1.-smoothstep(-.08,.09,edge));
    col+=swell*vec3(.71,.265,.416)*exp(-abs(edge)*42.);
  }else if(kind==9){
    // Satin folds sweep diagonally while the photograph comes into focus.
    float wave=sin(6.4*p.x+3.3*p.y-4.9*t)+.52*cos(p.y*12.+7.*t);
    float ribbon=p.y+.28*p.x+.134*wave;
    float edge=ribbon-1.9*t+.93;
    vec2 bend=vec2(.031,.084)*swell*wave/aspect;
    col=mix(live(reflectEdges(uv-bend)),art(reflectEdges(uv+bend)),1.-smoothstep(-.26,.23,edge));
    col+=swell*vec3(.47,.31,.28)*exp(-abs(edge)*18.);
  }else if(kind==10){
    // The six lobes of a glass ring disperse and recombine the image.
    float radius=r*(1.+.114*cos(6.*a+3.*t));
    float edge=radius-1.25*t+.12;
    float wave=exp(-abs(edge)*8.)*swell;
    vec2 offset=rot(.24*wave)*p/aspect;
    vec2 q=.5+offset*(1.-.27*wave);
    vec2 dispersion=offset*.06*wave;
    vec3 glass=vec3(art(reflectEdges(q-dispersion)).r,art(reflectEdges(q)).g,art(reflectEdges(q+dispersion)).b);
    col=mix(live(reflectEdges(q)),glass,1.-smoothstep(-.18,.21,edge))+.26*wave;
  }else{
    // Psytrance. Fold the incoming art through a twelve-petal mandala, then
    // unwind the whole field so typography on the sleeve is upright again.
    float turn=a+swell*(2.65*exp(-2.8*r)+.22*sin(15.*r+t*5.));
    float sector=PI/6.;
    float folded=abs(mod(turn+sector*.5,sector)-sector*.5);
    vec2 q=rot(turn-a)*p;
    vec2 bloom=r*vec2(cos(5.*folded+3.5*r),sin(5.*folded+3.5*r));
    q=mix(q,bloom,mid*mid*.82);
    q*=1.+swell*.17*sin(12.*turn+11.*r);
    vec2 sheet=reflectEdges(.5+q/aspect);
    float iris=smoothstep(.03,.97,t+.13*mid*cos(turn*12.+r*8.));
    col=mix(live(sheet),art(sheet),iris);
    col+=.14*swell*pow(abs(cos(6.*turn)),28.)*(.15+art(sheet));
  }
  // The endpoints must be exact even at the corners of ultrawide displays.
  col=mix(live(uv),col,smoothstep(0.,.18,t));
  col=mix(col,art(uv),smoothstep(.78,1.,t));
  result=vec4(col,1.);
}`;
  const points=shared+`
uniform vec2 grid;
out vec4 tint;
void main(){
  float i=float(gl_VertexID);
  vec2 cell=vec2(mod(i,grid.x),floor(i/grid.x));
  float s=hash(cell),j=hash(cell+13.);
  vec2 dst=(cell+.5+(vec2(s,j)-.5)*.28)/grid;
  vec2 aspect=vec2(sizePx.x/sizePx.y,1.);
  vec2 q=(dst-.5)*aspect;
  float r=length(q);
  float t=smoothstep(.04,.86,amount+.19*r-.21*s);
  vec2 src=rot(2.6*j+2.1*r)*q*(.42+.95*s);
  vec2 delta=vec2(sin(9.*q.y+seed),cos(10.*q.x+seed));
  vec2 pos=rot(1.32*(1.-t))*mix(src,q,t)+4.*t*(1.-t)*(.075*delta+.15*(vec2(s,j)-.5));
  gl_Position=vec4(2.*pos/aspect,0.,1.);
  gl_PointSize=max(1.,sizePx.x/grid.x*(.50+.93*j+.32*pulse));
  vec3 a=live(reflectEdges(.5+src/aspect));
  vec3 b=art(dst);
  tint=vec4(mix(a,b,smoothstep(.04,.79,t))+.038,
    smoothstep(0.,.34,amount)*(1.-smoothstep(.57,.90,amount))*(.60+.80*s));
}`;
  const dots=shared+`
in vec4 tint;
out vec4 result;
void main(){
  vec2 q=gl_PointCoord*2.-1.;
  float a=max(0.,1.-dot(q,q));
  result=vec4(tint.rgb,tint.a*a*a);
}`;
  function compile(v,f){
    const pr=gl.createProgram();
    for(const [k,text] of [[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){
      const sh=gl.createShader(k);
      gl.shaderSource(sh,text);gl.compileShader(sh);
      if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
      gl.attachShader(pr,sh);gl.deleteShader(sh);
    }
    gl.linkProgram(pr);
    if(!gl.getProgramParameter(pr,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(pr));
    const names=['liveFrame','sleeve','sizePx','fit','amount','kind','seed','pulse','grid'];
    const h=Object.fromEntries(names.map(k=>[k,gl.getUniformLocation(pr,k)]));
    return (w,hgt,img,amount,kind,p)=>{
      gl.useProgram(pr);
      gl.uniform1i(h.liveFrame,2);gl.uniform1i(h.sleeve,3);
      gl.uniform2f(h.sizePx,w,hgt);
      const ratio=img.naturalWidth/img.naturalHeight;
      const fill=Math.max(hgt,w/ratio);
      gl.uniform2f(h.fit,w/(fill*ratio),hgt/fill);
      gl.uniform1f(h.amount,amount);gl.uniform1i(h.kind,kind);
      gl.uniform1f(h.seed,((p.seed||0)>>>0)%16381);
      gl.uniform1f(h.pulse,Math.max(p.kick||0,p.attack||0,p.scratch||0));
      return h.grid;
    };
  }
  const composite=compile(vert,frag);
  let sparks,texture,frame,photo,raw,W,H;
  function make(unit){
    gl.activeTexture(unit);
    const tex=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    return tex;
  }
  function draw(amount,img,kind,p,serial){
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    if(!frame){frame=make(gl.TEXTURE2);texture=make(gl.TEXTURE3)}
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D,frame);
    if(W!==w||H!==h){
      // The scene canvas is opaque (alpha:false). WebGL 2 requires
      // a compatible RGB texture when copying its default framebuffer.
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,w,h,0,gl.RGB,gl.UNSIGNED_BYTE,null);
      W=w;H=h;raw=null;
    }
    if(raw!==serial){
      gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,w,h);
      raw=serial;
    }
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    if(photo!==img){
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
      try{gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img)}
      finally{gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.activeTexture(gl.TEXTURE0)}
      photo=img;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.disable(gl.BLEND);
    composite(w,h,img,amount,kind,p);
    gl.drawArrays(gl.TRIANGLES,0,3);
    if(kind===0&&amount>.001&&amount<.91){
      sparks??=compile(points,dots);
      const pitch=Math.max(3.1,Math.sqrt(w*h/(p.preview?16200:56000)));
      const nx=Math.ceil(w/pitch),ny=Math.ceil(h/pitch);
      gl.uniform2f(sparks(w,h,img,amount,kind,p),nx,ny);
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE);
      gl.drawArrays(gl.POINTS,0,nx*ny);
      gl.disable(gl.BLEND);
    }
  }
  draw.release=()=>{
    if(!frame)return;
    gl.deleteTexture(frame);gl.deleteTexture(texture);
    frame=texture=raw=photo=W=H=null;
  };
  return draw;
};
