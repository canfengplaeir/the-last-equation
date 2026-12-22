#!/usr/bin/env node
// Fast still previews of the final WebGL film (reuses one page + GPU context).
// Usage: node tools/preview.mjs --times=0.7,4.2,14.2 --w=1280 --h=720 --outdir=.tmp/stills [--samples=1] [--query="..."]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const args = Object.fromEntries(process.argv.slice(2).map(a => { const i=a.indexOf('='); return i>0 ? [a.slice(2,i), a.slice(i+1)] : [a.slice(2), '1']; }));
const W = +(args.w || 1280), H = +(args.h || 720);
const samples = +(args.samples || 1);
const times = (args.times || qsDefaultTime()).split(',').map(Number);
const outdir = path.resolve(ROOT, args.outdir || '.tmp/preview');
const prefix = args.prefix || 'still';
const extra = args.query ? '&' + args.query : '';
const pagePath = args.page || 'src/index.html';
fs.mkdirSync(outdir, { recursive: true });
function qsDefaultTime(){ const a=process.argv.find(x=>x.startsWith('--t=')); return a ? a.slice(4) : '4.2'; }

const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.wav':'audio/wav','.mp3':'audio/mpeg','.m4a':'audio/mp4','.json':'application/json','.raw':'application/octet-stream','.ttf':'font/ttf'};
const server = http.createServer((req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    let p = decodeURIComponent(u.pathname);
    if (p === '/') p = '/src/index.html';
    const fp = path.join(ROOT, p);
    if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(fp).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(fp).pipe(res);
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
  args: ['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist','--disable-gpu-sandbox','--hide-scrollbars','--mute-audio'],
});
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
page.on('console', m => { const t = m.text(); if (t.includes('error') || t.includes('Error') || t.includes('WARN') || t.includes('atlas loaded')) console.log('PAGE:', t.slice(0, 1000)); });
page.on('pageerror', e => console.log('PAGEERR:', e.message));
const url = `http://127.0.0.1:${port}/${pagePath}?w=${W}&h=${H}&t=${times[0]}&samples=${samples}${extra}`;
const t0 = Date.now();
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.FILM && (window.FILM_ERROR || (window.FILM_ERROR === undefined)), null, { timeout: 30000 }).catch(() => {});
await page.waitForFunction(() => window.FILM_ERROR || (window.FILM && window.FILM.ready), null, { timeout: 120000 });
const err = await page.evaluate(() => window.FILM_ERROR || null);
if (err) { console.log('FILM_ERROR:', err.slice(0, 2000)); await browser.close(); server.close(); process.exit(1); }
await page.evaluate(() => window.FILM.ready);
console.log('ready', Date.now() - t0, 'ms');
for (const t of times) {
  const ts = Date.now();
  await page.evaluate(async ({ tt, ns }) => {
    window.FILM.setSamples(ns);
    window.FILM.renderAt(tt);
    await new Promise(r => requestAnimationFrame(() => r()));
  }, { tt: t, ns: samples });
  await page.waitForTimeout(90);
  const fn = path.join(outdir, `${prefix}_${String(t).replace('.', 'p')}.png`);
  await page.locator('#film').screenshot({ path: fn, type: 'png' });
  console.log('shot', t, Date.now() - ts, 'ms', path.relative(ROOT, fn));
  const err2 = await page.evaluate(() => window.FILM_ERROR || null);
  if (err2) console.log('ERR:', err2.slice(0, 1000));
}
await browser.close(); server.close();
