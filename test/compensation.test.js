import assert from 'node:assert/strict';
import test from 'node:test';

import { INPUT_COMPENSATION, parseCompensationTarget } from '../src/compensation.js';

test('mirrors the C++ Compensation enum values', () => {
    assert.deepEqual(INPUT_COMPENSATION, {
        NONE: 0,
        BK5128: 1,
        KEMAR_DF_KB006x: 2,
        KEMAR_DF_KB50xx_RA0402: 3,
        KEMAR_DF_KB50xx_RA0045: 4,
        CUSTOM: 255
    });
});

test('parseCompensationTarget parses CSV and TXT targets with headers and comments', () => {
    const input = [
        '* Comment line',
        '# Another comment',
        'Freq(Hz)\tSPL(dB)',
        '1000\t3.5',
        '20, 0.0',
        '20000; -2.25 0.0',
        '1000\t4.0',
        '0, 1.0',
        '-50, 2.0',
        'bad line'
    ].join('\r\n');

    const parsed = parseCompensationTarget(input);
    assert.deepEqual(Array.from(parsed), [20, 0, 1000, 4, 20000, -2.25]);
});

test('parseCompensationTarget returns empty array for invalid input', () => {
    assert.equal(parseCompensationTarget('').length, 0);
    assert.equal(parseCompensationTarget('Freq,SPL\nabc,def').length, 0);
});
