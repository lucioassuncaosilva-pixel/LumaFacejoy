/* Permite abrir o app sem internet. Online, busca sempre a versão publicada mais recente. */
const PREFIXO = 'luma-agenda-';
const CACHE = PREFIXO + 'v4';
const ARQUIVOS = ['./', 'index.html', 'style.css', 'regras.js', 'app.js', 'manifest.webmanifest', 'logo.png', 'icon-192.png', 'icon-512.png', 'icon-maskable.png'];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  // Apaga só caches antigos deste app (outros sites seus no github.io dividem o mesmo espaço).
  ev.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIXO) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return;
  const rede = fetch(req.url, { cache: 'no-cache' }).then(async (r) => {
    if (r.ok) await (await caches.open(CACHE)).put(req.url, r.clone());
    return r;
  });
  ev.waitUntil(rede.catch(() => {}));
  ev.respondWith((async () => {
    const guardado = () => caches.open(CACHE).then((c) => c.match(req.url, { ignoreSearch: true }));
    const espera = new Promise((ok) => setTimeout(ok, 3000)); // internet lenta: usa a cópia guardada
    const r = await Promise.race([rede.catch(() => null), espera]);
    return r || (await guardado()) || rede;
  })());
});
