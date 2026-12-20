'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const store = require('./lib/store');
const { transcribeMediaFile, snapClipsToOnsets } = require('./lib/transcribe');
const { createPackZip } = require('./lib/pack');
const { TEMPLATES: ASS_TEMPLATES, buildKineticAss } = require('./lib/ass-templates');
const { COLOR_LOOKS, getExportDimensions, buildProFilterGraph } = require('./lib/pro-edit');
const {
  TRANSITIONS: REEL_TRANSITIONS,
  normalizeClipForReel,
  stitchClipsWithTransitions,
  masterFinalReel,
} = require('./lib/reel-builder');
const { planEditWithAI } = require('./lib/ai-director');
const {
  MUSIC_PRESETS,
  ensureMusicTrack,
  ensureWhooshSfx,
  pickAutoMusic,
  mixBgmAndSfx,
} = require('./lib/music-sfx');
const { analyzeClipsWithVision } = require('./lib/scene-vision');

const FONTS_DIR = path.join(__dirname, 'workspace', 'fonts');
fs.mkdirSync(FONTS_DIR, { recursive: true });

const PORT = Number(process.env.PORT) || 3456;
const HOST = process.env.HOST || (process.env.RENDER || process.env.RAILWAY_ENVIRONMENT || process.env.FLY_APP_NAME ? '0.0.0.0' : '127.0.0.1');

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const WORK_DIR = path.join(ROOT_DIR, 'workspace');
const UPLOADS_DIR = path.join(WORK_DIR, 'uploads');
const EXPORTS_DIR = path.join(WORK_DIR, 'exports');
const FRAMES_DIR = path.join(WORK_DIR, 'frames');

for (const dir of [UPLOADS_DIR, EXPORTS_DIR, FRAMES_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.srt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.sh': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

const MAX_UPLOAD_BYTES = 350 * 1024 * 1024; // 350 MB

function safeFileName(name) {
  const base = path.basename(String(name || 'file')).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base || 'file';
}

function parseCookies(req) {
  const raw = req.headers.cookie || '';
  const out = {};
  raw.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  });
  return out;
}

function getSessionToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const cookies = parseCookies(req);
  return cookies.capcode_sid || null;
}

function getCurrentUser(req) {
  return store.getUserByToken(getSessionToken(req));
}

function setSessionCookie(res, token) {
  const maxAge = 30 * 24 * 60 * 60;
  res.setHeader(
    'Set-Cookie',
    `capcode_sid=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`
  );
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'capcode_sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, limit = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limit) {
        req.destroy();
        reject(new Error('Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function runCmd(cmd, args, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill('SIGKILL');
    }, timeoutMs);

    proc.stdout.on('data', (d) => {
      if (stdout.length < 2 * 1024 * 1024) stdout += d.toString();
    });
    proc.stderr.on('data', (d) => {
      if (stderr.length < 2 * 1024 * 1024) stderr += d.toString();
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(new Error(`${cmd} timed out after ${timeoutMs / 1000}s`));
      } else {
        resolve({ code, stdout, stderr });
      }
    });
  });
}

function parseFraction(frac) {
  if (!frac) return 30;
  const parts = String(frac).split('/');
  if (parts.length === 2) {
    const n = Number(parts[0]);
    const d = Number(parts[1]);
    if (d > 0 && Number.isFinite(n)) return Math.round((n / d) * 100) / 100;
  }
  const v = Number(frac);
  return Number.isFinite(v) && v > 0 ? v : 30;
}

async function probeMedia(filePath) {
  const { code, stdout, stderr } = await runCmd('ffprobe', [
    '-v', 'quiet',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    filePath,
  ], 30000);

  if (code !== 0) {
    throw new Error(`ffprobe failed: ${stderr.slice(0, 300)}`);
  }

  const info = JSON.parse(stdout);
  const vStream = (info.streams || []).find((s) => s.codec_type === 'video');
  const aStream = (info.streams || []).find((s) => s.codec_type === 'audio');
  const duration = Number(info.format?.duration || vStream?.duration || aStream?.duration || 0);

  return {
    duration: Math.round(duration * 1000) / 1000,
    sizeBytes: Number(info.format?.size || 0),
    bitRate: Number(info.format?.bit_rate || 0),
    formatName: info.format?.format_name || 'unknown',
    hasVideo: Boolean(vStream),
    hasAudio: Boolean(aStream),
    width: vStream?.width || 0,
    height: vStream?.height || 0,
    fps: parseFraction(vStream?.r_frame_rate || vStream?.avg_frame_rate),
    videoCodec: vStream?.codec_name || 'none',
    audioCodec: aStream?.codec_name || 'none',
    sampleRate: Number(aStream?.sample_rate || 0),
    channels: Number(aStream?.channels || 0),
  };
}

async function detectSilences(filePath, noiseDb = -30, minDuration = 0.45) {
  const clampedDb = Math.max(-60, Math.min(-10, Number(noiseDb) || -30));
  const clampedMin = Math.max(0.15, Math.min(3.0, Number(minDuration) || 0.45));

  const { stderr } = await runCmd('ffmpeg', [
    '-hide_banner',
    '-i', filePath,
    '-af', `silencedetect=noise=${clampedDb}dB:d=${clampedMin}`,
    '-f', 'null',
    '-',
  ], 60000);

  const silences = [];
  let currentStart = null;
  const lines = stderr.split(/\r?\n/);
  for (const line of lines) {
    const startMatch = line.match(/silence_start:\s*([0-9.]+)/);
    if (startMatch) {
      currentStart = parseFloat(startMatch[1]);
    }
    const endMatch = line.match(/silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/);
    if (endMatch && currentStart !== null) {
      silences.push({
        start: Math.round(currentStart * 1000) / 1000,
        end: Math.round(parseFloat(endMatch[1]) * 1000) / 1000,
        duration: Math.round(parseFloat(endMatch[2]) * 1000) / 1000,
      });
      currentStart = null;
    }
  }
  return silences;
}

