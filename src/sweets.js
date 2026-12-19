// Four live scenes share studio lighting and a pink, peach and violet gamut.
// The source of each pigment is the deck's artwork, never a caption swatch.
window.sweetShader=`
in vec2 uv;
uniform float noLyrics;
out vec4 outputColor;
const float PI=3.14159265;
vec3 rose,orchid,ice,cream,night;
float t,beat,px;
float sat(float x){return clamp(x,0.,1.);}
float lineLight(float x,float width){float k=x/width;return 1./(1.+k*k);}
float softDot(vec2 p,float radius){return 1.-smoothstep(radius-px,radius+px,length(p));}
vec3 tint(vec3 base,vec3 source,float weight){
  float m=max(.01,max(source.r,max(source.g,source.b)));
  return cover?mix(base,source/m,weight):base;
}
void inks(){
  rose=tint(vec3(1.,.15,.51),artPrimary,.32);
  orchid=tint(vec3(.62,.22,1.),artSecondary,.44);
  ice=tint(vec3(.39,.96,1.),artAccent,.36);
  cream=tint(vec3(1.,.87,.76),artHighlight,.28);
  night=vec3(.122,.013,.104)+rose*.016+orchid*.064;
  if(rich){
    rose=mix(rose,pigment(.043),.12);
    orchid=mix(orchid,pigment(.426),.16);
    ice=mix(ice,pigment(.765),.15);
  }
}
float diamond(vec2 p,float w){
  p=abs(p)/w;
  return pow(max(0.,1.-pow(p.x,.57)-pow(p.y,.57)),.55)
    +.17*lineLight(length(p),.25);
}
float glitter(vec2 p,float cells,float velocity,float shape){
  vec2 q=turn(.25)*p*cells+vec2(.09*t,velocity*t);
  vec2 id=floor(q);
  float k=hash(id+seed+cells);
  q=fract(q)-.5+.49*(vec2(hash(id+21.),k)-.5);
  float shine=pow(.5+.5*cos(t*(2.2+1.4*k)+k*57.),5.)+.16*attack;
  float r=.033+.054*shine+.024*k;
  return mix(softDot(q,r*.52)*.61,diamond(q,.14+shine*.16),shape)*shine*step(.53,k);
}
vec3 velvet(vec2 p){
  vec3 col=night;
  float a=sin(p.x*4.8+t*.43+seed*.4)+sin(p.y*5.-t*.42);
  col+=mix(rose,orchid,.5+.5*sin(t*.21+p.x*5.))*(.17+.088*a);
  col+=rose*.34*exp(-3.1*length(p-vec2(.45,.25)));
  col+=orchid*.23*exp(-2.9*length(p+vec2(.52,.25)));
  return col;
}
// Thin-film interference, soft-box reflections and a curved inner caustic.
vec3 soap(vec3 bg,vec2 p,float radius,float id){
  vec2 q=p/radius;
  float r=length(q);
  if(r>1.33)return bg;
  float width=max(.002,px/radius);
  float phi=t*.44+id*27.;
  float rim=r-1.+.009*sin(6.*q.x+phi)*sin(4.*q.y-phi);
  float inside=1.-smoothstep(-width,width,rim);
  float z=sqrt(max(0.,1.-r*r));
  vec3 n=vec3(q,z);
  float film=3.9*z+2.5*q.y+1.8*q.x+phi+.8*sin(q.x*3.+phi);
  vec3 hue=.52+.48*cos(vec3(0.,2.17,4.19)+film*2.04);
  vec3 tintA=mix(mix(ice,orchid,hue.g),rose,hue.b*.88);
  vec3 normalLight=normalize(vec3(-.56,-.74,.32));
  float gleam=max(0.,dot(normalLight,n));
  float lower=max(0.,dot(normalize(vec3(.42,.76,.42)),n));
  float glint=lineLight(dot(q,vec2(.63,.78))+.79,.06)*pow(gleam,11.);
  float fresnel=pow(1.-z,1.9);
  vec3 glass=bg*(.78+.22*z)+tintA*(.10+.14*(1.-z)+.52*fresnel);
  glass+=hue*(.12+.29*pow(1.-z,1.3))*(.64+.36*sin(film*5.));
  glass+=mix(ice,cream,hue.r)*(.72*lineLight(r-.875,.047)*pow(lower,6.)+.29*pow(gleam,8.));
  glass+=vec3(.96,.99,1.)*(1.9*glint+pow(gleam,78.)+.7*pow(lower,43.));
  float stripes=abs(sin(phi+z*14.+q.y*3.));
  glass+=tintA*pow(stripes,15.)*(1.-z)*.34;
  vec3 col=mix(bg,glass,inside);
  col+=(.55*tintA+.37)*lineLight(rim,.005+width*.37);
  col+=.26*tintA*lineLight(rim,.064);
  col+=vec3(1.,.95,1.)*diamond(q-vec2(-.51,-.85),.16+.17*beat);
  return col;
}
vec3 bubbles(vec2 p){
  vec3 c=velvet(p)+cream*glitter(p,10.,.35,.13)*.58;
  for(int i=0;i<3;i++){
    float f=float(i),scale=6.1-2.08*f;
    vec2 q=turn(.31+1.73*f)*p*scale+vec2(1.4*f+.23*sin(t*.43+f+p.y),(.23+.027*f)*t-3.7*f+seed);
    q.y+=.47*sin(floor(q.x)*7.31+seed);
    q.x+=.048*sin(q.y*1.94+.38*t);
    vec2 cell=floor(q);
    float h=hash(cell+f*17.);
    vec2 jitter=.30*(vec2(hash(cell+8.1),hash(cell+3.2))-.5);
    float rad=(.044+.164*hash(cell+31.))*(1.+.10*beat);
    if(h>.44){
      vec2 xy=turn(-.31-1.73*f)*(fract(q)-.5-jitter)/scale;
      c=mix(c,soap(c,xy,rad/scale,h),.31+.21*f);
    }
  }
  vec2 pos=vec2(.40+.100*cos(t*.5+seed),-.01+.14*sin(t*.58+seed));
  c=soap(c,p-pos,.289+.025*beat+.034*sin(.4*t),.73);
  c=soap(c,p+vec2(.74+.04*cos(.42*t),.39+.056*sin(.7*t)),.183+.02*energy,.19);
  c=soap(c,p-vec2(.21-.043*sin(.7*t),.28+.062*cos(.83*t)),.12+.013*beat,.92);
  return c+vec3(1.,.93,1.)*glitter(p,4.3,.12,1.)*1.72;
}
// A 15-pixel arcade heart. The shape, bevels and moving highlight are
// generated from cell coordinates, without a sprite sheet or font glyphs.
float heart(vec2 cell){
  vec2 v=vec2(abs(cell.x),cell.y);
  if(v.y< -5.||v.y>7.||v.x>7.)return 0.;
  if(v.y>=0.)return step(v.x+v.y,7.);
  return step(length(vec2(v.x-3.5,v.y+2.)),3.73);
}
vec3 heartprint(vec3 bg,vec2 p,float size,float id){
  vec2 q=p/size;
  if(max(abs(q.x),abs(q.y))>1.46)return bg;
  vec2 xy=floor(q*8.+.5);
  vec3 color=mix(rose,orchid,id*.49);
  float fill=heart(xy);
  float outline=max(max(heart(xy+vec2(0,1)),heart(xy-vec2(0,1))),
                    max(heart(xy+vec2(1,0)),heart(xy-vec2(1,0))));
  float light=1.-heart(xy-vec2(.8,1.));
  float edge=1.-heart(xy+vec2(1.,1.));
  float band=.5+.5*sin(t*2.8+.57*(xy.x+xy.y)+id);
  float streak=step(.967,band);
  float gloss=step(length(xy+vec2(4.,2.)),1.44)+.75*step(length(xy-vec2(4.,-3.)),.6);
  vec3 ink=mix(color*1.29,vec3(.66,.03,.37)+orchid*.09,sat(.28+.07*xy.y));
  ink=mix(ink,cream,.17*streak+.37*light)+.24*color*band;
  ink=mix(ink,.63*color+.24*orchid,.82*edge);
  ink+=gloss*vec3(1.,.85,.79);
  float halo=exp(-2.4*dot(q,q));
  vec3 c=bg+color*halo*.82;
  c=mix(c,orchid*.65,heart(xy-vec2(.0,2.)));
  c=mix(c,vec3(1.,.76,.84),outline);
  return mix(c,ink,fill);
}
vec3 crush(vec2 p){
  vec3 bg=velvet(p)*.50;
  float glow=exp(-2.7*length(p-vec2(.31,0.)));
  vec2 raster=fract(p*89.)-.5;
  bg+=rose*glow*(.56+.42*softDot(raster,.30));
  vec2 stars=p*vec2(14.,12.)+vec2(.17*t,.48*t);
  vec2 id=floor(stars);
  float h=hash(id+seed);
  float flash=.55+.45*sin(t*(1.+h)+h*123.);
  vec2 local=abs(fract(stars)-.5+.41*(vec2(h,hash(id+77.))-.5));
  float star=step(min(local.x,local.y),.038)*step(max(local.x,local.y),.105+.175*flash)+.3*diamond(local,.29);
  bg+=mix(ice,cream,h)*step(.83,h)*star*(flash+.15);
  for(int i=0;i<2;i++){
    float layer=float(i);
    vec2 q=p*(3.6+2.65*layer)+vec2(.126*t,t*(.39+.14*layer)+2.*layer+seed);
    q.y+=.48*sin(floor(q.x)*17.);
    vec2 cell=floor(q);
    float k=hash(cell+layer*23.);
    vec2 loc=fract(q)-.5+.34*(vec2(hash(cell+18.),hash(cell+1.2))-.5);
    if(k>.62)bg=mix(bg,heartprint(bg,loc,(.095+.12*hash(cell+4.5))*(1.+.12*beat),1.-layer*.66),
      (.78-.21*layer)*smoothstep(.23,.45,length(p-vec2(.398,-.035))));
  }
  vec2 hero=p-vec2(.398+.036*sin(.63*t),-.035+.067*sin(t*.94));
  hero=turn(-.10+.09*sin(.72*t)+scratchDir*scratch*.33)*hero;
  float scale=.274+.016*energy+.032*beat;
  bg=heartprint(bg,hero,scale,.05);
  bg+=cream*diamond(hero-vec2(.93,-.56)*scale,.045+.071*flash)*2.0;
  bg+=ice*diamond(hero+vec2(.98,-.37)*scale,.036+.049*beat)*2.;
  return bg+cream*glitter(p,5.9,.23,1.)*1.24;
}
// A marbled sheet of satin. Blend curving ridges at different wavelengths,
// then shade their slopes to keep highlights moving independently of color.
vec3 peach(vec2 p){
  vec2 q=turn(.53+.22*sin(seed+t*.21))*p;
  q.x+=.11*sin(3.8*q.y+.53*t+seed);
  q.y+=.13*sin(3.1*q.x-.63*t)+.09*sin(6.*q.x+t*.27);
  vec2 center=vec2(.38+.11*sin(t*.24),.05+.24*cos(t*.42));
  vec2 d=q-center;
  q=center+turn((1.35+.41*sin(t*.54)+.16*beat)*exp(-3.61*dot(d,d)))*d;
  float folds=q.y+.13*cos(3.4*q.x+.56*t)+.06*sin(6.*q.y+1.9*q.x-.48*t);
  float g=fbm(q*2.5+vec2(t*.064,seed));
  float surf=folds*12.2+g*1.48+.58*t+.08*beat;
  float v=sin(surf);
  float glaze=sin(surf*1.51+1.65*q.x+g*1.8+t*.19);
  float weave=pow(.5+.5*cos(surf*4.1+2.2*g),8.);
  vec3 milk=mix(vec3(1.,.96,.90),cream,.33);
  vec3 tea=mix(vec3(1.,.58,.66),rose,.30);
  vec3 lavender=mix(vec3(.77,.60,.98),orchid,.31);
  vec3 apricot=mix(vec3(1.,.68,.46),cream,.29);
  vec3 c=mix(tea,milk,smoothstep(-.94,.84,v));
  c=mix(c,mix(apricot,lavender,.5+.5*sin(q.x*4.2+t*.31)),.64*smoothstep(.03,.91,glaze));
  float edge=lineLight(v+.26,.055);
  c+=.21*vec3(1.,.91,.8)*edge+.038*weave;
  c-=vec3(.03,.086,.047)*lineLight(v+.52,.17);
  c+=.14*pow(.5+.5*cos(surf+.6*glaze),8.)+.07*pow(.5+.5*cos(surf*2.+.1*t),23.);
  c=mix(c,milk,.06+.11*beat);
  c+=.55*glitter(p,6.,.18,1.)+glitter(p,19.,.14,.32)*.33;
  return c;
}
// Rounded glass solids in a moving studio. The torus has a six-lobed profile.
// Reflections are evaluated from a 3-D normal, with chromatic edge dispersion.
float body(vec3 p,bool ring){
  if(ring){
    float l=length(p.xy);
    vec2 q=p.xy/max(l,.0001);
    float c=q.x*(4.*q.x*q.x-3.);
    float ripple=2.*c*c-1.;
    return length(vec2(l-.675-.067*ripple,p.z-.082*c))-.258-.037*ripple;
  }
  vec3 b=abs(p)-.51;
  return min(max(b.x,max(b.y,b.z)),0.)+length(max(b,0.))-.24;
}
vec3 studio(vec3 r,float hue){
  float bar=pow(max(0.,1.-abs(r.y+.38+.18*r.x)),20.);
  float side=pow(max(0.,1.-abs(r.x-.55+.23*r.z)),42.);
  vec3 strip=mix(ice,cream,hue)*bar+vec3(1.)*side;
  vec3 grad=mix(rose,orchid,.5+.5*r.x);
  return grad*(.55+.35*r.y)+strip*1.55+ice*pow(max(0.,r.y),8.)+
         cream*pow(max(0.,-r.x),21.)+.13*cos(vec3(.8,.2,.5)*10.+r.z*9.);
}
vec3 jellyShape(vec3 bg,vec2 q,vec3 angles,bool ring,float hue){
  if(dot(q,q)>1.43)return bg;
  mat3 R=mat3(1.);
  R[0].xy=turn(angles.z)*R[0].xy;R[1].xy=turn(angles.z)*R[1].xy;
  for(int i=0;i<3;i++){
    R[i].yz=turn(angles.x)*R[i].yz;
    R[i].xz=turn(angles.y)*R[i].xz;
  }
  vec3 ray=R[2];
  vec3 origin=R*vec3(q,-1.27);
  float depth=0.,dist=1.,closest=1.;
  vec3 hit=origin;
  for(int i=0;i<32;i++){
    hit=origin+depth*ray;
    dist=body(hit,ring);
    closest=min(dist,closest);
    if(dist<.0018||depth>2.53)break;
    depth+=dist*.82;
  }
  vec3 rim=mix(rose,ice,hue);
  if(dist>.004)return bg+.29*rim*exp(-21.*max(closest,0.));
  vec2 eps=vec2(.002,0.);
  vec3 normal=normalize(vec3(body(hit+eps.xyy,ring),body(hit+eps.yxy,ring),body(hit+eps.yyx,ring))-dist);
  vec3 n=normal*R;
  vec3 reflection=reflect(vec3(.0,.0,1.),n);
  vec3 refraction=refract(vec3(.0,.0,1.),n,.68);
  float f=pow(1.-sat(-n.z),2.4);
  float film=.5+.5*sin(4.6*depth+2.2*n.x-2.*n.y+t*.44);
  vec3 reflected=studio(reflection,hue);
  vec3 inner=studio(-refraction.yxz,1.-hue);
  vec3 c=mix(rose,orchid,film*.57+hue*.39);
  c=mix(c,ice,clamp(.24+.32*reflection.y+.29*hue,0.,.85));
  c*=.46+.27*(n.x-n.y);
  c+=reflected*(.38+.48*f)+.26*inner+.39*bg;
  c+=.31*vec3(1.,.84,.99)*lineLight(n.y-.58,.064);
  c+=.42*ice*lineLight(n.x-.68,.06);
  c+=vec3(1.15,.75,.92)*pow(sat(dot(normalize(vec3(-.55,-.64,-.53)),n)),62.);
  c+=f*(rim+.32);
  c=mix(c,1.-exp(-c*1.33),.39);
  return mix(bg,c,1.-smoothstep(.0018,.004,dist));
}
vec3 jelly(vec2 p){
  vec3 c=velvet(p)*.69;
  // Soft disco caustics on the backdrop.
  vec2 warp=p+vec2(.043*sin(p.y*6.+t*.81),.055*cos(p.x*7.-t*.43));
  vec2 tile=abs(fract(turn(.35)*warp*10.+vec2(.1*t,.08*t))-.5);
  float caustic=pow(.5+.5*cos(warp.x*8.+warp.y*3.-t*.65),5.);
  c+=(.035+.26*caustic)*mix(orchid,rose,.46)*(1.-smoothstep(.35,.47,max(tile.x,tile.y)));
  c+=cream*glitter(p,5.4,.15,1.);
  float spin=.49*t+.15*seed+scratch*scratchDir;
  vec2 pos=vec2(.366+.092*sin(t*.32),-.018+.058*cos(t*.62));
  c=jellyShape(c,(p-vec2(-.57+.058*cos(t*.68),.30+.067*sin(t*.93)))/.184,
      vec3(spin,.77*t,.36*t),false,.14);
  c=jellyShape(c,(p-vec2(.756,.29+.06*sin(t*.57)))/.126,vec3(.57*t,spin,1.5),false,.45);
  c=jellyShape(c,(p-pos)/(.401+.032*beat+.036*energy),
      vec3(.52*cos(spin*1.8),.71*sin(spin),.67*spin),true,.35);
  c=jellyShape(c,(p-vec2(.107+.09*cos(t*.71),-.33+.052*sin(t*.64)))/.125,
      vec3(-.64*t,spin,1.3),false,.86);
  return c+vec3(.93,.9,1.)*glitter(p,3.3,.11,1.);
}
void main(){
  px=1./resolution.y;
  beat=min(1.4,.61*kick+.42*attack+.55*wrap+.32*cue);
  t=.49*clockSec+.29*flowSec+.17*travel+.34*scratchDir*scratch;
  vec2 p=(uv-.5)*vec2(resolution.x/resolution.y,1.);
  p=turn(.071*filterMap+.047*scratchDir*scratch)*p/(1.+.058*beat+.012*level);
  inks();
  vec3 c;
  if(mode==7)c=bubbles(p);
  else if(mode==8)c=crush(p);
  else if(mode==9)c=peach(p);
  else c=jelly(p);
  if(mode!=9){
    float focus=(1.-smoothstep(-.28,.36,p.x))*(1.-smoothstep(.11,.39,abs(p.y)));
    c*=.96-.32*focus*(1.-noLyrics);
    c*=1.+.16*beat+.06*energy;
  }
  c+=.022*(hash(gl_FragCoord.xy)-.5);
  outputColor=vec4(c,1.);
}`;

