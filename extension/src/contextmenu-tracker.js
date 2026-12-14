(() => {
    'use strict';

    if (globalThis.__usytraceTrackerInstalled) return;
    globalThis.__usytraceTrackerInstalled = true;

    // Capture-phase listener records exact click coordinates and target
    // even if the website stops propagation on contextmenu.
    document.addEventListener('contextmenu', (e) => {
        globalThis.__usytraceLastContextMenu = {
            target: e.target instanceof Element ? e.target : null,
            clientX: e.clientX,
            clientY: e.clientY,
            timestamp: Date.now(),
        };
    }, true);
})();
