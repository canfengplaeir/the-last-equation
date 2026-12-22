#!/usr/bin/env node
/**
 * THE LAST EQUATION — headless 4K capture harness
 * ============================================================================
 *
 * Renders a WebGL2 film page frame-by-frame in headless Edge (Playwright-core),
 * reads the canvas back with gl.readPixels (RGBA, bottom-up), POSTs each raw
 * frame over local HTTP to this Node process, and streams the bytes straight
 * into ffmpeg (rawvideo -> vflip -> BT.709 yuv420p -> H.264/HEVC).  Nothing is
 * ever base64-encoded and no more than one frame (~33 MB at 4K) is held in RAM.
 *
 * App contract (see also labs/pipeline/README.md):
 *   - <canvas id="film"> fixed at FILM.width x FILM.height (3840x2160 for the master)
 *   - window.FILM = {
 *       duration: 15, width: 3840, height: 2160, fps: 30,
 *       ready: Promise,                 // resolves when shaders/assets are ready
 *       renderAt(t)                     // draws the final frame for time t (seconds)
 *     }
 *   - `await FILM.ready` first.  `renderAt(t)` may be sync or return a Promise.
 *     It must draw the final composited frame into the canvas' default
 *     framebuffer.  preserveDrawingBuffer may be false: the harness calls
 *     readPixels synchronously in the same JS task right after renderAt(t)
 *     (awaiting only microtasks), clears scissor/discard/pack state, binds
 *     FRAMEBUFFER=null and reads BACK.
 *
 * CLI: `node tools/capture.mjs --help`
 * Owned by: pipeline agent.  Only writes where the user asks (--out, --work-dir,
 * --dump-frames, --report, --review-out).
 */

import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { once } from 'node:events';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SINGULARITY_ROOT = path.resolve(__dirname, '..');
export const PIPELINE_DIR = path.join(SINGULARITY_ROOT, 'labs', 'pipeline');
export const TEST_PAGE = path.join(PIPELINE_DIR, 'test.html');
export const VERSION = '1.0.0';

export const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
export const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';
const DEFAULT_EDGE = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const DEFAULT_VIEWPORT = '1280x720';
const DEFAULT_TITLE = 'THE LAST EQUATION';
export const VIDEO_FILTER =
  'vflip,scale=out_color_matrix=bt709:out_range=limited:flags=accurate_rnd+full_chroma_int,' +
  'format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=limited';
export const REVIEW_FILTER =
  'scale=1920:1080:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p,' +
  'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=limited';

const DEFAULT_CODEC = 'libx264';
const CODECS = ['libx264', 'h264_nvenc', 'hevc_nvenc', 'libx265'];
const CODEC_PRESETS = { libx264: 'slow', h264_nvenc: 'p5', hevc_nvenc: 'p5', libx265: 'medium' };
const CODEC_DEFAULT_CRF = { libx264: 14, h264_nvenc: 16, hevc_nvenc: 18, libx265: 18 };

// ============================================================================
// Small utilities
// ============================================================================
class CaptureError extends Error {
  constructor(message, exitCode = 1) { super(message); this.name = 'CaptureError'; this.exitCode = exitCode; }
}
const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const existsDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const ensureDir = async (p) => { await fsp.mkdir(p, { recursive: true }); };
const nowStamp = () => new Date().toISOString();
const fmtBytes = (n) => {
  if (n == null) return '—';
  if (n >= 1e9) return (n / 1e9).toFixed(2) + ' GB';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + ' MB';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + ' kB';
  return n + ' B';
};
const fmtSecs = (s) => {
  if (!Number.isFinite(s)) return '—';
  if (s < 60) return s.toFixed(2) + ' s';
  return Math.floor(s / 60) + 'm ' + (s % 60).toFixed(1) + 's';
};
const fmtClock = (s) => {
  if (!Number.isFinite(s) || s < 0) return '—';
  const m = Math.floor(s / 60), ss = Math.floor(s % 60);
  return String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
};
const sha16 = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round = (v, d = 2) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
const pad = (n, len) => String(n).padStart(len, '0');

async function writeJsonAtomic(file, obj) {
  const tmp = file + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  await fsp.rename(tmp, file);
}

function makeLogger(quiet = false) {
  // `quiet` suppresses progress chatter only; summaries and errors are always printed.
  return {
    info: (...a) => { if (!quiet) console.log(...a); },
    always: (...a) => console.log(...a),
    warn: (...a) => console.warn(...a),
    error: (...a) => console.error(...a),
  };
}

function parseArgs(argv) {
  const BOOL = new Set([
    'test', 'selftest', 'resume', 'cleanup', 'no-encode', 'dry-run', 'quiet', 'help',
    'no-verify', 'allow-overrun', 'review', 'no-audio', 'allow-zero', 'silent',
  ]);
  const out = { _: [] };
  const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--') { out._.push(...argv.slice(i + 1)); break; }
    if (!tok.startsWith('--')) { out._.push(tok); continue; }
    let key, val;
    const eq = tok.indexOf('=');
    if (eq >= 0) { key = tok.slice(2, eq); val = tok.slice(eq + 1); } else { key = tok.slice(2); }
    if (BOOL.has(key)) {
      if (val === undefined) out[camel(key)] = true;
      else out[camel(key)] = !(val === 'false' || val === '0' || val === 'no');
      continue;
    }
    if (val === undefined) {
      val = argv[++i];
      if (val === undefined) throw new CaptureError(`missing value for --${key}`, 2);
    }
    out[camel(key)] = val;
  }
  return out;
}

const HELP = `
THE LAST EQUATION — headless 4K capture harness (capture.mjs v${VERSION})

USAGE
  node tools/capture.mjs --app <film.html|dir> --out <master.mp4> [options]
  node tools/capture.mjs --test --out labs/pipeline/out/test.mp4 --duration 3
  node tools/capture.mjs --from-frames <dump-dir> --out <file.mp4> [encoder options]
  node tools/capture.mjs --selftest
  node tools/capture.mjs --help

INPUT / OUTPUT
  --app <path>             Film page or directory with index.html (default: src/index.html).
  --test                   Use the built-in WebGL2 test film (labs/pipeline/test.html).
                           Defaults to a 3.0 s clip; pass --duration 15 for the full test reel.
  --root <dir>             Static HTTP root (default: auto; for src/index.html -> project root).
  --out <file.mp4>         Output MP4. Defaults: app -> out/THE_LAST_EQUATION_4K_master.mp4,
                           --test -> labs/pipeline/out/test.mp4. Required with --from-frames.
  --audio <file|auto|none> Mux audio: AAC 320k, 48 kHz stereo, trimmed to the video range.
                           "auto" looks for audio/soundtrack_master.wav (skips with a warning if absent).
  --audio-bitrate <rate>   AAC bitrate (default 320k).
  --width <px> --height <px>  Expected film size. Default: canvas/FILM size (3840x2160).
                           The built-in test page honours ?w=&h=; a fixed-size app must match.
  --fps <n>                Frame rate (default: FILM.fps or 30).
  --duration <sec>         Length from --start (default: FILM.duration; --test: 3 s).
  --start <sec> --end <sec>  Sub-range in seconds, end exclusive.
  --start-frame <n> --end-frame <n>  Sub-range in exact frame indices, end exclusive
                           (take precedence over --start/--end/--duration).

CAPTURE / RESUME
  --segment <N|Nf|Ns>      Frames (bare / Nf) or seconds (Ns) per resumable segment.
                           Default 90 frames = 3 s. "0"/"off" = one pass.
  --resume                 Reuse completed segments in the work dir (validated by ffprobe and a
                           config + source fingerprint). Re-captures invalid/missing ones.
  --work-dir <dir>         Segment work dir (default: <out>.parts).
  --cleanup                Remove the work dir after a successful export.
  --dump-frames <dir>      Also write raw RGBA frames (frame_000000.rgba, bottom-up) + capture.json
                           for the full-range fallback ("final frame-dump").
  --from-frames <dir>      Skip the browser/GPU: encode an existing --dump-frames directory.
  --no-encode              Capture raw frames only (requires --dump-frames); no ffmpeg.
  --dry-run                Run the render/readPixels/HTTP loop but discard frames (throughput probe).
  --query <a=b&c=d>        Extra query string appended to the page URL (e.g. "steps=8").
  --viewport <WxH>         Browser viewport (default 1280x720; canvas backing store is unaffected).

ENCODER
  --codec <name>           libx264 (default) | h264_nvenc | hevc_nvenc | libx265
  --preset <name>          x264: slow/medium/... (default slow); NVENC: p1..p7 (default p5)
  --crf <n>                Quality (x264 CRF / NVENC CQ). Defaults: x264 14, nvenc 16/18.
  --tune <name>            x264 tune (e.g. film, grain); NVENC default hq.
  --keyint <n>             GOP size in frames (default fps*2 = 60).
  --x264-params <k=v:...>  Extra x264 parameters appended to the built-in set.
  --title <text>           MP4 title metadata (default "THE LAST EQUATION").

REVIEW / REPORT
  --review                 Also transcode a 1080p review copy: <out>_1080p.mp4
  --review-out <file.mp4>  Explicit review path (implies --review)
  --review-crf <n>         Review CRF (default 18)   --review-preset <name> (default slow)
  --report <file.json>     Write a JSON capture/encode report (also saved in the work dir).
  --no-verify              Skip post-export ffprobe assertions (not recommended for a master).
  --quiet                  Suppress progress lines (summary/errors still printed).

MISCELLANEOUS
  --edge <exe>             msedge.exe path (default: $EDGE_PATH or standard install path).
  --allow-overrun          Allow --end/--duration beyond FILM.duration.
  --selftest               Automated end-to-end smoke test (transport, encode, segments/resume,
                           frame-dump fallback, audio mux, barcode/order decode, probes).
  --help                   This text.

EXAMPLES
  # 3 s 4K pipeline test through the built-in shader (real browser -> ffmpeg, x264 slow CRF 14)
  node tools/capture.mjs --test --duration 3 --out labs/pipeline/out/test_3s.mp4

  # final 15 s master with audio, 5 x 3 s resumable segments, 1080p review copy + report
  node tools/capture.mjs --app src/index.html --audio auto \\
    --out out/THE_LAST_EQUATION_4K_master.mp4 --review --report out/capture-report.json

  # crash happened after 2 segments? resume the same command with --resume (same work dir)
  node tools/capture.mjs --app src/index.html --audio auto \\
    --out out/THE_LAST_EQUATION_4K_master.mp4 --review --resume

  # frame-dump fallback: dump raw frames, then encode later (re-try any CRF without re-rendering)
  node tools/capture.mjs --app src/index.html --dump-frames out/frames_rgba --no-encode
  node tools/capture.mjs --from-frames out/frames_rgba --out out/master.mp4 --crf 14
`;

// ============================================================================
// Encoder command construction
// ============================================================================
export function resolveEncoderConfig(opts, fps = 30) {
  const codec = String(opts.codec || DEFAULT_CODEC).toLowerCase();
  if (!CODECS.includes(codec)) throw new CaptureError(`unknown --codec "${codec}" (expected ${CODECS.join(' | ')})`, 2);
  const preset = opts.preset != null ? String(opts.preset) : CODEC_PRESETS[codec];
  const crf = opts.crf != null ? Number(opts.crf) : CODEC_DEFAULT_CRF[codec];
  if (!Number.isFinite(crf)) throw new CaptureError(`invalid --crf "${opts.crf}"`, 2);
  const keyint = opts.keyint != null ? Math.max(1, Math.round(Number(opts.keyint))) : Math.max(1, Math.round(fps * 2));
  return {
    codec, preset, crf, keyint,
    tune: opts.tune != null ? String(opts.tune) : null,
    x264Params: opts.x264Params != null ? String(opts.x264Params) : null,
    tuneSet: opts.tune != null,
  };
}

/**
 * Codec-specific arguments for the "film" quality preset.  Exported so
 * pipeline-bench.mjs can reuse exactly the same command lines.
 * cfg: {codec, preset, crf, tune, keyint, x264Params}
 */
