import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright-core';

const folder=process.argv[2], setup=JSON.parse(fs.readFileSync(path.join(folder,'recipe.json'),'utf8'));
const height=setup.height, width=height*16/9, spec=setup.take;
const url=new URL(spec.url);
if(!['http:','https:'].includes(url.protocol)) throw Error('Enter an HTTP or HTTPS starting URL.');
const sleep=ms=>new Promise(ok=>setTimeout(ok,Math.max(0,ms)));
const clock=()=>Date.now()/1000;
function parse(text){
  return (text||'').split('\n').map(s=>s.trim()).filter(Boolean).map(line=>{
    const [command,target='',value='']=line.split(/\s*\|\s*/);
    const m=command.match(/^(?:(\d+(?:\.\d+)?)s?\s+)?(click|show|scroll|fill|press|select|hold)$/);
    if(!m)throw Error('Unknown recording step: '+line);
    return {at:Number(m[1]||0),action:m[2],target,value,line};
  });
}
const prepare=parse(spec.prepare), steps=parse(spec.steps);
if(!steps.length)throw Error('Enter at least one recorded step.');
const browser=await chromium.launch({channel:'chrome',args:['--window-size=2400,1440']});
try{
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
  page.setDefaultTimeout(12000);
  const cd=await page.context().newCDPSession(page);
  await cd.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false,screenWidth:width,screenHeight:height});
  const presses=[];
  await page.exposeBinding('__studioPress',(_,e)=>presses.push(e));
  await page.addInitScript(({masks,pageScale})=>{
    function init(){
      if(masks.includes('[data-studio-email]')){
        const mark=root=>{
          if(root.nodeType!==1)return;
          for(const el of [root,...root.querySelectorAll('dd,span,p,td,div,a')]){
            if(!el.children.length&&/[^\s@]+@(?:localhost|[\w.-]+\.[a-z]{2,})/i.test(el.textContent))el.setAttribute('data-studio-email','');
          }
        };
        mark(document.body);
        new MutationObserver(records=>{for(const r of records){for(const n of r.addedNodes)mark(n.nodeType===3?n.parentElement:n);if(r.type==='characterData')mark(r.target.parentElement)}}).observe(document.body,{childList:true,characterData:true,subtree:true});
      }
      document.documentElement.style.zoom=String(pageScale);
      const css=document.createElement('style');css.textContent=masks?masks+' { visibility:hidden !important; }':'';
      document.head.append(css);
      const cursor=document.createElement('div');
      cursor.setAttribute('aria-hidden','true');
      cursor.style.cssText='display:none;position:fixed;left:0;top:0;pointer-events:none;z-index:2147483647';
      cursor.innerHTML='<svg width="15" height="20" viewBox="0 0 16 21"><path d="M1 1l1 16 4-4 4 7 3-2-4-6h6z" fill="#263334" stroke="white" stroke-width="1.3" stroke-linejoin="round"/></svg>';
      document.addEventListener('pointermove',e=>{
        const root=document.querySelector('dialog:modal')||document.body;
        if(cursor.parentNode!==root)root.append(cursor);
        cursor.style.display='block';cursor.style.transform='translate('+e.clientX/pageScale+'px,'+e.clientY/pageScale+'px)';
      },true);
      document.addEventListener('pointerdown',e=>{
        window.__studioPress({time:(performance.timeOrigin+e.timeStamp)/1000,x:e.clientX/innerWidth,y:e.clientY/innerHeight});
        const dot=document.createElement('div');
        dot.style.cssText='position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #be513f;box-shadow:0 0 0 1px white;border-radius:50%;width:22px;height:22px;left:'+(e.clientX/pageScale-12)+'px;top:'+(e.clientY/pageScale-12)+'px';
        (document.querySelector('dialog:modal')||document.body).append(dot);
        dot.animate([{opacity:1,transform:'scale(.5)'},{opacity:0,transform:'scale(1.35)'}],{duration:480}).onfinish=()=>dot.remove();
      },true);
    }
    document.addEventListener('DOMContentLoaded',init,{once:true});
  },{masks:spec.masks||'',pageScale:Number(spec.pageScale)||1});
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  function locator(target){
    let scope=page;
    for(const part of target.split(/\s*>>\s*/)){
      if(part==='first'){scope=scope.first();continue}
      const pos=part.indexOf('=');
      if(pos<1)throw Error('Use text=, a role such as button=, or css= in '+target);
      const key=part.slice(0,pos),raw=part.slice(pos+1),exact=raw.startsWith('='),name=exact?raw.slice(1):raw;
      scope=key==='css'?scope.locator(name):key==='text'?scope.getByText(name,{exact}):scope.getByRole(key,{name,exact});
    }
    return scope;
  }
  const events=[];
  let origin,mouseX=width/2,mouseY=height/2;
  async function step(s,recording){
    try{
      let xy={},time;
      const schedule=()=>recording?sleep((origin+s.at-clock())*1000):Promise.resolve();
      if(s.action==='hold'){
        const secs=Number(s.target);
        if(!Number.isFinite(secs)||secs<0||secs>600)throw Error('Hold must be 0–600 seconds.');
        await schedule();time=clock();await sleep(secs*1000);
      }else{
        const el=locator(s.target);
        await el.waitFor({state:'visible'});
        if(s.action==='click'){
          await el.click({trial:true});
          if(recording){
            const box=await el.boundingBox();
            const x=box.x+box.width/2,y=box.y+box.height/2;
            await sleep((origin+s.at-clock())*1000-280);
            for(let i=1;i<=12;i++){
              const t=i/12,q=t*t*(3-2*t);
              await page.mouse.move(mouseX+(x-mouseX)*q,mouseY+(y-mouseY)*q);
              await sleep(9);
            }
            mouseX=x;mouseY=y;
          }
        }
        await schedule();time=clock();
        if(s.action==='click'){
          const n=presses.length;await el.click();
          if(presses[n]){time=presses[n].time;xy={x:presses[n].x,y:presses[n].y}}
        }else if(s.action==='scroll'){await el.evaluate(e=>e.scrollIntoView({block:'center',behavior:'smooth'}));await sleep(550)}
        else if(s.action==='fill')await el.fill(s.value);
        else if(s.action==='press')await el.press(s.value);
        else if(s.action==='select')await el.selectOption({label:s.value});
        if(xy.x===undefined){const r=await el.boundingBox();if(r)xy={x:(r.x+r.width/2)/width,y:(r.y+r.height/2)/height}}
      }
      if(recording)events.push({at:Math.max(0,time-origin),label:s.action+' '+s.target,...xy});
    }catch(err){throw Error('Step "'+s.line+'": '+err.message.split('\n')[0])}
  }
  for(const s of prepare)await step(s,false);
  const frames=[];
  function add(at,data){
    const file=frames.length+'.jpg';
    fs.writeFileSync(path.join(folder,file),Buffer.from(data,'base64'));frames.push({at,file});
  }
  const first=await page.screenshot({type:'jpeg',quality:94});
  origin=clock();add(0,first.toString('base64'));
  cd.on('Page.screencastFrame',e=>{
    cd.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{});
    if(Number.isFinite(e.metadata.timestamp)&&e.metadata.timestamp>=origin)add(e.metadata.timestamp-origin,e.data);
  });
  await cd.send('Page.startScreencast',{format:'jpeg',quality:94,maxWidth:width,maxHeight:height,everyNthFrame:1});
  for(const s of steps)await step(s,true);
  await sleep(120);
  const last=await page.screenshot({type:'jpeg',quality:94});
  add(clock()-origin,last.toString('base64'));
  const duration=clock()-origin+.12;
  await cd.send('Page.stopScreencast');
  frames.sort((a,b)=>a.at-b.at);
  fs.writeFileSync(path.join(folder,'capture.json'),JSON.stringify({frames,events,duration}));
}finally{
  await Promise.race([browser.close(),sleep(4000)]);
}
// Chromium can leave transport timers active after a navigated page closes.
process.exit(0);
