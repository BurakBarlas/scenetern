import {setupLayers} from './layer-editor.js';
import {sceneThumb,updateTracks,projectTracks,timecode} from './timeline.js';
import {setupVoicePreview} from './voice-preview.js';
import {post,renderMP4} from './local.js';
import {blank,freshScene,duration,readProject,validateCamera,validateCaptions,persist,restore,subtitles,stamp} from './project.js';
import {draw,viewport,motion} from './camera.js';

const $=id=>document.getElementById(id),v=$('video'),a=$('audio'),canvas=$('canvas'),ctx=canvas.getContext('2d');
let project=blank(),index=0,pos=0,mode='',recorder,guideWindow,picking=false,prior,cancelled=false;
let audioContext,voiceBus,downloadUrl,saveQueue=Promise.resolve();
let local=false, chatterboxReady=false;
const safe=fn=>async e=>{try{await fn(e)}catch(error){say(error.message||String(error))}};
const audition=setupVoicePreview({post,isLocked:()=>!!mode});
function openTool(name){
  layers.cancel();picking=false;canvas.style.cursor='';
  if(name==='Layers'&&$('layerList').value==='-1')layers.refresh();
  if(name!=='Narration')audition.clear();
  if(document.body.classList.contains('hide-inspector')){
    document.body.classList.remove('hide-inspector');
    $('showInspector').setAttribute('aria-pressed','true');
  }
  for(const button of document.querySelectorAll('[data-tool]')){
    const active=button.dataset.tool===name;
    button.setAttribute('aria-pressed',String(active));
    $('tool-'+button.dataset.tool).hidden=!active;
  }
}
for(const button of document.querySelectorAll('[data-tool]'))button.onclick=()=>openTool(button.dataset.tool);
$('openBtn').onclick=()=>$('open').click();
$('replaceClip').onclick=()=>$('videoFile').click();
$('emptyImport').onclick=()=>$('videoFile').click();
$('emptyRecord').onclick=()=>{openTool('Record');$('record').click()};
for(const [button,panel] of [['showBrowser','browser'],['showInspector','inspector']]){
  $(button).onclick=()=>{
    const visible=$(button).getAttribute('aria-pressed')==='true';
    if(panel==='inspector'&&visible)audition.clear();
    $(button).setAttribute('aria-pressed',String(!visible));
    document.body.classList.toggle('hide-'+panel,visible);
  };
}
function timelineView(detail){
  $('detail').hidden=!detail;
  $('story').hidden=detail;
  $('projectView').setAttribute('aria-pressed',String(!detail));
  $('sceneView').setAttribute('aria-pressed',String(detail));
  updateTime();
}
$('projectView').onclick=()=>timelineView(false);
$('sceneView').onclick=()=>timelineView(true);
$('sceneFilter').oninput=()=>renderList();

function voiceControls(){
  const chatter=$('engine').value==='chatterbox';
  $('chatterSpeaker').hidden=!chatter;
  $('kokoroControls').hidden=chatter;
  $('expressControl').hidden=!chatter;
  $('engineHint').hidden=!chatter||chatterboxReady;
}
function tracks(){
  updateTracks(scene(),setMedia,seek);
  projectTracks(project.scenes,index,setMedia,seek,(i,t)=>jumpTo(i,t).catch(e=>say(e.message)),(i,j)=>moveTo(i,j).catch(e=>say(e.message)));
  updateTime();
}
function updateTime(){
  const globalTime=project.scenes.slice(0,index).reduce((n,s)=>n+duration(s),pos);
  $('storyHead').style.left='min(calc(100% - 2px), '+(100*globalTime/sum())+'%)';
  $('clock').textContent=timecode(globalTime);
  $('clock').title='Project time · minutes:seconds:frames';
  $('timelineMeta').textContent=$('detail').hidden
    ? project.scenes.length+' scene'+(project.scenes.length===1?'':'s')+' · '+timecode(sum())
    : scene().title+' · '+timecode(duration(scene()));
}
async function positionAt(t){
  pos=Math.max(0,Math.min(duration(scene()),t));
  if(scene().video)await seek(v,Math.max(scene().start,Math.min(scene().end-.002,scene().start+pos)));
  if(scene().audio)await seek(a,Math.min(pos,a.duration||pos));
  paint();
}
async function jumpTo(i,t){
  await withLock('loading',async()=>{commit();if(index!==i)await select(i);await positionAt(t)});
}
async function moveTo(from,to){
  await withLock('loading',async()=>{
    commit();const [moved]=project.scenes.splice(from,1);
    project.scenes.splice(to,0,moved);await select(to);autosave();
  });
}
function projectPosition(t){
  for(let i=0;i<project.scenes.length;i++){
    const length=duration(project.scenes[i]);
    if(t<length||i===project.scenes.length-1)return [i,t];
    t-=length;
  }
}
$('storyLanes').onclick=safe(e=>{
  const r=$('storyLanes').getBoundingClientRect();
  return jumpTo(...projectPosition(sum()*(e.clientX-r.left)/r.width));
});


