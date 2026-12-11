'use strict';

import { MIN_FREQ, MAX_FREQ } from './fr-dsp.js';

export const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Parses an aspect ratio string ("16:9", "4/3") or positive number.
 * @param {string|number} ratioStr
 * @return {number}
 */
export function parseAspectRatio(ratioStr) {
    if (typeof ratioStr === 'number' && Number.isFinite(ratioStr) && ratioStr > 0) {
        return ratioStr;
    }
    const parts = String(ratioStr || '16:9').split(/[:/]/).map(Number);
    if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1]) && parts[0] > 0 && parts[1] > 0) {
        return parts[0] / parts[1];
    }
    return 16 / 9;
}

/**
 * Computes the fitted width and height within an available box, optionally enforcing an aspect ratio.
 * @param {number} availW
 * @param {number} availH
 * @param {boolean} fixedAspectRatio
 * @param {string|number=} aspectRatioStr
 * @return {{width: number, height: number}}
 */
export function computeFittedSize(availW, availH, fixedAspectRatio, aspectRatioStr = '16:9') {
    const safeW = Math.max(200, Math.floor(availW));
    const safeH = Math.max(120, Math.floor(availH));
    if (!fixedAspectRatio) {
        return { width: safeW, height: Math.max(180, safeH) };
    }
    const ratio = parseAspectRatio(aspectRatioStr);
    let w = safeW;
    let h = w / ratio;
    if (h > safeH) {
        h = safeH;
        w = h * ratio;
    }
    return {
        width: Math.max(200, Math.floor(w)),
        height: Math.max(100, Math.floor(h))
    };
}

/**
 * Computes the plot rectangle for an overlaid FR graph given calibration line bounds.
 * When preserveAspectRatio is true, preserves the longest calibration axis span and sizes
 * the other axis to match the requested aspect ratio (centered on the calibration box),
 * allowing it to extend beyond the shorter calibration bounds.
 *
 * @param {{left: number, right: number, top: number, bottom: number}} calRect
 * @param {boolean} preserveAspectRatio
 * @param {string|number=} aspectRatioStr
 * @return {{left: number, right: number, top: number, bottom: number, width: number, height: number}}
 */
export function computeOverlayPlotRect(calRect, preserveAspectRatio, aspectRatioStr = '16:9') {
    const rawLeft = Math.min(calRect.left, calRect.right);
    const rawRight = Math.max(calRect.left, calRect.right);
    const rawTop = Math.min(calRect.top, calRect.bottom);
    const rawBottom = Math.max(calRect.top, calRect.bottom);
    const rawW = Math.max(1, rawRight - rawLeft);
    const rawH = Math.max(1, rawBottom - rawTop);

    if (!preserveAspectRatio) {
        return {
            left: rawLeft,
            right: rawRight,
            top: rawTop,
            bottom: rawBottom,
            width: rawW,
            height: rawH
        };
    }

    const ratio = parseAspectRatio(aspectRatioStr);
    let w;
    let h;
    if (rawW >= rawH) {
        w = rawW;
        h = w / ratio;
    } else {
        h = rawH;
        w = h * ratio;
    }
    const cx = (rawLeft + rawRight) * 0.5;
    const cy = (rawTop + rawBottom) * 0.5;
    const left = cx - w * 0.5;
    const right = cx + w * 0.5;
    const top = cy - h * 0.5;
    const bottom = cy + h * 0.5;

    return {
        left,
        right,
        top,
        bottom,
        width: w,
        height: h
    };
}

/**
 * Generates logarithmic X-axis ticks for [xMin, xMax].
 * @param {number} xMin
 * @param {number} xMax
 * @return {!Array<{freq: number, isDecade: boolean, isMajor: boolean}>}
 */
