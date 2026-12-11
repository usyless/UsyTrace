'use strict';

import {
    computeOverlayPlotRect,
    renderFRGrid,
    svgEl
} from '../shared/fr-graph-core.js';

/**
 * Renders the live frequency response graph grid overlay onto an SVG element
 * aligned with UsyTrace's calibration axis lines.
 *
 * @param {!SVGSVGElement} svg
 * @param {{
 *   enabled: boolean,
 *   imageValid: boolean,
 *   xLow: number,
 *   xHigh: number,
 *   yHigh: number,
 *   yLow: number,
 *   frLow: number,
 *   frHigh: number,
 *   splLow: number,
 *   splHigh: number,
 *   preserveAspectRatio: boolean,
 *   aspectRatio: string,
 *   scale: number
 * }} params
 */
export function renderGraphOverlay(svg, params) {
    if (!svg) return;

    if (!params.enabled || !params.imageValid) {
        svg.classList.add('hidden');
        svg.innerHTML = '';
        return;
    }

    const xLow = params.xLow;
    const xHigh = params.xHigh;
    const yHigh = params.yHigh;
    const yLow = params.yLow;

    if (
        !Number.isFinite(xLow) || !Number.isFinite(xHigh) ||
        !Number.isFinite(yHigh) || !Number.isFinite(yLow) ||
        Math.abs(xHigh - xLow) < 2 || Math.abs(yLow - yHigh) < 2
    ) {
        svg.classList.add('hidden');
        svg.innerHTML = '';
        return;
    }

    const rect = computeOverlayPlotRect(
        { left: xLow, right: xHigh, top: yHigh, bottom: yLow },
        Boolean(params.preserveAspectRatio),
        params.aspectRatio || '16:9'
    );

    const xMin = Number.isFinite(params.frLow) && params.frLow > 0 ? params.frLow : 20;
    const xMax = Number.isFinite(params.frHigh) && params.frHigh > xMin ? params.frHigh : Math.max(20000, xMin * 2);

    const rawSplLow = Number.isFinite(params.splLow) ? params.splLow : 40;
    const rawSplHigh = Number.isFinite(params.splHigh) ? params.splHigh : 90;
    const yMin = Math.min(rawSplLow, rawSplHigh);
    const yMax = rawSplHigh > yMin ? rawSplHigh : yMin + 50;

    const scale = Number.isFinite(params.scale) && params.scale > 0 ? params.scale : 1;

    svg.classList.remove('hidden');
    svg.innerHTML = '';

    // Subtle tinted plot backdrop so gridlines stay legible over busy images
    svg.appendChild(svgEl('rect', {
        'x': rect.left,
        'y': rect.top,
        'width': rect.width,
        'height': rect.height,
        'class': 'svg-overlay-plot-bg'
    }));

    const gridLayer = svgEl('g', { 'class': 'graph-overlay-grid' });
    renderFRGrid(gridLayer, {
        plotLeft: rect.left,
        plotRight: rect.right,
        plotTop: rect.top,
        plotBottom: rect.bottom,
        xMin,
        xMax,
        yMin,
        yMax,
        snapPixels: false,
        scale,
        showAxisTitles: false,
        xLabelGap: 8,
        xTickOffsetY: 16,
        yTickOffsetX: 8
    });
    svg.appendChild(gridLayer);

    // Crisp plot border
    svg.appendChild(svgEl('rect', {
        'x': rect.left,
        'y': rect.top,
        'width': rect.width,
        'height': rect.height,
        'class': 'svg-overlay-border'
    }));
}