export function buildEncoderArgs(cfg, { fps = 30, keyint } = {}) {
  const codec = cfg.codec || DEFAULT_CODEC;
  const preset = cfg.preset || CODEC_PRESETS[codec] || 'medium';
  const crf = cfg.crf ?? CODEC_DEFAULT_CRF[codec] ?? 14;
  const g = keyint ?? cfg.keyint ?? Math.max(1, Math.round(fps * 2));
  const minKey = Math.max(1, Math.round(g / 2));

  if (codec === 'libx264') {
    const xp = [
      `keyint=${g}`, `min-keyint=${minKey}`, 'bframes=3', 'ref=4', 'rc-lookahead=40',
      'aq-mode=3', 'aq-strength=0.9', 'deblock=-1,-1',
    ];
    if (cfg.x264Params) xp.push(cfg.x264Params);
    const a = [
      '-c:v', 'libx264', '-preset', String(preset), '-crf', String(crf),
      '-profile:v', 'high', '-level:v', '5.1',
      '-g', String(g), '-keyint_min', String(minKey), '-bf', '3', '-refs', '4',
      '-x264-params', xp.join(':'),
    ];
    if (cfg.tune) a.push('-tune', String(cfg.tune));
    return a;
  }
  if (codec === 'h264_nvenc') {
    const a = [
      '-c:v', 'h264_nvenc', '-preset', String(preset), '-tune', cfg.tune || 'hq',
      '-rc', 'vbr', '-cq', String(crf), '-b:v', '0',
      '-profile:v', 'high', '-level', '5.1',
      '-g', String(g), '-bf', '3', '-rc-lookahead', '32',
      '-spatial-aq', '1', '-temporal-aq', '1', '-multipass', 'qres',
    ];
    return a;
  }
  if (codec === 'hevc_nvenc') {
    return [
      '-c:v', 'hevc_nvenc', '-preset', String(preset), '-tune', cfg.tune || 'hq',
      '-rc', 'vbr', '-cq', String(crf), '-b:v', '0',
      '-profile:v', 'main',
      '-g', String(g), '-bf', '3', '-rc-lookahead', '32',
      '-spatial-aq', '1', '-temporal-aq', '1', '-multipass', 'qres',
      '-tag:v', 'hvc1',
    ];
  }
  if (codec === 'libx265') {
    const xp = [
      `keyint=${g}`, `min-keyint=${minKey}`, 'bframes=3', 'rc-lookahead=40', 'aq-mode=3', 'log-level=error',
    ];
    if (cfg.x264Params) xp.push(cfg.x264Params);
    const a = [
      '-c:v', 'libx265', '-preset', String(preset), '-crf', String(crf),
      '-tag:v', 'hvc1', '-x265-params', xp.join(':'),
    ];
    if (cfg.tune) a.push('-tune', String(cfg.tune));
    return a;
  }
  throw new CaptureError(`unknown codec "${codec}"`, 2);
}

/** Full ffmpeg argv for one rawvideo (RGBA, bottom-up, pipe:0) -> encode pass. */
export function buildEncodeArgs(cfg, { width, height, fps, frames, outPath, title = DEFAULT_TITLE }) {
  return [
    '-y', '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(fps), '-i', 'pipe:0',
    '-vf', VIDEO_FILTER,
    ...buildEncoderArgs(cfg, { fps }),
    '-pix_fmt', 'yuv420p',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
    '-frames:v', String(frames),
    '-an', '-movflags', '+faststart',
    '-video_track_timescale', String(Math.round(fps * 1000)),
    '-metadata', `title=${title}`,
    outPath,
  ];
}

// ============================================================================
// Process / probe helpers
// ============================================================================
export function runTool(exe, args, { timeoutMs = 0, cwd } = {}) {
  return new Promise((resolve, reject) => {
    let p;
    try {
      p = spawn(exe, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...(cwd ? { cwd } : {}) });
    } catch (e) { reject(e); return; }
    let stdout = '', stderr = '';
    let timer = null;
    if (timeoutMs > 0) timer = setTimeout(() => { try { p.kill(); } catch {} }, timeoutMs);
    p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('error', (e) => { if (timer) clearTimeout(timer); reject(e); });
    p.on('close', (code, signal) => { if (timer) clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
  });
}

/** ffmpeg process fed raw frames over stdin with real backpressure. */
class EncoderProc {
  constructor(args, label = 'ffmpeg') {
    this.label = label;
    this.args = args;
    this.stderr = '';
    this.dead = false;
    this.deadError = null;
    this.exited = null;
    this.proc = spawn(FFMPEG, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    this.proc.stderr.setEncoding('utf8');
    this.proc.stderr.on('data', (d) => { this.stderr = (this.stderr + d).slice(-24000); });
    this.proc.stdin.on('error', (e) => { this.dead = true; if (!this.deadError) this.deadError = e; });
    this.exited = new Promise((resolve) => {
      let settled = false;
      const fin = (r) => { if (settled) return; settled = true; this.dead = true; if (!this.deadError && r.code !== 0) this.deadError = new Error(`ffmpeg exited with code ${r.code}`); resolve(r); };
      this.proc.on('error', (e) => fin({ code: -1, signal: null, error: e }));
      this.proc.on('close', (code, signal) => fin({ code, signal }));
    });
  }

  /** Write one chunk; resolves immediately if buffered, otherwise waits for 'drain'. */
  async write(chunk) {
    if (this.dead) throw this.deadError || new Error('ffmpeg process has already exited');
    const stdin = this.proc.stdin;
    await new Promise((resolve, reject) => {
      let settled = false;
      const done = (err) => {
        if (settled) return; settled = true;
        stdin.off('drain', onDrain); stdin.off('close', onClose);
        err ? reject(err) : resolve();
      };
      const onDrain = () => done();
      const onClose = () => done(new Error('ffmpeg stdin closed before all frames were written'));
      stdin.once('drain', onDrain);
      stdin.once('close', onClose);
      let ok;
      try { ok = stdin.write(chunk); } catch (e) { done(e); return; }
      if (ok) done();
    });
  }

  endInput() { try { this.proc.stdin.end(); } catch {} }
  kill() { try { this.proc.kill(); } catch {} }
}

async function readTopLevelAtoms(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const st = await fh.stat();
    const atoms = [];
    const hdr = Buffer.alloc(16);
    let off = 0;
    while (off + 8 <= st.size && atoms.length < 64) {
      const { bytesRead } = await fh.read(hdr, 0, 16, off);
      if (bytesRead < 8) break;
      let size = hdr.readUInt32BE(0);
      const type = hdr.toString('latin1', 4, 8);
      let headerLen = 8;
      if (size === 1) {
        if (bytesRead < 16) break;
        size = Number(hdr.readBigUInt64BE(8)); headerLen = 16;
      } else if (size === 0) {
        size = st.size - off;
      }
      if (!Number.isFinite(size) || size < headerLen) break;
      atoms.push({ type, offset: off, size });
      off += size;
    }
    return atoms;
  } finally { await fh.close(); }
}

function numOrNull(v) { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; }
function rateToNum(s) {
  if (!s) return null;
  const m = String(s).match(/^(\d+)\s*\/\s*(\d+)$/);
  if (m) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : null;
  const n = Number(s); return Number.isFinite(n) ? n : null;
}

/**
 * ffprobe a media file and normalise the interesting fields + faststart check.
 * countFrames=true decodes every frame for an authoritative frame count.
 */
export async function inspectMedia(file, { countFrames = false } = {}) {
  const args = ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams'];
  if (countFrames) args.push('-count_frames');
  args.push(file);
  const r = await runTool(FFPROBE, args, { timeoutMs: 15 * 60 * 1000 });
  if (r.code !== 0) throw new CaptureError(`ffprobe failed for ${file}:\n${(r.stderr || '').trim().slice(-3000)}`);
  let j;
  try { j = JSON.parse(r.stdout); } catch (e) { throw new CaptureError(`ffprobe returned invalid JSON for ${file}: ${e.message}`); }
  const vs = (j.streams || []).find((s) => s.codec_type === 'video') || null;
  const as = (j.streams || []).find((s) => s.codec_type === 'audio') || null;
  let atoms = [];
  let faststart = null;
  try {
    atoms = await readTopLevelAtoms(file);
    const mi = atoms.findIndex((a) => a.type === 'moov');
    const di = atoms.findIndex((a) => a.type === 'mdat');
    faststart = mi >= 0 && di >= 0 ? mi < di : null;
  } catch { /* not fatal */ }
  const st = await fsp.stat(file);
  const video = vs ? {
    codec: vs.codec_name, profile: vs.profile || null, level: numOrNull(vs.level),
    width: numOrNull(vs.width), height: numOrNull(vs.height), pixFmt: vs.pix_fmt || null,
    rFrameRate: vs.r_frame_rate || null, avgFrameRate: vs.avg_frame_rate || null,
    rFps: rateToNum(vs.r_frame_rate), avgFps: rateToNum(vs.avg_frame_rate),
    nbFrames: numOrNull(vs.nb_frames), nbReadFrames: numOrNull(vs.nb_read_frames),
    duration: numOrNull(vs.duration), bitRate: numOrNull(vs.bit_rate),
    colorRange: vs.color_range || null, colorSpace: vs.color_space || null,
    colorTransfer: vs.color_transfer || null, colorPrimaries: vs.color_primaries || null,
    hasBFrames: numOrNull(vs.has_b_frames), timeBase: vs.time_base || null,
    codecTag: vs.codec_tag_string || null,
  } : null;
  const audio = as ? {
    codec: as.codec_name, profile: as.profile || null,
    sampleRate: numOrNull(as.sample_rate), channels: numOrNull(as.channels),
    channelLayout: as.channel_layout || null, bitRate: numOrNull(as.bit_rate),
    duration: numOrNull(as.duration), nbFrames: numOrNull(as.nb_frames),
  } : null;
  const format = {
    formatName: j.format?.format_name || null,
    duration: numOrNull(j.format?.duration), size: numOrNull(j.format?.size) ?? st.size,
    bitRate: numOrNull(j.format?.bit_rate),
    tags: j.format?.tags || {},
  };
  const frames = video ? (video.nbReadFrames != null ? video.nbReadFrames : video.nbFrames) : null;
  return { file, size: st.size, format, video, audio, frames, faststart, atoms: atoms.map((a) => ({ type: a.type, offset: a.offset, size: a.size })) };
}

/** ffmpeg fully-decode check: returns [] when clean, else stderr lines. */
async function decodeCheck(file) {
  const r = await runTool(FFMPEG, ['-v', 'error', '-nostdin', '-i', file, '-f', 'null', '-'], { timeoutMs: 10 * 60 * 1000 });
  const err = (r.stderr || '').trim();
  return r.code === 0 && !err ? [] : [err || `ffmpeg decode exited with code ${r.code}`];
}

export function checkOutput(info, expect) {
  const problems = [];
  const v = info.video;
  if (!v) { problems.push('no video stream'); return problems; }
  const wantCodec = expect.codecKind || 'h264';
  if (v.codec !== wantCodec) problems.push(`codec is ${v.codec}, expected ${wantCodec}`);
  if (v.width !== expect.width || v.height !== expect.height) problems.push(`size ${v.width}x${v.height}, expected ${expect.width}x${expect.height}`);
  if (v.pixFmt !== 'yuv420p') problems.push(`pix_fmt ${v.pixFmt}, expected yuv420p`);
  if (info.frames == null) problems.push('could not determine frame count');
  else if (info.frames !== expect.frames) problems.push(`frame count ${info.frames}, expected ${expect.frames}`);
  const fps = expect.fps;
  if (v.rFps == null || Math.abs(v.rFps - fps) > 1e-4) problems.push(`r_frame_rate ${v.rFrameRate}, expected ${fps}/1`);
  if (v.avgFps == null || Math.abs(v.avgFps - fps) > 1e-3) problems.push(`avg_frame_rate ${v.avgFrameRate}, expected ${fps}`);
  const wantDur = expect.frames / fps;
  const dur = v.duration != null ? v.duration : info.format.duration;
  if (dur == null || Math.abs(dur - wantDur) > 0.02) problems.push(`video duration ${dur}, expected ${wantDur.toFixed(3)} s`);
  if (info.format.duration == null || Math.abs(info.format.duration - wantDur) > 0.03) problems.push(`container duration ${info.format.duration}, expected ${wantDur.toFixed(3)} s`);
  for (const [k, label] of [['colorPrimaries', 'color_primaries'], ['colorTransfer', 'color_transfer'], ['colorSpace', 'color_space']]) {
    if (v[k] !== 'bt709') problems.push(`${label} is ${v[k]}, expected bt709`);
  }
  if (v.colorRange !== 'tv') problems.push(`color_range is ${v.colorRange}, expected tv (limited)`);
  if (info.faststart !== true) problems.push('MP4 is not faststart (moov is not before mdat)');
  if (expect.profile && v.profile !== expect.profile) problems.push(`profile ${v.profile}, expected ${expect.profile}`);
  if (expect.level != null && v.level !== expect.level) problems.push(`level ${v.level}, expected ${expect.level}`);
  if (expect.audio) {
    if (!info.audio) problems.push('audio stream missing');
    else {
      const a = info.audio;
      if (a.codec !== 'aac') problems.push(`audio codec ${a.codec}, expected aac`);
      if (a.sampleRate !== 48000) problems.push(`audio sample rate ${a.sampleRate}, expected 48000`);
      if (a.channels !== 2) problems.push(`audio channels ${a.channels}, expected 2`);
      // NOTE: -b:a 320k is an AAC *target*; a pure tone can average below it.
      // Hard-fail only on a clearly low bitrate; the nominal target is recorded in the report.
      if (a.bitRate != null && a.bitRate < 160000) problems.push(`audio bitrate ${Math.round(a.bitRate / 1000)} kb/s is unexpectedly low (target 320 kb/s)`);
      const ad = a.duration ?? info.format.duration;
      if (ad == null || Math.abs(ad - wantDur) > 0.06) problems.push(`audio duration ${ad}, expected ~${wantDur.toFixed(3)} s`);
    }
  } else if (info.audio) {
    // not a failure, just unexpected
  }
  return problems;
}

function describeMedia(info) {
  const v = info.video || {};
  const parts = [
    `${v.width}x${v.height}`, `${v.rFps ? +v.rFps.toFixed(3) : '?'} fps`, `${info.frames ?? '?'} frames`,
    info.format.duration != null ? `${info.format.duration.toFixed(3)} s` : '? s',
    `${v.codec} ${v.profile || ''}@L${v.level ?? '?'}`.trim(), v.pixFmt,
    `BT.709(${v.colorRange})`, `faststart=${info.faststart}`, fmtBytes(info.size),
  ];
  if (info.audio) parts.push(`audio:${info.audio.codec} ${info.audio.sampleRate}Hz ${info.audio.channels}ch ${info.audio.bitRate ? Math.round(info.audio.bitRate / 1000) + 'k' : ''}`.trim());
  return parts.join(' · ');
}

// ============================================================================
// Static HTTP server + frame sink
// ============================================================================
const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.map': 'application/json', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.bmp': 'image/bmp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.eot': 'application/vnd.ms-fontobject',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.glsl': 'text/plain; charset=utf-8', '.vert': 'text/plain; charset=utf-8', '.frag': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm', '.bin': 'application/octet-stream', '.exr': 'image/x-exr', '.hdr': 'image/vnd.radiance',
};

