/* Activity Dashboard service worker (00.03; 00.04: GitHub API calls are cross-origin and never touched or cached). Caches the app shell only, so the installed app opens offline.
   Never caches data: anything under Data/, config.local.js, keyring or .enc files always goes to the network (and data
   normally comes through the folder picker, which doesn't use fetch at all). Network first, so a new release shows on the next load. */
const REV = "00.18.003_261202", CACHE = "dash-shell-" + REV;
const SHELL = ["./", "index.html", "kanban.html", "insights.html", "app.css", "insights.css", "ci-view.css", "config.js", "manifest.webmanifest", "js/frame.js", "js/vault.js", "js/hub.js", "js/rules.js", "js/revenue.js", "js/kanban.js", "js/kanban-app.js", "js/kanban-boot.js", "js/insights-boot.js", "js/insights-util.js", "js/insights-palette.js", "js/insights-health.js", "js/insights-data.js", "js/insights-sphere.js", "js/insights.js", "js/ci-allowlist.js", "js/ci-view.js", "js/ci-sitrep.js", "js/ci-contacts.js", "js/ci-review.js", "js/accounts.js", "js/events.js", "js/usage.js", "js/timelog.js", "js/agenda.js", "js/mreport.js", "js/notebook.js", "js/samdrawer.js", "js/nbinbox.js", "js/sync.js", "js/db.js", "js/app.js",
  "assets/fonts/SpaceGrotesk-var-latin.woff2", "assets/fonts/IBMPlexMono-400-latin.woff2", "assets/fonts/IBMPlexMono-500-latin.woff2",
  "assets/the-bmg-wordmark-blocks-wwbd.svg", "assets/portrait-circle-navyteal-dark.svg", "assets/the-bmg-badge.png", "assets/the-bmg-badge-2x.png", "assets/the-bmg-badge.svg", "assets/icon-16.png", "assets/icon-32.png", "assets/icon-64.png", "assets/icon-180.png", "assets/icon-192.png", "assets/icon-512.png", "assets/icon-maskable-512.png",
  "examples/example-snapshot.js", "examples/example-calendar.js", "examples/example-projects.js", "examples/example-accounts.js", "examples/example-events.js", "examples/example-insights.js", "examples/example-ci-pack.js", "examples/example-sam-activity.js", "examples/example-sam-accounts.js", "docs/QUICK_START.md"];
const NEVER = /(^|\/)(Data|data)\/|config\.local\.js|keyring\.json|\.enc(\?|$)|\/repos\/|\/contents\//;
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("dash-shell-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;   // api.github.com and anything else off-site: browser default, never cached
  if (NEVER.test(u.pathname)) return;                     // browser default: network only, not cached
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && r.type === "basic") { const copy = r.clone(); u.search = ""; caches.open(CACHE).then(c => c.put(u.href, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(m => m || (e.request.mode === "navigate" ? caches.match("index.html") : Response.error()))));
});
