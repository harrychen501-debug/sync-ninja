'use strict';
// Keep the live logo out of the lyric, blend and light buffers. All animation
// is sampled from the outgoing frame, never from a wall-clock animation timer.
window.liveIdentity=(()=>{
  const image=document.createElement('img');
  image.id='liveMark';image.alt='';image.hidden=true;
  Object.assign(image.style,{position:'absolute',objectFit:'contain',pointerEvents:'none',zIndex:'20'});
  document.body.append(image);
  let mark=null;
  function hide(){
    image.hidden=true;image.removeAttribute('src');mark=null;
  }
  function frame(p,d){
    if(p.brand){
      const next=p.brand;
      if(!next.key){hide();return}
      if(next.src){
        if(next.src!=='logo.svg'&&!next.src.startsWith('data:image/png;base64,')){hide();return}
        image.src=next.src;
      }else if(mark?.key!==next.key){hide();return}
      mark=next;
      const pad=next.margin+'vmin',x=next.place%3,y=Math.floor(next.place/3);
      Object.assign(image.style,{
        top:y===1?'50%':y===0?pad:'auto',bottom:y===2?pad:'auto',
        left:x===1?'50%':x===0?pad:'auto',right:x===2?pad:'auto',
        translate:(x===1?'-50%':'0')+' '+(y===1?'-50%':'0'),
        transformOrigin:['left','center','right'][x]+' '+['top','center','bottom'][y],
        width:next.size+'vw',maxHeight:Math.min(45,next.size*1.58)+'vh',
        objectPosition:['left','center','right'][x]+' '+['top','center','bottom'][y],
        filter:next.shadow?'drop-shadow(0 0 .13vh #000) drop-shadow(0 .14vh .45vh #000e) drop-shadow(0 0 1.05vh #000a)':'none'
      });
    }
    if(!mark)return;
    image.hidden=!!p.blackout||!!p.standby;
    if(image.hidden)return;
    let scale=1,alpha=mark.alpha/100,angle=0;
    if(d.fx&&d.intensity&&p.playing){
      const beat=Math.max(0,Math.min(1,Math.max(p.attack||0,p.kick||0)*d.intensity/100));
      const breath=.5+.5*Math.sin((p.time||0)*1.15);
      if(mark.motion==='pulse')scale+=beat*.14;
      if(mark.motion==='breathe'){alpha*=.68+.32*breath;scale+=.04*breath}
      if(mark.motion==='scratch'){
        angle=(p.scratchDir||0)*Math.min(1,p.scratch||0)*16;
        scale+=Math.min(1,p.wrap||0)*.12;
      }
    }
    image.style.opacity=String(alpha);
    image.style.transform='scale('+scale+') rotate('+angle+'deg)';
  }
  return {frame,hide};
})();
