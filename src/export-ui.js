'use strict';

import { createPopup, clearPopups } from "./popups.js";
import { INPUT_COMPENSATION } from "./compensation.js";

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * @param {string} tag
 * @param {!Object<string, string|number>=} attrs
 * @return {!SVGElement}
 */
function svgEl(tag, attrs = {}) {
    const el = /** @type {!SVGElement} */ (document.createElementNS(SVG_NS, tag));
    for (const key of Object.keys(attrs)) {
        el.setAttribute(key, String(attrs[key]));
    }
    return el;
}

/**
 * @param {number} f
 * @return {string}
 */
function fmtFreq(f) {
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
 * Parses exported frequency/dB text from WASM into [{freq, db}] points.
 * @param {string} text
 * @return {!Array<{freq: number, db: number}>}
 */
export function parseExportPoints(text) {
    if (typeof text !== 'string' || !text) return [];
    const points = [];
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line || line.startsWith('*') || line.startsWith('#') || line.startsWith('//')) continue;
        const parts = line.split(/[\s,;]+/).filter(Boolean);
        if (parts.length < 2) continue;
        const freq = Number(parts[0]);
        const db = Number(parts[1]);
        if (!Number.isFinite(freq) || freq <= 0 || !Number.isFinite(db)) continue;
        points.push({ freq, db });
    }
    points.sort((a, b) => a.freq - b.freq);
    return points;
}

/**
 * Applies Gaussian fractional-octave smoothing to [{freq, db}] points.
 * @param {!Array<{freq: number, db: number}>} points
 * @param {number} octaveFraction
 * @return {!Array<{freq: number, db: number}>}
 */
export function applyOctaveSmoothing(points, octaveFraction) {
    if (!points || points.length < 3 || !octaveFraction || octaveFraction <= 0) {
        return points.map(p => ({ freq: p.freq, db: p.db }));
    }
    const n = points.length;
    const log2Freqs = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        log2Freqs[i] = Math.log2(points[i].freq);
    }
    const sigma = octaveFraction / 2.35482;
    const invTwoSigmaSq = 1 / (2 * sigma * sigma);
    const maxDist = sigma * 3.0;
    const out = new Array(n);

    for (let i = 0; i < n; i++) {
        const f0 = log2Freqs[i];
        let wSum = 0;
        let vSum = 0;

        for (let j = i; j >= 0; j--) {
            const d = f0 - log2Freqs[j];
            if (d > maxDist) break;
            const w = Math.exp(-d * d * invTwoSigmaSq);
            wSum += w;
            vSum += w * points[j].db;
        }
        for (let j = i + 1; j < n; j++) {
            const d = log2Freqs[j] - f0;
            if (d > maxDist) break;
            const w = Math.exp(-d * d * invTwoSigmaSq);
            wSum += w;
            vSum += w * points[j].db;
        }
        out[i] = { freq: points[i].freq, db: wSum > 0 ? vSum / wSum : points[i].db };
    }
    return out;
}

/**
 * Formats [{freq, db}] points into CSV, TXT (tab/space), or REW TXT.
 * @param {!Array<{freq: number, db: number}>} points
 * @param {string} format
 * @param {number} decimals
 * @return {string}
 */
export function formatExportText(points, format, decimals) {
    const dec = Math.max(0, Math.min(6, Number(decimals) || 2));
    const lines = [];
    if (format === 'rew') {
        lines.push('* Exported by UsyTrace');
        lines.push('* Freq(Hz) SPL(dB)');
    }
    const sep = format === 'csv' ? ', ' : format === 'txt-tab' ? '\t' : ' ';
    for (let i = 0; i < points.length; i++) {
        const p = points[i];
        lines.push(`${p.freq.toFixed(dec)}${sep}${p.db.toFixed(dec)}`);
    }
    return lines.join('\n') + (lines.length ? '\n' : '');
}

/**
 * Generates logarithmic X-axis ticks for [minFreq, maxFreq].
 * @param {number} minFreq
 * @param {number} maxFreq
 * @return {!Array<{freq: number, isMajor: boolean, isDecade: boolean}>}
 */
