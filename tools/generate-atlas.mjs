#!/usr/bin/env node
/**
 * THE LAST EQUATION — codex asset generator (one-command, offline after setup)
 * ===========================================================================
 *   node tools/generate-atlas.mjs                 # render MathJax + titles  ->  compose atlas + previews
 *   node tools/generate-atlas.mjs --force         # re-render every formula (ignore tex-hash cache)
 *   node tools/generate-atlas.mjs --stage compose # only re-run Python composition (uses cached PNGs)
 *   node tools/generate-atlas.mjs --stage render  # only render MathJax + title screenshots
 *
 * Inputs  : tools/atlas-sources.mjs, labs/codex/vendor/tex-svg-full.js (offline MathJax),
 *           assets/atlas/fonts/*.ttf (OFL, bundled locally).
 * Outputs : assets/atlas/formula_atlas_rg8.png (+ .raw), glyph_atlas_8x8_alpha.png,
 *           title_*_alpha.png, title_lockup_alpha.png, atlas_metadata.json, formula_index.json,
 *           labs/codex/out/* previews, labs/codex/build/* intermediates.
 *
 * Requires: Node 24, playwright-core (workspace node_modules), Microsoft Edge,
 *           bundled Python with Pillow + numpy.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SING = path.resolve(__dirname, '..');
const WORKSPACE = path.resolve(SING, '..');
const CODEX = path.join(SING, 'labs', 'codex');
const BUILD = path.join(CODEX, 'build');
const OUT = path.join(CODEX, 'out');
const ASSETS = path.join(SING, 'assets', 'atlas');
const EDGE = process.env.CODEX_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PYTHON = process.env.CODEX_PYTHON || 'C:/Users/王/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe';

const args = process.argv.slice(2);
const has = (...names) => names.some(n => args.includes(n));
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 && i + 1 < args.length ? args[i + 1] : dflt; };
const STAGE = opt('--stage', 'all');
const FORCE = has('--force');

for (const d of [BUILD, OUT, ASSETS, path.join(BUILD, 'formulas'), path.join(BUILD, 'heroes'), path.join(BUILD, 'glyphs'), path.join(BUILD, 'titles_raw'), path.join(BUILD, 'titles')]) {
  fs.mkdirSync(d, { recursive: true });
}

const log = (...a) => console.log('[codex]', ...a);
const sha = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
const safeId = id => String(id).replace(/[^A-Za-z0-9_.-]/g, '_');

/* ────────────────────────────────────────────────────────────────────────── */
async function importPlaywright() {
  const candidates = [
    path.join(WORKSPACE, 'node_modules', 'playwright-core', 'index.mjs'),
    path.join(WORKSPACE, 'node_modules', 'playwright-core', 'index.js'),
    path.join(SING, '.tmp', 'playwright-core', 'index.mjs'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      const m = await import(pathToFileURL(c).href);
      return m.chromium ? m : (m.default && m.default.chromium ? m.default : m);
    }
  }
  throw new Error('playwright-core not found (looked in workspace node_modules)');
}

