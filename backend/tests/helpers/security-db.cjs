const fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
async function securityDb(extra=[]) {
 const db=new PGlite();
 try {
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
 CREATE TABLE erabiltzaileak(id_erabiltzailea serial PRIMARY KEY,izena text UNIQUE NOT NULL,pasahitza text);`);
 for(const name of ['base-schema.sql','shared-teams.sql','social-schema.sql','team-delete.sql'])
  await db.exec(fs.readFileSync(path.join(__dirname,'../fixtures',name),'utf8'));
 await db.exec(`CREATE TABLE push_subscriptions(id serial PRIMARY KEY,user_id integer,session_hash text,binding text);
 CREATE TABLE user_categories(user_id integer,category_id integer,PRIMARY KEY(user_id,category_id));`);
 if(extra.includes('20261201162000_session_devices.sql')) {
  // This integration exercises the existing legacy-password branch only. These
  // signatures allow planning the unused bcrypt CASE and fail if it executes.
  await db.exec(`CREATE SCHEMA extensions;
   CREATE FUNCTION extensions.crypt(text,text) RETURNS text LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Unexpected crypt in alias fixture';END$$;
   CREATE FUNCTION extensions.gen_salt(text,integer) RETURNS text LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Unexpected salt in alias fixture';END$$;`);
  await db.exec(fs.readFileSync(path.join(__dirname,'../../migrations/20261114100000_account_credentials.sql'),'utf8'));
 }
 for(const name of ['20261201140000_secure_sync.sql','20261201141000_auth_rate_limits.sql',
  '20261201160000_backend_permissions.sql','20261201161000_team_integrity_and_matches.sql',...extra])
  await db.exec(fs.readFileSync(path.join(__dirname,'../../migrations',name),'utf8'));
 await db.exec(`INSERT INTO erabiltzaileak(id_erabiltzailea,izena) VALUES(1,'owner'),(2,'editor'),(3,'friend'),(4,'other');
 INSERT INTO taldeak(id_taldea,izena,id_erabiltzailea) VALUES(10,'Team',1),(20,'Other',4);
 INSERT INTO team_memberships(team_id,user_id,role) VALUES(10,1,'owner'),(10,2,'editor'),(20,4,'owner'),(20,1,'editor');
 INSERT INTO friend_requests(requester_id,recipient_id,status) VALUES(1,3,'accepted'),(2,3,'accepted'),(2,1,'accepted');
 INSERT INTO jokalariak(id_jokalaria,izena,id_taldea,id_erabiltzailea) VALUES(1,'Home',10,1),(2,'Foreign',20,4);
 INSERT INTO ariketak(id_ariketa,izena,id_erabiltzailea,id_taldea,arbela_datuak) VALUES(1,'Drill',1,10,'synthetic-board');
 INSERT INTO saioak(id_saio,data_ordua,id_taldea,id_erabiltzailea) VALUES(1,'2026-12-01T18:00',10,2);
 INSERT INTO saio_xehetasuna(id_saio,id_ariketa,ordena,iraupena_minutuak) VALUES(1,1,1,20);
 INSERT INTO partidak(id_partida,data_ordua,aurkaria,id_taldea,id_erabiltzailea) VALUES(1,'2026-12-01T18:00','Rival',10,1);`);
 return db;
 } catch(error) { await db.close(); throw error; }
}
module.exports={securityDb};
