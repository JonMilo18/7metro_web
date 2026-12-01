"use strict";
(function () {
  var pending = null, checkedToken = "", checkedAt = 0;
  var knownToken = token, logicalIdentity = token;
  function identity() {
    if (knownToken !== token) { knownToken = token; logicalIdentity = token; }
    return logicalIdentity;
  }
  async function digest(value) {
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))))
      .map(function (byte) { return byte.toString(16).padStart(2, "0"); }).join("");
  }
  async function adopt(next, previous, publish) {
    identity();
    if (!next || token !== previous) return;
    var previousHash = publish ? await digest(previous) : "";
    if (window.AppOffline && user && user.id_erabiltzailea) await window.AppOffline.rememberIdentity(next, user).catch(function () {});
    if (token !== previous) return;
    knownToken = next; token = next; saveLocal("7metro-supabase-token", next);
    if (publish) saveLocal("7metro-session-rotation", JSON.stringify({ from: previousHash, to: next, at: Date.now() }));
  }
  async function receiveRotation() {
    try {
      var update = JSON.parse(readStore("7metro-session-rotation") || "null");
      var previous = token;
      if (update && update.to === previous) return;
      if (previous && update && typeof update.to === "string" && update.at > Date.now() - 600000 && update.from === await digest(previous)) await adopt(update.to, previous, false);
    } catch (error) { /* A corrupt local preference must not prevent online login. */ }
  }
  async function prepare(signal) {
    identity();
    if (!token || !navigator.onLine || !user || !user.id_erabiltzailea) return;
    if (pending) return pending;
    pending = (async function () {
      await receiveRotation();
      if (token === checkedToken && Date.now() - checkedAt < 3600000) return;
      var previous = token;
      var result = await requestImpl({ action: "session_rotate" }, false, signal);
      if (result.token) await adopt(result.token, previous, true);
      checkedToken = token; checkedAt = Date.now();
    })();
    try { await pending; } finally { pending = null; }
  }
  window.addEventListener("storage", function (event) { if (event.key === "7metro-session-rotation") receiveRotation(); });
  window.SessionSecurity = { prepare: prepare, identity: identity };

  var dialog = document.getElementById("session-devices-dialog");
  if (!dialog) return;
  var list = document.getElementById("session-devices-list"), error = document.getElementById("session-devices-error");
  async function load() {
    error.hidden = true;
    list.innerHTML = '<li class="empty">' + esc(t("Kargatzen...")) + '</li>';
    try {
      var result = await request({ action: "session_list" });
      list.innerHTML = result.sessions.map(function (item) {
        return '<li class="item"><div class="item-main"><strong>' + esc(item.device) + '</strong><small>' +
          esc(new Date(item.last_seen_at).toLocaleString(I18n.locale())) + '</small></div>' + (item.current ? '<span class="muted">' + esc(t("Uneko saioa")) + '</span>' :
          '<button class="btn danger" type="button" data-revoke-session="' + esc(item.id) + '">' + esc(t("Saioa itxi")) + '</button>') + '</li>';
      }).join("");
    } catch (failure) { list.innerHTML = ""; error.textContent = failure.message; error.hidden = false; }
  }
  document.querySelectorAll("[data-open-sessions]").forEach(function (button) { button.addEventListener("click", function () { dialog.showModal(); load(); }); });
  document.getElementById("session-devices-close").addEventListener("click", function () { dialog.close(); });
  list.addEventListener("click", async function (event) {
    var button = event.target.closest("[data-revoke-session]"); if (!button) return;
    button.disabled = true;
    try { await request({ action: "session_revoke", id: button.dataset.revokeSession }); await load(); }
    catch (failure) { error.textContent = failure.message; error.hidden = false; button.disabled = false; }
  });
})();
