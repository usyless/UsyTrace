import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT_DIR = path.resolve(__dirname, '../extension');
const EXT_SRC = path.join(EXT_DIR, 'src');

function loadExtensionScript(filename) {
    const code = fs.readFileSync(path.join(EXT_SRC, filename), 'utf8');
    const sandbox = { globalThis: {}, URL };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(code, sandbox, { filename });
    return sandbox;
}

describe('UsyTrace Extension Common Helpers', () => {
    const { UsyTraceCommon } = loadExtensionScript('common.js');

    it('normalizes valid http/https UsyTrace URLs and rejects invalid ones', () => {
        assert.equal(UsyTraceCommon.normalizeUsytraceUrl('https://usyless.uk/trace/'), 'https://usyless.uk/trace/');
        assert.equal(UsyTraceCommon.normalizeUsytraceUrl('http://localhost:8181/'), 'http://localhost:8181/');
        assert.equal(UsyTraceCommon.normalizeUsytraceUrl('javascript:alert(1)'), UsyTraceCommon.DEFAULT_USYTRACE_URL);
        assert.equal(UsyTraceCommon.normalizeUsytraceUrl('not-a-url'), UsyTraceCommon.DEFAULT_USYTRACE_URL);
        assert.equal(UsyTraceCommon.normalizeUsytraceUrl(''), UsyTraceCommon.DEFAULT_USYTRACE_URL);
    });

    it('sanitizes settings with safe defaults and bounds', () => {
        const defaults = UsyTraceCommon.sanitizeSettings(null);
        assert.equal(defaults.openMode, 'tab');
        assert.equal(defaults.detectHiddenImages, true);
        assert.equal(defaults.usytraceUrl, 'https://usyless.uk/trace/');

        const custom = UsyTraceCommon.sanitizeSettings({
            openMode: 'popup',
            popupWidth: 99999,
            popupHeight: 50,
            detectHiddenImages: false,
            maxSearchDistance: -10,
            autoFocus: false,
            usytraceUrl: 'http://localhost:8181/',
        });
        assert.equal(custom.openMode, 'popup');
        assert.equal(custom.popupWidth, 3840);
        assert.equal(custom.popupHeight, 300);
        assert.equal(custom.detectHiddenImages, false);
        assert.equal(custom.maxSearchDistance, 0);
        assert.equal(custom.autoFocus, false);
        assert.equal(custom.usytraceUrl, 'http://localhost:8181/');
    });
});

describe('UsyTrace Extension Image Finder', () => {
    const { UsyTraceImageFinder } = loadExtensionScript('image-finder.js');

    it('computes point-to-rect distance accurately', () => {
        const rect = { left: 100, top: 100, right: 300, bottom: 200 };
        assert.equal(UsyTraceImageFinder.pointToRectDistance(150, 150, rect), 0);
        assert.equal(UsyTraceImageFinder.pointToRectDistance(100, 100, rect), 0);
        assert.equal(UsyTraceImageFinder.pointToRectDistance(90, 150, rect), 10);
        assert.equal(UsyTraceImageFinder.pointToRectDistance(303, 204, rect), 5);
    });

    it('extracts CSS background-image URLs cleanly', () => {
        assert.equal(UsyTraceImageFinder.extractBackgroundImageUrl('none'), null);
        assert.equal(UsyTraceImageFinder.extractBackgroundImageUrl('linear-gradient(#000, #fff)'), null);
        assert.equal(
            UsyTraceImageFinder.extractBackgroundImageUrl('url("https://example.com/graph.png")'),
            'https://example.com/graph.png'
        );
        assert.equal(
            UsyTraceImageFinder.extractBackgroundImageUrl("linear-gradient(#000, #fff), url('/img/fr.webp')"),
            '/img/fr.webp'
        );
    });

    it('picks the highest-resolution URL from srcset', () => {
        assert.equal(
            UsyTraceImageFinder.parseBestSrcsetUrl('small.png 400w, medium.png 800w, large.png 1600w'),
            'large.png'
        );
        assert.equal(
            UsyTraceImageFinder.parseBestSrcsetUrl('img.png 1x, img@2x.png 2x'),
            'img@2x.png'
        );
    });

    it('detects a hidden/covered image underneath the right-click point', () => {
        const hiddenGraph = {
            kind: 'img',
            url: 'https://example.com/graph.png',
            rect: { left: 50, top: 50, right: 650, bottom: 450, width: 600, height: 400 },
            isDirectTarget: false,
            stackIndex: 3, // covered by 3 overlay elements
            domDistance: 2,
        };
        const farImage = {
            kind: 'img',
            url: 'https://example.com/other.png',
            rect: { left: 700, top: 50, right: 900, bottom: 250, width: 200, height: 200 },
            isDirectTarget: false,
            stackIndex: Infinity,
            domDistance: 5,
        };

        const picked = UsyTraceImageFinder.selectBestCandidate([farImage, hiddenGraph], 200, 200, {
            detectHiddenImages: true,
        });
        assert.equal(picked.url, 'https://example.com/graph.png');
    });

    it('prefers a large underlying graph over a tiny overlay badge at the same point', () => {
        const tinyBadge = {
            kind: 'svg',
            url: null,
            rect: { left: 190, top: 190, right: 214, bottom: 214, width: 24, height: 24 },
            isDirectTarget: true,
            stackIndex: 0,
            domDistance: 0,
        };
        const graphBehind = {
            kind: 'img',
            url: 'https://example.com/fr-graph.png',
            rect: { left: 50, top: 50, right: 650, bottom: 450, width: 600, height: 400 },
            isDirectTarget: false,
            stackIndex: 2,
            domDistance: 3,
        };

        const picked = UsyTraceImageFinder.selectBestCandidate([tinyBadge, graphBehind], 200, 200, {
            detectHiddenImages: true,
        });
        assert.equal(picked.url, 'https://example.com/fr-graph.png');
    });

    it('finds the nearest image within maxSearchDistance and respects the limit', () => {
        const nearImg = {
            kind: 'img',
            url: 'https://example.com/near.png',
            rect: { left: 300, top: 100, right: 500, bottom: 300, width: 200, height: 200 },
            isDirectTarget: false,
            stackIndex: Infinity,
            domDistance: 4,
        };
        const farImg = {
            kind: 'img',
            url: 'https://example.com/far.png',
            rect: { left: 800, top: 100, right: 1000, bottom: 300, width: 200, height: 200 },
            isDirectTarget: false,
            stackIndex: Infinity,
            domDistance: 4,
        };

        const picked = UsyTraceImageFinder.selectBestCandidate([farImg, nearImg], 200, 200, {
            maxSearchDistance: 250,
        });
        assert.equal(picked.url, 'https://example.com/near.png');

        const none = UsyTraceImageFinder.selectBestCandidate([farImg, nearImg], 200, 200, {
            maxSearchDistance: 50,
        });
        assert.equal(none, null);
    });
});

