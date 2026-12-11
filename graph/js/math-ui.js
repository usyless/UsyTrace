'use strict';

import {
    combineCurvesMath,
    generateTiltCurve,
    averageCurves,
    evaluateCurve,
    applyTilt,
    applyCompensation,
    applyOffset
} from './dsp.js';
import { createPopup, clearPopups } from './popups.js';
import { renderFRPreviewSVG } from './svg-preview.js';

const MATH_OPS = [
    {
        id: 'multiply_tf',
        label: 'A × B (Transfer Function Multiply / dB Sum)',
        hint: 'Multiplies two transfer functions in linear space: dB(A) + dB(B). Ideal for applying a tilt or filter curve.',
        needsB: true
    },
    {
        id: 'divide_tf',
        label: 'A ÷ B (Transfer Function Divide / dB Diff)',
        hint: 'Divides transfer function A by B in linear space: dB(A) − dB(B). Equivalent to compensation / ratio.',
        needsB: true
    },
    {
        id: 'power_sum',
        label: 'A + B (Acoustic Power Sum)',
        hint: 'Incoherent energetic sum in SPL space: 10·log₁₀(10^(A/10) + 10^(B/10)). Equal curves add +3.01 dB.',
        needsB: true
    },
    {
        id: 'power_sub',
        label: 'A − B (Acoustic Power Subtraction)',
        hint: 'Energetic subtraction in SPL space: 10·log₁₀(10^(A/10) − 10^(B/10)). Useful for subtracting noise floors.',
        needsB: true
    },
    {
        id: 'coherent_sum',
        label: 'A + B (Coherent Amplitude Sum)',
        hint: 'In-phase pressure sum: 20·log₁₀(10^(A/20) + 10^(B/20)). Equal curves add +6.02 dB.',
        needsB: true
    },
    {
        id: 'coherent_sub',
        label: 'A − B (Coherent Amplitude Difference)',
        hint: 'In-phase pressure difference: 20·log₁₀(|10^(A/20) − 10^(B/20)|).',
        needsB: true
    },
    {
        id: 'scale_db',
        label: 'A × k (Scale dB by Constant)',
        hint: 'Multiplies dB values by k (linear amplitude raised to power k). Use −1 to invert a curve.',
        needsB: false,
        scalarLabel: 'Factor (k)',
        scalarDefault: -1
    },
    {
        id: 'divide_db',
        label: 'A ÷ k (Divide dB by Constant)',
        hint: 'Divides dB values by constant k.',
        needsB: false,
        scalarLabel: 'Divisor (k)',
        scalarDefault: 2
    },
    {
        id: 'offset_db',
        label: 'A + c (Constant dB Offset)',
        hint: 'Adds a constant dB gain offset across all frequencies.',
        needsB: false,
        scalarLabel: 'Offset (dB)',
        scalarDefault: 3
    }
];

function getItemPoints(item, state, useProcessed) {
    if (!item) return [];
    if (!useProcessed) return item.points.map(p => ({ ...p }));
    const itemsMap = state.getItemsMap();
    // Apply tilt, compensation, offset (without global smoothing)
    let pts = applyTilt(item.points, item.tilt || 0, state.settings.tiltPivotFreq || 1000, ['db']);
    if (item.compensationId && item.compensationId !== item.id) {
        const comp = itemsMap.get(item.compensationId);
        if (comp?.points?.length) {
            const compPts = applyTilt(comp.points, comp.tilt || 0, state.settings.tiltPivotFreq || 1000, ['db']);
            pts = applyCompensation(pts, compPts, ['db']);
        }
    }
    if (state.settings.globalTilt) {
        pts = applyTilt(pts, state.settings.globalTilt, state.settings.tiltPivotFreq || 1000, ['db']);
    }
    if (item.offsetDb) {
        pts = applyOffset(pts, item.offsetDb, ['db']);
    }
    return pts;
}