function mimeFor(file) { return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'; }

function sendText(res, status, text, extraHeaders = {}) {
  const body = Buffer.from(String(text), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': body.length,
    'Cache-Control': 'no-store', ...extraHeaders,
  });
  res.end(body);
}

function createCaptureServer({ root, onFrame, log }) {
  const rootAbs = path.resolve(root);
  const server = http.createServer((req, res) => {
    handleHttp(req, res).catch((err) => {
      log?.error?.('[capture] HTTP handler error:', err && err.stack || err);
      try { if (!res.headersSent) sendText(res, 500, 'internal error: ' + (err?.message || err)); else res.end(); } catch { /* ignore */ }
    });
  });

  async function handleHttp(req, res) {
    let u;
    try { u = new URL(req.url, 'http://127.0.0.1'); } catch { sendText(res, 400, 'bad url'); return; }
    if (req.method === 'POST' && u.pathname === '/__frame') {
      if (!onFrame) { sendText(res, 503, 'no active capture'); try { req.resume(); } catch {} return; }
      await onFrame(req, res, u);
      return;
    }
    if (u.pathname === '/__ping') {
      const body = JSON.stringify({ ok: true, pid: process.pid, root: rootAbs });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) }); res.end(body); return;
    }
    if (u.pathname === '/favicon.ico') { res.writeHead(204, { 'Cache-Control': 'no-store' }); res.end(); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { sendText(res, 405, 'method not allowed'); return; }

    let pathname;
    try { pathname = decodeURIComponent(u.pathname); } catch { sendText(res, 400, 'bad path encoding'); return; }
    if (pathname.includes('\0')) { sendText(res, 400, 'bad path'); return; }
    if (pathname === '/') pathname = '/index.html';
    let file = path.resolve(rootAbs, '.' + pathname);
    if (file !== rootAbs && !file.startsWith(rootAbs + path.sep)) { sendText(res, 403, 'forbidden'); return; }

    let st = null;
    try { st = await fsp.stat(file); } catch { /* 404 */ }
    if (!st) { sendText(res, 404, `404 — not found: ${pathname}`); return; }
    if (st.isDirectory()) {
      file = path.join(file, 'index.html');
      try { st = await fsp.stat(file); } catch { st = null; }
      if (!st) { sendText(res, 404, `404 — no index.html in ${pathname}`); return; }
    }
    if (!st.isFile()) { sendText(res, 404, 'not a file'); return; }

    const headers = {
      'Content-Type': mimeFor(file),
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      'Pragma': 'no-cache', 'Expires': '0',
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
    };
    const range = req.headers.range;
    if (range && /^bytes=/.test(range)) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!m || (m[1] === '' && m[2] === '')) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return; }
      let start, end;
      if (m[1] === '') { const suffix = Number(m[2]); start = Math.max(0, st.size - suffix); end = st.size - 1; }
      else { start = Number(m[1]); end = m[2] === '' ? st.size - 1 : Math.min(Number(m[2]), st.size - 1); }
      if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return; }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(file, { start, end }).on('error', () => { try { res.destroy(); } catch {} }).pipe(res);
      return;
    }
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).on('error', () => { try { res.destroy(); } catch {} }).pipe(res);
  }

  return server;
}

async function listenServer(server) {
  await new Promise((resolve, reject) => {
    const onErr = (e) => reject(e);
    server.once('error', onErr);
    server.listen(0, '127.0.0.1', () => { server.off('error', onErr); resolve(); });
  });
  return server.address().port;
}

async function closeServer(server) {
  if (!server) return;
  try { server.closeAllConnections?.(); } catch { /* ignore */ }
  await new Promise((resolve) => { try { server.close(() => resolve()); } catch { resolve(); } });
}

/**
 * One segment's frame sink.  Frames arrive strictly in order (the page awaits
 * every POST's response), so the response is the backpressure signal: it is
 * sent only once the full frame has been written to ffmpeg's stdin (after
 * 'drain') and, when dumping, flushed to disk.
 */
class FrameSink {
  constructor({ from, to, frameBytes, dumpDir, enc, onFrame, framePath }) {
    this.from = from; this.to = to; this.next = from;
    this.frameBytes = frameBytes; this.dumpDir = dumpDir || null;
    this.enc = enc || null; this.onFrame = onFrame || (() => {});
    this.framePath = framePath;
    this.records = [];
    this.error = null;
    this.busy = false;
  }

  async handle(req, res, url) {
    const q = url.searchParams;
    const idx = Number(q.get('i'));
    const rec = {
      i: idx, rm: Number(q.get('rm')) || 0, rd: Number(q.get('rd')) || 0, pm: Number(q.get('pm')) || 0,
      sinkMs: 0, bytes: 0,
    };
    if (this.error) {
      try { req.resume(); } catch {}
      sendText(res, 500, 'capture aborted: ' + (this.error?.message || this.error));
      return;
    }
    // A retried frame that we already accepted (the response was lost on the wire) is a no-op.
    if (Number.isInteger(idx) && idx === this.next - 1) {
      try { req.resume(); } catch {}
      sendText(res, 200, JSON.stringify({ ok: true, duplicate: true, i: idx }));
      return;
    }
    if (!Number.isInteger(idx) || idx !== this.next) {
      const msg = `out-of-order frame: got ${idx}, expected ${this.next}`;
      this.error = new CaptureError(msg);
      try { req.resume(); } catch {}
      sendText(res, 409, msg);
      return;
    }
    const t0 = performance.now();
    let dumpStream = null;
    let dumpClosed = null;
    let bytes = 0;
    try {
      if (this.dumpDir) {
        const fp = this.framePath(this.dumpDir, idx);
        dumpStream = fs.createWriteStream(fp);
        dumpStream.on('error', (e) => { if (!this.error) this.error = e; });
        dumpClosed = new Promise((resolve, reject) => {
          dumpStream.on('close', resolve);
          dumpStream.on('error', reject);
        });
      }
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > this.frameBytes) throw new CaptureError(`frame ${idx}: received more than ${this.frameBytes} bytes`);
        if (dumpStream) {
          if (!dumpStream.write(chunk)) await once(dumpStream, 'drain');
        }
        if (this.enc) await this.enc.write(chunk);
      }
      if (dumpStream) {
        dumpStream.end();
        await dumpClosed;
      }
      if (bytes !== this.frameBytes) {
        throw new CaptureError(`frame ${idx}: received ${bytes} bytes, expected ${this.frameBytes}`);
      }
      rec.bytes = bytes;
      rec.sinkMs = performance.now() - t0;
      this.records.push(rec);
      this.next = idx + 1;
      this.onFrame(rec);
      const body = JSON.stringify({ ok: true, i: idx, bytes, sinkMs: round(rec.sinkMs, 1) });
      if (!res.headersSent) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
        res.end(body);
      }
    } catch (e) {
      // A fetch that died before delivering any byte (e.g. Chromium ERR_BLOB_OUT_OF_MEMORY)
      // is retried by the page driver; leave the sink state untouched so the retry is accepted.
      if (bytes === 0 && this.next === idx) {
        try { if (dumpStream) dumpStream.destroy(); } catch {}
        try { if (!res.headersSent) sendText(res, 400, 'empty frame request (client aborted before body); retry allowed'); } catch {}
        return;
      }
      this.error = e instanceof CaptureError ? e : new CaptureError(`frame ${idx} sink error: ${e?.message || e}`);
      try { if (dumpStream) dumpStream.destroy(); } catch {}
      try { if (!res.headersSent) sendText(res, 500, String(e?.message || e)); else res.end(); } catch {}
    }
  }
}

// ============================================================================
// Browser side
// ============================================================================
function launchEdge(edgePath, { viewport, log }) {
  const [vw, vh] = viewport.split('x').map((n) => Math.max(64, Math.round(Number(n) || 0)));
  const args = [
    '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox',
    // Exposes window.gc(): required to release Chromium's in-memory Blob bodies (see pageDriver);
    // without it 33 MB/frame uploads hit ERR_BLOB_OUT_OF_MEMORY after ~64 frames.
    '--js-flags=--expose-gc',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling',
    '--force-device-scale-factor=1', '--hide-scrollbars', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required',
  ];
  return chromium.launch({ executablePath: edgePath, headless: true, args, timeout: 60000 })
    .then(async (browser) => {
      const context = await browser.newContext({ viewport: { width: vw || 1280, height: vh || 720 }, deviceScaleFactor: 1 });
      const page = await context.newPage();
      page.setDefaultTimeout(0); // no artificial Playwright timeouts on long frame loops
      page.on('console', (msg) => {
        const t = msg.type();
        if (t === 'error' || t === 'warning') log.warn(`[page:${t}] ${msg.text()}`);
        else log.info(`[page] ${msg.text()}`);
      });
      page.on('pageerror', (err) => log.error(`[pageerror] ${err.message || err}`));
      page.on('crash', () => log.error('[page] CRASHED'));
      return { browser, context, page };
    });
}

async function readFilmInfo(page, readyTimeoutMs = 90000) {
  let info;
  try {
    info = await page.evaluate(async (timeoutMs) => {
      const t0 = performance.now();
      if (!window.FILM) throw new Error('window.FILM is missing — the page must expose window.FILM = { duration, width, height, fps, ready, renderAt }');
      let timer = null;
      try {
        await Promise.race([
          Promise.resolve(window.FILM.ready),
          new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`FILM.ready did not resolve within ${timeoutMs} ms`)), timeoutMs); }),
        ]);
      } finally { if (timer) clearTimeout(timer); }
      const canvas = document.getElementById('film');
      if (!canvas) throw new Error('canvas#film was not found');
      if (typeof window.FILM.renderAt !== 'function') throw new Error('window.FILM.renderAt is not a function');
      const gl = canvas.getContext('webgl2');
      if (!gl) throw new Error('canvas#film has no WebGL2 context (getContext("webgl2") returned null)');
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const f = window.FILM;
      return {
        readyMs: Math.round(performance.now() - t0),
        canvas: { width: canvas.width, height: canvas.height },
        film: {
          duration: Number(f.duration), width: f.width != null ? Number(f.width) : null,
          height: f.height != null ? Number(f.height) : null, fps: f.fps != null ? Number(f.fps) : null,
        },
        renderer: String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)),
        vendor: String(ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)),
        glVersion: String(gl.getParameter(gl.VERSION)),
        href: location.href,
      };
    }, readyTimeoutMs);
  } catch (e) {
    const msg = String(e?.message || e);
    if (/did not resolve within/.test(msg)) throw new CaptureError(`timed out waiting for FILM.ready (${readyTimeoutMs} ms): ${msg}`);
    throw new CaptureError(`film page did not become ready: ${msg}`);
  }
  return info;
}

/**
 * Executed inside the page (serialised by page.evaluate).  Must stay fully
 * self-contained.  For every frame: renderAt(t) -> readPixels in the same JS
 * task -> POST /__frame and await the sink's ack.  Returns page-side timing.
 */
