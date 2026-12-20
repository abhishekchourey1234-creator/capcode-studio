'use strict';

/**
 * CapCode Studio — Capish-grade kinetic ASS (v4+) caption engine.
 * Generates word-by-word animated subtitles with lead-time compensation,
 * balanced 2–4 word phrase chunking, aspect-ratio safe zones, and 6 viral presets.
 */

const DEFAULT_TIMING_OFFSET_SEC = -0.12;
const MIN_FRAME_SEC = 0.04;
const MICRO_GAP_BRIDGE_SEC = 0.18;

const TEMPLATES = {
  'creator-bold': {
    id: 'creator-bold',
    name: 'Creator Bold Pop',
    tagline: 'Ultra-thick white uppercase with electric violet active-word bounce.',
    fontName: 'Montserrat ExtraBold',
    fontScale: 1.0,
    baseFontSize: 66,
    bold: -1,
    italic: 0,
    uppercase: true,
    maxWordsPerChunk: 3,
    textColor: '#FFFFFF',
    spokenColor: '#E5E7EB',
    accentColor: '#9C62FA',
    secondaryColor: '#C4B5FD',
    outlineColor: '#0A0610',
    outlineAlpha: 0,
    shadowColor: '#000000',
    shadowAlpha: 96,
    borderStyle: 1,
    outlineRatio: 0.11,
    minOutline: 4,
    shadowRatio: 0.065,
    minShadow: 3,
    spacing: 1,
    bounce: 'punch',
    dualLayer: null,
    fadeChunk: false,
  },
  'hinglish-gold': {
    id: 'hinglish-gold',
    name: 'Hinglish Gold Box',
    tagline: 'Capish-signature gold pop word over a crisp dark pill backing.',
    fontName: 'Poppins ExtraBold',
    fontScale: 0.96,
    baseFontSize: 64,
    bold: -1,
    italic: 0,
    uppercase: true,
    maxWordsPerChunk: 3,
    textColor: '#FFFBEB',
    spokenColor: '#FEF3C7',
    accentColor: '#FBBF24',
    secondaryColor: '#F59E0B',
    outlineColor: '#0D0A14',
    outlineAlpha: 0,
    shadowColor: '#000000',
    shadowAlpha: 80,
    boxColor: '#0D0A14',
    boxAlpha: 88, // ~65% opaque dark frosted pill backing
    borderStyle: 1,
    outlineRatio: 0.1,
    minOutline: 4,
    shadowRatio: 0.055,
    minShadow: 3,
    spacing: 1,
    bounce: 'gold-up',
    dualLayer: 'box',
    fadeChunk: false,
  },
  'neon-glow': {
    id: 'neon-glow',
    name: 'Neon Mint Glow',
    tagline: 'Dual-layer blurred mint/cyan outer halo with razor-sharp white text.',
    fontName: 'Montserrat ExtraBold',
    fontScale: 0.96,
    baseFontSize: 64,
    bold: -1,
    italic: 0,
    uppercase: true,
    maxWordsPerChunk: 3,
    textColor: '#FFFFFF',
    spokenColor: '#ECFDF5',
    accentColor: '#34D399',
    secondaryColor: '#22D3EE',
    outlineColor: '#06201A',
    outlineAlpha: 20,
    shadowColor: '#04120E',
    shadowAlpha: 140,
    borderStyle: 1,
    outlineRatio: 0.065,
    minOutline: 3,
    shadowRatio: 0.04,
    minShadow: 2,
    spacing: 1.5,
    bounce: 'mint',
    dualLayer: 'glow',
    glowColor: '#34D399',
    glowSecondaryColor: '#22D3EE',
    glowBlur: 8,
    glowBorder: 10,
    fadeChunk: false,
  },
  'chroma-pink': {
    id: 'chroma-pink',
    name: 'Viral Cyber Rose',
    tagline: 'Alternating hot pink & electric cyan italic punch with dramatic pop.',
    fontName: 'Anton',
    fontScale: 1.02,
    baseFontSize: 68,
    bold: -1,
    italic: -1,
    uppercase: true,
    maxWordsPerChunk: 3,
    textColor: '#FFFFFF',
    spokenColor: '#F1F5F9',
    accentColor: '#F43F5E',
    secondaryColor: '#22D3EE',
    outlineColor: '#09040F',
    outlineAlpha: 0,
    shadowColor: '#09040F',
    shadowAlpha: 72,
    borderStyle: 1,
    outlineRatio: 0.105,
    minOutline: 4,
    shadowRatio: 0.075,
    minShadow: 3,
    spacing: 1,
    bounce: 'chroma',
    dualLayer: null,
    fadeChunk: false,
    alternateAccent: true,
  },
  'podcast-box': {
    id: 'podcast-box',
    name: 'Podcast Highlight',
    tagline: 'Frosted dark opaque box with crisp white text and violet/cyan highlight.',
    fontName: 'Poppins ExtraBold',
    fontScale: 0.84,
    baseFontSize: 54,
    bold: -1,
    italic: 0,
    uppercase: false,
    maxWordsPerChunk: 4,
    textColor: '#FFFFFF',
    spokenColor: '#E2E8F0',
    accentColor: '#A78BFA',
    secondaryColor: '#22D3EE',
    outlineColor: '#0B0B12',
    outlineAlpha: 82, // Semi-transparent black frosted box (~68% opaque)
    shadowColor: '#0B0B12',
    shadowAlpha: 82,
    borderStyle: 3,
    outlineRatio: 0.24,
    minOutline: 10,
    shadowRatio: 0,
    minShadow: 0,
    spacing: 0.5,
    bounce: 'soft',
    dualLayer: null,
    fadeChunk: false,
  },
  'minimal-clean': {
    id: 'minimal-clean',
    name: 'Clean Editorial',
    tagline: 'Sleek editorial white subtitle with subtle fade and warm gold focus.',
    fontName: 'Sans',
    fontScale: 0.78,
    baseFontSize: 50,
    bold: -1,
    italic: 0,
    uppercase: false,
    maxWordsPerChunk: 4,
    textColor: '#FFFFFF',
    spokenColor: '#F3F4F6',
    accentColor: '#FDE68A',
    secondaryColor: '#FBBF24',
    outlineColor: '#000000',
    outlineAlpha: 130,
    shadowColor: '#000000',
    shadowAlpha: 120,
    borderStyle: 1,
    outlineRatio: 0.045,
    minOutline: 2,
    shadowRatio: 0.055,
    minShadow: 2,
    spacing: 0.4,
    bounce: 'editorial',
    dualLayer: null,
    fadeChunk: true,
    softBlur: 0.8,
  },
};

