const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { stripTypeScriptTypes } = require('node:module');
function entry(client) {
 let handler;
 const context={crypto:webcrypto,Uint8Array,TextEncoder,TextDecoder,btoa,Response,Request,setTimeout,clearTimeout,
  console:{info(){},warn(){},error(){}},structuredClone,createClient:()=>client,
  Deno:{env:{get:()=> 'synthetic-server-setting'},serve:fn=>{handler=fn;}}};
 const sets={exerciseEditActions:['pwa_get_exercise','pwa_update_exercise'],sessionTemplateActions:['session_template_list'],
  accountActions:['account_get'],playerStatisticsActions:['player_stats_get'],inboxActions:['inbox_count'],
  weeklyTrainingActions:['weekly_training_publish'],pushActions:['push_test'],portalActions:['portal_respond'],
  sessionDeviceActions:['session_list'],securedTeamActions:['team_invite'],securedTrainingActions:['training_share']};
 for(const [name,actions] of Object.entries(sets)) context[name]=new Set(actions);
 vm.createContext(context);
 for(const file of ['request-security.ts','api-limits.ts','category-actions.ts','sync-actions.ts','login-actions.ts','registration-actions.ts','metro-api.ts']) {
  const src=stripTypeScriptTypes(fs.readFileSync(path.join(__dirname,'..',file),'utf8'));
  vm.runInContext(src.replace(/^import .*;\r?\n/gm,'').replace(/export /g,''),context);
 }
 return handler;
}
const request=(body,authenticated=false)=>new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json','cf-connecting-ip':'192.0.2.1',
 ...(authenticated?{'x-7metro-session':'synthetic-session-token-with-43-charactersxx'}:{})},body:JSON.stringify(body)});

test('real API entry enforces authentication, shared quota and session identity for sync',async()=>{
 const calls=[];
 const client={rpc:async(name,args)=>{calls.push({name,args});
  if(name==='resolve_session') return {data:{user_id:1}};
  if(name==='consume_api_quota') return {data:{allowed:true}};
  return {error:{code:'42501',message:'private cause'}};
 }};
 const handler=entry(client);
 assert.equal((await handler(request({action:'sync',tables:{}}))).status,401);
 assert.equal(calls.length,0);
 const result=await handler(request({action:'sync',user_id:999,tables:{jokalariak:[{id_jokalaria:1,izena:'Synthetic'}]}},true));
 assert.equal(result.status,400);
 assert.deepEqual(calls.map(x=>x.name),['resolve_session','consume_api_quota','sync_authorized_rows']);
 assert.equal(calls[1].args.p_user,1);assert.equal(calls[2].args.p_user_id,1);
 assert(!(await result.text()).includes('private cause'));
 assert.equal((await handler(request(null))).status,400);
 assert.equal((await handler(request([]))).status,400);
});

test('real API entry applies auth limits to login aliases and registration with Retry-After',async()=>{
 const calls=[];
 const handler=entry({rpc:async(name,args)=>{calls.push({name,args});return name==='record_security_event'?{}:{data:{allowed:false,retry_after:123}};}});
 for(const action of [undefined,'login','unknown_login_alias','register']) {
  const result=await handler(request({action,p_usuario:' SYNTHETIC ',p_pasahitza:'synthetic-password'}));
  assert.equal(result.status,429);assert.equal(result.headers.get('retry-after'),'123');
  assert.equal((await result.json()).retry_after,123);
 }
 const attempts=calls.filter(x=>x.name==='consume_auth_attempt');
 assert.equal(attempts.length,4);assert.deepEqual(attempts.map(x=>x.args.p_action),['login','login','login','register']);
});

test('all action families stop before business SQL when the durable quota denies access',async()=>{
 for(const action of ['sync','team_snapshot_page','pwa_rate_session','friends_search','pwa_create_session','pwa_create_match',
  'pwa_update_exercise','session_template_list','account_get','player_stats_get','inbox_count',
  'weekly_training_publish','push_test','portal_respond','session_list','team_invite','training_share']) {
  const calls=[];
  const handler=entry({rpc:async(name,args)=>{
   calls.push(name);
   if(name==='resolve_session')return{data:{user_id:7}};
   if(name==='consume_api_quota'){assert.equal(args.p_user,7);assert.equal(args.p_action,action);return{data:{allowed:false,retry_after:45}};}
   assert.equal(name,'record_security_event');return{};
  }});
  const result=await handler(request({action,user_id:999,team_id:10},true));
  assert.equal(result.status,429,action);assert.equal(result.headers.get('retry-after'),'45');
  assert.deepEqual(calls,['resolve_session','consume_api_quota','record_security_event']);
 }
});

test('quota failures and malformed replies fail closed without business SQL',async()=>{
 for(const quota of [{error:{message:'private database detail'}},{data:{}},{data:{allowed:false}},{data:{allowed:false,retry_after:-1}}]) {
  const calls=[];const handler=entry({rpc:async(name)=>{calls.push(name);return name==='resolve_session'?{data:{user_id:1}}:quota;}});
  const result=await handler(request({action:'team_snapshot_page',team_id:10,table:'ariketak'},true));
  assert.equal(result.status,503);assert.deepEqual(calls,['resolve_session','consume_api_quota']);
  assert(!(await result.text()).includes('private database detail'));
 }
});

test('paged snapshots use the session identity and only proceed after the quota',async()=>{
 const calls=[];
 const handler=entry({rpc:async(name,args)=>{calls.push({name,args});
  return name==='resolve_session'?{data:{user_id:1}}:name==='consume_api_quota'?{data:{allowed:true}}:{data:{rows:[],next_after:null}};
 }});
 const result=await handler(request({action:'team_snapshot_page',team_id:10,table:'ariketak',user_id:999,after:{id_ariketa:100}},true));
 assert.equal(result.status,200);assert.deepEqual(calls.map(x=>x.name),['resolve_session','consume_api_quota','team_snapshot_page']);
 assert.equal(calls[2].args.p_user,1);assert.equal(calls[2].args.p_team,10);assert.equal(calls[2].args.p_after.id_ariketa,100);
});

test('malformed tokens and oversized requests never access the database; DB outages do not log users out',async()=>{
 let calls=0;const handler=entry({rpc:async()=>{calls++;return{error:{message:'private cause'}};}});
 for(const token of ['', 'short', 'x'.repeat(129), 'x'.repeat(42)+'!']) {
  const req=request({action:'team_snapshot_page',team_id:10,table:'ariketak'});
  req.headers.set('x-7metro-session',token);
  assert.equal((await handler(req)).status,401);
 }
 assert.equal(calls,0);
 assert.equal((await handler(request({action:'pwa_create_session',exercises:Array(1001).fill({})},true))).status,413);
 assert.equal(calls,0);
 const response=await handler(request({action:'teams_list'},true));
 assert.equal(response.status,503);assert.equal(calls,1);
 assert(!(await response.text()).includes('private cause'));
});