function startServer() {
  const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2',
    '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8',
  };
  const server = http.createServer((req, res) => {
    try {
      const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let fp = path.normalize(path.join(SING, u));
      if (!fp.startsWith(SING)) { res.writeHead(403); res.end('forbidden'); return; }
      if (fs.existsSync(fp) && fs.statSync(fp).isDirectory()) fp = path.join(fp, 'index.html');
      if (!fs.existsSync(fp)) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found: ' + u); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(fp).pipe(res);
    } catch (e) { res.writeHead(500); res.end(String(e)); }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

/* ────────────────────────────────────────────────────────────────────────── */
async function renderStage(sources) {
  const { FORMULAS, FINE_ROWS, HEROES, GLYPHS, TITLES } = sources;
  const manifestPath = path.join(BUILD, 'render_manifest.json');
  let manifest = { formulas: {}, heroes: {}, glyphs: [], titles: {}, generatedAt: null };
  if (!FORCE && fs.existsSync(manifestPath)) {
    try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch { /* fresh */ }
  }
  if (!manifest.formulas) manifest.formulas = {};
  if (!manifest.heroes) manifest.heroes = {};
  if (!manifest.glyphs) manifest.glyphs = [];
  if (!manifest.titles) manifest.titles = {};

  const saveManifest = () => {
    manifest.generatedAt = new Date().toISOString();
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
  };

  const pageErrors = [];
  const { chromium } = await importPlaywright();
  const { server, port } = await startServer();
  log(`local http server on 127.0.0.1:${port}`);
  const browser = await chromium.launch({
    executablePath: EDGE, headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text'],
  });
  try {
    /* ── MathJax formulas + heroes + glyphs ── */
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', e => { pageErrors.push(String(e)); log('PAGE ERROR:', e.message); });
    page.on('console', m => { if (m.type() === 'error') { const t = m.text(); if (!/favicon|404/.test(t)) log('console.error:', t); } });
    await page.goto(`http://127.0.0.1:${port}/labs/codex/src/render.html`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => window.__codex && (window.__codex.ready || window.__codex.error), null, { timeout: 60000 });
    const st = await page.evaluate(() => window.__codex);
    if (!st.ready) throw new Error('MathJax failed to start: ' + st.error);
    log('MathJax ready (offline tex-svg-full)');

    // unique fine formulas in first-use order
    const ids = [];
    for (const row of FINE_ROWS) for (const it of row.items) if (it.f && !ids.includes(it.f)) ids.push(it.f);
    log(`fine formulas referenced: ${ids.length} unique / ${Object.keys(FORMULAS).length} in registry`);

    let t0 = Date.now(), rendered = 0, reused = 0;
    for (const id of ids) {
      const tex = FORMULAS[id];
      if (!tex) throw new Error('FINE row references missing formula id: ' + id);
      const hash = sha(tex);
      const rel = `labs/codex/build/formulas/${safeId(id)}.png`;
      const abs = path.join(SING, rel);
      const prev = manifest.formulas[id];
      if (!FORCE && prev && prev.hash === hash && fs.existsSync(abs)) { reused++; continue; }
      let r;
      try {
        r = await page.evaluate(([t, em]) => window.renderTex(t, { em, display: true, pad: 10 }), [tex, 220]);
      } catch (e) {
        throw new Error(`MathJax render failed for formula "${id}": ${e.message}`);
      }
      if (!r.bbox) throw new Error(`Empty render for formula "${id}"`);
      fs.writeFileSync(abs, Buffer.from(r.dataUrl.split(',')[1], 'base64'));
      manifest.formulas[id] = { file: rel, w: r.width, h: r.height, bbox: r.bbox, hash };
      rendered++;
      if (rendered % 25 === 0) { saveManifest(); log(`  fine ${rendered + reused}/${ids.length} (${((Date.now() - t0) / 1000).toFixed(1)}s)`); }
    }
    log(`fine formulas rendered ${rendered}, reused ${reused} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    saveManifest();

    // heroes (rendered at high resolution for the G plates)
    t0 = Date.now(); rendered = 0; reused = 0;
    for (let i = 0; i < HEROES.length; i++) {
      const h = HEROES[i];
      const hash = sha(h.tex);
      const rel = `labs/codex/build/heroes/hero_${safeId(h.plate)}.png`;
      const abs = path.join(SING, rel);
      const prev = manifest.heroes[h.plate];
      if (!FORCE && prev && prev.hash === hash && fs.existsSync(abs)) { reused++; continue; }
      let r;
      try {
        r = await page.evaluate(([t, em]) => window.renderTex(t, { em, display: true, pad: 18 }), [h.tex, 440]);
      } catch (e) {
        throw new Error(`MathJax render failed for hero "${h.plate}" (${h.label}): ${e.message}`);
      }
      if (!r.bbox) throw new Error(`Empty render for hero ${h.plate}`);
      fs.writeFileSync(abs, Buffer.from(r.dataUrl.split(',')[1], 'base64'));
      manifest.heroes[h.plate] = { file: rel, w: r.width, h: r.height, bbox: r.bbox, hash };
      rendered++;
    }
    log(`hero plates rendered ${rendered}, reused ${reused} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    manifest.heroes = Object.fromEntries(HEROES.map(h => [h.plate, manifest.heroes[h.plate]]).filter(([, v]) => v));
    saveManifest();

    // glyphs (64 x 512x512 alpha PNGs)
    t0 = Date.now(); rendered = 0; reused = 0;
    const oldGlyphs = new Map((manifest.glyphs || []).map(g => [g.i, g]));
    const newGlyphs = [];
    for (let i = 0; i < GLYPHS.length; i++) {
      const g = GLYPHS[i];
      const hash = sha(g.tex);
      const rel = `labs/codex/build/glyphs/g${String(i).padStart(2, '0')}.png`;
      const abs = path.join(SING, rel);
      const prev = oldGlyphs.get(i);
      if (!FORCE && prev && prev.hash === hash && fs.existsSync(abs)) { newGlyphs.push(prev); reused++; continue; }
      const r = await page.evaluate(([t, s]) => window.renderGlyph(t, s), [g.tex, 512]);
      fs.writeFileSync(abs, Buffer.from(r.dataUrl.split(',')[1], 'base64'));
      newGlyphs.push({ i, g: g.g, tex: g.tex, cls: g.cls, file: rel, hash });
      rendered++;
    }
    manifest.glyphs = newGlyphs;
    log(`glyphs rendered ${rendered}, reused ${reused} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    saveManifest();
    await ctx.close();

    /* ── Title typography (transparent screenshots at DPR 2) ── */
    const tctx = await browser.newContext({ viewport: { width: 3200, height: 700 }, deviceScaleFactor: 2 });
    const tpage = await tctx.newPage();
    tpage.on('pageerror', e => { pageErrors.push(String(e)); log('TITLE PAGE ERROR:', e.message); });
    await tpage.goto(`http://127.0.0.1:${port}/labs/codex/src/titles.html`, { waitUntil: 'load', timeout: 60000 });
    await tpage.waitForFunction(() => window.__titlesReady === true, null, { timeout: 30000 });
    const kinds = ['main_top', 'main_bottom', 'main', 'tagline', 'prologue', 'prologue_italic'];
    for (const kind of kinds) {
      const info = await tpage.evaluate(k => window.setTitle(k), kind);
      const box = await tpage.locator('#stage').boundingBox();
      const pad = 6;
      const clip = { x: Math.max(0, Math.floor(box.x - pad)), y: Math.max(0, Math.floor(box.y - pad)), width: Math.ceil(box.width + pad * 2), height: Math.ceil(box.height + pad * 2) };
      const rel = `labs/codex/build/titles_raw/${kind}.png`;
      const abs = path.join(SING, rel);
      await tpage.screenshot({ path: abs, omitBackground: true, clip, animations: 'disabled' });
      manifest.titles[kind] = { file: rel, text: info.text, style: info.style, cssW: info.w, cssH: info.h, dpr: 2, clip };
      log(`title "${kind}" -> ${rel} (${info.w}x${info.h} css @2x)`);
    }
    saveManifest();
    await tctx.close();
    if (pageErrors.length) log('page errors captured:', pageErrors.length);
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }
  log('render stage complete.');
}

/* ────────────────────────────────────────────────────────────────────────── */
function composeStage() {
  const script = path.join(CODEX, 'src', 'compose_atlas.py');
  log('running Python composer:', script);
  const r = spawnSync(PYTHON, [script], { stdio: 'inherit', cwd: SING, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error('compose_atlas.py failed with exit code ' + r.status);
}

/* ────────────────────────────────────────────────────────────────────────── */
async function main() {
  const t0 = Date.now();
  log(`stage=${STAGE} force=${FORCE}`);
  const sources = await import(pathToFileURL(path.join(__dirname, 'atlas-sources.mjs')).href);

  // Validate corpus before doing anything expensive.
  const missing = [];
  for (const [i, row] of sources.FINE_ROWS.entries()) for (const it of row.items) if (it.f && !(it.f in sources.FORMULAS)) missing.push(`row${i}:${it.f}`);
  if (missing.length) throw new Error('Missing formula ids: ' + missing.join(', '));
  if (sources.FINE_ROWS.length !== 64) throw new Error(`FINE_ROWS must be 64 rows, got ${sources.FINE_ROWS.length}`);
  if (sources.HEROES.length !== 8) throw new Error(`HEROES must be 8 plates, got ${sources.HEROES.length}`);
  if (sources.GLYPHS.length !== 64) throw new Error(`GLYPHS must be 64, got ${sources.GLYPHS.length}`);
  if (new Set(sources.GLYPHS.map(g => g.g)).size !== 64) throw new Error('GLYPHS names must be unique');

  const corpus = {
    meta: sources.META,
    titles: sources.TITLES,
    formulas: sources.FORMULAS,
    fineRows: sources.FINE_ROWS,
    heroes: sources.HEROES,
    glyphs: sources.GLYPHS,
    generatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(BUILD, 'corpus.json'), JSON.stringify(corpus, null, 1));
  log('corpus.json written');

  const doRender = STAGE === 'all' || STAGE === 'render';
  const doCompose = STAGE === 'all' || STAGE === 'compose' || STAGE === 'previews';
  if (doRender) await renderStage(sources);
  else log('skipping render stage (using cached labs/codex/build PNGs)');
  if (doCompose) composeStage();
  log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

main().catch(e => { console.error('[codex] FATAL:', e && e.stack || e); process.exit(1); });
