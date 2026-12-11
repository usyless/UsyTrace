'use strict';

export const SAVED_LIBRARY_KEY = 'usygraph_saved_library_v1';

function getDefaultStorage() {
    try {
        return typeof window !== 'undefined' ? window.localStorage : null;
    } catch {
        return null;
    }
}

function roundNum(v) {
    return Math.round(Number(v) * 1000) / 1000;
}

export function makeLibraryId(kind, name) {
    return `${kind}:${String(name || '').trim().toLowerCase()}`;
}

function encodePoints(kind, points) {
    if (kind === 'preference') {
        return points.map(p => [roundNum(p.freq), roundNum(p.db), roundNum(p.upper), roundNum(p.lower)]);
    }
    return points.map(p => [roundNum(p.freq), roundNum(p.db)]);
}

function decodePoints(kind, data) {
    if (!Array.isArray(data)) return [];
    if (kind === 'preference') {
        return data
            .filter(row => Array.isArray(row) && row.length >= 4)
            .map(row => ({
                freq: Number(row[0]),
                db: Number(row[1]),
                upper: Number(row[2]),
                lower: Number(row[3])
            }));
    }
    return data
        .filter(row => Array.isArray(row) && row.length >= 2)
        .map(row => ({
            freq: Number(row[0]),
            db: Number(row[1])
        }));
}

