'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const MUSIC_DIR = path.join(__dirname, '..', 'workspace', 'music');
fs.mkdirSync(MUSIC_DIR, { recursive: true });

const MUSIC_PRESETS = {
  auto: { id: 'auto', label: 'AI Auto Pick', mood: 'Auto-matched to video vibe' },
  'viral-phonk': {
    id: 'viral-phonk',
    label: 'Viral Phonk',
    mood: 'High-energy gym / tech / hype',
    bpm: 132,
    duration: 24,
    // Deep punchy kick + dark phonk melody + crispy hat ticks
    expr: "0.42*sin(2*PI*(52+65*exp(-18*mod(t,0.4545)))*t)*exp(-7*mod(t,0.4545))+0.18*tanh(2.5*sin(2*PI*(110*(1+0.5*gt(mod(t,3.636),1.818))+0.0*t)*t))*exp(-3*mod(t,0.4545))+0.14*sin(2*PI*(523.25*lt(mod(t,1.818),0.45)+622.25*between(mod(t,1.818),0.45,0.91)+493.88*between(mod(t,1.818),0.91,1.36)+440*gte(mod(t,1.818),1.36))*t)*exp(-8*mod(t,0.2272))+0.08*(random(0)-0.5)*exp(-35*mod(t,0.2272))",
  },
  'upbeat-reel': {
    id: 'upbeat-reel',
    label: 'Upbeat Pop Reel',
    mood: 'Fun lifestyle / creator / vlog',
    bpm: 120,
    duration: 24,
    expr: "0.34*sin(2*PI*(58+55*exp(-16*mod(t,0.5)))*t)*exp(-7*mod(t,0.5))+0.14*(sin(2*PI*(261.63*lt(mod(t,4),2)+220*gte(mod(t,4),2))*t)+0.7*sin(2*PI*(329.63*lt(mod(t,4),2)+261.63*gte(mod(t,4),2))*t))*(0.55+0.45*sin(2*PI*2*t))+0.12*sin(2*PI*(523.25*lt(mod(t,1),0.25)+659.25*between(mod(t,1),0.25,0.5)+783.99*between(mod(t,1),0.5,0.75)+659.25*gte(mod(t,1),0.75))*t)*exp(-9*mod(t,0.25))+0.07*(random(0)-0.5)*exp(-30*mod(t,0.25))",
  },
  'lofi-chill': {
    id: 'lofi-chill',
    label: 'Aesthetic Lo-Fi',
    mood: 'Calm story / podcast / travel',
    bpm: 84,
    duration: 24,
    expr: "0.17*(sin(2*PI*(220*lt(mod(t,4),2)+174.61*gte(mod(t,4),2))*t)+0.65*sin(2*PI*(261.63*lt(mod(t,4),2)+220*gte(mod(t,4),2))*t)+0.45*sin(2*PI*(329.63*lt(mod(t,4),2)+261.63*gte(mod(t,4),2))*t))*(0.7+0.3*sin(2*PI*0.6*t))+0.24*sin(2*PI*(55+35*exp(-12*mod(t,0.714)))*t)*exp(-6*mod(t,0.714))+0.03*(random(0)-0.5)",
  },
  'cinema-epic': {
    id: 'cinema-epic',
    label: 'Cinematic Rise',
    mood: 'Dramatic / documentary / luxury',
    bpm: 92,
    duration: 24,
    expr: "0.28*sin(2*PI*55*t)*(0.6+0.4*sin(2*PI*0.2*t))+0.18*sin(2*PI*82.41*t)*(0.5+0.5*sin(2*PI*0.33*t))+0.12*sin(2*PI*(220*lt(mod(t,6),3)+246.94*gte(mod(t,6),3))*t)*(0.45+0.55*sin(2*PI*0.18*t))+0.22*sin(2*PI*(48+30*exp(-10*mod(t,0.65)))*t)*exp(-5*mod(t,0.65))",
  },
  'dark-drill': {
    id: 'dark-drill',
    label: 'Dark Story Beat',
    mood: 'Suspense / hooks / commentary',
    bpm: 140,
    duration: 24,
    expr: "0.38*sin(2*PI*(49+60*exp(-15*mod(t,0.857)))*t)*exp(-5.5*mod(t,0.857))+0.14*sin(2*PI*(146.83*lt(mod(t,2),1)+138.59*gte(mod(t,2),1))*t)*exp(-4*mod(t,0.428))+0.09*(random(0)-0.5)*exp(-40*mod(t,0.214))",
  },
  none: { id: 'none', label: 'No Music', mood: 'Voice only' },
};

