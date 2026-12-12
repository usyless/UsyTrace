'use strict';

import { parseFRData, parsePreferenceBounds } from './dsp.js';
import { state } from './state.js';
import { FrequencyGraph } from './graph.js';
import { initThemes } from './themes.js';
import { initAbout } from './about.js';
import { initUpdater } from './updater.js';
import { initPEQPanel } from './peq-ui.js';
import { openMathToolsModal } from './math-ui.js';
import { openExportCurveModal } from './export-ui.js';
import { openMeasureModal, importImpulseResponseFile, openIRGatingModalForItem } from './measure-ui.js';
import { createPopup } from './popups.js';
import {
    loadSavedLibrary,
    saveCurveToLibrary,
    removeCurveFromLibrary,
    isCurveSaved,
    makeLibraryId
} from './storage.js';

const graphSvg = /** @type {!SVGSVGElement} */ (document.getElementById('graphSvg'));
const graph = new FrequencyGraph(graphSvg, state);

// Mobile drawers & backdrop
const sidebarEl = document.getElementById('sidebar');
const mobileMenuBtn = document.getElementById('mobileMenuBtn');
const mobilePeqBtn = document.getElementById('mobilePeqBtn');
const closeSidebarBtn = document.getElementById('closeSidebarBtn');
const drawerBackdrop = document.getElementById('drawerBackdrop');

const mobileMq = window.matchMedia('(max-width: 820px)');
const isMobileViewport = () => mobileMq.matches;

let resizeTransitionTimer = null;
function suppressTransitionsBriefly() {
    document.documentElement.classList.add('no-transitions');
    clearTimeout(resizeTransitionTimer);
    resizeTransitionTimer = setTimeout(() => {
        document.documentElement.classList.remove('no-transitions');
    }, 150);
}

mobileMq.addEventListener('change', () => {
    suppressTransitionsBriefly();
    if (!mobileMq.matches) {
        sidebarEl.classList.remove('mobile-open');
    }
    syncBackdrop();
});

function syncBackdrop() {
    if (!drawerBackdrop) return;
    const anyOpen = isMobileViewport() && (
        sidebarEl.classList.contains('mobile-open') || peqPanel.isOpen()
    );
    drawerBackdrop.classList.toggle('visible', anyOpen);
}

function setMobileSidebarOpen(open) {
    sidebarEl.classList.toggle('mobile-open', open);
    if (open && isMobileViewport()) {
        peqPanel.close();
    }
    syncBackdrop();
}

const peqPanel = initPEQPanel(state, {
    onVisibilityChange: (open) => {
        if (open && isMobileViewport()) {
            sidebarEl.classList.remove('mobile-open');
        }
        syncBackdrop();
    }
});

mobileMenuBtn?.addEventListener('click', () => {
    setMobileSidebarOpen(!sidebarEl.classList.contains('mobile-open'));
});

closeSidebarBtn?.addEventListener('click', () => {
    setMobileSidebarOpen(false);
});

mobilePeqBtn?.addEventListener('click', () => {
    peqPanel.toggle();
});

drawerBackdrop?.addEventListener('click', () => {
    sidebarEl.classList.remove('mobile-open');
    peqPanel.close();
    syncBackdrop();
});

window.addEventListener('resize', () => {
    suppressTransitionsBriefly();
    if (!isMobileViewport()) {
        sidebarEl.classList.remove('mobile-open');
    }
    syncBackdrop();
});

// DOM elements — uploads
const frFileInput = document.getElementById('frFileInput');
const targetFileInput = document.getElementById('targetFileInput');
const prefFileInput = document.getElementById('prefFileInput');
const irFileInput = document.getElementById('irFileInput');
const frUploadBtn = document.getElementById('frUploadBtn');
const targetUploadBtn = document.getElementById('targetUploadBtn');
const prefUploadBtn = document.getElementById('prefUploadBtn');
const irUploadBtn = document.getElementById('irUploadBtn');
const openMathToolsBtn = document.getElementById('openMathToolsBtn');
const openMeasureBtn = document.getElementById('openMeasureBtn');
const openExportCurveBtn = document.getElementById('openExportCurveBtn');
const exportCurveBarBtn = document.getElementById('exportCurveBarBtn');
const savedLibrarySection = document.getElementById('savedLibrarySection');
const savedLibraryList = document.getElementById('savedLibraryList');

// DOM elements — sidebar settings
const yRangeInput = document.getElementById('yRangeInput');
const yRangePresets = document.getElementById('yRangePresets');
const yCenterInput = document.getElementById('yCenterInput');
const autoCenterBtn = document.getElementById('autoCenterBtn');

const xMinFreqInput = document.getElementById('xMinFreqInput');
const xMaxFreqInput = document.getElementById('xMaxFreqInput');
const xRangePresets = document.getElementById('xRangePresets');

