const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
const { PGlite } = require('@electric-sql/pglite');

async function fixture() {
 const db = new PGlite();
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE TABLE erabiltzaileak(id_erabiltzailea int PRIMARY KEY);
 CREATE TABLE taldeak(id_taldea int PRIMARY KEY,id_erabiltzailea int,izena text NOT NULL);
 CREATE TABLE team_memberships(team_id int REFERENCES taldeak,user_id int,role text,PRIMARY KEY(team_id,user_id));
 CREATE TABLE jokalariak(id_jokalaria int PRIMARY KEY,id_erabiltzailea int,id_taldea int REFERENCES taldeak,izena text NOT NULL);
 CREATE TABLE ariketak(id_ariketa int PRIMARY KEY,id_erabiltzailea int,id_taldea int,izena text);
 CREATE TABLE saioak(id_saio int PRIMARY KEY,id_erabiltzailea int,id_taldea int,id_mikroziklo int,id_plangintza int,data_ordua text);
 CREATE TABLE saio_xehetasuna(id_xehetasuna int PRIMARY KEY,id_saio int REFERENCES saioak,id_ariketa int REFERENCES ariketak,ordena int);
 CREATE TABLE partida_jokalariak(id_partida int,id_jokalaria int,golak int,PRIMARY KEY(id_partida,id_jokalaria));
 CREATE TABLE partidak(id_partida int PRIMARY KEY,id_erabiltzailea int,id_taldea int,id_plangintza int,aurkaria text);
 CREATE TABLE tarteak(id_tartea int PRIMARY KEY,izena text UNIQUE);
 CREATE TABLE mikro_motak(id_mota int PRIMARY KEY,izena text UNIQUE);
 INSERT INTO erabiltzaileak VALUES(1),(2),(3);
 INSERT INTO taldeak VALUES(10,1,'My team'),(20,2,'Foreign team'),(30,2,'Shared team'),(40,2,'Removed team');
 INSERT INTO team_memberships VALUES(10,1,'owner'),(20,2,'owner'),(30,2,'owner'),(30,1,'editor'),(40,2,'owner');
 INSERT INTO jokalariak VALUES(1,1,10,'Mine'),(2,2,20,'Foreign'),(3,2,30,'Shared'),(4,1,40,'Created before removal'),(5,1,NULL,'Private');
 INSERT INTO ariketak VALUES(1,1,10,'Mine'),(2,2,20,'Foreign');
 INSERT INTO saioak VALUES(1,1,10,NULL,NULL,'2026-12-01'),(2,2,20,NULL,NULL,'2026-12-01'),(4,1,40,NULL,NULL,'2026-12-01');
 INSERT INTO saio_xehetasuna VALUES(1,1,1,1),(4,4,1,1);
 INSERT INTO partidak VALUES(1,1,10,NULL,'Home'),(2,2,20,NULL,'Foreign');
 INSERT INTO partida_jokalariak VALUES(1,1,2),(2,2,5);`);
 await db.exec(fs.readFileSync(path.join(__dirname,'../migrations/20261201140000_secure_sync.sql'),'utf8'));
 return db;
}
const sync = async (db,tables,user=1) => (await db.query('SELECT sync_authorized_rows($1,$2) result',[user,JSON.stringify(tables)])).rows[0].result;

test('sync rejects foreign destinations and revoked creators, including existing and new child relationships',async()=>{
 const db=await fixture();try{
  for(const rows of [
   {jokalariak:[{id_jokalaria:1,id_taldea:20,izena:'Injection'}]},
   {jokalariak:[{id_jokalaria:1,id_taldea:null,izena:'Detach'}]},
   {jokalariak:[{id_jokalaria:6,id_taldea:20,izena:'New injection'}]},
   {jokalariak:[{id_jokalaria:4,izena:'Removed creator edit'}]},
   {jokalariak:[{id_jokalaria:2,izena:'Foreign edit'}]},
   {saio_xehetasuna:[{id_xehetasuna:4,ordena:9}]},
   {partida_jokalariak:[{id_partida:2,id_jokalaria:2,golak:99}]}
  ]) await assert.rejects(sync(db,rows),{code:'42501'});
  await sync(db,{saio_xehetasuna:[{id_xehetasuna:8,id_saio:4,id_ariketa:1,ordena:3}]});
  assert.equal((await db.query('SELECT count(*)::int n FROM saio_xehetasuna WHERE id_xehetasuna=8')).rows[0].n,0);
  assert.deepEqual((await db.query('SELECT id_taldea,izena FROM jokalariak WHERE id_jokalaria=1')).rows[0],{id_taldea:10,izena:'Mine'});
  assert.equal((await db.query('SELECT izena FROM jokalariak WHERE id_jokalaria=4')).rows[0].izena,'Created before removal');
 }finally{await db.close();}
});

test('sync keeps owner-only team settings, retains creators and permits authorized staff and private records',async()=>{
 const db=await fixture();try{
  await assert.rejects(sync(db,{taldeak:[{id_taldea:30,id_erabiltzailea:1,izena:'Hijack'}]}),{code:'42501'});
  await sync(db,{taldeak:[{id_taldea:10,id_erabiltzailea:3,izena:'Renamed'}],jokalariak:[{id_jokalaria:3,id_erabiltzailea:1,izena:'Legitimate editor'},{id_jokalaria:5,izena:'Private edited'}]});
  assert.deepEqual((await db.query('SELECT id_erabiltzailea,izena FROM taldeak WHERE id_taldea=10')).rows[0],{id_erabiltzailea:1,izena:'Renamed'});
  assert.equal((await db.query('SELECT id_erabiltzailea FROM jokalariak WHERE id_jokalaria=3')).rows[0].id_erabiltzailea,2);
  await sync(db,{taldeak:[{id_taldea:50,id_erabiltzailea:2,izena:'New team'}],jokalariak:[{id_jokalaria:6,id_taldea:50,id_erabiltzailea:2,izena:'New player'}]});
  assert.deepEqual((await db.query('SELECT user_id,role FROM team_memberships WHERE team_id=50')).rows[0],{user_id:1,role:'owner'});
  assert.equal((await db.query('SELECT id_erabiltzailea FROM jokalariak WHERE id_jokalaria=6')).rows[0].id_erabiltzailea,1);
  await sync(db,{partida_jokalariak:[{id_partida:1,id_jokalaria:1,golak:3}],saio_xehetasuna:[{id_xehetasuna:1,ordena:2}]});
  assert.equal((await db.query('SELECT golak FROM partida_jokalariak WHERE id_partida=1')).rows[0].golak,3);
 }finally{await db.close();}
});

test('sync is atomic, rejects unsafe shapes and columns, and never exposes its privileged RPC to public roles',async()=>{
 const db=await fixture();try{
  await assert.rejects(sync(db,{tarteak:[{id_tartea:1,izena:'Rollback'}],jokalariak:[{id_jokalaria:1,izena:'Rollback'},{id_jokalaria:4,izena:'Denied'}]}),{code:'42501'});
  assert.equal((await db.query('SELECT count(*)::int n FROM tarteak')).rows[0].n,0);
  assert.equal((await db.query('SELECT izena FROM jokalariak WHERE id_jokalaria=1')).rows[0].izena,'Mine');
  for(const tables of [{erabiltzaileak:[]},{jokalariak:{}},{jokalariak:[null]},{jokalariak:[{id_jokalaria:1,unknown:'unsafe'}]},{jokalariak:Array(501).fill({id_jokalaria:1})}]) {
   await assert.rejects(sync(db,tables),{code:'22023'});
  }
  const permissions=(await db.query("SELECT has_function_privilege('anon','sync_authorized_rows(integer,jsonb)','execute') a,has_function_privilege('authenticated','sync_can_access(integer,text,integer)','execute') b,has_function_privilege('service_role','sync_authorized_rows(integer,jsonb)','execute') c")).rows[0];
  assert.deepEqual(permissions,{a:false,b:false,c:true});
 }finally{await db.close();}
});

test('sync gateway rejects invalid input before database calls and returns safe authorization errors',async()=>{
 let calls=0,args; const context={reconcileCategorySync:async(_,x)=>x};vm.createContext(context);
 const source=stripTypeScriptTypes(fs.readFileSync(path.join(__dirname,'../sync-actions.ts'),'utf8'));
 vm.runInContext(source.replace(/^import .*;\r?\n/gm,'').replace(/export /g,'')+'\nthis.sync=syncRows;',context);
 const db={rpc:async(_,input)=>{calls++;args=input;return{error:{code:'42501',message:'sensitive database detail'}}}};
 assert(await context.sync(db,1,{erabiltzaileak:[]}));assert.equal(calls,0);
 const result=await context.sync(db,1,{jokalariak:[{id_jokalaria:1}]});assert.equal(calls,1);assert.equal(args.p_user_id,1);assert(!result.includes('sensitive'));
});
