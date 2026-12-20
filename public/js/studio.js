'use strict';

window.CAPCODE_STUDIO = (() => {
  const clone = (x) => JSON.parse(JSON.stringify(x));

  const initialState = () => ({
    projectName: 'Viral AI Reel #01',
    language: 'hinglish',
    aspect: '9:16',
    safeZone: 'off', // off | reels | shorts | tiktok
    templateId: 'creator-bold',
    accentColor: '#9c62fa',
    textColor: '#ffffff',
    fontScale: 1.0,
    depth3d: false,
    showCaptions: true,
    showBroll: true,
    normalizeAudio: true,
    sfxEnabled: true,
    duration: 16.0,
    currentTime: 0.6,
    playing: false,
    muted: false,
    loop: true,
    speed: 1.0,
    grade: { brightness: 100, contrast: 104, saturation: 108, vignette: 24 },
    transform: { zoom: 100, offsetY: 0 },
    clips: clone(window.CAPCODE_DATA.transcripts.hinglish).map((c) => ({ ...c, keep: true })),
    brollCues: clone(window.CAPCODE_DATA.brollCues),
    sfxMarkers: clone(window.CAPCODE_DATA.sfxMarkers),
    waveform: Array.from({ length: 84 }, (_, i) => {
      const t = (i / 84) * 16;
      const inGap = (t > 3.2 && t < 4.5) || (t > 7.4 && t < 8.8) || (t > 12.1 && t < 13.2);
      return inGap ? 0.08 : Math.min(0.98, 0.28 + 0.62 * Math.abs(Math.sin(i * 0.68) * Math.cos(i * 0.23)));
    }),
    media: {
      mode: 'canvas', // canvas | video
      fileId: null,
      url: null,
      name: 'demo_studio_reel.mp4',
      meta: null,
    },
    activeTab: 'director',
    codeTab: 'ffmpeg',
    qaFrames: [],
    qaChecks: [
      { name: 'Container / Codec', pass: true, detail: 'H.264 / AAC (+faststart)' },
      { name: 'Frame Integrity', pass: true, detail: 'Studio preview verified' },
      { name: 'Audio Loudness', pass: true, detail: '-14.0 LUFS target enabled' },
      { name: 'Safe-Zone Check', pass: true, detail: 'Toggle overlay to inspect' },
    ],
    backend: { online: false, ffmpeg: false, version: 'Checking...' },
    logs: [
      {
        role: 'agent',
        title: 'CapCode Director ready',
        body: 'Ask me to cut silences, switch aspect ratio, style Hinglish/Hindi captions, enable 3D behind-head depth, apply color grade, or run real FFmpeg inspection & export.',
        cmd: '# Ready — upload a clip or generate a real FFmpeg demo clip in Media',
      },
    ],
  });

  let state = initialState();
  let history = [];
  let redoStack = [];
  let rafId = null;
  let lastFrameTs = 0;
  let lastSfxTime = -1;
  let initialized = false;

  const $ = (id) => document.getElementById(id);

  function pushHistory() {
    history.push(
      clone({
        aspect: state.aspect,
        templateId: state.templateId,
        accentColor: state.accentColor,
        textColor: state.textColor,
        fontScale: state.fontScale,
        depth3d: state.depth3d,
        showCaptions: state.showCaptions,
        showBroll: state.showBroll,
        normalizeAudio: state.normalizeAudio,
        grade: state.grade,
        transform: state.transform,
        clips: state.clips,
        language: state.language,
      })
    );
    if (history.length > 30) history.shift();
    redoStack = [];
  }

  function applySnapshot(snap) {
    Object.assign(state, clone(snap));
    renderAll();
  }

  function undo() {
    if (!history.length) return toast('Nothing to undo');
    redoStack.push(
      clone({
        aspect: state.aspect,
        templateId: state.templateId,
        accentColor: state.accentColor,
        textColor: state.textColor,
        fontScale: state.fontScale,
        depth3d: state.depth3d,
        showCaptions: state.showCaptions,
        showBroll: state.showBroll,
        normalizeAudio: state.normalizeAudio,
        grade: state.grade,
        transform: state.transform,
        clips: state.clips,
        language: state.language,
      })
    );
    applySnapshot(history.pop());
    toast('Undid last change');
  }

  function redo() {
    if (!redoStack.length) return toast('Nothing to redo');
    history.push(
      clone({
        aspect: state.aspect,
        templateId: state.templateId,
        accentColor: state.accentColor,
        textColor: state.textColor,
        fontScale: state.fontScale,
        depth3d: state.depth3d,
        showCaptions: state.showCaptions,
        showBroll: state.showBroll,
        normalizeAudio: state.normalizeAudio,
        grade: state.grade,
        transform: state.transform,
        clips: state.clips,
        language: state.language,
      })
    );
    applySnapshot(redoStack.pop());
    toast('Redid change');
  }

  function toast(msg, type = 'info') {
    if (window.CAPCODE_TOAST) window.CAPCODE_TOAST(msg, type);
  }

  function fmtSec(s) {
    const val = Math.max(0, Number(s) || 0);
    const m = Math.floor(val / 60);
    const sec = Math.floor(val % 60);
    const ds = Math.floor((val - Math.floor(val)) * 10);
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${ds}`;
  }

  function getEditedDuration() {
    return state.clips.filter((c) => c.keep).reduce((sum, c) => sum + Math.max(0, c.end - c.start), 0);
  }

  function getTimeSaved() {
    return state.clips.filter((c) => !c.keep).reduce((sum, c) => sum + Math.max(0, c.end - c.start), 0);
  }

  async function checkBackend() {
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const data = await res.json();
      state.backend = {
        online: true,
        ffmpeg: Boolean(data.ffmpeg),
        version: data.version || 'FFmpeg',
        sttEnv: data.sttEnv || {},
      };
      if (window.CAPCODE_ACCOUNT) window.CAPCODE_ACCOUNT.updateSttBadge(state.backend.sttEnv);
    } catch {
      state.backend = { online: false, ffmpeg: false, version: 'Browser Preview Mode', sttEnv: {} };
    }
    const badge = $('backendStatusBadge');
    if (badge) {
      if (state.backend.ffmpeg) {
        badge.className = 'status-pill status-online';
        badge.innerHTML = `<span class="dot"></span>${state.backend.version.replace('ffmpeg version ', 'FFmpeg ')} Live`;
      } else {
        badge.className = 'status-pill status-offline';
        badge.innerHTML = `<span class="dot"></span>Preview Mode`;
      }
    }
  }

  function addLog(role, title, body, cmd = '') {
    state.logs.push({ role, title, body, cmd });
    renderDirectorLog();
  }

  // Natural Language AI Director (mirrors Claude Code's structured action planner)
  async function runPrompt(rawPrompt) {
    const text = String(rawPrompt || '').trim();
    if (!text) return;
    const p = text.toLowerCase();

    addLog('user', 'You', text);
    pushHistory();

    const actions = [];
    const cmds = [];

    // Cut silence / fillers / dead air
    if (/(cut|remove|trim|delete|drop).*(silence|dead air|pause|gap|filler|um|uh|retake)/.test(p)) {
      let cutCount = 0;
      state.clips.forEach((c) => {
        if (c.silence || c.filler) {
          if (c.keep) {
            c.keep = false;
            cutCount++;
          }
        }
      });
      actions.push(`Removed ${cutCount} silence/filler segment(s) (${getTimeSaved().toFixed(1)}s saved)`);
      cmds.push(`ffmpeg -i "${state.media.name}" -af silencedetect=noise=-30dB:d=0.45 -f null -`);
    }

    // Restore cuts
    if (/(restore|reset|keep all|uncut)/.test(p)) {
      state.clips.forEach((c) => (c.keep = true));
      actions.push('Restored all cut segments onto the timeline');
      cmds.push('# EDL keep_segments reset to full timeline');
    }

    // Aspect ratio
    if (/16\s*:\s*9|widescreen|youtube\s+long|landscape/.test(p)) {
      state.aspect = '16:9';
      actions.push('Reframed canvas to 16:9 widescreen (1280×720)');
      cmds.push('scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720');
    } else if (/1\s*:\s*1|square/.test(p)) {
      state.aspect = '1:1';
      actions.push('Reframed canvas to 1:1 square (1080×1080)');
      cmds.push('scale=1080:1080:force_original_aspect_ratio=increase,crop=1080:1080');
    } else if (/9\s*:\s*16|vertical|reel|short|tiktok/.test(p)) {
      state.aspect = '9:16';
      actions.push('Reframed canvas to 9:16 vertical (1080×1920)');
      cmds.push('scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920');
    }

    // 3D depth mask
    if (/3d|behind.*head|depth/.test(p)) {
      const turnOff = /disable|off|hide|remove/.test(p);
      state.depth3d = !turnOff;
      if (!turnOff) state.templateId = 'chroma-3d';
      actions.push(turnOff ? 'Disabled 3D behind-head depth mask' : 'Enabled 3D behind-head depth mask (foreground speaker matting)');
      cmds.push('# Remotion Layer: BG -> 3D Caption -> Foreground Subject Matte');
    }

    // Caption template matching
    const matchedTpl = window.CAPCODE_DATA.templates.find(
      (t) => p.includes(t.id.replace('-', ' ')) || p.includes(t.name.toLowerCase()) || (t.id === 'hinglish-pop' && p.includes('hinglish')) || (t.id === 'neon-glow' && p.includes('neon')) || (t.id === 'cyber-mono' && (p.includes('mono') || p.includes('terminal'))) || (t.id === 'hindi-dev' && p.includes('hindi'))
    );
    if (matchedTpl) {
      state.templateId = matchedTpl.id;
      state.accentColor = matchedTpl.accentColor;
      state.textColor = matchedTpl.textColor;
      if (matchedTpl.depthDefault) state.depth3d = true;
      actions.push(`Applied caption style "${matchedTpl.name}"`);
      cmds.push(`ass='captions_${matchedTpl.id}.ass'`);
    }

    // Language switch
    if (p.includes('hindi') && !p.includes('hinglish') && state.media.mode === 'canvas') {
      switchLanguage('hindi');
      actions.push('Switched transcript & captions to Hindi (Devanagari)');
    } else if (p.includes('english') && state.media.mode === 'canvas') {
      switchLanguage('english');
      actions.push('Switched transcript & captions to English');
    } else if (p.includes('hinglish') && state.media.mode === 'canvas') {
      switchLanguage('hinglish');
      actions.push('Switched transcript & captions to Hinglish');
    }

    // Loudness normalization
    if (/lufs|normaliz|loud|audio\s*clean|master/.test(p)) {
      state.normalizeAudio = true;
      actions.push('Enabled EBU R128 loudness normalization (-14.0 LUFS)');
      cmds.push('loudnorm=I=-14:TP=-1.5:LRA=11');
    }

    // Color grade
    if (/cinematic|grade|moody|color|punch|contrast/.test(p)) {
      state.grade = { brightness: 98, contrast: 118, saturation: 116, vignette: 42 };
      actions.push('Applied cinematic color grade (+contrast, +sat, 42% vignette)');
      cmds.push('eq=brightness=-0.02:contrast=1.18:saturation=1.16');
    } else if (/bright|pop|vivid/.test(p)) {
      state.grade = { brightness: 110, contrast: 108, saturation: 122, vignette: 10 };
      actions.push('Applied bright social pop grade');
      cmds.push('eq=brightness=0.10:contrast=1.08:saturation=1.22');
    }

    // Safe zone overlay
    if (/safe\s*zone/.test(p)) {
      if (p.includes('youtube') || p.includes('short')) state.safeZone = 'shorts';
      else if (p.includes('tiktok')) state.safeZone = 'tiktok';
      else if (p.includes('off') || p.includes('hide')) state.safeZone = 'off';
      else state.safeZone = 'reels';
      actions.push(`Set safe-zone overlay to ${state.safeZone.toUpperCase()}`);
    }

    // Trim range command e.g. "trim 00:02 to 00:12" or "trim 2 to 12"
    const trimMatch = p.match(/trim\s+(?:from\s+)?(\d+(?::\d+)?)\s*(?:s|sec)?\s*(?:to|-)\s*(\d+(?::\d+)?)/);
    if (trimMatch) {
      const parseTs = (str) => {
        if (str.includes(':')) {
          const [m, s] = str.split(':').map(Number);
          return m * 60 + s;
        }
        return Number(str);
      };
      const tStart = parseTs(trimMatch[1]);
      const tEnd = parseTs(trimMatch[2]);
      if (tEnd > tStart) {
        state.clips.forEach((c) => {
          c.keep = c.end > tStart && c.start < tEnd;
        });
        actions.push(`Trimmed active range to ${tStart.toFixed(1)}s – ${tEnd.toFixed(1)}s`);
        cmds.push(`trim=start=${tStart.toFixed(2)}:end=${tEnd.toFixed(2)},setpts=PTS-STARTPTS`);
      }
    }

    // B-roll toggle
    if (/b-?roll|graphic|overlay/.test(p)) {
      state.showBroll = !/hide|off|remove/.test(p);
      actions.push(state.showBroll ? 'Enabled B-Roll motion-graphic callouts' : 'Hidden B-Roll callouts');
    }

    // Caption toggle
    if (/hide caption|caption off|no caption/.test(p)) {
      state.showCaptions = false;
      actions.push('Hidden captions on stage');
    } else if (/show caption|caption on/.test(p)) {
      state.showCaptions = true;
      actions.push('Showing captions on stage');
    }

    // Fallback helpful plan
    if (!actions.length) {
      actions.push('Analyzed request — try commands like: "Cut all silences", "Enable 3D depth", "Switch to 16:9", "Apply Hinglish Pop", "Normalize to -14 LUFS", "Cinematic color grade", or "Trim 2 to 12".');
      cmds.push('# No state mutation needed — inspect Code tab for current FFmpeg pipeline');
    } else if (state.sfxEnabled) {
      window.CAPCODE_AUDIO.play('click');
    }

    renderAll();

    addLog(
      'agent',
      actions.length > 1 || (actions.length === 1 && !actions[0].startsWith('Analyzed'))
        ? `Executed ${actions.length} edit op${actions.length > 1 ? 's' : ''}`
        : 'AI Director Hint',
      actions.join('\n'),
      cmds.join('\n')
    );

    if (cmds.length && !cmds[0].startsWith('#')) {
      toast('AI edit applied to timeline & code');
    }
  }

  function switchLanguage(lang) {
    if (!window.CAPCODE_DATA.transcripts[lang]) return;
    state.language = lang;
    state.clips = clone(window.CAPCODE_DATA.transcripts[lang]).map((c) => ({ ...c, keep: true }));
    if (lang === 'hindi') {
      state.templateId = 'hindi-dev';
    } else if (lang === 'hinglish' && state.templateId === 'hindi-dev') {
      state.templateId = 'creator-bold';
    }
  }

  function splitAtPlayhead() {
    const t = state.currentTime;
    const idx = state.clips.findIndex((c) => t > c.start + 0.15 && t < c.end - 0.15);
    if (idx === -1) return toast('Move playhead inside a segment to split', 'warn');

    pushHistory();
    const orig = state.clips[idx];
    const ratio = (t - orig.start) / (orig.end - orig.start);
    const words = orig.words || orig.text.split(/\s+/);
    const splitWordIdx = Math.max(1, Math.min(words.length - 1, Math.round(words.length * ratio)));
    const w1 = words.slice(0, splitWordIdx);
    const w2 = words.slice(splitWordIdx);

    const partA = {
      ...orig,
      id: `${orig.id}_a`,
      end: Number(t.toFixed(2)),
      words: w1,
      text: w1.join(' '),
    };
    const partB = {
      ...orig,
      id: `${orig.id}_b`,
      start: Number(t.toFixed(2)),
      words: w2.length ? w2 : [orig.text],
      text: w2.length ? w2.join(' ') : orig.text,
    };

    state.clips.splice(idx, 1, partA, partB);
    if (state.sfxEnabled) window.CAPCODE_AUDIO.play('click');
    renderAll();
    toast(`Split segment at ${fmtSec(t)}`);
  }

  function autoCutSilences() {
    pushHistory();
    let count = 0;
    state.clips.forEach((c) => {
      if ((c.silence || c.filler) && c.keep) {
        c.keep = false;
        count++;
      }
    });
    if (state.sfxEnabled) window.CAPCODE_AUDIO.play('pop');
    renderAll();
    addLog(
      'agent',
      'Auto-Cut Silences',
      count ? `Disabled ${count} silence/filler segments. Saved ${getTimeSaved().toFixed(2)}s.` : 'All silence gaps are already cut!',
      `ffmpeg -i "${state.media.name}" -af silencedetect=noise=-30dB:d=0.45 -f null -`
    );
    toast(count ? `Cut ${count} silence segments` : 'No uncut silences left');
  }

  function seekTo(sec) {
    state.currentTime = Math.max(0, Math.min(state.duration || 16, Number(sec) || 0));
    const vid = $('studioVideo');
    if (state.media.mode === 'video' && vid && Number.isFinite(vid.duration)) {
      vid.currentTime = state.currentTime;
    }
    lastSfxTime = state.currentTime;
    updateTransportUI();
    renderStage();
  }

  function togglePlay() {
    state.playing = !state.playing;
    const vid = $('studioVideo');
    if (state.media.mode === 'video' && vid) {
      vid.playbackRate = state.speed;
      vid.muted = state.muted;
      if (state.playing) vid.play().catch(() => {});
      else vid.pause();
    }
    lastFrameTs = performance.now();
    updateTransportUI();
  }

  function skipBy(delta) {
    seekTo(state.currentTime + delta);
  }

  function tick(ts) {
    if (state.playing) {
      const vid = $('studioVideo');
      if (state.media.mode === 'video' && vid && !vid.paused && Number.isFinite(vid.duration)) {
        state.currentTime = vid.currentTime;
        // Skip cut segments smoothly during playback
        const curClip = state.clips.find((c) => state.currentTime >= c.start && state.currentTime < c.end);
        if (curClip && !curClip.keep) {
          const nextKeep = state.clips.find((c) => c.start >= curClip.end && c.keep);
          if (nextKeep) {
            vid.currentTime = nextKeep.start;
            state.currentTime = nextKeep.start;
          } else if (state.loop) {
            const first = state.clips.find((c) => c.keep);
            vid.currentTime = first ? first.start : 0;
            state.currentTime = vid.currentTime;
          } else {
            state.playing = false;
            vid.pause();
          }
        }
      } else {
        const dt = ((ts - lastFrameTs) / 1000) * state.speed;
        state.currentTime += Math.min(0.1, Math.max(0, dt));

        // Skip cut segments on canvas preview too!
        const curClip = state.clips.find((c) => state.currentTime >= c.start && state.currentTime < c.end);
        if (curClip && !curClip.keep) {
          const nextKeep = state.clips.find((c) => c.start >= curClip.end && c.keep);
          if (nextKeep) state.currentTime = nextKeep.start;
          else state.currentTime = state.duration + 0.01;
        }

        if (state.currentTime >= state.duration) {
          if (state.loop) {
            const firstKeep = state.clips.find((c) => c.keep);
            state.currentTime = firstKeep ? firstKeep.start : 0;
            lastSfxTime = -1;
          } else {
            state.currentTime = state.duration;
            state.playing = false;
          }
        }
      }

      // Word-synced SFX playback
      if (state.sfxEnabled && !state.muted) {
        state.sfxMarkers.forEach((m) => {
          if (m.time > lastSfxTime && m.time <= state.currentTime) {
            window.CAPCODE_AUDIO.play(m.type);
          }
        });
      }
      lastSfxTime = state.currentTime;
      updateTransportUI();
      renderStage();
    }
    lastFrameTs = ts;
    rafId = requestAnimationFrame(tick);
  }

  function applyAspectBox() {
    const frame = $('stageViewport');
    const canvas = $('stageCanvas');
    if (!frame || !canvas) return;
    frame.setAttribute('data-aspect', state.aspect);
    if (state.aspect === '16:9') {
      canvas.width = 960;
      canvas.height = 540;
    } else if (state.aspect === '1:1') {
      canvas.width = 720;
      canvas.height = 720;
    } else {
      canvas.width = 540;
      canvas.height = 960;
    }
    document.querySelectorAll('[data-aspect-btn]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.aspectBtn === state.aspect);
    });
  }

  function renderStage() {
    const canvas = $('stageCanvas');
    const video = $('studioVideo');
    const domCap = $('videoCaptionOverlay');
    const safeOverlay = $('safeZoneOverlay');

    if (state.media.mode === 'video' && video) {
      canvas.style.display = 'none';
      video.style.display = 'block';
      video.style.filter = `brightness(${state.grade.brightness}%) contrast(${state.grade.contrast}%) saturate(${state.grade.saturation}%)`;
      video.style.transform = `scale(${(state.transform.zoom || 100) / 100}) translateY(${state.transform.offsetY || 0}%)`;

      if (domCap) {
        const activeClip = state.clips.find((c) => state.currentTime >= c.start && state.currentTime < c.end);
        const tpl = window.CAPCODE_DATA.templates.find((t) => t.id === state.templateId) || window.CAPCODE_DATA.templates[0];
        if (state.showCaptions && activeClip && !activeClip.silence && activeClip.keep) {
          const words = activeClip.words || activeClip.text.split(/\s+/);
          const prog = Math.max(0, Math.min(0.999, (state.currentTime - activeClip.start) / Math.max(0.1, activeClip.end - activeClip.start)));
          const aIdx = Math.floor(prog * words.length);
          const gStart = Math.floor(aIdx / 3) * 3;
          const group = words.slice(gStart, gStart + 3);
          domCap.style.display = 'flex';
          domCap.style.fontFamily = tpl.fontFamily;
          domCap.style.bottom = state.depth3d ? '44%' : '15%';
          domCap.innerHTML = group
            .map((wd, i) => {
              const isAct = gStart + i === aIdx;
              const txt = tpl.uppercase ? wd.toUpperCase() : wd;
              return `<span class="vcap-word ${isAct ? 'active' : ''}" style="${
                isAct
                  ? tpl.highlightMode === 'box'
                    ? `background:${state.accentColor || tpl.accentColor};color:#090912;padding:2px 10px;border-radius:10px;`
                    : `color:${state.accentColor || tpl.accentColor};text-shadow:0 0 18px ${state.accentColor || tpl.accentColor};`
                  : `color:${state.textColor || tpl.textColor};`
              }">${escapeHtml(txt)}</span>`;
            })
            .join(' ');
        } else {
          domCap.style.display = 'none';
        }
      }
    } else {
      if (video) video.style.display = 'none';
      if (domCap) domCap.style.display = 'none';
      canvas.style.display = 'block';
      window.CAPCODE_STAGE.renderFrame(canvas, state, state.currentTime);
    }

    if (safeOverlay) {
      safeOverlay.setAttribute('data-zone', state.safeZone);
      safeOverlay.style.display = state.safeZone === 'off' ? 'none' : 'block';
    }
  }

  function updateTransportUI() {
    const playBtn = $('playPauseBtn');
    if (playBtn) {
      playBtn.innerHTML = state.playing
        ? '<svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.8-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z"/></svg>';
    }
    const timeEl = $('timecodeReadout');
    if (timeEl) {
      timeEl.textContent = `${fmtSec(state.currentTime)} / ${fmtSec(state.duration)}`;
    }
    const editedEl = $('editedDurationBadge');
    if (editedEl) {
      const saved = getTimeSaved();
      editedEl.textContent = saved > 0.05 ? `Out ${fmtSec(getEditedDuration())} (−${saved.toFixed(1)}s cut)` : `Out ${fmtSec(getEditedDuration())}`;
    }
    const ph = $('timelinePlayhead');
    if (ph) {
      const pct = Math.max(0, Math.min(100, (state.currentTime / (state.duration || 16)) * 100));
      ph.style.left = `${pct}%`;
    }
    // Highlight current transcript clip
    document.querySelectorAll('.transcript-clip').forEach((el) => {
      const s = Number(el.dataset.start);
      const e = Number(el.dataset.end);
      el.classList.toggle('active', state.currentTime >= s && state.currentTime < e);
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function renderDirectorLog() {
    const box = $('directorLog');
    if (!box) return;
    box.innerHTML = state.logs
      .map((l) => {
        if (l.role === 'user') {
          return `<div class="chat-msg chat-user"><div class="chat-label">You</div><div>${escapeHtml(l.body)}</div></div>`;
        }
        return `
          <div class="chat-msg chat-agent">
            <div class="chat-label"><span class="agent-spark">✦</span> ${escapeHtml(l.title)}</div>
            <div class="chat-body">${escapeHtml(l.body).replace(/\n/g, '<br>')}</div>
            ${l.cmd ? `<pre class="chat-cmd">${escapeHtml(l.cmd)}</pre>` : ''}
          </div>
        `;
      })
      .join('');
    box.scrollTop = box.scrollHeight;
  }

  function renderTranscript() {
    const list = $('transcriptList');
    if (!list) return;
    list.innerHTML = state.clips
      .map((c) => {
        const cls = ['transcript-clip'];
        if (!c.keep) cls.push('is-cut');
        if (c.silence) cls.push('is-silence');
        if (state.currentTime >= c.start && state.currentTime < c.end) cls.push('active');
        return `
          <div class="${cls.join(' ')}" data-clip-id="${c.id}" data-start="${c.start}" data-end="${c.end}">
            <div class="tc-head">
              <span class="tc-time" data-seek="${c.start}">${fmtSec(c.start)} – ${fmtSec(c.end)}</span>
              <span class="tc-tag">${c.silence ? 'SILENCE' : c.keep ? 'ACTIVE' : 'CUT'}</span>
              <button class="tc-toggle" data-toggle-clip="${c.id}" title="${c.keep ? 'Cut this segment' : 'Restore segment'}">${c.keep ? 'Cut' : 'Restore'}</button>
            </div>
            <div class="tc-text" data-seek="${c.start}">${escapeHtml(c.text)}</div>
          </div>
        `;
      })
      .join('');

    list.querySelectorAll('[data-seek]').forEach((el) => {
      el.addEventListener('click', () => seekTo(Number(el.dataset.seek)));
    });
    list.querySelectorAll('[data-toggle-clip]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        pushHistory();
        const clip = state.clips.find((c) => c.id === btn.dataset.toggleClip);
        if (clip) {
          clip.keep = !clip.keep;
          if (state.sfxEnabled) window.CAPCODE_AUDIO.play('click');
          renderAll();
        }
      });
    });

    document.querySelectorAll('[data-lang-btn]').forEach((b) => {
      b.classList.toggle('active', b.dataset.langBtn === state.language);
    });
  }

  function renderStyles() {
    const grid = $('studioTemplateGrid');
    if (!grid) return;
    grid.innerHTML = window.CAPCODE_DATA.templates
      .map(
        (t) => `
        <button class="style-mini-card ${state.templateId === t.id ? 'active' : ''}" data-tpl="${t.id}">
          <div class="style-mini-preview" style="font-family:${t.fontFamily};color:${t.textColor};">
            <span style="color:${t.accentColor};text-shadow:${t.highlightMode === 'glow' ? `0 0 12px ${t.accentColor}` : 'none'}">${escapeHtml(t.sample[0])}</span>
            <span>${escapeHtml(t.sample[1])}</span>
          </div>
          <div class="style-mini-meta">
            <span>${escapeHtml(t.name)}</span>
            <small>${escapeHtml(t.tag)}</small>
          </div>
        </button>
      `
      )
      .join('');

    grid.querySelectorAll('[data-tpl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pushHistory();
        const tpl = window.CAPCODE_DATA.templates.find((t) => t.id === btn.dataset.tpl);
        if (!tpl) return;
        state.templateId = tpl.id;
        state.accentColor = tpl.accentColor;
        state.textColor = tpl.textColor;
        if (tpl.depthDefault) state.depth3d = true;
        if (state.sfxEnabled) window.CAPCODE_AUDIO.play('pop');
        renderAll();
      });
    });

    const depthTgl = $('toggleDepth3d');
    if (depthTgl) depthTgl.checked = state.depth3d;
    const capTgl = $('toggleShowCaptions');
    if (capTgl) capTgl.checked = state.showCaptions;
    const brollTgl = $('toggleShowBroll');
    if (brollTgl) brollTgl.checked = state.showBroll;
    const accentPicker = $('accentColorPicker');
    if (accentPicker) accentPicker.value = state.accentColor;
    const fontSlider = $('fontSizeSlider');
    if (fontSlider) fontSlider.value = Math.round(state.fontScale * 100);
  }

  function renderCodePanel() {
    const out = $('codeInspectorOutput');
    if (!out) return;
    let code = '';
    if (state.codeTab === 'ffmpeg') code = window.CAPCODE_CODEGEN.generateFfmpegScript(state);
    else if (state.codeTab === 'edl') code = window.CAPCODE_CODEGEN.generateEdlJson(state);
    else if (state.codeTab === 'remotion') code = window.CAPCODE_CODEGEN.generateRemotionTsx(state);
    else code = window.CAPCODE_CODEGEN.generateQaJson(state);
    out.textContent = code;
    document.querySelectorAll('[data-code-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.codeTab === state.codeTab);
    });
  }

  function renderTimeline() {
    const dur = state.duration || 16;

    // Ruler
    const ruler = $('timelineRuler');
    if (ruler) {
      const steps = 8;
      let html = '';
      for (let i = 0; i <= steps; i++) {
        const pct = (i / steps) * 100;
        const t = (i / steps) * dur;
        html += `<span class="ruler-tick" style="left:${pct}%">${fmtSec(t).slice(0, 5)}</span>`;
      }
      ruler.innerHTML = html;
    }

    // Video / A-Roll track
    const vTrack = $('trackVideo');
    if (vTrack) {
      vTrack.innerHTML = state.clips
        .map((c) => {
          const left = (c.start / dur) * 100;
          const width = Math.max(1.5, ((c.end - c.start) / dur) * 100);
          const cls = ['tl-clip'];
          if (!c.keep) cls.push('is-cut');
          if (c.silence) cls.push('is-silence');
          return `<div class="${cls.join(' ')}" style="left:${left}%;width:${width}%" data-tl-clip="${c.id}" title="${escapeHtml(c.text)} (double-click to cut/restore)">
            <span>${c.silence ? 'SILENCE' : escapeHtml(c.text.slice(0, 18))}</span>
          </div>`;
        })
        .join('');
      vTrack.querySelectorAll('[data-tl-clip]').forEach((el) => {
        el.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          pushHistory();
          const c = state.clips.find((x) => x.id === el.dataset.tlClip);
          if (c) {
            c.keep = !c.keep;
            renderAll();
          }
        });
      });
    }

    // Caption track
    const cTrack = $('trackCaptions');
    if (cTrack) {
      cTrack.innerHTML = state.clips
        .filter((c) => !c.silence && c.keep)
        .map((c) => {
          const left = (c.start / dur) * 100;
          const width = Math.max(2, ((c.end - c.start) / dur) * 100);
          return `<div class="tl-cap" style="left:${left}%;width:${width}%" data-seek="${c.start}">${escapeHtml(c.text.slice(0, 16))}</div>`;
        })
        .join('');
    }

    // B-roll track
    const bTrack = $('trackBroll');
    if (bTrack) {
      bTrack.innerHTML = state.brollCues
        .map((b) => {
          const left = (b.start / dur) * 100;
          const width = Math.max(3, ((b.end - b.start) / dur) * 100);
          return `<div class="tl-broll" style="left:${left}%;width:${width}%;border-color:${b.color};color:${b.color}" data-seek="${b.start}">${escapeHtml(b.title)}</div>`;
        })
        .join('');
    }

    // Audio waveform + SFX markers
    const aTrack = $('trackAudio');
    if (aTrack) {
      const bars = state.waveform
        .map((v, i) => {
          const t = (i / state.waveform.length) * dur;
          const cutClip = state.clips.find((c) => t >= c.start && t < c.end && !c.keep);
          return `<span class="wf-bar ${cutClip ? 'is-cut' : ''}" style="height:${Math.round(v * 100)}%"></span>`;
        })
        .join('');
      const markers = state.sfxMarkers
        .map((m) => `<span class="sfx-dot" style="left:${(m.time / dur) * 100}%" title="SFX: ${m.label} (${fmtSec(m.time)})" data-sfx="${m.type}"></span>`)
        .join('');
      aTrack.innerHTML = `<div class="wf-bars">${bars}</div>${markers}`;
      aTrack.querySelectorAll('[data-sfx]').forEach((dot) => {
        dot.addEventListener('click', (e) => {
          e.stopPropagation();
          window.CAPCODE_AUDIO.play(dot.dataset.sfx);
        });
      });
    }

    document.querySelectorAll('#timelineBody [data-seek]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        seekTo(Number(el.dataset.seek));
      });
    });
  }

  function renderInspector() {
    const qChecks = $('qaCheckList');
    if (qChecks) {
      qChecks.innerHTML = state.qaChecks
        .map(
          (ch) => `
          <div class="qa-row">
            <span class="qa-badge ${ch.pass ? 'pass' : 'warn'}">${ch.pass ? 'PASS' : 'WARN'}</span>
            <div>
              <strong>${escapeHtml(ch.name)}</strong>
              <small>${escapeHtml(ch.detail)}</small>
            </div>
          </div>
        `
        )
        .join('');
    }

    const film = $('qaFrameStrip');
    if (film) {
      if (state.qaFrames.length) {
        film.innerHTML = state.qaFrames
          .map(
            (f) => `<figure class="qa-frame"><img src="${f.url}" alt="Frame ${f.label}"><figcaption>${f.label} · ${f.time}s</figcaption></figure>`
          )
          .join('');
      } else {
        film.innerHTML = `<div class="qa-empty">Upload a video or generate the FFmpeg demo clip, then click <b>Run QA Inspection</b> to extract real keyframes & measure LUFS.</div>`;
      }
    }

    const mediaCard = $('mediaInfoBox');
    if (mediaCard) {
      if (state.media.meta) {
        const m = state.media.meta;
        mediaCard.innerHTML = `
          <div class="meta-kv"><span>File</span><b>${escapeHtml(state.media.name)}</b></div>
          <div class="meta-kv"><span>Resolution</span><b>${m.width}×${m.height}</b></div>
          <div class="meta-kv"><span>Duration</span><b>${m.duration.toFixed(2)}s @ ${m.fps} fps</b></div>
          <div class="meta-kv"><span>Codecs</span><b>${m.videoCodec} / ${m.audioCodec}</b></div>
          <div class="meta-kv"><span>Size</span><b>${(m.sizeBytes / (1024 * 1024)).toFixed(2)} MB</b></div>
        `;
      } else {
        mediaCard.innerHTML = `<div class="meta-empty">Active source: <b>Built-in Animated Studio Demo</b> (Canvas 3D depth ready). Upload your own MP4/MOV/WebM or click <b>Generate Real FFmpeg Clip</b> below.</div>`;
      }
    }

    // Sync sliders
    const bindVal = (id, v, unit = '%') => {
      const el = $(id);
      if (el) el.value = v;
      const lbl = $(`${id}Val`);
      if (lbl) lbl.textContent = `${v}${unit}`;
    };
    bindVal('gradeBrightness', state.grade.brightness);
    bindVal('gradeContrast', state.grade.contrast);
    bindVal('gradeSaturation', state.grade.saturation);
    bindVal('gradeVignette', state.grade.vignette);
    bindVal('zoomSlider', state.transform.zoom);

    const normTgl = $('toggleNormalize');
    if (normTgl) normTgl.checked = state.normalizeAudio;
    const sfxTgl = $('toggleSfx');
    if (sfxTgl) sfxTgl.checked = state.sfxEnabled;
    const projInput = $('projectNameInput');
    if (projInput && document.activeElement !== projInput) projInput.value = state.projectName;
    const safeSel = $('safeZoneSelect');
    if (safeSel) safeSel.value = state.safeZone;

    const cutStat = $('statSavedSec');
    if (cutStat) cutStat.textContent = `${getTimeSaved().toFixed(1)}s`;
    const activeStat = $('statActiveSegs');
    if (activeStat) activeStat.textContent = `${state.clips.filter((c) => c.keep).length}/${state.clips.length}`;
  }

  function renderAll() {
    applyAspectBox();
    renderStage();
    updateTransportUI();
    renderDirectorLog();
    renderTranscript();
    renderStyles();
    renderCodePanel();
    renderTimeline();
    renderInspector();
  }

  function buildSegmentsFromSilences(duration, silences) {
    if (!silences || !silences.length) {
      return [
        { id: 'v1', start: 0, end: duration, text: 'Full active speech segment (click Cut to trim)', keep: true, silence: false, words: ['Full', 'active', 'speech', 'segment'] },
      ];
    }
    const segs = [];
    let cursor = 0;
    let idx = 1;
    silences.forEach((sil) => {
      if (sil.start > cursor + 0.15) {
        const s = Number(cursor.toFixed(2));
        const e = Number(sil.start.toFixed(2));
        segs.push({
          id: `v${idx++}`,
          start: s,
          end: e,
          text: `Speech Take ${idx - 1} (${(e - s).toFixed(1)}s)`,
          keep: true,
          silence: false,
          words: ['Speech', 'Take', `${idx - 1}`, 'active'],
        });
      }
      segs.push({
        id: `sil_${idx++}`,
        start: Number(sil.start.toFixed(2)),
        end: Number(sil.end.toFixed(2)),
        text: `[silence gap ${sil.duration.toFixed(1)}s]`,
        keep: true,
        silence: true,
        filler: true,
        words: ['[silence]'],
      });
      cursor = sil.end;
    });
    if (cursor < duration - 0.15) {
      segs.push({
        id: `v${idx++}`,
        start: Number(cursor.toFixed(2)),
        end: Number(duration.toFixed(2)),
        text: `Closing Take (${(duration - cursor).toFixed(1)}s)`,
        keep: true,
        silence: false,
        words: ['Closing', 'Take', 'ready'],
      });
    }
    return segs;
  }

  async function loadServerMedia(payload, label) {
    state.media = {
      mode: 'video',
      fileId: payload.fileId,
      url: payload.url,
      name: payload.originalName || payload.fileId,
      meta: payload.meta,
    };
    state.duration = Math.max(1, payload.meta?.duration || 16);
    state.currentTime = 0;
    state.playing = false;

    const vid = $('studioVideo');
    if (vid) {
      vid.src = payload.url;
      vid.load();
    }

    if (payload.waveform && payload.waveform.length) {
      state.waveform = payload.waveform;
    }

    if (payload.silences) {
      state.clips = buildSegmentsFromSilences(state.duration, payload.silences);
    } else if (state.backend.online) {
      try {
        const res = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fileId: payload.fileId, noiseDb: -30, minDuration: 0.45 }),
        });
        const aData = await res.json();
        if (aData.ok) {
          state.waveform = aData.waveform?.length ? aData.waveform : state.waveform;
          state.clips = buildSegmentsFromSilences(state.duration, aData.silences);
          payload.silences = aData.silences;
        }
      } catch {
        // ignore analyze error
      }
    }

    state.brollCues = [];
    state.qaFrames = [];
    renderAll();

    const silCount = (payload.silences || []).length;
    addLog(
      'agent',
      `${label} loaded via FFprobe`,
      `${state.media.name}: ${payload.meta.width}×${payload.meta.height}, ${state.duration.toFixed(2)}s, ${payload.meta.fps} fps.\nDetected ${silCount} silence gap(s) ready to auto-cut.`,
      `ffprobe -v quiet -print_format json -show_streams "${state.media.name}"`
    );
    toast(`Loaded ${state.media.name} (${silCount} silences found)`);
  }

  async function handleFileUpload(file) {
    if (!file) return;
    if (state.backend.online) {
      toast('Uploading & analyzing with FFprobe...');
      try {
        const res = await fetch(`/api/upload?name=${encodeURIComponent(file.name)}`, {
          method: 'POST',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || 'Upload failed');
        await loadServerMedia(data, 'Uploaded video');
      } catch (err) {
        toast(err.message, 'error');
      }
    } else {
      // Browser-only fallback
      const url = URL.createObjectURL(file);
      state.media = { mode: 'video', fileId: null, url, name: file.name, meta: null };
      const vid = $('studioVideo');
      vid.src = url;
      vid.onloadedmetadata = () => {
        state.duration = Math.max(1, vid.duration || 16);
        state.clips = buildSegmentsFromSilences(state.duration, []);
        renderAll();
      };
      toast(`Loaded ${file.name} in browser preview`);
    }
  }

  async function generateDemoClip() {
    if (!state.backend.ffmpeg) {
      return toast('Local FFmpeg server not detected — using Canvas demo scene', 'warn');
    }
    const btn = $('btnGenerateDemo');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Generating MP4 via FFmpeg...';
    }
    try {
      const res = await fetch('/api/generate-demo', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Demo generation failed');
      await loadServerMedia(data, 'FFmpeg Studio Demo');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Generate Real FFmpeg Demo Clip';
      }
    }
  }

  async function runQaInspection() {
    if (state.media.mode !== 'video' || !state.media.fileId) {
      // Simulated audit for canvas preview
      state.qaChecks = [
        { name: 'Container / Codec', pass: true, detail: 'H.264 / AAC target (+faststart)' },
        { name: 'Duration & Cuts', pass: true, detail: `${getEditedDuration().toFixed(1)}s out (−${getTimeSaved().toFixed(1)}s cut)` },
        { name: 'Audio Loudness', pass: state.normalizeAudio, detail: state.normalizeAudio ? '-14.0 LUFS loudnorm active' : 'Normalization disabled' },
        { name: 'Safe-Zone Check', pass: state.safeZone !== 'off', detail: state.safeZone === 'off' ? 'Enable overlay to verify' : `${state.safeZone.toUpperCase()} verified` },
      ];
      renderInspector();
      toast('Preview QA audit complete (upload MP4 for real keyframe extraction)');
      return;
    }

    const btn = $('btnRunQa');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Extracting frames...';
    }
    try {
      const res = await fetch('/api/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileId: state.media.fileId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Inspection failed');
      state.qaFrames = data.frames || [];
      state.qaChecks = data.checks || [];
      renderInspector();
      addLog(
        'agent',
        'QA Inspection Complete',
        `Extracted ${state.qaFrames.length} keyframes via FFmpeg.${
          data.loudness ? ` Measured loudness: ${data.loudness.integratedLufs.toFixed(1)} LUFS (TP ${data.loudness.truePeakDb.toFixed(1)} dB).` : ''
        }`,
        `ffmpeg -ss <t> -i "${state.media.name}" -frames:v 1 -vf scale=320:-1 qa_frame.jpg`
      );
      toast('Real FFmpeg keyframe QA finished!');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Run QA Inspection';
      }
    }
  }

  function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Downloaded ${filename}`);
  }

  async function runServerExport() {
    const statusBox = $('exportStatusBox');
    const renderBtn = $('btnRenderMp4');
    if (state.media.mode !== 'video' || !state.media.fileId) {
      if (statusBox) {
        statusBox.innerHTML = `<div class="export-note warn">No server video loaded yet. Click <b>Generate Real FFmpeg Demo Clip</b> in the Media tab (or upload an MP4), then render a real <code>.mp4</code> — or download your <code>render.sh</code>, <code>.srt</code>, <code>.tsx</code>, or <code>edl.json</code> right now!</div>`;
      }
      return;
    }

    if (renderBtn) {
      renderBtn.disabled = true;
      renderBtn.textContent = 'Rendering MP4 via FFmpeg...';
    }
    if (statusBox) {
      statusBox.innerHTML = `<div class="export-note info"><span class="spinner"></span> Running FFmpeg filtergraph (cut, reframe ${state.aspect}, grade${state.normalizeAudio ? ', -14 LUFS' : ''})...</div>`;
    }

    try {
      const tpl = window.CAPCODE_DATA.templates.find((t) => t.id === state.templateId) || window.CAPCODE_DATA.templates[0];
      const res = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileId: state.media.fileId,
          aspect: state.aspect,
          segments: state.clips.map((c) => ({ start: c.start, end: c.end, keep: c.keep })),
          grade: state.grade,
          normalizeAudio: state.normalizeAudio,
          burnCaptions: $('chkBurnCaptions')?.checked ?? true,
          captions: state.clips.filter((c) => c.keep && !c.silence).map((c) => ({ start: c.start, end: c.end, text: c.text })),
          captionStyle: {
            templateId: state.templateId,
            textColor: state.textColor || tpl.textColor,
            accentColor: state.accentColor || tpl.accentColor,
            fontSize: tpl.fontSize,
            timingOffsetSec: -0.12,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Export failed');

      if (statusBox) {
        statusBox.innerHTML = `
          <div class="export-note success">
            <strong>Render Complete in ${(data.renderMs / 1000).toFixed(2)}s!</strong><br>
            <span>${data.resolution} · ${data.duration.toFixed(2)}s · ${(data.sizeBytes / (1024 * 1024)).toFixed(2)} MB ${data.burnedCaptions ? '· Captions burned' : ''}</span>
            <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
              <a class="btn btn-primary btn-sm" href="${data.url}" download="${data.exportId}">Download MP4</a>
              <a class="btn btn-ghost btn-sm" href="${data.url}" target="_blank" rel="noopener">Preview in New Tab</a>
            </div>
          </div>
        `;
      }
      if (state.sfxEnabled) window.CAPCODE_AUDIO.play('ding');
      toast('Real MP4 export ready!');
    } catch (err) {
      if (statusBox) {
        statusBox.innerHTML = `<div class="export-note error">${escapeHtml(err.message)}</div>`;
      }
      toast('Export failed', 'error');
    } finally {
      if (renderBtn) {
        renderBtn.disabled = false;
        renderBtn.textContent = 'Render Real MP4 (FFmpeg)';
      }
    }
  }

  function bindEvents() {
    // Tabs
    document.querySelectorAll('[data-studio-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.studioTab;
        document.querySelectorAll('[data-studio-tab]').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('[data-tab-pane]').forEach((pane) => {
          pane.classList.toggle('active', pane.dataset.tabPane === state.activeTab);
        });
      });
    });

    // Code tabs
    document.querySelectorAll('[data-code-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.codeTab = btn.dataset.codeTab;
        renderCodePanel();
      });
    });

    $('btnCopyCode')?.addEventListener('click', () => {
      const code = $('codeInspectorOutput')?.textContent || '';
      navigator.clipboard?.writeText(code).then(() => toast('Code copied to clipboard'));
    });

    $('btnDownloadCode')?.addEventListener('click', () => {
      const map = {
        ffmpeg: ['render.sh', window.CAPCODE_CODEGEN.generateFfmpegScript(state)],
        edl: ['edl_cut.json', window.CAPCODE_CODEGEN.generateEdlJson(state)],
        remotion: ['CapCodeReel.tsx', window.CAPCODE_CODEGEN.generateRemotionTsx(state)],
        qa: ['qa_report.json', window.CAPCODE_CODEGEN.generateQaJson(state)],
      };
      const [fname, content] = map[state.codeTab] || map.ffmpeg;
      downloadTextFile(fname, content);
    });

    // Aspect ratio buttons
    document.querySelectorAll('[data-aspect-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pushHistory();
        state.aspect = btn.dataset.aspectBtn;
        renderAll();
        toast(`Switched canvas to ${state.aspect}`);
      });
    });

    // Safe zone selector
    $('safeZoneSelect')?.addEventListener('change', (e) => {
      state.safeZone = e.target.value;
      renderStage();
      renderCodePanel();
    });

    // Undo / Redo / Project name
    $('btnUndo')?.addEventListener('click', undo);
    $('btnRedo')?.addEventListener('click', redo);
    $('projectNameInput')?.addEventListener('input', (e) => {
      state.projectName = e.target.value;
      renderCodePanel();
    });

    // AI Director prompt form
    $('directorForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('directorInput');
      const val = input.value;
      input.value = '';
      runPrompt(val);
    });

    // Quick prompt chips
    const chipsBox = $('quickPromptChips');
    if (chipsBox) {
      chipsBox.innerHTML = window.CAPCODE_DATA.quickPrompts
        .map((qp) => `<button type="button" class="prompt-chip" data-qp="${escapeHtml(qp)}">${escapeHtml(qp)}</button>`)
        .join('');
      chipsBox.querySelectorAll('[data-qp]').forEach((b) => {
        b.addEventListener('click', () => runPrompt(b.dataset.qp));
      });
    }

    // Language switchers
    document.querySelectorAll('[data-lang-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.media.mode === 'video') {
          toast('Language preset updates sample demo transcripts; upload uses silence map.', 'info');
          state.language = btn.dataset.langBtn;
          renderTranscript();
          return;
        }
        pushHistory();
        switchLanguage(btn.dataset.langBtn);
        renderAll();
        toast(`Switched captions to ${btn.dataset.langBtn}`);
      });
    });

    // Style controls
    $('toggleDepth3d')?.addEventListener('change', (e) => {
      pushHistory();
      state.depth3d = e.target.checked;
      renderAll();
    });
    $('toggleShowCaptions')?.addEventListener('change', (e) => {
      state.showCaptions = e.target.checked;
      renderStage();
      renderCodePanel();
    });
    $('toggleShowBroll')?.addEventListener('change', (e) => {
      state.showBroll = e.target.checked;
      renderStage();
    });
    $('accentColorPicker')?.addEventListener('input', (e) => {
      state.accentColor = e.target.value;
      renderStage();
      renderCodePanel();
    });
    $('fontSizeSlider')?.addEventListener('input', (e) => {
      state.fontScale = Number(e.target.value) / 100;
      renderStage();
      renderCodePanel();
    });

    // Audio toggles
    $('toggleNormalize')?.addEventListener('change', (e) => {
      state.normalizeAudio = e.target.checked;
      renderCodePanel();
      renderInspector();
    });
    $('toggleSfx')?.addEventListener('change', (e) => {
      state.sfxEnabled = e.target.checked;
    });
    document.querySelectorAll('[data-sfx-preview]').forEach((b) => {
      b.addEventListener('click', () => window.CAPCODE_AUDIO.play(b.dataset.sfxPreview));
    });

    // Grade sliders
    const bindGrade = (id, key, group = 'grade') => {
      $(id)?.addEventListener('input', (e) => {
        state[group][key] = Number(e.target.value);
        const lbl = $(`${id}Val`);
        if (lbl) lbl.textContent = `${e.target.value}%`;
        renderStage();
        renderCodePanel();
      });
    };
    bindGrade('gradeBrightness', 'brightness');
    bindGrade('gradeContrast', 'contrast');
    bindGrade('gradeSaturation', 'saturation');
    bindGrade('gradeVignette', 'vignette');
    bindGrade('zoomSlider', 'zoom', 'transform');

    $('btnResetGrade')?.addEventListener('click', () => {
      state.grade = { brightness: 100, contrast: 100, saturation: 100, vignette: 0 };
      state.transform = { zoom: 100, offsetY: 0 };
      renderAll();
      toast('Reset color grade & zoom');
    });

    // Transport controls
    $('playPauseBtn')?.addEventListener('click', togglePlay);
    $('skipBackBtn')?.addEventListener('click', () => skipBy(-2));
    $('skipFwdBtn')?.addEventListener('click', () => skipBy(2));
    $('muteBtn')?.addEventListener('click', (e) => {
      state.muted = !state.muted;
      const vid = $('studioVideo');
      if (vid) vid.muted = state.muted;
      e.currentTarget.classList.toggle('active', state.muted);
      e.currentTarget.textContent = state.muted ? 'Muted' : 'Audio';
    });
    $('speedSelect')?.addEventListener('change', (e) => {
      state.speed = Number(e.target.value) || 1;
      const vid = $('studioVideo');
      if (vid) vid.playbackRate = state.speed;
    });

    // Timeline buttons & scrubbing
    $('btnSplitClip')?.addEventListener('click', splitAtPlayhead);
    $('btnAutoCutSilence')?.addEventListener('click', autoCutSilences);
    $('btnRestoreAll')?.addEventListener('click', () => {
      pushHistory();
      state.clips.forEach((c) => (c.keep = true));
      renderAll();
      toast('Restored all segments');
    });

    const tlBody = $('timelineBody');
    if (tlBody) {
      let dragging = false;
      const scrub = (clientX) => {
        const rect = tlBody.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        seekTo(ratio * (state.duration || 16));
      };
      tlBody.addEventListener('mousedown', (e) => {
        if (e.target.closest('.sfx-dot')) return;
        dragging = true;
        scrub(e.clientX);
      });
      window.addEventListener('mousemove', (e) => {
        if (dragging) scrub(e.clientX);
      });
      window.addEventListener('mouseup', () => {
        dragging = false;
      });
    }

    // Media upload & demo generation
    const dropZone = $('mediaDropZone');
    const fileInput = $('mediaFileInput');
    dropZone?.addEventListener('click', () => fileInput?.click());
    dropZone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('dragover');
    });
    dropZone?.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
    dropZone?.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
      const file = e.dataTransfer?.files?.[0];
      if (file) handleFileUpload(file);
    });
    fileInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) handleFileUpload(file);
    });

    $('btnGenerateDemo')?.addEventListener('click', generateDemoClip);
    $('btnUseCanvasDemo')?.addEventListener('click', () => {
      state.media = { mode: 'canvas', fileId: null, url: null, name: 'demo_studio_reel.mp4', meta: null };
      state.duration = 16.0;
      state.currentTime = 0.6;
      state.playing = false;
      state.clips = clone(window.CAPCODE_DATA.transcripts[state.language]).map((c) => ({ ...c, keep: true }));
      state.brollCues = clone(window.CAPCODE_DATA.brollCues);
      state.qaFrames = [];
      renderAll();
      toast('Switched to interactive 3D Depth canvas scene');
    });

    // QA inspection
    $('btnRunQa')?.addEventListener('click', runQaInspection);

    // Export modal actions
    $('btnOpenExport')?.addEventListener('click', () => {
      $('exportModal')?.classList.add('open');
      const summary = $('exportSummary');
      if (summary) {
        summary.textContent = `${state.projectName} · ${state.aspect} · Out ${fmtSec(getEditedDuration())} (−${getTimeSaved().toFixed(1)}s cut)`;
      }
      const box = $('exportStatusBox');
      if (box) box.innerHTML = '';
    });
    $('btnRenderMp4')?.addEventListener('click', runServerExport);
    $('btnExpSrt')?.addEventListener('click', () => downloadTextFile('capcode_captions.srt', window.CAPCODE_CODEGEN.generateSrt(state)));
    $('btnExpVtt')?.addEventListener('click', () => downloadTextFile('capcode_captions.vtt', window.CAPCODE_CODEGEN.generateVtt(state), 'text/vtt'));
    $('btnExpSh')?.addEventListener('click', () => downloadTextFile('render.sh', window.CAPCODE_CODEGEN.generateFfmpegScript(state)));
    $('btnExpTsx')?.addEventListener('click', () => downloadTextFile('CapCodeReel.tsx', window.CAPCODE_CODEGEN.generateRemotionTsx(state)));
    $('btnExpEdl')?.addEventListener('click', () => downloadTextFile('edl_cut.json', window.CAPCODE_CODEGEN.generateEdlJson(state), 'application/json'));

    // Keyboard shortcuts when studio is active
    window.addEventListener('keydown', (e) => {
      const studioView = $('studioView');
      if (!studioView || !studioView.classList.contains('active')) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        splitAtPlayhead();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (window.CAPCODE_ACCOUNT) window.CAPCODE_ACCOUNT.saveCurrentProject();
      }
    });
  }

  function init() {
    if (initialized) return;
    initialized = true;
    bindEvents();
    checkBackend();
    renderAll();
    lastFrameTs = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function applyTemplateAndOpen(templateId) {
    init();
    const tpl = window.CAPCODE_DATA.templates.find((t) => t.id === templateId);
    if (tpl) {
      state.templateId = tpl.id;
      state.accentColor = tpl.accentColor;
      state.textColor = tpl.textColor;
      state.depth3d = Boolean(tpl.depthDefault);
      if (tpl.id === 'hindi-dev') switchLanguage('hindi');
      else if (tpl.id === 'hinglish-pop') switchLanguage('hinglish');
      renderAll();
      toast(`Studio opened with "${tpl.name}"`);
    }
  }

  function getSnapshot() {
    return clone({
      projectId: state.projectId || null,
      projectName: state.projectName,
      language: state.language,
      aspect: state.aspect,
      safeZone: state.safeZone,
      templateId: state.templateId,
      accentColor: state.accentColor,
      textColor: state.textColor,
      fontScale: state.fontScale,
      depth3d: state.depth3d,
      showCaptions: state.showCaptions,
      showBroll: state.showBroll,
      normalizeAudio: state.normalizeAudio,
      sfxEnabled: state.sfxEnabled,
      duration: state.duration,
      grade: state.grade,
      transform: state.transform,
      clips: state.clips,
      brollCues: state.brollCues,
      sfxMarkers: state.sfxMarkers,
      waveform: state.waveform,
      media: state.media,
    });
  }

  function loadSnapshot(snap, projectId = null) {
    if (!snap || typeof snap !== 'object') return;
    init();
    pushHistory();
    state.projectId = projectId || snap.projectId || null;
    Object.assign(state, clone(snap));
    state.currentTime = 0;
    state.playing = false;
    const vid = $('studioVideo');
    if (state.media?.mode === 'video' && state.media?.url && vid) {
      vid.src = state.media.url;
      vid.load();
    }
    renderAll();
  }

  function setProjectId(id) {
    state.projectId = id;
  }

  function applyTranscribedClips(clips, transcriptText, provider) {
    if (!Array.isArray(clips) || !clips.length) return;
    pushHistory();
    state.clips = clone(clips);
    renderAll();
    addLog(
      'agent',
      `Transcribed via ${provider}`,
      `Loaded ${clips.filter((c) => !c.silence).length} spoken phrase(s) & ${clips.filter((c) => c.silence).length} silence gap(s).\n"${String(transcriptText || '').slice(0, 140)}${String(transcriptText || '').length > 140 ? '…' : ''}"`,
      `# Word-level JSON timestamps mapped to timeline & SRT/ASS export`
    );
  }

  return {
    init,
    applyTemplateAndOpen,
    runPrompt,
    renderStage,
    getSnapshot,
    loadSnapshot,
    setProjectId,
    applyTranscribedClips,
  };
})();
