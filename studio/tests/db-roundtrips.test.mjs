import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createApp} from '../server/app.mjs';
import {openDatabase,webPoolSize} from '../server/db.mjs';
import {findAlbum} from '../server/album-slugs.mjs';

async function fixture(options={}){
 const dir=await mkdtemp(path.join(tmpdir(),'chicong-roundtrips-'));
 const instance=await createApp({dataDir:dir,env:{},origin:'http://localhost',seed:false,...options});
 const server=instance.app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 let cookie='';
 const client=async(url,data,method='GET')=>{
  const response=await fetch(base+url,{method,headers:{Origin:'http://localhost','Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:data?JSON.stringify(data):undefined});
  const set=response.headers.get('set-cookie');if(set)cookie=set.split(';')[0];
  return response;
 };
 await client('/api/admin/setup',{email:'studio@example.com',password:'temporary-test-password'},'POST');
 let queries=0;const all=instance.db.all;
 instance.db.all=async(...args)=>{if(/FROM settings/.test(args[0]))queries++;return all(...args);};
 return {...instance,base,client,get settingsReads(){return queries;},close:async()=>{await new Promise(r=>server.close(r));await instance.db.close();await rm(dir,{recursive:true,force:true});}};
}

test('Production settings are cached, and a settings write is visible at once',async()=>{
 const f=await fixture({settingsCacheMs:60000});
 try{
  const anonymous=()=>fetch(f.base+'/api/site').then(r=>r.json());
  const first=await anonymous(),before=f.settingsReads;
  await anonymous();await fetch(f.base+'/');
  assert.equal(f.settingsReads,before,'repeat requests reuse the cached settings');
  // A change made elsewhere (another process) stays cached until the TTL ends.
  await f.db.run("UPDATE settings SET value='Elsewhere' WHERE key='brand'");
  assert.equal((await anonymous()).brand,first.brand);
  // A write through this process is visible immediately.
  const saved=await f.client('/api/admin/settings',{brand:'Studio mới'},'PATCH');
  assert.equal(saved.status,200);
  assert.equal((await anonymous()).brand,'Studio mới');
  // Callers get copies: mutating one response object cannot leak into the cache.
  const copy=await anonymous();copy.brand='mutated';
  assert.equal((await anonymous()).brand,'Studio mới');
 }finally{await f.close();}
});

test('Settings are read fresh outside production',async()=>{
 const f=await fixture();
 try{
  await f.db.run("UPDATE settings SET value='Direct' WHERE key='brand'");
  assert.equal((await (await fetch(f.base+'/api/site')).json()).brand,'Direct');
 }finally{await f.close();}
});

test('Album lookup keeps id, current slug, then historical slug precedence in one query',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'chicong-find-album-'));
 const db=await openDatabase(dir);
 try{
  const insert=(id,slug)=>db.run("INSERT INTO albums(id,slug,title,category,status,created) VALUES(?,?,?,?,?,?)",[id,slug,'T','wedding','published',new Date().toISOString()]);
  await insert('a'.repeat(32),'current-a');await insert('b'.repeat(32),'b'.repeat(32)+'-x');await insert('c'.repeat(32),'current-c');
  await db.run('INSERT INTO album_slugs(slug,album_id) VALUES(?,?)',['old-a','a'.repeat(32)]);
  let calls=0;const get=db.get;db.get=async(...args)=>{calls++;return get(...args);};
  assert.equal((await findAlbum(db,'a'.repeat(32))).id,'a'.repeat(32));
  assert.equal((await findAlbum(db,'current-c')).id,'c'.repeat(32));
  const historical=await findAlbum(db,'old-a');
  assert.equal(historical.id,'a'.repeat(32));
  assert.equal('lookup_rank' in historical,false);
  assert.equal(await findAlbum(db,'missing'),undefined);
  assert.equal(calls,4,'one query per lookup');
 }finally{await db.close();await rm(dir,{recursive:true,force:true});}
});

test('Web pool size defaults to 6 and accepts a bounded override',()=>{
 assert.equal(webPoolSize({}),6);
 assert.equal(webPoolSize({DATABASE_POOL_MAX:'10'}),10);
 for(const bad of ['0','21','abc','2.5'])assert.equal(webPoolSize({DATABASE_POOL_MAX:bad}),6,bad);
});
