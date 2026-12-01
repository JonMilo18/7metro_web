const {test}=require('node:test'),assert=require('node:assert/strict');
const {securityDb}=require('./helpers/security-db.cjs');
const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);
const action=async(db,hash,mode,data={})=>(await db.query('SELECT session_device_action($1,$2,$3) result',[hash,mode,JSON.stringify(data)])).rows[0].result;
test('session devices rotate without expiring persistent logins, preserve push bindings and cover concurrent retry aliases',async()=>{
 const db=await securityDb(['20261201162000_session_devices.sql']);try{
  await db.query("INSERT INTO api_sessions(token_hash,user_id,expires_at,device_label) VALUES($1,1,'Infinity','Chrome'),($2,1,'Infinity','Phone'),($3,2,'Infinity','Other user')",[a,b,c]);
  await db.exec("UPDATE erabiltzaileak SET pasahitza='synthetic-current-password' WHERE id_erabiltzailea=1");
  await db.query("INSERT INTO push_subscriptions(user_id,session_hash,binding) VALUES(1,$1,'unchanged-device-binding')",[a]);
  const sessions=(await action(db,a,'session_list')).sessions;assert.equal(sessions.length,2);assert.equal(sessions.filter(s=>s.current).length,1);
  assert(!JSON.stringify(sessions).includes(a));
  const successor='d'.repeat(64);
  assert.equal((await action(db,a,'session_rotate',{new_hash:successor})).changed,true);
  assert.equal((await action(db,a,'session_rotate',{new_hash:successor})).changed,true);
  assert.equal((await action(db,successor,'session_rotate',{new_hash:'e'.repeat(64)})).changed,false);
  assert.deepEqual((await db.query('SELECT session_hash,binding FROM push_subscriptions')).rows[0],{session_hash:successor,binding:'unchanged-device-binding'});
  assert.equal((await db.query('SELECT resolve_session($1) identity',[a])).rows[0].identity.user_id,1);
  const renamed=(await db.query("SELECT update_account_credentials(1,$1,'synthetic-current-password','owner','owner-renamed',NULL) result",[a])).rows[0].result;
  assert.equal(renamed.user.izena,'owner-renamed');
  await db.exec("UPDATE api_session_aliases SET expires_at=now()-interval '1 second'");
  assert.equal((await db.query('SELECT resolve_session($1) identity',[a])).rows[0].identity,null);
  assert.equal((await db.query("SELECT expires_at::text expiry FROM api_sessions WHERE token_hash=$1",[successor])).rows[0].expiry,'Infinity');
  const foreign=(await db.query('SELECT session_id FROM api_sessions WHERE user_id=2')).rows[0].session_id;
  await assert.rejects(action(db,successor,'session_revoke',{id:foreign}),{code:'P0002'});
  const other=sessions.find(s=>!s.current).id;await action(db,successor,'session_revoke',{id:other});
  assert.equal((await db.query('SELECT resolve_session($1) identity',[b])).rows[0].identity,null);
  await action(db,successor,'pwa_logout');
  assert.equal((await db.query('SELECT count(*)::int n FROM api_session_aliases')).rows[0].n,0);
 }finally{await db.close();}
});
