const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { stripTypeScriptTypes } = require('node:module');
function entry(client) {
 let handler;
 const context={crypto:webcrypto,Uint8Array,TextEncoder,btoa,Response,Request,console,structuredClone,
  createClient:()=>client,Deno:{env:{get:()=> 'synthetic-server-setting'},serve:fn=>{handler=fn;}}};
 for(const name of ['exerciseEditActions','sessionTemplateActions','accountActions','playerStatisticsActions',
  'inboxActions','weeklyTrainingActions','pushActions','portalActions']) context[name]=new Set();
 vm.createContext(context);
 for(const file of ['category-actions.ts','sync-actions.ts','login-actions.ts','metro-api.ts']) {
  const src=stripTypeScriptTypes(fs.readFileSync(path.join(__dirname,'..',file),'utf8'));
  vm.runInContext(src.replace(/^import .*;\r?\n/gm,'').replace(/export /g,''),context);
 }
 return handler;
}
const request=(body,authenticated=false)=>new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json',
 ...(authenticated?{'x-7metro-session':'synthetic-session'}:{})},body:JSON.stringify(body)});

test('real API entry enforces authentication and uses session identity for the authorized sync RPC',async()=>{
 const calls=[];
 const client={from(table){assert.equal(table,'api_sessions');return{select(){return this;},eq(){return this;},gt(){return this;},maybeSingle:async()=>({data:{user_id:1}})};},
  rpc:async(name,args)=>{calls.push({name,args});return{error:{code:'42501',message:'private cause'}};}};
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
 const handler=entry({rpc:async(name,args)=>{calls.push({name,args});assert.equal(name,'consume_auth_attempt');return{data:{allowed:false,retry_after:123}};}});
 for(const action of [undefined,'login','unknown-login-alias','register']) {
  const result=await handler(request({action,p_usuario:' SYNTHETIC ',p_pasahitza:'synthetic-password'}));
  assert.equal(result.status,429);assert.equal(result.headers.get('retry-after'),'123');
  assert.equal((await result.json()).retry_after,123);
  assert.equal(calls.at(-1).args.p_action,action==='register'?'register':'login');
 }
 assert.equal(calls.length,4);
});


test('paged snapshots require a session and pass authenticated identity rather than a supplied user ID',async()=>{
 const calls=[];
 const client={from(table){assert.equal(table,'api_sessions');return{select(){return this;},eq(){return this;},gt(){return this;},maybeSingle:async()=>({data:{user_id:1}})};},
  rpc:async(name,args)=>{calls.push({name,args});return{data:{rows:[],next_after:null}};}};
 const handler=entry(client);
 assert.equal((await handler(request({action:'team_snapshot_page',team_id:10,table:'ariketak'}))).status,401);
 const result=await handler(request({action:'team_snapshot_page',team_id:10,table:'ariketak',user_id:999,after:{id_ariketa:100}},true));
 assert.equal(result.status,200);assert.equal(calls.length,1);assert.equal(calls[0].name,'team_snapshot_page');
 assert.equal(calls[0].args.p_user,1);assert.equal(calls[0].args.p_team,10);assert.equal(calls[0].args.p_after.id_ariketa,100);
 assert.equal((await handler(request({action:'team_snapshot_page',team_id:0,table:'ariketak'},true))).status,400);
});
