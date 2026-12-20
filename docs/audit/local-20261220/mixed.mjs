import {origin,account,post} from "../../../tests/office-browser.mjs";
import {imageFixture} from "../../../tests/image.mjs";
import {chromium} from "playwright-core";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
assert.equal(origin,"http://127.0.0.1:3429");
const browser=await chromium.launch({channel:"msedge"});
try{
 const {context,page}=await account(browser,"Drawing reviewer"), other=await account(browser,"Separate company");
 const co=await post(context,"/v1/companies",{name:"Mixed fixtures"});
 await post(other.context,"/v1/companies",{name:"Unrelated company"});
 const {id}=await post(context,"/v1/companies/"+co.id+"/projects",{name:"Mixed drawing trial"});
 const base=origin+"/v1/projects/"+id+"/documents";
 await page.goto(origin+"/projects/"+id+"/drawings");
 const samples=[
 ["application/pdf",readFileSync("tests/fixtures/coordination-sheets.pdf")],
 ["image/jpeg",Buffer.from(imageFixture("jpeg"),"base64")],
 ["image/png",Buffer.from(imageFixture("png"),"base64")]];
 for(let i=0;i<9;i++){
  const [mimeType,buffer]=samples[i%3],name="Mixed "+i;
  const input=page.locator(".drawing-issue input[type=file]");
  const begin=performance.now();
  await input.setInputFiles({name:name+"."+mimeType.split("/")[1],mimeType,buffer});
  await page.locator(".drawing-issue input[name=name]").fill(name);
  const ack=page.waitForResponse(r=>r.url()===base&&r.request().method()==="POST").then(r=>({r,time:performance.now()}));
  const start=performance.now();
  await page.getByRole("button",{name:"Issue revision",exact:true}).click();
  const {r,time}=await ack;
  assert.equal(r.status(),201);
  const {id:doc,revision}=await r.json();assert.equal(revision,1);
  await page.getByText(name+" · Revision 1 issued.",{exact:true}).waitFor();
  const feedback=performance.now();
  await page.getByRole("article",{name:name+" R1",exact:true}).waitFor();
  const visible=performance.now();
  const url=base+"/"+doc+"/1";
  const original=await context.request.get(url);
  assert.equal(original.status(),200);
  assert.ok(buffer.equals(await original.body()));
  assert.equal((await other.context.request.get(url)).status(),404);
  console.log(JSON.stringify({mimeType,bytes:buffer.length,prepare:Math.round(start-begin),ack:Math.round(time-start),feedback:Math.round(feedback-start),visible:Math.round(visible-start),exact:true,outsider:404}));
 }
 await page.reload();
 await page.getByRole("article",{name:"Mixed 8 R1",exact:true}).waitFor();
 assert.equal(await page.getByRole("article",{name:/^Mixed [0-8] R1$/}).count(),9);
 console.log("Nine original revisions after reload");
}finally{await browser.close()}
