'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { COLOR_LOOKS, getExportDimensions } = require('./pro-edit');

const LOW_MEM = Boolean(process.env.RENDER || process.env.RAILWAY_ENVIRONMENT || process.env.LOW_MEMORY);
const X264_LOW_MEM = LOW_MEM
  ? ['-threads', '1', '-x264-params', 'rc-lookahead=4:ref=1:bframes=0:sync-lookahead=0:me=dia']
  : ['-threads', '2'];

const TRANSITIONS = {
  auto: ['zoomin', 'smoothleft', 'fadeblack', 'fadewhite', 'circleopen'],
  'luxury-reel': ['fadeblack', 'zoomin', 'smoothleft', 'dissolve'],
  'viral-mix': ['zoomin', 'hblur', 'smoothleft', 'squeezeh', 'fadewhite', 'hlslice', 'radial', 'circleopen'],
  'whip-slide': ['smoothleft', 'smoothright', 'smoothup', 'smoothdown'],
  'glitch-slice': ['hlslice', 'hrslice', 'pixelize', 'squeezeh', 'vuslice'],
  'cinematic-zoom': ['zoomin', 'circleopen', 'fadeblack', 'hblur'],
  'flash-white': ['fadewhite'],
  fade: ['fade'],
  smoothleft: ['smoothleft'],
  zoomin: ['zoomin'],
  slideup: ['slideup'],
  wipeleft: ['wipeleft'],
  dissolve: ['dissolve'],
  none: [],
};

function runFfmpeg(args, timeoutMs = 240000) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => proc.kill('SIGKILL'), timeoutMs);
    proc.stderr.on('data', (d) => {
      if (stderr.length < 2 * 1024 * 1024) stderr += d.toString();
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stderr });
    });
  });
}

function buildAtempoChain(speed) {
  // FFmpeg atempo supports 0.5..2.0 per filter cleanly
  const s = Math.max(0.6, Math.min(1.6, Number(speed) || 1));
  if (Math.abs(s - 1) < 0.01) return null;
  return `atempo=${s.toFixed(3)}`;
}

/**
 * Normalizes one raw clip (trim active non-silence segments, reframe to target w×h,
 * apply optional punch-in zoom, speed, consistent 30fps + 44.1kHz stereo audio) so
 * xfade + acrossfade work reliably across ANY mix of phone/DSLR/screen-record clips!
 */