async function extractWaveformPeaks(filePath, buckets = 84) {
  // Decode audio to low-rate mono f32le / s16le PCM and compute normalized peaks
  const { code, stdout } = await new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', [
      '-hide_banner', '-loglevel', 'error',
      '-i', filePath,
      '-vn', '-ac', '1', '-ar', '4000',
      '-f', 's16le', '-',
    ]);
    const chunks = [];
    let len = 0;
    const cap = 4 * 1024 * 1024;
    proc.stdout.on('data', (d) => {
      if (len < cap) {
        chunks.push(d);
        len += d.length;
      }
    });
    proc.on('error', reject);
    proc.on('close', (c) => resolve({ code: c, stdout: Buffer.concat(chunks) }));
  });

  if (code !== 0 || stdout.length < 4) {
    return Array.from({ length: buckets }, (_, i) => 0.25 + 0.35 * Math.abs(Math.sin(i * 0.45)));
  }

  const samples = Math.floor(stdout.length / 2);
  const step = Math.max(1, Math.floor(samples / buckets));
  const peaks = [];
  let maxPeak = 0.001;

  for (let i = 0; i < buckets; i++) {
    const start = i * step;
    const end = Math.min(samples, start + step);
    let peak = 0;
    for (let j = start; j < end; j++) {
      const val = Math.abs(stdout.readInt16LE(j * 2)) / 32768;
      if (val > peak) peak = val;
    }
    if (peak > maxPeak) maxPeak = peak;
    peaks.push(peak);
  }
  return peaks.map((p) => Math.max(0.06, Math.round((p / maxPeak) * 100) / 100));
}

async function measureLoudness(filePath) {
  const { stderr } = await runCmd('ffmpeg', [
    '-hide_banner',
    '-i', filePath,
    '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json',
    '-f', 'null',
    '-',
  ], 60000);

  const jsonMatch = stderr.match(/\{[\s\S]*"input_i"[\s\S]*\}/);
  if (!jsonMatch) return null;
  try {
    const d = JSON.parse(jsonMatch[0]);
    return {
      integratedLufs: Number(d.input_i),
      truePeakDb: Number(d.input_tp),
      lra: Number(d.input_lra),
      targetOffset: Number(d.target_offset),
    };
  } catch {
    return null;
  }
}

function resolveMediaFile(fileId) {
  const clean = safeFileName(fileId);
  const uploadPath = path.join(UPLOADS_DIR, clean);
  if (fs.existsSync(uploadPath) && fs.statSync(uploadPath).isFile()) {
    return { filePath: uploadPath, bucket: 'uploads', name: clean };
  }
  const exportPath = path.join(EXPORTS_DIR, clean);
  if (fs.existsSync(exportPath) && fs.statSync(exportPath).isFile()) {
    return { filePath: exportPath, bucket: 'exports', name: clean };
  }
  return null;
}

function formatAssTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = Math.floor(s % 60);
  const cs = Math.floor((s - Math.floor(s)) * 100);
  return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function hexToAssColor(hex, alpha = 0) {
  const clean = String(hex || '#9c62fa').replace('#', '');
  const r = clean.slice(0, 2) || 'ff';
  const g = clean.slice(2, 4) || 'ff';
  const b = clean.slice(4, 6) || 'ff';
  const a = Math.max(0, Math.min(255, alpha)).toString(16).padStart(2, '0');
  return `&H${a}${b}${g}${r}`.toUpperCase();
}

function escapeAssText(text) {
  return String(text || '').replace(/[{}\\]/g, '').replace(/\r?\n/g, '\\N');
}

function buildAssSubtitles(captions, width, height, styleOpts = {}) {
  const fontSize = Math.max(24, Math.min(96, Math.round((height / 1280) * (Number(styleOpts.fontSize) || 52))));
  const primary = hexToAssColor(styleOpts.textColor || '#FFFFFF', 0);
  const accent = hexToAssColor(styleOpts.accentColor || '#9C62FA', 0);
  const marginV = Math.round(height * 0.14);

  const lines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,Sans,${fontSize},${primary},${accent},&H00090910,&H80000000,-1,0,0,0,100,100,0,0,1,4,2,2,48,48,${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  for (const cue of captions) {
    if (!cue || cue.end <= cue.start || !cue.text) continue;
    const start = formatAssTime(cue.start);
    const end = formatAssTime(cue.end);
    const safe = escapeAssText(cue.text);
    lines.push(`Dialogue: 0,${start},${end},Default,,0,0,0,,${safe}`);
  }

  return lines.join('\n') + '\n';
}

function serveFileWithRange(req, res, filePath, contentType) {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
      return res.end();
    }
    const start = match[1] ? parseInt(match[1], 10) : 0;
    const end = match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
    if (start >= fileSize || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
      return res.end();
    }
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Accept-Ranges': 'bytes',
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
  }
}

async function handleHealth(req, res) {
  try {
    const { stdout } = await runCmd('ffmpeg', ['-version'], 5000);
    const firstLine = (stdout.split(/\r?\n/)[0] || '').trim();
    sendJson(res, 200, {
      ok: true,
      ffmpeg: true,
      version: firstLine.replace(/Copyright.*$/i, '').trim(),
      engine: 'CapCode Local FFmpeg Pipeline',
      sttEnv: {
        gemini: Boolean(process.env.GEMINI_API_KEY),
        deepgram: Boolean(process.env.DEEPGRAM_API_KEY),
        openai: Boolean(process.env.OPENAI_API_KEY),
        groq: Boolean(process.env.GROQ_API_KEY),
      },
    });
  } catch {
    sendJson(res, 200, {
      ok: true,
      ffmpeg: false,
      version: 'Unavailable',
      engine: 'Browser Preview Mode',
      sttEnv: {
        gemini: Boolean(process.env.GEMINI_API_KEY),
        deepgram: Boolean(process.env.DEEPGRAM_API_KEY),
        openai: Boolean(process.env.OPENAI_API_KEY),
        groq: Boolean(process.env.GROQ_API_KEY),
      },
    });
  }
}

function handleUpload(req, res, urlObj) {
  const originalName = urlObj.searchParams.get('name') || 'upload.mp4';
  const ext = path.extname(safeFileName(originalName)).toLowerCase() || '.mp4';
  const allowed = new Set(['.mp4', '.webm', '.mov', '.mkv', '.m4v']);
  const finalExt = allowed.has(ext) ? ext : '.mp4';
  const fileId = `vid_${Date.now()}_${crypto.randomBytes(3).toString('hex')}${finalExt}`;
  const outPath = path.join(UPLOADS_DIR, fileId);

  let received = 0;
  let aborted = false;
  const ws = fs.createWriteStream(outPath);

  req.on('data', (chunk) => {
    received += chunk.length;
    if (received > MAX_UPLOAD_BYTES) {
      aborted = true;
      ws.destroy();
      fs.unlink(outPath, () => {});
      sendJson(res, 413, { error: 'File exceeds 350 MB limit.' });
      req.destroy();
    }
  });

  req.on('error', () => {
    aborted = true;
    ws.destroy();
    fs.unlink(outPath, () => {});
  });

  req.pipe(ws);

  ws.on('finish', async () => {
    if (aborted) return;
    if (received === 0) {
      fs.unlink(outPath, () => {});
      return sendJson(res, 400, { error: 'Empty upload received.' });
    }
    try {
      const meta = await probeMedia(outPath);
      sendJson(res, 200, {
        ok: true,
        fileId,
        originalName: safeFileName(originalName),
        url: `/api/media/${encodeURIComponent(fileId)}`,
        meta,
      });
    } catch (err) {
      sendJson(res, 400, { error: `Uploaded file could not be parsed: ${err.message}` });
    }
  });
}

