const CACHE='naqla-v1.0.0';
const ASSETS=['./','./index.html','./app.js','./core.mjs','./engine.mjs','./pieces.mjs','./chess.mjs','./app.css','./manifest.webmanifest','./icon.svg','./icons/192.png','./icons/512.png','./engine/stockfish-19-lite-single.js','./engine/stockfish-19-lite-single.wasm'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('naqla-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
  e.respondWith(caches.match(e.request).then(cached=>cached||fetch(e.request).then(response=>{
    const url=new URL(e.request.url);
    if(response.ok&&ASSETS.some(asset=>new URL(asset,self.registration.scope).pathname===url.pathname)){
      const copy=response.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));
    }
    return response;
  }).catch(()=>e.request.mode==='navigate'?caches.match('./index.html'):Response.error())));
});
