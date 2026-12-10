import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {redact,logRequestError} from '../server/error-log.mjs';
import {createApp} from '../server/app.mjs';

test('Redaction removes connection strings, tokens and passwords',()=>{
 const text=redact('connect failed postgresql://user:hunter2@db.example.com:5432/app token=abc123 password: s3cret Bearer xyz');
 assert.doesNotMatch(text,/hunter2|abc123|s3cret|xyz|db\.example\.com/);
 assert.match(text,/\[url\]/);
 assert.ok(redact('x'.repeat(1000)).length<=300);
 assert.equal(redact('duplicate key value violates constraint'),'duplicate key value violates constraint');
});

test('Request errors log route, status and code path without secrets',()=>{
 const lines=[];
 const error=Object.assign(Error('select failed for postgres://admin:pw@host/db'),{code:'ECONNRESET'});
 const id=logRequestError(error,{method:'GET',route:{path:'/api/gallery/:id'},path:'/api/gallery/secret-id'},500,{logger:(...args)=>lines.push(args.join(' '))});
 assert.match(id,/^[0-9a-f]{8}$/);
 const entry=JSON.parse(lines[0].replace(/^Request failed /,''));
 assert.equal(entry.requestId,id);
 assert.equal(entry.route,'/api/gallery/:id');
 assert.equal(entry.status,500);
 assert.equal(entry.code,'ECONNRESET');
 assert.ok(entry.stack.length>0);
 assert.ok(entry.stack.some(frame=>frame.includes('error-log.test.mjs')),'stack keeps code locations');
 assert.doesNotMatch(lines[0],/pw@|secret-id/);
});

test('Server errors return a request id header and a generic body',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'chicong-errorlog-'));
 const instance=await createApp({dataDir:dir,env:{},origin:'http://localhost',seed:false});
 const server=instance.app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const original=console.error,logged=[];
 console.error=(...args)=>logged.push(args.join(' '));
 const get=instance.db.get,all=instance.db.all;
 try{
  instance.db.get=instance.db.all=async()=>{throw Error('private connection password');};
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/portfolio');
  assert.equal(response.status,500);
  assert.match(response.headers.get('x-request-id')||'',/^[0-9a-f]{8}$/);
  assert.doesNotMatch(await response.text(),/private connection/);
  assert.ok(logged.some(line=>line.includes(response.headers.get('x-request-id'))));
 }finally{
  console.error=original;instance.db.get=get;instance.db.all=all;
  await new Promise(resolve=>server.close(resolve));
  instance.feedbackDispatcher?.stop?.();instance.inquiryDispatcher?.stop?.();
  await instance.photoCleanup?.close?.();await instance.mediaControl?.close?.();await instance.db.close();
  await rm(dir,{recursive:true,force:true});
 }
});
