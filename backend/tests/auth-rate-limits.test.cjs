const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto, createHash } = require('node:crypto');
const { stripTypeScriptTypes } = require('node:module');
const { PGlite } = require('@electric-sql/pglite');
const digest = value => createHash('sha256').update(value).digest('hex');
async function fixture() {
 const db=new PGlite();await db.exec('CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;');
 await db.exec(fs.readFileSync(path.join(__dirname,'../migrations/20261201141000_auth_rate_limits.sql'),'utf8'));
 await db.exec(fs.readFileSync(path.join(__dirname,'../migrations/20261205211500_auth_limit_short_circuit.sql'),'utf8'));
 return db;
}
const consume=async(db,account='coach',network='address',action='login')=>(await db.query('SELECT consume_auth_attempt($1,$2,$3) result',[digest(account),digest(network),action])).rows[0].result;
const respond=(status,body)=>({status,body});
function gateway(){
 const context={crypto:webcrypto,Uint8Array,TextEncoder,btoa,console};vm.createContext(context);
 const src=stripTypeScriptTypes(fs.readFileSync(path.join(__dirname,'../login-actions.ts'),'utf8'));
 vm.runInContext(src.replace(/^import .*;\r?\n/gm,'').replace(/export /g,'')+'\nthis.login=login;this.limit=checkAuthRateLimit;',context);return context;
}

test('authentication counters enforce account and network limits, expire without extending blocks and isolate registration',async()=>{
 const db=await fixture();try{
  for(let i=0;i<10;i++) assert.equal((await consume(db,'coach','rotating-'+i)).allowed,true);
  const blocked=await consume(db,'coach','new-address');assert.equal(blocked.allowed,false);assert(blocked.retry_after>0&&blocked.retry_after<=900);
  assert.equal((await consume(db,'another-account','new-address')).allowed,true);
  const start=(await db.query("SELECT window_start FROM auth_attempt_limits WHERE scope='login:account' AND subject_hash=$1",[digest('coach')])).rows[0].window_start;
  await consume(db,'coach','another-address');
  assert.equal(String((await db.query("SELECT window_start FROM auth_attempt_limits WHERE scope='login:account' AND subject_hash=$1",[digest('coach')])).rows[0].window_start),String(start));
  for(let i=0;i<5;i++) assert.equal((await consume(db,'coach','registration','register')).allowed,true);
  assert.equal((await consume(db,'coach','registration','register')).allowed,false);
  // Distinct accounts still share a network bucket.
  for(let i=0;i<100;i++) assert.equal((await consume(db,'unique-'+i,'shared-address')).allowed,true);
  assert.equal((await consume(db,'unique-over-limit','shared-address')).allowed,false);
  await db.exec("UPDATE auth_attempt_limits SET window_start=clock_timestamp()-interval '16 minutes'");
  assert.equal((await consume(db)).allowed,true);
  assert.equal((await db.query("SELECT attempts FROM auth_attempt_limits WHERE scope='login:account' AND subject_hash=$1",[digest('coach')])).rows[0].attempts,1);
  assert.deepEqual((await db.query("SELECT has_function_privilege('anon','consume_auth_attempt(text,text,text)','execute') a,has_function_privilege('authenticated','consume_auth_attempt(text,text,text)','execute') b,has_function_privilege('service_role','consume_auth_attempt(text,text,text)','execute') c,has_table_privilege('anon','auth_attempt_limits','select') d")).rows[0],{a:false,b:false,c:true,d:false});
 }finally{await db.close();}
});

test('login consumes an atomic attempt before checking a password; changed headers cannot bypass the account limit',async()=>{
 const db=await fixture();try{
  const api=gateway();let verified=0;
  const client={rpc:async(name,args)=>{
   if(name==='consume_auth_attempt') return {data:(await db.query('SELECT consume_auth_attempt($1,$2,$3) result',[args.p_account_hash,args.p_network_hash,args.p_action])).rows[0].result};
   assert.equal(name,'verificar_login_7metro');verified++;return {data:false};
  }};
  for(let i=0;i<11;i++) {
   const result=await api.login({p_usuario:i%2?' COACH ':'coach',p_pasahitza:'synthetic-wrong-password'},client,respond,
    new Request('https://example.test',{headers:{'x-forwarded-for':'192.0.2.'+i}}));
   assert.equal(result.status,i<10?401:429);
  }
  assert.equal(verified,10);
  const stored=(await db.query('SELECT subject_hash FROM auth_attempt_limits')).rows;
  assert(stored.every(row=>/^[0-9a-f]{64}$/.test(row.subject_hash)));
  assert(!JSON.stringify(stored).includes('synthetic-wrong-password'));
 }finally{await db.close();}
});

test('limiter failures and blocked attempts never proceed to password verification or session creation',async()=>{
 const api=gateway();
 for(const [result,status] of [[{error:{message:'private database detail'}},503],[{data:{allowed:false,retry_after:50}},429],[{data:{}},503]]) {
  let count=0;
  const client={rpc:async(name)=>{count++;assert.equal(name,'consume_auth_attempt');return result;}};
  const response=await api.login({p_usuario:'coach',p_pasahitza:'synthetic-password'},client,respond);
  assert.equal(response.status,status);assert.equal(count,1);assert(!JSON.stringify(response).includes('private database detail'));
 }
});

test('blocked authentication attempts cannot grow account/network counters by rotating request data',async()=>{
 const db=await fixture();try{
  for(let i=0;i<10;i++)await consume(db,'blocked-account','network');
  for(let i=0;i<20;i++)assert.equal((await consume(db,'blocked-account','rotating-network-'+i)).allowed,false);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM auth_attempt_limits WHERE scope='login:network'")).rows[0].n,1);
  await db.exec("UPDATE auth_attempt_limits SET attempts=20000 WHERE scope='login:global'");
  const before=(await db.query('SELECT count(*)::int AS n FROM auth_attempt_limits')).rows[0].n;
  for(let i=0;i<20;i++)assert.equal((await consume(db,'rotating-account-'+i,'other-network-'+i)).allowed,false);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM auth_attempt_limits')).rows[0].n,before);
  assert.equal((await consume(db,'sensitive-account','network','sensitive')).allowed,true);
 }finally{await db.close();}
});
