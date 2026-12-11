'use strict';

import { createPopup, clearPopups } from "./popups.js";
import { INPUT_COMPENSATION } from "./compensation.js";
import { parseFRData, applySmoothing, formatCurveExport } from "../shared/fr-dsp.js";
import { SVG_NS, renderFRPreviewSVG } from "../shared/fr-graph-core.js";

/**
 * Parses exported frequency/dB text from WASM into [{freq, db}] points.
 * @param {string} text
 * @return {!Array<{freq: number, db: number}>}
 */
export function parseExportPoints(text) {
    return parseFRData(text);
}

/**
 * Applies Gaussian fractional-octave smoothing to [{freq, db}] points.
 * @param {!Array<{freq: number, db: number}>} points
 * @param {number} octaveFraction
 * @return {!Array<{freq: number, db: number}>}
 */
export function applyOctaveSmoothing(points, octaveFraction) {
    return /** @type {!Array<{freq: number, db: number}>} */ (applySmoothing(points, octaveFraction, ['db']));
}

/**
 * Formats [{freq, db}] points into CSV, TXT (tab/space), or REW TXT.
 * @param {!Array<{freq: number, db: number}>} points
 * @param {string} format
 * @param {number} decimals
 * @return {string}
 */
export function formatExportText(points, format, decimals) {
    return formatCurveExport(points, {
        format,
        decimals: Math.max(0, Math.min(6, Number(decimals) || 2)),
        appName: 'UsyTrace',
        appUrl: 'https://usyless.uk/trace',
        csvSeparator: ', '
    });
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
        renderFRPreviewSVG(previewSvg, curves, {
            minFreq: minF,
            maxFreq: maxF,
            emptyText: 'No points in selected range'
        });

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
