// Lets the game start without internet, and faster with it. The page itself always comes from the server when that answers, so
// nobody plays an old version (rooms need the same one). Everything it uses comes from here first.
const KEPT = "genjiball";
/** Wait this long for the page before the kept one is used. */
const PATIENCE = 3000;
const SOUNDS = ["bounce", "dash", "go", "hit", "hum", "lost", "out", "swing", "tick", "won"].map((name) => `/sounds/${name}.flac`);
const OTHER = ["/fighter.glb", "/favicon.svg", ...SOUNDS];

const get = (path) => fetch(path, { cache: "no-cache" }).then((r) => (r.ok ? r : Promise.reject(new Error(`${path}: ${r.status}`))));
const filesIn = (text) => [...new Set([...text.matchAll(/[\w-]+-[\w-]{8}\.(?:js|css|woff2)/g)].map(([name]) => `/assets/${name}`))];

/** Keeps this page and what it needs, and lets go of what older ones needed. The page goes in last: it never points at something missing. */
async function keep(page) {
  const cache = await caches.open(KEPT), old = await cache.match("/"), text = await page.clone().text();
  if (old && (await old.text()) === text) return;
  const files = filesIn(text), has = async (path) => !!(await cache.match(path));
  const add = async (path) => (await has(path)) || cache.put(path, await get(path));
  await Promise.all(files.map(add));
  for (const css of files.filter((f) => f.endsWith(".css"))) {
    const fonts = filesIn(await (await cache.match(css)).text());
    await Promise.all(fonts.map(add));
    files.push(...fonts);
  }
  // these keep their names, so they may have changed
  await Promise.all(OTHER.map(async (path) => cache.put(path, await get(path))));
  await cache.put("/", page);
  for (const { url } of await cache.keys()) {
    const { pathname } = new URL(url);
    if (pathname.startsWith("/assets/") && !files.includes(pathname)) await cache.delete(url);
  }
}

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(get("/").then(keep));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

async function page(e) {
  const late = new Promise((_, no) => setTimeout(() => no(new Error("late")), PATIENCE)), fresh = fetch(e.request);
  // even when it's late, it's there for the next time
  e.waitUntil(fresh.then((r) => r.ok && keep(r.clone())).catch(() => {}));
  try {
    return (await Promise.race([fresh, late])).clone();
  } catch {
    return (await caches.match("/")) ?? fresh;
  }
}
self.addEventListener("fetch", (e) => {
  const { method, mode, url } = e.request, { origin, pathname } = new URL(url);
  if (method !== "GET" || origin !== location.origin || pathname.startsWith("/api/")) return;
  if (mode === "navigate") {
    if (pathname === "/") e.respondWith(page(e));
  } else if (pathname.startsWith("/assets/") || OTHER.includes(pathname)) e.respondWith(caches.match(pathname).then((r) => r ?? fetch(e.request)));
});