function readRawList(storage) {
    if (!storage) return [];
    try {
        const raw = storage.getItem(SAVED_LIBRARY_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function writeRawList(list, storage) {
    if (!storage) return { ok: false, error: 'Browser storage is unavailable.' };
    try {
        storage.setItem(SAVED_LIBRARY_KEY, JSON.stringify(list));
        return { ok: true };
    } catch (err) {
        return {
            ok: false,
            error: err?.name === 'QuotaExceededError'
                ? 'Browser storage is full. Remove some saved curves to free space.'
                : 'Failed to save to browser storage.'
        };
    }
}

/**
 * Loads all saved targets, preference bounds, and frequency responses from localStorage.
 * @param {?Storage=} storage
 * @return {!Array<{id: string, kind: string, name: string, filename: string, savedAt: number, points: !Array<!Object>}>}
 */
export function loadSavedLibrary(storage = getDefaultStorage()) {
    const rawList = readRawList(storage);
    return rawList
        .filter(e => e && typeof e['kind'] === 'string' && typeof e['name'] === 'string' && Array.isArray(e['data']))
        .map(e => ({
            id: e['id'] || makeLibraryId(e['kind'], e['name']),
            kind: e['kind'],
            name: e['name'],
            filename: e['filename'] || `${e['name']}.csv`,
            savedAt: Number(e['savedAt']) || 0,
            points: decodePoints(e['kind'], e['data'])
        }))
        .filter(e => e.points.length >= 2);
}

/**
 * Saves or updates a curve in the saved library (deduplicated by kind + name).
 * @param {{kind: string, name: string, filename: (string|undefined), points: !Array<!Object>}} entry
 * @param {?Storage=} storage
 * @return {{ok: boolean, id: (string|undefined), error: (string|undefined)}}
 */
export function saveCurveToLibrary(entry, storage = getDefaultStorage()) {
    if (!entry || !entry.kind || !entry.name || !Array.isArray(entry.points) || entry.points.length < 2) {
        return { ok: false, error: 'Invalid curve data.' };
    }

    const id = makeLibraryId(entry.kind, entry.name);
    const list = readRawList(storage);
    const encoded = {
        'id': id,
        'kind': entry.kind,
        'name': entry.name.trim(),
        'filename': entry.filename || `${entry.name.trim()}.csv`,
        'savedAt': Date.now(),
        'data': encodePoints(entry.kind, entry.points)
    };

    const existingIdx = list.findIndex(e => (e['id'] || makeLibraryId(e['kind'], e['name'])) === id);
    if (existingIdx !== -1) {
        list[existingIdx] = encoded;
    } else {
        list.push(encoded);
    }

    const res = writeRawList(list, storage);
    return res.ok ? { ok: true, id } : res;
}

/**
 * Removes a saved curve by id from localStorage.
 * @param {string} id
 * @param {?Storage=} storage
 * @return {{ok: boolean, error: (string|undefined)}}
 */
export function removeCurveFromLibrary(id, storage = getDefaultStorage()) {
    const list = readRawList(storage).filter(e => (e['id'] || makeLibraryId(e['kind'], e['name'])) !== id);
    return writeRawList(list, storage);
}

/**
 * Checks whether a curve (kind + name) is currently saved in localStorage.
 * @param {string} kind
 * @param {string} name
 * @param {?Storage=} storage
 * @return {boolean}
 */
export function isCurveSaved(kind, name, storage = getDefaultStorage()) {
    const id = makeLibraryId(kind, name);
    return readRawList(storage).some(e => (e['id'] || makeLibraryId(e['kind'], e['name'])) === id);
}

// Microphone calibration profile persistence
export const MIC_CAL_STORAGE_KEY = 'usygraph_mic_cals_v1';
export const MIC_CAL_SELECTED_KEY = 'usygraph_mic_cal_selected_v1';

function readRawMicCals(storage) {
    if (!storage) return [];
    try {
        const raw = storage.getItem(MIC_CAL_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function writeRawMicCals(list, storage) {
    if (!storage) return { ok: false, error: 'Browser storage is unavailable.' };
    try {
        storage.setItem(MIC_CAL_STORAGE_KEY, JSON.stringify(list));
        return { ok: true };
    } catch (err) {
        return {
            ok: false,
            error: err?.name === 'QuotaExceededError'
                ? 'Browser storage is full.'
                : 'Failed to save calibration profile.'
        };
    }
}

/**
 * Loads all saved microphone calibration profiles from localStorage.
 * @param {?Storage=} storage
 * @return {!Array<{id: string, name: string, savedAt: number, points: !Array<{freq: number, db: number}>}>}
 */
export function loadMicCalibrations(storage = getDefaultStorage()) {
    return readRawMicCals(storage)
        .filter(e => e && typeof e['name'] === 'string' && Array.isArray(e['data']))
        .map(e => ({
            id: e['id'] || makeLibraryId('miccal', e['name']),
            name: e['name'],
            savedAt: Number(e['savedAt']) || 0,
            points: decodePoints('fr', e['data'])
        }))
        .filter(e => e.points.length >= 2);
}

/**
 * Saves or updates a microphone calibration profile in localStorage.
 * @param {{name: string, points: !Array<{freq: number, db: number}>}} profile
 * @param {?Storage=} storage
 * @return {{ok: boolean, id: (string|undefined), error: (string|undefined)}}
 */
export function saveMicCalibration(profile, storage = getDefaultStorage()) {
    if (!profile || !profile.name || !Array.isArray(profile.points) || profile.points.length < 2) {
        return { ok: false, error: 'Invalid calibration file (need at least 2 freq, dB points).' };
    }
    const cleanName = profile.name.trim();
    const id = makeLibraryId('miccal', cleanName);
    const list = readRawMicCals(storage);
    const encoded = {
        'id': id,
        'name': cleanName,
        'savedAt': Date.now(),
        'data': encodePoints('fr', profile.points)
    };
    const idx = list.findIndex(e => (e['id'] || makeLibraryId('miccal', e['name'])) === id);
    if (idx !== -1) list[idx] = encoded;
    else list.push(encoded);

    const res = writeRawMicCals(list, storage);
    return res.ok ? { ok: true, id } : res;
}

/**
 * Removes a saved microphone calibration profile by id.
 * @param {string} id
 * @param {?Storage=} storage
 * @return {{ok: boolean, error: (string|undefined)}}
 */
export function removeMicCalibration(id, storage = getDefaultStorage()) {
    const list = readRawMicCals(storage).filter(e => (e['id'] || makeLibraryId('miccal', e['name'])) !== id);
    const res = writeRawMicCals(list, storage);
    if (getSelectedMicCalId(storage) === id) {
        setSelectedMicCalId('', storage);
    }
    return res;
}

export function getSelectedMicCalId(storage = getDefaultStorage()) {
    if (!storage) return '';
    try {
        return storage.getItem(MIC_CAL_SELECTED_KEY) || '';
    } catch {
        return '';
    }
}

export function setSelectedMicCalId(id, storage = getDefaultStorage()) {
    if (!storage) return;
    try {
        if (id) storage.setItem(MIC_CAL_SELECTED_KEY, id);
        else storage.removeItem(MIC_CAL_SELECTED_KEY);
    } catch {
        // ignore storage errors
    }
}
