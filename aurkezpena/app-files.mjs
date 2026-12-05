// Keep the app's public package separate from private backend and local feedback data.
export const APP_FILES = [
  "index.html", "guide-links.js", "session-ratings.js", "session-templates.js",
  "training-time.js", "paginated-data.js", "offline.js", "motion.js", "motion.css",
  "app.js", "i18n.js", "sw.js", "insights-data.js", "insights.js", "report-pdf.js",
  "insights.css", "portal.js", "portal-events.js", "portal-calendar.js", "push.js",
  "weekly-training.js", "inbox.js", "player-statistics.js", "portal.css",
  "manifest.json", "manifest.webmanifest"
];
export const APP_DIRECTORIES = ["icons", "irudiak", "locales", "vendor"];

export function legacyAppPath(pathname) {
  if (pathname === "/index.html") return "/app/";
  if (APP_FILES.includes(pathname.slice(1)) || APP_DIRECTORIES.some(dir => pathname.startsWith(`/${dir}/`))) {
    return `/app${pathname}`;
  }
  return null;
}
