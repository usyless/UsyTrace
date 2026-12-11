import http from 'node:http';
import fs from 'node:fs/promises';
import { watch } from 'node:fs';
import path from 'node:path';
import * as common from './common.js';
import { buildGraph } from './build.js';

const PORT = Number(process.env.PORT) || 8182;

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

await buildGraph();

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
    console.log(`UsyGraph static server running at http://localhost:${PORT}`);
    console.log(`Watching graph/ and shared/ directories`);
});

let timer = null;
const scheduleRebuild = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
        try {
            await buildGraph();
            console.log('[Watch] Re-staged UsyGraph.');
        } catch (err) {
            console.error('[Watch] Failed to stage UsyGraph:', err);
        }
    }, 150);
};

try {
    watch(common.GRAPH_DIR, { recursive: true }, scheduleRebuild);
    watch(common.SHARED_DIR, { recursive: true }, scheduleRebuild);
} catch (err) {
    console.warn('[Watch] Failed to watch UsyGraph files:', err.message);
}
