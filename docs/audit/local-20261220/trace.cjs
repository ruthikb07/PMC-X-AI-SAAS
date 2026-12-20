// Local diagnostics only. Emit durations, never file names, SQL text or payloads.
const { channel }=require("node:diagnostics_channel");
const {AsyncLocalStorage}=require("node:async_hooks");
const {isMainThread}=require("node:worker_threads");
if(isMainThread){
const ctx=new AsyncLocalStorage(),now=()=>Math.round(performance.now());
const fs=require("node:fs/promises"), pg=require("pg");
let count=0,start;
function trace(obj,key,kind){
  const fn=obj[key];
  obj[key]=function(...args){
    const t=now(),rec=ctx.getStore(),result=fn.apply(this,args);
    if(rec&&result?.then){
      const finish=()=>rec[kind]=(rec[kind]||0)+now()-t;
      result.then(finish,finish);
    }
    return result;
  }
}
for(const f of ["mkdir","writeFile","rename"])trace(fs,f,"fs");
trace(pg.Client.prototype,"query","sql");
require("node:module").syncBuiltinESMExports();
channel("http.server.request.start").subscribe(({request:req,response:res})=>{
 if(req.method!=="POST"||!req.url.endsWith("/documents"))return;
 const t=now();if(count%12===0)start=t;
 const rec={n:++count,begin:t-start};
 ctx.enterWith(rec);
 req.once("end",()=>rec.body=now()-t);
 res.once("finish",()=>{rec.api=now()-t;console.log("TRACE",JSON.stringify(rec));});
});
channel("child_process").subscribe(({process:child})=>{
 child.once("spawn",()=>{
   if(!child.spawnargs.includes("RenderPdf"))return;
   const t=now(),frames=[];
   child.stdout.on("data",()=>frames.push(now()-t));
   child.once("close",()=>console.log("TRACE reader",JSON.stringify({start:t-start,frames})));
 });
});
}