// Keep each scene identifiable when WebGL 2 is unavailable or the OS
// reclaims a context. This path shares the same motion and artwork signals.
window.sweetCanvas=(c,w,h,mode,p,art)=>{
  const t=.49*p.clockSec+.29*p.flowSec+.17*p.travel+.34*p.scratchDir*p.scratch;
  const pulse=Math.min(1,.61*p.kick+.42*p.attack+.55*p.wrap+.32*p.cue);
  const x=w/h,soft=mode===9;
  const pink=art?.primary||'#ff418b',lilac=art?.secondary||'#ad5aff',aqua=art?.accent||'#80edf8';
  const rnd=i=>{const s=Math.sin(i*34.45+p.seed)*1287.13;return s-Math.floor(s)};
  c.save();c.scale(h,h);
  const field=c.createLinearGradient(0,.2,x,1);
  field.addColorStop(0,soft?'#ffdfc9':'#270820');
  field.addColorStop(.67,soft?'#ffc0d9':'#682051');
  field.addColorStop(1,soft?'#fff1d3':'#271032');
  c.fillStyle=field;c.fillRect(0,0,x,1);
  c.fillStyle=pink+'27';c.fillRect(0,0,x,1);
  if(soft){
    for(let i=0;i<10;i++){
      c.save();
      const y=i*.14-.21+.13*Math.sin(t*.4+i*.36),z=t*.63+i;
      const g=c.createLinearGradient(0,y-.04,0,y+.2);
      g.addColorStop(0,'#fffafa');g.addColorStop(.28,i%2?'#ffb3ba':'#ffdfc8');
      g.addColorStop(1,(i%2?pink:lilac)+'40');
      c.fillStyle=g;c.beginPath();c.moveTo(0,y);
      c.bezierCurveTo(x*.32,y+.35*Math.sin(z),x*.66,y+.34*Math.cos(z),x,y-.11);
      c.lineTo(x,1);c.lineTo(0,1);c.closePath();c.fill();c.restore();
    }
  }else for(let i=0;i<23;i++){
    const hero=i===22,rx=hero?.74*x+.08*Math.cos(t*.45):rnd(i)*x;
    const ry=hero?.5+.083*Math.sin(.62*t):1.2-((rnd(60+i)*1.4+t*(.04+.04*rnd(i)))%1.4);
    const r=(hero?.28:.023+rnd(i+11)*.055)*(1+.12*pulse);
    c.save();c.translate(rx,ry);c.scale(r,r);
    if(mode===7){
      const glass=c.createRadialGradient(0,0,.18,0,0,1);
      glass.addColorStop(0,lilac+'17');glass.addColorStop(.6,pink+'43');
      glass.addColorStop(.88,'#ffabf7aa');glass.addColorStop(.94,aqua+'cd');glass.addColorStop(1,'#fff4ff');
      c.fillStyle=glass;c.beginPath();c.arc(0,0,1,0,Math.PI*2);c.fill();
      c.lineWidth=.056;c.strokeStyle='#fffaff';c.beginPath();c.arc(0,0,.9,3.73,4.41);c.stroke();
    }else if(mode===8){
      for(let y=-5;y<=7;y++)for(let j=-7;j<=7;j++){
        if(y>=0?Math.abs(j)+y>7:Math.hypot(Math.abs(j)-3.5,y+2)>3.73)continue;
        c.fillStyle=Math.hypot(j+4,y+2)<1.5?'white':y<0?'#ff9bc8':y<4?'#ff4c8f':'#d61e77';
        c.fillRect(j/8,y/8,.13,.13);
      }
    }else{
      c.rotate(t*.43+i);c.scale(1,.83+.16*Math.cos(t*.71));
      const g=c.createLinearGradient(-1,-1,1,.85);
      ['#ff72bb',aqua,'#fff6fc','#ff8be6',lilac,'#ffffff','#ff4082'].forEach((v,j)=>g.addColorStop(j/6,v));
      c.lineWidth=.63;c.strokeStyle=g;c.beginPath();
      for(let j=0;j<=96;j++){
        const a=j*Math.PI/48,k=.80+.116*Math.cos(6*a);
        c.lineTo(k*Math.cos(a),k*Math.sin(a));
      }
      c.closePath();c.stroke();
    }
    c.restore();
  }
  for(let k=0;k<42;k++){
    const radius=.012*(1+.78*Math.sin(1.57*t+k));
    c.save();c.translate(x*rnd(k+208),rnd(k+104));c.fillStyle='#fff8f6e8';
    c.beginPath();
    for(let i=0;i<8;i++){
      const d=i%2?radius*.23:radius;
      c.lineTo(Math.cos(i*Math.PI/4)*d,Math.sin(i*Math.PI/4)*d);
    }
    c.closePath();c.fill();c.restore();
  }
  c.restore();
};
