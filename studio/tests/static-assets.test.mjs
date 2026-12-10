import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {createApp} from '../server/app.mjs';
import {createStaticAssets,staticImportGraph} from '../server/static-assets.mjs';

test('Static import graph follows static imports only',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'chicong-graph-'));
 try{
  await writeFile(path.join(dir,'main.js'),"import {a} from './a.mjs';\nimport './side.mjs';\nconst lazy=()=>import('./admin.mjs');\n");
  await writeFile(path.join(dir,'a.mjs'),"import {b} from './b.mjs';\nexport const a=1;\n");
  await writeFile(path.join(dir,'b.mjs'),"export const b=1;\n");
  await writeFile(path.join(dir,'side.mjs'),"");
  await writeFile(path.join(dir,'admin.mjs'),"import {b} from './b.mjs';\n");
  assert.deepEqual((await staticImportGraph(dir,'main.js')).sort(),['a.mjs','b.mjs','main.js','side.mjs']);
  const before=(await createStaticAssets(dir)).version;
  await writeFile(path.join(dir,'b.mjs'),"export const b=2;\n");
  assert.notEqual((await createStaticAssets(dir)).version,before,'content changes the version');
 }finally{await rm(dir,{recursive:true,force:true});}
});

async function fixture(){
 const dir=await mkdtemp(path.join(tmpdir(),'chicong-static-'));
 const instance=await createApp({dataDir:dir,env:{},origin:'http://localhost',seed:false});
 const server=instance.app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 let cookie='';
 const client=async(url,data,method='GET')=>{
  const response=await fetch(base+url,{method,headers:{Origin:'http://localhost',...(data instanceof FormData?{}:{'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{})},body:data?data instanceof FormData?data:JSON.stringify(data):undefined});
  const set=response.headers.get('set-cookie');if(set)cookie=set.split(';')[0];return response;
 };
 await client('/api/admin/setup',{email:'studio@example.com',password:'temporary-test-password'},'POST');
 return {...instance,base,client,close:async()=>{await new Promise(r=>server.close(r));await instance.db.close();await rm(dir,{recursive:true,force:true});}};
}

test('Pages reference versioned immutable assets and preload the module graph',async()=>{
 const f=await fixture();
 try{
  const html=await (await fetch(f.base+'/')).text();
  const version=/\/app\/v\/([0-9a-f]{12})\/bootstrap\.js/.exec(html)?.[1];
  assert.ok(version,'bootstrap is versioned');
  for(const asset of ['style.css','public.css','fonts/fonts.css','favicon.svg'])assert.ok(html.includes(`/app/v/${version}/${asset}`),asset);
  const preloads=[...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(m=>m[1]);
  assert.ok(preloads.includes(`/app/v/${version}/main.js`));
  assert.ok(preloads.includes(`/app/v/${version}/inquiry-validation.mjs`),'nested static imports are preloaded');
  assert.ok(!preloads.some(url=>/feedback-admin|upload-queue|admin-proofing/.test(url)),'admin-only modules stay lazy');
  const current=await fetch(f.base+`/app/v/${version}/main.js`);
  assert.equal(current.status,200);
  assert.equal(current.headers.get('cache-control'),'public, max-age=31536000, immutable');
  const stale=await fetch(f.base+'/app/v/000000000000/main.js');
  assert.equal(stale.status,200,'an old version still loads current files');
  assert.equal(stale.headers.get('cache-control'),'no-cache');
  assert.equal((await fetch(f.base+`/app/v/${version}/../../server/app.mjs`)).status,404);
  const font=await fetch(f.base+'/app/fonts/cormorant-normal-latin.woff2');
  assert.equal(font.headers.get('cache-control'),'public, max-age=2592000');
 }finally{await f.close();}
});

test('Album pages embed the album and related cards so the client skips two API calls',async()=>{
 const f=await fixture();
 try{
  const created=await (await f.client('/api/admin/albums',{title:'Embedded story',category:'wedding',status:'published'},'POST')).json();
  const bytes=await sharp({create:{width:60,height:90,channels:3,background:'#326754'}}).jpeg().toBuffer();
  const fd=new FormData();fd.append('photos',new Blob([bytes],{type:'image/jpeg'}),'a.jpg');
  assert.equal((await f.client('/api/admin/albums/'+created.id+'/photos',fd,'POST')).status,201);
  const html=await (await fetch(f.base+'/album/'+created.slug)).text();
  const data=JSON.parse(html.match(/<script type="application\/json" id="page-data">([\s\S]*?)<\/script>/)[1]);
  assert.equal(data.path,'/album/'+created.slug);
  assert.equal(data.album.id,created.id);
  assert.equal(data.album.photos.length,1);
  assert.equal('client_name' in data.album,false,'public DTO only');
  assert.ok(Array.isArray(data.albums)&&data.albums.some(card=>card.id===created.id));
  const api=await (await fetch(f.base+'/api/albums/'+created.slug)).json();
  assert.deepEqual(data.album,api,'same payload as the API the client used to call');
 }finally{await f.close();}
});
