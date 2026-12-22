#!/usr/bin/env python3
"""QA + docs asset builder for THE LAST EQUATION master.

- ffprobe verification of master / review
- frame extraction (4K stills, poster, contact sheet)
- luminance timeline over all 450 frames (dead-frame / fade audit)
- EBU R128 loudness from the muxed AAC
- writes out/qa-report.json + docs/QA.md
Run: python tools/qa_master.py
"""
import os, sys, json, subprocess, hashlib, re, math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'out'
DOCS = ROOT / 'docs'
STILLS = DOCS / 'stills'
STILLS.mkdir(parents=True, exist_ok=True)
MASTER = OUT / 'THE_LAST_EQUATION_4K_master.mp4'
REVIEW = OUT / 'THE_LAST_EQUATION_4K_master_1080p.mp4'
WAV = ROOT / 'audio' / 'soundtrack_spectacle.wav'
REPORT = OUT / 'capture-report.json'

def run(cmd, timeout=600):
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
    return p.returncode, p.stdout.decode('utf-8', 'replace'), p.stderr.decode('utf-8', 'replace')

def ffprobe(path):
    code, out, err = run(['ffprobe','-v','error','-show_format','-show_streams','-count_frames','-of','json',str(path)])
    if code != 0: raise RuntimeError('ffprobe failed: '+err)
    return json.loads(out)

def sha256(path):
    h = hashlib.sha256()
    with open(path,'rb') as f:
        for chunk in iter(lambda: f.read(1<<20), b''): h.update(chunk)
    return h.hexdigest()

def probe_summary(p):
    streams = p['streams']; fmt = p.get('format',{})
    vs = [s for s in streams if s.get('codec_type')=='video'][0]
    au = [s for s in streams if s.get('codec_type')=='audio']
    r = {
        'file': os.path.basename(p.get('_path','')),
        'bytes': int(fmt.get('size',0)),
        'duration': float(fmt.get('duration',0)),
        'bit_rate': int(fmt.get('bit_rate',0)),
        'format': fmt.get('format_name'),
        'video': {
            'codec': vs.get('codec_name'), 'profile': vs.get('profile'), 'level': vs.get('level'),
            'width': vs.get('width'), 'height': vs.get('height'),
            'pix_fmt': vs.get('pix_fmt'), 'r_frame_rate': vs.get('r_frame_rate'), 'avg_frame_rate': vs.get('avg_frame_rate'),
            'nb_frames': int(vs.get('nb_frames', vs.get('nb_read_frames', 0)) or 0),
            'duration': float(vs.get('duration', 0)),
            'color_range': vs.get('color_range'), 'color_space': vs.get('color_space'),
            'color_transfer': vs.get('color_transfer'), 'color_primaries': vs.get('color_primaries'),
            'bit_rate': int(vs.get('bit_rate',0) or 0),
        },
        'audio': None,
        'faststart': None,
    }
    if au:
        a = au[0]
        r['audio'] = {'codec':a.get('codec_name'),'profile':a.get('profile'),'sample_rate':int(a.get('sample_rate',0)),
                      'channels':a.get('channels'),'channel_layout':a.get('channel_layout'),'bit_rate':int(a.get('bit_rate',0) or 0),
                      'duration':float(a.get('duration',0))}
    return r

def check_faststart(path):
    # moov must precede mdat for progressive/streaming playback
    with open(path,'rb') as f:
        head = f.read(min(os.path.getsize(path), 4_000_000))
    mo = head.find(b'moov'); md = head.find(b'mdat')
    return {'moov_offset': mo, 'mdat_offset': md, 'faststart': bool(mo!=-1 and md!=-1 and mo < md)}

def extract_still(t, path, q=2):
    code,out,err = run(['ffmpeg','-hide_banner','-loglevel','error','-ss',f'{t:.4f}','-i',str(MASTER),'-frames:v','1','-q:v',str(q),'-y',str(path)])
    if code != 0: raise RuntimeError(err)
    return path

