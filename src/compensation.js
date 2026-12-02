'use strict';

export const INPUT_COMPENSATION = {
    /** @export */ NONE: 0,
    /** @export */ BK5128: 1,
    /** @export */ KEMAR_DF_KB006x: 2,
    /** @export */ KEMAR_DF_KB50xx_RA0402: 3,
    /** @export */ KEMAR_DF_KB50xx_RA0045: 4,
    /** @export */ CUSTOM: 255
};

/**
 * Parses a CSV or TXT frequency response target into a flat Float64Array
 * of [freq0, gain0, freq1, gain1, ...] with strictly increasing frequencies.
 * @param {string} text
 * @return {Float64Array}
 */
export function parseCompensationTarget(text) {
    if (typeof text !== 'string') return new Float64Array(0);
    /** @type {Array<!Array<number>>} */
    const points = [];
    const lines = text.split(/\r?\n/);

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('*') || line.startsWith('#') || line.startsWith('//')) continue;

        const parts = line.split(/[\s,;]+/).filter(Boolean);
        if (parts.length < 2) continue;

        const freq = Number(parts[0]);
        const gain = Number(parts[1]);
        if (!Number.isFinite(freq) || freq <= 0 || !Number.isFinite(gain)) continue;

        points.push([freq, gain]);
    }

    if (points.length === 0) return new Float64Array(0);

    points.sort((a, b) => a[0] - b[0]);

    /** @type {Array<!Array<number>>} */
    const deduped = [];
    for (const pt of points) {
        if (deduped.length > 0 && deduped[deduped.length - 1][0] === pt[0]) {
            deduped[deduped.length - 1][1] = pt[1];
        } else {
            deduped.push(pt);
        }
    }

    const result = new Float64Array(deduped.length * 2);
    for (let i = 0; i < deduped.length; ++i) {
        result[i * 2] = deduped[i][0];
        result[i * 2 + 1] = deduped[i][1];
    }
    return result;
}
