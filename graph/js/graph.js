'use strict';

import { MIN_FREQ, MAX_FREQ, evaluateCurve, interpolateLogX } from './dsp.js';
import {
    SVG_NS,
    parseAspectRatio,
    computeFittedSize,
    generateLogXTicks,
    svgEl,
    renderFRGrid
} from '../../shared/fr-graph-core.js';

export { parseAspectRatio, computeFittedSize, generateLogXTicks };

function formatFreqDetailed(f) {
    if (f >= 1000) return `${(f / 1000).toFixed(2)} kHz`;
    return `${f.toFixed(1)} Hz`;
}

export class FrequencyGraph {
    /**
     * @param {!SVGSVGElement} svg
     * @param {!Object} state
     */
    constructor(svg, state) {
        this.svg = svg;
        this.state = state;

        this.padding = { top: 24, right: 24, bottom: 42, left: 56 };
        this.width = 800;
        this.height = 450;

        /** @type {!Array<{item: !Object, points: !Array<!Object>}>} */
        this.evaluated = [];
        this.hover = null; // { x, y, freq, db }
        this.dragging = false;
        this.dragStartY = 0;
        this.dragStartCenter = 0;

        /** @type {?SVGElement} */ this.clipRect = null;
        /** @type {?SVGElement} */ this.bgLayer = null;
        /** @type {?SVGElement} */ this.gridLayer = null;
        /** @type {?SVGElement} */ this.watermarkLayer = null;
        /** @type {?SVGElement} */ this.curvesLayer = null;
        /** @type {?SVGElement} */ this.prefLayer = null;
        /** @type {?SVGElement} */ this.targetLayer = null;
        /** @type {?SVGElement} */ this.frLayer = null;
        /** @type {?SVGElement} */ this.borderLayer = null;
        /** @type {?SVGElement} */ this.emptyLayer = null;
        /** @type {?SVGElement} */ this.legendLayer = null;
        /** @type {?SVGElement} */ this.crosshairLayer = null;

        this._initLayers();
        this._bindEvents();
        this.resize();
    }

    _initLayers() {
        this.svg.innerHTML = '';

        const defs = svgEl('defs');
        this.clipRect = svgEl('rect', { 'x': 0, 'y': 0, 'width': 0, 'height': 0 });
        const clipPath = svgEl('clipPath', { 'id': 'usygraph-plot-clip' });
        clipPath.appendChild(this.clipRect);
        defs.appendChild(clipPath);
        this.svg.appendChild(defs);

        this.bgLayer = svgEl('g', { 'class': 'graph-bg' });
        this.gridLayer = svgEl('g', { 'class': 'graph-grid' });
        this.watermarkLayer = svgEl('g', {
            'class': 'graph-watermark',
            'clip-path': 'url(#usygraph-plot-clip)'
        });
        this.curvesLayer = svgEl('g', {
            'class': 'graph-curves',
            'clip-path': 'url(#usygraph-plot-clip)'
        });
        this.prefLayer = svgEl('g', { 'class': 'layer-preference' });
        this.targetLayer = svgEl('g', { 'class': 'layer-targets' });
        this.frLayer = svgEl('g', { 'class': 'layer-frs' });
        this.curvesLayer.append(this.prefLayer, this.targetLayer, this.frLayer);

        this.borderLayer = svgEl('g', { 'class': 'graph-border' });
        this.emptyLayer = svgEl('g', { 'class': 'graph-empty' });
        this.legendLayer = svgEl('g', { 'class': 'graph-legend' });
        this.crosshairLayer = svgEl('g', { 'class': 'graph-crosshair' });

        this.svg.append(
            this.bgLayer,
            this.gridLayer,
            this.watermarkLayer,
            this.curvesLayer,
            this.borderLayer,
            this.emptyLayer,
            this.legendLayer,
            this.crosshairLayer
        );
    }