const takeFields=['url','prepare','steps','masks','pageScale'];
const scene=()=>project.scenes[index],sum=()=>project.scenes.reduce((n,s)=>n+duration(s),0);
const say=t=>$('status').textContent=t;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const fileData=blob=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(r.error);r.readAsDataURL(blob)});
const on=(id,fn)=>$(id).addEventListener('click',safe(fn));
const layers=setupLayers({scene,time:()=>pos,locked:()=>!!mode,notify:say,open:()=>openTool('Layers'),changed:()=>{paint();tracks();autosave()}});
const music=$('music');
function autosave(){
  const snapshot=structuredClone(project);
  saveQueue=saveQueue.catch(()=>{}).then(()=>persist(snapshot)).catch(()=>say('Local storage is unavailable. Use Save project to keep this edit.'));
}
function lock(value){
  mode=value;
  if(value){audition.clear();layers.cancel()}
  for(const el of document.querySelectorAll('button,input,textarea,select'))el.disabled=!!mode;
  audition.updateButton();
  if(mode==='screen')$('record').disabled=false;
  if(mode==='voice')$('voice').disabled=false;
  if(mode==='preview'){$('play').disabled=false;$('transport').disabled=false}
  $('transport').classList.toggle('playing',mode==='preview');
  $('transport').setAttribute('aria-label',mode==='preview'?'Pause playback (Space)':'Play from playhead (Space)');
  $('play').textContent=mode==='preview'?'Stop preview':'Play project';
  $('record').textContent=mode==='screen'?'Stop scene recording':'Record scene';
  $('voice').textContent=mode==='voice'?'Stop voice recording':'Record voice';
}
function renderList(){
  $('count').textContent=project.scenes.length;
  const filter=$('sceneFilter').value.trim().toLowerCase();
  $('scenes').replaceChildren(...project.scenes.map((s,i)=>{
    const b=document.createElement('button');const number=document.createElement('small'),thumb=document.createElement('span'),info=document.createElement('span');
    const title=document.createElement('span'),time=document.createElement('small');
    number.textContent=i+1;thumb.className='thumb';title.className='scene-name';title.textContent=s.title;
    time.textContent=duration(s).toFixed(1)+' s';info.append(title,time);b.append(number,thumb,info);
    sceneThumb(s,thumb,setMedia,seek);b.setAttribute('aria-current',String(i===index));b.disabled=!!mode;
    b.hidden=!s.title.toLowerCase().includes(filter);
    b.title=s.title;b.onclick=safe(()=>jumpTo(i,0));return b;
  }));
  $('noResults').hidden=!!$('scenes').querySelector('button:not([hidden])');
  $('up').disabled=!!mode||index===0;
  $('down').disabled=!!mode||index===project.scenes.length-1;
}
function zoomFields(i=-1){
  const points=scene().manual;
  $('zooms').replaceChildren(new Option('New manual zoom','-1'),...points.map((p,k)=>new Option((k+1)+' · '+p.at.toFixed(1)+'s · '+p.scale+'×',k)));
  $('zooms').value=String(i);const z=points[i];$('entry').value=z?.at??pos.toFixed(2);$('stay').value=z?.hold??2.5;$('scale').value=z?.scale??1.5;
  setTarget(z?.x??.5,z?.y??.5);
  $('autoCount').textContent=scene().automatic.length+' detected · '+points.length+' manual';
}
function fields(){
  const s=scene();
  for(const id of takeFields)$(id).value=s.take?.[id]??(id==='pageScale'?1:'');
  $('empty').hidden=!!s.video||!!s.card;
  $('cardFields').hidden=!s.card;
  $('clipSettings').textContent=s.card?'Title card':'Clip settings';
  $('cardBody').value=s.card?.body||'';$('cardColor').value=s.card?.background||'#173337';$('cardMotion').value=s.card?.motion||'None';
  $('musicGain').value=Math.round(s.musicGain*100);$('musicLevel').textContent=$('musicGain').value+'%';
  $('musicName').textContent=s.music?s.musicName:'No music in this scene';$('musicClear').hidden=!s.music;
  layers.refresh();
  $('replaceClip').textContent=s.video?'Replace clip':'Import video';
  $('empty').querySelector('h2').textContent=project.scenes.length===1?'Add your first clip':'Add footage to this scene';
  $('engine').value=s.engine||'kokoro';$('expression').value=s.expression??.5;voiceControls();
  $('narrator').value=s.narrator;
  $('speaker').value=s.speaker||'af_heart';$('speed').value=s.speed||1;
  $('events').replaceChildren(...(s.events||[]).map((e,i)=>new Option(e.at.toFixed(2)+'s · '+e.label,i)));
  const height=project.outputHeight===1080?1080:720;
  $('resolution').value=String(height);
  if(canvas.height!==height){canvas.width=height*16/9;canvas.height=height}
  $('projectName').value=project.title;
  for(const k of ['title','recipe','script','transition','enter','exit'])$(k).value=s[k];
  for(const k of ['start','end','hold'])$(k).value=Number(s[k].toFixed(3));
  $('camera').value=JSON.stringify(s.camera,null,1);
  $('captions').value=s.captions.map(q=>q.start+' | '+q.end+' | '+q.text).join('\n');
  $('heading').textContent=s.title;$('clip').textContent=s.video?'Source clip · '+s.sourceLength.toFixed(2)+'s':s.card?'Editable title card':'No source clip';
  $('seek').max=duration(s);renderList();zoomFields();updateGuide();tracks();
}
$('resolution').onchange=()=>{
  commit();project.outputHeight=Number($('resolution').value);
  fields();paint();autosave();
};
function commit(){
  const s=scene();
  // Keep the exact frame boundary when the displayed, rounded time hasn't been edited.
  const timeValue=key=>$(key).valueAsNumber===Number(s[key].toFixed(3)) ? s[key] : $(key).valueAsNumber;
  const start=timeValue('start'),end=timeValue('end'),hold=timeValue('hold');
  if(![start,end,hold].every(Number.isFinite)||start<0||end<=start||hold<0||(s.sourceLength&&end>s.sourceLength+.05))throw Error('Choose source in and out points inside this clip.');
  const camera=validateCamera(JSON.parse($('camera').value||'[]'));
  const captions=validateCaptions($('captions').value.split('\n').filter(l=>l.trim()).map(l=>{
    const [st,en,...tail]=l.split('|');return {start:Number(st),end:Number(en),text:tail.join('|').trim()};
  }));
  Object.assign(s,{title:$('title').value||'Scene',start,end,hold,duration:end-start+hold,script:$('script').value,recipe:$('recipe').value,transition:$('transition').value,enter:$('enter').value,exit:$('exit').value,camera,captions});
  if(s.card)Object.assign(s.card,{body:$('cardBody').value,background:$('cardColor').value,motion:$('cardMotion').value});
  s.musicGain=Number($('musicGain').value)/100;music.volume=s.musicGain;$('musicLevel').textContent=$('musicGain').value+'%';
  s.take=Object.fromEntries(takeFields.map(id=>[id,id==='pageScale'?Number($(id).value):$(id).value]));
  s.engine=$('engine').value;s.expression=Number($('expression').value);voiceControls();
  s.narrator=$('narrator').value;s.speaker=$('speaker').value;s.speed=Number($('speed').value);
  project.title=$('projectName').value||'Untitled project';pos=Math.min(pos,duration(s));
  $('heading').textContent=s.title;$('seek').max=duration(s);updateGuide();
}
function when(el,event,act){
  return new Promise((ok,no)=>{
    const finish=e=>{clearTimeout(timer);el.removeEventListener(event,done);el.removeEventListener('error',fail);e?no(e):ok()};
    const done=()=>finish(),fail=()=>finish(Error('Could not read this media.'));
    const timer=setTimeout(()=>finish(Error('Media timed out while waiting for '+event)),15000);
    el.addEventListener(event,done,{once:true});el.addEventListener('error',fail,{once:true});act();
  });
}
async function seek(el,t,tolerance=.003){
  if(Math.abs(el.currentTime-t)<tolerance&&!el.seeking)return;
  await when(el,'seeked',()=>{el.currentTime=t});
}
async function setMedia(el,src){
  el.pause();
  if(!src){el.removeAttribute('src');el.load();return}
  if(el.getAttribute('src')!==src||el.readyState<2)await when(el,'loadeddata',()=>{el.src=src;el.load()});
}
async function select(i){
  audition.clear();
  index=i;pos=0;picking=false;canvas.style.cursor='';
  const s=scene();fields();await Promise.all([setMedia(v,s.video),setMedia(a,s.audio),setMedia(music,s.music)]);music.volume=s.musicGain;
  if(s.video)await seek(v,Math.min(s.start+.001,(s.start+s.end)/2),.00001);if(s.audio)await seek(a,0);
  paint();
}
function paint(){
  $('playhead').style.left='min(calc(100% - 2px), '+100*pos/duration(scene())+'%)';
  draw(ctx,v,scene(),pos,prior);updateTime();$('seek').value=pos;
}
async function withLock(key,fn){
  if(mode)return;lock(key);
  try{return await fn()}finally{lock('');renderList()}
}
async function loadClip(blob,measured){
  const data=await fileData(blob),probe=document.createElement('video');probe.muted=true;
  await setMedia(probe,data);
  let length=probe.duration;
  if(!Number.isFinite(length)&&!measured){
    await when(probe,'seeked',()=>{probe.currentTime=1e9});length=probe.duration;
  }
  if(!Number.isFinite(length))length=measured;
  if(!(length>.03))throw Error('Cannot determine the clip length.');
  probe.removeAttribute('src');probe.load();return {data,length};
}
async function assignVideo(blob,measured){
  const s=scene(),{data,length}=await loadClip(blob,measured);
  s.card=null;
  const previous=s.sourceLength,wasFull=!s.video||Math.abs(previous-s.end)<.05;
  s.video=data;s.sourceLength=length;s.start=Math.min(s.start,Math.max(0,length-.05));
  s.end=wasFull?length:Math.min(length,s.end);s.duration=duration(s);s.automatic=[];s.events=[];
  await select(index);autosave();say('Clip replaced in this scene.');
}
async function assignVoice(blob){
  const data=await fileData(blob);await setMedia(a,data);scene().audio=data;tracks();autosave();say('Voice saved for this scene.');
}
for(const id of [...takeFields,'cardBody','cardColor','cardMotion','musicGain','engine','narrator','expression','speaker','speed','projectName','title','start','end','hold','recipe','script','captions','camera','transition','enter','exit']){
  $(id).onchange=safe(async()=>{commit();if(id==='start'||id==='end'){pos=0;if(scene().video)await seek(v,scene().start)}renderList();tracks();paint();autosave()});
}
function download(blob,name){
  const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
const name=()=>project.title.replace(/[^\p{L}\p{N}._ -]/gu,'').trim()||'SceneTern';
on('save',()=>{commit();autosave();download(new Blob([JSON.stringify(project)],{type:'application/json'}),name()+'.scenetern.json');say('Saved project with its clips, voice tracks and settings.')});
on('srt',()=>{commit();download(new Blob([subtitles(project)],{type:'text/plain;charset=utf-8'}),name()+'.srt')});
on('narrationFile',()=>{
  commit();let t=0;const text=project.scenes.map(s=>{const start=t;t+=duration(s);return stamp(start)+' → '+stamp(t)+'   '+s.title+'\n'+s.script}).join('\n\n');
  download(new Blob([text+'\n'],{type:'text/plain;charset=utf-8'}),name()+' - narration.txt');
});
$('open').onchange=safe(async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;await withLock('loading',async()=>{
  const next=readProject(await f.text()),old=project,oldIndex=index;
  try{project=next;await select(0);autosave();say('Project opened.')}catch(err){project=old;await select(oldIndex);throw err}
})});
on('new',async()=>{const title=prompt('New project name');if(!title)return;commit();project=blank();project.title=title;await select(0);autosave()});
function pristineScene(s){
  const base=freshScene(1);
  return Object.keys(base).every(k=>JSON.stringify(s[k])===JSON.stringify(base[k]));
}
async function appendScenes(items){
  const previous = project.scenes, previousIndex = index, filter = $('sceneFilter').value;
  const replaceBlank = previous.length === 1 && pristineScene(scene());
  const first = replaceBlank ? 0 : previous.length;
  project.scenes = replaceBlank ? items : [...previous, ...items];
  $('sceneFilter').value = '';
  try {
    await select(first);
  } catch (error) {
    project.scenes = previous;
    $('sceneFilter').value = filter;
    await select(previousIndex);
    throw error;
  }
  autosave();
}
on('appendBtn',()=>$('appendFiles').click());
$('appendFiles').onchange=safe(async e=>{
  const files=Array.from(e.target.files);e.target.value='';if(!files.length)return;
  await withLock('loading',async()=>{
    commit();const items=[];
    for(const f of files){
      if(/\.(json|html)$/i.test(f.name)){items.push(...readProject(await f.text()).scenes);continue}
      const {data,length}=await loadClip(f);
      items.push({...freshScene(1),title:f.name.replace(/\.[^.]+$/,''),video:data,sourceLength:length,end:length,duration:length});
    }
    await appendScenes(items);say('Imported '+items.length+' scene'+(items.length===1?'':'s')+'.');
  });
});
on('addCard',()=>withLock('loading',async()=>{
  commit();const card={...freshScene(1),title:'Title card',end:4,duration:4,card:{body:'',background:'#173337',motion:'None'}};
  await appendScenes([card]);openTool('Record');$('title').focus();$('title').select();
}));
on('removeScene',()=>withLock('loading',async()=>{
  if(!confirm('Remove “'+scene().title+'” from this project?'))return;
  project.scenes.splice(index,1);if(!project.scenes.length)project.scenes.push(freshScene(1));
  await select(Math.min(index,project.scenes.length-1));autosave();
}));
on('musicChoose',()=>$('musicFile').click());
$('musicFile').onchange=safe(async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;
  await withLock('loading',async()=>{
    const data=await fileData(f),probe=new Audio();await setMedia(probe,data);
    if(!Number.isFinite(probe.duration)||probe.duration<=0)throw Error('Choose a music file with a readable duration.');
    await setMedia(music,data);scene().music=data;scene().musicName=f.name;fields();autosave();
  });
});
on('musicClear',async()=>{scene().music='';scene().musicName='';await setMedia(music,'');fields();autosave()});
on('describeClick',async()=>{const e=eventCue();await positionAt(Math.min(duration(scene()),e.at+.28));layers.describe(e)});
on('add',()=>withLock('loading',async()=>{commit();project.scenes.push(freshScene(project.scenes.length+1));await select(project.scenes.length-1);autosave()}));
for(const [id,dir] of [['up',-1],['down',1]])on(id,async()=>{commit();const next=index+dir;if(next<0||next>=project.scenes.length)return;[project.scenes[index],project.scenes[next]]=[project.scenes[next],scene()];index=next;fields();paint();autosave()});
for(const [id,apply] of [['videoFile',assignVideo],['audioFile',assignVoice]])$(id).onchange=safe(async e=>{
  const f=e.target.files[0];e.target.value='';if(f)await withLock('loading',async()=>{commit();await apply(f)});
});
on('clearVoice',async()=>{scene().audio='';await setMedia(a,'');tracks();autosave();say('Voice cleared for this scene.')});
function updateGuide(){if(guideWindow&&!guideWindow.closed){guideWindow.document.querySelector('h1').textContent=scene().title;guideWindow.document.querySelector('pre').textContent=$('recipe').value||'No steps entered.'}}
on('guide',()=>{commit();guideWindow=window.open('','scenetern-cue-sheet','popup,width=430,height=540');if(!guideWindow)throw Error('Allow the cue sheet window to open.');
  guideWindow.document.body.replaceChildren();guideWindow.document.title='SceneTern cue sheet';
  for(const tag of ['h1','pre'])guideWindow.document.body.append(guideWindow.document.createElement(tag));
  guideWindow.document.body.style.cssText='background:#172e24;color:#eff6e9;padding:22px;font:16px system-ui';guideWindow.document.querySelector('pre').style.cssText='white-space:pre-wrap;font:18px/1.65 system-ui';updateGuide();
});
async function record(kind){
  if(mode===kind&&recorder?.state==='recording'){recorder.stop();return}
  if(mode)return;commit();lock('permission');
  let stream;
  try{
    const guided=kind==='screen'&&!!scene().recipe.trim();
    stream=kind==='voice'?await navigator.mediaDevices.getUserMedia({audio:true}):await navigator.mediaDevices.getDisplayMedia({
      video:{displaySurface:'browser',cursor:'never'},audio:false,selfBrowserSurface:'exclude',surfaceSwitching:'exclude',...(guided?{monitorTypeSurfaces:'exclude'}:{})
    });
    if(guided&&stream.getVideoTracks()[0].getSettings().displaySurface!=='browser')throw Error('For guided recording, share the product tab so the cue sheet stays outside the footage.');
    const chunks=[],started=performance.now();recorder=new MediaRecorder(stream);
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    recorder.onstop=safe(async()=>{
      const blob=new Blob(chunks,{type:recorder.mimeType}),length=(performance.now()-started)/1000;
      stream.getTracks().forEach(t=>t.stop());lock('loading');
      try{if(kind==='voice')await assignVoice(blob);else await assignVideo(blob,length)}finally{recorder=null;lock('');renderList()}
    });
    stream.getTracks()[0].onended=()=>{if(recorder?.state==='recording')recorder.stop()};
    recorder.start();lock(kind);say(kind==='voice'?'Recording the voice for this scene.':'Recording the selected surface. Scene steps stay in SceneTern.');
  }catch(err){stream?.getTracks().forEach(t=>t.stop());lock('');throw err}
}
on('record',()=>record('screen'));on('voice',()=>record('voice'));
$('seek').onchange=safe(()=>jumpTo(index,Number($('seek').value)));
on('previous',()=>jumpTo(Math.max(0,index-1),0));
on('next',()=>jumpTo(Math.min(project.scenes.length-1,index+1),0));
on('fullViewer',()=>document.fullscreenElement?document.exitFullscreen():document.querySelector('.stage').requestFullscreen());
$('lanes').onclick=e=>{
  if(mode)return;
  const bounds=$('lanes').getBoundingClientRect();
  $('seek').value=duration(scene())*(e.clientX-bounds.left)/bounds.width;
  $('seek').dispatchEvent(new Event('change'));
};
$('zooms').onchange=()=>zoomFields(+$('zooms').value);
function setTarget(x,y){
  $('focusX').value=(100*x).toFixed(1);
  $('focusY').value=(100*y).toFixed(1);
}
on('target',()=>{if(!scene().video)throw Error('Load a clip first.');picking=true;canvas.style.cursor='crosshair';say('Click the target in the preview, then apply the zoom.')});
canvas.onclick=e=>{if(!picking||mode)return;const r=canvas.getBoundingClientRect(),b=viewport(scene(),pos,v.videoWidth,v.videoHeight);
  setTarget((b.x+b.w*(e.clientX-r.left)/r.width)/v.videoWidth,(b.y+b.h*(e.clientY-r.top)/r.height)/v.videoHeight);picking=false;canvas.style.cursor='';say('Target selected. Set entry and hold, then apply.')};
