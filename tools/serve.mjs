#!/usr/bin/env node
// Tiny local static server for the interactive film preview.
//   node tools/serve.mjs [port]    ->  http://127.0.0.1:8080/src/index.html?ui=1
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2] || process.env.PORT || 8080);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.map': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.mp4': 'video/mp4',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2', '.raw': 'application/octet-stream',
};
const server = http.createServer((req, res) => {
  try {
    const u = new URL(req.url, 'http://127.0.0.1');
    let p = decodeURIComponent(u.pathname);
    if (p === '/') { res.writeHead(302, { Location: '/src/index.html?ui=1' }); res.end(); return; }
    const fp = path.join(ROOT, p);
    if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('404 — not found'); return; }
    const st = fs.statSync(fp);
    const type = MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
    if (range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Number(range[2]) : st.size - 1;
      res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1, 'Cache-Control': 'no-store' });
      fs.createReadStream(fp, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
      fs.createReadStream(fp).pipe(res);
    }
  } catch (e) { res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end(String(e)); }
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  THE LAST EQUATION — local preview server`);
  console.log(`  http://127.0.0.1:${PORT}/src/index.html?ui=1   (interactive player, 1440×810 preview)`);
  console.log(`  http://127.0.0.1:8080/src/index.html            (4K fixed frame; first load decodes the 8K atlas)\n`);
  console.log('  Press Ctrl+C to stop.');
});
