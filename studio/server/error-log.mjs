import {randomUUID} from 'node:crypto';

// Server logs go to PM2 files that operators read and copy around. Keep enough
// context to find the failing route and code path, but never connection
// strings, tokens or query strings (gallery/feedback links carry secrets).
// Stack frames are file:// paths in ESM: keep them, they are the code location.
const URL_PATTERN=/\b(?!file:)[a-z][a-z0-9+.-]*:\/\/\S+/gi;
const SECRET_PATTERN=/\b(token|password|secret|key)(\s*[=:]\s*)\S+/gi;
const BEARER_PATTERN=/\b(bearer\s+)\S+/gi;
export function redact(text){
 return String(text??'').replace(URL_PATTERN,'[url]').replace(SECRET_PATTERN,'$1$2[redacted]').replace(BEARER_PATTERN,'$1[redacted]').slice(0,300);
}
const frames=error=>String(error?.stack||'').split('\n').slice(1,6).map(line=>redact(line.trim())).filter(Boolean);

export function describeError(error){
 return {name:error?.name||'Error',code:typeof error?.code==='string'?error.code:undefined,message:redact(error?.message),stack:frames(error)};
}

export function logRequestError(error,req,status,{logger=console.error}={}){
 const requestId=randomUUID().slice(0,8);
 // req.route is the matched pattern (no ids); fall back to the bare path.
 const route=req.route?.path?String(req.route.path):String(req.path||'').slice(0,120);
 logger('Request failed',JSON.stringify({requestId,method:req.method,route,status,...describeError(error)}));
 return requestId;
}

export function installProcessHandlers({logger=console.error,exit=code=>process.exit(code)}={}){
 // Log with context, then keep Node's crash semantics so PM2 restarts a clean
 // process instead of running on in an unknown state.
 process.on('unhandledRejection',reason=>{logger('Unhandled rejection',JSON.stringify(describeError(reason)));exit(1);});
 process.on('uncaughtException',error=>{logger('Uncaught exception',JSON.stringify(describeError(error)));exit(1);});
}
