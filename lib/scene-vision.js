'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { sanitizePlan } = require('./ai-director');

function extractKeyframes(videoPath, outDir, prefix, duration, count = 2) {
  const ratios = count === 1 ? [0.45] : [0.22, 0.72];
  const tasks = ratios.map(
    (r, idx) =>
      new Promise((resolve) => {
        const ts = Math.max(0.05, Math.min(Math.max(0.1, duration - 0.05), duration * r));
        const name = `${prefix}_${idx}.jpg`;
        const outPath = path.join(outDir, name);
        const proc = spawn('ffmpeg', [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-ss', ts.toFixed(2),
          '-i', videoPath,
          '-frames:v', '1',
          '-vf', 'scale=480:-2',
          '-q:v', '6',
          outPath,
        ]);
        proc.on('error', () => resolve(null));
        proc.on('close', (code) => {
          if (code === 0 && fs.existsSync(outPath)) {
            resolve({ name, outPath, time: Math.round(ts * 10) / 10 });
          } else {
            resolve(null);
          }
        });
      })
  );
  return Promise.all(tasks).then((arr) => arr.filter(Boolean));
}

async function analyzeClipsWithVision({ clips, framesDir, prompt = '', currentSettings = {} }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is required for AI Scene Vision analysis.');
    err.status = 400;
    throw err;
  }

  const maxClips = Math.min(4, clips.length);
  const perClipFrames = maxClips <= 2 ? 2 : 1;
  const stamp = Date.now();
  const extracted = [];
  const parts = [];

  for (let i = 0; i < maxClips; i++) {
    const c = clips[i];
    const frames = await extractKeyframes(c.filePath, framesDir, `vis_${stamp}_c${i}`, c.duration || 4, perClipFrames);
    for (const f of frames) {
      const b64 = fs.readFileSync(f.outPath).toString('base64');
      extracted.push({
        clipIndex: i + 1,
        clipName: c.name,
        time: f.time,
        url: `/api/frame/${encodeURIComponent(f.name)}`,
      });
      parts.push({ text: `Frame from Clip #${i + 1} ("${c.name}") at ${f.time}s:` });
      parts.push({
        inline_data: {
          mime_type: 'image/jpeg',
          data: b64,
        },
      });
    }
  }

  if (!extracted.length) {
    throw new Error('Could not extract keyframes from the selected clips.');
  }

  const instruction = [
    'You are CapCode — an elite Indian viral Reels & Shorts video director with computer vision.',
    'LOOK carefully at the attached keyframes from the user\'s raw video clips, AND take creative inspiration from their optional prompt.',
    'Decide the BEST editing style, color grading look, viral transition pack, background music vibe, caption template, speed, and opening hook title that genuinely fits WHAT IS ON SCREEN.',
    'Rules for choosing settings:',
    '- Dark/night/moody/luxury shots -> colorLook: "moody-dark" or "teal-orange", musicPreset: "dark-drill" or "cinema-epic", templateId: "neon-glow" or "chroma-pink"',
    '- Bright talking-head/tutorial/creator -> colorLook: "studio-clean", musicPreset: "upbeat-reel" or "lofi-chill", templateId: "hinglish-gold" or "creator-bold", punchZoom: true',
    '- Gym/car/action/fast energy -> speed: 1.12, transition: "glitch-slice" or "flash-white" or "viral-mix", musicPreset: "viral-phonk", templateId: "creator-bold"',
    '- Travel/nature/aesthetic sunset -> colorLook: "teal-orange", transition: "cinematic-zoom" or "fade", musicPreset: "lofi-chill" or "cinema-epic", templateId: "minimal-clean"',
    '- If the user wrote a prompt, prioritize their explicit requests while still enriching with smart visual decisions.',
    'Allowed plan values:',
    '- aspect: "9:16" | "16:9" | "1:1"',
    '- quality: "1080p" | "720p"',
    '- templateId: "hinglish-gold" | "creator-bold" | "neon-glow" | "chroma-pink" | "podcast-box" | "minimal-clean"',
    '- transition: "viral-mix" | "whip-slide" | "glitch-slice" | "cinematic-zoom" | "flash-white" | "fade" | "none"',
    '- colorLook: "studio-clean" | "teal-orange" | "moody-dark" | "none"',
    '- musicPreset: "viral-phonk" | "upbeat-reel" | "lofi-chill" | "cinema-epic" | "dark-drill" | "none"',
    '- speed: number 0.85..1.3',
    '- punchZoom: boolean, progressBar: boolean, voiceEnhance: boolean, musicDucking: boolean, autoSfx: boolean',
    '- hookTitle: short catchy uppercase hook (max 28 chars, NO quotes/colons)',
    'Write reply and sceneSummary in friendly natural Hinglish (like a real editor who just watched their footage).',
    'Return ONLY valid JSON:',
    '{"sceneType":"...","sceneSummary":"Short Hinglish description of what is visible & lighting","reply":"Friendly Hinglish edit recommendation","perClipTags":[{"clip":1,"tag":"Short visual label"}],"changes":["Badge 1","Badge 2"],"plan":{...}}',
    '',
    `Current settings: ${JSON.stringify(currentSettings)}`,
    `User prompt inspiration: ${String(prompt || '(none — decide purely from video scenes!)').trim()}`,
  ].join('\n');

  parts.unshift({ text: instruction });

  const models = ['gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest'];
  let lastErr = null;
  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
          }),
          signal: AbortSignal.timeout(35000),
        }
      );
      if (!res.ok) {
        lastErr = new Error(`Vision API ${res.status}`);
        continue;
      }
      const data = await res.json();
      const raw = (data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}')
        .replace(/^```json\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();
      const parsed = JSON.parse(raw);
      return {
        provider: model,
        sceneType: String(parsed.sceneType || 'creator-reel'),
        sceneSummary: String(parsed.sceneSummary || 'Clips scanned successfully.').slice(0, 320),
        reply: String(parsed.reply || 'Scene dekh kar best viral edit plan set kar diya!').slice(0, 320),
        perClipTags: Array.isArray(parsed.perClipTags) ? parsed.perClipTags.slice(0, 6) : [],
        changes: Array.isArray(parsed.changes) ? parsed.changes.map(String).slice(0, 8) : [],
        plan: sanitizePlan(parsed.plan || {}),
        frames: extracted,
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('AI Scene Vision failed.');
}

module.exports = { analyzeClipsWithVision };
