'use strict';

/**
 * Renders a crisp, animated studio reel scene on canvas for instant preview
 * — including a foreground talking-head silhouette so Capish-style 3D Behind-Head
 *   Depth Captions can be visually demonstrated in real time!
 */
window.CAPCODE_STAGE = (() => {
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function renderCaption(ctx, w, h, state, activeClip, time, tpl, behindMode) {
    if (!state.showCaptions || !activeClip || activeClip.silence) return;
    const words = activeClip.words || activeClip.text.split(/\s+/);
    if (!words.length) return;

    const segDur = Math.max(0.1, activeClip.end - activeClip.start);
    const localProgress = Math.max(0, Math.min(0.999, (time - activeClip.start) / segDur));
    const activeIdx = Math.floor(localProgress * words.length);

    // Group into snappy chunks of 3 words for vertical Reels feel (or 5 for 16:9)
    const groupSize = state.aspect === '16:9' ? 5 : 3;
    const groupStart = Math.floor(activeIdx / groupSize) * groupSize;
    const groupWords = words.slice(groupStart, groupStart + groupSize);
    const localActive = activeIdx - groupStart;

    const baseSize = tpl.fontSize * (state.fontScale || 1) * (w / 720);
    const fontSize = Math.max(20, Math.min(behindMode ? w * 0.145 : w * 0.10, behindMode ? baseSize * 1.28 : baseSize));
    const accent = state.accentColor || tpl.accentColor;
    const textColor = state.textColor || tpl.textColor;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${fontSize}px ${tpl.fontFamily.replace(/'/g, '')}`;

    const yPos = behindMode ? h * 0.34 : state.aspect === '16:9' ? h * 0.78 : h * 0.72;
    const maxLineW = w * 0.86;
    const displayWords = groupWords.map((wd) => (tpl.uppercase ? wd.toUpperCase() : wd));

    // Measure full line width and wrap if needed
    const gap = fontSize * 0.32;
    const widths = displayWords.map((wd) => ctx.measureText(wd).width);
    const totalW = widths.reduce((a, b) => a + b, 0) + gap * (displayWords.length - 1);

    let scaleFactor = 1;
    if (totalW > maxLineW) scaleFactor = maxLineW / totalW;

    ctx.translate(w / 2, yPos);
    ctx.scale(scaleFactor, scaleFactor);

    // Background pill for podcast style
    if (tpl.highlightMode === 'pill' && !behindMode) {
      const padX = 28;
      const padY = 18;
      ctx.fillStyle = 'rgba(7, 7, 16, 0.78)';
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 2;
      roundRect(ctx, -totalW / 2 - padX, -fontSize / 2 - padY, totalW + padX * 2, fontSize + padY * 2, 22);
      ctx.fill();
      ctx.stroke();
    }

    let xCursor = -totalW / 2;
    displayWords.forEach((word, i) => {
      const ww = widths[i];
      const cx = xCursor + ww / 2;
      const isActive = i === localActive;
      const isPast = i < localActive;

      ctx.save();
      ctx.translate(cx, 0);

      if (isActive) {
        const popScale = 1.07 + 0.04 * Math.sin(time * 18);
        ctx.scale(popScale, popScale);
      }

      // Active highlight box
      if (isActive && (tpl.highlightMode === 'box' || tpl.highlightMode === 'mono') && !behindMode) {
        const px = 14;
        const py = 10;
        ctx.fillStyle = accent;
        roundRect(ctx, -ww / 2 - px, -fontSize / 2 - py, ww + px * 2, fontSize + py * 2, tpl.highlightMode === 'mono' ? 8 : 14);
        ctx.fill();
      }

      if (tpl.highlightMode === 'glow' || behindMode) {
        ctx.shadowColor = isActive ? accent : 'rgba(156,98,250,0.45)';
        ctx.shadowBlur = isActive ? 34 : 18;
      } else {
        ctx.shadowColor = 'rgba(0,0,0,0.88)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 5;
      }

      ctx.lineWidth = Math.max(3, fontSize * 0.09);
      ctx.strokeStyle = 'rgba(4,4,12,0.85)';
      ctx.lineJoin = 'round';
      if (tpl.highlightMode !== 'minimal' && !(isActive && tpl.highlightMode === 'box')) {
        ctx.strokeText(word, 0, 0);
      }

      if (isActive) {
        ctx.fillStyle = tpl.highlightMode === 'box' && !behindMode ? '#090912' : accent;
      } else if (isPast) {
        ctx.fillStyle = textColor;
      } else {
        ctx.fillStyle = behindMode ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.82)';
      }

      ctx.fillText(word, 0, 0);
      ctx.restore();

      xCursor += ww + gap;
    });

    ctx.restore();
  }

  function drawSpeakerSilhouette(ctx, w, h, time, speaking) {
    const cx = w * 0.5;
    const baseY = h * 1.02;
    const headY = h * (0.43 + Math.sin(time * 2.1) * 0.008);
    const scale = Math.min(w / 520, h / 760);
    const bob = speaking ? Math.sin(time * 8.5) * 2.5 : 0;

    ctx.save();
    // Shoulders & torso
    const bodyGrad = ctx.createLinearGradient(cx, headY + 50 * scale, cx, baseY);
    bodyGrad.addColorStop(0, '#1e1b33');
    bodyGrad.addColorStop(0.55, '#111021');
    bodyGrad.addColorStop(1, '#07060d');

    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(cx - 185 * scale, baseY);
    ctx.bezierCurveTo(
      cx - 182 * scale, headY + 135 * scale,
      cx - 95 * scale, headY + 100 * scale,
      cx - 38 * scale, headY + 95 * scale
    );
    ctx.lineTo(cx + 38 * scale, headY + 95 * scale);
    ctx.bezierCurveTo(
      cx + 95 * scale, headY + 100 * scale,
      cx + 182 * scale, headY + 135 * scale,
      cx + 185 * scale, baseY
    );
    ctx.closePath();
    ctx.fill();

    // Subtle rim light on shoulders
    ctx.strokeStyle = 'rgba(156, 98, 250, 0.42)';
    ctx.lineWidth = 3 * scale;
    ctx.stroke();

    // Neck
    ctx.fillStyle = '#181529';
    roundRect(ctx, cx - 28 * scale, headY + 58 * scale + bob, 56 * scale, 56 * scale, 16 * scale);
    ctx.fill();

    // Head
    const headGrad = ctx.createRadialGradient(
      cx - 24 * scale, headY - 22 * scale + bob, 14 * scale,
      cx, headY + bob, 92 * scale
    );
    headGrad.addColorStop(0, '#302952');
    headGrad.addColorStop(0.65, '#1a162e');
    headGrad.addColorStop(1, '#0c0b16');

    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.ellipse(cx, headY + bob, 68 * scale, 82 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rim highlight (studio key light)
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.48)';
    ctx.lineWidth = 2.5 * scale;
    ctx.beginPath();
    ctx.ellipse(cx, headY + bob, 68 * scale, 82 * scale, 0, -Math.PI * 0.85, Math.PI * 0.12);
    ctx.stroke();

    // Stylized studio headphones arc + cups
    ctx.strokeStyle = '#9c62fa';
    ctx.lineWidth = 9 * scale;
    ctx.beginPath();
    ctx.arc(cx, headY - 6 * scale + bob, 72 * scale, Math.PI * 1.06, Math.PI * 1.94);
    ctx.stroke();

    ctx.fillStyle = '#241e3d';
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2 * scale;
    roundRect(ctx, cx - 84 * scale, headY - 26 * scale + bob, 22 * scale, 56 * scale, 10 * scale);
    ctx.fill(); ctx.stroke();
    roundRect(ctx, cx + 62 * scale, headY - 26 * scale + bob, 22 * scale, 56 * scale, 10 * scale);
    ctx.fill(); ctx.stroke();

    // Animated sound ring when speaking
    if (speaking) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 14);
      ctx.strokeStyle = `rgba(52, 211, 153, ${0.22 + pulse * 0.3})`;
      ctx.lineWidth = 2 * scale;
      ctx.beginPath();
      ctx.arc(cx, headY + bob, 94 * scale + pulse * 10 * scale, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Lapel mic icon
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = speaking ? '#34d399' : '#64748b';
    ctx.lineWidth = 2 * scale;
    roundRect(ctx, cx - 10 * scale, headY + 148 * scale, 20 * scale, 32 * scale, 10 * scale);
    ctx.fill(); ctx.stroke();

    ctx.restore();
  }

  function drawBrollCard(ctx, w, h, broll, time) {
    const prog = Math.max(0, Math.min(1, (time - broll.start) / 0.35));
    const ease = 1 - Math.pow(1 - prog, 3);
    const cardW = Math.min(w * 0.68, 340);
    const cardH = 78;
    const x = w * 0.5 - cardW / 2;
    const y = h * 0.14 + (1 - ease) * -28;

    ctx.save();
    ctx.globalAlpha = ease;
    ctx.fillStyle = 'rgba(11, 11, 24, 0.88)';
    ctx.strokeStyle = broll.color;
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, cardW, cardH, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = broll.color;
    ctx.beginPath();
    ctx.arc(x + 26, y + cardH / 2, 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = "700 18px 'JetBrains Mono', monospace";
    ctx.fillText(broll.title, x + 46, y + 32);

    ctx.fillStyle = 'rgba(203, 213, 225, 0.85)';
    ctx.font = "500 14px 'Plus Jakarta Sans', sans-serif";
    ctx.fillText(broll.subtitle, x + 46, y + 54);
    ctx.restore();
  }

  function renderFrame(canvas, state, time) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const tpl =
      window.CAPCODE_DATA.templates.find((t) => t.id === state.templateId) ||
      window.CAPCODE_DATA.templates[0];
    const activeClip = state.clips.find((c) => time >= c.start && time < c.end) || null;
    const speaking = Boolean(activeClip && !activeClip.silence);
    const activeBroll = state.brollCues.find((b) => time >= b.start && time <= b.end) || null;

    ctx.clearRect(0, 0, w, h);

    // Apply grade filter on studio canvas scene
    ctx.save();
    ctx.filter = `brightness(${state.grade.brightness}%) contrast(${state.grade.contrast}%) saturate(${state.grade.saturation}%)`;

    // Rich dark studio backdrop
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#070614');
    bg.addColorStop(0.5, '#120a2c');
    bg.addColorStop(1, '#061322');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Ambient studio bokeh lights
    const orb1X = w * (0.2 + 0.08 * Math.sin(time * 0.7));
    const orb1Y = h * 0.25;
    const g1 = ctx.createRadialGradient(orb1X, orb1Y, 10, orb1X, orb1Y, w * 0.55);
    g1.addColorStop(0, 'rgba(156, 98, 250, 0.36)');
    g1.addColorStop(1, 'rgba(156, 98, 250, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);

    const orb2X = w * (0.82 + 0.06 * Math.cos(time * 0.5));
    const orb2Y = h * 0.58;
    const g2 = ctx.createRadialGradient(orb2X, orb2Y, 10, orb2X, orb2Y, w * 0.5);
    g2.addColorStop(0, 'rgba(34, 211, 238, 0.28)');
    g2.addColorStop(1, 'rgba(34, 211, 238, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);

    // Subtle studio grid lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.lineWidth = 1;
    const step = 48;
    for (let x = 0; x < w; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y < h; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    // If 3D Behind-Head Depth mode is ON, draw captions BEHIND the speaker!
    if (state.depth3d) {
      renderCaption(ctx, w, h, state, activeClip, time, tpl, true);
    }

    // Foreground talking-head subject
    drawSpeakerSilhouette(ctx, w, h, time, speaking);

    ctx.restore();

    // If silence gap, show subtle indicator pill
    if (activeClip && activeClip.silence) {
      ctx.save();
      ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
      ctx.lineWidth = 2;
      roundRect(ctx, w * 0.5 - 120, h * 0.68 - 22, 240, 44, 22);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.font = "700 16px 'JetBrains Mono', monospace";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SILENCE / DEAD AIR', w * 0.5, h * 0.68);
      ctx.restore();
    }

    // Standard front captions when 3D behind-head is OFF
    if (!state.depth3d) {
      renderCaption(ctx, w, h, state, activeClip, time, tpl, false);
    }

    // B-Roll / Motion Graphics Card overlay
    if (activeBroll && state.showBroll) {
      drawBrollCard(ctx, w, h, activeBroll, time);
    }

    // Live audio bar ribbon at top
    const bars = 24;
    const barW = 4;
    const barGap = 5;
    const totalBarW = bars * (barW + barGap);
    ctx.save();
    ctx.fillStyle = speaking ? 'rgba(52, 211, 153, 0.72)' : 'rgba(148, 163, 184, 0.25)';
    for (let i = 0; i < bars; i++) {
      const amp = speaking
        ? 8 + 20 * Math.abs(Math.sin(time * 9 + i * 0.6))
        : 4;
      const bx = w * 0.5 - totalBarW / 2 + i * (barW + barGap);
      roundRect(ctx, bx, 30 - amp / 2, barW, amp, 2);
      ctx.fill();
    }
    ctx.restore();

    // Vignette overlay
    if (state.grade.vignette > 0) {
      const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.28, w / 2, h / 2, Math.max(w, h) * 0.75);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, `rgba(0,0,0,${(state.grade.vignette / 100) * 0.78})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);
    }

    // Top retention progress bar
    const prog = Math.max(0, Math.min(1, time / (state.duration || 16)));
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(0, 0, w, 5);
    const pg = ctx.createLinearGradient(0, 0, w, 0);
    pg.addColorStop(0, '#9c62fa');
    pg.addColorStop(1, '#22d3ee');
    ctx.fillStyle = pg;
    ctx.fillRect(0, 0, w * prog, 5);
  }

  return { renderFrame };
})();
