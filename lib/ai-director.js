'use strict';

/**
 * CapCode AI Video Editor Director.
 * Acts like a real human Reels/Shorts editor: reads any natural Hinglish, Hindi,
 * or English prompt + current clips/settings, and returns a friendly reply plus
 * a validated JSON edit plan ready to execute directly on the server.
 */

const VALID_TEMPLATES = new Set([
  'hinglish-gold',
  'creator-bold',
  'neon-glow',
  'chroma-pink',
  'podcast-box',
  'minimal-clean',
]);
const VALID_TRANSITIONS = new Set([
  'auto',
  'luxury-reel',
  'viral-mix',
  'whip-slide',
  'glitch-slice',
  'cinematic-zoom',
  'flash-white',
  'fade',
  'smoothleft',
  'zoomin',
  'slideup',
  'wipeleft',
  'dissolve',
  'none',
]);
const VALID_MUSIC = new Set(['auto', 'viral-phonk', 'upbeat-reel', 'lofi-chill', 'cinema-epic', 'dark-drill', 'none']);
const VALID_LOOKS = new Set(['luxury-auto', 'studio-clean', 'teal-orange', 'moody-dark', 'none']);
const VALID_ASPECTS = new Set(['9:16', '16:9', '1:1']);
const VALID_LANGS = new Set(['hinglish', 'hindi', 'english']);

function sanitizePlan(raw = {}, fallback = {}) {
  const out = {};
  if (VALID_ASPECTS.has(raw.aspect)) out.aspect = raw.aspect;
  if (raw.quality === '720p' || raw.quality === '1080p') out.quality = raw.quality;
  if (VALID_TEMPLATES.has(raw.templateId)) out.templateId = raw.templateId;
  if (VALID_TRANSITIONS.has(raw.transition)) out.transition = raw.transition;
  if (VALID_MUSIC.has(raw.musicPreset)) out.musicPreset = raw.musicPreset;
  if (VALID_LOOKS.has(raw.colorLook)) out.colorLook = raw.colorLook;
  if (VALID_LANGS.has(raw.language)) out.language = raw.language;

  if (typeof raw.cutSilence === 'boolean') out.cutSilence = raw.cutSilence;
  if (typeof raw.punchZoom === 'boolean') out.punchZoom = raw.punchZoom;
  if (typeof raw.progressBar === 'boolean') out.progressBar = raw.progressBar;
  if (typeof raw.voiceEnhance === 'boolean') out.voiceEnhance = raw.voiceEnhance;
  if (typeof raw.burnCaptions === 'boolean') out.burnCaptions = raw.burnCaptions;
  if (typeof raw.introFade === 'boolean') out.introFade = raw.introFade;
  if (typeof raw.autoSfx === 'boolean') out.autoSfx = raw.autoSfx;
  if (typeof raw.musicDucking === 'boolean') out.musicDucking = raw.musicDucking;
  if (Number.isFinite(Number(raw.musicVolume))) {
    out.musicVolume = Math.max(0.05, Math.min(0.6, Math.round(Number(raw.musicVolume) * 100) / 100));
  }

  if (Number.isFinite(Number(raw.speed))) {
    out.speed = Math.max(0.8, Math.min(1.4, Math.round(Number(raw.speed) * 100) / 100));
  }
  if (Number.isFinite(Number(raw.transitionDuration))) {
    out.transitionDuration = Math.max(0.15, Math.min(0.8, Math.round(Number(raw.transitionDuration) * 100) / 100));
  }
  if (Number.isFinite(Number(raw.timingOffsetSec))) {
    out.timingOffsetSec = Math.max(-0.5, Math.min(0.5, Math.round(Number(raw.timingOffsetSec) * 100) / 100));
  }
  if (typeof raw.hookTitle === 'string') {
    out.hookTitle = raw.hookTitle.trim().slice(0, 42);
  }
  return { ...fallback, ...out };
}

