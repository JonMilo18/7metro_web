const {test}=require('node:test'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
test('deployment ledger is atomic, retry safe and rejects a changed applied migration',async()=>{
 const {migrationSql,checksum}=await import('../../scripts/deploy-backend.mjs');const db=new PGlite();try{
  await db.exec('CREATE TABLE metro_deployments(version text PRIMARY KEY,checksum text NOT NULL)');
  const source='BEGIN;\nCREATE TABLE deployment_fixture(id int);\nCOMMIT;\n';
  assert.equal(checksum(source),checksum(source.replaceAll('\n','\r\n')));
  const sql=migrationSql('20261201170000_fixture.sql',source);await db.exec(sql);await db.exec(sql);
  assert.equal((await db.query('SELECT count(*)::int n FROM metro_deployments')).rows[0].n,1);
  await assert.rejects(db.exec(migrationSql('20261201170000_fixture.sql',source.replace('id int','id text'))));
  await assert.rejects(db.exec(migrationSql('20261201171000_bad.sql','BEGIN;\nCREATE TABLE should_rollback(id int);\nSELECT 1/0;\nCOMMIT;')));
  assert.equal((await db.query("SELECT to_regclass('should_rollback') name")).rows[0].name,null);
  assert.equal((await db.query('SELECT count(*)::int n FROM metro_deployments')).rows[0].n,1);
 }finally{await db.close();}
});