describe('UsyTrace Extension Manifests', () => {
    const firefoxManifest = JSON.parse(fs.readFileSync(path.join(EXT_SRC, 'manifest.json'), 'utf8'));
    const chromeManifest = JSON.parse(fs.readFileSync(path.join(EXT_SRC, 'manifest_chrome.json'), 'utf8'));

    it('uses MV2 for Firefox and MV3 for Chrome with usy-extension-builder placeholder version', () => {
        assert.equal(firefoxManifest.manifest_version, 2);
        assert.equal(chromeManifest.manifest_version, 3);
        assert.equal(firefoxManifest.version, '0.0.0.1');
        assert.equal(chromeManifest.version, '0.0.0.1');
    });

    it('references only existing files in extension/src', () => {
        const checkPath = (rel) => {
            const full = path.join(EXT_SRC, rel.replace(/^\//, ''));
            assert.ok(fs.existsSync(full), `Missing referenced file: ${rel}`);
        };

        for (const icon of Object.values(firefoxManifest.icons)) checkPath(icon);
        for (const script of firefoxManifest.background.scripts) checkPath(script);
        for (const cs of firefoxManifest.content_scripts) {
            for (const js of cs.js) checkPath(js);
        }
        checkPath(firefoxManifest.options_ui.page);

        for (const icon of Object.values(chromeManifest.icons)) checkPath(icon);
        checkPath(chromeManifest.background.service_worker);
        for (const cs of chromeManifest.content_scripts) {
            for (const js of cs.js) checkPath(js);
        }
        checkPath(chromeManifest.options_ui.page);
        checkPath('/image-finder.js');
        checkPath('/content.js');
        checkPath('/usytrace-receiver.js');
    });

    it('only statically injects the lightweight contextmenu tracker script', () => {
        assert.deepEqual(firefoxManifest.content_scripts[0].js, ['/contextmenu-tracker.js']);
        assert.deepEqual(chromeManifest.content_scripts[0].js, ['/contextmenu-tracker.js']);
    });
});

describe('UsyTrace Extension Context Menu Tracker', () => {
    it('records right-click coordinates and target on globalThis and guards against duplicate listeners', () => {
        const code = fs.readFileSync(path.join(EXT_SRC, 'contextmenu-tracker.js'), 'utf8');
        const listeners = [];
        class FakeElement {}
        const sandbox = {
            globalThis: {},
            Element: FakeElement,
            document: {
                addEventListener(type, fn, capture) {
                    listeners.push({ type, fn, capture });
                },
            },
        };
        sandbox.globalThis = sandbox;

        vm.runInNewContext(code, sandbox, { filename: 'contextmenu-tracker.js' });
        vm.runInNewContext(code, sandbox, { filename: 'contextmenu-tracker.js' });

        assert.equal(listeners.length, 1);
        assert.equal(listeners[0].type, 'contextmenu');
        assert.equal(listeners[0].capture, true);

        const target = new FakeElement();
        listeners[0].fn({ target, clientX: 123, clientY: 456 });
        assert.equal(sandbox.__usytraceLastContextMenu.target, target);
        assert.equal(sandbox.__usytraceLastContextMenu.clientX, 123);
        assert.equal(sandbox.__usytraceLastContextMenu.clientY, 456);
        assert.equal(typeof sandbox.__usytraceLastContextMenu.timestamp, 'number');
    });
});
