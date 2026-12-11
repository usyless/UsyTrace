import http from 'node:http';
import fs from 'node:fs/promises';
import { watch } from 'node:fs';
import path from 'node:path';
import * as common from './common.js';
import { buildGraph, buildGraphDist, buildGraphCss, buildGraphJs } from './build.js';

const PORT = Number(process.env.PORT) || 8182;
const debugMode = process.argv.includes('--debug');

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
    '.csv': 'text/csv; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.webmanifest': 'application/manifest+json'
};

await buildGraph(debugMode);

const server = http.createServer(async (req, res) => {
    try {
        const urlPath = new URL(req.url, `http://localhost:${PORT}`).pathname;
        const safePath = path.normalize(urlPath === '/' ? '/index.html' : urlPath).replace(/^(\.\.[/\\])+/, '');
        const filePath = path.join(common.DIST_GRAPH_DIR, safePath);

        if (!filePath.startsWith(common.DIST_GRAPH_DIR)) {
            res.writeHead(403);
            res.end('Forbidden');
            return;
        }

        const data = await fs.readFile(filePath);
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
            'Cache-Control': 'no-cache'
        });
        res.end(data);
    } catch {
        res.writeHead(404);
        res.end('Not found');
    }
});

server.listen(PORT, () => {
    console.log(`UsyGraph static server running at http://localhost:${PORT} (${debugMode ? 'debug' : 'release'})`);
    console.log(`Watching graph/ and shared/ directories`);
});

let timer = null;
const changedFiles = new Set();

const scheduleRebuild = (eventType, filename) => {
    if (!filename) return;
    changedFiles.add(filename);
    clearTimeout(timer);
    timer = setTimeout(async () => {
        const files = Array.from(changedFiles);
        changedFiles.clear();
        try {
            const hasJs = files.some(f => f.endsWith('.js'));
            const hasCss = files.some(f => f.endsWith('.css'));
            const hasStatic = files.some(f => f.endsWith('.html') || f.endsWith('.svg') || f.endsWith('.webmanifest') || f.includes('assets'));

            if (hasStatic) await buildGraphDist();
            if (hasCss) await buildGraphCss(debugMode);
            if (hasJs) await buildGraphJs(debugMode);
            console.log(`[Watch] Rebuilt UsyGraph (${files.join(', ')})`);
        } catch (err) {
            console.error('[Watch] Failed to rebuild UsyGraph:', err);
        }
    }, 150);
};

try {
    watch(common.GRAPH_DIR, { recursive: true }, scheduleRebuild);
    watch(common.SHARED_DIR, { recursive: true }, scheduleRebuild);
} catch (err) {
    console.warn('[Watch] Failed to watch UsyGraph files:', err.message);
}
