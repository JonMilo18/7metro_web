const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto, createHash } = require('node:crypto');
const { stripTypeScriptTypes } = require('node:module');
const { PGlite } = require('@electric-sql/pglite');
const hash = value => createHash('sha256').update(value).digest('hex');
const sql = name => fs.readFileSync(path.join(__dirname, '../migrations', name), 'utf8');
async function fixture() {
 const db=new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
 CREATE TABLE registration_test_accounts(username text PRIMARY KEY);
 CREATE FUNCTION registrar_usuario_7metro(p_usuario text,p_pasahitza text) RETURNS boolean LANGUAGE plpgsql AS $$
 BEGIN
  INSERT INTO registration_test_accounts VALUES(lower(trim(p_usuario))) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_pasahitza='fail-after-create' THEN RAISE EXCEPTION 'synthetic database error'; END IF;
  RETURN true;
 END $$;`);
 await db.exec(sql('20261201141000_auth_rate_limits.sql'));
 await db.exec(sql('20261205211500_auth_limit_short_circuit.sql'));
 await db.exec(sql('20261205220000_registration_ip_limit.sql'));
 return db;
}
const create=async(db,name,ip='test-ip',password='synthetic-password')=>(await db.query('SELECT register_account_limited($1,$2,$3) result',[name,password,hash(ip)])).rows[0].result;
function gateway() {
 const context={crypto:webcrypto,Uint8Array,TextEncoder,Request,URL,console};vm.createContext(context);
 for(const name of ['login-actions.ts','registration-actions.ts']) {
  const src=stripTypeScriptTypes(fs.readFileSync(path.join(__dirname,'..',name),'utf8'));
  vm.runInContext(src.replace(/^import .*;\r?\n/gm,'').replace(/export /g,''),context);
 }
 vm.runInContext('this.register=registerAccount;this.ip=registrationIp;',context);return context;
}
const request=(headers={})=>new Request('https://example.test',{headers});
const respond=(status,body)=>({status,body});

test('only two accounts can be created per IP; parallel attempts and other IPs are handled independently',async()=>{
 const db=await fixture();try{
  const results=await Promise.all(Array.from({length:8},(_,i)=>create(db,'coach-'+i)));
  assert.equal(results.filter(r=>r.created).length,2);
  assert(results.filter(r=>!r.created).every(r=>r.reason==='rate_limit'&&r.retry_after>=1&&r.retry_after<=60));
  assert.equal((await db.query('SELECT count(*)::int AS n FROM registration_test_accounts')).rows[0].n,2);
  assert.equal((await create(db,'another-ip-account','other-ip')).created,true);
  const before=(await db.query('SELECT successes,updated_at FROM registration_ip_limits WHERE ip_hash=$1',[hash('test-ip')])).rows[0];
  await create(db,'blocked-again');
  assert.deepEqual((await db.query('SELECT successes,updated_at FROM registration_ip_limits WHERE ip_hash=$1',[hash('test-ip')])).rows[0],before,'blocked attempts must not extend the window');
 }finally{await db.close();}
});

test('the quota uses a rolling 60-second window rather than permitting bursts across a minute boundary',async()=>{
 const db=await fixture();try{
  await create(db,'first');await create(db,'second');
  await db.query("UPDATE registration_ip_limits SET successes=ARRAY[clock_timestamp()-interval '59 seconds',clock_timestamp()-interval '30 seconds'] WHERE ip_hash=$1",[hash('test-ip')]);
  const blocked=await create(db,'third');assert.equal(blocked.created,false);assert(blocked.retry_after<=2);
  await db.query("UPDATE registration_ip_limits SET successes=ARRAY[clock_timestamp()-interval '61 seconds',clock_timestamp()-interval '30 seconds'] WHERE ip_hash=$1",[hash('test-ip')]);
  assert.equal((await create(db,'third')).created,true);
  const next=await create(db,'fourth');assert.equal(next.created,false);assert(next.retry_after<=31);
 }finally{await db.close();}
});

test('duplicate usernames do not consume successful-account slots; database errors roll back both the account and quota',async()=>{
 const db=await fixture();try{
  assert.equal((await create(db,' Coach ')).created,true);
  assert.equal((await create(db,'coach')).reason,'username_exists');
  await assert.rejects(create(db,'failed-create','test-ip','fail-after-create'),/synthetic database error/);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM registration_test_accounts WHERE username='failed-create'")).rows[0].n,0);
  assert.equal((await db.query('SELECT cardinality(successes) n FROM registration_ip_limits WHERE ip_hash=$1',[hash('test-ip')])).rows[0].n,1);
  assert.equal((await create(db,'second')).created,true);
  assert.equal((await create(db,'third')).created,false);
  assert.deepEqual((await db.query("SELECT has_table_privilege('anon','registration_ip_limits','select') a,has_table_privilege('authenticated','registration_ip_limits','insert') b,has_function_privilege('anon','register_account_limited(text,text,text)','execute') c,has_function_privilege('service_role','register_account_limited(text,text,text)','execute') d")).rows[0],{a:false,b:false,c:false,d:true});
 }finally{await db.close();}
});

test('registration takes a canonical ingress IP and never falls back to caller-supplied forwarding headers',()=>{
 const api=gateway();
 for(const [input,expected] of [['192.0.2.1','192.0.2.1'],['2001:0DB8:0:0:0:0:0:1','2001:db8::1'],['::ffff:192.0.2.1','192.0.2.1'],['::ffff:c000:201','192.0.2.1']]) {
  assert.equal(api.ip(request({'cf-connecting-ip':input,'x-forwarded-for':'203.0.113.99'})),expected);
 }
 for(const input of ['', 'example.test', '300.0.0.1','192.0.2.1, 198.51.100.1','127.0.0.1:99','2001:db8::1%test'])assert.equal(api.ip(request({'cf-connecting-ip':input})),null);
 assert.equal(api.ip(request({'x-forwarded-for':'192.0.2.1','x-real-ip':'192.0.2.1'})),null);
});

test('the registration gateway counts successful creations under the trusted IP even if names and X-Forwarded-For change',async()=>{
 const db=await fixture();try{
  const api=gateway(),calls=[];
  const client={rpc:async(name,args)=>{
   calls.push({name,args});
   if(name==='consume_auth_attempt') return {data:(await db.query('SELECT consume_auth_attempt($1,$2,$3) result',[args.p_account_hash,args.p_network_hash,args.p_action])).rows[0].result};
   assert.equal(name,'register_account_limited');
   return {data:(await db.query('SELECT register_account_limited($1,$2,$3) result',[args.p_username,args.p_password,args.p_ip_hash])).rows[0].result};
  }};
  for(let i=0;i<3;i++) {
   const result=await api.register({p_usuario:'coach-'+i,p_pasahitza:'synthetic-password',ip:'forged-ip',ip_hash:'forged-hash'},client,
    request({'cf-connecting-ip':'192.0.2.1','x-forwarded-for':'198.51.100.'+i}),respond);
   assert.equal(result.status,i<2?201:429);if(i===2)assert(result.body.retry_after>=1&&result.body.retry_after<=60);
  }
  assert(calls.filter(c=>c.name==='consume_auth_attempt').every(c=>c.args.p_network_hash===hash('192.0.2.1')));
  assert(calls.filter(c=>c.name==='register_account_limited').every(c=>c.args.p_ip_hash===hash('192.0.2.1')));
  assert.equal((await db.query('SELECT count(*)::int AS n FROM registration_test_accounts')).rows[0].n,2);
 }finally{await db.close();}
});

test('missing IPs, failed limiters and malformed RPC replies fail closed without account creation',async()=>{
 const api=gateway(),payload={p_usuario:'coach',p_pasahitza:'synthetic-password'};let calls=0;
 assert.equal((await api.register(payload,{rpc:async()=>{calls++;}},request({'x-forwarded-for':'192.0.2.1'}),respond)).status,503);assert.equal(calls,0);
 for(const reply of [{error:{message:'private database details'}},{data:{}},{data:{created:false,reason:'rate_limit',retry_after:0}}]) {
  const response=await api.register(payload,{rpc:async name=>name==='consume_auth_attempt'?{data:{allowed:true}}:reply},request({'cf-connecting-ip':'192.0.2.1'}),respond);
  assert.equal(response.status,503);assert(!JSON.stringify(response).includes('private database details'));
 }
 const response=await api.register(payload,{rpc:async name=>{assert.equal(name,'consume_auth_attempt');return{data:{allowed:false,retry_after:123}};}},request({'cf-connecting-ip':'192.0.2.1'}),respond);
 assert.equal(response.status,429);assert.equal(response.body.retry_after,123);
});