function runFfmpeg(args, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => proc.kill('SIGKILL'), timeoutMs);
    proc.stderr.on('data', (d) => {
      if (stderr.length < 1024 * 1024) stderr += d.toString();
    });
    proc.on('error', (err) => { clearTimeout(timer); reject(err); });
    proc.on('close', (code) => { clearTimeout(timer); resolve({ code, stderr }); });
  });
}

async function ensureMusicTrack(presetId) {
  const preset = MUSIC_PRESETS[presetId];
  if (!preset || !preset.expr) return null;
  const outPath = path.join(MUSIC_DIR, `bgm_${presetId}.m4a`);
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 10000) {
    return outPath;
  }

  // Smooth warm EQ + gentle lowpass so synthesized beat feels rich & studio-clean
  const af =
    presetId === 'lofi-chill'
      ? 'lowpass=f=2400,volume=0.85,afade=t=in:st=0:d=0.6,afade=t=out:st=22.8:d=1.2'
      : presetId === 'cinema-epic'
      ? 'lowpass=f=3200,aecho=0.8:0.7:120:0.35,volume=0.85,afade=t=in:st=0:d=0.8,afade=t=out:st=22.5:d=1.5'
      : 'lowpass=f=5200,acompressor=threshold=-14dB:ratio=2.5,volume=0.82,afade=t=in:st=0:d=0.3,afade=t=out:st=22.8:d=1.2';

  const res = await runFfmpeg([
    '-y',
    '-f', 'lavfi',
    '-i', `aevalsrc='${preset.expr}':s=44100:d=${preset.duration}`,
    '-af', af,
    '-ac', '2',
    '-c:a', 'aac', '-b:a', '128k',
    outPath,
  ], 60000);
  if (res.code !== 0) {
    throw new Error(`BGM synth (${presetId}) failed: ${res.stderr.slice(-300)}`);
  }
  return outPath;
}

async function ensureWhooshSfx() {
  const outPath = path.join(MUSIC_DIR, 'sfx_whoosh.wav');
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 2000) return outPath;

  const res = await runFfmpeg([
    '-y',
    '-f', 'lavfi',
    '-i', "aevalsrc='0.55*(random(0)-0.5)*sin(PI*t/0.36)':s=44100:d=0.36",
    '-af', 'bandpass=f=750:width_type=h:w=900,afade=t=in:st=0:d=0.14,afade=t=out:st=0.16:d=0.20,volume=0.8',
    '-ac', '2',
    outPath,
  ], 30000);
  if (res.code !== 0) throw new Error(`Whoosh SFX synth failed: ${res.stderr.slice(-200)}`);
  return outPath;
}

/**
 * Picks best matching viral music preset from transition/look/speed mood when set to 'auto'.
 */
function pickAutoMusic({ colorLook, transition, speed, prompt = '' }) {
  const p = String(prompt || '').toLowerCase();
  if (/phonk|gym|hype|beast|sigma|car/.test(p)) return 'viral-phonk';
  if (/lofi|chill|calm|travel|aesthetic|peace/.test(p)) return 'lofi-chill';
  if (/cinema|epic|movie|document|luxury/.test(p)) return 'cinema-epic';
  if (/dark|story|horror|suspense|crime|moody/.test(p)) return 'dark-drill';
  if (/fun|vlog|pop|happy|upbeat|dance/.test(p)) return 'upbeat-reel';
  if (colorLook === 'moody-dark') return 'dark-drill';
  if (colorLook === 'teal-orange') return 'cinema-epic';
  if (transition === 'glitch-slice' || transition === 'flash-white' || speed >= 1.12) return 'viral-phonk';
  return 'upbeat-reel';
}

