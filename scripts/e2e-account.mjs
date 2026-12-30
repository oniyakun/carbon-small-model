// Use a test Supabase project with all migrations applied. No email is delivered.
// Stub only the mail provider. Auth, chat storage and account binding use the real APIs.
import {createServer} from "node:http";
import {randomUUID,randomBytes} from "node:crypto";
import {chromium, expect} from "@playwright/test";
import {createClient} from "@supabase/supabase-js";
import assert from "node:assert/strict";

process.env.NODE_ENV="production";
process.env.RESEND_API_KEY="re_local_test_transport";
process.env.MAIL_FROM="notice@mail.chathuman.lol";
process.env.MAIL_PROVIDER="resend";
const email="csm-e2e-"+randomUUID()+"@example.com";
const password=randomBytes(16).toString("base64url");
const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
let createdUser;
const outgoing=[];
const network=globalThis.fetch.bind(globalThis);
globalThis.fetch=async (input,init)=>{
 const url=typeof input==='string'?input:input.url??String(input);
 if(url.startsWith("https://api.resend.com/")){
   const r=new Request(input,init);
   const body=await r.json();
   if(body.to[0]!==email) return Response.json({error:"test recipients only"},{status:403});
   outgoing.push(body);return Response.json({id:randomUUID()});
 }
 const response=await network(input,init);
 if(url.startsWith(process.env.NEXT_PUBLIC_SUPABASE_URL + '/auth/v1/admin/generate_link') && response.ok) {
   const user = await response.clone().json();
   if (user.email===email && user.id) createdUser = user.id;
 }
 return response;
};
const next=(await import("next")).default;
const base='http://localhost:3197';
const app=next({dev:false,hostname:'localhost',port:3197,dir:process.cwd()});
const server=createServer(app.getRequestHandler());
await app.prepare();
await new Promise(r=>server.listen(3197,'127.0.0.1',r));
const browser=await chromium.launch({
  executablePath: process.env.E2E_BROWSER || (process.platform==="win32" ? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" : undefined),
  headless:true,
});
const identities=new Set();
let stage="starting";
const account=async (c,id,body,expected=200)=>{
 const res=await c.request.post(base+"/api/account",{data:body,headers:{"Origin":base,"x-csm-device":id}});
 if(res.status()!==expected)console.log("Unexpected",body.action,res.status(),(await res.json().catch(()=>({}))).error?.slice(0,90));
 assert.equal(res.status(),expected);return res.json()
}
async function state(c,initial=false){
 const r=await c.request.get(base+'/api/state');
 if(!r.ok())console.log('State failure',r.status());
 assert.equal(r.status(),200);
 const s=await r.json();if(initial) identities.add(s.device.id);return s;
}
async function act(c,op,payload,expected=200){
 const r=await c.request.post(base+"/api/action",{data:{action:op,payload}});assert.equal(r.status(),expected);return (await r.json()).data
}
const close=async()=>{
 await browser.close();
 if (createdUser) {
   const {error}=await db.auth.admin.deleteUser(createdUser);
   if(error) throw new Error("Test identity cleanup failed");
 }
 for(const id of identities)await db.from("devices").delete().eq("id",id).throwOnError();
 console.log("PASS temporary identity cleanup");
 server.closeAllConnections();server.close();await app.close();
};
try{
 const a=await browser.newContext({serviceWorkers:'block',reducedMotion:"reduce",viewport:{width:1240,height:820}});
 const b=await browser.newContext({serviceWorkers:'block',reducedMotion:"reduce",viewport:{width:390,height:844}});
 const owner=await browser.newContext({serviceWorkers:'block'});
 stage="new visitor";
 const A=(await state(a,true)).device, B=(await state(b,true)).device, O=(await state(owner,true)).device;
 assert(A.login_code);
 for (const guest of [A,B,O]) assert.equal(guest.credits,20);
 // Simulate a returning visitor whose balance is below the initial grant.
 const remaining=await db.rpc("spend_credits",{p_device:A.id,p_amount:13,p_reason:"test_spend",p_ref:null}).throwOnError();
 assert.equal(remaining.data,7);
 assert.equal((await state(a)).device.credits,7);
 const room=randomUUID(),project=randomUUID(),thread=randomUUID();
 await db.from("rooms").insert({id:room,title:"测试记录",device_id:A.id}).throwOnError();
 await db.from("questions").insert(Array.from({length:65},(_,i)=>({text:"跨设备记录 "+(i+1),status:"expired",room_id:room,device_id:A.id,created_at:new Date(Date.now()-(66-i)*60000).toISOString()}))).throwOnError();
 await act(a,'set_name',{name:"山间测试员"});
 const page=await a.newPage(); page.setDefaultTimeout(18000);
 await page.goto(base);
 const button=(p,name)=>p.getByRole('button',{name,exact:true});
 await page.getByText("我来问",{exact:true}).first().waitFor({state:'attached'});
 await page.getByText("把记录带走",{exact:true}).waitFor();

 await page.locator('.gate-modal input[type=checkbox]').check();
 await button(page,'继续').click();
 await page.getByText("在开始之前",{exact:true}).waitFor();
 await page.locator('.gate-modal input[type=checkbox]').last().check();
 await button(page,"同意并开始").click();
 await button(page,"使用帮助").click();
 await page.getByRole("heading",{name:"使用帮助"}).waitFor();
 await page.getByText("算力怎么花？",{exact:true}).click();
 await expect(page.getByText("新访客有 20 算力。普通文字提问",{exact:false})).toBeVisible();

 stage="registration";
 await button(page,"登录 / 注册").click();
 await page.getByLabel("邮箱",{exact:true}).waitFor();

 await page.getByLabel("邮箱",{exact:true}).fill(email);
 const sent=page.waitForResponse(r=>r.url().endsWith('/api/account'));
 await button(page,"获取验证码").click();
 const reg=await sent;if(!reg.ok())console.log('send http',reg.status(),(await reg.json()).error?.slice(0,72));
 assert(reg.ok());assert.equal(outgoing.length,1);assert(createdUser);
 const sendTs=Date.now();
 const code=outgoing[0].text.match(/\b\d{6,10}\b/)[0];
 assert(outgoing[0].to[0]===email);
 await account(b,B.id,{action:"verify",purpose:"register",email,code,password},400);
 await page.getByLabel("邮箱验证码",{exact:true}).fill(code);
 await page.locator("#account-password").fill(password);
 await page.getByRole("checkbox",{name:/有人指定我回答/}).check();
 const registered=page.waitForResponse(r=>r.url().endsWith('/api/account'));
 await button(page,"注册并绑定记录").click();
 const verify=await registered;
 if(!verify.ok())console.log("Verify http",verify.status(),(await verify.json()).error?.slice(0,80));
 assert(verify.ok());
 await page.waitForURL("**/#help");
 await page.waitForTimeout(320);
 const main=await state(a); assert.equal(main.device.id,A.id);assert.equal(main.device.credits,7);
 assert(main.device.account.reminders);assert.equal(main.device.login_code,null);
 assert(!JSON.stringify(main).includes(email));
 await act(b,'login_code',{code:A.login_code},404);
 console.log("PASS onboarding, guide, register, original history retained, wrong browser denied, transfer revoked");
 stage="cross-device";
 await account(b,B.id,{action:"login",email,password});
 const linked=await state(b);
 assert.equal(linked.device.credits,7);
 assert.equal(linked.device.id,A.id);assert(linked.moreQuestions);assert.equal(linked.questions.length,60);
 const old=await act(b,"older_questions",{cursor:linked.questions.at(-1).id});
 assert.equal(old.questions.length,5);assert.equal(old.questions.at(-1).text,"跨设备记录 1");assert(!old.more);
 await act(b,"generate_login_code",{},403);
 await b.addInitScript(()=>{localStorage.setItem("csm_age13","1");localStorage.setItem("csm_rules_ok","1")});
 const mobile=await b.newPage();
 await mobile.goto(base+'/#settings');
 await mobile.getByRole('switch',{name:"新委托邮件提醒"}).waitFor({timeout:20000});

 await mobile.close();
 console.log("PASS sign in from second browser, 65/65 historical questions and settings");
 stage="mail";
 await db.from('projects').insert({id:project,title:'测试用私有项目',owner_device_id:O.id,worker_device_id:A.id}).throwOnError();
 await db.from('project_threads').insert({id:thread,project_id:project,created_by:O.id}).throwOnError();
 await act(owner,'project_send',{projectId:project,threadId:thread,text:"保密信息测试",preference:'voice'});
 await expect.poll(()=>outgoing.length,{timeout:12000}).toBe(2);
 const note=outgoing[1]; assert(!JSON.stringify(note).includes("保密信息测试"));assert(note.text.includes("#commissions"));
 await act(owner,'project_send',{projectId:project,threadId:thread,text:"第二份委托",preference:'any'});
 const token=note.text.split('unsubscribe#')[1]?.trim();
 assert(token?.length===36);await account(owner,O.id,{action:"unsubscribe",token});
 assert(!(await state(a)).device.account.reminders);
 assert.equal(outgoing.length,2);
 console.log("PASS opt-in, private commission delivery handoff, body privacy, dedupe and unsubscribe");
 stage="guest restore";
 await account(b,A.id,{action:'logout'});
 assert.equal((await state(b)).device.id,B.id);
 assert.equal((await state(a)).device.id,A.id);
 console.log("PASS guest preserved and other session still active");
 stage="recovery";
 const wait=Math.max(0,61000-(Date.now()-sendTs));
 if(wait){console.log('Testing during normal 60-second resend cooldown');await new Promise(r=>setTimeout(r,wait))}
 await account(b,B.id,{action:'send',purpose:'reset',email});
 const reset=outgoing.at(-1).text.match(/\b\d{6,10}\b/)[0];
 const fresh=randomBytes(18).toString("base64url");
 await account(b,B.id,{action:'verify',purpose:'reset',email,code:reset,password:fresh});
 assert.equal((await state(b)).device.id,A.id);
 const other=await state(a,true);assert(!other.device.account);assert.notEqual(other.device.id,A.id);
 await account(b,A.id,{action:'logout_all'});assert.equal((await state(b)).device.id,B.id);
 await account(b,B.id,{action:'login',email,password},400);
 await account(b,B.id,{action:'login',email,password:fresh});
 console.log("PASS recovery expires old sessions, old password refused, new password works");
 }catch(e) {
  console.error("Failed account check",stage,e.name,e.code??"");
  process.exitCode=1;
}
finally{await close();process.exit(process.exitCode||0)}