async function pageDriver({ frameStart, frameEnd, fps, width, height, frameBytes }) {
  const film = window.FILM;
  const canvas = document.getElementById('film');
  const gl = canvas.getContext('webgl2');
  if (!gl) throw new Error('canvas#film: no WebGL2 context');
  if (canvas.width !== width || canvas.height !== height) {
    throw new Error(`canvas#film is ${canvas.width}x${canvas.height}, driver expected ${width}x${height}`);
  }
  const buf = new Uint8Array(frameBytes);
  const stats = { sent: 0, renderMs: 0, readMs: 0, postMs: 0, firstFrameMs: 0, allZeroFirst: false, elapsedMs: 0 };
  let lastPost = 0;
  const tStart = performance.now();
  for (let f = frameStart; f < frameEnd; f++) {
    const t = f / fps;
    let a = performance.now();
    let r;
    try { r = film.renderAt(t); } catch (e) { throw new Error(`FILM.renderAt(${t}) threw at frame ${f}: ${e && e.stack || e}`); }
    if (r && typeof r.then === 'function') {
      try { await r; } catch (e) { throw new Error(`FILM.renderAt(${t}) rejected at frame ${f}: ${e && e.stack || e}`); }
    }
    const renderMs = performance.now() - a;

    // --- readPixels IMMEDIATELY, still in the same JS task as the final draw
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (gl.isContextLost && gl.isContextLost()) throw new Error(`WebGL context lost at frame ${f}`);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.colorMask(true, true, true, true);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    try { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); } catch (e) {}
    try { gl.readBuffer(gl.BACK); } catch (e) {}
    a = performance.now();
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const glErr = gl.getError();
    const readMs = performance.now() - a;
    if (glErr !== gl.NO_ERROR) throw new Error(`gl.readPixels failed at frame ${f}: GL error 0x${glErr.toString(16)}`);

    if (f === frameStart) {
      let nz = 0;
      for (let k = 0; k < buf.length; k += 1021) if (buf[k] | buf[k + 1] | buf[k + 2]) nz++;
      stats.allZeroFirst = nz === 0;
    }

    a = performance.now();
    // NOTE: a Blob body is ~10x faster than a Uint8Array body for 33 MB uploads
    // in Chromium/Edge (measured 70-100 ms vs 800-1700 ms on localhost, see
    // labs/pipeline/BENCHMARK.md).  The Blob constructor copies the bytes, so
    // the read buffer can be reused immediately for the next frame.
    //
    // Chromium keeps in-memory Blob bodies alive until GC and its blob store has a
    // ~2 GB quota: 33 MB x ~64 frames => "net::ERR_BLOB_OUT_OF_MEMORY" + Failed to fetch.
    // Edge is launched with --js-flags=--expose-gc; forcing a GC after every ack keeps
    // the blob store bounded (verified: 130/130 frame uploads pass at the same ~80 ms).
    const frameUrl = `/__frame?i=${f}&rm=${renderMs.toFixed(2)}&rd=${readMs.toFixed(2)}&pm=${lastPost.toFixed(2)}`;
    let res = null, lastErr = null;
    for (let attempt = 0; attempt < 3 && !res; attempt++) {
      try {
        const r = await fetch(frameUrl, {
          method: 'POST', headers: { 'Content-Type': 'application/octet-stream' },
          body: new Blob([buf], { type: 'application/octet-stream' }), cache: 'no-store',
        });
        if (r.ok) { res = r; break; }
        let m = ''; try { m = await r.text(); } catch (e) {}
        const msg = `frame sink rejected frame ${f}: HTTP ${r.status} ${m}`;
        if (r.status >= 500 || r.status === 409) throw new Error(msg);
        lastErr = new Error(msg);
      } catch (e) {
        lastErr = e;
        if (String(e && e.message).startsWith('frame sink rejected')) throw e;
      }
      if (typeof window.gc === 'function') window.gc();
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (!res) throw lastErr || new Error(`frame ${f}: upload failed after retries`);
    try { await res.text(); } catch (e) {}
    const postMs = performance.now() - a;
    lastPost = postMs;
    if (typeof window.gc === 'function') window.gc();
    stats.sent++;
    stats.renderMs += renderMs;
    stats.readMs += readMs;
    stats.postMs += postMs;
    if (f === frameStart) stats.firstFrameMs = renderMs + readMs + postMs;
  }
  stats.elapsedMs = performance.now() - tStart;
  return stats;
}

// ============================================================================
// Reporting / progress
// ============================================================================
function createProgress({ totalFrames, rangeStart, fps, frameBytes, every, log, label }) {
  const p = {
    total: totalFrames, done: 0, rangeStart, fps, frameBytes, every: every || 15,
    records: [], sums: { rm: 0, rd: 0, pm: 0, sink: 0 }, t0: performance.now(), lastLogAt: 0, label: label || '',
  };
  p.onFrame = (rec) => {
    p.done++;
    p.sums.rm += rec.rm; p.sums.rd += rec.rd; p.sums.pm += rec.pm; p.sums.sink += rec.sinkMs;
    p.records.push(rec);
    const elapsed = Math.max(1e-6, (performance.now() - p.t0) / 1000);
    const due = p.done === 1 || p.done === p.total || p.done % p.every === 0 || (performance.now() - p.lastLogAt) > 5000;
    if (due) {
      p.lastLogAt = performance.now();
      const n = p.done;
      const avg = (s) => s / n;
      const rate = n / elapsed;
      const eta = (p.total - n) / Math.max(rate, 1e-9);
      const mbps = (n * frameBytes) / elapsed / 1e6;
      log.info(
        `[capture] ${pad(n, String(p.total).length)}/${p.total} ${(100 * n / p.total).toFixed(1).padStart(5)}% · ` +
        `${rate.toFixed(2)} fps · ${mbps.toFixed(0)} MB/s RGBA · ETA ${fmtClock(eta)} · ` +
        `render ${avg(p.sums.rm).toFixed(0)}ms · read ${avg(p.sums.rd).toFixed(0)}ms · ` +
        `roundtrip ${avg(p.sums.pm).toFixed(0)}ms · sink ${avg(p.sums.sink).toFixed(0)}ms`
      );
    }
  };
  p.summary = (extra = {}) => {
    const n = p.done;
    const elapsed = Math.max(1e-6, extra.captureWallSecOverride ?? (performance.now() - p.t0) / 1000);
    return {
      frames: n, captureWallSec: round(elapsed, 3), captureFps: round(n / elapsed, 3),
      rgbaMBps: round(n * frameBytes / elapsed / 1e6, 2),
      avgRenderMs: n ? round(p.sums.rm / n, 2) : null,
      avgReadPixelsMs: n ? round(p.sums.rd / n, 2) : null,
      avgRoundtripMs: n ? round(p.sums.pm / n, 2) : null,
      avgSinkMs: n ? round(p.sums.sink / n, 2) : null,
      avgTransferMs: n ? round(Math.max(0, p.sums.pm / n - p.sums.sink / n), 2) : null,
      ...extra,
    };
  };
  return p;
}

// ============================================================================
// Paths / fingerprints / range
// ============================================================================
function resolveAppPaths(appArg, rootArg) {
  let entry = path.resolve(appArg);
  if (!exists(entry)) throw new CaptureError(`--app path not found: ${entry}`);
  const st = fs.statSync(entry);
  if (st.isDirectory()) entry = path.join(entry, 'index.html');
  if (!exists(entry)) throw new CaptureError(`app entry not found: ${entry}`);
  let root;
  if (rootArg) {
    root = path.resolve(rootArg);
    if (!entry.startsWith(root + path.sep) && entry !== root) throw new CaptureError(`--root ${root} does not contain app entry ${entry}`);
  } else {
    root = path.dirname(entry);
    const parent = path.dirname(root);
    if (path.basename(root).toLowerCase() === 'src' &&
        (existsDir(path.join(parent, 'assets')) || existsDir(path.join(parent, 'audio')) || exists(path.join(parent, 'package.json')))) {
      root = parent;
    }
  }
  const rel = path.relative(root, entry).split(path.sep).join('/');
  return { entry, entryDir: path.dirname(entry), root, entryUrl: '/' + rel };
}

function statFingerprint(file) {
  try { const s = fs.statSync(file); return `${s.size}:${Math.round(s.mtimeMs)}`; } catch { return 'missing'; }
}

function hashDirTree(dir) {
  const root = path.resolve(dir);
  const h = crypto.createHash('sha256');
  const isSing = root.toLowerCase() === SINGULARITY_ROOT.toLowerCase();
  const SKIP_ALWAYS = new Set(['node_modules', '.git', '.tmp', 'out', 'bench', '.cache']);
  const SKIP_SING = new Set(['labs', 'tools', 'docs', 'audio', 'out']);
  const walk = (d) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      if (SKIP_ALWAYS.has(e.name)) continue;
      if (isSing && d === root && SKIP_SING.has(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.isFile()) continue;
      if (/\.(mp4|mov|webm|rgba|part|tmp|log)$/i.test(e.name)) continue;
      if (/\.md$/i.test(e.name)) continue;
      let st; try { st = fs.statSync(p); } catch { continue; }
      h.update(path.relative(root, p).split(path.sep).join('/') + '|' + st.size + '|' + Math.round(st.mtimeMs) + '\n');
    }
  };
  walk(root);
  return h.digest('hex').slice(0, 20);
}

function sourceFingerprint({ test, entryDir }) {
  if (test) return 'test:' + statFingerprint(TEST_PAGE);
  return 'app:' + hashDirTree(entryDir);
}

export function parseSegment(value, fps) {
  if (value == null || value === '') return Math.max(1, Math.round(fps * 3)); // default 90 frames @30
  const s = String(value).trim().toLowerCase();
  if (s === 'off' || s === '0' || s === 'none' || s === 'false') return 0;
  if (s.endsWith('s')) return Math.max(1, Math.round(parseFloat(s) * fps));
  if (s.endsWith('f')) return Math.max(1, Math.round(parseFloat(s)));
  const n = parseFloat(s);
  if (!Number.isFinite(n)) throw new CaptureError(`invalid --segment "${value}" (use frames, e.g. 90, 90f, or seconds, e.g. 3s)`, 2);
  return Math.max(1, Math.round(n));
}

function computeRange(opts, fps, defaultDuration) {
  const has = (v) => v !== undefined && v !== null && v !== '';
  let startFrame;
  if (has(opts.startFrame)) startFrame = Math.round(Number(opts.startFrame));
  else if (has(opts.start)) startFrame = Math.round(Number(opts.start) * fps);
  else startFrame = 0;
  let endFrame;
  if (has(opts.endFrame)) endFrame = Math.round(Number(opts.endFrame));
  else if (has(opts.end)) endFrame = Math.round(Number(opts.end) * fps);
  else {
    const dur = has(opts.duration) ? Number(opts.duration) : defaultDuration;
    endFrame = startFrame + Math.round(dur * fps);
  }
  if (!Number.isFinite(startFrame) || !Number.isFinite(endFrame)) throw new CaptureError('invalid --start/--end/--duration values', 2);
  if (startFrame < 0) throw new CaptureError('--start must be >= 0', 2);
  if (endFrame <= startFrame) throw new CaptureError(`empty range: startFrame=${startFrame}, endFrame=${endFrame}`, 2);
  return { startFrame, endFrame, frames: endFrame - startFrame };
}

function planSegments(startFrame, endFrame, segFrames) {
  const out = [];
  const step = segFrames > 0 ? segFrames : (endFrame - startFrame);
  let i = 0;
  for (let f = startFrame; f < endFrame; f += step) {
    out.push({ index: i++, from: f, to: Math.min(endFrame, f + step), frames: Math.min(endFrame, f + step) - f });
  }
  return out;
}

const segFile = (index) => `seg_${pad(index, 4)}.mp4`;
const frameFile = (dir, i) => path.join(dir, `frame_${pad(i, 6)}.rgba`);
const frameBase = (i) => `frame_${pad(i, 6)}.rgba`;

// ============================================================================
// Segment validation / encode helpers
// ============================================================================
async function isSegmentValid(segPath, expect, fps) {
  if (!exists(segPath)) return false;
  try {
    const info = await inspectMedia(segPath, { countFrames: false });
    if (!info.video) return false;
    if (info.frames !== expect.frames) return false;
    if (info.video.width !== expect.width || info.video.height !== expect.height) return false;
    if (info.video.pixFmt !== 'yuv420p') return false;
    if (info.video.codec !== expect.codecKind) return false;
    if (info.faststart !== true) return false;
    const dur = info.video.duration ?? info.format.duration;
    if (dur == null || Math.abs(dur - expect.frames / fps) > 0.02) return false;
    return true;
  } catch { return false; }
}

async function dumpRangeComplete(dir, from, to, frameBytes) {
  for (let i = from; i < to; i++) {
    try { const st = await fsp.stat(frameFile(dir, i)); if (st.size !== frameBytes) return false; } catch { return false; }
  }
  return true;
}

async function writeDumpManifest(dir, { width, height, fps, startFrame, endFrame, source }) {
  await ensureDir(dir);
  const frameCount = endFrame - startFrame;
  const m = {
    version: 1, createdAt: nowStamp(), width, height, fps, startFrame, endFrame, frameCount,
    frameBytes: width * height * 4, bytesPerPixel: 4, pixelFormat: 'RGBA', origin: 'bottom-left (OpenGL readPixels); encode with vflip',
    filePattern: 'frame_%06d.rgba (global frame index, zero-padded)', source,
  };
  await writeJsonAtomic(path.join(dir, 'capture.json'), m);
  return m;
}