const normModeToggle = document.getElementById('normModeToggle');
const normFreqGroup = document.getElementById('normFreqGroup');
const normFreqRangeRow = document.getElementById('normFreqRangeRow');
const normFreqRangeCheck = document.getElementById('normFreqRangeCheck');
const normFreqOctavesGroup = document.getElementById('normFreqOctavesGroup');
const normFreqOctavesInput = document.getElementById('normFreqOctavesInput');
const normAvgGroup = document.getElementById('normAvgGroup');
const normRefGroup = document.getElementById('normRefGroup');
const normFreqInput = document.getElementById('normFreqInput');
const normAvgMinInput = document.getElementById('normAvgMinInput');
const normAvgMaxInput = document.getElementById('normAvgMaxInput');
const normRefDbInput = document.getElementById('normRefDbInput');

const smoothingSelect = document.getElementById('smoothingSelect');
const smoothTargetsCheck = document.getElementById('smoothTargetsCheck');
const globalTiltInput = document.getElementById('globalTiltInput');
const tiltPivotInput = document.getElementById('tiltPivotInput');
const globalCompSelect = document.getElementById('globalCompSelect');

const fixedAspectRatioCheck = document.getElementById('fixedAspectRatioCheck');
const aspectRatioGroup = document.getElementById('aspectRatioGroup');
const aspectRatioSelect = document.getElementById('aspectRatioSelect');
const showLegendCheck = document.getElementById('showLegendCheck');
const showPrefCenterCheck = document.getElementById('showPrefCenterCheck');
const restoreDefaultBtn = document.getElementById('restoreDefault');

// DOM elements — bottom tray
const graphContainer = document.getElementById('graphContainer');
const curveTrayContainer = document.getElementById('curveTrayContainer');
const toggleTrayBtn = document.getElementById('toggleTray');
const exportSvgBtn = document.getElementById('exportSvgBtn');
const exportPngBtn = document.getElementById('exportPngBtn');
const clearAllBtn = document.getElementById('clearAllBtn');
const trayStats = document.getElementById('trayStats');
const curveList = document.getElementById('curveList');
const dropOverlay = document.getElementById('dropOverlay');

// Sync sidebar controls from state.settings
function syncSidebarFromState() {
    const s = state.settings;

    if (document.activeElement !== yRangeInput) yRangeInput.value = s.yRange;
    if (document.activeElement !== yCenterInput) yCenterInput.value = s.yCenter;

    for (const btn of yRangePresets.querySelectorAll('button[data-range]')) {
        if (Number(btn.dataset['range']) === Number(s.yRange)) btn.setAttribute('active', '');
        else btn.removeAttribute('active');
    }

    if (document.activeElement !== xMinFreqInput) xMinFreqInput.value = s.xMinFreq;
    if (document.activeElement !== xMaxFreqInput) xMaxFreqInput.value = s.xMaxFreq;
    for (const btn of xRangePresets.querySelectorAll('button[data-min][data-max]')) {
        const match = Number(btn.dataset['min']) === Number(s.xMinFreq) && Number(btn.dataset['max']) === Number(s.xMaxFreq);
        if (match) btn.setAttribute('active', '');
        else btn.removeAttribute('active');
    }

    for (const btn of normModeToggle.querySelectorAll('button[data-mode]')) {
        if (btn.dataset['mode'] === s.normMode) btn.setAttribute('active', '');
        else btn.removeAttribute('active');
    }

    const isFreqMode = s.normMode === 'freq';
    normFreqGroup.classList.toggle('hidden', !isFreqMode);
    normFreqRangeRow.classList.toggle('hidden', !isFreqMode);
    normFreqOctavesGroup.classList.toggle('hidden', !isFreqMode || !s.normFreqRange);
    normAvgGroup.classList.toggle('hidden', s.normMode !== 'average');
    normRefGroup.classList.toggle('hidden', s.normMode === 'none');

    if (document.activeElement !== normFreqInput) normFreqInput.value = s.normFreq;
    normFreqRangeCheck.checked = Boolean(s.normFreqRange);
    if (document.activeElement !== normFreqOctavesInput) normFreqOctavesInput.value = s.normFreqOctaves;
    if (document.activeElement !== normAvgMinInput) normAvgMinInput.value = s.normAvgMin;
    if (document.activeElement !== normAvgMaxInput) normAvgMaxInput.value = s.normAvgMax;
    if (document.activeElement !== normRefDbInput) normRefDbInput.value = s.normRefDb;

    // Match closest smoothing option
    let bestOpt = '0';
    let bestDiff = Infinity;
    for (const opt of smoothingSelect.options) {
        const diff = Math.abs(Number(opt.value) - Number(s.smoothing));
        if (diff < bestDiff) {
            bestDiff = diff;
            bestOpt = opt.value;
        }
    }
    smoothingSelect.value = bestOpt;

    smoothTargetsCheck.checked = Boolean(s.smoothTargets);
    if (document.activeElement !== globalTiltInput) globalTiltInput.value = s.globalTilt;
    if (document.activeElement !== tiltPivotInput) tiltPivotInput.value = s.tiltPivotFreq;

    fixedAspectRatioCheck.checked = Boolean(s.fixedAspectRatio);
    aspectRatioGroup.classList.toggle('hidden', !s.fixedAspectRatio);
    aspectRatioSelect.value = s.aspectRatio || '16:9';
    showLegendCheck.checked = Boolean(s.showLegend);
    showPrefCenterCheck.checked = Boolean(s.showPrefCenter);
}

