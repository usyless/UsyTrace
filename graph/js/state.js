'use strict';

import { averageChannelCurves, matchLRPair, stripExtension } from './dsp.js';
import { applyPEQToPoints } from './peq.js';
import { getDistinctColor, DEFAULT_TARGET_COLOR, DEFAULT_PREFERENCE_COLOR } from './colors.js';

const STORAGE_KEY = 'usygraph_settings_v1';

export const DEFAULT_SETTINGS = {
    /** @export */ yRange: 50,
    /** @export */ yCenter: 0,
    /** @export */ xMinFreq: 20,
    /** @export */ xMaxFreq: 20000,
    /** @export */ smoothing: 1 / 12,
    /** @export */ smoothTargets: false,
    /** @export */ normMode: 'freq',
    /** @export */ normFreq: 1000,
    /** @export */ normFreqRange: false,
    /** @export */ normFreqOctaves: 2,
    /** @export */ normAvgMin: 300,
    /** @export */ normAvgMax: 3000,
    /** @export */ normRefDb: 0,
    /** @export */ globalTilt: 0,
    /** @export */ tiltPivotFreq: 1000,
    /** @export */ showLegend: true,
    /** @export */ showPrefCenter: true,
    /** @export */ fixedAspectRatio: true,
    /** @export */ aspectRatio: '16:9'
};

