'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function extractAudioMp3(videoPath, outAudioPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', videoPath,
      '-vn',
      '-ac', '1',
      '-ar', '24000',
      '-b:a', '64k',
      outAudioPath,
    ]);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0 && fs.existsSync(outAudioPath)) resolve(outAudioPath);
      else reject(new Error(`Audio extraction failed: ${stderr.slice(0, 260)}`));
    });
  });
}

function groupWordsIntoClips(words, totalDuration = 0) {
  if (!Array.isArray(words) || !words.length) return [];

  const clips = [];
  let bucket = [];
  let segIdx = 1;

  const flushBucket = () => {
    if (!bucket.length) return;
    const start = Math.round(bucket[0].start * 100) / 100;
    const end = Math.round(bucket[bucket.length - 1].end * 100) / 100;
    const wordTexts = bucket.map((w) => w.text);
    const joined = wordTexts.join(' ');
    const isFiller = /^(um+|uh+|ah+|er+|hmm+)[.,!?]*$/i.test(joined.trim());
    clips.push({
      id: `stt_${segIdx++}`,
      start,
      end: Math.max(start + 0.25, end),
      text: joined,
      words: wordTexts,
      keep: true,
      silence: false,
      filler: isFiller,
      wordTimings: bucket.map((w) => ({ text: w.text, start: w.start, end: w.end })),
    });
    bucket = [];
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (bucket.length) {
      const prev = bucket[bucket.length - 1];
      const gap = w.start - prev.end;
      if (gap >= 0.55) {
        flushBucket();
        // Insert an explicit silence clip so Auto-Cut Silences works directly on it!
        clips.push({
          id: `sil_${segIdx++}`,
          start: Math.round(prev.end * 100) / 100,
          end: Math.round(w.start * 100) / 100,
          text: `[silence gap ${gap.toFixed(1)}s]`,
          words: ['[silence]'],
          keep: true,
          silence: true,
          filler: true,
        });
      } else if (bucket.length >= 9 || /[.?!]$/.test(prev.text)) {
        flushBucket();
      }
    }
    bucket.push(w);
  }
  flushBucket();

  if (totalDuration && clips.length && clips[clips.length - 1].end < totalDuration - 0.6) {
    const lastEnd = clips[clips.length - 1].end;
    clips.push({
      id: `sil_${segIdx++}`,
      start: lastEnd,
      end: Math.round(totalDuration * 100) / 100,
      text: `[silence tail ${(totalDuration - lastEnd).toFixed(1)}s]`,
      words: ['[silence]'],
      keep: true,
      silence: true,
      filler: true,
    });
  }

  return clips;
}

