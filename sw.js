/* Service worker minimal: hanya agar aplikasi bisa dipasang.
   Sengaja TIDAK menyimpan cache, supaya update lewat version.js selalu langsung terpakai. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
