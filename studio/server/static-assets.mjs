import {createHash} from 'node:crypto';
import {readdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import express from 'express';

// The public site loads ~20 ES modules without a bundler. Served at /app with
// max-age=0, Cloudflare revalidated every module with the origin on every page
// view (~300 ms each from Vietnam), and modules were discovered one import level
// at a time. Instead the page references /app/v/<content hash>/..., which is
// cached for a year (immutable), and preloads the whole static import graph.
// Relative imports inherit the versioned prefix. The hash is computed at start:
// changing files in studio/web requires a restart (the release gate does one).

async function filesUnder(dir,prefix=''){
 const out=[];
 for(const entry of await readdir(dir,{withFileTypes:true})){
  const relative=prefix?prefix+'/'+entry.name:entry.name;
  if(entry.isDirectory())out.push(...await filesUnder(path.join(dir,entry.name),relative));
  else if(entry.isFile())out.push(relative);
 }
 return out;
}

const STATIC_IMPORT=/^\s*import\s+(?:[^'";]*?\s+from\s+)?['"](\.\/[^'"]+)['"]/gm;

// Static `import ... from './x'` only: dynamic import() stays lazy on purpose.
export async function staticImportGraph(dir,entry){
 const seen=new Set(),queue=[entry];
 while(queue.length){
  const file=queue.shift();
  if(seen.has(file))continue;
  seen.add(file);
  const text=await readFile(path.join(dir,file),'utf8');
  for(const match of text.matchAll(STATIC_IMPORT)){
   const target=path.posix.normalize(path.posix.join(path.posix.dirname(file),match[1]));
   if(!target.startsWith('..'))queue.push(target);
  }
 }
 return [...seen];
}

export async function createStaticAssets(dir){
 const files=(await filesUnder(dir)).sort();
 const hash=createHash('sha256');
 for(const file of files){hash.update(file+'\0');hash.update(await readFile(path.join(dir,file)));hash.update('\0');}
 const version=hash.digest('hex').slice(0,12);
 const prefix=`/app/v/${version}/`;
 const modules=await staticImportGraph(dir,'main.js');
 const preloads=modules.map(file=>`<link rel="modulepreload" href="${prefix}${file}">`).join('');
 return {
  version,prefix,modules,
  // Point the page shell at versioned URLs and preload the module graph.
  rewriteShell(html){
   return html.replace(/(href|src)="\/app\//g,`$1="${prefix}`)
    .replace(`<link rel="modulepreload" href="${prefix}main.js">`,preloads);
  },
  register(app){
   const serve=express.static(dir,{index:false,setHeaders:res=>{
    res.set('Cache-Control',res.locals.currentAssetVersion?'public, max-age=31536000, immutable':'no-cache');
   }});
   // An outdated version (a tab open across a release) still gets current files,
   // uncached, so a late dynamic import never 404s.
   app.use('/app/v/:version',(req,res,next)=>{res.locals.currentAssetVersion=req.params.version===version;serve(req,res,next);});
  }
 };
}
