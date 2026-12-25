'use strict';

if (typeof globalThis.chromeMode === 'undefined') {
    importScripts(chrome.runtime.getURL('/common.js'));
}

const ext = globalThis.extension;
const common = globalThis.UsyTraceCommon;

const MENU_ID = 'usytrace-open-nearest-image';
const SESSION_KEY_PREFIX = 'usytrace_pending_tab_';

/** @type {Map<number, { dataUrl: string, mimeType: string, filename: string, createdAt: number }>} */
const pendingImages = new Map();

/**
 * Convert an ArrayBuffer to a base64 data URL without relying on FileReader
 * (which is unavailable in MV3 service workers).
 * @param {ArrayBuffer} buffer
 * @param {string} mimeType
 * @returns {string}
 */
function arrayBufferToDataUrl(buffer, mimeType) {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    const chunks = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
        chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
    }
    return `data:${mimeType};base64,${btoa(chunks.join(''))}`;
}

/**
 * Guess an image MIME type from response header or URL extension.
 * @param {string | null} contentType
 * @param {string} url
 * @returns {string}
 */
function inferImageMimeType(contentType, url) {
    if (contentType) {
        const clean = contentType.split(';')[0].trim().toLowerCase();
        if (clean.startsWith('image/')) return clean;
    }
    const lowerUrl = (url || '').split(/[?#]/)[0].toLowerCase();
    if (lowerUrl.endsWith('.png')) return 'image/png';
    if (lowerUrl.endsWith('.jpg') || lowerUrl.endsWith('.jpeg')) return 'image/jpeg';
    if (lowerUrl.endsWith('.webp')) return 'image/webp';
    if (lowerUrl.endsWith('.gif')) return 'image/gif';
    if (lowerUrl.endsWith('.bmp')) return 'image/bmp';
    if (lowerUrl.endsWith('.avif')) return 'image/avif';
    if (lowerUrl.endsWith('.svg')) return 'image/svg+xml';
    return 'image/png';
}

/**
 * Store a pending image payload for a newly opened UsyTrace tab.
 * Persists in both memory and storage.session (if available) to survive MV3 worker suspension.
 * @param {number} tabId
 * @param {{ dataUrl: string, mimeType: string, filename: string }} payload
 */
async function setPendingImage(tabId, payload) {
    const record = { ...payload, createdAt: Date.now() };
    pendingImages.set(tabId, record);
    if (ext.storage?.session) {
        try {
            await ext.storage.session.set({ [`${SESSION_KEY_PREFIX}${tabId}`]: record });
        } catch {
            // Exceeded session storage quota or unavailable; in-memory Map still holds it
        }
    }
}

/**
 * Check if there is a pending image for a tabId.
 * @param {number} tabId
 */
async function hasPendingImage(tabId) {
    if (pendingImages.has(tabId)) return true;
    if (ext.storage?.session) {
        try {
            const key = `${SESSION_KEY_PREFIX}${tabId}`;
            const res = await ext.storage.session.get(key);
            if (res?.[key]) {
                pendingImages.set(tabId, res[key]);
                return true;
            }
        } catch {
            // ignore
        }
    }
    return false;
}

/**
 * Retrieve and remove the pending image for a tabId.
 * @param {number} tabId
 */
async function consumePendingImage(tabId) {
    let record = pendingImages.get(tabId) || null;
    pendingImages.delete(tabId);
    if (ext.storage?.session) {
        const key = `${SESSION_KEY_PREFIX}${tabId}`;
        try {
            if (!record) {
                const res = await ext.storage.session.get(key);
                record = res?.[key] || null;
            }
            await ext.storage.session.remove(key);
        } catch {
            // ignore
        }
    }
    return record;
}

/**
 * Briefly flash an error badge on the toolbar icon to give non-intrusive feedback.
 * @param {string} title
 */
function flashErrorBadge(title) {
    const actionApi = ext.action || ext.browserAction;
    if (!actionApi) return;
    try {
        actionApi.setBadgeText?.({ text: '!' });
        actionApi.setBadgeBackgroundColor?.({ color: '#fe6b8b' });
        actionApi.setTitle?.({ title: `UsyTrace: ${title}` });
        setTimeout(() => {
            try {
                actionApi.setBadgeText?.({ text: '' });
                actionApi.setTitle?.({ title: 'UsyTrace Settings' });
            } catch {
                // ignore
            }
        }, 4000);
    } catch {
        // ignore
    }
}

/**
 * Fetch an image URL from the background script (bypasses CORS via host permissions).
 * @param {string} url
 * @param {string} filename
 */
async function fetchImageAsDataUrl(url, filename) {
    let response;
    try {
        response = await fetch(url, { credentials: 'include' });
        if (!response.ok) {
            response = await fetch(url, { credentials: 'omit' });
        }
    } catch {
        response = await fetch(url);
    }

    if (!response.ok) {
        throw new Error(`HTTP ${response.status} fetching image`);
    }

    const buffer = await response.arrayBuffer();
    if (!buffer || buffer.byteLength === 0) {
        throw new Error('Fetched image was empty');
    }

    const mimeType = inferImageMimeType(response.headers.get('content-type'), url);
    const dataUrl = arrayBufferToDataUrl(buffer, mimeType);
    return {
        dataUrl,
        mimeType,
        filename: filename || 'usytrace-image.png',
    };
}

/**
 * Dynamically inject the image finder and content resolver into the clicked tab/frame.
 * @param {number} tabId
 * @param {number | undefined} frameId
 */
async function injectFinderScripts(tabId, frameId) {
    const files = ['/image-finder.js', '/content.js'];
    if (ext.scripting?.executeScript) {
        const target = Number.isInteger(frameId) ? { tabId, frameIds: [frameId] } : { tabId };
        await ext.scripting.executeScript({ target, files });
    } else if (ext.tabs?.executeScript) {
        for (const file of files) {
            const details = Number.isInteger(frameId) ? { file, frameId } : { file };
            await ext.tabs.executeScript(tabId, details);
        }
    }
}

/**
 * Inject the receiver script into the opened UsyTrace tab.
 * @param {number} tabId
 */
async function injectReceiverScript(tabId) {
    if (ext.scripting?.executeScript) {
        await ext.scripting.executeScript({
            target: { tabId },
            files: ['/usytrace-receiver.js'],
        });
    } else if (ext.tabs?.executeScript) {
        await ext.tabs.executeScript(tabId, {
            file: '/usytrace-receiver.js',
        });
    }
}

/**
 * Open the UsyTrace website in a new tab or popup window and queue the image for injection.
 * @param {{ dataUrl: string, mimeType: string, filename: string }} imagePayload
 * @param {typeof common.DEFAULT_SETTINGS} settings
 */
async function openUsyTraceWithImage(imagePayload, settings) {
    let tabId = null;

    if (settings.openMode === 'popup') {
        const win = await ext.windows.create({
            url: settings.usytraceUrl,
            type: 'popup',
            width: settings.popupWidth,
            height: settings.popupHeight,
            focused: settings.autoFocus,
        });
        tabId = win?.tabs?.[0]?.id ?? null;
    } else {
        const tab = await ext.tabs.create({
            url: settings.usytraceUrl,
            active: settings.autoFocus,
        });
        tabId = tab?.id ?? null;
    }

    if (tabId == null) {
        throw new Error('Failed to open UsyTrace tab');
    }

    await setPendingImage(tabId, imagePayload);

    // If the tab already finished loading synchronously (rare, e.g. cached), inject immediately
    try {
        const currentTab = await ext.tabs.get(tabId);
        if (currentTab?.status === 'complete') {
            await injectReceiverScript(tabId);
        }
    } catch {
        // tabs.onUpdated will handle injection once complete
    }
}

let contextMenuSetupQueue = Promise.resolve();

/**
 * Register the right-click context menu item cleanly.
 */
function setupContextMenu() {
    contextMenuSetupQueue = contextMenuSetupQueue.then(async () => {
        try {
            if (globalThis.chromeMode) {
                await new Promise((resolve) => ext.contextMenus.removeAll(() => {
                    void ext.runtime?.lastError;
                    resolve();
                }));
            } else {
                await ext.contextMenus.removeAll();
            }
        } catch {
            // ignore
        }
        try {
            ext.contextMenus.create(
                {
                    id: MENU_ID,
                    title: 'Open nearest image in UsyTrace',
                    contexts: ['all'],
                },
                () => {
                    void ext.runtime?.lastError;
                }
            );
        } catch (err) {
            console.error('[UsyTrace] Failed to create context menu:', err);
        }
    });
    return contextMenuSetupQueue;
}

ext.runtime.onInstalled.addListener(() => {
    void setupContextMenu();
});

ext.runtime.onStartup?.addListener(() => {
    void setupContextMenu();
});

// Ensure menu exists when Firefox MV2 non-persistent background wakes up
void setupContextMenu();

// Clicking toolbar icon opens Settings
const actionApi = ext.action || ext.browserAction;
actionApi?.onClicked.addListener(() => {
    void ext.runtime.openOptionsPage();
});

// Handle right-click context menu activation
ext.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId !== MENU_ID) return;

    const settings = await common.loadSettings();
    let candidatePayload = null;

    // 1. Dynamically inject image finder into the clicked tab/frame and ask for the nearest (or hidden) image
    if (tab?.id != null && tab.id >= 0) {
        try {
            await injectFinderScripts(tab.id, info.frameId);
            const msgOptions = Number.isInteger(info.frameId) ? { frameId: info.frameId } : undefined;
            const response = await ext.tabs.sendMessage(
                tab.id,
                {
                    type: 'find_nearest_image',
                    detectHiddenImages: settings.detectHiddenImages,
                    maxSearchDistance: settings.maxSearchDistance,
                    fallbackSrcUrl: info.srcUrl || null,
                },
                msgOptions
            );
            if (response?.ok && response.payload) {
                candidatePayload = response.payload;
            }
        } catch {
            // Scripts cannot be injected on restricted pages (e.g. native image viewer)
        }
    }

    // 2. Fallback to browser-provided srcUrl if content script could not respond
    if (!candidatePayload && info.srcUrl) {
        candidatePayload = {
            kind: 'url',
            url: info.srcUrl,
            filename: 'usytrace-image.png',
        };
    }

    if (!candidatePayload) {
        flashErrorBadge('No image found near clicked element');
        return;
    }

    try {
        let finalImage;
        if (candidatePayload.kind === 'dataUrl') {
            finalImage = {
                dataUrl: candidatePayload.dataUrl,
                mimeType: candidatePayload.mimeType || 'image/png',
                filename: candidatePayload.filename || 'usytrace-image.png',
            };
        } else {
            finalImage = await fetchImageAsDataUrl(candidatePayload.url, candidatePayload.filename);
        }

        await openUsyTraceWithImage(finalImage, settings);
    } catch (err) {
        console.error('[UsyTrace] Failed to open image in UsyTrace:', err);
        flashErrorBadge(err?.message || 'Failed to load image');
    }
});

// Inject receiver script once the opened UsyTrace tab finishes loading
ext.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
    if (changeInfo.status !== 'complete') return;
    if (!(await hasPendingImage(tabId))) return;

    try {
        await injectReceiverScript(tabId);
    } catch (err) {
        console.error('[UsyTrace] Failed to inject receiver into UsyTrace tab:', err);
    }
});

// Clean up pending image if the tab is closed before loading finishes
ext.tabs.onRemoved.addListener((tabId) => {
    void consumePendingImage(tabId);
});

// Handle messages from receiver script and settings page
ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message.type !== 'string') return false;

    if (message.type === 'consume_pending_image') {
        const tabId = sender?.tab?.id;
        if (tabId == null) {
            sendResponse({ ok: false });
            return false;
        }
        (async () => {
            const record = await consumePendingImage(tabId);
            if (record) {
                sendResponse({ ok: true, image: record });
            } else {
                sendResponse({ ok: false });
            }
        })();
        return true;
    }

    if (message.type === 'get_settings') {
        common.loadSettings().then((settings) => sendResponse(settings));
        return true;
    }

    if (message.type === 'save_settings') {
        common.saveSettings(message.settings).then((settings) => sendResponse(settings));
        return true;
    }

    return false;
});
