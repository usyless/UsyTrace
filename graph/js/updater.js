'use strict';

export function initUpdater() {
    const updateBtn = document.getElementById('updateAvailable');
    const forceRefreshBtn = document.getElementById('forceRefresh');

    if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) {
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            window.location.reload();
        });

        navigator.serviceWorker.register('./service-worker.js').then((registration) => {
            if (registration.waiting && navigator.serviceWorker.controller && updateBtn) {
                const waitingWorker = registration.waiting;
                updateBtn.addEventListener('click', () => {
                    waitingWorker.postMessage({ /** @export */ action: 'skipWaiting' });
                });
                updateBtn.classList.remove('hidden');
            }

            registration.addEventListener('updatefound', () => {
                const installingWorker = registration.installing;
                if (!installingWorker) return;
                installingWorker.addEventListener('statechange', () => {
                    if (installingWorker.state === 'installed' && navigator.serviceWorker.controller && updateBtn) {
                        updateBtn.addEventListener('click', () => {
                            installingWorker.postMessage({ /** @export */ action: 'skipWaiting' });
                        });
                        updateBtn.classList.remove('hidden');
                    }
                });
            });
        });

        forceRefreshBtn?.addEventListener('click', async () => {
            const expectedScope = new URL('./', location.href).href;
            const registration = await navigator.serviceWorker.getRegistration(expectedScope);
            if (registration && registration.scope === expectedScope) {
                await registration.unregister();
            }

            if (window.caches) {
                const cacheNames = await window.caches.keys();
                await Promise.all(
                    cacheNames
                        .filter(name => name.endsWith('-graph'))
                        .map(name => window.caches.delete(name))
                );
            }

            window.location.reload();
        });
    } else if (forceRefreshBtn) {
        forceRefreshBtn.disabled = true;
    }
}