/** Assemble segments -> joined video -> (audio mux) -> out, then optionally 1080p review. */
async function assembleAndReview({ manifest, workDir, out, audioPath, audioBitrate, title, range, fps, opts, log }) {
  const segPaths = manifest.segments.map((s) => path.join(workDir, s.file));
  for (const sp of segPaths) if (!exists(sp)) throw new CaptureError(`segment missing before assembly: ${sp}`);
  const joinedPath = path.join(workDir, 'joined.mp4');
  await fsp.rm(joinedPath, { force: true });

  if (segPaths.length === 1) {
    await fsp.copyFile(segPaths[0], joinedPath);
  } else {
    const listPath = path.join(workDir, 'concat.txt');
    const list = segPaths.map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n') + '\n';
    await fsp.writeFile(listPath, list, 'utf8');
    const r = await runTool(FFMPEG, [
      '-y', '-hide_banner', '-loglevel', 'error', '-nostdin', '-f', 'concat', '-safe', '0', '-i', listPath,
      '-c', 'copy', '-an', '-movflags', '+faststart',
      '-video_track_timescale', String(Math.round(fps * 1000)), joinedPath,
    ]);
    if (r.code !== 0) throw new CaptureError(`segment concat failed (ffmpeg exit ${r.code}):\n${(r.stderr || '').trim().slice(-3000)}`);
  }

  await ensureDir(path.dirname(out));
  const durSec = range.frames / fps;
  let audioUsed = null;
  if (audioPath) {
    const ainfo = await inspectMedia(audioPath).catch(() => null);
    if (!ainfo || !ainfo.audio) throw new CaptureError(`--audio file has no decodable audio stream: ${audioPath}`);
    audioUsed = {
      path: audioPath, sourceCodec: ainfo.audio.codec, sourceSampleRate: ainfo.audio.sampleRate,
      sourceChannels: ainfo.audio.channels, sourceDuration: ainfo.audio.duration ?? ainfo.format.duration,
      sourceBitRate: ainfo.audio.bitRate,
    };
    const tmpOut = path.join(path.dirname(out), `.${path.basename(out)}.mux.mp4`);
    await fsp.rm(tmpOut, { force: true });
    const args = ['-y', '-hide_banner', '-loglevel', 'error', '-nostdin', '-i', joinedPath];
    if (range.startFrame > 0) args.push('-ss', (range.startFrame / fps).toFixed(6));
    args.push(
      '-i', audioPath, '-map', '0:v:0', '-map', '1:a:0',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', audioBitrate, '-ar', '48000', '-ac', '2', '-af', 'apad',
      '-t', durSec.toFixed(6), '-movflags', '+faststart', '-metadata', `title=${title}`,
      '-metadata:s:a:0', 'language=eng', tmpOut,
    );
    const r = await runTool(FFMPEG, args, { timeoutMs: 10 * 60 * 1000 });
    if (r.code !== 0) { await fsp.rm(tmpOut, { force: true }).catch(() => {}); throw new CaptureError(`audio mux failed (ffmpeg exit ${r.code}):\n${(r.stderr || '').trim().slice(-3000)}`); }
    await fsp.rm(out, { force: true });
    await fsp.rename(tmpOut, out);
  } else {
    await fsp.copyFile(joinedPath, out);
  }

  // ---- 1080p review copy
  let review = null;
  let reviewOut = null;
  let reviewCrf = opts.reviewCrf != null ? Number(opts.reviewCrf) : 18;
  let reviewPreset = opts.reviewPreset ? String(opts.reviewPreset) : 'slow';
  if (opts.review || opts.reviewOut) {
    reviewOut = opts.reviewOut ? path.resolve(String(opts.reviewOut)) : out.replace(/\.mp4$/i, '') + '_1080p.mp4';
    if (reviewOut.toLowerCase() === out.toLowerCase()) throw new CaptureError('--review-out must differ from --out');
    await ensureDir(path.dirname(reviewOut));
    await fsp.rm(reviewOut, { force: true });
    const g = Math.max(1, Math.round(fps * 2));
    const hasAudio = !!audioUsed;
    const args = [
      '-y', '-hide_banner', '-loglevel', 'error', '-nostdin', '-i', out,
      '-vf', REVIEW_FILTER,
      '-c:v', 'libx264', '-preset', reviewPreset, '-crf', String(reviewCrf),
      '-profile:v', 'high', '-level:v', '4.1', '-g', String(g), '-keyint_min', String(Math.round(g / 2)), '-bf', '3', '-refs', '4',
      '-x264-params', `keyint=${g}:min-keyint=${Math.round(g / 2)}:bframes=3:ref=4:rc-lookahead=40:aq-mode=3:aq-strength=0.9:deblock=-1,-1`,
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
      '-pix_fmt', 'yuv420p',
      ...(hasAudio ? ['-c:a', 'copy'] : ['-an']),
      '-movflags', '+faststart', '-video_track_timescale', String(Math.round(fps * 1000)),
      '-metadata', `title=${title}`, reviewOut,
    ];
    const t0 = performance.now();
    const r = await runTool(FFMPEG, args, { timeoutMs: 15 * 60 * 1000 });
    if (r.code !== 0) throw new CaptureError(`1080p review encode failed (ffmpeg exit ${r.code}):\n${(r.stderr || '').trim().slice(-3000)}`);
    const encodeSec = (performance.now() - t0) / 1000;
    const info = await inspectMedia(reviewOut, { countFrames: true });
    const problems = checkOutput(info, {
      codecKind: 'h264', width: 1920, height: 1080, fps, frames: range.frames,
      profile: 'High', level: 41, audio: hasAudio,
    });
    review = {
      path: reviewOut, crf: reviewCrf, preset: reviewPreset, encodeSec: round(encodeSec, 2),
      info, problems, ok: problems.length === 0,
    };
    if (!opts.silent) log.always(`[capture] review 1080p → ${reviewOut} (${fmtBytes(info.size)}, ${fmtSecs(encodeSec)}) ${problems.length ? 'VERIFY PROBLEMS: ' + problems.join('; ') : 'verify PASS'}`);
    if (problems.length && !opts.noVerify) throw new CaptureError(`1080p review verification failed: ${problems.join('; ')}`);
  }
  return { audioUsed, review };
}

