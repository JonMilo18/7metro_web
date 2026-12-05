export const MAX_BODY_BYTES = 16384;
const WINDOW_SECONDS = 900;
const MAX_MESSAGES = 5;
const MAX_REQUESTS = 60;
const MAX_GLOBAL_REQUESTS = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};

function json(data, status = 200, extra = {}) {
  return Response.json(data, { status, headers: { ...SECURITY_HEADERS, "Cache-Control": "no-store", ...extra } });
}

async function hash(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function validate(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return { field: "message" };
  if (typeof payload.id !== "string" || !UUID.test(payload.id)) return { field: "id" };
  if (!["improvement", "complaint"].includes(payload.kind)) return { field: "kind" };
  for (const key of ["subject", "message", "email"]) {
    if (typeof payload[key] !== "string") return { field: key };
  }
  const subject = payload.subject.trim().normalize("NFC");
  const message = payload.message.trim().replace(/\r\n?/g, "\n").normalize("NFC");
  const email = payload.email.trim().normalize("NFC");
  if (subject.length < 3 || subject.length > 120 || /[\x00-\x1f\x7f]/.test(subject)) return { field: "subject" };
  if (message.length < 10 || message.length > 3000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(message)) return { field: "message" };
  if (email.length > 254 || (email && !/^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/.test(email))) return { field: "email" };
  if (!["eu", "es"].includes(payload.language)) return { field: "language" };
  if (payload.website != null && typeof payload.website !== "string") return { field: "website" };
  return { value: { id: payload.id.toLowerCase(), kind: payload.kind, subject, message, email, language: payload.language }, trap: Boolean(payload.website?.trim()) };
}

async function readJson(request) {
  const reader = request.body?.getReader();
  if (!reader) throw Object.assign(new Error("Empty body"), { status: 400 });
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      throw Object.assign(new Error("Body too large"), { status: 413 });
    }
    chunks.push(value);
  }
  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer));
}

// Both Cloudflare D1 and the local SQLite adapter use parameterized statements.
export function createFeedbackStore(database) {
  return {
    find(id) {
      return database.prepare("SELECT fingerprint FROM feedback WHERE id = ?1").bind(id).first();
    },
    async checkRate(bucket, now, maximum = MAX_MESSAGES, cleanup = false) {
      const start = Math.floor(now / WINDOW_SECONDS) * WINDOW_SECONDS;
      const row = await database.prepare("INSERT INTO feedback_rate_limits(bucket, window_start, attempts) VALUES (?1, ?2, 1) ON CONFLICT(bucket, window_start) DO UPDATE SET attempts = min(attempts + 1, ?3) RETURNING attempts")
        .bind(bucket, start, maximum + 1).first();
      if (cleanup && row.attempts === 1) await database.prepare("DELETE FROM feedback_rate_limits WHERE window_start < ?1").bind(now - 86400).run();
      return { allowed: row.attempts <= maximum, retryAfter: start + WINDOW_SECONDS - now };
    },
    async insert(record, fingerprint, now) {
      await database.prepare("INSERT INTO feedback(id, kind, subject, message, email, language, fingerprint, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT(id) DO NOTHING")
        .bind(record.id, record.kind, record.subject, record.message, record.email, record.language, fingerprint, now).run();
      return this.find(record.id);
    }
  };
}

export async function handleFeedback(request, { store, clientIp, rateSecret, preview = false, now = Math.floor(Date.now() / 1000) }) {
  if (request.method !== "POST") return json({ ok: false, code: "method_not_allowed" }, 405, { Allow: "POST" });
  const origin = request.headers.get("Origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("Sec-Fetch-Site") === "cross-site") {
    return json({ ok: false, code: "forbidden_origin" }, 403);
  }
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return json({ ok: false, code: "json_required" }, 415);
  }
  if (!store || !clientIp || typeof rateSecret !== "string" || rateSecret.length < 32) {
    return json({ ok: false, code: "temporarily_unavailable" }, 503);
  }
  let payload;
  try { payload = await readJson(request); }
  catch (error) { return json({ ok: false, code: error.status === 413 ? "body_too_large" : "invalid_json" }, error.status === 413 ? 413 : 400); }
  const validated = validate(payload);
  if (validated.field) return json({ ok: false, code: "invalid_field", field: validated.field }, 400);
  if (validated.trap) return json({ ok: true, preview }, 201);
  const record = validated.value;
  try {
    // Bound reads and idempotent retries too. IP changes cannot bypass the
    // global cap; normal retries do not spend the five-message allowance.
    const globalRate = await store.checkRate(await hash(`${rateSecret}\nglobal-requests`), now, MAX_GLOBAL_REQUESTS, true);
    if (!globalRate.allowed) return json({ ok: false, code: "rate_limit" }, 429, { "Retry-After": String(globalRate.retryAfter) });
    const requestRate = await store.checkRate(await hash(`${rateSecret}\nrequests\n${clientIp}`), now, MAX_REQUESTS);
    if (!requestRate.allowed) return json({ ok: false, code: "rate_limit" }, 429, { "Retry-After": String(requestRate.retryAfter) });
    const fingerprint = await hash(JSON.stringify([record.kind, record.subject, record.message, record.email]));
    const existing = await store.find(record.id);
    if (existing) return existing.fingerprint === fingerprint ? json({ ok: true, preview }) : json({ ok: false, code: "request_conflict" }, 409);
    // Store a salted digest for short-lived rate limits, never the visitor's raw IP.
    const bucket = await hash(`${rateSecret}\n${clientIp}`);
    const rate = await store.checkRate(bucket, now);
    if (!rate.allowed) return json({ ok: false, code: "rate_limit" }, 429, { "Retry-After": String(rate.retryAfter) });
    const stored = await store.insert(record, fingerprint, now);
    if (stored?.fingerprint !== fingerprint) return json({ ok: false, code: "request_conflict" }, 409);
    return json({ ok: true, preview }, 201);
  } catch {
    return json({ ok: false, code: "temporarily_unavailable" }, 503);
  }
}
