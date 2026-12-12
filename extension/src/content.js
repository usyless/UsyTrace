(() => {
    'use strict';

    const ext = globalThis.extension;
    const finder = globalThis.UsyTraceImageFinder;
    if (!ext || !finder) return;

    /** @type {{ target: Element | null, clientX: number, clientY: number, timestamp: number }} */
    let lastContextMenu = {
        target: null,
        clientX: NaN,
        clientY: NaN,
        timestamp: 0,
    };

    // Capture-phase listener ensures we record the exact click coordinates and target
    // even if the website stops propagation on contextmenu.
    document.addEventListener('contextmenu', (e) => {
        lastContextMenu = {
            target: e.target instanceof Element ? e.target : null,
            clientX: e.clientX,
            clientY: e.clientY,
            timestamp: Date.now(),
        };
    }, true);

    /**
     * Convert a Blob into a base64 data URL.
     * @param {Blob} blob
     * @returns {Promise<string>}
     */
    function blobToDataUrl(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
            reader.readAsDataURL(blob);
        });
    }

    /**
     * Find an effective opaque background color for an element by walking up ancestors.
     * @param {Element} el
     * @returns {string}
     */
    function findEffectiveBackgroundColor(el) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
            try {
                const bg = getComputedStyle(cur).backgroundColor;
                if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
                    return bg;
                }
            } catch {
                break;
            }
            cur = cur.parentElement;
        }
        return '#ffffff';
    }

    /**
     * Rasterize an inline <svg> element to a PNG data URL, preserving computed styles.
     * @param {SVGSVGElement} svgEl
     * @returns {Promise<{ dataUrl: string, mimeType: string, filename: string }>}
     */
    async function rasterizeSvgElement(svgEl) {
        const rect = svgEl.getBoundingClientRect();
        const width = Math.max(1, Math.round(rect.width));
        const height = Math.max(1, Math.round(rect.height));

        const clone = /** @type {SVGSVGElement} */ (svgEl.cloneNode(true));
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
        clone.setAttribute('width', String(width));
        clone.setAttribute('height', String(height));
        if (!clone.getAttribute('viewBox')) {
            clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
        }

        // Inline key computed styles so external CSS rules (e.g. squig.link graph styles) survive serialization
        const styleProps = [
            'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity',
            'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin',
            'opacity', 'visibility', 'display', 'color',
            'font-family', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline'
        ];
        const origNodes = [svgEl, ...svgEl.querySelectorAll('*')];
        const cloneNodes = [clone, ...clone.querySelectorAll('*')];
        const len = Math.min(origNodes.length, cloneNodes.length);
        for (let i = 0; i < len; i++) {
            try {
                const cs = getComputedStyle(origNodes[i]);
                let inlineStyle = cloneNodes[i].getAttribute('style') || '';
                for (const prop of styleProps) {
                    const val = cs.getPropertyValue(prop);
                    if (val) {
                        inlineStyle += `${prop}:${val};`;
                    }
                }
                if (inlineStyle) {
                    cloneNodes[i].setAttribute('style', inlineStyle);
                }
            } catch {
                // Ignore inaccessible nodes
            }
        }

        const serialized = new XMLSerializer().serializeToString(clone);
        const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
        const svgUrl = URL.createObjectURL(svgBlob);

        try {
            const img = await new Promise((resolve, reject) => {
                const i = new Image();
                i.onload = () => resolve(i);
                i.onerror = () => reject(new Error('Failed to load serialized SVG'));
                i.src = svgUrl;
            });

            const scale = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(width * scale);
            canvas.height = Math.round(height * scale);
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = findEffectiveBackgroundColor(svgEl);
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.scale(scale, scale);
            ctx.drawImage(img, 0, 0, width, height);

            return {
                dataUrl: canvas.toDataURL('image/png'),
                mimeType: 'image/png',
                filename: 'usytrace-svg.png',
            };
        } finally {
            URL.revokeObjectURL(svgUrl);
        }
    }

    /**
     * Derive a clean filename from a URL or fallback name.
     * @param {string | null | undefined} url
     * @param {string} fallback
     * @returns {string}
     */
    function filenameFromUrl(url, fallback = 'image.png') {
        if (!url) return fallback;
        try {
            const parsed = new URL(url, document.baseURI);
            const segment = parsed.pathname.split('/').filter(Boolean).pop();
            if (segment && segment.length <= 120) {
                return decodeURIComponent(segment);
            }
        } catch {
            // ignore
        }
        return fallback;
    }

    /**
     * Extract either inline dataUrl or a resolved URL from a discovered candidate.
     * @param {import('./image-finder.js').ImageCandidate} candidate
     */
    async function resolveCandidatePayload(candidate) {
        if (candidate.kind === 'canvas' && candidate.element) {
            const canvas = /** @type {HTMLCanvasElement} */ (candidate.element);
            const dataUrl = canvas.toDataURL('image/png');
            return { kind: 'dataUrl', dataUrl, mimeType: 'image/png', filename: 'usytrace-canvas.png' };
        }

        if (candidate.kind === 'svg' && candidate.element) {
            const rasterized = await rasterizeSvgElement(/** @type {SVGSVGElement} */ (candidate.element));
            return { kind: 'dataUrl', ...rasterized };
        }

        if (candidate.kind === 'video' && candidate.element) {
            const video = /** @type {HTMLVideoElement} */ (candidate.element);
            if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = video.videoWidth;
                    canvas.height = video.videoHeight;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                    return {
                        kind: 'dataUrl',
                        dataUrl: canvas.toDataURL('image/png'),
                        mimeType: 'image/png',
                        filename: 'usytrace-video-frame.png',
                    };
                } catch {
                    // Tainted cross-origin video, fall back to poster URL if present
                }
            }
            if (candidate.url) {
                const resolved = new URL(candidate.url, document.baseURI).href;
                return { kind: 'url', url: resolved, filename: filenameFromUrl(resolved, 'poster.png') };
            }
            return null;
        }

        const rawUrl = candidate.url;
        if (!rawUrl) return null;

        if (rawUrl.startsWith('data:')) {
            const mimeMatch = /^data:([^;,]+)/i.exec(rawUrl);
            const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
            return { kind: 'dataUrl', dataUrl: rawUrl, mimeType, filename: 'usytrace-image.png' };
        }

        const resolvedUrl = new URL(rawUrl, document.baseURI).href;

        // blob: URLs must be fetched in the page's context because they are origin-scoped
        if (resolvedUrl.startsWith('blob:')) {
            const resp = await fetch(resolvedUrl);
            const blob = await resp.blob();
            const dataUrl = await blobToDataUrl(blob);
            return {
                kind: 'dataUrl',
                dataUrl,
                mimeType: blob.type || 'image/png',
                filename: 'usytrace-blob.png',
            };
        }

        return {
            kind: 'url',
            url: resolvedUrl,
            filename: filenameFromUrl(resolvedUrl, 'usytrace-image.png'),
        };
    }

    ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (!message || message.type !== 'find_nearest_image') return false;

        (async () => {
            try {
                const hasRecentClick = (Date.now() - lastContextMenu.timestamp) < 15000;
                const target = hasRecentClick ? lastContextMenu.target : null;
                const clickX = hasRecentClick ? lastContextMenu.clientX : NaN;
                const clickY = hasRecentClick ? lastContextMenu.clientY : NaN;

                const candidate = finder.findNearestImageInDocument(
                    document,
                    target,
                    clickX,
                    clickY,
                    {
                        detectHiddenImages: message.detectHiddenImages !== false,
                        maxSearchDistance: message.maxSearchDistance,
                    }
                );

                if (candidate) {
                    const payload = await resolveCandidatePayload(candidate);
                    if (payload) {
                        sendResponse({ ok: true, payload });
                        return;
                    }
                }

                // Fallback to browser-supplied srcUrl if present
                if (message.fallbackSrcUrl) {
                    const fallbackUrl = new URL(message.fallbackSrcUrl, document.baseURI).href;
                    sendResponse({
                        ok: true,
                        payload: {
                            kind: 'url',
                            url: fallbackUrl,
                            filename: filenameFromUrl(fallbackUrl, 'usytrace-image.png'),
                        },
                    });
                    return;
                }

                sendResponse({ ok: false, error: 'No image found near the clicked element.' });
            } catch (err) {
                sendResponse({ ok: false, error: err?.message || String(err) });
            }
        })();

        return true; // keep message channel open for async response
    });
})();
