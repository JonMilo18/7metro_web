import { copyFile, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { APP_FILES, APP_DIRECTORIES } from "./app-files.mjs";

export function mountedServiceWorker(source) {
  const shell = source.match(/const SHELL = (\[[\s\S]*?\]);/);
  const version = source.match(/const CACHE = "7metro-v(\d+)";/)?.[1];
  const pushStart = source.indexOf("function pushBinding(");
  if (!shell || !version || pushStart < 0) throw new Error("Unrecognized app service worker; update the mount builder before publishing");
  const resources = JSON.parse(shell[1]).map(path => `/app/${path.replace(/^\.\//, "")}`);
  // Keep the existing root registration and push subscription; only cache the /app area.
  const cacheSource = `// 7metro: /app mount, retaining the existing root PWA registration.
const CACHE = "7metro-app-v${version}-mount2";
const APP_BASE = new URL("/app/", self.location.origin);
const SHELL = ${JSON.stringify(resources, null, 2)};
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key !== CACHE && (/^7metro-v\\d+$/.test(key) || /^7metro-app-v\\d+-mount\\d+$/.test(key)))
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && url.pathname === "/index.html") {
    event.respondWith(Response.redirect(new URL("/app/" + url.search, url.origin), 302));
    return;
  }
  if (!url.pathname.startsWith("/app/")) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request, {cache:"no-cache"}).then(response => {
      if (response.ok && response.headers.get("Content-Type")?.includes("text/html")) {
        event.waitUntil(caches.open(CACHE).then(cache => cache.put(new URL("index.html", APP_BASE), response.clone())));
      }
      return response;
    }).catch(async () => {
      const saved = await caches.match(new URL("index.html", APP_BASE));
      // Cloudflare redirects index.html to its directory. A cached redirected
      // Response cannot be returned to an offline navigation with redirect:manual.
      return saved ? new Response(saved.body, {status:saved.status,statusText:saved.statusText,headers:saved.headers}) : new Response("Offline", {status:503});
    }));
    return;
  }
  event.respondWith(caches.match(request).then(hit => hit || fetch(request).then(response => {
    if (response.ok) event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, response.clone())));
    return response;
  })));
});
`;
  let pushSource = source.slice(pushStart);
  if (!pushSource.includes('scope = new URL(self.registration.scope)')) throw new Error("Unrecognized push navigation");
  pushSource = pushSource
    .replaceAll('new URL("icons/icon-192.png", self.registration.scope)', 'new URL("icons/icon-192.png", APP_BASE)')
    .replace('scope = new URL(self.registration.scope)', 'scope = new URL(APP_BASE)');
  return cacheSource + "\n" + pushSource;
}

export async function prepareApp(sourceDirectory, destinationDirectory) {
  await mkdir(destinationDirectory, { recursive: true });
  for (const file of APP_FILES) await copyFile(new URL(file, sourceDirectory), new URL(file, destinationDirectory));
  for (const dir of APP_DIRECTORIES) await cp(new URL(dir, sourceDirectory), new URL(dir, destinationDirectory), { recursive: true });
  const htmlPath = new URL("index.html", destinationDirectory);
  const html = await readFile(htmlPath, "utf8");
  if (/<base\b/i.test(html) || !/<head>/.test(html)) throw new Error("App document base needs a manual review");
  await writeFile(htmlPath, html.replace("<head>", '<head>\n<base href="/app/">'), "utf8");
  for (const file of ["manifest.json", "manifest.webmanifest"]) {
    const manifest = JSON.parse(await readFile(new URL(file, destinationDirectory), "utf8"));
    Object.assign(manifest, { id: "/", start_url: "/app/", scope: "/app/" });
    await writeFile(new URL(file, destinationDirectory), JSON.stringify(manifest, null, 2) + "\n");
  }
  for (const file of ["app.js", "push.js"]) {
    const path = new URL(file, destinationDirectory);
    const source = await readFile(path, "utf8");
    const registration = 'navigator.serviceWorker.register("sw.js",';
    if (source.split(registration).length !== 2) throw new Error(`Unrecognized service worker registration in ${file}`);
    await writeFile(path, source.replace(registration, 'navigator.serviceWorker.register("/sw.js",'));
  }
  const sw = await readFile(new URL("sw.js", sourceDirectory), "utf8");
  await writeFile(new URL("sw.js", destinationDirectory), mountedServiceWorker(sw));
}