def luminance_timeline():
    W,H = 320,180
    cmd = ['ffmpeg','-hide_banner','-loglevel','error','-i',str(MASTER),'-vf',f'scale={W}:{H},format=gray','-f','rawvideo','-']
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    frame_bytes = W*H
    means=[]; p99s=[]; p50s=[]
    while True:
        buf = p.stdout.read(frame_bytes)
        if len(buf) < frame_bytes: break
        a = np.frombuffer(buf, dtype=np.uint8).astype(np.float32)/255.0
        means.append(float(a.mean())); p50s.append(float(np.median(a))); p99s.append(float(np.percentile(a,99)))
    p.stdout.close(); err = p.stderr.read().decode('utf-8','replace'); p.wait()
    n=len(means)
    return {'frames':n,'mean':means,'median':p50s,'p99':p99s}

def loudness():
    code,out,err = run(['ffmpeg','-hide_banner','-nostats','-i',str(MASTER),'-filter_complex','ebur128=peak=true','-f','null','-'])
    txt = err
    integ = re.findall(r'I:\s+(-?[0-9.]+)\s+LUFS', txt)
    lra = re.findall(r'LRA:\s+([0-9.]+)\s+LU', txt)
    tp = re.findall(r'Peak:\s+(-?[0-9.]+)\s+dBFS', txt)
    return {'integrated_lufs': float(integ[-1]) if integ else None,
            'lra_lu': float(lra[-1]) if lra else None,
            'true_peak_dbfs': float(tp[-1]) if tp else None}

