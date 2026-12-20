'use strict';

window.CAPCODE_EASY = (() => {
  const $ = (id) => document.getElementById(id);

  let mode = 'easy'; // easy | pro
  let clips = []; // Array of { fileId, url, originalName, meta, silences, label? }
  let selectedAspect = '9:16';
  let selectedLang = 'hinglish';
  let selectedTemplate = 'hinglish-gold';
  let selectedVType = 'broll'; // broll | talking
  let selectedLook = 'luxury-auto';
  let selectedQuality = /onrender\.com|railway\.app|fly\.dev/i.test(location.hostname) ? '720p' : '1080p';
  let selectedTransition = 'luxury-reel';
  let selectedMusic = 'none';
  let customMusicFileId = null;
  let customMusicName = '';
  let musicVolume = 0.28;

  async function safeJsonFetch(url, opts = {}) {
    const res = await fetch(url, opts);
    const text = await res.text();
    let data = {};
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(
          res.status >= 500
            ? `Server busy/timeout (${res.status}). Try 720p Fast or fewer/shorter clips on free hosting.`
            : `Unexpected response (${res.status}): ${text.slice(0, 120)}`
        );
      }
    } else if (!res.ok) {
      throw new Error(`Server returned empty error (${res.status}). Try 720p Fast or shorter clips.`);
    }
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }
  let selectedSpeed = 1.0;
  let timingOffsetSec = -0.12;
  let lastEditedCaptions = [];
  let lastAutoNote = '';
  let lastTransitions = [];

  function toast(msg, type = 'info') {
    if (window.CAPCODE_TOAST) window.CAPCODE_TOAST(msg, type);
  }

  function escHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function setMode(nextMode) {
    mode = nextMode === 'pro' ? 'pro' : 'easy';
    const studioView = $('studioView');
    if (studioView) {
      studioView.classList.toggle('mode-easy', mode === 'easy');
      studioView.classList.toggle('mode-pro', mode === 'pro');
    }
    $('btnModeEasy')?.classList.toggle('active', mode === 'easy');
    $('btnModePro')?.classList.toggle('active', mode === 'pro');
    $('easyStudioPane')?.classList.toggle('active', mode === 'easy');
    if (mode === 'pro') {
      window.CAPCODE_STUDIO?.init();
    }
  }

  function setProgress(stepIdx, labelOverride) {
    const ids = ['easyStepProbe', 'easyStepSilence', 'easyStepCaption', 'easyStepRender', 'easyStepDone'];
    const labels = [
      'Raw clips check aur silence cut ho raha hai...',
      'Smooth xfade transitions & speed apply ho raha hai...',
      'AI final video sun kar synced captions likh raha hai...',
      'Color look, hook banner, progress bar & Studio Voice render...',
      'Viral Reel MP4 ready!',
    ];
    const box = $('easyProgressBox');
    if (box) box.style.display = 'grid';

    ids.forEach((id, i) => {
      const el = $(id);
      if (!el) return;
      const text = i === stepIdx && labelOverride ? labelOverride : labels[i];
      if (i < stepIdx) {
        el.className = 'ep-item done';
        el.textContent = `✓ ${labels[i]}`;
      } else if (i === stepIdx) {
        el.className = stepIdx === 4 ? 'ep-item done' : 'ep-item active';
        el.textContent = stepIdx === 4 ? `✓ ${text}` : `⏳ ${text}`;
      } else {
        el.className = 'ep-item';
        el.textContent = `○ ${labels[i]}`;
      }
    });
  }

  function formatSync(val) {
    const n = Number(val) || 0;
    if (Math.abs(n) < 0.005) return '0.00s';
    return `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(2)}s`;
  }

  function setActiveSeg(attr, val) {
    document.querySelectorAll(`[${attr}]`).forEach((b) => {
      const bv = b.getAttribute(attr);
      b.classList.toggle('active', String(bv) === String(val));
    });
  }

  function setAspect(aspect) {
    selectedAspect = aspect;
    setActiveSeg('data-easy-aspect', aspect);
  }

  function setLook(look) {
    selectedLook = look;
    setActiveSeg('data-easy-look', look);
  }

  function setQuality(q) {
    selectedQuality = q;
    setActiveSeg('data-easy-quality', q);
  }

  function setTransition(t) {
    selectedTransition = t;
    setActiveSeg('data-easy-trans', t);
  }

  function setMusic(m) {
    selectedMusic = m;
    setActiveSeg('data-easy-music', m);
  }

  function setMusicVolume(pct) {
    const clamped = Math.max(8, Math.min(50, Number(pct) || 24));
    musicVolume = clamped / 100;
    if ($('easyMusicVolSlider')) $('easyMusicVolSlider').value = String(clamped);
    if ($('easyMusicVolVal')) $('easyMusicVolVal').textContent = `${clamped}%`;
  }

  async function uploadCustomSong(file) {
    if (!file) return;
    toast(`Uploading song "${file.name}"...`);
    try {
      const res = await fetch(`/api/audio/upload?name=${encodeURIComponent(file.name)}`, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'audio/mpeg' },
        body: file,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Song upload failed');
      customMusicFileId = data.fileId;
      customMusicName = data.originalName;
      const chip = $('easyCustomSongName');
      if (chip) {
        chip.style.display = 'flex';
        chip.innerHTML = `<span>🎵 ${escHtml(customMusicName)}</span><button type="button" id="easyClearSong">✕</button>`;
        $('easyClearSong')?.addEventListener('click', () => {
          customMusicFileId = null;
          customMusicName = '';
          chip.style.display = 'none';
          setMusic('auto');
        });
      }
      document.querySelectorAll('[data-easy-music]').forEach((b) => b.classList.remove('active'));
      toast(`Custom viral song loaded: ${customMusicName}`);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function setSpeed(sp) {
    selectedSpeed = Math.max(0.8, Math.min(1.4, Number(sp) || 1));
    document.querySelectorAll('[data-easy-speed]').forEach((b) => {
      b.classList.toggle('active', Math.abs(Number(b.dataset.easySpeed) - selectedSpeed) < 0.04);
    });
  }

  function setLang(lang) {
    selectedLang = lang;
    setActiveSeg('data-easy-lang', lang);
  }

  function setTemplate(tplId) {
    selectedTemplate = tplId;
    document.querySelectorAll('[data-easy-tpl]').forEach((c) => {
      c.classList.toggle('active', c.dataset.easyTpl === tplId);
    });
  }

  function setTimingOffset(val) {
    timingOffsetSec = Math.max(-0.5, Math.min(0.5, Number(val) || 0));
    const slider = $('easyTimingSlider');
    const lbl = $('easyTimingVal');
    if (slider) slider.value = timingOffsetSec.toFixed(2);
    if (lbl) lbl.textContent = formatSync(timingOffsetSec);
    document.querySelectorAll('[data-easy-sync]').forEach((b) => {
      b.classList.toggle('active', Math.abs(Number(b.dataset.easySync) - timingOffsetSec) <= 0.04);
    });
  }

  function renderClipQueue() {
    const queue = $('easyClipQueue');
    const box = $('easySourceBox');
    const vid = $('easySourceVideo');
    const metaEl = $('easySourceMeta');

    if (!clips.length) {
      if (queue) queue.style.display = 'none';
      if (box) box.style.display = 'none';
      return;
    }

    const totalDur = clips.reduce((s, c) => s + Number(c.meta?.duration || 0), 0);
    if (queue) {
      queue.style.display = 'grid';
      queue.innerHTML = `
        <div class="ecq-head">
          <span>${clips.length} Raw Clip${clips.length > 1 ? 's' : ''} (${totalDur.toFixed(1)}s total)</span>
          <button type="button" class="mini-btn" id="easyClearClips">Clear</button>
        </div>
        ${clips
          .map(
            (c, i) => `
          <div class="ecq-row">
            <span class="ecq-num">${i + 1}</span>
            <div class="ecq-info">
              <strong>${escHtml(c.label || c.originalName)}</strong>
              <small>${c.meta?.width || 0}×${c.meta?.height || 0} · ${(c.meta?.duration || 0).toFixed(1)}s${
                c.silences?.length ? ` · ${c.silences.length} gaps` : ''
              }</small>
            </div>
            <div class="ecq-btns">
              <button type="button" data-clip-up="${i}" ${i === 0 ? 'disabled' : ''} title="Move Up">↑</button>
              <button type="button" data-clip-dn="${i}" ${i === clips.length - 1 ? 'disabled' : ''} title="Move Down">↓</button>
              <button type="button" data-clip-rm="${i}" title="Remove">✕</button>
            </div>
          </div>
        `
          )
          .join('')}
      `;

      $('easyClearClips')?.addEventListener('click', () => {
        clips = [];
        renderClipQueue();
      });
      queue.querySelectorAll('[data-clip-up]').forEach((b) => {
        b.addEventListener('click', () => {
          const i = Number(b.dataset.clipUp);
          if (i > 0) {
            [clips[i - 1], clips[i]] = [clips[i], clips[i - 1]];
            renderClipQueue();
          }
        });
      });
      queue.querySelectorAll('[data-clip-dn]').forEach((b) => {
        b.addEventListener('click', () => {
          const i = Number(b.dataset.clipDn);
          if (i < clips.length - 1) {
            [clips[i], clips[i + 1]] = [clips[i + 1], clips[i]];
            renderClipQueue();
          }
        });
      });
      queue.querySelectorAll('[data-clip-rm]').forEach((b) => {
        b.addEventListener('click', () => {
          clips.splice(Number(b.dataset.clipRm), 1);
          renderClipQueue();
        });
      });
    }

    // Show preview of first clip
    const first = clips[0];
    if (box) box.style.display = 'block';
    if (vid && vid.dataset.srcId !== first.fileId) {
      vid.dataset.srcId = first.fileId;
      vid.src = first.url;
      vid.load();
    }
    if (metaEl) {
      metaEl.textContent =
        clips.length > 1
          ? `Previewing Clip #1 · Total ${clips.length} clips → auto xfade transitions`
          : `${first.originalName} · ${first.meta?.width}×${first.meta?.height} · ${(first.meta?.duration || 0).toFixed(1)}s`;
    }
  }

  async function loadDemoSingle() {
    const btn = $('easyDemoBtn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Loading...';
    }
    try {
      const res = await fetch('/api/generate-demo', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Demo generate failed');
      clips = [data];
      renderClipQueue();
      toast('Demo video loaded!');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '1 Demo Video';
      }
    }
  }

  async function loadDemoClipPack() {
    const btn = $('easyClipPackBtn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Generating 3 clips...';
    }
    try {
      const res = await fetch('/api/generate-clip-pack', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Clip pack failed');
      clips = data.clips || [];
      renderClipQueue();
      toast('3 Raw Clips ready! Ab "Build Viral Reel" dabao.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '⚡ 3 Demo Clips';
      }
    }
  }

  function uploadSingleXhr(file, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/upload?name=${encodeURIComponent(file.name)}`);
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.timeout = 180000;
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && onProgress) {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300 && data.ok) resolve(data);
          else reject(new Error(data.error || `Upload failed (${xhr.status})`));
        } catch {
          reject(new Error(`Server error (${xhr.status}) during upload.`));
        }
      };
      xhr.onerror = () => {
        const isTunnel = /lhr\.life|localhost\.run|trycloudflare/i.test(location.hostname);
        reject(
          new Error(
            isTunnel
              ? 'Free tunnel ne upload slow/drop kar diya. Same phone par fast upload ke liye http://127.0.0.1:3456 kholo!'
              : 'Network connection lost while uploading. Please try again.'
          )
        );
      };
      xhr.ontimeout = () => reject(new Error('Upload timed out — try a smaller clip or use http://127.0.0.1:3456.'));
      xhr.send(file);
    });
  }

  async function uploadFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const drop = $('easyDropZone');
    const titleEl = drop?.querySelector('strong');
    const origTitle = titleEl?.textContent || 'Tap karke 1 ya multiple Raw Clips upload karo';
    if (drop) drop.classList.add('loading');

    try {
      for (let idx = 0; idx < files.length; idx++) {
        const file = files[idx];
        const data = await uploadSingleXhr(file, (pct) => {
          if (titleEl) titleEl.textContent = `Uploading (${idx + 1}/${files.length}): ${pct}%`;
        });

        let silences = [];
        try {
          const aRes = await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileId: data.fileId, noiseDb: -30, minDuration: 0.45 }),
          });
          const aData = await aRes.json();
          if (aData.ok) silences = aData.silences || [];
        } catch {
          // non-fatal — silence scan runs again during reel build
        }
        clips.push({ ...data, silences });
      }
      renderClipQueue();
      toast(`${files.length} raw clip${files.length > 1 ? 's' : ''} queue mein add ho gaye!`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      if (titleEl) titleEl.textContent = origTitle;
      if (drop) drop.classList.remove('loading');
    }
  }

  function applyPlan(plan = {}) {
    if (plan.aspect) setAspect(plan.aspect);
    if (plan.quality) setQuality(plan.quality);
    if (plan.templateId) setTemplate(plan.templateId);
    if (plan.transition) setTransition(plan.transition);
    if (plan.musicPreset) setMusic(plan.musicPreset);
    if (Number.isFinite(plan.musicVolume)) setMusicVolume(Math.round(plan.musicVolume * 100));
    if (typeof plan.musicDucking === 'boolean' && $('easyMusicDuck')) $('easyMusicDuck').checked = plan.musicDucking;
    if (typeof plan.autoSfx === 'boolean' && $('easyAutoSfx')) $('easyAutoSfx').checked = plan.autoSfx;
    if (plan.colorLook) {
      setLook(plan.colorLook);
      if ($('easyCineColor')) $('easyCineColor').checked = plan.colorLook !== 'none';
    }
    if (plan.language) setLang(plan.language);
    if (typeof plan.cutSilence === 'boolean' && $('easyCutSilence')) $('easyCutSilence').checked = plan.cutSilence;
    if (typeof plan.punchZoom === 'boolean' && $('easyPunchZoom')) $('easyPunchZoom').checked = plan.punchZoom;
    if (typeof plan.progressBar === 'boolean' && $('easyProgressBar')) $('easyProgressBar').checked = plan.progressBar;
    if (typeof plan.voiceEnhance === 'boolean' && $('easyBoostAudio')) $('easyBoostAudio').checked = plan.voiceEnhance;
    if (typeof plan.burnCaptions === 'boolean' && $('easyBurnHook')) $('easyBurnHook').checked = plan.burnCaptions;
    if (Number.isFinite(plan.speed)) setSpeed(plan.speed);
    if (Number.isFinite(plan.timingOffsetSec)) setTimingOffset(plan.timingOffsetSec);
    if (typeof plan.hookTitle === 'string' && $('easyHookInput')) $('easyHookInput').value = plan.hookTitle;
  }

  function getCurrentSettings() {
    return {
      aspect: selectedAspect,
      quality: selectedQuality,
      templateId: selectedTemplate,
      transition: selectedTransition,
      musicPreset: selectedMusic,
      musicVolume,
      musicDucking: $('easyMusicDuck')?.checked ?? true,
      autoSfx: $('easyAutoSfx')?.checked ?? true,
      colorLook: selectedLook,
      language: selectedLang,
      cutSilence: $('easyCutSilence')?.checked ?? true,
      punchZoom: $('easyPunchZoom')?.checked ?? true,
      progressBar: $('easyProgressBar')?.checked ?? true,
      voiceEnhance: $('easyBoostAudio')?.checked ?? true,
      burnCaptions: $('easyBurnHook')?.checked ?? true,
      speed: selectedSpeed,
      timingOffsetSec,
      hookTitle: ($('easyHookInput')?.value || '').trim(),
    };
  }

  async function runSceneVision() {
    if (!clips.length) {
      await loadDemoClipPack();
    }
    if (!clips.length) return toast('Pehle 1 ya multiple clips add karo!', 'warn');

    const btn = $('easyVisionBtn');
    const card = $('easyVisionCard');
    const replyBox = $('easyAiReplyBox');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '👁 Watching scenes...';
    }
    toast('AI aapke clips ke scenes dekh raha hai...');

    try {
      const res = await fetch('/api/scene-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clips: clips.map((c) => ({ fileId: c.fileId, originalName: c.originalName })),
          prompt: ($('easyPromptInput')?.value || '').trim(),
          currentSettings: getCurrentSettings(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Scene analysis failed');

      applyPlan(data.plan || {});

      if (card) {
        card.style.display = 'block';
        const thumbs = (data.frames || [])
          .slice(0, 4)
          .map((f) => `<figure><img src="${f.url}" alt="Clip ${f.clipIndex}"><figcaption>#${f.clipIndex} · ${f.time}s</figcaption></figure>`)
          .join('');
        const tags = (data.perClipTags || [])
          .map((t) => `<span class="vis-tag">#${t.clip}: ${escHtml(t.tag)}</span>`)
          .join('');
        card.innerHTML = `
          <div class="vis-head">
            <strong>👁 Scene Detected: ${escHtml(data.sceneType || 'viral-reel')}</strong>
            <small>${escHtml(data.provider || 'vision')}</small>
          </div>
          <p class="vis-sum">${escHtml(data.sceneSummary)}</p>
          <div class="vis-strip">${thumbs}</div>
          ${tags ? `<div class="vis-tags">${tags}</div>` : ''}
        `;
      }

      if (replyBox) {
        replyBox.style.display = 'block';
        const badges = (data.changes || [])
          .map((ch) => `<span class="ai-chg-badge">✓ ${escHtml(ch)}</span>`)
          .join('');
        replyBox.innerHTML = `<div class="ai-rep-txt">${escHtml(data.reply)}</div>${badges ? `<div class="ai-rep-badges">${badges}</div>` : ''}`;
      }
      if (window.CAPCODE_AUDIO) window.CAPCODE_AUDIO.play('ding');
      toast('Scene dekh kar best edit plan auto-set ho gaya!');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '👁 Watch Clips & Decide';
      }
    }
  }

  async function askAiDirector(promptText) {
    const text = String(promptText || '').trim();
    if (!text) return;

    const btn = $('easyAiPlanBtn');
    const replyBox = $('easyAiReplyBox');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '...';
    }

    try {
      const res = await fetch('/api/ai-director', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: text,
          currentSettings: getCurrentSettings(),
          clips: clips.map((c) => ({ name: c.originalName, duration: c.meta?.duration || 0 })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'AI Editor failed');

      applyPlan(data.plan || {});

      if (replyBox) {
        replyBox.style.display = 'block';
        const badges = (data.changes || [])
          .map((ch) => `<span class="ai-chg-badge">✓ ${escHtml(ch)}</span>`)
          .join('');
        replyBox.innerHTML = `<div class="ai-rep-txt">${escHtml(data.reply)}</div>${badges ? `<div class="ai-rep-badges">${badges}</div>` : ''}`;
      }
      if (window.CAPCODE_AUDIO) window.CAPCODE_AUDIO.play('click');
      toast('AI Editor ne plan apply kar diya!');

      if (data.autoBuild) {
        buildViralReel(false);
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Apply';
      }
    }
  }

  function renderEditableCaptions() {
    const capPrev = $('easyCaptionsPreview');
    if (!capPrev) return;

    if (!lastEditedCaptions.length) {
      if (lastAutoNote) {
        capPrev.style.display = 'block';
        capPrev.innerHTML = `<div class="ecp-head warn">ℹ ${escHtml(lastAutoNote)} — bolne wale clips daaloge to AI khud viral captions likhega!</div>`;
      } else {
        capPrev.style.display = 'none';
      }
      return;
    }

    capPrev.style.display = 'block';
    capPrev.innerHTML = `
      <div class="ecp-head">💬 ${escHtml(lastAutoNote || 'Viral kinetic captions ready')} — tap text to edit</div>
      <div class="ecp-lines">
        ${lastEditedCaptions
          .map(
            (c, i) => `
          <div class="ecp-edit-row" data-cap-idx="${i}">
            <span>${Math.max(0, c.start + timingOffsetSec).toFixed(1)}s</span>
            <input type="text" value="${escHtml(c.text)}" data-cap-input="${i}" />
            <button type="button" class="ecp-del" data-cap-del="${i}" title="Remove">✕</button>
          </div>
        `
          )
          .join('')}
      </div>
      <button type="button" id="easyRerenderBtn" class="btn btn-primary btn-sm btn-full" style="margin-top:8px">
        🔄 Re-render with Edited Captions / Style
      </button>
    `;

    capPrev.querySelectorAll('[data-cap-input]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.dataset.capInput);
        if (lastEditedCaptions[idx]) {
          lastEditedCaptions[idx].text = inp.value;
          const nw = inp.value.trim().split(/\s+/).filter(Boolean);
          if (lastEditedCaptions[idx].wordTimings && lastEditedCaptions[idx].wordTimings.length !== nw.length) {
            delete lastEditedCaptions[idx].wordTimings;
          }
        }
      });
    });

    capPrev.querySelectorAll('[data-cap-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        lastEditedCaptions.splice(Number(btn.dataset.capDel), 1);
        renderEditableCaptions();
      });
    });

    $('easyRerenderBtn')?.addEventListener('click', () => buildViralReel(true));
  }

  async function buildViralReel(reuseCaptions = false) {
    const goBtn = $('easyAutoEditBtn');
    const emptyEl = $('easyResultEmpty');
    const resultBox = $('easyResultBox');

    if (emptyEl) emptyEl.style.display = 'none';
    if (!reuseCaptions && resultBox) resultBox.style.display = 'none';
    if (goBtn) {
      goBtn.disabled = true;
      goBtn.textContent = 'Viral Reel ban rahi hai...';
    }
    const rrBtn = $('easyRerenderBtn');
    if (rrBtn) {
      rrBtn.disabled = true;
      rrBtn.textContent = 'Re-rendering MP4...';
    }

    try {
      // Auto-load 3-clip demo pack if user taps Build without uploading first!
      setProgress(0);
      if (!clips.length) {
        await loadDemoClipPack();
      }
      if (!clips.length) throw new Error('No clips available.');

      setProgress(0, `Starting viral reel (${clips.length} clip${clips.length > 1 ? 's' : ''})...`);
      const s = getCurrentSettings();

      const startData = await safeJsonFetch('/api/reel/build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          async: true,
          clips: clips.map((c) => ({ fileId: c.fileId, originalName: c.originalName })),
          aspect: s.aspect,
          quality: s.quality,
          transition: s.transition,
          transitionDuration: 0.34,
          musicPreset: s.musicPreset,
          musicVolume: s.musicVolume,
          musicDucking: s.musicDucking,
          autoSfx: s.autoSfx,
          customMusicFileId,
          prompt: ($('easyPromptInput')?.value || '').trim(),
          cutSilence: s.cutSilence,
          punchZoom: s.punchZoom,
          smoothMotion: selectedVType === 'broll' && s.punchZoom,
          cinemaBars: $('easyCinemaBars')?.checked ?? false,
          titleStyle: selectedVType === 'broll' ? 'luxury' : 'pill',
          progressBar: s.progressBar,
          voiceEnhance: s.voiceEnhance,
          colorLook: s.colorLook,
          speed: s.speed,
          hookTitle: s.hookTitle,
          language: s.language,
          burnCaptions: s.burnCaptions,
          templateId: s.templateId,
          timingOffsetSec: s.timingOffsetSec,
          captions: reuseCaptions ? lastEditedCaptions : [],
          skipTranscribe: reuseCaptions,
        }),
      });

      let data = startData;
      if (startData.async && startData.jobId) {
        // Poll real live backend progress (immune to Render HTTP proxy timeouts!)
        const deadline = Date.now() + 5 * 60 * 1000;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 1600));
          const st = await safeJsonFetch(`/api/reel/status/${encodeURIComponent(startData.jobId)}`, { cache: 'no-store' });
          setProgress(Math.min(3, Number(st.step) || 0), st.message);
          if (st.status === 'done' && st.result) {
            data = st.result;
            break;
          }
          if (st.status === 'error') {
            throw new Error(st.error || st.message || 'Reel build failed on server.');
          }
        }
        if (!data || !data.exportId) {
          throw new Error('Render took too long. Try 720p Fast or shorter clips.');
        }
      }

      setProgress(4);
      if (!reuseCaptions) {
        lastEditedCaptions = data.captions || [];
        lastAutoNote = data.autoNote || '';
      }
      lastTransitions = data.transitionsUsed || [];

      const savedSec = Math.max(0, (data.origDuration || 0) - (data.duration || 0));
      const statsEl = $('easyResultStats');
      if (statsEl) {
        statsEl.innerHTML = `
          <div class="ers-pill"><span>Length</span><b>${data.duration.toFixed(1)}s</b></div>
          <div class="ers-pill good"><span>Music</span><b>${escHtml((data.musicUsed || 'none').replace('viral-', '').replace('upbeat-', '').replace('-epic', ''))}</b></div>
          <div class="ers-pill amber"><span>FX / SFX</span><b>${lastTransitions.length} / ${data.sfxCount || 0}</b></div>
          <div class="ers-pill"><span>Duck</span><b>${data.duckingApplied ? 'ON' : 'OFF'}</b></div>
        `;
      }

      renderEditableCaptions();

      const outVid = $('easyOutputVideo');
      if (outVid) {
        outVid.src = `${data.url}?t=${Date.now()}`;
        outVid.load();
      }
      const dl = $('easyDownloadLink');
      if (dl) {
        dl.href = data.url;
        dl.download = data.exportId;
      }
      if (resultBox) resultBox.style.display = 'block';
      if (window.CAPCODE_AUDIO) window.CAPCODE_AUDIO.play('ding');
      toast(`Viral Reel ready! (${data.resolution}, ${data.duration.toFixed(1)}s)`);
    } catch (err) {
      toast(err.message, 'error');
      if (emptyEl) {
        emptyEl.style.display = 'block';
        emptyEl.innerHTML = `<div class="export-note error">${escHtml(err.message)}</div>`;
      }
    } finally {
      if (goBtn) {
        goBtn.disabled = false;
        goBtn.textContent = '✨ Build Viral Reel & Render MP4';
      }
      const b2 = $('easyRerenderBtn');
      if (b2) {
        b2.disabled = false;
        b2.textContent = '🔄 Re-render with Edited Captions / Style';
      }
    }
  }

  function openInPro() {
    if (clips.length && window.CAPCODE_STUDIO) {
      const first = clips[0];
      const snap = window.CAPCODE_STUDIO.getSnapshot();
      snap.media = {
        mode: 'video',
        fileId: first.fileId,
        url: first.url,
        name: first.originalName || first.fileId,
        meta: first.meta,
      };
      snap.duration = Number(first.meta?.duration || 16);
      snap.aspect = selectedAspect;
      snap.language = selectedLang;
      if (lastEditedCaptions.length) {
        snap.clips = lastEditedCaptions.map((c, i) => ({
          id: `reel_${i}`,
          start: c.start,
          end: c.end,
          text: c.text,
          words: c.text.split(/\s+/),
          keep: true,
          silence: false,
        }));
      }
      window.CAPCODE_STUDIO.loadSnapshot(snap, snap.projectId);
    }
    setMode('pro');
  }

  function init() {
    setMode('easy');

    $('btnModeEasy')?.addEventListener('click', () => setMode('easy'));
    $('btnModePro')?.addEventListener('click', () => setMode('pro'));
    $('easyOpenInProBtn')?.addEventListener('click', openInPro);

    // Multi-clip upload
    const drop = $('easyDropZone');
    const inp = $('easyFileInput');
    drop?.addEventListener('click', () => inp?.click());
    drop?.addEventListener('dragover', (e) => {
      e.preventDefault();
      drop.classList.add('dragover');
    });
    drop?.addEventListener('dragleave', () => drop.classList.remove('dragover'));
    drop?.addEventListener('drop', (e) => {
      e.preventDefault();
      drop.classList.remove('dragover');
      if (e.dataTransfer?.files?.length) uploadFiles(e.dataTransfer.files);
    });
    inp?.addEventListener('change', (e) => {
      if (e.target.files?.length) uploadFiles(e.target.files);
      inp.value = '';
    });

    $('easyDemoBtn')?.addEventListener('click', () => loadDemoSingle().catch((err) => toast(err.message, 'error')));
    $('easyClipPackBtn')?.addEventListener('click', loadDemoClipPack);
    $('easyVisionBtn')?.addEventListener('click', runSceneVision);

    // AI Editor prompt section
    $('easyAiPromptForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = $('easyPromptInput')?.value || '';
      if (val.trim()) askAiDirector(val);
    });
    document.querySelectorAll('[data-ai-chip]').forEach((chip) => {
      chip.addEventListener('click', () => {
        if ($('easyPromptInput')) $('easyPromptInput').value = chip.dataset.aiChip;
        askAiDirector(chip.dataset.aiChip);
      });
    });

    // Controls
    document.querySelectorAll('[data-easy-vtype]').forEach((b) => {
      b.addEventListener('click', () => {
        selectedVType = b.dataset.easyVtype;
        setActiveSeg('data-easy-vtype', selectedVType);
        if (selectedVType === 'broll') {
          if ($('easyCutSilence')) $('easyCutSilence').checked = false;
          if ($('easyBurnHook')) $('easyBurnHook').checked = false;
          if ($('easyCinemaBars')) $('easyCinemaBars').checked = true;
          if ($('easyProgressBar')) $('easyProgressBar').checked = false;
          setLook('luxury-auto');
          setTransition('luxury-reel');
          toast('B-Roll / Car Mode: smooth gimbal motion + luxury grade + cinema bars!');
        } else {
          if ($('easyCutSilence')) $('easyCutSilence').checked = true;
          if ($('easyBurnHook')) $('easyBurnHook').checked = true;
          if ($('easyCinemaBars')) $('easyCinemaBars').checked = false;
          if ($('easyProgressBar')) $('easyProgressBar').checked = true;
          setLook('studio-clean');
          setTransition('viral-mix');
          toast('Talking Head Mode: silence cuts + AI speech captions + punch zoom!');
        }
      });
    });
    document.querySelectorAll('[data-easy-aspect]').forEach((b) => b.addEventListener('click', () => setAspect(b.dataset.easyAspect)));
    document.querySelectorAll('[data-easy-lang]').forEach((b) => b.addEventListener('click', () => setLang(b.dataset.easyLang)));
    document.querySelectorAll('[data-easy-look]').forEach((b) => b.addEventListener('click', () => setLook(b.dataset.easyLook)));
    document.querySelectorAll('[data-easy-quality]').forEach((b) => b.addEventListener('click', () => setQuality(b.dataset.easyQuality)));
    document.querySelectorAll('[data-easy-trans]').forEach((b) => b.addEventListener('click', () => setTransition(b.dataset.easyTrans)));
    document.querySelectorAll('[data-easy-music]').forEach((b) => b.addEventListener('click', () => {
      customMusicFileId = null;
      if ($('easyCustomSongName')) $('easyCustomSongName').style.display = 'none';
      setMusic(b.dataset.easyMusic);
    }));
    $('easyCustomSongBtn')?.addEventListener('click', () => $('easyMusicFileInput')?.click());
    $('easyMusicFileInput')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) uploadCustomSong(f);
      e.target.value = '';
    });
    $('easyMusicVolSlider')?.addEventListener('input', (e) => setMusicVolume(e.target.value));
    document.querySelectorAll('[data-easy-speed]').forEach((b) => b.addEventListener('click', () => setSpeed(b.dataset.easySpeed)));
    document.querySelectorAll('[data-easy-tpl]').forEach((card) => {
      card.addEventListener('click', () => {
        setTemplate(card.dataset.easyTpl);
        if (window.CAPCODE_AUDIO) window.CAPCODE_AUDIO.play('click');
      });
    });
    document.querySelectorAll('[data-easy-sync]').forEach((b) => b.addEventListener('click', () => setTimingOffset(b.dataset.easySync)));
    $('easyTimingSlider')?.addEventListener('input', (e) => setTimingOffset(e.target.value));
    setTimingOffset(-0.12);
    setQuality(selectedQuality);

    $('easyAutoEditBtn')?.addEventListener('click', () => buildViralReel(false));
  }

  document.addEventListener('DOMContentLoaded', init);
  return { setMode, buildViralReel, askAiDirector };
})();
