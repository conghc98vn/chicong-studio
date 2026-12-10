import {createHash,timingSafeEqual} from 'node:crypto';

// Public /api/health stays a cheap DB probe for load balancers. The deep probe
// is for an external uptime monitor: it reads one media object and inspects the
// email outboxes and Drive worker, so it requires HEALTH_TOKEN and reports only
// coarse states and counts (no recipients, ids or error text).
const MINUTE=60000,HOUR=60*MINUTE;
const fingerprint=value=>createHash('sha256').update(String(value)).digest();
const tokenMatches=(expected,given)=>!!given&&timingSafeEqual(fingerprint(expected),fingerprint(given));
const isoBefore=(clock,ms)=>new Date(clock()-ms).toISOString();

async function outbox(db,table,{paused,clock}){
 if(paused)return {state:'paused'};
 // Failures stay visible for a week so an alert is not lost overnight, but an
 // old row the studio already decided to ignore does not keep the probe red.
 const failed=Number((await db.get(`SELECT COUNT(*) AS n FROM ${table} WHERE state IN ('failed','blocked_config') AND updated_at>=?`,[isoBefore(clock,7*24*HOUR)]))?.n||0);
 const stuck=Number((await db.get(`SELECT COUNT(*) AS n FROM ${table} WHERE state IN ('pending','retry_wait','processing') AND created_at<?`,[isoBefore(clock,2*HOUR)]))?.n||0);
 return {state:failed||stuck?'attention':'ok',failed,stuck};
}

export async function deepHealth({db,storage,env={},clock=Date.now,timeoutMs=5000}){
 const checks={};
 const run=async(name,fn)=>{try{checks[name]=await fn();}catch{checks[name]={state:'error'};}};
 await run('database',async()=>{await db.get('SELECT key FROM settings LIMIT 1');return {state:'ok'};});
 await run('storage',async()=>{
  const photo=await db.get('SELECT filename FROM photos ORDER BY id LIMIT 1');
  if(!photo)return {state:'skipped'};
  let timer;
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),timeoutMs);});
  try{await Promise.race([storage.stat(photo.filename+'-thumb.webp'),timeout]);}finally{clearTimeout(timer);}
  return {state:'ok'};
 });
 await run('inquiryEmail',()=>outbox(db,'inquiry_notifications',{paused:env.INQUIRY_NOTIFICATIONS_PAUSED==='true',clock}));
 await run('feedbackEmail',()=>outbox(db,'feedback_notifications',{paused:env.FEEDBACK_NOTIFICATIONS_PAUSED==='true',clock}));
 await run('driveWorker',async()=>{
  if(env.DRIVE_SYNC_ENABLED!=='true')return {state:'disabled'};
  const row=await db.get("SELECT MAX(heartbeat_at) AS at FROM drive_worker_heartbeats WHERE state<>'stopped'");
  const age=row?.at==null?null:clock()-Number(row.at);
  return {state:age!=null&&age<=5*MINUTE?'ok':'stale',ageSeconds:age==null?null:Math.round(age/1000)};
 });
 const ok=Object.values(checks).every(check=>['ok','skipped','paused','disabled'].includes(check.state));
 return {ok,checks};
}

export function registerHealth(app,{db,storage,env={},clock=Date.now}){
 app.get('/api/health',async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(req.query.deep!==undefined){
   if(!env.HEALTH_TOKEN)return res.status(404).json({ok:false,error:'Deep health is not configured.'});
   const bearer=/^Bearer\s+(.+)$/i.exec(req.get('authorization')||'')?.[1];
   const given=bearer||(typeof req.query.token==='string'?req.query.token:'');
   if(!tokenMatches(env.HEALTH_TOKEN,given))return res.status(401).json({ok:false});
   const report=await deepHealth({db,storage,env,clock});
   return res.status(report.ok?200:503).json(report);
  }
  try{await db.get('SELECT key FROM settings LIMIT 1');res.json({ok:true});}catch{res.status(503).json({ok:false});}
 });
}