// ============================================================================
// Mode: encode existing raw frame dump (--from-frames)
// ============================================================================
async function runEncodeFromFrames(opts, log) {
  const dumpDir = path.resolve(String(opts.fromFrames));
  const manPath = path.join(dumpDir, 'capture.json');
  let dm;
  try { dm = JSON.parse(await fsp.readFile(manPath, 'utf8')); } catch (e) {
    throw new CaptureError(`--from-frames: cannot read ${manPath} (${e.message}). Run a capture with --dump-frames first.`);
  }
  const width = Number(dm.width), height = Number(dm.height), fps = Number(dm.fps);
  const frameBytes = width * height * 4;
  if (![width, height, fps].every(Number.isFinite) || width < 2 || height < 2 || fps <= 0) throw new CaptureError(`--from-frames: invalid capture.json dimensions/fps in ${manPath}`);
  if (opts.width != null && Number(opts.width) !== width) throw new CaptureError(`--from-frames: --width ${opts.width} != dump width ${width}`);
  if (opts.height != null && Number(opts.height) !== height) throw new CaptureError(`--from-frames: --height ${opts.height} != dump height ${height}`);
  if (opts.fps != null && Math.abs(Number(opts.fps) - fps) > 1e-9) throw new CaptureError(`--from-frames: --fps ${opts.fps} != dump fps ${fps}`);
  let startFrame = Number.isFinite(Number(dm.startFrame)) ? Number(dm.startFrame) : 0;
  let endFrame = Number.isFinite(Number(dm.endFrame)) ? Number(dm.endFrame) : startFrame + Number(dm.frameCount || 0);
  const range = computeRange({ ...opts, duration: opts.duration != null ? opts.duration : (endFrame - startFrame) / fps }, fps, 0);
  // From-frames honours explicit frame sub-ranges only if inside the dump.
  const r = { startFrame: Math.max(startFrame, range.startFrame), endFrame: Math.min(endFrame, range.endFrame) };
  if (r.endFrame <= r.startFrame) throw new CaptureError(`--from-frames: empty range ${r.startFrame}..${r.endFrame} (dump has ${startFrame}..${endFrame})`);
  if (opts.start != null || opts.end != null || opts.duration != null || opts.startFrame != null || opts.endFrame != null) {
    if (r.startFrame !== startFrame || r.endFrame !== endFrame) log.info(`[capture] --from-frames: encoding sub-range ${r.startFrame}..${r.endFrame} of dump ${startFrame}..${endFrame}`);
  }
  const missing = [];
  const hash = crypto.createHash('sha256');
  for (let i = r.startFrame; i < r.endFrame; i++) {
    const fp = frameFile(dumpDir, i);
    try {
      const st = await fsp.stat(fp);
      if (st.size !== frameBytes) { missing.push(`${frameBase(i)} (size ${st.size}, expected ${frameBytes})`); continue; }
      hash.update(`${frameBase(i)}|${st.size}|${Math.round(st.mtimeMs)}\n`);
    } catch { missing.push(frameBase(i)); }
  }
  if (missing.length) {
    throw new CaptureError(`--from-frames: ${missing.length} frame file(s) missing/wrong size in ${dumpDir}:\n  ` + missing.slice(0, 8).join('\n  ') + (missing.length > 8 ? `\n  … and ${missing.length - 8} more` : ''));
  }
  if (!opts.out) throw new CaptureError('--from-frames requires --out <file.mp4>', 2);
  const out = path.resolve(String(opts.out));
  const enc = resolveEncoderConfig(opts, fps);
  const segFrames = parseSegment(opts.segment, fps);
  const segs = planSegments(r.startFrame, r.endFrame, segFrames);
  const frames = r.endFrame - r.startFrame;
  const title = opts.title || DEFAULT_TITLE;
  const workDir = path.resolve(opts.workDir || `${out}.parts`);
  const sourceHash = 'dump:' + hash.digest('hex').slice(0, 20);
  const sigDetail = {
    v: 1, width, height, fps, startFrame: r.startFrame, endFrame: r.endFrame,
    segmentFrames: segFrames, encoder: enc, source: sourceHash,
  };
  const signature = sha16(JSON.stringify(sigDetail));

  log.info(`[capture] from-frames ${dumpDir} → ${out}`);
  log.info(`[capture] ${width}x${height} · ${fps} fps · frames ${r.startFrame}..${r.endFrame} (${frames}, ${(frames / fps).toFixed(3)} s) · ${enc.codec} ${enc.preset} crf/cq ${enc.crf} · ${segs.length} segment(s)`);

  await ensureDir(workDir);
  const manifestPath = path.join(workDir, 'manifest.json');
  let manifest = null;
  if (opts.resume && exists(manifestPath)) {
    try { manifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8')); } catch { manifest = null; }
    if (manifest && manifest.signature !== signature) {
      throw new CaptureError(`--resume: manifest in ${workDir} was created with a different config/source (signature ${manifest.signature} != ${signature}). Rerun without --resume, or use a fresh --work-dir.`);
    }
  }
  if (!manifest) {
    for (const f of await fsp.readdir(workDir)) {
      if (/^seg_\d+\.(mp4|tmp\.mp4)$/.test(f) || f === 'joined.mp4' || f === 'concat.txt') await fsp.rm(path.join(workDir, f), { force: true });
    }
    manifest = {
      version: 1, mode: 'from-frames', signature, sig: sigDetail, createdAt: nowStamp(),
      width, height, fps, startFrame: r.startFrame, endFrame: r.endFrame, frameCount: frames, segmentFrames: segFrames,
      segments: segs.map((s) => ({ ...s, file: segFile(s.index), status: 'pending' })),
    };
    await writeJsonAtomic(manifestPath, manifest);
  } else {
    log.info(`[capture] --resume: ${manifest.segments.length} segment(s) recorded in ${workDir}`);
  }

  const state = { codecKind: enc.codec === 'hevc_nvenc' || enc.codec === 'libx265' ? 'hevc' : 'h264' };
  const tStart = performance.now();
  let reused = 0;
  for (const seg of manifest.segments) {
    const segPath = path.join(workDir, seg.file);
    if (opts.resume && await isSegmentValid(segPath, { frames: seg.frames, width, height, codecKind: state.codecKind }, fps)) {
      seg.status = 'complete'; reused++;
      log.info(`[capture] resume: ${seg.file} ok (${seg.frames} frames) — skipping`);
      continue;
    }
    await fsp.rm(segPath, { force: true });
    const tmpPath = segPath.replace(/\.mp4$/, '.tmp.mp4');
    await fsp.rm(tmpPath, { force: true });
    const args = buildEncodeArgs(enc, { width, height, fps, frames: seg.frames, outPath: tmpPath, title });
    const encProc = new EncoderProc(args, seg.file);
    const t0 = performance.now();
    try {
      for (let i = seg.from; i < seg.to; i++) {
        const rs = fs.createReadStream(frameFile(dumpDir, i));
        try {
          for await (const chunk of rs) await encProc.write(chunk);
        } catch (e) { try { rs.destroy(); } catch {} throw e; }
        const done = i - seg.from + 1;
        if (done === 1 || done === seg.frames || done % 15 === 0 || (performance.now() - t0) > 4000) {
          log.info(`[encode] ${seg.file}: ${pad(done, String(seg.frames).length)}/${seg.frames} (${((performance.now() - t0) / 1000).toFixed(1)}s)`);
        }
      }
      encProc.endInput();
      const r = await encProc.exited;
      if (r.code !== 0) throw new CaptureError(`ffmpeg failed for ${seg.file} (exit ${r.code}):\n${encProc.stderr.trim().slice(-4000)}`);
      const info = await inspectMedia(tmpPath, { countFrames: false });
      if (info.frames !== seg.frames || info.video?.width !== width || info.video?.height !== height || info.video?.pixFmt !== 'yuv420p') {
        throw new CaptureError(`segment ${seg.file} failed validation: ${describeMedia(info)} (expected ${seg.frames} frames ${width}x${height} yuv420p)`);
      }
      await fsp.rename(tmpPath, segPath);
      seg.status = 'complete';
      seg.encodeSec = round((performance.now() - t0) / 1000, 2);
      log.info(`[encode] ${seg.file} done in ${fmtSecs(seg.encodeSec)} → ${fmtBytes(info.size)}`);
    } catch (e) {
      encProc.kill();
      await encProc.exited.catch(() => {});
      await fsp.rm(tmpPath, { force: true }).catch(() => {});
      await writeJsonAtomic(manifestPath, manifest).catch(() => {});
      if (encProc.stderr.trim() && !String(e.message).includes(encProc.stderr.trim().slice(-80))) {
        throw new CaptureError(`${e.message}\n--- ffmpeg stderr ---\n${encProc.stderr.trim().slice(-4000)}`);
      }
      throw e;
    }
    await writeJsonAtomic(manifestPath, manifest);
  }

  const audioArg = opts.audio && opts.audio !== 'none' && opts.audio !== 'no-audio';
  let audioPath = null;
  if (audioArg) {
    audioPath = resolveAudioPath(opts.audio, log);
  }
  const { audioUsed, review } = await assembleAndReview({
    manifest, workDir, out, audioPath, audioBitrate: opts.audioBitrate || '320k', title,
    range: { startFrame: r.startFrame, endFrame: r.endFrame, frames }, fps, opts, log,
  });

  const verifyInfo = opts.noVerify ? await inspectMedia(out, { countFrames: false }) : await inspectMedia(out, { countFrames: true });
  const problems = checkOutput(verifyInfo, {
    codecKind: state.codecKind, width, height, fps, frames, profile: state.codecKind === 'h264' ? 'High' : null,
    level: enc.codec === 'libx264' || enc.codec === 'h264_nvenc' ? 51 : null, audio: !!audioUsed,
  });
  const dec = await decodeCheck(out);
  if (dec.length) problems.push('decode errors: ' + dec.join('; ').slice(0, 500));
  const wallSec = (performance.now() - tStart) / 1000;
  const report = {
    tool: `capture.mjs v${VERSION}`, mode: 'from-frames', startedAt: new Date(Date.now() - wallSec * 1000).toISOString(), finishedAt: nowStamp(),
    wallSec: round(wallSec, 2), dumpDir, range: { startFrame: r.startFrame, endFrame: r.endFrame, frames, fps },
    encoder: enc, segments: manifest.segments.map((s) => ({ file: s.file, from: s.from, to: s.to, frames: s.frames, status: s.status, encodeSec: s.encodeSec ?? null })),
    reusedSegments: reused, audio: audioUsed, review, output: { path: out, ...verifyInfo }, problems, ok: problems.length === 0,
  };
  await ensureDir(workDir);
  await writeJsonAtomic(path.join(workDir, 'capture-report.json'), report);
  if (opts.report) { await ensureDir(path.dirname(path.resolve(opts.report))); await writeJsonAtomic(path.resolve(opts.report), report); }
  if (opts.cleanup) await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  if (!opts.silent) printSummary({ log, report, out, info: verifyInfo, problems, audioUsed, review, verifyLabel: 'from-frames' });
  if (problems.length && !opts.noVerify) throw new CaptureError(`output verification failed:\n  - ` + problems.join('\n  - '));
  return report;
}

async function resolveAudioPath(audioOpt, log) {
  if (!audioOpt || audioOpt === 'none' || audioOpt === 'no-audio') return null;
  if (audioOpt === 'auto') {
    const candidates = [
      path.join(SINGULARITY_ROOT, 'audio', 'soundtrack_master.wav'),
      path.resolve('audio', 'soundtrack_master.wav'),
    ];
    for (const c of candidates) if (exists(c)) return c;
    log.warn('[capture] --audio auto: audio/soundtrack_master.wav not found — encoding video only');
    return null;
  }
  const p = path.resolve(String(audioOpt));
  if (!exists(p)) throw new CaptureError(`--audio file not found: ${p}`);
  return p;
}

function printSummary({ log, report, out, info, problems, audioUsed, review, verifyLabel }) {
  console.log('');
  console.log('[capture] ── summary ──────────────────────────────────────────────────────');
  console.log(`  output : ${out}  (${fmtBytes(info.size)})`);
  console.log(`  video  : ${describeMedia(info)}`);
  if (audioUsed) console.log(`  audio  : ${audioUsed.path} → AAC ${report.audioBitrate || ''} 48 kHz stereo`);
  else if (info.audio) console.log(`  audio  : ${info.audio.codec} ${info.audio.sampleRate} Hz ${info.audio.channels} ch`);
  if (report.wallSec != null) console.log(`  wall   : ${fmtSecs(report.wallSec)} total (${verifyLabel || report.mode || ''})`);
  const c = report.capture;
  if (c) {
    console.log(`  capture: ${c.captureFps?.toFixed?.(2) ?? '?'} fps · ${c.rgbaMBps ?? '?'} MB/s RGBA · render ${c.avgRenderMs ?? '?'} ms · readPixels ${c.avgReadPixelsMs ?? '?'} ms · roundtrip ${c.avgRoundtripMs ?? '?'} ms · sink ${c.avgSinkMs ?? '?'} ms`);
  }
  if (report.encoder) console.log(`  encode : ${report.encoder.codec} preset ${report.encoder.preset} crf/cq ${report.encoder.crf}${report.encoder.tune ? ' tune ' + report.encoder.tune : ''} · ${report.segments?.length ?? 1} segment(s)${report.reusedSegments ? `, ${report.reusedSegments} reused` : ''}`);
  if (review) console.log(`  review : ${review.path} (${fmtBytes(review.info.size)}, ${review.encodeSec}s encode) ${review.ok ? 'verify PASS' : 'VERIFY FAIL'}`);
  console.log(`  verify : ${problems.length === 0 ? 'PASS — frames, duration, fps, size, yuv420p, BT.709 tags, faststart' + (audioUsed ? ', AAC audio' : '') : 'FAIL:\n    - ' + problems.join('\n    - ')}`);
  console.log('[capture] ────────────────────────────────────────────────────────────────');
}

// ============================================================================
// Mode: browser capture (normal, --dump only, --dry-run)
// ============================================================================
async function runBrowserCapture(opts, log) {
  const test = !!opts.test;
  const edgePath = opts.edge || DEFAULT_EDGE;
  if (!test && !opts.app) throw new CaptureError('no app given: pass --app <film.html> (or --test for the built-in test film)', 2);
  if (test && opts.app) throw new CaptureError('use either --test or --app, not both', 2);
  if (!exists(edgePath) && !test) throw new CaptureError(`Edge executable not found: ${edgePath} (use --edge or $EDGE_PATH)`);

  const app = test
    ? { entry: TEST_PAGE, entryDir: PIPELINE_DIR, root: PIPELINE_DIR, entryUrl: '/test.html' }
    : resolveAppPaths(opts.app, opts.root);
  if (!exists(app.entry)) throw new CaptureError(`film page not found: ${app.entry}`);
  if (test && !exists(TEST_PAGE)) throw new CaptureError(`built-in test page missing: ${TEST_PAGE}`);

  // ---- static server
  let activeSink = null;
  let sinkDriver = null;
  const server = createCaptureServer({
    root: app.root,
    log,
    onFrame: async (req, res, url) => {
      if (!sinkDriver) { try { req.resume(); } catch {} sendText(res, 503, 'no active capture'); return; }
      await sinkDriver(req, res, url);
    },
  });
  const port = await listenServer(server);

  const qs = new URLSearchParams();
  if (test) {
    qs.set('w', String(opts.width != null ? Math.round(Number(opts.width)) : 3840));
    qs.set('h', String(opts.height != null ? Math.round(Number(opts.height)) : 2160));
    qs.set('fps', String(opts.fps != null ? Number(opts.fps) : 30));
  }
  if (opts.query) {
    const extra = new URLSearchParams(String(opts.query).replace(/^\?/, ''));
    for (const [k, v] of extra) qs.set(k, v);
  }
  const url = `http://127.0.0.1:${port}${app.entryUrl}${qs.toString() ? '?' + qs.toString() : ''}`;

  log.info(`[capture] app  : ${app.entry}${test ? '  (built-in test film)' : ''}`);
  log.info(`[capture] url  : ${url}`);

  let browser = null;
  let page = null;
  let report = null;
  let serverClosed = false;
  const tRun = performance.now();

  try {
    const launched = await launchEdge(edgePath, { viewport: opts.viewport || DEFAULT_VIEWPORT, log });
    browser = launched.browser; page = launched.page;
    try {
      await page.goto(url, { waitUntil: 'load', timeout: 120000 });
    } catch (e) {
      throw new CaptureError(`failed to load ${url}: ${e.message}`);
    }
    const film = await readFilmInfo(page, Number(opts.readyTimeout || 90000));
    log.info(`[capture] GPU  : ${film.renderer}`);
    log.info(`[capture] ready: ${film.readyMs} ms · canvas ${film.canvas.width}x${film.canvas.height} · FILM ${film.film.width}x${film.film.height} @ ${film.film.fps} fps / ${film.film.duration}s`);

    const width = opts.width != null ? Math.round(Number(opts.width)) : film.canvas.width;
    const height = opts.height != null ? Math.round(Number(opts.height)) : film.canvas.height;
    if (width !== film.canvas.width || height !== film.canvas.height) {
      throw new CaptureError(
        `canvas#film is ${film.canvas.width}x${film.canvas.height} but capture requested ${width}x${height}. ` +
        `A fixed-size film must be captured at its native size; the built-in test page supports ?w=&h= via --width/--height.`
      );
    }
    if (film.film.width && (film.film.width !== width || film.film.height !== height)) {
      log.warn(`[capture] warning: FILM.width/height (${film.film.width}x${film.film.height}) disagrees with canvas (${width}x${height}); using canvas size`);
    }
    const fps = opts.fps != null ? Number(opts.fps) : (film.film.fps || 30);
    if (!(fps > 0)) throw new CaptureError(`invalid fps: ${opts.fps ?? film.film.fps}`);
    const filmDuration = Number.isFinite(film.film.duration) && film.film.duration > 0 ? film.film.duration : 15;
    const defaultDuration = test ? 3 : filmDuration;
    const range = computeRange(opts, fps, defaultDuration);
    const filmFrames = Math.round(filmDuration * fps);
    if (range.endFrame > filmFrames) {
      const msg = `range ends at frame ${range.endFrame} (${(range.endFrame / fps).toFixed(3)} s) but FILM.duration=${filmDuration}s implies ${filmFrames} frames`;
      if (!opts.allowOverrun) log.warn(`[capture] warning: ${msg} — continuing (use --allow-overrun to silence)`);
    }
    const frameBytes = width * height * 4;
    const title = opts.title || DEFAULT_TITLE;
    log.info(`[capture] plan : ${width}x${height} · ${fps} fps · frames ${range.startFrame}..${range.endFrame - 1} (${range.frames} frames = ${(range.frames / fps).toFixed(3)} s) · ${fmtBytes(frameBytes)}/frame`);

    const source = { test, entryDir: app.entryDir };
    const srcHash = sourceFingerprint(source);

    // ============================== DRY RUN ==============================
    if (opts.dryRun) {
      const progress = createProgress({ totalFrames: range.frames, rangeStart: range.startFrame, fps, frameBytes, every: Number(opts.progressEvery) || 15, log, label: 'dry-run' });
      const sink = new FrameSink({ from: range.startFrame, to: range.endFrame, frameBytes, dumpDir: null, enc: null, onFrame: progress.onFrame, framePath: frameFile });
      sinkDriver = (req, res, url) => sink.handle(req, res, url);
      const pageStats = await page.evaluate(pageDriver, { frameStart: range.startFrame, frameEnd: range.endFrame, fps, width, height, frameBytes });
      if (sink.next !== range.endFrame) throw new CaptureError(`dry-run: page sent ${sink.next - range.startFrame} frames, expected ${range.frames}${sink.error ? ' (' + sink.error.message + ')' : ''}`);
      const cap = progress.summary({ pageElapsedMs: round(pageStats.elapsedMs, 1), allZeroFirst: pageStats.allZeroFirst });
      const wallSec = (performance.now() - tRun) / 1000;
      report = {
        tool: `capture.mjs v${VERSION}`, mode: 'dry-run', startedAt: new Date(Date.now() - wallSec * 1000).toISOString(), finishedAt: nowStamp(), wallSec: round(wallSec, 2),
        app: { entry: app.entry, root: app.root, url, test }, film, gpu: film.renderer,
        config: { width, height, fps, startFrame: range.startFrame, endFrame: range.endFrame, frameCount: range.frames },
        capture: cap, allZeroFirst: pageStats.allZeroFirst,
      };
      if (!opts.silent) log.always(`[capture] dry-run: ${cap.frames} frames in ${cap.captureWallSec}s = ${cap.captureFps} fps · ${cap.rgbaMBps} MB/s RGBA · render ${cap.avgRenderMs} ms · readPixels ${cap.avgReadPixelsMs} ms · roundtrip ${cap.avgRoundtripMs} ms · sink ${cap.avgSinkMs} ms`);
      if (pageStats.allZeroFirst) log.warn('[capture] WARNING: frame 0 readback is entirely black/zero — if the film is not black at t=0 check that renderAt draws into the canvas default framebuffer and that readPixels happens before yielding to the compositor.');
      if (opts.report) { await ensureDir(path.dirname(path.resolve(opts.report))); await writeJsonAtomic(path.resolve(opts.report), report); }
      if (pageStats.allZeroFirst && !opts.allowZero) log.warn('[capture] hint: pass --allow-zero to ignore an all-black first frame.');
      return report;
    }

    // ============================== NO-ENCODE / DUMP ONLY ==============================
    if (opts.noEncode) {
      if (!opts.dumpFrames) throw new CaptureError('--no-encode requires --dump-frames <dir> (use --dry-run to benchmark without writing)', 2);
      const dumpDir = path.resolve(String(opts.dumpFrames));
      const want = await writeDumpManifest(dumpDir, { width, height, fps, startFrame: range.startFrame, endFrame: range.endFrame, source: { app: app.entry, test, hash: srcHash } });
      let skipped = false;
      if (opts.resume && exists(path.join(dumpDir, 'capture.json'))) {
        // manifest was just rewritten; check all frames exist & sizes are right
        skipped = await dumpRangeComplete(dumpDir, range.startFrame, range.endFrame, frameBytes);
        if (skipped) log.info(`[capture] --resume: all ${range.frames} frames already present in ${dumpDir} — nothing to do`);
      }
      let cap = null;
      if (!skipped) {
        const progress = createProgress({ totalFrames: range.frames, rangeStart: range.startFrame, fps, frameBytes, every: Number(opts.progressEvery) || 15, log, label: 'dump' });
        const sink = new FrameSink({ from: range.startFrame, to: range.endFrame, frameBytes, dumpDir, enc: null, onFrame: progress.onFrame, framePath: frameFile });
        sinkDriver = (req, res, url) => sink.handle(req, res, url);
        const pageStats = await page.evaluate(pageDriver, { frameStart: range.startFrame, frameEnd: range.endFrame, fps, width, height, frameBytes });
        if (sink.next !== range.endFrame || sink.error) throw new CaptureError(`frame dump incomplete: got ${sink.next - range.startFrame}/${range.frames}${sink.error ? ' — ' + sink.error.message : ''}`);
        cap = progress.summary({ pageElapsedMs: round(pageStats.elapsedMs, 1), allZeroFirst: pageStats.allZeroFirst });
        await writeDumpManifest(dumpDir, { width, height, fps, startFrame: range.startFrame, endFrame: range.endFrame, source: { app: app.entry, test, hash: srcHash } });
        if (pageStats.allZeroFirst) log.warn('[capture] WARNING: first frame readback is entirely zero — check the app contract (default framebuffer / readPixels timing).');
      }
      const wallSec = (performance.now() - tRun) / 1000;
      report = {
        tool: `capture.mjs v${VERSION}`, mode: 'frame-dump', startedAt: new Date(Date.now() - wallSec * 1000).toISOString(), finishedAt: nowStamp(), wallSec: round(wallSec, 2),
        app: { entry: app.entry, root: app.root, url, test }, film, gpu: film.renderer,
        config: { width, height, fps, startFrame: range.startFrame, endFrame: range.endFrame, frameCount: range.frames, frameBytes, dumpDir },
        capture: cap, dumpDir, skippedExisting: skipped,
      };
      if (!opts.silent) log.always(`[capture] frame dump → ${dumpDir} (${range.frames} × ${fmtBytes(frameBytes)} = ${fmtBytes(range.frames * frameBytes)})`);
      if (opts.report) { await ensureDir(path.dirname(path.resolve(opts.report))); await writeJsonAtomic(path.resolve(opts.report), report); }
      return report;
    }

    // ============================== NORMAL CAPTURE + ENCODE ==============================
    if (!opts.out) throw new CaptureError('--out is required for capture (or use --dry-run / --no-encode --dump-frames)', 2);
    const out = path.resolve(String(opts.out));
    const enc = resolveEncoderConfig(opts, fps);
    const codecKind = enc.codec === 'hevc_nvenc' || enc.codec === 'libx265' ? 'hevc' : 'h264';
    const segFrames = parseSegment(opts.segment, fps);
    const segs = planSegments(range.startFrame, range.endFrame, segFrames);
    const workDir = path.resolve(opts.workDir || `${out}.parts`);
    const dumpDir = opts.dumpFrames ? path.resolve(String(opts.dumpFrames)) : null;
    const sigDetail = {
      v: 1, width, height, fps, startFrame: range.startFrame, endFrame: range.endFrame,
      segmentFrames: segFrames, encoder: enc, source: srcHash, codecKind,
    };
    const signature = sha16(JSON.stringify(sigDetail));
    log.info(`[capture] enc  : ${enc.codec} preset ${enc.preset} crf/cq ${enc.crf}${enc.tune ? ' tune ' + enc.tune : ''} · ${segs.length} segment(s) × ≤${segFrames} frames · work ${workDir}`);
    if (dumpDir) log.info(`[capture] dump : raw RGBA fallback → ${dumpDir}`);

    await ensureDir(workDir);
    const manifestPath = path.join(workDir, 'manifest.json');
    let manifest = null;
    if (opts.resume && exists(manifestPath)) {
      try { manifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8')); } catch { manifest = null; }
      if (manifest && manifest.signature !== signature) {
        throw new CaptureError(
          `--resume: manifest in ${workDir} was created with a different configuration, app source or range\n` +
          `  manifest: ${manifest.signature} (${manifest.sig?.encoder?.codec || '?'} ${manifest.sig?.encoder?.preset || '?'} crf ${manifest.sig?.encoder?.crf ?? '?'}, source ${manifest.sig?.source})\n` +
          `  current : ${signature} (${enc.codec} ${enc.preset} crf ${enc.crf}, source ${srcHash})\n` +
          `Rerun without --resume to start fresh, or use a different --work-dir.`
        );
      }
    }
    if (!manifest) {
      for (const f of await fsp.readdir(workDir)) {
        if (/^seg_\d+\.(mp4|tmp\.mp4)$/.test(f) || f === 'joined.mp4' || f === 'concat.txt') await fsp.rm(path.join(workDir, f), { force: true });
      }
      manifest = {
        version: 1, mode: 'capture', signature, sig: sigDetail, createdAt: nowStamp(),
        app: { entry: app.entry, root: app.root, test }, gpu: film.renderer,
        width, height, fps, startFrame: range.startFrame, endFrame: range.endFrame, frameCount: range.frames,
        segmentFrames: segFrames,
        segments: segs.map((s) => ({ ...s, file: segFile(s.index), status: 'pending' })),
      };
      await writeJsonAtomic(manifestPath, manifest);
    } else {
      log.info(`[capture] --resume: ${manifest.segments.length} segment(s) recorded in ${workDir}`);
    }

    if (dumpDir) await writeDumpManifest(dumpDir, { width, height, fps, startFrame: range.startFrame, endFrame: range.endFrame, source: { app: app.entry, test, hash: srcHash } });

    // ---- decide which segments can be reused (upfront, so progress totals are right)
    let reused = 0;
    const resumeValid = new Map();
    if (opts.resume) {
      for (const seg of manifest.segments) {
        const segPath = path.join(workDir, seg.file);
        let valid = await isSegmentValid(segPath, { frames: seg.frames, width, height, codecKind }, fps);
        if (valid && dumpDir) valid = await dumpRangeComplete(dumpDir, seg.from, seg.to, frameBytes);
        resumeValid.set(seg.index, valid);
        if (valid) { reused++; log.info(`[capture] resume: ${seg.file} ok (${seg.frames} frames) — skipping capture`); }
        else if (exists(segPath)) log.info(`[capture] resume: ${seg.file} invalid${dumpDir ? ' or dump frames missing' : ''} — re-capturing`);
      }
    }
    const todoSegs = manifest.segments.filter((s) => !resumeValid.get(s.index));
    const todoFrames = todoSegs.reduce((a, s) => a + s.frames, 0);
    const progress = todoFrames > 0
      ? createProgress({ totalFrames: todoFrames, rangeStart: todoSegs[0].from, fps, frameBytes, every: Number(opts.progressEvery) || 15, log, label: 'capture' })
      : null;
    const captureStart = todoFrames > 0 ? performance.now() : null;
    const pageSums = { sent: 0, renderMs: 0, readMs: 0, postMs: 0, elapsedMs: 0 };

    for (const seg of manifest.segments) {
      const segPath = path.join(workDir, seg.file);
      if (resumeValid.get(seg.index)) { seg.status = 'complete'; continue; }
      if (exists(segPath)) await fsp.rm(segPath, { force: true });
      const tmpPath = segPath.replace(/\.mp4$/, '.tmp.mp4');
      await fsp.rm(tmpPath, { force: true });

      const encArgs = buildEncodeArgs(enc, { width, height, fps, frames: seg.frames, outPath: tmpPath, title });
      const encProc = new EncoderProc(encArgs, seg.file);
      const sink = new FrameSink({
        from: seg.from, to: seg.to, frameBytes, dumpDir, enc: encProc, onFrame: progress.onFrame, framePath: frameFile,
      });
      sinkDriver = (req, res, url) => sink.handle(req, res, url);
      let pageStats = null;
      const t0 = performance.now();
      try {
        pageStats = await page.evaluate(pageDriver, { frameStart: seg.from, frameEnd: seg.to, fps, width, height, frameBytes });
        if (sink.error) throw sink.error;
        if (sink.next !== seg.to) {
          throw new CaptureError(`page driver finished at frame ${sink.next}; expected segment end ${seg.to} (${sink.next - seg.from}/${seg.frames} frames received)`);
        }
        if (pageStats.sent !== seg.frames) throw new CaptureError(`page driver reported ${pageStats.sent} frames sent, expected ${seg.frames}`);
        encProc.endInput();
        const r = await encProc.exited;
        if (r.code !== 0) throw new CaptureError(`ffmpeg encode failed for ${seg.file} (exit ${r.code}):\n${encProc.stderr.trim().slice(-4000)}`);
        const info = await inspectMedia(tmpPath, { countFrames: false });
        if (info.frames !== seg.frames || info.video?.width !== width || info.video?.height !== height || info.video?.pixFmt !== 'yuv420p') {
          throw new CaptureError(`segment ${seg.file} failed validation: ${describeMedia(info)} (expected ${seg.frames} frames, ${width}x${height}, yuv420p)`);
        }
        await fsp.rm(segPath, { force: true });
        await fsp.rename(tmpPath, segPath);
        seg.status = 'complete';
        seg.captureSec = round((performance.now() - t0) / 1000, 2);
        seg.encodeSec = seg.captureSec;
        pageSums.sent += pageStats.sent; pageSums.renderMs += pageStats.renderMs; pageSums.readMs += pageStats.readMs; pageSums.postMs += pageStats.postMs; pageSums.elapsedMs += pageStats.elapsedMs;
        await writeJsonAtomic(manifestPath, manifest);
        if (!opts.quiet) log.info(`[capture] ${seg.file} complete: ${seg.frames} frames in ${fmtSecs(seg.captureSec)}`);
      } catch (e) {
        encProc.kill();
        await encProc.exited.catch(() => {});
        await fsp.rm(tmpPath, { force: true }).catch(() => {});
        seg.status = 'failed';
        await writeJsonAtomic(manifestPath, manifest).catch(() => {});
        const tail = encProc.stderr.trim();
        const msg = e instanceof CaptureError ? e.message : String(e?.message || e);
        if (tail && !msg.includes(tail.slice(-60))) throw new CaptureError(`${msg}\n--- ffmpeg stderr ---\n${tail.slice(-4000)}`);
        throw e;
      } finally {
        sinkDriver = null;
      }
    }
    const captureWallSnapshot = captureStart ? (performance.now() - captureStart) / 1000 : null;

    // ---- assemble, audio, review, verify
    const audioArg = opts.audio && opts.audio !== 'none' && opts.audio !== 'no-audio';
    const audioPath = audioArg ? await resolveAudioPath(opts.audio, log) : null;
    const { audioUsed, review } = await assembleAndReview({
      manifest, workDir, out, audioPath, audioBitrate: opts.audioBitrate || '320k', title,
      range: { startFrame: range.startFrame, endFrame: range.endFrame, frames: range.frames }, fps, opts, log,
    });

    const wallSec = (performance.now() - tRun) / 1000;
    const verifyInfo = opts.noVerify ? await inspectMedia(out, { countFrames: false }) : await inspectMedia(out, { countFrames: true });
    const problems = checkOutput(verifyInfo, {
      codecKind, width, height, fps, frames: range.frames,
      profile: codecKind === 'h264' ? 'High' : null,
      level: codecKind === 'h264' ? 51 : null,
      audio: !!audioUsed,
    });
    const dec = await decodeCheck(out);
    if (dec.length) problems.push('decode errors: ' + dec.join('; ').slice(0, 500));

    const n = pageSums.sent || progress?.done || 0;
    const capture = progress ? progress.summary({
      pageElapsedMs: round(pageSums.elapsedMs, 1),
      captureWallSecOverride: captureWallSnapshot,
      avgRenderMs: n ? round(pageSums.renderMs / n, 2) : null,
      avgReadPixelsMs: n ? round(pageSums.readMs / n, 2) : null,
      avgRoundtripMs: n ? round(pageSums.postMs / n, 2) : null,
      avgSinkMs: progress.done ? round(progress.sums.sink / progress.done, 2) : null,
      avgTransferMs: n && progress.done ? round(Math.max(0, pageSums.postMs / n - progress.sums.sink / progress.done), 2) : null,
    }) : null;

    report = {
      tool: `capture.mjs v${VERSION}`, mode: 'capture', startedAt: new Date(Date.now() - wallSec * 1000).toISOString(), finishedAt: nowStamp(),
      wallSec: round(wallSec, 2),
      app: { entry: app.entry, root: app.root, url, test },
      film, gpu: film.renderer,
      config: {
        width, height, fps, startFrame: range.startFrame, endFrame: range.endFrame, frameCount: range.frames,
        durationSec: round(range.frames / fps, 6), segmentFrames: segFrames, frameBytes,
        dumpDir, audio: audioPath, audioBitrate: opts.audioBitrate || '320k', reviewCrf: review?.crf ?? null,
      },
      encoder: enc, signature: signature,
      segments: manifest.segments.map((s) => ({ file: s.file, from: s.from, to: s.to, frames: s.frames, status: s.status, captureSec: s.captureSec ?? null })),
      reusedSegments: reused,
      capture, audio: audioUsed, review,
      output: { path: out, ...verifyInfo },
      problems, ok: problems.length === 0,
    };
    await writeJsonAtomic(path.join(workDir, 'capture-report.json'), report);
    if (opts.report) { await ensureDir(path.dirname(path.resolve(opts.report))); await writeJsonAtomic(path.resolve(opts.report), report); }
    if (opts.cleanup) await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});

    if (!opts.silent) printSummary({ log, report, out, info: verifyInfo, problems, audioUsed, review, verifyLabel: 'browser' });
    if (problems.length && !opts.noVerify) throw new CaptureError(`output verification failed:\n  - ` + problems.join('\n  - '));
    return report;
  } finally {
    sinkDriver = null;
    activeSink = null;
    try { if (browser) await browser.close(); } catch { /* ignore */ }
    if (!serverClosed) { serverClosed = true; await closeServer(server); }
  }
}

