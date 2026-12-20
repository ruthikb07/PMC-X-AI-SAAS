// Run the original integration scenario independently on the disposable test server.
import {checkInformationRequests} from "../../../tests/information-requests.ts";
import {user,origin} from "../../../tests/drawing-load-fixtures.mjs";
import pg from "pg";
import assert from "node:assert/strict";
const url=new URL(process.env.DATABASE_URL);
assert.equal(url.host,"127.0.0.1:55438");
assert.match(url.pathname,/^\/cos_pilot_[0-9a-f]{16}$/);
assert.equal(url.search,"");
const db=new pg.Pool({connectionString:url.href});
async function call(path,token,body,status=body===undefined?200:201){
 const response=await fetch(origin+path,{method:body===undefined?"GET":"POST",headers:{Origin:origin,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body)});
 assert.equal(response.status,status,path+" HTTP "+response.status);
 if(response.headers.get("content-type")?.includes("json"))return response.json();
 return response.arrayBuffer();
}
async function account(){
 const u=await user();
 return {...u.user,token:u.token};
}
try{
 const a=await account(),b=await account(),c=await account();
 const co=await call("/v1/companies",a.token,{name:"RFI acceptance"});
 await checkInformationRequests(call,db,co.id,a,b,c);
 console.log("RFI scenario complete.");
}finally{await db.end()}
