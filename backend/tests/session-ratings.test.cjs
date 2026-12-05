const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { randomUUID } = require('node:crypto');
const { stripTypeScriptTypes } = require('node:module');
const { PGlite } = require('@electric-sql/pglite');
const sql = name => fs.readFileSync(path.join(__dirname, '../migrations', name), 'utf8');

test('training criteria and star ratings persist atomically, isolate teams, reset copies and survive offline/template creation', async () => {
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
      INSERT INTO erabiltzaileak VALUES(1),(2),(3); INSERT INTO taldeak VALUES(7),(8);
      INSERT INTO team_memberships VALUES(7,1),(7,2),(8,3);
    `);
    for (const migration of ['20261112_training_editing.sql', '20261114160000_offline_operations.sql',
      '20261119200000_session_templates.sql', '20261201120000_session_planned_duration.sql',
      '20261204120000_session_ratings.sql', '20261205230000_half_star_session_ratings.sql']) await db.exec(sql(migration));
    const criteria = [{ id: randomUUID(), label: 'Defentsako intentsitatea' }, { id: randomUUID(), label: 'Parte-hartzea' }];
    const fields = { data_ordua: '2026-12-04T18:00', lekua: 'Kiroldegia', helburu_taktikoa: 'Defentsa', balorazio_irizpideak: criteria };
    const operation = randomUUID(), request = { action: 'pwa_create_session' };
    const commit = async () => (await db.query('SELECT commit_offline_operation(1,7,$1,$2,$3) result',
      [operation, request, { session: fields, details: [] }])).rows[0].result;
    const created = await commit(); assert.equal((await commit()).id, created.id);
    const snapshot = async id => ({ session: (await db.query('SELECT * FROM saioak WHERE id_saio=$1', [id])).rows[0],
      details: (await db.query('SELECT * FROM saio_xehetasuna WHERE id_saio=$1 ORDER BY ordena,id_xehetasuna', [id])).rows });
    assert.deepEqual((await snapshot(created.id)).session.balorazio_irizpideak, criteria);
    const rate = async (expected, scores, user = 1, team = 7, crit = criteria) =>
      (await db.query('SELECT rate_team_session($1,$2,$3,$4,$5,$6) result', [user, team, created.id, crit, expected, scores])).rows[0].result;
    const whole = { [criteria[0].id]: 4, [criteria[1].id]: 5 };
    const points = { [criteria[0].id]: 4.5, [criteria[1].id]: .5 };
    assert.deepEqual((await rate({}, whole)).session.balorazio_puntuak, whole, 'existing whole-star scores remain valid');
    assert.deepEqual((await rate(whole, points)).session.balorazio_puntuak, points);
    assert.deepEqual((await rate(whole, points)).session.balorazio_puntuak, points, 'lost-response retry is safe');
    await assert.rejects(rate({}, { [criteria[0].id]: 2 }), { code: 'PT409' });
    await assert.rejects(rate(points, {}, 3), { code: '42501' });
    await assert.rejects(rate(points, {}, 3, 8), { code: 'P0002' });
    await assert.rejects(rate(points, { [criteria[0].id]: 6 }), { code: '22023' });
    for (const invalid of [.25, 1.1, 5.5, '2.5', true, null]) await assert.rejects(rate(points, { [criteria[0].id]: invalid }), { code: '22023' });
    await assert.rejects(rate(points, { [randomUUID()]: 3 }), { code: '22023' });
    const save = async (content, duplicate = false) => (await db.query('SELECT save_team_session(7,1,$1,$2,$3,$4,$5) result',
      [created.id, duplicate, content, [], await snapshot(created.id)])).rows[0].result;
    const oldClient = { ...fields }; delete oldClient.balorazio_irizpideak;
    assert.deepEqual((await save(oldClient)).session.balorazio_puntuak, points);
    const copy = await save(oldClient, true);
    assert.deepEqual(copy.session.balorazio_irizpideak, criteria); assert.deepEqual(copy.session.balorazio_puntuak, {});
    const templateId = randomUUID();
    const template = async (action, payload, data) => (await db.query('SELECT session_template_action(1,7,$1,$2,$3) result', [action, payload, data])).rows[0].result;
    await template('save', { template_id: templateId }, { name: 'Defentsa', session: fields, details: [], total_minutes: 90 });
    const fromTemplate = await template('create', { template_id: templateId, operation_id: randomUUID() }, { session: oldClient, details: [] });
    assert.deepEqual((await snapshot(fromTemplate.id)).session.balorazio_irizpideak, criteria);
    assert.deepEqual((await snapshot(fromTemplate.id)).session.balorazio_puntuak, {});
    const renamed = [criteria[0], { ...criteria[1], label: 'Kontzentrazioa' }];
    const edited = await save({ ...fields, balorazio_irizpideak: renamed });
    assert.deepEqual(edited.session.balorazio_puntuak, { [criteria[0].id]: 4.5 });
    await assert.rejects(rate(points, points), { code: 'PT409' });
    await rate({ [criteria[0].id]: 4.5 }, {}, 2, 7, renamed);
    await db.exec('DELETE FROM team_memberships WHERE team_id=7 AND user_id=2');
    await assert.rejects(rate({}, {}, 2, 7, renamed), { code: '42501' });
    const before = await snapshot(created.id);
    for (const invalid of [[criteria[0], criteria[0]], [{ id: randomUUID(), label: '' }], Array(21).fill(criteria[0])]) {
      await assert.rejects(save({ ...fields, balorazio_irizpideak: invalid }), { code: '22023' });
      assert.deepEqual(await snapshot(created.id), before);
    }
    assert.equal((await db.query("SELECT has_function_privilege('anon','rate_team_session(integer,integer,integer,jsonb,jsonb,jsonb)','execute') allowed")).rows[0].allowed, false);
    assert.equal((await db.query("SELECT has_function_privilege('authenticated','rate_team_session(integer,integer,integer,jsonb,jsonb,jsonb)','execute') allowed")).rows[0].allowed, false);
  } finally { await db.close(); }
});

test('rating gateway rejects invalid stars and duplicate criteria, strips forged fields, and uses the authenticated account', async () => {
  const context = {}; vm.createContext(context);
  vm.runInContext(stripTypeScriptTypes(fs.readFileSync(path.join(__dirname, '../session-rating-actions.ts'), 'utf8')).replace(/export /g, ''), context);
  const id = randomUUID(), criteria = [{ id, label: '  Defentsa  ', rating: 5 }], calls = [];
  const normalize = value => JSON.parse(JSON.stringify(context.normalizeSessionCriteria(value)));
  assert.deepEqual(normalize(criteria), [{ id, label: 'Defentsa' }]);
  for (const value of [null, {}, [{ id, label: '' }], [criteria[0], criteria[0]], [{ id: 'foreign', label: 'Test' }]]) assert.throws(() => normalize(value));
  const client = { rpc: async (name, args) => { calls.push({ name, args }); return { data: { ok: true } }; } };
  const respond = (status, body) => ({ status, body });
  const payload = { team_id: 7, id: 10, user_id: 999, expected: { criteria: [{ id, label: 'Defentsa' }], scores: {} }, scores: { [id]: 5 } };
  assert.equal((await context.handleSessionRating(payload, client, 1, respond)).status, 200);
  assert.equal(calls[0].args.p_user, 1); assert.equal(calls[0].args.p_session, 10);
  for (const value of [.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]) assert.equal((await context.handleSessionRating({ ...payload, scores: { [id]: value } }, client, 1, respond)).status, 200);
  for (const value of [0, 6, '4', '2.5', .25, 1.1, 5.5, null, true, Infinity, NaN]) assert.equal((await context.handleSessionRating({ ...payload, scores: { [id]: value } }, client, 1, respond)).status, 400);
  assert.equal(calls.length, 11);
  client.rpc = async () => ({ error: { code: 'PT409', message: 'private database information' } });
  const conflict = await context.handleSessionRating(payload, client, 1, respond);
  assert.equal(conflict.status, 409); assert(!conflict.body.error.includes('private database'));
});
