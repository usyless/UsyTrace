(() => {
    'use strict';

    // Guard against duplicate execution on the same tab load
    if (globalThis.__usytraceReceiverRunning) return;
    globalThis.__usytraceReceiverRunning = true;

    const ext = (typeof browser !== 'undefined' && browser?.runtime?.sendMessage)
        ? browser
        : (typeof chrome !== 'undefined' ? chrome : null);
    if (!ext) return;

    /**
     * Decode a base64 data URL into a Blob without using fetch (avoids CSP issues).
     * @param {string} dataUrl
     * @param {string} fallbackMime
     * @returns {{ blob: Blob, mimeType: string }}
     */
    function dataUrlToBlob(dataUrl, fallbackMime = 'image/png') {
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx === -1) {
            throw new Error('Malformed data URL');
        }
        const header = dataUrl.slice(0, commaIdx);
        const body = dataUrl.slice(commaIdx + 1);
        const mimeMatch = /^data:([^;,]+)/i.exec(header);
        const mimeType = mimeMatch ? mimeMatch[1] : fallbackMime;
        const isBase64 = /;base64/i.test(header);

        let bytes;
        if (isBase64) {
            const binary = atob(body);
            bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) {
                bytes[i] = binary.charCodeAt(i);
            }
        } else {
            const decoded = decodeURIComponent(body);
            bytes = new TextEncoder().encode(decoded);
        }

        return { blob: new Blob([bytes], { type: mimeType }), mimeType };
    }

    /**
     * Rasterize an SVG Blob to a PNG Blob so UsyTrace's createImageBitmap() accepts it.
     * @param {Blob} svgBlob
     * @returns {Promise<Blob>}
     */
    async function rasterizeSvgBlobToPng(svgBlob) {
        const url = URL.createObjectURL(svgBlob);
        try {
            const img = await new Promise((resolve, reject) => {
                const i = new Image();
                i.onload = () => resolve(i);
                i.onerror = () => reject(new Error('Failed to decode SVG image'));
                i.src = url;
            });
            const width = Math.max(1, img.naturalWidth || 1200);
            const height = Math.max(1, img.naturalHeight || 800);
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);

            const pngBlob = await new Promise((resolve, reject) => {
                canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas toBlob failed'))), 'image/png');
            });
            return pngBlob;
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    /**
     * Wait for the UsyTrace #fileInput element to exist in the DOM.
     * @param {number} timeoutMs
     * @returns {Promise<HTMLInputElement | null>}
     */
    function waitForFileInput(timeoutMs = 8000) {
        const existing = document.getElementById('fileInput');
        if (existing) return Promise.resolve(/** @type {HTMLInputElement} */ (existing));

        return new Promise((resolve) => {
            const start = Date.now();
            const timer = setInterval(() => {
                const el = document.getElementById('fileInput');
                if (el) {
                    clearInterval(timer);
                    resolve(/** @type {HTMLInputElement} */ (el));
                } else if (Date.now() - start >= timeoutMs) {
                    clearInterval(timer);
                    resolve(null);
                }
            }, 50);
        });
    }

    /**
     * Dispatch the File to UsyTrace's #fileInput, retrying briefly if main.min.js
     * is still finishing its module initialization.
     * @param {HTMLInputElement} fileInput
     * @param {File} file
     */
    async function deliverFileToUsyTrace(fileInput, file) {
        const queueEl = document.getElementById('imageQueueInner');
        const initialCount = queueEl ? queueEl.querySelectorAll('img').length : 0;

        const dispatchOnce = () => {
            const dt = new DataTransfer();
            dt.items.add(file);
            fileInput.files = dt.files;
            fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        };

        // Try immediately, then verify the image appeared in #imageQueueInner
        for (let attempt = 0; attempt < 20; attempt++) {
            dispatchOnce();
            await new Promise((r) => setTimeout(r, 200));
            const currentCount = queueEl ? queueEl.querySelectorAll('img').length : 0;
            if (currentCount > initialCount) {
                return true;
            }
        }
        return false;
    }

    (async () => {
        try {
            const response = await ext.runtime.sendMessage({ type: 'consume_pending_image' });
            if (!response?.ok || !response.image?.dataUrl) return;

            const { dataUrl, mimeType: rawMime, filename: rawName } = response.image;
            let { blob, mimeType } = dataUrlToBlob(dataUrl, rawMime || 'image/png');
            let filename = rawName || 'usytrace-image.png';

            if (mimeType === 'image/svg+xml') {
                blob = await rasterizeSvgBlobToPng(blob);
                mimeType = 'image/png';
                filename = filename.replace(/\.svg$/i, '') + '.png';
            }

            const file = new File([blob], filename, { type: mimeType });
            const fileInput = await waitForFileInput();
            if (!fileInput) {
                console.warn('[UsyTrace Extension] Could not find #fileInput on UsyTrace page.');
                return;
            }

            await deliverFileToUsyTrace(fileInput, file);
        } catch (err) {
            console.error('[UsyTrace Extension] Failed to deliver image to UsyTrace:', err);
        } finally {
            globalThis.__usytraceReceiverRunning = false;
        }
    })();
})();
