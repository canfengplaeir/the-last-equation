#!/usr/bin/env node
/**
 * THE LAST EQUATION — 4K capture + encoder benchmark (tools/pipeline-bench.mjs)
 * ============================================================================
 *
 * Measures, on the actual capture pipeline:
 *   1. 4K capture overhead (dry-run, 24 frames): render, gl.readPixels, HTTP
 *      roundtrip, sink — light shader (steps=4) vs heavy built-in test shader
 *      (steps=48, default).  Plus a 60-frame raw spool capture to disk.
 *   2. Encoder matrix on the 60 spooled 4K frames (2.0 s):
 *        libx264 slow   CRF 12/14/16/18
 *        libx264 medium CRF 12/14/16/18
 *        h264_nvenc p5  CQ 14/16/18, p7 CQ 16
 *        hevc_nvenc p5  CQ 16/18/20/22
 *        libx265 medium CRF 18
 *      The RGBA frames are converted ONCE to BT.709 yuv420p by the exact
 *      VIDEO_FILTER used by capture.mjs, then encoders are fed that raw YUV
 *      with matching input range tags (so ffmpeg inserts no second range
 *      conversion).  That removes the 33 MB/frame RGBA feed + swscale cost from
 *      the comparison; the produced bytes match the real from-frames path
 *      (same size and VMAF, verified).  Per config: ffmpeg wall time, encode
 *      fps, s/frame, output size + bitrate, ffprobe assertions, VMAF (against a
 *      lossless qp=0 reference produced from the same YUV).
 *   3. 1080p review encodes from the 4K lossless reference (lanczos), x264
 *      slow/medium CRF 16-20, VMAF vs a 1080p lossless reference.
 *   4. End-to-end browser → HTTP → ffmpeg runs with the recommended x264
 *      master setting and with h264_nvenc (full RGBA path, real capture),
 *      plus a from-frames reference encode (SHA-256 equivalence check) and
 *      frame-index barcode decode straight out of the finished MP4.
 *
 * Usage:
 *   node tools/pipeline-bench.mjs                    # full (~5-8 min)
 *   node tools/pipeline-bench.mjs --quick             # reduced matrix
 *   node tools/pipeline-bench.mjs --skip-capture      # reuse bench/frames60
 *   node tools/pipeline-bench.mjs --keep-frames       # keep the 2 GB spool
 *   node tools/pipeline-bench.mjs --skip-vmaf --no-1080 --no-direct
 *
 * Outputs: labs/pipeline/bench/results.json, bench/summary.md, bench/out/*.mp4,
 *          vmaf logs in bench/out/vmaf/.  Hand-written analysis:
 *          labs/pipeline/BENCHMARK.md.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {
  runCapture, inspectMedia, runTool, checkOutput, decodeBarcodeRaw, decodeBarcodeVideo,
  buildEncoderArgs, FFMPEG, PIPELINE_DIR, REVIEW_FILTER, VIDEO_FILTER,
} from './capture.mjs';

const BENCH_DIR = path.join(PIPELINE_DIR, 'bench');
const W = 3840, H = 2160, FPS = 30;
const YUV_BYTES = W * H * 3 / 2;

// ------------------------------------------------------------------ CLI
const argv = process.argv.slice(2);
const flags = new Set();
let frames = 60;
let outDirArg = null;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--frames') { frames = Number(argv[++i]); continue; }
  if (argv[i] === '--outdir') { outDirArg = argv[++i]; continue; }
  if (argv[i].startsWith('--')) flags.add(argv[i].slice(2));
}
const QUICK = flags.has('quick');
const SKIP_CAPTURE = flags.has('skip-capture');
const KEEP_FRAMES = flags.has('keep-frames');
const SKIP_VMAF = flags.has('skip-vmaf');
const NO_1080 = flags.has('no-1080');
const NO_DIRECT = flags.has('no-direct');
const OUT_DIR = outDirArg ? path.resolve(outDirArg) : path.join(BENCH_DIR, 'out');
const FRAMES_DIR = path.join(BENCH_DIR, `frames${frames}`);
const VMAF_DIR = path.join(OUT_DIR, 'vmaf');
const YUV_RAW = path.join(OUT_DIR, '_frames_bt709_yuv420p.raw');
const REF_4K = path.join(OUT_DIR, 'ref_lossless_4k.mp4');
const REF_1080 = path.join(OUT_DIR, 'ref_lossless_1080p.mp4');
const RESULTS_JSON = path.join(BENCH_DIR, 'results.json');
const SUMMARY_MD = path.join(BENCH_DIR, 'summary.md');
const DURATION = frames / FPS;

const pad6 = (n) => String(n).padStart(6, '0');
const f1 = (v, d = 1) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(d));
const nowStamp = () => new Date().toISOString();
const sha256File = async (file) => {
  const h = crypto.createHash('sha256');
  for await (const c of fs.createReadStream(file)) h.update(c);
  return h.digest('hex');
};
const log = (...a) => console.log(...a);

// ------------------------------------------------------------------ matrix
const MATRIX_FULL = [
  ...[12, 14, 16, 18].map((crf) => ({ id: `x264-slow-crf${crf}`, codec: 'libx264', preset: 'slow', crf })),
  ...[12, 14, 16, 18].map((crf) => ({ id: `x264-medium-crf${crf}`, codec: 'libx264', preset: 'medium', crf })),
  ...[14, 16, 18].map((crf) => ({ id: `h264nvenc-p5-cq${crf}`, codec: 'h264_nvenc', preset: 'p5', crf })),
  { id: 'h264nvenc-p7-cq16', codec: 'h264_nvenc', preset: 'p7', crf: 16 },
  ...[16, 18, 20, 22].map((crf) => ({ id: `hevcnvenc-p5-cq${crf}`, codec: 'hevc_nvenc', preset: 'p5', crf })),
  { id: 'x265-medium-crf18', codec: 'libx265', preset: 'medium', crf: 18 },
];
const MATRIX_QUICK = [
  { id: 'x264-slow-crf14', codec: 'libx264', preset: 'slow', crf: 14 },
  { id: 'x264-slow-crf16', codec: 'libx264', preset: 'slow', crf: 16 },
  { id: 'x264-medium-crf16', codec: 'libx264', preset: 'medium', crf: 16 },
  { id: 'h264nvenc-p5-cq16', codec: 'h264_nvenc', preset: 'p5', crf: 16 },
  { id: 'hevcnvenc-p5-cq18', codec: 'hevc_nvenc', preset: 'p5', crf: 18 },
];
const REVIEW_MATRIX = [
  { id: 'review-slow-crf16', preset: 'slow', crf: 16 },
  { id: 'review-slow-crf18', preset: 'slow', crf: 18 },
  { id: 'review-medium-crf18', preset: 'medium', crf: 18 },
  { id: 'review-medium-crf20', preset: 'medium', crf: 20 },
];

const codecKind = (codec) => (codec === 'hevc_nvenc' || codec === 'libx265' ? 'hevc' : 'h264');

// ------------------------------------------------------------------ helpers
async function concatRawFrames(dir, start, end, outFile) {
  const ws = fs.createWriteStream(outFile, { highWaterMark: 4 * 1024 * 1024 });
  ws.setMaxListeners(0);
  try {
    for (let i = start; i < end; i++) {
      await new Promise((resolve, reject) => {
        const rs = fs.createReadStream(path.join(dir, `frame_${pad6(i)}.rgba`), { highWaterMark: 4 * 1024 * 1024 });
        rs.on('error', reject);
        rs.on('end', resolve);
        rs.pipe(ws, { end: false });
      });
    }
    await new Promise((resolve, reject) => { ws.on('error', reject); ws.end(resolve); });
  } catch (e) {
    try { ws.destroy(); } catch {}
    throw e;
  }
}

/** Raw RGBA spool -> BT.709 yuv420p raw file, using the exact capture.mjs VIDEO_FILTER. */
async function buildYuvRaw() {
  const rgbaRaw = path.join(OUT_DIR, '_frames_rgba.raw');
  const t0 = performance.now();
  log(`[bench] converting ${frames} raw RGBA frames → BT.709 yuv420p (${(frames * YUV_BYTES / 1e6).toFixed(0)} MB) …`);
  await concatRawFrames(FRAMES_DIR, 0, frames, rgbaRaw);
  const r = await runTool(FFMPEG, [
    '-y', '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', rgbaRaw,
    '-vf', VIDEO_FILTER, '-f', 'rawvideo', '-pix_fmt', 'yuv420p', YUV_RAW,
  ], { timeoutMs: 10 * 60 * 1000 });
  await fsp.rm(rgbaRaw, { force: true }).catch(() => {});
  if (r.code !== 0) throw new Error(`RGBA→YUV conversion failed: ${(r.stderr || '').trim().slice(-2000)}`);
  const st = await fsp.stat(YUV_RAW);
  if (st.size !== frames * YUV_BYTES) throw new Error(`YUV raw is ${st.size} bytes, expected ${frames * YUV_BYTES}`);
  const sec = (performance.now() - t0) / 1000;
  log(`[bench] yuv raw ready in ${sec.toFixed(1)} s (incl. spool concat + swscale conversion)`);
  return { sec: +sec.toFixed(2), bytes: st.size };
}