async function normalizeClipForReel({
  inputPath,
  outPath,
  hasAudio,
  duration,
  segments,
  targetW,
  targetH,
  punchZoom = false,
  smoothMotion = false,
  motionDir = 0,
  speed = 1.0,
}) {
  const safeSpeed = Math.max(0.7, Math.min(1.5, Number(speed) || 1));
  const segs =
    Array.isArray(segments) && segments.length
      ? segments
          .map((s) => ({
            start: Math.max(0, Math.min(duration, Number(s.start) || 0)),
            end: Math.max(0, Math.min(duration, Number(s.end) || duration)),
          }))
          .filter((s) => s.end > s.start + 0.12)
      : [{ start: 0, end: duration }];

  if (!segs.length) segs.push({ start: 0, end: Math.max(0.5, duration) });

  const filterParts = [];
  const concatIn = [];
  const zw = Math.round((targetW * 1.12) / 2) * 2;
  const zh = Math.round((targetH * 1.12) / 2) * 2;

  segs.forEach((seg, idx) => {
    const dur = Math.max(0.12, seg.end - seg.start);
    const shouldZoom = punchZoom && idx % 2 === 1;
    let v = `[0:v]trim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},setpts=PTS-STARTPTS`;
    if (smoothMotion) {
      // Butter-smooth deterministic gimbal push-in / pull-out via scale eval=frame
      const dStr = Math.max(0.5, dur).toFixed(3);
      const zExpr =
        (motionDir + idx) % 2 === 0
          ? `(1+0.09*min(1,t/${dStr}))`
          : `(1.09-0.09*min(1,t/${dStr}))`;
      v += `,scale=${targetW}:${targetH}:force_original_aspect_ratio=increase,crop=${targetW}:${targetH},scale=w='iw*${zExpr}':h='ih*${zExpr}':eval=frame,crop=${targetW}:${targetH}`;
    } else if (shouldZoom) {
      v += `,scale=${zw}:${zh}:force_original_aspect_ratio=increase,crop=${targetW}:${targetH}:(iw-ow)/2:(ih-oh)*0.36`;
    } else {
      v += `,scale=${targetW}:${targetH}:force_original_aspect_ratio=increase,crop=${targetW}:${targetH}`;
    }
    v += `,fps=30,setsar=1,format=yuv420p[v${idx}]`;
    filterParts.push(v);

    if (hasAudio) {
      const fLen = Math.min(0.015, dur * 0.2);
      const fOut = Math.max(0, dur - fLen);
      filterParts.push(
        `[0:a]atrim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},asetpts=PTS-STARTPTS,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,afade=t=in:st=0:d=${fLen.toFixed(3)},afade=t=out:st=${fOut.toFixed(3)}:d=${fLen.toFixed(3)}[a${idx}]`
      );
      concatIn.push(`[v${idx}][a${idx}]`);
    } else {
      concatIn.push(`[v${idx}]`);
    }
  });

  if (hasAudio) {
    filterParts.push(`${concatIn.join('')}concat=n=${segs.length}:v=1:a=1[vc][ac]`);
  } else {
    filterParts.push(`${concatIn.join('')}concat=n=${segs.length}:v=1:a=0[vc]`);
  }

  // Optional speed ramp
  const vSpeed = Math.abs(safeSpeed - 1) > 0.01 ? `setpts=PTS/${safeSpeed.toFixed(3)},fps=30` : 'null';
  filterParts.push(`[vc]${vSpeed}[vout]`);

  const args = ['-y', '-i', inputPath];
  if (!hasAudio) {
    const outDur = segs.reduce((sum, s) => sum + (s.end - s.start), 0) / safeSpeed;
    args.push('-f', 'lavfi', '-i', `anullsrc=r=44100:cl=stereo:d=${Math.max(0.5, outDur).toFixed(3)}`);
    filterParts.push(`[1:a]asetpts=PTS-STARTPTS[aout]`);
  } else {
    const atempo = buildAtempoChain(safeSpeed);
    filterParts.push(`[ac]${atempo || 'anull'}[aout]`);
  }

  args.push(
    '-filter_complex', filterParts.join(';'),
    '-map', '[vout]',
    '-map', '[aout]',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', LOW_MEM ? '23' : '20', '-pix_fmt', 'yuv420p',
    ...X264_LOW_MEM,
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
    outPath
  );

  const res = await runFfmpeg(args, 180000);
  if (res.code !== 0) {
    throw new Error(`Clip normalization failed: ${res.stderr.slice(-400)}`);
  }
}

/**
 * Stitches normalized clips together with real FFmpeg xfade + acrossfade transitions.
 */