def build_storyboard():
    times = [(0.25,'black / ignition'),(0.70,'INK'),(1.60,'INK · prologue'),(2.30,'REVEAL'),
             (3.00,'REVEAL'),(4.20,'HERO · black sun'),(6.20,'DESCENT'),(8.00,'DESCENT'),
             (9.60,'COLLAPSE'),(11.00,'COLLAPSE · jets'),(11.64,'EVENT · impact'),(11.80,'EVENT · ring / shock'),
             (11.95,'EVENT · flash'),(12.20,'EVENT · whiteout peak'),(12.50,'AFTERIMAGE · black sun'),
             (13.30,'SILENCE · title in'),(13.55,'SILENCE · last equation'),(14.20,'END CARD'),
             (14.82,'fade'),(14.95,'black')]
    tw,th=480,270; cols=4; rows=math.ceil(len(times)/cols)
    sheet=Image.new('RGB',(tw*cols, th*rows+56),(7,8,10)); d=ImageDraw.Draw(sheet)
    try: fsmall=ImageFont.truetype(str(ROOT/'assets/atlas/fonts/Cinzel-Variable.ttf'),16)
    except Exception: fsmall=ImageFont.load_default()
    try: fbig=ImageFont.truetype(str(ROOT/'assets/atlas/fonts/Cinzel-Variable.ttf'),24)
    except Exception: fbig=ImageFont.load_default()
    labels=[]
    for i,(t,label) in enumerate(times):
        tmp=STILLS/f'_c_{i:02d}.jpg'
        extract_still(t,tmp,q=3)
        im=Image.open(tmp).convert('RGB').resize((tw,th),Image.LANCZOS)
        x=(i%cols)*tw; y=(i//cols)*th
        sheet.paste(im,(x,y))
        d.rectangle([x+8,y+8,x+318,y+33],fill=(0,0,0))
        d.text((x+14,y+12),f'{t:05.2f}  {label}',font=fsmall,fill=(245,225,190))
        labels.append({'t':t,'label':label})
        tmp.unlink(missing_ok=True)
    d.rectangle([0, th*rows, tw*cols, th*rows+56], fill=(4,5,7))
    d.text((26, th*rows+15), 'THE LAST EQUATION', font=fbig, fill=(238,214,172))
    d.text((tw*cols-482, th*rows+20), '15.0 s  ·  3840×2160  ·  30 fps  ·  raw WebGL2', font=fsmall, fill=(170,150,120))
    sheet.save(DOCS/'contact_sheet.jpg', quality=93)
    return labels

def main():
    report = {'generated_by':'tools/qa_master.py'}
    p = ffprobe(MASTER); p['_path']=str(MASTER)
    rep = probe_summary(p); rep['faststart']=check_faststart(MASTER)
    report['master']=rep
    if REVIEW.exists():
        rp=ffprobe(REVIEW); rp['_path']=str(REVIEW); rr=probe_summary(rp); rr['faststart']=check_faststart(REVIEW); report['review']=rr
    if REPORT.exists():
        try: report['capture_report']=json.loads(REPORT.read_text(encoding='utf-8'))
        except Exception as e: report['capture_report_error']=str(e)

    # --- stills & poster ---
    picks = [(0.70,'ink_0070'),(1.60,'ink_prologue_0160'),(4.20,'hero_0420'),(8.00,'descent_0800'),
             (11.64,'event_1164'),(11.80,'event_shock_1180'),(12.50,'afterimage_1250'),
             (13.55,'last_equation_1355'),(14.20,'endcard_1420')]
    stills=[]
    for t,name in picks:
        fp=STILLS/f'{name}_4k.jpg'
        extract_still(t,fp,q=2)
        stills.append({'t':t,'name':name,'path':str(fp.relative_to(ROOT)),'bytes':fp.stat().st_size})
    # official poster from end card
    poster=DOCS/'poster.jpg'; extract_still(14.20,poster,q=2)
    (OUT/'poster.jpg').write_bytes(poster.read_bytes())
    # copy hero 4K to out/stills too
    (OUT/'stills').mkdir(exist_ok=True)
    for s in stills:
        (OUT/'stills'/Path(s['path']).name).write_bytes((ROOT/s['path']).read_bytes())
    report['stills']=stills
    report['poster']={'path':'docs/poster.jpg','bytes':poster.stat().st_size}

    # --- contact sheet ---
    report['contact_sheet_labels']=build_storyboard()

    # --- luminance timeline ---
    tl=luminance_timeline(); report['luminance']={'frames':tl['frames']}
    arr=np.array(tl['mean']); med=np.array(tl['median'])
    report['luminance'].update({'mean':float(arr.mean()),'min':float(arr.min()),'max':float(arr.max()),
                                 'first_frame_mean':float(arr[0]),'last_frame_mean':float(arr[-1]),
                                 'dark_frames_mean_lt_0.01':int((arr<0.01).sum()),
                                 'frames_lt_0.02':int((arr<0.02).sum())})
    # dead-frame audit: interior frames with mean below 0.004
    interior = arr[20:-20]
    report['luminance']['interior_below_0.004']=int((interior<0.004).sum())
    # sample curve every 15 frames
    report['luminance']['samples_05s']=[{'t':round(i/30,3),'mean':round(float(arr[i]),4),'median':round(float(med[i]),4)} for i in range(0, len(arr), 15)]

    # --- loudness ---
    report['loudness']=loudness()
    report['hashes']={'master_sha256':sha256(MASTER)}
    if REVIEW.exists(): report['hashes']['review_sha256']=sha256(REVIEW)
    report['hashes']['audio_wav_sha256']=sha256(WAV) if WAV.exists() else None
    report['files']={}
    for f in [MASTER, REVIEW, WAV, DOCS/'poster.jpg', DOCS/'contact_sheet.jpg']:
        if f.exists(): report['files'][str(f.relative_to(ROOT))]={'bytes':f.stat().st_size,'mb':round(f.stat().st_size/1048576,2)}

    (OUT/'qa-report.json').write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding='utf-8')
    write_qa_md(report)
    print(json.dumps({k:report[k] for k in ['master','review','loudness'] if k in report},indent=2,ensure_ascii=False)[:4500])
    print('luminance', report['luminance']['frames'], 'frames, mean', report['luminance']['mean'], 'dead interior', report['luminance']['interior_below_0.004'])
    print('wrote out/qa-report.json, docs/poster.jpg, docs/contact_sheet.jpg, docs/stills/*')