async function handleGenerateDemo(req, res) {
  const fileId = 'demo_studio_reel.mp4';
  const outPath = path.join(UPLOADS_DIR, fileId);

  try {
    if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 10000) {
      // Create a crisp 16-second vertical 720x1280 demo clip with speech-like tone bursts and intentional silence gaps!
      const args = [
        '-y',
        '-f', 'lavfi',
        '-i', 'gradients=s=720x1280:r=30:d=16:c0=#100a24:c1=#2d145c:c2=#071f33:speed=0.18',
        '-f', 'lavfi',
        '-i', "aevalsrc='0.18*sin(2*PI*220*t)*(1+0.5*sin(2*PI*4*t))*(between(t,0.3,3.2)+between(t,4.5,7.4)+between(t,8.8,12.1)+between(t,13.2,15.4))':s=44100:d=16",
        '-vf', [
          "drawbox=x=40:y=120:w=640:h=1040:color=#9c62fa@0.12:t=2",
          "drawbox=x=180:y=460:w=360:h=460:color=#0b0b18@0.55:t=fill",
          "drawtext=text='CAPCODE STUDIO DEMO':fontcolor=#c4b5fd:fontsize=30:x=(w-text_w)/2:y=190",
          "drawtext=text='REAL FFMPEG 9.1 TEST CLIP':fontcolor=#22d3ee:fontsize=22:x=(w-text_w)/2:y=235",
          "drawtext=text='SPEAKING':fontcolor=#34d399:fontsize=36:x=(w-text_w)/2:y=660:enable='between(t,0.3,3.2)+between(t,4.5,7.4)+between(t,8.8,12.1)+between(t,13.2,15.4)'",
          "drawtext=text='[ SILENCE GAP ]':fontcolor=#fbbf24:fontsize=30:x=(w-text_w)/2:y=660:enable='between(t,3.2,4.5)+between(t,7.4,8.8)+between(t,12.1,13.2)'",
          "drawtext=text='%{pts\\:hms}':fontcolor=white@0.8:fontsize=24:x=(w-text_w)/2:y=1080",
        ].join(','),
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-crf', '26',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-movflags', '+faststart',
        outPath,
      ];

      let result = await runCmd('ffmpeg', args, 60000);
      if (result.code !== 0) {
        // Fallback without drawtext font dependency if fontconfig misses default font
        const fallbackArgs = [
          '-y',
          '-f', 'lavfi',
          '-i', 'testsrc2=size=720x1280:rate=30:duration=16',
          '-f', 'lavfi',
          '-i', "aevalsrc='0.18*sin(2*PI*220*t)*(between(t,0.3,3.2)+between(t,4.5,7.4)+between(t,8.8,12.1)+between(t,13.2,15.4))':s=44100:d=16",
          '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
          outPath,
        ];
        result = await runCmd('ffmpeg', fallbackArgs, 60000);
        if (result.code !== 0) {
          throw new Error(result.stderr.slice(-400));
        }
      }
    }

    const meta = await probeMedia(outPath);
    const silences = await detectSilences(outPath, -28, 0.5);
    const waveform = await extractWaveformPeaks(outPath, 84);

    sendJson(res, 200, {
      ok: true,
      fileId,
      originalName: 'demo_studio_reel.mp4',
      url: `/api/media/${encodeURIComponent(fileId)}`,
      meta,
      silences,
      waveform,
    });
  } catch (err) {
    sendJson(res, 500, { error: `Failed to generate demo clip: ${err.message}` });
  }
}

