import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {chromium} from 'playwright-core';

import {checkAuthoring} from './authoring.mjs';

const folder=await mkdtemp(path.join(os.tmpdir(),'studio-cuts-'));
const python='.venv/bin/python';
const ffmpeg=execFileSync(python,['-c','import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())'],{encoding:'utf8'}).trim();
const server=spawn(python,['local/server.py','--port','0'],{stdio:['ignore','pipe','inherit']});
let browser;
try{
  const lines=createInterface({input:server.stdout});
  const [line]=await Promise.race([once(lines,'line'),once(server,'exit').then(()=>{throw Error('Studio stopped before startup.')})]);
  const address=line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(address);
  const scenes=[];
  for(const color of ['red','lime']){
    const file=path.join(folder,color+'.mp4');
    execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','color=c='+color+':s=320x180:r=30:d=0.5','-c:v','libx264','-pix_fmt','yuv420p',file]);
    scenes.push({title:color,start:0,end:.5,hold:0,duration:.5,sourceLength:.5,video:'data:video/mp4;base64,'+(await readFile(file)).toString('base64')});
  }
  const project=path.join(folder,'cuts.termways.json');
  await writeFile(project,JSON.stringify({format:'termways-studio-scenes',version:2,title:'Cuts',scenes}));
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({acceptDownloads:true});
  await page.goto(address);
  await page.locator('#example').waitFor();
  await page.locator('#open').setInputFiles(project);
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Project opened.');
  assert.equal(await page.title(),'SceneTern');
  const download=page.waitForEvent('download');
  await page.click('#save');
  const saved=await download;
  assert.equal(saved.suggestedFilename(),'Cuts.scenetern.json');
  const portable=path.join(folder,saved.suggestedFilename());
  await saved.saveAs(portable);
  const data=JSON.parse(await readFile(portable,'utf8'));
  assert.equal(data.format,'scenetern-scenes');
  assert.deepEqual(data.scenes.map(scene=>scene.video),scenes.map(scene=>scene.video));
  await page.locator('#open').setInputFiles(portable);
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Project opened.');
  await page.click('#export');
  await page.waitForFunction(()=>!document.querySelector('#export').disabled,null,{timeout:120000});
  assert.match(await page.locator('#status').innerText(),/MP4 ready/);
  await page.click('#review summary');
  await page.waitForFunction(()=>document.querySelector('#exportPlayer').videoWidth===1280);
  const ready=page.waitForEvent('download');
  await page.click('#download');
  const output=path.join(folder,'cuts.mp4');
  await (await ready).saveAs(output);
  const rgb=execFileSync(ffmpeg,['-v','error','-i',output,'-an','-vf','scale=1:1,format=rgb24','-f','rawvideo','-']);
  assert.equal(rgb.length,30*3);
  for(let i=0;i<30;i++){
    const [r,g,b]=rgb.subarray(3*i,3*i+3);
    assert.ok((i<15?r>200&&g<35:g>200&&r<35)&&b<35,'Unexpected color on frame '+i);
  }
  console.log('Passed: both cuts contain the expected picture on every frame.');
  await checkAuthoring(browser,address,folder,scenes,ffmpeg);
}finally{
  await browser?.close();
  server.kill();
  await rm(folder,{recursive:true,force:true});
}
