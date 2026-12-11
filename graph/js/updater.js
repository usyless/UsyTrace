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
            const registrations = await navigator.serviceWorker.getRegistrations();

            if (registrations && registrations.length) {
                for (const registration of registrations) {
                    await registration.unregister();
                }
            }

            if (window.caches) {
                const cacheNames = await window.caches.keys();
                await Promise.all(cacheNames.map(name => window.caches.delete(name)));
            }

            window.location.reload();
        });
    } else if (forceRefreshBtn) {
        forceRefreshBtn.disabled = true;
    }
}
