(() => {
    'use strict';

    const ext = globalThis.extension;
    const common = globalThis.UsyTraceCommon;
    if (!ext || !common) return;

    const els = {
        openMode: /** @type {HTMLSelectElement} */ (document.getElementById('openMode')),
        popupSizeRow: document.getElementById('popupSizeRow'),
        popupWidth: /** @type {HTMLInputElement} */ (document.getElementById('popupWidth')),
        popupHeight: /** @type {HTMLInputElement} */ (document.getElementById('popupHeight')),
        autoFocus: /** @type {HTMLInputElement} */ (document.getElementById('autoFocus')),
        detectHiddenImages: /** @type {HTMLInputElement} */ (document.getElementById('detectHiddenImages')),
        maxSearchDistance: /** @type {HTMLInputElement} */ (document.getElementById('maxSearchDistance')),
        usytraceUrl: /** @type {HTMLInputElement} */ (document.getElementById('usytraceUrl')),
        resetUrl: document.getElementById('resetUrl'),
        resetAll: document.getElementById('resetAll'),
        saveStatus: document.getElementById('saveStatus'),
        versionDisplay: document.getElementById('versionDisplay'),
    };

    let statusTimer = null;

    function showSaved(text = 'Saved') {
        if (!els.saveStatus) return;
        els.saveStatus.textContent = text;
        els.saveStatus.classList.add('visible');
        clearTimeout(statusTimer);
        statusTimer = setTimeout(() => {
            els.saveStatus.classList.remove('visible');
        }, 1600);
    }

    function updatePopupControlsState() {
        const isPopup = els.openMode.value === 'popup';
        els.popupSizeRow.classList.toggle('disabled', !isPopup);
        els.popupWidth.disabled = !isPopup;
        els.popupHeight.disabled = !isPopup;
    }

    function applyToUI(settings) {
        els.openMode.value = settings.openMode;
        els.popupWidth.value = String(settings.popupWidth);
        els.popupHeight.value = String(settings.popupHeight);
        els.autoFocus.checked = settings.autoFocus;
        els.detectHiddenImages.checked = settings.detectHiddenImages;
        els.maxSearchDistance.value = String(settings.maxSearchDistance);
        els.usytraceUrl.value = settings.usytraceUrl;
        updatePopupControlsState();
    }

    async function persistFromUI() {
        const updated = await common.saveSettings({
            openMode: els.openMode.value,
            popupWidth: Number(els.popupWidth.value),
            popupHeight: Number(els.popupHeight.value),
            autoFocus: els.autoFocus.checked,
            detectHiddenImages: els.detectHiddenImages.checked,
            maxSearchDistance: Number(els.maxSearchDistance.value),
            usytraceUrl: els.usytraceUrl.value,
        });
        applyToUI(updated);
        showSaved('Saved');
    }

    async function init() {
        const manifest = ext.runtime.getManifest?.();
        if (manifest?.version && els.versionDisplay) {
            els.versionDisplay.textContent = `v${manifest.version}`;
        }

        const settings = await common.loadSettings();
        applyToUI(settings);

        els.openMode.addEventListener('change', () => {
            updatePopupControlsState();
            void persistFromUI();
        });
        els.popupWidth.addEventListener('change', () => void persistFromUI());
        els.popupHeight.addEventListener('change', () => void persistFromUI());
        els.autoFocus.addEventListener('change', () => void persistFromUI());
        els.detectHiddenImages.addEventListener('change', () => void persistFromUI());
        els.maxSearchDistance.addEventListener('change', () => void persistFromUI());
        els.usytraceUrl.addEventListener('change', () => void persistFromUI());

        els.resetUrl.addEventListener('click', () => {
            els.usytraceUrl.value = common.DEFAULT_USYTRACE_URL;
            void persistFromUI();
        });

        els.resetAll.addEventListener('click', async () => {
            const defaults = await common.saveSettings({ ...common.DEFAULT_SETTINGS });
            applyToUI(defaults);
            showSaved('Reset to defaults');
        });
    }

    void init();
})();