function generateLogXTicks(minFreq, maxFreq) {
    const ticks = [];
    const safeMin = Math.max(0.1, minFreq);
    const safeMax = Math.max(safeMin * 1.1, maxFreq);
    const startExp = Math.floor(Math.log10(safeMin));
    const endExp = Math.ceil(Math.log10(safeMax));

    for (let exp = startExp; exp <= endExp; exp++) {
        const base = Math.pow(10, exp);
        for (let m = 1; m <= 9; m++) {
            const f = m * base;
            if (f < safeMin * 0.999 || f > safeMax * 1.001) continue;
            const isDecade = m === 1;
            const isMajor = m === 1 || m === 2 || m === 5;
            ticks.push({ freq: f, isMajor, isDecade });
        }
    }
    return ticks;
}

/**
 * Renders a logarithmic-frequency SVG preview of the traced/exported FR.
 * @param {!SVGSVGElement} svg
 * @param {!Array<{points: !Array<{freq: number, db: number}>, color: string, width: number, dashed: boolean, opacity: number}>} curves
 * @param {number} minFreq
 * @param {number} maxFreq
 * @param {string} emptyText
 */
function renderFRPreviewSVG(svg, curves, minFreq, maxFreq, emptyText) {
    const width = 540;
    const height = 200;
    const padLeft = 42;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 26;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.innerHTML = '';

    const clipId = `ut-fr-clip-${Math.random().toString(36).slice(2, 8)}`;
    const defs = svgEl('defs');
    const cp = svgEl('clipPath', { 'id': clipId });
    cp.appendChild(svgEl('rect', { 'x': padLeft, 'y': padTop, 'width': plotW, 'height': plotH }));
    defs.appendChild(cp);
    svg.appendChild(defs);

    svg.appendChild(svgEl('rect', { 'x': 0, 'y': 0, 'width': width, 'height': height, 'class': 'svg-bg-outer', 'rx': 6 }));
    svg.appendChild(svgEl('rect', { 'x': padLeft, 'y': padTop, 'width': plotW, 'height': plotH, 'class': 'svg-bg-plot' }));

    const safeMin = Number.isFinite(minFreq) && minFreq > 0 ? minFreq : 20;
    const safeMax = Number.isFinite(maxFreq) && maxFreq > safeMin ? maxFreq : Math.max(20000, safeMin * 2);
    const logMin = Math.log10(safeMin);
    const logMax = Math.log10(safeMax);

    let minDb = Infinity;
    let maxDb = -Infinity;
    for (let ci = 0; ci < curves.length; ci++) {
        const pts = curves[ci].points;
        for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            if (p.freq < safeMin || p.freq > safeMax) continue;
            if (Number.isFinite(p.db)) {
                if (p.db < minDb) minDb = p.db;
                if (p.db > maxDb) maxDb = p.db;
            }
        }
    }

    let yCenter = 0;
    let yRange = 40;
    if (Number.isFinite(minDb) && Number.isFinite(maxDb)) {
        yCenter = Math.round(((minDb + maxDb) * 0.5) / 5) * 5;
        const span = Math.max(12, maxDb - minDb + 8);
        yRange = Math.max(20, Math.min(120, Math.ceil(span / 10) * 10));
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
        const label = fmtFreq(tick.freq);
        const approxW = label.length * 6.5;
        if (x - approxW / 2 > lastLabelRight + 5) {
            const lbl = svgEl('text', { 'x': x, 'y': padTop + plotH + 14, 'class': 'svg-tick-x' });
            lbl.textContent = label;
            gridG.appendChild(lbl);
            lastLabelRight = x + approxW / 2;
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

    // Curves
    const curvesG = svgEl('g', { 'clip-path': `url(#${clipId})` });
    let drawnAny = false;
    for (let ci = 0; ci < curves.length; ci++) {
        const c = curves[ci];
        if (!c.points || c.points.length < 2) continue;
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
            'stroke': c.color,
            'stroke-width': c.width,
            'stroke-linejoin': 'round',
            'stroke-linecap': 'round',
            'opacity': c.opacity
        };
        if (c.dashed) attrs['stroke-dasharray'] = '5 4';
        curvesG.appendChild(svgEl('path', attrs));
    }
    svg.appendChild(curvesG);

    if (!drawnAny && emptyText) {
        const msg = svgEl('text', {
            'x': padLeft + plotW * 0.5,
            'y': padTop + plotH * 0.5,
            'class': 'svg-empty-sub'
        });
        msg.textContent = emptyText;
        svg.appendChild(msg);
    }

    svg.appendChild(svgEl('rect', {
        'x': padLeft, 'y': padTop, 'width': plotW, 'height': plotH, 'class': 'svg-plot-border'
    }));
}