// Build compensation <option> elements for any select
function populateCompSelect(selectEl, excludeId, currentValue) {
    selectEl.innerHTML = '';

    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = 'None (Raw)';
    selectEl.appendChild(noneOpt);

    const targets = state.items.filter(i => i.kind === 'target' && i.id !== excludeId);
    const prefs = state.items.filter(i => i.kind === 'preference' && i.id !== excludeId);
    const frs = state.items.filter(i => i.kind === 'fr' && i.id !== excludeId);

    const appendGroup = (label, list) => {
        if (list.length === 0) return;
        const group = document.createElement('optgroup');
        group.label = label;
        for (const item of list) {
            const opt = document.createElement('option');
            opt.value = item.id;
            opt.textContent = item.isGroup ? `${item.name} (L+R)` : item.name;
            group.appendChild(opt);
        }
        selectEl.appendChild(group);
    };

    appendGroup('Targets', targets);
    appendGroup('Preference Bounds', prefs);
    appendGroup('Frequency Responses', frs);

    selectEl.value = currentValue || '';
}

function updateStats() {
    const frCount = state.items.filter(i => i.kind === 'fr').length;
    const tgtCount = state.items.filter(i => i.kind === 'target').length;
    const prefCount = state.items.filter(i => i.kind === 'preference').length;
    const parts = [];
    if (frCount) parts.push(`${frCount} FR`);
    if (tgtCount) parts.push(`${tgtCount} Target${tgtCount > 1 ? 's' : ''}`);
    if (prefCount) parts.push(`${prefCount} Pref.`);
    trayStats.textContent = parts.length ? parts.join(' • ') : 'No curves loaded';
}

function renderSavedLibrary() {
    if (!savedLibrarySection || !savedLibraryList) return;
    const saved = loadSavedLibrary();
    savedLibraryList.innerHTML = '';

    if (saved.length === 0) {
        savedLibrarySection.classList.add('hidden');
        return;
    }

    savedLibrarySection.classList.remove('hidden');

    const groups = [
        { kind: 'target', label: 'Targets' },
        { kind: 'preference', label: 'Preference Bounds' },
        { kind: 'fr', label: 'Frequency Responses' }
    ];

    for (const g of groups) {
        const list = saved.filter(e => e.kind === g.kind);
        if (list.length === 0) continue;

        const header = document.createElement('div');
        header.className = 'savedGroupLabel';
        header.textContent = g.label;
        savedLibraryList.appendChild(header);

        for (const entry of list) {
            const row = document.createElement('div');
            row.className = 'savedItemRow';

            const loadBtn = document.createElement('button');
            loadBtn.type = 'button';
            loadBtn.className = 'standardButton savedItemLoadBtn';
            loadBtn.textContent = `+ ${entry.name}`;
            loadBtn.title = `Load saved ${g.label.slice(0, -1).toLowerCase()} "${entry.name}" onto the graph`;
            loadBtn.addEventListener('click', () => {
                const pts = entry.points.map(p => ({ ...p }));
                if (entry.kind === 'preference') {
                    state.addPreferenceBound(entry.filename, pts);
                } else if (entry.kind === 'target') {
                    state.addTarget(entry.filename, pts);
                } else {
                    state.addFrequencyResponse(entry.filename, pts);
                }
                if (isMobileViewport()) setMobileSidebarOpen(false);
            });

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'standardButton iconBtn removeBtn savedItemDelBtn';
            delBtn.textContent = '✕';
            delBtn.title = `Remove "${entry.name}" from saved library`;
            delBtn.addEventListener('click', () => {
                removeCurveFromLibrary(entry.id);
                renderSavedLibrary();
                renderCurveList();
            });

            row.append(loadBtn, delBtn);
            savedLibraryList.appendChild(row);
        }
    }
}

const EYE_OPEN_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a21.8 21.8 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 5c7 0 11 7 11 7a21.8 21.8 0 0 1-3.17 4.26"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

