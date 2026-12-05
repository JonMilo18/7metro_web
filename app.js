"use strict";

// Keep scrolling the page without accidentally changing a focused number field.
document.addEventListener("wheel", function (event) {
  if (event.target instanceof HTMLInputElement && event.target.type === "number" && document.activeElement === event.target) {
    event.target.blur();
  }
}, { capture: true, passive: true });

// Safari can ignore viewport zoom restrictions. Block its pinch gestures as
// well as multi-touch browser zoom, while preserving one-finger scrolling.
(function () {
  function preventPinch(event) {
    if (event.cancelable && (event.type.indexOf("gesture") === 0 || (event.touches && event.touches.length > 1))) event.preventDefault();
  }
  ["gesturestart", "gesturechange", "gestureend", "touchstart", "touchmove"].forEach(function (type) {
    document.addEventListener(type, preventPinch, { passive: false, capture: true });
  });
})();

var DEFAULT_API_URL = "https://txkjflrtoziscqcytpbc.supabase.co";
var DEFAULT_API_KEY = "sb_publishable_R2yjFvK-Z7ezWbXVi2KqmA_dzox4-pd";
var t = window.I18n.t;
var $ = function (id) { return document.getElementById(id); };
document.querySelectorAll("[data-copyright-year]").forEach(function (element) {
  element.textContent = String(new Date().getFullYear());
});
var readStore = function (key) {
  try { return localStorage.getItem(key) || ""; }
  catch (error) { console.error(t("Ezin izan da tokiko biltegia irakurri"), error); return ""; }
};
// Supabase connection details are deployment configuration, not account
// settings. Keep them internal so users cannot alter the app endpoint.
var apiBase = DEFAULT_API_URL;
var apiKey = DEFAULT_API_KEY;
try {
  localStorage.removeItem("7metro-supabase-url");
  localStorage.removeItem("7metro-supabase-key");
} catch (error) { console.error(t("Ezin izan da konexio-ezarpen zaharrak garbitu"), error); }
var token = readStore("7metro-supabase-token");
var userName = readStore("7metro-username");
var user = userName ? { izena: userName } : null, teamId = Number(readStore("7metro-team-id")) || 0, team = null;
var teams = [], tables = {}, players = [], exercises = [], sessions = [], matches = [];
var matchPlayersTeam = 0;
var macros = [], micros = [], playerStats = [], toastTimer, installPrompt = null;
var loadingCount = 0, loadingDelay = 0;
var exerciseEditContext = null, exerciseEditBusy = false, exerciseEditSequence = 0;
var boardState = { fondo: "Zelaia", posizioak: {}, marrazkiak: [], animazioa: [] };
var boardTool = "move", boardSelection = null, boardPointer = null, boardImages = {};
var boardRenderings = new WeakMap();
var boardResizeObserver = new ResizeObserver(function (entries) {
  entries.forEach(function (entry) {
    var canvas = entry.target, rendering = boardRenderings.get(canvas);
    if (!canvas.isConnected) { boardResizeObserver.unobserve(canvas); boardRenderings.delete(canvas); return; }
    if (rendering && canvas.clientWidth && canvas.clientHeight) drawBoard(canvas, rendering.state, rendering.selection);
  });
});
var boardResizeFrame = 0;
window.addEventListener("resize", function () {
  cancelAnimationFrame(boardResizeFrame);
  boardResizeFrame = requestAnimationFrame(redrawVisibleBoards);
});
var boardCurve = 0;
var boardFrameIndex = -1, boardAnimationRaf = 0, boardPlaybackFrame = -1;
var previewAnimation = null, previewAnimationFrame = 0;
var sessionView = { ids: [], index: 0, raf: 0 };
var sessionViewReturn = "v-sessions";
var sessionSelection = [];
var sessionEditor = { mode: "create", source: null, snapshot: null };
var sessionEditorBusy = false, sessionLoadSequence = 0, sessionCleanDraft = "";
var sessionReferenceExercises = [];
var activeSessionGroup = null;
var sessionDragState = null;
var sessionCategoryFilter = "";
var planMonth = new Date();
planMonth.setDate(1);
var planActivityContext = null;
var planView = window.matchMedia("(max-width: 680px)").matches ? "agenda" : "month";
var planFormContext = null;
var PLAN_MONTHS = ["Urtarrila", "Otsaila", "Martxoa", "Apirila", "Maiatza", "Ekaina",
  "Uztaila", "Abuztua", "Iraila", "Urria", "Azaroa", "Abendua"];
var MACRO_PALETTE = ["#0044EE", "#12399C", "#315FC8", "#0A2260",
  "#1E52C7", "#0038D1", "#526FBA", "#163FBA"];
var MICRO_TYPE_COLORS = {
  "Egokitzapena": "#1E52C7", "Karga": "#0044EE", "Inpaktua": "#12399C",
  "Aktibazioa": "#315FC8", "Lehia": "#0A2260", "Berreskurapena": "#526FBA"
};
var MICRO_TYPES = Object.keys(MICRO_TYPE_COLORS);

function notify(message, type) {
  var box = $("toast");
  box.textContent = t(message);
  box.className = "notice" + (type ? " " + type : "");
  if (window.AppMotion) window.AppMotion.enter(box);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { box.classList.add("hidden"); }, 5000);
}

function loadingStart() {
  loadingCount++;
  if (loadingCount !== 1) return;
  clearTimeout(loadingDelay);
  loadingDelay = setTimeout(function () {
    if (loadingCount > 0) $("loading-indicator").hidden = false;
  }, 140);
}

function loadingEnd() {
  loadingCount = Math.max(0, loadingCount - 1);
  if (loadingCount !== 0) return;
  clearTimeout(loadingDelay);
  $("loading-indicator").hidden = true;
}

function saveLocal(key, value) {
  try { localStorage.setItem(key, value); }
  catch (error) {
    console.error(t("Ezin izan da tokiko datua gorde"), error);
    throw new Error(t("Ezin izan dira saio-datuak gorde nabigatzailean"));
  }
}

function setColorTheme(theme, persist) {
  var mode = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode;
  var themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.content = mode === "light" ? "#FFFFFF" : "#060E1A";
  document.querySelectorAll("[data-theme-choice]").forEach(function (button) {
    button.setAttribute("aria-pressed", String(button.dataset.themeChoice === mode));
  });
  if (persist) {
    try { localStorage.setItem("7metro-theme", mode); }
    catch (error) { console.error(t("Ezin izan da itxura gordeta utzi"), error); }
  }
}

setColorTheme(readStore("7metro-theme") || "dark", false);

// Re-render interface messages in place while preserving every unfinished form.
function languageDraft() {
  var fields = Array.from(document.querySelectorAll("input,select,textarea")).map(function (field) {
    var path = [], node = field;
    while (node && !node.id) {
      var siblings = Array.from(node.parentElement.children).filter(function (sibling) { return sibling.tagName === node.tagName; });
      path.unshift(node.tagName.toLowerCase() + ":nth-of-type(" + (siblings.indexOf(node) + 1) + ")");
      node = node.parentElement;
    }
    return { selector: "#" + CSS.escape(node.id) + (path.length ? ">" + path.join(">") : ""),
      value: field.value, checked: field.checked, disabled: field.disabled };
  });
  return function () {
    fields.forEach(function (saved) {
      var field = document.querySelector(saved.selector);
      if (!field) return;
      field.value = saved.value;
      if ("checked" in field) field.checked = saved.checked;
      field.disabled = saved.disabled;
    });
  };
}

window.addEventListener("languagechange", function () {
  renderAccountIdentity();
  renderExerciseEditor();
  if ($("plan-activity-dialog").open) renderPlanningActivity();
  if ($("account-settings-dialog").open) {
    $("account-settings-title").textContent = t(!$("account-delete-form").hidden ? "Kontua ezabatu" : $("account-password-form").hidden ? "Erabiltzaile-izena aldatu" : "Pasahitza aldatu");
    if (accountDeletionPreview) renderAccountDeletionPreview();
  }
  var restore = languageDraft(), scrollX = window.scrollX, scrollY = window.scrollY;
  var editor = $("match-edit-form"), editingMatch = editor && editor.dataset.matchEditId;
  stopExerciseAnimation(); stopBoardAnimation();
  renderPlayers(); renderExercises(); renderSessions(); renderMatches(); renderCycles(); renderDashboard();
  renderFriends(); renderTeamInvitations();
  if ($("v-session-detail").dataset.sessionId) renderSavedSession($("v-session-detail").dataset.sessionId);
  if (editingMatch) renderMatchEditor(editingMatch, false);
  if (planFormContext) openPlanForm(planFormContext.kind, planFormContext.id);
  renderSessionBoard(); renderShotGoalZones(); updateBoardAnimationControls();
  restore();
  renderStats(); updateSessionTimeBar(); updateShareExerciseCount(); scoreRender(); drawShotCanvases();
  renderSessionEditor();
  $("score-save-status").textContent = scoreboard.savedMatchId ? t("Partida gordeta dago.") : t("Oraindik ez da gorde.");
  $("shot-record").textContent = shotTargetEvent ? t("Kokapena gorde") : t("Jaurtiketa erregistratu");
  $("shot-context").textContent = shotTargetEvent ? t("Kokapena gehitu: ") + scoreEventText(shotTargetEvent) : t("Jaurtiketa berria");
  updateInstallUI();
  $("score-fullscreen").querySelector(".score-fullscreen-label").textContent = scoreMatchMode ? t("Irten") : t("Partida modua");
  $("score-fullscreen").setAttribute("aria-label", scoreMatchMode ? t("Partida modutik irten") : t("Pantaila osoko partida modua ireki"));
  $("session-preview-play").textContent = t("Animazioa ikusi");
  clearTimeout(toastTimer); $("toast").classList.add("hidden");
  setMobileMenu($("nav").classList.contains("menu-open"));
  if (window.InsightsUI) window.InsightsUI.refresh();
  window.scrollTo(scrollX, scrollY);
});

function esc(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

function endpoint() {
  var parsed;
  try { parsed = new URL(apiBase); }
  catch (error) { throw new Error(t("Supabase proiektuaren URL-a ez da baliozkoa")); }
  if (parsed.protocol !== "https:") throw new Error(t("Supabase proiektuaren URL-ak HTTPS erabili behar du"));
  return parsed.toString().replace(/\/+$/, "") + "/functions/v1/metro-api";
}

async function request(payload, anonymous) {
  var finish = window.AppMotion && window.AppMotion.saving(payload.action);
  loadingStart();
  try {
    var result = window.AppOffline ? await window.AppOffline.perform(payload, anonymous, function (signal) { return requestImpl(payload, anonymous, signal); }) : await requestImpl(payload, anonymous);
    if (finish) finish(true);
    return result;
  } catch (error) {
    if (finish) finish(false);
    throw error;
  }
  finally { loadingEnd(); }
}

async function requestImpl(payload, anonymous, signal) {
  if (["team_snapshot", "pwa_snapshot"].includes(payload.action) && window.PagedData) return window.PagedData.snapshot(payload, signal);
  var sessionToken = token;
  var headers = { "Accept": "application/json", "Content-Type": "application/json", "apikey": apiKey };
  if (token && !anonymous) headers["x-7metro-session"] = token;
  var response;
  try {
    response = await fetch(endpoint(), {
      method: "POST", headers: headers, body: JSON.stringify(payload), cache: "no-store", signal: signal
    });
  } catch (error) {
    var networkError = new Error(t("Ezin da konektatu. Egiaztatu Interneteko konexioa."));
    networkError.network = true;
    throw networkError;
  }
  var result;
  try { result = await response.json(); }
  catch (error) {
    if (response.ok) {
      var unreadable = new Error(t("Supabasek JSON erantzun baliogabea bidali du"));
      unreadable.network = true; throw unreadable;
    }
    result = {};
  }
  if (response.status === 401 && token === sessionToken && token && !anonymous) {
    if (window.AppOffline) await window.AppOffline.forgetSession();
    token = "";
    user = null;
    localStorage.removeItem("7metro-supabase-token");
    localStorage.removeItem("7metro-username");
    showLogin();
    var expired = new Error(t("Online saioa iraungi da; hasi saioa berriro")); expired.status = 401; throw expired;
  }
  if (!response.ok) {
    if (payload.action === "pwa_create_match" && /usuario o contrase(?:ñ|Ã±)a no v[aá]lidos/i.test(String(result.error || ""))) {
      throw new Error(t("Supabaseko metro-api zaharkituta dago eta ez du markagailutik gordetzea onartzen. Backendaren eguneraketa argitaratu behar da."));
    }
    var failure = new Error(I18n.serverMessage(result.error) || (t("Supabase errorea (") + response.status + ")"));
    if (response.status === 429) failure.retryAfter = Math.max(1, Math.min(900,
      Number(response.headers.get("Retry-After")) || Number(result.retry_after) || 60));
    failure.status = response.status; throw failure;
  }
  return result;
}

function showLogin() {
  if (window.SessionRatings) window.SessionRatings.reset();
  resetExerciseEditor();
  if (window.SessionTemplates) window.SessionTemplates.reset();
  if ($("plan-activity-dialog").open) $("plan-activity-dialog").close();
  scoreCloseRoster();
  matchPlayersTeam = 0;
  if ($("account-settings-dialog").open) $("account-settings-dialog").close();
  closeSessionExercisePreview();
  sessionReferenceExercises = [];
  closeBoardFullscreen();
  if (window.PlayerStatistics) window.PlayerStatistics.reset();
  if (window.InboxUI) window.InboxUI.reset();
  if (window.WeeklyTraining) window.WeeklyTraining.reset();
  if (window.PushUI) window.PushUI.reset();
  if (window.PlayerPortal) window.PlayerPortal.reset();
  if (scoreMatchMode) scoreExitMatchMode();
  clearInterval(scoreTimer);
  scoreboard = { home: 0, away: 0, seconds: 0, period: 0, running: false, events: [], lastTick: 0, savedMatchId: null };
  scoreSaving = false;
  token = "";
  setMobileMenu(false);
  $("mobile-menu-toggle").hidden = true;
  $("workspace").classList.add("hidden");
  $("nav").classList.add("hidden");
  renderAccountIdentity("", "");
  $("v-login").classList.add("on");
  resetSessionEditor();
  if (window.AppOffline) window.AppOffline.render();
}

var accountIdentity = { name: "", team: "" };

function renderAccountIdentity(name, activeTeam) {
  if (arguments.length) accountIdentity = { name: String(name || ""), team: String(activeTeam || "") };
  var identity = accountIdentity, account = $("account");
  var inSidebar = !$("nav").classList.contains("hidden");
  if (inSidebar) $("nav-account").prepend(account);
  else $("notification-bell").before(account);
  document.body.classList.toggle("has-account", Boolean(identity.name));
  if (!identity.name) { account.replaceChildren(); account.removeAttribute("aria-label"); return; }
  var words = identity.name.trim().split(/\s+/);
  var initials = Array.from(words[0] || "").slice(0, 1).join("") +
    (words.length > 1 ? Array.from(words[words.length - 1]).slice(0, 1).join("") : "");
  account.setAttribute("role", "group");
  account.setAttribute("aria-label", t("Erabiltzailea") + ": " + identity.name +
    (identity.team ? " · " + t("Talde aktiboa") + ": " + identity.team : ""));
  account.innerHTML = '<span class="account-avatar" aria-hidden="true" translate="no">' + esc(initials.toLocaleUpperCase()) +
    '</span><span class="account-copy"><span class="account-name" translate="no" title="' + esc(identity.name) + '">' + esc(identity.name) + '</span>' +
    (identity.team ? '<span class="account-team" title="' + esc(t("Talde aktiboa") + ": " + identity.team) + '"><span translate="no">' + esc(identity.team) + '</span></span>' : "") + '</span>';
}

function showTeamPicker() {
  if (scoreMatchMode) scoreExitMatchMode();
  setMobileMenu(false);
  $("mobile-menu-toggle").hidden = true;
  $("workspace").classList.remove("hidden");
  $("team-picker").classList.remove("hidden");
  $("team-app").classList.add("hidden");
  $("nav").classList.add("hidden");
  $("v-login").classList.remove("on");
  renderAccountIdentity(user ? user.izena : "", "");
  $("team-select").innerHTML = teams.map(function (item) {
    return '<option value="' + Number(item.id_taldea) + '">' + esc(item.izena) + (item._role === "owner" ? t(" · Jabea") : t(" · Kidea")) + "</option>";
  }).join("");
  loadTeamInvitations();
  if (teams.some(function (item) { return Number(item.id_taldea) === teamId; })) {
    $("team-select").value = String(teamId);
  }
  $("open-team").disabled = teams.length === 0;
  updateTeamManagementControls();
}

function selectedTeamForManagement() {
  return teams.find(function (item) { return Number(item.id_taldea) === Number($("team-select").value); }) || null;
}

function updateTeamManagementControls() {
  var selected = selectedTeamForManagement(), isOwner = Boolean(selected && selected._role === "owner");
  $("rename-team").disabled = !isOwner;
  $("delete-team").disabled = !isOwner;
  $("team-management-note").hidden = !selected || isOwner;
}

var teamInvitations = null;

function renderTeamInvitations() {
  if (!teamInvitations) return;
  document.querySelectorAll("[data-team-invitations]").forEach(function (list) {
    var invitations = teamInvitations;
    list.innerHTML = invitations.length ? invitations.map(function (item) {
      var teamName = item.taldeak && item.taldeak.izena || t("Taldea");
      return '<li class="item"><div class="item-main"><strong>' + esc(teamName) + ("</strong><small>" + esc(t("Taldean sartzeko gonbidapena")) + "</small></div><button class=\"btn secondary\" type=\"button\" data-team-invitation=\"accept\" data-id=\"") + Number(item.id) + ("\">" + esc(t("Onartu")) + "</button><button class=\"btn danger\" type=\"button\" data-team-invitation=\"reject\" data-id=\"") + Number(item.id) + ("\">" + esc(t("Baztertu")) + "</button></li>");
    }).join("") : ("<li class=\"empty\">" + esc(t("Ez duzu talde-gonbidapenik.")) + "</li>");
  });
}

async function loadTeamInvitations() {
  var lists = document.querySelectorAll("[data-team-invitations]");
  var list = { set innerHTML(value) { lists.forEach(function (element) { element.innerHTML = value; }); } };
  list.innerHTML = ("<li class=\"empty\">" + esc(t("Gonbidapenak kargatzen…")) + "</li>");
  try {
    var result = await request({ action: "team_invitations" });
    var invitations = result.invitations || [];
    teamInvitations = invitations;
    renderTeamInvitations();
  } catch (error) {
    list.innerHTML = '<li class="notice error">' + esc(error.message) + '</li>';
  }
}

async function ensureActiveTeam() {
  if (teamId && teams.some(function (item) { return Number(item.id_taldea) === teamId; })) {
    await openTeam(teamId);
    return;
  }
  if (teams.length) {
    await openTeam(teams[0].id_taldea);
    return;
  }
  var name = user && user.izena && user.izena !== "Online" ? user.izena.trim() : "";
  if (name.length < 2) name = "Nire taldea";
  var result = await request({ action: "team_create", name: name });
  team = result.team;
  teams.push(team);
  await openTeam(team.id_taldea);
}

async function loadTeams(autoOpen) {
  var result = await request({ action: "teams_list" });
  teams = (result.teams || []).map(function (membership) {
    return Object.assign({}, membership.taldeak, { _role: membership.role });
  }).filter(function (item) { return item && item.id_taldea; });
  if (!teams.some(function (item) { return Number(item.id_taldea) === teamId; })) teamId = 0;
  if (autoOpen === false) { showTeamPicker(); return; }
  try { await ensureActiveTeam(); }
  catch (error) { showTeamPicker(); notify(error.message, "error"); }
}

async function openTeam(id) {
  if (window.AppOffline) await window.AppOffline.saveDraft();
  if (window.PlayerPortal) window.PlayerPortal.hide();
  var selected = teams.find(function (item) { return Number(item.id_taldea) === Number(id); });
  if (!selected) throw new Error(t("Aukeratutako taldea ez da aurkitu"));
  if (teamId !== Number(selected.id_taldea)) {
    resetExerciseEditor();
    if (window.SessionRatings) window.SessionRatings.reset();
    if (window.SessionTemplates) window.SessionTemplates.reset();
    if (window.WeeklyTraining) window.WeeklyTraining.reset();
    sessionLoadSequence++; sessionEditorBusy = false; sessionReferenceExercises = [];
    resetSessionEditor();
  }
  team = selected;
  teamId = Number(selected.id_taldea);
  await refreshAll();
  scoreRead();
  scoreRender();
  if (!window.AppOffline || !window.AppOffline.disconnected()) loadFriends();
  saveLocal("7metro-team-id", String(teamId));
  $("workspace").classList.remove("hidden");
  $("v-login").classList.remove("on");
  $("team-picker").classList.add("hidden");
  $("team-app").classList.remove("hidden");
  $("nav").classList.remove("hidden");
  $("mobile-menu-toggle").hidden = false;
  setMobileMenu(false);
  $("nav").setAttribute("aria-hidden", "false");
  $("nav").inert = false;
  renderAccountIdentity(user ? user.izena : "", selected.izena);
  selectSection("v-home");
  if (window.AppOffline) await window.AppOffline.teamOpened();
}

function localDateTime() {
  var date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function numberOrNull(value) { return value === "" ? null : Number(value); }
function playerName(player) { return [player.izena, player.abizena].filter(Boolean).join(" "); }
function formatDate(record) { return String(record.data_ordua || "").replace("T", " "); }
function formatDay(record) {
  var value = String(record.data_ordua || "").slice(0, 10);
  var parts = value.split("-");
  if (parts.length !== 3 || parts.some(function (part) { return !/^\d+$/.test(part); })) return value;
  return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).toLocaleDateString(I18n.locale());
}

function records(name) { return Array.isArray(tables[name]) ? tables[name] : []; }
function byPlayer(rows, id) {
  return rows.filter(function (row) { return Number(row.id_jokalaria) === Number(id); });
}

function parseBoardData(value) {
  if (!value) return null;
  try {
    var data = typeof value === "string" ? JSON.parse(value) : value;
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    return {
      fondo: ["Zelai-erdia", "Zuria"].includes(data.fondo) ? data.fondo : "Zelaia",
      posizioak: data.posizioak && typeof data.posizioak === "object"
        ? data.posizioak : (data.pos && typeof data.pos === "object" ? data.pos : {}),
      marrazkiak: Array.isArray(data.marrazkiak) ? data.marrazkiak : [],
      animazioa: Array.isArray(data.animazioa) ? data.animazioa : []
    };
  } catch (error) {
    console.error(t("Ezin izan dira arbelaren datuak irakurri"), error);
    return null;
  }
}

function drawBoard(canvas, state, selection) {
  if (!canvas) return;
  if (!boardRenderings.has(canvas)) boardResizeObserver.observe(canvas);
  boardRenderings.set(canvas, { state: state, selection: selection });
  if (canvas.clientWidth && canvas.clientHeight) {
    var density = Math.min(4, Math.max(1, window.devicePixelRatio || 1));
    var pixelWidth = Math.min(4096, Math.ceil(canvas.clientWidth * density));
    var pixelHeight = Math.round(pixelWidth * 5 / 8);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth; canvas.height = pixelHeight;
    }
  }
  var ctx = canvas.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(canvas.width / 800, canvas.height / 500);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  var width = 800, height = 500;
  var background = boardImages[state.fondo];
  if (state.fondo === "Zuria") {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
  } else if (background && background.complete && background.naturalWidth) {
    ctx.drawImage(background, 0, 0, width, height);
  } else {
    ctx.fillStyle = "#397b47";
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = "rgba(255,255,255,.82)";
    ctx.lineWidth = 3;
    ctx.setLineDash([]);
    ctx.strokeRect(14, 14, width - 28, height - 28);
    ctx.beginPath();
    ctx.moveTo(width / 2, 14);
    ctx.lineTo(width / 2, height - 14);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, 62, 0, Math.PI * 2);
    ctx.setLineDash([9, 8]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  (state.marrazkiak || []).forEach(function (shape, index) {
    if (!shape || !Array.isArray(shape.coords) || shape.coords.length < 2 ||
        !shape.coords.every(Number.isFinite)) return;
    var coords = shape.coords, type = shape.type;
    var strokeColor = "#000";
    var fillColor = "#000";
    ctx.strokeStyle = strokeColor;
    ctx.fillStyle = fillColor;
    ctx.lineWidth = Math.max(1, Number(shape.width) || 3);
    var dashParts = String(shape.dash || "").match(/\d+/g);
    ctx.setLineDash(dashParts ? dashParts.map(Number) : []);
    ctx.beginPath();
    if (type === "line" && coords.length >= 4) {
      traceBoardLine(ctx, shape);
      ctx.stroke();
      var end = coords.length - 2;
      if (shape.arrow === "last" || shape.arrow === "both") {
        drawBoardArrow(ctx, coords[end], coords[end + 1], coords[end - 2], coords[end - 1]);
      }
      if (shape.arrow === "first" || shape.arrow === "both") {
        drawBoardArrow(ctx, coords[0], coords[1], coords[2], coords[3]);
      }
    } else if (type === "polygon") {
      ctx.moveTo(coords[0], coords[1]);
      for (var p = 2; p + 1 < coords.length; p += 2) ctx.lineTo(coords[p], coords[p + 1]);
      ctx.closePath();
      if (shape.fill) { ctx.fillStyle = "#000"; ctx.fill(); }
      ctx.strokeStyle = "#000";
      ctx.stroke();
    } else if (type === "rectangle" || type === "oval") {
      var x = Math.min(coords[0], coords[2]), y = Math.min(coords[1], coords[3]);
      var w = Math.abs(coords[2] - coords[0]), h = Math.abs(coords[3] - coords[1]);
      if (type === "rectangle") ctx.strokeRect(x, y, w, h);
      else { ctx.ellipse(x + w / 2, y + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2); ctx.stroke(); }
    } else if (type === "text") {
      ctx.setLineDash([]);
      ctx.font = "600 16px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(shape.text || ""), coords[0], coords[1], 220);
    }
    ctx.setLineDash([]);
    if (selection && selection.kind === "drawing" && selection.index === index) {
      ctx.strokeStyle = "#ffe14a";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      var bounds = boardShapeBounds(coords);
      ctx.strokeRect(bounds.left - 7, bounds.top - 7, bounds.right - bounds.left + 14, bounds.bottom - bounds.top + 14);
      ctx.setLineDash([]);
    }
  });
  Object.keys(state.posizioak || {}).forEach(function (tag) {
    var position = state.posizioak[tag];
    if (!position || !Number.isFinite(Number(position.x)) || !Number.isFinite(Number(position.y))) return;
    var x = Number(position.x), y = Number(position.y), color = "#1f538d", label = "";
    if (/^g\d/.test(tag)) color = "#8d1f1f";
    else if (/^h\d/.test(tag)) color = "#d4af00";
    else if (tag.indexOf("baloia") === 0) color = "#d4af37";
    else if (tag.indexOf("poste_") === 0) color = "#ff8c00";
    else if (tag.indexOf("maniku_") === 0) color = "#777";
    else if (tag.indexOf("disko_") === 0) color = "#2ecc71";
    label = tag.match(/^(?:u|g|h)(\d+)$/)?.[1] || "";
    if (tag.indexOf("poste_") === 0) {
      var selectedCone = selection && selection.kind === "token" && selection.tag === tag;
      var coneScale = selectedCone ? 1.18 : 1;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(coneScale, coneScale);
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(8, 8);
      ctx.lineTo(12, 12);
      ctx.lineTo(-12, 12);
      ctx.lineTo(-8, 8);
      ctx.closePath();
      ctx.fillStyle = "#ff8c00";
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-7, 5);
      ctx.lineTo(7, 5);
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
      return;
    }
    var radius = tag.indexOf("baloia") === 0 ? 8 : 15;
    ctx.beginPath();
    ctx.arc(x, y, radius + (selection && selection.kind === "token" && selection.tag === tag ? 4 : 0), 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = "white";
    ctx.lineWidth = 2;
    ctx.stroke();
    if (label) {
      ctx.fillStyle = "white";
      ctx.font = "bold 12px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x, y);
    } else if (/^(poste|maniku|disko)_/.test(tag)) {
      ctx.fillStyle = tag.indexOf("disko") === 0 ? "#102010" : "white";
      ctx.font = "bold 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tag.indexOf("poste") === 0 ? "P" : tag.indexOf("maniku") === 0 ? "M" : "D", x, y);
    }
  });
  ctx.restore();
}

function boardShapeBounds(coords) {
  var xs = coords.filter(function (_, i) { return i % 2 === 0; });
  var ys = coords.filter(function (_, i) { return i % 2 === 1; });
  return { left: Math.min.apply(null, xs), right: Math.max.apply(null, xs),
    top: Math.min.apply(null, ys), bottom: Math.max.apply(null, ys) };
}

function traceBoardLine(ctx, shape) {
  var c = shape.coords, curved = shape.smooth && !/^(0|false)$/i.test(String(shape.smooth));
  ctx.moveTo(c[0], c[1]);
  if (curved && c.length >= 6) {
    for (var i = 2; i < c.length - 2; i += 2) {
      var last = i === c.length - 4;
      ctx.quadraticCurveTo(c[i], c[i + 1], last ? c[i + 2] : (c[i] + c[i + 2]) / 2,
        last ? c[i + 3] : (c[i + 1] + c[i + 3]) / 2);
    }
  } else {
    for (var j = 2; j + 1 < c.length; j += 2) ctx.lineTo(c[j], c[j + 1]);
  }
}

function drawBoardArrow(ctx, x, y, previousX, previousY) {
  var angle = Math.atan2(y - previousY, x - previousX);
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.moveTo(x, y);
  ctx.lineTo(x - 16 * Math.cos(angle - Math.PI / 6), y - 16 * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x - 16 * Math.cos(angle + Math.PI / 6), y - 16 * Math.sin(angle + Math.PI / 6));
  ctx.closePath(); ctx.fill();
}

function curveBoardLine(shape, amount) {
  var c = shape.coords, x = c[0], y = c[1], endX = c[c.length - 2], endY = c[c.length - 1];
  var dx = endX - x, dy = endY - y, length = Math.hypot(dx, dy) || 1;
  shape.coords = amount ? [x, y, (x + endX) / 2 - dy / length * amount,
    (y + endY) / 2 + dx / length * amount, endX, endY] : [x, y, endX, endY];
  shape.smooth = Boolean(amount);
}

function syncBoardCurveControl() {
  var shape = boardSelection && boardSelection.kind === "drawing" && boardState.marrazkiak[boardSelection.index];
  if (shape && shape.type === "line") {
    var c = shape.coords, dx = c[c.length - 2] - c[0], dy = c[c.length - 1] - c[1];
    boardCurve = c.length === 6 && shape.smooth && !/^(0|false)$/i.test(String(shape.smooth))
      ? Math.round(((c[2] - (c[0] + c[4]) / 2) * -dy + (c[3] - (c[1] + c[5]) / 2) * dx) / (Math.hypot(dx, dy) || 1)) : 0;
  }
  $("board-curve").value = String(boardCurve);
  $("board-curve-value").textContent = String(boardCurve);
}

function redrawBoard() {
  syncBoardCurveControl();
  drawBoard($("exercise-board"), boardState, boardSelection);
}

function redrawVisibleBoards() {
  document.querySelectorAll("canvas").forEach(function (canvas) {
    var rendering = boardRenderings.get(canvas);
    if (rendering && canvas.clientWidth && canvas.clientHeight) drawBoard(canvas, rendering.state, rendering.selection);
  });
}

function loadBoardBackgrounds() {
  [["Zelaia", "./irudiak/Zelaia.svg"], ["Zelai-erdia", "./irudiak/Zelai-erdia.svg"]]
    .forEach(function (entry) {
      var image = new Image();
      image.onload = function () {
        redrawBoard();
        renderExercises();
        redrawVisibleBoards();
      };
      image.onerror = function (error) {
        console.error(t("Ezin izan da programako kantxaren irudia kargatu: ") + entry[1], error);
      };
      image.src = entry[1];
      boardImages[entry[0]] = image;
    });
}

function boardPoint(event) {
  var canvas = $("exercise-board");
  var rect = canvas.getBoundingClientRect();
  if (getComputedStyle(canvas).transform !== "none") {
    return {
      x: Math.max(0, Math.min(800, (event.clientY - rect.top) * 800 / rect.height)),
      y: Math.max(0, Math.min(500, (rect.right - event.clientX) * 500 / rect.width))
    };
  }
  return {
    x: Math.max(0, Math.min(800, (event.clientX - rect.left) * 800 / rect.width)),
    y: Math.max(0, Math.min(500, (event.clientY - rect.top) * 500 / rect.height))
  };
}

function boardHit(point) {
  var keys = Object.keys(boardState.posizioak);
  for (var i = keys.length - 1; i >= 0; i--) {
    var pos = boardState.posizioak[keys[i]];
    if (Math.hypot(point.x - Number(pos.x), point.y - Number(pos.y)) < 24) {
      return { kind: "token", tag: keys[i] };
    }
  }
  for (var j = boardState.marrazkiak.length - 1; j >= 0; j--) {
    var coords = boardState.marrazkiak[j].coords || [];
    if (coords.length >= 2) {
      var bounds = boardShapeBounds(coords);
      if (point.x >= bounds.left - 10 && point.x <= bounds.right + 10 && point.y >= bounds.top - 10 && point.y <= bounds.bottom + 10) {
        return { kind: "drawing", index: j };
      }
    }
  }
  return null;
}

function addBoardToken(prefix, point) {
  var max = prefix === "u" || prefix === "g" || prefix === "h" ? 10 : 30;
  var matcher = prefix === "baloia" ? /^baloia_(\d+)$/ : new RegExp("^" + prefix + "_?(\\d+)$");
  var highest = Object.keys(boardState.posizioak).reduce(function (value, tag) {
    var match = tag.match(matcher);
    return match ? Math.max(value, Number(match[1])) : value;
  }, 0);
  if (highest >= max) {
    notify(t("Ezin dira mota honetako elementu gehiago gehitu"), "error");
    return;
  }
  var tag = prefix === "baloia" ? "baloia_" + (highest + 1)
    : (prefix === "u" || prefix === "g" || prefix === "h" ? prefix + (highest + 1) : prefix + "_" + (highest + 1));
  boardState.posizioak[tag] = { x: point.x, y: point.y };
  boardSelection = { kind: "token", tag: tag };
  redrawBoard();
}

function makeBoardShape(start, end, tool) {
  var shape = {
    type: tool === "rectangle" || tool === "oval" ? tool : "line",
    coords: [start.x, start.y, end.x, end.y],
    fill: "#ffffff",
    width: 3
  };
  if (tool === "dashed") shape.dash = "8 6";
  if (tool === "arrow") shape.arrow = "last";
  if (shape.type === "line") curveBoardLine(shape, boardCurve);
  return shape;
}

function finishBoardShape(start, end, tool) {
  if (Math.hypot(end.x - start.x, end.y - start.y) < 4) return;
  boardState.marrazkiak.push(makeBoardShape(start, end, tool));
  boardSelection = { kind: "drawing", index: boardState.marrazkiak.length - 1 };
  redrawBoard();
}

function boardPointerDown(event) {
  if (event.button !== 0) return;
  stopBoardAnimation();
  event.preventDefault();
  var point = boardPoint(event);
  if (window.AppMotion) window.AppMotion.touch($("exercise-board"), event);
  var tool = boardTool;
  if (["u", "g", "h", "baloia", "poste", "maniku", "disko"].includes(tool)) {
    addBoardToken(tool, point);
    return;
  }
  if (tool === "text") {
    var text = prompt(t("Idatzi arbelan agertuko den testua:"));
    if (text && text.trim()) {
      boardState.marrazkiak.push({ type: "text", coords: [point.x, point.y], text: text.trim(), fill: "#ffffff" });
      boardSelection = { kind: "drawing", index: boardState.marrazkiak.length - 1 };
      redrawBoard();
    }
    return;
  }
  if (tool === "move") {
    boardSelection = boardHit(point);
    boardPointer = boardSelection ? { point: point, id: event.pointerId } : null;
    redrawBoard();
    if (boardPointer) $("exercise-board").setPointerCapture(event.pointerId);
    return;
  }
  boardPointer = { point: point, id: event.pointerId, tool: tool };
  $("exercise-board").setPointerCapture(event.pointerId);
}

function boardPointerMove(event) {
  if (!boardPointer || boardPointer.id !== event.pointerId) return;
  var point = boardPoint(event), dx = point.x - boardPointer.point.x, dy = point.y - boardPointer.point.y;
  if (boardPointer.tool) {
    var preview = Object.assign({}, boardState, {
      marrazkiak: boardState.marrazkiak.concat([makeBoardShape(boardPointer.point, point, boardPointer.tool)])
    });
    drawBoard($("exercise-board"), preview, null);
  } else if (boardSelection && boardSelection.kind === "token") {
    var pos = boardState.posizioak[boardSelection.tag];
    pos.x = Math.max(10, Math.min(790, pos.x + dx));
    pos.y = Math.max(10, Math.min(490, pos.y + dy));
    boardPointer.point = point;
    redrawBoard();
  } else if (boardSelection && boardSelection.kind === "drawing") {
    var coords = boardState.marrazkiak[boardSelection.index].coords;
    for (var i = 0; i < coords.length; i += 2) { coords[i] += dx; coords[i + 1] += dy; }
    boardPointer.point = point;
    redrawBoard();
  }
}

function boardPointerUp(event) {
  if (!boardPointer || boardPointer.id !== event.pointerId) return;
  if (boardPointer.tool) finishBoardShape(boardPointer.point, boardPoint(event), boardPointer.tool);
  boardPointer = null;
}

function captureBoardFrame() {
  var frame = JSON.parse(JSON.stringify(boardState.posizioak));
  boardState.marrazkiak.forEach(function (drawing, index) {
    var props = Object.assign({}, drawing);
    delete props.coords;
    frame["dib_" + index] = { coords: drawing.coords.slice(), props: props };
  });
  return frame;
}

function prepareBoardForSave() {
  // Keep the last edited position when the user saves after moving a step.
  if (!boardState.animazioa.length) return;
  var current = captureBoardFrame();
  var last = boardState.animazioa[boardState.animazioa.length - 1];
  var normalized = JSON.stringify(animationFrameState(current, boardState.fondo));
  var selected = boardFrameIndex >= 0 ? boardState.animazioa[boardFrameIndex] : last;
  if (normalized === JSON.stringify(animationFrameState(selected, boardState.fondo))) return;
  if (normalized !== JSON.stringify(animationFrameState(last, boardState.fondo))) {
    boardState.animazioa.push(current);
    boardFrameIndex = boardState.animazioa.length - 1;
    updateBoardAnimationControls();
  }
}

function updateBoardAnimationControls() {
  var frames = boardState.animazioa;
  $("board-frames").innerHTML = ("<option value=\"-1\">" + esc(t("Uneko arbela")) + "</option>") + frames.map(function (_, index) {
    return '<option value="' + index + '">' + (index + 1) + (esc(t(". pausoa")) + "</option>");
  }).join("");
  $("board-frames").value = String(boardFrameIndex);
  $("board-frame-update").disabled = boardFrameIndex < 0;
  $("board-frame-delete").disabled = boardFrameIndex < 0;
  $("board-animation-play").disabled = frames.length < 2;
  $("board-animation-status").textContent = frames.length + t(" pauso gordeta. Animazioa sortzeko gutxienez 2 behar dira.");
  var strip = $("board-frame-thumbnails"), scrollLeft = strip.scrollLeft;
  strip.innerHTML = frames.length ? frames.map(function (_, index) {
    return '<button class="board-frame-thumb" type="button" data-board-frame="' + index + '" aria-pressed="' +
      String(index === boardFrameIndex) + '" aria-label="' + esc((index + 1) + t(". pausoa")) + '" title="' +
      esc((index + 1) + t(". pausoa")) + '"><span class="board-frame-image"><canvas width="144" height="90" aria-hidden="true"></canvas></span><span class="board-frame-number" aria-hidden="true">' + (index + 1) + '</span></button>';
  }).join("") : '<span class="board-frame-empty">' + esc(t("Gehitu lehen pausoa")) + '</span>';
  strip.querySelectorAll("canvas").forEach(function (canvas, index) {
    drawBoard(canvas, animationFrameState(frames[index], boardState.fondo), null);
  });
  strip.scrollLeft = scrollLeft;
  updateBoardPlaybackControls();
}

function updateBoardPlaybackControls() {
  var playing = Boolean(boardAnimationRaf), button = $("board-quick-play");
  button.disabled = boardState.animazioa.length < 2;
  button.setAttribute("aria-pressed", String(playing));
  button.setAttribute("aria-label", t(playing ? "Gelditu" : "Animazioa ikusi"));
  button.title = t(playing ? "Gelditu" : "Animazioa ikusi");
  button.querySelector("[data-board-play-icon]").hidden = playing;
  button.querySelector("[data-board-stop-icon]").hidden = !playing;
  $("board-quick-frame-add").disabled = playing;
  $("board-quick-frame-update").disabled = playing || boardFrameIndex < 0;
  $("board-quick-frame-delete").disabled = playing || boardFrameIndex < 0;
  var highlighted = playing ? boardPlaybackFrame : boardFrameIndex;
  $("board-frame-thumbnails").querySelectorAll("[data-board-frame]").forEach(function (item) {
    item.setAttribute("aria-pressed", String(Number(item.dataset.boardFrame) === highlighted));
  });
}

function revealBoardThumbnail(index) {
  if (!$("board-fullscreen-dialog").open) return;
  var item = $("board-frame-thumbnails").querySelector('[data-board-frame="' + index + '"]');
  if (item) item.scrollIntoView({ block: "nearest", inline: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}

function stopBoardAnimation() {
  cancelAnimationFrame(boardAnimationRaf);
  boardAnimationRaf = 0;
  boardPlaybackFrame = -1;
  $("board-animation-play").textContent = t("Animazioa ikusi");
  updateBoardPlaybackControls();
  redrawBoard();
}

function playBoardAnimation() {
  if (boardAnimationRaf) { stopBoardAnimation(); return; }
  if (boardState.animazioa.length < 2) return;
  boardPointer = null;
  var started;
  $("board-animation-play").textContent = t("Gelditu");
  function animate(timestamp) {
    if (started == null) started = timestamp;
    var elapsed = (timestamp - started) / 650;
    var index = Math.floor(elapsed), last = boardState.animazioa.length - 1;
    if (index >= last) { stopBoardAnimation(); return; }
    if (boardPlaybackFrame !== index) {
      boardPlaybackFrame = index;
      updateBoardPlaybackControls();
      revealBoardThumbnail(index);
    }
    drawBoard($("exercise-board"), interpolateAnimationFrames(
      boardState.animazioa[index], boardState.animazioa[index + 1], elapsed - index, boardState.fondo
    ), null);
    boardAnimationRaf = requestAnimationFrame(animate);
  }
  boardAnimationRaf = requestAnimationFrame(animate);
  updateBoardPlaybackControls();
}

function resetBoard() {
  stopBoardAnimation();
  boardFrameIndex = -1;
  boardCurve = 0;
  boardState = { fondo: $("board-background").value, posizioak: {}, marrazkiak: [], animazioa: [] };
  boardSelection = null;
  updateBoardAnimationControls();
  redrawBoard();
}

function animationFrameState(frame, fondo) {
  var state = { fondo: fondo, posizioak: {}, marrazkiak: [], animazioa: [] };
  if (!frame || typeof frame !== "object") return state;
  Object.keys(frame).forEach(function (tag) {
    var value = frame[tag];
    if (!value || typeof value !== "object") return;
    if (tag.indexOf("dib_") === 0 && Array.isArray(value.coords)) {
      var props = value.props || {};
      state.marrazkiak.push({
        type: props.type,
        smooth: props.smooth,
        splinesteps: props.splinesteps,
        coords: value.coords,
        fill: props.fill,
        outline: props.outline,
        width: props.width,
        dash: props.dash,
        arrow: props.arrow,
        text: props.text
      });
    } else if (Number.isFinite(Number(value.x)) && Number.isFinite(Number(value.y))) {
      state.posizioak[tag] = { x: Number(value.x), y: Number(value.y) };
    }
  });
  return state;
}

function interpolateAnimationFrames(start, end, progress, fondo) {
  var from = animationFrameState(start, fondo), to = animationFrameState(end, fondo);
  var state = { fondo: fondo, posizioak: {}, marrazkiak: [], animazioa: [] };
  Object.keys(from.posizioak).forEach(function (tag) {
    if (!to.posizioak[tag]) {
      if (progress < 1) state.posizioak[tag] = from.posizioak[tag];
      return;
    }
    state.posizioak[tag] = {
      x: from.posizioak[tag].x + (to.posizioak[tag].x - from.posizioak[tag].x) * progress,
      y: from.posizioak[tag].y + (to.posizioak[tag].y - from.posizioak[tag].y) * progress
    };
  });
  if (progress >= 1) Object.keys(to.posizioak).forEach(function (tag) {
    state.posizioak[tag] = to.posizioak[tag];
  });
  var count = Math.max(from.marrazkiak.length, to.marrazkiak.length);
  for (var i = 0; i < count; i++) {
    var first = from.marrazkiak[i], last = to.marrazkiak[i];
    if (first && last && first.type === last.type &&
        first.coords.length === last.coords.length && progress < 1) {
      state.marrazkiak.push(Object.assign({}, last, {
        coords: last.coords.map(function (coord, index) {
          return first.coords[index] + (coord - first.coords[index]) * progress;
        })
      }));
    } else if (progress >= 1 ? last : first) {
      state.marrazkiak.push(progress >= 1 ? last : first);
    }
  }
  return state;
}

function stopExerciseAnimation(finalState) {
  if (previewAnimation && previewAnimation.raf) cancelAnimationFrame(previewAnimation.raf);
  if (previewAnimation) {
    var animation = previewAnimation, canvas = animation.canvas;
    canvas.width = animation.width;
    canvas.height = animation.height;
    if (animation.container) animation.container.classList.remove("animation-playing");
    if (animation.button) {
      animation.button.textContent = t("Animazioa ikusi");
      animation.button.setAttribute("aria-label", t("Animazioa ikusi"));
    }
    if (animation.board) drawBoard(canvas, finalState || animation.board, null);
  }
  previewAnimation = null;
  previewAnimationFrame = 0;
  document.querySelectorAll("[data-play-exercise]").forEach(function (button) {
    button.textContent = t("Animazioa ikusi");
    button.setAttribute("aria-label", t("Animazioa ikusi"));
  });
}

function playExerciseAnimation(id, targetCanvas, targetButton) {
  var exercise = sessionExerciseById(id);
  var board = exercise && parseBoardData(exercise.arbela_datuak);
  var canvas = targetCanvas || document.querySelector('[data-board-preview="' + Number(id) + '"]');
  if (!board || board.animazioa.length < 2 || !canvas) {
    notify(t("Ariketa honek ez du erreproduzitzeko animaziorik"), "error");
    return;
  }
  stopExerciseAnimation();
  var button = targetButton || document.querySelector('[data-play-exercise="' + Number(id) + '"]');
  var container = canvas.closest(".item");
  if (container) container.classList.add("animation-playing");
  previewAnimation = { id: Number(id), board: board, canvas: canvas, button: button,
    container: container, width: canvas.width, height: canvas.height, frame: 0, raf: 0 };
  canvas.width = 800;
  canvas.height = 500;
  if (button) {
    button.textContent = t("Gelditu");
    button.setAttribute("aria-label", t("Animazioa gelditu"));
  }
  drawBoard(canvas, animationFrameState(board.animazioa[0], board.fondo), null);

  var frameDuration = 650;
  var animate = function (timestamp) {
    if (!previewAnimation || previewAnimation.id !== Number(id)) return;
    var current = previewAnimation.frame;
    var next = current + 1;
    if (next >= board.animazioa.length) {
      stopExerciseAnimation(animationFrameState(board.animazioa[current], board.fondo));
      return;
    }
    var started = previewAnimation.started;
    if (started == null) {
      started = timestamp;
      previewAnimation.started = started;
    }
    var progress = Math.min(1, (timestamp - started) / frameDuration);
    drawBoard(canvas, interpolateAnimationFrames(
      board.animazioa[current], board.animazioa[next], progress, board.fondo
    ), null);
    if (progress >= 1) {
      previewAnimation.frame = next;
      previewAnimation.started = timestamp;
    }
    previewAnimation.raf = requestAnimationFrame(animate);
  };
  previewAnimation.raf = requestAnimationFrame(animate);
}

function sessionViewExercises() {
  return sessionSelection.filter(function (entry) { return !entry.is_separator; })
    .map(function (entry) { return Number(entry.id_ariketa); });
}

function currentSessionBoard() {
  var id = sessionView.ids[sessionView.index];
  var exercise = sessionExerciseById(id);
  return { id: id, exercise: exercise, board: exercise && parseBoardData(exercise.arbela_datuak) };
}

function drawSessionBoard() {
  var current = currentSessionBoard();
  var canvas = $("session-board");
  if (current.board) drawBoard(canvas, current.board, null);
  else drawBoard(canvas, { fondo: "Zelaia", posizioak: {}, marrazkiak: [], animazioa: [] }, null);
}

function stopSessionAnimation() {
  if (sessionView.raf) cancelAnimationFrame(sessionView.raf);
  sessionView.raf = 0;
  var button = $("session-play");
  button.textContent = t("Animazioa ikusi");
  button.setAttribute("aria-label", t("Animazioa ikusi"));
  if (sessionView.ids.length) drawSessionBoard();
}

function renderSessionBoard() {
  stopSessionAnimation();
  var current = currentSessionBoard();
  $("session-view-title").textContent = current.exercise ? current.exercise.izena : t("Saioa osatzen");
  $("session-view-position").textContent = sessionView.ids.length
    ? (sessionView.index + 1) + " / " + sessionView.ids.length : "";
  $("session-prev").disabled = sessionView.index <= 0;
  $("session-next").disabled = sessionView.index >= sessionView.ids.length - 1;
  $("session-play").classList.toggle("hidden", !(current.board && current.board.animazioa.length > 1));
  drawSessionBoard();
}

function openSessionBoard(id, exerciseIds, returnSection) {
  id = Number(id);
  var ids = Array.isArray(exerciseIds) ? exerciseIds.map(Number) : sessionViewExercises();
  var index = ids.indexOf(id);
  if (index < 0) {
    sessionView.ids = [id];
    sessionView.index = 0;
  } else {
    sessionView.ids = ids;
    sessionView.index = index;
  }
  sessionViewReturn = returnSection || "v-sessions";
  selectSection("v-session-view");
  renderSessionBoard();
}

function openSessionExercisePreview(id) {
  id = Number(id);
  var exercise = sessionExerciseById(id);
  var board = exercise && parseBoardData(exercise.arbela_datuak);
  if (!exercise || !board) return notify(t("Ariketa honek ez dauka arbelarik gordeta"), "error");
  stopExerciseAnimation();
  var canvas = $("session-preview-canvas"), play = $("session-preview-play");
  canvas.width = 800;
  canvas.height = 500;
  drawBoard(canvas, board, null);
  $("session-preview-title").textContent = exercise.izena;
  $("session-preview-caption").textContent = exercise.deskribapena || exercise.kategoria || t("Ariketaren aurrebista");
  $("session-preview-link").innerHTML = exerciseLinkMarkup(exercise);
  play.dataset.exerciseId = String(id);
  play.textContent = t("Animazioa ikusi");
  play.setAttribute("aria-label", t("Animazioa ikusi: ") + exercise.izena);
  play.classList.toggle("hidden", board.animazioa.length < 2);
  var dialog = $("session-preview-dialog");
  if (!dialog.open) dialog.showModal();
}

function closeSessionExercisePreview() {
  if (previewAnimation && previewAnimation.canvas === $("session-preview-canvas")) stopExerciseAnimation();
  if ($("session-preview-dialog").open) $("session-preview-dialog").close();
}

function playSessionAnimation() {
  var current = currentSessionBoard();
  var board = current.board, canvas = $("session-board");
  if (!board || board.animazioa.length < 2) {
    notify(t("Ariketa honek ez du erreproduzitzeko animaziorik"), "error");
    return;
  }
  stopSessionAnimation();
  var button = $("session-play");
  button.textContent = t("Gelditu");
  button.setAttribute("aria-label", t("Animazioa gelditu"));
  var state = { frame: 0, started: null }, frameDuration = 650;
  drawBoard(canvas, animationFrameState(board.animazioa[0], board.fondo), null);
  var animate = function (timestamp) {
    var next = state.frame + 1;
    if (next >= board.animazioa.length) { stopSessionAnimation(); return; }
    if (state.started == null) state.started = timestamp;
    var progress = Math.min(1, (timestamp - state.started) / frameDuration);
    drawBoard(canvas, interpolateAnimationFrames(
      board.animazioa[state.frame], board.animazioa[next], progress, board.fondo
    ), null);
    if (progress >= 1) { state.frame = next; state.started = timestamp; }
    sessionView.raf = requestAnimationFrame(animate);
  };
  sessionView.raf = requestAnimationFrame(animate);
}

function renderPlayers() {
  renderShotPlayers();
  drawShotCanvases();
  scoreRenderSanctions();
  var query = ($("players-search").value || "").trim().toLocaleLowerCase();
  var status = $("players-status").value;
  var visiblePlayers = players.filter(function (player) {
    return (!status || player.egoera === status) && (!query || (playerName(player) + " " + (player.dortsala == null ? "" : player.dortsala)).toLocaleLowerCase().includes(query));
  });
  $("players-list").innerHTML = visiblePlayers.length ? visiblePlayers.map(function (player) {
    var hasNumber = player.dortsala != null && String(player.dortsala).trim() !== "";
    var statusClass = { Erabilgarri: "available", Zalantza: "uncertain", Baja: "unavailable" }[player.egoera] || "neutral";
    return '<li class="item player-roster-card"><div class="player-roster-identity"><span class="player-roster-number" aria-label="' +
      esc(hasNumber ? t("Dortsala") + ': ' + player.dortsala : t("Dortsalarik gabe")) + '">' + (hasNumber ? '<span aria-hidden="true">#</span>' + esc(player.dortsala) : '&mdash;') +
      '</span><div class="item-main"><strong class="player-roster-name">' + esc(playerName(player)) +
      '</strong>' + (player.egoera ? '<span class="player-roster-status ' + statusClass + '"><i aria-hidden="true"></i>' + esc(t(player.egoera)) + '</span>' : '') + '</div></div><div class="player-row-actions"><button class="btn secondary" type="button" data-player-profile="' + Number(player.id_jokalaria) + '">' + esc(t("Fitxa")) + '</button><button class="btn secondary" type="button" data-player-edit="' + Number(player.id_jokalaria) + '">' + esc(t("Editatu")) + '</button><button class="btn danger" type="button" data-delete-player="' +
      Number(player.id_jokalaria) + ("\">" + esc(t("Ezabatu")) + "</button></div></li>");
  }).join("") : '<li class="empty">' + (players.length ? t("Ez da jokalaririk aurkitu iragazki horiekin.") : t("Ez dago jokalaririk. Gehitu lehenengo jokalaria.")) + '</li>';

  var previousMatchPlayers = new Map();
  if (matchPlayersTeam === teamId) $("match-players").querySelectorAll("[data-match-played]").forEach(function (checkbox) {
    var row = checkbox.closest(".match-player"), values = {};
    row.querySelectorAll("[data-stat]").forEach(function (input) { values[input.dataset.stat] = input.value; });
    previousMatchPlayers.set(Number(checkbox.dataset.matchPlayed), { played: checkbox.checked, values: values, open: row.querySelector("details").open });
  });
  matchPlayersTeam = teamId;
  var fields = [[t("Gol"), "golak"], [t("Jaurtiketa"), "jaurtiketak"], [t("Horia"), "horia"],
    ["2 min", "two_min"], [t("Gorria"), "gorria"], [t("Urdina"), "urdina"]];
  $("match-players").innerHTML = players.length ? players.map(function (player) {
    var id = Number(player.id_jokalaria), name = esc(playerName(player));
    var previous = previousMatchPlayers.get(id), selected = !previous || previous.played;
    return '<div class="match-player"><label class="checkrow match-player-head"><input type="checkbox" data-match-played="' + id + '"' + (selected ? ' checked' : '') + '><span>' +
      (player.dortsala != null ? "#" + esc(player.dortsala) + " " : "") + name +
      '</span></label><details class="match-player-stats"' + (previous && previous.open ? ' open' : '') + '><summary>' + esc(t("Estatistikak")) + '</summary><div class="player-stats">' + fields.map(function (field) {
        return '<label>' + field[0] + '<input type="number" min="0" max="999" value="' + esc(previous && previous.values[field[1]] || '0') + '" aria-label="' +
          name + " " + field[0] + '" data-stat="' + field[1] + '" data-player="' + id + '"></label>';
      }).join("") + "</div></details></div>";
  }).join("") : ("<p class=\"empty\">" + esc(t("Gehitu jokalariak partidako estatistikak jasotzeko.")) + "</p>");
  updateMatchPlayerSelection();

  $("attendance-list").innerHTML = players.length ? players.map(function (player) {
    var id = Number(player.id_jokalaria), name = esc(playerName(player));
    return '<div class="attendance-row"><label class="checkrow"><input type="checkbox" data-att-player="' +
      id + '" checked><span>' + (player.dortsala != null ? "#" + esc(player.dortsala) + " " : "") +
      name + '<small class="portal-attendance-answer" data-att-response="' + id + '"></small>' + ("</span></label><label>" + esc(t("Berandu (min)")) + "<input type=\"number\" min=\"0\" max=\"999\" value=\"0\" data-late=\"") +
      id + ("\"></label><label>" + esc(t("Atzerapen mota")) + "<select data-late-type=\"") + id +
      ("\"><option value=\"\">" + esc(t("Ez dago")) + "</option><option value=\"Justifikatua\">" + esc(t("Justifikatua")) + "</option><option value=\"Justifikatu gabea\">" + esc(t("Justifikatu gabea")) + "</option></select></label></div>");
  }).join("") : ("<p class=\"empty\">" + esc(t("Ez dago jokalaririk.")) + "</p>");
}

function updateMatchPlayerSelection() {
  var count = 0;
  $("match-players").querySelectorAll("[data-match-played]").forEach(function (checkbox) {
    var row = checkbox.closest(".match-player");
    if (checkbox.checked) count++;
    row.querySelector("details").hidden = !checkbox.checked;
    row.querySelectorAll("[data-stat]").forEach(function (input) { input.disabled = !checkbox.checked; });
  });
  $("match-roster-count").textContent = t("{count} jokalari hautatuta", { count: count });
}
$("match-players").addEventListener("change", function (event) {
  if (event.target.matches("[data-match-played]")) updateMatchPlayerSelection();
});
document.querySelectorAll("[data-match-select]").forEach(function (button) {
  button.addEventListener("click", function () {
    $("match-players").querySelectorAll("[data-match-played]").forEach(function (checkbox) { checkbox.checked = button.dataset.matchSelect === "all"; });
    updateMatchPlayerSelection();
  });
});

function sessionExerciseById(id) {
  return sessionReferenceExercises.concat(exercises).find(function (item) { return Number(item.id_ariketa) === Number(id); });
}

function sessionEntryKey(entry) {
  return entry.entryKey == null ? Number(entry.id_ariketa) : entry.entryKey;
}

function sessionDraftValue() {
  return JSON.stringify([$("session-date").value, $("session-place").value, $("session-goal").value,
    $("session-micro").value, $("session-total-minutes").value, sessionSelection, window.SessionRatings ? window.SessionRatings.criteria() : []]);
}

function canReplaceSessionDraft() {
  return !sessionCleanDraft || sessionDraftValue() === sessionCleanDraft ||
    confirm(t("Gorde gabeko entrenamenduaren aldaketak baztertu nahi dituzu?"));
}

function renderSessionEditor() {
  var editing = sessionEditor.mode === "edit", copying = sessionEditor.mode === "duplicate";
  $("session-editor-title").textContent = editing ? t("Entrenamendua editatu") : copying ? t("Entrenamendua bikoiztu") : t("Entrenamendu berria");
  $("session-submit").textContent = sessionEditorBusy === "save" ? t("Gordetzen...") :
    editing ? t("Aldaketak gorde") : copying ? t("Kopia gorde") : t("Gorde entrenamendua");
  $("session-form").inert = Boolean(sessionEditorBusy);
  $("session-form").setAttribute("aria-busy", String(Boolean(sessionEditorBusy)));
  document.querySelectorAll("[data-edit-session],[data-duplicate-session],[data-delete-session],[data-rate-session],[data-save-session-template],#session-template-open,#session-create,#session-submit,#session-cancel")
    .forEach(function (button) { button.disabled = Boolean(sessionEditorBusy); });
}

function resetSessionEditor() {
  sessionEditor = { mode: "create", source: null, snapshot: null };
  sessionSelection = []; activeSessionGroup = null; sessionDragState = null;
  $("session-form").reset(); $("session-date").value = localDateTime();
  if (window.SessionRatings) { window.SessionRatings.setCriteria([]); $("session-rating-settings").open = false; }
  $("session-micro").value = ""; $("session-group-custom").classList.add("hidden");
  renderSessionPicker(); renderSessionEditor();
  sessionCleanDraft = sessionDraftValue();
}

function showSessionEditor() {
  selectSection("v-sessions");
  $("session-create-panel").open = true;
  $("session-create").setAttribute("aria-expanded", "true");
  $("session-form").focus({ preventScroll: true });
  $("session-create-panel").scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
}

function cacheSessionSource(result) {
  var id = Number(result.session.id_saio);
  tables.saioak = records("saioak").filter(function (row) { return Number(row.id_saio) !== id; }).concat([result.session]);
  tables.saio_xehetasuna = records("saio_xehetasuna").filter(function (row) { return Number(row.id_saio) !== id; }).concat(result.details);
  sessions = records("saioak").slice().sort(function (a, b) { return String(b.data_ordua).localeCompare(String(a.data_ordua)); });
  (result.exercises || []).forEach(function (exercise) {
    sessionReferenceExercises = sessionReferenceExercises.filter(function (row) { return Number(row.id_ariketa) !== Number(exercise.id_ariketa); }).concat([exercise]);
  });
}

function restoreSessionSelection(details) {
  var group = null;
  return details.map(function (detail, index) {
    var name = detail.taldea || null;
    if (detail.id_ariketa == null) group = { id: "saved-group-" + index, name: name };
    else if (!group || group.name !== name) group = name ? { id: "saved-group-" + index, name: name } : null;
    return { is_separator: detail.id_ariketa == null, id_ariketa: detail.id_ariketa == null ? null : Number(detail.id_ariketa),
      entryKey: -(index + 1), iraupena_minutuak: Number(detail.iraupena_minutuak) || 0,
      taldea: name, group_id: group ? group.id : null, aldaerak: detail.aldaerak || null,
      paraleloa: Number(detail.paraleloa) ? 1 : 0 };
  });
}

async function openSessionEditor(id, duplicate) {
  if (sessionEditorBusy || !canReplaceSessionDraft()) return;
  var sequence = ++sessionLoadSequence, sourceTeam = teamId;
  sessionEditorBusy = "load"; renderSessionEditor();
  try {
    var result = await request({ action: "pwa_get_session", team_id: sourceTeam, id: Number(id) });
    if (sequence !== sessionLoadSequence || sourceTeam !== teamId) return;
    cacheSessionSource(result);
    sessionEditor = { mode: duplicate ? "duplicate" : "edit", source: result.session, snapshot: result.snapshot };
    sessionSelection = restoreSessionSelection(result.details); activeSessionGroup = null;
    $("session-date").value = duplicate ? localDateTime() : String(result.session.data_ordua || "").replace(" ", "T").slice(0, 16);
    $("session-place").value = result.session.lekua || "";
    $("session-goal").value = result.session.helburu_taktikoa || "";
    if (window.SessionRatings) window.SessionRatings.setCriteria(result.session.balorazio_irizpideak || []);
    renderCycles();
    var micro = result.session.id_mikroziklo == null ? "" : String(result.session.id_mikroziklo);
    // A deleted cycle does not prevent recovering the rest of the training.
    $("session-micro").value = micro;
    $("session-total-minutes").value = result.session.iraupena_minutuak != null
      ? result.session.iraupena_minutuak : Math.min(999, TrainingTime.duration(sessionSelection)) || 90;
    $("session-group-preset").value = "Beroketa"; $("session-group-custom").value = "";
    $("session-group-custom").classList.add("hidden");
    renderSessionPicker(); sessionCleanDraft = sessionDraftValue();
    sessionEditorBusy = false; renderSessionEditor();
    showSessionEditor();
  } catch (error) { notify(error.message, "error"); }
  finally {
    if (sequence === sessionLoadSequence) { sessionEditorBusy = false; renderSessionEditor(); }
  }
}

function sessionGroupLabel(name) {
  return ["Beroketa", "Zati nagusia", "Bukaera"].includes(name) ? t(name) : name;
}

function normalizeCategoryName(value) {
  return String(value == null ? "" : value).trim().replace(/\s+/g, " ")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
}

function exerciseCategoryNames(exercise, relations) {
  if (!exercise) return [];
  var result = [], categories = records("kategoriak");
  function add(value) {
    var name = String(value == null ? "" : value).trim();
    if (!name) return;
    // Older records sometimes store the category ID in ariketak.kategoria.
    if (/^\d+$/.test(name)) {
      var byId = categories.find(function (item) { return Number(item.id_kategoria) === Number(name); });
      if (!byId) return;
      name = String(byId.izena || "").trim();
    }
    if (!categories.some(function (category) { return normalizeCategoryName(category.izena) === normalizeCategoryName(name); })) return;
    if (name && !result.some(function (existing) {
      return normalizeCategoryName(existing) === normalizeCategoryName(name);
    })) result.push(name);
  }
  add(exercise.kategoria);
  if (exercise.id_kategoria != null) add(exercise.id_kategoria);
  (relations || records("kategoriak_has_ariketak")).forEach(function (relation) {
    if (Number(relation.ariketak_id_ariketa) !== Number(exercise.id_ariketa)) return;
    var category = categories.find(function (item) {
      return Number(item.id_kategoria) === Number(relation.kategoriak_id_kategoria);
    });
    if (category) add(category.izena);
  });
  return result;
}

var sessionSegmentColors = ["#2a5cff", "#198754", "#e08a00", "#bf3030",
  "#7b4fd0", "#0f9bb3", "#c2410c", "#4d7c0f"];

function updateSessionTimeBar() {
  var bar = $("session-time-bar"), input = $("session-total-minutes"), label = $("session-time-label");
  if (!bar || !label) return;
  var total = Math.round(Number(input && input.value));
  if (!Number.isFinite(total) || total < 0) total = 0;
  total = Math.min(999, total);
  var segments = TrainingTime.blocks(sessionSelection).map(function (block) {
    var entries = block.entries.map(function (entry) { var exercise = sessionExerciseById(entry.id_ariketa); return { name: exercise ? exercise.izena : "", minutes: Number(entry.iraupena_minutuak) || 0 }; });
    return { id: sessionEntryKey(block.entries[0]), name: entries.map(function (entry) { return entry.name; }).join(" / "), minutes: block.minutes, entries: entries };
  }).filter(function (segment) { return segment.minutes > 0; });
  var used = TrainingTime.duration(sessionSelection);
  var over = total > 0 && used > total;
  var scaleBase = over ? used : total;
  bar.classList.toggle("over", over);

  var existing = Array.from(bar.querySelectorAll(".session-time-seg"));
  var existingById = {};
  existing.forEach(function (el) {
    if (el.dataset.segId) existingById[Number(el.dataset.segId)] = el;
  });

  segments.forEach(function (segment, index) {
    var el = existingById[segment.id];
    if (!el) { el = document.createElement("div"); el.className = "session-time-seg"; el.dataset.segId = segment.id; }
    delete existingById[segment.id];
    bar.appendChild(el);
    el.title = segment.name + ": " + segment.minutes + " min" + (segment.entries.length > 1 ? " \u00b7 " + t("Aldi berean") : "");
    el.style.width = (scaleBase > 0 ? segment.minutes / scaleBase * 100 : 0).toFixed(3) + "%";
    el.classList.toggle("parallel", segment.entries.length > 1);
    el.replaceChildren();
    segment.entries.forEach(function (entry, lane) {
      var stripe = document.createElement("span"); stripe.className = "session-time-lane";
      stripe.style.width = (segment.minutes ? entry.minutes / segment.minutes * 100 : 0) + "%";
      stripe.style.background = sessionSegmentColors[(index + lane) % sessionSegmentColors.length];
      el.appendChild(stripe);
    });
  });
  bar.setAttribute("aria-valuemin", "0"); bar.setAttribute("aria-valuemax", String(Math.max(1, scaleBase))); bar.setAttribute("aria-valuenow", String(used));

  Object.keys(existingById).forEach(function (key) {
    existingById[Number(key)].remove();
  });

  var warn = $("session-time-warn");
  if (warn) {
    if (over) {
      warn.textContent = t("Denbora gaindituta: ") + (used - total) + t(" min gehiago. Gehitu ditzakezu, baina egiaztatu denbora.");
      warn.classList.add("show");
    } else {
      warn.textContent = "";
      warn.classList.remove("show");
    }
  }

  label.textContent = used + " / " + total + " min";
}

function renderSessionPicker() {
  sessionSelection = sessionSelection.filter(function (entry) {
    return entry.is_separator || sessionExerciseById(entry.id_ariketa);
  });
  TrainingTime.normalize(sessionSelection);
  var selectedIds = sessionSelection.filter(function (entry) { return !entry.is_separator; })
    .map(function (entry) { return Number(entry.id_ariketa); });
  var available = exercises.filter(function (exercise) {
    return selectedIds.indexOf(Number(exercise.id_ariketa)) === -1;
  });
  var categories = [];
  exercises.forEach(function (exercise) {
    exerciseCategoryNames(exercise).forEach(function (name) {
      if (name && !categories.some(function (existing) {
        return normalizeCategoryName(existing) === normalizeCategoryName(name);
      })) categories.push(name);
    });
  });
  categories.sort(function (a, b) { return a.localeCompare(b); });
  sessionCategoryFilter = sessionCategoryFilter
    ? (categories.find(function (name) {
        return normalizeCategoryName(name) === normalizeCategoryName(sessionCategoryFilter);
      }) || "")
    : "";
  var filter = $("session-category");
  if (filter) {
    filter.innerHTML = ("<option value=\"\">" + esc(t("Kategoria guztiak")) + "</option>");
    categories.forEach(function (name) {
      var option = document.createElement("option");
      option.value = name;
      option.textContent = name;
      filter.appendChild(option);
    });
    filter.value = sessionCategoryFilter;
  }
  var visible = sessionCategoryFilter ? available.filter(function (exercise) {
    return exerciseCategoryNames(exercise).some(function (name) {
      return normalizeCategoryName(name) === normalizeCategoryName(sessionCategoryFilter);
    });
  }) : available;
  $("session-library").innerHTML = visible.length ? visible.map(function (exercise) {
    var id = Number(exercise.id_ariketa);
    var categoryNames = exerciseCategoryNames(exercise);
    return '<li class="session-slot"><span class="slot-name">' + esc(exercise.izena) +
      ' <small class="muted">' + esc(categoryNames.join(", ")) + "</small></span>" +
      exerciseLinkMarkup(exercise) +
      (parseBoardData(exercise.arbela_datuak) ? '<button class="btn secondary" type="button" data-session-view="' + id + ("\">" + esc(t("Arbela")) + "</button>") : "") +
      '<button class="btn" type="button" data-session-add="' + id + ("\">" + esc(t("Gehitu")) + "</button></li>");
  }).join("") : '<li class="empty">' + (sessionCategoryFilter
    ? t("Ez dago ariketarik kategoria honetan.") : t("Ez dago ariketarik liburutegian.")) + "</li>";
  var groupLabel = $("session-current-group");
  if (groupLabel) groupLabel.textContent = t("Hurrengo ariketak: ") + (activeSessionGroup ? sessionGroupLabel(activeSessionGroup.name) : t("Tarterik gabe"));
  var parallelBlocks = new Map();
  TrainingTime.blocks(sessionSelection).forEach(function (block) { block.entries.forEach(function (entry) { parallelBlocks.set(entry, block); }); });
  $("session-selected").innerHTML = sessionSelection.length ? sessionSelection.map(function (entry, entryIndex) {
    if (entry.is_separator) return '<li class="session-group-row" data-session-drop-group="' + esc(entry.group_id) +
      '"><button class="session-drag-handle" type="button" data-session-drag-handle aria-label="' + esc(t("Arrastatu ordena aldatzeko: ")) + esc(sessionGroupLabel(entry.taldea)) +
      '" title="' + esc(t("Arrastatu ordena aldatzeko")) + '">&#8942;&#8942;</button><strong>' + esc(sessionGroupLabel(entry.taldea)) +
      '</strong><button class="slot-remove" type="button" data-session-remove-group="' + esc(entry.group_id) + ("\" aria-label=\"" + esc(t("Kendu tartea")) + "\">" + esc(t("×")) + "</button></li>");
    var exercise = sessionExerciseById(entry.id_ariketa), id = sessionEntryKey(entry), block = parallelBlocks.get(entry);
    if (!exercise) return "";
    var previous = sessionSelection[entryIndex - 1];
    var canLink = previous && !previous.is_separator && String(previous.taldea || "") === String(entry.taldea || "");
    var parallel = block.entries.length > 1;
    var parallelControl = (parallel ? '<span class="session-parallel-badge">' + esc(t("Aldi berean")) + ' \u00b7 ' + block.start + '\u2013' + block.end + ' min</span>' : '') +
      (canLink ? '<label class="session-parallel-toggle"><input type="checkbox" data-session-parallel="' + id + '"' + (entry.paraleloa ? ' checked' : '') + '><span>' + esc(t("Aurrekoarekin batera")) + '</span></label>' : '');
    return '<li class="session-slot' + (parallel ? ' is-parallel' : '') + '" data-session-drop-exercise="' + id + ("\"><button class=\"session-drag-handle\" type=\"button\" data-session-drag-handle aria-label=\"" + esc(t("Arrastatu ordena aldatzeko: "))) + esc(exercise.izena) + ("\" title=\"" + esc(t("Arrastatu ordena aldatzeko")) + "\">&#8942;&#8942;</button><span class=\"slot-name\">") + esc(exercise.izena) +
      '</span>' + exerciseLinkMarkup(exercise) + '<input type="number" min="0" max="999" value="' + Number(entry.iraupena_minutuak) +
      '" data-session-minutes="' + id + ("\" aria-label=\"" + esc(t("Minutuak: "))) + esc(exercise.izena) + '">' +
      parallelControl + ("<label class=\"session-exercise-notes-field\">" + esc(t("Oharrak")) + "<textarea class=\"session-exercise-notes\" rows=\"2\" maxlength=\"3000\" data-session-notes=\"") + id + ("\" aria-label=\"" + esc(t("Oharrak: "))) + esc(exercise.izena) + ("\" placeholder=\"" + esc(t("Idatzi ariketa honetarako oharrak")) + "\">") + esc(entry.aldaerak || "") + '</textarea></label>' +
      '<button class="slot-remove" type="button" data-session-remove="' + id +
      ("\" aria-label=\"" + esc(t("Kendu ariketa")) + "\">✕</button></li>");
  }).join("") : ("<li class=\"empty\">" + esc(t("Gehitu ariketak ezkerraldetik.")) + "</li>");
  updateSessionTimeBar();
  if (window.AppOffline) queueMicrotask(function () { window.AppOffline.saveDraft(); });
}

function addSessionExercise(id) {
  id = Number(id);
  if (!sessionExerciseById(id)) return;
  if (sessionSelection.some(function (entry) { return Number(entry.id_ariketa) === id; })) return;
  sessionSelection.push({ id_ariketa: id, iraupena_minutuak: 10, paraleloa: 0,
    aldaerak: "",
    taldea: activeSessionGroup ? activeSessionGroup.name : null,
    group_id: activeSessionGroup ? activeSessionGroup.id : null });
  renderSessionPicker();
}

function addSessionGroup(name) {
  name = String(name || "").trim();
  if (!name) { notify(t("Idatzi tartearen izena"), "error"); return; }
  var id = "group-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  sessionSelection.push({ is_separator: true, taldea: name, group_id: id });
  activeSessionGroup = { id: id, name: name };
  renderSessionPicker();
}

function removeSessionGroup(id) {
  var separator = sessionSelection.find(function (entry) { return entry.is_separator && entry.group_id === id; });
  var name = separator && separator.taldea;
  sessionSelection = sessionSelection.filter(function (entry) {
    if (entry.is_separator) return entry.group_id !== id;
    if (entry.group_id === id) { entry.group_id = null; entry.taldea = null; }
    return true;
  });
  if (activeSessionGroup && activeSessionGroup.id === id) activeSessionGroup = null;
  renderSessionPicker();
  if (name) notify('"' + name + t("\" tartea kendu da"), "success");
}

function removeSessionExercise(id) {
  id = Number(id);
  var removedIndex = sessionSelection.findIndex(function (entry) { return !entry.is_separator && sessionEntryKey(entry) === id; });
  if (removedIndex >= 0 && !sessionSelection[removedIndex].paraleloa && sessionSelection[removedIndex + 1]) sessionSelection[removedIndex + 1].paraleloa = 0;
  sessionSelection = sessionSelection.filter(function (entry) {
    return entry.is_separator || sessionEntryKey(entry) !== id;
  });
  renderSessionPicker();
}

function dropSessionExercise(draggedId, target) {
  var sourceIndex = sessionSelection.findIndex(function (entry) {
    return !entry.is_separator && sessionEntryKey(entry) === Number(draggedId);
  });
  if (sourceIndex < 0) return;
  var entry = sessionSelection[sourceIndex];
  if (target.type === "exercise" && Number(target.id) === Number(draggedId)) return;
  if (!entry.paraleloa && sessionSelection[sourceIndex + 1]) sessionSelection[sourceIndex + 1].paraleloa = 0;
  sessionSelection.splice(sourceIndex, 1); entry.paraleloa = 0;
  var insertAt = -1;
  if (target.type === "group") {
    var separatorIndex = sessionSelection.findIndex(function (item) {
      return item.is_separator && item.group_id === target.id;
    });
    if (separatorIndex < 0) return;
    var separator = sessionSelection[separatorIndex];
    entry.group_id = separator.group_id;
    entry.taldea = separator.taldea;
    insertAt = separatorIndex + 1;
  } else {
    var targetIndex = sessionSelection.findIndex(function (item) {
      return !item.is_separator && sessionEntryKey(item) === Number(target.id);
    });
    if (targetIndex < 0) return;
    var targetEntry = sessionSelection[targetIndex];
    entry.group_id = targetEntry.group_id || null;
    entry.taldea = targetEntry.taldea || null;
    insertAt = targetIndex + (target.after ? 1 : 0);
  }
  if (sessionSelection[insertAt]) sessionSelection[insertAt].paraleloa = 0;
  sessionSelection.splice(insertAt, 0, entry);
  renderSessionPicker();
}

function dropSessionGroup(groupId, target) {
  var sourceIndex = sessionSelection.findIndex(function (entry) { return entry.is_separator && entry.group_id === groupId; });
  if (sourceIndex < 0) return;
  var targetIndex = sessionSelection.findIndex(function (entry) {
    return target.type === "group" ? entry.is_separator && entry.group_id === target.id :
      !entry.is_separator && sessionEntryKey(entry) === Number(target.id);
  });
  if (targetIndex < 0 || targetIndex === sourceIndex) return;
  var insertAt = targetIndex + (target.after ? 1 : 0);
  if (insertAt > sourceIndex) insertAt--;
  if (insertAt === sourceIndex) return;
  var separator = sessionSelection.splice(sourceIndex, 1)[0];
  sessionSelection.splice(insertAt, 0, separator);
  var group = null;
  sessionSelection.forEach(function (entry) {
    if (entry.is_separator) group = entry;
    else {
      entry.group_id = group ? group.group_id : null;
      entry.taldea = group ? group.taldea : null;
    }
  });
  renderSessionPicker();
}

function setSessionMinutes(id, value) {
  var entry = sessionSelection.find(function (item) { return !item.is_separator && sessionEntryKey(item) === Number(id); });
  if (!entry) return;
  var minutes = Math.round(Number(value));
  entry.iraupena_minutuak = Number.isFinite(minutes) && minutes >= 0 ? Math.min(999, minutes) : 10;
  updateSessionTimeBar();
}

function exerciseLinkMarkup(exercise) {
  var value = String(exercise && exercise.bideo_url || "").trim();
  if (!value) return "";
  try {
    var url = new URL(/^www\./i.test(value) ? "https://" + value : value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    return '<a class="btn secondary exercise-external-link" href="' + esc(url.href) + '" target="_blank" rel="noopener noreferrer" aria-label="' +
      esc(t("Esteka ireki: {name}", { name: exercise.izena || t("Ariketa") })) + '">' + esc(t("Esteka ireki")) +
      ' <span aria-hidden="true">&#8599;</span></a>';
  } catch (error) { return ""; }
}

function renderExercises() {
  stopExerciseAnimation();
  renderExerciseCategories();
  renderSessionPicker();
  var filter = $("exercise-list-category");
  var categoryFilter = filter ? filter.value : "";
  var visibleExercises = categoryFilter ? exercises.filter(function (exercise) {
    return exerciseCategoryNames(exercise).some(function (name) {
      return normalizeCategoryName(name) === normalizeCategoryName(categoryFilter);
    });
  }) : exercises;
  $("exercises-list").innerHTML = visibleExercises.length ? visibleExercises.map(function (exercise) {
    var board = parseBoardData(exercise.arbela_datuak);
    var hasAnimation = board && board.animazioa.length > 1;
    return '<li class="item"><div class="item-main"><strong class="exercise-name">' + esc(exercise.izena) +
      '</strong><small>' + esc(exerciseCategoryNames(exercise).join(", ")) +
      (exercise.deskribapena ? " · " + esc(exercise.deskribapena) : "") +
      '</small></div>' + (board ? '<canvas class="exercise-board-preview" width="336" height="210" data-board-preview="' +
      Number(exercise.id_ariketa) + ("\" aria-label=\"" + esc(t("Arbelaren aurrebista: "))) + esc(exercise.izena) + '"></canvas>' : '<span class="exercise-board-placeholder" aria-hidden="true"></span>') +
      '<div class="exercise-actions">' + exerciseLinkMarkup(exercise) + (hasAnimation
        ? '<button class="btn secondary" type="button" data-play-exercise="' + Number(exercise.id_ariketa) +
          ("\" aria-label=\"" + esc(t("Animazioa ikusi")) + "\">" + esc(t("Animazioa ikusi")) + "</button>") : "") +
      (Number(exercise.id_erabiltzailea) === Number(user && user.id_erabiltzailea) && !exercise._is_shared ? '<button class="btn secondary" type="button" data-edit-exercise="' + Number(exercise.id_ariketa) + '">' + esc(t("Editatu")) + '</button>' : '') +
      '<button class="btn danger" type="button" data-delete-exercise="' +
      Number(exercise.id_ariketa) + ("\">" + esc(t("Ezabatu")) + "</button></div></li>");
  }).join("") : '<li class="empty">' + (categoryFilter ? t("Ez dago ariketarik kategoria honetan.") : t("Ariketa-liburutegia hutsik dago.")) + '</li>';
  document.querySelectorAll("[data-board-preview]").forEach(function (canvas) {
    var exercise = exercises.find(function (item) {
      return Number(item.id_ariketa) === Number(canvas.dataset.boardPreview);
    });
    var data = exercise && parseBoardData(exercise.arbela_datuak);
    if (data) drawBoard(canvas, data, null);
  });
}

function renderExerciseCategories() {
  var categoryMap = new Map();
  records("kategoriak").filter(function (item) { return item && item.izena; }).forEach(function (item) {
    var key = String(item.izena).trim().toLocaleLowerCase();
    if (key && !categoryMap.has(key)) categoryMap.set(key, item);
  });
  var categories = Array.from(categoryMap.values()).sort(function (a, b) {
    return String(a.izena).localeCompare(String(b.izena));
  });
  var names = [];
  categories.forEach(function (item) {
    var categoryName = String(item.izena).trim();
    if (categoryName && !names.some(function (existing) {
      return existing.toLocaleLowerCase() === categoryName.toLocaleLowerCase();
    })) names.push(categoryName);
  });
  names.sort(function (a, b) { return a.localeCompare(b); });
  var checklist = $("exercise-category");
  if (checklist) {
    var selected = Array.from(checklist.querySelectorAll("input:checked")).map(function (input) { return input.value; });
    checklist.innerHTML = names.length ? names.map(function (name) {
      return '<label class="checkrow"><input type="checkbox" name="kategoriak" value="' + esc(name) + '"' +
        (selected.indexOf(name) !== -1 ? ' checked' : '') + '><span>' + esc(name) + '</span></label>';
    }).join("") : ("<span class=\"muted\">" + esc(t("Oraindik ez dago kategoriarik.")) + "</span>");
  }
  var listFilter = $("exercise-list-category");
  if (listFilter) {
    var selectedFilter = listFilter.value;
    listFilter.innerHTML = ("<option value=\"\">" + esc(t("Kategoria guztiak")) + "</option>") + names.map(function (name) {
      return '<option value="' + esc(name) + '">' + esc(name) + '</option>';
    }).join("");
    listFilter.value = names.find(function (name) {
      return normalizeCategoryName(name) === normalizeCategoryName(selectedFilter);
    }) || "";
  }
  var list = $("exercise-category-list");
  if (list) list.innerHTML = categories.length ? categories.map(function (category) {
    return '<li class="item"><div class="item-main"><strong>' + esc(category.izena) + '</strong></div>' +
      '<button class="btn danger" type="button" data-delete-exercise-category="' + esc(category.izena) + ("\">" + esc(t("Nire ariketetatik kendu")) + "</button></li>");
  }).join("") : ("<li class=\"empty\">" + esc(t("Oraindik ez dago kategoriarik. Sortu kategoria liburutegian erabiltzeko.")) + "</li>");
}

function renderSavedSession(sessionId) {
  var session = sessions.find(function (item) { return Number(item.id_saio) === Number(sessionId); });
  if (!session) return false;
  $("v-session-detail").dataset.sessionId = String(sessionId);
  $("saved-session-edit").dataset.editSession = String(sessionId);
  $("saved-session-duplicate").dataset.duplicateSession = String(sessionId);
  $("saved-session-share").dataset.shareSession = String(sessionId);
  $("saved-session-template").dataset.saveSessionTemplate = String(sessionId);
  $("saved-session-delete").dataset.deleteSession = String(sessionId);
  var micro = records("mikrozikloak").find(function (item) {
    return Number(item.id_mikroziklo) === Number(session.id_mikroziklo);
  });
  var details = records("saio_xehetasuna").filter(function (item) {
    return Number(item.id_saio) === Number(sessionId);
  }).sort(function (a, b) {
    return Number(a.ordena || 0) - Number(b.ordena || 0) || Number(a.id_xehetasuna || 0) - Number(b.id_xehetasuna || 0);
  });
  var totalMinutes = session.iraupena_minutuak != null ? session.iraupena_minutuak : TrainingTime.duration(details);
  var scheduleByDetail = new Map();
  TrainingTime.blocks(details).forEach(function (block) { block.entries.forEach(function (entry) { scheduleByDetail.set(entry, block); }); });
  var exerciseCount = details.filter(function (item) { return item.id_ariketa != null; }).length;
  var meta = [formatDay(session), session.lekua || "", exerciseCount + t(" ariketa")].filter(Boolean);
  $("saved-session-title").textContent = session.helburu_taktikoa || t("Entrenamendua");
  $("saved-session-meta").textContent = meta.join(" · ");
  $("saved-session-goal").textContent = session.helburu_taktikoa || t("Helburu taktikorik gabe");
  $("saved-session-cycle").textContent = micro ? t("Mikrozikloa · ") + (t(micro.mota) || t("Mikrozikloa")) : t("Ez dago mikroziklo bati lotuta");
  $("saved-session-total").textContent = totalMinutes + " min";
  if (window.SessionRatings) window.SessionRatings.render(session);
  var previewBoards = [], renderedExerciseIndex = 0, lastGroup = null;
  var savedMarkup = details.map(function (detail, index) {
    if (detail.id_ariketa == null) {
      var separatorName = String(detail.taldea || "").trim();
      lastGroup = separatorName || null;
      return separatorName ? '<div class="training-session-group"><span>' + esc(sessionGroupLabel(separatorName)) + '</span></div>' : "";
    }
    var detailGroup = String(detail.taldea || "").trim();
    var heading = "";
    if (detailGroup && detailGroup !== lastGroup) {
      heading = '<div class="training-session-group"><span>' + esc(sessionGroupLabel(detailGroup)) + '</span></div>';
    }
    lastGroup = detailGroup || null;
    var block = scheduleByDetail.get(detail), together = block && block.entries.length > 1;
    var startBlock = together && block.entries[0] === detail, endBlock = together && block.entries[block.entries.length - 1] === detail;
    if (startBlock) heading += '<div class="training-parallel-group"><div class="training-parallel-heading"><strong>' + esc(t("Aldi berean")) + '</strong><span>' + block.start + '\u2013' + block.end + ' min</span></div><div class="training-parallel-cards">';
    var step = ++renderedExerciseIndex;
    var exercise = sessionExerciseById(detail.id_ariketa);
    var board = exercise && parseBoardData(exercise.arbela_datuak);
    var hasAnimation = board && board.animazioa.length > 1;
    if (board) previewBoards.push({ index: index, data: board });
    var title = exercise ? exercise.izena : t("Ariketa ez dago eskuragarri");
    return heading + '<article class="training-exercise-card"><div class="training-exercise-head"><span class="training-step">' +
      step + '</span><div><h3>' + esc(title) + '</h3><div class="training-exercise-meta">' +
      (exercise && exerciseCategoryNames(exercise).length ? esc(exerciseCategoryNames(exercise).join(", ")) + " · " : "") +
      Number(detail.iraupena_minutuak || 0) + (esc(t(" min")) + "</div></div></div>") +
      (board ? '<canvas class="training-exercise-preview" width="800" height="500" data-training-preview="' + index + '" aria-label="' + esc(title) + esc(t(' ariketa-arbela')) + '"></canvas>' : "") +
      (exercise && exercise.deskribapena ? '<p class="training-exercise-description">' + esc(exercise.deskribapena) + '</p>' : "") +
      (detail.aldaerak ? ("<p class=\"training-exercise-notes\"><strong>" + esc(t("Oharrak:")) + "</strong> ") + esc(detail.aldaerak) + '</p>' : "") +
      (board || exerciseLinkMarkup(exercise) ? '<div class="training-exercise-actions">' + exerciseLinkMarkup(exercise) +
        (hasAnimation ? '<button class="btn secondary" type="button" data-play-training-animation="' + Number(detail.id_ariketa) + ("\" aria-label=\"" + esc(t("Ariketa txartelean animazioa ikusi")) + "\">" + esc(t("Animazioa ikusi")) + "</button>") : "") +
        (board ? '<button class="btn secondary" type="button" data-training-board="' + Number(detail.id_ariketa) + '" data-training-session="' + Number(sessionId) + ("\">" + esc(t("Arbela handitu")) + "</button>") : "") + '</div>' : "") +
      '</article>' + (endBlock ? '</div></div>' : '');
  }).join("");
  $("saved-session-exercises").innerHTML = savedMarkup || ("<div class=\"card empty\">" + esc(t("Saio honek ez dauka lotutako ariketarik.")) + "</div>");
  previewBoards.forEach(function (preview) {
    var canvas = document.querySelector('[data-training-preview="' + preview.index + '"]');
    if (canvas) drawBoard(canvas, preview.data, null);
  });
  if (window.PlayerPortal) window.PlayerPortal.loadSession(sessionId);
  return true;
}

var sessionListView = "all";
function renderSessions() {
  var details = records("saio_xehetasuna");
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var query = $("sessions-search").value.trim().toLocaleLowerCase();
  var list = sessions.map(function (session) {
    var entries = details.filter(function (item) {
      return Number(item.id_saio) === Number(session.id_saio);
    });
    var names = entries.map(function (item) {
      var exercise = sessionExerciseById(item.id_ariketa);
      return exercise ? exercise.izena : "";
    }).filter(Boolean);
    var date = new Date(session.data_ordua), valid = Number.isFinite(date.getTime());
    var group = valid ? date >= today ? "upcoming" : "past" : "undated";
    entries.sort(function (a,b) { return Number(a.ordena || 0) - Number(b.ordena || 0) || Number(a.id_xehetasuna || 0) - Number(b.id_xehetasuna || 0); });
    return { session: session, names: names, entries: entries, date: date, valid: valid, group: group };
  });
  ["upcoming", "past", "all"].forEach(function (view) {
    document.querySelector('[data-sessions-count="' + view + '"]').textContent = String(view === "all" ? list.length : list.filter(function (item) { return item.group === view; }).length);
    document.querySelector('[data-sessions-view="' + view + '"]').setAttribute("aria-pressed", String(sessionListView === view));
  });
  var order = { upcoming: 0, past: 1, undated: 2 };
  var visible = list.filter(function (item) {
    return (sessionListView === "all" || item.group === sessionListView) &&
      (!query || [item.session.helburu_taktikoa || "", item.session.lekua || "", item.names.join(" ")].join(" ").toLocaleLowerCase().includes(query));
  }).sort(function (a, b) {
    return order[a.group] - order[b.group] || (a.valid && b.valid ? (a.group === "past" ? b.date - a.date : a.date - b.date) : 0) || Number(a.session.id_saio) - Number(b.session.id_saio);
  });
  $("sessions-result-count").textContent = t("{count} entrenamendu", { count: visible.length });
  $("sessions-clear").hidden = !query && sessionListView === "all";
  var lastGroup = "";
  $("sessions-list").innerHTML = visible.length ? visible.map(function (item) {
    var session = item.session, names = item.names, date = item.date;
    var heading = "";
    if (sessionListView === "all" && item.group !== lastGroup) heading = '<li class="session-list-group"><h2>' + esc(t(item.group === "upcoming" ? "Datozen entrenamenduak" : item.group === "past" ? "Aurreko entrenamenduak" : "Datarik gabe")) + '</h2></li>';
    lastGroup = item.group;
    var month = item.valid ? I18n.language() === "eu" ? PLAN_MONTHS[date.getMonth()].slice(0, 3) : date.toLocaleDateString(I18n.locale(), { month: "short" }) : "";
    var dateLabel = item.valid ? (I18n.language() === "eu" ? date.getDate() + '/' + (date.getMonth() + 1) + '/' + date.getFullYear() : date.toLocaleDateString(I18n.locale(), { day: "numeric", month: "short", year: "numeric" })) + ' · ' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0') : t("Data zehaztu gabe");
    var exercises = item.entries.filter(function (entry) { return entry.id_ariketa != null; });
    var minutes = session.iraupena_minutuak != null ? session.iraupena_minutuak : TrainingTime.duration(item.entries);
    return heading + '<li class="item session-list-card" data-session-card="' + Number(session.id_saio) + '"><div class="session-card-main"><span class="session-card-day" aria-hidden="true"><strong>' + (item.valid ? date.getDate() : '&mdash;') + '</strong><small>' + esc(month) + '</small></span><div class="item-main"><button class="session-card-title" type="button" data-view-session="' + Number(session.id_saio) + '">' + esc(session.helburu_taktikoa || t("Entrenamendua")) + '</button><small class="session-card-date">' + esc(dateLabel) + '</small>' + (session.lekua ? '<small class="session-card-place">' + esc(session.lekua) + '</small>' : '') + '</div></div><div class="session-card-meta"><span>' + exercises.length + esc(t(" ariketa")) + '</span>' + (minutes ? '<span>' + minutes + ' min</span>' : '') + '</div>' +
      (window.SessionRatings && session.balorazio_irizpideak && session.balorazio_irizpideak.length ? '<small class="session-card-rating">' + esc(window.SessionRatings.summary(session)) + '</small>' : "") +
      (names.length ? '<p class="session-card-exercises" title="' + esc(names.join(", ")) + '">' + esc(names.join(", ")) + '</p>' : '') +
      '<details class="session-options"><summary>' + esc(t("Aukerak")) + '</summary><div class="session-actions"><button class="btn secondary" type="button" data-view-session="' +
      Number(session.id_saio) + ("\">" + esc(t("Ikusi")) + "</button><button class=\"btn secondary\" type=\"button\" data-attendance-session=\"") +
      Number(session.id_saio) + ("\">" + esc(t("Asistentzia")) + "</button>") +
      (window.SessionRatings && session.balorazio_irizpideak && session.balorazio_irizpideak.length ? '<button class="btn secondary" type="button" data-rate-session="' + Number(session.id_saio) + '" aria-haspopup="dialog" aria-controls="session-rating-dialog">' + esc(t("Baloratu")) + '</button>' : '') +
      '<button class="btn secondary" type="button" data-edit-session="' + Number(session.id_saio) + '">' + esc(t("Editatu")) + '</button>' +
      '<button class="btn secondary" type="button" data-duplicate-session="' + Number(session.id_saio) + '">' + esc(t("Bikoiztu")) + '</button>' +
      '<button class="btn secondary" type="button" data-save-session-template="' + Number(session.id_saio) + '">' + esc(t("Txantiloi gisa gorde")) + '</button>' +
      '<button class="btn secondary" type="button" data-share-session="' + Number(session.id_saio) + '">' + esc(t("Partekatu")) + '</button>' +
      '<button class="btn danger" type="button" data-delete-session="' + Number(session.id_saio) + '">' + esc(t("Ezabatu")) + '</button></div></details></li>';
  }).join("") : '<li class="empty sessions-empty"><p>' + esc(t(sessions.length ? "Ez dago bilaketarekin edo iragazkiarekin bat datorren entrenamendurik." : "Oraindik ez da entrenamendurik gorde.")) + '</p><button class="btn secondary" type="button" ' + (sessions.length ? 'data-sessions-reset' : 'data-sessions-new') + '>' + esc(t(sessions.length ? "Garbitu iragazkiak" : "Entrenamendu berria")) + '</button></li>';
  var select = $("attendance-session"), prior = select.value;
  select.innerHTML = ("<option value=\"\">" + esc(t("Aukeratu entrenamendua")) + "</option>") + sessions.map(function (session) {
    return '<option value="' + Number(session.id_saio) + '">' + esc(formatDay(session)) +
      " · " + esc(session.lekua || "") + "</option>";
  }).join("");
  if (sessions.some(function (session) { return String(session.id_saio) === prior; })) select.value = prior;
  $("attendance-open").disabled = !select.value;
  renderSessionEditor();
}
$("sessions-search").addEventListener("input", renderSessions);
function clearSessionListFilters() {
  sessionListView = "all"; $("sessions-search").value = ""; renderSessions();
  $("sessions-result-count").focus({ preventScroll: true });
}
$("sessions-clear").addEventListener("click", clearSessionListFilters);
$("v-sessions").addEventListener("click", function (event) {
  var view = event.target.closest("[data-sessions-view]");
  if (view) { sessionListView = view.dataset.sessionsView; renderSessions(); }
  if (event.target.closest("[data-sessions-reset]")) clearSessionListFilters();
  if (event.target.closest("[data-sessions-new]")) $("session-create").click();
});

function renderMatches() {
  $("matches-list").innerHTML = matches.length ? matches.map(function (match) {
    return '<li class="item"><div class="item-main"><strong>' + esc(match.aurkaria || t("Aurkaria")) +
      " · " + Number(match.emaitza_geurea || 0) + " - " + Number(match.emaitza_aurkaria || 0) +
      '</strong><small>' + esc(formatDate(match)) + " · " + esc(t(match.lekua) || "") +
      '</small></div><span class="match-actions"><button class="btn secondary" type="button" data-match-report="' + Number(match.id_partida) + '">' + esc(t("Txostena")) + '</button><button class="btn secondary" type="button" data-match-callup="' + Number(match.id_partida) + '">' + esc(t("Deialdia")) + '</button><button class="btn secondary" type="button" data-match-stats="' +
      Number(match.id_partida) + ("\">" + esc(t("Estatistikak")) + "</button> <button class=\"btn secondary\" type=\"button\" data-match-stats=\"") +
      Number(match.id_partida) + ("\" data-match-stats-view=\"opponents\" aria-label=\"" + esc(t("Ikusi aurkariaren estatistikak")) + "\">" + esc(t("Aurkaria")) + "</button> <button class=\"btn secondary\" type=\"button\" data-edit-match=\"") +
      Number(match.id_partida) + ("\">" + esc(t("Editatu")) + "</button> <button class=\"btn danger\" type=\"button\" data-delete-match=\"") +
      Number(match.id_partida) + ("\">" + esc(t("Ezabatu")) + "</button></span></li>");
  }).join("") : ("<li class=\"empty\">" + esc(t("Oraindik ez da partidarik gorde.")) + "</li>");
  var statsMatch = $("stats-match"), priorStatsMatch = statsMatch.value;
  statsMatch.innerHTML = ("<option value=\"\">" + esc(t("Partida guztiak")) + "</option>") + matches.map(function (match) {
    return '<option value="' + Number(match.id_partida) + '">' + esc(formatDate(match) + " · " + (match.aurkaria || t("Aurkaria"))) + '</option>';
  }).join("");
  if (matches.some(function (match) { return String(match.id_partida) === priorStatsMatch; })) statsMatch.value = priorStatsMatch;
  var opponentSelect = $("stats-opponent"), priorOpponent = opponentSelect.value;
  var opponentNames = Array.from(new Set(matches.map(function (match) { return String(match.aurkaria || t("Aurkaria")); }))).sort();
  opponentSelect.innerHTML = ("<option value=\"\">" + esc(t("Aurkari guztiak")) + "</option>") + opponentNames.map(function (name) { return '<option value="' + esc(name) + '">' + esc(name) + '</option>'; }).join("");
  if (opponentNames.indexOf(priorOpponent) !== -1) opponentSelect.value = priorOpponent;
}

function renderMatchEditor(matchId, scroll) {
  var match = matches.find(function (item) { return Number(item.id_partida) === Number(matchId); });
  if (!match) {
    $("match-detail").classList.add("hidden");
    notify(t("Ezin izan da partida aurkitu. Birkargatu zerrenda."), "error");
    return;
  }
  var playerRows = records("partida_jokalariak").filter(function (row) {
    return Number(row.id_partida) === Number(matchId);
  });
  var sanctions = records("partidu_zigorrak").filter(function (row) {
    return Number(row.id_partida) === Number(matchId);
  });
  var fields = [[t("Gol"), "golak", 999], [t("Jaurtiketa"), "jaurtiketak", 999],
    [t("Horia"), "horia", 100], ["2 min", "two_min", 100],
    [t("Gorria"), "gorria", 100], [t("Urdina"), "urdina", 100]];
  $("match-detail").innerHTML =
    '<form id="match-edit-form" class="stack" data-match-edit-id="' + Number(matchId) + '">' +
    '<div class="toolbar"><div><h2>' + esc(match.aurkaria || t("Aurkaria")) +
    (esc(t(" · partida editatzen")) + "</h2><p class=\"muted\">") + esc(formatDate(match)) +
    " · " + esc(t(match.lekua) || "") + ("</p></div><button class=\"btn secondary\" type=\"button\" data-close-match-stats>" + esc(t("Itxi")) + "</button></div>") +
    ("<div class=\"grid2\"><label>" + esc(t("Gure emaitza")) + "<input type=\"number\" min=\"0\" max=\"999\" required data-match-score=\"home\" value=\"") +
    Number(match.emaitza_geurea || 0) + ("\"></label><label>" + esc(t("Aurkariaren emaitza")) + "<input type=\"number\" min=\"0\" max=\"999\" required data-match-score=\"away\" value=\"") +
    Number(match.emaitza_aurkaria || 0) + '"></label></div>' +
    '<label>' + esc(t("Tokia")) + '<select name="lekua" required>' +
    ["Etxean", "Kanpoan"].map(function (venue) {
      return '<option value="' + venue + '"' + (match.lekua === venue ? ' selected' : '') + '>' + esc(t(venue)) + '</option>';
    }).join("") + '</select></label>' +
    ("<h3>" + esc(t("Jokalari bakoitzaren estatistikak")) + "</h3>") +
    (players.map(function (player) {
      var playerId = Number(player.id_jokalaria);
      var row = playerRows.find(function (item) { return Number(item.id_jokalaria) === playerId; });
      var playerSanctions = byPlayer(sanctions, playerId);
      var name = (player.dortsala != null ? "#" + player.dortsala + " " : "") + playerName(player);
      return '<div class="match-player"><label class="checkrow match-player-head"><input type="checkbox" data-edit-played="' +
        playerId + '"' + (row ? " checked" : "") + '><span>' + esc(name) +
        (esc(t(" · Partidara joan da")) + "</span></label><div class=\"player-stats\">") + fields.map(function (field) {
          var value = field[1] === "golak" || field[1] === "jaurtiketak"
            ? Number(row && row[field[1]] || 0)
            : playerSanctions.filter(function (item) {
              return item.mota === (field[1] === "two_min" ? "2min" : field[1]);
            }).length;
          return '<label>' + field[0] + '<input type="number" min="0" max="' + field[2] +
            '" required value="' + value + '" data-edit-stat="' + field[1] +
            '" data-edit-player="' + playerId + '"' + (row ? "" : " disabled") + '></label>';
        }).join("") + '</div></div>';
    }).join("") || ("<p class=\"empty\">" + esc(t("Ez dago jokalaririk.")) + "</p>")) +
    ("<p class=\"muted\">" + esc(t("Jaurtiketen kokapen zehatzak ez dira aldatuko.")) + "</p>") +
    ("<div class=\"grid2\"><button class=\"btn\" type=\"submit\">" + esc(t("Aldaketak gorde")) + "</button><button class=\"btn secondary\" type=\"button\" data-close-match-stats>" + esc(t("Utzi")) + "</button></div>") +
    '</form>';
  $("match-detail").classList.remove("hidden");
  if (scroll !== false) $("match-detail").scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderDashboard() {
  if (!$('home-session-content')) return;
  var now = new Date();
  var dashboardDate = function (value) {
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value || "");
    if (I18n.language() === "eu") return date.getDate() + '/' + (date.getMonth() + 1) + '/' + date.getFullYear() +
      ' · ' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
    return date.toLocaleDateString(I18n.locale(), { weekday: "long", year: "numeric", month: "long", day: "numeric" }) +
      " · " + date.toLocaleTimeString(I18n.locale(), { hour: "2-digit", minute: "2-digit" });
  };
  var byDateDesc = function (a, b) { return new Date(b.data_ordua) - new Date(a.data_ordua); };
  var latestSession = sessions.filter(function (item) {
    var date = new Date(item.data_ordua);
    return Number.isFinite(date.getTime()) && date <= now;
  }).sort(byDateDesc)[0];
  var pastMatches = matches.filter(function (item) {
    var date = new Date(item.data_ordua);
    return Number.isFinite(date.getTime()) && date <= now;
  }).sort(byDateDesc);
  var upcoming = sessions.map(function (item) { return { kind: "session", row: item }; }).concat(matches.map(function (item) { return { kind: "match", row: item }; })).filter(function (event) {
    var date = new Date(event.row.data_ordua);
    return Number.isFinite(date.getTime()) && date >= now;
  }).sort(function (a, b) { return new Date(a.row.data_ordua) - new Date(b.row.data_ordua) || a.kind.localeCompare(b.kind); });
  var latestMatch = pastMatches[0], next = upcoming[0];
  var userName = user && user.izena && user.izena !== "Online" ? user.izena.trim() : "";
  $("home-title").textContent = t("Ongi etorri") + (userName ? ", " + userName : "");
  var weekdays = ["Igandea", "Astelehena", "Asteartea", "Asteazkena", "Osteguna", "Ostirala", "Larunbata"];
  $("home-current-date").textContent = I18n.language() === "eu" ? PLAN_MONTHS[now.getMonth()].slice(0, -1) + 'ak ' + now.getDate() + ' · ' + weekdays[now.getDay()].toLocaleLowerCase() : now.toLocaleDateString(I18n.locale(), { weekday: "long", month: "long", day: "numeric" });
  $("home-subtitle").textContent = t("Zure taldearen azken jarduerak eta hurrengo erronka.");
  $("home-session-content").innerHTML = latestSession
    ? '<h2>' + esc(latestSession.helburu_taktikoa || t("Entrenamendua")) + '</h2><p>' + esc(latestSession.lekua || t("Tokia zehaztu gabe")) + '</p><div class="home-card-date"><i></i>' + esc(dashboardDate(latestSession.data_ordua)) + '</div><button class="btn secondary" type="button" data-view-session="' + Number(latestSession.id_saio) + ("\">" + esc(t("Entrenamendua ikusi")) + "</button>")
    : ("<h2>" + esc(t("Ez dago aurreko entrenamendurik")) + "</h2><p>" + esc(t("Gordetako azken entrenamendua hemen azalduko da.")) + "</p><button class=\"btn secondary\" type=\"button\" data-open-section=\"v-sessions\">" + esc(t("Entrenamenduetara joan")) + "</button>");
  $("home-match-content").innerHTML = latestMatch
    ? '<h2>' + esc(latestMatch.aurkaria || t("Aurkaria")) + '</h2><p>' + esc(dashboardDate(latestMatch.data_ordua)) + '</p><div class="home-card-date"><i></i>' + Number(latestMatch.emaitza_geurea || 0) + ' – ' + Number(latestMatch.emaitza_aurkaria || 0) + '</div><button class="btn secondary" type="button" data-match-stats="' + Number(latestMatch.id_partida) + ("\">" + esc(t("Partidako estatistikak")) + "</button>")
    : ("<h2>" + esc(t("Ez dago aurreko partidarik")) + "</h2><p>" + esc(t("Gordetako azken partidaren emaitza eta estatistikak hemen azalduko dira.")) + "</p><button class=\"btn secondary\" type=\"button\" data-open-section=\"v-matches\">" + esc(t("Partidak ikusi")) + "</button>");
  var title = function (event) { return event.kind === "session" ? event.row.helburu_taktikoa || t("Entrenamendua") : event.row.aurkaria || t("Partida"); };
  var action = function (event) { return event.kind === "session" ? 'data-view-session="' + Number(event.row.id_saio) + '"' : 'data-match-callup="' + Number(event.row.id_partida) + '"'; };
  $("home-next-match-content").innerHTML = next
    ? '<span class="home-event-type ' + next.kind + '">' + esc(t(next.kind === "session" ? "Entrenamendua" : "Partida")) + '</span><h2>' + esc(title(next)) + '</h2><p>' + esc(t(next.row.lekua) || t("Tokia zehaztu gabe")) + '</p><time class="home-card-date" datetime="' + esc(new Date(next.row.data_ordua).toISOString()) + '">' + esc(dashboardDate(next.row.data_ordua)) + '</time><div class="home-feature-actions"><button class="btn" type="button" ' + action(next) + '>' + esc(t(next.kind === "session" ? "Entrenamendua ikusi" : "Deialdia")) + '</button><button class="btn secondary" type="button" data-open-section="v-planning">' + esc(t("Egutegia ikusi")) + '</button></div>'
    : '<h2>' + esc(t("Ez dago hurrengo jarduerarik.")) + '</h2><p>' + esc(t("Programatu entrenamendu bat edo partida bat plangintzan.")) + '</p><div class="home-feature-actions"><button class="btn" type="button" data-home-create-session>' + esc(t("Entrenamendu berria")) + '</button><button class="btn secondary" type="button" data-open-section="v-planning">' + esc(t("Egutegia ikusi")) + '</button></div>';
  $("home-upcoming-list").innerHTML = upcoming.length > 1 ? upcoming.slice(1, 5).map(function (event) {
    var date = new Date(event.row.data_ordua);
    var month = I18n.language() === "eu" ? PLAN_MONTHS[date.getMonth()].slice(0, 3) : date.toLocaleDateString(I18n.locale(), { month: "short" });
    return '<button class="home-upcoming-item" type="button" ' + action(event) + '><span class="home-upcoming-date" aria-hidden="true"><strong>' + date.getDate() + '</strong><small>' + esc(month) + '</small></span><span class="home-upcoming-info"><small>' + esc(t(event.kind === "session" ? "Entrenamendua" : "Partida")) + '</small><strong>' + esc(title(event)) + '</strong><time datetime="' + esc(date.toISOString()) + '">' + esc(dashboardDate(event.row.data_ordua)) + '</time></span><span aria-hidden="true">&rsaquo;</span></button>';
  }).join("") : '<div class="home-upcoming-empty"><p>' + esc(t("Ez dago beste jarduerarik programatuta.")) + '</p><button class="btn secondary" type="button" data-open-section="v-planning">' + esc(t("Plangintzara joan")) + '</button></div>';
  $("home-recent").hidden = !latestSession && !latestMatch;
}

function matchEventRecords(match) {
  try {
    var raw = match.estatistika_aurreratuak;
    var data = typeof raw === "string" ? JSON.parse(raw) : raw;
    return data && Array.isArray(data.event_records) ? data.event_records.filter(function (event) {
      return event && typeof event === "object" && !Array.isArray(event);
    }) : [];
  } catch (error) { return []; }
}
function renderOpponentIndividuals(selectedMatches, query) {
  var groups = new Map();
  selectedMatches.forEach(function (match) {
    matchEventRecords(match).filter(function (event) { return event.taldea === "aurkaria"; }).forEach(function (event) {
      var opponent = event.aurkaria;
      if (!opponent || !scoreOpponentLabel(opponent) || !(scoreIsShot(event.type) || scoreIsSanction(event.type))) return;
      var teamName = String(match.aurkaria || t("Aurkaria"));
      var key = teamName.trim().toLocaleLowerCase() + "|" + scoreOpponentKey(opponent);
      if (!groups.has(key)) groups.set(key, { team: teamName, player: opponent, goals: 0, shots: 0, penaltyGoals: 0, penaltyShots: 0, sanctions: { horia: 0, "2min": 0, gorria: 0, urdina: 0 } });
      var row = groups.get(key);
      if (opponent.izena) row.player = opponent;
      if (scoreIsShot(event.type)) row.shots++;
      if (scoreIsGoal(event.type)) row.goals++;
      if (/^penalti_/.test(event.type)) { row.penaltyShots++; if (scoreIsGoal(event.type)) row.penaltyGoals++; }
      if (scoreIsSanction(event.type)) row.sanctions[event.type]++;
    });
  });
  var rows = Array.from(groups.values()).filter(function (row) {
    return (row.team + " " + scoreOpponentLabel(row.player)).toLocaleLowerCase().includes(query);
  }).sort(function (a, b) { return a.team.localeCompare(b.team) || (Number(a.player.zenbakia) || 0) - (Number(b.player.zenbakia) || 0); });
  $("stats-opponent-players").innerHTML = rows.length ? rows.map(function (row) {
    var details = row.goals + t(" gol / ") + row.shots + t(" jaurtiketa") + (row.shots ? " (%" + Math.round(row.goals / row.shots * 100) + ")" : "") +
      " \u00b7 7 m: " + row.penaltyGoals + "/" + row.penaltyShots;
    Object.keys(row.sanctions).forEach(function (type) { if (row.sanctions[type]) details += " \u00b7 " + scoreActionLabel(type) + ": " + row.sanctions[type]; });
    return '<li class="item"><div class="item-main"><strong>' + esc(scoreOpponentLabel(row.player)) + '</strong><small>' + esc(row.team) + ' \u00b7 ' + esc(details) + '</small></div></li>';
  }).join("") : ("<li class=\"empty\">" + esc(t("Ez dago aurkarien banakako estatistikarik iragazki hauekin.")) + "</li>");
}

var statsPdfShots = [], statsPdfBusy = false;
function setStatsPlayerView(view) {
  [["visual", "stats-players-visual"], ["list", "stats-list"], ["top", "stats-top-panel"]].forEach(function (entry) {
    $(entry[1]).classList.toggle("hidden", view !== entry[0]);
    $("stats-view-" + entry[0]).setAttribute("aria-pressed", String(view === entry[0]));
  });
}
function renderStatsTop() {
  var metric = $("stats-top-metric").value;
  var rate = metric === "efficiency" || metric === "penaltyEfficiency";
  var minimum = Number($("stats-top-min").value) || 1;
  $("stats-top-min-label").hidden = !rate;
  var limit = Number($("stats-top-limit").value) || Infinity;
  var rows = playerStats.map(function (player) {
    var attempts = metric === "penaltyEfficiency" ? player.penaltyShots : player.shots;
    var goals = metric === "penaltyEfficiency" ? player.penaltyGoals : player.goals;
    var score = rate ? (attempts ? Math.round(goals / attempts * 1000) / 10 : 0) : metric === "goalsPerMatch" ? (player.appearances ? Math.round(player.goals / player.appearances * 100) / 100 : 0) : player[metric];
    return { player: player, score: score, attempts: attempts, goals: goals };
  }).filter(function (row) { return rate ? row.attempts >= minimum : row.score > 0; }).sort(function (a, b) {
    return b.score - a.score || a.player.label.localeCompare(b.player.label, I18n.locale(), { numeric: true });
  });
  var position = 0, previous = null;
  rows.forEach(function (row, index) {
    if (row.score !== previous) position = index + 1;
    row.rank = position; previous = row.score;
  });
  rows = rows.filter(function (row) { return row.rank <= limit; });
  var metricName = $("stats-top-metric").selectedOptions[0].textContent;
  $("stats-top-title").textContent = metricName;
  $("stats-top-count").textContent = t("{count} jokalari", { count: rows.length });
  $("stats-top-list").innerHTML = rows.length ? rows.map(function (row) {
    var player = row.player;
    var detail = rate ? t("{goals} gol / {shots} jaurtiketa", { goals: row.goals, shots: row.attempts }) : t("{goals} gol · {matches} partida", { goals: player.goals, matches: player.appearances });
    if (metric === "penaltyGoals") detail = player.penaltyGoals + ' / ' + player.penaltyShots + ' · 7 m';
    var value = row.score.toLocaleString(I18n.locale(), { maximumFractionDigits: metric === "goalsPerMatch" ? 2 : 1 }) + (rate ? '%' : '');
    return '<li class="stats-top-row' + (row.rank <= 3 ? ' leading' : '') + '"><span class="stats-top-position" aria-label="' + esc(t("{rank}. postua", { rank: row.rank })) + '">' + row.rank + '</span><div class="stats-top-player"><button type="button" data-player-profile="' + player.id + '">' + esc(player.label) + '</button><small>' + esc(detail) + '</small><span class="stats-top-bar" aria-hidden="true"><i style="width:' + (rows[0].score ? row.score / rows[0].score * 100 : 0) + '%"></i></span></div><strong class="stats-top-value">' + esc(value) + '</strong></li>';
  }).join("") : '<li class="empty">' + esc(t(rate ? "Ez dago gutxieneko jaurtiketa kopurura iristen den jokalaririk. Aldatu gutxienekoa edo iragazkiak." : "Ez dago sailkapen honetarako daturik aukeratutako iragazkiekin.")) + '</li>';
  return { rows: rows, metricName: metricName, metric: metric, minimum: minimum, rate: rate };
}

function statsPdfSnapshot() {
  var mode = $("stats-mode").value;
  var snapshot = { title: $("stats-heading").textContent, subtitle: $("stats-result-count").textContent, filters: [], metrics: [], sections: [], mapped: [] };
  snapshot.filters = Array.from($("stats-active-filters").querySelectorAll("button")).map(function (button) { return button.firstChild.textContent; });
  if (!snapshot.filters.length) snapshot.filters.push(t("Guztiak"));
  var section = function (title, headings, rows, widths) { snapshot.sections.push({ title: title, headings: headings, rows: rows, widths: widths }); };
  if (mode === "players" && $("stats-view-top").getAttribute("aria-pressed") === "true") {
    var ranking = renderStatsTop();
    snapshot.title = t("Jokalarien sailkapena");
    snapshot.subtitle = ranking.metricName + ' · ' + $("stats-top-limit").selectedOptions[0].textContent;
    snapshot.note = t("Aukeratutako aldia, partida eta iragazkiak erabiltzen dira. Berdinketak barne.");
    if (ranking.rate) snapshot.filters.push(t("Gutxieneko jaurtiketak") + ': ' + ranking.minimum);
    section(ranking.metricName, [t("Postua"), t("Jokalaria"), ranking.metricName], ranking.rows.map(function (row) {
      return [row.rank, row.player.label, row.score.toLocaleString(I18n.locale(), { maximumFractionDigits: ranking.metric === "goalsPerMatch" ? 2 : 1 }) + (ranking.rate ? '%' : '')];
    }), [18, 110, 54]);
    return snapshot;
  }
  snapshot.metrics = Array.from($("stats-summary").children).map(function (card) {
    return { value: card.querySelector("strong").textContent, label: card.querySelector("div").textContent, detail: card.querySelector("small").textContent };
  });
  if (mode === "players") {
    section(t("Jokalari bakoitzaren xehetasunak"), ["Jokalaria", "Golak", "Jaurtiketak", "%", "7 m", "Partidak", "Horia", "2 min", "Gorria", "Urdina"].map(t), playerStats.map(function (player) {
      return [player.label, player.goals, player.shots, player.shots ? Math.round(player.goals / player.shots * 100) + '%' : '-', player.penaltyGoals + '/' + player.penaltyShots, player.appearances, player.yellow, player.two, player.red, player.blue];
    }), [47, 13, 23, 13, 18, 15, 14, 13, 13, 13]);
  } else if (mode === "team") {
    section(t("Gol eta eraginkortasuna 10 minutuko tarteetan"), [t("Tartea"), t("Laburpena")], Array.from($("stats-period-chart").children).map(function (card) { return [card.querySelector("strong").textContent, card.querySelector("small").textContent.replace(/^\s*[·]\s*/, '')]; }), [40, 142]);
  } else {
    [["stats-opponent-list", "Aurkari bakoitzaren xehetasunak"], ["stats-opponent-players", "Aurkariaren jokalariak"]].forEach(function (entry) {
      section(t(entry[1]), [t("Izena"), t("Laburpena")], Array.from($(entry[0]).querySelectorAll(".item-main")).map(function (row) { return [row.querySelector("strong").textContent, row.querySelector("small").textContent]; }), [53, 129]);
    });
  }
  function point(row, x, y) {
    if (row[x] == null || row[y] == null || row[x] === '' || row[y] === '') return null;
    var values = [Number(row[x]), Number(row[y])];
    return values.every(function (value) { return Number.isFinite(value) && value >= 0 && value <= 1; }) ? values : null;
  }
  snapshot.mapped = statsPdfShots.map(function (shot) { return { type: shot.mota, from: point(shot, "jatorri_x", "jatorri_y"), to: point(shot, "helburu_x", "helburu_y") }; }).filter(function (shot) { return shot.from || shot.to; });
  return snapshot;
}
async function downloadStatsPdf() {
  var button = $("stats-download");
  if (statsPdfBusy || $("stats-summary").hidden) return;
  var snapshot = statsPdfSnapshot(), sourceTeam = teamId, sourceToken = token;
  var language = I18n.language(), dictionary = (window.SevenMetroLocales[language] || {}).messages || {};
  var options = { teamName: team && team.izena || "7metro", locale: I18n.locale(), t: function (key) { return Object.prototype.hasOwnProperty.call(dictionary, key) ? dictionary[key] : key; } };
  statsPdfBusy = true; button.disabled = true; button.setAttribute("aria-busy", "true"); button.textContent = t("PDFa prestatzen...");
  try {
    var result = await window.SevenMetroReportPdf.buildStatistics(snapshot, options);
    if (sourceTeam !== teamId || sourceToken !== token) return;
    var url = URL.createObjectURL(new Blob([result], { type: "application/pdf" }));
    var anchor = document.createElement("a"); anchor.href = url; anchor.download = '7metro-' + (snapshot.title === options.t("Jokalarien sailkapena") ? 'topa-' : 'estatistikak-') + planKey(new Date()) + '.pdf';
    document.body.appendChild(anchor); anchor.click(); anchor.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
    notify(t("PDFa deskargatu da. Orain parteka dezakezu."), "success");
  } catch (error) { notify(t("Ezin izan da PDFa prestatu. Sakatu berriro saiatzeko."), "error"); }
  finally { statsPdfBusy = false; button.disabled = $("stats-summary").hidden; button.removeAttribute("aria-busy"); button.textContent = t("PDFa deskargatu"); }
}

function renderStatsFilters(matchCount) {
  var mode = $("stats-mode").value;
  $("stats-player-search").hidden = mode === "team";
  document.querySelectorAll("[data-stats-mode]").forEach(function (button) { button.setAttribute("aria-pressed", String(button.dataset.statsMode === mode)); });
  var filters = [], advanced = 0;
  ["stats-period", "stats-match", "stats-start", "stats-end", "stats-venue", "stats-opponent", "stats-search"].forEach(function (id) {
    var field = $(id), value = field.value;
    if (!value || (id === "stats-period" || id === "stats-venue") && value === "all" || id === "stats-search" && mode === "team") return;
    if (["stats-start", "stats-end", "stats-venue", "stats-opponent"].includes(id)) advanced++;
    var label = field.tagName === "SELECT" ? field.options[field.selectedIndex].textContent : value;
    if (id === "stats-start") label = t("Hasiera data") + ': ' + value;
    if (id === "stats-end") label = t("Amaiera data") + ': ' + value;
    if (id === "stats-search") label = t("Jokalari bilaketa") + ': ' + value;
    filters.push('<button type="button" data-stats-remove="' + id + '" aria-label="' + esc(t("Kendu iragazkia: {name}", { name: label })) + '">' + esc(label) + '<span aria-hidden="true">&times;</span></button>');
  });
  $("stats-active-filters").innerHTML = filters.join("");
  var printFilters = Array.from($("stats-active-filters").querySelectorAll("button")).map(function (button) { return button.firstChild.textContent; }).join(' · ');
  $("stats-print-context").textContent = (team && team.izena || "7metro") + ' · ' + t("{count} partida hautatuta", { count: matchCount }) + (printFilters ? ' · ' + printFilters : '');
  $("stats-filter-count").hidden = !advanced;
  $("stats-filter-count").textContent = String(advanced);
  $("stats-clear").hidden = !filters.length;
  $("stats-result-count").textContent = t("{count} partida hautatuta", { count: matchCount });
  $("stats-empty-state").hidden = Boolean(matchCount);
  $("stats-summary").hidden = !matchCount;
  $("stats-download").disabled = statsPdfBusy || !matchCount;
  $("stats-shot-details").hidden = !matchCount;
}

function renderStats() {
  var reportButton = $("stats-match-report");
  reportButton.hidden = !$("stats-match").value;
  reportButton.dataset.matchReport = $("stats-match").value;
  var period = $("stats-period").value, today = new Date(); today.setHours(23, 59, 59, 999);
  var cutoff = null;
  if (period === "month" || period === "3months") { cutoff = new Date(); cutoff.setMonth(cutoff.getMonth() - (period === "month" ? 1 : 3)); }
  if (period === "season") cutoff = new Date(today.getMonth() >= 7 ? today.getFullYear() : today.getFullYear() - 1, 7, 1);
  var start = $("stats-start").value ? new Date($("stats-start").value + "T00:00:00") : null;
  var end = $("stats-end").value ? new Date($("stats-end").value + "T23:59:59") : null;
  var venue = $("stats-venue").value, opponent = $("stats-opponent").value;
  var selectedMatch = Number($("stats-match").value) || 0;
  var filteredMatches = matches.filter(function (m) {
    var d = new Date(m.data_ordua), place = String(m.lekua || "").toLocaleLowerCase();
    if (cutoff && d < cutoff || start && d < start || end && d > end) return false;
    if (venue === "home" && !/(etxe|home)/.test(place) || venue === "away" && !/(kanpo|away)/.test(place)) return false;
    if (opponent && String(m.aurkaria || t("Aurkaria")) !== opponent) return false;
    if (selectedMatch && Number(m.id_partida) !== selectedMatch) return false;
    return true;
  });
  var ids = new Set(filteredMatches.map(function (m) { return Number(m.id_partida); }));
  renderStatsFilters(filteredMatches.length);
  var playerRows = records("partida_jokalariak").filter(function (r) { return ids.has(Number(r.id_partida)); });
  var sanctions = records("partidu_zigorrak").filter(function (r) { return ids.has(Number(r.id_partida)); });
  var shots = records("partidu_jaurtiketak").filter(function (r) { return ids.has(Number(r.id_partida)); });
  var ownShots = shots.filter(function (s) { return !/aurkari|opponent/i.test(String(s.taldea || "")); });
  var awayShots = shots.filter(function (s) { return /aurkari|opponent/i.test(String(s.taldea || "")); });
  var opponentEvents = [];
  var opponentStatsShots = [];
  filteredMatches.forEach(function (match) {
    var events = matchEventRecords(match).filter(function (event) { return event.taldea === "aurkaria"; });
    opponentEvents = opponentEvents.concat(events);
    var eventShots = events.filter(function (event) { return scoreIsShot(event.type); }).map(function (event) {
      return Object.assign({}, event, { mota: event.type, id_partida: match.id_partida });
    });
    opponentStatsShots = opponentStatsShots.concat(eventShots.length ? eventShots : awayShots.filter(function (shot) { return Number(shot.id_partida) === Number(match.id_partida); }));
  });
  var mode = $("stats-mode").value;
  var mapShots = mode === "opponents" ? awayShots : ownShots;
  if (mode === "players" && $("stats-search").value.trim()) { var searched = players.filter(function (p) { return ((p.dortsala != null ? "#" + p.dortsala + " " : "") + playerName(p)).toLocaleLowerCase().includes($("stats-search").value.trim().toLocaleLowerCase()); }).map(function (p) { return Number(p.id_jokalaria); }); mapShots = ownShots.filter(function (s) { return searched.indexOf(Number(s.id_jokalaria)) !== -1; }); }
  statsPdfShots = mapShots.slice();
  var isGoal = function (s) { return /gol/.test(String(s.mota || "").toLocaleLowerCase()); };
  var isPenalty = function (s) { return /penalti/.test(String(s.mota || "").toLocaleLowerCase()); };
  var shotCount = function (arr) { return arr.length; }, goalCount = function (arr) { return arr.filter(isGoal).length; };
  var sum = function (arr, key) { return arr.reduce(function (n, x) { return n + Number(x[key] || 0); }, 0); };
  var totalGoals = sum(filteredMatches, "emaitza_geurea"), against = sum(filteredMatches, "emaitza_aurkaria");
  var wins = filteredMatches.filter(function (m) { return Number(m.emaitza_geurea || 0) > Number(m.emaitza_aurkaria || 0); }).length;
  var draws = filteredMatches.filter(function (m) { return Number(m.emaitza_geurea || 0) === Number(m.emaitza_aurkaria || 0); }).length;
  var penalties = (mode === "opponents" ? opponentStatsShots : mapShots).filter(isPenalty), penaltyGoals = goalCount(penalties);
  var metric = function (name, value, detail) { return '<div class="card"><strong>' + esc(value) + '</strong><div>' + esc(name) + '</div><small class="muted">' + esc(detail || "") + '</small></div>'; };
  $("stats-summary").innerHTML = mode === "opponents" ? [metric(t("Partidak"), filteredMatches.length, t("Aurkariak: ") + Object.keys(Object.fromEntries(filteredMatches.map(function (m) { return [m.aurkaria || t("Aurkaria"), true]; }))).length), metric(t("Aurkariaren golak"), against, (filteredMatches.length ? (against / filteredMatches.length).toFixed(1) : "0.0") + t(" partidako")), metric(t("Jaurtiketen eraginkortasuna"), opponentStatsShots.length ? Math.round(goalCount(opponentStatsShots) / opponentStatsShots.length * 100) + "%" : "—", goalCount(opponentStatsShots) + t(" gol / ") + opponentStatsShots.length + t(" jaurtiketa")), metric(t("Gure golak"), totalGoals, t("Aurkariaren aurkako emaitza")), metric(t("Penaltiak"), penalties.length, penaltyGoals + t(" gol · ") + (penalties.length ? Math.round(penaltyGoals / penalties.length * 100) : 0) + "%"), metric(t("Zigorrak"), opponentEvents.filter(function (event) { return scoreIsSanction(event.type); }).length, t("Partida hauetan jasota"))].join("") : [metric(t("Partidak"), filteredMatches.length, wins + " " + t("Irabazi") + " · " + draws + " " + t("Berdindu") + " · " + (filteredMatches.length - wins - draws) + " " + t("Galdu")), metric(t("Golak"), totalGoals, (filteredMatches.length ? (totalGoals / filteredMatches.length).toFixed(1) : "0.0") + t(" partidako")), metric(t("Jaurtiketen eraginkortasuna"), ownShots.length ? Math.round(goalCount(ownShots) / ownShots.length * 100) + "%" : "—", goalCount(ownShots) + t(" gol / ") + ownShots.length + t(" jaurtiketa")), metric(t("Aurkariaren golak"), against, (filteredMatches.length ? (against / filteredMatches.length).toFixed(1) : "0.0") + t(" partidako")), metric(t("Penaltiak"), penalties.length, penaltyGoals + t(" gol · ") + (penalties.length ? Math.round(penaltyGoals / penalties.length * 100) : 0) + "%"), metric(t("Zigorrak"), sanctions.length, sanctions.filter(function (s) { return s.mota === "2min"; }).length + t(" bi minutuko"))].join("");
  $("stats-heading").textContent = mode === "team" ? t("Taldearen laburpena") : mode === "players" ? t("Jokalari estatistikak") : t("Aurkari estatistikak");
  $("stats-team-panel").classList.toggle("hidden", mode !== "team" || !filteredMatches.length);
  $("stats-player-panel").classList.toggle("hidden", mode !== "players" || !filteredMatches.length);
  $("stats-opponent-panel").classList.toggle("hidden", mode !== "opponents" || !filteredMatches.length);
  var query = ($("stats-search").value || "").trim().toLocaleLowerCase();
  playerStats = players.map(function (p) {
    var rows = playerRows.filter(function (r) { return Number(r.id_jokalaria) === Number(p.id_jokalaria); });
    var ps = sanctions.filter(function (r) { return Number(r.id_jokalaria) === Number(p.id_jokalaria); });
    var pshots = ownShots.filter(function (s) { return Number(s.id_jokalaria) === Number(p.id_jokalaria); });
    var totalG = sum(rows, "golak"), totalS = sum(rows, "jaurtiketak"), pg = goalCount(pshots.filter(isPenalty)), pshot = pshots.filter(isPenalty).length;
    var label = (p.dortsala != null ? "#" + p.dortsala + " " : "") + playerName(p);
    var matchCount = new Set(rows.map(function (r) { return Number(r.id_partida); })).size;
    return { id: Number(p.id_jokalaria), label: label, goals: totalG, shots: totalS, normalGoals: Math.max(0, totalG - pg), normalShots: Math.max(0, totalS - pshot), penaltyGoals: pg, penaltyShots: pshot, appearances: matchCount, yellow: ps.filter(function (s) { return s.mota === "horia"; }).length, two: ps.filter(function (s) { return s.mota === "2min"; }).length, red: ps.filter(function (s) { return s.mota === "gorria"; }).length, blue: ps.filter(function (s) { return s.mota === "urdina"; }).length };
  }).filter(function (s) { return (s.appearances || s.goals || s.shots || s.yellow || s.two || s.red || s.blue) && s.label.toLocaleLowerCase().includes(query); });
  renderStatsTop();
  $("stats-list").innerHTML = playerStats.length ? playerStats.map(function (s) { var pct = s.shots ? Math.round(s.goals / s.shots * 100) : 0, normalPct = s.normalShots ? Math.round(s.normalGoals / s.normalShots * 100) : 0, penaltyPct = s.penaltyShots ? Math.round(s.penaltyGoals / s.penaltyShots * 100) : 0; return '<li class="item"><div class="item-main"><strong>' + esc(s.label) + '</strong><small>' + s.appearances + t(" partida · Guztira: ") + s.goals + '/' + s.shots + ' (%' + pct + t(") · Jaurtiketa arruntak: ") + s.normalGoals + '/' + s.normalShots + ' (%' + normalPct + t(") · Penaltiak: ") + s.penaltyGoals + '/' + s.penaltyShots + ' (%' + penaltyPct + ')</small></div><span class="muted">🟨 ' + s.yellow + ' · 2\' ' + s.two + ' · 🟥 ' + s.red + ' · 🔵 ' + s.blue + '</span></li>'; }).join("") : ("<li class=\"empty\">" + esc(t("Ez dago iragazki hauekin bat datorren jokalari daturik.")) + "</li>");
  $("stats-players-visual").innerHTML = playerStats.length ? playerStats.map(function (s) {
    var pct = s.shots ? Math.round(s.goals / s.shots * 100) : 0;
    var normalPct = s.normalShots ? Math.round(s.normalGoals / s.normalShots * 100) : 0;
    var penaltyPct = s.penaltyShots ? Math.round(s.penaltyGoals / s.penaltyShots * 100) : 0;
    return '<article class="player-visual-card"><div class="pv-head"><div class="pv-name"><strong>' + esc(s.label) + '</strong><small>' + s.appearances + (esc(t(" partida")) + "</small></div><div><div class=\"efficiency-ring\" style=\"--efficiency:") + pct + ("%\" role=\"img\" aria-label=\"" + esc(t("Eraginkortasuna %"))) + pct + '"><span>' + pct + ("%</span></div><div class=\"efficiency-label\">" + esc(t("eraginkortasuna")) + "</div></div></div><div class=\"pv-metrics\"><div class=\"pv-metric\"><strong>") + s.goals + ("</strong><small>" + esc(t("Golak")) + "</small></div><div class=\"pv-metric\"><strong>") + s.shots + ("</strong><small>" + esc(t("Jaurtiketak")) + "</small></div><div class=\"pv-metric\"><strong>") + s.appearances + ("</strong><small>" + esc(t("Partidak")) + "</small></div></div><div class=\"pv-section-title\">" + esc(t("Jaurtiketen banaketa")) + "</div><div class=\"pv-breakdown\"><strong>" + esc(t("Arruntak")) + "</strong><span>") + s.normalGoals + ' / ' + s.normalShots + ' · %' + normalPct + '</span><div class="pv-bar"><i style="width:' + normalPct + ("%\"></i></div></div><div class=\"pv-breakdown\"><strong>" + esc(t("Penaltiak")) + "</strong><span>") + s.penaltyGoals + ' / ' + s.penaltyShots + ' · %' + penaltyPct + '</span><div class="pv-bar"><i style="width:' + penaltyPct + '%"></i></div></div><div class="pv-sanctions"><span>🟨 ' + s.yellow + '</span><span>2\' ' + s.two + '</span><span>🟥 ' + s.red + '</span><span>🔵 ' + s.blue + '</span></div></article>';
  }).join("") : ("<div class=\"empty\">" + esc(t("Ez dago iragazki hauekin bat datorren jokalari estatistikarik.")) + "</div>");
  $("stats-players-visual").querySelectorAll(".player-visual-card").forEach(function (card, index) {
    var button = document.createElement("button"); button.type = "button"; button.className = "btn secondary profile-open-button";
    button.dataset.playerProfile = String(playerStats[index].id); button.textContent = t("Fitxa"); card.appendChild(button);
  });
  var rivalMap = {};
  filteredMatches.forEach(function (m) { var name = m.aurkaria || t("Aurkaria"), x = rivalMap[name] || (rivalMap[name] = { matches: 0, gf: 0, ga: 0 }); x.matches++; x.gf += Number(m.emaitza_geurea || 0); x.ga += Number(m.emaitza_aurkaria || 0); });
  $("stats-opponent-list").innerHTML = Object.keys(rivalMap).sort().map(function (name) { var x = rivalMap[name], rivalIds = new Set(filteredMatches.filter(function (m) { return String(m.aurkaria || t("Aurkaria")) === name; }).map(function (m) { return Number(m.id_partida); })), rs = opponentStatsShots.filter(function (s) { return rivalIds.has(Number(s.id_partida)); }); return '<li class="item"><div class="item-main"><strong>' + esc(name) + '</strong><small>' + x.matches + t(" partida · Emaitzak ") + x.gf + '-' + x.ga + t(" · Aurkariaren jaurtiketak: ") + (rs.length ? rs.length + ' (' + goalCount(rs) + t(" gol, %") + Math.round(goalCount(rs) / rs.length * 100) + ')' : t("daturik gabe")) + '</small></div></li>'; }).join("") || ("<li class=\"empty\">" + esc(t("Ez dago aurkari daturik.")) + "</li>");
  var buckets = [0, 0, 0, 0, 0, 0, 0], bucketGoals = [0, 0, 0, 0, 0, 0, 0], labels = ["0–9", "10–19", "20–29", "30–39", "40–49", "50–59", "60+"];
  mapShots.forEach(function (s) { var minute = Number(s.minutua || 0), i = Math.min(6, Math.floor(minute / 10)); buckets[i]++; if (isGoal(s)) bucketGoals[i]++; });
  $("stats-period-chart").innerHTML = labels.map(function (label, i) { return '<div class="card"><strong>' + label + (esc(t(" min")) + "</strong><small> · ") + bucketGoals[i] + t(" gol / ") + buckets[i] + t(" jaurtiketa") + (buckets[i] ? " · %" + Math.round(bucketGoals[i] / buckets[i] * 100) : "") + '</small><div style="height:8px;background:var(--line);border-radius:8px;margin-top:8px"><div style="width:' + (buckets[i] ? Math.max(3, bucketGoals[i] / buckets[i] * 100) : 0) + '%;height:100%;background:var(--blue);border-radius:8px"></div></div></div>'; }).join("");
  renderOpponentIndividuals(filteredMatches, query);
  var zoneList = function (list, fieldX, fieldY, data, mapId, type) { var counts = {}, points = []; data.forEach(function (s) { if (s[fieldX] == null || s[fieldY] == null || s[fieldX] === "" || s[fieldY] === "") return; var x = Number(s[fieldX]), y = Number(s[fieldY]); if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return; var col = x < .35 ? t("Ezkerreko") : x < .65 ? t("Erdiko") : t("Eskuinako"), row = type === "origin" ? "" : (y < .333 ? t("Goikoa") : y < .667 ? t("Erdikoa") : t("Behekoa")), key = type === "origin" ? (y < .377 ? (x < .35 ? t("Ezkerreko extremoa") : x < .65 ? t("Pibotea") : t("Eskubiko extremoa")) : (x < .35 ? t("Ezkerreko laterala") : x < .65 ? t("Zentrala") : t("Eskubiko laterala"))) : row + " · " + col, z = counts[key] || (counts[key] = { n: 0, g: 0 }); z.n++; if (isGoal(s)) z.g++; points.push({ x: x, y: y, goal: isGoal(s) }); }); var keys = Object.keys(counts).sort(); $(list).innerHTML = keys.length ? keys.map(function (k) { var z = counts[k]; return '<li class="item"><strong>' + esc(k) + '</strong><span>' + z.g + '/' + z.n + t(" gol (") + Math.round(z.g / z.n * 100) + '%)</span></li>'; }).join("") : ("<li class=\"empty\">" + esc(t("Ez dago koordenatudun jaurtiketarik.")) + "</li>"); var svg = type === "origin" ? ("<svg viewBox=\"0 0 800 520\" role=\"img\" aria-label=\"" + esc(t("Jaurtiketen jatorria zelaiaren irudian")) + "\"><image href=\"./irudiak/Zelai-erdia.png\" x=\"0\" y=\"0\" width=\"800\" height=\"520\" preserveAspectRatio=\"none\" transform=\"rotate(180 400 260)\"/>") : ("<svg viewBox=\"0 0 360 210\" role=\"img\" aria-label=\"" + esc(t("Atearen helburu mapa")) + "\"><rect width=\"360\" height=\"210\" fill=\"#26324a\"/><path d=\"M10 10H350V200H10Z M123 10V200 M237 10V200 M10 73H350 M10 137H350\" fill=\"none\" stroke=\"#fff\" stroke-opacity=\".8\" stroke-width=\"2\"/>");
    var circles = points.map(function (p) { var px = type === "origin" ? Math.max(10, Math.min(790, p.x * 800)) : 18 + Math.max(0, Math.min(1, p.x)) * 324, py = type === "origin" ? Math.max(10, Math.min(510, p.y * 520)) : 18 + Math.max(0, Math.min(1, p.y)) * 174; return '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="' + (type === "origin" ? "12" : "5") + '" fill="' + (p.goal ? "#20d67a" : "#ff5263") + '" fill-opacity=".88" stroke="#fff" stroke-width="2"/>'; }).join("");
    $(mapId).parentElement.hidden = !points.length; $(mapId).hidden = !points.length; $(mapId).innerHTML = points.length ? svg + circles + '</svg>' : '';  };
  zoneList("stats-origin-zones", "jatorri_x", "jatorri_y", mapShots, "stats-court-map", "origin"); zoneList("stats-goal-zones", "helburu_x", "helburu_y", mapShots, "stats-goal-map", "goal");
  $("stats-penalties").innerHTML = penalties.length ? '<li class="item"><strong>' + penalties.length + (esc(t(" penalti")) + "</strong><span>") + penaltyGoals + t(" gol · ") + (penalties.length - penaltyGoals) + t(" huts · %") + Math.round(penaltyGoals / penalties.length * 100) + (esc(t(" eraginkortasuna")) + "</span></li>") : ("<li class=\"empty\">" + esc(t("Ez dago penalti jaurtiketen erregistrorik.")) + "</li>");
}

function planPad(value) { return String(value).padStart(2, "0"); }

function planKey(date) {
  return date.getFullYear() + "-" + planPad(date.getMonth() + 1) + "-" + planPad(date.getDate());
}

function planInput(value) {
  var text = String(value == null ? "" : value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

function planDayNumber(value) {
  var text = String(value == null ? "" : value).slice(0, 10);
  var match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function planShort(date) {
  return planPad(date.getDate()) + "/" + planPad(date.getMonth() + 1);
}

function planMacroList() {
  return records("makrozikloak").slice().sort(function (a, b) {
    return Number(a.id_makro) - Number(b.id_makro);
  });
}

function planMacroSpans() {
  var macroList = planMacroList();
  var microList = records("mikrozikloak");
  return macroList.map(function (macro) {
    var start = planDayNumber(macro.hasiera_data), end = planDayNumber(macro.amaiera_data);
    if (!start || !end) {
      var own = microList.filter(function (micro) {
        return Number(micro.id_makro) === Number(macro.id_makro);
      });
      var starts = own.map(function (micro) { return planDayNumber(micro.hasiera_data); }).filter(Boolean);
      var ends = own.map(function (micro) { return planDayNumber(micro.amaiera_data); }).filter(Boolean);
      if (!start && starts.length) start = new Date(Math.min.apply(null, starts));
      if (!end && ends.length) end = new Date(Math.max.apply(null, ends));
    }
    return {
      id: Number(macro.id_makro), izena: macro.izena,
      color: MACRO_PALETTE[(Number(macro.id_makro) - 1) % MACRO_PALETTE.length], start: start, end: end
    };
  }).filter(function (span) { return span.start && span.end; });
}

function planMicroList() {
  var macroById = {};
  records("makrozikloak").forEach(function (macro) { macroById[Number(macro.id_makro)] = macro; });
  var counters = {};
  return records("mikrozikloak").slice().sort(function (a, b) {
    return String(a.hasiera_data).localeCompare(String(b.hasiera_data)) ||
      Number(a.id_mikroziklo) - Number(b.id_mikroziklo);
  }).map(function (micro) {
    var macroId = Number(micro.id_makro) || 0;
    var index = counters[macroId] || 0;
    counters[macroId] = index + 1;
    var mota = micro.mota || "Karga";
    return {
      id: Number(micro.id_mikroziklo), macroId: macroId,
      makroIzena: macroById[macroId] ? macroById[macroId].izena : t("Makroziklorik gabe"),
      aste: micro.aste_zenbakia, mota: mota,
      start: planDayNumber(micro.hasiera_data), end: planDayNumber(micro.amaiera_data),
      color: MICRO_TYPE_COLORS[mota] || MICRO_TYPE_COLORS.Egokitzapena
    };
  }).filter(function (micro) { return micro.start && micro.end; });
}

function planWeeks(base) {
  var first = new Date(base.getFullYear(), base.getMonth(), 1);
  var cursor = new Date(first);
  cursor.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  var last = new Date(base.getFullYear(), base.getMonth() + 1, 0);
  last.setDate(last.getDate() + (6 - ((last.getDay() + 6) % 7)));
  var weeks = [];
  while (cursor <= last) {
    var week = [];
    for (var i = 0; i < 7; i++) { week.push(new Date(cursor)); cursor.setDate(cursor.getDate() + 1); }
    weeks.push(week);
  }
  return weeks;
}

function openPlanningActivity(kind, id) {
  if (kind !== "session" && kind !== "match") return;
  planActivityContext = { kind: kind, id: Number(id), team: teamId };
  if (!renderPlanningActivity()) {
    notify(t(kind === "session" ? "Ezin izan da entrenamendua aurkitu. Birkargatu zerrenda." : "Ezin izan da partida aurkitu. Birkargatu zerrenda."), "error");
    return;
  }
  var dialog = $("plan-activity-dialog");
  if (!dialog.open) dialog.showModal();
}

function renderPlanningActivity() {
  var context = planActivityContext;
  if (!context) return false;
  var isSession = context.kind === "session";
  var item = context.team === teamId && records(isSession ? "saioak" : "partidak").find(function (row) {
    return Number(row[isSession ? "id_saio" : "id_partida"]) === context.id;
  });
  if (!item) {
    if ($("plan-activity-dialog").open) $("plan-activity-dialog").close();
    return false;
  }
  var dialog = $("plan-activity-dialog"), date = planDayNumber(item.data_ordua);
  dialog.dataset.kind = context.kind;
  $("plan-activity-kind").textContent = t(isSession ? "Entrenamendua" : "Partida");
  $("plan-activity-title").textContent = (isSession ? item.helburu_taktikoa : item.aurkaria) || t(isSession ? "Entrenamendua" : "Aurkaria");
  $("plan-activity-date").textContent = date && Number.isFinite(date.getTime())
    ? I18n.language() === "eu" ? t(PLAN_MONTHS[date.getMonth()]).slice(0, -1) + "ak " + date.getDate() + " \u00b7 " + date.getFullYear()
      : date.toLocaleDateString(I18n.locale(), { weekday: "long", year: "numeric", month: "long", day: "numeric" })
    : t("Data zehaztu gabe");
  var clock = String(item.data_ordua || "").match(/[T ]([0-2]\d:[0-5]\d)/);
  var rows = [[t("Ordua"), clock ? clock[1] : t("Ordua zehaztu gabe")],
    [t("Tokia"), item.lekua ? (isSession ? item.lekua : t(item.lekua)) : t("Tokia zehaztu gabe")]];
  var metrics = "";
  if (isSession) {
    var details = records("saio_xehetasuna").filter(function (row) { return Number(row.id_saio) === context.id && row.id_ariketa != null; });
    var minutes = TrainingTime.duration(records("saio_xehetasuna").filter(function (row) { return Number(row.id_saio) === context.id; }).sort(function (a,b) { return Number(a.ordena || 0) - Number(b.ordena || 0); }));
    metrics = '<div class="plan-activity-metrics"><div><strong>' + details.length + '</strong><span>' + esc(t("Ariketak")) + '</span></div><div><strong>' + minutes + ' <small>min</small></strong><span>' + esc(t("Iraupena")) + '</span></div></div>';
    var micro = records("mikrozikloak").find(function (row) { return Number(row.id_mikroziklo) === Number(item.id_mikroziklo); });
    if (micro) rows.push([t("Mikrozikloa"), t(micro.mota || "Mikrozikloa")]);
  } else {
    var recorded = Number(item.emaitza_geurea) || Number(item.emaitza_aurkaria) || matchEventRecords(item).length;
    if (recorded) metrics = '<div class="plan-activity-result"><span>' + esc(t("Emaitza")) + '</span><strong>' + Number(item.emaitza_geurea || 0) + ' \u2013 ' + Number(item.emaitza_aurkaria || 0) + '</strong><p>' + esc(team && team.izena || t("Gure taldea")) + ' \u00b7 ' + esc(item.aurkaria || t("Aurkaria")) + '</p></div>';
  }
  $("plan-activity-info").innerHTML = rows.map(function (row) {
    return '<div><dt>' + esc(row[0]) + '</dt><dd>' + esc(row[1]) + '</dd></div>';
  }).join("");
  $("plan-activity-summary").innerHTML = metrics;
  $("plan-activity-go").textContent = t(isSession ? "Entrenamendura joan" : "Partidara joan");
  return true;
}

$("plan-activity-close").addEventListener("click", function () { $("plan-activity-dialog").close(); });
$("plan-activity-dialog").addEventListener("click", function (event) { if (event.target === this) this.close(); });
$("plan-activity-dialog").addEventListener("close", function () { planActivityContext = null; });
$("plan-activity-go").addEventListener("click", async function () {
  if (!renderPlanningActivity()) return;
  var context = planActivityContext;
  $("plan-activity-dialog").close();
  if (context.kind === "session") {
    if (renderSavedSession(context.id)) selectSection("v-session-detail");
  } else await openMatchStats(context.id);
});

function planEventHtml(kind, item, title, action, id, result) {
  var label = t(kind === "match" ? "Partida" : kind === "session" ? "Entrenamendua" : "Txapelketa");
  var clock = String(item.data_ordua || "").match(/[T ]([0-2]\d:[0-5]\d)/);
  var time = clock ? clock[1] : "";
  var description = [label, time, title, result].filter(Boolean).join(" \u00b7 ");
  var paths = kind === "session"
    ? '<path d="M5 6h14M5 18h14M7 3v6m10-6v6M7 15v6m10-6v6M4 9v6m16-6v6"/>'
    : kind === "match"
    ? '<path d="M5 3h14v5a7 7 0 0 1-14 0V3Zm0 2H2v3a4 4 0 0 0 4 4m13-7h3v3a4 4 0 0 1-4 4M12 15v6m-4 0h8"/>'
    : '<path d="M8 3v4m8-4v4M4 10h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1Zm3 9h3m2 0h3m-8 3h3"/>';
  return '<button type="button" class="plan-event ' + kind + '" ' + (kind === "cup" ? action : 'data-plan-event="' + kind + '" data-plan-event-id') + '="' + Number(id) +
    '"' + (kind === "cup" ? "" : ' aria-haspopup="dialog"') + ' title="' + esc(description) + '" aria-label="' + esc(description) + '">' +
    '<span class="plan-event-top"><span class="plan-event-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + paths + '</svg></span>' +
    (time ? '<time class="plan-event-time">' + esc(time) + '</time>' : '') + '</span>' +
    '<span class="plan-event-title">' + esc(title) + '</span>' +
    (result ? '<span class="plan-event-score">' + esc(String(result).replace(/\s/g, "")) + '</span>' : '') + '</button>';
}

function planDayHtml(day, base, todayKey, spans, microList) {
  var key = planKey(day);
  var classes = "plan-day" + (day.getMonth() === base.getMonth() ? "" : " out") +
    (key === todayKey ? " today" : "");
  var html = '<div class="' + classes + '" data-plan-day="' + key + '">' +
    '<button type="button" class="plan-day-num" data-plan-select-day="' + key + '" aria-label="' + esc(day.toLocaleDateString(I18n.locale(), {year: "numeric", month: "long", day: "numeric"})) + '" aria-pressed="false">' + (key === todayKey ? t("Gaur · ") : "") + day.getDate() + "</button>";
  var dayMacros = spans.filter(function (span) {
    return planKey(span.start) <= key && key <= planKey(span.end);
  });
  dayMacros.slice(0, 2).forEach(function (span) {
    var label = (key === planKey(span.start) || day.getDay() === 1 || day.getDate() === 1) ? span.izena : "";
    html += '<button type="button" class="plan-macro' + (label ? "" : " empty") + '" style="background:' + span.color +
      '" data-plan-macro="' + span.id + '" title="' + esc(span.izena) + ("\" aria-label=\"" + esc(t("Editatu makrozikloa: "))) + esc(span.izena) + '">' + esc(label) + "</button>";
  });
  if (dayMacros.length > 2) html += '<span class="plan-more">+' + (dayMacros.length - 2) + (esc(t(" makro")) + "</span>");
  var dayMicros = microList.filter(function (micro) {
    return planKey(micro.start) <= key && key <= planKey(micro.end);
  });
  dayMicros.slice(0, 3).forEach(function (micro) {
    var text = micro.makroIzena + t(" | A") + (micro.aste == null ? "" : micro.aste) + " " + t(micro.mota);
    html += '<button type="button" class="plan-micro" style="background:' + micro.color +
      '" data-plan-micro="' + micro.id + '" title="' + esc(text) + '">' + esc(text) + "</button>";
  });
  if (dayMicros.length > 3) html += '<span class="plan-more">+' + (dayMicros.length - 3) + (esc(t(" gehiago")) + "</span>");
  var dayMatches = records("partidak").filter(function (match) {
    return String(match.data_ordua || "").slice(0, 10) === key;
  });
  dayMatches.slice(0, 2).forEach(function (match) {
    var played = key <= todayKey && (Number(match.emaitza_geurea || 0) || Number(match.emaitza_aurkaria || 0));
    var result = played ? Number(match.emaitza_geurea || 0) + " \u2013 " + Number(match.emaitza_aurkaria || 0) : "";
    html += planEventHtml("match", match, match.aurkaria || t("Aurkaria"), "data-match-stats", match.id_partida, result);
  });
  records("saioak").filter(function (session) {
    return String(session.data_ordua || "").slice(0, 10) === key;
  }).slice(0, 2).forEach(function (session) {
    var text = session.helburu_taktikoa || t("Entrenamendua");
    html += planEventHtml("session", session, text, "data-view-session", session.id_saio, "");
  });
  records("txapelketak").filter(function (cup) {
    return String(cup.data_ordua || "").slice(0, 10) === key;
  }).slice(0, 2).forEach(function (cup) {
    var text = (cup.izena || t("Txapelketa")) + (cup.kategoria ? " [" + cup.kategoria + "]" : "");
    html += planEventHtml("cup", cup, text, "data-view-cup", cup.id_txapelketa, "");
  });
  return html + "</div>";
}

function renderPlanning() {
  var grid = $("plan-grid");
  if (!grid) return;
  $("plan-card").classList.toggle("plan-view-month", planView === "month");
  document.querySelectorAll("[data-plan-view]").forEach(function (button) {
    button.setAttribute("aria-pressed", String(button.dataset.planView === planView));
  });
  var base = planMonth;
  var creationDate = $("plan-create-date"), monthKey = planKey(base).slice(0, 7);
  if (!creationDate.value || creationDate.value.slice(0, 7) !== monthKey) {
    var today = new Date();
    creationDate.value = planKey(today).slice(0, 7) === monthKey ? planKey(today) : monthKey + "-01";
  }
  $("plan-month").textContent = t(PLAN_MONTHS[base.getMonth()]) + " " + base.getFullYear();
  var spans = planMacroSpans();
  var microList = planMicroList();
  var monthStart = new Date(base.getFullYear(), base.getMonth(), 1);
  var monthEnd = new Date(base.getFullYear(), base.getMonth() + 1, 0);
  var legendItems = spans.filter(function (span) {
    return span.start <= monthEnd && span.end >= monthStart;
  }).sort(function (a, b) { return a.start - b.start; });
  var macroLegend = legendItems.length ? legendItems.map(function (span) {
    return '<span><i style="background:' + span.color + '"></i>' + esc(span.izena) +
      " (" + planShort(span.start) + " - " + planShort(span.end) + ")</span>";
  }).join("") : ("<span class=\"muted\">" + esc(t("Ez dago makroziklorik hilabete honetan.")) + "</span>");
  var microLegend = MICRO_TYPES.map(function (type) {
    return '<span class="plan-legend-type"><i style="background:' + MICRO_TYPE_COLORS[type] + ("\"></i>" + esc(t("Mikro · "))) + esc(t(type)) + '</span>';
  }).join("");
  $("plan-legend").innerHTML = macroLegend;
  $("plan-micro-legend").innerHTML = microLegend;
  var todayKey = planKey(new Date());
  grid.innerHTML = planWeeks(base).map(function (week) {
    return week.map(function (day) {
      return planDayHtml(day, base, todayKey, spans, microList);
    }).join("");
  }).join("");
  syncPlanningSelectedDay();
  var agenda = [];
  function addAgenda(dateValue, kind, title, detail, actionAttr, actionId) {
    var date = planDayNumber(dateValue);
    if (!date || date.getFullYear() !== base.getFullYear() || date.getMonth() !== base.getMonth()) return;
    agenda.push({ date: date, kind: kind, title: title, detail: detail || "", actionAttr: actionAttr || "", actionId: actionId || 0 });
  }
  records("saioak").forEach(function (item) { addAgenda(item.data_ordua, t("Entrenamendua"), item.helburu_taktikoa || t("Entrenamendua"), formatDay(item), "data-view-session", item.id_saio); });
  records("partidak").forEach(function (item) { addAgenda(item.data_ordua, t("Partida"), item.aurkaria || t("Aurkaria"), formatDate(item), "data-match-stats", item.id_partida); });
  records("txapelketak").forEach(function (item) { addAgenda(item.data_ordua, t("Txapelketa"), item.izena || t("Txapelketa"), [item.kategoria, item.lekua].filter(Boolean).join(" · "), "data-view-cup", item.id_txapelketa); });
  records("mikrozikloak").forEach(function (item) { addAgenda(item.hasiera_data, t("Mikrozikloaren hasiera"), t(item.mota) || t("Mikrozikloa"), t("Amaiera: ") + (item.amaiera_data || "—"), "data-plan-micro", item.id_mikroziklo); });
  records("makrozikloak").forEach(function (item) { addAgenda(item.hasiera_data, t("Makrozikloaren hasiera"), item.izena || t("Makrozikloa"), t("Amaiera: ") + (item.amaiera_data || "—"), "data-plan-macro", item.id_makro); });
  agenda.sort(function (a, b) { return a.date - b.date || a.kind.localeCompare(b.kind); });
  $("plan-agenda").innerHTML = agenda.length ? agenda.map(function (item) {
    var dateLabel = item.date.toLocaleDateString(I18n.locale(), { weekday: "short" });
    var itemAction = item.actionAttr ? ' data-agenda-action="' + item.actionAttr + '" data-agenda-id="' + Number(item.actionId) + '" role="button" tabindex="0"' : "";
    return '<li class="item"' + itemAction + '><span class="agenda-date">' + dateLabel + '<br>' + item.date.getDate() + '</span><div class="agenda-detail"><span class="agenda-kind">' + esc(item.kind) + '</span><strong>' + esc(item.title) + '</strong><small class="muted">' + esc(item.detail) + '</small></div>' + (item.actionAttr ? '<span class="agenda-open" aria-hidden="true">›</span>' : '') + '</li>';
  }).join("") : ("<li class=\"empty\">" + esc(t("Hilabete honetan ez dago jarduerarik.")) + "</li>");
  if ($("plan-activity-dialog").open) renderPlanningActivity();
}

function planTypeOptions(current) {
  var names = records("mikro_motak").map(function (row) { return row.izena; }).filter(Boolean);
  if (!names.length) names = MICRO_TYPES.slice();
  if (current && names.indexOf(current) === -1) names = names.concat([current]);
  return names.map(function (name) {
    return '<option value="' + esc(name) + '"' + (name === current ? " selected" : "") + ">" + esc(t(name)) + "</option>";
  }).join("");
}

function planDefaultStart() { return $("plan-create-date").value || planKey(planMonth); }
function planDefaultEnd() {
  var end = planDayNumber(planDefaultStart());
  end.setDate(end.getDate() + 6);
  return planKey(end);
}

function openPlanForm(kind, id) {
  id = id == null ? null : Number(id);
  planFormContext = { kind: kind, id: id };
  var isMacro = kind === "macro";
  var record = null;
  if (id) {
    record = isMacro
      ? records("makrozikloak").find(function (item) { return Number(item.id_makro) === id; })
      : records("mikrozikloak").find(function (item) { return Number(item.id_mikroziklo) === id; });
  }
  $("plan-modal-title").textContent = t((record ? "Editatu " : "Sortu ") + (isMacro ? "makrozikloa" : "mikrozikloa"));
  var fields = "";
  if (isMacro) {
    fields += ("<label>" + esc(t("Izena")) + "<input name=\"izena\" required maxlength=\"120\" value=\"") +
      esc(record ? record.izena : "") + '"></label>';
    fields += ("<div class=\"grid2\"><label>" + esc(t("Hasiera")) + "<input name=\"hasiera_data\" type=\"date\" value=\"") +
      esc(record ? planInput(record.hasiera_data) : planDefaultStart()) +
      ("\"></label><label>" + esc(t("Amaiera")) + "<input name=\"amaiera_data\" type=\"date\" value=\"") +
      esc(record ? planInput(record.amaiera_data) : planDefaultEnd()) + '"></label></div>';
  } else {
    var options = ("<option value=\"\">" + esc(t("Makroziklorik gabe")) + "</option>") + planMacroList().map(function (macro) {
      return '<option value="' + Number(macro.id_makro) + '"' +
        (record && Number(record.id_makro) === Number(macro.id_makro) ? " selected" : "") +
        ">" + esc(macro.izena) + "</option>";
    }).join("");
    fields += ("<label>" + esc(t("Makrozikloa")) + "<select name=\"id_makro\">") + options + "</select></label>";
    fields += ("<div class=\"grid2\"><label>" + esc(t("Hasiera")) + "<input name=\"hasiera_data\" type=\"date\" required value=\"") +
      esc(record ? planInput(record.hasiera_data) : planDefaultStart()) +
      ("\"></label><label>" + esc(t("Amaiera")) + "<input name=\"amaiera_data\" type=\"date\" required value=\"") +
      esc(record ? planInput(record.amaiera_data) : planDefaultEnd()) + '"></label></div>';
    fields += ("<div class=\"grid2\"><label>" + esc(t("Mota")) + "<select name=\"mota\">") +
      planTypeOptions(record ? record.mota : "Karga") +
      ("</select></label><label>" + esc(t("Aste-zenbakia")) + "<input name=\"aste_zenbakia\" type=\"number\" min=\"1\" max=\"53\" value=\"") +
      esc(record && record.aste_zenbakia != null ? record.aste_zenbakia : "") + '"></label></div>';
    fields += ("<label>" + esc(t("Helburu nagusia")) + "<input name=\"helburu_nagusia\" maxlength=\"250\" value=\"") +
      esc(record ? record.helburu_nagusia : "") + '"></label>';
  }
  fields += ("<div class=\"modal-actions\"><button class=\"btn\" type=\"submit\">" + esc(t("Gorde")) + "</button>") +
    ("<button class=\"btn secondary\" type=\"button\" data-plan-cancel>" + esc(t("Ezeztatu")) + "</button>") +
    (record ? ("<button class=\"btn danger\" type=\"button\" data-plan-delete>" + esc(t("Ezabatu")) + "</button>") : "") + "</div>";
  $("plan-form").innerHTML = fields;
  $("plan-modal").classList.remove("hidden");
  var first = $("plan-form").querySelector("input,select");
  if (first) first.focus();
}

function closePlanForm() {
  planFormContext = null;
  $("plan-modal").classList.add("hidden");
  $("plan-form").innerHTML = "";
}

async function submitPlanForm() {
  if (!planFormContext) return;
  var isMacro = planFormContext.kind === "macro";
  var action = "pwa_" + (planFormContext.id ? "update_" : "create_") + (isMacro ? "macro" : "micro");
  var data = Object.fromEntries(new FormData($("plan-form")).entries());
  if (planFormContext.id) data.id = Number(planFormContext.id);
  if (!isMacro) {
    data.id_makro = numberOrNull(data.id_makro);
    data.aste_zenbakia = numberOrNull(data.aste_zenbakia);
  }
  await request(Object.assign({ action: action, team_id: teamId }, data));
}

async function deletePlanRecord() {
  if (!planFormContext || !planFormContext.id) return;
  var isMacro = planFormContext.kind === "macro";
  await request({
    action: isMacro ? "pwa_delete_macro" : "pwa_delete_micro",
    team_id: teamId, id: Number(planFormContext.id)
  });
}

function stepPlanMonth(offset) {
  planMonth = new Date(planMonth.getFullYear(), planMonth.getMonth() + offset, 1);
  renderPlanning();
}

function renderCycles() {
  macros = records("makrozikloak");
  micros = records("mikrozikloak");
  $("macros-list").innerHTML = macros.length ? macros.map(function (macro) {
    return '<li class="item"><div class="item-main"><strong>' + esc(macro.izena) +
      '</strong><small>' + esc(macro.hasiera_data || "") +
      (macro.amaiera_data ? " – " + esc(macro.amaiera_data) : "") + "</small></div></li>";
  }).join("") : ("<li class=\"empty\">" + esc(t("Ez dago makroziklorik.")) + "</li>");
  $("session-micro").innerHTML = ("<option value=\"\">" + esc(t("Mikroziklorik gabe")) + "</option>") + micros.map(function (micro) {
    return '<option value="' + Number(micro.id_mikroziklo) + '">' + esc(t(micro.mota) || t("Mikrozikloa")) +
      " · " + esc(micro.hasiera_data || "") + "</option>";
  }).join("");
  $("micros-list").innerHTML = micros.length ? micros.map(function (micro) {
    return '<li class="item"><div class="item-main"><strong>' + esc(t(micro.mota) || t("Mikrozikloa")) +
      (micro.aste_zenbakia ? " · " + esc(micro.aste_zenbakia) + t(". astea") : "") +
      '</strong><small>' + esc(micro.hasiera_data || "") + " – " + esc(micro.amaiera_data || "") +
      (micro.helburu_nagusia ? " · " + esc(micro.helburu_nagusia) : "") +
      "</small></div></li>";
  }).join("") : ("<li class=\"empty\">" + esc(t("Ez dago mikroziklorik.")) + "</li>");
  renderPlanning();
}

function renderAttendance(sessionId) {
  var rows = records("saio_bertaratzea").filter(function (row) {
    return Number(row.id_saio) === Number(sessionId);
  });
  players.forEach(function (player) {
    var id = String(player.id_jokalaria);
    var check = document.querySelector('[data-att-player="' + id + '"]');
    var late = document.querySelector('[data-late="' + id + '"]');
    var type = document.querySelector('[data-late-type="' + id + '"]');
    var saved = rows.find(function (row) { return Number(row.id_jokalaria) === Number(id); });
    check.checked = saved ? Number(saved.bertaratu) === 1 : true;
    late.value = saved ? Number(saved.atzerapena_min || 0) : 0;
    type.value = saved ? saved.atzerapena_mota || "" : "";
  });
}

function openAttendanceDialog(sessionId) {
  var id = Number(sessionId);
  if (!id) return notify(t("Aukeratu entrenamendua lehenik"), "error");
  $("attendance-session").value = String(id);
  renderAttendance(id);
  var dialog = $("attendance-dialog");
  if (!dialog.open) dialog.showModal();
  if (window.PlayerPortal) window.PlayerPortal.loadAttendance(id);
}

async function refreshAll() {
  var result = await request({ action: "team_snapshot", team_id: teamId });
  tables = result.tables || {};
  sessionReferenceExercises = records("saio_reference_ariketak").slice();
  players = records("jokalariak").slice().sort(function (a, b) {
    return Number(a.dortsala || 999) - Number(b.dortsala || 999) ||
      playerName(a).localeCompare(playerName(b));
  });
  exercises = records("ariketak").slice().sort(function (a, b) {
    return String(a.izena).localeCompare(String(b.izena));
  });
  sessions = records("saioak").slice().sort(function (a, b) {
    return String(b.data_ordua).localeCompare(String(a.data_ordua));
  });
  matches = records("partidak").slice().sort(function (a, b) {
    return String(b.data_ordua).localeCompare(String(a.data_ordua));
  });
  renderPlayers(); renderExercises(); renderSessions(); renderMatches(); renderStats(); renderCycles(); renderDashboard();
  if (result.offline_cached) return;
  if (window.InsightsUI) window.InsightsUI.refresh();
  if (window.WeeklyTraining) window.WeeklyTraining.refresh();
  if (window.PlayerStatistics) window.PlayerStatistics.refreshCoach();
}

function selectSection(id) {
  if (id !== "v-scoreboard") scoreCloseRoster();
  closeSessionExercisePreview();
  var entering = !$(id).classList.contains("on");
  if (id !== "v-board") closeBoardFullscreen();
  if (id !== "v-friends" && typeof friendSearchSequence === "number") clearFriendSearch();
  if (id !== "v-planning") {
    closePlanningOptions();
    if ($("plan-activity-dialog").open) $("plan-activity-dialog").close();
  }
  if (id !== "v-scoreboard" && scoreMatchMode) scoreExitMatchMode();
  if (id !== "v-board") stopBoardAnimation();
  setMobileMenu(false);
  if (id !== "v-session-view") stopSessionAnimation();
  if (id !== "v-session-detail" && previewAnimation &&
    previewAnimation.canvas.closest("#saved-session-exercises")) stopExerciseAnimation();
  var primarySection = id === "v-home" ? "v-home" :
    (["v-sessions", "v-board", "v-session-view", "v-session-detail"].indexOf(id) !== -1 ? "v-sessions" :
    (["v-matches", "v-scoreboard", "v-match-report"].indexOf(id) !== -1 ? "v-matches" :
    (["v-player-profile", "v-player-management"].includes(id) ? "v-players" :
      (["v-planning", "v-players", "v-stats", "v-friends"].indexOf(id) !== -1 ? id : "v-more"))));
  document.querySelectorAll("nav [data-v]").forEach(function (button) {
    button.setAttribute("aria-selected", String(button.dataset.v === primarySection));
  });
  document.querySelectorAll("#team-app section").forEach(function (section) {
    section.classList.toggle("on", section.id === id);
  });
  if (entering && window.AppMotion) window.AppMotion.enter($(id));
  if (id === "v-friends") loadFriends();
  if (id === "v-player-management" && window.PlayerPortal) window.PlayerPortal.loadCoach();
  window.scrollTo(0, 0);
  if (id === "v-stats") renderStats();
  if (id === "v-home") renderDashboard();
  if (id === "v-guide") { filterGuide(); $("guide-title").focus({ preventScroll: true }); }
  if (["v-players", "v-player-management"].includes(id) && window.PlayerStatistics) window.PlayerStatistics.refreshCoach();
}

var scoreboard = { home: 0, away: 0, seconds: 0, period: 0, running: false, events: [], lastTick: 0 };
var scoreTimeEditState = null;
var scoreMatchMode = false, scoreModePanels = [], scoreModeScroll = 0, scoreNativeFullscreen = false, scoreWakeLock = null, scoreWakePending = false;
var scoreTimer = 0, scoreSaving = false, scoreShotType = "normal", scoreSanctionSide = "home", pendingScoreAction = null, shotTargetEvent = null;
function scoreStorageKey() { return "7metro-scoreboard-" + (user && user.id_erabiltzailea || "user-" + (user && user.izena || "local")) + "-" + (teamId || "local"); }
var scoreRosterContinuation = null;
function scoreSelectedPlayers() {
  if (!Array.isArray(scoreboard.playerIds)) return players;
  return players.filter(function (player) { return scoreboard.playerIds.includes(Number(player.id_jokalaria)); });
}
function scoreNeedsRoster() {
  return !scoreIsLocked() && players.length > 0 && !Array.isArray(scoreboard.playerIds) && !scoreboard.events.length && !scoreboard.seconds;
}
function scoreCloseRoster() {
  scoreRosterContinuation = null;
  if ($("score-roster-dialog").open) $("score-roster-dialog").close();
}
function scoreRosterSummary() {
  var count = $("score-roster-list").querySelectorAll("input:checked").length;
  $("score-roster-selected").textContent = t("{count} jokalari hautatuta", { count: count });
}
function scoreOpenRoster(continuation) {
  if (scoreIsLocked()) return;
  scoreRosterContinuation = typeof continuation === "function" ? continuation : null;
  var selected = new Set(scoreSelectedPlayers().map(function (player) { return Number(player.id_jokalaria); }));
  var recorded = new Set(scoreboard.events.filter(function (entry) { return entry.side === "home"; }).map(function (entry) { return Number(entry.playerId); }).filter(Boolean));
  $("score-roster-list").innerHTML = players.length ? players.map(function (player) {
    var id = Number(player.id_jokalaria), locked = recorded.has(id);
    var label = (player.dortsala == null ? "" : "#" + player.dortsala + " ") + playerName(player);
    return '<label class="checkrow"><input type="checkbox" value="' + id + '"' +
      (selected.has(id) || locked ? ' checked' : '') + (locked ? ' disabled' : '') + '><span>' + esc(label) + '</span></label>';
  }).join("") : '<p class="empty">' + esc(t("Ez dago jokalaririk.")) + '</p>';
  $("score-roster-locked-note").hidden = !$("score-roster-list").querySelector("input:disabled");
  scoreRosterSummary();
  $("score-roster-dialog").showModal();
}
$("score-roster-open").addEventListener("click", function () { scoreOpenRoster(); });
$("score-roster-cancel").addEventListener("click", scoreCloseRoster);
$("score-roster-dialog").addEventListener("close", function () { scoreRosterContinuation = null; });
$("score-roster-list").addEventListener("change", scoreRosterSummary);
document.querySelectorAll("[data-score-roster-select]").forEach(function (button) {
  button.addEventListener("click", function () {
    $("score-roster-list").querySelectorAll("input:not(:disabled)").forEach(function (input) { input.checked = button.dataset.scoreRosterSelect === "all"; });
    scoreRosterSummary();
  });
});
$("score-roster-form").addEventListener("submit", function (event) {
  event.preventDefault();
  if (scoreIsLocked()) return;
  scoreboard.playerIds = Array.from($("score-roster-list").querySelectorAll("input:checked")).map(function (input) { return Number(input.value); });
  var next = scoreRosterContinuation; scoreRosterContinuation = null;
  $("score-roster-dialog").close();
  scoreSave(); renderShotPlayers(); scoreRender();
  if (next) next();
});
function scoreRead() {
  scoreCloseRoster();
  scoreDiscardTimeEdit();
  clearInterval(scoreTimer);
  pendingScoreAction = null; scoreShotType = "normal"; scoreSanctionSide = "home";
  if ($("score-player-dialog").open) $("score-player-dialog").close();
  scoreClearShot();
  scoreboard = { home: 0, away: 0, seconds: 0, period: 0, running: false, events: [], lastTick: 0, savedMatchId: null };
  try {
    var saved = JSON.parse(localStorage.getItem(scoreStorageKey()) || "null");
    if (!saved && teamId && user) {
      var legacy = localStorage.getItem("7metro-scoreboard-" + teamId);
      if (legacy) {
        saved = JSON.parse(legacy);
        localStorage.setItem(scoreStorageKey(), legacy);
        localStorage.removeItem("7metro-scoreboard-" + teamId);
      }
    }
    if (saved && typeof saved === "object") scoreboard = Object.assign(scoreboard, saved, { running: false, lastTick: 0 });
  } catch (error) { console.warn(t("Markagailua ezin izan da kargatu"), error); }
  var settings = scoreboard.settings || {};
  $("score-home-name").value = settings.homeName || (team && team.izena) || "7metro";
  $("score-away-name").value = settings.awayName || t("Aurkaria");
  $("score-mode").value = ["match", "manual", "countdown"].includes(settings.mode) ? settings.mode : "match";
  $("score-minutes").value = Math.min(180, Math.max(1, Number(settings.minutes) || 30));
  if (settings.saveDate) $("score-save-date").value = settings.saveDate;
  if (settings.venue) $("score-save-venue").value = settings.venue;
  scoreSaving = false;
  renderShotPlayers();
  $("score-save-status").textContent = scoreboard.pendingOperationId ? t("Gailuan gordeta. Sinkronizatzeko zain.") : scoreboard.savedMatchId ? t("Partida gordeta dago.") : t("Oraindik ez da gorde.");
}
function scoreSave() {
  scoreboard.settings = { homeName: $("score-home-name").value.trim(), awayName: $("score-away-name").value.trim(),
    mode: $("score-mode").value, minutes: Math.min(180, Math.max(1, Number($("score-minutes").value) || 30)),
    saveDate: $("score-save-date").value, venue: $("score-save-venue").value };
  try { localStorage.setItem(scoreStorageKey(), JSON.stringify(scoreboard)); }
  catch (error) { notify(t("Markagailua ezin izan da gorde gailuan"), "error"); }
}
function scoreIsLocked() { return Boolean(scoreboard.savedMatchId || scoreboard.pendingOperationId || scoreSaving); }
function scoreIsSanction(type) { return ["horia", "2min", "gorria", "urdina"].includes(type); }
function scoreIsShot(type) { return ["gol", "jaurtiketa", "penalti_gol", "penalti_jaurtiketa"].includes(type); }
function scoreRenderSanctions() {
  document.querySelectorAll("[data-score-sanction]").forEach(function (button) {
    button.disabled = scoreIsLocked() || (scoreSanctionSide === "home" && !scoreSelectedPlayers().length);
    button.setAttribute("aria-label", (scoreSanctionSide === "away" ? t("Aurkaria: ") : t("Gure taldea: ")) + scoreActionLabel(button.dataset.scoreSanction));
  });
  document.querySelectorAll("[data-sanction-side]").forEach(function (button) {
    button.disabled = scoreIsLocked();
    button.setAttribute("aria-pressed", String(button.dataset.sanctionSide === scoreSanctionSide));
  });
  $("score-sanction-note").hidden = scoreSanctionSide === "away" || Boolean(scoreSelectedPlayers().length);
}
function scoreOpponentLabel(player) {
  if (!player) return t("Jokalaria zehaztu gabe");
  var number = String(player.zenbakia == null ? "" : player.zenbakia).trim();
  return [(number ? "#" + number : ""), player.izena || ""].filter(Boolean).join(" ");
}
function scoreOpponentKey(player) {
  var number = String(player.zenbakia == null ? "" : player.zenbakia).trim();
  return number ? "number:" + (/^\d+$/.test(number) ? String(Number(number)) : number) : "name:" + String(player.izena || "").trim().toLocaleLowerCase();
}
function scoreOpponents() {
  var result = [];
  (scoreboard.opponents || []).concat(scoreboard.events.filter(function (event) { return event.side === "away"; }).map(function (event) { return event.aurkaria; })).forEach(function (player) {
    if (!player || !(player.zenbakia || player.izena)) return;
    if (!result.some(function (existing) { return scoreOpponentKey(existing) === scoreOpponentKey(player); })) result.push(player);
  });
  return result;
}
function renderShotPlayers() {
  var select = $("shot-player"), selected = select.value, away = $("shot-team").value === "away";
  var rows = away ? scoreOpponents() : scoreSelectedPlayers();
  select.disabled = false;
  select.innerHTML = ("<option value=\"\">" + esc(t("Ez zehaztu")) + "</option>") + rows.map(function (player, index) {
    return '<option value="' + (away ? "opp:" + index : Number(player.id_jokalaria)) + '">' + esc(away ? scoreOpponentLabel(player) : playerName(player)) + '</option>';
  }).join("");
  select.value = selected;
  if (select.selectedIndex < 0) select.value = "";
}
function shotSelectedOpponent() {
  if ($("shot-team").value !== "away" || !/^opp:\d+$/.test($("shot-player").value)) return null;
  return scoreOpponents()[Number($("shot-player").value.slice(4))] || null;
}
function scoreIsGoal(type) { return type === "gol" || type === "penalti_gol"; }
function scoreActionLabel(type) {
  return { gol: t("Gola"), jaurtiketa: t("Jaurtiketa huts"), penalti_gol: t("7 m: gola"), penalti_jaurtiketa: t("7 m: huts"), zuzenketa: t("Emaitzaren zuzenketa"), horia: t("Txartel horia"), "2min": t("2 minutuko zigorra"), gorria: t("Txartel gorria"), urdina: t("Txartel urdina") }[type] || t("Ekintza");
}
function scoreEventText(event) {
  return event.time + " \u00b7 " + (event.side === "away" ? t("Aurkaria") : t("Gure taldea")) + " \u00b7 " + scoreActionLabel(event.type) +
    (event.player ? " \u00b7 " + event.player : "") + (event.shot_from && event.shot_to ? t(" · Kokapenarekin") : "");
}

function scoreFormat(seconds) {
  seconds = Math.max(0, Math.floor(Number(seconds) || 0));
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}
function scoreRender() {
  var locked = scoreIsLocked(), last = scoreboard.events[scoreboard.events.length - 1];
  $("score-roster-open").disabled = locked;
  $("score-roster-open").setAttribute("aria-label", t("Partidako jokalariak: {count}", { count: scoreSelectedPlayers().length }));
  $("score-roster-count").textContent = String(scoreSelectedPlayers().length);
  $("score-home").textContent = scoreboard.home;
  $("score-away").textContent = scoreboard.away;
  $("score-home-label").textContent = $("score-home-name").value.trim() || t("Gure taldea");
  $("score-away-label").textContent = $("score-away-name").value.trim() || t("Aurkaria");
  $("score-clock").textContent = scoreFormat(scoreboard.seconds);
  $("score-start").textContent = scoreboard.running ? t("Pausatu denbora") : t("Hasi denbora");
  $("score-live-state").textContent = scoreboard.savedMatchId ? t("Partida gordeta") : scoreboard.running ? t("Martxan") : t("Pausatuta");
  $("score-live-panel").classList.toggle("is-running", scoreboard.running);
  $("score-period").textContent = (scoreboard.period + 1) + t(". zatia");
  $("score-undo").disabled = locked || !last;
  $("score-add-location").disabled = locked || !last || !scoreIsShot(last.type);
  $("score-last-event").textContent = last ? scoreEventText(last) : t("Oraindik ez dago ekintzarik.");
  $("score-add-location").textContent = last && last.shot_from ? t("Kokapena editatu") : t("Kokapena gehitu");
  $("score-event-count").textContent = scoreboard.events.length;
  $("score-events").innerHTML = scoreboard.events.length ? scoreboard.events.slice().reverse().map(function (event) {
    return '<li class="item"><div class="item-main"><strong>' + esc(event.score) + ' \u00b7 ' + esc(scoreActionLabel(event.type)) + '</strong><small>' + esc(scoreEventText(event)) + '</small></div></li>';
  }).join("") : ("<li class=\"empty\">" + esc(t("Oraindik ez da gertaerarik erregistratu.")) + "</li>");
  document.querySelectorAll("[data-quick-side], [data-score], [data-score-type]").forEach(function (button) { button.disabled = locked; });
  ["score-start", "score-clock-edit", "score-period-next", "score-home-name", "score-away-name", "score-mode", "score-minutes", "score-save-date", "score-save-venue"].forEach(function (id) { $(id).disabled = locked; });
  $("score-reset").disabled = scoreSaving;
  $("score-save-match").disabled = locked;
  $("score-opponent-stats").classList.toggle("hidden", !Number.isSafeInteger(scoreboard.savedMatchId) || scoreboard.savedMatchId < 1);
  $("score-match-report").classList.toggle("hidden", !Number.isSafeInteger(scoreboard.savedMatchId) || scoreboard.savedMatchId < 1);
  $("score-match-report").dataset.matchReport = String(scoreboard.savedMatchId || "");
  $("score-save-match").textContent = scoreSaving ? t("Gordetzen...") : scoreboard.savedMatchId ? t("Partida gordeta") : t("Partida hau gorde");
  $("shot-record").disabled = locked || !(shotOrigin() && shotTo);
  scoreRenderShotType();
  scoreRenderSanctions();
}
function scoreRenderShotType() {
  document.querySelectorAll("[data-score-type]").forEach(function (button) {
    button.setAttribute("aria-pressed", String(button.dataset.scoreType === scoreShotType));
  });
  document.querySelectorAll("[data-quick-side]").forEach(function (button) {
    var goal = button.dataset.quickResult === "goal", penalty = scoreShotType === "penalty";
    var label = goal ? (penalty ? t("7 m: gola") : t("Gola")) : (penalty ? t("7 m: huts") : t("Jaurtiketa huts"));
    if (goal) button.querySelector("strong").textContent = label;
    else button.textContent = label;
    button.setAttribute("aria-label", (button.dataset.quickSide === "home" ? t("Gure taldea: ") : t("Aurkaria: ")) + label);
  });
}
var scoreLocationStep = "court", scoreLocationExact = false;
var shotFrom = null, shotTo = null, shotCourtImage = new Image();
shotCourtImage.src = "irudiak/Zelai-erdia.png";
shotCourtImage.onload = function () { drawShotCanvases(); };
function shotIsPenalty() {
  var type = shotTargetEvent ? shotTargetEvent.type : $("shot-result").value;
  return type === "penalti_gol" || type === "penalti_jaurtiketa";
}
function shotOrigin() {
  // Seven-metre mark in the rotated Zelai-erdia.png coordinate system.
  return shotIsPenalty() ? [0.5, 0.43] : shotFrom;
}
function drawShotCanvases() {
  var court = $("shot-court-canvas"), goal = $("shot-goal-canvas");
  if (!court || !goal) return;
  var penalty = shotIsPenalty();
  $("shot-result").dataset.penalty = String(penalty);
  $("shot-court-panel").hidden = penalty;
  $("score-shot-maps").classList.toggle("is-penalty", penalty);
  $("shot-goal-title").textContent = penalty ? t("Helmuga atean") : t("2. Helmuga atean");
  var ctx = court.getContext("2d"), w = court.width, h = court.height;
  ctx.clearRect(0, 0, w, h); ctx.fillStyle = "#4a7c4f"; ctx.fillRect(0, 0, w, h);
  if (shotCourtImage.complete && shotCourtImage.naturalWidth) {
    ctx.save(); ctx.translate(w, h); ctx.rotate(Math.PI); ctx.drawImage(shotCourtImage, 0, 0, w, h); ctx.restore();
  } else {
    ctx.fillStyle = "#c8e6c9"; ctx.fillRect(4, 4, w - 8, h - 8);
    ctx.strokeStyle = "#2e7d32"; ctx.lineWidth = 6; ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.beginPath(); ctx.moveTo(4, h - 4); ctx.lineTo(w - 4, h - 4); ctx.stroke();
    ctx.strokeStyle = "#e53935"; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(w / 2, 20, w * .3, 0, Math.PI); ctx.stroke();
    ctx.strokeStyle = "#1e88e5"; ctx.setLineDash([12, 10]); ctx.beginPath(); ctx.arc(w / 2, 20, w * .43, 0, Math.PI); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = "#333"; ctx.fillRect(w * .47, 10, w * .06, 8);
  }
  if (shotFrom) drawShotMarker(ctx, shotFrom, w, h);
  ctx = goal.getContext("2d"); w = goal.width; h = goal.height;
  ctx.clearRect(0, 0, w, h); ctx.fillStyle = "#1a1a2e"; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#d4a017"; ctx.lineWidth = 6; ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.strokeStyle = "#444"; ctx.lineWidth = 2;
  for (var x = 60; x < w - 12; x += 60) { ctx.beginPath(); ctx.moveTo(x, 8); ctx.lineTo(x, h - 8); ctx.stroke(); }
  for (var y = 55; y < h - 12; y += 55) { ctx.beginPath(); ctx.moveTo(8, y); ctx.lineTo(w - 8, y); ctx.stroke(); }
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(12, h - 12); ctx.lineTo(12, 12); ctx.lineTo(w - 12, 12); ctx.lineTo(w - 12, h - 12); ctx.stroke();
  ctx.strokeStyle = "#888"; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(16, h - 12); ctx.lineTo(w - 16, h - 12); ctx.stroke();
  if (shotTo) drawShotMarker(ctx, shotTo, w, h);
  var destinationHint = shotTo ? t("Ateko helmuga aukeratuta") : t("Aukeratu helmuga atean");
  $("shot-location-hint").textContent = penalty ? destinationHint :
    (shotFrom ? t("Kantxako jatorria aukeratuta") : t("Aukeratu jatorria kantxan")) + " \u00b7 " + destinationHint;
  $("shot-record").disabled = scoreIsLocked() || !(shotOrigin() && shotTo);
  renderQuickLocation();
}
function drawShotMarker(ctx, point, w, h) {
  var x = point[0] * w, y = point[1] * h;
  ctx.beginPath(); ctx.arc(x, y, Math.max(9, w * .018), 0, Math.PI * 2);
  ctx.fillStyle = "#ed3434"; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = "#fff"; ctx.stroke();
}
function quickLocationActive() { return $("score-location-dialog").classList.contains("quick-location"); }
function renderQuickLocation() {
  var quick = quickLocationActive(), penalty = shotIsPenalty();
  var side = $("shot-team").value === "away" ? t("Aurkaria") : t("Gure taldea");
  var player = $("shot-player").selectedOptions[0];
  $("shot-fields-summary").textContent = [side, scoreActionLabel($("shot-result").value), player && $("shot-player").value ? player.textContent : t("Jokalaria zehaztu gabe")].join(" \u00b7 ");
  if (!quick) { $("shot-court-panel").hidden = penalty; $("shot-goal-panel").hidden = false; return; }
  if (penalty) scoreLocationStep = "goal";
  else if (scoreLocationStep === "goal" && !shotOrigin()) scoreLocationStep = "court";
  $("score-location-dialog").classList.toggle("is-penalty", penalty);
  $("shot-court-panel").hidden = penalty || scoreLocationStep !== "court";
  $("shot-goal-panel").hidden = scoreLocationStep !== "goal";
  $("score-location-dialog").classList.toggle("is-exact", scoreLocationExact);
  document.querySelectorAll("[data-location-step]").forEach(function (button) {
    var court = button.dataset.locationStep === "court";
    button.classList.toggle("hidden", court && penalty);
    button.disabled = court ? penalty : !shotOrigin();
    button.setAttribute("aria-pressed", String(button.dataset.locationStep === scoreLocationStep));
    if (!court) button.textContent = penalty ? t("7 m: Atea") : t("2. Atea");
  });
  $("shot-exact-toggle").classList.toggle("hidden", scoreLocationStep !== "goal");
  $("shot-exact-toggle").setAttribute("aria-pressed", String(scoreLocationExact));
  $("shot-exact-toggle").textContent = scoreLocationExact ? t("9 zonak") : t("Puntu zehatza");
  $("shot-quick-instruction").textContent = scoreLocationStep === "court" ? t("Ukitu kantxan nondik jaurti duen") :
    scoreLocationExact ? t("Ukitu ateko puntua gordetzeko") : t("Ukitu ateko zona gordetzeko");
  document.querySelectorAll("[data-shot-zone]").forEach(function (button) {
    var index = Number(button.dataset.shotZone);
    var selected = shotTo && Math.min(2, Math.floor(shotTo[1] * 3)) * 3 + Math.min(2, Math.floor(shotTo[0] * 3)) === index;
    button.setAttribute("aria-pressed", String(Boolean(selected)));
    button.disabled = scoreIsLocked();
  });
}
function setupQuickLocation() {
  scoreLocationStep = shotIsPenalty() ? "goal" : "court";
  scoreLocationExact = false;
  $("score-location-dialog").classList.add("quick-location");
  $("shot-fields-details").open = !shotTargetEvent;
  drawShotCanvases();
  $("score-location-dialog").scrollTop = 0;
}
function commitQuickLocation() {
  if (quickLocationActive() && shotOrigin() && shotTo && !scoreIsLocked()) $("shot-record").click();
}
function bindShotCanvas(id, setter) {
  $(id).addEventListener("click", function (event) {
    if (event.button !== 0 || scoreIsLocked()) return;
    if (quickLocationActive() && id === "shot-goal-canvas" && !scoreLocationExact) return;
    var rect = event.currentTarget.getBoundingClientRect();
    setter([Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))]);
    if (quickLocationActive() && id === "shot-court-canvas") {
      scoreLocationStep = "goal";
      $("shot-fields-details").open = false;
      $("score-location-dialog").scrollTop = 0;
    }
    drawShotCanvases();
    if (id === "shot-goal-canvas") commitQuickLocation();
  });
}
function scoreSnapshot(side, type) {
  scoreUpdate();
  return { side: side, type: type, seconds: scoreboard.seconds, time: scoreFormat(scoreboard.seconds), period: scoreboard.period + 1 };
}
function scoreBeginAction(side, type) {
  if (scoreIsLocked()) return;
  if (scoreNeedsRoster()) { scoreOpenRoster(function () { scoreBeginAction(side, type); }); return; }
  if (scoreIsSanction(type) && side === "home" && !scoreSelectedPlayers().length) return notify(t("Hautatu jokalari bat zigorra esleitzeko"), "error");
  var action = scoreSnapshot(side, type), away = side === "away";
  $("score-player-unspecified").classList.toggle("hidden", scoreIsSanction(type));
  $("score-opponent-add").classList.toggle("hidden", !away);
  $("score-opponent-form").reset(); $("score-opponent-error").hidden = true;
  if (!away && !scoreSelectedPlayers().length) { scoreRecordAction(action, null); return; }
  pendingScoreAction = action;
  $("score-player-title").textContent = scoreActionLabel(type) + " \u00b7 " + (away ? t("Aurkariaren jokalaria") : t("Jokalaria"));
  $("score-player-time").textContent = action.time + " \u00b7 " + action.period + t(". zatia");
  var roster = away ? scoreOpponents() : scoreSelectedPlayers().slice().sort(function (a, b) { return (Number(a.dortsala) || 0) - (Number(b.dortsala) || 0); });
  $("score-opponent-add").open = away && !roster.length;
  $("score-player-grid").innerHTML = roster.map(function (player, index) {
    var number = away ? player.zenbakia : player.dortsala, label = away ? scoreOpponentLabel(player) : playerName(player);
    return '<button type="button" class="score-player-choice" ' + (away ? 'data-score-opponent="' + index : 'data-score-player="' + Number(player.id_jokalaria)) + '" aria-label="' + esc(label) + '"><strong>' + esc(number == null || number === "" ? "\u2014" : number) + '</strong><span>' + esc(away ? player.izena || t("Aurkaria") : playerName(player)) + '</span></button>';
  }).join("");
  $("score-player-dialog").showModal();
}
function scoreRecordAction(action, playerId, from, to, opponentPlayer) {
  if (scoreIsLocked()) return;
  var player = action.side === "home" && scoreSelectedPlayers().find(function (item) { return Number(item.id_jokalaria) === Number(playerId); });
  if (action.side === "home" && playerId && !player) return;
  if (scoreIsSanction(action.type) && !(action.side === "away" ? opponentPlayer : player)) return;
  if (scoreIsGoal(action.type)) scoreboard[action.side]++;
  var name = $(action.side === "home" ? "score-home-name" : "score-away-name").value.trim();
  var opponent = action.side === "away" && opponentPlayer ? { zenbakia: opponentPlayer.zenbakia || "", izena: opponentPlayer.izena || "" } : null;
  var entry = Object.assign({}, action, { team: name || (action.side === "home" ? "Gure taldea" : "Aurkaria"),
    playerId: player ? Number(player.id_jokalaria) : null, player: player ? playerName(player) : opponent ? scoreOpponentLabel(opponent) : "", aurkaria: opponent, score: scoreboard.home + "-" + scoreboard.away });
  if (from && to) { entry.shot_from = from.slice(); entry.shot_to = to.slice(); }
  scoreboard.events.push(entry);
  if (scoreIsShot(action.type)) scoreShotType = "normal";
  renderShotPlayers(); scoreSave(); scoreRender();
  if (window.AppMotion) {
    window.AppMotion.pulse($("score-last-event"));
    if (scoreIsGoal(action.type)) window.AppMotion.pulse($(action.side === "home" ? "score-home" : "score-away"));
  }
}
function scoreClearShot() {
  shotTargetEvent = null; shotFrom = null; shotTo = null;
  $("shot-context").textContent = t("Jaurtiketa berria");
  $("shot-team").disabled = false; $("shot-result").disabled = false;
  renderShotPlayers();
  $("shot-cancel-edit").hidden = true;
  $("shot-record").textContent = t("Jaurtiketa erregistratu");
  drawShotCanvases();
}
function scoreUndo() {
  if (scoreIsLocked() || !scoreboard.events.length) return;
  var entry = scoreboard.events.pop();
  var side = entry.side || (entry.team === $("score-home-name").value.trim() ? "home" : "away");
  if (entry.type === "zuzenketa") scoreboard[side] = Math.max(0, scoreboard[side] - entry.delta);
  else if (scoreIsGoal(entry.type)) scoreboard[side] = Math.max(0, scoreboard[side] - 1);
  if (shotTargetEvent === entry) scoreClearShot();
  scoreSave(); scoreRender();
}
var sessionShareContext = null, sessionShareSequence = 0, sessionShareBusy = false;
async function openSessionShare(id) {
  var session = sessions.find(function (item) { return Number(item.id_saio) === Number(id); });
  if (!session || sessionShareBusy) return;
  var sequence = ++sessionShareSequence;
  sessionShareContext = { id: Number(id), teamId: teamId };
  $("session-share-name").textContent = (session.helburu_taktikoa || t("Entrenamendua")) + " · " + formatDay(session);
  $("session-share-friend").innerHTML = "";
  $("session-share-submit").disabled = true;
  $("session-share-status").textContent = t("Kargatzen…");
  $("session-share-dialog").showModal();
  try {
    var result = await request({ action: "friends_list" });
    if (sequence !== sessionShareSequence || !$("session-share-dialog").open) return;
    setFriendOptions("session-share-friend", result.friends || [], t("Aukeratu laguna"));
    $("session-share-submit").disabled = !result.friends || !result.friends.length;
    $("session-share-status").textContent = result.friends && result.friends.length ? "" : t("Onartutako lagunik ez duzu oraindik.");
  } catch (error) {
    if (sequence === sessionShareSequence && $("session-share-dialog").open) $("session-share-status").textContent = error.message;
  }
}
document.addEventListener("click", function (event) {
  var button = event.target.closest("[data-share-session]");
  if (button) openSessionShare(button.dataset.shareSession);
});
$("session-share-close").addEventListener("click", function () {
  if (!sessionShareBusy) $("session-share-dialog").close();
});
$("session-share-dialog").addEventListener("close", function () { sessionShareSequence++; });
$("session-share-dialog").addEventListener("cancel", function (event) { if (sessionShareBusy) event.preventDefault(); });
$("session-share-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  if (sessionShareBusy || !sessionShareContext || !$("session-share-friend").value) return;
  var context = sessionShareContext;
  if (context.teamId !== teamId) { $("session-share-dialog").close(); return; }
  sessionShareBusy = true; this.inert = true; $("session-share-close").disabled = true;
  $("session-share-status").textContent = t("Bidaltzen...");
  try {
    await request({ action: "training_share", friend_id: Number($("session-share-friend").value), training_id: context.id });
    $("session-share-dialog").close(); notify(t("Entrenamendua lagunarekin partekatu da"), "success");
  } catch (error) { $("session-share-status").textContent = error.message; }
  finally { sessionShareBusy = false; this.inert = false; $("session-share-close").disabled = false; }
});

var friendsCache = { friends: [], incoming: [], outgoing: [] };
var shareExerciseSelection = new Set(), shareExerciseCategorySelection = new Set(), friendExerciseCategoryRelations = [];
var friendExercises = [], friendTrainings = [], friendSharedExercises = [], friendSharedTrainings = [];
function setFriendOptions(id, rows, placeholder) {
  var select = $(id);
  var prior = select.value;
  select.innerHTML = '<option value="">' + esc(placeholder) + '</option>' + rows.map(function (row) {
    return '<option value="' + Number(row.user_id || row.id_ariketa || row.id_saio) + '">' +
      esc(row.username || row.izena || ((row.data_ordua || t("Entrenamendua")) + " · " + (row.helburu_taktikoa || ""))) + '</option>';
  }).join("");
  if (rows.some(function (row) { return String(row.user_id || row.id_ariketa || row.id_saio) === prior; })) select.value = prior;
}
function shareExerciseCategories(exercise) {
  var local = records("ariketak").find(function (item) { return Number(item.id_ariketa) === Number(exercise.id_ariketa); });
  return exerciseCategoryNames(Object.assign({}, local || {}, exercise), friendExerciseCategoryRelations);
}
function renderShareExerciseOptions() {
  var list = $("share-exercise-items"), filter = $("share-exercise-category");
  if (!list || !filter) return;
  var categories = new Map(), uncategorized = false, categoryScroll = filter.scrollTop;
  var available = new Set(friendExercises.map(function (exercise) { return Number(exercise.id_ariketa); }));
  shareExerciseSelection.forEach(function (id) { if (!available.has(id)) shareExerciseSelection.delete(id); });
  friendExercises.forEach(function (exercise) {
    var names = shareExerciseCategories(exercise);
    if (!names.length) uncategorized = true;
    names.forEach(function (name) { categories.set("category:" + normalizeCategoryName(name), name); });
  });
  shareExerciseCategorySelection.forEach(function (key) {
    if (!categories.has(key) && !(key === "uncategorized" && uncategorized)) shareExerciseCategorySelection.delete(key);
  });
  var categoryOptions = Array.from(categories).sort(function (a, b) { return a[1].localeCompare(b[1], I18n.locale()); });
  if (uncategorized) categoryOptions.push(["uncategorized", t("Kategoriarik gabe")]);
  filter.innerHTML = [["", t("Kategoria guztiak")]].concat(categoryOptions).map(function (entry) {
    var checked = entry[0] ? shareExerciseCategorySelection.has(entry[0]) : shareExerciseCategorySelection.size === 0;
    return '<label class="checkrow"><input type="checkbox" data-share-category="' + esc(entry[0]) + '"' +
      (checked ? ' checked' : '') + '><span>' + esc(entry[1]) + '</span></label>';
  }).join("");
  filter.scrollTop = categoryScroll;
  var visible = friendExercises.filter(function (exercise) {
    var names = shareExerciseCategories(exercise);
    return shareExerciseCategorySelection.size === 0 ||
      (!names.length && shareExerciseCategorySelection.has("uncategorized")) ||
      names.some(function (name) { return shareExerciseCategorySelection.has("category:" + normalizeCategoryName(name)); });
  });
  list.innerHTML = visible.length ? visible.map(function (exercise) {
    var id = Number(exercise.id_ariketa);
    return '<label class="checkrow"><input type="checkbox" data-share-exercise="' + id + '"' + (shareExerciseSelection.has(id) ? ' checked' : '') + '><span>' + esc(exercise.izena || t("Ariketa")) + '</span></label>';
  }).join("") : '<div class="empty">' + esc(t(friendExercises.length ? "Ez dago ariketarik hautatutako kategorietan." : "Ez dago partekatzeko ariketarik.")) + '</div>';
  updateShareExerciseCount();
}
function selectedShareExerciseIds() {
  return Array.from(shareExerciseSelection);
}
$("share-exercise-category").addEventListener("change", function (event) {
  var input = event.target.closest("[data-share-category]");
  if (!input) return;
  var key = input.dataset.shareCategory;
  if (!key) shareExerciseCategorySelection.clear();
  else if (input.checked) shareExerciseCategorySelection.add(key);
  else shareExerciseCategorySelection.delete(key);
  renderShareExerciseOptions();
  var focused = Array.from(this.querySelectorAll("[data-share-category]")).find(function (checkbox) { return checkbox.dataset.shareCategory === key; });
  if (focused) focused.focus({ preventScroll: true });
});
function updateShareExerciseCount() {
  var count = $("share-exercise-count");
  if (count) count.textContent = selectedShareExerciseIds().length + t(" hautatuta");
}
var friendsView = "friends";
function setFriendsView(view) {
  if (!["friends", "requests", "share"].includes(view)) return;
  friendsView = view;
  ["friends", "requests", "share"].forEach(function (name) { $("friends-pane-" + name).hidden = view !== name; });
  document.querySelectorAll("[data-friends-view]").forEach(function (button) { button.setAttribute("aria-pressed", String(button.dataset.friendsView === view)); });
  if (view !== "friends") clearFriendSearch();
}
function renderFriendsNavigation() {
  var incoming = friendsCache.incoming.length;
  [["friends", friendsCache.friends.length], ["requests", incoming]].forEach(function (entry) {
    var badge = document.querySelector('[data-friends-count="' + entry[0] + '"]');
    badge.textContent = String(entry[1]); badge.hidden = !entry[1];
  });
  $("friends-request-alert").hidden = !incoming;
  $("friends-request-alert").textContent = t("{count} lagun-eskaera erantzuteko. Ikusi eskaerak", { count: incoming });
  $("friends-outgoing-count").textContent = String(friendsCache.outgoing.length);
  $("friends-received-exercise-count").textContent = String(friendSharedExercises.length);
  $("friends-received-training-count").textContent = String(friendSharedTrainings.length);
  $("friends-sharing-empty").hidden = Boolean(friendsCache.friends.length);
  $("friends-send-exercises").hidden = !friendsCache.friends.length;
  $("friends-send-training").hidden = !friendsCache.friends.length;
  setFriendsView(friendsView);
}
$("v-friends").addEventListener("click", function (event) {
  var tab = event.target.closest("[data-friends-view]"), add = event.target.closest("[data-friend-add]"), share = event.target.closest("[data-friend-share]");
  if (tab) setFriendsView(tab.dataset.friendsView);
  if (event.target.closest("[data-friends-open-requests]")) setFriendsView("requests");
  if (add) {
    setFriendsView("friends"); $("friend-add-panel").open = true;
    $("friend-username").focus();
  }
  if (share) {
    var id = share.dataset.friendShare;
    $("share-exercise-friend").value = id; $("share-training-friend").value = id;
    setFriendsView("share"); $("friends-send-exercises").open = true;
    $("share-exercise-friend").focus();
  }
});
function renderFriends() {
  var sharedExercises = friendSharedExercises, sharedTrainings = friendSharedTrainings;
    $("friend-incoming").innerHTML = friendsCache.incoming.length ? friendsCache.incoming.map(function (item) {
      return '<li class="item"><div class="item-main"><strong>' + esc(item.username) + ("</strong><small>" + esc(t("Lagun-eskaera")) + "</small></div><button class=\"btn secondary\" data-friend-action=\"friend_accept\" data-id=\"") + Number(item.id) + ("\">" + esc(t("Onartu")) + "</button><button class=\"btn danger\" data-friend-action=\"friend_reject\" data-id=\"") + Number(item.id) + ("\">" + esc(t("Baztertu")) + "</button></li>");
    }).join("") : ("<li class=\"empty\">" + esc(t("Ez dago sarrerako eskaerarik.")) + "</li>");
    $("friends-list").innerHTML = friendsCache.friends.length ? friendsCache.friends.map(function (item) {
      return '<li class="item friends-roster-card"><span class="friends-avatar" aria-hidden="true">' + esc(Array.from(item.username || '?').slice(0, 2).join('').toLocaleUpperCase()) + '</span><div class="item-main"><strong>' + esc(item.username) + '</strong><small>' + esc(t("Lagun")) + '</small></div><div class="friends-roster-actions"><button class="btn secondary" type="button" data-friend-share="' + Number(item.user_id) + '" aria-label="' + esc(t("Partekatu {name} lagunarekin", { name: item.username })) + '">' + esc(t("Partekatu")) + '</button><details class="friends-manage"><summary>' + esc(t("Aukerak")) + '</summary><button class="btn danger" type="button" data-friend-action="friend_remove" data-id="' + Number(item.id) + '">' + esc(t("Laguna kendu")) + '</button></details></div></li>';
    }).join("") : '<li class="empty">' + esc(t("Onartutako lagunik ez duzu oraindik.")) + '<button class="btn secondary" type="button" data-friend-add>' + esc(t("Bilatu lagun bat")) + '</button></li>';
    $("friend-outgoing").innerHTML = friendsCache.outgoing.length ? friendsCache.outgoing.map(function (item) {
      return '<li class="item"><div class="item-main"><strong>' + esc(item.username) + '</strong><small>' + esc(t("Erantzunaren zain")) + '</small></div></li>';
    }).join("") : '<li class="empty">' + esc(t("Ez duzu bidalitako eskaerarik.")) + '</li>';
    $("friend-shared-exercises").innerHTML = sharedExercises.length ? sharedExercises.map(function (item) {
      return '<li class="item"><div class="item-main"><strong>' + esc(item.izena) + '</strong><small>' + esc(item.shared_by_username || t("Lagun batek partekatua")) + (item.is_saved ? t(" · Nire ariketetan gordeta") : '') + '</small></div>' + (item.is_saved ? '' : '<button class="btn secondary" data-save-shared-exercise="' + Number(item.id_ariketa) + ("\">" + esc(t("Nire ariketetara gehitu")) + "</button>")) + '<button class="btn secondary" data-show-shared-exercise="' + Number(item.id_ariketa) + ("\">" + esc(t("Xehetasunak")) + "</button></li>");
    }).join("") : ("<li class=\"empty\">" + esc(t("Oraindik ez dizute ariketarik partekatu.")) + "</li>");
    $("friend-shared-trainings").innerHTML = sharedTrainings.length ? sharedTrainings.map(function (item) {
      var details = (item.details || []).map(function (detail) { return detail.exercise ? (detail.ordena || "") + ". " + detail.exercise.izena + " · " + (detail.iraupena_minutuak || 0) + " min" + (Number(detail.paraleloa) ? " \u00b7 " + t("Aurrekoarekin batera") : "") : detail.taldea || ""; }).filter(Boolean).join("\n");
      return '<li class="item"><div class="item-main"><strong>' + esc(item.helburu_taktikoa || t("Entrenamendua")) + '</strong><small>' + esc(formatDay(item) + " · " + (item.shared_by_username || t("Lagun batek partekatua"))) + '</small><small>' + esc(details || t("Ez dago ariketa xehetasunik")) + '</small></div></li>';
    }).join("") : ("<li class=\"empty\">" + esc(t("Oraindik ez dizute entrenamendurik partekatu.")) + "</li>");
    setFriendOptions("share-exercise-friend", friendsCache.friends, t("Aukeratu laguna"));
    setFriendOptions("share-training-friend", friendsCache.friends, t("Aukeratu laguna"));
    setFriendOptions("team-invite-friend", friendsCache.friends, t("Aukeratu gonbidatzeko laguna"));
    renderShareExerciseOptions();
    setFriendOptions("share-training-item", friendTrainings, t("Aukeratu entrenamendua"));
    renderFriendsNavigation();
}
async function loadFriends() {
  $("friends-error").hidden = true;
  [$("friend-incoming"), $("friends-list"), $("friend-outgoing"), $("friend-shared-exercises"), $("friend-shared-trainings")].forEach(function (el) { el.innerHTML = ("<li class=\"empty\">" + esc(t("Kargatzen…")) + "</li>"); });
  try {
    var results = await Promise.all([
      request({ action: "friends_list" }), request({ action: "my_exercises" }),
      request({ action: "my_trainings" }), request({ action: "shared_exercises" }),
      request({ action: "shared_trainings" })
    ]);
    friendsCache = results[0];
    friendExerciseCategoryRelations = results[1].exercise_categories || records("kategoriak_has_ariketak");
    friendExercises = (results[1].exercises || []).filter(function (item) { return !item._is_shared; });
    friendTrainings = results[2].trainings || [];
    var sharedExercises = results[3].exercises || [], sharedTrainings = results[4].trainings || [];
    friendSharedExercises = sharedExercises;
    friendSharedTrainings = sharedTrainings;
    renderFriends();
  } catch (error) {
    $("friends-error").textContent = error.message;
    $("friends-error").hidden = false;
    [$("friend-incoming"), $("friends-list"), $("friend-outgoing"), $("friend-shared-exercises"), $("friend-shared-trainings")].forEach(function (el) {
      el.innerHTML = '<li class="empty">' + esc(t("Ezin izan dira datuak kargatu. Sakatu Birkargatu berriro saiatzeko.")) + '</li>';
    });
    notify(error.message, "error");
  }
}
var friendSearchTimer = 0, friendSearchSequence = 0;
function clearFriendSearch() {
  clearTimeout(friendSearchTimer); friendSearchSequence++;
  $("friend-search-results").hidden = true;
  $("friend-search-results").innerHTML = "";
  $("friend-search-status").hidden = true;
}
$("friend-username").addEventListener("input", function () {
  clearFriendSearch();
  var query = this.value.trim(), sequence = friendSearchSequence;
  if (!query) return;
  var status = $("friend-search-status");
  status.hidden = false; status.textContent = t("Bilatzen...");
  friendSearchTimer = setTimeout(async function () {
    try {
      var result = await request({ action: "friends_search", query: query });
      if (sequence !== friendSearchSequence) return;
      var users = result.users || [], list = $("friend-search-results");
      status.textContent = t(users.length ? "Hautatu erabiltzaile bat eskaera bidaltzeko." : "Ez da erabiltzailerik aurkitu.");
      list.innerHTML = users.map(function (user) {
        return '<li><button type="button" class="friend-search-option" data-friend-username="' + esc(user.username) + '"><span>' + esc(user.username) + '</span><span aria-hidden="true">&rsaquo;</span></button></li>';
      }).join("");
      list.hidden = !users.length;
    } catch (error) {
      if (sequence !== friendSearchSequence) return;
      status.textContent = t("Ezin izan dira erabiltzaileak bilatu");
    }
  }, 250);
});
$("friend-search-results").addEventListener("click", function (event) {
  var button = event.target.closest("[data-friend-username]");
  if (!button) return;
  $("friend-username").value = button.dataset.friendUsername;
  clearFriendSearch(); $("friend-username").focus();
});
$("friend-username").addEventListener("keydown", function (event) {
  if (event.key === "Escape") clearFriendSearch();
});
$("friend-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  var button = this.querySelector('[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  try {
    await request({ action: "friend_add", username: $("friend-username").value.trim().toLowerCase() });
    $("friend-username").value = ""; clearFriendSearch(); notify(t("Lagun-eskaera bidali da"), "success"); await loadFriends();
    setFriendsView("requests"); $("friends-sent-requests").open = true;
  } catch (error) { notify(error.message, "error"); }
  finally { button.disabled = false; }
});
$("friends-refresh").addEventListener("click", function () { loadFriends(); });
$("friend-share-exercise").addEventListener("submit", async function (event) {
  event.preventDefault();
  var exerciseIds = selectedShareExerciseIds();
  if (!exerciseIds.length) return notify(t("Hautatu gutxienez ariketa bat"), "error");
  if (exerciseIds.length > 100) return notify(t("Gehienez 100 ariketa parteka ditzakezu aldi bakoitzean"), "error");
  var button = this.querySelector('[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  try {
    var result = await request({ action: "exercise_share_many", friend_id: Number($("share-exercise-friend").value), exercise_ids: exerciseIds });
    var shared = Number(result.shared_count) || 0, existing = Number(result.already_shared_count) || 0;
    notify(shared ? shared + t(" ariketa partekatu dira") + (existing ? "; " + existing + t(" aurretik partekatuta zeuden") : "") : t("Aukeratutako ariketak lagun horrekin partekatuta zeuden jada"), "success");
    shareExerciseSelection.clear();
    await loadFriends();
  } catch (error) { notify(error.message, "error"); }
  finally { button.disabled = false; }
});
$("share-exercise-items").addEventListener("change", function (event) {
  var input = event.target.closest("[data-share-exercise]");
  if (!input) return;
  var id = Number(input.dataset.shareExercise);
  if (input.checked) shareExerciseSelection.add(id); else shareExerciseSelection.delete(id);
  updateShareExerciseCount();
});
$("share-exercise-select-all").addEventListener("click", function () {
  var boxes = Array.from(document.querySelectorAll('#share-exercise-items [data-share-exercise]'));
  boxes.forEach(function (box) {
    var id = Number(box.dataset.shareExercise);
    if (shareExerciseSelection.size < 100) shareExerciseSelection.add(id);
    box.checked = shareExerciseSelection.has(id);
  });
  updateShareExerciseCount();
  if (boxes.some(function (box) { return !box.checked; })) notify(t("Lehenengo 100 ariketak hautatu dira; partekatu gainerakoak beste bidalketa batean"), "error");
});
$("share-exercise-clear").addEventListener("click", function () {
  shareExerciseSelection.clear();
  document.querySelectorAll('#share-exercise-items [data-share-exercise]').forEach(function (box) { box.checked = false; });
  updateShareExerciseCount();
});
$("friend-share-training").addEventListener("submit", async function (event) {
  event.preventDefault();
  var button = this.querySelector('[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  try {
    await request({ action: "training_share", friend_id: Number($("share-training-friend").value), training_id: Number($("share-training-item").value) });
    notify(t("Entrenamendua lagunarekin partekatu da"), "success"); await loadFriends();
  } catch (error) { notify(error.message, "error"); }
  finally { button.disabled = false; }
});
document.addEventListener("click", async function (event) {
  var target = event.target.closest("[data-friend-action], [data-save-shared-exercise], [data-show-shared-exercise]");
  if (!target || target.disabled) return;
  target.disabled = true;
  try {
    if (target.dataset.friendAction) {
      await request({ action: target.dataset.friendAction, request_id: Number(target.dataset.id) });
      notify(target.dataset.friendAction === "friend_accept" ? t("Lagun-eskaera onartu da") : t("Eskaera eguneratu da"), "success");
    } else if (target.dataset.saveSharedExercise) {
      await request({ action: "exercise_save", exercise_id: Number(target.dataset.saveSharedExercise) });
      notify(t("Ariketa zure zerrendara gehitu da"), "success");
    } else {
      var exercise = friendSharedExercises.find(function (item) { return Number(item.id_ariketa) === Number(target.dataset.showSharedExercise); });
      if (exercise) alert([exercise.izena, exercise.shared_by_username ? t("Nork partekatu du: ") + exercise.shared_by_username : "", exercise.deskribapena || "", exercise.jokalari_kopurua ? t("Jokalari kopurua: ") + exercise.jokalari_kopurua : "", exercise.bideo_url || ""].filter(Boolean).join("\n\n"));
      return;
    }
    await loadFriends();
  } catch (error) { notify(error.message, "error"); }
  finally { target.disabled = false; }
});
function scoreUpdate() {
  if (!scoreboard.running) return;
  var now = Date.now(), elapsed = Math.floor((now - scoreboard.lastTick) / 1000);
  if (elapsed < 1) return;
  var mode = $("score-mode").value, duration = Math.max(1, Number($("score-minutes").value) || 30) * 60;
  scoreboard.seconds = Math.max(0, scoreboard.seconds + (mode === "countdown" ? -elapsed : elapsed));
  scoreboard.lastTick += elapsed * 1000;
  if ((mode === "countdown" && scoreboard.seconds === 0) || (mode === "match" && scoreboard.seconds >= duration)) {
    if (mode === "match") scoreboard.seconds = duration;
    scoreboard.running = false; clearInterval(scoreTimer);
    notify(t("Zatia amaitu da"), "success");
  }
  scoreSave(); scoreRender();
}
function renderShotGoalZones() {
  $("shot-goal-zones").innerHTML = [t("Goian"), t("Erdian"), t("Behean")].map(function (row, y) {
  return [t("Ezkerra"), t("Erdia"), t("Eskuina")].map(function (column, x) {
    return '<button class="shot-goal-zone" type="button" data-shot-zone="' + (y * 3 + x) + '" aria-pressed="false" aria-label="' + row + ': ' + column + '"><span>' + row + '</span><strong>' + column + '</strong></button>';
  }).join("");
}).join("");
}
renderShotGoalZones();
$("shot-goal-zones").addEventListener("click", function (event) {
  var button = event.target.closest("[data-shot-zone]");
  if (!button || !quickLocationActive() || scoreIsLocked() || !shotOrigin()) return;
  var index = Number(button.dataset.shotZone);
  shotTo = [(index % 3 + 0.5) / 3, (Math.floor(index / 3) + 0.5) / 3];
  drawShotCanvases(); commitQuickLocation();
});
document.querySelectorAll("[data-location-step]").forEach(function (button) {
  button.addEventListener("click", function () { scoreLocationStep = this.dataset.locationStep; renderQuickLocation(); });
});
$("shot-exact-toggle").addEventListener("click", function () { scoreLocationExact = !scoreLocationExact; renderQuickLocation(); });
bindShotCanvas("shot-court-canvas", function (point) { shotFrom = point; });
bindShotCanvas("shot-goal-canvas", function (point) { shotTo = point; });
$("shot-player").addEventListener("change", drawShotCanvases);
$("shot-result").addEventListener("change", function () {
  if (this.dataset.penalty !== String(shotIsPenalty())) shotFrom = null;
  drawShotCanvases();
});
$("shot-team").addEventListener("change", function () {
  $("shot-player").value = "";
  renderShotPlayers();
  renderQuickLocation();
});
$("shot-record").addEventListener("click", function () {
  var origin = shotOrigin();
  if (scoreIsLocked() || !origin || !shotTo) return;
  if (shotTargetEvent) {
    if (!scoreboard.events.includes(shotTargetEvent)) { scoreClearShot(); return; }
    shotTargetEvent.shot_from = origin.slice(); shotTargetEvent.shot_to = shotTo.slice();
    var player = shotTargetEvent.side === "home" && players.find(function (item) { return Number(item.id_jokalaria) === Number($("shot-player").value); });
    shotTargetEvent.playerId = player ? Number(player.id_jokalaria) : null;
    var opponent = shotSelectedOpponent();
    shotTargetEvent.aurkaria = opponent ? Object.assign({}, opponent) : null;
    shotTargetEvent.player = player ? playerName(player) : opponent ? scoreOpponentLabel(opponent) : "";
    scoreSave(); scoreRender();
  } else {
    scoreRecordAction(scoreSnapshot($("shot-team").value, $("shot-result").value), $("shot-player").value, origin, shotTo, shotSelectedOpponent());
  }
  scoreClearShot(); $("score-shot-panel").open = false;
  if ($("score-location-dialog").open) $("score-location-dialog").close();
});
$("shot-cancel-edit").addEventListener("click", scoreClearShot);
$("score-add-location").addEventListener("click", function () {
  var entry = scoreboard.events[scoreboard.events.length - 1];
  if (scoreIsLocked() || !entry || !scoreIsShot(entry.type)) return;
  shotTargetEvent = entry;
  shotFrom = entry.shot_from ? entry.shot_from.slice() : null;
  shotTo = entry.shot_to ? entry.shot_to.slice() : null;
  $("shot-team").value = entry.side || "home"; $("shot-team").disabled = true;
  $("shot-result").value = entry.type; $("shot-result").disabled = true;
  renderShotPlayers();
  var opponentIndex = entry.aurkaria ? scoreOpponents().findIndex(function (player) { return scoreOpponentKey(player) === scoreOpponentKey(entry.aurkaria); }) : -1;
  $("shot-player").value = entry.side === "away" ? (opponentIndex >= 0 ? "opp:" + opponentIndex : "") : entry.playerId ? String(entry.playerId) : "";
  $("shot-context").textContent = t("Kokapena gehitu: ") + scoreEventText(entry);
  $("shot-record").textContent = t("Kokapena gorde"); $("shot-cancel-edit").hidden = false;
  $("score-shot-panel").open = true;
  drawShotCanvases();
  if (scoreMatchMode) { setupQuickLocation(); $("score-location-dialog").showModal(); }
  else $("score-shot-panel").scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
});
document.querySelectorAll("[data-quick-side]").forEach(function (button) {
  button.addEventListener("click", function () {
    var goal = this.dataset.quickResult === "goal";
    var type = scoreShotType === "penalty" ? (goal ? "penalti_gol" : "penalti_jaurtiketa") : (goal ? "gol" : "jaurtiketa");
    scoreBeginAction(this.dataset.quickSide, type);
  });
});
document.querySelectorAll("[data-score-type]").forEach(function (button) {
  button.addEventListener("click", function () { scoreShotType = this.dataset.scoreType; scoreRenderShotType(); });
});
$("score-player-dialog").addEventListener("click", function (event) {
  var button = event.target.closest("[data-score-player], [data-score-opponent]");
  if (!button || !pendingScoreAction) return;
  var opponent = button.hasAttribute("data-score-opponent") ? scoreOpponents()[Number(button.dataset.scoreOpponent)] : null;
  scoreRecordAction(pendingScoreAction, button.dataset.scorePlayer, null, null, opponent);
  this.close();
});
$("score-player-unspecified").addEventListener("click", function () {
  if (pendingScoreAction && scoreIsSanction(pendingScoreAction.type)) return;
  if (pendingScoreAction) scoreRecordAction(pendingScoreAction, null);
  $("score-player-dialog").close();
});
$("score-player-cancel").addEventListener("click", function () { $("score-player-dialog").close(); });
$("score-player-dialog").addEventListener("close", function () { pendingScoreAction = null; });
document.querySelectorAll("[data-score-sanction]").forEach(function (button) {
  button.addEventListener("click", function () { scoreBeginAction(scoreSanctionSide, this.dataset.scoreSanction); });
});
document.querySelectorAll("[data-sanction-side]").forEach(function (button) {
  button.addEventListener("click", function () { scoreSanctionSide = this.dataset.sanctionSide; scoreRenderSanctions(); });
});
$("score-opponent-form").addEventListener("input", function () { $("score-opponent-error").hidden = true; });
$("score-opponent-form").addEventListener("submit", function (event) {
  event.preventDefault();
  if (!pendingScoreAction || pendingScoreAction.side !== "away" || scoreIsLocked()) return;
  var number = $("score-opponent-number").value.trim(), name = $("score-opponent-name").value.trim();
  if (!number && !name) { $("score-opponent-error").textContent = t("Idatzi dortsala edo izena."); $("score-opponent-error").hidden = false; return; }
  if (number && (!/^\d{1,3}$/.test(number) || Number(number) > 999)) return;
  var player = { zenbakia: number ? String(Number(number)) : "", izena: name };
  var roster = scoreOpponents(), existing = roster.find(function (item) { return scoreOpponentKey(item) === scoreOpponentKey(player); });
  if (existing) { if (name) existing.izena = name; player = existing; }
  else roster.push(player);
  scoreboard.opponents = roster;
  scoreRecordAction(pendingScoreAction, null, null, null, player);
  $("score-player-dialog").close();
});
$("score-undo").addEventListener("click", scoreUndo);
drawShotCanvases();
scoreRead(); scoreRender();
if (!$("score-save-date").value) $("score-save-date").value = localDateTime();
document.querySelectorAll("[data-score]").forEach(function (button) {
  button.addEventListener("click", function () {
    if (scoreIsLocked()) return;
    var side = this.dataset.score, delta = Number(this.dataset.delta);
    if (scoreboard[side] + delta < 0) return;
    var action = scoreSnapshot(side, "zuzenketa");
    scoreboard[side] += delta;
    scoreboard.events.push(Object.assign(action, { delta: delta, team: $(side === "home" ? "score-home-name" : "score-away-name").value,
      score: scoreboard.home + "-" + scoreboard.away }));
    scoreSave(); scoreRender();
  });
});
function scoreTimeLimit() {
  return $("score-mode").value === "manual" ? 999 * 60 + 59 : Math.max(1, Number($("score-minutes").value) || 30) * 60;
}
function scoreTimeDraft() {
  var minutes = $("score-time-minutes").value, seconds = $("score-time-seconds").value;
  if (minutes === "" || seconds === "" || !Number.isInteger(Number(minutes)) || !Number.isInteger(Number(seconds)) || Number(minutes) < 0 || Number(seconds) < 0 || Number(seconds) > 59) return null;
  return Number(minutes) * 60 + Number(seconds);
}
function scoreTimeCanRun(seconds) {
  if ($("score-mode").value === "manual") return true;
  return $("score-mode").value === "countdown" ? seconds > 0 : seconds < scoreTimeLimit();
}
function scoreRenderTimeDraft() {
  var draft = scoreTimeDraft(), canRun = draft !== null && draft <= scoreTimeLimit() && scoreTimeCanRun(draft);
  $("score-time-resume").disabled = !canRun;
  $("score-time-status").textContent = t("Kronoa pausatuta dago.") + (draft !== null && draft <= scoreTimeLimit() && !scoreTimeCanRun(draft) ? t(" Zatiaren amaiera.") : "");
}
function scoreSetTimeDraft(seconds) {
  $("score-time-minutes").value = String(Math.floor(seconds / 60));
  $("score-time-seconds").value = String(seconds % 60);
  $("score-time-error").hidden = true;
  scoreRenderTimeDraft();
}
function scoreResumeClock() {
  scoreboard.running = true; scoreboard.lastTick = Date.now();
  clearInterval(scoreTimer); scoreTimer = setInterval(scoreUpdate, 250);
}
function scoreDiscardTimeEdit() {
  scoreTimeEditState = null;
  if ($("score-time-dialog").open) $("score-time-dialog").close();
  $("score-clock-edit").setAttribute("aria-expanded", "false");
}
$("score-clock-edit").addEventListener("click", function () {
  if (scoreIsLocked()) return;
  scoreUpdate();
  scoreTimeEditState = { board: scoreboard, wasRunning: scoreboard.running, applied: false };
  scoreboard.running = false; clearInterval(scoreTimer);
  $("score-time-minutes").max = String(Math.floor(scoreTimeLimit() / 60));
  $("score-time-resume").checked = scoreTimeEditState.wasRunning;
  scoreSetTimeDraft(Math.min(scoreTimeLimit(), scoreboard.seconds));
  scoreSave(); scoreRender();
  this.setAttribute("aria-expanded", "true");
  $("score-time-dialog").showModal();
});
document.querySelectorAll("[data-score-time-delta]").forEach(function (button) {
  button.addEventListener("click", function () {
    if (scoreIsLocked() || !scoreTimeEditState) return;
    var draft = scoreTimeDraft();
    scoreSetTimeDraft(Math.max(0, Math.min(scoreTimeLimit(), (draft === null ? scoreboard.seconds : draft) + Number(this.dataset.scoreTimeDelta))));
  });
});
$("score-time-form").addEventListener("input", function () { $("score-time-error").hidden = true; scoreRenderTimeDraft(); });
$("score-time-form").addEventListener("submit", function (event) {
  event.preventDefault();
  if (scoreIsLocked() || !scoreTimeEditState || scoreTimeEditState.board !== scoreboard) return;
  var draft = scoreTimeDraft();
  if (draft === null || draft > scoreTimeLimit()) {
    $("score-time-error").textContent = t("Idatzi 0:00 eta {time} arteko denbora.", { time: scoreFormat(scoreTimeLimit()) });
    $("score-time-error").hidden = false;
    return;
  }
  scoreboard.seconds = draft;
  scoreboard.running = false; scoreboard.lastTick = 0; clearInterval(scoreTimer);
  if ($("score-time-resume").checked && scoreTimeCanRun(draft)) scoreResumeClock();
  scoreTimeEditState.applied = true;
  scoreSave(); scoreRender(); scoreFinishTimeEdit(); $("score-time-dialog").close();
});
function scoreFinishTimeEdit() {
  var edit = scoreTimeEditState; scoreTimeEditState = null;
  $("score-clock-edit").setAttribute("aria-expanded", "false");
  if (edit && !edit.applied && edit.board === scoreboard && !scoreIsLocked()) {
    if (edit.wasRunning) scoreResumeClock();
    scoreSave(); scoreRender();
  }
}
function scoreCancelTimeEdit() { scoreFinishTimeEdit(); $("score-time-dialog").close(); }
$("score-time-cancel").addEventListener("click", scoreCancelTimeEdit);
$("score-time-dialog").addEventListener("cancel", function (event) { event.preventDefault(); scoreCancelTimeEdit(); });
$("score-time-dialog").addEventListener("close", function () { if (!this.open) scoreFinishTimeEdit(); });
$("score-start").addEventListener("click", function () {
  if (scoreIsLocked()) return;
  if (scoreNeedsRoster()) { scoreOpenRoster(function () { $("score-start").click(); }); return; }
  scoreUpdate();
  if (scoreboard.running) { scoreboard.running = false; clearInterval(scoreTimer); }
  else {
    var duration = Math.max(1, Number($("score-minutes").value) || 30) * 60;
    if ($("score-mode").value === "match" && scoreboard.seconds >= duration) return notify(t("Zatia amaitu da. Sakatu Hurrengo zatia."), "success");
    if (!scoreboard.seconds && $("score-mode").value === "countdown") scoreboard.seconds = duration;
    scoreboard.running = true; scoreboard.lastTick = Date.now(); clearInterval(scoreTimer); scoreTimer = setInterval(scoreUpdate, 250);
  }
  scoreSave(); scoreRender();
});
$("score-period-next").addEventListener("click", function () {
  if (scoreIsLocked()) return;
  if (!confirm(t("Hurrengo zatia hasi? Zati honetako denbora zerora itzuliko da."))) return;
  scoreboard.running = false; clearInterval(scoreTimer); scoreboard.period += 1;
  scoreboard.seconds = $("score-mode").value === "countdown" ? Math.max(1, Number($("score-minutes").value) || 30) * 60 : 0;
  scoreSave(); scoreRender();
});
$("score-reset").addEventListener("click", function () {
  if (scoreSaving) return;
  if ((scoreboard.events.length || scoreboard.home || scoreboard.away || scoreboard.seconds) && !confirm(t("Partida berri bat hasi? Uneko markagailua eta gertaerak gailutik kenduko dira. Aurretik gordetako partida historian mantenduko da."))) return;
  clearInterval(scoreTimer); scoreClearShot(); scoreShotType = "normal";
  scoreboard = { home: 0, away: 0, seconds: 0, period: 0, running: false, events: [], lastTick: 0, savedMatchId: null };
  scoreSave(); scoreRender(); $("score-save-status").textContent = t("Oraindik ez da gorde.");
  $("score-save-date").value = localDateTime();
});
$("score-mode").addEventListener("change", function () { scoreboard.running = false; clearInterval(scoreTimer); scoreboard.seconds = 0; scoreSave(); scoreRender(); });
$("score-minutes").addEventListener("change", function () {
  this.value = Math.min(180, Math.max(1, Number(this.value) || 30));
  scoreSave(); scoreRender();
});
["score-home-name", "score-away-name"].forEach(function (id) { $(id).addEventListener("change", function () { scoreSave(); scoreRender(); }); });
function scoreMoveModePanel(id, host) {
  var element = $(id), placeholder = document.createComment("Match view: " + id);
  element.before(placeholder);
  scoreModePanels.push({ element: element, placeholder: placeholder });
  host.appendChild(element);
}
async function scoreKeepAwake() {
  if (!scoreMatchMode || document.visibilityState !== "visible" || !navigator.wakeLock || scoreWakeLock || scoreWakePending) return;
  scoreWakePending = true;
  try {
    var lock = await navigator.wakeLock.request("screen");
    if (!scoreMatchMode || document.visibilityState !== "visible") { await lock.release(); return; }
    scoreWakeLock = lock;
    lock.addEventListener("release", function () { if (scoreWakeLock === lock) scoreWakeLock = null; });
  } catch (error) { /* The match view also works without a screen wake lock. */ }
  finally { scoreWakePending = false; }
}
async function scoreEnterMatchMode() {
  if (scoreMatchMode) return;
  if (scoreNeedsRoster()) { scoreOpenRoster(scoreEnterMatchMode); return; }
  scoreMatchMode = true; scoreModeScroll = window.scrollY;
  setMobileMenu(false);
  $("v-scoreboard").classList.add("score-match-mode");
  document.body.classList.add("score-match-active");
  ["score-history", "score-settings", "score-save-panel"].forEach(function (id) { scoreMoveModePanel(id, $("score-tools-content")); });
  scoreMoveModePanel("score-shot-panel", $("score-location-content"));
  $("score-fullscreen").setAttribute("aria-pressed", "true");
  $("score-fullscreen").setAttribute("aria-label", t("Partida modutik irten"));
  $("score-fullscreen").querySelector(".score-fullscreen-label").textContent = t("Irten");
  $("v-scoreboard").scrollTop = 0;
  // iPhone and browsers without Fullscreen API use the same viewport layout.
  try {
    if ($("v-scoreboard").requestFullscreen && document.fullscreenEnabled) {
      // Track the request before its events: entry and exit may share one frame.
      scoreNativeFullscreen = true;
      await $("v-scoreboard").requestFullscreen({ navigationUI: "hide" });
      if (!scoreMatchMode && document.fullscreenElement === $("v-scoreboard")) await document.exitFullscreen();
    }
  } catch (error) { scoreNativeFullscreen = false; /* Keep the viewport match view when native fullscreen is unavailable. */ }
  if (scoreMatchMode) scoreKeepAwake();
}
async function scoreExitMatchMode() {
  if (!scoreMatchMode) return;
  scoreCloseRoster();
  scoreMatchMode = false; scoreNativeFullscreen = false;
  ["score-player-dialog", "score-tools-dialog", "score-location-dialog", "score-time-dialog"].forEach(function (id) { if ($(id).open) $(id).close(); });
  scoreModePanels.forEach(function (panel) { panel.placeholder.replaceWith(panel.element); });
  scoreModePanels = [];
  $("v-scoreboard").classList.remove("score-match-mode");
  document.body.classList.remove("score-match-active");
  $("score-fullscreen").setAttribute("aria-pressed", "false");
  $("score-fullscreen").setAttribute("aria-label", t("Pantaila osoko partida modua ireki"));
  $("score-fullscreen").querySelector(".score-fullscreen-label").textContent = t("Partida modua");
  if (scoreWakeLock) { var lock = scoreWakeLock; scoreWakeLock = null; lock.release().catch(function () {}); }
  window.scrollTo(0, scoreModeScroll);
  $("score-fullscreen").focus({ preventScroll: true });
  if (document.fullscreenElement === $("v-scoreboard")) {
    try { await document.exitFullscreen(); } catch (error) { /* Layout and match state have already been restored. */ }
  }
}
$("score-fullscreen").addEventListener("click", function () {
  if (scoreMatchMode) scoreExitMatchMode(); else scoreEnterMatchMode();
});
$("score-match-tools").addEventListener("click", function () { $("score-tools-dialog").showModal(); });
document.querySelectorAll("[data-close-score-dialog]").forEach(function (button) {
  button.addEventListener("click", function () { $(this.dataset.closeScoreDialog).close(); });
});
$("score-mode-new-shot").addEventListener("click", function () {
  $("score-tools-dialog").close();
  scoreClearShot();
  $("shot-team").value = "home"; $("shot-result").value = "gol"; $("shot-player").value = "";
  renderShotPlayers(); drawShotCanvases();
  $("score-shot-panel").open = true;
  setupQuickLocation();
  $("score-location-dialog").showModal();
});
$("score-location-dialog").addEventListener("close", function () {
  this.classList.remove("quick-location", "is-exact", "is-penalty");
  $("shot-fields-details").open = true;
  scoreClearShot(); $("score-shot-panel").open = false;
});
document.addEventListener("fullscreenchange", function () {
  if (document.fullscreenElement === $("v-scoreboard")) {
    if (scoreMatchMode) scoreNativeFullscreen = true;
    else document.exitFullscreen().catch(function () {});
    return;
  }
  if (scoreNativeFullscreen && scoreMatchMode) scoreExitMatchMode();
  else scoreNativeFullscreen = false;
});
document.addEventListener("keydown", function (event) {
  if (event.key === "Escape" && scoreMatchMode && !document.querySelector("dialog[open]")) {
    event.preventDefault(); scoreExitMatchMode();
  }
});
document.addEventListener("visibilitychange", function () { if (scoreMatchMode && document.visibilityState === "visible") scoreKeepAwake(); });

function setMobileMenu(open) {
  var nav = $("nav"), toggle = $("mobile-menu-toggle"), backdrop = $("mobile-menu-backdrop");
  if (!nav || !toggle || !backdrop) return;
  var mobile = window.matchMedia("(max-width: 767px)").matches;
  var isOpen = Boolean(open && mobile && !nav.classList.contains("hidden"));
  nav.classList.toggle("menu-open", isOpen);
  backdrop.classList.toggle("hidden", !isOpen);
  document.body.classList.toggle("mobile-menu-active", isOpen);
  toggle.setAttribute("aria-expanded", String(isOpen));
  toggle.setAttribute("aria-label", isOpen ? t("Menua itxi") : t("Menua ireki"));
  nav.setAttribute("aria-hidden", String(mobile && !isOpen));
  nav.inert = mobile && !isOpen;
}
$("mobile-menu-toggle").addEventListener("click", function () {
  setMobileMenu($("mobile-menu-toggle").getAttribute("aria-expanded") !== "true");
});
$("mobile-menu-backdrop").addEventListener("click", function () { setMobileMenu(false); });
document.addEventListener("keydown", function (event) {
  if (event.key === "Escape" && $("mobile-menu-toggle").getAttribute("aria-expanded") === "true") {
    setMobileMenu(false); $("mobile-menu-toggle").focus();
  }
});
var desktopMenuQuery = window.matchMedia("(min-width: 768px)");
function handleMenuViewportChange(event) {
  setMobileMenu(false);
  if (!$("nav").classList.contains("hidden")) {
    $("nav").setAttribute("aria-hidden", String(event.matches ? "false" : "true"));
    $("nav").inert = !event.matches;
  }
}
if (desktopMenuQuery.addEventListener) desktopMenuQuery.addEventListener("change", handleMenuViewportChange);
else if (desktopMenuQuery.addListener) desktopMenuQuery.addListener(handleMenuViewportChange);
document.querySelectorAll("nav [data-v]").forEach(function (button) {
  button.addEventListener("click", function () { selectSection(button.dataset.v); });
});
var matchesSection = $("v-matches"), matchCreate = matchesSection.querySelector("details.card");
var matchToolbar = $("matches-list").previousElementSibling, matchesList = $("matches-list");
matchesSection.insertBefore(matchToolbar, matchCreate);
matchesSection.insertBefore(matchesList, matchCreate);
matchesSection.insertBefore($("match-detail"), matchCreate);
document.addEventListener("click", function (event) {
  var button = event.target.closest("[data-open-section]");
  if (button) selectSection(button.dataset.openSection);
});

// Search the translated guide without replacing its authored text nodes.
function filterGuide() {
  function normalize(value) { return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase(I18n.locale()); }
  function setOpen(topic, open) {
    if (window.AppMotion) window.AppMotion.reveal(topic, open, true);
    else topic.open = open;
  }
  var terms = normalize($("guide-search").value.trim()).split(/\s+/).filter(Boolean), count = 0;
  document.querySelectorAll(".guide-topic").forEach(function (topic) {
    var text = normalize(topic.textContent), matches = terms.every(function (term) { return text.includes(term); });
    if (terms.length && topic.dataset.guideWasOpen === undefined) topic.dataset.guideWasOpen = String(window.AppMotion ? window.AppMotion.isOpen(topic) : topic.open);
    topic.hidden = !matches;
    if (terms.length) setOpen(topic, matches);
    else if (topic.dataset.guideWasOpen !== undefined) {
      setOpen(topic, topic.dataset.guideWasOpen === "true");
      delete topic.dataset.guideWasOpen;
    }
    if (matches) count++;
  });
  $("guide-search-status").textContent = count === 1 ? t("Gida-atal bat ikusgai") : t("{count} gida-atal ikusgai", { count: count });
  $("guide-empty").hidden = count > 0;
  $("guide-search-clear").hidden = !terms.length;
}
$("guide-search").addEventListener("input", filterGuide);
$("guide-search-clear").addEventListener("click", function () {
  $("guide-search").value = ""; filterGuide(); $("guide-search").focus();
});
window.addEventListener("languagechange", filterGuide);
filterGuide();

$("v-home").addEventListener("click", function (event) {
  if (event.target.closest("[data-home-create-session]")) $("session-create").click();
});
document.querySelectorAll("[data-plan-view]").forEach(function (button) {
  button.addEventListener("click", function () { planView = button.dataset.planView; renderPlanning(); });
});
$("plan-agenda").addEventListener("click", function (event) {
  var item = event.target.closest("[data-agenda-action]");
  if (!item) return;
  var action = item.dataset.agendaAction, id = Number(item.dataset.agendaId);
  if (action === "data-plan-micro" || action === "data-plan-macro") {
    openPlanForm(action === "data-plan-micro" ? "micro" : "macro", id);
    return;
  }
  if (action === "data-view-session" || action === "data-match-stats") {
    openPlanningActivity(action === "data-view-session" ? "session" : "match", id);
    return;
  }
  var destination = document.querySelector("[" + action + '="' + id + '"]');
  if (destination) destination.click();
});
$("plan-agenda").addEventListener("keydown", function (event) {
  if ((event.key === "Enter" || event.key === " ") && event.target.matches("[data-agenda-action]")) {
    event.preventDefault();
    event.target.click();
  }
});
$("players-search").addEventListener("input", renderPlayers);
$("players-status").addEventListener("change", renderPlayers);
$("exercise-list-category").addEventListener("change", renderExercises);
$("stats-match").addEventListener("change", renderStats);
["stats-period", "stats-venue", "stats-opponent", "stats-mode", "stats-start", "stats-end"].forEach(function (id) { $(id).addEventListener("change", renderStats); });
$("stats-search").addEventListener("input", renderStats);
["visual", "list", "top"].forEach(function (view) {
  $("stats-view-" + view).addEventListener("click", function () { setStatsPlayerView(view); });
});
["stats-top-metric", "stats-top-limit", "stats-top-min"].forEach(function (id) { $(id).addEventListener("change", renderStatsTop); });
document.querySelectorAll("[data-stats-mode]").forEach(function (button) {
  button.addEventListener("click", function () { $("stats-mode").value = button.dataset.statsMode; renderStats(); });
});
$("stats-active-filters").addEventListener("click", function (event) {
  var button = event.target.closest("[data-stats-remove]");
  if (!button) return;
  var field = $(button.dataset.statsRemove);
  field.value = field.id === "stats-period" || field.id === "stats-venue" ? "all" : "";
  renderStats();
  $("stats-result-count").focus({ preventScroll: true });
});
$("stats-clear").addEventListener("click", function () { ["stats-match", "stats-opponent"].forEach(function (id) { $(id).value = ""; }); ["stats-period", "stats-venue"].forEach(function (id) { $(id).value = "all"; }); $("stats-start").value = ""; $("stats-end").value = ""; $("stats-search").value = ""; renderStats(); });
$("stats-print").addEventListener("click", function () { window.print(); });
$("stats-download").addEventListener("click", downloadStatsPdf);
$("open-board").addEventListener("click", function () { selectSection("v-board"); });

$("login-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  var button = this.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    var result = await request({
      p_usuario: $("username").value.trim().toLowerCase(),
      p_pasahitza: $("password").value,
      p_keep_signed_in: $("keep-signed-in").checked
    }, true);
    if (!result.token || !result.user) throw new Error(t("Supabasek ez du saio baliodunik itzuli"));
    token = result.token; user = result.user;
    saveLocal("7metro-supabase-token", token);
    saveLocal("7metro-username", user.izena);
    $("password").value = "";
    notify(t("Online kontura konektatuta"), "success");
    await routeAuthenticatedSession($("login-mode").value);
  } catch (error) {
    token = "";
    localStorage.removeItem("7metro-supabase-token");
    notify(error.message, "error");
  } finally { button.disabled = false; }
});

var accountSettingsSequence = 0, accountSettingsBusy = "", accountExpectedUsername = "", accountDeletionPreview = null;

function renderAccountDeletionPreview() {
  $("account-delete-username").textContent = accountExpectedUsername;
  $("account-delete-teams").innerHTML = accountDeletionPreview.owned_teams.map(function (item) {
    return '<li class="item"><div><strong>' + esc(item.name) + '</strong><p class="muted">' +
      esc(item.recipient_id ? t("Jabetza {name} erabiltzaileari pasatuko zaio", { name: item.recipient_name }) : t("Talde hau eta bere datuak ezabatuko dira")) + '</p></div></li>';
  }).join("");
}

function updateAccountUser(accountUser) {
  var oldModeKey = portalModeKey(), mode = readStore(oldModeKey);
  user = accountUser;
  userName = accountUser.izena;
  try {
    localStorage.setItem("7metro-username", userName);
    if (mode) localStorage.setItem(portalModeKey(), mode);
    if (oldModeKey !== portalModeKey()) localStorage.removeItem(oldModeKey);
  } catch (error) { /* The server-saved account remains usable without local preferences. */ }
  $("username").value = userName;
  $("portal-username").textContent = userName;
  if (window.AppOffline) window.AppOffline.rememberIdentity(token, user).catch(function () {});
  renderAccountIdentity(userName, accountIdentity.team);
  if (team) renderDashboard();
}

document.querySelectorAll("[data-open-account]").forEach(function (button) {
  button.addEventListener("click", async function () {
    if (!token || $("account-settings-dialog").open) return;
    var sequence = ++accountSettingsSequence, sessionToken = token;
    accountSettingsBusy = "load";
    var passwordMode = button.dataset.openAccount === "password";
    var deleteMode = button.dataset.openAccount === "delete";
    var form = $(deleteMode ? "account-delete-form" : passwordMode ? "account-password-form" : "account-settings-form");
    $("account-settings-title").textContent = t(deleteMode ? "Kontua ezabatu" : passwordMode ? "Pasahitza aldatu" : "Erabiltzaile-izena aldatu");
    document.querySelectorAll("#account-settings-dialog form").forEach(function (item) {
      item.reset(); item.hidden = item !== form;
    });
    form.inert = true;
    form.querySelector('[type="submit"]').disabled = true;
    $("account-settings-error").hidden = true;
    $("account-settings-loading").textContent = t("Kargatzen...");
    $("account-settings-loading").hidden = false;
    $("account-settings-dialog").showModal();
    try {
      var result = await request({ action: deleteMode ? "account_delete_preview" : "account_get" });
      if (sequence !== accountSettingsSequence || token !== sessionToken) return;
      updateAccountUser(result.user);
      accountExpectedUsername = result.user.izena;
      $("account-settings-username").value = result.user.izena;
      if (deleteMode) {
        accountDeletionPreview = result.preview;
        renderAccountDeletionPreview();
      }
      form.querySelector('[type="submit"]').disabled = false;
    } catch (error) {
      if (sequence === accountSettingsSequence) {
        $("account-settings-error").textContent = error.message;
        $("account-settings-error").hidden = false;
      }
    } finally {
      if (sequence === accountSettingsSequence) {
        accountSettingsBusy = "";
        form.inert = false;
        $("account-settings-loading").hidden = true;
      }
    }
  });
});
$("account-settings-close").addEventListener("click", function () {
  if (accountSettingsBusy !== "save") $("account-settings-dialog").close();
});
$("account-settings-dialog").addEventListener("cancel", function (event) {
  if (accountSettingsBusy === "save") event.preventDefault();
});
$("account-settings-dialog").addEventListener("close", function () {
  accountSettingsSequence++;
  accountSettingsBusy = ""; accountExpectedUsername = "";
  accountDeletionPreview = null;
  $("account-delete-teams").replaceChildren();
  $("account-delete-username").textContent = "";
  document.querySelectorAll("#account-settings-dialog form").forEach(function (form) {
    form.reset(); form.inert = false;
  });
  $("account-settings-close").disabled = false;
  $("account-settings-confirm").setCustomValidity("");
  $("account-delete-confirmation").setCustomValidity("");
});
$("account-password-form").addEventListener("input", function () {
  $("account-settings-confirm").setCustomValidity("");
});
document.querySelectorAll("#account-settings-form,#account-password-form").forEach(function (form) {
  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (accountSettingsBusy || !accountExpectedUsername) return;
    var passwordMode = this.id === "account-password-form";
    var password = passwordMode ? $("account-settings-password").value : null;
    if (passwordMode && password !== $("account-settings-confirm").value) {
      $("account-settings-confirm").setCustomValidity(t("Pasahitz berriak ez datoz bat"));
      $("account-settings-confirm").reportValidity();
      return;
    }
    var sequence = accountSettingsSequence, sessionToken = token;
    accountSettingsBusy = "save";
    this.inert = true;
    $("account-settings-loading").textContent = t("Gordetzen...");
    $("account-settings-loading").hidden = false;
    $("account-settings-close").disabled = true;
    $("account-settings-error").hidden = true;
    try {
      var result = await request({ action: "account_update", expected_username: accountExpectedUsername,
        username: passwordMode ? accountExpectedUsername : $("account-settings-username").value,
        current_password: this.elements.current_password.value, new_password: password });
      if (sequence !== accountSettingsSequence || token !== sessionToken) return;
      updateAccountUser(result.user);
      $("account-settings-dialog").close();
      notify(t("Kontuaren aldaketak gorde dira"), "success");
    } catch (error) {
      if (sequence === accountSettingsSequence) {
        $("account-settings-error").textContent = error.message;
        $("account-settings-error").hidden = false;
        this.elements.current_password.value = "";
      }
    } finally {
      if (sequence === accountSettingsSequence) {
        accountSettingsBusy = "";
        this.inert = false;
        $("account-settings-loading").hidden = true;
        $("account-settings-close").disabled = false;
      }
    }
  });
});

$("account-delete-form").addEventListener("input", function () {
  $("account-delete-confirmation").setCustomValidity("");
});
$("account-delete-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  if (accountSettingsBusy || !accountDeletionPreview) return;
  var confirmation = $("account-delete-confirmation").value.trim();
  if (confirmation !== accountExpectedUsername) {
    $("account-delete-confirmation").setCustomValidity(t("Baieztatzeko, idatzi zure erabiltzaile-izena"));
    $("account-delete-confirmation").reportValidity();
    return;
  }
  var sequence = accountSettingsSequence, sessionToken = token;
  accountSettingsBusy = "save"; this.inert = true;
  $("account-settings-close").disabled = true;
  $("account-settings-error").hidden = true;
  $("account-settings-loading").textContent = t("Ezabatzen...");
  $("account-settings-loading").hidden = false;
  try {
    await request({ action: "account_delete", current_password: this.elements.current_password.value,
      confirmation: confirmation, preview: accountDeletionPreview });
    if (window.AppOffline) await window.AppOffline.deleteAccount().catch(function () {});
    if (sequence !== accountSettingsSequence || token !== sessionToken) return;
    try {
      localStorage.removeItem(portalModeKey());
      ["7metro-supabase-token", "7metro-username", "7metro-team-id"].forEach(function (key) { localStorage.removeItem(key); });
      teams.forEach(function (item) { localStorage.removeItem("7metro-scoreboard-" + item.id_taldea); });
    } catch (error) { /* The deleted account is already inaccessible on the server. */ }
    token = ""; user = null; userName = ""; team = null; teamId = 0;
    teams = []; tables = {}; players = []; exercises = []; sessions = []; matches = [];
    stopExerciseAnimation(); stopSessionAnimation();
    scoreboard = { home: 0, away: 0, seconds: 0, period: 0, running: false, events: [], lastTick: 0 };
    resetSessionEditor(); resetBoard();
    $("username").value = "";
    showLogin();
    notify(t("Kontua behin betiko ezabatu da"), "success");
  } catch (error) {
    if (sequence === accountSettingsSequence) {
      $("account-settings-error").textContent = error.message;
      $("account-settings-error").hidden = false;
      this.elements.current_password.value = "";
    }
  } finally {
    if (sequence === accountSettingsSequence) {
      accountSettingsBusy = ""; this.inert = false;
      $("account-settings-close").disabled = false;
      $("account-settings-loading").hidden = true;
    }
  }
});

$("create-account").addEventListener("click", async function () {
  $("new-username").value = $("username").value.trim();
  $("new-password").value = $("password").value;
  $("account-create-dialog").showModal();
});

$("account-create-close").addEventListener("click", function () {
  $("account-create-dialog").close();
});

$("account-create-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  var username = $("new-username").value.trim().toLowerCase();
  var password = $("new-password").value;
  var button = this.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await request({ action: "register", p_usuario: username, p_pasahitza: password }, true);
    var result = await request({ p_usuario: username, p_pasahitza: password, p_keep_signed_in: $("keep-signed-in").checked }, true);
    if (!result.token || !result.user) throw new Error(t("Kontua sortu da, baina ezin izan da saioa hasi"));
    token = result.token;
    user = result.user;
    saveLocal("7metro-supabase-token", token);
    saveLocal("7metro-username", user.izena);
    $("password").value = "";
    $("new-password").value = "";
    $("account-create-dialog").close();
    notify(t("Kontua sortu da eta saioa hasi duzu"), "success");
    await routeAuthenticatedSession($("login-mode").value);
  } catch (error) {
    notify(error.message, "error");
  } finally { button.disabled = false; }
});

$("open-team").addEventListener("click", async function () {
  var button = this;
  button.disabled = true;
  try { await openTeam($("team-select").value); }
  catch (error) { notify(error.message, "error"); }
  finally { button.disabled = false; }
});

$("team-select").addEventListener("change", updateTeamManagementControls);
$("rename-team").addEventListener("click", function () {
  var selected = selectedTeamForManagement();
  if (!selected || selected._role !== "owner") return notify(t("Taldearen jabeak bakarrik alda dezake izena"), "error");
  $("team-rename-name").value = selected.izena || "";
  $("team-rename-dialog").showModal();
});
$("team-rename-close").addEventListener("click", function () { $("team-rename-dialog").close(); });
$("team-rename-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  var selected = selectedTeamForManagement(), name = $("team-rename-name").value.trim();
  if (!selected || selected._role !== "owner") return notify(t("Taldearen jabeak bakarrik alda dezake izena"), "error");
  if (name.length < 2 || name.length > 100) return notify(t("Izenak 2 eta 100 karaktere artean izan behar ditu"), "error");
  var button = this.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    var result = await request({ action: "team_rename", team_id: Number(selected.id_taldea), name: name });
    var updated = result.team || Object.assign({}, selected, { izena: name });
    teams = teams.map(function (item) { return Number(item.id_taldea) === Number(updated.id_taldea) ? Object.assign({}, updated, { _role: "owner" }) : item; });
    var selectedId = String(updated.id_taldea);
    $("team-select").innerHTML = teams.map(function (item) {
      return '<option value="' + Number(item.id_taldea) + '">' + esc(item.izena) + (item._role === "owner" ? t(" · Jabea") : t(" · Kidea")) + "</option>";
    }).join("");
    $("team-select").value = selectedId;
    if (Number(teamId) === Number(updated.id_taldea)) {
      team = updated;
      renderAccountIdentity(user ? user.izena : "", updated.izena);
    }
    $("team-rename-dialog").close();
    notify(t("Taldearen izena aldatu da"), "success");
  } catch (error) { notify(error.message, "error"); }
  finally { button.disabled = false; }
});
$("delete-team").addEventListener("click", async function () {
  var selected = selectedTeamForManagement();
  if (!selected || selected._role !== "owner") return notify(t("Taldearen jabeak bakarrik ezaba dezake taldea"), "error");
  var confirmation = t("Ziur zaude '") + selected.izena + t("' taldea ezabatu nahi duzula? Ekintza honek taldeko jokalariak, entrenamenduak, partidak eta plangintza ere ezabatuko ditu.");
  if (!window.confirm(confirmation)) return;
  var button = this;
  button.disabled = true;
  try {
    await request({ action: "team_delete", team_id: Number(selected.id_taldea) });
    if (Number(teamId) === Number(selected.id_taldea)) {
      team = null; teamId = 0; localStorage.removeItem("7metro-team-id");
    }
    await loadTeams(false);
    notify(t("Taldea eta haren datuak ezabatu dira"), "success");
  } catch (error) { notify(error.message, "error"); }
  finally { button.disabled = false; }
});

$("team-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  var form = this, button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    var result = await request({ action: "team_create", name: new FormData(form).get("name") });
    team = result.team;
    teams.push(team);
    await openTeam(team.id_taldea);
    form.reset();
    notify(t("Taldea sortu da"), "success");
  } catch (error) { notify(error.message, "error"); }
  finally { button.disabled = false; }
});

var playerEditContext = null, playerEditBusy = false;
var playerEditableFields = ["izena", "abizena", "dortsala", "posizioa", "egoera", "jaiotze_data", "altuera_cm", "pisua_kg", "eskua", "telefonoa", "emaila", "oharrak"];
function openPlayerEditor(id) {
  var player = players.find(function (item) { return Number(item.id_jokalaria) === Number(id); });
  if (!player || playerEditBusy) return;
  var form = $("player-edit-form"), expected = {};
  form.innerHTML = $("player-form").innerHTML + '<p id="player-edit-error" class="notice error" role="alert" hidden></p>';
  playerEditableFields.forEach(function (key) {
    expected[key] = player[key] == null ? null : player[key];
    var input = form.elements.namedItem(key), value = player[key] == null ? "" : String(player[key]);
    if (input.tagName === "SELECT" && value && !Array.from(input.options).some(function (option) { return option.value === value; })) {
      var option = document.createElement("option"); option.value = value; option.textContent = t(value); input.appendChild(option);
    }
    input.value = value;
  });
  form.querySelector('[type="submit"]').textContent = t("Aldaketak gorde");
  playerEditContext = { id: Number(id), teamId: teamId, expected: expected };
  $("player-edit-dialog").showModal();
  $("player-edit-dialog").scrollTop = 0;
  form.elements.namedItem("izena").focus({ preventScroll: true });
}
document.addEventListener("click", function (event) {
  var button = event.target.closest("button[data-player-edit]");
  if (button) openPlayerEditor(button.dataset.playerEdit);
});
$("player-edit-close").addEventListener("click", function () {
  if (!playerEditBusy) $("player-edit-dialog").close();
});
$("player-edit-dialog").addEventListener("cancel", function (event) { if (playerEditBusy) event.preventDefault(); });
$("player-edit-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  if (!playerEditContext || playerEditBusy) return;
  var context = playerEditContext, form = this, data = Object.fromEntries(new FormData(form).entries());
  ["dortsala", "altuera_cm", "pisua_kg"].forEach(function (key) { data[key] = numberOrNull(data[key]); });
  $("player-edit-error").hidden = true;
  playerEditBusy = true; form.inert = true; $("player-edit-close").disabled = true;
  try {
    var result = await request(Object.assign({ action: "pwa_update_player", team_id: context.teamId, id: context.id, expected: context.expected }, data));
    $("player-edit-dialog").close();
    if (context.teamId === teamId) {
      players.concat(records("jokalariak")).forEach(function (player) { if (Number(player.id_jokalaria) === context.id) Object.assign(player, result.player); });
      renderPlayers(); if (window.InsightsUI) window.InsightsUI.refresh();
      notify(t("Jokalariaren datuak eguneratu dira"), "success");
    }
  } catch (error) { $("player-edit-error").textContent = error.message; $("player-edit-error").hidden = false; }
  finally { playerEditBusy = false; form.inert = false; $("player-edit-close").disabled = false; }
});

$("player-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  var form = this, button = form.querySelector('button[type="submit"]');
  var data = Object.fromEntries(new FormData(form).entries());
  ["dortsala", "altuera_cm", "pisua_kg"].forEach(function (key) { data[key] = numberOrNull(data[key]); });
  button.disabled = true;
  try {
    await request(Object.assign({ action: "pwa_create_player", team_id: teamId }, data));
    form.reset(); await refreshAll(); notify(t("Jokalaria gehitu da"), "success");
  } catch (error) { notify(error.message, "error"); }
  finally { button.disabled = false; }
});

function exerciseEditorValue() {
  return JSON.stringify([Array.from(new FormData($("exercise-form")).entries()), boardState]);
}
function exerciseEditorDirty() {
  if (exerciseEditContext) return exerciseEditorValue() !== exerciseEditContext.clean;
  var fields = new FormData($("exercise-form"));
  return ["izena", "deskribapena", "bideo_url", "jokalari_kopurua"].some(function (name) { return Boolean(String(fields.get(name) || "").trim()); }) || fields.getAll("kategoriak").length > 0 || Object.keys(boardState.posizioak).length > 0 || boardState.marrazkiak.length > 0 || boardState.animazioa.length > 0;
}
function canReplaceExerciseDraft() {
  return !exerciseEditorDirty() || confirm(t("Gorde gabeko ariketaren aldaketak baztertu nahi dituzu?"));
}
function renderExerciseEditor() {
  var editing = Boolean(exerciseEditContext);
  $("exercise-editor-title").textContent = t(editing ? "Ariketa editatu" : "Ariketa-arbela");
  $("help-text-4").textContent = t(editing ? "Aldaketak ariketa hau erabiltzen duten entrenamenduetan eta txantiloietan ere ikusiko dira." : "Sortu ariketa bat kantxan marraztuz, programako arbelean bezala.");
  $("exercise-submit").textContent = t(exerciseEditBusy === "save" ? "Gordetzen..." : editing ? "Aldaketak gorde" : "Gehitu ariketa");
  $("exercise-edit-cancel").hidden = !editing;
  $("exercise-form").inert = Boolean(exerciseEditBusy);
  $("exercise-form").setAttribute("aria-busy", String(Boolean(exerciseEditBusy)));
  document.querySelectorAll("[data-edit-exercise],[data-delete-exercise],#exercise-submit,#exercise-edit-cancel,#exercise-edit-reload").forEach(function (button) { button.disabled = Boolean(exerciseEditBusy); });
}
function resetExerciseEditor() {
  exerciseEditSequence++; exerciseEditContext = null; exerciseEditBusy = false;
  $("exercise-form").reset();
  $("exercise-category").querySelectorAll("input").forEach(function (input) { input.checked = false; });
  $("exercise-editor-error").hidden = true; $("exercise-edit-reload").hidden = true;
  resetBoard(); renderExerciseEditor();
}
async function openExerciseEditor(id) {
  if (exerciseEditBusy || !canReplaceExerciseDraft()) return;
  var sequence = ++exerciseEditSequence, sourceTeam = teamId, sourceToken = token;
  exerciseEditBusy = "load"; renderExerciseEditor();
  try {
    var result = await request({ action: "pwa_get_exercise", team_id: sourceTeam, id: Number(id) });
    if (sequence !== exerciseEditSequence || sourceTeam !== teamId || sourceToken !== token) return;
    closeBoardFullscreen(); stopBoardAnimation(); stopExerciseAnimation();
    var exercise = result.exercise, form = $("exercise-form");
    form.reset();
    ["izena", "deskribapena", "jokalari_kopurua", "bideo_url"].forEach(function (name) { form.elements.namedItem(name).value = exercise[name] == null ? "" : exercise[name]; });
    (result.categories || []).forEach(function (category) {
      tables.kategoriak = records("kategoriak").filter(function (row) { return Number(row.id_kategoria) !== Number(category.id_kategoria); }).concat([category]);
    });
    renderExerciseCategories();
    var selected = (result.categories || []).map(function (category) { return normalizeCategoryName(category.izena); });
    $("exercise-category").querySelectorAll("input").forEach(function (input) { input.checked = selected.includes(normalizeCategoryName(input.value)); });
    boardState = parseBoardData(exercise.arbela_datuak) || { fondo: "Zelaia", posizioak: {}, marrazkiak: [], animazioa: [] };
    boardFrameIndex = -1; boardSelection = null; boardPointer = null; boardCurve = 0;
    $("board-background").value = boardState.fondo;
    exerciseEditContext = { id: Number(id), team: sourceTeam, snapshot: result.snapshot, rawBoard: exercise.arbela_datuak, boardBaseline: JSON.stringify(boardState) };
    $("exercise-editor-error").hidden = true; $("exercise-edit-reload").hidden = true;
    updateBoardAnimationControls(); redrawBoard();
    exerciseEditContext.clean = exerciseEditorValue();
    exerciseEditBusy = false; renderExerciseEditor();
    selectSection("v-board");
    form.scrollIntoView({ behavior: "instant", block: "start" }); form.elements.namedItem("izena").focus({ preventScroll: true });
  } catch (error) { if (sequence === exerciseEditSequence && sourceToken === token) notify(error.message, "error"); }
  finally { if (sequence === exerciseEditSequence) { exerciseEditBusy = false; renderExerciseEditor(); } }
}
$("exercise-edit-cancel").addEventListener("click", function () { if (!exerciseEditBusy && canReplaceExerciseDraft()) resetExerciseEditor(); });
$("exercise-edit-reload").addEventListener("click", function () { if (exerciseEditContext) openExerciseEditor(exerciseEditContext.id); });
$("exercise-form").addEventListener("submit", async function (event) {
  event.preventDefault(); if (exerciseEditBusy) return;
  var form = this, context = exerciseEditContext, sourceTeam = teamId, sourceToken = token, sequence = exerciseEditSequence;
  var data = Object.fromEntries(new FormData(form).entries());
  data.kategoriak = new FormData(form).getAll("kategoriak");
  data.kategoria = data.kategoriak[0] || "";
  data.jokalari_kopurua = numberOrNull(data.jokalari_kopurua);
  stopBoardAnimation(); boardState.fondo = $("board-background").value;
  var untouched = context && context.boardBaseline === JSON.stringify(boardState);
  if (!untouched) prepareBoardForSave();
  data.arbela_datuak = untouched ? context.rawBoard : JSON.stringify(boardState);
  exerciseEditBusy = "save"; renderExerciseEditor();
  $("exercise-editor-error").hidden = true; $("exercise-edit-reload").hidden = true;
  try {
    await request(Object.assign({ action: context ? "pwa_update_exercise" : "pwa_create_exercise", team_id: sourceTeam }, data, context ? { id: context.id, snapshot: context.snapshot } : {}));
    if (sequence !== exerciseEditSequence || sourceTeam !== teamId || sourceToken !== token) return;
    resetExerciseEditor();
    var refreshError = null; try { await refreshAll(); } catch (error) { refreshError = error; }
    notify(refreshError ? t("Ariketa gordeta dago, baina zerrenda ezin izan da birkargatu") : t(context ? "Ariketa eguneratu da" : "Ariketa gehitu da"), refreshError ? "error" : "success");
  } catch (error) {
    if (sequence === exerciseEditSequence && sourceToken === token) {
      $("exercise-editor-error").textContent = error.message; $("exercise-editor-error").hidden = false;
      $("exercise-edit-reload").hidden = !context || error.status !== 409;
    }
  } finally { if (sequence === exerciseEditSequence) { exerciseEditBusy = false; renderExerciseEditor(); } }
});

$("exercise-category-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  var form = this, button = form.querySelector('button[type="submit"]');
  var name = $("new-exercise-category").value.trim();
  if (!name) return;
  button.disabled = true;
  try {
    await request({ action: "pwa_create_category", team_id: teamId, izena: name });
    form.reset();
    await refreshAll();
    $("exercise-category").querySelectorAll("input").forEach(function (input) {
      if (normalizeCategoryName(input.value) === normalizeCategoryName(name)) input.checked = true;
    });
    notify('"' + name + t("\" kategoria sortu da"), "success");
  } catch (error) { notify(error.message, "error"); }
  finally { button.disabled = false; }
});

var boardPageOverflow = "";

function setBoardMenu(open) {
  var entering = open && !$("board-options").classList.contains("is-open");
  $("board-options").classList.toggle("is-open", open);
  $("board-menu-toggle").setAttribute("aria-expanded", String(open));
  if (entering && window.AppMotion) window.AppMotion.enter($("board-options"), -6);
}

function closeBoardFullscreen() {
  if ($("board-fullscreen-dialog").open) $("board-fullscreen-dialog").close();
}

$("board-fullscreen-open").addEventListener("click", function () {
  var dialog = $("board-fullscreen-dialog");
  if (dialog.open) return;
  boardPageOverflow = document.body.style.overflow;
  boardPointer = null;
  setBoardMenu(false);
  dialog.appendChild($("board-editor"));
  dialog.appendChild($("toast"));
  dialog.showModal();
  document.body.style.overflow = "hidden";
  redrawBoard();
  revealBoardThumbnail(boardFrameIndex);
});
$("board-fullscreen-close").addEventListener("click", closeBoardFullscreen);
$("board-menu-toggle").addEventListener("click", function () {
  setBoardMenu(this.getAttribute("aria-expanded") !== "true");
});
$("board-fullscreen-dialog").addEventListener("cancel", function (event) {
  if ($("board-options").classList.contains("is-open")) {
    event.preventDefault();
    setBoardMenu(false);
    $("board-menu-toggle").focus();
  }
});
$("board-fullscreen-dialog").addEventListener("close", function () {
  stopBoardAnimation();
  boardPointer = null;
  setBoardMenu(false);
  $("board-fullscreen-open").after($("board-editor"));
  $("loading-indicator").before($("toast"));
  document.body.style.overflow = boardPageOverflow;
  redrawBoard();
  if ($("v-board").classList.contains("on")) $("board-fullscreen-open").focus();
});
$("board-options").addEventListener("click", function (event) {
  if (event.target.closest(".board-tools button") && $("board-fullscreen-dialog").open) {
    setBoardMenu(false);
    $("board-menu-toggle").focus();
  }
});

document.querySelectorAll("[data-board-tool]").forEach(function (button) {
  button.addEventListener("click", function () {
    boardTool = button.dataset.boardTool;
    document.querySelectorAll("[data-board-tool]").forEach(function (item) {
      item.setAttribute("aria-pressed", String(item === button));
    });
    $("exercise-board").style.cursor = boardTool === "move" ? "grab" : "crosshair";
  });
});
$("board-background").addEventListener("change", function () {
  boardState.fondo = this.value;
  redrawBoard();
  updateBoardAnimationControls();
});
$("exercise-board").addEventListener("pointerdown", boardPointerDown);
$("exercise-board").addEventListener("pointermove", boardPointerMove);
$("exercise-board").addEventListener("pointerup", boardPointerUp);
$("exercise-board").addEventListener("pointercancel", function () { boardPointer = null; redrawBoard(); });
$("board-delete").addEventListener("click", function () {
  if (!boardSelection) return notify(t("Aukeratu ezabatu nahi duzun elementua"), "error");
  if (boardSelection.kind === "token") delete boardState.posizioak[boardSelection.tag];
  else boardState.marrazkiak.splice(boardSelection.index, 1);
  boardSelection = null;
  redrawBoard();
});
$("board-clear").addEventListener("click", function () {
  if (!Object.keys(boardState.posizioak).length && !boardState.marrazkiak.length && !boardState.animazioa.length) return;
  if (!confirm(t("Arbel guztia garbitu nahi duzu?"))) return;
  resetBoard();
});
function addBoardFrame(quiet) {
  stopBoardAnimation();
  boardState.animazioa.push(captureBoardFrame());
  boardFrameIndex = boardState.animazioa.length - 1;
  document.querySelector('[data-board-tool="move"]').click();
  updateBoardAnimationControls();
  revealBoardThumbnail(boardFrameIndex);
  $("board-quick-status").textContent = (boardFrameIndex + 1) + t(". pausoa");
  if (!quiet) notify((boardFrameIndex + 1) + t(". pausoa gehitu da. Mugitu elementuak hurrengo pausorako."), "success");
}
$("board-frame-add").addEventListener("click", function () { addBoardFrame(false); });
$("board-quick-frame-add").addEventListener("click", function () {
  addBoardFrame(true);
  this.focus({ preventScroll: true });
});
function selectBoardFrame(index) {
  if (!Number.isInteger(index) || index < -1 || index >= boardState.animazioa.length) return;
  stopBoardAnimation();
  boardFrameIndex = index;
  if (boardFrameIndex >= 0) {
    var state = animationFrameState(boardState.animazioa[boardFrameIndex], boardState.fondo);
    boardState.posizioak = JSON.parse(JSON.stringify(state.posizioak));
    boardState.marrazkiak = JSON.parse(JSON.stringify(state.marrazkiak));
    boardSelection = null;
    document.querySelector('[data-board-tool="move"]').click();
  }
  updateBoardAnimationControls();
  redrawBoard();
}
$("board-frames").addEventListener("change", function () { selectBoardFrame(Number(this.value)); });
$("board-frame-thumbnails").addEventListener("click", function (event) {
  var button = event.target.closest("[data-board-frame]");
  if (!button) return;
  var index = Number(button.dataset.boardFrame);
  selectBoardFrame(index);
  var selected = this.querySelector('[data-board-frame="' + index + '"]');
  if (selected) selected.focus({ preventScroll: true });
});
function updateBoardFrame() {
  stopBoardAnimation();
  if (boardFrameIndex < 0) return;
  boardState.animazioa[boardFrameIndex] = captureBoardFrame();
  updateBoardAnimationControls();
  $("board-quick-status").textContent = (boardFrameIndex + 1) + t(". pausoa") + ": " + t("Pausoa eguneratu da");
  notify(t("Pausoa eguneratu da"), "success");
}
$("board-frame-update").addEventListener("click", updateBoardFrame);
$("board-quick-frame-update").addEventListener("click", function () {
  updateBoardFrame();
  this.focus({ preventScroll: true });
});
function deleteBoardFrame() {
  stopBoardAnimation();
  if (boardFrameIndex < 0) return;
  var index = boardFrameIndex;
  boardState.animazioa.splice(index, 1);
  selectBoardFrame(Math.min(index, boardState.animazioa.length - 1));
  revealBoardThumbnail(boardFrameIndex);
}
$("board-frame-delete").addEventListener("click", deleteBoardFrame);
$("board-quick-frame-delete").addEventListener("click", function () {
  deleteBoardFrame();
  var target = this.disabled ? $("board-quick-frame-add") : this;
  target.focus({ preventScroll: true });
});
$("board-animation-play").addEventListener("click", playBoardAnimation);
$("board-quick-play").addEventListener("click", playBoardAnimation);
updateBoardAnimationControls();
loadBoardBackgrounds();
redrawBoard();


document.querySelectorAll("[data-plan-new]").forEach(function (button) {
  button.addEventListener("click", function () {
    if (!$("plan-create-date").reportValidity()) return;
    openPlanForm(button.dataset.planNew, null); closePlanningOptions();
  });
});

function closePlanningOptions() {
  if (window.AppMotion) window.AppMotion.reveal($("plan-create-options"), false, true);
  else $("plan-create-options").hidden = true;
  $("plan-create-toggle").setAttribute("aria-expanded", "false");
}
$("plan-create-toggle").addEventListener("click", function () {
  var panel = $("plan-create-options");
  var open = window.AppMotion ? !window.AppMotion.isOpen(panel) : panel.hidden;
  if (window.AppMotion) window.AppMotion.reveal(panel, open);
  else panel.hidden = !open;
  this.setAttribute("aria-expanded", String(open));
});
$("plan-create-options").addEventListener("keydown", function (event) {
  if (event.key === "Escape") { closePlanningOptions(); $("plan-create-toggle").focus(); }
});

function syncPlanningSelectedDay() {
  var selected = $("plan-create-date").value;
  document.querySelectorAll("[data-plan-day]").forEach(function (day) {
    day.classList.toggle("selected", day.dataset.planDay === selected);
    day.querySelector("[data-plan-select-day]").setAttribute("aria-pressed", String(day.dataset.planDay === selected));
  });
}
$("plan-create-date").addEventListener("change", syncPlanningSelectedDay);

function planningCreationDate() {
  var input = $("plan-create-date");
  if (!input.reportValidity()) return null;
  return input.value + "T" + localDateTime().slice(11, 16);
}
$("plan-create-session").addEventListener("click", function () {
  var date = planningCreationDate();
  if (!date || sessionEditorBusy || !canReplaceSessionDraft()) return;
  resetSessionEditor();
  $("session-date").value = date;
  sessionCleanDraft = sessionDraftValue();
  showSessionEditor();
});
$("plan-create-match").addEventListener("click", function () {
  var date = planningCreationDate();
  if (!date) return;
  if (($("match-opponent").value.trim() || $("match-score-home").value || $("match-score-away").value) &&
      !window.confirm(t("Gorde gabeko partida ordeztu nahi duzu?"))) return;
  $("match-form").reset();
  $("match-date").value = date;
  selectSection("v-matches");
  $("match-create").click();
});

$("plan-prev").addEventListener("click", function () { stepPlanMonth(-1); });
$("plan-next").addEventListener("click", function () { stepPlanMonth(1); });
$("plan-today").addEventListener("click", function () {
  planMonth = new Date();
  planMonth.setDate(1);
  $("plan-create-date").value = planKey(new Date());
  renderPlanning();
});

$("plan-grid").addEventListener("click", function (event) {
  var micro = event.target.closest("[data-plan-micro]");
  if (micro) { openPlanForm("micro", micro.dataset.planMicro); return; }
  var macro = event.target.closest("[data-plan-macro]");
  if (macro) { openPlanForm("macro", macro.dataset.planMacro); return; }
  if (event.target.closest(".plan-event")) return;
  var day = event.target.closest("[data-plan-day]");
  if (day) {
    $("plan-create-date").value = day.dataset.planDay;
    syncPlanningSelectedDay();
  }
});

$("plan-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  var button = $("plan-form").querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  try {
    await submitPlanForm();
    var message = planFormContext && planFormContext.kind === "macro"
      ? t("Makrozikloa gorde da") : t("Mikrozikloa gorde da");
    closePlanForm();
    await refreshAll();
    notify(message, "success");
  } catch (error) { notify(error.message, "error"); }
  finally { if (button) button.disabled = false; }
});

$("plan-modal").addEventListener("click", async function (event) {
  if (event.target === $("plan-modal") || event.target.closest("[data-plan-cancel]")) {
    closePlanForm();
    return;
  }
  var remove = event.target.closest("[data-plan-delete]");
  if (remove) {
    var isMacro = planFormContext && planFormContext.kind === "macro";
    if (!confirm(isMacro ? t("Makrozikloa ezabatu nahi duzu?") : t("Mikrozikloa ezabatu nahi duzu?"))) return;
    remove.disabled = true;
    try {
      await deletePlanRecord();
      closePlanForm();
      await refreshAll();
      notify(t("Erregistroa ezabatu da"), "success");
    } catch (error) { notify(error.message, "error"); }
    finally { remove.disabled = false; }
  }
});
$("calendar-cup-modal").addEventListener("click", function (event) {
  if (event.target === this) this.classList.add("hidden");
});

$("session-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  if (sessionEditorBusy) return;
  var mode = sessionEditor.mode, source = sessionEditor.source, sourceTeam = teamId;
  if (!sessionEditor.operationId) sessionEditor.operationId = crypto.randomUUID();
  var exerciseList = sessionSelection.map(function (entry) {
    return { is_separator: Boolean(entry.is_separator), id_ariketa: entry.is_separator ? null : Number(entry.id_ariketa),
      iraupena_minutuak: Number(entry.iraupena_minutuak) || 0, taldea: entry.taldea || null,
      aldaerak: entry.aldaerak || null, paraleloa: Number(entry.paraleloa) ? 1 : 0 };
  });
  var payload = {
    operation_id: sessionEditor.operationId,
    action: mode === "edit" ? "pwa_update_session" : mode === "duplicate" ? "pwa_duplicate_session" : "pwa_create_session",
    team_id: sourceTeam, data_ordua: $("session-date").value, lekua: $("session-place").value,
    helburu_taktikoa: $("session-goal").value, id_mikroziklo: numberOrNull($("session-micro").value),
    iraupena_minutuak: Number($("session-total-minutes").value),
    balorazio_irizpideak: window.SessionRatings ? window.SessionRatings.criteria() : [], exercises: exerciseList
  };
  if (sessionEditor.templateId && mode === "create") payload.template_id = sessionEditor.templateId;
  if (source) { payload.id = Number(source.id_saio); payload.source_id = Number(source.id_saio); payload.snapshot = sessionEditor.snapshot; }
  sessionEditorBusy = "save"; renderSessionEditor();
  try {
    if (window.AppOffline) await window.AppOffline.saveDraft(true);
    var result = await request(payload);
    if (sourceTeam !== teamId) return;
    if (window.AppOffline) await window.AppOffline.clearDraft();
    resetSessionEditor();
    if (result.queued) {
      $("session-create-panel").open = false;
      notify(t("Entrenamendua gailuan gordeta dago. Konexioa itzultzean bidaliko da."), "success");
      return;
    }
    var refreshError = null;
    try { await refreshAll(); } catch (error) { refreshError = error; }
    if (mode !== "create") {
      cacheSessionSource(result); renderSessions(); renderCycles(); renderDashboard();
      renderSavedSession(result.id); $("session-create-panel").open = false; selectSection("v-session-detail");
    }
    notify(refreshError ? t("Entrenamendua gordeta dago, baina zerrenda ezin izan da birkargatu") :
      mode === "edit" ? t("Entrenamendua eguneratu da") : mode === "duplicate" ? t("Entrenamendua bikoiztu da") : t("Entrenamendua gorde da"), refreshError ? "error" : "success");
  } catch (error) { notify(error.message, "error"); }
  finally { sessionEditorBusy = false; renderSessionEditor(); }
});

$("session-cancel").addEventListener("click", function () {
  if (sessionEditorBusy || !canReplaceSessionDraft()) return;
  if (window.AppOffline) window.AppOffline.clearDraft();
  var source = sessionEditor.source;
  resetSessionEditor(); $("session-create-panel").open = false;
  if (source && renderSavedSession(source.id_saio)) selectSection("v-session-detail");
});

$("session-library").addEventListener("click", function (event) {
  var add = event.target.closest("[data-session-add]");
  if (add) { addSessionExercise(add.dataset.sessionAdd); return; }
  var view = event.target.closest("[data-session-view]");
  if (view) openSessionExercisePreview(view.dataset.sessionView);
});

$("session-preview-play").addEventListener("click", function () {
  var canvas = $("session-preview-canvas"), id = Number(this.dataset.exerciseId);
  if (previewAnimation && previewAnimation.button === this) stopExerciseAnimation();
  else playExerciseAnimation(id, canvas, this);
});
$("session-preview-close").addEventListener("click", function () {
  closeSessionExercisePreview();
});
$("session-preview-dialog").addEventListener("click", function (event) {
  if (event.target === this) this.close();
});
$("session-preview-dialog").addEventListener("close", function () {
  if (previewAnimation && previewAnimation.canvas === $("session-preview-canvas")) stopExerciseAnimation();
});

$("session-selected").addEventListener("click", function (event) {
  var removeGroup = event.target.closest("[data-session-remove-group]");
  if (removeGroup) { removeSessionGroup(removeGroup.dataset.sessionRemoveGroup); return; }
  var remove = event.target.closest("[data-session-remove]");
  if (remove) removeSessionExercise(remove.dataset.sessionRemove);
});

$("session-selected").addEventListener("input", function (event) {
  var notes = event.target.closest("[data-session-notes]");
  if (!notes) return;
  var entry = sessionSelection.find(function (item) {
    return !item.is_separator && sessionEntryKey(item) === Number(notes.dataset.sessionNotes);
  });
  if (entry) entry.aldaerak = notes.value;
});

$("session-selected").addEventListener("pointerdown", function (event) {
  var handle = event.target.closest("[data-session-drag-handle]");
  if (!handle || (event.button !== undefined && event.button !== 0)) return;
  var row = handle.closest("[data-session-drop-exercise], [data-session-drop-group]");
  if (!row) return;
  sessionDragState = { type: row.hasAttribute("data-session-drop-group") ? "group" : "exercise",
    id: row.dataset.sessionDropGroup || Number(row.dataset.sessionDropExercise), row: row, pointerId: event.pointerId,
    startX: event.clientX, startY: event.clientY, active: false, target: null };
  try { handle.setPointerCapture(event.pointerId); } catch (error) { /* pointer capture is optional */ }
});

$("session-selected").addEventListener("pointermove", function (event) {
  if (!sessionDragState || event.pointerId !== sessionDragState.pointerId) return;
  if (!sessionDragState.active && Math.hypot(event.clientX - sessionDragState.startX, event.clientY - sessionDragState.startY) < 7) return;
  sessionDragState.active = true;
  sessionDragState.row.classList.add("is-dragging");
  this.querySelectorAll(".session-drop-before,.session-drop-after").forEach(function (item) {
    item.classList.remove("session-drop-before", "session-drop-after");
  });
  var hovered = document.elementFromPoint(event.clientX, event.clientY);
  var target = hovered && hovered.closest("[data-session-drop-exercise], [data-session-drop-group]");
  if (!target || !this.contains(target)) { sessionDragState.target = null; return; }
  if (target === sessionDragState.row) {
    sessionDragState.target = null; return;
  }
  if (target.dataset.sessionDropGroup) {
    var groupRect = target.getBoundingClientRect();
    var afterGroup = sessionDragState.type === "exercise" || event.clientY > groupRect.top + groupRect.height / 2;
    target.classList.add(afterGroup ? "session-drop-after" : "session-drop-before");
    sessionDragState.target = { type: "group", id: target.dataset.sessionDropGroup, after: afterGroup };
    return;
  }
  var rect = target.getBoundingClientRect();
  var after = event.clientY > rect.top + rect.height / 2;
  target.classList.add(after ? "session-drop-after" : "session-drop-before");
  sessionDragState.target = { type: "exercise", id: Number(target.dataset.sessionDropExercise), after: after };
});

function finishSessionDrag(event) {
  if (!sessionDragState || event.pointerId !== sessionDragState.pointerId) return;
  var drag = sessionDragState;
  sessionDragState = null;
  $("session-selected").querySelectorAll(".session-drop-before,.session-drop-after,.is-dragging").forEach(function (item) {
    item.classList.remove("session-drop-before", "session-drop-after", "is-dragging");
  });
  if (drag.active && drag.target) {
    if (drag.type === "group") dropSessionGroup(drag.id, drag.target);
    else dropSessionExercise(drag.id, drag.target);
  }
}

$("session-selected").addEventListener("pointerup", finishSessionDrag);
$("session-selected").addEventListener("pointercancel", function (event) {
  if (!sessionDragState || event.pointerId !== sessionDragState.pointerId) return;
  sessionDragState = null;
  this.querySelectorAll(".session-drop-before,.session-drop-after,.is-dragging").forEach(function (item) {
    item.classList.remove("session-drop-before", "session-drop-after", "is-dragging");
  });
});

$("session-group-preset").addEventListener("change", function () {
  $("session-group-custom").classList.toggle("hidden", this.value !== "__custom");
  if (this.value === "__custom") $("session-group-custom").focus();
});

$("session-add-group").addEventListener("click", function () {
  var preset = $("session-group-preset").value;
  var name = preset === "__custom" ? $("session-group-custom").value : preset;
  addSessionGroup(name);
  if (preset === "__custom" && String(name || "").trim()) $("session-group-custom").value = "";
});

$("session-clear-group").addEventListener("click", function () {
  activeSessionGroup = null;
  renderSessionPicker();
});

$("session-selected").addEventListener("change", function (event) {
  if (event.target.matches("[data-session-parallel]")) {
    var key = Number(event.target.dataset.sessionParallel);
    var entry = sessionSelection.find(function (row) { return !row.is_separator && sessionEntryKey(row) === key; });
    if (entry) entry.paraleloa = event.target.checked ? 1 : 0;
    renderSessionPicker();
    var checkbox = $("session-selected").querySelector('[data-session-parallel="' + key + '"]');
    if (checkbox) checkbox.focus({ preventScroll: true });
  }
  if (event.target.matches("[data-session-minutes]")) {
    setSessionMinutes(event.target.dataset.sessionMinutes, event.target.value);
    event.target.value = sessionSelection.find(function (entry) {
      return !entry.is_separator && sessionEntryKey(entry) === Number(event.target.dataset.sessionMinutes);
    }).iraupena_minutuak;
    renderSessionPicker();
  }
});

$("session-selected").addEventListener("keydown", function (event) {
  if (event.key === "Enter" && event.target.matches("[data-session-minutes]")) {
    event.preventDefault();
    event.target.blur();
  }
});

$("session-category").addEventListener("change", function () {
  sessionCategoryFilter = this.value;
  renderSessionPicker();
});

$("session-total-minutes").addEventListener("input", updateSessionTimeBar);

$("session-prev").addEventListener("click", function () {
  if (sessionView.index > 0) { sessionView.index--; renderSessionBoard(); }
});

$("session-next").addEventListener("click", function () {
  if (sessionView.index < sessionView.ids.length - 1) { sessionView.index++; renderSessionBoard(); }
});

$("session-play").addEventListener("click", function () {
  if (sessionView.raf) stopSessionAnimation(); else playSessionAnimation();
});

$("session-back").addEventListener("click", function () {
  stopSessionAnimation();
  selectSection(sessionViewReturn);
});

$("match-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  var form = this, button = form.querySelector('button[type="submit"]');
  var score = [$("match-score-home").value, $("match-score-away").value].map(function (value) {
    return value.trim() === "" ? 0 : Number(value);
  });
  if (score.some(function (value) { return !Number.isInteger(value) || value < 0 || value > 999; })) {
    return notify(t("Golak 0 eta 999 arteko zenbaki osoak izan behar dira"), "error");
  }
  var stats = players.filter(function (player) {
    var checkbox = form.querySelector('[data-match-played="' + player.id_jokalaria + '"]');
    return checkbox && checkbox.checked;
  }).map(function (player) {
    var row = { id_jokalaria: Number(player.id_jokalaria) };
    form.querySelectorAll('[data-player="' + player.id_jokalaria + '"]').forEach(function (input) {
      row[input.dataset.stat] = Number(input.value);
    });
    row.jaurtiketak = Math.max(row.jaurtiketak || 0, row.golak || 0);
    var shotsInput = form.querySelector('[data-stat="jaurtiketak"][data-player="' + player.id_jokalaria + '"]');
    if (shotsInput) shotsInput.value = String(row.jaurtiketak);
    return row;
  });
  button.disabled = true;
  try {
    var result = await request({
      action: "pwa_create_match", team_id: teamId,
      data_ordua: $("match-date").value, aurkaria: $("match-opponent").value.trim(),
      lekua: $("match-place").value, emaitza_geurea: score[0],
      emaitza_aurkaria: score[1], stats: stats
    });
    form.reset(); $("match-date").value = localDateTime();
    matchPlayersTeam = 0; renderPlayers();
    if (result.queued) notify(t("Partida gailuan gordeta dago. Konexioa itzultzean bidaliko da."), "success");
    else { await refreshAll(); notify(t("Partida gorde da"), "success"); }
  } catch (error) { notify(error.message, "error"); }
  finally { button.disabled = false; }
});

$("match-detail").addEventListener("submit", async function (event) {
  var form = event.target;
  if (!form.matches("#match-edit-form")) return;
  event.preventDefault();
  var button = form.querySelector('button[type="submit"]');
  var score = ["home", "away"].map(function (side) {
    return Number(form.querySelector('[data-match-score="' + side + '"]').value);
  });
  if (score.some(function (value) { return !Number.isInteger(value) || value < 0 || value > 999; })) {
    return notify(t("Emaitza 0 eta 999 arteko zenbaki osoz osatu behar da"), "error");
  }
  var stats = players.map(function (player) {
    var row = { id_jokalaria: Number(player.id_jokalaria) };
    var played = form.querySelector('[data-edit-played="' + player.id_jokalaria + '"]');
    row.jokatu = Boolean(played && played.checked);
    form.querySelectorAll('[data-edit-player="' + player.id_jokalaria + '"]').forEach(function (input) {
      row[input.dataset.editStat] = input.disabled ? 0 : Number(input.value);
    });
    if (row.jokatu) {
      row.jaurtiketak = Math.max(row.jaurtiketak || 0, row.golak || 0);
      var shotsInput = form.querySelector('[data-edit-stat="jaurtiketak"][data-edit-player="' + player.id_jokalaria + '"]');
      if (shotsInput) shotsInput.value = String(row.jaurtiketak);
    }
    return row;
  });
  button.disabled = true;
  try {
    await request({
      action: "pwa_update_match", team_id: teamId,
      id: Number(form.dataset.matchEditId),
      emaitza_geurea: score[0], emaitza_aurkaria: score[1], stats: stats,
      lekua: form.elements.lekua.value
    });
    await refreshAll();
    $("match-detail").classList.add("hidden");
    notify(t("Aldaketak gordeta"), "success");
  } catch (error) { notify(error.message, "error"); }
  finally { button.disabled = false; }
});

$("match-detail").addEventListener("change", function (event) {
  var checkbox = event.target;
  if (!checkbox.matches("[data-edit-played]")) return;
  var playerId = checkbox.dataset.editPlayed;
  this.querySelectorAll('[data-edit-player="' + playerId + '"]').forEach(function (input) {
    input.disabled = !checkbox.checked;
  });
});

$("score-save-match").addEventListener("click", async function () {
  var button = this;
  var sourceBoard = scoreboard, sourceTeam = teamId, sourceUser = user && user.id_erabiltzailea;
  if (scoreIsLocked()) return notify(t("Markagailu hau gordeta dago. Berrabiarazi beste partida bat gordetzeko."), "error");
  if (!token || !teamId) return notify(t("Hasi saioa eta aukeratu taldea partida gordetzeko"), "error");
  var opponent = $("score-away-name").value.trim();
  var date = $("score-save-date").value;
  if (!date || !opponent) {
    $("score-save-status").textContent = t("Errorea: bete data eta aurkariaren izena.");
    return notify(t("Data eta aurkariaren izena bete behar dira"), "error");
  }
  if (scoreNeedsRoster()) { scoreOpenRoster(function () { button.click(); }); return; }
  var homeName = $("score-home-name").value.trim() || "7metro";
  var statsByPlayer = {};
  scoreSelectedPlayers().forEach(function (player) {
    var id = Number(player.id_jokalaria);
    statsByPlayer[id] = { id_jokalaria: id, golak: 0, jaurtiketak: 0 };
  });
  scoreboard.events.forEach(function (entry) {
    var side = entry.side || (entry.team === homeName ? "home" : "away");
    var playerId = Number(entry.playerId) || 0;
    if (side !== "home" || !playerId) return;
    var row = statsByPlayer[playerId] || (statsByPlayer[playerId] = { id_jokalaria: playerId, golak: 0, jaurtiketak: 0 });
    if (scoreIsSanction(entry.type)) {
      var field = entry.type === "2min" ? "two_min" : entry.type;
      row[field] = (row[field] || 0) + 1;
    }
    if (entry.type === "gol" || entry.type === "penalti_gol") row.golak++;
    if (["gol", "jaurtiketa", "penalti_gol", "penalti_jaurtiketa"].indexOf(entry.type) !== -1) row.jaurtiketak++;
  });
  var periodMinutes = Math.max(1, Number($("score-minutes").value) || 30);
  var periodSeconds = periodMinutes * 60;
  var savedShots = scoreboard.events.filter(function (entry) { return entry.shot_from && entry.shot_to; }).map(function (entry) {
    var elapsed = $("score-mode").value === "countdown" ? periodSeconds - Number(entry.seconds || 0) : Number(entry.seconds || 0);
    return {
      id_jokalaria: entry.side === "away" ? null : Number(entry.playerId) || null,
      minutua: Math.max(0, (Math.max(1, Number(entry.period) || 1) - 1) * periodMinutes + Math.floor(Math.max(0, elapsed) / 60)),
      mota: entry.type, taldea: entry.side === "away" ? "aurkaria" : "geurea",
      jatorri_x: entry.shot_from[0], jatorri_y: entry.shot_from[1],
      helburu_x: entry.shot_to[0], helburu_y: entry.shot_to[1]
    };
  });
  var eventRecords = scoreboard.events.filter(function (entry) { return scoreIsShot(entry.type) || scoreIsSanction(entry.type); }).map(function (entry) {
    var elapsed = $("score-mode").value === "countdown" ? periodSeconds - Number(entry.seconds || 0) : Number(entry.seconds || 0);
    return { type: entry.type, taldea: entry.side === "away" ? "aurkaria" : "geurea",
      player_id: entry.side === "away" ? null : Number(entry.playerId) || null, player_label: entry.player || "",
      minute: Math.max(0, (Math.max(1, Number(entry.period) || 1) - 1) * periodMinutes + Math.floor(Math.max(0, elapsed) / 60)),
      aurkaria: entry.side === "away" ? entry.aurkaria || null : null,
      shot_from: entry.shot_from || null, shot_to: entry.shot_to || null };
  });
  if (!scoreboard.operationId) scoreboard.operationId = crypto.randomUUID();
  scoreSave();
  scoreSaving = true; scoreRender();
  var result;
  try {
    result = await request({
      action: "pwa_create_match", team_id: teamId, data_ordua: date, aurkaria: opponent,
      operation_id: scoreboard.operationId,
      lekua: $("score-save-venue").value, emaitza_geurea: scoreboard.home,
      emaitza_aurkaria: scoreboard.away, stats: Object.keys(statsByPlayer).map(function (id) { return statsByPlayer[id]; }),
      shots: savedShots, event_records: eventRecords
    });
  } catch (error) {
    if (scoreboard !== sourceBoard || teamId !== sourceTeam || !user || user.id_erabiltzailea !== sourceUser) return;
    $("score-save-status").textContent = t("Errorea: ") + error.message;
    notify(error.message, "error");
    scoreSaving = false; scoreRender();
    return;
  }
  if (scoreboard !== sourceBoard || teamId !== sourceTeam || !user || user.id_erabiltzailea !== sourceUser) return;
  if (result.queued) {
    scoreboard.pendingOperationId = result.operation_id;
    scoreboard.running = false; clearInterval(scoreTimer); scoreSaving = false;
    scoreSave(); scoreRender();
    $("score-save-status").textContent = t("Gailuan gordeta. Sinkronizatzeko zain.");
    notify(t("Partida gailuan gordeta dago. Konexioa itzultzean bidaliko da."), "success");
    return;
  }
  scoreboard.savedMatchId = Number(result.id) || true;
  delete scoreboard.pendingOperationId;
  scoreboard.savedMatchStats = Object.keys(statsByPlayer).map(function (id) { return statsByPlayer[id]; });
  scoreboard.savedMatchShots = savedShots;
  scoreboard.savedMatchSnapshot = {
    id_partida: Number(result.id), data_ordua: date, aurkaria: opponent, lekua: $("score-save-venue").value,
    emaitza_geurea: scoreboard.home, emaitza_aurkaria: scoreboard.away,
    estatistika_aurreratuak: JSON.stringify({ event_records: eventRecords })
  };
  scoreboard.running = false; clearInterval(scoreTimer); scoreSaving = false;
  scoreSave(); scoreRender();
  $("score-save-status").textContent = t("Gordeta · ") + opponent + " · " + scoreboard.home + "–" + scoreboard.away;
  button.textContent = t("Partida gordeta");
  notify(t("Partida markagailutik gorde da"), "success");
  try { await refreshAll(); }
  catch (error) { notify(t("Partida gordeta dago, baina historiala ezin izan da birkargatu: ") + error.message, "error"); }
});

function ensureMatchStats(matchId) {
  var selected = matches.find(function (match) { return Number(match.id_partida) === Number(matchId); });
  if (!selected && scoreboard.savedMatchSnapshot && Number(scoreboard.savedMatchSnapshot.id_partida) === Number(matchId)) {
    selected = scoreboard.savedMatchSnapshot;
    matches.push(selected);
    // The create request succeeded even if the subsequent snapshot refresh failed.
    var id = Number(selected.id_partida);
    tables.partida_jokalariak = records("partida_jokalariak").filter(function (row) { return Number(row.id_partida) !== id; }).concat((scoreboard.savedMatchStats || []).map(function (row) { return Object.assign({}, row, { id_partida: id }); }));
    tables.partidu_jaurtiketak = records("partidu_jaurtiketak").filter(function (row) { return Number(row.id_partida) !== id; }).concat((scoreboard.savedMatchShots || []).map(function (row) { return Object.assign({}, row, { id_partida: id }); }));
    var sanctions = [];
    (scoreboard.savedMatchStats || []).forEach(function (row) {
      ["horia", "two_min", "gorria", "urdina"].forEach(function (field) {
        for (var index = 0; index < Number(row[field] || 0); index++) sanctions.push({ id_partida: id, id_jokalaria: row.id_jokalaria, mota: field === "two_min" ? "2min" : field });
      });
    });
    tables.partidu_zigorrak = records("partidu_zigorrak").filter(function (row) { return Number(row.id_partida) !== id; }).concat(sanctions);
    renderMatches();
  }
  return selected || null;
}

async function openMatchStats(matchId, view) {
  var selected = ensureMatchStats(matchId);
  if (!selected) { notify(t("Ezin izan da partida aurkitu. Birkargatu zerrenda."), "error"); return; }
  if (scoreMatchMode) await scoreExitMatchMode();
  $("stats-match").value = String(matchId);
  $("stats-mode").value = view === "opponents" ? "opponents" : "players";
  $("stats-period").value = "all"; $("stats-venue").value = "all";
  $("stats-opponent").value = ""; $("stats-start").value = ""; $("stats-end").value = ""; $("stats-search").value = "";
  selectSection("v-stats");
}
$("score-opponent-stats").addEventListener("click", async function () {
  this.disabled = true;
  try { await openMatchStats(scoreboard.savedMatchId, "opponents"); }
  finally { this.disabled = false; }
});

$("attendance-session").addEventListener("change", function () {
  $("attendance-open").disabled = !this.value;
  if (this.value) openAttendanceDialog(this.value);
});

$("attendance-open").addEventListener("click", function () {
  openAttendanceDialog($("attendance-session").value);
});
$("attendance-close").addEventListener("click", function () { $("attendance-dialog").close(); });
$("attendance-dialog").addEventListener("click", function (event) {
  if (event.target === this) this.close();
});

$("save-attendance").addEventListener("click", async function () {
  var sessionId = Number($("attendance-session").value);
  if (!sessionId) return notify(t("Aukeratu entrenamendua lehenik"), "error");
  var button = this, checks = Array.from(document.querySelectorAll("[data-att-player]"));
  button.disabled = true;
  try {
    for (var check of checks) {
      var id = check.dataset.attPlayer;
      await request({
        action: "pwa_save_attendance", team_id: teamId, id_saio: sessionId,
        id_jokalaria: Number(id), bertaratu: check.checked ? 1 : 0,
        atzerapena_min: Number(document.querySelector('[data-late="' + id + '"]').value) || 0,
        atzerapena_mota: document.querySelector('[data-late-type="' + id + '"]').value
      });
    }
    await refreshAll(); renderAttendance(sessionId); $("attendance-dialog").close(); notify(t("Asistentzia gorde da"), "success");
  } catch (error) { notify(error.message, "error"); }
  finally { button.disabled = false; }
});

document.addEventListener("click", async function (event) {
  var target = event.target.closest("button");
  if (!target) return;
  if (target.hasAttribute("data-rate-session")) {
    if (window.SessionRatings) window.SessionRatings.open(target.dataset.rateSession, target);
    return;
  }
  if (target.hasAttribute("data-edit-exercise")) { openExerciseEditor(target.dataset.editExercise); return; }
  if (target.hasAttribute("data-plan-event")) {
    openPlanningActivity(target.dataset.planEvent, target.dataset.planEventId);
    return;
  }
  if (target.hasAttribute("data-delete-session")) {
    if (sessionEditorBusy) return;
    var deleteSessionId = Number(target.dataset.deleteSession);
    var deletingSession = sessions.find(function (item) { return Number(item.id_saio) === deleteSessionId; });
    if (!deletingSession) return;
    if (!confirm(formatDay(deletingSession) + "\n" + t("Entrenamendu hau ezabatu nahi duzu? Bertaratze-datuak eta deialdiaren erantzunak ere ezabatuko dira."))) return;
    var deletingTeamId = teamId;
    sessionEditorBusy = true;
    renderSessionEditor();
    try {
      await request({ action: "pwa_delete_session", team_id: deletingTeamId, id: deleteSessionId });
      if (teamId !== deletingTeamId) return;
      sessions = sessions.filter(function (item) { return Number(item.id_saio) !== deleteSessionId; });
      ["saioak", "saio_xehetasuna", "saio_bertaratzea"].forEach(function (name) {
        if (Array.isArray(tables[name])) tables[name] = tables[name].filter(function (item) { return Number(item.id_saio) !== deleteSessionId; });
      });
      if (sessionEditor.source && Number(sessionEditor.source.id_saio) === deleteSessionId) {
        resetSessionEditor();
        $("session-create-panel").open = false;
        $("session-create").setAttribute("aria-expanded", "false");
      }
      if (Number($("v-session-detail").dataset.sessionId) === deleteSessionId) {
        stopExerciseAnimation();
        delete $("v-session-detail").dataset.sessionId;
        $("saved-session-exercises").replaceChildren();
        if ($("v-session-detail").classList.contains("on")) selectSection("v-sessions");
      }
      renderSessions(); renderCycles(); renderDashboard();
      notify(t("Entrenamendua ezabatu da"), "success");
      await refreshAll();
    } catch (error) { notify(error.message, "error"); }
    finally { sessionEditorBusy = false; renderSessionEditor(); }
    return;
  }
  if (target.hasAttribute("data-edit-session") || target.hasAttribute("data-duplicate-session")) {
    openSessionEditor(target.dataset.editSession || target.dataset.duplicateSession, target.hasAttribute("data-duplicate-session"));
    return;
  }
  if (target.hasAttribute("data-team-invitation")) {
    target.disabled = true;
    try {
      await request({ action: "team_invitation_answer", invitation_id: Number(target.dataset.id), accept: target.dataset.teamInvitation === "accept" });
      if (target.dataset.teamInvitation === "accept") {
        notify(t("Taldean sartu zara"), "success");
        await loadTeams(false);
      } else {
        notify(t("Gonbidapena baztertu da"), "success");
        await loadTeamInvitations();
      }
    } catch (error) { target.disabled = false; notify(error.message, "error"); }
    return;
  }
  if (target.hasAttribute("data-play-exercise")) {
    var exerciseId = Number(target.dataset.playExercise);
    openSessionExercisePreview(exerciseId);
    if ($("session-preview-dialog").open) {
      playExerciseAnimation(exerciseId, $("session-preview-canvas"), $("session-preview-play"));
    }
    return;
  }
  if (target.hasAttribute("data-play-training-animation")) {
    if (previewAnimation && previewAnimation.button === target) {
      stopExerciseAnimation();
    } else {
      var exerciseCard = target.closest(".training-exercise-card");
      var exerciseCanvas = exerciseCard && exerciseCard.querySelector(".training-exercise-preview");
      playExerciseAnimation(Number(target.dataset.playTrainingAnimation), exerciseCanvas, target);
    }
    return;
  }
  if (target.hasAttribute("data-refresh")) {
    target.disabled = true;
    try { await refreshAll(); notify(t("Datuak eguneratu dira"), "success"); }
    catch (error) { notify(error.message, "error"); }
    finally { target.disabled = false; }
  }
  var deletion = null, message = "", successMessage = t("Erregistroa ezabatu da");
  if (target.hasAttribute("data-delete-player")) {
    deletion = { action: "pwa_delete_player", id: Number(target.dataset.deletePlayer) };
    message = t("Jokalari hau ezabatu nahi duzu?");
  } else if (target.hasAttribute("data-delete-exercise")) {
    deletion = { action: "pwa_delete_exercise", id: Number(target.dataset.deleteExercise) };
    message = t("Ariketa hau ezabatu nahi duzu?");
  } else if (target.hasAttribute("data-delete-exercise-category")) {
    deletion = { action: "pwa_delete_category", izena: target.dataset.deleteExerciseCategory };
    message = '"' + target.dataset.deleteExerciseCategory + t("\" kategoria zure ariketetatik kendu? Beste erabiltzaileen ariketak eta katalogoa mantenduko dira.");
    successMessage = t("Kategoria zure ariketetatik kendu da");
  } else if (target.hasAttribute("data-delete-match")) {
    deletion = { action: "pwa_delete_match", id: Number(target.dataset.deleteMatch) };
    message = t("Partida hau eta haren estatistikak ezabatu nahi dituzu?");
  }
  if (deletion && confirm(message)) {
    try {
      await request(Object.assign(deletion, { team_id: teamId }));
      if (deletion.action === "pwa_delete_exercise" && exerciseEditContext && exerciseEditContext.id === deletion.id) resetExerciseEditor();
      $("match-detail").classList.add("hidden");
      await refreshAll(); notify(successMessage, "success");
    } catch (error) { notify(error.message, "error"); }
  }
  if (target.hasAttribute("data-edit-match")) {
    selectSection("v-matches");
    renderMatchEditor(Number(target.dataset.editMatch));
    return;
  }
  if (target.hasAttribute("data-match-stats")) {
    await openMatchStats(Number(target.dataset.matchStats), target.dataset.matchStatsView);
    return;
  }
  if (target.hasAttribute("data-close-match-stats")) {
    $("match-detail").classList.add("hidden");
  }
  if (target.hasAttribute("data-view-cup")) {
    var cupId = Number(target.dataset.viewCup);
    var cup = records("txapelketak").find(function (item) { return Number(item.id_txapelketa) === cupId; });
    if (!cup) { notify(t("Ezin izan da txapelketa aurkitu. Birkargatu egutegia."), "error"); return; }
    $("calendar-cup-title").textContent = cup.izena || t("Txapelketa");
    $("calendar-cup-meta").textContent = [formatDate(cup), cup.kategoria, cup.lekua].filter(Boolean).join(" · ");
    $("calendar-cup-modal").classList.remove("hidden");
  }
  if (target.hasAttribute("data-close-calendar-cup")) $("calendar-cup-modal").classList.add("hidden");
  if (target.hasAttribute("data-view-session")) {
    if (renderSavedSession(target.dataset.viewSession)) selectSection("v-session-detail");
    else notify(t("Ezin izan da entrenamendua aurkitu. Birkargatu zerrenda."), "error");
  }
  if (target.hasAttribute("data-back-sessions")) selectSection("v-sessions");
  if (target.hasAttribute("data-training-board")) {
    var trainingSessionId = Number(target.dataset.trainingSession);
    var trainingExerciseIds = records("saio_xehetasuna").filter(function (item) {
      return Number(item.id_saio) === trainingSessionId;
    }).sort(function (a, b) { return Number(a.ordena || 0) - Number(b.ordena || 0); })
      .map(function (item) { return Number(item.id_ariketa); });
    openSessionBoard(target.dataset.trainingBoard, trainingExerciseIds, "v-session-detail");
  }
  if (target.hasAttribute("data-attendance-session")) {
    selectSection("v-sessions");
    $("attendance-session").value = target.dataset.attendanceSession;
    $("attendance-open").disabled = false;
    openAttendanceDialog(target.dataset.attendanceSession);
  }
});

$("change-team").addEventListener("click", function () {
  loadTeams(false).catch(function (error) { notify(error.message, "error"); });
});

$("team-invite-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  var friend = friendsCache.friends.find(function (item) {
    return String(item.user_id) === $("team-invite-friend").value;
  });
  if (!friend) return notify(t("Aukeratu gonbidatzeko lagun bat"), "error");
  try {
    await request({ action: "team_invite", team_id: teamId, username: String(friend.username || "").trim().toLowerCase() });
    $("team-invite-friend").value = "";
    notify(t("Taldeko gonbidapena bidali da"), "success");
  } catch (error) { notify(error.message, "error"); }
});

$("logout").addEventListener("click", async function () {
  if (window.AppOffline) { await window.AppOffline.saveDraft(); await window.AppOffline.forgetSession(); }
  if (window.PushUI) await window.PushUI.beforeLogout();
  var logoutError = null;
  try { await request({ action: "pwa_logout" }); }
  catch (error) { logoutError = error; }
  token = ""; user = null; team = null; teamId = 0;
  localStorage.removeItem("7metro-supabase-token");
  localStorage.removeItem("7metro-username");
  localStorage.removeItem("7metro-team-id");
  showLogin();
  if (logoutError) notify(logoutError.message, "error");
  else notify(t("Online saioa itxi da"), "success");
});

document.querySelectorAll("[data-theme-choice]").forEach(function (button) {
  button.addEventListener("click", function () {
    setColorTheme(button.dataset.themeChoice, true);
  });
});

document.querySelectorAll('input[type="datetime-local"]').forEach(function (input) {
  input.value = localDateTime();
});

window.addEventListener("beforeinstallprompt", function (event) {
  event.preventDefault(); installPrompt = event; updateInstallUI();
});
var standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
function updateInstallUI() {
  var message = t(standalone ? "Instalatuta erabiltzen ari zara" : "Arakatzailetik erabiltzen ari zara");
  $("install-status").textContent = message;
  $("portal-install-status").textContent = message;
  $("install").hidden = Boolean(standalone || !installPrompt);
  $("portal-install").hidden = Boolean(standalone);
  $("portal-install-help").hidden = Boolean(standalone);
}
async function promptAppInstall() {
  if (standalone) return;
  if (!installPrompt) {
    $("portal-install-help").open = true;
    $("portal-install-help").querySelector("summary").focus();
    return;
  }
  var prompt = installPrompt;
  installPrompt = null;
  $("install").disabled = true; $("portal-install").disabled = true;
  try {
    await prompt.prompt();
    await prompt.userChoice;
  } catch (error) {
    if (document.body.classList.contains("player-mode")) $("portal-install-help").open = true;
  } finally {
    $("install").disabled = false; $("portal-install").disabled = false;
    updateInstallUI();
  }
}
$("install").addEventListener("click", promptAppInstall);
$("portal-install").addEventListener("click", promptAppInstall);
window.addEventListener("appinstalled", function () {
  standalone = true; installPrompt = null; updateInstallUI();
});
window.matchMedia("(display-mode: standalone)").addEventListener("change", function (event) {
  standalone = event.matches || Boolean(navigator.standalone); updateInstallUI();
});
updateInstallUI();
if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(function (registration) {
      document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "visible") registration.update().catch(function () {});
      });
    }).catch(function (error) {
      console.error(t("Service worker-a ezin izan da erregistratu"), error);
    });
  });
}

(async function () {
  if (!token) return;
  try {
    if (window.AppOffline) await window.AppOffline.prepare();
    if (!token) return;
    await routeAuthenticatedSession();
  } catch (error) {
    showLogin(); notify(error.message, "error");
  }
})();

// Help buttons also work inside collapsed section summaries without toggling them.
document.addEventListener("click", function (event) {
  var button = event.target.closest(".info-toggle");
  if (!button) return;
  event.preventDefault();
  var description = $(button.getAttribute("aria-controls"));
  if (!description) return;
  description.hidden = !description.hidden;
  var details = button.closest("details");
  if (details && !description.hidden) details.open = true;
  button.setAttribute("aria-expanded", String(!description.hidden));
});

$("team-management").addEventListener("toggle", function () {
  if (!this.open) return;
  loadTeamInvitations();
  loadFriends();
});
$("team-invitations-refresh").addEventListener("click", loadTeamInvitations);

$("session-create").addEventListener("click", function () {
  if (sessionEditorBusy) return;
  if (sessionEditor.mode !== "create") {
    if (!canReplaceSessionDraft()) return;
    resetSessionEditor();
  }
  if (!$("session-date").value) {
    var clean = sessionDraftValue() === sessionCleanDraft;
    $("session-date").value = localDateTime();
    if (clean) sessionCleanDraft = sessionDraftValue();
  }
  showSessionEditor();
});
$("session-create-panel").addEventListener("toggle", function () {
  $("session-create").setAttribute("aria-expanded", String(this.open));
});
sessionCleanDraft = sessionDraftValue();
renderSessionEditor();

$("match-create").addEventListener("click", function () {
  var panel = $("match-create-panel");
  panel.open = true;
  this.setAttribute("aria-expanded", "true");
  $("match-form").focus({ preventScroll: true });
  panel.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
});
$("match-create-panel").addEventListener("toggle", function () {
  $("match-create").setAttribute("aria-expanded", String(this.open));
});

$("board-curve").addEventListener("input", function () {
  var amount = Number(this.value);
  stopBoardAnimation();
  boardCurve = amount;
  var shape = boardSelection && boardSelection.kind === "drawing" && boardState.marrazkiak[boardSelection.index];
  if (shape && shape.type === "line") curveBoardLine(shape, boardCurve);
  redrawBoard();
});
$("board-curve-reset").addEventListener("click", function () {
  $("board-curve").value = "0";
  $("board-curve").dispatchEvent(new Event("input"));
});