async function handleAnalyze(req, res) {
  try {
    const body = await readJsonBody(req);
    const found = resolveMediaFile(body.fileId);
    if (!found) return sendJson(res, 404, { error: 'Media file not found.' });

    const meta = await probeMedia(found.filePath);
    const silences = meta.hasAudio ? await detectSilences(found.filePath, body.noiseDb, body.minDuration) : [];
    const waveform = meta.hasAudio ? await extractWaveformPeaks(found.filePath, 84) : [];

    sendJson(res, 200, { ok: true, fileId: found.name, meta, silences, waveform });
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
}

async function handleInspect(req, res) {
  try {
    const body = await readJsonBody(req);
    const found = resolveMediaFile(body.fileId);
    if (!found) return sendJson(res, 404, { error: 'Media file not found.' });

    const meta = await probeMedia(found.filePath);
    const loudness = meta.hasAudio ? await measureLoudness(found.filePath) : null;

    const ratios = [0.1, 0.35, 0.62, 0.88];
    const stamp = Date.now();
    const frames = [];

    for (let i = 0; i < ratios.length; i++) {
      const ts = Math.max(0.05, Math.min(meta.duration - 0.05, meta.duration * ratios[i]));
      const frameName = `qa_${stamp}_${i}.jpg`;
      const framePath = path.join(FRAMES_DIR, frameName);
      const { code } = await runCmd('ffmpeg', [
        '-y', '-ss', ts.toFixed(2),
        '-i', found.filePath,
        '-frames:v', '1',
        '-vf', 'scale=320:-1',
        '-q:v', '5',
        framePath,
      ], 20000);
      if (code === 0 && fs.existsSync(framePath)) {
        frames.push({
          time: Math.round(ts * 100) / 100,
          label: `${Math.round(ratios[i] * 100)}%`,
          url: `/api/frame/${encodeURIComponent(frameName)}`,
        });
      }
    }

    sendJson(res, 200, {
      ok: true,
      meta,
      loudness,
      frames,
      checks: [
        { name: 'Container / Codec', pass: true, detail: `${meta.videoCodec.toUpperCase()} / ${meta.audioCodec.toUpperCase()}` },
        { name: 'Frame Integrity', pass: frames.length >= 3, detail: `${frames.length}/4 keyframes verified` },
        {
          name: 'Audio Loudness',
          pass: loudness ? Math.abs(loudness.integratedLufs - (-14)) <= 3.5 : true,
          detail: loudness ? `${loudness.integratedLufs.toFixed(1)} LUFS (Target -14.0)` : 'No audio track',
        },
        { name: 'Frame Rate', pass: meta.fps >= 23.9, detail: `${meta.fps} fps` },
      ],
    });
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
}

function getTargetDimensions(aspect, srcW, srcH) {
  if (aspect === '9:16') return { w: 720, h: 1280 };
  if (aspect === '1:1') return { w: 1080, h: 1080 };
  if (aspect === '16:9') return { w: 1280, h: 720 };
  return { w: srcW || 720, h: srcH || 1280 };
}

async function handleExport(req, res) {
  const startedAt = Date.now();
  try {
    const body = await readJsonBody(req);
    const found = resolveMediaFile(body.fileId);
    if (!found) return sendJson(res, 404, { error: 'Source video not found on server.' });

    const meta = await probeMedia(found.filePath);
    const aspect = ['9:16', '16:9', '1:1'].includes(body.aspect) ? body.aspect : '9:16';
    const quality = body.quality === '720p' ? '720p' : '1080p';
    const { w, h } = getExportDimensions(aspect, quality);

    // Keep segments (fallback to entire clip)
    let segments = Array.isArray(body.segments)
      ? body.segments
          .filter((s) => s && s.keep !== false && Number(s.end) > Number(s.start) + 0.08)
          .map((s) => ({
            start: Math.max(0, Math.min(meta.duration, Number(s.start))),
            end: Math.max(0, Math.min(meta.duration, Number(s.end))),
          }))
      : [];

    if (!segments.length) {
      segments = [{ start: 0, end: meta.duration }];
    }

    const exportId = `capcode_export_${Date.now()}.mp4`;
    const outPath = path.join(EXPORTS_DIR, exportId);
    let assPath = null;
    let assFilter = null;

    if (body.burnCaptions && Array.isArray(body.captions) && body.captions.length) {
      assPath = path.join(EXPORTS_DIR, `subs_${Date.now()}.ass`);
      const styleOpts = body.captionStyle || {};
      const templateId = styleOpts.templateId || 'hinglish-gold';
      const hasDevanagari = body.captions.some((c) => /[\u0900-\u097F]/.test(String(c.text || '')));
      const fontMap = {
        'creator-bold': 'Anton',
        'hinglish-gold': 'Poppins ExtraBold',
        'neon-glow': 'Poppins ExtraBold',
        'chroma-pink': 'Bebas Neue',
        'podcast-box': 'Poppins',
        'minimal-clean': 'Poppins',
      };
      const chosenFont = hasDevanagari
        ? 'SEC Devanagari'
        : styleOpts.fontName || fontMap[templateId] || 'Poppins ExtraBold';
      const timingOffsetSec = Number.isFinite(Number(styleOpts.timingOffsetSec))
        ? Number(styleOpts.timingOffsetSec)
        : -0.12;

      const assText = buildKineticAss(body.captions, w, h, {
        ...styleOpts,
        templateId,
        aspect,
        fontName: chosenFont,
        timingOffsetSec,
      });
      fs.writeFileSync(assPath, assText, 'utf8');
      const escapedAss = assPath.replace(/\\/g, '/').replace(/:/g, '\\:');
      const escapedFonts = FONTS_DIR.replace(/\\/g, '/').replace(/:/g, '\\:');
      assFilter = `ass='${escapedAss}':fontsdir='${escapedFonts}'`;
    }

    const proBuilt = buildProFilterGraph({
      segments,
      hasAudio: meta.hasAudio,
      targetW: w,
      targetH: h,
      grade: body.grade || {},
      proEdit: body.proEdit || {},
      normalizeAudio: Boolean(body.normalizeAudio),
      assFilter,
    });

    const args = [
      '-y',
      '-i', found.filePath,
      '-filter_complex', proBuilt.filterComplex,
      '-map', '[vout]',
    ];
    if (meta.hasAudio) {
      args.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '192k');
    }
    args.push(
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '20',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      outPath
    );

    let result = await runCmd('ffmpeg', args, 180000);
    let burnedCaptions = Boolean(assPath);
    if (result.code !== 0 && assPath) {
      // Fallback: retry without ass overlay if font rendering fails
      const fallback = buildProFilterGraph({
        segments,
        hasAudio: meta.hasAudio,
        targetW: w,
        targetH: h,
        grade: body.grade || {},
        proEdit: body.proEdit || {},
        normalizeAudio: Boolean(body.normalizeAudio),
        assFilter: null,
      });
      const retryArgs = args.map((a, i) => (args[i - 1] === '-filter_complex' ? fallback.filterComplex : a));
      result = await runCmd('ffmpeg', retryArgs, 180000);
      burnedCaptions = false;
    }

    if (assPath && fs.existsSync(assPath)) {
      fs.unlink(assPath, () => {});
    }

    if (result.code !== 0) {
      throw new Error(result.stderr.slice(-500));
    }

    const stat = fs.statSync(outPath);
    const outMeta = await probeMedia(outPath);
    const renderMs = Date.now() - startedAt;

    sendJson(res, 200, {
      ok: true,
      exportId,
      url: `/api/media/${encodeURIComponent(exportId)}`,
      sizeBytes: stat.size,
      duration: outMeta.duration,
      resolution: `${outMeta.width}x${outMeta.height}`,
      burnedCaptions,
      proApplied: proBuilt.applied,
      renderMs,
      command: `ffmpeg ${args.map((a) => (a.includes(' ') || a.includes(';') ? `"${a}"` : a)).join(' ')}`,
    });
  } catch (err) {
    sendJson(res, 500, { error: `FFmpeg export failed: ${err.message}` });
  }
}

async function handleAuthRegister(req, res) {
  try {
    const body = await readJsonBody(req);
    const user = store.createUser(body);
    const token = store.createSession(user.id);
    setSessionCookie(res, token);
    sendJson(res, 201, { ok: true, user });
  } catch (err) {
    sendJson(res, err.status || 400, { error: err.message });
  }
}

async function handleAuthLogin(req, res) {
  try {
    const body = await readJsonBody(req);
    const user = store.authenticateUser(body.email, body.password);
    const token = store.createSession(user.id);
    setSessionCookie(res, token);
    sendJson(res, 200, { ok: true, user });
  } catch (err) {
    sendJson(res, err.status || 401, { error: err.message });
  }
}

function handleAuthLogout(req, res) {
  store.deleteSession(getSessionToken(req));
  clearSessionCookie(res);
  sendJson(res, 200, { ok: true });
}

function handleAuthMe(req, res) {
  const user = getCurrentUser(req);
  sendJson(res, 200, { ok: true, user });
}

function handleProjectsList(req, res) {
  const user = getCurrentUser(req);
  if (!user) return sendJson(res, 401, { error: 'Please sign in to view saved projects.' });
  sendJson(res, 200, { ok: true, projects: store.listProjects(user.id) });
}

async function handleProjectsSave(req, res) {
  const user = getCurrentUser(req);
  if (!user) return sendJson(res, 401, { error: 'Please sign in to save projects.' });
  try {
    const body = await readJsonBody(req, 5 * 1024 * 1024);
    const saved = store.saveProject(user.id, body);
    sendJson(res, 200, {
      ok: true,
      project: {
        id: saved.id,
        name: saved.name,
        updatedAt: saved.updatedAt,
        createdAt: saved.createdAt,
      },
    });
  } catch (err) {
    sendJson(res, 400, { error: err.message });
  }
}

function handleProjectGet(req, res, projectId) {
  const user = getCurrentUser(req);
  if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });
  const proj = store.getProject(user.id, projectId);
  if (!proj) return sendJson(res, 404, { error: 'Project not found.' });
  sendJson(res, 200, { ok: true, project: proj });
}