async function transcribeWithDeepgram(audioPath, apiKey, language = 'multi') {
  const audioBuf = fs.readFileSync(audioPath);
  const langParam = language === 'hindi' ? 'hi' : language === 'english' ? 'en' : 'multi';
  const url = `https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&punctuate=true&language=${encodeURIComponent(langParam)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Token ${apiKey}`,
      'Content-Type': 'audio/mpeg',
    },
    body: audioBuf,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Deepgram API error (${res.status}): ${errText.slice(0, 220)}`);
  }

  const data = await res.json();
  const alt = data?.results?.channels?.[0]?.alternatives?.[0] || {};
  const rawWords = Array.isArray(alt.words) ? alt.words : [];
  const words = rawWords.map((w) => ({
    text: w.punctuated_word || w.word || '',
    start: Number(w.start) || 0,
    end: Number(w.end) || 0,
  })).filter((w) => w.text);

  return {
    provider: 'deepgram-nova-3',
    language: langParam,
    transcript: alt.transcript || words.map((w) => w.text).join(' '),
    words,
  };
}

async function transcribeWithWhisper(audioPath, apiKey, language = 'hinglish', provider = 'openai') {
  const audioBuf = fs.readFileSync(audioPath);
  const isGroq = provider === 'groq';
  const url = isGroq
    ? 'https://api.groq.com/openai/v1/audio/transcriptions'
    : 'https://api.openai.com/v1/audio/transcriptions';
  const model = isGroq ? 'whisper-large-v3-turbo' : 'whisper-1';

  const form = new FormData();
  form.append('file', new Blob([audioBuf], { type: 'audio/mpeg' }), 'audio.mp3');
  form.append('model', model);
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  if (language === 'hindi') form.append('language', 'hi');
  else if (language === 'english') form.append('language', 'en');
  // For Hinglish leave language auto-detect and provide subtle prompt hint
  if (language === 'hinglish') {
    form.append('prompt', 'Transcribe Hinglish speech in Roman Hindi and English naturally.');
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`${isGroq ? 'Groq' : 'OpenAI'} Whisper error (${res.status}): ${errText.slice(0, 220)}`);
  }

  const data = await res.json();
  const rawWords = Array.isArray(data.words) ? data.words : [];
  const words = rawWords.map((w) => ({
    text: String(w.word || '').trim(),
    start: Number(w.start) || 0,
    end: Number(w.end) || 0,
  })).filter((w) => w.text);

  return {
    provider: isGroq ? 'groq-whisper-v3-turbo' : 'openai-whisper-1',
    language: data.language || language,
    transcript: data.text || words.map((w) => w.text).join(' '),
    words,
  };
}

async function transcribeWithGemini(audioPath, apiKey, language = 'hinglish', totalDuration = 0) {
  const audioB64 = fs.readFileSync(audioPath).toString('base64');
  const langInstruction =
    language === 'hindi'
      ? 'Transcribe spoken words in Hindi Devanagari script.'
      : language === 'english'
      ? 'Transcribe spoken words in clean English.'
      : 'Transcribe spoken words in Hinglish (mix of Roman Hindi + English naturally, like Indian Reels creators). Never translate meaning — keep exact spoken words in Roman script.';

  const prompt = [
    'You are an award-winning short-form Reels/Shorts caption editor & frame-accurate aligner specializing in Indian creators.',
    langInstruction,
    `The audio duration is approximately ${Number(totalDuration || 0).toFixed(2)} seconds.`,
    'ACCURACY & POLISH RULES:',
    '- Listen carefully to exact consonants, brand names, slang, and Hinglish code-switching. Do NOT guess unrelated words or hallucinate.',
    '- Proofread spelling, punctuation, and capitalization cleanly while staying 100% faithful to the spoken words.',
    '- Break speech into ultra-snappy, balanced 2 to 3 word Reel caption phrases.',
    '- Mark every "start" at the EXACT onset (to 2 decimal places in seconds) when the FIRST syllable begins — NEVER lagging behind the voice.',
    '- Do NOT include leading or trailing silence inside "start"/"end".',
    '- Include a "words" array with exact per-word onset/offset timestamps and "emphasis": true ONLY on 1 high-impact keyword per phrase (numbers, punchy verbs, hook words).',
    'If the audio contains NO intelligible human speech (only silence, beeps, tones, or instrumental music), return {"transcript": "", "segments": []}.',
    'Return ONLY valid JSON matching this exact shape:',
    '{"transcript": "full polished text", "segments": [{"start": 0.12, "end": 0.88, "text": "Bhai ek tap", "words": [{"word": "Bhai", "start": 0.12, "end": 0.34, "emphasis": false}, {"word": "ek", "start": 0.34, "end": 0.56, "emphasis": false}, {"word": "tap", "start": 0.56, "end": 0.88, "emphasis": true}]}]}',
  ].join('\n');

  const models = ['gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest'];
  let lastErr = null;
  const maxDur = Number(totalDuration) > 0 ? Number(totalDuration) : 0;
  const round2 = (n) => Math.round(n * 100) / 100;
  const clampDur = (n) => {
    const val = Math.max(0, Number(n) || 0);
    return maxDur > 0 ? Math.min(maxDur, val) : val;
  };

  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: 'audio/mp3',
                    data: audioB64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.05,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(45000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Gemini (${model}) error ${res.status}: ${errText.slice(0, 220)}`);
      }

      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
      const parsed = JSON.parse(cleaned);
      const rawSegs = Array.isArray(parsed.segments) ? parsed.segments : [];
      const segments = rawSegs
        .map((s, idx) => {
          const text = String(s.text || '').trim();
          const rawWordList = Array.isArray(s.words)
            ? s.words
            : Array.isArray(s.wordTimings)
              ? s.wordTimings
              : [];

          let wordTimings = rawWordList
            .map((w) => {
              const wt = String(w?.word ?? w?.text ?? '').trim();
              if (!wt) return null;
              const ws = clampDur(w?.start);
              const weRaw = Number.isFinite(Number(w?.end)) ? Number(w.end) : ws + 0.16;
              const we = clampDur(Math.max(ws + 0.04, weRaw));
              if (we <= ws) return null;
              return {
                text: wt,
                start: round2(ws),
                end: round2(we),
                ...(w?.emphasis ? { emphasis: true } : {}),
              };
            })
            .filter(Boolean);

          // Ensure monotonic non-overlapping wordTimings clamped to [0, totalDuration]
          for (let i = 1; i < wordTimings.length; i++) {
            if (wordTimings[i].start < wordTimings[i - 1].start) {
              wordTimings[i].start = wordTimings[i - 1].start;
            }
            if (wordTimings[i - 1].end > wordTimings[i].start) {
              wordTimings[i - 1].end = round2(Math.max(wordTimings[i - 1].start, wordTimings[i].start));
            }
            if (wordTimings[i].end < wordTimings[i].start + 0.04) {
              wordTimings[i].end = round2(clampDur(wordTimings[i].start + 0.04));
            }
          }
          wordTimings = wordTimings.filter((w) => w.end > w.start);

          let start = clampDur(s.start);
          let end = clampDur(Number.isFinite(Number(s.end)) ? Number(s.end) : start + 0.8);
          if (wordTimings.length > 0) {
            start = clampDur(wordTimings[0].start);
            end = clampDur(wordTimings[wordTimings.length - 1].end);
          }
          if (end <= start) {
            end = clampDur(start + 0.25);
          }
          if (maxDur > 0 && start >= maxDur) return null;

          const resolvedText = text || wordTimings.map((w) => w.text).join(' ');
          if (!resolvedText || end <= start) return null;

          const seg = {
            id: `gem_${idx + 1}`,
            start: round2(start),
            end: round2(end),
            text: resolvedText,
            words: wordTimings.length > 0 ? wordTimings.map((w) => w.text) : resolvedText.split(/\s+/).filter(Boolean),
            keep: true,
            silence: false,
            filler: false,
          };
          if (wordTimings.length > 0) {
            seg.wordTimings = wordTimings;
          }
          return seg;
        })
        .filter(Boolean);

      return {
        provider: model,
        language,
        transcript: String(parsed.transcript || segments.map((s) => s.text).join(' ')).trim(),
        clips: segments,
        wordCount: segments.reduce((n, s) => n + s.words.length, 0),
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Gemini transcription failed.');
}