let idCounter = 1;
function nextId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${idCounter++}`;
}

export class GraphState {
    constructor() {
        /** @type {!Array<!Object>} */
        this.items = [];
        this.colorCounter = 0;
        this.settings = this._loadSettings();
        this._listeners = new Set();
        this._keyBindsEnabled = true;
    }

    _loadSettings() {
        try {
            const raw = window?.localStorage?.getItem(STORAGE_KEY);
            if (!raw) return { ...DEFAULT_SETTINGS };
            const parsed = JSON.parse(raw);
            return { ...DEFAULT_SETTINGS, ...parsed };
        } catch {
            return { ...DEFAULT_SETTINGS };
        }
    }

    _saveSettings() {
        try {
            window?.localStorage?.setItem(STORAGE_KEY, JSON.stringify(this.settings));
        } catch {
            // ignore storage errors
        }
    }

    subscribe(fn) {
        this._listeners.add(fn);
        return () => this._listeners.delete(fn);
    }

    notify(reason = 'update') {
        for (const fn of this._listeners) {
            fn(reason);
        }
    }

    disableKeyBinds() {
        this._keyBindsEnabled = false;
    }

    enableKeyBinds() {
        this._keyBindsEnabled = true;
    }

    get keyBindsEnabled() {
        return this._keyBindsEnabled;
    }

    updateSettings(partial) {
        Object.assign(this.settings, partial);
        this._saveSettings();
        this.notify('settings');
    }

    restoreDefaultSettings() {
        this.settings = { ...DEFAULT_SETTINGS };
        this._saveSettings();
        this.notify('settings');
    }

    getItemsMap() {
        const map = new Map();
        for (const item of this.items) {
            map.set(item.id, item);
        }
        return map;
    }

    getItem(id) {
        return this.items.find(i => i.id === id) || null;
    }

    /**
     * Adds an uploaded FR. Automatically groups with an existing unpaired opposite-channel FR (L/R).
     * @param {string} filename
     * @param {Array<{freq: number, db: number}>} points
     */
    addFrequencyResponse(filename, points) {
        // Look for an unpaired FR that forms an L/R pair with this file
        for (const existing of this.items) {
            if (existing.kind !== 'fr' || existing.isGroup || existing.wasSplit) continue;
            const pair = matchLRPair(existing.filename, filename);
            if (pair) {
                const left = pair.leftIsFirst
                    ? { filename: existing.filename, name: existing.name, points: existing.points }
                    : { filename, name: stripExtension(filename), points };
                const right = pair.leftIsFirst
                    ? { filename, name: stripExtension(filename), points }
                    : { filename: existing.filename, name: existing.name, points: existing.points };

                const avgPoints = averageChannelCurves(left.points, right.points);
                if (avgPoints.length > 0) {
                    existing.isGroup = true;
                    existing.name = pair.baseName;
                    existing.filename = `${pair.baseName} (L+R)`;
                    existing.left = left;
                    existing.right = right;
                    existing.points = avgPoints;
                    this.notify('items');
                    return { action: 'grouped', item: existing };
                }
            }
        }

        const item = {
            id: nextId('fr'),
            kind: 'fr',
            name: stripExtension(filename) || 'Untitled FR',
            filename,
            points,
            color: getDistinctColor(this.colorCounter++),
            visible: true,
            offsetDb: 0,
            tilt: 0,
            compensationId: '',
            isGroup: false,
            wasSplit: false,
            left: null,
            right: null
        };
        this.items.push(item);
        this.notify('items');
        return { action: 'added', item };
    }

    /**
     * Splits a grouped L+R FR back into two separate FR items (L and R).
     * @param {string} id
     */
    splitLRGroup(id) {
        const idx = this.items.findIndex(i => i.id === id);
        if (idx === -1) return null;
        const group = this.items[idx];
        if (!group.isGroup || !group.left || !group.right) return null;

        const leftItem = {
            id: nextId('fr'),
            kind: 'fr',
            name: group.left.name || `${group.name} L`,
            filename: group.left.filename,
            points: group.left.points,
            color: group.color,
            visible: group.visible,
            offsetDb: group.offsetDb,
            tilt: group.tilt,
            compensationId: group.compensationId,
            isGroup: false,
            wasSplit: true,
            left: null,
            right: null
        };

        const rightItem = {
            id: nextId('fr'),
            kind: 'fr',
            name: group.right.name || `${group.name} R`,
            filename: group.right.filename,
            points: group.right.points,
            color: getDistinctColor(this.colorCounter++),
            visible: group.visible,
            offsetDb: group.offsetDb,
            tilt: group.tilt,
            compensationId: group.compensationId,
            isGroup: false,
            wasSplit: true,
            left: null,
            right: null
        };

        // If any other item was compensating against this group, clear it
        for (const other of this.items) {
            if (other.compensationId === id) {
                other.compensationId = '';
            }
        }

        this.items.splice(idx, 1, leftItem, rightItem);
        this.notify('items');
        return [leftItem, rightItem];
    }

    /**
     * Finds a matching opposite-channel unpaired FR for the given item (e.g. to re-group after splitting).
     * @param {string} id
     * @return {?Object}
     */
    findLRPartner(id) {
        const item = this.getItem(id);
        if (!item || item.kind !== 'fr' || item.isGroup || item.isPEQ) return null;
        for (const other of this.items) {
            if (other.id === id || other.kind !== 'fr' || other.isGroup || other.isPEQ) continue;
            const pair = matchLRPair(item.filename, other.filename);
            if (pair) return { partner: other, ...pair };
        }
        return null;
    }

    /**
     * Combines two unpaired L and R FR items into a single averaged L+R group.
     * @param {string} idA
     * @param {string} idB
     */
    combineLRPair(idA, idB) {
        const idxA = this.items.findIndex(i => i.id === idA);
        const idxB = this.items.findIndex(i => i.id === idB);
        if (idxA === -1 || idxB === -1 || idxA === idxB) return null;

        const itemA = this.items[idxA];
        const itemB = this.items[idxB];
        const pair = matchLRPair(itemA.filename, itemB.filename);
        if (!pair) return null;

        const leftItem = pair.leftIsFirst ? itemA : itemB;
        const rightItem = pair.leftIsFirst ? itemB : itemA;
        const avgPoints = averageChannelCurves(leftItem.points, rightItem.points);
        if (avgPoints.length === 0) return null;

        const keepIdx = Math.min(idxA, idxB);
        const removeIdx = Math.max(idxA, idxB);
        const removedId = this.items[removeIdx].id;

        const grouped = {
            id: leftItem.id,
            kind: 'fr',
            name: pair.baseName,
            filename: `${pair.baseName} (L+R)`,
            points: avgPoints,
            color: leftItem.color,
            visible: leftItem.visible || rightItem.visible,
            offsetDb: leftItem.offsetDb,
            tilt: leftItem.tilt,
            compensationId: leftItem.compensationId === removedId ? '' : leftItem.compensationId,
            isGroup: true,
            wasSplit: false,
            left: { filename: leftItem.filename, name: leftItem.name, points: leftItem.points },
            right: { filename: rightItem.filename, name: rightItem.name, points: rightItem.points }
        };

        this.items.splice(removeIdx, 1);
        this.items.splice(keepIdx, 1, grouped);

        for (const other of this.items) {
            if (other.compensationId === removedId) {
                other.compensationId = grouped.id;
            }
        }

        this.notify('items');
        return grouped;
    }

    /**
     * Adds an uploaded target (freq, db).
     */
    addTarget(filename, points) {
        const item = {
            id: nextId('tgt'),
            kind: 'target',
            name: stripExtension(filename) || 'Untitled Target',
            filename,
            points,
            color: DEFAULT_TARGET_COLOR,
            visible: true,
            offsetDb: 0,
            tilt: 0,
            compensationId: ''
        };
        this.items.push(item);
        this.notify('items');
        return item;
    }

    /**
     * Adds an uploaded preference bound target (freq, db, upper_db, lower_db).
     */
    addPreferenceBound(filename, points) {
        const item = {
            id: nextId('pref'),
            kind: 'preference',
            name: stripExtension(filename) || 'Preference Bounds',
            filename,
            points,
            color: DEFAULT_PREFERENCE_COLOR,
            visible: true,
            offsetDb: 0,
            tilt: 0,
            compensationId: ''
        };
        this.items.push(item);
        this.notify('items');
        return item;
    }

    /**
     * Creates a new PEQ'd curve entry derived from any existing curve (FR, Target, or Preference Bound).
     * The new entry remembers its PEQ filter list and base points so its PEQ can be reopened & edited anytime.
     * @param {string} sourceId
     * @param {Array<{enabled: boolean, type: string, freq: number, gain: number, q: number}>} filters
     * @param {string} [customName]
     */
    createPEQCurve(sourceId, filters, customName = '') {
        const source = this.getItem(sourceId);
        if (!source || !source.points || source.points.length === 0) return null;

        const keys = source.kind === 'preference' ? ['db', 'upper', 'lower'] : ['db'];
        const clonedFilters = (filters || []).map(f => ({
            enabled: f.enabled !== false,
            type: f.type || 'PK',
            freq: Number(f.freq) || 1000,
            gain: Number(f.gain) || 0,
            q: Number(f.q) || 1
        }));
        const basePoints = source.points.map(p => ({ ...p }));
        const eqPoints = applyPEQToPoints(basePoints, clonedFilters, keys);

        const defaultName = source.isPEQ ? `${source.name} (2)` : `${source.name} (PEQ)`;
        const name = (customName || '').trim() || defaultName;

        const item = {
            id: nextId('peq'),
            kind: source.kind,
            isPEQ: true,
            peqSourceId: source.id,
            peqSourceName: source.name,
            peqFilters: clonedFilters,
            basePoints,
            name,
            filename: `${name} [PEQ]`,
            points: eqPoints,
            color: source.kind === 'fr' ? getDistinctColor(this.colorCounter++) : source.color,
            visible: true,
            offsetDb: source.offsetDb || 0,
            tilt: source.tilt || 0,
            compensationId: source.compensationId || '',
            isGroup: false,
            wasSplit: true
        };

        this.items.push(item);
        this.notify('items');
        return item;
    }

    /**
     * Updates the remembered PEQ filters on an existing PEQ'd entry and recomputes its curve live.
     * @param {string} id
     * @param {Array<{enabled: boolean, type: string, freq: number, gain: number, q: number}>} filters
     */
    updatePEQFilters(id, filters) {
        const item = this.getItem(id);
        if (!item || !item.isPEQ || !item.basePoints) return null;

        const keys = item.kind === 'preference' ? ['db', 'upper', 'lower'] : ['db'];
        item.peqFilters = (filters || []).map(f => ({
            enabled: f.enabled !== false,
            type: f.type || 'PK',
            freq: Number(f.freq) || 1000,
            gain: Number(f.gain) || 0,
            q: Number(f.q) || 1
        }));
        item.points = applyPEQToPoints(item.basePoints, item.peqFilters, keys);
        this.notify('item-update');
        return item;
    }

    updateItem(id, partial) {
        const item = this.getItem(id);
        if (!item) return;
        Object.assign(item, partial);
        this.notify('item-update');
    }

    /**
     * Renames an existing FR, target, or preference bound.
     * @param {string} id
     * @param {string} newName
     */
    renameItem(id, newName) {
        const item = this.getItem(id);
        const trimmed = String(newName || '').trim();
        if (!item || !trimmed) return null;
        item.name = trimmed;
        this.notify('items');
        return item;
    }

    /**
     * Adds a generated/computed/measured curve (Math, Tilt, Average, Measurement, or IR import).
     * @param {string} name
     * @param {!Array<!Object>} points
     * @param {string=} kind
     * @param {!Object=} extra
     * @return {!Object}
     */
    addComputedCurve(name, points, kind = 'fr', extra = {}) {
        const cleanName = String(name || '').trim() || (kind === 'target' ? 'Custom Target' : 'Computed FR');
        const isTarget = kind === 'target';
        const item = {
            id: nextId(isTarget ? 'tgt' : 'fr'),
            kind: isTarget ? 'target' : 'fr',
            name: cleanName,
            filename: `${cleanName}.csv`,
            points,
            color: isTarget ? DEFAULT_TARGET_COLOR : getDistinctColor(this.colorCounter++),
            visible: true,
            offsetDb: 0,
            tilt: 0,
            compensationId: '',
            isGroup: false,
            wasSplit: true,
            left: null,
            right: null,
            ...extra
        };
        this.items.push(item);
        this.notify('items');
        return item;
    }

    /**
     * Sets compensation target for all FRs (and optionally preference bounds).
     */
    setGlobalCompensation(compId, includePreference = false) {
        for (const item of this.items) {
            if (item.kind === 'fr' || (includePreference && item.kind === 'preference')) {
                item.compensationId = compId === item.id ? '' : compId;
            }
        }
        this.notify('item-update');
    }

    removeItem(id) {
        const idx = this.items.findIndex(i => i.id === id);
        if (idx === -1) return;
        this.items.splice(idx, 1);
        for (const other of this.items) {
            if (other.compensationId === id) {
                other.compensationId = '';
            }
        }
        this.notify('items');
    }

    clearAll() {
        this.items = [];
        this.colorCounter = 0;
        this.notify('items');
    }
}

export const state = new GraphState();
