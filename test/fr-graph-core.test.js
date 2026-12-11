import test from 'node:test';
import assert from 'node:assert/strict';

import {
    parseAspectRatio,
    computeFittedSize,
    computeOverlayPlotRect,
    generateLogXTicks,
    formatFreq,
    getYTickSteps
} from '../shared/fr-graph-core.js';

test('computeOverlayPlotRect matches calibration box when preserveAspectRatio is false', () => {
    const rect = computeOverlayPlotRect({ left: 100, right: 900, top: 50, bottom: 550 }, false, '16:9');
    assert.deepEqual(rect, {
        left: 100,
        right: 900,
        top: 50,
        bottom: 550,
        width: 800,
        height: 500
    });
});

test('computeOverlayPlotRect preserves longest side (width) and centers 16:9 on a 4:3 box', () => {
    // 800x600 box -> width (800) is longest: 800 x 450, centered vertically
    const rect = computeOverlayPlotRect({ left: 100, right: 900, top: 50, bottom: 650 }, true, '16:9');
    assert.equal(rect.width, 800);
    assert.equal(rect.height, 450);
    assert.equal(rect.left, 100);
    assert.equal(rect.right, 900);
    assert.equal(rect.top, 125);
    assert.equal(rect.bottom, 575);
});

test('computeOverlayPlotRect preserves longest side (width) and expands height beyond shorter calibration lines', () => {
    // 1000x300 box -> width (1000) is longest: 4:3 gives 1000 x 750, centered vertically
    const rect = computeOverlayPlotRect({ left: 0, right: 1000, top: 100, bottom: 400 }, true, '4:3');
    assert.equal(rect.width, 1000);
    assert.equal(rect.height, 750);
    assert.equal(rect.left, 0);
    assert.equal(rect.right, 1000);
    assert.equal(rect.top, -125);
    assert.equal(rect.bottom, 625);
});

test('computeOverlayPlotRect preserves longest side (height) and expands width beyond shorter calibration lines', () => {
    // 300x600 box -> height (600) is longest: 4:3 gives 800 x 600, centered horizontally
    const rect = computeOverlayPlotRect({ left: 100, right: 400, top: 50, bottom: 650 }, true, '4:3');
    assert.equal(rect.width, 800);
    assert.equal(rect.height, 600);
    assert.equal(rect.left, -150);
    assert.equal(rect.right, 650);
    assert.equal(rect.top, 50);
    assert.equal(rect.bottom, 650);
});

test('formatFreq formats Hz and kHz labels cleanly', () => {
    assert.equal(formatFreq(20), '20');
    assert.equal(formatFreq(500), '500');
    assert.equal(formatFreq(1000), '1k');
    assert.equal(formatFreq(2500), '2.5k');
    assert.equal(formatFreq(20000), '20k');
});

test('getYTickSteps scales with dB range', () => {
    assert.deepEqual(getYTickSteps(15), { major: 2, minor: 1 });
    assert.deepEqual(getYTickSteps(50), { major: 5, minor: 1 });
    assert.deepEqual(getYTickSteps(100), { major: 10, minor: 5 });
    assert.deepEqual(getYTickSteps(150), { major: 20, minor: 5 });
});

test('parseAspectRatio, computeFittedSize, and generateLogXTicks work from shared core', () => {
    assert.ok(Math.abs(parseAspectRatio('2:1') - 2) < 1e-9);
    assert.deepEqual(computeFittedSize(1000, 1000, true, '2:1'), { width: 1000, height: 500 });
    const ticks = generateLogXTicks(20, 20000);
    assert.ok(ticks.some(t => t.freq === 1000 && t.isDecade && t.isMajor));
});
