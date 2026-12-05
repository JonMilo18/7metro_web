import { createFeedbackStore, handleFeedback, SECURITY_HEADERS } from "./backend/feedback.mjs";
import { legacyAppPath } from "./app-files.mjs";

const APP_HEADERS = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin" };

async function serveAsset(request, env, pathname, app = false) {
  if (!env.ASSETS) return new Response("Unavailable", { status: 503, headers: APP_HEADERS });
  const url = new URL(request.url);
  url.pathname = pathname;
  const asset = await env.ASSETS.fetch(new Request(url, request));
  const response = new Response(asset.body, asset);
  for (const [key, value] of Object.entries(app ? APP_HEADERS : SECURITY_HEADERS)) response.headers.set(key, value);
  if (pathname === "/app/sw.js") {
    response.headers.set("Service-Worker-Allowed", "/");
    response.headers.set("Cache-Control", "no-cache");
  }
  return response;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/feedback") {
      return handleFeedback(request, {
        store: env.FEEDBACK_DB ? createFeedbackStore(env.FEEDBACK_DB) : null,
        clientIp: request.headers.get("CF-Connecting-IP"),
        rateSecret: env.FEEDBACK_RATE_SECRET,
        preview: env.PREVIEW === true
      });
    }
    if (url.pathname === "/sw.js") return serveAsset(request, env, "/app/sw.js", true);
    if (["/manifest.json", "/manifest.webmanifest"].includes(url.pathname)) return serveAsset(request, env, `/app${url.pathname}`, true);
    if (url.pathname === "/app") {
      url.pathname = "/app/";
      return Response.redirect(url, 308);
    }
    const legacy = legacyAppPath(url.pathname);
    if (legacy) {
      url.pathname = legacy;
      return Response.redirect(url, 308);
    }
    return serveAsset(request, env, url.pathname, url.pathname.startsWith("/app/"));
  }
};