    _bindEvents() {
        const ro = new ResizeObserver(() => {
            this.resize();
            this.render();
        });
        if (this.svg.parentElement) ro.observe(this.svg.parentElement);

        this.svg.addEventListener('pointermove', (e) => {
            const rect = this.svg.getBoundingClientRect();
            const scaleX = rect.width > 0 ? this.width / rect.width : 1;
            const scaleY = rect.height > 0 ? this.height / rect.height : 1;
            const x = (e.clientX - rect.left) * scaleX;
            const y = (e.clientY - rect.top) * scaleY;

            if (this.dragging) {
                const plotH = this._plotHeight();
                if (plotH > 0) {
                    const dy = y - this.dragStartY;
                    const dBPerPx = this.state.settings.yRange / plotH;
                    const newCenter = Math.round((this.dragStartCenter + dy * dBPerPx) * 2) / 2;
                    this.state.updateSettings({ yCenter: newCenter });
                }
                return;
            }

            if (this._isInsidePlot(x, y)) {
                this.hover = {
                    x,
                    y,
                    freq: this.xToFreq(x),
                    db: this.yToDb(y)
                };
            } else {
                this.hover = null;
            }
            this._renderCrosshair();
        });

        this.svg.addEventListener('pointerleave', () => {
            this.hover = null;
            this.dragging = false;
            this.svg.style.cursor = 'crosshair';
            this._renderCrosshair();
        });

        this.svg.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            const rect = this.svg.getBoundingClientRect();
            const scaleX = rect.width > 0 ? this.width / rect.width : 1;
            const scaleY = rect.height > 0 ? this.height / rect.height : 1;
            const x = (e.clientX - rect.left) * scaleX;
            const y = (e.clientY - rect.top) * scaleY;
            if (!this._isInsidePlot(x, y)) return;

            this.dragging = true;
            this.dragStartY = y;
            this.dragStartCenter = this.state.settings.yCenter;
            this.svg.setPointerCapture(e.pointerId);
            this.svg.style.cursor = 'grabbing';
        });

        this.svg.addEventListener('pointerup', (e) => {
            if (this.dragging) {
                this.dragging = false;
                try { this.svg.releasePointerCapture(e.pointerId); } catch {}
                this.svg.style.cursor = 'crosshair';
            }
        });

        this.svg.addEventListener('wheel', (e) => {
            e.preventDefault();
            const delta = Math.sign(e.deltaY);
            if (e.shiftKey) {
                const step = Math.max(1, Math.round(this.state.settings.yRange / 20));
                this.state.updateSettings({ yCenter: this.state.settings.yCenter - delta * step });
            } else {
                const step = this.state.settings.yRange <= 30 ? 2 : 5;
                const nextRange = Math.max(10, Math.min(200, this.state.settings.yRange + delta * step));
                this.state.updateSettings({ yRange: nextRange });
            }
        }, { passive: false });
    }

    resize() {
        const parent = this.svg.parentElement;
        if (!parent) return;
        const rect = parent.getBoundingClientRect();
        const fixed = Boolean(this.state.settings.fixedAspectRatio);
        const { width, height } = computeFittedSize(
            rect.width,
            rect.height,
            fixed,
            this.state.settings.aspectRatio
        );
        this.width = width;
        this.height = height;

        if (fixed) {
            this.svg.style.width = `${width}px`;
            this.svg.style.height = `${height}px`;
            this.svg.classList.add('fixed-aspect');
        } else {
            this.svg.style.width = '100%';
            this.svg.style.height = '100%';
            this.svg.classList.remove('fixed-aspect');
        }

        const compact = this.width < 520;
        this.padding = compact
            ? { top: 14, right: 12, bottom: 38, left: 44 }
            : { top: 24, right: 24, bottom: 42, left: 56 };
        this.svg.setAttribute('viewBox', `0 0 ${this.width} ${this.height}`);
        this.svg.setAttribute('width', String(this.width));
        this.svg.setAttribute('height', String(this.height));

        this.clipRect.setAttribute('x', String(this._plotLeft()));
        this.clipRect.setAttribute('y', String(this._plotTop()));
        this.clipRect.setAttribute('width', String(this._plotWidth()));
        this.clipRect.setAttribute('height', String(this._plotHeight()));
    }

    _plotLeft() { return this.padding.left; }
    _plotRight() { return this.width - this.padding.right; }
    _plotTop() { return this.padding.top; }
    _plotBottom() { return this.height - this.padding.bottom; }
    _plotWidth() { return Math.max(1, this._plotRight() - this._plotLeft()); }
    _plotHeight() { return Math.max(1, this._plotBottom() - this._plotTop()); }

    _isInsidePlot(x, y) {
        return x >= this._plotLeft() && x <= this._plotRight() &&
            y >= this._plotTop() && y <= this._plotBottom();
    }

    getXBounds() {
        const xMin = Number(this.state.settings.xMinFreq);
        const xMax = Number(this.state.settings.xMaxFreq);
        const safeMin = Number.isFinite(xMin) && xMin > 0 ? xMin : MIN_FREQ;
        const safeMax = Number.isFinite(xMax) && xMax > safeMin ? xMax : Math.max(MAX_FREQ, safeMin * 2);
        return {
            xMin: safeMin,
            xMax: safeMax,
            logMin: Math.log10(safeMin),
            logMax: Math.log10(safeMax)
        };
    }

    freqToX(freq) {
        const { logMin, logMax } = this.getXBounds();
        const safeFreq = Math.max(1e-6, freq);
        const t = (Math.log10(safeFreq) - logMin) / (logMax - logMin);
        return this._plotLeft() + t * this._plotWidth();
    }

    xToFreq(x) {
        const { logMin, logMax } = this.getXBounds();
        const t = Math.max(0, Math.min(1, (x - this._plotLeft()) / this._plotWidth()));
        return Math.pow(10, logMin + t * (logMax - logMin));
    }

    getYBounds() {
        const half = Math.max(5, Number(this.state.settings.yRange) || 50) / 2;
        const center = Number(this.state.settings.yCenter) || 0;
        return { yMin: center - half, yMax: center + half };
    }

    dbToY(db) {
        const { yMin, yMax } = this.getYBounds();
        const t = (yMax - db) / (yMax - yMin);
        return this._plotTop() + t * this._plotHeight();
    }

    yToDb(y) {
        const { yMin, yMax } = this.getYBounds();
        const t = (y - this._plotTop()) / this._plotHeight();
        return yMax - t * (yMax - yMin);
    }

    recompute() {
        const itemsById = this.state.getItemsMap();
        this.evaluated = this.state.items.map(item => ({
            item,
            points: item.visible ? evaluateCurve(item, itemsById, this.state.settings) : []
        }));
    }

    autoCenterY() {
        this.recompute();
        const { xMin, xMax } = this.getXBounds();
        let sum = 0;
        let count = 0;
        for (const { item, points } of this.evaluated) {
            if (!item.visible || points.length === 0) continue;
            for (const p of points) {
                if (p.freq >= xMin && p.freq <= xMax && Number.isFinite(p.db)) {
                    sum += p.db;
                    count++;
                }
            }
        }
        if (count > 0) {
            this.state.updateSettings({ yCenter: Math.round(sum / count) });
        }
    }

    render() {
        this.recompute();

        const pLeft = this._plotLeft();
        const pRight = this._plotRight();
        const pTop = this._plotTop();
        const pBottom = this._plotBottom();
        const pW = this._plotWidth();
        const pH = this._plotHeight();

        // Background
        this.bgLayer.innerHTML = '';
        this.bgLayer.append(
            svgEl('rect', {
                'x': 0, 'y': 0, 'width': this.width, 'height': this.height,
                'class': 'svg-bg-outer'
            }),
            svgEl('rect', {
                'x': pLeft, 'y': pTop, 'width': pW, 'height': pH,
                'class': 'svg-bg-plot'
            })
        );

        // Grid & Watermark (drawn behind curves so it never obscures data)
        this._renderGrid(pLeft, pRight, pTop, pBottom);
        this._renderWatermark(pLeft, pBottom);

        // Curves
        this.prefLayer.innerHTML = '';
        this.targetLayer.innerHTML = '';
        this.frLayer.innerHTML = '';

        for (const { item, points } of this.evaluated) {
            if (!item.visible || points.length < 2) continue;
            if (item.kind === 'preference') {
                this._appendPreferenceBounds(item, points);
            } else if (item.kind === 'target') {
                this._appendTargetLine(item, points);
            } else {
                this._appendFRLine(item, points);
            }
        }

        // Plot border
        this.borderLayer.innerHTML = '';
        this.borderLayer.appendChild(svgEl('rect', {
            'x': pLeft, 'y': pTop, 'width': pW, 'height': pH,
            'class': 'svg-plot-border'
        }));

        // Empty state
        this.emptyLayer.innerHTML = '';
        if (this.state.items.length === 0) {
            const compact = this.width < 520;
            const titleAttrs = {
                'x': pLeft + pW / 2,
                'y': pTop + pH / 2 - 10,
                'class': 'svg-empty-title'
            };
            if (compact) titleAttrs['style'] = 'font-size: 13px;';
            const title = svgEl('text', titleAttrs);
            title.textContent = compact
                ? 'Tap ☰ Controls to Load FR / Target Files'
                : 'Upload or Drop FR / Target / Preference Bound CSV or TXT Files';

            const subAttrs = {
                'x': pLeft + pW / 2,
                'y': pTop + pH / 2 + 14,
                'class': 'svg-empty-sub'
            };
            if (compact) subAttrs['style'] = 'font-size: 11px;';
            const sub = svgEl('text', subAttrs);
            sub.textContent = compact
                ? 'Drag vertically to pan Y-axis'
                : 'Scroll to zoom Y-axis  •  Drag vertically to pan';
            this.emptyLayer.append(title, sub);
        }

        // Legend & Crosshair
        this._renderLegend(pRight, pTop);
        this._renderCrosshair();
    }

    _renderGrid(pLeft, pRight, pTop, pBottom) {
        if (!this.gridLayer) return;
        const { yMin, yMax } = this.getYBounds();
        const { xMin, xMax } = this.getXBounds();
        renderFRGrid(this.gridLayer, {
            plotLeft: pLeft,
            plotRight: pRight,
            plotTop: pTop,
            plotBottom: pBottom,
            xMin,
            xMax,
            yMin,
            yMax,
            snapPixels: true,
            scale: 1,
            showAxisTitles: true,
            xTitleOffsetY: this.height - 6 - pBottom,
            yTitleOffsetX: pLeft - 15
        });
    }

    _renderWatermark(pLeft, pBottom) {
        this.watermarkLayer.innerHTML = '';

        const compact = this.width < 520;
        const iconSize = compact ? 13 : 16;
        const padX = compact ? 8 : 10;
        const padY = compact ? 7 : 9;
        const x = pLeft + padX;
        const y = pBottom - padY - iconSize;
        const scale = iconSize / 13;

        const g = svgEl('g', {
            'class': 'svg-watermark',
            'transform': `translate(${x}, ${y})`
        });

        const iconG = svgEl('g', {
            'transform': `scale(${scale.toFixed(4)})`
        });
        iconG.append(
            svgEl('path', {
                'd': 'M0 3 0 10Q0 13 3 13L10 13Q13 13 13 10L13 3Q13 0 10 0L3 0Q0 0 0 3',
                'fill': 'currentColor',
                'fill-opacity': '0.18'
            }),
            svgEl('path', {
                'd': 'M0 3 0 10Q0 13 3 13L10 13C13 13 13 11 10 11L4 11C2 11 2 11 2 9L2 3C2 0 0 0 0 3',
                'fill': 'currentColor',
                'fill-opacity': '0.9'
            }),
            svgEl('path', {
                'd': 'M2.6 8.2C3.8 7.6 4.4 5.2 5.6 4.1 6.7 3.1 7.6 4.3 8.6 6.2 9.5 7.9 10.6 7.8 11.7 5.2',
                'fill': 'none',
                'stroke': 'currentColor',
                'stroke-opacity': '0.45',
                'stroke-width': '0.7',
                'stroke-linecap': 'round',
                'stroke-dasharray': '1.1 0.9'
            }),
            svgEl('path', {
                'd': 'M2.6 7.4C3.7 6.8 4.4 3.8 5.8 3.2 7.1 2.7 7.8 5.4 9.0 6.8 10.1 8.1 11.0 6.6 11.8 4.6',
                'fill': 'none',
                'stroke': 'currentColor',
                'stroke-opacity': '0.95',
                'stroke-width': '1.05',
                'stroke-linecap': 'round',
                'stroke-linejoin': 'round'
            }),
            svgEl('path', {
                'd': 'M2.6 8.9C3.9 8.6 4.7 6.2 6.0 5.0 7.3 3.9 8.3 4.8 9.4 5.9 10.4 6.9 11.1 6.0 11.8 5.7',
                'fill': 'none',
                'stroke': 'currentColor',
                'stroke-opacity': '0.65',
                'stroke-width': '0.9',
                'stroke-linecap': 'round',
                'stroke-linejoin': 'round'
            })
        );

        const labelAttrs = {
            'x': iconSize + (compact ? 5 : 6),
            'y': iconSize / 2,
            'class': 'svg-watermark-text'
        };
        if (compact) labelAttrs['style'] = 'font-size: 10.5px;';
        const label = svgEl('text', labelAttrs);
        label.textContent = 'UsyGraph';

        g.append(iconG, label);
        this.watermarkLayer.appendChild(g);
    }

    _pointsToPathD(points, key = 'db') {
        const parts = new Array(points.length);
        for (let i = 0; i < points.length; i++) {
            const x = this.freqToX(points[i].freq).toFixed(2);
            const y = this.dbToY(points[i][key]).toFixed(2);
            parts[i] = i === 0 ? `M${x} ${y}` : `L${x} ${y}`;
        }
        return parts.join('');
    }

    _appendPreferenceBounds(item, points) {
        const g = svgEl('g', { 'data-curve-id': item.id });

        // Shaded area polygon (upper L->R, lower R->L)
        const areaParts = [];
        for (let i = 0; i < points.length; i++) {
            const x = this.freqToX(points[i].freq).toFixed(2);
            const y = this.dbToY(points[i].upper).toFixed(2);
            areaParts.push(i === 0 ? `M${x} ${y}` : `L${x} ${y}`);
        }
        for (let i = points.length - 1; i >= 0; i--) {
            const x = this.freqToX(points[i].freq).toFixed(2);
            const y = this.dbToY(points[i].lower).toFixed(2);
            areaParts.push(`L${x} ${y}`);
        }
        areaParts.push('Z');

        g.appendChild(svgEl('path', {
            'd': areaParts.join(''),
            'fill': item.color,
            'fill-opacity': '0.22',
            'stroke': 'none'
        }));

        // Distinct upper & lower border lines
        g.appendChild(svgEl('path', {
            'd': this._pointsToPathD(points, 'upper'),
            'fill': 'none',
            'stroke': item.color,
            'stroke-opacity': '0.9',
            'stroke-width': '1.7',
            'stroke-linejoin': 'round'
        }));

        g.appendChild(svgEl('path', {
            'd': this._pointsToPathD(points, 'lower'),
            'fill': 'none',
            'stroke': item.color,
            'stroke-opacity': '0.9',
            'stroke-width': '1.7',
            'stroke-linejoin': 'round'
        }));

        // Optional subtle dashed center line
        if (this.state.settings.showPrefCenter) {
            g.appendChild(svgEl('path', {
                'd': this._pointsToPathD(points, 'db'),
                'fill': 'none',
                'stroke': item.color,
                'stroke-opacity': '0.55',
                'stroke-width': '1.1',
                'stroke-dasharray': '4 4'
            }));
        }

        this.prefLayer.appendChild(g);
    }

    _appendTargetLine(item, points) {
        this.targetLayer.appendChild(svgEl('path', {
            'data-curve-id': item.id,
            'd': this._pointsToPathD(points, 'db'),
            'fill': 'none',
            'stroke': item.color,
            'stroke-width': '2',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'stroke-dasharray': '7 5'
        }));
    }

    _appendFRLine(item, points) {
        this.frLayer.appendChild(svgEl('path', {
            'data-curve-id': item.id,
            'd': this._pointsToPathD(points, 'db'),
            'fill': 'none',
            'stroke': item.color,
            'stroke-width': '2.3',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round'
        }));
    }

    _renderLegend(pRight, pTop) {
        this.legendLayer.innerHTML = '';
        if (!this.state.settings.showLegend) return;

        const visible = this.evaluated.filter(e => e.item.visible && e.points.length > 0);
        if (visible.length === 0) return;

        const padX = 10;
        const padY = 7;
        const lineH = 18;
        const swatchW = 18;
        const gap = 8;

        let maxChars = 0;
        const entries = visible.map(({ item }) => {
            const label = item.isGroup ? `${item.name} (L+R)` : item.name;
            const clipped = label.length > 28 ? `${label.slice(0, 27)}…` : label;
            maxChars = Math.max(maxChars, clipped.length);
            return { item, label: clipped };
        });

        const boxW = Math.min(250, Math.max(110, padX * 2 + swatchW + gap + maxChars * 6.8));
        const boxH = padY * 2 + entries.length * lineH;
        const boxX = pRight - boxW - 10;
        const boxY = pTop + 10;

        this.legendLayer.appendChild(svgEl('rect', {
            'x': boxX, 'y': boxY, 'width': boxW, 'height': boxH, 'rx': 8, 'ry': 8,
            'class': 'svg-floating-box'
        }));

        for (let i = 0; i < entries.length; i++) {
            const { item, label } = entries[i];
            const cy = boxY + padY + i * lineH + lineH / 2;
            const sx = boxX + padX;

            if (item.kind === 'preference') {
                this.legendLayer.append(
                    svgEl('rect', {
                        'x': sx, 'y': cy - 5, 'width': swatchW, 'height': 10,
                        'fill': item.color, 'fill-opacity': '0.28'
                    }),
                    svgEl('line', {
                        'x1': sx, 'y1': cy - 5, 'x2': sx + swatchW, 'y2': cy - 5,
                        'stroke': item.color, 'stroke-width': '1.5'
                    }),
                    svgEl('line', {
                        'x1': sx, 'y1': cy + 5, 'x2': sx + swatchW, 'y2': cy + 5,
                        'stroke': item.color, 'stroke-width': '1.5'
                    })
                );
            } else {
                const attrs = {
                    'x1': sx, 'y1': cy, 'x2': sx + swatchW, 'y2': cy,
                    'stroke': item.color, 'stroke-width': '2.2', 'stroke-linecap': 'round'
                };
                if (item.kind === 'target') attrs['stroke-dasharray'] = '4 3';
                this.legendLayer.appendChild(svgEl('line', attrs));
            }

            const text = svgEl('text', {
                'x': sx + swatchW + gap,
                'y': cy,
                'class': 'svg-legend-text'
            });
            text.textContent = label;
            this.legendLayer.appendChild(text);
        }
    }

    _renderCrosshair() {
        this.crosshairLayer.innerHTML = '';
        if (!this.hover) return;

        const { x, y, freq, db } = this.hover;
        const pLeft = this._plotLeft();
        const pRight = this._plotRight();
        const pTop = this._plotTop();
        const pBottom = this._plotBottom();

        // Crosshair lines
        this.crosshairLayer.append(
            svgEl('line', { 'x1': x, 'y1': pTop, 'x2': x, 'y2': pBottom, 'class': 'svg-crosshair-line' }),
            svgEl('line', { 'x1': pLeft, 'y1': y, 'x2': pRight, 'y2': y, 'class': 'svg-crosshair-line' })
        );

        const rows = [];
        for (const { item, points } of this.evaluated) {
            if (!item.visible || points.length === 0) continue;
            const val = interpolateLogX(points, freq, 'db', false);
            if (val === null) continue;

            const py = this.dbToY(val);
            if (py >= pTop && py <= pBottom) {
                this.crosshairLayer.appendChild(svgEl('circle', {
                    'cx': x, 'cy': py, 'r': 3.8,
                    'fill': item.color,
                    'class': 'svg-crosshair-dot'
                }));
            }

            if (item.kind === 'preference') {
                const up = interpolateLogX(points, freq, 'upper', false);
                const lo = interpolateLogX(points, freq, 'lower', false);
                rows.push({
                    color: item.color,
                    text: `${item.name}: ${val.toFixed(1)} dB (${lo?.toFixed(1)}..${up?.toFixed(1)})`
                });
            } else {
                rows.push({
                    color: item.color,
                    text: `${item.name}: ${val.toFixed(2)} dB`
                });
            }
        }

        // Tooltip box
        const header = `${formatFreqDetailed(freq)}  |  ${db.toFixed(1)} dB`;
        let maxChars = header.length;
        for (const r of rows) {
            if (r.text.length > 36) r.text = `${r.text.slice(0, 35)}…`;
            maxChars = Math.max(maxChars, r.text.length + 2);
        }

        const pad = 9;
        const lineH = 16;
        const boxW = Math.min(285, Math.max(150, pad * 2 + maxChars * 6.5));
        const boxH = pad * 2 + 18 + rows.length * lineH;

        let bx = x + 14;
        let by = y + 14;
        if (bx + boxW > pRight - 4) bx = x - boxW - 14;
        if (by + boxH > pBottom - 4) by = y - boxH - 14;
        bx = Math.max(pLeft + 4, bx);
        by = Math.max(pTop + 4, by);

        this.crosshairLayer.appendChild(svgEl('rect', {
            'x': bx, 'y': by, 'width': boxW, 'height': boxH, 'rx': 8, 'ry': 8,
            'class': 'svg-floating-box'
        }));

        const hText = svgEl('text', {
            'x': bx + pad, 'y': by + pad + 11,
            'class': 'svg-tooltip-header'
        });
        hText.textContent = header;
        this.crosshairLayer.appendChild(hText);

        for (let i = 0; i < rows.length; i++) {
            const r = rows[i];
            const ry = by + pad + 26 + i * lineH;
            this.crosshairLayer.appendChild(svgEl('circle', {
                'cx': bx + pad + 4, 'cy': ry - 3, 'r': 3.5,
                'fill': r.color
            }));
            const t = svgEl('text', {
                'x': bx + pad + 13, 'y': ry,
                'class': 'svg-tooltip-row'
            });
            t.textContent = r.text;
            this.crosshairLayer.appendChild(t);
        }
    }

    /**
     * Serializes the SVG with inline resolved theme colors so it renders identically standalone.
     * @returns {string}
     */
    exportSVGString() {
        const prevHover = this.hover;
        this.hover = null;
        this._renderCrosshair();

        const cs = getComputedStyle(document.documentElement);
        const get = (v, fb) => cs.getPropertyValue(v).trim() || fb;

        const clone = this.svg.cloneNode(true);
        clone.setAttribute('xmlns', SVG_NS);

        const style = document.createElementNS(SVG_NS, 'style');
        style.textContent = `
            text { font-family: 'Open Sans', Arial, sans-serif; }
            .svg-bg-outer { fill: ${get('--primary', '#121313')}; }
            .svg-bg-plot { fill: ${get('--secondary', '#1d1e20')}; fill-opacity: 0.35; }
            .svg-plot-border { fill: none; stroke: ${get('--quaternary', '#3d3e44')}; stroke-width: 1.5; }
            .svg-grid-minor { fill: none; stroke: ${get('--tertiary', '#2f3135')}; stroke-width: 1; stroke-opacity: 0.45; }
            .svg-grid-major { fill: none; stroke: ${get('--quaternary', '#3d3e44')}; stroke-width: 1; stroke-opacity: 0.85; }
            .svg-grid-strong { fill: none; stroke: ${get('--disabled', '#4d4d4d')}; stroke-width: 1.3; stroke-opacity: 0.9; }
            .svg-tick-x { fill: ${get('--text-primary', '#dfdfdf')}; font-size: 11px; text-anchor: middle; }
            .svg-tick-y { fill: ${get('--text-primary', '#dfdfdf')}; font-size: 11px; text-anchor: end; dominant-baseline: central; }
            .svg-axis-title { fill: ${get('--text-primary', '#dfdfdf')}; fill-opacity: 0.78; font-size: 11px; font-weight: 700; text-anchor: middle; }
            .svg-floating-box { fill: ${get('--primary', '#121313')}; fill-opacity: 0.88; stroke: ${get('--quaternary', '#3d3e44')}; stroke-width: 1; }
            .svg-legend-text { fill: ${get('--text-primary', '#dfdfdf')}; font-size: 12px; text-anchor: start; dominant-baseline: central; }
            .svg-watermark { color: ${get('--text-primary', '#dfdfdf')}; opacity: 0.24; }
            .svg-watermark-text { fill: currentColor; font-size: 12px; font-weight: 700; text-anchor: start; dominant-baseline: central; letter-spacing: 0.02em; }
        `;
        clone.prepend(style);

        const serialized = new XMLSerializer().serializeToString(clone);

        this.hover = prevHover;
        this._renderCrosshair();
        return serialized;
    }

    /**
     * Renders the standalone SVG onto a 2x offscreen canvas to export a crisp PNG data URL.
     * @returns {Promise<string>}
     */
    exportPNG() {
        return new Promise((resolve, reject) => {
            const svgStr = this.exportSVGString();
            const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const img = new Image();
            img.onload = () => {
                const scale = 2;
                const c = document.createElement('canvas');
                c.width = this.width * scale;
                c.height = this.height * scale;
                const ctx = c.getContext('2d');
                ctx.scale(scale, scale);
                ctx.drawImage(img, 0, 0, this.width, this.height);
                URL.revokeObjectURL(url);
                resolve(c.toDataURL('image/png'));
            };
            img.onerror = (err) => {
                URL.revokeObjectURL(url);
                reject(err);
            };
            img.src = url;
        });
    }
}
