'use strict';

window.CAPCODE_DATA = {
  templates: [
    {
      id: 'creator-bold',
      name: 'Creator Bold',
      tag: 'Viral',
      desc: 'Punchy karaoke pop with violet active word highlight',
      fontFamily: "'Space Grotesk', sans-serif",
      textColor: '#ffffff',
      accentColor: '#9c62fa',
      secondaryColor: '#c4b5fd',
      highlightMode: 'box',
      uppercase: true,
      fontSize: 56,
      depthDefault: false,
      shadow: '0 6px 24px rgba(0,0,0,0.85)',
      sample: ['STOP', 'EDITING', 'MANUALLY'],
    },
    {
      id: 'chroma-3d',
      name: 'Chroma 3D Depth',
      tag: '3D Mask',
      desc: 'Oversized hook typography tucked behind the speaker',
      fontFamily: "'Syne', sans-serif",
      textColor: '#f8fafc',
      accentColor: '#22d3ee',
      secondaryColor: '#9c62fa',
      highlightMode: 'glow',
      uppercase: true,
      fontSize: 72,
      depthDefault: true,
      shadow: '0 10px 34px rgba(34,211,238,0.45)',
      sample: ['CODE', 'FIRST', 'STUDIO'],
    },
    {
      id: 'neon-glow',
      name: 'Neon Glow',
      tag: 'Reels',
      desc: 'Electric magenta-cyan bloom synced to punch words',
      fontFamily: "'Space Grotesk', sans-serif",
      textColor: '#ffffff',
      accentColor: '#34d399',
      secondaryColor: '#22d3ee',
      highlightMode: 'glow',
      uppercase: true,
      fontSize: 54,
      depthDefault: false,
      shadow: '0 0 22px rgba(52,211,153,0.75)',
      sample: ['AUTO', 'CUT', 'SILENCE'],
    },
    {
      id: 'hinglish-pop',
      name: 'Hinglish Pop',
      tag: 'India #1',
      desc: 'Tuned for code-switched Roman Hindi & English reels',
      fontFamily: "'Plus Jakarta Sans', sans-serif",
      textColor: '#fef9c3',
      accentColor: '#fbbf24',
      secondaryColor: '#f97316',
      highlightMode: 'box',
      uppercase: true,
      fontSize: 54,
      depthDefault: false,
      shadow: '0 6px 20px rgba(0,0,0,0.9)',
      sample: ['BHAI', 'EK', 'PROMPT'],
    },
    {
      id: 'clean-minimal',
      name: 'Clean Minimal',
      tag: 'Editorial',
      desc: 'Crisp studio subtitle bar with subtle word lift',
      fontFamily: "'Plus Jakarta Sans', sans-serif",
      textColor: '#f1f5f9',
      accentColor: '#a78bfa',
      secondaryColor: '#e2e8f0',
      highlightMode: 'minimal',
      uppercase: false,
      fontSize: 44,
      depthDefault: false,
      shadow: '0 4px 14px rgba(0,0,0,0.75)',
      sample: ['Simple', 'crisp', 'storytelling'],
    },
    {
      id: 'podcast-pill',
      name: 'Podcast Frame',
      tag: 'Clips',
      desc: 'High-contrast frosted pill backing for busy footage',
      fontFamily: "'Space Grotesk', sans-serif",
      textColor: '#ffffff',
      accentColor: '#f43f5e',
      secondaryColor: '#fb7185',
      highlightMode: 'pill',
      uppercase: false,
      fontSize: 46,
      depthDefault: false,
      shadow: '0 4px 18px rgba(0,0,0,0.55)',
      sample: ['Zero', 'dead', 'air'],
    },
    {
      id: 'hindi-dev',
      name: 'Devanagari Sharp',
      tag: 'Hindi',
      desc: 'Balanced weights for crisp Hindi Devanagari subtitles',
      fontFamily: "'Noto Sans Devanagari', sans-serif",
      textColor: '#ffffff',
      accentColor: '#38bdf8',
      secondaryColor: '#9c62fa',
      highlightMode: 'box',
      uppercase: false,
      fontSize: 50,
      depthDefault: false,
      shadow: '0 6px 20px rgba(0,0,0,0.85)',
      sample: ['एआई', 'वीडियो', 'एडिट'],
    },
    {
      id: 'cyber-mono',
      name: 'Terminal Mono',
      tag: 'Dev',
      desc: 'Claude Code inspired monospace captions with cursor glow',
      fontFamily: "'JetBrains Mono', monospace",
      textColor: '#e2e8f0',
      accentColor: '#9c62fa',
      secondaryColor: '#34d399',
      highlightMode: 'mono',
      uppercase: false,
      fontSize: 42,
      depthDefault: false,
      shadow: '0 0 18px rgba(156,98,250,0.5)',
      sample: ['>ffmpeg', 'render', 'final.mp4'],
    },
  ],

  pipelineStages: [
    {
      id: 'transcribe',
      step: '01',
      title: 'Word-Level Transcribe',
      subtitle: 'WhisperX / Deepgram Nova-3 JSON',
      badge: 'Audio -> Data',
      summary:
        'Instead of scrubbing video linearly, Claude Code turns speech into structured data: millisecond start/end timestamps for every single word, silence gaps, and Hinglish/regional code-switching tokens.',
      bullets: [
        'Maps exact start/end ms per spoken word for karaoke captions',
        'Tags filler words ("um", "uh", "like", "matlab") and retakes',
        'Supports English, Hinglish (Roman), Hindi (Devanagari), & 10+ regional languages',
      ],
      filename: '01_transcribe.py',
      lang: 'python',
      code: `import whisperx, json

model = whisperx.load_model("large-v3", device="cuda")
audio = whisperx.load_audio("raw_reel.mp4")
result = model.transcribe(audio, batch_size=16)

# Align to millisecond word-level timestamps
aligned = whisperx.align(result["segments"], align_model, meta, audio, "cuda")
with open("transcript_words.json", "w") as f:
    json.dump(aligned["word_segments"], f, indent=2)
# -> 48 words mapped | 3 silences (>0.5s) | 2 filler tokens flagged`,
    },
    {
      id: 'edl',
      step: '02',
      title: 'AI Cut List & Silence Pruning',
      subtitle: 'EDL JSON + FFmpeg silencedetect',
      badge: 'Dead Air Removal',
      summary:
        'The AI reads the transcript + FFmpeg silencedetect output together, builds an Edit Decision List (EDL) keeping only crisp takes, and removes awkward pauses without clipping consonants.',
      bullets: [
        'Detects pauses longer than threshold (e.g. > 0.45s at -30 dB)',
        'Strikethrough text-based cutting updates timeline cuts immediately',
        'Preserves 80ms breathing pads around every jump cut',
      ],
      filename: '02_edl_cut.json',
      lang: 'json',
      code: `{
  "source": "raw_reel.mp4",
  "silence_threshold_db": -30,
  "min_silence_sec": 0.45,
  "removed_fillers": ["um", "uh"],
  "keep_segments": [
    { "id": "seg_1", "start": 0.30, "end": 3.20, "reason": "hook" },
    { "id": "seg_2", "start": 4.50, "end": 7.40, "reason": "value_prop" },
    { "id": "seg_3", "start": 8.80, "end": 12.10, "reason": "pipeline" },
    { "id": "seg_4", "start": 13.20, "end": 15.40, "reason": "cta" }
  ],
  "time_saved_sec": 3.80
}`,
    },
    {
      id: 'remotion',
      step: '03',
      title: 'Programmatic Motion Graphics',
      subtitle: 'Remotion React / 3D Depth Layer',
      badge: 'Code -> Pixels',
      summary:
        'When a video needs dynamic titles, kinetic captions, chapter badges, or 3D text behind the speaker’s head, Claude writes clean React/TSX components with spring physics instead of manual keyframes.',
      bullets: [
        'Frame-accurate spring & interpolate animations synced to word ms',
        '3D Behind-Head Depth Mask places hook words between BG & subject',
        'Platform safe-zone guards keep text clear of Reels/Shorts UI buttons',
      ],
      filename: '03_CaptionOverlay.tsx',
      lang: 'tsx',
      code: `import { useCurrentFrame, useVideoConfig, spring } from 'remotion';

export const CaptionOverlay = ({ words, accent = '#9c62fa' }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  return (
    <div style={{ position: 'absolute', bottom: '18%', textAlign: 'center' }}>
      {words.filter(w => t >= w.start && t <= w.end + 0.15).map((w) => {
        const pop = spring({ frame: frame - w.start * fps, fps });
        return (
          <span key={w.id} style={{
            color: t >= w.start ? accent : '#ffffff',
            transform: \`scale(\${0.85 + pop * 0.2})\`,
          }}>{w.text} </span>
        );
      })}
    </div>
  );
};`,
    },
    {
      id: 'ffmpeg',
      step: '04',
      title: 'Hybrid FFmpeg Compositing',
      subtitle: 'Filtergraph + Loudnorm + 9:16 Reframe',
      badge: 'Heavy Lifting',
      summary:
        'FFmpeg executes the deterministic render: trims & concatenates active A-roll segments, reframes 16:9 to 9:16 vertical, applies color grading, burns styled ASS subtitles, and normalizes loudness to -14 LUFS.',
      bullets: [
        'Two-pass EBU R128 loudnorm targets -14 LUFS for social feeds',
        'One-click aspect ratio crop/scale for Reels (9:16), YouTube (16:9), Square (1:1)',
        'Hardware-friendly H.264 / AAC MP4 with +faststart web streaming',
      ],
      filename: '04_render.sh',
      lang: 'bash',
      code: `ffmpeg -y -i raw_reel.mp4 \\
  -filter_complex "
    [0:v]trim=0.30:3.20,setpts=PTS-STARTPTS[v0];
    [0:a]atrim=0.30:3.20,asetpts=PTS-STARTPTS[a0];
    [0:v]trim=4.50:7.40,setpts=PTS-STARTPTS[v1];
    [0:a]atrim=4.50:7.40,asetpts=PTS-STARTPTS[a1];
    [v0][a0][v1][a1]concat=n=2:v=1:a=1[vc][ac];
    [vc]scale=1080:1920:force_original_aspect_ratio=increase,
        crop=1080:1920,eq=contrast=1.08:saturation=1.14,
        ass='styled_captions.ass'[vout];
    [ac]loudnorm=I=-14:TP=-1.5:LRA=11[aout]
  " -map "[vout]" -map "[aout]" -c:v libx264 -movflags +faststart final.mp4`,
    },
    {
      id: 'qa',
      step: '05',
      title: 'Frame Inspection & QA Report',
      subtitle: 'FFprobe + Keyframe Verification',
      badge: 'Verified Output',
      summary:
        'Before delivering the final MP4, the agent extracts keyframes across the timeline and audits codec specs, frame integrity, subtitle readability, and integrated audio loudness.',
      bullets: [
        'Samples frames at 10%, 35%, 62%, 88% to catch crop or overlay defects',
        'Verifies integrated LUFS, true peak dB, and frame rate compliance',
        'Outputs reproducible audit log alongside the downloadable video',
      ],
      filename: '05_qa_report.json',
      lang: 'json',
      code: `{
  "status": "PASS",
  "file": "capcode_export_final.mp4",
  "resolution": "1080x1920 (9:16)",
  "duration_sec": 12.20,
  "dead_air_cut_sec": 3.80,
  "audio": { "integrated_lufs": -14.1, "true_peak_db": -1.6 },
  "keyframes_checked": 4,
  "safe_zone_collisions": 0,
  "ready_for": ["Instagram Reels", "YouTube Shorts", "TikTok"]
}`,
    },
  ],

  transcripts: {
    hinglish: [
      { id: 'c1', start: 0.3, end: 3.2, text: 'Bhai ab video edit karna sirf ek prompt ka khel hai', filler: false, words: ['Bhai', 'ab', 'video', 'edit', 'karna', 'sirf', 'ek', 'prompt', 'ka', 'khel', 'hai'] },
      { id: 'c2', start: 3.2, end: 4.5, text: 'um... [dead air]', filler: true, silence: true, words: ['um...', '[dead air]'] },
      { id: 'c3', start: 4.5, end: 7.4, text: 'Claude Code har silence cut karke FFmpeg render karta hai', filler: false, words: ['Claude', 'Code', 'har', 'silence', 'cut', 'karke', 'FFmpeg', 'render', 'karta', 'hai'] },
      { id: 'c4', start: 7.4, end: 8.8, text: '[silence pause 1.4s]', filler: true, silence: true, words: ['[silence', 'pause', '1.4s]'] },
      { id: 'c5', start: 8.8, end: 12.1, text: 'Aur 3D depth captions seedha speaker ke peeche lag jaate hain', filler: false, words: ['Aur', '3D', 'depth', 'captions', 'seedha', 'speaker', 'ke', 'peeche', 'lag', 'jaate', 'hain'] },
      { id: 'c6', start: 12.1, end: 13.2, text: 'uh... [retake]', filler: true, silence: true, words: ['uh...', '[retake]'] },
      { id: 'c7', start: 13.2, end: 15.6, text: 'Try CapCode Studio aur export karo 4K clean reel', filler: false, words: ['Try', 'CapCode', 'Studio', 'aur', 'export', 'karo', '4K', 'clean', 'reel'] },
    ],
    english: [
      { id: 'e1', start: 0.3, end: 3.2, text: 'Stop dragging clips manually inside a bloated timeline', filler: false, words: ['Stop', 'dragging', 'clips', 'manually', 'inside', 'a', 'bloated', 'timeline'] },
      { id: 'e2', start: 3.2, end: 4.5, text: 'um... [dead air]', filler: true, silence: true, words: ['um...', '[dead air]'] },
      { id: 'e3', start: 4.5, end: 7.4, text: 'AI transcribes every word and builds an exact FFmpeg cut list', filler: false, words: ['AI', 'transcribes', 'every', 'word', 'and', 'builds', 'an', 'exact', 'FFmpeg', 'cut', 'list'] },
      { id: 'e4', start: 7.4, end: 8.8, text: '[silence pause 1.4s]', filler: true, silence: true, words: ['[silence', 'pause', '1.4s]'] },
      { id: 'e5', start: 8.8, end: 12.1, text: 'Kinetic 3D captions and B-roll composite automatically in code', filler: false, words: ['Kinetic', '3D', 'captions', 'and', 'B-roll', 'composite', 'automatically', 'in', 'code'] },
      { id: 'e6', start: 12.1, end: 13.2, text: 'uh... [retake]', filler: true, silence: true, words: ['uh...', '[retake]'] },
      { id: 'e7', start: 13.2, end: 15.6, text: 'Loudness verified at minus 14 LUFS and ready for Reels', filler: false, words: ['Loudness', 'verified', 'at', 'minus', '14', 'LUFS', 'and', 'ready', 'for', 'Reels'] },
    ],
    hindi: [
      { id: 'h1', start: 0.3, end: 3.2, text: 'अब वीडियो एडिटिंग होगी सिर्फ एक आसान प्रॉम्प्ट से', filler: false, words: ['अब', 'वीडियो', 'एडिटिंग', 'होगी', 'सिर्फ', 'एक', 'आसान', 'प्रॉम्प्ट', 'से'] },
      { id: 'h2', start: 3.2, end: 4.5, text: 'अम्म... [शांत अंतराल]', filler: true, silence: true, words: ['अम्म...', '[शांत', 'अंतराल]'] },
      { id: 'h3', start: 4.5, end: 7.4, text: 'एआई अपने आप खाली हिस्से काटकर परफेक्ट रील बनाता है', filler: false, words: ['एआई', 'अपने', 'आप', 'खाली', 'हिस्से', 'काटकर', 'परफेक्ट', 'रील', 'बनाता', 'है'] },
      { id: 'h4', start: 7.4, end: 8.8, text: '[silence pause 1.4s]', filler: true, silence: true, words: ['[silence', 'pause', '1.4s]'] },
      { id: 'h5', start: 8.8, end: 12.1, text: 'थ्री डी कैप्शन और क्लियर ऑडियो सीधे एक्सपोर्ट करें', filler: false, words: ['थ्री', 'डी', 'कैप्शन', 'और', 'क्लियर', 'ऑडियो', 'सीधे', 'एक्सपोर्ट', 'करें'] },
      { id: 'h6', start: 12.1, end: 13.2, text: 'उह... [रीटेक]', filler: true, silence: true, words: ['उह...', '[रीटेक]'] },
      { id: 'h7', start: 13.2, end: 15.6, text: 'कैपकोड स्टूडियो में अभी अपना वीडियो अपलोड करें', filler: false, words: ['कैपकोड', 'स्टूडियो', 'में', 'अभी', 'अपना', 'वीडियो', 'अपलोड', 'करें'] },
    ],
  },

  brollCues: [
    { id: 'b1', start: 4.8, end: 7.1, title: 'FFMPEG PIPELINE', subtitle: 'silencedetect -> concat', color: '#22d3ee' },
    { id: 'b2', start: 9.1, end: 11.7, title: '3D DEPTH LAYER', subtitle: 'foreground matte active', color: '#9c62fa' },
  ],

  sfxMarkers: [
    { id: 's1', time: 0.4, type: 'whoosh', label: 'Intro Whoosh' },
    { id: 's2', time: 4.6, type: 'pop', label: 'Cut Pop' },
    { id: 's3', time: 8.9, type: 'click', label: 'Depth Reveal' },
    { id: 's4', time: 13.3, type: 'ding', label: 'CTA Chime' },
  ],

  quickPrompts: [
    'Cut all silences & fillers',
    'Enable 3D depth captions',
    'Apply Hinglish Pop style',
    'Normalize audio to -14 LUFS',
    'Switch to 16:9 widescreen',
    'Cinematic color grade',
  ],

  pricing: [
    {
      name: 'Free',
      badge: null,
      monthly: 0,
      annual: 0,
      period: 'forever',
      desc: 'Test code-first editing and local FFmpeg workflows right away.',
      features: [
        'Unlimited local FFmpeg script exports',
        '3 AI auto-caption minutes / week',
        'Standard viral templates',
        'SRT, VTT & EDL JSON downloads',
        'Platform safe-zone overlays',
      ],
      cta: 'Start Free',
      featured: false,
    },
    {
      name: 'Weekly Pass',
      badge: 'Sprint',
      monthly: 49,
      annual: 49,
      period: '7 days one-time',
      desc: 'No auto-renewal. Ideal for launching a batch of Reels or Shorts.',
      features: [
        '20 AI auto-caption minutes',
        'All 3D Depth & Hinglish templates',
        'Word-synced Auto SFX pack',
        '1080p watermark-free export',
        'No lock-in subscription',
      ],
      cta: 'Get Weekly Pass',
      featured: false,
    },
    {
      name: 'Creator',
      badge: 'Most Popular',
      monthly: 599,
      annual: 479,
      period: '/ month',
      desc: 'Built for daily short-form creators, podcasters & solo editors.',
      features: [
        '160 AI auto-caption minutes / mo',
        'Full 3D behind-head depth masking',
        'Remotion TSX & FFmpeg pipeline export',
        '2K Quad HD + -14 LUFS mastering',
        'Priority GPU queue & plugins',
      ],
      cta: 'Launch Creator',
      featured: true,
    },
    {
      name: 'Pro Studio',
      badge: 'Agencies',
      monthly: 1199,
      annual: 959,
      period: '/ month',
      desc: 'For editing teams shipping high-volume automated video pipelines.',
      features: [
        '400 AI auto-caption minutes / mo',
        '4K Ultra HD native renders',
        'Premiere, AE & Resolve plugins',
        'Batch YouTube-to-Shorts CLI API',
        'Dedicated QA & keyframe audits',
      ],
      cta: 'Go Pro',
      featured: false,
    },
  ],
};