function renderCurveList() {
    updateStats();
    populateCompSelect(globalCompSelect, null, '');

    curveList.innerHTML = '';
    if (state.items.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'emptyTrayMessage';
        empty.textContent = 'No curves loaded yet. Use the sidebar buttons or drop CSV / TXT files onto the graph.';
        curveList.appendChild(empty);
        return;
    }

    for (const item of state.items) {
        const row = document.createElement('div');
        row.className = 'curveRow';
        row.dataset['id'] = item.id;
        if (!item.visible) row.classList.add('is-hidden');

        // 1. Visibility toggle
        const visBtn = document.createElement('button');
        visBtn.type = 'button';
        visBtn.className = 'standardButton iconBtn';
        visBtn.title = item.visible ? 'Hide curve' : 'Show curve';
        visBtn.innerHTML = item.visible ? EYE_OPEN_SVG : EYE_OFF_SVG;
        visBtn.addEventListener('click', () => {
            state.updateItem(item.id, { visible: !item.visible });
            visBtn.innerHTML = item.visible ? EYE_OPEN_SVG : EYE_OFF_SVG;
            visBtn.title = item.visible ? 'Hide curve' : 'Show curve';
            row.classList.toggle('is-hidden', !item.visible);
        });

        // 2. Color picker
        const colorInput = document.createElement('input');
        colorInput.type = 'color';
        colorInput.className = 'colorSwatch';
        colorInput.value = item.color;
        colorInput.title = 'Change line colour';
        colorInput.addEventListener('input', () => {
            state.updateItem(item.id, { color: colorInput.value });
        });

        // 3. Name + Kind badge
        const nameCell = document.createElement('div');
        nameCell.className = 'curveNameCell';

        const badge = document.createElement('span');
        badge.className = `kindBadge badge-${item.kind}`;
        if (item.kind === 'fr') badge.textContent = item.isGroup ? 'L+R' : 'FR';
        else if (item.kind === 'target') badge.textContent = 'Target';
        else badge.textContent = 'Bounds';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'curveNameText';
        nameSpan.textContent = item.name;
        nameSpan.title = `${item.filename} (${item.points.length} pts) — double-click to rename`;

        const startInlineRename = () => {
            if (nameCell.querySelector('.curveRenameInput')) return;
            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'curveRenameInput';
            input.value = item.name;
            let done = false;
            const commit = (save) => {
                if (done) return;
                done = true;
                if (save && input.value.trim() && input.value.trim() !== item.name) {
                    state.renameItem(item.id, input.value.trim());
                } else {
                    input.replaceWith(nameSpan);
                }
            };
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { e.preventDefault(); commit(true); }
                else if (e.key === 'Escape') { e.preventDefault(); commit(false); }
            });
            input.addEventListener('blur', () => commit(true));
            nameSpan.replaceWith(input);
            input.focus();
            input.select();
        };

        nameSpan.addEventListener('dblclick', startInlineRename);

        const renameBtn = document.createElement('button');
        renameBtn.type = 'button';
        renameBtn.className = 'standardButton iconBtn renameBtn';
        renameBtn.textContent = '✎';
        renameBtn.title = 'Rename curve';
        renameBtn.addEventListener('click', startInlineRename);

        nameCell.appendChild(badge);
        if (item.irData?.channels?.length) {
            const irBadge = document.createElement('span');
            irBadge.className = 'kindBadge badge-ir';
            irBadge.textContent = 'IR';
            irBadge.title = `Retains impulse response (${item.irData.sampleRate} Hz, gate ${item.irData.startMs.toFixed(1)} to ${item.irData.endMs.toFixed(1)} ms)`;
            nameCell.appendChild(irBadge);
        }
        if (item.isPEQ) {
            const peqBadge = document.createElement('span');
            peqBadge.className = 'kindBadge badge-peq';
            peqBadge.textContent = 'PEQ';
            peqBadge.title = `Remembers ${item.peqFilters?.length || 0} PEQ band(s)`;
            nameCell.appendChild(peqBadge);
        }
        nameCell.append(nameSpan, renameBtn);

        // 4. Row action buttons (Gate IR, EQ, Export, Save, Split/Group L/R)
        const actionCell = document.createElement('div');
        actionCell.className = 'rowActionsCell';

        if (item.irData?.channels?.length) {
            const gateBtn = document.createElement('button');
            gateBtn.type = 'button';
            gateBtn.className = 'standardButton splitBtn';
            gateBtn.textContent = 'Gate IR';
            gateBtn.title = 'Edit impulse response gate window & export IR';
            gateBtn.addEventListener('click', () => {
                openIRGatingModalForItem(state, item.id);
            });
            actionCell.appendChild(gateBtn);
        }

        const eqBtn = document.createElement('button');
        eqBtn.type = 'button';
        eqBtn.className = 'standardButton splitBtn';
        eqBtn.textContent = item.isPEQ ? 'Edit EQ' : 'EQ';
        eqBtn.title = item.isPEQ
            ? 'Edit this curve\'s remembered PEQ filters live'
            : 'Open PEQ Tools for this curve';
        eqBtn.addEventListener('click', () => {
            peqPanel.openForItem(item.id);
        });
        actionCell.appendChild(eqBtn);

        const expBtn = document.createElement('button');
        expBtn.type = 'button';
        expBtn.className = 'standardButton splitBtn';
        expBtn.textContent = 'Export';
        expBtn.title = 'Export this curve with custom smoothing, PPO, and format';
        expBtn.addEventListener('click', () => {
            openExportCurveModal(state, item.id);
        });
        actionCell.appendChild(expBtn);

        if (item.kind === 'fr') {
            const saved = isCurveSaved('fr', item.name);
            const saveBtn = document.createElement('button');
            saveBtn.type = 'button';
            saveBtn.className = saved ? 'standardButton splitBtn is-saved' : 'standardButton splitBtn';
            saveBtn.textContent = saved ? 'Saved' : 'Save';
            saveBtn.title = saved
                ? 'Saved in browser storage for later use (click to remove)'
                : 'Save this frequency response in browser storage for later use';
            saveBtn.addEventListener('click', () => {
                if (isCurveSaved('fr', item.name)) {
                    removeCurveFromLibrary(makeLibraryId('fr', item.name));
                } else {
                    const res = saveCurveToLibrary({
                        kind: 'fr',
                        name: item.name,
                        filename: item.filename,
                        points: item.points
                    });
                    if (!res.ok) {
                        createPopup(res.error || 'Could not save curve.', { buttons: 'Ok' });
                        return;
                    }
                }
                renderSavedLibrary();
                renderCurveList();
            });
            actionCell.appendChild(saveBtn);
        }

        if (item.isGroup) {
            const splitBtn = document.createElement('button');
            splitBtn.type = 'button';
            splitBtn.className = 'standardButton splitBtn';
            splitBtn.textContent = 'Split L/R';
            splitBtn.title = 'Split averaged L+R curve back into separate Left and Right channels';
            splitBtn.addEventListener('click', () => {
                state.splitLRGroup(item.id);
            });
            actionCell.appendChild(splitBtn);
        } else {
            const partnerInfo = state.findLRPartner(item.id);
            if (partnerInfo) {
                const groupBtn = document.createElement('button');
                groupBtn.type = 'button';
                groupBtn.className = 'standardButton splitBtn';
                groupBtn.textContent = 'Group L/R';
                groupBtn.title = `Average "${item.name}" and "${partnerInfo.partner.name}" back into "${partnerInfo.baseName} (L+R)"`;
                groupBtn.addEventListener('click', () => {
                    state.combineLRPair(item.id, partnerInfo.partner.id);
                });
                actionCell.appendChild(groupBtn);
            }
        }

        // 5. Individual dB Offset
        const offsetWrap = document.createElement('div');
        offsetWrap.className = 'rowControl rowControl-db';
        const offsetLbl = document.createElement('label');
        offsetLbl.textContent = 'dB';
        offsetLbl.title = 'Individual vertical dB offset';
        const offsetInput = document.createElement('input');
        offsetInput.type = 'number';
        offsetInput.step = '0.5';
        offsetInput.value = item.offsetDb;
        offsetInput.title = 'Individual vertical dB offset';
        offsetInput.addEventListener('input', () => {
            const val = parseFloat(offsetInput.value);
            state.updateItem(item.id, { offsetDb: Number.isFinite(val) ? val : 0 });
        });
        offsetWrap.append(offsetLbl, offsetInput);

        // 6. Individual Tilt (dB/oct)
        const tiltWrap = document.createElement('div');
        tiltWrap.className = 'rowControl rowControl-tilt';
        const tiltLbl = document.createElement('label');
        tiltLbl.textContent = 'Tilt';
        tiltLbl.title = 'Tilt in dB/octave (e.g. -1)';
        const tiltInput = document.createElement('input');
        tiltInput.type = 'number';
        tiltInput.step = '0.1';
        tiltInput.value = item.tilt;
        tiltInput.title = 'Tilt in dB/octave (pivoted at Tilt Pivot Hz)';
        tiltInput.addEventListener('input', () => {
            const val = parseFloat(tiltInput.value);
            state.updateItem(item.id, { tilt: Number.isFinite(val) ? val : 0 });
        });
        tiltWrap.append(tiltLbl, tiltInput);

        // 7. Compensation Target Selector
        const compWrap = document.createElement('div');
        compWrap.className = 'rowControl rowControl-comp';
        const compLbl = document.createElement('label');
        compLbl.textContent = 'Comp';
        compLbl.title = 'Compensate this curve against a target or another FR';
        const compSelect = document.createElement('select');
        compSelect.title = 'Compensation target';
        populateCompSelect(compSelect, item.id, item.compensationId);
        compSelect.addEventListener('change', () => {
            state.updateItem(item.id, { compensationId: compSelect.value });
        });
        compWrap.append(compLbl, compSelect);

        // 8. Remove button
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'standardButton iconBtn removeBtn';
        removeBtn.textContent = '✕';
        removeBtn.title = 'Remove curve';
        removeBtn.addEventListener('click', () => {
            state.removeItem(item.id);
        });

        row.append(visBtn, colorInput, nameCell, actionCell, offsetWrap, tiltWrap, compWrap, removeBtn);
        curveList.appendChild(row);
    }
}

