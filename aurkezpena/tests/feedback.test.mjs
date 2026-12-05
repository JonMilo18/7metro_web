import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createFeedbackStore, handleFeedback } from "../backend/feedback.mjs";
import { sqliteAdapter } from "../backend/sqlite.mjs";
import worker from "../worker.mjs";

const schema = readFileSync(new URL("../backend/migrations/0001_feedback.sql", import.meta.url), "utf8");
const valid = changes => ({ id: crypto.randomUUID(), kind: "improvement", subject: "Egutegia hobetu", message: "Egutegian entrenamenduak errazago bilatu nahi ditut.", email: "", language: "eu", website: "", ...changes });
function setup(t) {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  t.after(() => db.close());
  const context = { store: createFeedbackStore(sqliteAdapter(db)), clientIp: "127.0.0.1", rateSecret: "local-test-secret-with-at-least-32-characters", preview: true, now: 1800000001 };
  return { db, context, send: (payload, headers = {}, extra = {}) => handleFeedback(new Request("http://localhost:8765/api/feedback", { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost:8765", ...headers }, body: JSON.stringify(payload) }), { ...context, ...extra }) };
}

test("improvements and complaints persist, with optional email and normalized text", async t => {
  const { db, send } = setup(t);
  for (const kind of ["improvement", "complaint"]) {
    const response = await send(valid({ kind, email: kind === "complaint" ? "ane@example.test" : "", subject: "  Egutegia hobetu  ", message: "Lehen lerroa\r\nBigarren lerroa" }));
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { ok: true, preview: true });
  }
  const rows = db.prepare("SELECT * FROM feedback").all();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].subject, "Egutegia hobetu");
  assert.equal(rows[0].message, "Lehen lerroa\nBigarren lerroa");
  assert.equal(rows[1].email, "ane@example.test");
});

test("retrying the same ID cannot create duplicates or consume the rate limit", async t => {
  const { db, send } = setup(t);
  const payload = valid();
  assert.equal((await send(payload)).status, 201);
  for (let i = 0; i < 8; i++) assert.equal((await send({ ...payload, language: "es" })).status, 200);
  assert.equal(db.prepare("SELECT count(*) AS n FROM feedback").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM feedback_rate_limits WHERE attempts=1").get().n, 1);
  assert.equal((await send({ ...payload, message: "Beste mezu guztiz desberdin bat da hau." })).status, 409);
});

test("parallel retries store a single message; conflicting reuse returns 409", async t => {
  const { db, send } = setup(t);
  const payload = valid();
  const responses = await Promise.all([send(payload), send(payload), send({ ...payload, subject: "Beste gai desberdin bat" })]);
  assert.deepEqual(responses.map(r => r.status).sort(), [201, 201, 409]);
  assert.equal(db.prepare("SELECT count(*) AS n FROM feedback").get().n, 1);
});

test("idempotent retries are bounded before reading stored feedback", async t => {
  const { db, send } = setup(t);
  const payload = valid();
  for (let i = 0; i < 60; i++) assert.equal((await send(payload)).status, i ? 200 : 201);
  const response = await send(payload);
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get("Retry-After")) > 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM feedback").get().n, 1);
  assert.equal((await send(payload, {}, { clientIp: "192.0.2.2" })).status, 200);
});

test("global feedback limit cannot be evaded by rotating visitor addresses", async t => {
  const { db, send, context } = setup(t);
  const payload = valid();
  for (let i = 0; i < 1000; i++) assert.equal((await send(payload, {}, { clientIp: "visitor-" + i })).status, i ? 200 : 201);
  assert.equal((await send(payload, {}, { clientIp: "new-visitor" })).status, 429);
  assert.equal((await send(payload, {}, { clientIp: "new-visitor", now: context.now + 900 })).status, 200);
  assert.equal(db.prepare("SELECT count(*) AS n FROM feedback").get().n, 1);
});

test("invalid inputs never reach storage", async t => {
  const { db, send } = setup(t);
  const inputs = [null, [], valid({ id: "wrong" }), valid({ kind: "admin" }), valid({ subject: "ab" }), valid({ subject: "x".repeat(121) }), valid({ subject: "bad\nsubject" }), valid({ message: "short" }), valid({ message: "x".repeat(3001) }), valid({ message: "long enough\u0000message" }), valid({ email: "not-an-email" }), valid({ email: "ane@example.test\r\nHeader:x" }), valid({ email: 12 }), valid({ language: "en" }), valid({ website: {} })];
  for (const input of inputs) assert.equal((await send(input)).status, 400, JSON.stringify(input));
  assert.equal(db.prepare("SELECT count(*) AS n FROM feedback").get().n, 0);
});

test("rate limit persists atomically, is isolated by visitor, and expires", async t => {
  const { db, send, context } = setup(t);
  for (let i = 0; i < 5; i++) assert.equal((await send(valid())).status, 201);
  const response = await send(valid());
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get("Retry-After")) > 0);
  assert.equal((await send(valid(), {}, { clientIp: "127.0.0.2" })).status, 201);
  assert.equal((await send(valid(), {}, { now: context.now + 900 })).status, 201);
  const row = db.prepare("SELECT bucket FROM feedback_rate_limits LIMIT 1").get();
  assert.match(row.bucket, /^[a-f0-9]{64}$/);
  assert.equal(row.bucket.includes("127.0.0.1"), false);
});

test("honeypot submissions are not stored", async t => {
  const { db, send } = setup(t);
  assert.equal((await send(valid({ website: "spam.test" }))).status, 201);
  assert.equal(db.prepare("SELECT count(*) AS n FROM feedback").get().n, 0);
});

test("cross origin, unsafe fetch metadata and non-JSON requests are rejected", async t => {
  const { send } = setup(t);
  assert.equal((await send(valid(), { Origin: "https://attacker.test" })).status, 403);
  assert.equal((await send(valid(), { "Sec-Fetch-Site": "cross-site" })).status, 403);
  assert.equal((await send(valid(), { "Content-Type": "text/plain" })).status, 415);
});

test("malformed and oversized streamed bodies are rejected", async t => {
  const { context } = setup(t);
  for (const [body, status] of [["{broken", 400], ["x".repeat(17000), 413]]) {
    const request = new Request("http://localhost:8765/api/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body });
    assert.equal((await handleFeedback(request, context)).status, status);
  }
});

test("there is no public read endpoint and errors expose no stored content", async t => {
  const { context, send } = setup(t);
  await send(valid());
  const response = await handleFeedback(new Request("http://localhost:8765/api/feedback"), context);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("Allow"), "POST");
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal((await response.text()).includes("Egutegia"), false);
});

test("missing configuration or a failed database never reports success", async t => {
  const { send } = setup(t);
  assert.equal((await send(valid(), {}, { rateSecret: "" })).status, 503);
  assert.equal((await send(valid(), {}, { store: { find() { throw new Error("private database details"); } } })).status, 503);
});

test("the worker writes through D1 and does not expose backend files as assets", async t => {
  const { db, context } = setup(t);
  const env = { FEEDBACK_DB: sqliteAdapter(db), FEEDBACK_RATE_SECRET: context.rateSecret, ASSETS: { async fetch() { return new Response("public page"); } } };
  const request = new Request("https://7metro.example/api/feedback", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://7metro.example", "CF-Connecting-IP": "192.0.2.1" }, body: JSON.stringify(valid()) });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { ok: true, preview: false });
  const asset = await worker.fetch(new Request("https://7metro.example/"), env);
  assert.equal(await asset.text(), "public page");
  assert.match(asset.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
});
