'use strict';

import { svgEl, renderFRPreviewSVG } from '../../shared/fr-graph-core.js';

export { renderFRPreviewSVG };

/**
 * Renders an interactive SVG Impulse Response waveform with draggable Start Gate and End Gate handles.
 *
 * @param {!SVGSVGElement} svg
 * @param {!Float32Array} ir
 * @param {number} sampleRate
 * @param {{
 *   peakIndex: number,
 *   startMs: number,
 *   endMs: number,
 *   viewStartMs: number,
 *   viewEndMs: number,
 *   taperMs: (number|undefined)
 * }} gateState
 * @param {function({startMs: number, endMs: number, dragging: boolean}): void=} onGateChange
 */
export function renderIRWaveformSVG(svg, ir, sampleRate, gateState, onGateChange) {
    if (!svg || !ir || !ir.length || !sampleRate) return;
    const width = 540;
    const height = 170;
    const pad = { top: 14, right: 14, bottom: 26, left: 42 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.innerHTML = '';

    const { peakIndex, startMs, endMs, viewStartMs, viewEndMs, taperMs = 1 } = gateState;
    const spanMs = Math.max(1, viewEndMs - viewStartMs);
    const msToX = (ms) => pad.left + ((ms - viewStartMs) / spanMs) * plotW;
    const xToMs = (x) => viewStartMs + ((x - pad.left) / plotW) * spanMs;

    const clipId = `ir-wave-clip-${Math.random().toString(36).slice(2, 8)}`;
    const defs = svgEl('defs');
    const cp = svgEl('clipPath', { 'id': clipId });
    cp.appendChild(svgEl('rect', { 'x': pad.left, 'y': pad.top, 'width': plotW, 'height': plotH }));
    defs.appendChild(cp);
    svg.appendChild(defs);

    // Background
    svg.appendChild(svgEl('rect', { 'x': 0, 'y': 0, 'width': width, 'height': height, 'class': 'svg-bg-outer', 'rx': 6 }));
    svg.appendChild(svgEl('rect', { 'x': pad.left, 'y': pad.top, 'width': plotW, 'height': plotH, 'class': 'svg-bg-plot' }));

    // Horizontal center line (0 amplitude)
    const midY = pad.top + plotH * 0.5;
    svg.appendChild(svgEl('line', {
        'x1': pad.left, 'y1': midY, 'x2': pad.left + plotW, 'y2': midY, 'class': 'svg-grid-strong'
    }));

    // Time grid ticks
    const rawStep = spanMs / 8;
    const pow10 = Math.pow(10, Math.floor(Math.log10(Math.max(0.1, rawStep))));
    const norm = rawStep / pow10;
    const stepMs = (norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10) * pow10;
    const firstTick = Math.ceil(viewStartMs / stepMs) * stepMs;

    for (let t = firstTick; t <= viewEndMs + 1e-6; t += stepMs) {
        const x = msToX(t);
        const isZero = Math.abs(t) < 1e-6;
        svg.appendChild(svgEl('line', {
            'x1': x, 'y1': pad.top, 'x2': x, 'y2': pad.top + plotH,
            'class': isZero ? 'svg-grid-major' : 'svg-grid-minor'
        }));
        const lbl = svgEl('text', { 'x': x, 'y': pad.top + plotH + 14, 'class': 'svg-tick-x' });
        lbl.textContent = `${Math.abs(t) < 1e-6 ? '0' : Number(t.toFixed(1))}ms`;
        svg.appendChild(lbl);
    }

    // Y labels
    const topLbl = svgEl('text', { 'x': pad.left - 6, 'y': pad.top + 6, 'class': 'svg-tick-y' });
    topLbl.textContent = '+1';
    const zeroLbl = svgEl('text', { 'x': pad.left - 6, 'y': midY, 'class': 'svg-tick-y' });
    zeroLbl.textContent = '0';
    const botLbl = svgEl('text', { 'x': pad.left - 6, 'y': pad.top + plotH - 4, 'class': 'svg-tick-y' });
    botLbl.textContent = '-1';
    svg.append(topLbl, zeroLbl, botLbl);

    // Downsample waveform min/max per pixel column for crisp SVG rendering
    const startSample = Math.max(0, Math.floor(peakIndex + (viewStartMs / 1000) * sampleRate));
    const endSample = Math.min(ir.length - 1, Math.ceil(peakIndex + (viewEndMs / 1000) * sampleRate));
    let peakVal = 1e-9;
    for (let i = startSample; i <= endSample; i++) {
        const a = Math.abs(ir[i]);
        if (a > peakVal) peakVal = a;
    }

    const cols = Math.min(plotW, 500);
    let pathD = '';
    for (let col = 0; col < cols; col++) {
        const ms0 = viewStartMs + (col / cols) * spanMs;
        const ms1 = viewStartMs + ((col + 1) / cols) * spanMs;
        const s0 = Math.max(0, Math.floor(peakIndex + (ms0 / 1000) * sampleRate));
        const s1 = Math.min(ir.length - 1, Math.ceil(peakIndex + (ms1 / 1000) * sampleRate));
        if (s0 > s1 || s0 >= ir.length || s1 < 0) continue;

        let minV = ir[s0];
        let maxV = ir[s0];
        for (let s = s0 + 1; s <= s1; s++) {
            const v = ir[s];
            if (v < minV) minV = v;
            if (v > maxV) maxV = v;
        }
        const x = (pad.left + ((col + 0.5) / cols) * plotW).toFixed(2);
        const yHi = (midY - (maxV / peakVal) * (plotH * 0.44)).toFixed(2);
        const yLo = (midY - (minV / peakVal) * (plotH * 0.44)).toFixed(2);
        pathD += `M${x},${yHi}L${x},${yLo}`;
    }

    const waveG = svgEl('g', { 'clip-path': `url(#${clipId})` });

    // Gate highlight region & excluded dimming
    const gxStart = Math.max(pad.left, Math.min(pad.left + plotW, msToX(startMs)));
    const gxEnd = Math.max(pad.left, Math.min(pad.left + plotW, msToX(endMs)));
    if (gxStart > pad.left) {
        waveG.appendChild(svgEl('rect', {
            'x': pad.left, 'y': pad.top, 'width': gxStart - pad.left, 'height': plotH,
            'fill': 'rgba(0,0,0,0.32)'
        }));
    }
    if (gxEnd < pad.left + plotW) {
        waveG.appendChild(svgEl('rect', {
            'x': gxEnd, 'y': pad.top, 'width': pad.left + plotW - gxEnd, 'height': plotH,
            'fill': 'rgba(0,0,0,0.32)'
        }));
    }
    waveG.appendChild(svgEl('rect', {
        'x': gxStart, 'y': pad.top, 'width': Math.max(0, gxEnd - gxStart), 'height': plotH,
        'fill': 'var(--highlight-fill, rgba(179,150,228,0.14))'
    }));

    // Waveform path
    if (pathD) {
        waveG.appendChild(svgEl('path', {
            'd': pathD,
            'fill': 'none',
            'stroke': 'var(--highlight, #b396e4)',
            'stroke-width': 1.2
        }));
    }

    // Window envelope indicator line (top half)
    const taperLeftEnd = Math.min(0, startMs + taperMs);
    const taperRightStart = Math.max(0, endMs - taperMs);
    const envPoints = [
        [msToX(startMs), midY],
        [msToX(taperLeftEnd), pad.top + 6],
        [msToX(taperRightStart), pad.top + 6],
        [msToX(endMs), midY]
    ].map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    waveG.appendChild(svgEl('polyline', {
        'points': envPoints,
        'fill': 'none',
        'stroke': '#56d4c8',
        'stroke-width': 1.2,
        'stroke-dasharray': '3 3',
        'opacity': 0.75
    }));

    // Gate lines
    waveG.appendChild(svgEl('line', {
        'x1': gxStart, 'y1': pad.top, 'x2': gxStart, 'y2': pad.top + plotH,
        'stroke': '#4cd964', 'stroke-width': 2
    }));
    waveG.appendChild(svgEl('line', {
        'x1': gxEnd, 'y1': pad.top, 'x2': gxEnd, 'y2': pad.top + plotH,
        'stroke': '#ff6b6b', 'stroke-width': 2
    }));

    svg.appendChild(waveG);

    // Plot border
    svg.appendChild(svgEl('rect', {
        'x': pad.left, 'y': pad.top, 'width': plotW, 'height': plotH, 'class': 'svg-plot-border'
    }));

    // Draggable handles for Start & End gate
    if (typeof onGateChange === 'function') {
        const clientXToSvgX = (clientX) => {
            const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
            if (ctm && ctm.a !== 0) {
                return (clientX - ctm.e) / ctm.a;
            }
            const rect = svg.getBoundingClientRect();
            return rect.width > 0 ? ((clientX - rect.left) / rect.width) * width : pad.left;
        };

        const makeHandle = (x, color, role, label) => {
            const g = svgEl('g', { 'style': 'cursor: ew-resize; touch-action: none;' });
            // Full-height invisible hit target along the gate line for easy grabbing
            g.appendChild(svgEl('rect', {
                'x': x - 7, 'y': pad.top, 'width': 14, 'height': plotH, 'fill': 'transparent'
            }));
            g.appendChild(svgEl('rect', {
                'x': x - 6, 'y': pad.top, 'width': 12, 'height': 18, 'rx': 3, 'fill': color
            }));
            const txt = svgEl('text', {
                'x': x, 'y': pad.top + 12,
                'fill': '#111', 'font-size': 9, 'font-weight': 700, 'text-anchor': 'middle',
                'pointer-events': 'none'
            });
            txt.textContent = label;
            g.appendChild(txt);

            g.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                e.stopPropagation();

                if (typeof svg._irDragCleanup === 'function') {
                    svg._irDragCleanup();
                }

                const pointerId = e.pointerId;
                const dragViewStart = viewStartMs;
                const dragViewEnd = viewEndMs;
                const dragSpan = Math.max(1, dragViewEnd - dragViewStart);
                const dragXToMs = (sx) => dragViewStart + ((sx - pad.left) / plotW) * dragSpan;
                let curStart = startMs;
                let curEnd = endMs;

                const prevCursor = document.body.style.cursor;
                document.body.style.cursor = 'ew-resize';

                const updateFromEvent = (ev, dragging) => {
                    const sx = clientXToSvgX(ev.clientX);
                    const ms = Math.max(dragViewStart, Math.min(dragViewEnd, dragXToMs(sx)));
                    if (role === 'start') {
                        const clamped = Math.min(curEnd - 0.5, ms);
                        curStart = Number(clamped.toFixed(2));
                    } else {
                        const clamped = Math.max(curStart + 0.5, ms);
                        curEnd = Number(clamped.toFixed(2));
                    }
                    onGateChange({ startMs: curStart, endMs: curEnd, dragging });
                };

                const onMove = (ev) => {
                    if (ev.pointerId !== pointerId) return;
                    ev.preventDefault();
                    updateFromEvent(ev, true);
                };
                const onUp = (ev) => {
                    if (ev.pointerId !== pointerId) return;
                    cleanup();
                    onGateChange({ startMs: curStart, endMs: curEnd, dragging: false });
                };
                const cleanup = () => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                    window.removeEventListener('pointercancel', onUp);
                    document.body.style.cursor = prevCursor;
                    svg._irDragCleanup = null;
                };

                svg._irDragCleanup = cleanup;
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
            });
            return g;
        };

        svg.appendChild(makeHandle(gxStart, '#4cd964', 'start', 'S'));
        svg.appendChild(makeHandle(gxEnd, '#ff6b6b', 'end', 'E'));
    }
}