on('applyZoom',()=>{
  const s=scene(),i=+$('zooms').value,old=s.manual[i],at=Number($('entry').value),hold=Number($('stay').value),scale=Number($('scale').value);
  if(![at,hold,scale].every(Number.isFinite)||at<0||at>=duration(s)||hold<=0||scale<1||scale>4)throw Error('Use a time inside the scene, a positive hold and 1–4× zoom.');
  const x=$('focusX').valueAsNumber/100,y=$('focusY').valueAsNumber/100;
  if(![x,y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))throw Error('Set each target coordinate between 0 and 100%.');
  const z={x,y,at,hold,scale};
  if(old)s.manual[i]=z;else s.manual.push(z);tracks();zoomFields(old?i:s.manual.length-1);autosave();paint();say('Manual zoom saved.');
});
on('removeZoom',()=>{const i=+$('zooms').value;if(i>=0){scene().manual.splice(i,1);tracks();zoomFields();autosave();paint()}});
on('analyze',()=>withLock('analysis',async()=>{
  commit();const s=scene();if(!s.video)throw Error('Load a clip first.');
  const probe=document.createElement('video');probe.muted=true;await setMedia(probe,s.video);
  const small=document.createElement('canvas');small.width=96;small.height=54;const dc=small.getContext('2d',{willReadFrequently:true});
  let prev,last=-4;const points=[];say('Analyzing the selected source range…');
  for(let t=s.start;t<s.end-.01;t+=.36){
    await seek(probe,t);dc.drawImage(probe,0,0,96,54);const rgba=dc.getImageData(0,0,96,54).data;
    const gray=Uint8Array.from({length:96*54},(_,i)=>(rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])/4);
    if(prev&&t-last>3){const target=motion(prev,gray,96,54);if(target){points.push({...target,at:t-s.start,scale:1.35,hold:1.8});last=t}}
    prev=gray;
  }
  s.automatic=points;tracks();zoomFields();autosave();say(points.length+' localized focus changes detected.');
}));
async function playback(first,last,begin,offset=0){
  cancelled=false;prior=null;
  try{
    for(let i=first;i<=last&&!cancelled;i++){
      await select(i);const s=scene();if(!s.video&&!s.card)throw Error('Missing footage in '+s.title);
      const from=i===first?offset:0;
      if(from)await positionAt(from);
      if(s.video&&from<s.end-s.start)await v.play();
      if(!v.paused&&v.requestVideoFrameCallback)await Promise.race([new Promise(r=>v.requestVideoFrameCallback(r)),sleep(350)]);
      pos=from;paint();if(i===first&&begin)begin();
      const playing=[];
      if(s.audio&&from<a.duration)playing.push(a.play());
      if(s.music){music.currentTime=from%music.duration;playing.push(music.play())}
      await Promise.all(playing);
      const start=performance.now();
      await new Promise(resolve=>{
        function tick(){
          pos=Math.min(duration(s),from+(performance.now()-start)/1000);
          if(pos>=s.end-s.start&&!v.paused){v.pause();v.currentTime=Math.min(s.end,Number.isFinite(v.duration)?v.duration:s.end)-.001}
          paint();if(cancelled||pos>=duration(s)){resolve();return}requestAnimationFrame(tick);
        }tick();
      });
      v.pause();a.pause();music.pause();
      prior=document.createElement('canvas');prior.width=canvas.width;prior.height=canvas.height;prior.getContext('2d').drawImage(canvas,0,0);
    }
  }finally{v.pause();a.pause();music.pause();prior=null}
}
async function preview(only){
  if(mode==='preview'){cancelled=true;return}
  await withLock('preview',async()=>{commit();await playback(only?index:0,only?index:project.scenes.length-1);say('Preview finished.')});
}
on('play',()=>preview(false));on('playScene',()=>preview(true));
async function playFromHere(){
  if(mode==='preview'){cancelled=true;return}
  await withLock('preview',async()=>{
    commit();
    const ended=index===project.scenes.length-1&&pos>=duration(scene())-.001;
    await playback(ended?0:index,project.scenes.length-1,null,ended?0:pos);
  });
}
on('transport',playFromHere);
document.addEventListener('keydown',safe(async e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.closest('input,textarea,select,button,summary,a,[contenteditable]'))return;
  if(e.code==='Space'&&(!mode||mode==='preview')){e.preventDefault();await playFromHere()}
  if(!mode&&['ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault();
    const current=project.scenes.slice(0,index).reduce((n,s)=>n+duration(s),pos);
    await jumpTo(...projectPosition(Math.max(0,Math.min(sum(),current+(e.key==='ArrowRight'?1:-1)/30))));
  }
}));
function reviewExport(url){
  const player=$('exportPlayer');player.pause();player.src=url;$('review').hidden=false;
}
$('review').ontoggle=()=>{if(!$('review').open)$('exportPlayer').pause()};
on('export',()=>withLock('export',async()=>{
  commit();if(project.scenes.some(s=>!s.video&&!s.card))throw Error('Every scene needs a clip.');
  if(local){
    const result=await renderMP4(project,{setMedia,seek,progress:say});
    if(downloadUrl)URL.revokeObjectURL(downloadUrl);
    downloadUrl=URL.createObjectURL(result);reviewExport(downloadUrl);
    const link=$('download');link.href=downloadUrl;link.download=name()+'.mp4';link.hidden=false;link.textContent='Download MP4';
    say('MP4 ready · '+canvas.width+' × '+canvas.height+' · 30 fps.');return;
  }
  const stream=canvas.captureStream(30);let out;
  try{
    const voiced=project.scenes.some(s=>s.audio||s.music);
    if(voiced){
      if(!audioContext){audioContext=new AudioContext();voiceBus=audioContext.createMediaStreamDestination();for(const player of [a,music]){const node=audioContext.createMediaElementSource(player);node.connect(voiceBus);node.connect(audioContext.destination)}}
      await audioContext.resume();stream.addTrack(voiceBus.stream.getAudioTracks()[0].clone());
    }
    const candidates=voiced?['video/mp4;codecs=avc1.42001E,mp4a.40.2','video/mp4','video/webm;codecs=vp9,opus','video/webm']:['video/mp4;codecs=avc1.42001E','video/mp4','video/webm;codecs=vp9','video/webm'];
    for(const mimeType of candidates){if(!MediaRecorder.isTypeSupported(mimeType))continue;try{out=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:canvas.height===1080?10000000:6000000});break}catch{}}
    if(!out)throw Error('No supported video encoder.');
    const chunks=[];out.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    const stopped=new Promise((ok,no)=>{out.onstop=ok;out.onerror=e=>no(e.error||Error('Encoder failed'))});
    say('Exporting in real time. Keep this tab visible.');
    await playback(0,project.scenes.length-1,()=>out.start());out.stop();await stopped;
    if(downloadUrl)URL.revokeObjectURL(downloadUrl);
    downloadUrl=URL.createObjectURL(new Blob(chunks,{type:out.mimeType}));reviewExport(downloadUrl);
    const link=$('download');link.href=downloadUrl;link.download=name()+(out.mimeType.includes('mp4')?'.mp4':'.webm');link.hidden=false;link.textContent='Download '+(out.mimeType.includes('mp4')?'MP4':'WebM');say('Export complete.');
  }finally{if(out?.state==='recording')out.stop();stream.getTracks().forEach(t=>t.stop())}
}));
function openExample(route){return withLock('loading',async()=>{
  commit();const old=project,oldIndex=index;
  const data=await fetch(route);
  if(!data.ok)throw Error('Could not open the tour template.');
  const next=readProject(await data.text());
  if(project.scenes.some(s=>s.video||s.script||s.take?.url)&&!confirm('Open the tour template? Save a project file first to keep your current edit.'))return;
  try{project=next;await select(0);autosave();say('Opened an editable copy of the tour.')}catch(e){project=old;await select(oldIndex);throw e}
})}
on('example',()=>openExample('/example.scenetern.json'));
on('localTour',()=>openExample('/local-tour.scenetern.json'));
on('take',()=>withLock('capture',async()=>{
  commit();const s=scene();say('Recording steps in a separate Chrome session…');
  const captured=await (await post('capture',{height:project.outputHeight===1080?1080:720,take:s.take})).json();
  const blob=await (await fetch(captured.video)).blob();
  await assignVideo(blob,captured.duration);
  s.events=captured.events;fields();autosave();say('Recorded this scene and saved its action times.');
}));
function eventCue(){
  const e=scene().events?.[$('events').value];
  if(!e)throw Error('Record steps and select an action first.');
  const at=e.at-scene().start;
  if(at<0||at>=scene().end-scene().start)throw Error('The selected action is outside the scene trim.');
  return {...e,at};
}
on('cueZoom',()=>{
  commit();const e=eventCue();
  if(!Number.isFinite(e.x)||!Number.isFinite(e.y))throw Error('Choose an action with a target.');
  openTool('Focus');zoomFields();setTarget(e.x,e.y);$('entry').value=e.at.toFixed(2);
  say('Target and entry set from the action. Set hold and magnification, then apply.');
});
on('cueVoice',()=>{
  const e=eventCue(),field=$('script');field.value+=(field.value.trim()?'\n':'')+e.at.toFixed(2)+'s  ';
  openTool('Narration');field.focus();commit();autosave();
});
on('generate',()=>withLock('synthesis',async()=>{
  commit();const s=scene();say('Generating English narration locally…');
  const res=await post('voice',{engine:s.engine,narrator:s.narrator,expression:s.expression,script:s.script,voice:s.speaker,speed:s.speed});
  await assignVoice(await res.blob());
  s.hold=Math.max(s.hold,a.duration-(s.end-s.start));s.duration=duration(s);
  fields();autosave();say('Voice generated for this scene.');
}));
try{const status=await (await fetch('/api/status')).json();local=status.studio===3;chatterboxReady=!!status.chatterbox;$('localTour').hidden=!(local&&status.localTour)}catch{}
for(const id of ['automation','ai','example'])$(id).hidden=!local;
if(local)$('export').textContent='Export MP4';
try{const stored=await restore();if(stored)project=readProject(JSON.stringify(stored))}catch{say('Local storage unavailable. Use project files to save edits.')}
await select(0);
