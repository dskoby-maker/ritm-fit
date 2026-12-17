'use strict';
// Offline shell for the installed app. Always try the network first so new versions arrive at once;
// fall back to the saved copy only when there is no connection. Google Script requests are not touched.
const CACHE='ritm-shell-v4';
const SHELL=['./','index.html','ui.css','config.js','icons.js','core.js','app.js','manifest.webmanifest','Code.gs.txt',
 'assets/mark.svg','assets/icon-192.png','assets/icon-512.png','assets/Manrope_400Regular.woff','assets/Manrope_700Bold.woff','assets/Cormorant_600_cyrillic.woff2','assets/Cormorant_600_latin.woff2'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const req=e.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==location.origin)return;
  e.respondWith(fetch(req,{cache:'no-cache'}).then(res=>{
    if(res.ok){const copy=res.clone();caches.open(CACHE).then(c=>c.put(req,copy))}
    return res
  }).catch(()=>caches.match(req,{ignoreSearch:true}).then(hit=>hit||(req.mode==='navigate'?caches.match('index.html'):Response.error()))))
});
