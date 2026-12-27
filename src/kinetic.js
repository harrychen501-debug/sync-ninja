// Live typography for SYNC NINJA. Inspired by JIZURA's seeded layouts,
// entrances, holds and exits (hakoniwa, MIT, see JIZURA-LICENSE.txt).
// No playback timers. Rebuild on a real cut, then sample the absolute
// transport time for every move. The monitor and stage use the same score.
const NinjaKinetic=(()=>{
  'use strict';
  const clip=x=>Math.max(0,Math.min(1,x));
  const smooth=x=>{x=clip(x);return x*x*(3-2*x)};
  const cjk=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
  const sum=v=>v.reduce((a,b)=>a+b,0);
  const layouts=['stair','hinge','rush','duet','poster','ribbon','relay','plinth'];
  const solos=['stamp','whip','bloom','ticker'];
  const unit=(n,m)=>((n%m)+m)%m;
  const hash=s=>{
    let h=2166136261;
    for(const ch of s)h=Math.imul(h^ch.codePointAt(0),16777619);
    return h>>>0;
  };
  // Prefer authored spaces. The parent renderer supplies the same dictionary
  // and punctuation boundaries used by Flow, Slogan and Retro KTV.
  function chunks(text,points,style){
    const final=text.length;
    const spaced=points.filter(q=>q.space||q.at===final);
    const choices=spaced.length>1?spaced:points;
    if(choices.length<2||text.length>1600)return [[0,final]];
    const edge=[0,...choices.map(q=>q.at)];
    const count=choices.length;
    const units=Array.from(text.replace(/\s/g,'')).length;
    const maxGroups=units>78?6:units>48?5:units>23?4:3;
    const ideal=(style==='duet'||style==='ribbon')&&units<18?2:style==='stair'?4:3;
    const articles=(text.trim().match(/\b(?:a|an|the|at|of|to|with|for|in|on)\s/gi)||[]).length;
    const n=Math.min(Math.max(1,count-articles),Math.max(units>40?maxGroups:2,Math.min(maxGroups,ideal)),
      cjk.test(text)?Math.max(1,Math.floor(units/2)):count);
    // Balance ordered phrase lengths, preserving a compact lead for a hinge
    // or a large feature word. Never force an orphan to meet a piece count.
    for(let parts=n;parts>1;parts--){
      const proportions=Array(parts).fill(1);
      if(style==='hinge'||style==='plinth')proportions[0]=.68;
      if(style==='poster')proportions[parts-1]=.71;
      const total=sum(proportions);
      let prev=new Map([[0,{cost:0,path:[]}]]);
      for(let k=0;k<parts;k++){
        const goal=units*proportions[k]/total, next=new Map();
        for(let end=k+1;end<=count-(parts-k-1);end++){
          if(k===parts-1&&end!==count)continue;
          for(const [start,prior] of prev){
            if(start>=end)continue;
            const a=edge[start],b=edge[end],s=text.slice(a,b).trim();
            if(!s||cjk.test(s)&&Array.from(s).length===1&&units>=4)continue;
            const len=Array.from(s.replace(/\s/g,'')).length;
            const stranded=/\b(a|an|as|at|but|for|of|on|or|the|to|with)$/i.test(s)&&end<count;
            const cost=prior.cost+((len-goal)/Math.max(1,goal))**2+(stranded?1.22:0)+
              (choices[end-1].penalty||0)+(len===1&&count>parts?.62:0);
            if(!next.has(end)||next.get(end).cost>cost)next.set(end,{cost,path:prior.path.concat([[a,b]])});
          }
        }
        prev=next;
      }
      const best=prev.get(count);
      if(best)return best.path;
    }
    return [[0,final]];
  }
  function boundaries(data,spans,cue){
    const duration=Math.max(.02,cue.end-cue.start),weights=spans.map(([a,b])=>Math.max(1,data.text.slice(a,b).trim().length));
    const total=sum(weights);
    let offset=0;
    return spans.map(([a,b],i)=>{
      const first=data.runs.find(q=>q.to>a&&q.from<b);
      const when=first?first.word.start+(first.word.end-first.word.start)*Math.max(0,a-first.from)/Math.max(1,first.to-first.from):
        cue.start+duration*offset/total;
      offset+=weights[i];
      return i===0?cue.start:Math.max(cue.start,Math.min(cue.end,when));
    });
  }

  function build({host,design:d,cue,data,points,fonts,paint}){
    const key=(d.seed||0)>>>0;
    const salt=hash(data.text+'|'+cue.start+'|'+key);
    // Odd strides give a full cycle per song, including repeated choruses.
    const stride=[3,5,7,1][(key>>>12)%4];
    const draw=key+stride*cue.index;
    let layout=layouts[unit(draw+2*Math.floor(cue.index/8),layouts.length)];
    const spans=chunks(data.text,points,layout);
    const n=spans.length;
    if(n===1)layout=solos[unit(draw,solos.length)];
    const side=d.sideArt||d.back==='vinyl';
    const tall=innerWidth*(side?.46:.86)/innerHeight<1;
    if(n>=4&&['duet','hinge'].includes(layout)&&tall)layout='stair';
    if(layout==='duet'&&tall)layout='relay';
    const bounds=boundaries(data,spans,cue);
    const direction=(salt&2)?1:-1, entrance=unit(salt,5);
    const div=(cls,parent)=>{
      const el=document.createElement('div');el.className=cls;parent.append(el);return el;
    };
    const stage=document.createElement('div');
    stage.className='vn-kinetic vn-focus';stage.dataset.layout=layout;
    stage.dataset.entrance=String(entrance);
    stage.style.fontFamily=fonts;
    stage.classList.toggle('kn-classic',d.style==='ktv');
    const root=div('kn-camera',stage);
    const items=spans.map(([a,b],i)=>{
      const s=data.text.slice(a,b).trim();
      const el=div('vn-line kn-piece',root);
      const asian=cjk.test(s);
      const upright=layout==='hinge'&&i===0&&asian&&!/[a-zA-Z]{2}/.test(s);
      if(upright)el.classList.add('kn-upright');
      const heavy=layout!=='plinth'||i!==0;
      el.style.fontWeight=d.style==='poem'?(heavy?'650':'430'):heavy?'820':'510';
      el.style.letterSpacing=asian?'-.012em':d.style==='poem'?'.005em':'-.036em';
      paint(el,data,a,b);
      const trail=['rush','ribbon','whip','ticker'].includes(layout);
      if(trail)el.classList.add('kn-trail');
      if(['poster','relay','stamp','plinth'].includes(layout)&&!upright)div('kn-bar',el);
      if(['bloom','stamp','whip'].includes(layout)&&!data.runs.length&&s.length<=18&&
          /^[\p{Script=Latin}\p{Script=Han}\p{N}!?]+$/u.test(s)){
        const run=el.firstElementChild;
        run.textContent='';
        for(const ch of s)div('kn-char',run).textContent=ch;
      }
      return {el,upright,asian,chars:el.querySelectorAll('.kn-char')};
    });
    host.replaceChildren(stage);
    // Measure real shaped text once at a known em size. This also respects
    // user-installed fonts and fallback runs. Never read layout in sample().
    for(const item of items){
      const rect=item.el.getBoundingClientRect();
      item.w=Math.max(1,rect.width);item.h=Math.max(1,rect.height);
    }
    const W=innerWidth,H=innerHeight;
    const zoom=Math.min(1.09,Math.max(.55,(d.size||100)*.01));
    const outerW=W*(side?.436:.802)*zoom;
    const top=d.trackInfo&&!d.privacy?.22:.098;
    const bottom=d.clean===false?.15:.10;
    const outerH=H*(1-top-bottom)*zoom;
    const cx=W*(side?.286:.5), cy=H*(top+(1-top-bottom)/2);
    const roll=layout==='rush'?-7:layout==='ribbon'?5*direction:layout==='whip'?-6:0;
    const theta=Math.abs(roll)*Math.PI/180;
    const fit=Math.max(outerW?Math.cos(theta)+Math.sin(theta)*outerH/outerW:1,
      outerH?Math.cos(theta)+Math.sin(theta)*outerW/outerH:1);
    const width=outerW/fit, height=outerH/fit;
    Object.assign(root.style,{width:width+'px',height:height+'px',left:(cx-width/2)+'px',top:(cy-height/2)+'px'});
    const duration=Math.max(.06,cue.end-cue.start);
    const leadTime=Math.min(.26,duration/(2*n));
    const arc=layout==='rush'||layout==='ribbon';
    const compact=['duet','plinth','hinge'].includes(layout);
    const weights=items.map(({w,h},i)=>{
      const natural=Math.max(.65,Math.min(1.42,Math.sqrt(3.7*h/w)));
      if(layout==='plinth')return i===0?.9:1.12;
      if(layout==='poster')return i===n-1?1.45:.9;
      return natural;
    });
    let last='';
    function sample(t,p,power){
      const secs=Math.max(0,Math.min(duration,t-cue.start));
      const u=clip(secs/duration);
      const beat=clip(Math.max(p.kick||0,(p.attack||0)*.68,(p.wrap||0)*.85));
      const intensity=Math.min(1.25,power);
      const raw=cue.waiting?0:1;
      const timeKey=[secs,power,raw,beat,p.scratch,p.scratchDir,p.energy].join('/');
      if(last===timeKey)return;
      last=timeKey;
      const focus=bounds.map((start,i)=>{
        const enter=i===0?1:smooth((t-start)/leadTime+.5);
        const exit=i===n-1?1:1-smooth((t-bounds[i+1])/leadTime+.5);
        return enter*exit*raw;
      });
      const impulse=beat*intensity*raw;
      const exit=smooth((u-.89)/.11);
      const intro=1-smooth(secs/Math.min(.26,duration*.34));
      const wind=Math.sin(u*Math.PI*2+(salt%47))*.5+.5;
      const jog=(p.scratchDir||0)*clip(p.scratch||0)*raw;
      const camera=(1-.045*intro*intensity-.04*exit*intensity+.016*impulse);
      root.style.transform='rotate('+(roll+1.25*jog)+'deg) scale('+camera+')';
      const boxes=Array(n);
      function rows(from,to,x,y,w,h){
        const shares=[];
        for(let i=from;i<to;i++){
          shares.push(weights[i]*(1+focus[i]*(layout==='relay'?1.16:.59)*intensity));
        }
        const total=sum(shares);
        const gutter=Math.min(h*.039,h/(to-from)*.106);
        const avail=h-gutter*(to-from-1);
        for(let i=from;i<to;i++){
          const q=shares[i-from]/total*avail;
          let a=.5,span=1;
          if(layout==='stair'){a=i/(n-1);span=.62+.21*focus[i]}
          if(layout==='relay'||arc){a=(i+Number(direction===1))%2;span=.81+.17*focus[i]}
          if(layout==='poster'){a=direction===1?0:1;span=i===n-1?1:.78}
          if(layout==='plinth'){a=i===0?.5:direction===1?1:0;span=i===0?.68:1}
          if(layout==='hinge'){a=0}
          if(layout==='duet'){a=1}
          if(layout==='ribbon'){a=a===0?wind*.3:1-wind*.3}
          boxes[i]={x:x+w*(1-span)*a,y,w:w*span,h:q,a};
          y+=q+gutter;
        }
      }
      if(layout==='hinge'){
        const w=width*(.20+.103*focus[0]*intensity);
        boxes[0]={x:0,y:0,w,h:height,a:.5,rotate:!items[0].upright};
        const rest=width*.968-w;
        const h=Math.min(height,sum(items.slice(1).map(q=>q.h*rest/q.w))*1.24);
        rows(1,n,w+width*.032,(height-h)/2,rest,h);
      }else if(layout==='duet'){
        const left=width*(.39+focus[0]*.14*intensity);
        boxes[0]={x:0,y:height*.03,w:left,h:height*.66,a:.79};
        const top=n===2?.36:.10;
        rows(1,n,left+width*.036,height*top,width*.964-left,height*(.96-top));
      }else rows(0,n,0,0,width,height);
      for(let i=0;i<n;i++){
        const {el,w,h,chars,asian}=items[i];
        const b=boxes[i],turn=b.rotate?-90:0;
        const sw=turn?h:w,sh=turn?w:h;
        const primary=focus[i];
        const fly=1-smooth((secs-i*leadTime*.46)/Math.min(.25,duration*.3));
        const wave=Math.sin(u*6.28+i*1.3+salt%19);
        const onset=fly*intensity*raw;
        const depth=clip(.3+.7*primary);
        const scale=Math.min(b.w/sw,b.h/sh)*.958;
        const pulse=.88+(.09+.047*impulse)*primary+.023*wave*intensity;
        const arrive=1-(entrance===2?.43:.25)*onset-.11*exit*intensity;
        const swell=n===1?.94+.06*Math.sin(u*Math.PI):1;
        const magnitude=scale*pulse*arrive*swell;
        const sx=magnitude*(1-(entrance===1?.29:.025)*onset);
        const sy=magnitude*(1-(entrance===0?.32:.03)*onset);
        const dx=Math.max(0,b.w-sw*(turn?sy:sx));
        const dy=Math.max(0,b.h-sh*(turn?sx:sy));
        const approach=direction*(i%2?1:-1);
        const align=clip(b.a+approach*(.51*onset-.25*exit*intensity)+.045*wave*intensity+jog*.36);
        const vertical=clip(.50+((entrance===3?-1:approach)*.42*onset)+
          ((compact?.085:.105)*wave-.18*exit)*intensity);
        const x=b.x+sw*(turn?sy:sx)/2+dx*align;
        const y=b.y+sh*(turn?sx:sy)/2+dy*vertical;
        const tilt=turn+(entrance===4?2.1*approach*onset:0);
        el.style.transform='translate3d('+x.toFixed(3)+'px,'+y.toFixed(3)+'px,0) translate(-50%,-50%) rotate('+tilt+'deg) scale('+sx.toFixed(5)+','+sy.toFixed(5)+')';
        el.style.setProperty('--kn-trace',(depth*(.8+impulse*.2)).toFixed(3));
        el.style.setProperty('--kn-slide',((approach*(onset*.68+.05+wind*.12))*(asian?.66:1)).toFixed(3)+'em');
        el.style.setProperty('--kn-mark',(.96*primary).toFixed(3));
        if(n===1){
          el.style.setProperty('--kn-scroll',((u-.5)*.66*intensity).toFixed(4)+'em');
          el.style.setProperty('--kn-zoom',(1+(u*.23+.045*impulse)*intensity).toFixed(4));
        }
        el.style.setProperty('--kn-offset',i%2?'100%':'0%');
        el.dataset.lead=primary>=.5?'yes':'no';
        for(let j=0;j<chars.length;j++){
          const at=j/Math.max(1,chars.length-1);
          const bump=Math.exp(-((u-at)**2)*45);
          const rise=(-.064*bump-.048*impulse*bump+Math.sin(i+j*1.44)*onset*.115);
          chars[j].style.transform='translateY('+rise.toFixed(4)+'em) scaleY('+(1+.095*bump).toFixed(3)+')';
        }
      }
    }
    return {sample,stage};
  }
  return {build};
})();