function populateCurveSelect(sel, state, selectedId = '') {
    sel.innerHTML = '';
    if (state.items.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'No curves loaded';
        sel.appendChild(opt);
        return;
    }
    for (const item of state.items) {
        const opt = document.createElement('option');
        opt.value = item.id;
        const tag = item.kind === 'target' ? '[Target]' : item.kind === 'preference' ? '[Bounds]' : '[FR]';
        opt.textContent = `${tag} ${item.name}`;
        sel.appendChild(opt);
    }
    if (selectedId && state.getItem(selectedId)) {
        sel.value = selectedId;
    }
}

/**
 * Opens the combined Math / Tilt & Curve Generator / Multi-Curve Average modal.
 * @param {!Object} state
 * @param {string=} initialTab
 */
export function openMathToolsModal(state, initialTab = 'math') {
    const root = document.createElement('div');
    root.className = 'toolModal';

    // Header + tabs
    const header = document.createElement('div');
    header.className = 'toolModalHeader';
    const title = document.createElement('h3');
    title.textContent = 'Curve Math, Tilt Generator & Averaging';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'standardButton iconBtn';
    closeBtn.textContent = '✕';
    closeBtn.title = 'Close';
    closeBtn.addEventListener('click', () => clearPopups());
    header.append(title, closeBtn);

    const tabBar = document.createElement('div');
    tabBar.className = 'formatToggle toolTabs';
    const tabs = [
        { id: 'math', label: 'Math Operations' },
        { id: 'tilt', label: 'Tilt & Curve Generator' },
        { id: 'average', label: 'Average Curves' }
    ];
    const tabButtons = {};
    const tabPanels = {};

    const body = document.createElement('div');
    body.className = 'toolModalBody';

    function switchTab(id) {
        for (const t of tabs) {
            if (t.id === id) {
                tabButtons[t.id].setAttribute('active', '');
                tabPanels[t.id].classList.remove('hidden');
            } else {
                tabButtons[t.id].removeAttribute('active');
                tabPanels[t.id].classList.add('hidden');
            }
        }
        if (id === 'math') updateMathPreview();
        else if (id === 'tilt') updateTiltPreview();
        else if (id === 'average') updateAveragePreview();
    }

    for (const t of tabs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'standardButton';
        btn.textContent = t.label;
        btn.addEventListener('click', () => switchTab(t.id));
        tabButtons[t.id] = btn;
        tabBar.appendChild(btn);

        const panel = document.createElement('div');
        panel.className = 'toolTabPanel hidden';
        tabPanels[t.id] = panel;
        body.appendChild(panel);
    }

    // =========================================================================
    // TAB 1: MATH OPERATIONS
    // =========================================================================
    const mathPanel = tabPanels['math'];
    const mathGrid = document.createElement('div');
    mathGrid.className = 'toolFormGrid';

    const selA = document.createElement('select');
    populateCurveSelect(selA, state);

    const selOp = document.createElement('select');
    for (const op of MATH_OPS) {
        const o = document.createElement('option');
        o.value = op.id;
        o.textContent = op.label;
        selOp.appendChild(o);
    }

    const selB = document.createElement('select');
    populateCurveSelect(selB, state, state.items[1]?.id || state.items[0]?.id || '');

    const scalarInput = document.createElement('input');
    scalarInput.type = 'number';
    scalarInput.step = '0.1';
    scalarInput.value = '-1';

    const bWrap = document.createElement('div');
    bWrap.className = 'fieldGroup';
    const bLabel = document.createElement('label');
    bLabel.textContent = 'Curve B';
    bWrap.append(bLabel, selB);

    const scalarWrap = document.createElement('div');
    scalarWrap.className = 'fieldGroup hidden';
    const scalarLabel = document.createElement('label');
    scalarLabel.textContent = 'Factor (k)';
    scalarWrap.append(scalarLabel, scalarInput);

    const aWrap = document.createElement('div');
    aWrap.className = 'fieldGroup';
    const aLabel = document.createElement('label');
    aLabel.textContent = 'Curve A';
    aWrap.append(aLabel, selA);

    const opWrap = document.createElement('div');
    opWrap.className = 'fieldGroup';
    const opLabel = document.createElement('label');
    opLabel.textContent = 'Operation';
    opWrap.append(opLabel, selOp);

    mathGrid.append(aWrap, opWrap, bWrap, scalarWrap);

    const mathHint = document.createElement('div');
    mathHint.className = 'toolHint';

    const mathOptsRow = document.createElement('div');
    mathOptsRow.className = 'toolInlineRow';
    const useProcCheck = document.createElement('input');
    useProcCheck.type = 'checkbox';
    useProcCheck.id = 'mathUseProcessed';
    const useProcLbl = document.createElement('label');
    useProcLbl.htmlFor = 'mathUseProcessed';
    useProcLbl.textContent = 'Include current tilt / compensation / dB offset of operands';
    const procWrap = document.createElement('div');
    procWrap.className = 'fieldRow';
    procWrap.append(useProcLbl, useProcCheck);
    mathOptsRow.appendChild(procWrap);

    const mathPreviewSvg = /** @type {!SVGSVGElement} */ (document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    mathPreviewSvg.classList.add('toolPreviewSvg');

    const mathOutRow = document.createElement('div');
    mathOutRow.className = 'toolOutRow';
    const mathNameInput = document.createElement('input');
    mathNameInput.type = 'text';
    mathNameInput.placeholder = 'Result curve name';
    const mathKindSelect = document.createElement('select');
    mathKindSelect.innerHTML = '<option value="fr">Add as FR</option><option value="target">Add as Target</option>';
    const mathAddBtn = document.createElement('button');
    mathAddBtn.type = 'button';
    mathAddBtn.className = 'standardButton primaryActionBtn';
    mathAddBtn.textContent = 'Add Result to Graph';
    mathOutRow.append(mathNameInput, mathKindSelect, mathAddBtn);

    mathPanel.append(mathGrid, mathHint, mathOptsRow, mathPreviewSvg, mathOutRow);

    let lastMathResult = [];
    let mathNameTouched = false;
    mathNameInput.addEventListener('input', () => { mathNameTouched = true; });

    function updateMathPreview() {
        const opDef = MATH_OPS.find(o => o.id === selOp.value) || MATH_OPS[0];
        mathHint.textContent = opDef.hint;
        bWrap.classList.toggle('hidden', !opDef.needsB);
        scalarWrap.classList.toggle('hidden', opDef.needsB);
        if (!opDef.needsB) {
            scalarLabel.textContent = opDef.scalarLabel || 'Value';
        }

        const itemA = state.getItem(selA.value);
        const itemB = opDef.needsB ? state.getItem(selB.value) : null;
        const ptsA = getItemPoints(itemA, state, useProcCheck.checked);
        const ptsB = itemB ? getItemPoints(itemB, state, useProcCheck.checked) : null;

        lastMathResult = combineCurvesMath(ptsA, ptsB, opDef.id, {
            scalar: parseFloat(scalarInput.value)
        });

        if (!mathNameTouched && itemA) {
            const sym = {
                multiply_tf: '×',
                divide_tf: '÷',
                power_sum: '+pwr',
                power_sub: '−pwr',
                coherent_sum: '+coh',
                coherent_sub: '−coh',
                scale_db: `×${scalarInput.value}`,
                divide_db: `÷${scalarInput.value}`,
                offset_db: `${Number(scalarInput.value) >= 0 ? '+' : ''}${scalarInput.value}dB`
            }[opDef.id] || 'math';
            mathNameInput.value = opDef.needsB && itemB
                ? `${itemA.name} ${sym} ${itemB.name}`
                : `${itemA.name} (${sym})`;
        }

        const previewCurves = [];
        if (ptsA.length) previewCurves.push({ points: ptsA, color: itemA?.color || '#888', width: 1.2, opacity: 0.4, dashed: true });
        if (ptsB?.length) previewCurves.push({ points: ptsB, color: itemB?.color || '#aaa', width: 1.2, opacity: 0.4, dashed: true });
        if (lastMathResult.length) previewCurves.push({ points: lastMathResult, color: 'var(--highlight, #b396e4)', width: 2.3 });

        renderFRPreviewSVG(mathPreviewSvg, previewCurves, {
            minFreq: state.settings.xMinFreq,
            maxFreq: state.settings.xMaxFreq,
            emptyText: state.items.length === 0 ? 'Load curves or generate a tilt first' : 'No overlapping frequency range'
        });
        mathAddBtn.disabled = lastMathResult.length < 2;
    }

    selOp.addEventListener('change', () => {
        const opDef = MATH_OPS.find(o => o.id === selOp.value);
        if (opDef && !opDef.needsB && opDef.scalarDefault !== undefined) {
            scalarInput.value = String(opDef.scalarDefault);
        }
        updateMathPreview();
    });
    selA.addEventListener('change', updateMathPreview);
    selB.addEventListener('change', updateMathPreview);
    scalarInput.addEventListener('input', updateMathPreview);
    useProcCheck.addEventListener('change', updateMathPreview);

    mathAddBtn.addEventListener('click', () => {
        if (lastMathResult.length < 2) return;
        const name = mathNameInput.value.trim() || 'Math Result';
        state.addComputedCurve(name, lastMathResult, mathKindSelect.value);
        clearPopups();
    });

    // =========================================================================
    // TAB 2: TILT & CURVE GENERATOR (Stackable Multi-Segment)
    // =========================================================================
    const tiltPanel = tabPanels['tilt'];
    const tiltSegments = [
        { enabled: true, type: 'full', slope: -1, pivotFreq: 1000, cornerFreq: 200, startFreq: 100, endFreq: 4000, gain: 4, freq: 105, q: 0.71, db: 0 }
    ];

    const segListEl = document.createElement('div');
    segListEl.className = 'tiltSegmentList';

    const segAddBar = document.createElement('div');
    segAddBar.className = 'presetButtons';
    const addBtns = [
        { label: '+ Full Tilt', seg: { enabled: true, type: 'full', slope: -1, pivotFreq: 1000 } },
        { label: '+ Low Tilt (< Hz)', seg: { enabled: true, type: 'low', slope: -2, cornerFreq: 250 } },
        { label: '+ High Tilt (> Hz)', seg: { enabled: true, type: 'high', slope: -1.5, cornerFreq: 4000 } },
        { label: '+ Band Tilt', seg: { enabled: true, type: 'band', slope: -1, startFreq: 200, endFreq: 3000, pivotFreq: 200 } },
        { label: '+ Low Shelf', seg: { enabled: true, type: 'low_shelf', gain: 4, freq: 105, q: 0.71 } },
        { label: '+ High Shelf', seg: { enabled: true, type: 'high_shelf', gain: -2, freq: 8000, q: 0.71 } }
    ];
    for (const b of addBtns) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'standardButton';
        btn.textContent = b.label;
        btn.addEventListener('click', () => {
            tiltSegments.push({ ...b.seg });
            renderTiltSegments();
            updateTiltPreview();
        });
        segAddBar.appendChild(btn);
    }

    const tiltPreviewSvg = /** @type {!SVGSVGElement} */ (document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    tiltPreviewSvg.classList.add('toolPreviewSvg');

    const tiltApplyRow = document.createElement('div');
    tiltApplyRow.className = 'toolInlineRow';
    const tiltApplySelect = document.createElement('select');
    const populateApplySelect = () => {
        tiltApplySelect.innerHTML = '<option value="">Standalone generated curve (no base curve)</option>';
        for (const item of state.items) {
            const o = document.createElement('option');
            o.value = item.id;
            o.textContent = `Combine with: ${item.name}`;
            tiltApplySelect.appendChild(o);
        }
    };
    populateApplySelect();
    tiltApplySelect.addEventListener('change', () => updateTiltPreview());

    const tiltPpoSelect = document.createElement('select');
    tiltPpoSelect.style.maxWidth = '130px';
    tiltPpoSelect.innerHTML = '<option value="24">24 PPO</option><option value="48" selected>48 PPO</option><option value="96">96 PPO</option>';
    tiltPpoSelect.addEventListener('change', () => updateTiltPreview());
    tiltApplyRow.append(tiltApplySelect, tiltPpoSelect);

    const tiltOutRow = document.createElement('div');
    tiltOutRow.className = 'toolOutRow';
    const tiltNameInput = document.createElement('input');
    tiltNameInput.type = 'text';
    tiltNameInput.value = 'Custom Tilt';
    const tiltKindSelect = document.createElement('select');
    tiltKindSelect.innerHTML = '<option value="target">Add as Target</option><option value="fr">Add as FR</option>';
    const tiltAddBtn = document.createElement('button');
    tiltAddBtn.type = 'button';
    tiltAddBtn.className = 'standardButton primaryActionBtn';
    tiltAddBtn.textContent = 'Add to Graph';
    tiltOutRow.append(tiltNameInput, tiltKindSelect, tiltAddBtn);

    tiltPanel.append(segListEl, segAddBar, tiltApplyRow, tiltPreviewSvg, tiltOutRow);

    function renderTiltSegments() {
        segListEl.innerHTML = '';
        tiltSegments.forEach((seg, idx) => {
            const row = document.createElement('div');
            row.className = 'tiltSegmentRow';

            const chk = document.createElement('input');
            chk.type = 'checkbox';
            chk.checked = seg.enabled !== false;
            chk.title = 'Enable segment';
            chk.addEventListener('change', () => {
                seg.enabled = chk.checked;
                updateTiltPreview();
            });

            const typeSel = document.createElement('select');
            typeSel.innerHTML = `
                <option value="full">Full Tilt</option>
                <option value="low">Low Tilt (&lt; Hz)</option>
                <option value="high">High Tilt (&gt; Hz)</option>
                <option value="band">Band Tilt</option>
                <option value="low_shelf">Low Shelf</option>
                <option value="high_shelf">High Shelf</option>
                <option value="flat">Flat Offset</option>
            `;
            typeSel.value = seg.type;
            typeSel.addEventListener('change', () => {
                seg.type = typeSel.value;
                if (seg.type === 'low' && !seg.cornerFreq) seg.cornerFreq = 250;
                if (seg.type === 'high' && !seg.cornerFreq) seg.cornerFreq = 4000;
                if (seg.type === 'band') {
                    seg.startFreq = seg.startFreq || 200;
                    seg.endFreq = seg.endFreq || 3000;
                }
                if (seg.type === 'low_shelf') { seg.freq = seg.freq || 105; seg.gain = seg.gain ?? 4; seg.q = seg.q || 0.71; }
                if (seg.type === 'high_shelf') { seg.freq = seg.freq || 8000; seg.gain = seg.gain ?? -2; seg.q = seg.q || 0.71; }
                renderTiltSegments();
                updateTiltPreview();
            });

            const params = document.createElement('div');
            params.className = 'tiltSegParams';

            const addNum = (label, key, val, step = '0.1', min = null, max = null) => {
                const wrap = document.createElement('label');
                wrap.className = 'tiltParamField';
                const sp = document.createElement('span');
                sp.textContent = label;
                const inp = document.createElement('input');
                inp.type = 'number';
                inp.step = step;
                if (min !== null) inp.min = String(min);
                if (max !== null) inp.max = String(max);
                inp.value = String(val ?? 0);
                inp.addEventListener('input', () => {
                    const v = parseFloat(inp.value);
                    if (Number.isFinite(v)) {
                        seg[key] = v;
                        updateTiltPreview();
                    }
                });
                wrap.append(sp, inp);
                params.appendChild(wrap);
            };

            if (seg.type === 'full') {
                addNum('dB/oct', 'slope', seg.slope ?? -1, '0.1');
                addNum('Pivot Hz', 'pivotFreq', seg.pivotFreq ?? 1000, '10', 1, 200000);
            } else if (seg.type === 'low' || seg.type === 'high') {
                addNum('dB/oct', 'slope', seg.slope ?? -1.5, '0.1');
                addNum('Corner Hz', 'cornerFreq', seg.cornerFreq ?? (seg.type === 'low' ? 250 : 4000), '10', 1, 200000);
            } else if (seg.type === 'band') {
                addNum('dB/oct', 'slope', seg.slope ?? -1, '0.1');
                addNum('From Hz', 'startFreq', seg.startFreq ?? 200, '10', 1, 200000);
                addNum('To Hz', 'endFreq', seg.endFreq ?? 3000, '10', 1, 200000);
            } else if (seg.type === 'low_shelf' || seg.type === 'high_shelf') {
                addNum('Gain dB', 'gain', seg.gain ?? 3, '0.5');
                addNum('Freq Hz', 'freq', seg.freq ?? (seg.type === 'low_shelf' ? 105 : 8000), '10', 1, 200000);
                addNum('Q', 'q', seg.q ?? 0.71, '0.05', 0.1, 10);
            } else if (seg.type === 'flat') {
                addNum('Level dB', 'db', seg.db ?? 0, '0.5');
            }

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'standardButton iconBtn removeBtn';
            delBtn.textContent = '✕';
            delBtn.title = 'Remove segment';
            delBtn.addEventListener('click', () => {
                tiltSegments.splice(idx, 1);
                renderTiltSegments();
                updateTiltPreview();
            });

            row.append(chk, typeSel, params, delBtn);
            segListEl.appendChild(row);
        });
    }

    let lastTiltPoints = [];
    function updateTiltPreview() {
        const ppo = Number(tiltPpoSelect.value) || 48;
        const minFreq = state.settings.xMinFreq;
        const maxFreq = state.settings.xMaxFreq;
        const tiltPts = generateTiltCurve(tiltSegments, { ppo, minFreq, maxFreq });
        const baseItem = tiltApplySelect.value ? state.getItem(tiltApplySelect.value) : null;

        if (baseItem) {
            lastTiltPoints = combineCurvesMath(baseItem.points, tiltPts, 'multiply_tf');
            renderFRPreviewSVG(tiltPreviewSvg, [
                { points: baseItem.points, color: baseItem.color, width: 1.2, opacity: 0.45, dashed: true },
                { points: lastTiltPoints, color: 'var(--highlight, #b396e4)', width: 2.3 }
            ], { minFreq, maxFreq });
        } else {
            lastTiltPoints = tiltPts;
            renderFRPreviewSVG(tiltPreviewSvg, [
                { points: tiltPts, color: 'var(--highlight, #b396e4)', width: 2.3 }
            ], { minFreq, maxFreq });
        }
        tiltAddBtn.disabled = lastTiltPoints.length < 2;
    }

    tiltAddBtn.addEventListener('click', () => {
        if (lastTiltPoints.length < 2) return;
        const name = tiltNameInput.value.trim() || 'Custom Tilt';
        const kind = tiltKindSelect.value;
        state.addComputedCurve(name, lastTiltPoints, kind);
        // Refresh math & average selects in case user wants to keep working, or close
        clearPopups();
    });

    renderTiltSegments();

    // =========================================================================
    // TAB 3: AVERAGE MULTIPLE CURVES (RMS / dB / Vector)
    // =========================================================================
    const avgPanel = tabPanels['average'];

    const avgModeRow = document.createElement('div');
    avgModeRow.className = 'toolInlineRow';
    const avgModeToggle = document.createElement('div');
    avgModeToggle.className = 'formatToggle';
    let avgMode = 'rms';
    const avgModes = [
        { id: 'rms', label: 'RMS (Power)' },
        { id: 'db', label: 'dB (Log Mean)' },
        { id: 'vector', label: 'Vector (Complex)' }
    ];
    const avgModeBtns = {};
    for (const m of avgModes) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'standardButton';
        btn.textContent = m.label;
        if (m.id === avgMode) btn.setAttribute('active', '');
        btn.addEventListener('click', () => {
            avgMode = m.id;
            for (const k of Object.keys(avgModeBtns)) {
                if (k === avgMode) avgModeBtns[k].setAttribute('active', '');
                else avgModeBtns[k].removeAttribute('active');
            }
            updateAveragePreview();
        });
        avgModeBtns[m.id] = btn;
        avgModeToggle.appendChild(btn);
    }
    avgModeRow.appendChild(avgModeToggle);

    const avgHint = document.createElement('div');
    avgHint.className = 'toolHint';

    const avgSelectActions = document.createElement('div');
    avgSelectActions.className = 'presetButtons';
    const selAllBtn = document.createElement('button');
    selAllBtn.type = 'button';
    selAllBtn.className = 'standardButton';
    selAllBtn.textContent = 'Select All';
    const selVisBtn = document.createElement('button');
    selVisBtn.type = 'button';
    selVisBtn.className = 'standardButton';
    selVisBtn.textContent = 'Select Visible FRs';
    const selNoneBtn = document.createElement('button');
    selNoneBtn.type = 'button';
    selNoneBtn.className = 'standardButton';
    selNoneBtn.textContent = 'Clear Selection';
    avgSelectActions.append(selAllBtn, selVisBtn, selNoneBtn);

    const avgListEl = document.createElement('div');
    avgListEl.className = 'avgCurveChecklist';

    const selectedAvgIds = new Set(
        state.items.filter(i => i.kind === 'fr' && i.visible).map(i => i.id)
    );
    if (selectedAvgIds.size < 2 && state.items.length >= 2) {
        state.items.slice(0, 2).forEach(i => selectedAvgIds.add(i.id));
    }

    function renderAvgChecklist() {
        avgListEl.innerHTML = '';
        if (state.items.length === 0) {
            const msg = document.createElement('div');
            msg.className = 'toolHint';
            msg.textContent = 'Load at least two curves to average.';
            avgListEl.appendChild(msg);
            return;
        }
        for (const item of state.items) {
            const row = document.createElement('label');
            row.className = 'avgCheckRow';
            const chk = document.createElement('input');
            chk.type = 'checkbox';
            chk.checked = selectedAvgIds.has(item.id);
            chk.addEventListener('change', () => {
                if (chk.checked) selectedAvgIds.add(item.id);
                else selectedAvgIds.delete(item.id);
                updateAveragePreview();
            });
            const dot = document.createElement('span');
            dot.className = 'avgColorDot';
            dot.style.backgroundColor = item.color;
            const txt = document.createElement('span');
            txt.textContent = item.name;
            const badge = document.createElement('span');
            badge.className = `kindBadge badge-${item.kind}`;
            badge.textContent = item.kind === 'fr' ? (typeof item.points[0]?.phase === 'number' ? 'FR+Φ' : 'FR') : item.kind;
            row.append(chk, dot, txt, badge);
            avgListEl.appendChild(row);
        }
    }

    selAllBtn.addEventListener('click', () => {
        state.items.forEach(i => selectedAvgIds.add(i.id));
        renderAvgChecklist();
        updateAveragePreview();
    });
    selVisBtn.addEventListener('click', () => {
        selectedAvgIds.clear();
        state.items.filter(i => i.kind === 'fr' && i.visible).forEach(i => selectedAvgIds.add(i.id));
        renderAvgChecklist();
        updateAveragePreview();
    });
    selNoneBtn.addEventListener('click', () => {
        selectedAvgIds.clear();
        renderAvgChecklist();
        updateAveragePreview();
    });

    const avgAlignRow = document.createElement('div');
    avgAlignRow.className = 'toolInlineRow';
    const alignChk = document.createElement('input');
    alignChk.type = 'checkbox';
    alignChk.id = 'avgAlignCheck';
    const alignLbl = document.createElement('label');
    alignLbl.htmlFor = 'avgAlignCheck';
    alignLbl.textContent = 'Align levels before averaging at (Hz):';
    const alignFreqInput = document.createElement('input');
    alignFreqInput.type = 'number';
    alignFreqInput.value = '1000';
    alignFreqInput.min = '1';
    alignFreqInput.max = '200000';
    alignFreqInput.style.maxWidth = '90px';
    alignChk.addEventListener('change', () => updateAveragePreview());
    alignFreqInput.addEventListener('input', () => updateAveragePreview());
    avgAlignRow.append(alignChk, alignLbl, alignFreqInput);

    const avgPreviewSvg = /** @type {!SVGSVGElement} */ (document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    avgPreviewSvg.classList.add('toolPreviewSvg');

    const avgOutRow = document.createElement('div');
    avgOutRow.className = 'toolOutRow';
    const avgNameInput = document.createElement('input');
    avgNameInput.type = 'text';
    avgNameInput.value = 'Average (RMS)';
    const avgKindSelect = document.createElement('select');
    avgKindSelect.innerHTML = '<option value="fr">Add as FR</option><option value="target">Add as Target</option>';
    const avgAddBtn = document.createElement('button');
    avgAddBtn.type = 'button';
    avgAddBtn.className = 'standardButton primaryActionBtn';
    avgAddBtn.textContent = 'Add Average to Graph';
    avgOutRow.append(avgNameInput, avgKindSelect, avgAddBtn);

    avgPanel.append(avgModeRow, avgHint, avgSelectActions, avgListEl, avgAlignRow, avgPreviewSvg, avgOutRow);

    let lastAvgPoints = [];
    let avgNameTouched = false;
    avgNameInput.addEventListener('input', () => { avgNameTouched = true; });

    function updateAveragePreview() {
        const chosen = state.items.filter(i => selectedAvgIds.has(i.id));
        const hasPhase = chosen.some(i => typeof i.points?.[0]?.phase === 'number');
        if (avgMode === 'rms') {
            avgHint.textContent = 'RMS (Power) Average: 10·log₁₀(mean(10^(dB/10))). Standard acoustic energy average.';
        } else if (avgMode === 'db') {
            avgHint.textContent = 'dB Average: arithmetic mean of SPL values in dB. Treats peaks and dips symmetrically.';
        } else {
            avgHint.textContent = hasPhase
                ? 'Vector Average: complex phasor mean using magnitude & phase data from measurements/IRs.'
                : 'Vector Average: complex amplitude mean (20·log₁₀(mean(10^(dB/20)))). Curves without phase default to 0°.';
        }

        if (!avgNameTouched) {
            const label = avgMode === 'rms' ? 'RMS' : avgMode === 'db' ? 'dB' : 'Vector';
            avgNameInput.value = `Average (${label}, ${chosen.length})`;
        }

        if (chosen.length < 2) {
            lastAvgPoints = [];
            renderFRPreviewSVG(avgPreviewSvg, [], {
                minFreq: state.settings.xMinFreq,
                maxFreq: state.settings.xMaxFreq,
                emptyText: 'Select at least 2 curves to average'
            });
            avgAddBtn.disabled = true;
            return;
        }

        const alignFreq = alignChk.checked ? parseFloat(alignFreqInput.value) : null;
        lastAvgPoints = averageCurves(chosen.map(i => i.points), avgMode, { alignFreq });

        const curves = chosen.map(i => ({ points: i.points, color: i.color, width: 1.1, opacity: 0.35 }));
        if (lastAvgPoints.length) {
            curves.push({ points: lastAvgPoints, color: 'var(--highlight, #b396e4)', width: 2.4 });
        }
        renderFRPreviewSVG(avgPreviewSvg, curves, {
            minFreq: state.settings.xMinFreq,
            maxFreq: state.settings.xMaxFreq,
            emptyText: 'No overlapping frequency range'
        });
        avgAddBtn.disabled = lastAvgPoints.length < 2;
    }

    avgAddBtn.addEventListener('click', () => {
        if (lastAvgPoints.length < 2) return;
        const name = avgNameInput.value.trim() || `Average (${avgMode.toUpperCase()})`;
        state.addComputedCurve(name, lastAvgPoints, avgKindSelect.value);
        clearPopups();
    });

    renderAvgChecklist();

    root.append(header, tabBar, body);

    const emptyButtons = document.createElement('div');
    emptyButtons.className = 'hidden';

    createPopup(root, {
        buttons: emptyButtons,
        classes: ['toolPopup']
    });

    switchTab(initialTab);
}
