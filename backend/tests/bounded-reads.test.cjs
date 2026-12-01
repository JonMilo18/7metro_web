const {test}=require('node:test'),assert=require('node:assert/strict');
const {securityDb}=require('./helpers/security-db.cjs');
test('snapshot keyset pages isolate teams and private exercises, preserve shared training references and enforce byte bounds',async()=>{
 const db=await securityDb(['20261201163000_bounded_reads.sql']);try{
  await db.exec("INSERT INTO ariketak(id_ariketa,izena,id_erabiltzailea,id_taldea) VALUES(2,'Private',4,20)");
  const page=async(table,after=null,limit=100,user=2)=>(await db.query('SELECT team_snapshot_page($1,10,$2,$3,$4) result',[user,table,after&&JSON.stringify(after),limit])).rows[0].result;
  assert.equal((await page('ariketak')).rows.length,0);
  assert.equal((await page('saio_reference_ariketak')).rows[0].izena,'Drill');
  assert.equal((await page('jokalariak')).rows.length,1);
  await assert.rejects(page('erabiltzaileak'),{code:'22023'});
  await assert.rejects(page('jokalariak',null,100,3),{code:'42501'});
  await assert.rejects(page('jokalariak',{id_jokalaria:1,extra:1}),{code:'22023'});
  for(let i=3;i<10;i++) await db.query('INSERT INTO ariketak(id_ariketa,izena,id_erabiltzailea,arbela_datuak) VALUES($1,$2,1,$3)',[i,'Board '+i,'x'.repeat(200000)]);
  let after=null,ids=[],pages=0;
  do{const result=await page('ariketak',after,100,1);assert(Buffer.byteLength(JSON.stringify(result))<1250000);ids.push(...result.rows.map(r=>r.id_ariketa));after=result.next_after;pages++;}while(after);
  assert.equal(pages,2);assert.deepEqual(ids,[1,3,4,5,6,7,8,9]);
  const quota=async()=>(await db.query("SELECT consume_api_quota(1,'sync') result")).rows[0].result;
  for(let i=0;i<30;i++)assert.equal((await quota()).allowed,true);
  assert.equal((await quota()).allowed,false);
 }finally{await db.close();}
});
