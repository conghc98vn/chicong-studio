import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {createApp} from '../server/app.mjs';
import {buildClientEmail,clientEmailName} from '../server/mailer.mjs';

async function fixture(){
 const dir=await mkdtemp(path.join(tmpdir(),'chicong-hardening-'));
 const instance=await createApp({dataDir:dir,env:{},origin:'http://localhost',seed:false});
 const server=instance.app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 let cookie='';
 const client=async(url,data,method='GET',authenticated=true)=>{
  const response=await fetch(base+url,{method,headers:{Origin:'http://localhost',...(data instanceof FormData?{}:{'Content-Type':'application/json'}),...(authenticated&&cookie?{Cookie:cookie}:{})},body:data?data instanceof FormData?data:JSON.stringify(data):undefined});
  const set=response.headers.get('set-cookie');if(set&&authenticated)cookie=set.split(';')[0];
  return response;
 };
 const anonymous=(url,options={})=>fetch(base+url,{...options,headers:{Origin:'http://localhost','Content-Type':'application/json',...(options.headers||{})}});
 await client('/api/admin/setup',{email:'studio@example.com',password:'temporary-test-password'},'POST');
 const album=async(body)=>{const r=await client('/api/admin/albums',{category:'wedding',...body},'POST');assert.equal(r.status,201);return r.json();};
 const upload=async id=>{
  const bytes=await sharp({create:{width:80,height:120,channels:3,background:'#326754'}}).jpeg().toBuffer();
  const fd=new FormData();fd.append('photos',new Blob([bytes],{type:'image/jpeg'}),'client-photo.jpg');
  const r=await client('/api/admin/albums/'+id+'/photos',fd,'POST');assert.equal(r.status,201);
  return (await r.json()).results[0].id;
 };
 return {...instance,base,client,anonymous,album,upload,close:async()=>{await new Promise(r=>server.close(r));await instance.db.close();await rm(dir,{recursive:true,force:true});}};
}

test('Slug routes never open a private gallery, even without a password',async()=>{
 const f=await fixture();
 try{
  const {id,slug}=await f.album({title:'Lễ cưới Minh Anh',status:'private',require_password:false});
  const photo=await f.upload(id);
  // An old slug from a public past must not work either.
  await f.client('/api/admin/albums/'+id,{title:'Lễ cưới Minh Anh',category:'wedding',status:'private',require_password:false,slug:'minh-anh-private'},'PATCH');
  for(const key of [slug,id,'minh-anh-private']){
   assert.equal((await f.anonymous('/api/albums/'+encodeURIComponent(key))).status,404,'catalog via '+key);
   assert.equal((await f.anonymous('/api/albums/'+encodeURIComponent(key)+'/photos/'+photo+'/download')).status,404,'download via '+key);
   assert.equal((await f.anonymous('/album/'+encodeURIComponent(key))).status,404,'page via '+key);
  }
  // The random gallery link keeps working as before.
  assert.equal((await f.anonymous('/api/gallery/'+id)).status,200);
  assert.equal((await f.anonymous('/gallery/'+id)).status,200);
  // The studio can still preview it by slug.
  assert.equal((await f.client('/api/albums/'+slug)).status,200);
 }finally{await f.close();}
});

test('Published albums stay reachable by slug and id',async()=>{
 const f=await fixture();
 try{
  const {id,slug}=await f.album({title:'Public story',status:'published'});
  await f.upload(id);
  assert.equal((await f.anonymous('/api/albums/'+slug)).status,200);
  assert.equal((await f.anonymous('/api/albums/'+id)).status,200);
 }finally{await f.close();}
});

test('Visitors do not receive partner pricing or selections of non-public albums',async()=>{
 const f=await fixture();
 try{
  const pub=await f.album({title:'Home story',status:'published'});const pubPhoto=await f.upload(pub.id);
  const priv=await f.album({title:'Was public',status:'published'});const privPhoto=await f.upload(priv.id);
  const choices=[{albumId:pub.id,wideId:pubPhoto,tallId:pubPhoto},{albumId:priv.id,wideId:privPhoto,tallId:privPhoto}];
  const saved=await f.client('/api/admin/settings',{freelancerPricing:JSON.stringify([{name:'Gói A',price:'12 triệu'}]),heroSelection:JSON.stringify(choices)},'PATCH');
  assert.equal(saved.status,200);
  await f.client('/api/admin/albums/'+priv.id,{title:'Was public',category:'wedding',status:'private',require_password:false},'PATCH');
  const site=await (await f.anonymous('/api/site')).json();
  assert.equal(Object.keys(site).some(key=>key.startsWith('freelancer')),false);
  assert.deepEqual(JSON.parse(site.heroSelection).map(choice=>choice.albumId),[pub.id]);
  const html=await (await f.anonymous('/')).text();
  assert.doesNotMatch(html,/12 triệu|freelancerPricing/);
  assert.equal(html.includes(priv.id),false);
  // The studio still edits the full settings.
  const admin=await (await f.client('/api/site')).json();
  assert.match(admin.freelancerPricing,/12 triệu/);
  assert.equal(JSON.parse(admin.heroSelection).length,2);
 }finally{await f.close();}
});

test('Successful gallery unlocks do not use up the brute-force allowance',async()=>{
 const f=await fixture();
 try{
  const {id}=await f.album({title:'Family gallery',status:'private',password:'family-pass-123'});
  for(let i=0;i<12;i++){
   const r=await f.anonymous('/api/gallery/'+id+'/unlock',{method:'POST',body:JSON.stringify({password:'family-pass-123'})});
   assert.equal(r.status,200,'unlock '+(i+1));
  }
  let last;
  for(let i=0;i<9;i++)last=await f.anonymous('/api/gallery/'+id+'/unlock',{method:'POST',body:JSON.stringify({password:'wrong-password'})});
  assert.equal(last.status,429,'failures are still limited');
 }finally{await f.close();}
});

test('Unknown admin emails and wrong passwords get the same answer',async()=>{
 const f=await fixture();
 try{
  const unknown=await f.anonymous('/api/admin/login',{method:'POST',body:JSON.stringify({email:'nobody@example.com',password:'whatever-password'})});
  const wrong=await f.anonymous('/api/admin/login',{method:'POST',body:JSON.stringify({email:'studio@example.com',password:'whatever-password'})});
  assert.equal(unknown.status,401);assert.equal(wrong.status,401);
  assert.deepEqual(await unknown.json(),await wrong.json());
 }finally{await f.close();}
});

test('Client confirmation email repeats only a clean name and a form service',()=>{
 assert.equal(clientEmailName('Claim your prize at evil.example now'),'Claim your prize at now');
 assert.equal(clientEmailName('https://phish.example/login'),'bạn');
 assert.equal(clientEmailName('Nguyễn Thị Lan Anh'),'Nguyễn Thị Lan Anh');
 assert.ok(clientEmailName('x'.repeat(200)).length<=60);
 const settings={brand:'ChiCong'};
 const spam=buildClientEmail({inquiry:{name:'Win money at spam.example',email:'v@example.com',service:'Visit spam.example for cash',date:'',message:'...........'},reference:'abcd1234',settings});
 for(const body of [spam.html,spam.text]){assert.doesNotMatch(body,/spam\.example/);assert.match(body,/Chưa chọn dịch vụ/);}
 const real=buildClientEmail({inquiry:{name:'Lan',email:'lan@example.com',service:'Chụp ảnh cưới bằng film',date:'',message:'Xin tư vấn gói film'},reference:'abcd1234',settings});
 assert.match(real.text,/Chụp ảnh cưới bằng film/);
});