async function stitchClipsWithTransitions({
  normPaths,
  durations,
  outPath,
  transition = 'auto',
  transitionDuration = 0.35,
}) {
  if (normPaths.length === 1) {
    fs.copyFileSync(normPaths[0], outPath);
    return { totalDuration: durations[0], transitionsUsed: [], transitionOffsets: [] };
  }

  const pool = TRANSITIONS[transition] || TRANSITIONS.auto;
  if (!pool.length) {
    // Hard cut concat (ultra fast)
    // Pairwise xfade in LOW_MEM so only 2 video decoders are ever open in RAM at once!
  if (LOW_MEM && normPaths.length > 2) {
    let curPath = normPaths[0];
    let accDur = durations[0];
    const transitionsUsed = [];
    const transitionOffsets = [];
    const intermediates = [];
    const tmpDir = path.dirname(outPath);

    try {
      for (let i = 1; i < normPaths.length; i++) {
        const tName = pool[(i - 1) % pool.length];
        const maxSafeTd = Math.min(accDur * 0.4, durations[i] * 0.4, Math.max(0.15, Number(transitionDuration) || 0.30));
        const td = Math.max(0.15, Math.round(maxSafeTd * 100) / 100);
        const offset = Math.max(0.05, Math.round((accDur - td) * 1000) / 1000);
        const stepOut = i === normPaths.length - 1 ? outPath : path.join(tmpDir, `_pw_${Date.now()}_${i}.mp4`);
        if (i < normPaths.length - 1) intermediates.push(stepOut);

        const res = await runFfmpeg(
          [
            '-y', '-i', curPath, '-i', normPaths[i],
            '-filter_complex',
            `[0:v][1:v]xfade=transition=${tName}:duration=${td.toFixed(2)}:offset=${offset.toFixed(3)}[vout];[0:a][1:a]acrossfade=d=${td.toFixed(2)}:c1=tri:c2=tri[aout]`,
            '-map', '[vout]', '-map', '[aout]',
            '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '24', '-pix_fmt', 'yuv420p',
            ...X264_LOW_MEM,
            '-c:a', 'aac', '-b:a', '128k', '-ar', '44100',
            stepOut,
          ],
          180000
        );
        if (res.code !== 0) throw new Error(`Pairwise transition failed: ${res.stderr.slice(-300)}`);
        if (curPath !== normPaths[0] && fs.existsSync(curPath)) fs.unlink(curPath, () => {});
        curPath = stepOut;
        accDur = accDur + durations[i] - td;
        transitionsUsed.push(tName);
        transitionOffsets.push(offset);
      }
      return { totalDuration: Math.round(accDur * 1000) / 1000, transitionsUsed, transitionOffsets };
    } finally {
      for (const p of intermediates) {
        if (p !== outPath && fs.existsSync(p)) fs.unlink(p, () => {});
      }
    }
  }

  const inputs = normPaths.flatMap((p) => ['-i', p]);
    const refs = normPaths.map((_, i) => `[${i}:v][${i}:a]`).join('');
    const res = await runFfmpeg(
      [
        '-y', ...inputs,
        '-filter_complex', `${refs}concat=n=${normPaths.length}:v=1:a=1[vout][aout]`,
        '-map', '[vout]', '-map', '[aout]',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', LOW_MEM ? '23' : '20', '-pix_fmt', 'yuv420p',
        ...X264_LOW_MEM,
        '-c:a', 'aac', '-b:a', '128k', '-ar', '44100',
        outPath,
      ],
      180000
    );
    if (res.code !== 0) throw new Error(`Hard cut concat failed: ${res.stderr.slice(-400)}`);
    let acc = 0;
    const hardOffsets = [];
    for (let i = 0; i < durations.length - 1; i++) {
      acc += durations[i];
      hardOffsets.push(Math.round(acc * 1000) / 1000);
    }
    return {
      totalDuration: durations.reduce((a, b) => a + b, 0),
      transitionsUsed: normPaths.slice(1).map(() => 'hard-cut'),
      transitionOffsets: hardOffsets,
    };
  }

  // Pairwise xfade in LOW_MEM so only 2 video decoders are ever open in RAM at once!
  if (LOW_MEM && normPaths.length > 2) {
    let curPath = normPaths[0];
    let accDur = durations[0];
    const transitionsUsed = [];
    const transitionOffsets = [];
    const intermediates = [];
    const tmpDir = path.dirname(outPath);

    try {
      for (let i = 1; i < normPaths.length; i++) {
        const tName = pool[(i - 1) % pool.length];
        const maxSafeTd = Math.min(accDur * 0.4, durations[i] * 0.4, Math.max(0.15, Number(transitionDuration) || 0.30));
        const td = Math.max(0.15, Math.round(maxSafeTd * 100) / 100);
        const offset = Math.max(0.05, Math.round((accDur - td) * 1000) / 1000);
        const stepOut = i === normPaths.length - 1 ? outPath : path.join(tmpDir, `_pw_${Date.now()}_${i}.mp4`);
        if (i < normPaths.length - 1) intermediates.push(stepOut);

        const res = await runFfmpeg(
          [
            '-y', '-i', curPath, '-i', normPaths[i],
            '-filter_complex',
            `[0:v][1:v]xfade=transition=${tName}:duration=${td.toFixed(2)}:offset=${offset.toFixed(3)}[vout];[0:a][1:a]acrossfade=d=${td.toFixed(2)}:c1=tri:c2=tri[aout]`,
            '-map', '[vout]', '-map', '[aout]',
            '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '24', '-pix_fmt', 'yuv420p',
            ...X264_LOW_MEM,
            '-c:a', 'aac', '-b:a', '128k', '-ar', '44100',
            stepOut,
          ],
          180000
        );
        if (res.code !== 0) throw new Error(`Pairwise transition failed: ${res.stderr.slice(-300)}`);
        if (curPath !== normPaths[0] && fs.existsSync(curPath)) fs.unlink(curPath, () => {});
        curPath = stepOut;
        accDur = accDur + durations[i] - td;
        transitionsUsed.push(tName);
        transitionOffsets.push(offset);
      }
      return { totalDuration: Math.round(accDur * 1000) / 1000, transitionsUsed, transitionOffsets };
    } finally {
      for (const p of intermediates) {
        if (p !== outPath && fs.existsSync(p)) fs.unlink(p, () => {});
      }
    }
  }

  const inputs = normPaths.flatMap((p) => ['-i', p]);
  const filterParts = [];
  const transitionsUsed = [];
  const transitionOffsets = [];

  let currentV = '[0:v]';
  let currentA = '[0:a]';
  let accDur = durations[0];

  for (let i = 1; i < normPaths.length; i++) {
    const tName = pool[(i - 1) % pool.length];
    const maxSafeTd = Math.min(accDur * 0.4, durations[i] * 0.4, Math.max(0.15, Number(transitionDuration) || 0.32));
    const td = Math.max(0.15, Math.round(maxSafeTd * 100) / 100);
    const offset = Math.max(0.05, Math.round((accDur - td) * 1000) / 1000);
    const nextV = i === normPaths.length - 1 ? '[vout]' : `[vx${i}]`;
    const nextA = i === normPaths.length - 1 ? '[aout]' : `[ax${i}]`;

    filterParts.push(
      `${currentV}[${i}:v]xfade=transition=${tName}:duration=${td.toFixed(2)}:offset=${offset.toFixed(3)}${nextV}`
    );
    filterParts.push(
      `${currentA}[${i}:a]acrossfade=d=${td.toFixed(2)}:c1=tri:c2=tri${nextA}`
    );

    transitionsUsed.push(tName);
    transitionOffsets.push(offset);
    currentV = nextV;
    currentA = nextA;
    accDur = accDur + durations[i] - td;
  }

  const res = await runFfmpeg(
    [
      '-y', ...inputs,
      '-filter_complex', filterParts.join(';'),
      '-map', '[vout]', '-map', '[aout]',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', LOW_MEM ? '23' : '20', '-pix_fmt', 'yuv420p',
      ...X264_LOW_MEM,
      '-c:a', 'aac', '-b:a', '128k', '-ar', '44100',
      outPath,
    ],
    240000
  );
  if (res.code !== 0) {
    throw new Error(`Transition stitch failed: ${res.stderr.slice(-400)}`);
  }
  return { totalDuration: Math.round(accDur * 1000) / 1000, transitionsUsed, transitionOffsets };
}

