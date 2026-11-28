import {drawCard,drawLayers} from './graphics.js';
const smooth = x => {const p=Math.max(0,Math.min(1,x));return p*p*(3-2*p)};
function pathAt(path,t){
  if(!path.length)return {x:0,y:0,w:1};
  let prev=path[0];
  for(const next of path.slice(1)){
    if(next.at<=t){prev=next;continue}
    const span=Math.min(next.ease??.3,next.at-prev.at),q=span>0?smooth(1-(next.at-t)/span):0;
    return {x:prev.x+(next.x-prev.x)*q,y:prev.y+(next.y-prev.y)*q,w:prev.w+(next.w-prev.w)*q};
  }
  return prev;
}
export function viewport(s,t,vw,vh){
  const aspect=16/9,baseline=pathAt(s.camera,t),baseW=Math.min(vw*baseline.w,vh*aspect,vw);
  let w=baseW,x=baseline.x*vw,y=baseline.y*vh;
  const active=list=>list.filter(z=>t>=z.at&&t<=z.at+z.hold+.52).sort((a,b)=>b.at-a.at)[0];
  // A recorded camera path is itself manual direction. Detected motion is only a fallback.
  const z=active(s.manual)||(!s.camera.length&&active(s.automatic));
  if(z){
    const q=smooth(Math.min((t-z.at)/.26,(z.at+z.hold+.52-t)/.26));
    w=baseW+(Math.min(vw,vh*aspect)/z.scale-baseW)*q;
    x+=(z.x*vw-w/2-x)*q;y+=(z.y*vh-w/aspect/2-y)*q;
  }
  return {x:Math.max(0,Math.min(vw-w,x)),y:Math.max(0,Math.min(vh-w/aspect,y)),w,h:w/aspect};
}
// Sample coherent, localized changes. Ignore pointer-sized changes and page-wide or translated frames.
export function motion(a,b,W,H){
  let changed=0,sx=0,sy=0;const columns=new Set(),rows=new Set();
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const i=y*W+x;if(Math.abs(a[i]-b[i])<28)continue;
    changed++;sx+=x;sy+=y;columns.add(x>>3);rows.add(y>>3);
  }
  if(changed<55||changed>W*H*.24||columns.size>W/8*.72||rows.size>H/8*.77)return null;
  let current=0;
  const loss=shift=>{let v=0;for(let y=9;y<H-9;y+=2)for(let x=2;x<W-2;x+=2)v+=Math.abs(a[(y+shift)*W+x]-b[y*W+x]);return v};
  current=loss(0);
  for(let dy=-8;dy<=8;dy++)if(dy&&loss(dy)<current*.62)return null;
  return {x:sx/changed/W,y:sy/changed/H};
}
const compositing = new WeakMap();
export function draw(ctx,v,s,t,prior){
  const width=ctx.canvas.width,height=ctx.canvas.height;
  const remaining=s.end-s.start+s.hold-t;
  const enter=s.enter&&s.enter!=='None'&&t<.35;
  const exit=s.exit&&s.exit!=='None'&&remaining<.35;
  let target=ctx;
  if(enter||exit){
    let surface=compositing.get(ctx);
    if(!surface){surface=document.createElement('canvas');compositing.set(ctx,surface)}
    if(surface.width!==width||surface.height!==height){surface.width=width;surface.height=height}
    target=surface.getContext('2d');target.clearRect(0,0,width,height);
  }
  target.save();target.scale(width/1280,height/720);
  try{drawScene(target,v,s,t)}finally{target.restore()}
  if(target!==ctx){
    const progress=smooth(Math.min(enter?t/.35:1,exit?remaining/.35:1));
    ctx.save();ctx.fillStyle='#131d20';ctx.fillRect(0,0,width,height);ctx.globalAlpha=progress;
    const rise=enter?s.enter==='Rise':s.exit==='Rise';
    ctx.drawImage(target.canvas,0,rise?(1-progress)*height*.06:0);
    ctx.restore();
  }
  if(prior&&s.transition==='Dissolve'&&t<.25){ctx.save();ctx.globalAlpha=1-t/.25;ctx.drawImage(prior,0,0,width,height);ctx.restore()}
}
function drawScene(ctx,v,s,t){
  const W=1280,H=720;
  if(s.card)drawCard(ctx,s,t);
  else if(!s.video){ctx.fillStyle='#eff1ea';ctx.fillRect(0,0,W,H);ctx.font='28px system-ui';ctx.fillStyle='#526559';ctx.fillText('Record or import a scene',54,H/2);return}
  else if(v.readyState<2)return;
  const vw=s.card?W:v.videoWidth,vh=s.card?H:v.videoHeight;
  const view=s.card?{x:0,y:0,w:W,h:H}:viewport(s,t,vw,vh);
  const {x,y,w,h}=view;
  if(!s.card)ctx.drawImage(v,x,y,w,h,0,0,W,H);
  for(const cue of s.camera){
    const emphasis=cue.emphasis&&t>=cue.at&&t<=cue.until;
    const click=cue.click&&t>=cue.at-.28&&t<=cue.at+.44;
    for(const [area,fill] of [[emphasis&&cue.emphasis,true],[click&&cue.click,false]]){
      if(!area)continue;
      const [left,top,sw,sh]=area,dx=(left*v.videoWidth-x)*W/w,dy=(top*v.videoHeight-y)*H/h;
      const dw=sw*v.videoWidth*W/w,dh=sh*v.videoHeight*H/h;
      ctx.save();
      if(fill){ctx.globalAlpha=Math.min(1,(t-cue.at)/.25,(cue.until-t)/.25);ctx.fillStyle='rgba(242,182,62,.13)';ctx.fillRect(dx,dy,dw,dh);ctx.fillStyle='#af7027';ctx.fillRect(dx,dy,3,dh)}
      else{ctx.globalAlpha=Math.min(1,(t-cue.at+.28)/.16,(cue.at+.44-t)/.24);ctx.strokeStyle='#ac362e';ctx.lineWidth=3;ctx.beginPath();ctx.roundRect(dx,dy,dw,dh,7);ctx.stroke()}
      ctx.restore();
    }
  }
  drawLayers(ctx,s,t,view,vw,vh);
  const cap=s.captions.find(q=>t>=q.start&&t<q.end);
  if(cap){
    ctx.save();ctx.font='500 27px -apple-system, Arial, sans-serif';const lines=[];let line='';
    for(const word of cap.text.split(/\s+/)){const next=line?line+' '+word:word;if(line&&ctx.measureText(next).width>W-160){lines.push(line);line=word}else line=next}
    if(line)lines.push(line);
    const width=Math.max(...lines.map(q=>ctx.measureText(q).width))+48, height=lines.length*34+22,bottom=H-24;
    ctx.fillStyle='rgba(18,25,26,.96)';ctx.beginPath();ctx.roundRect((W-width)/2,bottom-height,width,height,11);ctx.fill();
    ctx.fillStyle='white';ctx.textAlign='center';ctx.textBaseline='middle';lines.forEach((q,i)=>ctx.fillText(q,W/2,bottom-height+28+i*34));ctx.restore();
  }
}
