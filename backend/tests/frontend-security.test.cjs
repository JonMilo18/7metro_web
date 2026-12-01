const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
const source=name=>fs.readFileSync(path.join(__dirname,'../../',name),'utf8');
test('snapshot browser loading follows cursors, merges all tables and limits concurrent requests',async()=>{
 let active=0,maximum=0;const calls=[];
 const ctx={window:{},t:x=>x,requestImpl:async body=>{
  calls.push(body);active++;maximum=Math.max(maximum,active);await new Promise(r=>setTimeout(r,1));active--;
  return body.table==='jokalariak'?{rows:[{id_jokalaria:body.after?2:1}],next_after:body.after?null:{id_jokalaria:1}}:{rows:[],next_after:null};
 }};vm.createContext(ctx);vm.runInContext(source('paginated-data.js'),ctx);
 const result=await ctx.window.PagedData.snapshot({team_id:10});assert.deepEqual(JSON.parse(JSON.stringify(result.tables.jokalariak)),[{id_jokalaria:1},{id_jokalaria:2}]);
 assert(maximum<=4);assert(calls.every(c=>c.action==='team_snapshot_page'&&c.team_id===10));
});

function sessionContext(remember) {
 const store=new Map(),calls=[];const ctx={crypto:webcrypto,Uint8Array,TextEncoder,Date,JSON,token:'old-token',user:{id_erabiltzailea:1},navigator:{onLine:true},
  window:{addEventListener(){},AppOffline:{rememberIdentity:remember||(async()=>{})}},document:{getElementById:()=>null},
  readStore:key=>store.get(key)||'',saveLocal:(key,value)=>store.set(key,value),requestImpl:async payload=>{calls.push(payload);return{changed:true,token:'new-token'};}};
 vm.createContext(ctx);vm.runInContext(source('session-security.js'),ctx);return{ctx,store,calls};
}
test('background rotation is serialized and retains offline identity and the persistent browser token',async()=>{
 const remembered=[],{ctx,store,calls}=sessionContext(async(...args)=>remembered.push(args));
 await Promise.all([ctx.window.SessionSecurity.prepare(),ctx.window.SessionSecurity.prepare()]);
  assert.equal(ctx.window.SessionSecurity.identity(),'old-token');
 assert.equal(ctx.token,'new-token');assert.equal(store.get('7metro-supabase-token'),'new-token');assert.equal(calls.length,1);assert.equal(remembered[0][0],'new-token');
 await ctx.window.SessionSecurity.prepare();assert.equal(calls.length,1);
  store.set('7metro-session-rotation',JSON.stringify({from:createHash('sha256').update('new-token').digest('hex'),to:'other-tab-token',at:Date.now()}));
  ctx.requestImpl=async()=>({changed:false});
  await ctx.window.SessionSecurity.prepare();assert.equal(ctx.token,'other-tab-token');assert.equal(ctx.window.SessionSecurity.identity(),'old-token');
  ctx.token='another-login-token';assert.equal(ctx.window.SessionSecurity.identity(),'another-login-token');
});
test('an in-flight rotation cannot restore a session after logout',async()=>{
 let release,started;const waiting=new Promise(r=>{started=r;});
 const {ctx,store}=sessionContext(async()=>{started();await new Promise(r=>{release=r;});});
 const pending=ctx.window.SessionSecurity.prepare();await waiting;ctx.token='';release();await pending;
 assert.equal(ctx.token,'');assert.equal(store.has('7metro-supabase-token'),false);
});