// ============================================================================
// Public runCapture entry
// ============================================================================
export async function runCapture(opts = {}) {
  const log = makeLogger(!!opts.quiet);
  const o = { ...opts };
  if (o.test && o.app) throw new CaptureError('use either --test or --app, not both', 2);
  if (o.test && o.width == null) o.width = 3840;
  if (o.test && o.height == null) o.height = 2160;
  if (o.test && o.fps == null) o.fps = 30;
  if (!o.fromFrames && !o.test && !o.app) {
    const dflt = path.join(SINGULARITY_ROOT, 'src', 'index.html');
    if (exists(dflt)) o.app = dflt; else throw new CaptureError('no --app given and src/index.html does not exist (use --test for the built-in test film)', 2);
  }
  if (o.fromFrames) return await runEncodeFromFrames(o, log);
  return await runBrowserCapture(o, log);
}

// ============================================================================
// --selftest : automated end-to-end smoke checks (small resolutions, fast)
// ============================================================================
async function runSelftest(opts, log) {
  const base = path.join(PIPELINE_DIR, 'out', 'selftest');
  await fsp.rm(base, { recursive: true, force: true });
  await ensureDir(base);
  const checks = [];
  const rec = (name, ok, detail = '') => {
    checks.push({ name, ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  };
  let failed = false;

  try {
    // --- 0) ffmpeg + ffprobe availability & GPU info (from first capture)
    // --- 1) two-segment capture + audio mux, then resume
    const wav = path.join(base, 'tone_1s.wav');
    {
      const r = await runTool(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=48000:duration=1', '-ac', '2', '-c:a', 'pcm_s16le', wav]);
      if (r.code !== 0) throw new CaptureError('could not synthesise selftest WAV: ' + r.stderr);
    }
    const out1 = path.join(base, 'selftest_540p.mp4');
    const rep1 = await runCapture({
      test: true, width: 960, height: 540, fps: 30, startFrame: 0, endFrame: 30,
      out: out1, segment: '15f', codec: 'libx264', preset: 'veryfast', crf: 20,
      audio: wav, quiet: true, silent: true, workDir: out1 + '.parts', cleanup: false,
    });
    const i1 = await inspectMedia(out1, { countFrames: true });
    rec('capture 30 frames @960x540 with 2 segments', i1.frames === 30 && i1.video?.width === 960 && i1.video?.height === 540, describeMedia(i1));
    rec('audio mux: AAC 48 kHz stereo (nominal 320k target)', !!i1.audio && i1.audio.codec === 'aac' && i1.audio.sampleRate === 48000 && i1.audio.channels === 2 && (i1.audio.bitRate || 0) >= 160000, i1.audio ? `aac ${i1.audio.sampleRate}Hz ${i1.audio.channels}ch ${Math.round((i1.audio.bitRate || 0) / 1000)}kbps avg dur ${i1.audio.duration}` : 'missing');
    rec('output checks: frames/duration/pix_fmt/BT.709/faststart', rep1.problems.length === 0, rep1.problems.join('; ') || 'all pass');

    // resume: same command with resume=true must reuse both segments
    const rep1b = await runCapture({
      test: true, width: 960, height: 540, fps: 30, startFrame: 0, endFrame: 30,
      out: out1, segment: '15f', codec: 'libx264', preset: 'veryfast', crf: 20,
      audio: wav, quiet: true, silent: true, workDir: out1 + '.parts', resume: true,
    });
    rec('resume reuses completed segments', rep1b.reusedSegments === 2, `reused ${rep1b.reusedSegments}/2, got ${rep1b.segments?.length} segments`);

    // --- 2) frame-dump fallback: dump 12 frames -> encode from frames in 2 segments
    const dumpDir = path.join(base, 'frames_12');
    await runCapture({ test: true, width: 640, height: 360, fps: 30, startFrame: 0, endFrame: 12, dumpFrames: dumpDir, noEncode: true, quiet: true, silent: true });
    const dm = JSON.parse(await fsp.readFile(path.join(dumpDir, 'capture.json'), 'utf8'));
    rec('frame dump wrote 12 raw RGBA frames', dm.frameCount === 12 && exists(frameFile(dumpDir, 11)) && fs.statSync(frameFile(dumpDir, 11)).size === 640 * 360 * 4);
    const out2 = path.join(base, 'from_frames_360p.mp4');
    const rep2 = await runCapture({ fromFrames: dumpDir, out: out2, segment: '6f', codec: 'libx264', preset: 'veryfast', crf: 20, quiet: true, silent: true });
    const i2 = await inspectMedia(out2, { countFrames: true });
    rec('encode from frame dump (2 segments, 12 frames)', i2.frames === 12 && i2.video?.width === 640 && rep2.problems.length === 0, describeMedia(i2) + (rep2.problems.length ? ' | ' + rep2.problems.join('; ') : ''));

    // --- 3) barcode: raw dump frames decode to their global frame index
    const bcBad = [];
    for (const f of [0, 5, 11]) {
      const got = decodeBarcodeRaw(frameFile(dumpDir, f), 640, 360);
      if (got !== f) bcBad.push(`frame ${f} -> ${got}`);
    }
    rec('frame-index barcode decode (raw dump: frames 0, 5, 11)', bcBad.length === 0, bcBad.join(', ') || 'indices match');

    // --- 4) barcode + orientation through the encoded video (decode frames from MP4)
    try {
      const g0 = await decodeBarcodeVideo(out2, 0, 640, 360, path.join(base, 'tmp_probe'));
      const g1 = await decodeBarcodeVideo(out2, 11, 640, 360, path.join(base, 'tmp_probe'));
      rec('frame-index barcode decode through encoded MP4 (frames 0, 11)', g0 === 0 && g1 === 11, `decoded ${g0}, ${g1}`);
    } catch (e) { rec('frame-index barcode decode through encoded MP4', false, e.message); }

    // --- 5) resolution switch: 1280x720 (16:9) single pass, no audio
    const out3 = path.join(base, 'selftest_720p.mp4');
    const rep3 = await runCapture({ test: true, width: 1280, height: 720, fps: 30, startFrame: 30, endFrame: 45, out: out3, segment: '0', codec: 'libx264', preset: 'veryfast', crf: 20, quiet: true, silent: true, workDir: out3 + '.parts' });
    const i3 = await inspectMedia(out3, { countFrames: true });
    rec('sub-range capture (frames 30..44, 1280x720)', i3.frames === 15 && rep3.problems.length === 0 && rep3.config.startFrame === 30 && rep3.config.endFrame === 45, describeMedia(i3));
  } catch (e) {
    failed = true;
    rec('selftest aborted', false, String(e?.message || e));
    console.error(e?.stack || e);
  }
  console.log('');
  const passed = checks.filter((c) => c.ok).length;
  console.log(`[selftest] ${passed}/${checks.length} checks passed${failed ? ' — FAILED' : ''}`);
  try { await writeJsonAtomic(path.join(base, 'selftest-report.json'), { finishedAt: nowStamp(), checks, passed, total: checks.length }); } catch {}
  return failed || passed !== checks.length ? 1 : 0;
}

// ============================================================================
// Barcode QA helpers (used by --selftest and pipeline-bench.mjs)
// Geometry must match drawOverlay() in test.html:
//   OW=1920 OH=1080 · 12 cells · cell 24 · gap 4 · bx=OW-48-(12*28-4) · by=990
// ============================================================================
const BC = { OW: 1920, OH: 1080, bits: 12, cell: 24, gap: 4, bx: 1540, by: 990 };

function sampleBarcode(buf, width, height, topDown, channels = 4) {
  let value = 0;
  for (let b = 0; b < BC.bits; b++) {
    const ox = BC.bx + b * (BC.cell + BC.gap) + BC.cell / 2;
    const oy = BC.by + BC.cell / 2;
    const x = clampNum(Math.floor((ox / BC.OW) * width), 0, width - 1);
    let y;
    if (topDown) y = clampNum(Math.floor((oy / BC.OH) * height), 0, height - 1);
    else y = clampNum(height - 1 - Math.floor((oy / BC.OH) * height), 0, height - 1);
    let lum = 0, cnt = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = clampNum(x + dx, 0, width - 1), yy = clampNum(y + dy, 0, height - 1);
      const k = (yy * width + xx) * channels;
      lum += 0.2126 * buf[k] + 0.7152 * buf[k + 1] + 0.0722 * buf[k + 2];
      cnt++;
    }
    if (lum / cnt > 128) value |= (1 << b);
  }
  return value;
}

/** Decode the 12-bit frame-index barcode from a raw bottom-up RGBA frame dump. */
export function decodeBarcodeRaw(file, width, height) {
  const buf = fs.readFileSync(file);
  if (buf.length !== width * height * 4) throw new Error(`raw frame ${file}: size ${buf.length} != ${width * height * 4}`);
  return sampleBarcode(buf, width, height, false, 4);
}

/** Decode the barcode from frame N of an encoded MP4 (extracts top-down RGB24 via ffmpeg). */
export async function decodeBarcodeVideo(mp4, frame, width, height, tmpPrefix) {
  const rgbPath = `${tmpPrefix}_${frame}.rgb`;
  const r = await runTool(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-nostdin', '-i', mp4, '-vf', `select=eq(n\\,${frame})`, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', rgbPath]);
  if (r.code !== 0) throw new Error(`ffmpeg frame extract failed: ${(r.stderr || '').trim().slice(-400)}`);
  const buf = await fsp.readFile(rgbPath);
  await fsp.rm(rgbPath, { force: true });
  if (buf.length !== width * height * 3) throw new Error(`extracted rgb size ${buf.length} != ${width * height * 3}`);
  return sampleBarcode(buf, width, height, true, 3);
}

// ============================================================================
// CLI
// ============================================================================
async function main() {
  const argv = process.argv.slice(2);
  let raw;
  try { raw = parseArgs(argv); } catch (e) { console.error('[capture] ' + e.message); process.exitCode = 2; return; }
  if (raw.help || argv.length === 0) { console.log(HELP); return; }
  if (raw._.length) { console.error(`[capture] unexpected positional argument(s): ${raw._.join(' ')}\nRun with --help for usage.`); process.exitCode = 2; return; }

  if (raw.selftest) {
    const code = await runSelftest(raw, makeLogger(true));
    process.exitCode = code;
    return;
  }

  try {
    if (raw.test && raw.app) throw new CaptureError('use either --test or --app, not both', 2);
    // CLI defaults for --out
    if (!raw.out && !raw.fromFrames && !raw.dryRun && !raw.noEncode) {
      raw.out = raw.test ? path.join(PIPELINE_DIR, 'out', 'test.mp4') : path.join(SINGULARITY_ROOT, 'out', 'THE_LAST_EQUATION_4K_master.mp4');
    }
    if (raw.review && !raw.reviewOut && raw.out) raw.reviewOut = String(raw.out).replace(/\.mp4$/i, '') + '_1080p.mp4';
    const report = await runCapture(raw);
    if (report?.mode === 'dry-run' && report.allZeroFirst && !raw.allowZero) {
      console.error('[capture] dry-run: first frame readback is entirely zero — check the app contract.');
      process.exitCode = 3;
    }
  } catch (e) {
    console.error('\n[capture] ERROR: ' + (e?.message || e));
    if (e?.stack && process.env.CAPTURE_DEBUG) console.error(e.stack);
    process.exitCode = e?.exitCode || 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === __filename.toLowerCase()) {
  main().catch((e) => { console.error('[capture] fatal:', e?.stack || e); process.exitCode = 1; });
}
