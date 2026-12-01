const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const sql = name => fs.readFileSync(path.join(__dirname, '../migrations', name), 'utf8');

test('planned duration persists independently of drills across offline creation, edits, copies and templates', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TABLE erabiltzaileak(id_erabiltzailea int PRIMARY KEY);
      CREATE TABLE taldeak(id_taldea int PRIMARY KEY);
      CREATE TABLE team_memberships(team_id int,user_id int,PRIMARY KEY(team_id,user_id));
      CREATE TABLE ariketak(id_ariketa int PRIMARY KEY,id_erabiltzailea int,izena text);
      CREATE TABLE mikrozikloak(id_mikroziklo int PRIMARY KEY,id_taldea int);
      CREATE TABLE saioak(id_saio serial PRIMARY KEY,id_taldea int,id_erabiltzailea int,id_mikroziklo int,
        data_ordua text,lekua text,rpe_aurreikusia int,helburu_taktikoa text);
      CREATE TABLE saio_xehetasuna(id_xehetasuna serial PRIMARY KEY,id_saio int REFERENCES saioak,
        id_ariketa int REFERENCES ariketak,ordena int,iraupena_minutuak int,taldea text,aldaerak text,paraleloa int);
      CREATE TABLE exercise_shares(exercise_id int,shared_with int);
      CREATE TABLE exercise_saves(exercise_id int,saved_by int);
      INSERT INTO erabiltzaileak VALUES(1); INSERT INTO taldeak VALUES(7);
      INSERT INTO team_memberships VALUES(7,1); INSERT INTO ariketak VALUES(10,1,'Ariketa');
    `);
    for (const migration of ['20261112_training_editing.sql', '20261114160000_offline_operations.sql',
      '20261119200000_session_templates.sql', '20261201120000_session_planned_duration.sql']) await db.exec(sql(migration));
    const details = [{ id_ariketa: 10, iraupena_minutuak: 15, taldea: null, aldaerak: null, paraleloa: 0 }];
    const session = { data_ordua: '2026-12-01T18:00', lekua: 'Kiroldegia', helburu_taktikoa: 'Defentsa', iraupena_minutuak: 90 };
    const operation = randomUUID(), request = { action: 'pwa_create_session' };
    const commit = async (data, op = operation) => (await db.query('SELECT commit_offline_operation(1,7,$1,$2,$3) result',
      [op, JSON.stringify(request), JSON.stringify(data)])).rows[0].result;
    const created = await commit({ session, details });
    assert.equal((await commit({ session, details })).id, created.id);
    const snapshot = async id => ({
      session: (await db.query('SELECT * FROM saioak WHERE id_saio=$1', [id])).rows[0],
      details: (await db.query('SELECT * FROM saio_xehetasuna WHERE id_saio=$1 ORDER BY ordena,id_xehetasuna', [id])).rows
    });
    assert.equal((await snapshot(created.id)).session.iraupena_minutuak, 90);
    const save = async (fields, duplicate = false) => (await db.query('SELECT save_team_session(7,1,$1,$2,$3,$4,$5) result',
      [created.id, duplicate, JSON.stringify(fields), JSON.stringify(details), JSON.stringify(await snapshot(created.id))])).rows[0].result;
    assert.equal((await save({ ...session, iraupena_minutuak: 75 })).session.iraupena_minutuak, 75);
    const oldClient = { ...session }; delete oldClient.iraupena_minutuak;
    assert.equal((await save(oldClient)).session.iraupena_minutuak, 75);
    assert.equal((await save(oldClient, true)).session.iraupena_minutuak, 75);
    assert.equal((await save({ ...session, iraupena_minutuak: 0 }, true)).session.iraupena_minutuak, 0);
    assert.equal((await snapshot(created.id)).details[0].iraupena_minutuak, 15);
    const before = await snapshot(created.id);
    await assert.rejects(save({ ...session, iraupena_minutuak: 1000 }), { code: '23514' });
    assert.deepEqual(await snapshot(created.id), before);
    const badOperation = randomUUID();
    await assert.rejects(commit({ session: { ...session, iraupena_minutuak: -1 }, details }, badOperation), { code: '23514' });
    assert.equal((await db.query('SELECT count(*)::int n FROM offline_operations WHERE operation_id=$1', [badOperation])).rows[0].n, 0);
    const templateId = randomUUID();
    const template = async (action, payload, data) => (await db.query('SELECT session_template_action(1,7,$1,$2,$3) result',
      [action, JSON.stringify(payload), JSON.stringify(data)])).rows[0].result;
    await template('save', { template_id: templateId }, { name: 'Txantiloia', session: oldClient, details, total_minutes: 80 });
    for (const [fields, expected] of [[oldClient, 80], [{ ...session, iraupena_minutuak: 65 }, 65]]) {
      const result = await template('create', { template_id: templateId, operation_id: randomUUID() }, { session: fields, details });
      assert.equal((await snapshot(result.id)).session.iraupena_minutuak, expected);
    }
    assert.equal((await db.query("SELECT has_function_privilege('anon','save_team_session(integer,integer,integer,boolean,jsonb,jsonb,jsonb)','execute') allowed")).rows[0].allowed, false);
  } finally { await db.close(); }
});
