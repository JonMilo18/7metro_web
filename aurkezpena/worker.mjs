import { createFeedbackStore, handleFeedback, SECURITY_HEADERS } from "./backend/feedback.mjs";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/feedback") {
      return handleFeedback(request, {
        store: env.FEEDBACK_DB ? createFeedbackStore(env.FEEDBACK_DB) : null,
        clientIp: request.headers.get("CF-Connecting-IP"),
        rateSecret: env.FEEDBACK_RATE_SECRET
      });
    }
    if (!env.ASSETS) return new Response("Unavailable", { status: 503, headers: SECURITY_HEADERS });
    const asset = await env.ASSETS.fetch(request);
    const response = new Response(asset.body, asset);
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(key, value);
    return response;
  }
};