export function generateLogXTicks(xMin, xMax) {
    const safeMin = Number.isFinite(xMin) && xMin > 0 ? xMin : MIN_FREQ;
    const safeMax = Number.isFinite(xMax) && xMax > safeMin ? xMax : Math.max(MAX_FREQ, safeMin * 2);
    const decadesSpan = Math.log10(safeMax) - Math.log10(safeMin);
    const majorMultipliers = decadesSpan > 4.2 ? new Set([1, 2, 5]) : new Set([1, 2, 3, 5]);

    const startDec = Math.floor(Math.log10(safeMin));
    const endDec = Math.ceil(Math.log10(safeMax));
    const ticks = [];

    for (let d = startDec; d <= endDec; d++) {
        const base = Math.pow(10, d);
        for (let m = 1; m <= 9; m++) {
            const raw = base * m;
            const freq = Number(raw.toPrecision(10));
            if (freq < safeMin * (1 - 1e-9) || freq > safeMax * (1 + 1e-9)) continue;
            ticks.push({
                freq,
                isDecade: m === 1,
                isMajor: majorMultipliers.has(m)
            });
        }
    }
    return ticks;
}

/**
 * Formats a frequency in Hz into a compact axis tick label (e.g. "20", "1k", "2.5k").
 * @param {number} f
 * @return {string}
 */
export function formatFreq(f) {
    if (f >= 1000) {
        const k = f / 1000;
        return Math.abs(k - Math.round(k)) < 1e-6 ? `${Math.round(k)}k` : `${Number(k.toFixed(1))}k`;
    }
    if (f < 10 && Math.abs(f - Math.round(f)) > 1e-6) {
        return `${Number(f.toFixed(1))}`;
    }
    return `${Math.round(f)}`;
}

/**
 * Computes major and minor dB tick intervals for a given Y-axis dB span.
 * @param {number} yRange
 * @return {{major: number, minor: number}}
 */
export function getYTickSteps(yRange) {
    if (yRange <= 20) return { major: 2, minor: 1 };
    if (yRange <= 60) return { major: 5, minor: 1 };
    if (yRange <= 120) return { major: 10, minor: 5 };
    return { major: 20, minor: 5 };
}

/**
 * Creates an SVG element with stringified attributes.
 * @param {string} tag
 * @param {!Object<string, string|number>=} attrs
 * @return {!SVGElement}
 */
export function svgEl(tag, attrs = {}) {
    const el = /** @type {!SVGElement} */ (document.createElementNS(SVG_NS, tag));
    const keys = Object.keys(attrs);
    for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        el.setAttribute(k, String(attrs[k]));
    }
    return el;
}

/**
 * Renders logarithmic X and linear Y grid lines and axis tick labels into an SVG group.
 * Shared between UsyGraph's FrequencyGraph and UsyTrace's live FR graph overlay.
 *
 * @param {!SVGElement} gridLayer
 * @param {{
 *   plotLeft: number,
 *   plotRight: number,
 *   plotTop: number,
 *   plotBottom: number,
 *   xMin: number,
 *   xMax: number,
 *   yMin: number,
 *   yMax: number,
 *   snapPixels: (boolean|undefined),
 *   scale: (number|undefined),
 *   showAxisTitles: (boolean|undefined),
 *   xLabelGap: (number|undefined),
 *   xTickOffsetY: (number|undefined),
 *   yTickOffsetX: (number|undefined),
 *   xTitleOffsetY: (number|undefined),
 *   yTitleOffsetX: (number|undefined)
 * }} config
 */
