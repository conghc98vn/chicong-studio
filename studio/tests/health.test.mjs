import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createApp} from '../server/app.mjs';
import {deepHealth} from '../server/health.mjs';

const token='health-token-for-tests-only-0123456789';

async function fixture(env={}){
 const dir=await mkdtemp(path.join(tmpdir(),'chicong-health-'));
 const instance=await createApp({dataDir:dir,env,origin:'http://localhost',seed:false});
 const server=instance.app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 return {base,db:instance.db,close:async()=>{await new Promise(resolve=>server.close(resolve));instance.feedbackDispatcher?.stop?.();instance.inquiryDispatcher?.stop?.();await instance.photoCleanup?.close?.();await instance.mediaControl?.close?.();await instance.db.close();await rm(dir,{recursive:true,force:true});}};
}

test('Basic health stays public; deep health needs a configured token',async()=>{
 const f=await fixture();
 try{
  const basic=await fetch(f.base+'/api/health');
  assert.equal(basic.status,200);
  assert.deepEqual(await basic.json(),{ok:true});
  assert.equal(basic.headers.get('cache-control'),'no-store');
  assert.equal((await fetch(f.base+'/api/health?deep=1&token=anything')).status,404);
 }finally{await f.close();}
});

test('Deep health rejects wrong tokens and reports coarse checks',async()=>{
 const f=await fixture({HEALTH_TOKEN:token});
 try{
  assert.equal((await fetch(f.base+'/api/health?deep=1')).status,401);
  assert.equal((await fetch(f.base+'/api/health?deep=1&token=wrong')).status,401);
  const byQuery=await fetch(f.base+'/api/health?deep=1&token='+token);
  assert.equal(byQuery.status,200);
  const report=await byQuery.json();
  assert.equal(report.ok,true);
  assert.deepEqual(report.checks.database,{state:'ok'});
  assert.deepEqual(report.checks.storage,{state:'skipped'});
  assert.deepEqual(report.checks.inquiryEmail,{state:'ok',failed:0,stuck:0});
  assert.deepEqual(report.checks.driveWorker,{state:'disabled'});
  const byHeader=await fetch(f.base+'/api/health?deep=1',{headers:{authorization:'Bearer '+token}});
  assert.equal(byHeader.status,200);
 }finally{await f.close();}
});

function stubDb(rows){
 return {async get(sql){for(const [pattern,value] of rows)if(pattern.test(sql)){if(value instanceof Error)throw value;return value;}return undefined;}};
}
const okStorage={async stat(){return {bytes:1};}};
const now=Date.parse('2026-12-10T05:00:00Z');

test('Deep health flags failed or stuck email, stale worker and unreadable media',async()=>{
 const db=stubDb([
  [/FROM settings/,{key:'brand'}],
  [/FROM photos/,{filename:'a'.repeat(32)}],
  [/inquiry_notifications WHERE state IN \('failed'/,{n:1}],
  [/inquiry_notifications WHERE state IN \('pending'/,{n:0}],
  [/feedback_notifications WHERE state IN \('failed'/,{n:0}],
  [/feedback_notifications WHERE state IN \('pending'/,{n:2}],
  [/drive_worker_heartbeats/,{at:now-10*60000}]
 ]);
 const failingStorage={async stat(){throw Error('private provider detail');}};
 const report=await deepHealth({db,storage:failingStorage,env:{DRIVE_SYNC_ENABLED:'true'},clock:()=>now});
 assert.equal(report.ok,false);
 assert.deepEqual(report.checks.storage,{state:'error'});
 assert.deepEqual(report.checks.inquiryEmail,{state:'attention',failed:1,stuck:0});
 assert.deepEqual(report.checks.feedbackEmail,{state:'attention',failed:0,stuck:2});
 assert.deepEqual(report.checks.driveWorker,{state:'stale',ageSeconds:600});
 assert.doesNotMatch(JSON.stringify(report),/private provider detail/);
});

test('Deep health accepts paused outboxes, a fresh worker, and times out a hung store',async()=>{
 const db=stubDb([
  [/FROM settings/,{key:'brand'}],
  [/FROM photos/,{filename:'b'.repeat(32)}],
  [/drive_worker_heartbeats/,{at:now-30000}]
 ]);
 const report=await deepHealth({db,storage:okStorage,env:{DRIVE_SYNC_ENABLED:'true',INQUIRY_NOTIFICATIONS_PAUSED:'true',FEEDBACK_NOTIFICATIONS_PAUSED:'true'},clock:()=>now});
 assert.equal(report.ok,true);
 assert.deepEqual(report.checks.inquiryEmail,{state:'paused'});
 assert.deepEqual(report.checks.driveWorker,{state:'ok',ageSeconds:30});
 const slow={stat:()=>new Promise(()=>{})};
 const timedOut=await deepHealth({db,storage:slow,env:{},clock:()=>now,timeoutMs:20});
 assert.deepEqual(timedOut.checks.storage,{state:'error'});
});
