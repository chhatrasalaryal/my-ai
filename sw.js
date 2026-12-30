const C='myai-v1',F=['./','index.html','style.css','engine.js','app.js','sandbox.html','preview.html','icon.svg','manifest.webmanifest','vendor/marked.umd.js','vendor/purify.min.js'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(F)))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('myai-')&&x!==C).map(x=>caches.delete(x)))).then(()=>clients.claim())));
// Newest version first, saved copy when offline. AI requests are never touched or stored.
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
  e.respondWith(fetch(e.request).then(r=>{if(r.ok){const x=r.clone();caches.open(C).then(c=>c.put(e.request,x))}return r}).catch(()=>caches.match(e.request)))});
