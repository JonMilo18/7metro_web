const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { stripTypeScriptTypes } = require('node:module');
function entry(client) {
 let handler;const logs=[];const log=(...args)=>logs.push(args.join(' '));
 const context={crypto:webcrypto,Uint8Array,TextEncoder,TextDecoder,setTimeout,clearTimeout,btoa,Response,Request,console:{info:log,warn:log,error:log},structuredClone,
  createClient:()=>client,Deno:{env:{get:()=> 'synthetic-server-setting'},serve:fn=>{handler=fn;}}};
 for(const name of ['exerciseEditActions','sessionTemplateActions','accountActions','playerStatisticsActions',
  'inboxActions','weeklyTrainingActions','pushActions','portalActions']) context[name]=new Set();
 vm.createContext(context);
 for(const file of ['category-actions.ts','sync-actions.ts','login-actions.ts','account-actions.ts','request-security.ts','session-devices.ts','team-security-actions.ts','metro-api.ts']) {
  const src=stripTypeScriptTypes(fs.readFileSync(path.join(__dirname,'..',file),'utf8'));
  vm.runInContext(src.replace(/^import .*;\r?\n/gm,'').replace(/export /g,''),context);
 }
 handler.logs=logs;return handler;
}
const request=(body,authenticated=false)=>new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json',
 ...(authenticated?{'x-7metro-session':'synthetic-session'}:{})},body:JSON.stringify(body)});

test('real API entry enforces authentication and uses session identity for the authorized sync RPC',async()=>{
 const calls=[];
 const client={from(table){assert.equal(table,'api_sessions');return{select(){return this;},eq(){return this;},gt(){return this;},maybeSingle:async()=>({data:{user_id:1}})};},
  rpc:async(name,args)=>{
   if(name==='resolve_session')return{data:{user_id:1}};
   if(name==='consume_api_quota')return{data:{allowed:true}};
   if(name==='record_security_event')return{};
   calls.push({name,args});return{error:{code:'42501',message:'private cause'}};
  }};
 const handler=entry(client);
 assert.equal((await handler(request({action:'sync',tables:{}}))).status,401);
 const result=await handler(request({action:'sync',user_id:999,tables:{jokalariak:[{id_jokalaria:1,izena:'Synthetic'}]}},true));
 assert.equal(result.status,400);assert.equal(calls.length,1);assert.equal(calls[0].name,'sync_authorized_rows');assert.equal(calls[0].args.p_user_id,1);
 assert(!(await result.text()).includes('private cause'));
 assert.equal((await handler(request(null))).status,400);
 assert.equal((await handler(request([]))).status,400);
});

test('real API entry applies rate limits to login aliases and registration and returns Retry-After',async()=>{
 const calls=[];
 const handler=entry({rpc:async(name,args)=>{if(name==='record_security_event')return{};calls.push({name,args});assert.equal(name,'consume_auth_attempt');return{data:{allowed:false,retry_after:123}};}});
 for(const action of [undefined,'login','unknown_login_alias','register']) {
  const result=await handler(request({action,p_usuario:' SYNTHETIC ',p_pasahitza:'synthetic-password'}));
  assert.equal(result.status,429);assert.equal(result.headers.get('retry-after'),'123');
  assert.equal((await result.json()).retry_after,123);
  assert.equal(calls.at(-1).args.p_action,action==='register'?'register':'login');
 }
 assert.equal(calls.length,4);
 assert(!handler.logs.join(' ').includes('synthetic-password'));
});

test('authenticated password confirmations use the stable account ID budget and safe audit events',async()=>{
 const calls=[];
 const handler=entry({rpc:async(name,args)=>{
  calls.push({name,args});
  if(name==='resolve_session')return{data:{user_id:7}};
  if(name==='consume_api_quota')return{data:{allowed:true}};
  if(name==='record_security_event')return{};
  assert.equal(name,'consume_auth_attempt');return{data:{allowed:false,retry_after:30}};
 }});
 for(const action of ['account_update','account_delete']) assert.equal((await handler(request({action,username:'forged-name',current_password:'private-password'},true))).status,429);
 const budgets=calls.filter(c=>c.name==='consume_auth_attempt');assert.equal(budgets.length,2);
 assert.equal(budgets[0].args.p_account_hash,budgets[1].args.p_account_hash);assert.equal(budgets[0].args.p_action,'sensitive');
 assert(!JSON.stringify(calls).includes('private-password'));
});
