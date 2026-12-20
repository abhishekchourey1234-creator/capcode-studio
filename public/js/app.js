'use strict';

(() => {
  const $ = (id) => document.getElementById(id);

  // Toast notification helper
  window.CAPCODE_TOAST = (msg, type = 'info') => {
    const stack = $('toastStack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = msg;
    stack.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 260);
    }, 2800);
  };

  // View switching (Landing <-> Studio)
  function openStudio(templateId = null) {
    $('landingView')?.classList.remove('active');
    $('studioView')?.classList.add('active');
    document.body.classList.add('studio-mode');
    window.scrollTo(0, 0);
    if (templateId) {
      window.CAPCODE_EASY?.setMode('pro');
      window.CAPCODE_STUDIO.applyTemplateAndOpen(templateId);
    } else {
      window.CAPCODE_STUDIO.init();
      window.CAPCODE_EASY?.setMode('easy');
    }
  }

  function openLanding() {
    $('studioView')?.classList.remove('active');
    $('landingView')?.classList.add('active');
    document.body.classList.remove('studio-mode');
    window.scrollTo(0, 0);
  }

  // Hero interactive preview animation
  let heroTplIdx = 0;
  let heroTime = 0.6;
  const heroState = {
    aspect: '9:16',
    templateId: 'chroma-3d',
    accentColor: '#22d3ee',
    textColor: '#ffffff',
    fontScale: 1.0,
    depth3d: true,
    showCaptions: true,
    showBroll: true,
    duration: 16.0,
    grade: { brightness: 100, contrast: 106, saturation: 112, vignette: 24 },
    clips: window.CAPCODE_DATA.transcripts.hinglish.map((c) => ({ ...c, keep: true })),
    brollCues: window.CAPCODE_DATA.brollCues,
  };

  function runHeroCanvas() {
    const canvas = $('heroPreviewCanvas');
    if (!canvas) return;
    let last = performance.now();
    const frame = (ts) => {
      const dt = Math.min(0.08, (ts - last) / 1000);
      last = ts;
      if (!document.body.classList.contains('studio-mode')) {
        heroTime = (heroTime + dt) % 15.6;
        // Skip silent gap in hero preview for snappy demo energy
        const active = heroState.clips.find((c) => heroTime >= c.start && heroTime < c.end);
        if (active && active.silence) heroTime = active.end + 0.05;
        window.CAPCODE_STAGE.renderFrame(canvas, heroState, heroTime);
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  function renderHeroStylePills() {
    const wrap = $('heroStylePills');
    if (!wrap) return;
    const featured = ['chroma-3d', 'creator-bold', 'hinglish-pop', 'neon-glow'];
    wrap.innerHTML = featured
      .map((id) => {
        const t = window.CAPCODE_DATA.templates.find((x) => x.id === id);
        return `<button class="hero-pill ${heroState.templateId === id ? 'active' : ''}" data-hp="${id}">${t.name}</button>`;
      })
      .join('');
    wrap.querySelectorAll('[data-hp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tpl = window.CAPCODE_DATA.templates.find((x) => x.id === btn.dataset.hp);
        if (!tpl) return;
        heroState.templateId = tpl.id;
        heroState.accentColor = tpl.accentColor;
        heroState.textColor = tpl.textColor;
        heroState.depth3d = Boolean(tpl.depthDefault);
        wrap.querySelectorAll('.hero-pill').forEach((b) => b.classList.toggle('active', b === btn));
        const tag = $('heroCmdTicker');
        if (tag) tag.textContent = `$ capcode style --preset "${tpl.id}" ${tpl.depthDefault ? '--depth-mask 3d' : '--highlight karaoke'}`;
      });
    });
  }

  // Claude Code 5-Stage Pipeline Explorer
  let activeStageIdx = 0;
  function renderPipeline() {
    const tabs = $('pipelineTabs');
    const panel = $('pipelinePanel');
    if (!tabs || !panel) return;
    const stages = window.CAPCODE_DATA.pipelineStages;

    tabs.innerHTML = stages
      .map(
        (s, idx) => `
        <button class="pipe-tab ${idx === activeStageIdx ? 'active' : ''}" data-stage-idx="${idx}">
          <span class="pipe-num">${s.step}</span>
          <div>
            <strong>${s.title}</strong>
            <small>${s.subtitle}</small>
          </div>
        </button>
      `
      )
      .join('');

    const cur = stages[activeStageIdx];
    panel.innerHTML = `
      <div class="pipe-info">
        <span class="section-badge">${cur.badge}</span>
        <h3>${cur.step}. ${cur.title}</h3>
        <p>${cur.summary}</p>
        <ul class="pipe-bullets">
          ${cur.bullets.map((b) => `<li><span class="check-dot">✓</span>${b}</li>`).join('')}
        </ul>
        <div style="margin-top:22px;display:flex;gap:12px;flex-wrap:wrap">
          <button class="btn btn-primary" data-launch-studio>Try This in Live Studio</button>
          <button class="btn btn-ghost" id="btnNextPipeStage">Next Stage →</button>
        </div>
      </div>
      <div class="pipe-code-card">
        <div class="code-win-bar">
          <div class="win-dots"><span></span><span></span><span></span></div>
          <span class="code-fname">${cur.filename}</span>
          <span class="code-lang">${cur.lang}</span>
        </div>
        <pre class="code-block"><code>${cur.code.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</code></pre>
      </div>
    `;

    tabs.querySelectorAll('[data-stage-idx]').forEach((b) => {
      b.addEventListener('click', () => {
        activeStageIdx = Number(b.dataset.stageIdx);
        renderPipeline();
      });
    });
    panel.querySelector('[data-launch-studio]')?.addEventListener('click', () => openStudio());
    panel.querySelector('#btnNextPipeStage')?.addEventListener('click', () => {
      activeStageIdx = (activeStageIdx + 1) % stages.length;
      renderPipeline();
    });
  }

  // Viral Caption Templates Gallery
  function renderTemplatesGallery() {
    const grid = $('templatesGalleryGrid');
    if (!grid) return;
    grid.innerHTML = window.CAPCODE_DATA.templates
      .map(
        (t) => `
        <article class="tpl-card" data-open-tpl="${t.id}">
          <div class="tpl-stage">
            <span class="tpl-tag">${t.tag}</span>
            <div class="tpl-words" style="font-family:${t.fontFamily};color:${t.textColor}">
              <span class="tpl-w">${t.sample[0]}</span>
              <span class="tpl-w active" style="${
                t.highlightMode === 'box' || t.highlightMode === 'mono'
                  ? `background:${t.accentColor};color:#090912;padding:3px 12px;border-radius:${t.highlightMode === 'mono' ? '6px' : '12px'}`
                  : `color:${t.accentColor};text-shadow:0 0 18px ${t.accentColor}`
              }">${t.sample[1]}</span>
              <span class="tpl-w">${t.sample[2]}</span>
            </div>
          </div>
          <div class="tpl-body">
            <h4>${t.name}</h4>
            <p>${t.desc}</p>
            <span class="tpl-cta">Open in Studio →</span>
          </div>
        </article>
      `
      )
      .join('');
    grid.querySelectorAll('[data-open-tpl]').forEach((card) => {
      card.addEventListener('click', () => openStudio(card.dataset.openTpl));
    });
  }

  // Pricing Section
  let annualBilling = false;
  function renderPricing() {
    const grid = $('pricingGrid');
    if (!grid) return;
    grid.innerHTML = window.CAPCODE_DATA.pricing
      .map((plan) => {
        const price = annualBilling ? plan.annual : plan.monthly;
        return `
          <div class="price-card ${plan.featured ? 'featured' : ''}">
            ${plan.badge ? `<span class="price-badge">${plan.badge}</span>` : ''}
            <h3>${plan.name}</h3>
            <div class="price-val">
              <span class="currency">₹</span>${price.toLocaleString('en-IN')}
              <small>${plan.period}</small>
            </div>
            <p class="price-desc">${plan.desc}</p>
            <ul class="price-list">
              ${plan.features.map((f) => `<li><span>✓</span>${f}</li>`).join('')}
            </ul>
            <button class="btn ${plan.featured ? 'btn-primary' : 'btn-ghost'} btn-full" data-price-cta="${plan.name}">${plan.cta}</button>
          </div>
        `;
      })
      .join('');

    grid.querySelectorAll('[data-price-cta]').forEach((b) => {
      b.addEventListener('click', () => openStudio());
    });
  }

  function init() {
    renderHeroStylePills();
    renderPipeline();
    renderTemplatesGallery();
    renderPricing();
    runHeroCanvas();

    // Launch Studio buttons
    document.querySelectorAll('[data-open-studio]').forEach((btn) => {
      btn.addEventListener('click', () => openStudio());
    });
    $('btnBackHome')?.addEventListener('click', openLanding);

    // Billing toggle
    $('billingToggle')?.addEventListener('change', (e) => {
      annualBilling = e.target.checked;
      renderPricing();
    });

    // Modal close
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        btn.closest('.modal-backdrop')?.classList.remove('open');
      });
    });
    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) bd.classList.remove('open');
      });
    });

    // Mobile nav toggle
    $('mobileMenuBtn')?.addEventListener('click', () => {
      $('navLinks')?.classList.toggle('open');
    });
    document.querySelectorAll('#navLinks a').forEach((a) => {
      a.addEventListener('click', () => $('navLinks')?.classList.remove('open'));
    });

    // Subtle ticker rotation in hero
    const tickerCmds = [
      '$ whisperx raw_reel.mp4 --model large-v3 --lang hinglish',
      '$ ffmpeg -af silencedetect=noise=-30dB:d=0.45 -f null -',
      '$ remotion render CaptionOverlay --depth-mask foreground',
      '$ ffmpeg -af loudnorm=I=-14:TP=-1.5 -movflags +faststart out.mp4',
    ];
    let tIdx = 0;
    setInterval(() => {
      if (document.body.classList.contains('studio-mode')) return;
      tIdx = (tIdx + 1) % tickerCmds.length;
      const el = $('heroCmdTicker');
      if (el) el.textContent = tickerCmds[tIdx];
    }, 3400);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
