(() => {
  "use strict";

  const es = {
    skip: "Ir al contenido",
    homeLabel: "7metro · Inicio",
    menuOpen: "Abrir menú",
    menuClose: "Cerrar menú",
    navLabel: "Menú principal",
    navCoaches: "Para entrenadores",
    navPlayers: "Para jugadores",
    navFaq: "Preguntas",
    navFeedback: "Tu opinión",
    feedbackEyebrow: "AYÚDANOS A MEJORAR 7METRO",
    feedbackTitle: "¿Qué te gustaría\nmejorar?",
    feedbackLead: "¿Se te ha ocurrido una idea? ¿Algo no funciona como esperabas? Cuéntanoslo y ayúdanos a mejorar 7metro.",
    feedbackPrivacy: "Los mensajes no son públicos. Dejar tu email es opcional, para poder contactar contigo.",
    feedbackKind: "¿Qué quieres dejar?",
    feedbackImprovement: "Una mejora",
    feedbackComplaint: "Una queja",
    feedbackSubject: "Asunto",
    feedbackSubjectPlaceholder: "Por ejemplo: calendario de entrenamientos",
    feedbackMessage: "Tu mensaje",
    feedbackMessagePlaceholder: "Explica qué mejorarías o qué problema has tenido.",
    feedbackMessageHelp: "Si es un problema, indica en qué apartado y qué ha ocurrido.",
    feedbackEmail: "Email",
    feedbackOptional: "opcional",
    feedbackEmailPlaceholder: "tu@email.es",
    feedbackLocalNotice: "Los mensajes enviados en esta vista previa local se guardan en este ordenador.",
    feedbackFileNotice: "Para enviar mensajes, abre esta página desde la vista previa local.",
    feedbackPublicNotice: "El mensaje se enviará de forma privada al equipo de 7metro.",
    feedbackSubmit: "Enviar mensaje",
    feedbackSending: "Enviando…",
    feedbackRequired: "Completa todos los campos salvo el email.",
    feedbackSuccess: "¡Gracias! Hemos recibido tu mensaje.",
    feedbackLocalSuccess: "Mensaje guardado en la vista previa local de este ordenador.",
    feedbackError: "No se ha podido guardar el mensaje. El texto sigue aquí para que puedas volver a intentarlo.",
    feedbackRateLimit: "Has enviado varios mensajes seguidos. Espera 15 minutos antes de volver a intentarlo.",
    feedbackInvalidSubject: "Escribe un asunto de entre 3 y 120 caracteres.",
    feedbackInvalidMessage: "Escribe un mensaje de entre 10 y 3000 caracteres.",
    feedbackInvalidEmail: "Escribe una dirección de email válida o deja el campo vacío.",
    language: "Idioma",
    openApp: "Abrir aplicación",
    heroEyebrow: "BALONMANO, A TU MANERA",
    heroLine1: "Tu equipo.",
    heroLine2: "Tu juego.",
    heroLine3: "Todo en 7metro.",
    heroLead: "Prepara la próxima sesión. Organiza tu equipo. Entiende el partido. El día a día de los entrenadores de balonmano, en un solo lugar.",
    heroCta: "Empieza a usar 7metro",
    explore: "Descubre qué puedes hacer",
    deviceNote: "En tu móvil, tu tablet y tu ordenador.",
    demoLabel: "Demostración interactiva de 7metro",
    demoExample: "Vista de ejemplo",
    demoTabsLabel: "Descubre la aplicación",
    demoPrepare: "Prepara",
    demoPlay: "Juega",
    demoAnalyze: "Analiza",
    boardLabel: "PIZARRA Y ANIMACIONES",
    boardTitle: "De la idea a la jugada.",
    courtLabel: "Ejemplo de una jugada de balonmano",
    courtCaption: "Cada movimiento tiene su sentido.",
    playAnimation: "Ver jugada",
    pauseAnimation: "Pausar jugada",
    animationLabel: "Paso a paso",
    scoreLabel: "MARCADOR",
    scoreTitle: "El partido, en tus manos.",
    secondHalf: "2.ª parte",
    ourTeam: "Tu equipo",
    opponent: "Rival",
    goal: "Gol",
    shot: "Lanzamiento",
    sanction: "Sanción",
    scoreNote: "Registra goles, lanzamientos y sanciones mientras sigues pendiente del partido.",
    statsLabel: "ESTADÍSTICAS E INFORMES",
    statsTitle: "Detrás de los números, el juego.",
    goalsLabel: "Goles",
    efficiencyLabel: "Efectividad",
    savesLabel: "Paradas",
    shotDistribution: "Goles por tramos del partido",
    chartLabel: "Goles de ejemplo en tramos de 10 minutos: 4, 5, 3, 6, 5 y 5",
    statsNote: "Datos para entender la evolución del equipo y de cada jugador, e informes PDF para compartir.",
    visualFoot: "Una buena idea merece una buena jugada.",
    introBottom: "Del entrenador al jugador. De la pizarra a la pista.",
    discover: "Descubre 7metro",
    coachEyebrow: "PARA ENTRENADORES",
    workflowTitle: "Llevar un equipo tiene su trabajo.\nOrganizarlo debería ser más fácil.",
    workflowLead: "Desde planificar la semana hasta el último pitido, las herramientas que necesitas, conectadas entre sí.",
    planTitle: "Tu semana, bien clara.",
    planText: "Reúne entrenamientos y partidos en el calendario. Define tus horarios habituales y publica las sesiones de la semana de forma sencilla.",
    mon: "LU", tue: "MA", wed: "MI", thu: "JU", fri: "VI", sat: "SÁ", sun: "DO",
    training: "Entrenamiento",
    match: "Partido",
    sessionTitle: "Tus sesiones, a tu manera.",
    sessionText: "Combina ejercicios, descansos y trabajo simultáneo. Guarda plantillas y valora la sesión con tus propios criterios.",
    warmup: "Calentamiento",
    tacticalWork: "Trabajo táctico",
    parallelWork: "Porteros + jugadores de campo",
    sessionRating: "Valoración de la sesión",
    callupTitle: "Sabes con quién contar.",
    callupText: "Envía convocatorias y recibe las respuestas. Consulta el resumen y pasa las respuestas confirmadas a la asistencia.",
    going: "Voy",
    cantGo: "No puedo",
    unsure: "Duda",
    tacticsEyebrow: "DA FORMA A TUS IDEAS",
    tacticsTitle: "Una jugada.\nInfinitas posibilidades.",
    tacticsLead: "Explica lo que quieres conseguir. Crea ejercicios en la pizarra táctica, da movimiento a tus jugadas y construye tu biblioteca de ejercicios.",
    tacticsBullet1: "Jugadores, recorridos y líneas curvas.",
    tacticsBullet2: "Animaciones, paso a paso.",
    tacticsBullet3: "Categorías, enlaces de vídeo y ejercicios compartidos.",
    tacticsBullet4: "Pizarra a pantalla completa, también en el móvil.",
    tryBoard: "Ver la demostración de la pizarra",
    exerciseLibrary: "TU BIBLIOTECA DE EJERCICIOS",
    sampleExercise: "Cruce y continuidad",
    exerciseDiagram: "Ejemplo de ejercicio de cruces",
    attack: "Ataque",
    decision: "Toma de decisiones",
    example: "Ejemplo",
    matchEyebrow: "DÍA DE PARTIDO",
    matchTitle: "Vive el partido.\nGuarda lo que pasa.",
    matchLead: "Del marcador al informe, la información del partido a tu alcance.",
    liveTitle: "En la pista, pocos toques.",
    liveText: "Tiempo, goles, ubicación de los lanzamientos y sanciones. Un marcador a pantalla completa en el móvil, siempre a mano.",
    viewScore: "Ver el marcador",
    analysisTitle: "Después, la visión completa.",
    analysisText: "Analiza los datos de tu equipo y del rival, el ranking de jugadores y los mapas de lanzamientos. Comparte el informe del partido en PDF.",
    viewStats: "Ver las estadísticas",
    playerGreeting: "Hola, Ane",
    playerWelcome: "¿Lista para la próxima?",
    nextTraining: "PRÓXIMO ENTRENAMIENTO",
    thursday: "JUEVES",
    phoneEventTitle: "De la defensa al ataque",
    sportsHall: "Polideportivo municipal",
    rsvpLabel: "Ejemplo de respuestas",
    responseRecorded: "Tu respuesta ya está enviada.",
    noticeTitle: "Aviso del equipo",
    noticeText: "Se ha actualizado la cita del sábado.",
    phoneExample: "Ejemplo de la vista del jugador",
    playerEyebrow: "TAMBIÉN PARA JUGADORES",
    playerTitle: "El mismo equipo.\nTodos conectados.",
    playerLead: "Cada jugador tiene su sitio en 7metro. Para tener claras sus próximas citas y responder a las convocatorias al momento.",
    playerCalendarTitle: "Tu agenda, siempre a mano.",
    playerCalendarText: "Entrenamientos, partidos y convocatorias, en un mismo calendario.",
    playerResponseTitle: "Voy. No puedo. Duda.",
    playerResponseText: "Responde rápido y añade una nota cuando lo necesites.",
    playerNoticeTitle: "Al tanto de los cambios.",
    playerNoticeText: "Avisos y notificaciones del equipo, cuando hayas activado los permisos.",
    playerStatsNote: "Y también tus estadísticas, si tu entrenador habilita el acceso.",
    connectedEyebrow: "A TU FORMA DE TRABAJAR",
    connectedTitle: "Tu trabajo no se queda\nen un solo dispositivo.",
    devicesTitle: "Cómodo en cada pantalla.",
    devicesText: "Prepara la sesión en el ordenador y úsala en la pista desde el móvil. Instala 7metro en tu pantalla de inicio si tu navegador lo permite.",
    sharingTitle: "Más entrenadores. El mismo equipo.",
    sharingText: "Comparte la gestión del equipo con otros entrenadores y envía ejercicios o entrenamientos a tus amigos.",
    offlineTitle: "Aunque se corte la conexión.",
    offlineText: "Consulta contenido cargado previamente. Guarda las operaciones de entrenamientos y partidos admitidas sin conexión para sincronizarlas después.",
    faqEyebrow: "LAS PRIMERAS DUDAS",
    faqTitle: "Como en la pista,\nlas cosas claras.",
    faq1Q: "¿Para quién es 7metro?",
    faq1A: "Para entrenadores de balonmano y los jugadores de sus equipos. El entrenador gestiona sesiones, ejercicios, convocatorias y partidos; el jugador puede consultar su agenda y responder a las convocatorias.",
    faq2Q: "¿Tengo que descargar algo?",
    faq2A: "Puedes usarla directamente desde el navegador. En dispositivos y navegadores compatibles también puedes instalarla en la pantalla de inicio, tanto en modo entrenador como en modo jugador.",
    faq3Q: "¿Cómo acceden los jugadores?",
    faq3A: "El entrenador prepara una invitación para vincular la cuenta del jugador con su ficha en el equipo. Con la cuenta vinculada, el jugador puede ver su equipo, su agenda y sus convocatorias en el modo jugador.",
    faq4Q: "¿Puedo trabajar con otro entrenador?",
    faq4A: "Sí. Puedes enviar una invitación al equipo a usuarios aceptados como amigos. En el equipo compartido podrán consultar los entrenamientos y sus ejercicios según sus permisos.",
    faq5Q: "¿Qué ocurre sin internet?",
    faq5A: "Puedes consultar parte del contenido cargado previamente y poner en cola las operaciones de entrenamientos y partidos admitidas por la aplicación. No todas las funciones están disponibles sin conexión; la sincronización se hace con la aplicación abierta cuando vuelve la conexión.",
    faq6Q: "¿En qué idiomas está disponible?",
    faq6A: "En euskera y castellano. Puedes cambiar el idioma y la apariencia desde la propia aplicación, tanto en modo entrenador como en modo jugador.",
    closingEyebrow: "TU PRÓXIMA SESIÓN EMPIEZA AQUÍ",
    closingTitle: "Menos organizar.\nMás entrenar.",
    closingLead: "Tu balonmano, en un solo lugar.",
    closingCta: "Abrir 7metro",
    footerTagline: "Balonmano, a tu manera.",
    copyright: "Todos los derechos reservados."
  };

  const eu = {
    pauseAnimation: "Gelditu jokaldia", menuClose: "Itxi menua",
    feedbackFileNotice: "Mezuak bidaltzeko, ireki orri hau tokiko aurrebistatik.",
    feedbackPublicNotice: "Mezua pribatuan bidaliko zaio 7metroko taldeari.",
    feedbackSending: "Bidaltzen…",
    feedbackSuccess: "Eskerrik asko! Zure mezua jaso dugu.",
    feedbackLocalSuccess: "Mezua ordenagailu honetako tokiko aurrebistan gorde da.",
    feedbackError: "Ezin izan da mezua gorde. Testua hemen mantendu dugu berriro saiatu ahal izateko.",
    feedbackRateLimit: "Hainbat mezu bidali dituzu jarraian. Itxaron 15 minutu berriro saiatu aurretik.",
    feedbackInvalidSubject: "Idatzi 3 eta 120 karaktere arteko gai bat.",
    feedbackInvalidMessage: "Idatzi 10 eta 3000 karaktere arteko mezua.",
    feedbackInvalidEmail: "Idatzi baliozko email helbide bat edo utzi eremua hutsik."
  };
  document.querySelectorAll("[data-i18n]").forEach(element => {
    eu[element.dataset.i18n] = [...element.childNodes]
      .map(node => node.nodeName === "BR" ? "\n" : node.textContent).join("");
  });
  document.querySelectorAll("[data-i18n-aria]").forEach(element => {
    eu[element.dataset.i18nAria] = element.getAttribute("aria-label");
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach(element => {
    eu[element.dataset.i18nPlaceholder] = element.getAttribute("placeholder");
  });

  const translations = { eu, es };
  const menuToggle = document.querySelector(".menu-toggle");
  const nav = document.getElementById("main-nav");
  const playButton = document.getElementById("demo-play");
  const board = document.getElementById("tactical-board");
  const demo = document.querySelector(".product-demo");
  const tabs = [...document.querySelectorAll("[data-demo-tab]")];
  const frames = [...document.querySelectorAll(".frame")];
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const motion = setupMotion();

  function setupMotion() {
    const active = new Set();
    const ease = "cubic-bezier(.22, 1, .36, 1)";
    let panelResize = null;
    let menuAnimation = null;

    // Nothing is hidden by default. Content and native controls still work
    // without animation support, JavaScript, or an IntersectionObserver.
    function animate(element, keyframes, options = {}, complete) {
      if (reducedMotion.matches || document.hidden || !element.animate) return null;
      const animation = element.animate(keyframes, { duration: 620, easing: ease, fill: "backwards", ...options });
      active.add(animation);
      animation.addEventListener("finish", () => { active.delete(animation); complete?.(); }, { once: true });
      animation.addEventListener("cancel", () => active.delete(animation), { once: true });
      return animation;
    }

    function settle() {
      for (const animation of [...active]) animation.finish();
    }
    reducedMotion.addEventListener("change", () => { if (reducedMotion.matches) settle(); });
    document.addEventListener("visibilitychange", () => { if (document.hidden) settle(); });
    window.addEventListener("pagehide", settle);
    if (Element.prototype.animate) document.documentElement.classList.add("motion-ready");

    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const element = entry.target;
          observer.unobserve(element);
          element.dataset.reveal = "visible";
          const siblings = [...element.parentElement.children].filter(child => child.hasAttribute("data-reveal"));
          const delay = window.matchMedia("(min-width: 681px)").matches ? Math.max(0, siblings.indexOf(element)) % 3 * 85 : 0;
          const rest = getComputedStyle(element).transform;
          animate(element, [{ opacity: 0, transform: `${rest === "none" ? "" : rest} translateY(24px)` }, { opacity: 1, transform: rest }], { delay });
        }
      }, { threshold: .12, rootMargin: "0px 0px -24px 0px" });
      document.querySelectorAll(".section-heading, .workflow-card, .board-feature-copy, .tactic-sheet, .match-grid article, .phone-shell, .player-copy, .connected-grid article, .faq-layout > div, .feedback-copy, .feedback-form, .closing-inner").forEach(element => {
        element.dataset.reveal = "pending";
        observer.observe(element);
      });
      // Keyboard navigation reveals controls immediately instead of making
      // the focused element wait for a decorative entrance.
      document.addEventListener("focusin", event => {
        const element = event.target.closest("[data-reveal]");
        if (!element) return;
        observer.unobserve(element);
        element.dataset.reveal = "visible";
        for (const animation of active) if (animation.effect?.target === element) animation.finish();
      });
    }

    document.querySelectorAll(".faq-list details").forEach(details => {
      const summary = details.querySelector("summary");
      let current = null;
      let targetOpen = details.open;
      summary.addEventListener("click", event => {
        if (!current) targetOpen = details.open;
        if (reducedMotion.matches || !details.animate) return;
        event.preventDefault();
        const from = details.getBoundingClientRect().height;
        targetOpen = !targetOpen;
        current?.cancel();
        details.open = true;
        const style = getComputedStyle(details);
        const border = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
        const to = targetOpen ? details.getBoundingClientRect().height : summary.getBoundingClientRect().height + border;
        details.style.overflow = "hidden";
        const next = animate(details, [{ height: `${from}px` }, { height: `${to}px` }], { duration: 300 }, () => {
          if (current !== next) return;
          details.open = targetOpen;
          details.style.overflow = "";
          current = null;
        });
        current = next;
        if (!next) { details.open = targetOpen; details.style.overflow = ""; }
      });
    });

    return {
      demo(panel, previous, fromHeight) {
        if (panel === previous) return;
        panelResize?.cancel();
        const toHeight = demo.getBoundingClientRect().height;
        if (Math.abs(toHeight - fromHeight) > 1) panelResize = animate(demo,
          [{ height: `${fromHeight}px` }, { height: `${toHeight}px` }], { duration: 360 });
        for (const animation of active) {
          const target = animation.effect?.target;
          if (previous && target instanceof Element && previous.contains(target)) animation.cancel();
        }
        animate(panel, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 380 });
        panel.querySelectorAll(".bar-chart i").forEach((bar, index) => {
          animate(bar, [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: 680, delay: 75 + index * 55, fill: "backwards" });
        });
        panel.querySelectorAll(".stats-summary > div").forEach((card, index) => {
          animate(card, [{ opacity: .25, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 440, delay: index * 65, fill: "backwards" });
        });
      },
      menu(open) {
        menuAnimation?.cancel();
        nav.removeAttribute("data-motion-closing");
        nav.inert = false;
        if (!window.matchMedia("(max-width: 680px)").matches || reducedMotion.matches) return;
        if (!open) { nav.dataset.motionClosing = ""; nav.inert = true; }
        const next = animate(nav, open
          ? [{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }]
          : [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-6px)" }], { duration: open ? 260 : 170 }, () => {
          if (menuAnimation !== next) return;
          nav.removeAttribute("data-motion-closing");
          nav.inert = false;
          menuAnimation = null;
        });
        menuAnimation = next;
        if (!next) { nav.removeAttribute("data-motion-closing"); nav.inert = false; }
      }
    };
  }
  let language = "eu";
  let animationTimer = null;
  let frame = 1;
  const feedbackForm = document.getElementById("feedback-form");
  const feedbackSubmit = document.getElementById("feedback-submit");
  const feedbackStatus = document.getElementById("feedback-status");
  const feedbackMessage = document.getElementById("feedback-message");
  const feedbackMode = document.getElementById("feedback-mode");
  let feedbackBusy = false;
  let feedbackStatusKey = "";
  let feedbackStatusError = false;
  let feedbackRequest = null;

  function updateFeedbackText() {
    const text = translations[language];
    feedbackSubmit.querySelector("span").textContent = text[feedbackBusy ? "feedbackSending" : "feedbackSubmit"];
    const local = ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
    feedbackMode.textContent = text[location.protocol === "file:" ? "feedbackFileNotice" : local ? "feedbackLocalNotice" : "feedbackPublicNotice"];
    feedbackStatus.hidden = !feedbackStatusKey;
    feedbackStatus.classList.toggle("is-error", feedbackStatusError);
    if (feedbackStatusKey) feedbackStatus.textContent = text[feedbackStatusKey];
  }

  function showFeedbackStatus(key, error = false) {
    feedbackStatusKey = key;
    feedbackStatusError = error;
    updateFeedbackText();
    if (key) feedbackStatus.focus({ preventScroll: true });
  }

  function invalidFeedbackField(name, key) {
    const field = feedbackForm.elements.namedItem(name);
    if (!field || typeof field.setCustomValidity !== "function") return;
    field.setAttribute("aria-invalid", "true");
    field.setCustomValidity(translations[language][key]);
    field.reportValidity();
  }

  function writeText(element, value) {
    const lines = value.split("\n");
    element.replaceChildren(...lines.flatMap((line, index) =>
      index ? [document.createElement("br"), document.createTextNode(line)] : [document.createTextNode(line)]));
  }

  function updatePlayButton() {
    const playing = animationTimer !== null;
    playButton.setAttribute("aria-pressed", String(playing));
    playButton.querySelector("use").setAttribute("href", playing ? "#icon-pause" : "#icon-play");
    playButton.querySelector("span").textContent = translations[language][playing ? "pauseAnimation" : "playAnimation"];
  }

  function updateMenuLabel() {
    const opened = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-label", translations[language][opened ? "menuClose" : "menuOpen"]);
  }

  function setLanguage(next) {
    language = translations[next] ? next : "eu";
    const dictionary = translations[language];
    document.documentElement.lang = language;
    document.querySelectorAll("[data-i18n]").forEach(element => {
      const value = dictionary[element.dataset.i18n];
      if (typeof value === "string") writeText(element, value);
    });
    document.querySelectorAll("[data-i18n-aria]").forEach(element => {
      const value = dictionary[element.dataset.i18nAria];
      if (typeof value === "string") element.setAttribute("aria-label", value);
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach(element => {
      const value = dictionary[element.dataset.i18nPlaceholder];
      if (typeof value === "string") element.setAttribute("placeholder", value);
    });
    document.querySelectorAll("[data-lang]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.lang === language));
    });
    document.title = language === "es" ? "7metro — Tu equipo. Tu juego." : "7metro — Zure taldea. Zure jokoa.";
    document.querySelector('meta[name="description"]').content = language === "es"
      ? "7metro: el día a día de entrenadores y jugadores de balonmano, en un solo lugar. Entrenamientos, pizarra, convocatorias y estadísticas."
      : "7metro: eskubaloi entrenatzaileen eta jokalarien egunerokoa, leku bakarrean. Entrenamenduak, arbela, deialdiak eta estatistikak.";
    updatePlayButton();
    updateMenuLabel();
    updateFeedbackText();
    feedbackForm.querySelectorAll("input, textarea").forEach(field => {
      field.setCustomValidity("");
      field.removeAttribute("aria-invalid");
    });
    try { localStorage.setItem("7metro-presentation-language", language); } catch { /* The page works without local storage. */ }
  }

  function setMenu(open) {
    const changed = menuToggle.getAttribute("aria-expanded") !== String(open);
    menuToggle.setAttribute("aria-expanded", String(open));
    nav.classList.toggle("is-open", open);
    if (changed || !window.matchMedia("(max-width: 680px)").matches) motion.menu(open);
    updateMenuLabel();
  }

  function setFrame(value) {
    frame = value;
    board.dataset.frame = String(frame);
    frames.forEach((element, index) => element.classList.toggle("active", index + 1 === frame));
  }

  function stopAnimation() {
    if (animationTimer !== null) clearInterval(animationTimer);
    animationTimer = null;
    updatePlayButton();
  }

  function startAnimation() {
    setFrame(frame % 3 + 1);
    animationTimer = setInterval(() => setFrame(frame % 3 + 1), 1400);
    updatePlayButton();
  }

  function selectDemo(name, focus = false) {
    const previous = demo.querySelector(".demo-panel:not([hidden])");
    const fromHeight = demo.getBoundingClientRect().height;
    if (name !== "prepare") stopAnimation();
    tabs.forEach(tab => {
      const selected = tab.dataset.demoTab === name;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
      if (selected && focus) tab.focus({ preventScroll: true });
    });
    motion.demo(demo.querySelector(".demo-panel:not([hidden])"), previous, fromHeight);
  }

  function jumpToDemo(name, play = false) {
    selectDemo(name, true);
    demo.scrollIntoView({ behavior: reducedMotion.matches ? "instant" : "smooth", block: "center" });
    if (play && animationTimer === null) startAnimation();
  }

  document.querySelectorAll("[data-lang]").forEach(button => {
    button.addEventListener("click", () => setLanguage(button.dataset.lang));
  });
  menuToggle.addEventListener("click", () => setMenu(menuToggle.getAttribute("aria-expanded") !== "true"));
  nav.querySelectorAll("a").forEach(link => link.addEventListener("click", () => setMenu(false)));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && menuToggle.getAttribute("aria-expanded") === "true") {
      setMenu(false);
      menuToggle.focus();
    }
  });
  document.addEventListener("click", event => {
    if (!nav.contains(event.target) && !menuToggle.contains(event.target)) setMenu(false);
  });
  window.matchMedia("(min-width: 681px)").addEventListener("change", event => {
    if (event.matches) setMenu(false);
  });

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => selectDemo(tab.dataset.demoTab));
    tab.addEventListener("keydown", event => {
      let next;
      if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
      if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = tabs.length - 1;
      if (next !== undefined) {
        event.preventDefault();
        selectDemo(tabs[next].dataset.demoTab, true);
      }
    });
  });
  playButton.addEventListener("click", () => animationTimer !== null ? stopAnimation() : startAnimation());
  document.getElementById("show-board-demo").addEventListener("click", () => jumpToDemo("prepare", true));
  document.querySelectorAll("[data-jump]").forEach(button => {
    button.addEventListener("click", () => jumpToDemo(button.dataset.jump));
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopAnimation(); });
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting) stopAnimation();
    }).observe(demo);
  }
  window.addEventListener("pagehide", stopAnimation);

  feedbackForm.addEventListener("input", event => {
    if (typeof event.target.setCustomValidity === "function") event.target.setCustomValidity("");
    event.target.removeAttribute("aria-invalid");
    document.getElementById("feedback-count").textContent = `${feedbackMessage.value.length} / 3000`;
    if (feedbackStatusKey) {
      feedbackStatusKey = "";
      updateFeedbackText();
    }
  });

  feedbackForm.addEventListener("invalid", event => {
    const key = { subject: "feedbackInvalidSubject", message: "feedbackInvalidMessage", email: "feedbackInvalidEmail" }[event.target.name];
    if (key) {
      event.target.setAttribute("aria-invalid", "true");
      event.target.setCustomValidity(translations[language][key]);
    }
  }, true);

  feedbackForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (feedbackBusy) return;
    if (location.protocol === "file:") {
      showFeedbackStatus("feedbackFileNotice", true);
      return;
    }
    const data = Object.fromEntries(new FormData(feedbackForm));
    const payload = {
      kind: data.kind,
      subject: data.subject.trim(),
      message: data.message.trim(),
      email: data.email.trim(),
      website: data.website,
      language
    };
    if (payload.subject.length < 3) return invalidFeedbackField("subject", "feedbackInvalidSubject");
    if (payload.message.length < 10) return invalidFeedbackField("message", "feedbackInvalidMessage");
    const fingerprint = JSON.stringify([payload.kind, payload.subject, payload.message, payload.email]);
    if (!feedbackRequest || feedbackRequest.fingerprint !== fingerprint) {
      feedbackRequest = { fingerprint, id: crypto.randomUUID() };
    }
    payload.id = feedbackRequest.id;
    feedbackBusy = true;
    feedbackSubmit.disabled = true;
    feedbackForm.querySelectorAll("input, textarea").forEach(field => { field.readOnly = true; });
    feedbackForm.querySelectorAll('input[type="radio"]').forEach(field => { field.disabled = true; });
    feedbackForm.setAttribute("aria-busy", "true");
    showFeedbackStatus("");
    try {
      const response = await fetch(new URL("api/feedback", document.baseURI), {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000)
      });
      const result = await response.json();
      if (response.status === 429) {
        showFeedbackStatus("feedbackRateLimit", true);
      } else if (response.status === 400 && result.field) {
        feedbackForm.querySelectorAll("input, textarea").forEach(field => { field.readOnly = false; });
        const key = { subject: "feedbackInvalidSubject", message: "feedbackInvalidMessage", email: "feedbackInvalidEmail" }[result.field];
        if (key) invalidFeedbackField(result.field, key);
        else showFeedbackStatus("feedbackError", true);
      } else if (!response.ok || result.ok !== true) {
        showFeedbackStatus("feedbackError", true);
      } else {
        feedbackForm.reset();
        feedbackRequest = null;
        document.getElementById("feedback-count").textContent = "0 / 3000";
        showFeedbackStatus(result.preview === true ? "feedbackLocalSuccess" : "feedbackSuccess");
      }
    } catch {
      showFeedbackStatus("feedbackError", true);
    } finally {
      feedbackBusy = false;
      feedbackSubmit.disabled = false;
      feedbackForm.querySelectorAll("input, textarea").forEach(field => { field.readOnly = false; });
      feedbackForm.querySelectorAll('input[type="radio"]').forEach(field => { field.disabled = false; });
      feedbackForm.removeAttribute("aria-busy");
      updateFeedbackText();
    }
  });

  document.getElementById("copyright-year").textContent = String(new Date().getFullYear());
  let preferred = "eu";
  try { preferred = localStorage.getItem("7metro-presentation-language") || preferred; } catch { /* Keep Basque as the default. */ }
  setLanguage(preferred);
})();