function clamp(num, min, max) {
  return Math.max(min, Math.min(max, num));
}

function toHex2(n) {
  return clamp(Math.round(Number(n) || 0), 0, 255).toString(16).toUpperCase().padStart(2, '0');
}

function parseHexRgb(hex, fallback = '#FFFFFF') {
  const raw = String(hex || fallback).trim().replace(/^#/, '');
  const clean = /^[0-9a-fA-F]{3}$/.test(raw)
    ? raw.split('').map((c) => c + c).join('')
    : /^[0-9a-fA-F]{6}$/.test(raw)
      ? raw
      : String(fallback).replace(/^#/, '').padEnd(6, 'F').slice(0, 6);
  return {
    r: clean.slice(0, 2).toUpperCase(),
    g: clean.slice(2, 4).toUpperCase(),
    b: clean.slice(4, 6).toUpperCase(),
  };
}

/**
 * Convert #RRGGBB to ASS Style color format: &HAABBGGRR
 * (alpha: 0 = fully opaque, 255 = fully transparent)
 */
function hexToAssColor(hex, alpha = 0) {
  const { r, g, b } = parseHexRgb(hex);
  return `&H${toHex2(alpha)}${b}${g}${r}`;
}

/**
 * Convert #RRGGBB to ASS inline override color format: &HBBGGRR&
 */
function hexToAssInlineColor(hex) {
  const { r, g, b } = parseHexRgb(hex);
  return `&H${b}${g}${r}&`;
}

function alphaToAssInline(alpha) {
  return `&H${toHex2(alpha)}&`;
}

function formatAssTime(sec) {
  const safe = Math.max(0, Number(sec) || 0);
  const totalCs = Math.round(safe * 100);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssText(text, preserveNewlines = false) {
  const cleaned = String(text ?? '')
    .replace(/\\/g, '')
    .replace(/[{}]/g, '');
  if (preserveNewlines) {
    return cleaned.replace(/\r?\n/g, '\\N').trim();
  }
  return cleaned.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function sanitizeFontName(fontName, fallback = 'Montserrat ExtraBold') {
  const cleaned = String(fontName || '')
    .replace(/[,\r\n{}\\]/g, '')
    .trim();
  return cleaned || fallback;
}

function resolveTemplate(styleOpts = {}) {
  const rawId = String(styleOpts.template || styleOpts.templateId || styleOpts.preset || 'creator-bold')
    .trim()
    .toLowerCase();
  if (TEMPLATES[rawId]) return TEMPLATES[rawId];
  return TEMPLATES['creator-bold'];
}

function computeSafeLayout(width, height, styleOpts = {}) {
  const w = Math.max(240, Math.round(Number(width) || 1080));
  const h = Math.max(240, Math.round(Number(height) || 1920));
  const ratio = w / h;
  const position = String(styleOpts.position || 'bottom').toLowerCase();

  let marginV;
  let alignment = 2; // bottom-center

  if (position === 'center' || position === 'middle') {
    alignment = 5;
    marginV = 0;
  } else if (position === 'top') {
    alignment = 8;
    marginV = ratio < 0.8 ? Math.round(h * 0.14) : Math.round(h * 0.1);
  } else {
    alignment = 2;
    if (ratio < 0.8) {
      // 9:16 vertical Reels / Shorts: sit cleanly at ~24% from bottom above UI chrome
      marginV = Math.round(h * 0.24);
    } else if (ratio <= 1.25) {
      // 1:1 square
      marginV = Math.round(h * 0.14);
    } else {
      // 16:9 landscape
      marginV = Math.round(h * 0.11);
    }
  }

  const marginH = Math.round(w * (ratio < 0.8 ? 0.08 : 0.07));
  return { width: w, height: h, ratio, alignment, marginV, marginH };
}

function computeFontSize(width, height, tpl, styleOpts = {}) {
  const minDim = Math.min(width, height);
  const ratio = width / height;
  // Base scale calibrated so 1080x1920 feels bold & viral like Capish, while 1920x1080 stays balanced
  const normBase = ratio < 0.8
    ? (height / 1280) * (tpl.baseFontSize || 62) * 1.24
    : ratio <= 1.25
      ? (minDim / 1080) * (tpl.baseFontSize || 62) * 1.15
      : (height / 1080) * (tpl.baseFontSize || 62) * 1.20;

  const explicitSize = Number(styleOpts.fontSize);
  let size;
  if (Number.isFinite(explicitSize) && explicitSize > 0) {
    // Allow explicit override scaled proportionally against 1280 reference height
    const refHeight = ratio < 0.8 ? 1280 : 1080;
    size = (height / refHeight) * explicitSize * (tpl.fontScale || 1);
  } else {
    size = normBase;
  }

  const minPx = Math.round(minDim * 0.032);
  const maxPx = Math.round(minDim * 0.115);
  return Math.round(clamp(size, Math.max(24, minPx), Math.max(48, maxPx)));
}

/**
 * Split a word array into balanced 2–4 word phrase chunks (no lonely 1-word orphan tails).
 */
function splitIntoChunks(words, maxWordsPerChunk = 3) {
  if (!Array.isArray(words) || !words.length) return [];
  const maxW = clamp(Math.round(Number(maxWordsPerChunk) || 3), 2, 5);
  if (words.length <= maxW) return [words];

  const chunkCount = Math.ceil(words.length / maxW);
  const base = Math.floor(words.length / chunkCount);
  const rem = words.length % chunkCount;

  const chunks = [];
  let cursor = 0;
  for (let i = 0; i < chunkCount; i++) {
    const size = base + (i < rem ? 1 : 0);
    chunks.push(words.slice(cursor, cursor + size));
    cursor += size;
  }
  return chunks;
}

/**
 * Pronounceable weight heuristic so short words ("is", "to", "ab") snap faster
 * than longer content words ("architecture", "incredible!").
 */
function wordWeight(rawText) {
  const txt = String(rawText || '').trim();
  const core = txt.replace(/[^a-zA-Z0-9\u0900-\u097F]/g, '');
  const len = Math.max(1, core.length);
  let w = Math.max(1.2, Math.pow(len, 0.78));
  if (/[.?!]$/.test(txt)) w += 0.9;
  else if (/[,;:—–-]$/.test(txt)) w += 0.45;
  return w;
}

/**
 * Build timed word objects from a cue using cue.wordTimings when valid,
 * or character-weighted distribution across cue.start..cue.end otherwise.
 */
function buildCueWordTimings(cue, timingOffsetSec = DEFAULT_TIMING_OFFSET_SEC) {
  const cueStart = Number(cue.start);
  const cueEnd = Number(cue.end);
  if (!Number.isFinite(cueStart) || !Number.isFinite(cueEnd) || cueEnd <= cueStart) {
    return [];
  }

  let rawWords = [];

  if (Array.isArray(cue.wordTimings) && cue.wordTimings.length > 0) {
    const valid = cue.wordTimings
      .map((wt) => {
        const text = escapeAssText(wt?.text ?? wt?.word ?? '');
        const s = Number(wt?.start);
        const e = Number(wt?.end);
        if (!text || !Number.isFinite(s)) return null;
        const safeStart = Math.max(0, s);
        const safeEnd = Number.isFinite(e) && e > safeStart ? e : safeStart + 0.14;
        return { text, start: safeStart, end: safeEnd, ...(wt?.emphasis ? { emphasis: true } : {}) };
      })
      .filter(Boolean);

    if (valid.length > 0) {
      rawWords = valid;
    }
  }

  if (!rawWords.length) {
    const cleanText = escapeAssText(cue.text || '');
    const tokens = cleanText.split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];

    const totalDur = cueEnd - cueStart;
    const weights = tokens.map(wordWeight);
    const totalWeight = weights.reduce((a, b) => a + b, 0) || tokens.length;

    let cursor = cueStart;
    rawWords = tokens.map((text, idx) => {
      const dur = idx === tokens.length - 1
        ? cueEnd - cursor
        : (weights[idx] / totalWeight) * totalDur;
      const start = cursor;
      const end = idx === tokens.length - 1 ? cueEnd : cursor + Math.max(MIN_FRAME_SEC, dur);
      cursor = end;
      return { text, start, end };
    });
  }

  // Apply lead compensation offset and clamp cleanly to >= 0
  const offset = Number.isFinite(timingOffsetSec) ? timingOffsetSec : DEFAULT_TIMING_OFFSET_SEC;
  const shifted = [];
  for (const w of rawWords) {
    const s = Math.max(0, w.start + offset);
    const e = Math.max(0, w.end + offset);
    if (e <= 0.01) continue;
    const safeEnd = Math.max(s + MIN_FRAME_SEC, e);
    shifted.push({ text: w.text, start: s, end: safeEnd });
  }

  // Enforce monotonic ordering so frames never overlap backwards
  for (let i = 1; i < shifted.length; i++) {
    if (shifted[i].start < shifted[i - 1].start + MIN_FRAME_SEC) {
      shifted[i].start = shifted[i - 1].start + MIN_FRAME_SEC;
    }
    if (shifted[i - 1].end > shifted[i].start) {
      shifted[i - 1].end = shifted[i].start;
    }
    if (shifted[i].end < shifted[i].start + MIN_FRAME_SEC) {
      shifted[i].end = shifted[i].start + MIN_FRAME_SEC;
    }
  }

  return shifted;
}

function getActiveTransformTags(tpl, activeIdx, globalIdx, colors, fontSize) {
  const accentInline = hexToAssInlineColor(colors.accent);
  const secondaryInline = hexToAssInlineColor(colors.secondary);
  const pickedAccent = tpl.alternateAccent
    ? (globalIdx % 2 === 0 ? accentInline : secondaryInline)
    : accentInline;

  switch (tpl.bounce) {
    case 'punch':
      // Creator Bold Pop: punchy snap-in bounce + electric violet flash
      return `{\\1c${pickedAccent}\\fscx85\\fscy85\\t(0,70,\\fscx114\\fscy114)\\t(70,150,\\fscx100\\fscy100)}`;

    case 'gold-up': {
      // Hinglish Gold Box: high-energy gold + bold dark outline/pill + upward pop
      const xBord = Math.max(6, Math.round(fontSize * 0.14));
      const yBord = Math.max(5, Math.round(fontSize * 0.1));
      const darkOutline = hexToAssInlineColor(tpl.outlineColor || '#0D0A14');
      return `{\\1c${pickedAccent}\\3c${darkOutline}\\xbord${xBord}\\ybord${yBord}\\fscx88\\fscy88\\t(0,65,\\fscx117\\fscy117)\\t(65,145,\\fscx105\\fscy105)}`;
    }

    case 'mint':
      // Neon Mint Glow foreground: razor-sharp mint flash + punchy scale
      return `{\\1c${pickedAccent}\\fscx88\\fscy88\\t(0,70,\\fscx113\\fscy113)\\t(70,150,\\fscx100\\fscy100)}`;

    case 'chroma': {
      // Viral Cyber Rose: hot pink / cyan alternating italic punch with alternating micro-tilt
      const tilt = globalIdx % 2 === 0 ? -3 : 3;
      return `{\\1c${pickedAccent}\\fscx78\\fscy78\\frz${tilt}\\t(0,65,\\fscx118\\fscy118\\frz0)\\t(65,145,\\fscx103\\fscy103)}`;
    }

    case 'soft':
      // Podcast Highlight: clean crisp highlight with subtle confident pop
      return `{\\1c${pickedAccent}\\fscx95\\fscy95\\t(0,70,\\fscx107\\fscy107)\\t(70,140,\\fscx100\\fscy100)}`;

    case 'editorial':
    default:
      // Clean Editorial: warm gold focus with subtle scale breath
      return `{\\1c${pickedAccent}\\fscx98\\fscy98\\t(0,85,\\fscx104\\fscy104)\\t(85,170,\\fscx100\\fscy100)}`;
  }
}

function getInactiveTags(tpl, wordIdx, activeIdx, colors) {
  const isSpoken = wordIdx < activeIdx;
  const colorHex = isSpoken ? colors.spoken : colors.text;
  const inlineColor = hexToAssInlineColor(colorHex);
  const baseScale = '\\fscx100\\fscy100\\frz0';
  if (tpl.bounce === 'gold-up') {
    const darkOutline = hexToAssInlineColor(tpl.outlineColor || '#0D0A14');
    return `{\\1c${inlineColor}\\3c${darkOutline}${baseScale}}`;
  }
  return `{\\1c${inlineColor}${baseScale}}`;
}

function renderChunkForeground(chunk, activeIdx, globalOffset, tpl, colors, fontSize, isFirst, isLast) {
  const parts = [];

  if (tpl.fadeChunk) {
    if (isFirst && isLast) parts.push('{\\fad(60,40)}');
    else if (isFirst) parts.push('{\\fad(60,0)}');
    else if (isLast) parts.push('{\\fad(0,40)}');
  }
  if (tpl.softBlur) {
    parts.push(`{\\blur${tpl.softBlur}}`);
  }

  for (let i = 0; i < chunk.length; i++) {
    const raw = chunk[i].text;
    const display = colors.uppercase ? raw.toUpperCase() : raw;
    const globalIdx = globalOffset + i;

    if (i === activeIdx) {
      const activeTags = getActiveTransformTags(tpl, i, globalIdx, colors, fontSize);
      const empBoost = chunk[i].emphasis ? '{\\fscx114\\fscy114}' : '';
      parts.push(`${activeTags}${empBoost}${display}{\\rDefault}`);
    } else {
      const inactiveTags = getInactiveTags(tpl, i, activeIdx, colors);
      parts.push(`${inactiveTags}${display}`);
    }

    if (i < chunk.length - 1) parts.push(' ');
  }

  return parts.join('');
}

function renderChunkGlowLayer(chunk, activeIdx, globalOffset, tpl, colors, fontSize) {
  const glowPrimary = hexToAssInlineColor(tpl.glowColor || colors.accent);
  const glowSecondary = hexToAssInlineColor(tpl.glowSecondaryColor || colors.secondary);
  const scaleFactor = clamp(fontSize / 64, 0.72, 1.5);
  const activeBlur = Math.max(6, Math.round((tpl.glowBlur || 8) * scaleFactor));
  const activeBord = Math.max(8, Math.round((tpl.glowBorder || 10) * scaleFactor));
  const inactiveBlur = Math.max(4, Math.round(activeBlur * 0.68));
  const inactiveBord = Math.max(5, Math.round(activeBord * 0.62));

  const parts = [];
  for (let i = 0; i < chunk.length; i++) {
    const display = colors.uppercase ? chunk[i].text.toUpperCase() : chunk[i].text;
    if (i === activeIdx) {
      // Intense blurred neon halo pulsing right behind the active word
      parts.push(
        `{\\1a&HFF&\\3c${glowPrimary}\\3a&H28&\\blur${activeBlur}\\bord${activeBord}\\fscx88\\fscy88\\t(0,70,\\fscx113\\fscy113)\\t(70,150,\\fscx100\\fscy100)}${display}{\\rGlow}`
      );
    } else {
      // Subtle cyan ambient glow behind supporting words
      parts.push(
        `{\\1a&HFF&\\3c${glowSecondary}\\3a&H8A&\\blur${inactiveBlur}\\bord${inactiveBord}\\fscx100\\fscy100}${display}`
      );
    }
    if (i < chunk.length - 1) parts.push(' ');
  }
  return parts.join('');
}

function renderChunkBoxLayer(chunk, colors) {
  // Static-scale phrase with invisible glyph fill so the dark BorderStyle=3 pill stays rock-solid
  const text = chunk
    .map((w) => (colors.uppercase ? w.text.toUpperCase() : w.text))
    .join(' ');
  return `{\\1a&HFF&\\fscx100\\fscy100}${text}`;
}

function buildStylesSection(tpl, colors, fontName, fontSize, layout) {
  const outline = Math.max(tpl.minOutline || 0, Math.round(fontSize * (tpl.outlineRatio || 0.08)));
  const shadow = tpl.shadowRatio > 0
    ? Math.max(tpl.minShadow || 0, Math.round(fontSize * tpl.shadowRatio))
    : 0;

  const primary = hexToAssColor(colors.text, 0);
  const secondary = hexToAssColor(colors.accent, 0);
  const outlineCol = hexToAssColor(tpl.outlineColor || '#000000', tpl.outlineAlpha ?? 0);
  const backCol = hexToAssColor(tpl.shadowColor || '#000000', tpl.shadowAlpha ?? 100);

  const lines = [
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${fontName},${fontSize},${primary},${secondary},${outlineCol},${backCol},${tpl.bold},${tpl.italic},0,0,100,100,${tpl.spacing || 0},0,${tpl.borderStyle},${outline},${shadow},${layout.alignment},${layout.marginH},${layout.marginH},${layout.marginV},1`,
  ];

  if (tpl.dualLayer === 'glow') {
    const glowPrimary = hexToAssColor(tpl.glowColor || colors.accent, 255);
    const glowOutline = hexToAssColor(tpl.glowColor || colors.accent, 55);
    const glowBack = hexToAssColor(tpl.glowColor || colors.accent, 255);
    const scaleFactor = clamp(fontSize / 64, 0.72, 1.5);
    const glowBord = Math.max(8, Math.round((tpl.glowBorder || 10) * scaleFactor));
    lines.push(
      `Style: Glow,${fontName},${fontSize},${glowPrimary},${glowPrimary},${glowOutline},${glowBack},${tpl.bold},${tpl.italic},0,0,100,100,${tpl.spacing || 0},0,1,${glowBord},0,${layout.alignment},${layout.marginH},${layout.marginH},${layout.marginV},1`
    );
  } else if (tpl.dualLayer === 'box') {
    const boxPrimary = hexToAssColor(tpl.boxColor || '#0D0A14', 255);
    const boxOutline = hexToAssColor(tpl.boxColor || '#0D0A14', tpl.boxAlpha ?? 88);
    const boxPad = Math.max(10, Math.round(fontSize * 0.22));
    lines.push(
      `Style: Box,${fontName},${fontSize},${boxPrimary},${boxPrimary},${boxOutline},${boxOutline},${tpl.bold},${tpl.italic},0,0,100,100,${tpl.spacing || 0},0,3,${boxPad},0,${layout.alignment},${layout.marginH},${layout.marginH},${layout.marginV},1`
    );
  }

  return lines;
}

/**
 * Build a complete, valid ASS (v4+) subtitle script with word-by-word kinetic animation.
 *
 * @param {Array<{start:number,end:number,text:string,wordTimings?:Array}>} captions
 * @param {number} width
 * @param {number} height
 * @param {object} [styleOpts]
 * @returns {string}
 */
function buildKineticAss(captions, width = 1080, height = 1920, styleOpts = {}) {
  const tpl = resolveTemplate(styleOpts);
  const layout = computeSafeLayout(width, height, styleOpts);
  const fontSize = computeFontSize(layout.width, layout.height, tpl, styleOpts);
  const fontName = sanitizeFontName(styleOpts.fontName, tpl.fontName);

  const timingOffsetSec = Number.isFinite(Number(styleOpts.timingOffsetSec))
    ? Number(styleOpts.timingOffsetSec)
    : DEFAULT_TIMING_OFFSET_SEC;

  const maxWordsPerChunk = clamp(
    Math.round(Number(styleOpts.maxWordsPerChunk) || tpl.maxWordsPerChunk || 3),
    2,
    4
  );

  const uppercase = typeof styleOpts.uppercase === 'boolean' ? styleOpts.uppercase : tpl.uppercase;
  const colors = {
    text: styleOpts.textColor || tpl.textColor,
    spoken: styleOpts.spokenColor || tpl.spokenColor || styleOpts.textColor || tpl.textColor,
    accent: styleOpts.accentColor || tpl.accentColor,
    secondary: styleOpts.secondaryColor || tpl.secondaryColor || tpl.accentColor,
    uppercase,
  };

  const lines = [
    '[Script Info]',
    'Title: CapCode Kinetic Captions',
    'ScriptType: v4.00+',
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    `PlayResX: ${layout.width}`,
    `PlayResY: ${layout.height}`,
    '',
    ...buildStylesSection(tpl, colors, fontName, fontSize, layout),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const validCues = (Array.isArray(captions) ? captions : [])
    .filter((c) => c && Number.isFinite(Number(c.start)) && Number.isFinite(Number(c.end)) && Number(c.end) > Number(c.start) && String(c.text || '').trim())
    .sort((a, b) => Number(a.start) - Number(b.start));

  let globalWordCounter = 0;

  for (let cIdx = 0; cIdx < validCues.length; cIdx++) {
    const cue = validCues[cIdx];
    const timedWords = buildCueWordTimings(cue, timingOffsetSec);
    if (!timedWords.length) continue;

    // Prevent overlap with the next cue's lead-shifted start time
    const nextCue = validCues[cIdx + 1];
    if (nextCue) {
      const nextCueStart = Math.max(0, Number(nextCue.start) + timingOffsetSec);
      const lastW = timedWords[timedWords.length - 1];
      if (nextCueStart > timedWords[0].start + MIN_FRAME_SEC && lastW.end > nextCueStart) {
        lastW.end = nextCueStart;
      }
    }

    const chunks = splitIntoChunks(timedWords, maxWordsPerChunk);

    for (const chunk of chunks) {
      if (!chunk.length) continue;
      const chunkOffset = globalWordCounter;

      for (let wIdx = 0; wIdx < chunk.length; wIdx++) {
        const w = chunk[wIdx];
        const nextW = chunk[wIdx + 1];

        let evStart = Math.max(0, w.start);
        let evEnd = Math.max(evStart + MIN_FRAME_SEC, w.end);

        // Close tiny micro-gaps inside the same phrase chunk so captions stay rock-steady
        if (nextW) {
          const gap = nextW.start - evEnd;
          if (gap > 0 && gap <= MICRO_GAP_BRIDGE_SEC) {
            evEnd = nextW.start;
          } else if (evEnd > nextW.start) {
            evEnd = Math.max(evStart + MIN_FRAME_SEC, nextW.start);
          }
        }

        const startStr = formatAssTime(evStart);
        const endStr = formatAssTime(evEnd);
        if (startStr === endStr) continue;

        const isFirst = wIdx === 0;
        const isLast = wIdx === chunk.length - 1;

        // Dual-layer backgrounds on Layer 0
        if (tpl.dualLayer === 'glow') {
          const glowText = renderChunkGlowLayer(chunk, wIdx, chunkOffset, tpl, colors, fontSize);
          lines.push(`Dialogue: 0,${startStr},${endStr},Glow,,0,0,0,,${glowText}`);
        } else if (tpl.dualLayer === 'box') {
          const boxText = renderChunkBoxLayer(chunk, colors);
          lines.push(`Dialogue: 0,${startStr},${endStr},Box,,0,0,0,,${boxText}`);
        }

        // Crisp kinetic foreground on Layer 1 (or Layer 0 for single-layer templates)
        const fgLayer = tpl.dualLayer ? 1 : 0;
        const fgText = renderChunkForeground(chunk, wIdx, chunkOffset, tpl, colors, fontSize, isFirst, isLast);
        lines.push(`Dialogue: ${fgLayer},${startStr},${endStr},Default,,0,0,0,,${fgText}`);
      }

      globalWordCounter += chunk.length;
    }
  }

  return lines.join('\n') + '\n';
}

module.exports = {
  TEMPLATES,
  buildKineticAss,
};
