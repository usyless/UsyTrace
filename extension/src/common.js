(() => {
    'use strict';

    globalThis.chromeMode = false;

    /** @type {typeof browser} */
    const rawApi = (typeof browser !== 'undefined' && browser?.runtime?.getManifest)
        ? browser
        : (typeof chrome !== 'undefined' ? chrome : null);

    if (rawApi) {
        globalThis.extension = (Number(rawApi.runtime.getManifest().manifest_version) === 2)
            ? rawApi
            : (() => {
                globalThis.chromeMode = true;
                return rawApi;
            })();
    }

    const DEFAULT_USYTRACE_URL = 'https://usyless.uk/trace/';

    const DEFAULT_SETTINGS = Object.freeze({
        openMode: 'tab', // 'tab' | 'popup'
        popupWidth: 1200,
        popupHeight: 820,
        usytraceUrl: DEFAULT_USYTRACE_URL,
        detectHiddenImages: true,
        maxSearchDistance: 600,
        autoFocus: true,
    });

    const SETTINGS_STORAGE_KEY = 'usytrace_extension_settings';

    /**
     * Normalize and validate a UsyTrace URL.
     * Falls back to the official URL if invalid or non-http(s).
     * @param {unknown} raw
     * @returns {string}
     */
    function normalizeUsytraceUrl(raw) {
        if (typeof raw !== 'string') return DEFAULT_USYTRACE_URL;
        const trimmed = raw.trim();
        if (!trimmed) return DEFAULT_USYTRACE_URL;
        try {
            const parsed = new URL(trimmed);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                return DEFAULT_USYTRACE_URL;
            }
            return parsed.href;
        } catch {
            return DEFAULT_USYTRACE_URL;
        }
    }

    /**
     * Sanitize and merge partial settings with defaults.
     * @param {Record<string, unknown> | null | undefined} input
     */
    function sanitizeSettings(input) {
        const src = (input && typeof input === 'object') ? input : {};
        const openMode = (src.openMode === 'popup' || src.openMode === 'tab')
            ? src.openMode
            : DEFAULT_SETTINGS.openMode;

        const clampInt = (val, min, max, fallback) => {
            const n = Number(val);
            if (!Number.isFinite(n)) return fallback;
            return Math.min(max, Math.max(min, Math.round(n)));
        };

        return {
            openMode,
            popupWidth: clampInt(src.popupWidth, 400, 3840, DEFAULT_SETTINGS.popupWidth),
            popupHeight: clampInt(src.popupHeight, 300, 2160, DEFAULT_SETTINGS.popupHeight),
            usytraceUrl: normalizeUsytraceUrl(src.usytraceUrl),
            detectHiddenImages: typeof src.detectHiddenImages === 'boolean'
                ? src.detectHiddenImages
                : DEFAULT_SETTINGS.detectHiddenImages,
            maxSearchDistance: clampInt(src.maxSearchDistance, 0, 10000, DEFAULT_SETTINGS.maxSearchDistance),
            autoFocus: typeof src.autoFocus === 'boolean'
                ? src.autoFocus
                : DEFAULT_SETTINGS.autoFocus,
        };
    }

    /**
     * Load settings from extension storage.
     * @returns {Promise<typeof DEFAULT_SETTINGS>}
     */
    async function loadSettings() {
        if (!globalThis.extension?.storage?.local) {
            return { ...DEFAULT_SETTINGS };
        }
        try {
            const stored = await globalThis.extension.storage.local.get(SETTINGS_STORAGE_KEY);
            return sanitizeSettings(stored?.[SETTINGS_STORAGE_KEY]);
        } catch {
            return { ...DEFAULT_SETTINGS };
        }
    }

    /**
     * Save settings to extension storage.
     * @param {Partial<typeof DEFAULT_SETTINGS>} partial
     * @returns {Promise<typeof DEFAULT_SETTINGS>}
     */
    async function saveSettings(partial) {
        const current = await loadSettings();
        const merged = sanitizeSettings({ ...current, ...partial });
        if (globalThis.extension?.storage?.local) {
            await globalThis.extension.storage.local.set({ [SETTINGS_STORAGE_KEY]: merged });
        }
        return merged;
    }

    globalThis.UsyTraceCommon = {
        DEFAULT_USYTRACE_URL,
        DEFAULT_SETTINGS,
        SETTINGS_STORAGE_KEY,
        normalizeUsytraceUrl,
        sanitizeSettings,
        loadSettings,
        saveSettings,
    };
})();
