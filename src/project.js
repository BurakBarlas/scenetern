import {validateGraphics} from './graphics.js';
export const freshScene = n => ({
  title:'Scene '+n, start:0, end:7, hold:0, duration:7, sourceLength:0, video:'', audio:'',
  enter:'None',exit:'None',card:null,layers:[],music:'',musicName:'',musicGain:.18,take:{url:'',prepare:'',steps:'',masks:'',pageScale:1},events:[],engine:'kokoro',narrator:'heart',expression:.5,speaker:'af_heart',speed:1,recipe:'', script:'', transition:'Cut', camera:[], manual:[], automatic:[], captions:[]
});
export const blank = () => ({format:'scenetern-scenes',version:2,title:'Untitled project',scenes:[freshScene(1)]});
export const duration = s => s.end-s.start+s.hold;
export function readProject(file) {
  let source=file.trim();
  if(source.startsWith('<')){
    const match=source.match(/<script\b[^>]*\bid=["']projectData["'][^>]*>([\s\S]*?)<\/script>/i);
    if(!match)throw Error('This file has no SceneTern project.');
    source=match[1];
  }
  const p=JSON.parse(source);
  if(!['scenetern-scenes','termways-studio-scenes'].includes(p.format)||![1,2].includes(p.version)||!p.scenes?.length)throw Error('Unsupported SceneTern project.');
  p.scenes=p.scenes.map((old,i)=>{
    const s={...freshScene(i+1),narrator:old.engine==='chatterbox'?'original':'heart',end:old.duration,sourceLength:old.duration,...old};
    for(const [key,type] of [['video','video'],['audio','audio'],['music','audio']]){
      if(s[key]&&!s[key].startsWith('data:'+type+'/'))throw Error('Expected embedded '+type+' media.');
    }
    if(!Number.isFinite(duration(s))||s.start<0||s.end<=s.start||s.hold<0)throw Error('Invalid scene trim.');
    validateGraphics(s);
    if(!Number.isFinite(s.musicGain)||s.musicGain<0||s.musicGain>1)throw Error('Invalid music level.');
    validateCamera(s.camera);
    for(const z of [...s.manual,...s.automatic]){
      if(![z.x,z.y,z.at,z.hold,z.scale].every(Number.isFinite)||z.hold<=0||z.scale<1)throw Error('Invalid zoom.');
    }
    validateCaptions(s.captions);
    return s;
  });
  p.format='scenetern-scenes';p.version=2;return p;
}
export function validateCamera(path){
  if(!Array.isArray(path)||path.some(q=>![q.at,q.x,q.y,q.w].every(Number.isFinite)||q.at<0||q.w<=0))throw Error('Check the camera path coordinates and times.');
  for(const cue of path)for(const key of ['click','emphasis']){
    if(cue[key]&&(!Array.isArray(cue[key])||cue[key].length!==4||!cue[key].every(Number.isFinite)))throw Error('Invalid highlight bounds.');
  }
  return path.sort((a,b)=>a.at-b.at);
}
export function validateCaptions(caps){
  if(!Array.isArray(caps)||caps.some(c=>!Number.isFinite(c.start)||!Number.isFinite(c.end)||c.start<0||c.end<=c.start||typeof c.text!=='string'))throw Error('Enter each caption as start | end | text.');
  const ordered=caps.sort((a,b)=>a.start-b.start);
  if(ordered.some((c,i)=>i&&c.start<ordered[i-1].end))throw Error('Caption times overlap.');
  return ordered;
}
export function stamp(t){
  const ms=Math.round(1000*t),pad=n=>String(n).padStart(2,'0');
  return pad(Math.floor(ms/3600000))+':'+pad(Math.floor(ms/60000)%60)+':'+pad(Math.floor(ms/1000)%60)+','+String(ms%1000).padStart(3,'0');
}
export function subtitles(p){
  let offset=0;const lines=[];
  for(const s of p.scenes){
    const length=duration(s);
    for(const q of s.captions.filter(q=>q.start<length))lines.push((lines.length+1)+'\n'+stamp(offset+q.start)+' --> '+stamp(offset+Math.min(length,q.end))+'\n'+q.text+'\n');
    offset+=length;
  }
  return lines.join('\n');
}
let database;
function db(){
  if(!database)database=new Promise((resolve,reject)=>{
    const r=indexedDB.open('termways-studio-editor',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('projects');
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  });
  return database;
}
export async function persist(project){
  const store=await db();
  return new Promise((ok,no)=>{const tx=store.transaction('projects','readwrite');tx.objectStore('projects').put(project,'current');tx.oncomplete=ok;tx.onerror=()=>no(tx.error);tx.onabort=()=>no(tx.error)});
}
export async function restore(){
  const store=await db();
  return new Promise((ok,no)=>{const r=store.transaction('projects').objectStore('projects').get('current');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
}