function handleProjectDelete(req, res, projectId) {
  const user = getCurrentUser(req);
  if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });
  const ok = store.deleteProject(user.id, projectId);
  if (!ok) return sendJson(res, 404, { error: 'Project not found.' });
  sendJson(res, 200, { ok: true });
}

async function handleTranscribe(req, res) {
  try {
    const body = await readJsonBody(req);
    const found = resolveMediaFile(body.fileId);
    if (!found) return sendJson(res, 404, { error: 'Upload or generate a video first before running speech-to-text.' });
    const meta = await probeMedia(found.filePath);
    if (!meta.hasAudio) return sendJson(res, 400, { error: 'This video has no audio track to transcribe.' });
    const result = await transcribeMediaFile({
      videoPath: found.filePath,
      tempDir: EXPORTS_DIR,
      provider: body.provider,
      apiKey: body.apiKey,
      language: body.language || 'hinglish',
      duration: meta.duration,
    });
    // Snap caption starts to real FFmpeg acoustic speech onsets if silences detected!
    if (result.clips && result.clips.length) {
      try {
        const silences = await detectSilences(found.filePath, -30, 0.4);
        result.clips = snapClipsToOnsets(result.clips, silences);
        result.onsetSnapped = silences.length;
      } catch {
        // non-fatal
      }
    }
    sendJson(res, 200, { ok: true, ...result });
  } catch (err) {
    sendJson(res, err.status || 500, { error: err.message });
  }
}

async function handlePackDownload(req, res) {
  try {
    const body = await readJsonBody(req, 5 * 1024 * 1024);
    const files = body.files && typeof body.files === 'object' ? body.files : {};
    const { zipName, zipPath } = await createPackZip({ outDir: EXPORTS_DIR, files });
    const stat = fs.statSync(zipPath);
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Length': stat.size,
      'Content-Disposition': `attachment; filename="capcode-creator-pack.zip"`,
      'Cache-Control': 'no-store',
    });
    const stream = fs.createReadStream(zipPath);
    stream.pipe(res);
    stream.on('close', () => {
      fs.unlink(zipPath, () => {});
    });
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
}

async function handleSceneAnalyze(req, res) {
  try {
    const body = await readJsonBody(req);
    const rawList = Array.isArray(body.clips) ? body.clips.filter((c) => c && c.fileId) : [];
    if (!rawList.length) return sendJson(res, 400, { error: 'Add at least 1 raw clip first to analyze scenes.' });

    const resolved = [];
    for (const c of rawList.slice(0, 4)) {
      const found = resolveMediaFile(c.fileId);
      if (!found) continue;
      const meta = await probeMedia(found.filePath);
      resolved.push({
        fileId: found.name,
        name: c.originalName || found.name,
        filePath: found.filePath,
        duration: meta.duration,
      });
    }
    if (!resolved.length) return sendJson(res, 404, { error: 'No valid clip files found on server.' });

    const result = await analyzeClipsWithVision({
      clips: resolved,
      framesDir: FRAMES_DIR,
      prompt: body.prompt || '',
      currentSettings: body.currentSettings || {},
    });
    sendJson(res, 200, { ok: true, ...result });
  } catch (err) {
    sendJson(res, err.status || 500, { error: err.message });
  }
}

async function handleAiDirector(req, res) {
  try {
    const body = await readJsonBody(req);
    const prompt = String(body.prompt || '').trim();
    if (!prompt) return sendJson(res, 400, { error: 'Please type an editing instruction.' });
    const result = await planEditWithAI({
      prompt,
      currentSettings: body.currentSettings || {},
      clips: Array.isArray(body.clips) ? body.clips : [],
    });
    sendJson(res, 200, { ok: true, ...result });
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
}

async function handleGenerateClipPack(req, res) {
  const specs = [
    {
      fileId: 'raw_clip1_hook.mp4',
      label: 'Clip 1 · Hook',
      title: 'RAW CLIP 1 - HOOK',
      sub: 'FAST PUNCHY OPENING',
      c0: '#1a0b3b', c1: '#5b21b6', c2: '#0f172a',
      dur: 4.2,
      audio: "aevalsrc='0.16*sin(2*PI*240*t)*(between(t,0.15,2.2)+between(t,2.9,3.95))':s=44100:d=4.2",
    },
    {
      fileId: 'raw_clip2_main.mp4',
      label: 'Clip 2 · Main',
      title: 'RAW CLIP 2 - VALUE',
      sub: 'AUTO ZOOM & COLOR LOOK',
      c0: '#042f2e', c1: '#0e7490', c2: '#090915',
      dur: 4.4,
      audio: "aevalsrc='0.16*sin(2*PI*300*t)*(between(t,0.15,1.8)+between(t,2.5,4.15))':s=44100:d=4.4",
    },
    {
      fileId: 'raw_clip3_outro.mp4',
      label: 'Clip 3 · Outro',
      title: 'RAW CLIP 3 - CTA',
      sub: 'TRANSITIONS + -14 LUFS',
      c0: '#3b0764', c1: '#be123c', c2: '#0b0b18',
      dur: 3.8,
      audio: "aevalsrc='0.16*sin(2*PI*360*t)*(between(t,0.1,2.0)+between(t,2.55,3.6))':s=44100:d=3.8",
    },
  ];

  try {
    const outClips = [];
    for (const sp of specs) {
      const outPath = path.join(UPLOADS_DIR, sp.fileId);
      if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 10000) {
        const fontFile = path.join(FONTS_DIR, 'Poppins-ExtraBold.ttf').replace(/\\/g, '/').replace(/:/g, '\\:');
        const vf = [
          `drawbox=x=48:y=160:w=624:h=960:color=white@0.12:t=2`,
          `drawtext=fontfile='${fontFile}':text='${sp.title}':fontcolor=white:fontsize=46:x=(w-text_w)/2:y=560`,
          `drawtext=fontfile='${fontFile}':text='${sp.sub}':fontcolor=#22d3ee:fontsize=26:x=(w-text_w)/2:y=635`,
        ].join(',');
        let r = await runCmd('ffmpeg', [
          '-y',
          '-f', 'lavfi', '-i', `gradients=s=720x1280:r=30:d=${sp.dur}:c0=${sp.c0}:c1=${sp.c1}:c2=${sp.c2}:speed=0.22`,
          '-f', 'lavfi', '-i', sp.audio,
          '-vf', vf,
          '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '24', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
          outPath,
        ], 45000);
        if (r.code !== 0) {
          r = await runCmd('ffmpeg', [
            '-y',
            '-f', 'lavfi', '-i', `color=c=${sp.c1}:s=720x1280:r=30:d=${sp.dur}`,
            '-f', 'lavfi', '-i', sp.audio,
            '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
            '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
            outPath,
          ], 45000);
          if (r.code !== 0) throw new Error(r.stderr.slice(-300));
        }
      }
      const meta = await probeMedia(outPath);
      const silences = meta.hasAudio ? await detectSilences(outPath, -28, 0.45) : [];
      outClips.push({
        fileId: sp.fileId,
        originalName: sp.fileId,
        label: sp.label,
        url: `/api/media/${encodeURIComponent(sp.fileId)}`,
        meta,
        silences,
      });
    }
    sendJson(res, 200, { ok: true, clips: outClips });
  } catch (err) {
    sendJson(res, 500, { error: `Clip pack failed: ${err.message}` });
  }
}