async function transcribeMediaFile({ videoPath, tempDir, provider, apiKey, language, duration }) {
  const defaultProv = process.env.GEMINI_API_KEY ? 'gemini' : 'deepgram';
  const effectiveProvider = ['gemini', 'deepgram', 'openai', 'groq'].includes(provider) ? provider : defaultProv;
  const envKey =
    effectiveProvider === 'gemini'
      ? process.env.GEMINI_API_KEY
      : effectiveProvider === 'deepgram'
      ? process.env.DEEPGRAM_API_KEY
      : effectiveProvider === 'groq'
      ? process.env.GROQ_API_KEY
      : process.env.OPENAI_API_KEY;
  const key = String(apiKey || envKey || '').trim();

  if (!key) {
    const err = new Error(
      `No API key provided for ${effectiveProvider.toUpperCase()}. Add your key in the Transcript / AI Settings panel or set ${
        effectiveProvider === 'gemini'
          ? 'GEMINI_API_KEY'
          : effectiveProvider === 'deepgram'
          ? 'DEEPGRAM_API_KEY'
          : effectiveProvider === 'groq'
          ? 'GROQ_API_KEY'
          : 'OPENAI_API_KEY'
      } on the server.`
    );
    err.status = 400;
    throw err;
  }

  const tempAudio = path.join(tempDir, `stt_${Date.now()}.mp3`);
  try {
    await extractAudioMp3(videoPath, tempAudio);
    if (effectiveProvider === 'gemini') {
      return await transcribeWithGemini(tempAudio, key, language, duration);
    }
    let result;
    if (effectiveProvider === 'deepgram') {
      result = await transcribeWithDeepgram(tempAudio, key, language);
    } else {
      result = await transcribeWithWhisper(tempAudio, key, language, effectiveProvider);
    }
    const clips = groupWordsIntoClips(result.words, duration);
    return {
      provider: result.provider,
      language: result.language,
      transcript: result.transcript,
      wordCount: result.words.length,
      clips,
    };
  } finally {
    if (fs.existsSync(tempAudio)) fs.unlink(tempAudio, () => {});
  }
}

function snapClipsToOnsets(clips, silences) {
  if (!Array.isArray(clips) || !clips.length || !Array.isArray(silences) || !silences.length) {
    return clips;
  }
  return clips.map((c) => {
    let shift = 0;
    for (const s of silences) {
      if (c.start >= s.start - 0.1 && c.start <= s.end + 0.25 && s.end - c.start > -0.22 && s.end - c.start < 0.32) {
        shift = s.end - c.start;
        break;
      }
    }
    if (Math.abs(shift) < 0.03) return c;
    const newStart = Math.max(0, Math.round((c.start + shift) * 100) / 100);
    const newEnd = Math.max(newStart + 0.2, Math.round((c.end + shift) * 100) / 100);
    const wordTimings = Array.isArray(c.wordTimings)
      ? c.wordTimings.map((w) => ({
          ...w,
          start: Math.max(0, Math.round((w.start + shift) * 100) / 100),
          end: Math.max(0.05, Math.round((w.end + shift) * 100) / 100),
        }))
      : undefined;
    return { ...c, start: newStart, end: newEnd, ...(wordTimings ? { wordTimings } : {}) };
  });
}

module.exports = { transcribeMediaFile, groupWordsIntoClips, snapClipsToOnsets };
