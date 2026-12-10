import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import pg from 'pg';
import {openDatabase} from '../server/db.mjs';

const url=process.env.STUDIO_TEST_POSTGRES_URL;

async function isolatedSchema(){
 const pool=new pg.Pool({connectionString:url});
 const schema='migration_test_'+randomBytes(8).toString('hex');
 await pool.query('CREATE SCHEMA '+schema);
 const target=new URL(url);target.searchParams.set('options','-c search_path='+schema);
 return {pool,schema,url:target.href,drop:async()=>{await pool.query('DROP SCHEMA '+schema+' CASCADE');await pool.end();}};
}

test('Web and worker can migrate the same PostgreSQL schema at the same time',{skip:!url&&'STUDIO_TEST_POSTGRES_URL not set',timeout:60000},async()=>{
 const target=await isolatedSchema(),dir=await mkdtemp(path.join(tmpdir(),'pg-migrate-'));
 const opened=[];
 try{
  // Fresh schema: both starts create every table/index/trigger concurrently.
  opened.push(...await Promise.all([openDatabase(dir,{url:target.url}),openDatabase(dir,{url:target.url})]));
  // A restart re-runs the migration without changing anything.
  opened.push(await openDatabase(dir,{url:target.url}));
  const rls=await target.pool.query("SELECT relname FROM pg_class WHERE relnamespace=$1::regnamespace AND relname IN ('albums','photos','settings') AND relrowsecurity",[target.schema]);
  assert.equal(rls.rows.length,3);
  assert.equal(Number((await target.pool.query(`SELECT COUNT(*) AS n FROM ${target.schema}.settings`)).rows[0].n)>0,true);
 }finally{for(const db of opened)await db.close();await target.drop();await rm(dir,{recursive:true,force:true});}
});

test('A migration waiting behind a long transaction gives up instead of stalling the site',{skip:!url&&'STUDIO_TEST_POSTGRES_URL not set',timeout:60000},async()=>{
 const target=await isolatedSchema(),dir=await mkdtemp(path.join(tmpdir(),'pg-migrate-'));
 const first=await openDatabase(dir,{url:target.url});
 const holder=await target.pool.connect();
 try{
  await holder.query('BEGIN');
  // Hold a lock that conflicts with ALTER TABLE on photos.
  await holder.query(`LOCK TABLE ${target.schema}.photos IN ACCESS SHARE MODE`);
  const started=Date.now();
  await assert.rejects(openDatabase(dir,{url:target.url}),error=>error.code==='55P03');
  assert.ok(Date.now()-started<30000,'fails within the lock timeout');
  // Ordinary reads were never queued behind a waiting ALTER.
  assert.ok(await first.get('SELECT key FROM settings LIMIT 1'));
 }finally{await holder.query('ROLLBACK').catch(()=>{});holder.release();await first.close();await target.drop();await rm(dir,{recursive:true,force:true});}
});