export function renderFRGrid(gridLayer, config) {
    gridLayer.innerHTML = '';

    const pLeft = config.plotLeft;
    const pRight = config.plotRight;
    const pTop = config.plotTop;
    const pBottom = config.plotBottom;
    const pW = Math.max(1, pRight - pLeft);
    const pH = Math.max(1, pBottom - pTop);
    const scale = Number.isFinite(config.scale) && config.scale > 0 ? config.scale : 1;
    const snap = config.snapPixels !== false;

    const safeMinX = Number.isFinite(config.xMin) && config.xMin > 0 ? config.xMin : MIN_FREQ;
    const safeMaxX = Number.isFinite(config.xMax) && config.xMax > safeMinX ? config.xMax : Math.max(MAX_FREQ, safeMinX * 2);
    const logMin = Math.log10(safeMinX);
    const logMax = Math.log10(safeMaxX);

    const yMin = Number.isFinite(config.yMin) ? config.yMin : -25;
    const yMax = Number.isFinite(config.yMax) && config.yMax > yMin ? config.yMax : yMin + 50;
    const yRange = yMax - yMin;

    const freqToX = (freq) => {
        const t = (Math.log10(Math.max(1e-6, freq)) - logMin) / (logMax - logMin);
        const raw = pLeft + t * pW;
        return snap ? Math.round(raw) + 0.5 : raw;
    };
    const dbToY = (db) => {
        const t = (yMax - db) / (yMax - yMin);
        const raw = pTop + t * pH;
        return snap ? Math.round(raw) + 0.5 : raw;
    };

    const ySteps = getYTickSteps(yRange);
    const yMajor = ySteps.major;
    const yMinor = ySteps.minor;

    const minorPath = [];
    const majorPath = [];
    const strongPath = [];

    const yTickOffsetX = (config.yTickOffsetX !== undefined ? config.yTickOffsetX : 8) * scale;
    const xTickOffsetY = (config.xTickOffsetY !== undefined ? config.xTickOffsetY : 15) * scale;
    const minYLabelGap = 14 * scale;
    const minXLabelGap = (config.xLabelGap !== undefined ? config.xLabelGap : 6) * scale;

    // Y grid lines + labels
    const firstMinorY = Math.ceil(yMin / yMinor) * yMinor;
    let lastYLabelPos = Infinity;
    for (let db = firstMinorY; db <= yMax + 1e-6; db += yMinor) {
        const cleanDb = Math.abs(db) < 1e-9 ? 0 : Math.round(db * 1000) / 1000;
        const y = dbToY(cleanDb);
        const isMajor = Math.abs(cleanDb % yMajor) < 1e-6;

        if (!isMajor) {
            minorPath.push(`M${pLeft} ${y}H${pRight}`);
        } else {
            if (cleanDb === 0) strongPath.push(`M${pLeft} ${y}H${pRight}`);
            else majorPath.push(`M${pLeft} ${y}H${pRight}`);

            if (lastYLabelPos - y >= minYLabelGap) {
                const lbl = svgEl('text', {
                    'x': pLeft - yTickOffsetX,
                    'y': y,
                    'class': 'svg-tick-y'
                });
                lbl.textContent = `${cleanDb}`;
                gridLayer.appendChild(lbl);
                lastYLabelPos = y;
            }
        }
    }

    // X logarithmic grid lines + labels
    const xTicks = generateLogXTicks(safeMinX, safeMaxX);
    let lastLabelRight = -Infinity;
    for (let i = 0; i < xTicks.length; i++) {
        const tick = xTicks[i];
        const x = freqToX(tick.freq);

        if (!tick.isMajor) {
            minorPath.push(`M${x} ${pTop}V${pBottom}`);
        } else {
            if (tick.isDecade) strongPath.push(`M${x} ${pTop}V${pBottom}`);
            else majorPath.push(`M${x} ${pTop}V${pBottom}`);

            const label = formatFreq(tick.freq);
            const approxW = label.length * 7 * scale;
            if (x - approxW * 0.5 > lastLabelRight + minXLabelGap) {
                const lbl = svgEl('text', {
                    'x': x,
                    'y': pBottom + xTickOffsetY,
                    'class': 'svg-tick-x'
                });
                lbl.textContent = label;
                gridLayer.appendChild(lbl);
                lastLabelRight = x + approxW * 0.5;
            }
        }
    }

    // Prepend grid paths so tick labels stay on top
    const frag = document.createDocumentFragment();
    if (minorPath.length) {
        frag.appendChild(svgEl('path', { 'd': minorPath.join(''), 'class': 'svg-grid-minor' }));
    }
    if (majorPath.length) {
        frag.appendChild(svgEl('path', { 'd': majorPath.join(''), 'class': 'svg-grid-major' }));
    }
    if (strongPath.length) {
        frag.appendChild(svgEl('path', { 'd': strongPath.join(''), 'class': 'svg-grid-strong' }));
    }
    gridLayer.insertBefore(frag, gridLayer.firstChild);

    if (config.showAxisTitles !== false) {
        const xTitleOffsetY = (config.xTitleOffsetY !== undefined ? config.xTitleOffsetY : 32) * scale;
        const yTitleOffsetX = (config.yTitleOffsetX !== undefined ? config.yTitleOffsetX : 40) * scale;

        const xTitle = svgEl('text', {
            'x': (pLeft + pRight) * 0.5,
            'y': pBottom + xTitleOffsetY,
            'class': 'svg-axis-title'
        });
        xTitle.textContent = 'Frequency (Hz)';
        gridLayer.appendChild(xTitle);

        const yTitleX = pLeft - yTitleOffsetX;
        const yTitleY = (pTop + pBottom) * 0.5;
        const yTitle = svgEl('text', {
            'x': yTitleX,
            'y': yTitleY,
            'transform': `rotate(-90 ${yTitleX} ${yTitleY})`,
            'class': 'svg-axis-title'
        });
        yTitle.textContent = 'SPL (dB)';
        gridLayer.appendChild(yTitle);
    }
}

