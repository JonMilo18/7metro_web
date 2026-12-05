(() => {
  "use strict";
  if (!/^https?:$/.test(location.protocol)) return;
  // Existing installed icons can still launch the old root URL.
  if (window.matchMedia("(display-mode: standalone)").matches || navigator.standalone) {
    location.replace(new URL(`/app/${location.search}${location.hash}`, location.origin));
    return;
  }
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.getRegistrations().then(registrations => {
    for (const registration of registrations) {
      if (new URL(registration.scope).pathname === "/") registration.update().catch(() => {});
    }
  }).catch(() => {});
})();