/**
 * Opens the rich Export Frequency Response modal in UsyTrace with settings and live FR preview.
 *
 * @param {string} initialExportText
 * @param {{
 *   getSettings: function(): {
 *     exportFormat: string,
 *     PPO: number,
 *     delimitation: string,
 *     inputCompensation: number,
 *     compensationTilt: number,
 *     lowFRExport: number,
 *     highFRExport: number,
 *     hasCustomComp: boolean
 *   },
 *   applySettings: function(!Object): void,
 *   recomputeExport: function(): !Promise<string>,
 *   onSendToUsyGraph: function(string, string): void,
 *   onPickCustomComp: function(): void
 * }} callbacks
 */
export function openExportTraceModal(initialExportText, callbacks) {
    const initSettings = callbacks.getSettings();

    const root = document.createElement('div');
    root.className = 'toolModal';

    const header = document.createElement('div');
    header.className = 'toolModalHeader';
    const title = document.createElement('h3');
    title.textContent = 'Export Frequency Response';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'standardButton iconBtn';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', () => clearPopups());
    header.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'toolModalBody';

    /**
     * @param {string} label
     * @param {!Element} el
     * @return {!Element}
     */
    const makeField = (label, el) => {
        const g = document.createElement('div');
        g.className = 'fieldGroup';
        const l = document.createElement('label');
        l.textContent = label;
        g.append(l, el);
        return g;
    };

    // Format selector
    const formatSelect = document.createElement('select');
    formatSelect.innerHTML = `
        <option value="csv">CSV (freq, dB)</option>
        <option value="txt-tab">TXT (Tab-separated)</option>
        <option value="txt-space">TXT (Space-separated)</option>
        <option value="rew">REW TXT (Space + Header)</option>
    `;
    if (initSettings.exportFormat === 'txt') {
        formatSelect.value = initSettings.delimitation === 'space' ? 'txt-space' : 'txt-tab';
    } else {
        formatSelect.value = 'csv';
    }

    // PPO selector
    const ppoSelect = document.createElement('select');
    ppoSelect.innerHTML = `
        <option value="6">6 PPO</option>
        <option value="12">12 PPO</option>
        <option value="24">24 PPO</option>
        <option value="48">48 PPO (Default)</option>
        <option value="96">96 PPO</option>
    `;
    ppoSelect.value = String(initSettings.PPO || 48);

    // Smoothing selector
    const smoothSelect = document.createElement('select');
    smoothSelect.innerHTML = `
        <option value="0" selected>None (Raw)</option>
        <option value="0.0208333333">1/48 oct</option>
        <option value="0.0416666667">1/24 oct</option>
        <option value="0.0833333333">1/12 oct</option>
        <option value="0.1666666667">1/6 oct</option>
        <option value="0.3333333333">1/3 oct</option>
        <option value="0.5">1/2 oct</option>
        <option value="1">1 oct</option>
    `;

    // Decimal precision
    const decSelect = document.createElement('select');
    decSelect.innerHTML = `
        <option value="2" selected>2 decimals</option>
        <option value="3">3 decimals</option>
        <option value="4">4 decimals</option>
    `;

    // Input compensation
    const compSelect = document.createElement('select');
    compSelect.innerHTML = `
        <option value="0">None (Raw)</option>
        <option value="1">5128 DF</option>
        <option value="2">KEMAR DF (KB006x)</option>
        <option value="3">KEMAR DF (KB50xx, RA0402)</option>
        <option value="4">KEMAR DF (KB50xx, RA0045)</option>
        <option value="255">Custom (CSV/TXT)</option>
    `;
    compSelect.value = String(initSettings.inputCompensation || 0);

    // Compensation tilt
    const tiltInput = document.createElement('input');
    tiltInput.type = 'number';
    tiltInput.step = '0.1';
    tiltInput.value = String(initSettings.compensationTilt || 0);

    // Min / Max Freq
    const minFreqInput = document.createElement('input');
    minFreqInput.type = 'number';
    minFreqInput.min = '1';
    minFreqInput.max = '100000';
    minFreqInput.value = String(initSettings.lowFRExport || 20);

    const maxFreqInput = document.createElement('input');
    maxFreqInput.type = 'number';
    maxFreqInput.min = '10';
    maxFreqInput.max = '200000';
    maxFreqInput.value = String(initSettings.highFRExport || 20000);

    const grid = document.createElement('div');
    grid.className = 'toolFormGrid';
    grid.append(
        makeField('File Format', formatSelect),
        makeField('Points Per Octave (PPO)', ppoSelect),
        makeField('Smoothing', smoothSelect),
        makeField('Decimal Precision', decSelect),
        makeField('Input Compensation', compSelect),
        makeField('Compensation Tilt (dB/oct)', tiltInput),
        makeField('Min Freq (Hz)', minFreqInput),
        makeField('Max Freq (Hz)', maxFreqInput)
    );

    // SVG FR Preview
    const previewSvg = /** @type {!SVGSVGElement} */ (document.createElementNS(SVG_NS, 'svg'));
    previewSvg.classList.add('toolPreviewSvg');

    const statsLine = document.createElement('div');
    statsLine.className = 'toolHint';

    // Filename + Action buttons
    const outRow = document.createElement('div');
    outRow.className = 'toolOutRow';

    const filenameInput = document.createElement('input');
    filenameInput.id = 'exportFileNameInput';
    filenameInput.type = 'text';
    const initialExt = formatSelect.value === 'csv' ? 'csv' : 'txt';
    filenameInput.placeholder = `trace.${initialExt}`;

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'standardButton';
    copyBtn.textContent = 'Copy Text';

    const usyGraphBtn = document.createElement('button');
    usyGraphBtn.type = 'button';
    usyGraphBtn.className = 'standardButton';
    usyGraphBtn.textContent = 'Export to UsyGraph ↗';
    usyGraphBtn.title = 'Send this trace directly into UsyGraph (adds to an open tab or opens a new one)';

    const downloadBtn = document.createElement('button');
    downloadBtn.type = 'button';
    downloadBtn.className = 'standardButton primaryActionBtn';
    downloadBtn.textContent = 'Save Trace';

    outRow.append(filenameInput, copyBtn, usyGraphBtn, downloadBtn);

    body.append(grid, previewSvg, statsLine, outRow);
    root.append(header, body);

    let rawPoints = parseExportPoints(initialExportText);
    let exportedPoints = [];
    let recomputeSeq = 0;

    function getResolvedFilename() {
        const ext = formatSelect.value === 'csv' ? 'csv' : 'txt';
        let name = (filenameInput.value || '').trim();
        if (!name || name === '.csv' || name === '.txt') {
            return `trace.${ext}`;
        }
        if (!/\.(csv|txt)$/i.test(name)) {
            return `${name}.${ext}`;
        }
        return name;
    }

    function updateFormatPlaceholderAndExt() {
        const ext = formatSelect.value === 'csv' ? 'csv' : 'txt';
        filenameInput.placeholder = `trace.${ext}`;
        const cur = filenameInput.value;
        if (cur) {
            if (ext === 'txt' && cur.toLowerCase().endsWith('.csv')) {
                filenameInput.value = cur.slice(0, -4) + '.txt';
            } else if (ext === 'csv' && cur.toLowerCase().endsWith('.txt')) {
                filenameInput.value = cur.slice(0, -4) + '.csv';
            }
        }
    }

    function renderPreview() {
        const oct = parseFloat(smoothSelect.value) || 0;
        exportedPoints = oct > 0 ? applyOctaveSmoothing(rawPoints, oct) : rawPoints.map(p => ({ freq: p.freq, db: p.db }));

        const curves = [];
        if (oct > 0 && rawPoints.length >= 2) {
            curves.push({
                points: rawPoints,
                color: 'var(--text-primary, #dfdfdf)',
                width: 1.1,
                opacity: 0.32,
                dashed: true
            });
        }
        if (exportedPoints.length >= 2) {
            curves.push({
                points: exportedPoints,
                color: 'var(--highlight, #b396e4)',
                width: 2.3,
                opacity: 1,
                dashed: false
            });
        }

        const minF = parseFloat(minFreqInput.value) || 20;
        const maxF = parseFloat(maxFreqInput.value) || 20000;
        renderFRPreviewSVG(previewSvg, curves, minF, maxF, 'No points in selected range');

        if (exportedPoints.length >= 2) {
            const f0 = exportedPoints[0].freq.toFixed(1);
            const f1 = exportedPoints[exportedPoints.length - 1].freq.toFixed(0);
            statsLine.textContent = `${exportedPoints.length} points • ${f0} Hz – ${f1} Hz`;
        } else {
            statsLine.textContent = '0 points';
        }
        const disabled = exportedPoints.length < 2;
        downloadBtn.disabled = disabled;
        copyBtn.disabled = disabled;
        usyGraphBtn.disabled = disabled;
    }

    async function syncAndRecompute() {
        const compVal = parseInt(compSelect.value, 10) || 0;
        if (compVal === INPUT_COMPENSATION.CUSTOM && !callbacks.getSettings().hasCustomComp) {
            callbacks.applySettings({ 'inputCompensation': compVal });
            callbacks.onPickCustomComp();
            return;
        }
        const minF = parseFloat(minFreqInput.value);
        const maxF = parseFloat(maxFreqInput.value);
        if (!Number.isFinite(minF) || !Number.isFinite(maxF) || minF <= 0 || maxF <= minF) {
            return;
        }
        const tiltVal = parseFloat(tiltInput.value);
        callbacks.applySettings({
            'PPO': parseInt(ppoSelect.value, 10) || 48,
            'inputCompensation': compVal,
            'compensationTilt': Number.isFinite(tiltVal) ? tiltVal : 0,
            'lowFRExport': minF,
            'highFRExport': maxF
        });

        const seq = ++recomputeSeq;
        try {
            const nextText = await callbacks.recomputeExport();
            if (seq !== recomputeSeq) return;
            rawPoints = parseExportPoints(nextText);
            renderPreview();
        } catch (err) {
            console.warn('Export preview recompute failed:', err);
        }
    }

    formatSelect.addEventListener('change', () => {
        const fmt = formatSelect.value;
        const exportFmt = fmt === 'csv' ? 'csv' : 'txt';
        const delim = fmt === 'txt-tab' ? 'tab' : 'space';
        callbacks.applySettings({
            'exportFormat': exportFmt,
            'delimitation': delim
        });
        updateFormatPlaceholderAndExt();
    });

    smoothSelect.addEventListener('change', renderPreview);
    decSelect.addEventListener('change', renderPreview);

    ppoSelect.addEventListener('change', syncAndRecompute);
    compSelect.addEventListener('change', syncAndRecompute);
    tiltInput.addEventListener('input', syncAndRecompute);
    minFreqInput.addEventListener('input', syncAndRecompute);
    maxFreqInput.addEventListener('input', syncAndRecompute);

    function buildFinalText() {
        return formatExportText(exportedPoints, formatSelect.value, parseInt(decSelect.value, 10) || 2);
    }

    function triggerDownload() {
        if (exportedPoints.length < 2) return;
        const filename = getResolvedFilename();
        const isTxt = filename.toLowerCase().endsWith('.txt');
        const text = buildFinalText();
        const a = document.createElement('a');
        const url = URL.createObjectURL(new Blob([text], {
            /** @export */ type: isTxt ? 'text/plain;charset=utf-8' : 'text/csv;charset=utf-8'
        }));
        a.href = url;
        a.classList.add('hidden');
        document.body.appendChild(a);
        a.download = filename;
        a.click();
        setTimeout(() => {
            URL.revokeObjectURL(url);
            document.body.removeChild(a);
        }, 5000);
        clearPopups();
    }

    downloadBtn.addEventListener('click', triggerDownload);

    copyBtn.addEventListener('click', async () => {
        if (exportedPoints.length < 2) return;
        try {
            await navigator.clipboard.writeText(buildFinalText());
            const prev = copyBtn.textContent;
            copyBtn.textContent = 'Copied!';
            setTimeout(() => { copyBtn.textContent = prev; }, 1400);
        } catch {
            void createPopup('Could not copy to clipboard.', { buttons: 'Ok', overlay: true });
        }
    });

    usyGraphBtn.addEventListener('click', () => {
        if (exportedPoints.length < 2) return;
        const filename = getResolvedFilename();
        callbacks.onSendToUsyGraph(filename, buildFinalText());
        clearPopups();
    });

    filenameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            triggerDownload();
        }
    });

    const emptyButtons = document.createElement('div');
    emptyButtons.className = 'hidden';

    void createPopup(root, {
        buttons: emptyButtons,
        classes: ['toolPopup']
    });

    renderPreview();
    setTimeout(() => {
        filenameInput.focus();
    }, 50);
}
