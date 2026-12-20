'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const TEMPLATES_JSON = JSON.stringify(
  {
    pack: 'CapCode Viral Caption Templates Pack v1.0',
    presets: [
      { id: 'creator-bold', name: 'Creator Bold', font: 'Space Grotesk', textColor: '#FFFFFF', accentColor: '#9C62FA', highlightMode: 'box', uppercase: true, fontSize: 56, depth3d: false },
      { id: 'chroma-3d', name: 'Chroma 3D Depth', font: 'Syne', textColor: '#F8FAFC', accentColor: '#22D3EE', highlightMode: 'glow', uppercase: true, fontSize: 72, depth3d: true },
      { id: 'neon-glow', name: 'Neon Glow', font: 'Space Grotesk', textColor: '#FFFFFF', accentColor: '#34D399', highlightMode: 'glow', uppercase: true, fontSize: 54, depth3d: false },
      { id: 'hinglish-pop', name: 'Hinglish Pop', font: 'Plus Jakarta Sans', textColor: '#FEF9C3', accentColor: '#FBBF24', highlightMode: 'box', uppercase: true, fontSize: 54, depth3d: false },
      { id: 'clean-minimal', name: 'Clean Minimal', font: 'Plus Jakarta Sans', textColor: '#F1F5F9', accentColor: '#A78BFA', highlightMode: 'minimal', uppercase: false, fontSize: 44, depth3d: false },
      { id: 'podcast-pill', name: 'Podcast Frame', font: 'Space Grotesk', textColor: '#FFFFFF', accentColor: '#F43F5E', highlightMode: 'pill', uppercase: false, fontSize: 46, depth3d: false },
      { id: 'hindi-dev', name: 'Devanagari Sharp', font: 'Noto Sans Devanagari', textColor: '#FFFFFF', accentColor: '#38BDF8', highlightMode: 'box', uppercase: false, fontSize: 50, depth3d: false },
      { id: 'cyber-mono', name: 'Terminal Mono', font: 'JetBrains Mono', textColor: '#E2E8F0', accentColor: '#9C62FA', highlightMode: 'mono', uppercase: false, fontSize: 42, depth3d: false },
    ],
  },
  null,
  2
);

const WHISPER_PY = `#!/usr/bin/env python3
"""Local word-level transcription script (Claude Code workflow).
Usage: python3 scripts/transcribe_whisper.py input.mp4
Requires: pip install openai-whisper (or faster-whisper)
"""
import json, sys, pathlib

def main():
    if len(sys.argv) < 2:
        print("Usage: python3 transcribe_whisper.py <video.mp4>")
        sys.exit(1)
    src = pathlib.Path(sys.argv[1])
    import whisper
    model = whisper.load_model("base")
    result = model.transcribe(str(src), word_timestamps=True)
    words = []
    for seg in result.get("segments", []):
        for w in seg.get("words", []):
            words.append({
                "text": w["word"].strip(),
                "start": round(float(w["start"]), 3),
                "end": round(float(w["end"]), 3),
            })
    out = src.with_suffix(".words.json")
    out.write_text(json.dumps({"text": result.get("text", ""), "words": words}, indent=2), encoding="utf-8")
    print(f"Wrote {len(words)} word timestamps -> {out}")

if __name__ == "__main__":
    main()
`;

const AUTOCUT_PY = `#!/usr/bin/env python3
"""Auto-detect silences with FFmpeg and build an EDL cut list.
Usage: python3 scripts/auto_cut_silence.py input.mp4 -30 0.45
"""
import json, re, subprocess, sys

def detect_silences(path, noise_db=-30, min_dur=0.45):
    cmd = ["ffmpeg", "-hide_banner", "-i", path, "-af", f"silencedetect=noise={noise_db}dB:d={min_dur}", "-f", "null", "-"]
    res = subprocess.run(cmd, stderr=subprocess.PIPE, text=True)
    silences, start = [], None
    for line in res.stderr.splitlines():
        ms = re.search(r"silence_start:\\s*([0-9.]+)", line)
        if ms:
            start = float(ms.group(1))
        me = re.search(r"silence_end:\\s*([0-9.]+)\\s*\\|\\s*silence_duration:\\s*([0-9.]+)", line)
        if me and start is not None:
            silences.append({"start": round(start, 3), "end": round(float(me.group(1)), 3), "duration": round(float(me.group(2)), 3)})
            start = None
    return silences

def main():
    if len(sys.argv) < 2:
        print("Usage: python3 auto_cut_silence.py <video.mp4> [noise_db] [min_dur]")
        sys.exit(1)
    video = sys.argv[1]
    noise = float(sys.argv[2]) if len(sys.argv) > 2 else -30
    min_d = float(sys.argv[3]) if len(sys.argv) > 3 else 0.45
    silences = detect_silences(video, noise, min_d)
    print(json.dumps({"source": video, "noise_db": noise, "min_silence_sec": min_d, "silences": silences}, indent=2))

if __name__ == "__main__":
    main()
`;

const PACK_README = `# CapCode Creator Script & Template Pack

Generated directly from your CapCode AI Video Studio session.

## Contents
- \`render.sh\` — Executable FFmpeg filtergraph matching your cuts, aspect ratio, color grade, and \`-14 LUFS\` audio target.
- \`edl_cut.json\` — Structured Edit Decision List (keep & cut segments).
- \`CapCodeReel.tsx\` — Remotion React component for kinetic/3D depth captions.
- \`captions.srt\` & \`captions.vtt\` — Synced subtitle files.
- \`qa_report.json\` — Project QA verification summary.
- \`templates/all_presets.json\` — All 8 Capish-inspired viral caption style tokens.
- \`scripts/transcribe_whisper.py\` — Ready-to-run local Whisper word-level timestamp extractor.
- \`scripts/auto_cut_silence.py\` — FFmpeg \`silencedetect\` EDL generator.

## Quick Run
\`\`\`bash
chmod +x render.sh
./render.sh
\`\`\`
`;

function createPackZip({ outDir, files }) {
  return new Promise((resolve, reject) => {
    const zipName = `capcode_creator_pack_${Date.now()}.zip`;
    const zipPath = path.join(outDir, zipName);
    const payload = JSON.stringify({
      zipPath,
      files: {
        'README.md': PACK_README,
        'templates/all_presets.json': TEMPLATES_JSON,
        'scripts/transcribe_whisper.py': WHISPER_PY,
        'scripts/auto_cut_silence.py': AUTOCUT_PY,
        ...files,
      },
    });

    const pyScript = `
import json, sys, zipfile
data = json.loads(sys.stdin.read())
with zipfile.ZipFile(data["zipPath"], "w", compression=zipfile.ZIP_DEFLATED) as zf:
    for name, content in data["files"].items():
        zi = zipfile.ZipInfo(name)
        zi.external_attr = (0o755 if name.endswith((".sh", ".py")) else 0o644) << 16
        zf.writestr(zi, str(content).encode("utf-8"))
`;
    const proc = spawn('python3', ['-c', pyScript], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0 && fs.existsSync(zipPath)) {
        resolve({ zipName, zipPath });
      } else {
        reject(new Error(`Zip build failed: ${stderr.slice(0, 260)}`));
      }
    });
    proc.stdin.write(payload);
    proc.stdin.end();
  });
}

module.exports = { createPackZip };
