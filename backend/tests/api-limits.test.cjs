const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
async function fixture() {
 const db=new PGlite();await db.exec('CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE TABLE ariketak(id integer);GRANT ALL ON ariketak TO anon,authenticated,service_role;');
 await db.exec(fs.readFileSync(path.join(__dirname,'../migrations/20261205210000_database_access_limits.sql'),'utf8'));
 return db;
}
const consume=async(db,action,user=1)=>(await db.query('SELECT consume_api_quota($1,$2) result',[user,action])).rows[0].result;

test('API quotas isolate users and workloads and leave enough capacity for the 23-table initial load',async()=>{
 const db=await fixture();try{
  for(let i=0;i<23;i++)assert.equal((await consume(db,'team_snapshot_page')).allowed,true);
  let user=10;
  for(const [action,maximum] of [['friends_search',30],['training_share',20],['sync',10],['push_test',3],['player_stats_get',20],['team_snapshot',6],['pwa_create_session',90]]) {
   user++;
   for(let i=0;i<maximum;i++)assert.equal((await consume(db,action,user)).allowed,true,action);
   const blocked=await consume(db,action,user);assert.equal(blocked.allowed,false,action);assert(blocked.retry_after>=1&&blocked.retry_after<=60);
   assert.equal((await consume(db,'team_snapshot_page',user)).allowed,true,'a specialized block must not prevent normal page reads');
   assert.equal((await consume(db,action,999)).allowed,true,'another account retains its allowance');
  }
 }finally{await db.close();}
});

test('shared quotas cannot be bypassed by switching actions and blocks do not extend the window',async()=>{
 const db=await fixture();try{
  for(let i=0;i<20;i++)assert.equal((await consume(db,i%2?'exercise_share_many':'team_invite')).allowed,true);
  assert.equal((await consume(db,'friend_add')).allowed,false);
  const before=(await db.query("SELECT window_start FROM api_request_limits WHERE user_id=1 AND bucket='share'")).rows[0].window_start;
  await consume(db,'training_share');
  assert.equal(String((await db.query("SELECT window_start FROM api_request_limits WHERE user_id=1 AND bucket='share'")).rows[0].window_start),String(before));
  await db.exec("UPDATE api_request_limits SET window_start=clock_timestamp()-interval '61 seconds' WHERE user_id=1");
  assert.equal((await consume(db,'training_share')).allowed,true);
  await db.exec("UPDATE api_request_limits SET attempts=600 WHERE user_id=1 AND bucket='total'");
  assert.equal((await consume(db,'account_get')).allowed,false);
  assert.equal((await consume(db,'team_snapshot_page')).allowed,false);
  assert.equal((await consume(db,'pwa_create_session')).allowed,false);
  assert.equal((await db.query("SELECT attempts FROM api_request_limits WHERE user_id=1 AND bucket='total'")).rows[0].attempts,601);
 }finally{await db.close();}
});

test('concurrent requests cannot overspend a quota; client roles cannot access counters or app tables',async()=>{
 const db=await fixture();try{
  const results=await Promise.all(Array.from({length:12},()=>consume(db,'push_test')));
  assert.equal(results.filter(x=>x.allowed).length,3);
  const privileges=(await db.query("SELECT has_function_privilege('anon','consume_api_quota(integer,text)','execute') a,has_function_privilege('authenticated','consume_api_quota(integer,text)','execute') b,has_function_privilege('service_role','consume_api_quota(integer,text)','execute') c,has_table_privilege('anon','api_request_limits','select') d,has_table_privilege('anon','ariketak','select') e,has_table_privilege('service_role','ariketak','select') f")).rows[0];
  assert.deepEqual(privileges,{a:false,b:false,c:true,d:false,e:false,f:true});
  for(const [user,action] of [[null,'sync'],[0,'sync'],[1,null],[1,'invalid-action'],[1,'x'.repeat(61)]])await assert.rejects(consume(db,action,user),e=>e.code==='22023');
  const settings=(await db.query("SELECT rolconfig FROM pg_roles WHERE rolname='service_role'")).rows[0].rolconfig;
  assert(settings.includes('statement_timeout=8s'));assert(settings.includes('lock_timeout=3s'));
 }finally{await db.close();}
});
