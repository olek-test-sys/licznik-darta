// Lokalny podgląd aplikacji: node serve.js
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const root = path.join(import.meta.dirname, 'docs');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
http.createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(root, p.endsWith('/') ? p + 'index.html' : p);
    if (!file.startsWith(root + path.sep)) throw new Error('poza katalogiem');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch { res.writeHead(404); res.end('404'); }
}).listen(8123, '127.0.0.1', () => console.log('http://localhost:8123'));
