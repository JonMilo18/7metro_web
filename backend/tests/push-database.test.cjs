const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');const {securityDb}=require('./helpers/security-db.cjs');
test('push database transport admits only the three worker operations and redacts connection failures',async()=>{
 const ctx={};vm.createContext(ctx);vm.runInContext(stripTypeScriptTypes(fs.readFileSync(path.join(__dirname,'../push-database.ts'),'utf8')).replace(/export /g,'')+'\nthis.adapter=pushDatabase;',ctx);
 const calls=[],client=ctx.adapter(async(query,values)=>{calls.push({query,values});return[{data:[]}];});
 await client.rpc('push_claim',{p_limit:20});assert(calls[0].query.includes('$1::integer'));assert.equal(calls[0].values[0],20);
 for(const name of ['team_security_action','__proto__','constructor']) assert.equal((await client.rpc(name,{})).error.code,'42501');
 assert.equal(calls.length,1);
 const failed=await ctx.adapter(async()=>{throw Error('postgres://private-password@private-host');}).rpc('push_claim',{p_limit:20});
 assert(!JSON.stringify(failed).includes('private-password'));
});
test('worker database role can execute its queue functions but cannot read users or call team administration',async()=>{
 const db=await securityDb();try{
  await db.exec(`CREATE FUNCTION push_claim(integer) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$SELECT '[]'::jsonb$$;
   CREATE FUNCTION push_finish(bigint,uuid,integer) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$SELECT NULL::void$$;
   CREATE FUNCTION push_consume_wake(uuid,bigint) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$SELECT false$$;
   REVOKE ALL ON FUNCTION push_claim(integer),push_finish(bigint,uuid,integer),push_consume_wake(uuid,bigint) FROM PUBLIC,anon,authenticated;`);
  await db.exec(fs.readFileSync(path.join(__dirname,'../migrations/20261201164000_push_runtime_role.sql'),'utf8'));
  const permissions=(await db.query("SELECT has_table_privilege('metro_push_runtime','erabiltzaileak','select') users,has_function_privilege('metro_push_runtime','team_security_action(integer,text,jsonb)','execute') teams,has_function_privilege('metro_push_runtime','push_claim(integer)','execute') queue")).rows[0];
  assert.deepEqual(permissions,{users:false,teams:false,queue:true});
  await db.exec('SET ROLE metro_push_runtime');await assert.rejects(db.exec('SELECT * FROM erabiltzaileak'),{code:'42501'});
  assert.deepEqual((await db.query('SELECT public.push_claim(20) jobs')).rows[0].jobs,[]);
  await assert.rejects(db.exec("SELECT public.team_security_action(1,'team_delete','{}')"),{code:'42501'});
 }finally{await db.close();}
});