// File loading helpers
async function loadFiles(fileList, mode) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const failed = [];
    for (const file of files) {
        try {
            if (/\.(wav|flac|mp3|ogg|aif|aiff|m4a)$/i.test(file.name) || file.type?.startsWith('audio/')) {
                await importImpulseResponseFile(state, file);
                continue;
            }
            const text = await file.text();
            if (mode === 'preference') {
                const pts = parsePreferenceBounds(text);
                if (pts.length < 2) {
                    failed.push(`${file.name} (expected 4 columns: freq, db, upper_db, lower_db)`);
                    continue;
                }
                const item = state.addPreferenceBound(file.name, pts);
                saveCurveToLibrary({ kind: 'preference', name: item.name, filename: item.filename, points: item.points });
                renderSavedLibrary();
            } else if (mode === 'target') {
                const pts = parseFRData(text);
                if (pts.length < 2) {
                    failed.push(`${file.name} (expected freq, db columns)`);
                    continue;
                }
                const item = state.addTarget(file.name, pts);
                saveCurveToLibrary({ kind: 'target', name: item.name, filename: item.filename, points: item.points });
                renderSavedLibrary();
            } else if (mode === 'auto') {
                const prefPts = parsePreferenceBounds(text);
                const looksLikePrefBounds = prefPts.length >= 2 &&
                    prefPts.filter(p => p.lower <= p.db + 1e-6 && p.db <= p.upper + 1e-6).length >= prefPts.length * 0.8;
                if (looksLikePrefBounds) {
                    const item = state.addPreferenceBound(file.name, prefPts);
                    saveCurveToLibrary({ kind: 'preference', name: item.name, filename: item.filename, points: item.points });
                    renderSavedLibrary();
                } else {
                    const frPts = parseFRData(text);
                    if (frPts.length < 2) {
                        failed.push(`${file.name} (could not parse valid frequency/dB rows)`);
                        continue;
                    }
                    state.addFrequencyResponse(file.name, frPts);
                }
            } else {
                const pts = parseFRData(text);
                if (pts.length < 2) {
                    failed.push(`${file.name} (expected freq, db columns)`);
                    continue;
                }
                state.addFrequencyResponse(file.name, pts);
            }
        } catch (err) {
            failed.push(`${file.name} (${err.message})`);
        }
    }

    if (failed.length > 0) {
        createPopup(`Could not load the following file(s):\n\n${failed.join('\n')}`, { buttons: 'Ok' });
    }
}

