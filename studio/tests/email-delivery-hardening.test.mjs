import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {openDatabase,id} from '../server/db.mjs';
import {createInquiryDispatcher} from '../server/inquiry-notifications.mjs';
import {createMailer} from '../server/mailer.mjs';

async function fixture(){
 const dir=await mkdtemp(path.join(tmpdir(),'chicong-email-hardening-'));
 const db=await openDatabase(dir);
 const inquiry={id:id(),name:'Lan',email:'lan@example.com',phone:'',date:'',service:'Chụp ảnh cưới bằng film',message:'Xin tư vấn gói film.',status:'new',created:new Date().toISOString(),budget:''};
 await db.run('INSERT INTO inquiries(id,name,email,phone,date,service,message,status,created,budget) VALUES(?,?,?,?,?,?,?,?,?,?)',Object.values(inquiry));
 return {dir,db,inquiry,settings:{brand:'ChiCong',email:'studio@example.com'},close:async()=>{await db.close();await rm(dir,{recursive:true,force:true});}};
}

test('Resend requests carry a stable idempotency key per message',async()=>{
 const original=globalThis.fetch,seen=[];
 globalThis.fetch=async(url,init)=>{seen.push(init.headers['Idempotency-Key']);return new Response(JSON.stringify({id:'re_'+seen.length}),{status:200,headers:{'Content-Type':'application/json'}});};
 try{
  const mailer=createMailer({RESEND_API_KEY:'re_test_key',EMAIL_FROM:'Studio <hello@example.com>'});
  const mail={to:'a@example.com',subject:'S',html:'<p>x</p>',text:'x'};
  await mailer.sendEmail({...mail,idempotencyKey:'inquiry-1'});
  await mailer.sendEmail({...mail,idempotencyKey:'inquiry-1'});
  await mailer.sendEmail({...mail,to:'b@example.com',idempotencyKey:'inquiry-1'});
  await mailer.sendEmail(mail);
  assert.match(seen[0],/^inquiry-1:[0-9a-f]{32}$/);
  assert.equal(seen[1],seen[0],'a retry of the same message reuses the key');
  assert.notEqual(seen[2],seen[0],'a changed recipient gets a fresh key');
  assert.equal(seen[3],undefined);
 }finally{globalThis.fetch=original;}
});

test('A lost acceptance write is not turned into an immediate resend',async()=>{
 const f=await fixture();let now=1_000_000,sends=0;
 try{
  const keys=[];
  const dispatcher=createInquiryDispatcher({db:f.db,env:{SITE_URL:'https://example.com'},clock:()=>now,
   mailer:{enabled:true,sendEmail:async mail=>{sends++;keys.push(mail.idempotencyKey);return {success:true,id:'provider-'+sends};}}});
  await f.db.transaction(tx=>dispatcher.enqueueInTransaction(tx,{inquiryId:f.inquiry.id,settings:f.settings}));
  const run=f.db.run;
  f.db.run=async(sql,params)=>{if(/state='accepted_by_provider'/.test(sql))throw Error('connection reset');return run(sql,params);};
  await dispatcher.runOnce();
  f.db.run=run;
  assert.equal(sends,2);
  const rows=await f.db.all('SELECT state FROM inquiry_notifications');
  assert.ok(rows.every(row=>row.state==='processing'),'left for lease expiry, not retry_wait');
  // Within the lease nothing is sent again.
  now+=60_000;await dispatcher.runOnce();assert.equal(sends,2);
  // After the lease the reclaim reuses the same keys, so the provider dedupes it.
  now+=200_000;await dispatcher.runOnce();
  assert.equal(sends,4);
  assert.deepEqual(keys.slice(2).sort(),keys.slice(0,2).sort());
  assert.ok((await f.db.all('SELECT state FROM inquiry_notifications')).every(row=>row.state==='accepted_by_provider'));
  await dispatcher.stop();
 }finally{await f.close();}
});

test('A rejected API key backs off instead of failing every queued email for good',async()=>{
 const f=await fixture();const now=1_000_000;
 try{
  const dispatcher=createInquiryDispatcher({db:f.db,env:{SITE_URL:'https://example.com'},clock:()=>now,
   mailer:{enabled:true,sendEmail:async()=>{throw Object.assign(Error('Resend API error (401)'),{status:401});}}});
  await f.db.transaction(tx=>dispatcher.enqueueInTransaction(tx,{inquiryId:f.inquiry.id,settings:f.settings}));
  await dispatcher.runOnce();
  assert.deepEqual((await f.db.all('SELECT state,error_code FROM inquiry_notifications')).map(row=>[row.state,row.error_code]),[['retry_wait','TRANSPORT_FAILURE'],['retry_wait','TRANSPORT_FAILURE']]);
  await dispatcher.stop();
 }finally{await f.close();}
});
