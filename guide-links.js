"use strict";
(function () {
  var sequence = 0;
  function destination(section, target, extra) { return Object.assign({ section: section, target: target || null }, extra || {}); }
  var defaults = {
    teams: destination("v-players"), home: destination("v-home"), exercises: destination("v-board"), board: destination("v-board"),
    training: destination("v-sessions"), ratings: destination("v-sessions", "#session-rating-title", { review: true, openRating: true }), templates: destination("v-sessions"),
    planning: destination("v-planning"), players: destination("v-players"), portal: destination("v-player-management"),
    matches: destination("v-matches"), scoreboard: destination("v-scoreboard"), stats: destination("v-stats"),
    friends: destination("v-friends"), player: destination("v-more", "#open-player-mode", { playerTab: "home" }), settings: destination("v-more")
  };
  var global = {
    "Taldea": destination("v-players"), "Taldea ireki": destination("v-players", "#team-management"),
    "Taldearen kudeaketa": destination("v-players", "#team-management"), "Taldea partekatu": destination("v-players", "#team-invite-friend"),
    "Hasiera": destination("v-home"), "Entrenamendua": destination("v-sessions"), "Lehiaketa": destination("v-matches"),
    "Estatistikak": destination("v-stats"), "Lagunak": destination("v-friends"), "Plangintza": destination("v-planning"), "Gehiago": destination("v-more"),
    "Ariketa-liburutegia eta arbela": destination("v-board"), "Gehitu ariketa": destination("v-board", '#exercise-form [name="izena"]'),
    "Xehetasun gehiago": destination("v-board", '#exercise-form [name="deskribapena"]'),
    "Kudeatu kategoriak": destination("v-board", "#exercise-category-manager"), "Arbela pantaila osoan": destination("v-board", "#board-fullscreen-open"),
    "Mugitu": destination("v-board", '[data-board-tool="move"]'), "Ezabatu hautatuta": destination("v-board", "#board-delete"),
    "Garbitu dena": destination("v-board", "#board-clear"), "Gehitu pausoa": destination("v-board", "#board-frame-add"),
    "Animazioa ikusi": destination("v-board", "#board-animation-play"), "Gelditu": destination("v-board", "#board-animation-play"),
    "Aurrekoarekin batera": destination("v-sessions", "#session-selected"), "Gorde entrenamendua": destination("v-sessions", "#session-submit"),
    "Balorazio-irizpideak": destination("v-sessions", "#session-rating-settings"), "+ Gehitu irizpidea": destination("v-sessions", "#session-rating-add"),
    "Entrenamenduaren balorazioa": destination("v-sessions", "#session-rating-title", { review: true, openRating: true }),
    "Baloratu": destination("v-sessions", "#session-rating-title", { review: true, openRating: true }),
    "Gorde balorazioa": destination("v-sessions", "#session-rating-save", { review: true, openRating: true }),
    "Irizpideak editatu": destination("v-sessions", "#session-rating-edit", { review: true, openRating: true }),
    "Txantiloi gisa gorde": destination("v-sessions", "[data-save-session-template]"),
    "Txantiloiak": destination("v-sessions", "#session-template-open", { openTemplates: true }),
    "Bikoiztu": destination("v-sessions", "#sessions-list"), "Berreskuratu zirriborroa": destination("v-sessions", "#session-draft-restore"),
    "Baztertu": destination("v-sessions", "#session-draft-discard"), "Agenda": destination("v-planning", '[data-plan-view="agenda"]', { planView: "agenda" }),
    "Hilabetea": destination("v-planning", '[data-plan-view="month"]', { planView: "month" }), "Gaur": destination("v-planning", "#plan-today"),
    "Asteko entrenamenduak": destination("v-planning", "#weekly-training"), "Asteko entrenamenduak argitaratu": destination("v-planning", "#weekly-training-publish"),
    "Asistentzia apuntatu": destination("v-players", "#attendance-session"),
    "Erantzunak asistentzia gisa gorde": destination("v-sessions", "#saved-session-responses", { review: true }),
    "Jokalarien sarbidea kudeatu": destination("v-player-management"), "Kontuak": destination("v-player-management", null, { coachTab: "accounts" }),
    "Deialdiak": destination("v-player-management", null, { coachTab: "callups" }), "Abisuak": destination("v-player-management", null, { coachTab: "notices" }),
    "Bertaratzeak": destination("v-player-management", null, { coachTab: "responses" }), "Estatistiken sarbidea": destination("v-player-management", "#player-stats-management"),
    "Banoa": destination("v-player-management", null, { coachTab: "responses" }), "Ezin dut": destination("v-player-management", null, { coachTab: "responses" }),
    "Zalantzan": destination("v-player-management", null, { coachTab: "responses" }), "Erantzun gabe": destination("v-player-management", null, { coachTab: "responses" }),
    "Guztiak hautatu": destination("v-matches", "#match-players"), "Garbitu hautaketa": destination("v-matches", "#match-players"),
    "Partiden historia": destination("v-matches", "#matches-list"), "Markagailua": destination("v-scoreboard"),
    "Jaurtiketa kokapenarekin": destination("v-scoreboard", "#score-shot-panel"), "Gertaerak": destination("v-scoreboard", "#score-history"),
    "Partida amaitu eta gorde": destination("v-scoreboard", "#score-save-panel"), "Iragazki gehiago": destination("v-stats", "#stats-filter-details"),
    "Bisuala": destination("v-stats", "#stats-view-visual", { statsView: "visual" }), "Zerrenda": destination("v-stats", "#stats-view-list", { statsView: "list" }),
    "Topa": destination("v-stats", "#stats-top-panel", { statsView: "top" }),
    "Partekatu lagunekin": destination("v-friends", "#friends-send-exercises", { friendsView: "share" }),
    "Partekatu": destination("v-friends", "#friends-pane-share", { friendsView: "share" }),
    "Ikusten direnak hautatu": destination("v-friends", "#share-exercise-select-all", { friendsView: "share" }),
    "Ikusgaiak hautatu": destination("v-friends", "#share-exercise-select-all", { friendsView: "share" }),
    "Jasotako edukia": destination("v-friends", "#friends-received-exercises", { friendsView: "share" }),
    "Jokalari modua": destination("v-more", "#open-player-mode", { playerTab: "home" }), "Egutegia": destination("v-planning"),
    "Kontua": destination("v-more", '[data-open-account="username"]'), "Instalatu aplikazioa": destination("v-more", "#install-status"),
    "Hasierako pantailara gehitu": destination("v-more", "#install-status"), "Gordetzeko zain": destination("v-more", "#offline-pending-open", { openPending: true })
  };
  function normalize(value) { return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase(I18n.locale()).trim(); }
  function resolve(label, context) {
    var match = Object.keys(global).find(function (key) { return normalize(label) === normalize(key) || normalize(label) === normalize(t(key)); });
    if (context === "player") {
      var tab = match === "Egutegia" ? "agenda" : ["Banoa", "Ezin dut", "Zalantzan"].includes(match) ? "callups" : match === "Kontua" ? "settings" : null;
      if (tab) return destination("v-more", "#open-player-mode", { playerTab: tab });
    }
    if (context === "settings" && match === "Partekatu") return destination("v-more", "#install-status");
    if (label === "+") return context === "matches" ? destination("v-matches", "#match-create-panel") : destination("v-sessions", "#session-create-panel");
    if (normalize(label) === normalize(t("Garbitu"))) return context === "ratings" ? destination("v-sessions", "#session-rating-fields", { review: true, openRating: true }) : defaults[context];
    if (normalize(label) === normalize(t("Birkargatu"))) return destination("v-home", "[data-refresh]");
    if (label === "i") return destination("v-home", ".info-toggle");
    return global[match] || defaults[context];
  }
  function appendLabel(copy, label, context) {
    var pieces = label.split(/( → )/);
    pieces.forEach(function (piece) {
      if (piece === " → ") { copy.appendChild(document.createTextNode(piece)); return; }
      var route = resolve(piece, context);
      if (!route) { copy.appendChild(document.createTextNode(piece)); return; }
      var link = document.createElement("a"); link.className = "guide-inline-link"; link.href = "#" + route.section;
      link.textContent = piece; link.dataset.guideContext = context; link.dataset.guideLabel = piece;
      if (piece === "+") link.setAttribute("aria-label", t(context === "matches" ? "Partida berria" : "Entrenamendu berria"));
      copy.appendChild(link);
    });
  }
  function render() {
    document.querySelectorAll(".guide-topic").forEach(function (topic) {
      topic.querySelectorAll("li").forEach(function (item) {
        var source = item.querySelector(".guide-inline-source"), copy = item.querySelector(".guide-inline-copy");
        if (!source) {
          // Keep the original text node connected and unchanged so i18n.js can
          // translate it again on every language switch. Render links separately.
          source = document.createElement("span"); source.className = "guide-inline-source"; source.hidden = true;
          while (item.firstChild) source.appendChild(item.firstChild);
          copy = document.createElement("span"); copy.className = "guide-inline-copy";
          item.append(source, copy);
        }
        copy.replaceChildren();
        var text = source.textContent, pattern = /«([^»]+)»/g, match, offset = 0;
        while ((match = pattern.exec(text))) {
          copy.appendChild(document.createTextNode(text.slice(offset, match.index) + "«"));
          appendLabel(copy, match[1], topic.dataset.guideContext);
          copy.appendChild(document.createTextNode("»")); offset = pattern.lastIndex;
        }
        copy.appendChild(document.createTextNode(text.slice(offset)));
      });
    });
    filterGuide();
  }
  function reveal(target) {
    for (var node = target; node; node = node.parentElement) {
      if (node.tagName === "DETAILS") {
        if (window.AppMotion) window.AppMotion.reveal(node, true, true); else node.open = true;
      }
    }
  }
  function focusTarget(root, selector) {
    var target = selector ? root.querySelector(selector) : null;
    if (target) reveal(target);
    if (!target || !target.getClientRects().length || target.closest('[hidden],.hidden') || target.disabled) target = root.querySelector("h1,h2");
    if (!target) return;
    if (!target.matches("a,button,input,select,textarea,summary,[tabindex]")) target.tabIndex = -1;
    target.scrollIntoView({ block: "center", behavior: "instant" }); target.focus({ preventScroll: true });
  }
  async function navigate(route) {
    var version = ++sequence, sessionToken = token;
    if (route.playerTab) {
      try {
        var boot = portalState.bootstrap || await request({ action: "portal_bootstrap" });
        if (version !== sequence || token !== sessionToken) return;
        portalSetMode("player"); await portalShow(boot);
        if (version === sequence && token === sessionToken) portalSetTab(route.playerTab);
      } catch (error) {
        if (version !== sequence || token !== sessionToken) return;
        portalSetMode("coach"); portalHide(); $("workspace").classList.remove("hidden");
        selectSection("v-more"); notify(error.message, "error");
      }
      return;
    }
    var section = route.section, target = route.target;
    if (route.review) {
      var selected = Number($("v-session-detail").dataset.sessionId);
      if (selected && renderSavedSession(selected)) section = "v-session-detail";
      else { section = "v-sessions"; target = "#sessions-list"; }
    }
    selectSection(section);
    if (route.openRating && section === "v-session-detail" && window.SessionRatings && !$("saved-session-rate").hidden) {
      window.SessionRatings.open(selected, $("saved-session-rate"));
      focusTarget($("session-rating-dialog"), target);
      return;
    }
    if (route.planView) document.querySelector('[data-plan-view="' + route.planView + '"]').click();
    if (route.friendsView) setFriendsView(route.friendsView);
    if (route.coachTab) { portalState.coachTab = route.coachTab; portalRenderCoach(); }
    if (route.statsView) { document.querySelector('[data-stats-mode="players"]').click(); setStatsPlayerView(route.statsView); }
    if (route.openTemplates) { $("session-template-open").click(); return; }
    if (route.openPending) {
      if (!$("offline-pending-dialog").open) $("offline-pending-dialog").showModal();
      if (window.AppOffline) window.AppOffline.render();
      return;
    }
    focusTarget($(section), target);
  }
  $("v-guide").addEventListener("click", function (event) {
    var link = event.target.closest("[data-guide-label]"); if (!link) return;
    event.preventDefault();
    var route = resolve(link.dataset.guideLabel, link.dataset.guideContext);
    if (route) navigate(route).catch(function (error) { notify(error.message, "error"); });
  });
  window.addEventListener("languagechange", render);
  render();
})();