// Upload buttons
frUploadBtn.addEventListener('click', () => frFileInput.click());
targetUploadBtn.addEventListener('click', () => targetFileInput.click());
prefUploadBtn.addEventListener('click', () => prefFileInput.click());
irUploadBtn?.addEventListener('click', () => irFileInput.click());

irFileInput?.addEventListener('change', async () => {
    const file = irFileInput.files?.[0];
    irFileInput.value = '';
    if (file) {
        if (isMobileViewport()) setMobileSidebarOpen(false);
        await importImpulseResponseFile(state, file);
    }
});

openMathToolsBtn?.addEventListener('click', () => {
    if (isMobileViewport()) setMobileSidebarOpen(false);
    openMathToolsModal(state, 'math');
});

openMeasureBtn?.addEventListener('click', () => {
    if (isMobileViewport()) setMobileSidebarOpen(false);
    openMeasureModal(state);
});

openExportCurveBtn?.addEventListener('click', () => {
    if (isMobileViewport()) setMobileSidebarOpen(false);
    openExportCurveModal(state);
});

exportCurveBarBtn?.addEventListener('click', () => {
    openExportCurveModal(state);
});

frFileInput.addEventListener('change', async () => {
    await loadFiles(frFileInput.files, 'fr');
    frFileInput.value = '';
    if (isMobileViewport()) setMobileSidebarOpen(false);
});