function heuristicPlan(prompt) {
  const p = String(prompt || '').toLowerCase();
  const plan = {};
  const notes = [];

  if (/youtube|16\s*:\s*9|wide|landscape/.test(p)) { plan.aspect = '16:9'; notes.push('YouTube 16:9'); }
  else if (/square|1\s*:\s*1/.test(p)) { plan.aspect = '1:1'; notes.push('Square 1:1'); }
  else if (/reel|short|vertical|9\s*:\s*16|viral/.test(p)) { plan.aspect = '9:16'; notes.push('Reel 9:16'); }

  if (/neon|glow|mint|green/.test(p)) { plan.templateId = 'neon-glow'; notes.push('Neon Mint Glow'); }
  else if (/pink|rose|cyber|italic/.test(p)) { plan.templateId = 'chroma-pink'; notes.push('Viral Cyber Rose'); }
  else if (/purple|violet|bold|anton/.test(p)) { plan.templateId = 'creator-bold'; notes.push('Creator Bold Pop'); }
  else if (/podcast|box|pill/.test(p)) { plan.templateId = 'podcast-box'; notes.push('Podcast Highlight'); }
  else if (/minimal|clean|editorial/.test(p)) { plan.templateId = 'minimal-clean'; notes.push('Clean Editorial'); }
  else if (/gold|yellow|hinglish/.test(p)) { plan.templateId = 'hinglish-gold'; notes.push('Hinglish Gold Box'); }

  if (/hard\s*cut|no\s*transition|transition\s*(off|hatao)/.test(p)) { plan.transition = 'none'; notes.push('Hard cuts'); }
  else if (/glitch|slice|pixel/.test(p)) { plan.transition = 'glitch-slice'; notes.push('Glitch Slice transitions'); }
  else if (/flash|white/.test(p)) { plan.transition = 'flash-white'; notes.push('Camera Flash transitions'); }
  else if (/whip|slide/.test(p)) { plan.transition = 'whip-slide'; notes.push('Whip Slide transitions'); }
  else if (/cinema.*zoom|zoom\s*transition/.test(p)) { plan.transition = 'cinematic-zoom'; notes.push('Cinema Zoom transitions'); }
  else if (/fade|dissolve/.test(p)) { plan.transition = 'fade'; notes.push('Smooth fade transitions'); }
  else if (/transition|viral/.test(p)) { plan.transition = 'viral-mix'; notes.push('Viral Auto transitions'); }

  if (/no\s*music|music\s*(off|hatao)|no\s*song|no\s*bgm/.test(p)) { plan.musicPreset = 'none'; notes.push('Music OFF'); }
  else if (/phonk|gym|hype|car|sigma|beast/.test(p)) { plan.musicPreset = 'viral-phonk'; notes.push('Viral Phonk BGM'); }
  else if (/lofi|chill|calm|travel|aesthetic/.test(p)) { plan.musicPreset = 'lofi-chill'; notes.push('Aesthetic Lo-Fi BGM'); }
  else if (/epic|cinema.*music|dramatic/.test(p)) { plan.musicPreset = 'cinema-epic'; notes.push('Cinematic Rise BGM'); }
  else if (/dark|story|drill|suspense/.test(p)) { plan.musicPreset = 'dark-drill'; notes.push('Dark Story Beat'); }
  else if (/music|song|bgm|beat|viral/.test(p)) { plan.musicPreset = 'auto'; notes.push('Auto viral BGM + Ducking'); }

  if (/moody|dark|dramatic/.test(p)) { plan.colorLook = 'moody-dark'; notes.push('Moody dark grade'); }
  else if (/cinema|teal|orange|film|movie/.test(p)) { plan.colorLook = 'teal-orange'; notes.push('Cinema teal-orange look'); }
  else if (/raw|original\s*color|no\s*color/.test(p)) { plan.colorLook = 'none'; notes.push('Original colors'); }
  else if (/clean\s*hd|bright|sharp/.test(p)) { plan.colorLook = 'studio-clean'; notes.push('Studio Clean HD'); }

  if (/fast|energetic|tez|snappy|1\.15|1\.2/.test(p)) { plan.speed = 1.15; notes.push('1.15× energetic pace'); }
  else if (/slow|aram/.test(p)) { plan.speed = 0.92; notes.push('0.92× smooth pace'); }

  if (/hindi\b/.test(p) && !/hinglish/.test(p)) { plan.language = 'hindi'; notes.push('Hindi Devanagari'); }
  else if (/english/.test(p)) { plan.language = 'english'; notes.push('English captions'); }
  else if (/hinglish/.test(p)) { plan.language = 'hinglish'; notes.push('Hinglish captions'); }

  if (/no\s*zoom|zoom\s*(off|hatao)/.test(p)) { plan.punchZoom = false; notes.push('Zoom cuts OFF'); }
  else if (/zoom/.test(p)) { plan.punchZoom = true; notes.push('Pro 1.12× zoom cuts'); }

  if (/no\s*bar|bar\s*(off|hatao)/.test(p)) { plan.progressBar = false; }
  if (/no\s*caption|caption\s*(off|hatao)/.test(p)) { plan.burnCaptions = false; notes.push('Captions OFF'); }
  if (/720/.test(p)) { plan.quality = '720p'; notes.push('Fast 720p'); }
  else if (/1080|4k|full\s*hd/.test(p)) { plan.quality = '1080p'; notes.push('Full HD 1080p'); }

  const hookMatch = String(prompt || '').match(/hook\s*(?:text|title)?\s*[:=-]?\s*["']([^"']{2,40})["']/i);
  if (hookMatch) {
    plan.hookTitle = hookMatch[1].trim();
    notes.push(`Hook "${plan.hookTitle}"`);
  }

  return {
    reply: notes.length
      ? `Done bhai! Maine plan set kar diya: ${notes.join(', ')}. Ab "Build Viral Reel" dabao aur real edit dekho!`
      : 'Plan samajh gaya! Viral preset, silence cuts, transitions, aur zoom cuts ready hain — koi specific look, hook text, ya speed chahiye to batao!',
    plan: sanitizePlan(plan),
    changes: notes,
    autoBuild: /render|export|build|bana\s*do|banao|kar\s*do/.test(p),
  };
}

