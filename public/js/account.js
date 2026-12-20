'use strict';

window.CAPCODE_ACCOUNT = (() => {
  const $ = (id) => document.getElementById(id);
  const STT_KEY_PREFIX = 'capcode_stt_key_';

  let currentUser = null;
  let authMode = 'login'; // login | register
  let sttEnv = {};

  function toast(msg, type = 'info') {
    if (window.CAPCODE_TOAST) window.CAPCODE_TOAST(msg, type);
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function updateAuthUI() {
    const navBtn = $('navAuthBtn');
    const studioBtn = $('studioAuthBtn');
    const signedInBox = $('authSignedInBox');
    const formsBox = $('authFormsBox');
    const title = $('authModalTitle');

    if (currentUser) {
      const short = currentUser.name.split(' ')[0].slice(0, 12);
      if (navBtn) navBtn.textContent = short;
      if (studioBtn) {
        studioBtn.textContent = `● ${short}`;
        studioBtn.classList.add('active');
      }
      if (signedInBox) signedInBox.style.display = 'block';
      if (formsBox) formsBox.style.display = 'none';
      if (title) title.textContent = 'Your Account';
      if ($('userAvatarLetter')) $('userAvatarLetter').textContent = (currentUser.name[0] || 'U').toUpperCase();
      if ($('userDisplayName')) $('userDisplayName').textContent = currentUser.name;
      if ($('userDisplayEmail')) $('userDisplayEmail').textContent = currentUser.email;
    } else {
      if (navBtn) navBtn.textContent = 'Sign In';
      if (studioBtn) {
        studioBtn.textContent = 'Sign In';
        studioBtn.classList.remove('active');
      }
      if (signedInBox) signedInBox.style.display = 'none';
      if (formsBox) formsBox.style.display = 'block';
      if (title) title.textContent = authMode === 'login' ? 'Sign in to CapCode' : 'Create CapCode Account';
    }
  }

  function setAuthMode(mode) {
    authMode = mode;
    document.querySelectorAll('[data-auth-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.authTab === mode);
    });
    if ($('authNameRow')) $('authNameRow').style.display = mode === 'register' ? 'block' : 'none';
    if ($('authSubmitBtn')) $('authSubmitBtn').textContent = mode === 'login' ? 'Sign In' : 'Create Account';
    if ($('authModalTitle') && !currentUser) {
      $('authModalTitle').textContent = mode === 'login' ? 'Sign in to CapCode' : 'Create CapCode Account';
    }
    if ($('authErrorMsg')) $('authErrorMsg').style.display = 'none';
  }

  async function refreshMe() {
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      const data = await res.json();
      currentUser = data.user || null;
    } catch {
      currentUser = null;
    }
    updateAuthUI();
  }

  function openAuthModal() {
    $('projectsModal')?.classList.remove('open');
    updateAuthUI();
    $('authModal')?.classList.add('open');
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const errEl = $('authErrorMsg');
    const submitBtn = $('authSubmitBtn');
    const email = $('authEmailInput').value.trim();
    const password = $('authPasswordInput').value;
    const name = $('authNameInput').value.trim();

    if (errEl) errEl.style.display = 'none';
    if (submitBtn) submitBtn.disabled = true;

    try {
      const url = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Authentication failed');
      currentUser = data.user;
      updateAuthUI();
      $('authModal')?.classList.remove('open');
      $('authPasswordInput').value = '';
      toast(`Welcome, ${currentUser.name}!`);
    } catch (err) {
      if (errEl) {
        errEl.textContent = err.message;
        errEl.style.display = 'block';
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    currentUser = null;
    window.CAPCODE_STUDIO?.setProjectId(null);
    updateAuthUI();
    $('authModal')?.classList.remove('open');
    toast('Signed out');
  }

  // Projects CRUD
  async function saveCurrentProject(asNew = false) {
    if (!currentUser) {
      toast('Sign in to save projects', 'warn');
      openAuthModal();
      return;
    }
    const snap = window.CAPCODE_STUDIO.getSnapshot();
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: asNew ? null : snap.projectId,
          name: snap.projectName,
          state: snap,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Save failed');
      window.CAPCODE_STUDIO.setProjectId(data.project.id);
      toast(`Saved "${data.project.name}"`);
      if ($('projectsModal')?.classList.contains('open')) loadProjectsList();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function loadProjectsList() {
    const prompt = $('projectsAuthPrompt');
    const toolbar = $('projectsToolbar');
    const list = $('projectsList');
    const countLbl = $('projectsCountLabel');

    if (!currentUser) {
      if (prompt) prompt.style.display = 'block';
      if (toolbar) toolbar.style.display = 'none';
      if (list) list.innerHTML = '';
      return;
    }

    if (prompt) prompt.style.display = 'none';
    if (toolbar) toolbar.style.display = 'flex';
    if (list) list.innerHTML = '<div class="qa-empty">Loading projects...</div>';

    try {
      const res = await fetch('/api/projects', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not load projects');
      const items = data.projects || [];
      if (countLbl) countLbl.textContent = `${items.length} saved project${items.length === 1 ? '' : 's'}`;

      if (!items.length) {
        list.innerHTML = '<div class="qa-empty">No saved projects yet. Click <b>+ Save Current Edit</b> to store your timeline.</div>';
        return;
      }

      list.innerHTML = items
        .map(
          (p) => `
          <div class="proj-row">
            <div class="proj-meta">
              <strong>${esc(p.name)}</strong>
              <small>${esc(p.aspect)} · ${p.clipCount} clips · ${esc(p.templateId)} · ${new Date(p.updatedAt).toLocaleString()}</small>
            </div>
            <div class="proj-actions">
              <button class="btn btn-primary btn-sm" data-load-proj="${p.id}">Load</button>
              <button class="mini-btn" data-del-proj="${p.id}" title="Delete">✕</button>
            </div>
          </div>
        `
        )
        .join('');

      list.querySelectorAll('[data-load-proj]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const r = await fetch(`/api/projects/${encodeURIComponent(btn.dataset.loadProj)}`);
          const d = await r.json();
          if (r.ok && d.ok) {
            window.CAPCODE_STUDIO.loadSnapshot(d.project.state, d.project.id);
            $('projectsModal')?.classList.remove('open');
            toast(`Loaded "${d.project.name}"`);
          } else {
            toast(d.error || 'Failed to load project', 'error');
          }
        });
      });

      list.querySelectorAll('[data-del-proj]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const r = await fetch(`/api/projects/${encodeURIComponent(btn.dataset.delProj)}`, { method: 'DELETE' });
          if (r.ok) {
            toast('Project deleted');
            loadProjectsList();
          }
        });
      });
    } catch (err) {
      if (list) list.innerHTML = `<div class="export-note error">${esc(err.message)}</div>`;
    }
  }

  function openProjectsModal() {
    $('projectsModal')?.classList.add('open');
    loadProjectsList();
  }

  // Real Speech-to-Text (Deepgram Nova-3 / Groq Whisper / OpenAI Whisper)
  function updateSttBadge(envFlags = {}) {
    sttEnv = envFlags || {};
    const provider = $('sttProviderSelect')?.value || 'gemini';
    const localKey = localStorage.getItem(STT_KEY_PREFIX + provider);
    const badge = $('sttEnvBadge');
    if (!badge) return;
    if (localKey || sttEnv[provider]) {
      badge.textContent = sttEnv[provider] ? 'Built-in Ready' : 'Key Saved';
      badge.className = 'mini-tag emerald-tag';
    } else {
      badge.textContent = 'Add Key';
      badge.className = 'mini-tag';
    }
  }

  async function runTranscribe() {
    const snap = window.CAPCODE_STUDIO.getSnapshot();
    if (snap.media?.mode !== 'video' || !snap.media?.fileId) {
      toast('Upload a video (or generate the FFmpeg demo clip) in the Media tab first.', 'warn');
      return;
    }

    const provider = $('sttProviderSelect')?.value || 'deepgram';
    const apiKey = localStorage.getItem(STT_KEY_PREFIX + provider) || $('sttApiKeyInput')?.value.trim() || '';
    const btn = $('btnRunTranscribe');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Transcribing audio...';
    }

    try {
      const res = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileId: snap.media.fileId,
          provider,
          apiKey,
          language: snap.language || 'hinglish',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Transcription failed');
      window.CAPCODE_STUDIO.applyTranscribedClips(data.clips, data.transcript, data.provider);
      toast(`Transcribed ${data.wordCount} words via ${data.provider}!`);
    } catch (err) {
      toast(err.message, 'error');
      // Expand key input so user can enter key easily
      if (/key/i.test(err.message) && $('sttKeyWrap')) {
        $('sttKeyWrap').style.display = 'flex';
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '✦ Transcribe Active Video';
      }
    }
  }

  // Downloadable Creator Script & Template Pack (.ZIP)
  async function downloadCreatorPack() {
    const snap = window.CAPCODE_STUDIO.getSnapshot();
    const stateLike = snap;
    const files = {
      'render.sh': window.CAPCODE_CODEGEN.generateFfmpegScript(stateLike),
      'edl_cut.json': window.CAPCODE_CODEGEN.generateEdlJson(stateLike),
      'CapCodeReel.tsx': window.CAPCODE_CODEGEN.generateRemotionTsx(stateLike),
      'captions.srt': window.CAPCODE_CODEGEN.generateSrt(stateLike),
      'captions.vtt': window.CAPCODE_CODEGEN.generateVtt(stateLike),
      'qa_report.json': window.CAPCODE_CODEGEN.generateQaJson(stateLike),
    };

    try {
      toast('Bundling Creator Script & Template Pack...');
      const res = await fetch('/api/pack/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files }),
      });
      if (!res.ok) throw new Error('Pack download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'capcode-creator-pack.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast('Downloaded capcode-creator-pack.zip!');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function init() {
    refreshMe();

    document.querySelectorAll('[data-open-auth]').forEach((btn) => {
      btn.addEventListener('click', openAuthModal);
    });
    document.querySelectorAll('[data-auth-tab]').forEach((btn) => {
      btn.addEventListener('click', () => setAuthMode(btn.dataset.authTab));
    });
    $('authForm')?.addEventListener('submit', handleAuthSubmit);
    $('btnLogout')?.addEventListener('click', handleLogout);
    $('btnAuthGoProjects')?.addEventListener('click', () => {
      $('authModal')?.classList.remove('open');
      openProjectsModal();
    });

    $('btnOpenProjects')?.addEventListener('click', openProjectsModal);
    $('btnSaveProject')?.addEventListener('click', () => saveCurrentProject(false));
    $('btnSaveAsNew')?.addEventListener('click', () => saveCurrentProject(true));

    // STT controls
    $('sttProviderSelect')?.addEventListener('change', () => {
      const p = $('sttProviderSelect').value;
      if ($('sttApiKeyInput')) $('sttApiKeyInput').value = localStorage.getItem(STT_KEY_PREFIX + p) || '';
      updateSttBadge(sttEnv);
    });
    $('btnToggleSttKey')?.addEventListener('click', () => {
      const wrap = $('sttKeyWrap');
      if (!wrap) return;
      const show = wrap.style.display === 'none';
      wrap.style.display = show ? 'flex' : 'none';
      const p = $('sttProviderSelect').value;
      if (show && $('sttApiKeyInput')) {
        $('sttApiKeyInput').value = localStorage.getItem(STT_KEY_PREFIX + p) || '';
      }
    });
    $('btnSaveSttKey')?.addEventListener('click', () => {
      const p = $('sttProviderSelect').value;
      const val = $('sttApiKeyInput').value.trim();
      if (val) {
        localStorage.setItem(STT_KEY_PREFIX + p, val);
        toast(`Saved ${p.toUpperCase()} API key in browser storage`);
      } else {
        localStorage.removeItem(STT_KEY_PREFIX + p);
        toast(`Cleared ${p.toUpperCase()} API key`);
      }
      updateSttBadge(sttEnv);
      $('sttKeyWrap').style.display = 'none';
    });
    $('btnRunTranscribe')?.addEventListener('click', runTranscribe);

    // Pack download buttons
    $('btnDownloadPack')?.addEventListener('click', downloadCreatorPack);
    $('btnDownloadPackInline')?.addEventListener('click', downloadCreatorPack);

    updateSttBadge({});
  }

  document.addEventListener('DOMContentLoaded', init);

  return { updateSttBadge, saveCurrentProject, openProjectsModal, openAuthModal };
})();