targetFileInput.addEventListener('change', async () => {
    await loadFiles(targetFileInput.files, 'target');
    targetFileInput.value = '';
    if (isMobileViewport()) setMobileSidebarOpen(false);
});

prefFileInput.addEventListener('change', async () => {
    await loadFiles(prefFileInput.files, 'preference');
    prefFileInput.value = '';
    if (isMobileViewport()) setMobileSidebarOpen(false);
});

// Drag and drop anywhere on window
let dragCounter = 0;
window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragCounter++;
    dropOverlay.classList.add('visible');
});

window.addEventListener('dragover', (e) => {
    e.preventDefault();
});

window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) dropOverlay.classList.remove('visible');
});

window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragCounter = 0;
    dropOverlay.classList.remove('visible');
    if (e.dataTransfer?.files?.length) {
        const dropTarget = /** @type {?Node} */ (e.target);
        if (dropTarget === targetUploadBtn || targetUploadBtn.contains(dropTarget)) {
            await loadFiles(e.dataTransfer.files, 'target');
        } else if (dropTarget === prefUploadBtn || prefUploadBtn.contains(dropTarget)) {
            await loadFiles(e.dataTransfer.files, 'preference');
        } else {
            await loadFiles(e.dataTransfer.files, 'auto');
        }
    }
});

// Sidebar setting listeners
yRangeInput.addEventListener('input', () => {
    const val = parseFloat(yRangeInput.value);
    if (Number.isFinite(val) && val >= 5 && val <= 300) {
        state.updateSettings({ yRange: val });
    }
});

yRangePresets.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-range]');
    if (!btn) return;
    state.updateSettings({ yRange: Number(btn.dataset['range']) });
});

yCenterInput.addEventListener('input', () => {
    const val = parseFloat(yCenterInput.value);
    if (Number.isFinite(val)) {
        state.updateSettings({ yCenter: val });
    }
});

autoCenterBtn.addEventListener('click', () => {
    graph.autoCenterY();
});

xMinFreqInput.addEventListener('input', () => {
    const val = parseFloat(xMinFreqInput.value);
    if (Number.isFinite(val) && val >= 0.1 && val < state.settings.xMaxFreq) {
        state.updateSettings({ xMinFreq: val });
    }
});

xMaxFreqInput.addEventListener('input', () => {
    const val = parseFloat(xMaxFreqInput.value);
    if (Number.isFinite(val) && val > state.settings.xMinFreq && val <= 1000000) {
        state.updateSettings({ xMaxFreq: val });
    }
});

xRangePresets.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-min][data-max]');
    if (!btn) return;
    state.updateSettings({
        xMinFreq: Number(btn.dataset['min']),
        xMaxFreq: Number(btn.dataset['max'])
    });
});

normModeToggle.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-mode]');
    if (!btn) return;
    state.updateSettings({ normMode: btn.dataset['mode'] });
});

normFreqInput.addEventListener('input', () => {
    const val = parseFloat(normFreqInput.value);
    if (Number.isFinite(val) && val >= 1 && val <= 200000) {
        state.updateSettings({ normFreq: val });
    }
});

normFreqRangeCheck.addEventListener('change', () => {
    state.updateSettings({ normFreqRange: normFreqRangeCheck.checked });
});

normFreqOctavesInput.addEventListener('input', () => {
    const val = parseFloat(normFreqOctavesInput.value);
    if (Number.isFinite(val) && val > 0 && val <= 20) {
        state.updateSettings({ normFreqOctaves: val });
    }
});

normAvgMinInput.addEventListener('input', () => {
    const val = parseFloat(normAvgMinInput.value);
    if (Number.isFinite(val) && val >= 1 && val <= 200000) {
        state.updateSettings({ normAvgMin: val });
    }
});

normAvgMaxInput.addEventListener('input', () => {
    const val = parseFloat(normAvgMaxInput.value);
    if (Number.isFinite(val) && val >= 1 && val <= 200000) {
        state.updateSettings({ normAvgMax: val });
    }
});

normRefDbInput.addEventListener('input', () => {
    const val = parseFloat(normRefDbInput.value);
    if (Number.isFinite(val)) {
        state.updateSettings({ normRefDb: val });
    }
});

smoothingSelect.addEventListener('change', () => {
    state.updateSettings({ smoothing: parseFloat(smoothingSelect.value) || 0 });
});

smoothTargetsCheck.addEventListener('change', () => {
    state.updateSettings({ smoothTargets: smoothTargetsCheck.checked });
});

globalTiltInput.addEventListener('input', () => {
    const val = parseFloat(globalTiltInput.value);
    state.updateSettings({ globalTilt: Number.isFinite(val) ? val : 0 });
});

