const CACHE = "niko-jarvis-shell-1.1.1";
const RUNTIME = "niko-jarvis-gguf-runtime-v1";
const SHELL = ["./","./index.html","./style.css?v=1.1.1","./app.js?v=1.1.1",
  "./model.js?v=1.1.1","./qwen-store.js?v=1.1.1","./manifest.webmanifest","./icon-192.png","./icon-512.png"];
const ML = new Set([
  "@wllama/wllama@4.0.0/esm/index.js",
  "@wllama/wllama@4.0.0/esm/wasm/wllama.wasm",
  "@wllama/wllama-compat@4.0.0/wasm/wllama.wasm",
  "hash-wasm@4.12.0/dist/index.esm.js"
].map(p => "https://cdn.jsdelivr.net/npm/" + p));

self.addEventListener("install", e => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL.map(x => new Request(x, {cache:"reload"})));
  await self.skipWaiting();
})()));

self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) {
    if (k.startsWith("niko-jarvis-shell-") && k !== CACHE) await caches.delete(k);
  }
  await self.clients.claim();
})()));

async function cached(name, req) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (name === RUNTIME && r.ok && r.status === 200) {
    try { await c.put(req, r.clone()); } catch {}
  }
  return r;
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  // Only small runtime files enter Cache Storage. Never clone the model response.
  if (ML.has(req.url)) return e.respondWith(cached(RUNTIME, req));
  if (!req.url.startsWith(self.registration.scope)) return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req, {cache:"no-cache"}).catch(async () =>
      (await caches.open(CACHE)).match("./index.html")));
  } else {
    e.respondWith(cached(CACHE, req));
  }
});
