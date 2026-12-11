const cacheName = 'v16';

const contentToCache = [
    './favicon.svg',

    './',
    './index.html',
    './usygraph.webmanifest',

    './css/main.css',
    './css/shared.css',
    './css/popup.css',

    './js/main.js',
    './js/about.js',
    './js/colors.js',
    './js/dsp.js',
    './js/export-ui.js',
    './js/graph.js',
    './js/ir-dsp.js',
    './js/math-ui.js',
    './js/measure-ui.js',
    './js/peq.js',
    './js/peq-ui.js',
    './js/popups.js',
    './js/state.js',
    './js/storage.js',
    './js/svg-preview.js',
    './js/themes.js',
    './js/updater.js',

    './shared/fr-dsp.js',
    './shared/fr-graph-core.js',

    './assets/fonts/open-sans-latin-400-normal.woff2',
    './assets/fonts/open-sans-latin-700-normal.woff2',
].map((c) => `${c}?version=${cacheName}`);

self.addEventListener('install', (e) => {
    e.waitUntil((async () => {
        const cache = await caches.open(cacheName);
        await Promise.allSettled(contentToCache.map(url => cache.add(url)));
    })());
});

self.addEventListener('activate', (e) => {
    e.waitUntil((async () => {
        const cacheNames = await caches.keys();
        await Promise.allSettled(
            cacheNames
                .filter(cn => cn !== cacheName)
                .map(cn => caches.delete(cn))
        );
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (!(req.url.startsWith('http:') || req.url.startsWith('https:'))) return;

    e.respondWith((async () => {
        let r = await caches.match(req, { ignoreSearch: true });
        if (!r) {
            r = await fetch(req);
            if (req.method === 'GET' && r.status === 200) {
                try {
                    const cache = await caches.open(cacheName);
                    await cache.put(req, r.clone());
                } catch (err) {
                    console.warn('Failed to cache resource:', req.url, err);
                }
            }
        }
        return r;
    })());
});

self.addEventListener('message', (e) => {
    if (e.data && e.data.action === 'skipWaiting') {
        self.skipWaiting();
    }
});
