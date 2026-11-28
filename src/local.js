import {mixedAudio} from './music.js';
import {duration} from './project.js';
import {draw} from './camera.js';

export async function post(route, payload){
  const binary=payload instanceof Blob;
  const res=await fetch('/api/'+route,{method:'POST',headers:{'X-Studio':'1','Content-Type':binary?'application/octet-stream':'application/json'},body:binary?payload:JSON.stringify(payload)});
  if(!res.ok)throw Error((await res.text()).slice(-1600)||'SceneTern could not complete this operation.');
  return res;
}

export async function renderMP4(project,{setMedia,seek,progress}){
  const {id}=await (await post('render',{})).json();
  const path='render/'+id+'/';
  const canvas=document.createElement('canvas');
  canvas.height=project.outputHeight===1080?1080:720;canvas.width=canvas.height*16/9;
  const ctx=canvas.getContext('2d',{alpha:false});
  const player=document.createElement('video');player.muted=true;player.playsInline=true;
  let batch=[],seq=0,endTime=0,previousFrames=0,prior;
  const tracks=[];
  async function flush(){
    if(!batch.length)return;
    await post(path+seq,new Blob(batch));seq++;batch=[];
  }
  try{
    for(const [i,s] of project.scenes.entries()){
      endTime+=duration(s);
      const frames=Math.max(1,Math.round(endTime*30)-previousFrames);
      previousFrames+=frames;
      tracks.push({frames,audio:await mixedAudio(s,frames),title:s.title});
      await setMedia(player,s.video);
      for(let j=0;j<frames;j++){
        const t=j/30;
        if(s.video&&!s.card)await seek(player,Math.max(s.start,Math.min(s.end-.001,s.start+t+.001)),.00001);
        draw(ctx,player,s,t,prior);
        const img=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg',.96));
        if(!img)throw Error('Could not render frame '+j);
        batch.push(img);
        if(batch.length>=24){await flush();progress('Rendering scene '+(i+1)+' of '+project.scenes.length+' · '+Math.round((j+1)/frames*100)+'%')}
      }
      if(project.scenes[i+1]?.transition==='Dissolve'){
        prior=document.createElement('canvas');prior.width=canvas.width;prior.height=canvas.height;
        prior.getContext('2d').drawImage(canvas,0,0);
      }else prior=null;
    }
    await flush();progress('Encoding and checking the MP4…');
    return await (await post(path+'finish',tracks)).blob();
  }catch(e){await post(path+'discard',{}).catch(()=>{});throw e}
  finally{player.removeAttribute('src');player.load()}
}
