'use strict';

import {
    applyTilt,
    applyCompensation,
    applySmoothing,
    applyOffset,
    computeNormalizationOffset,
    resampleCurve,
    formatCurveExport
} from './dsp.js';
import { createPopup, clearPopups } from './popups.js';
import { renderFRPreviewSVG } from './svg-preview.js';

/**
 * Opens the Export Frequency Response / Target modal with smoothing, PPO, processing, and format options.
 * @param {!Object} state
 * @param {string=} initialItemId
 */
export function openExportCurveModal(state, initialItemId = '') {
    if (state.items.length === 0) {
        createPopup('No curves loaded to export.', { buttons: 'Ok' });
        return;
    }

    const root = document.createElement('div');
    root.className = 'toolModal';

    const header = document.createElement('div');
    header.className = 'toolModalHeader';
    const title = document.createElement('h3');
    title.textContent = 'Export Frequency Response / Target';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'standardButton iconBtn';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', () => clearPopups());
    header.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'toolModalBody';

    // Curve selector
    const curveSelect = document.createElement('select');
    for (const item of state.items) {
        const opt = document.createElement('option');
        opt.value = item.id;
        const tag = item.kind === 'target' ? '[Target]' : item.kind === 'preference' ? '[Bounds]' : '[FR]';
        opt.textContent = `${tag} ${item.name}`;
        curveSelect.appendChild(opt);
    }
    if (initialItemId && state.getItem(initialItemId)) {
        curveSelect.value = initialItemId;
    }

    // Smoothing selector
    const smoothSelect = document.createElement('select');
    smoothSelect.innerHTML = `
        <option value="0">None (Raw)</option>
        <option value="0.0208333333">1/48 oct</option>
        <option value="0.0416666667">1/24 oct</option>
        <option value="0.0833333333">1/12 oct</option>
        <option value="0.1666666667">1/6 oct</option>
        <option value="0.3333333333">1/3 oct</option>
        <option value="0.5">1/2 oct</option>
        <option value="1">1 oct</option>
    `;
    // Match current global smoothing
    let bestOpt = '0';
    let bestDiff = Infinity;
    for (const opt of smoothSelect.options) {
        const diff = Math.abs(Number(opt.value) - Number(state.settings.smoothing || 0));
        if (diff < bestDiff) { bestDiff = diff; bestOpt = opt.value; }
    }
    smoothSelect.value = bestOpt;

    // PPO selector
    const ppoSelect = document.createElement('select');
    ppoSelect.innerHTML = `
        <option value="0">Original points</option>
        <option value="12">12 PPO</option>
        <option value="24">24 PPO</option>
        <option value="48" selected>48 PPO</option>
        <option value="96">96 PPO</option>
        <option value="192">192 PPO</option>
    `;

    // Format selector
    const formatSelect = document.createElement('select');
    formatSelect.innerHTML = `
        <option value="csv">CSV (freq, dB)</option>
        <option value="tsv">TXT (Tab-separated)</option>
        <option value="rew">REW TXT (Space + Header)</option>
    `;

    // Decimals selector
    const decSelect = document.createElement('select');
    decSelect.innerHTML = `
        <option value="2" selected>2 decimals</option>
        <option value="3">3 decimals</option>
        <option value="4">4 decimals</option>
    `;

    // Min / Max Freq
    const minFreqInput = document.createElement('input');
    minFreqInput.type = 'number';
    minFreqInput.min = '1';
    minFreqInput.max = '100000';
    minFreqInput.value = String(state.settings.xMinFreq || 20);

    const maxFreqInput = document.createElement('input');
    maxFreqInput.type = 'number';
    maxFreqInput.min = '10';
    maxFreqInput.max = '200000';
    maxFreqInput.value = String(state.settings.xMaxFreq || 20000);

    const makeField = (label, el) => {
        const g = document.createElement('div');
        g.className = 'fieldGroup';
        const l = document.createElement('label');
        l.textContent = label;
        g.append(l, el);
        return g;
    };

    const grid = document.createElement('div');
    grid.className = 'toolFormGrid';
    grid.append(
        makeField('Curve / Target', curveSelect),
        makeField('Smoothing', smoothSelect),
        makeField('Points Per Octave (PPO)', ppoSelect),
        makeField('File Format', formatSelect),
        makeField('Min Freq (Hz)', minFreqInput),
        makeField('Max Freq (Hz)', maxFreqInput),
        makeField('Decimal Precision', decSelect)
    );

    // Processing toggles
    const procBox = document.createElement('div');
    procBox.className = 'exportCheckGrid';

    const makeCheck = (id, label, checked = true) => {
        const wrap = document.createElement('label');
        wrap.className = 'avgCheckRow';
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.id = id;
        chk.checked = checked;
        const sp = document.createElement('span');
        sp.textContent = label;
        wrap.append(chk, sp);
        return { wrap, chk };
    };

    const chkTilt = makeCheck('expTilt', 'Apply curve & global tilt', true);
    const chkComp = makeCheck('expComp', 'Apply compensation', true);
    const chkNorm = makeCheck('expNorm', 'Apply normalisation & dB offset', false);
    procBox.append(chkTilt.wrap, chkComp.wrap, chkNorm.wrap);

    // SVG Preview
    const previewSvg = /** @type {!SVGSVGElement} */ (document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    previewSvg.classList.add('toolPreviewSvg');

    const statsLine = document.createElement('div');
    statsLine.className = 'toolHint';

    // Filename + buttons
    const outRow = document.createElement('div');
    outRow.className = 'toolOutRow';
    const filenameInput = document.createElement('input');
    filenameInput.type = 'text';
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'standardButton';
    copyBtn.textContent = 'Copy Text';
    const downloadBtn = document.createElement('button');
    downloadBtn.type = 'button';
    downloadBtn.className = 'standardButton primaryActionBtn';
    downloadBtn.textContent = 'Download File';
    outRow.append(filenameInput, copyBtn, downloadBtn);

    body.append(grid, procBox, previewSvg, statsLine, outRow);
    root.append(header, body);

    let nameTouched = false;
    filenameInput.addEventListener('input', () => { nameTouched = true; });

    let exportedPoints = [];
    let currentItem = null;

    function computeExportPoints() {
        currentItem = state.getItem(curveSelect.value);
        if (!currentItem || !currentItem.points.length) return [];

        const keys = currentItem.kind === 'preference' ? ['db', 'upper', 'lower'] : ['db'];
        const pivot = state.settings.tiltPivotFreq || 1000;
        let pts = currentItem.points.map(p => ({ ...p }));

        if (chkTilt.chk.checked && currentItem.tilt) {
            pts = applyTilt(pts, currentItem.tilt, pivot, keys);
        }

        if (chkComp.chk.checked && currentItem.compensationId && currentItem.compensationId !== currentItem.id) {
            const comp = state.getItem(currentItem.compensationId);
            if (comp?.points?.length) {
                const compPts = chkTilt.chk.checked
                    ? applyTilt(comp.points, comp.tilt || 0, pivot, ['db'])
                    : comp.points;
                pts = applyCompensation(pts, compPts, keys);
            }
        }

        if (chkTilt.chk.checked && state.settings.globalTilt) {
            pts = applyTilt(pts, state.settings.globalTilt, pivot, keys);
        }

        const oct = parseFloat(smoothSelect.value) || 0;
        if (oct > 0) {
            pts = applySmoothing(pts, oct, keys);
        }

        if (chkNorm.chk.checked) {
            const normOff = computeNormalizationOffset(pts, state.settings.normMode, {
                freq: state.settings.normFreq,
                useRange: Boolean(state.settings.normFreqRange),
                rangeOctaves: state.settings.normFreqOctaves,
                avgMinFreq: state.settings.normAvgMin,
                avgMaxFreq: state.settings.normAvgMax,
                refDb: state.settings.normRefDb
            });
            pts = applyOffset(pts, normOff + (Number(currentItem.offsetDb) || 0), keys);
        }

        const ppo = Number(ppoSelect.value) || 0;
        const minF = parseFloat(minFreqInput.value) || 20;
        const maxF = parseFloat(maxFreqInput.value) || 20000;
        pts = resampleCurve(pts, ppo, minF, maxF, keys);
        return pts;
    }

    function updatePreview() {
        exportedPoints = computeExportPoints();
        if (currentItem && !nameTouched) {
            const ext = formatSelect.value === 'csv' ? 'csv' : 'txt';
            const safeName = currentItem.name.replace(/[\\/:*?"<>|]+/g, '_');
            filenameInput.value = `${safeName}.${ext}`;
        }

        const curves = [];
        if (currentItem?.points?.length) {
            curves.push({ points: currentItem.points, color: currentItem.color, width: 1.1, opacity: 0.35, dashed: true });
        }
        if (exportedPoints.length >= 2) {
            curves.push({ points: exportedPoints, color: 'var(--highlight, #b396e4)', width: 2.3 });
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
        downloadBtn.disabled = exportedPoints.length < 2;
        copyBtn.disabled = exportedPoints.length < 2;
    }

    for (const el of [curveSelect, smoothSelect, ppoSelect, formatSelect, decSelect, minFreqInput, maxFreqInput, chkTilt.chk, chkComp.chk, chkNorm.chk]) {
        el.addEventListener('change', updatePreview);
        el.addEventListener('input', updatePreview);
    }

    function buildExportText() {
        return formatCurveExport(exportedPoints, {
            format: formatSelect.value,
            decimals: Number(decSelect.value) || 2,
            isPreference: currentItem?.kind === 'preference',
            name: currentItem?.name || '',
            appName: 'UsyGraph',
            appUrl: 'https://usyless.uk/graph'
        });
    }

    downloadBtn.addEventListener('click', () => {
        if (exportedPoints.length < 2) return;
        const text = buildExportText();
        const mime = formatSelect.value === 'csv' ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8';
        const blob = new Blob([text], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filenameInput.value.trim() || 'curve.csv';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    copyBtn.addEventListener('click', async () => {
        if (exportedPoints.length < 2) return;
        try {
            await navigator.clipboard.writeText(buildExportText());
            const prev = copyBtn.textContent;
            copyBtn.textContent = 'Copied!';
            setTimeout(() => { copyBtn.textContent = prev; }, 1400);
        } catch {
            createPopup('Could not copy to clipboard.', { buttons: 'Ok', overlay: true });
        }
    });

    const emptyButtons = document.createElement('div');
    emptyButtons.className = 'hidden';

    createPopup(root, {
        buttons: emptyButtons,
        classes: ['toolPopup']
    });

    updatePreview();
}