function handleAudioUpload(req, res, urlObj) {
  const originalName = urlObj.searchParams.get('name') || 'song.mp3';
  const ext = path.extname(safeFileName(originalName)).toLowerCase() || '.mp3';
  const allowed = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg']);
  const finalExt = allowed.has(ext) ? ext : '.mp3';
  const fileId = `aud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}${finalExt}`;
  const outPath = path.join(UPLOADS_DIR, fileId);
  const ws = fs.createWriteStream(outPath);
  let bytes = 0;
  let aborted = false;

  req.on('data', (chunk) => {
    bytes += chunk.length;
    if (bytes > 50 * 1024 * 1024) {
      aborted = true;
      ws.destroy();
      fs.unlink(outPath, () => {});
      sendJson(res, 413, { error: 'Audio file exceeds 50 MB limit.' });
      req.destroy();
    }
  });
  req.on('error', () => {
    aborted = true;
    ws.destroy();
    fs.unlink(outPath, () => {});
  });
  req.pipe(ws);
  ws.on('finish', () => {
    if (aborted) return;
    if (!bytes) {
      fs.unlink(outPath, () => {});
      return sendJson(res, 400, { error: 'Empty audio upload.' });
    }
    sendJson(res, 200, { ok: true, fileId, originalName: safeFileName(originalName) });
  });
}

const LOW_MEM = Boolean(process.env.RENDER || process.env.RAILWAY_ENVIRONMENT || process.env.LOW_MEMORY);
const REEL_JOBS = new Map();

function pruneOldJobs() {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [id, job] of REEL_JOBS.entries()) {
    if ((job.updatedAt || 0) < cutoff) REEL_JOBS.delete(id);
  }
}

