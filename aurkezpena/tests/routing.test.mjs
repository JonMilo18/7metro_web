import test, { before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import worker from "../worker.mjs";
import { APP_FILES, APP_DIRECTORIES } from "../app-files.mjs";

const directory = new URL("../", import.meta.url);
before(() => execFileSync(process.execPath, [fileURLToPath(new URL("build.mjs", directory))], { stdio: "pipe" }));

test("landing, app and feedback endpoints use distinct routes and security headers", async () => {
  const paths = [];
  const env = { ASSETS: { async fetch(request) { paths.push(new URL(request.url).pathname); return new Response("public document"); } } };
  const home = await worker.fetch(new Request("https://7-metro.com/"), env);
  assert.match(home.headers.get("Content-Security-Policy"), /script-src 'self'/);
  const app = await worker.fetch(new Request("https://7-metro.com/app/"), env);
  assert.equal(app.headers.has("Content-Security-Policy"), false, "The existing app requires its inline scripts");
  assert.deepEqual(paths, ["/", "/app/"]);
  const api = await worker.fetch(new Request("https://7-metro.com/api/feedback"), env);
  assert.equal(api.status, 405);
});

test("the app entry and old bookmarks preserve query parameters", async () => {
  for (const [path, expected] of [["/app?notification=17", "/app/?notification=17"], ["/index.html?notification=17", "/app/?notification=17"], ["/app.js?v=227", "/app/app.js?v=227"], ["/irudiak/Zelaia.svg", "/app/irudiak/Zelaia.svg"]]) {
    const response = await worker.fetch(new Request(`https://7-metro.com${path}`), {});
    assert.equal(response.status, 308);
    assert.equal(response.headers.get("Location"), `https://7-metro.com${expected}`);
  }
});

test("root manifest and service worker remain available to existing installations", async () => {
  const env = { ASSETS: { async fetch(request) { return new Response(new URL(request.url).pathname); } } };
  const sw = await worker.fetch(new Request("https://7-metro.com/sw.js"), env);
  assert.equal(await sw.text(), "/app/sw.js");
  assert.equal(sw.headers.get("Service-Worker-Allowed"), "/");
  assert.equal(sw.headers.get("Cache-Control"), "no-cache");
  const manifest = await worker.fetch(new Request("https://7-metro.com/manifest.json"), env);
  assert.equal(await manifest.text(), "/app/manifest.json");
});

test("the app build preserves PWA identity and the existing push registration", async () => {
  const read = file => readFile(new URL(`dist/app/${file}`, directory), "utf8");
  const html = await read("index.html");
  assert.match(html, /<base href="\/app\/">/);
  for (const file of ["manifest.json", "manifest.webmanifest"]) {
    const manifest = JSON.parse(await read(file));
    assert.equal(manifest.id, "/");
    assert.equal(manifest.start_url, "/app/");
    assert.equal(manifest.scope, "/app/");
  }
  for (const file of ["app.js", "push.js"]) assert.match(await read(file), /serviceWorker\.register\("\/sw\.js",/);
  for (const file of APP_FILES) await readFile(new URL(`dist/app/${file}`, directory));
  for (const dir of APP_DIRECTORIES) assert.ok((await readdir(new URL(`dist/app/${dir}/`, directory))).length);
  const published = await readdir(new URL("dist/", directory));
  assert.deepEqual(published.sort(), ["app", "assets", "index.html", "main.js", "pwa-migration.js", "styles.css"]);
});

test("the migration worker leaves the presentation uncached and keeps app offline navigation", async () => {
  const handlers = {};
  const deleted = [];
  const opened = [];
  const caches = {
    async keys() { return cacheKeys; },
    async delete(key) { deleted.push(key); },
    async match() {
      const response = new Response("offline app");
      Object.defineProperty(response, "redirected", { value: true });
      return response;
    }
  };
  const self = {
    location: new URL("https://7-metro.com/sw.js"),
    registration: { scope: "https://7-metro.com/" },
    clients: { async claim() {}, async matchAll() { return []; }, async openWindow(url) { opened.push(url); } },
    addEventListener(type, handler) { handlers[type] = handler; }
  };
  const source = await readFile(new URL("dist/app/sw.js", directory), "utf8");
  const currentCache = source.match(/const CACHE = "([^"]+)";/)[1];
  const cacheKeys = ["7metro-v227", "7metro-app-v227-mount1", "7metro-app-v227-mount2", currentCache, "another-application"];
  vm.runInNewContext(source, { self, caches, URL, Response, fetch: async () => { throw new Error("offline"); } });
  let activation;
  handlers.activate({ waitUntil(task) { activation = task; } });
  await activation;
  assert.deepEqual(deleted, ["7metro-v227", "7metro-app-v227-mount1", "7metro-app-v227-mount2"]);
  for (const path of ["/", "/main.js", "/api/feedback"]) {
    let intercepted = false;
    handlers.fetch({ request: { url: `https://7-metro.com${path}`, method: "GET", mode: "navigate" }, respondWith() { intercepted = true; } });
    assert.equal(intercepted, false, path);
  }
  let offline;
  handlers.fetch({ request: { url: "https://7-metro.com/app/", method: "GET", mode: "navigate" }, respondWith(task) { offline = task; } });
  const offlineResponse = await offline;
  assert.equal(offlineResponse.redirected, false);
  assert.equal(await offlineResponse.text(), "offline app");
  let navigation;
  handlers.notificationclick({ notification: { close() {}, data: { id: 21 } }, waitUntil(task) { navigation = task; } });
  await navigation;
  assert.deepEqual(opened, ["https://7-metro.com/app/index.html?notification=21"]);
  assert.ok(handlers.push && handlers.message, "Existing push and logout binding handlers must remain");
  assert.doesNotMatch(source, /\.unregister\(|\.unsubscribe\(/);
});