tiltPivotInput.addEventListener('input', () => {
    const val = parseFloat(tiltPivotInput.value);
    if (Number.isFinite(val) && val >= 1 && val <= 200000) {
        state.updateSettings({ tiltPivotFreq: val });
    }
});

globalCompSelect.addEventListener('change', () => {
    const compId = globalCompSelect.value;
    state.setGlobalCompensation(compId, false);
    // Sync per-row compensation dropdowns
    for (const row of curveList.querySelectorAll('.curveRow')) {
        const item = state.getItem(row.dataset['id']);
        const sel = row.querySelector('select');
        if (item && sel) sel.value = item.compensationId || '';
    }
});

fixedAspectRatioCheck.addEventListener('change', () => {
    state.updateSettings({ fixedAspectRatio: fixedAspectRatioCheck.checked });
});

aspectRatioSelect.addEventListener('change', () => {
    state.updateSettings({ aspectRatio: aspectRatioSelect.value });
});

showLegendCheck.addEventListener('change', () => {
    state.updateSettings({ showLegend: showLegendCheck.checked });
});

showPrefCenterCheck.addEventListener('change', () => {
    state.updateSettings({ showPrefCenter: showPrefCenterCheck.checked });
});

restoreDefaultBtn.addEventListener('click', () => {
    state.restoreDefaultSettings();
});

// Tray controls
function toggleTray() {
    const collapsed = curveTrayContainer.classList.toggle('collapsed');
    graphContainer.classList.toggle('tray-collapsed', collapsed);
    toggleTrayBtn.textContent = collapsed ? 'Show' : 'Hide';
}

toggleTrayBtn.addEventListener('click', toggleTray);

exportSvgBtn.addEventListener('click', () => {
    const svgStr = graph.exportSVGString();
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'usygraph.svg';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
});

exportPngBtn.addEventListener('click', async () => {
    const url = await graph.exportPNG();
    const a = document.createElement('a');
    a.href = url;
    a.download = 'usygraph.png';
    a.click();
});

clearAllBtn.addEventListener('click', () => {
    if (state.items.length === 0) return;
    state.clearAll();
});

// Keyboard shortcut: 'h' toggles curve tray, Escape closes mobile drawers
window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isMobileViewport()) {
        sidebarEl.classList.remove('mobile-open');
        peqPanel.close();
        syncBackdrop();
        return;
    }
    if (!state.keyBindsEnabled) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        toggleTray();
    }
});

// State subscription
state.subscribe((reason) => {
    if (reason === 'items') {
        renderCurveList();
    }
    if (reason === 'settings') {
        syncSidebarFromState();
        graph.resize();
    }
    graph.render();
});

// Direct import from UsyTrace (via localStorage handoff, BroadcastChannel, or postMessage)
const PENDING_IMPORT_KEY = 'usygraph:pendingImport';

function importExternalTrace(payload) {
    if (!payload || typeof payload['text'] !== 'string') return false;
    const pts = parseFRData(payload['text']);
    if (pts.length < 2) return false;
    const name = (typeof payload['name'] === 'string' && payload['name'].trim()) ? payload['name'].trim() : 'trace.csv';
    state.addFrequencyResponse(name, pts);
    return true;
}

function consumePendingImports() {
    try {
        const raw = window.localStorage.getItem(PENDING_IMPORT_KEY);
        if (!raw) return;
        window.localStorage.removeItem(PENDING_IMPORT_KEY);
        const parsed = JSON.parse(raw);
        const items = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of items) {
            importExternalTrace(item);
        }
    } catch (err) {
        console.warn('Failed to consume pending UsyTrace import:', err);
    }
}

function initExternalImport() {
    consumePendingImports();

    if (typeof BroadcastChannel !== 'undefined') {
        try {
            const channel = new BroadcastChannel('usygraph-import');
            channel.addEventListener('message', (e) => {
                const msg = e.data;
                if (!msg || typeof msg !== 'object') return;
                if (msg['type'] === 'ping') {
                    channel.postMessage({ 'type': 'pong', 'id': msg['id'] });
                } else if (msg['type'] === 'import') {
                    if (importExternalTrace(msg)) {
                        channel.postMessage({ 'type': 'ack', 'id': msg['id'] });
                    }
                }
            });
        } catch (err) {
            console.warn('BroadcastChannel unavailable:', err);
        }
    }

    window.addEventListener('message', (e) => {
        const msg = e.data;
        if (msg && msg['type'] === 'usygraph-import' && typeof msg['text'] === 'string') {
            importExternalTrace(msg);
        }
    });
}

// Initialize themes, about popup, service worker updater, sidebar, curve list, and initial render
initThemes(() => graph.render());
initAbout();
initUpdater();
syncSidebarFromState();
renderSavedLibrary();
renderCurveList();
graph.render();
initExternalImport();