async function runReelBuildJob(jobId, body) {
  const job = REEL_JOBS.get(jobId);
  const setJob = (step, message, extra = {}) => {
    if (!job) return;
    Object.assign(job, { step, message, updatedAt: Date.now(), ...extra });
  };

  const startedAt = Date.now();
  const tempFiles = [];
  try {
    const clipList = Array.isArray(body.clips) ? body.clips.filter((c) => c && c.fileId) : [];
    const aspect = ['9:16', '16:9', '1:1'].includes(body.aspect) ? body.aspect : '9:16';
    const quality = LOW_MEM ? '720p' : (body.quality === '720p' ? '720p' : '1080p');
    const { w, h } = getExportDimensions(aspect, quality);
    const transition = REEL_TRANSITIONS[body.transition] ? body.transition : 'viral-mix';
    const transitionDuration = Math.max(0.15, Math.min(0.6, Number(body.transitionDuration) || 0.32));
    const cutSilence = body.cutSilence !== false;
    const punchZoom = body.punchZoom !== false;
    const smoothMotion = Boolean(body.smoothMotion);
    const cinemaBars = Boolean(body.cinemaBars);
    const titleStyle = body.titleStyle === 'luxury' ? 'luxury' : 'pill';
    const progressBar = body.progressBar === true;
    const voiceEnhance = body.voiceEnhance !== false;
    const colorLook = body.colorLook || 'studio-clean';
    const speed = Math.max(0.8, Math.min(1.4, Number(body.speed) || 1.0));
    const hookTitle = String(body.hookTitle || '').trim();
    const language = body.language || 'hinglish';
    const burnCaptions = body.burnCaptions !== false;
    const templateId = body.templateId || 'hinglish-gold';
    const timingOffsetSec = Number.isFinite(Number(body.timingOffsetSec)) ? Number(body.timingOffsetSec) : -0.12;

    const stamp = Date.now();
    const normPaths = [];
    const normDurs = [];
    let origTotalDur = 0;
    let totalSilencesCut = 0;

    // Stage A: Normalize & silence-prune every raw clip
    for (let i = 0; i < clipList.length; i++) {
      setJob(0, `Preparing clip ${i + 1}/${clipList.length} (silence cut + resize)...`);
      const found = resolveMediaFile(clipList[i].fileId);
      if (!found) continue;
      const meta = await probeMedia(found.filePath);
      origTotalDur += meta.duration;

      let keepSegs = [{ start: 0, end: meta.duration }];
      if (cutSilence && meta.hasAudio) {
        const silences = await detectSilences(found.filePath, -30, 0.45);
        totalSilencesCut += silences.length;
        if (silences.length) {
          const pad = 0.05;
          const built = [];
          let cur = 0;
          for (const s of silences) {
            const end = Math.min(meta.duration, Math.max(0, s.start + pad));
            if (end > cur + 0.16) built.push({ start: cur, end });
            cur = Math.max(cur, s.end - pad);
          }
          if (cur < meta.duration - 0.16) built.push({ start: cur, end: meta.duration });
          if (built.length) keepSegs = built;
        }
      }

      const normPath = path.join(EXPORTS_DIR, `_norm_${stamp}_${i}.mp4`);
      tempFiles.push(normPath);
      await normalizeClipForReel({
        inputPath: found.filePath,
        outPath: normPath,
        hasAudio: meta.hasAudio,
        duration: meta.duration,
        segments: keepSegs,
        targetW: w,
        targetH: h,
        punchZoom,
        smoothMotion,
        motionDir: i,
        speed,
      });
      const nMeta = await probeMedia(normPath);
      normPaths.push(normPath);
      normDurs.push(nMeta.duration);
    }

    if (!normPaths.length) throw new Error('No valid raw clips found on server.');

    // Stage B: Stitch with real FFmpeg xfade + acrossfade transitions
    setJob(1, `Stitching ${normPaths.length} clips (${transition} transitions)...`);
    const stitchedPath = path.join(EXPORTS_DIR, `_stitch_${stamp}.mp4`);
    tempFiles.push(stitchedPath);
    const { totalDuration, transitionsUsed, transitionOffsets } = await stitchClipsWithTransitions({
      normPaths,
      durations: normDurs,
      outPath: stitchedPath,
      transition,
      transitionDuration,
    });
    // Free disk/tmpfs immediately after stitching
    for (const np of normPaths) {
      if (fs.existsSync(np)) fs.unlink(np, () => {});
    }

    // Stage C: Auto-transcribe the STITCHED reel (zero caption drift across clips/transitions!)
    let captions = Array.isArray(body.captions) ? body.captions.filter((c) => c && c.text && String(c.text).trim()) : [];
    let autoNote = '';
    if (burnCaptions && !captions.length && !body.skipTranscribe) {
      setJob(2, `AI listening to audio & writing ${language} captions...`);
      try {
        const sttRes = await transcribeMediaFile({
          videoPath: stitchedPath,
          tempDir: EXPORTS_DIR,
          provider: process.env.GEMINI_API_KEY ? 'gemini' : 'deepgram',
          language,
          duration: totalDuration,
        });
        if (sttRes.clips && sttRes.clips.length) {
          const silAfter = await detectSilences(stitchedPath, -30, 0.4);
          captions = snapClipsToOnsets(sttRes.clips, silAfter);
          autoNote = `AI wrote ${sttRes.wordCount} synced words (${sttRes.provider})`;
        } else {
          autoNote = 'No spoken speech detected in clips';
        }
      } catch (sttErr) {
        autoNote = sttErr.message.slice(0, 120);
      }
    }

    // Build kinetic viral ASS subtitles
    let assFilter = null;
    if (burnCaptions && captions.length) {
      const assPath = path.join(EXPORTS_DIR, `_reel_subs_${stamp}.ass`);
      tempFiles.push(assPath);
      const hasDevanagari = captions.some((c) => /[\u0900-\u097F]/.test(String(c.text || '')));
      const fontMap = {
        'creator-bold': 'Anton',
        'hinglish-gold': 'Poppins ExtraBold',
        'neon-glow': 'Poppins ExtraBold',
        'chroma-pink': 'Bebas Neue',
        'podcast-box': 'Poppins',
        'minimal-clean': 'Poppins',
      };
      const assText = buildKineticAss(captions, w, h, {
        templateId,
        aspect,
        fontName: hasDevanagari ? 'SEC Devanagari' : fontMap[templateId] || 'Poppins ExtraBold',
        timingOffsetSec,
      });
      fs.writeFileSync(assPath, assText, 'utf8');
      const eAss = assPath.replace(/\\/g, '/').replace(/:/g, '\\:');
      const eFonts = FONTS_DIR.replace(/\\/g, '/').replace(/:/g, '\\:');
      assFilter = `ass='${eAss}':fontsdir='${eFonts}'`;
    }

    // Stage D: Master Final Reel (Color Look + Hook Card + Captions + Progress Bar + Studio Voice EQ)
    setJob(3, `Mastering ${w}×${h} video (color look, captions & Studio Voice)...`);
    const masteredPath = path.join(EXPORTS_DIR, `_master_${stamp}.mp4`);
    tempFiles.push(masteredPath);
    const exportId = `capcode_reel_${stamp}.mp4`;
    const outPath = path.join(EXPORTS_DIR, exportId);
    let mRes = await masterFinalReel({
      inputPath: stitchedPath,
      outPath: masteredPath,
      targetW: w,
      targetH: h,
      totalDuration,
      colorLook,
      progressBar,
      voiceEnhance,
      introFade: body.introFade !== false,
      hookTitle,
      cinemaBars,
      titleStyle,
      assFilter,
      fontsDir: FONTS_DIR,
    });
    let burnedCaptions = Boolean(assFilter);
    if (mRes.code !== 0 && assFilter) {
      mRes = await masterFinalReel({
        inputPath: stitchedPath,
        outPath: masteredPath,
        targetW: w,
        targetH: h,
        totalDuration,
        colorLook,
        progressBar,
        voiceEnhance,
        introFade: body.introFade !== false,
        hookTitle: '',
        cinemaBars,
        titleStyle,
        assFilter: null,
        fontsDir: FONTS_DIR,
      });
      burnedCaptions = false;
    }
    if (mRes.code !== 0) {
      throw new Error(`Reel mastering failed: ${mRes.stderr.slice(-400)}`);
    }

    // Stage E: Background Music + Sidechain Ducking + Transition Whoosh SFX
    setJob(3, 'Mixing viral background music, ducking & whoosh SFX...');
    const rawMusic = body.musicPreset || 'none';
    let chosenMusic = rawMusic;
    let musicPath = null;
    if (rawMusic === 'auto') {
      chosenMusic = pickAutoMusic({ colorLook, transition, speed, prompt: body.prompt || '' });
    }
    if (body.customMusicFileId) {
      const foundAud = resolveMediaFile(body.customMusicFileId);
      if (foundAud) {
        musicPath = foundAud.filePath;
        chosenMusic = 'custom';
      }
    } else if (chosenMusic !== 'none' && MUSIC_PRESETS[chosenMusic]?.expr) {
      try {
        musicPath = await ensureMusicTrack(chosenMusic);
      } catch {
        musicPath = null;
      }
    }

    const useAutoSfx = body.autoSfx !== false;
    let sfxPath = null;
    const sfxOffsets = useAutoSfx ? (transitionOffsets || []).map((o) => Math.max(0, o - 0.08)) : [];
    if (sfxOffsets.length) {
      try {
        sfxPath = await ensureWhooshSfx();
      } catch {
        sfxPath = null;
      }
    }

    let mixInfo = { mixed: false, bgm: false, sfxCount: 0 };
    if (musicPath || (sfxPath && sfxOffsets.length)) {
      try {
        mixInfo = await mixBgmAndSfx({
          videoPath: masteredPath,
          outPath,
          totalDuration,
          musicPath,
          musicVolume: Number.isFinite(Number(body.musicVolume)) ? Number(body.musicVolume) : 0.24,
          ducking: body.musicDucking !== false,
          sfxOffsets,
          sfxPath,
        });
      } catch {
        fs.copyFileSync(masteredPath, outPath);
      }
    } else {
      fs.copyFileSync(masteredPath, outPath);
    }

    const stat = fs.statSync(outPath);
    const outMeta = await probeMedia(outPath);

    setJob(4, 'Viral Reel MP4 ready!', {
      status: 'done',
      result: {
        ok: true,
        exportId,
        url: `/api/media/${encodeURIComponent(exportId)}`,
        sizeBytes: stat.size,
        origDuration: Math.round(origTotalDur * 100) / 100,
        duration: outMeta.duration,
        resolution: `${outMeta.width}x${outMeta.height}`,
        clipCount: normPaths.length,
        silencesCut: totalSilencesCut,
        transitionsUsed,
        musicUsed: mixInfo.bgm ? chosenMusic : 'none',
        duckingApplied: Boolean(mixInfo.bgm && body.musicDucking !== false),
        sfxCount: mixInfo.sfxCount || 0,
        burnedCaptions,
        captions,
        autoNote,
        renderMs: Date.now() - startedAt,
      },
    });
  } catch (err) {
    setJob(3, err.message, { status: 'error', error: err.message });
  } finally {
    for (const f of tempFiles) {
      if (f && fs.existsSync(f)) fs.unlink(f, () => {});
    }
  }
}