/**
 * Renders a crisp logarithmic-frequency SVG preview graph.
 * Shared between UsyGraph's modal previews and UsyTrace's Export modal.
 *
 * @param {!SVGSVGElement} svg
 * @param {!Array<{
 *   points: !Array<{freq: number, db: number}>,
 *   color: (string|undefined),
 *   width: (number|undefined),
 *   dashed: (boolean|undefined),
 *   opacity: (number|undefined),
 *   label: (string|undefined)
 * }>=} curves
 * @param {{
 *   width: (number|undefined),
 *   height: (number|undefined),
 *   minFreq: (number|undefined),
 *   maxFreq: (number|undefined),
 *   yRange: (?number|undefined),
 *   yCenter: (?number|undefined),
 *   emptyText: (string|undefined),
 *   highlightFreq: (?number|undefined)
 * }=} options
 */
export function renderFRPreviewSVG(svg, curves = [], options = {}) {
    if (!svg) return;
    const width = options.width || 540;
    const height = options.height || 200;
    const padLeft = 42;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 26;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.innerHTML = '';

    const clipId = `fr-prev-clip-${Math.random().toString(36).slice(2, 8)}`;
    const defs = svgEl('defs');
    const cp = svgEl('clipPath', { 'id': clipId });
    cp.appendChild(svgEl('rect', { 'x': padLeft, 'y': padTop, 'width': plotW, 'height': plotH }));
    defs.appendChild(cp);
    svg.appendChild(defs);

    // Background
    svg.appendChild(svgEl('rect', { 'x': 0, 'y': 0, 'width': width, 'height': height, 'class': 'svg-bg-outer', 'rx': 6 }));
    svg.appendChild(svgEl('rect', { 'x': padLeft, 'y': padTop, 'width': plotW, 'height': plotH, 'class': 'svg-bg-plot' }));

    const safeMin = Number.isFinite(options.minFreq) && options.minFreq > 0 ? options.minFreq : MIN_FREQ;
    const safeMax = Number.isFinite(options.maxFreq) && options.maxFreq > safeMin ? options.maxFreq : Math.max(MAX_FREQ, safeMin * 2);
    const logMin = Math.log10(safeMin);
    const logMax = Math.log10(safeMax);

    // Determine Y range automatically if not explicitly supplied
    let minDb = Infinity;
    let maxDb = -Infinity;
    for (let ci = 0; ci < curves.length; ci++) {
        const c = curves[ci];
        if (!c || !c.points || !c.points.length) continue;
        for (let i = 0; i < c.points.length; i++) {
            const p = c.points[i];
            if (p.freq < safeMin || p.freq > safeMax) continue;
            if (Number.isFinite(p.db)) {
                if (p.db < minDb) minDb = p.db;
                if (p.db > maxDb) maxDb = p.db;
            }
        }
    }

    let yCenter = Number.isFinite(options.yCenter) ? /** @type {number} */ (options.yCenter) : 0;
    let yRange = Number.isFinite(options.yRange) && options.yRange > 0 ? /** @type {number} */ (options.yRange) : 40;
    if (!Number.isFinite(options.yCenter) && Number.isFinite(minDb) && Number.isFinite(maxDb)) {
        yCenter = Math.round(((minDb + maxDb) * 0.5) / 5) * 5;
        const span = Math.max(12, maxDb - minDb + 8);
        if (!Number.isFinite(options.yRange)) {
            yRange = Math.max(20, Math.min(120, Math.ceil(span / 10) * 10));
        }
    }

    const yMin = yCenter - yRange * 0.5;
    const yMax = yCenter + yRange * 0.5;

    const freqToX = (f) => {
        const t = (Math.log10(Math.max(1e-6, f)) - logMin) / (logMax - logMin);
        return padLeft + t * plotW;
    };
    const dbToY = (db) => {
        const t = (db - yMin) / (yMax - yMin);
        return padTop + (1 - t) * plotH;
    };

    // Grid X
    const gridG = svgEl('g');
    const xTicks = generateLogXTicks(safeMin, safeMax);
    let lastLabelRight = -Infinity;
    for (let i = 0; i < xTicks.length; i++) {
        const tick = xTicks[i];
        if (!tick.isMajor) continue;
        const x = freqToX(tick.freq);
        gridG.appendChild(svgEl('line', {
            'x1': x, 'y1': padTop, 'x2': x, 'y2': padTop + plotH,
            'class': tick.isDecade ? 'svg-grid-major' : 'svg-grid-minor'
        }));
        const label = formatFreq(tick.freq);
        const approxW = label.length * 6.5;
        if (x - approxW * 0.5 > lastLabelRight + 5) {
            const lbl = svgEl('text', { 'x': x, 'y': padTop + plotH + 14, 'class': 'svg-tick-x' });
            lbl.textContent = label;
            gridG.appendChild(lbl);
            lastLabelRight = x + approxW * 0.5;
        }
    }

    // Grid Y
    const yStep = yRange <= 24 ? 4 : yRange <= 50 ? 5 : yRange <= 90 ? 10 : 20;
    const firstY = Math.ceil(yMin / yStep) * yStep;
    for (let db = firstY; db <= yMax + 1e-6; db += yStep) {
        const y = dbToY(db);
        gridG.appendChild(svgEl('line', {
            'x1': padLeft, 'y1': y, 'x2': padLeft + plotW, 'y2': y,
            'class': Math.abs(db) < 1e-6 ? 'svg-grid-strong' : 'svg-grid-minor'
        }));
        const lbl = svgEl('text', { 'x': padLeft - 6, 'y': y, 'class': 'svg-tick-y' });
        lbl.textContent = `${Math.round(db)}`;
        gridG.appendChild(lbl);
    }
    svg.appendChild(gridG);

    // Optional live sweep frequency cursor
    if (Number.isFinite(options.highlightFreq) && options.highlightFreq >= safeMin && options.highlightFreq <= safeMax) {
        const hx = freqToX(/** @type {number} */ (options.highlightFreq));
        svg.appendChild(svgEl('line', {
            'x1': hx, 'y1': padTop, 'x2': hx, 'y2': padTop + plotH,
            'stroke': 'var(--highlight, #b396e4)',
            'stroke-width': 1.5,
            'stroke-dasharray': '3 3',
            'opacity': 0.85
        }));
    }

    // Curves
    const curvesG = svgEl('g', { 'clip-path': `url(#${clipId})` });
    let drawnAny = false;
    for (let ci = 0; ci < curves.length; ci++) {
        const c = curves[ci];
        if (!c || !c.points || c.points.length < 2) continue;
        let d = '';
        for (let i = 0; i < c.points.length; i++) {
            const p = c.points[i];
            if (!Number.isFinite(p.freq) || !Number.isFinite(p.db) || p.freq <= 0) continue;
            const x = freqToX(p.freq).toFixed(2);
            const y = dbToY(p.db).toFixed(2);
            d += (d === '' ? `M${x},${y}` : `L${x},${y}`);
        }
        if (!d) continue;
        drawnAny = true;
        const attrs = {
            'd': d,
            'fill': 'none',
            'stroke': c.color || 'var(--highlight, #b396e4)',
            'stroke-width': c.width !== undefined ? c.width : 2,
            'stroke-linejoin': 'round',
            'stroke-linecap': 'round',
            'opacity': c.opacity !== undefined ? c.opacity : 1
        };
        if (c.dashed) attrs['stroke-dasharray'] = '5 4';
        curvesG.appendChild(svgEl('path', attrs));
    }
    svg.appendChild(curvesG);

    if (!drawnAny && options.emptyText) {
        const msg = svgEl('text', {
            'x': padLeft + plotW * 0.5,
            'y': padTop + plotH * 0.5,
            'class': 'svg-empty-sub'
        });
        msg.textContent = options.emptyText;
        svg.appendChild(msg);
    }

    // Plot border
    svg.appendChild(svgEl('rect', {
        'x': padLeft, 'y': padTop, 'width': plotW, 'height': plotH, 'class': 'svg-plot-border'
    }));
}