function yuvInputArgs() {
  return [
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-r', String(FPS), '-i', YUV_RAW,
  ];
}
function outputColorArgs() {
  return ['-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv'];
}
function encodeYuvArgs(cfg, outPath) {
  return [
    '-y', '-hide_banner', '-loglevel', 'error', '-nostdin',
    ...yuvInputArgs(),
    ...buildEncoderArgs(cfg, { fps: FPS }),
    ...outputColorArgs(),
    '-frames:v', String(frames), '-an', '-movflags', '+faststart',
    '-video_track_timescale', String(FPS * 1000), '-metadata', 'title=THE LAST EQUATION',
    outPath,
  ];
}

async function buildLosslessRef() {
  const t0 = performance.now();
  log('[bench] building lossless 4K reference (qp=0) from the BT.709 YUV frames …');
  const r = await runTool(FFMPEG, [
    '-y', '-hide_banner', '-loglevel', 'error', '-nostdin',
    ...yuvInputArgs(),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0',
    ...outputColorArgs(),
    '-frames:v', String(frames), '-an', '-movflags', '+faststart',
    '-video_track_timescale', String(FPS * 1000), REF_4K,
  ], { timeoutMs: 15 * 60 * 1000 });
  if (r.code !== 0) throw new Error(`lossless reference encode failed: ${(r.stderr || '').trim().slice(-2000)}`);
  const info = await inspectMedia(REF_4K, { countFrames: true });
  if (info.frames !== frames) throw new Error(`lossless reference has ${info.frames} frames, expected ${frames}`);
  log(`[bench] reference ready: ${(info.size / 1e6).toFixed(1)} MB, ${frames} frames (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
  return info;
}

async function build1080Ref() {
  const r = await runTool(FFMPEG, [
    '-y', '-hide_banner', '-loglevel', 'error', '-nostdin', '-i', REF_4K,
    '-vf', REVIEW_FILTER,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0',
    ...outputColorArgs(),
    '-an', '-movflags', '+faststart', '-video_track_timescale', String(FPS * 1000), REF_1080,
  ], { timeoutMs: 10 * 60 * 1000 });
  if (r.code !== 0) throw new Error(`1080p lossless reference failed: ${(r.stderr || '').trim().slice(-2000)}`);
  const info = await inspectMedia(REF_1080, { countFrames: true });
  if (info.frames !== frames) throw new Error(`1080p reference has ${info.frames} frames, expected ${frames}`);
  return info;
}

async function measureVmaf(id, dist, ref) {
  if (SKIP_VMAF) return { mean: null, min: null, harmonic: null, skipped: true };
  const logName = `vmaf_${id}.json`;
  const t0 = performance.now();
  const r = await runTool(FFMPEG, [
    '-y', '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-i', dist, '-i', ref,
    '-lavfi', `[0:v][1:v]libvmaf=n_threads=16:log_fmt=json:log_path=${logName}`,
    '-f', 'null', '-',
  ], { timeoutMs: 20 * 60 * 1000, cwd: VMAF_DIR });
  if (r.code !== 0) throw new Error(`VMAF failed for ${id}: ${(r.stderr || '').trim().slice(-1500)}`);
  const j = JSON.parse(await fsp.readFile(path.join(VMAF_DIR, logName), 'utf8'));
  const m = j.pooled_metrics?.vmaf;
  if (!m) throw new Error(`VMAF log for ${id} has no pooled_metrics.vmaf`);
  return { mean: +m.mean.toFixed(3), min: +m.min.toFixed(3), max: +m.max.toFixed(3), harmonic: +m.harmonic_mean.toFixed(3), sec: +((performance.now() - t0) / 1000).toFixed(1) };
}

function reviewCommand({ src, out, preset, crf }) {
  const g = FPS * 2;
  return [
    '-y', '-hide_banner', '-loglevel', 'error', '-nostdin', '-i', src,
    '-vf', REVIEW_FILTER,
    '-c:v', 'libx264', '-preset', preset, '-crf', String(crf),
    '-profile:v', 'high', '-level:v', '4.1', '-g', String(g), '-keyint_min', String(g / 2), '-bf', '3', '-refs', '4',
    '-x264-params', `keyint=${g}:min-keyint=${g / 2}:bframes=3:ref=4:rc-lookahead=40:aq-mode=3:aq-strength=0.9:deblock=-1,-1`,
    ...outputColorArgs(), '-an', '-movflags', '+faststart',
    '-video_track_timescale', String(FPS * 1000), '-metadata', 'title=THE LAST EQUATION', out,
  ];
}

async function writeJsonAtomic(file, obj) {
  const tmp = file + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  await fsp.rename(tmp, file);
}

// ------------------------------------------------------------------ main
async function main() {
  await fsp.mkdir(OUT_DIR, { recursive: true });
  await fsp.mkdir(VMAF_DIR, { recursive: true });
  const startedAt = nowStamp();
  const tAll = performance.now();
  log(`[bench] ${W}x${H} · ${FPS} fps · ${frames} frames (${DURATION.toFixed(3)} s) · quick=${QUICK} skipCapture=${SKIP_CAPTURE} vmaf=${!SKIP_VMAF}`);

  // ---- host info
  const ffv = await runTool(FFMPEG, ['-hide_banner', '-version']);
  const host = {
    node: process.version, platform: `${os.platform()} ${os.release()}`,
    cpu: os.cpus()?.[0]?.model || 'unknown', cpuCount: os.cpus()?.length || null,
    memGB: +(os.totalmem() / 1e9).toFixed(1),
    ffmpeg: (ffv.stdout || '').split(/\r?\n/)[0] || '', gpu: null,
  };

  // ============================================================ 1) capture probes
  log('[bench] ── capture probes (dry-run, 24 frames, 4K)');
  const probeLightRep = await runCapture({ test: true, width: W, height: H, startFrame: 0, endFrame: 24, dryRun: true, query: 'steps=4', quiet: true, silent: true });
  const probeHeavyRep = await runCapture({ test: true, width: W, height: H, startFrame: 0, endFrame: 24, dryRun: true, quiet: true, silent: true });
  host.gpu = probeHeavyRep.gpu;
  const probes = {
    light: { label: 'light shader (steps=4)', ...probeLightRep.capture },
    heavy: { label: 'heavy shader (steps=48, default)', ...probeHeavyRep.capture },
  };
  for (const k of ['light', 'heavy']) {
    const p = probes[k];
    log(`[bench] ${k.padEnd(5)}: ${p.captureFps} fps · ${p.rgbaMBps} MB/s RGBA · render ${p.avgRenderMs} ms · readPixels ${p.avgReadPixelsMs} ms · roundtrip ${p.avgRoundtripMs} ms · sink ${p.avgSinkMs} ms`);
  }

  // ============================================================ 2) spool raw frames
  let dumpReport = null;
  let spoolReady = false;
  if (SKIP_CAPTURE) {
    try {
      const dm = JSON.parse(await fsp.readFile(path.join(FRAMES_DIR, 'capture.json'), 'utf8'));
      spoolReady = dm.frameCount === frames && dm.width === W && dm.height === H && fs.existsSync(path.join(FRAMES_DIR, `frame_${pad6(frames - 1)}.rgba`));
      if (spoolReady) {
        const prev = path.join(BENCH_DIR, 'capture-dump.json');
        if (fs.existsSync(prev)) dumpReport = JSON.parse(await fsp.readFile(prev, 'utf8'));
        log(`[bench] --skip-capture: reusing ${frames} frames in ${FRAMES_DIR}`);
      }
    } catch { spoolReady = false; }
    if (!spoolReady) throw new Error(`--skip-capture: no complete ${frames}-frame spool in ${FRAMES_DIR} (run without --skip-capture first)`);
  }
  if (!spoolReady) {
    log(`[bench] ── spooling ${frames} 4K frames to ${FRAMES_DIR} (${(frames * W * H * 4 / 1e9).toFixed(2)} GB) …`);
    await fsp.rm(FRAMES_DIR, { recursive: true, force: true });
    dumpReport = await runCapture({
      test: true, width: W, height: H, startFrame: 0, endFrame: frames, dumpFrames: FRAMES_DIR, noEncode: true,
      quiet: true, silent: true, report: path.join(BENCH_DIR, 'capture-dump.json'),
    });
  }
  const spoolCapture = dumpReport?.capture || null;
  if (spoolCapture) log(`[bench] spool: ${spoolCapture.captureFps} fps · ${spoolCapture.rgbaMBps} MB/s RGBA · render ${spoolCapture.avgRenderMs} ms · readPixels ${spoolCapture.avgReadPixelsMs} ms · roundtrip ${spoolCapture.avgRoundtripMs} ms · sink ${spoolCapture.avgSinkMs} ms`);
  const barcodeChecks = [];
  for (const f of [0, Math.floor(frames / 2), frames - 1]) {
    const got = decodeBarcodeRaw(path.join(FRAMES_DIR, `frame_${pad6(f)}.rgba`), W, H);
    barcodeChecks.push({ where: 'raw-spool', frame: f, decoded: got, ok: got === f });
  }
  if (barcodeChecks.some((c) => !c.ok)) throw new Error(`raw spool barcode mismatch: ${JSON.stringify(barcodeChecks)}`);
  log(`[bench] raw spool barcode: ${barcodeChecks.map((c) => `${c.frame}→${c.decoded}`).join(', ')} ✓`);

  // ============================================================ 3) YUV + lossless reference
  const yuvInfo = await buildYuvRaw();
  const refInfo4k = await buildLosslessRef();
  const refInfo1080 = NO_1080 ? null : await build1080Ref();

  // ============================================================ 4) encoder matrix
  const matrix = QUICK ? MATRIX_QUICK : MATRIX_FULL;
  log(`[bench] ── encoder matrix: ${matrix.length} configs · ${frames} frames · 4K · YUV-fed (BT.709 limited)`);
  const rows = [];
  for (const cfg of matrix) {
    const outPath = path.join(OUT_DIR, `${cfg.id}.mp4`);
    await fsp.rm(outPath, { force: true });
    const t0 = performance.now();
    const r = await runTool(FFMPEG, encodeYuvArgs(cfg, outPath), { timeoutMs: 20 * 60 * 1000 });
    const encSec = (performance.now() - t0) / 1000;
    if (r.code !== 0) throw new Error(`encode ${cfg.id} failed: ${(r.stderr || '').trim().slice(-2000)}`);
    const info = await inspectMedia(outPath, { countFrames: true });
    const problems = checkOutput(info, {
      codecKind: codecKind(cfg.codec), width: W, height: H, fps: FPS, frames,
      profile: codecKind(cfg.codec) === 'h264' ? 'High' : null,
      level: codecKind(cfg.codec) === 'h264' ? 51 : null, audio: false,
    });
    const vmaf = await measureVmaf(cfg.id, outPath, REF_4K);
    const row = {
      id: cfg.id, codec: cfg.codec, preset: cfg.preset, crf: cfg.crf,
      sizeBytes: info.size, sizeMB: +(info.size / 1e6).toFixed(2),
      bitrateMbps: +(info.size * 8 / DURATION / 1e6).toFixed(2),
      encodeSec: +encSec.toFixed(2), encodeFps: +(frames / encSec).toFixed(2),
      secPerFrame: +(encSec / frames).toFixed(3),
      outMBps: +((info.size / 1e6) / encSec).toFixed(2),
      vmaf: vmaf.mean, vmafMin: vmaf.min, vmafHarmonic: vmaf.harmonic,
      verified: problems.length === 0, problems,
      frames: info.frames, duration: info.format.duration, pixFmt: info.video?.pixFmt,
      profile: info.video?.profile, level: info.video?.level,
      color: [info.video?.colorPrimaries, info.video?.colorTransfer, info.video?.colorSpace, info.video?.colorRange].join('/'),
      faststart: info.faststart, output: outPath,
    };
    rows.push(row);
    log(`[bench] ${cfg.id.padEnd(22)} ${String(row.sizeMB).padStart(7)} MB  ${String(row.bitrateMbps).padStart(6)} Mbps  ${f1(row.encodeSec, 2).padStart(6)} s (${f1(row.encodeFps, 2)} fps, ${f1(row.secPerFrame, 3)} s/f)  VMAF ${row.vmaf == null ? '—' : row.vmaf.toFixed(2).padStart(6)}  ${row.verified ? '✓' : 'VERIFY FAIL: ' + row.problems.join('; ')}`);
    await writeJsonAtomic(RESULTS_JSON, buildResults({ startedAt, host, frames, probes, yuvInfo, spoolCapture, barcodeChecks, refInfo4k, refInfo1080, rows, review: [], direct: [], fromFramesRef: null, finished: false }));
  }

  // ============================================================ 5) 1080p review
  const reviewRows = [];
  if (!NO_1080) {
    log(`[bench] ── 1080p review matrix: ${REVIEW_MATRIX.length} configs`);
    for (const cfg of REVIEW_MATRIX) {
      const outPath = path.join(OUT_DIR, `${cfg.id}.mp4`);
      await fsp.rm(outPath, { force: true });
      const t0 = performance.now();
      const r = await runTool(FFMPEG, reviewCommand({ src: REF_4K, out: outPath, preset: cfg.preset, crf: cfg.crf }), { timeoutMs: 15 * 60 * 1000 });
      const sec = (performance.now() - t0) / 1000;
      if (r.code !== 0) throw new Error(`review encode ${cfg.id} failed: ${(r.stderr || '').trim().slice(-1500)}`);
      const info = await inspectMedia(outPath, { countFrames: true });
      const problems = checkOutput(info, { codecKind: 'h264', width: 1920, height: 1080, fps: FPS, frames, profile: 'High', level: 41, audio: false });
      const vmaf = await measureVmaf(`1080p-${cfg.id}`, outPath, REF_1080);
      const row = {
        id: cfg.id, preset: cfg.preset, crf: cfg.crf,
        sizeBytes: info.size, sizeMB: +(info.size / 1e6).toFixed(2),
        bitrateMbps: +(info.size * 8 / DURATION / 1e6).toFixed(2),
        encodeSec: +sec.toFixed(2), encodeFps: +(frames / sec).toFixed(1), secPerFrame: +(sec / frames).toFixed(4),
        vmaf: vmaf.mean, vmafMin: vmaf.min, vmafHarmonic: vmaf.harmonic,
        verified: problems.length === 0, problems, frames: info.frames, output: outPath,
        width: info.video?.width, height: info.video?.height, profile: info.video?.profile, level: info.video?.level,
      };
      reviewRows.push(row);
      log(`[bench] ${cfg.id.padEnd(22)} ${String(row.sizeMB).padStart(7)} MB  ${String(row.bitrateMbps).padStart(6)} Mbps  ${f1(row.encodeSec, 2).padStart(6)} s  VMAF ${row.vmaf == null ? '—' : row.vmaf.toFixed(2)}  ${row.verified ? '✓' : 'VERIFY FAIL: ' + row.problems.join('; ')}`);
    }
  }

  // ============================================================ 6) direct end-to-end runs
  const direct = [];
  let fromFramesRef = null;
  if (!NO_DIRECT) {
    log('[bench] ── direct end-to-end (browser → HTTP → ffmpeg) runs');
    const runs = [
      { id: 'direct-x264-slow-crf14', codec: 'libx264', preset: 'slow', crf: 14 },
      { id: 'direct-h264nvenc-p5-cq16', codec: 'h264_nvenc', preset: 'p5', crf: 16 },
    ];
    for (const d of runs) {
      const outPath = path.join(OUT_DIR, `${d.id}.mp4`);
      const workDir = path.join(OUT_DIR, `.parts_${d.id}`);
      await fsp.rm(workDir, { recursive: true, force: true });
      const t0 = performance.now();
      const rep = await runCapture({
        test: true, width: W, height: H, startFrame: 0, endFrame: frames, out: outPath,
        codec: d.codec, preset: d.preset, crf: d.crf, segment: '0', workDir, quiet: true, silent: true,
        report: path.join(OUT_DIR, `report_${d.id}.json`),
      });
      const wallSec = (performance.now() - t0) / 1000;
      const bc = [];
      for (const f of [0, Math.floor(frames / 2), frames - 1]) {
        const got = await decodeBarcodeVideo(outPath, f, W, H, path.join(OUT_DIR, `_probe_${d.id}`));
        bc.push({ frame: f, decoded: got, ok: got === f });
      }
      const out = rep.output;
      const row = {
        id: d.id, codec: d.codec, preset: d.preset, crf: d.crf,
        wallSec: +wallSec.toFixed(2), sizeMB: +(out.size / 1e6).toFixed(2),
        bitrateMbps: +(out.size * 8 / DURATION / 1e6).toFixed(2),
        capture: rep.capture, verified: rep.problems.length === 0, problems: rep.problems,
        barcode: bc, barcodeOk: bc.every((x) => x.ok), output: outPath,
        frames: out.frames, faststart: out.faststart,
      };
      direct.push(row);
      await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
      log(`[bench] ${d.id.padEnd(26)} wall ${row.wallSec} s · ${row.sizeMB} MB · barcode ${row.barcodeOk ? '✓ ' + bc.map((x) => x.decoded).join(',') : 'FAIL ' + JSON.stringify(bc)} · verify ${row.verified ? '✓' : 'FAIL'}`);
    }

    // from-frames harness path, same config as direct-x264-slow-crf14 (byte-equivalence check)
    log('[bench] ── from-frames harness path check (x264 slow CRF 14, 60 frames)');
    const ffOut = path.join(OUT_DIR, 'fromframes-x264-slow-crf14.mp4');
    const ffWork = path.join(OUT_DIR, '.parts_fromframes');
    await fsp.rm(ffWork, { recursive: true, force: true });
    const t0 = performance.now();
    const repFF = await runCapture({
      fromFrames: FRAMES_DIR, out: ffOut, codec: 'libx264', preset: 'slow', crf: 14, segment: '0',
      workDir: ffWork, quiet: true, silent: true, report: path.join(OUT_DIR, 'report_fromframes.json'),
    });
    const ffWall = (performance.now() - t0) / 1000;
    await fsp.rm(ffWork, { recursive: true, force: true }).catch(() => {});
    const dir = direct.find((x) => x.id === 'direct-x264-slow-crf14');
    let sameSha = null;
    if (dir && fs.existsSync(dir.output)) sameSha = (await sha256File(ffOut)) === (await sha256File(dir.output));
    fromFramesRef = {
      id: 'fromframes-x264-slow-crf14', wallSec: +ffWall.toFixed(2), sizeBytes: repFF.output.size,
      sizeMB: +(repFF.output.size / 1e6).toFixed(2), verified: repFF.problems.length === 0,
      problems: repFF.problems, identicallyDecodableAsDirect: null,
      identicalBytesToDirect: sameSha, encodeSec: repFF.segments?.[0]?.encodeSec ?? null,
      output: ffOut, note: 'full harness path: raw RGBA frames → ffmpeg stdin → filters → x264',
    };
    log(`[bench] from-frames: ${fromFramesRef.sizeMB} MB in ${fromFramesRef.wallSec} s · verify ${fromFramesRef.verified ? '✓' : 'FAIL'} · byte-identical to direct capture: ${sameSha}`);
  }

  // ============================================================ 7) results
  const results = buildResults({ startedAt, host, frames, probes, yuvInfo, spoolCapture, barcodeChecks, refInfo4k, refInfo1080, rows, review: reviewRows, direct, fromFramesRef, finished: true, wallSec: +((performance.now() - tAll) / 1000).toFixed(1) });
  await writeJsonAtomic(RESULTS_JSON, results);
  await fsp.writeFile(SUMMARY_MD, renderSummaryMarkdown(results), 'utf8');

  await fsp.rm(YUV_RAW, { force: true }).catch(() => {});
  if (!KEEP_FRAMES) {
    await fsp.rm(FRAMES_DIR, { recursive: true, force: true }).catch(() => {});
    log(`[bench] removed raw spool ${FRAMES_DIR} (use --keep-frames to keep it)`);
  }
  log(`[bench] results → ${RESULTS_JSON}`);
  log(`[bench] summary → ${SUMMARY_MD}`);
  log(`[bench] total wall: ${((performance.now() - tAll) / 1000).toFixed(1)} s`);
}

function buildResults({ startedAt, host, frames, probes, yuvInfo, spoolCapture, barcodeChecks, refInfo4k, refInfo1080, rows, review, direct, fromFramesRef, finished, wallSec }) {
  return {
    tool: 'pipeline-bench.mjs', generatedAt: nowStamp(), startedAt, finished,
    width: W, height: H, fps: FPS, frames, durationSec: DURATION,
    host,
    probes,
    spool: { dir: FRAMES_DIR, bytesPerFrame: W * H * 4, capture: spoolCapture, barcodeChecks },
    yuv: yuvInfo,
    references: {
      lossless4k: refInfo4k ? { file: REF_4K, sizeBytes: refInfo4k.size, frames: refInfo4k.frames } : null,
      lossless1080p: refInfo1080 ? { file: REF_1080, sizeBytes: refInfo1080.size, frames: refInfo1080.frames } : null,
    },
    encoderMatrix: rows, reviewMatrix: review, directRuns: direct, fromFramesRef,
    quick: QUICK, skipVmaf: SKIP_VMAF, wallSec: wallSec ?? null,
  };
}

function renderSummaryMarkdown(r) {
  const L = [];
  L.push(`# Pipeline benchmark — raw results (${r.finished ? 'complete' : 'partial'})`);
  L.push('');
  L.push(`Generated ${r.generatedAt} by tools/pipeline-bench.mjs · ${r.width}×${r.height} · ${r.fps} fps · ${r.frames} frames (${r.durationSec.toFixed(3)} s)`);
  L.push('');
  L.push(`GPU: ${r.host.gpu || '?'} · CPU: ${r.host.cpu} (${r.host.cpuCount} threads) · RAM ${r.host.memGB} GB · ${r.host.ffmpeg}`);
  L.push('');
  L.push('## Capture probes (dry-run, 24 frames, 4K, 33.18 MB/frame)');
  L.push('');
  L.push('| probe | fps | RGBA MB/s | render ms | readPixels ms | roundtrip ms | sink ms | transfer ms |');
  L.push('|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const k of ['light', 'heavy']) {
    const p = r.probes?.[k]; if (!p) continue;
    L.push(`| ${p.label} | ${p.captureFps} | ${p.rgbaMBps} | ${p.avgRenderMs} | ${p.avgReadPixelsMs} | ${p.avgRoundtripMs} | ${p.avgSinkMs} | ${p.avgTransferMs} |`);
  }
  if (r.spool?.capture) {
    const p = r.spool.capture;
    L.push(`| spool dump (${r.frames} frames, disk write) | ${p.captureFps} | ${p.rgbaMBps} | ${p.avgRenderMs} | ${p.avgReadPixelsMs} | ${p.avgRoundtripMs} | ${p.avgSinkMs} | ${p.avgTransferMs} |`);
  }
  L.push('');
  L.push('## Encoder matrix (4K, 60 frames fed as BT.709 yuv420p raw; ffmpeg-only wall time)');
  L.push('');
  L.push('| id | codec | preset | CRF/CQ | size MB | Mbps | encode s | enc fps | s/frame | out MB/s | VMAF mean | VMAF min | verify |');
  L.push('|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|');
  for (const x of r.encoderMatrix || []) {
    L.push(`| ${x.id} | ${x.codec} | ${x.preset} | ${x.crf} | ${x.sizeMB} | ${x.bitrateMbps} | ${x.encodeSec} | ${x.encodeFps} | ${x.secPerFrame} | ${x.outMBps} | ${x.vmaf ?? '—'} | ${x.vmafMin ?? '—'} | ${x.verified ? 'PASS' : 'FAIL: ' + x.problems.join('; ')} |`);
  }
  L.push('');
  if (r.reviewMatrix?.length) {
    L.push('## 1080p review matrix (from 4K lossless reference, lanczos + BT.709)');
    L.push('');
    L.push('| id | preset | CRF | size MB | Mbps | encode s | VMAF mean | verify |');
    L.push('|---|---|---:|---:|---:|---:|---:|---|');
    for (const x of r.reviewMatrix) L.push(`| ${x.id} | ${x.preset} | ${x.crf} | ${x.sizeMB} | ${x.bitrateMbps} | ${x.encodeSec} | ${x.vmaf ?? '—'} | ${x.verified ? 'PASS' : 'FAIL'} |`);
    L.push('');
  }
  if (r.directRuns?.length) {
    L.push('## Direct end-to-end runs (browser → HTTP → ffmpeg, full RGBA path)');
    L.push('');
    L.push('| id | wall s | size MB | Mbps | capture fps | readPixels ms | roundtrip ms | sink ms | barcode | verify |');
    L.push('|---|---:|---:|---:|---:|---:|---:|---:|---|---|');
    for (const x of r.directRuns) {
      L.push(`| ${x.id} | ${x.wallSec} | ${x.sizeMB} | ${x.bitrateMbps} | ${x.capture?.captureFps ?? '—'} | ${x.capture?.avgReadPixelsMs ?? '—'} | ${x.capture?.avgRoundtripMs ?? '—'} | ${x.capture?.avgSinkMs ?? '—'} | ${x.barcodeOk ? 'PASS' : 'FAIL'} | ${x.verified ? 'PASS' : 'FAIL'} |`);
    }
    L.push('');
    if (r.fromFramesRef) {
      L.push(`from-frames path: ${r.fromFramesRef.sizeMB} MB, ${r.fromFramesRef.wallSec} s wall, verify ${r.fromFramesRef.verified ? 'PASS' : 'FAIL'}, byte-identical to direct capture: ${r.fromFramesRef.identicalBytesToDirect}`);
      L.push('');
    }
  }
  return L.join('\n') + '\n';
}

main().catch((e) => {
  console.error('\n[bench] ERROR: ' + (e?.stack || e));
  process.exitCode = 1;
});