async function handleReelBuild(req, res) {
  try {
    pruneOldJobs();
    const body = await readJsonBody(req, 5 * 1024 * 1024);
    const clipList = Array.isArray(body.clips) ? body.clips.filter((c) => c && c.fileId) : [];
    if (!clipList.length) return sendJson(res, 400, { error: 'Add at least 1 raw clip first.' });

    // Async mode (used by Easy Edit UI — immune to Render HTTP proxy timeouts!)
    if (body.async !== false) {
      const jobId = `job_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      REEL_JOBS.set(jobId, {
        id: jobId,
        status: 'running',
        step: 0,
        message: 'Starting viral reel pipeline...',
        updatedAt: Date.now(),
      });
      setImmediate(() => runReelBuildJob(jobId, body));
      return sendJson(res, 202, { ok: true, async: true, jobId });
    }

    // Synchronous fallback (for direct curl/API callers passing async: false)
    const jobId = `sync_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    REEL_JOBS.set(jobId, { id: jobId, status: 'running', step: 0, message: 'Starting...', updatedAt: Date.now() });
    await runReelBuildJob(jobId, body);
    const finalJob = REEL_JOBS.get(jobId);
    REEL_JOBS.delete(jobId);
    if (finalJob?.status === 'done') return sendJson(res, 200, finalJob.result);
    return sendJson(res, 500, { error: finalJob?.error || 'Reel build failed' });
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
}

function handleReelStatus(req, res, jobId) {
  const job = REEL_JOBS.get(safeFileName(jobId));
  if (!job) return sendJson(res, 404, { error: 'Render job not found or expired (server may have restarted). Please try again.' });
  sendJson(res, 200, {
    ok: true,
    id: job.id,
    status: job.status,
    step: job.step,
    message: job.message,
    error: job.error || null,
    result: job.status === 'done' ? job.result : null,
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  // Security headers
  res.setHeader('X-Content-Type-Options', 'nosniff');

  // API routes
  if (pathname === '/api/health' && req.method === 'GET') return handleHealth(req, res);
  if (pathname === '/api/scene-analyze' && req.method === 'POST') return handleSceneAnalyze(req, res);
  if (pathname === '/api/music/presets' && req.method === 'GET') {
    const presets = Object.values(MUSIC_PRESETS).map(({ id, label, mood, bpm }) => ({ id, label, mood, bpm }));
    return sendJson(res, 200, { ok: true, presets });
  }
  if (pathname === '/api/audio/upload' && req.method === 'POST') return handleAudioUpload(req, res, urlObj);
  if (pathname === '/api/ai-director' && req.method === 'POST') return handleAiDirector(req, res);
  if (pathname === '/api/generate-clip-pack' && req.method === 'POST') return handleGenerateClipPack(req, res);
  if (pathname === '/api/reel/build' && req.method === 'POST') return handleReelBuild(req, res);
  if (pathname.startsWith('/api/reel/status/') && req.method === 'GET') {
    return handleReelStatus(req, res, pathname.slice('/api/reel/status/'.length));
  }
  if (pathname === '/api/templates' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, templates: ASS_TEMPLATES });
  }
  if (pathname === '/api/auth/register' && req.method === 'POST') return handleAuthRegister(req, res);
  if (pathname === '/api/auth/login' && req.method === 'POST') return handleAuthLogin(req, res);
  if (pathname === '/api/auth/logout' && req.method === 'POST') return handleAuthLogout(req, res);
  if (pathname === '/api/auth/me' && req.method === 'GET') return handleAuthMe(req, res);
  if (pathname === '/api/projects' && req.method === 'GET') return handleProjectsList(req, res);
  if (pathname === '/api/projects' && req.method === 'POST') return handleProjectsSave(req, res);
  if (pathname.startsWith('/api/projects/')) {
    const pid = safeFileName(pathname.slice('/api/projects/'.length));
    if (req.method === 'GET') return handleProjectGet(req, res, pid);
    if (req.method === 'DELETE') return handleProjectDelete(req, res, pid);
  }
  if (pathname === '/api/transcribe' && req.method === 'POST') return handleTranscribe(req, res);
  if (pathname === '/api/pack/download' && req.method === 'POST') return handlePackDownload(req, res);
  if (pathname === '/api/upload' && req.method === 'POST') return handleUpload(req, res, urlObj);
  if (pathname === '/api/generate-demo' && req.method === 'POST') return handleGenerateDemo(req, res);
  if (pathname === '/api/analyze' && req.method === 'POST') return handleAnalyze(req, res);
  if (pathname === '/api/inspect' && req.method === 'POST') return handleInspect(req, res);
  if (pathname === '/api/export' && req.method === 'POST') return handleExport(req, res);

  if (pathname.startsWith('/api/media/') && req.method === 'GET') {
    const fileId = pathname.slice('/api/media/'.length);
    const found = resolveMediaFile(fileId);
    if (!found) return sendJson(res, 404, { error: 'Media not found' });
    const ext = path.extname(found.filePath).toLowerCase();
    return serveFileWithRange(req, res, found.filePath, MIME_TYPES[ext] || 'video/mp4');
  }

  if (pathname.startsWith('/api/frame/') && req.method === 'GET') {
    const name = safeFileName(pathname.slice('/api/frame/'.length));
    const framePath = path.join(FRAMES_DIR, name);
    if (!fs.existsSync(framePath)) return sendJson(res, 404, { error: 'Frame not found' });
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=3600' });
    return fs.createReadStream(framePath).pipe(res);
  }

  // Static files
  let relPath = pathname === '/' ? '/index.html' : pathname;
  const safePath = path.normalize(path.join(PUBLIC_DIR, relPath));
  if (!safePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  if (fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    return fs.createReadStream(safePath).pipe(res);
  }

  // SPA fallback
  const indexHtml = path.join(PUBLIC_DIR, 'index.html');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(indexHtml).pipe(res);
});

server.requestTimeout = 0; // allow large mobile video uploads without timeout
server.headersTimeout = 120000;
server.listen(PORT, HOST, () => {
  console.log(`\n  CapCode AI Video Studio running at http://${HOST}:${PORT}\n`);
});