/**
 * Mixes background music (with real sidechaincompress ducking under speaker voice!)
 * + transition-synced whoosh SFX right onto the stitched reel MP4.
 */
async function mixBgmAndSfx({
  videoPath,
  outPath,
  totalDuration,
  musicPath,
  musicVolume = 0.24,
  ducking = true,
  sfxOffsets = [],
  sfxPath = null,
}) {
  const args = ['-y', '-i', videoPath];
  const filterParts = [];
  let inputIdx = 1;
  let bgmIdx = null;
  let sfxIdx = null;

  if (musicPath && fs.existsSync(musicPath)) {
    args.push('-stream_loop', '-1', '-i', musicPath);
    bgmIdx = inputIdx++;
  }
  if (sfxPath && fs.existsSync(sfxPath) && sfxOffsets.length) {
    args.push('-i', sfxPath);
    sfxIdx = inputIdx++;
  }

  if (bgmIdx === null && sfxIdx === null) {
    fs.copyFileSync(videoPath, outPath);
    return { mixed: false };
  }

  const vol = Math.max(0.05, Math.min(0.65, Number(musicVolume) || 0.24));
  const fadeOutStart = Math.max(0.2, totalDuration - 1.2);
  let mixInputs = [];

  if (bgmIdx !== null) {
    filterParts.push(
      `[${bgmIdx}:a]atrim=0:${totalDuration.toFixed(3)},asetpts=PTS-STARTPTS,volume=${vol.toFixed(2)},afade=t=in:st=0:d=0.45,afade=t=out:st=${fadeOutStart.toFixed(3)}:d=1.2[bgm_raw]`
    );
    if (ducking) {
      // Split voice so sidechain detector gets full voice while voice track remains clean
      filterParts.push(`[0:a]asplit=2[voice_main][voice_sc]`);
      filterParts.push(
        `[bgm_raw][voice_sc]sidechaincompress=threshold=0.03:ratio=5:attack=40:release=320:makeup=1[bgm_duck]`
      );
      mixInputs.push('[voice_main]', '[bgm_duck]');
    } else {
      mixInputs.push('[0:a]', '[bgm_raw]');
    }
  } else {
    mixInputs.push('[0:a]');
  }

  if (sfxIdx !== null) {
    const validOffsets = sfxOffsets.filter((o) => o >= 0 && o < totalDuration - 0.1).slice(0, 8);
    if (validOffsets.length) {
      if (validOffsets.length === 1) {
        const ms = Math.max(0, Math.round(validOffsets[0] * 1000));
        filterParts.push(`[${sfxIdx}:a]adelay=${ms}|${ms},volume=0.55[sfx0]`);
        mixInputs.push('[sfx0]');
      } else {
        const labels = validOffsets.map((_, i) => `[sfxs${i}]`);
        filterParts.push(`[${sfxIdx}:a]asplit=${validOffsets.length}${labels.join('')}`);
        validOffsets.forEach((off, i) => {
          const ms = Math.max(0, Math.round(off * 1000));
          filterParts.push(`${labels[i]}adelay=${ms}|${ms},volume=0.55[sfxd${i}]`);
          mixInputs.push(`[sfxd${i}]`);
        });
      }
    }
  }

  filterParts.push(
    `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95[aout]`
  );

  args.push(
    '-filter_complex', filterParts.join(';'),
    '-map', '0:v', '-map', '[aout]',
    '-c:v', 'copy',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '44100',
    '-shortest', '-movflags', '+faststart',
    outPath
  );

  const res = await runFfmpeg(args, 180000);
  if (res.code !== 0) {
    throw new Error(`Audio BGM/SFX mix failed: ${res.stderr.slice(-400)}`);
  }
  return { mixed: true, bgm: bgmIdx !== null, sfxCount: sfxIdx !== null ? sfxOffsets.length : 0 };
}

module.exports = {
  MUSIC_PRESETS,
  ensureMusicTrack,
  ensureWhooshSfx,
  pickAutoMusic,
  mixBgmAndSfx,
};
