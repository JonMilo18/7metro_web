import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve, sep } from "node:path";
import { createFeedbackStore, handleFeedback, MAX_BODY_BYTES, SECURITY_HEADERS } from "./backend/feedback.mjs";
import { sqliteAdapter } from "./backend/sqlite.mjs";

const root = new URL("./", import.meta.url);
const dataDirectory = process.env.FEEDBACK_DATA_DIR
  ? pathToFileURL(`${resolve(process.env.FEEDBACK_DATA_DIR)}${sep}`)
  : new URL(".data/", root);
await mkdir(dataDirectory, { recursive: true });
const database = new DatabaseSync(fileURLToPath(new URL("feedback.sqlite", dataDirectory)));
database.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
database.exec(await readFile(new URL("backend/migrations/0001_feedback.sql", root), "utf8"));
const store = createFeedbackStore(sqliteAdapter(database));
const secretPath = new URL("rate-secret", dataDirectory);
let rateSecret;
try { rateSecret = await readFile(secretPath, "utf8"); }
catch (error) {
  if (error.code !== "ENOENT") throw error;
  const { writeFile } = await import("node:fs/promises");
  rateSecret = randomBytes(32).toString("hex");
  await writeFile(secretPath, rateSecret, { mode: 0o600, flag: "wx" });
}

const files = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/main.js", ["main.js", "text/javascript; charset=utf-8"]],
  ["/pwa-migration.js", ["pwa-migration.js", "text/javascript; charset=utf-8"]],
  ["/assets/logo-dark.png", ["assets/logo-dark.png", "image/png"]],
  ["/assets/logo-light.png", ["assets/logo-light.png", "image/png"]],
  ["/assets/favicon.png", ["assets/favicon.png", "image/png"]],
  ["/assets/half-court.svg", ["assets/half-court.svg", "image/svg+xml"]]
]);
const port = Number(process.env.PORT || 8765);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid preview port");

async function serve(incoming, outgoing) {
  const headers = { ...SECURITY_HEADERS, "Cache-Control": "no-store" };
  const host = incoming.headers.host;
  if (![ `127.0.0.1:${port}`, `localhost:${port}` ].includes(host)) {
    outgoing.writeHead(403, headers).end("Forbidden");
    return;
  }
  const url = new URL(incoming.url, `http://${host}`);
  if (url.pathname === "/api/feedback") {
    const chunks = [];
    let size = 0;
    for await (const chunk of incoming) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        outgoing.writeHead(413, { ...headers, "Content-Type": "application/json" }).end(JSON.stringify({ ok: false, code: "body_too_large" }));
        return;
      }
      chunks.push(chunk);
    }
    const request = new Request(url, {
      method: incoming.method,
      headers: incoming.headers,
      ...(incoming.method !== "GET" && incoming.method !== "HEAD" ? { body: Buffer.concat(chunks) } : {})
    });
    const response = await handleFeedback(request, { store, clientIp: incoming.socket.remoteAddress, rateSecret, preview: true });
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
    return;
  }
  const file = files.get(url.pathname);
  if (!file || !["GET", "HEAD"].includes(incoming.method)) {
    outgoing.writeHead(404, headers).end("Not found");
    return;
  }
  const content = await readFile(new URL(file[0], root));
  outgoing.writeHead(200, { ...headers, "Content-Type": file[1], "Content-Length": content.length });
  outgoing.end(incoming.method === "HEAD" ? undefined : content);
}

const server = createServer((incoming, outgoing) => {
  serve(incoming, outgoing).catch(() => {
    if (!outgoing.headersSent) outgoing.writeHead(500, { ...SECURITY_HEADERS, "Content-Type": "text/plain" });
    outgoing.end("Preview unavailable");
  });
});
server.listen(port, "127.0.0.1", () => {
  console.log(`7metro — tokiko aurrebista / vista previa local: http://127.0.0.1:${port}`);
  console.log("Ctrl+C: gelditu / detener. Mezuak / mensajes: aurkezpena/.data/feedback.sqlite");
});
server.on("error", error => { database.close(); console.error(error.message); process.exitCode = 1; });
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => { database.close(); process.exit(0); }));
}
