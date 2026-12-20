// Run only with the dedicated repo cluster and test web rewrite. See neighboring evidence.
import pg from "pg";
import {randomBytes} from "node:crypto";
import {spawn,spawnSync} from "node:child_process";
import {resolve} from "node:path";
import {setTimeout as wait} from "node:timers/promises";
import {mkdirSync,readFileSync,cpSync} from "node:fs";
import assert from "node:assert/strict";
import {runReviewEscalations} from "../../../scripts/review-escalations.mjs";
const mode=process.argv[2], url=new URL(process.env.DATABASE_URL);
assert.equal(url.host,"127.0.0.1:55438");assert.equal(url.search,"");
const admin=new pg.Client({connectionString:url.href});
await admin.connect();
const data=(await admin.query("show data_directory")).rows[0].data_directory;
console.log("Local data directory",data);
assert.equal(resolve(data).toLowerCase(),resolve(".local/postgres").toLowerCase());
const db="cos_pilot_"+randomBytes(8).toString("hex"), dir=resolve(".local/test-evidence",db);
url.pathname="/"+db;
const origin="http://127.0.0.1:3429",api="http://127.0.0.1:4429";
const env={...process.env,PG_POOL_MAX:"5",DATABASE_URL:url.href,WEB_ORIGIN:origin,WEB_TEST_ORIGIN:origin,API_INTERNAL_ORIGIN:api,HOST:"127.0.0.1",PORT:"4429",API_PORT:"4429",TRUSTED_IP_HEADERS:"x-gcp-connecting-ip",EVIDENCE_DIR:dir,RESEND_API_KEY:"",EMAIL_FROM:"",COS_RECOVERY_WEBHOOK_URL:"",COS_FIREBASE_BUCKET:"",S3_BUCKET:"",COS_LOCAL_ASSISTANT:"",NEXT_TELEMETRY_DISABLED:"1"};
const manifest=JSON.parse(readFileSync("apps/web/.next/routes-manifest.json"));
for(const path of ["/v1/:path*","/api/auth/:path*"])assert.ok(JSON.stringify(manifest.rewrites).includes(api+path));
const children=[],worker=new AbortController();
let work;
function run(args,opts={}){
 console.log(new Date().toISOString(),"node",...args);
 const result=spawnSync(process.execPath,args,{env,windowsHide:true,stdio:"inherit",...opts});
 console.log("exit",result.status);if(result.status!==0)process.exitCode=1;
 return result.status===0;
}
async function start(args,cwd,base){
 if(mode==="profile"&&base===api)args.unshift("--require",resolve("docs/audit/local-20261220/trace.cjs"));
 const log=[];const p=spawn(process.execPath,args,{cwd,env,windowsHide:true});
 children.push(p);p.stdout.on("data",b=>{if(mode==="profile"&&b.toString().startsWith("TRACE"))process.stdout.write(b)});p.stderr.on("data",b=>log.push(b.toString()));
 for(let i=0;i<90;i++){
   if(p.exitCode!==null)break;
   try{if((await (await fetch(base+"/v1/health")).json()).status==="ready"){await wait(250);assert.equal(p.exitCode,null);console.log(base,"ready");return}}catch{}
   await wait(500);
 }
 throw Error("Local child unavailable "+log.join("").slice(-600));
}
mkdirSync(dir,{recursive:true});
await admin.query("CREATE DATABASE "+db);
const check=new pg.Client({connectionString:url.href});
try{
 assert.ok(run(["--import","tsx","apps/api/src/migrate.ts"]));
 await check.connect();
 if(mode==="attendance"){
   Object.assign(env,{PORT:"3210",API_PORT:"3210",WEB_ORIGIN:"http://127.0.0.1:3210"});
   await start(["apps/api/dist/main.mjs"],process.cwd(),env.WEB_ORIGIN);
   const result=spawnSync("python",["-B","docs/audit/local-20261220/attendance.py"],{env,windowsHide:true,stdio:"inherit"});
   console.log("python -B docs/audit/local-20261220/attendance.py exit",result.status);
   if(result.status!==0)process.exitCode=1;
 }else{
 await start(["apps/api/dist/main.mjs"],process.cwd(),api);
 await start([resolve("node_modules/next/dist/bin/next"),"start","--hostname","127.0.0.1","--port","3429","--keepAliveTimeout","15000"],resolve("apps/web"),origin);
 if(mode==="web"){
   work=runReviewEscalations(url.href,worker.signal);
   const cwd=resolve(dir,"screens");mkdirSync(cwd);
   cpSync("tests/fixtures",resolve(cwd,"tests/fixtures"),{recursive:true});
   // Keep the existing, modified screenshots intact. Move only web.mjs's working directory.
   const opts={...env,COS_SCREEN_DIR:cwd,NODE_OPTIONS:'--require="'+resolve("docs/audit/local-20261220/screens.cjs").replaceAll("\\","/")+'"'};
   const status=await new Promise((done,fail)=>{
     const child=spawn("cmd.exe",["/d","/c","pnpm","test:web"],{env:opts,stdio:"inherit",windowsHide:true});
     child.once("error",fail).once("close",done);
   });
   console.log("pnpm test:web exit",status);if(status!==0)process.exitCode=1;
 } else if(mode==="mixed"){
   run(["docs/audit/local-20261220/mixed.mjs"]);
   console.log((await check.query("select (select count(*) from documents) docs,(select count(*) from document_revisions) revisions,count(*) as audits from audit where action='document.issued'")).rows);
 } else if(mode==="rfi-web"){
   run(["docs/audit/local-20261220/rfi-browser.mjs"]);
 } else if(mode==="rfi"){
   run(["--import","tsx","docs/audit/local-20261220/rfi.mjs"]);
 } else if(mode==="email"){
   run(["--test","tests/project-email-browser.mjs"]);
   console.log((await check.query("select (select count(*) from project_email_captures) captures, count(*) as audits from audit where action='project_email.captured'")).rows);
 }else{
   for(const script of mode==="profile"?["drawing-pdf-load","drawing-load"]:["drawing-pdf-load","drawing-pdf-load","drawing-pdf-load","drawing-load"]){
     run(["--import","tsx","tests/"+script+".mjs"]);
     console.log((await check.query("select (select count(*) from documents) docs,(select count(*) from document_revisions) revisions,count(*) as audits from audit where action='document.issued'")).rows);
   }
 }
 }
} finally{
 worker.abort();await work;
 for(const c of children)c.kill();
 await check.end();
 await admin.query("DROP DATABASE "+db+" WITH (FORCE)");await admin.end();
 console.log("Temporary QA database removed");
}