/**
 * Renders a compact horizontal SVG input level meter (-60 dBFS to 0 dBFS).
 * @param {SVGSVGElement} svg
 * @param {number} rmsDb
 * @param {number} peakDb
 */
export function renderLevelMeterSVG(svg, rmsDb = -60, peakDb = -60) {
    if (!svg) return;
    const width = 260;
    const height = 18;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.innerHTML = '';

    const norm = (db) => Math.max(0, Math.min(1, (db + 60) / 60));
    const rmsW = norm(rmsDb) * width;
    const peakX = norm(peakDb) * width;

    svg.appendChild(svgEl('rect', { 'x': 0, 'y': 2, 'width': width, 'height': 14, 'rx': 4, 'class': 'svg-bg-plot' }));

    const fill = peakDb > -1.5 ? '#ff5555' : peakDb > -12 ? '#f1fa8c' : '#50fa7b';
    if (rmsW > 0.5) {
        svg.appendChild(svgEl('rect', { 'x': 0, 'y': 2, 'width': rmsW, 'height': 14, 'rx': 4, 'fill': fill, 'opacity': 0.85 }));
    }
    if (peakX > 1) {
        svg.appendChild(svgEl('line', {
            'x1': peakX, 'y1': 2, 'x2': peakX, 'y2': 16,
            'stroke': peakDb > -1.5 ? '#ff3333' : '#ffffff', 'stroke-width': 2
        }));
    }

    const txt = svgEl('text', {
        'x': width - 6, 'y': 12, 'font-size': 9.5, 'text-anchor': 'end', 'fill': 'var(--text-primary)'
    });
    txt.textContent = peakDb <= -59 ? '-∞ dBFS' : `${peakDb.toFixed(1)} dBFS`;
    svg.appendChild(txt);
}
