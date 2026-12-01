const {test}=require('node:test'),assert=require('node:assert/strict');
const {securityDb}=require('./helpers/security-db.cjs');
const team=async(db,action,data,user=1)=>(await db.query('SELECT team_security_action($1,$2,$3) result',[user,action,JSON.stringify(data)])).rows[0].result;
const training=async(db,action,data={},user=2)=>(await db.query('SELECT training_security_action($1,$2,$3) result',[user,action,JSON.stringify(data)])).rows[0].result;

test('only owners invite; removal revokes pending invitations and training shares, including direct membership deletes',async()=>{
 const db=await securityDb();try{
  await assert.rejects(team(db,'team_invite',{team_id:10,username:'friend'},2),{code:'42501'});
  await training(db,'training_share',{training_id:1,friend_id:3});
  assert.equal((await training(db,'shared_trainings',{},3)).trainings[0].details[0].exercise.arbela_datuak,'synthetic-board');
  // Simulate a historical editor invitation made before the security update.
  await db.exec("INSERT INTO team_invitations(team_id,invited_user_id,invited_by) VALUES(10,3,2)");
  const id=(await db.query('SELECT id FROM team_invitations')).rows[0].id;
  await team(db,'team_member_remove',{team_id:10,user_id:2});
  await assert.rejects(team(db,'team_invitation_answer',{invitation_id:id,accept:true},3),{code:'P0002'});
  await assert.rejects(training(db,'training_share',{training_id:1,friend_id:3}),{code:'42501'});
  assert.equal((await training(db,'shared_trainings',{},3)).trainings.length,0);
  assert.equal((await training(db,'my_trainings')).trainings.length,0);
  assert.equal((await db.query('SELECT count(*)::int n FROM training_shares')).rows[0].n,0);
 }finally{await db.close();}
});

test('invitations expire, cannot demote existing owners and are atomically accepted or cancelled',async()=>{
 const db=await securityDb();try{
  await team(db,'team_invite',{team_id:10,username:'friend'});
  const id=(await team(db,'team_members',{team_id:10})).invitations[0].id;
  await team(db,'team_invitation_answer',{invitation_id:id,accept:true},3);
  assert.equal((await db.query('SELECT role FROM team_memberships WHERE team_id=10 AND user_id=3')).rows[0].role,'editor');
  await db.exec("INSERT INTO team_invitations(team_id,invited_user_id,invited_by) VALUES(10,1,1)");
  const duplicate=(await db.query('SELECT id FROM team_invitations')).rows[0].id;
  await team(db,'team_invitation_answer',{invitation_id:duplicate,accept:true});
  assert.equal((await db.query('SELECT role FROM team_memberships WHERE team_id=10 AND user_id=1')).rows[0].role,'owner');
  await db.exec("DELETE FROM team_memberships WHERE team_id=10 AND user_id=3");
  await team(db,'team_invite',{team_id:10,username:'friend'});
  await db.exec("UPDATE team_invitations SET expires_at=now()-interval '1 second'");
  assert.equal((await team(db,'team_invitations',{},3)).invitations.length,0);
  const expired=(await db.query('SELECT id FROM team_invitations')).rows[0].id;
  await assert.rejects(team(db,'team_invitation_answer',{invitation_id:expired,accept:true},3),{code:'P0002'});
  await team(db,'team_invitation_cancel',{team_id:10,invitation_id:expired});
  await assert.rejects(team(db,'team_rename',{team_id:10,name:'Hijack'},2),{code:'42501'});
 }finally{await db.close();}
});

test('cross-team relationships and subsequent parent reassignment are rejected while shared exercises remain valid',async()=>{
 const db=await securityDb();try{
  for(const sql of ["INSERT INTO partida_jokalariak VALUES(1,2,1,1)",
   "INSERT INTO saio_bertaratzea(id_saio,id_jokalaria) VALUES(1,2)",
   "INSERT INTO partidu_zigorrak(id_partida,id_jokalaria,mota) VALUES(1,2,'horia')"])
   await assert.rejects(db.exec(sql),{code:'23514'});
  await assert.rejects(db.query('SELECT sync_authorized_rows(1,$1)',[JSON.stringify({partida_jokalariak:[{id_partida:1,id_jokalaria:2,golak:1}]})]),{code:'23514'});
  await db.exec('INSERT INTO partida_jokalariak VALUES(1,1,1,1)');
  await assert.rejects(db.exec('UPDATE jokalariak SET id_taldea=20 WHERE id_jokalaria=1'),{code:'23514'});
  assert.equal((await db.query('SELECT id_taldea FROM jokalariak WHERE id_jokalaria=1')).rows[0].id_taldea,10);
  assert.equal((await db.query('SELECT count(*)::int n FROM saio_xehetasuna')).rows[0].n,1);
 }finally{await db.close();}
});

test('match saves are atomic and retain advanced shots; failed sanctions roll back score and player changes',async()=>{
 const db=await securityDb();try{
  const save=async(score=10,sanctions=[{id_jokalaria:1,mota:'horia'}])=>(await db.query('SELECT save_team_match(1,10,1,$1,$2,$3,$4) result',[
   JSON.stringify({emaitza_geurea:score,emaitza_aurkaria:8,lekua:'Kanpoan'}),JSON.stringify([{id_jokalaria:1,golak:3,jaurtiketak:4}]),'[]',JSON.stringify(sanctions)])).rows[0].result;
  await db.exec("INSERT INTO partidu_jaurtiketak(id_partida,id_jokalaria,mota) VALUES(1,1,'gol')");
  await save();await save();
  assert.equal((await db.query('SELECT count(*)::int n FROM partidu_zigorrak')).rows[0].n,1);
  await db.exec("CREATE FUNCTION fail_sanction() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'fixture failure'; END$$; CREATE TRIGGER fail_sanction BEFORE INSERT ON partidu_zigorrak FOR EACH ROW EXECUTE FUNCTION fail_sanction()");
  await assert.rejects(save(99));
  assert.equal((await db.query('SELECT emaitza_geurea FROM partidak WHERE id_partida=1')).rows[0].emaitza_geurea,10);
  assert.equal((await db.query('SELECT count(*)::int n FROM partidu_zigorrak')).rows[0].n,1);
  assert.equal((await db.query('SELECT count(*)::int n FROM partidu_jaurtiketak')).rows[0].n,1);
 }finally{await db.close();}
});
