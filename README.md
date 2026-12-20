# CapCode — AI Video Editor Studio

A professional AI Video Editor website combining **Capish-inspired** creator studio UX (Hinglish & multilingual kinetic captions, 3D behind-head depth text, platform safe-zone overlays, viral templates, transparent INR pricing) with **Claude Code's code-first video editing pipeline** (Whisper word-level transcription → EDL silence/filler cutting → Remotion-style TSX overlays → FFmpeg filtergraph compositing & `-14 LUFS` normalization → FFprobe keyframe QA).

## Features
- **Landing Showcase:** Live interactive hero reel preview, 5-stage Claude Code pipeline explorer with inspectable code, viral caption template gallery, bento features, and INR pricing tiers.
- **AI Director Studio:** Natural-language editing terminal (`"Cut silences > 0.5s"`, `"Switch to 9:16"`, `"Apply Neon Glow captions"`, `"Normalize to -14 LUFS"`, `"Remove filler words"`, `"Trim 00:02 to 00:14"`, `"Cinematic grade"`).
- **Text-Based Transcript Editing:** Click any word to seek, toggle/strikethrough filler words or segments to cut them out of playback & export.
- **3D Depth & Safe Zones:** Toggle behind-subject depth caption mode and Instagram Reels / YouTube Shorts / TikTok safe-zone overlays.
- **Multi-Track Timeline:** Scrubber, split at playhead, cut/restore segments, auto-silence highlights, caption cues, B-roll cards, waveform bars, and SFX markers.
- **Real Local FFmpeg Engine (Zero npm dependencies):** Upload real videos or generate a demo clip on disk to run real `ffprobe` metadata analysis, `silencedetect`, `-14 LUFS` loudness measurement, keyframe QA extraction, and real `.mp4` rendering with burned-in `.ass` subtitles!
- **Reproducible Code Exports:** One-click copy/download for `render.sh` (FFmpeg), `edl_cut.json`, `CapCodeReel.tsx` (Remotion-style), `qa_report.json`, `.srt`, and `.vtt`.

## Quick Start
```bash
node server.js
```
Then open `http://127.0.0.1:3456` in your browser.