/**
 * Final master pass: Color look, intro fade, hook text banner, kinetic ASS captions,
 * animated top retention progress bar, and Studio Voice EQ/Compressor/-14 LUFS!
 */
async function masterFinalReel({
  inputPath,
  outPath,
  targetW,
  targetH,
  totalDuration,
  colorLook = 'studio-clean',
  progressBar = true,
  voiceEnhance = true,
  introFade = true,
  hookTitle = '',
  cinemaBars = false,
  titleStyle = 'pill',
  assFilter = null,
  fontsDir = '',
}) {
  const lookFilters = (COLOR_LOOKS[colorLook] || COLOR_LOOKS['studio-clean']).filters.filter(
    (f) => !(LOW_MEM && f.startsWith('unsharp='))
  );
  const vPost = [...lookFilters];

  // Optional theatrical widescreen cinema bars (subtle 6% top/bottom matte for B-roll/car reels!)
  if (cinemaBars) {
    const bar = Math.round(targetH * 0.065);
    vPost.push(`drawbox=x=0:y=0:w=iw:h=${bar}:color=black@0.96:t=fill`);
    vPost.push(`drawbox=x=0:y=ih-${bar}:w=iw:h=${bar}:color=black@0.96:t=fill`);
  }

  if (introFade && totalDuration > 0.8) {
    vPost.push('fade=t=in:st=0:d=0.30');
  }

  // Optional opening title banner — clean centered luxury typography for B-roll, gold pill for hooks!
  const cleanHook = String(hookTitle || '').replace(/[':\\]/g, '').trim().slice(0, 42);
  if (cleanHook) {
    const fontName = titleStyle === 'luxury' ? 'Bebas Neue-Regular.ttf' : 'Poppins-ExtraBold.ttf';
    const picked = titleStyle === 'luxury' ? 'Bebas Neue' : 'Poppins ExtraBold';
    const fFile = picked === 'Bebas Neue' ? 'BebasNeue-Regular.ttf' : 'Poppins-ExtraBold.ttf';
    const fullFont = path.join(fontsDir, fFile);
    const fontPath = fullFont.replace(/\\/g, '/').replace(/:/g, '\\:');
    if (fs.existsSync(fullFont)) {
      if (titleStyle === 'luxury') {
        const fSize = Math.round(targetH * 0.068);
        vPost.push(
          `drawtext=fontfile='${fontPath}':text='${cleanHook.toUpperCase()}':fontcolor=white:fontsize=${fSize}:shadowcolor=black@0.85:shadowx=0:shadowy=6:x=(w-text_w)/2:y=(h-text_h)/2:alpha='if(lt(t,0.45),t/0.45,if(gt(t,2.2),max(0,(2.8-t)/0.6),1))':enable='between(t,0.05,2.85)'`
        );
      } else {
        const fSize = Math.round(targetH * 0.042);
        vPost.push(
          `drawtext=fontfile='${fontPath}':text='${cleanHook.toUpperCase()}':fontcolor=#090912:fontsize=${fSize}:box=1:boxcolor=#FBBF24@0.96:boxborderw=18:x=(w-text_w)/2:y=h*0.14:enable='between(t,0.10,2.35)'`
        );
      }
    }
  }

  if (assFilter) {
    vPost.push(assFilter);
  }

  const filterParts = [];
  if (progressBar) {
    const barH = Math.max(6, Math.round(targetH * 0.006));
    const chain = vPost.length ? `${vPost.join(',')},` : '';
    if (LOW_MEM) {
      // Zero-extra-buffer static accent bar on 512MB containers
      filterParts.push(`[0:v]${chain}drawbox=x=0:y=0:w=iw:h=${barH}:color=#9c62fa@0.85:t=fill[vout]`);
    } else {
      filterParts.push(`[0:v]${chain}drawbox=x=0:y=0:w=iw:h=${barH}:color=white@0.20:t=fill[vpre]`);
      filterParts.push(`color=c=#9c62fa:s=${targetW}x${barH}:d=${Math.max(0.5, totalDuration).toFixed(3)}:r=30[pbar]`);
      filterParts.push(`[vpre][pbar]overlay=x='-w+(w*min(1,t/${Math.max(0.5, totalDuration).toFixed(3)}))':y=0:shortest=1[vout]`);
    }
  } else {
    filterParts.push(`[0:v]${vPost.length ? vPost.join(',') : 'null'}[vout]`);
  }

  if (voiceEnhance) {
    filterParts.push(
      `[0:a]highpass=f=80,acompressor=threshold=-20dB:ratio=3.2:attack=12:release=120:makeup=2,equalizer=f=3200:t=q:w=1.2:g=2.5,loudnorm=I=-14:TP=-1.5:LRA=11[aout]`
    );
  } else {
    filterParts.push(`[0:a]loudnorm=I=-14:TP=-1.5:LRA=11[aout]`);
  }

  const args = [
    '-y', '-i', inputPath,
    '-filter_complex', filterParts.join(';'),
    '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-preset', LOW_MEM ? 'ultrafast' : 'veryfast', '-crf', LOW_MEM ? '23' : '21', '-pix_fmt', 'yuv420p',
    ...X264_LOW_MEM,
    '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-movflags', '+faststart',
    outPath,
  ];

  const res = await runFfmpeg(args, 240000);
  return res;
}

module.exports = {
  TRANSITIONS,
  getExportDimensions,
  normalizeClipForReel,
  stitchClipsWithTransitions,
  masterFinalReel,
};
