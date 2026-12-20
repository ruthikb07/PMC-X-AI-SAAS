import {chromium} from "playwright-core";
import {post,account,origin} from "../../../tests/office-browser.mjs";
import {checkRfi} from "../../../tests/rfi-browser.mjs";
import {checkPermit} from "../../../tests/permit-browser.mjs";
import {imageFixture} from "../../../tests/image.mjs";
import {randomUUID} from "node:crypto";
import {mkdirSync} from "node:fs";
import assert from "node:assert/strict";
assert.equal(origin,"http://127.0.0.1:3429");
assert.match(process.env.EVIDENCE_DIR,/cos_pilot_[a-f0-9]{16}$/);
process.chdir(process.env.EVIDENCE_DIR);
mkdirSync("docs/design",{recursive:true});
const browser=await chromium.launch({channel:"msedge"});
try{
 const owner=await account(browser,"Asha Shah"),engineer=await account(browser,"Ravi Kumar");
 const company=await post(owner.context,"/v1/companies",{name:"Site QA"});
 const site=await post(owner.context,"/v1/companies/"+company.id+"/projects",{name:"North"});
 const base="/v1/projects/"+site.id;
 const {code}=await post(owner.context,base+"/invitations",{email:engineer.email,role:"engineer"});
 await post(engineer.context,"/v1/join",{code});
 await post(owner.context,base+"/dimensions/locations",{name:"North pier"});
 await post(owner.context,base+"/dimensions/packages",{name:"Substructure"});
 for(const {page} of [owner,engineer]){
   page.setDefaultTimeout(12000);
   await page.goto(origin+"/projects/"+site.id+"/overview");
   await page.getByRole("button",{name:"All tools",exact:true}).click();
 }
 await checkRfi(owner.page,engineer.page,base);
 console.log("RFI browser scenario complete.");
 const sheet=await post(owner.context,base+"/documents",{name:"Gate crew witness record",image:imageFixture("png",180),expectedRevision:0});
 await checkPermit(owner.page,engineer.page);
 const folder=await post(owner.context,base+"/documents/folders",{operation:randomUUID(),code:"SITE",name:"Site checks",classification:"drawing"});
 const file=managersOnly=>post(owner.context,base+"/documents/filing",{operation:randomUUID(),documentId:sheet.id,folderId:folder.id,classification:"drawing",discipline:"Civil",managersOnly,note:"Review access"});
 const field=engineer.page, card=field.getByRole("article",{name:"Permit PTW-NORTH",exact:true});
 const submittals=base+"/submittals";
 const options=await (await field.request.get(origin+submittals)).json();
 assert.equal(options.documents.length,2);
 const pack=await post(engineer.context,submittals,{
   operation:randomUUID(),reference:"AB-02",category:"as_built",title:"North pier handover",
   reviewer:options.reviewers.find(person=>person.name==="Asha Shah").id,
   package:options.packages[0].id,due:"2027-05-10",particulars:"Gate and section",
   files:options.documents.map(d=>({document:d.id,revision:d.revision})),
 });
 await post(owner.context,submittals+"/"+pack.id+"/reviews",{operation:randomUUID(),expectedRevision:1,decision:"accepted",finding:"Checked both records."});
 const recipient=(await (await owner.page.request.get(origin+base+"/transmittals")).json()).members.find(m=>m.name==="Ravi Kumar");
 const sent=await post(owner.context,base+"/transmittals",{
   operation:randomUUID(),reference:"TR-AB-02",purpose:"as_built",subject:"North pier handover",
   instruction:"Check both records.",acknowledgeBy:"2027-05-11",recipients:[recipient.id],
   source:{kind:"submittal",submittal:pack.id,packageRevision:1},
 });
 const manifestUrl=origin+base+"/transmittals/"+sent.id+"/as-built-manifest";
 const manifest=await (await field.request.get(manifestUrl)).json();
 assert.equal(manifest.files.length,2);
 await file(true);
 assert.equal((await field.request.get(manifestUrl)).status(),404);
 assert.equal((await owner.page.request.get(manifestUrl)).status(),200);
 for(const item of manifest.files)assert.equal((await field.request.get(origin+item.download)).status(),404);
 await field.reload();
 await field.getByRole("button",{name:"Work permits",exact:true}).click();
 await card.getByText("Request evidence restricted").waitFor();
 await card.getByText("Decision history (2)").click();
 await card.getByText("Issuer appointment R1").waitFor();
 await card.getByText("Controls · Supervisor review recorded").waitFor();
 assert.equal(await card.getByText(/Gate crew witness record/).count(),0);
 await file(false);
 assert.deepEqual(await (await field.request.get(manifestUrl)).json(),manifest);
 console.log("Two-file manifest and both streams blocked by one restricted filing. Manager access and restored manifest verified.");
 await field.getByRole("button",{name:"Refresh permits",exact:true}).click();
 await card.getByRole("link",{name:"Gate crew witness record · R1"}).first().waitFor();
 console.log("Field permit hides restricted request and issue evidence, retains controls and restores original link.");
}finally{await browser.close();}
