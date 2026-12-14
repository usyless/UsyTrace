(() => {
    'use strict';

    if (globalThis.UsyTraceImageFinder) return;

    const MIN_IMAGE_DIM = 3;
    const PREFERRED_MIN_DIM = 40;
    const SMALL_AREA_THRESHOLD = 4096; // 64x64

    /**
     * Compute shortest Euclidean distance from point (x, y) to an axis-aligned rect.
     * Returns 0 if (x, y) is inside or on the boundary of rect.
     * @param {number} x
     * @param {number} y
     * @param {{left: number, top: number, right: number, bottom: number}} rect
     * @returns {number}
     */
    function pointToRectDistance(x, y, rect) {
        const dx = Math.max(rect.left - x, 0, x - rect.right);
        const dy = Math.max(rect.top - y, 0, y - rect.bottom);
        return Math.hypot(dx, dy);
    }

    /**
     * Extract the first valid url(...) from a CSS background-image value.
     * @param {string | null | undefined} bgValue
     * @returns {string | null}
     */
    function extractBackgroundImageUrl(bgValue) {
        if (!bgValue || bgValue === 'none') return null;
        const regex = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)"'\s]+))\s*\)/gi;
        let match;
        while ((match = regex.exec(bgValue)) !== null) {
            const url = (match[1] ?? match[2] ?? match[3] ?? '').trim();
            if (url && !url.startsWith('#')) {
                return url;
            }
        }
        return null;
    }

    /**
     * Pick the highest-resolution URL from a srcset attribute string.
     * @param {string | null | undefined} srcset
     * @returns {string | null}
     */
    function parseBestSrcsetUrl(srcset) {
        if (!srcset || typeof srcset !== 'string') return null;
        let bestUrl = null;
        let bestScore = -1;
        for (const part of srcset.split(',')) {
            const tokens = part.trim().split(/\s+/);
            if (!tokens[0]) continue;
            const url = tokens[0];
            const descriptor = tokens[1] || '1x';
            let score = 1;
            if (descriptor.endsWith('w')) {
                score = parseFloat(descriptor) || 1;
            } else if (descriptor.endsWith('x')) {
                score = (parseFloat(descriptor) || 1) * 1000;
            }
            if (score > bestScore) {
                bestScore = score;
                bestUrl = url;
            }
        }
        return bestUrl;
    }

    /**
     * Compute DOM ancestor distance between two nodes (lower = closer in DOM tree).
     * Returns Infinity if no common ancestor within maxDepth.
     * @param {Node | null} a
     * @param {Node | null} b
     * @param {number} [maxDepth=12]
     * @returns {number}
     */
    function domAncestorDistance(a, b, maxDepth = 12) {
        if (!a || !b) return Infinity;
        if (a === b) return 0;
        const ancestorsA = new Map();
        let cur = a;
        let depth = 0;
        while (cur && depth <= maxDepth) {
            ancestorsA.set(cur, depth);
            cur = cur.parentNode || cur.host || null;
            depth++;
        }
        cur = b;
        depth = 0;
        while (cur && depth <= maxDepth) {
            if (ancestorsA.has(cur)) {
                return ancestorsA.get(cur) + depth;
            }
            cur = cur.parentNode || cur.host || null;
            depth++;
        }
        return Infinity;
    }

    /**
     * Select the best image candidate from a scored list.
     * Pure function so it can be unit-tested without a browser DOM.
     *
     * @typedef {Object} ImageCandidate
     * @property {'img' | 'canvas' | 'svg' | 'video' | 'background'} kind
     * @property {string | null} [url]
     * @property {{left: number, top: number, right: number, bottom: number, width: number, height: number}} rect
     * @property {boolean} [isDirectTarget]
     * @property {number} [stackIndex]  // Index in elementsFromPoint (Infinity if not in stack)
     * @property {number} [domDistance] // DOM ancestor distance to clicked element
     * @property {*} [element]
     *
     * @param {ImageCandidate[]} candidates
     * @param {number} clickX
     * @param {number} clickY
     * @param {{ detectHiddenImages?: boolean, maxSearchDistance?: number }} [options]
     * @returns {ImageCandidate | null}
     */
    function selectBestCandidate(candidates, clickX, clickY, options = {}) {
        const detectHiddenImages = options.detectHiddenImages !== false;
        const maxSearchDistance = Number.isFinite(options.maxSearchDistance)
            ? options.maxSearchDistance
            : 600;

        if (!Array.isArray(candidates) || candidates.length === 0) return null;

        const valid = candidates.filter((c) => {
            if (!c || !c.rect) return false;
            return c.rect.width >= MIN_IMAGE_DIM && c.rect.height >= MIN_IMAGE_DIM;
        });
        if (valid.length === 0) return null;

        const enriched = valid.map((c) => {
            const width = c.rect.width;
            const height = c.rect.height;
            const area = width * height;
            const minDim = Math.min(width, height);
            const dist = pointToRectDistance(clickX, clickY, c.rect);
            const stackIndex = Number.isFinite(c.stackIndex) ? c.stackIndex : Infinity;
            const domDistance = Number.isFinite(c.domDistance) ? c.domDistance : Infinity;
            const isLarge = minDim >= PREFERRED_MIN_DIM && area >= SMALL_AREA_THRESHOLD;
            return { candidate: c, area, minDim, dist, stackIndex, domDistance, isLarge };
        });

        // 1. Candidates directly under the click point (dist === 0)
        //    When detectHiddenImages is true, this includes covered/hidden images
        //    whose bounding rect contains the click point even if another element is on top.
        const underPoint = enriched.filter((e) => {
            if (e.dist > 0) return false;
            if (!detectHiddenImages) {
                return e.candidate.isDirectTarget || e.stackIndex === 0;
            }
            return true;
        });

        if (underPoint.length > 0) {
            const largeUnderPoint = underPoint.filter((e) => e.isLarge);
            const pool = largeUnderPoint.length > 0 ? largeUnderPoint : underPoint;

            pool.sort((a, b) => {
                // Direct target wins if both are in the same size tier
                if (a.candidate.isDirectTarget !== b.candidate.isDirectTarget) {
                    return a.candidate.isDirectTarget ? -1 : 1;
                }
                // Prefer candidates actually hit in elementsFromPoint stack (closer to top)
                if (a.stackIndex !== b.stackIndex) {
                    return a.stackIndex - b.stackIndex;
                }
                // Prefer closer DOM relationship to the right-clicked element
                if (a.domDistance !== b.domDistance) {
                    return a.domDistance - b.domDistance;
                }
                // Prefer larger area (e.g. graph image over small overlay badge)
                return b.area - a.area;
            });

            return pool[0].candidate;
        }

        // 2. Nearest image within maxSearchDistance
        const withinRange = maxSearchDistance > 0
            ? enriched.filter((e) => e.dist <= maxSearchDistance)
            : enriched;

        if (withinRange.length === 0) return null;

        const largeInRange = withinRange.filter((e) => e.isLarge);
        const pool = largeInRange.length > 0 ? largeInRange : withinRange;

        pool.sort((a, b) => {
            const distDiff = a.dist - b.dist;
            // If distances are within 20px, use DOM proximity and area as tiebreakers
            if (Math.abs(distDiff) > 20) {
                return distDiff;
            }
            if (a.domDistance !== b.domDistance) {
                return a.domDistance - b.domDistance;
            }
            if (Math.abs(distDiff) > 1) {
                return distDiff;
            }
            return b.area - a.area;
        });

        return pool[0].candidate;
    }

    /**
     * Inspect a single DOM element and return an ImageCandidate if it represents an image.
     * @param {Element} el
     * @param {Element | null} clickedTarget
     * @param {Map<Element, number>} stackMap
     * @returns {ImageCandidate | null}
     */
    function inspectElement(el, clickedTarget, stackMap) {
        if (!el || el.nodeType !== 1) return null;
        const tag = el.tagName.toLowerCase();

        // Check rect first; skip 0x0 / display:none elements
        const rawRect = el.getBoundingClientRect?.();
        if (!rawRect || rawRect.width < MIN_IMAGE_DIM || rawRect.height < MIN_IMAGE_DIM) {
            return null;
        }
        const rect = {
            left: rawRect.left,
            top: rawRect.top,
            right: rawRect.right,
            bottom: rawRect.bottom,
            width: rawRect.width,
            height: rawRect.height,
        };

        const isDirectTarget = clickedTarget === el || (clickedTarget ? el.contains(clickedTarget) && (tag === 'svg' || tag === 'picture') : false);
        const stackIndex = stackMap.has(el) ? stackMap.get(el) : Infinity;
        const domDistance = domAncestorDistance(el, clickedTarget);

        if (tag === 'img') {
            const img = /** @type {HTMLImageElement} */ (el);
            const url = img.currentSrc
                || img.getAttribute('src')
                || parseBestSrcsetUrl(img.getAttribute('srcset'))
                || img.dataset?.src
                || img.getAttribute('data-lazy-src')
                || img.getAttribute('data-original')
                || null;
            if (!url) return null;
            // Skip broken images that have already finished loading with 0 natural size
            if (img.complete && img.naturalWidth === 0 && !img.dataset?.src) return null;
            return { kind: 'img', url, rect, isDirectTarget, stackIndex, domDistance, element: el };
        }

        if (tag === 'canvas') {
            const canvas = /** @type {HTMLCanvasElement} */ (el);
            if (canvas.width < MIN_IMAGE_DIM || canvas.height < MIN_IMAGE_DIM) return null;
            return { kind: 'canvas', url: null, rect, isDirectTarget, stackIndex, domDistance, element: el };
        }

        if (tag === 'svg') {
            // Skip tiny UI icons unless directly clicked
            if (!isDirectTarget && Math.min(rect.width, rect.height) < 24) return null;
            return { kind: 'svg', url: null, rect, isDirectTarget, stackIndex, domDistance, element: el };
        }

        if (tag === 'video') {
            const video = /** @type {HTMLVideoElement} */ (el);
            const poster = video.poster || null;
            if (!poster && video.readyState < 2) return null;
            return { kind: 'video', url: poster, rect, isDirectTarget, stackIndex, domDistance, element: el };
        }

        // Check CSS background-image
        try {
            const style = globalThis.getComputedStyle?.(el);
            const bgUrl = extractBackgroundImageUrl(style?.backgroundImage);
            if (bgUrl) {
                return { kind: 'background', url: bgUrl, rect, isDirectTarget, stackIndex, domDistance, element: el };
            }
        } catch {
            // Ignore detached or inaccessible elements
        }

        return null;
    }

    /**
     * Collect all image candidates across the document (including open shadow DOMs).
     * @param {Document} doc
     * @param {Element | null} clickedTarget
     * @param {number} clickX
     * @param {number} clickY
     * @param {{ detectHiddenImages?: boolean, maxSearchDistance?: number }} [options]
     * @returns {ImageCandidate | null}
     */
    function findNearestImageInDocument(doc, clickedTarget, clickX, clickY, options = {}) {
        const detectHiddenImages = options.detectHiddenImages !== false;
        const stackMap = new Map();

        // 1. Gather elements stacked at the click point (catches covered/hidden images!)
        if (typeof doc.elementsFromPoint === 'function' && Number.isFinite(clickX) && Number.isFinite(clickY)) {
            try {
                const stacked = doc.elementsFromPoint(clickX, clickY);
                stacked.forEach((el, idx) => {
                    if (!stackMap.has(el)) stackMap.set(el, idx);
                    // Also check if a stacked element is inside an <svg> or <picture>
                    const svg = el.closest?.('svg');
                    if (svg && !stackMap.has(svg)) stackMap.set(svg, idx);
                    const picture = el.closest?.('picture');
                    if (picture) {
                        const picImg = picture.querySelector('img');
                        if (picImg && !stackMap.has(picImg)) stackMap.set(picImg, idx);
                    }
                });
            } catch {
                // Ignore if coordinates out of viewport
            }
        }

        const seen = new Set();
        const candidates = [];

        const tryAdd = (el) => {
            if (!el || seen.has(el)) return;
            seen.add(el);
            const candidate = inspectElement(el, clickedTarget, stackMap);
            if (candidate) candidates.push(candidate);
        };

        // Always inspect clicked target, its SVG/picture ancestors, and elementsFromPoint stack first
        if (clickedTarget) {
            tryAdd(clickedTarget);
            const closestSvg = clickedTarget.closest?.('svg');
            if (closestSvg) tryAdd(closestSvg);
            const closestPic = clickedTarget.closest?.('picture');
            if (closestPic) {
                const picImg = closestPic.querySelector('img');
                if (picImg) tryAdd(picImg);
            }
        }
        for (const el of stackMap.keys()) {
            tryAdd(el);
        }

        // Walk document & open shadow roots for media elements and background images
        const collectFromRoot = (root) => {
            if (!root || typeof root.querySelectorAll !== 'function') return;

            // Fast query for media tags
            const mediaEls = root.querySelectorAll('img, canvas, svg, video');
            for (const el of mediaEls) {
                tryAdd(el);
            }

            // Walk all elements for shadow roots and (when detectHiddenImages is enabled) background images
            // Limit full background-image scan on massive DOMs to keep right-click instant
            const allEls = root.querySelectorAll('*');
            const checkAllBackgrounds = detectHiddenImages && allEls.length <= 4000;
            for (const el of allEls) {
                if (el.shadowRoot) {
                    collectFromRoot(el.shadowRoot);
                }
                if (!seen.has(el) && (checkAllBackgrounds || el.style?.backgroundImage)) {
                    tryAdd(el);
                }
            }
        };

        collectFromRoot(doc);

        return selectBestCandidate(candidates, clickX, clickY, options);
    }

    globalThis.UsyTraceImageFinder = {
        pointToRectDistance,
        extractBackgroundImageUrl,
        parseBestSrcsetUrl,
        domAncestorDistance,
        selectBestCandidate,
        findNearestImageInDocument,
    };
})();