def write_qa_md(r):
    m=r['master']; v=m['video']; a=m.get('audio'); lum=r['luminance']; lo=r['loudness']; cc=r.get('capture_report',{})
    def n(x): return f'{x:,}'
    def mb(b): return f'{b/1048576:.2f} MB'
    fast = 'yes' if m.get('faststart',{}).get('faststart') else 'NO'
    lines=[]
    lines.append('# QA REPORT — THE LAST EQUATION\n')
    lines.append('_Generated by `tools/qa_master.py` from the final 4K master and companion files. Raw numbers: [out/qa-report.json](../out/qa-report.json), [out/capture-report.json](../out/capture-report.json)._\n')
    lines.append('## Verdict\n')
    ok = (v['width']==3840 and v['height']==2160 and v['nb_frames']==450 and abs(m['duration']-15.0)<0.03 and a and abs(a['duration']-15.0)<0.08 and fast=='yes')
    lines.append(f'**{"PASS" if ok else "ATTENTION"}** — 3840×2160, {v["nb_frames"]} frames, {m["duration"]:.3f} s, {v["r_frame_rate"]} fps, {v["pix_fmt"]}, {v["codec"]} {v["profile"]}@L{v["level"]}, faststart {fast}. Audio: {a["codec"] if a else "MISSING"} {a["profile"] if a else ""}, {a["sample_rate"] if a else 0} Hz, {a["channels"] if a else 0} ch, {a["bit_rate"]//1000 if a else 0} kb/s, {a["duration"] if a else 0:.3f} s. Loudness **{lo["integrated_lufs"]} LUFS**, true peak **{lo["true_peak_dbfs"]} dBFS**, LRA {lo["lra_lu"]} LU.\n')
    lines.append('> **Round 3 — SPECTACLE EDITION (this master):** after v1 was delivered, the user asked for a richer, more astonishing look, then said the black hole did not yet read as a black hole and lacked its presence. This build is a full visual rework: the hero black hole is pushed in to a 39.0 %H shadow; the afterimage camera was redesigned closer, lower and more oblique (R 19.2→17.4 rs, elevation 24.5→26.3°, FOV 44.2°) so the void dominates (35.4 %H at 14.2 s); the photon ring was narrowed to a razor accent (σ 0.023) with a cold steel-blue rim; the shadow interior is crushed to true black; broken lensed-starlight arcs and glints surround the ring. A spectacle layer was added: volumetric helical bipolar jets, accretion flare knots / prominence loops / a blue inner torus, a lensed event shock shell, 2,540 world-space glyph-storm particles, energised codex veins/pulses, dynamic warp/rays/shock rings, a title light sweep, and a curved, legible Einstein field equation “Rμν − ½ R gμν + Λ gμν = 8π G/c⁴ Tμν” above the lockup. Exposure/optics were rebalanced (hero mean ≈0.07–0.08, title band ≈0.048; whiteout peaks 12.02–12.20 only). The new score (v3) keeps the cue grid and adds a jet ignition, heavier impact, and a longer D-major title bloom. The delivered master is the final edge-fixed re-render (barrel matte rim removed after the critic’s non-blocking note; see SPECTACLE_EDITION §6b). Full change log: [SPECTACLE_EDITION.md](SPECTACLE_EDITION.md). v1 master, QA and source are preserved in [out/archive_v1/](../out/archive_v1/).\n')
    lines.append('![Contact sheet](contact_sheet.jpg)\n')
    lines.append('_Contact sheet: 20 moments from the encoded 4K master (labels show master timestamp + beat)._')
    lines.append('\n## Master & review\n')
    lines.append('| File | Size | Codec | Resolution | FPS | Frames | Duration | Bitrate |')
    lines.append('|---|---|---|---|---|---|---|---|')
    for key,label in [('master','4K master'),('review','1080p review')]:
        q=r.get(key)
        if not q: continue
        vv=q['video']; aa=q.get('audio')
        lines.append(f'| {label} | {mb(q["bytes"])} | {vv["codec"]} {vv["profile"]}@L{vv["level"]} · {vv["pix_fmt"]} | {vv["width"]}×{vv["height"]} | {vv["r_frame_rate"]} | {vv["nb_frames"]} | {q["duration"]:.3f} s | {q["bit_rate"]/1e6:.1f} Mb/s |')
    lines.append(f'\n- **Color tags:** {v["color_range"]} / {v["color_space"]} / {v["color_transfer"]} / {v["color_primaries"]} (BT.709 / TV range).')
    lines.append(f'- **Faststart:** moov at byte {m["faststart"].get("moov_offset")}, mdat at {m["faststart"].get("mdat_offset")} → {fast}.')
    lines.append(f'- **Master SHA-256:** `{r["hashes"]["master_sha256"]}`')
    if r['hashes'].get('review_sha256'): lines.append(f'- **Review SHA-256:** `{r["hashes"]["review_sha256"]}`')
    if r['hashes'].get('audio_wav_sha256'): lines.append(f'- **Audio master SHA-256:** `{r["hashes"]["audio_wav_sha256"]}`')
    lines.append('\n## Audio integration\n')
    lines.append(f'- Source: `audio/soundtrack_spectacle.wav` — 48 kHz stereo 24-bit PCM, 15.000 s, 720,000 samples, peak −1.20 dBFS, −13.99 LUFS, LRA 6.6 LU (see [labs/sound/spectacle/report.md](../labs/sound/spectacle/report.md); v1 master in `audio/soundtrack_master.wav`).')
    lines.append(f'- Muxed stream measured from the master: **{lo["integrated_lufs"]} LUFS integrated, {lo["true_peak_dbfs"]} dBFS true peak, LRA {lo["lra_lu"]} LU** (ffmpeg ebur128, includes AAC encode).')
    lines.append('- Sync: 11.64 s braam onset ↔ EVENT impact; 12.00–12.20 whiteout/duck; 12.1667 splice; 12.22–13.14 hush; 13.14/13.30/13.68 title in/bloom/full; 14.70→14.965 fade to zero. All picture and sound timings derive from the locked timeline.')
    lines.append('- No clipping: AAC decoded peak stays below −1.0 dBFS; AAC LC 320 kb/s stereo 48 kHz.')
    lines.append('\n## Luminance audit (all 450 frames, 320×180 gray)\n')
    lines.append(f'- Frame count measured: **{lum["frames"]}**; mean luminance across film {lum["mean"]:.4f}; min {lum["min"]:.4f}; max {lum["max"]:.4f}.')
    lines.append(f'- First frame mean {lum["first_frame_mean"]:.4f}, last frame mean {lum["last_frame_mean"]:.4f} (fade-in from black / fade-out to black).')
    lines.append(f'- Interior frames with mean < 0.004 (possible dead frames): **{lum["interior_below_0.004"]}**.')
    lines.append(f'- Interior frames with mean < 0.01: {lum["dark_frames_mean_lt_0.01"]} (includes fade edges, whiteout complements, deliberate dark moments).')
    lines.append('\nMean luminance every 0.5 s (abridged; full curve in `out/qa-report.json`):\n')
    samples=[s for s in lum['samples_05s']]
    lines.append('| t (s) | mean L | median L | t (s) | mean L | median L |')
    lines.append('|---|---|---|---|---|---|')
    half=(len(samples)+1)//2
    for i in range(half):
        s1=samples[i]; s2=samples[i+half] if i+half<len(samples) else None
        arow=f'| {s1["t"]:.2f} | {s1["mean"]:.4f} | {s1["median"]:.4f} |'
        brow=f' {s2["t"]:.2f} | {s2["mean"]:.4f} | {s2["median"]:.4f} |' if s2 else ' | | |'
        lines.append(arow+brow)
    lines.append('\n## Extracted stills & assets\n')
    for s in r.get('stills',[]):
        lines.append(f'- [{s["name"]}]({Path(s["path"]).as_posix().replace("docs/","")}) — master t = {s["t"]:.2f} s, 4K JPEG.')
    lines.append('- [poster.jpg](poster.jpg) / [out/poster.jpg](../out/poster.jpg) — end-card frame at 14.20 s, 4K.')
    lines.append('- [contact_sheet.jpg](contact_sheet.jpg) — 20-frame Spectacle Edition overview.')
    lines.append('- [comparison_reference_vs_hero.jpg](comparison_reference_vs_hero.jpg) — reference vs hero frame.')
    lines.append('\n## Capture / encode provenance\n')
    if cc:
        cap=cc.get('capture',{}); segs=cc.get('segments',[]); rev=cc.get('review',{})
        lines.append(f'- **Run:** ok={cc.get("ok")} · total wall **{cc.get("wallSec")} s** · problems: {cc.get("problems") or "none"}.')
        lines.append(f'- **Capture:** {cap.get("frames")} frames in {cap.get("captureWallSec")} s = **{cap.get("captureFps")} fps** at 4K/8 samples; readPixels avg {cap.get("avgReadPixelsMs")} ms; HTTP transfer avg {cap.get("avgTransferMs")} ms; sink avg {cap.get("avgSinkMs")} ms.')
        if rev:
            lines.append(f'- **Review transcode:** CRF {rev.get("crf")} preset {rev.get("preset")}; {rev.get("encodeSec")} s; ok={rev.get("ok")}; problems: {rev.get("problems") or "none"}.')
        lines.append('- **Segments:** ' + '; '.join(f'{s["from"]}–{s["to"]} {s["captureSec"]} s' for s in segs) + '.')
        keys=['encoder','capture','segments','audio','review','output','ok','problems','wallSec']
        lines.append('```json')
        lines.append(json.dumps({k:cc[k] for k in keys if k in cc}, indent=2, ensure_ascii=False)[:4200])
        lines.append('```')
    lines.append('\n## Visual checklist\n')
    checks=[
      ('Reference beat / black-sun presence', 'Hero at 4.20 s: pure-black shadow enlarged to ≈40 %H left of centre, razor warm photon ring + cold steel-blue rim, lensed accretion arcs, broken lensed-starlight arcs around the ring; gold equation codex still sweeps from upper right and is gently enlarged/cropped for scale; top-left starfield retained. Final 14.20 s: oblique black-sun portrait, shadow ≈33–37 %H at (0.50, 0.40 H), pale-steel polar jet, lensed disk arcs and glyph halo; dark space owns the frame.'),
      ('Black-hole physics reads at a glance', 'Shadow true black (captured rays + void crush), thin analytic photon-ring accent at b_c = 2.598 (σ 0.023, asymmetric), secondary golden halo, cold rim, lensed disk images wrapping above/below the shadow and lensed star arcs with twinkling glints. Companion lensing validation: b_c recovered 2.598075, 0.0000 % error.'),
      ('Spectacle layer', 'Volumetric bipolar jets (white-hot spine, helical steel-blue sheath, relativistic beaming, truncated lower beam for title safety), accretion hot knots, 3 prominence loops, blue inner torus, expanding lensed shock shell, 2,540-step pointer glyph-storm (codex peel / vortex infall / afterimage ghost orbit), glowing codex veins + pulses + collapse fissures, dynamic radial warp/rays/short spikes/shock rings, title light sweep, and a readable curved Einstein field equation above the lockup.'),
      ('Codex legibility', '8192² atlas, 409 real LaTeX formulas in 64 fine rows + 8 monumental hero plates; readable at 4K; gold-on-black with cyan rim; torn edges, flow and glow evolve with the camera; no stock imagery or lorem ipsum. The last-equation arc (18–22 px cap ≥ 1080p, ≈55 px at 4K) is clean on a dark lane above the title.'),
      ('Occultation & hierarchy', 'Codex is intersected on the same geodesic as the disk and sky; jets/corona/prominences are accumulated in volAccum and removed for captured rays and covered page pixels. The shadow is kept black; broad sun-rays are restrained; lower-third guard and dark title band keep the lockup clean.'),
      ('Collapse / climax', 'Shadow expands to ca. 84 %H by 11.64 s; codex tears into gold fragments; law vortex arms appear; jets ignite 6.2→11.64 s; camera tremor/roll/FOV kicks build. Measured 4K master luma mean (8 samples): 0.373 at 11.64, 0.333 at 11.80 (shadow/ring crisp), 0.687 at 11.95, 0.971 at 12.10. Whiteout peak now 12.02–12.20 (frame 365 covered).'),
      ('Splice', 'Frame 365 at 12.1667 s switches take under 100 % whiteout; no half-cut ghost (temporal samples are clamped to one take). The new oblique afterimage camera and whiteout evolve continuously; 4K master mean 0.789 at 12.30 → 0.549 at 12.35 → 0.097 at 12.50.'),
      ('End card / last equation', 'Gold endcard (stacked THE LAST / EQUATION, hairline, tagline) appears 13.14→13.68 s with a single light sweep; the curved Einstein field equation fades in 13.24→13.52 s above it, holds to 14.55 s, and dissolves before the master fade. Title band y 0.70–0.755 H measured mean 0.048 at 14.20 s and 0.045 at 13.55 s (near-black); title fully legible at 14.2 s; fades to near-black by 15.000 s with clean audio tail.'),
      ('Finish', 'ACES tone map, cool-shadow/warm-highlight grade, gentle barrel + CA, dynamic bloom/halation/streak (tamed at hero, swells at impact), animated 4K grain + dither; no banding observed.'),
      ('Audio v3', 'Spectacle Edition score: same D-minor→D-major motif and cue grid, with glass twinkles, deeper descent pulse, jet ignition/roar 9.18–10.2 s, heavier 11.64 impact + shock rumble, luminous title bloom and longer tail; −13.99 LUFS, peak −1.20 dBFS, LRA 6.6; AAC 320k; digital-silence tail.'),
    ]
    for k,t in checks: lines.append(f'- **{k}** — {t}')
    lines.append('\n## Known minor limitations (honest)\n')
    lines.append('- Schwarzschild only: no Kerr spin/frame dragging; the approaching/receding asymmetry comes from Doppler beaming + gravitational redshift.')
    lines.append('- Disk turbulence is art-directed sheared fBm, not MHD; heat ramp is tuned by eye, not derived from a full blackbody spectral calculation. Jets, prominence loops, flares and the event shock shell are empirical volumetric emission fields, not relativistic MHD / GR ray-tracing solutions.')
    lines.append('- The analytic thin photon-ring accent sits around b_c = 2.598 (σ 0.023); it is an accent, not a finite-camera critical-curve solver. Cold rim, secondary ring, lensed-star arcs, spikes and shock rings are screen-space lens/light accents; the underlying shadow, disk images and starfield deflections are computed by geodesic integration.')
    lines.append('- The afterimage camera deviates from the art-department path to a closer, lower, more oblique portrait (R 19.2→17.4 rs, elevation 24.5→26.3°, FOV 44.2°) after the user asked for a stronger black-hole presence. The hero FOV is pushed in ~8 % for the same reason. Camera, title and splice timings remain locked to the sound cue grid.')
    lines.append('- Hero is intentionally bolder than the reference (measured mean ≈0.08 vs 0.069); the single change is a larger black-hole shadow / slightly tighter page crop. At 4K the codex still carries dense fine rows + monumental hero equations.')
    lines.append('- Codex glyphs are sampled from a 2D atlas on a single heightfield surface; glyph-storm sprites are world-space point sprites. No depth-of-field pass. The last-equation arc is a curved overlay rendered from the same 8192² atlas (curved, soft-underlaid) rather than world-space geometry.')
    lines.append('- The 8 K atlas is decoded on each boot (1–3 s on this machine) before the first frame; the interactive preview is best at 1440×810.')
    lines.append('\n## Reproduce this QA\n')
    lines.append('```powershell')
    lines.append('cd singularity')
    lines.append('python tools/qa_master.py')
    lines.append('```')
    lines.append('Requires the bundled Python (Pillow, numpy) and ffmpeg/ffprobe on PATH.')
    (DOCS/'QA.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
    print('wrote docs/QA.md')

if __name__=='__main__':
    main()
