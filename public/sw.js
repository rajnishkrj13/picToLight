const cacheName='swos-public-v1'
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(['/','/mark.svg','/warehouse.svg']))))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url)
 if(url.origin!==self.location.origin||event.request.method!=='GET'||!(url.pathname==='/'||url.pathname.startsWith('/assets/')||['/mark.svg','/warehouse.svg'].includes(url.pathname)))return
 event.respondWith(fetch(event.request).then(response=>{
 if(response.ok){const copy=response.clone();caches.open(cacheName).then(c=>c.put(event.request,copy))}
 return response
 }).catch(()=>caches.match(event.request)))
})