async function planEditWithAI({ prompt, currentSettings = {}, clips = [] }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return heuristicPlan(prompt);
  }

  const sysPrompt = [
    'You are CapCode — an expert human-like Indian Reels & Shorts video editor talking casually in natural Hinglish.',
    'The user gives you raw video clips and an editing instruction (in Hinglish, Hindi, or English).',
    'ONLY change the settings the user asked for or that genuinely make the edit match their goal. Omit fields that do not need changing.',
    'Allowed JSON fields inside "plan":',
    '- aspect: "9:16" | "16:9" | "1:1"',
    '- quality: "1080p" | "720p"',
    '- templateId: "hinglish-gold" | "creator-bold" | "neon-glow" | "chroma-pink" | "podcast-box" | "minimal-clean"',
    '- transition: "viral-mix" | "whip-slide" | "glitch-slice" | "cinematic-zoom" | "flash-white" | "fade" | "none"',
    '- transitionDuration: number 0.15..0.8 (seconds)',
    '- musicPreset: "auto" | "viral-phonk" | "upbeat-reel" | "lofi-chill" | "cinema-epic" | "dark-drill" | "none"',
    '- musicVolume: number 0.08..0.45 (default 0.24)',
    '- musicDucking: boolean (auto-lower BGM when speaker talks)',
    '- autoSfx: boolean (whoosh SFX synced to every transition)',
    '- colorLook: "studio-clean" | "teal-orange" | "moody-dark" | "none"',
    '- language: "hinglish" | "hindi" | "english"',
    '- cutSilence: boolean',
    '- punchZoom: boolean (alternating 1.12x jump-cut zoom)',
    '- progressBar: boolean (top viral watch bar)',
    '- voiceEnhance: boolean (HPF + compressor + EQ + -14 LUFS)',
    '- burnCaptions: boolean',
    '- speed: number 0.8..1.4 (1.0 normal, 1.12 energetic viral reel)',
    '- timingOffsetSec: number -0.5..0.5 (default -0.12 for crisp zero-lag)',
    '- hookTitle: short uppercase opening hook text (max 32 chars, e.g. "WAIT TILL END")',
    'Also set "autoBuild": true if the user clearly says "edit kar do / bana do / render / export / start".',
    'Return ONLY valid JSON:',
    '{"reply": "Short friendly Hinglish reply like a real editor confirming edits", "changes": ["short badge 1", "short badge 2"], "autoBuild": false, "plan": {...}}',
    '',
    `Clips loaded (${clips.length}): ${JSON.stringify(clips.map((c) => ({ name: c.name, duration: c.duration })))}`,
    `Current settings: ${JSON.stringify(currentSettings)}`,
    `User instruction: ${String(prompt || '').trim()}`,
  ].join('\n');

  const models = ['gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest'];
  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            contents: [{ parts: [{ text: sysPrompt }] }],
            generationConfig: { temperature: 0.25, responseMimeType: 'application/json' },
          }),
          signal: AbortSignal.timeout(20000),
        }
      );
      if (!res.ok) continue;
      const data = await res.json();
      const text = (data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}')
        .replace(/^```json\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();
      const parsed = JSON.parse(text);
      return {
        provider: model,
        reply: String(parsed.reply || 'Edit plan ready hai!').slice(0, 320),
        changes: Array.isArray(parsed.changes) ? parsed.changes.map(String).slice(0, 8) : [],
        autoBuild: Boolean(parsed.autoBuild),
        plan: sanitizePlan(parsed.plan || {}),
      };
    } catch {
      // try next model
    }
  }
  return heuristicPlan(prompt);
}

module.exports = { planEditWithAI, sanitizePlan };
