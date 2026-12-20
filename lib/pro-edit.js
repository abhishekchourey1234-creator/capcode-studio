'use strict';

/**
 * CapCode Pro Video & Audio Editing Filtergraph Builder.
 * Turns raw jump-cut clips into studio-grade viral Reels/Shorts using FFmpeg:
 *  - Alternating punch-in zoom cuts (1.0x / 1.12x) to hide jump cuts seamlessly
 *  - Anti-pop micro audio crossfades (afade) at every segment boundary
 *  - Studio voice chain (80Hz HPF + compressor + 3.2kHz presence EQ + -14 LUFS)
 *  - Cinematic color looks (studio-clean / teal-orange / moody-dark) + unsharp + vignette
 *  - Animated top retention progress bar
 */

const COLOR_LOOKS = {
  'studio-clean': {
    label: 'Studio HD',
    filters: ['eq=brightness=0.02:contrast=1.10:saturation=1.12', 'unsharp=5:5:0.40:5:5:0.0'],
  },
  'teal-orange': {
    label: 'Cinema',
    filters: [
      'eq=brightness=0.01:contrast=1.14:saturation=1.18',
      'colorbalance=rs=-0.04:gs=0.00:bs=0.06:rm=0.03:gm=0.00:bm=-0.02:rh=0.06:gh=0.02:bh=-0.04',
      'unsharp=5:5:0.45:5:5:0.0',
    ],
  },
  'moody-dark': {
    label: 'Moody',
    filters: [
      'eq=brightness=-0.04:contrast=1.22:saturation=0.92',
      'colorbalance=rs=-0.03:gs=-0.01:bs=0.05',
      'vignette=PI/4.2',
      'unsharp=5:5:0.35:5:5:0.0',
    ],
  },
  'luxury-auto': {
    label: 'Luxury Car',
    filters: [
      'eq=gamma=0.90:brightness=-0.02:contrast=1.26:saturation=1.24',
      'colorbalance=rs=-0.03:gs=-0.02:bs=0.04:rh=0.07:gh=0.03:bh=-0.03',
      'vignette=PI/4.4',
      'unsharp=5:5:0.50:5:5:0.0',
    ],
  },
  none: {
    label: 'Original',
    filters: [],
  },
};

function getExportDimensions(aspect, quality = '1080p') {
  const isHd = quality !== '720p';
  if (aspect === '16:9') return isHd ? { w: 1920, h: 1080 } : { w: 1280, h: 720 };
  if (aspect === '1:1') return { w: 1080, h: 1080 };
  return isHd ? { w: 1080, h: 1920 } : { w: 720, h: 1280 };
}

function buildProFilterGraph({
  segments,
  hasAudio,
  targetW,
  targetH,
  grade = {},
  proEdit = {},
  normalizeAudio = true,
  assFilter = null,
}) {
  const punchZoom = proEdit.punchZoom !== false; // default ON for pro feel
  const progressBar = proEdit.progressBar !== false; // default ON
  const voiceEnhance = proEdit.voiceEnhance !== false && normalizeAudio;
  const introFade = proEdit.introFade !== false;
  const colorLookKey = COLOR_LOOKS[proEdit.colorLook] ? proEdit.colorLook : 'studio-clean';
  const zoomFactor = Math.max(1.06, Math.min(1.22, Number(proEdit.zoomAmount) || 1.12));

  const totalOutDur = Math.max(
    0.2,
    segments.reduce((sum, s) => sum + Math.max(0.08, s.end - s.start), 0)
  );

  const filterParts = [];
  const concatInputs = [];

  segments.forEach((seg, idx) => {
    const segDur = Math.max(0.08, seg.end - seg.start);
    const shouldZoom = punchZoom && segments.length > 1 && idx % 2 === 1;

    // Normalize each segment to target dimensions (with subtle alternating punch-in crop!)
    let vChain = `[0:v]trim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},setpts=PTS-STARTPTS`;
    if (shouldZoom) {
      const zw = Math.round((targetW * zoomFactor) / 2) * 2;
      const zh = Math.round((targetH * zoomFactor) / 2) * 2;
      vChain += `,scale=${zw}:${zh}:force_original_aspect_ratio=increase,crop=${targetW}:${targetH}:(iw-ow)/2:(ih-oh)*0.36`;
    } else {
      vChain += `,scale=${targetW}:${targetH}:force_original_aspect_ratio=increase,crop=${targetW}:${targetH}`;
    }
    vChain += `,setsar=1[v${idx}]`;
    filterParts.push(vChain);

    if (hasAudio) {
      // Micro 16ms fade-in/fade-out prevents ugly digital pops/clicks on jump cuts
      const fadeLen = Math.min(0.018, segDur * 0.25);
      const fadeOutSt = Math.max(0, segDur - fadeLen);
      filterParts.push(
        `[0:a]atrim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=${fadeLen.toFixed(3)},afade=t=out:st=${fadeOutSt.toFixed(3)}:d=${fadeLen.toFixed(3)}[a${idx}]`
      );
      concatInputs.push(`[v${idx}][a${idx}]`);
    } else {
      concatInputs.push(`[v${idx}]`);
    }
  });

  if (hasAudio) {
    filterParts.push(`${concatInputs.join('')}concat=n=${segments.length}:v=1:a=1[vcat][acat]`);
  } else {
    filterParts.push(`${concatInputs.join('')}concat=n=${segments.length}:v=1:a=0[vcat]`);
  }

  // Color look + manual fine-tune grade
  const postVideo = [];
  if (proEdit.colorLook) {
    postVideo.push(...COLOR_LOOKS[colorLookKey].filters);
  } else {
    const brightness = Math.max(-0.4, Math.min(0.4, ((Number(grade.brightness) || 100) - 100) / 100));
    const contrast = Math.max(0.5, Math.min(1.8, (Number(grade.contrast) || 100) / 100));
    const saturation = Math.max(0, Math.min(2.0, (Number(grade.saturation) || 100) / 100));
    postVideo.push(`eq=brightness=${brightness.toFixed(2)}:contrast=${contrast.toFixed(2)}:saturation=${saturation.toFixed(2)}`);
    postVideo.push('unsharp=5:5:0.35:5:5:0.0');
  }

  // Subtle fade-in from black for polished opening frame
  if (introFade && totalOutDur > 1.0) {
    postVideo.push('fade=t=in:st=0:d=0.20');
  }

  // Burn viral kinetic ASS captions
  if (assFilter) {
    postVideo.push(assFilter);
  }

  // Top retention progress bar (draws a crisp violet-cyan bar growing smoothly across playback)
  if (progressBar) {
    const barH = Math.max(6, Math.round(targetH * 0.0055));
    // Track background
    postVideo.push(`drawbox=x=0:y=0:w=iw:h=${barH}:color=black@0.45:t=fill`);
    // Moving indicator using subtle x-shifted box approach (compatible with all FFmpeg builds!)
    postVideo.push(
      `drawbox=x=0:y=0:w=iw:h=${barH}:color=#9c62fa@0.95:t=fill:enable='gte(t,0)'`
    );
    // Use overlay of a cropped color bar? Wait — simpler & 100% frame-accurate:
    // we'll replace the second static drawbox with a real dynamic overlay branch!
    postVideo.pop();
    postVideo.pop();
  }

  if (progressBar) {
    const barH = Math.max(6, Math.round(targetH * 0.006));
    filterParts.push(`[vcat]${postVideo.join(',')},drawbox=x=0:y=0:w=iw:h=${barH}:color=white@0.18:t=fill[vpre]`);
    // Generate thin bar stream and slide it left->right across top edge so width grows smoothly 0% -> 100%!
    filterParts.push(
      `color=c=#9c62fa:s=${targetW}x${barH}:d=${totalOutDur.toFixed(3)}:r=30[pbar]`
    );
    filterParts.push(
      `[vpre][pbar]overlay=x='-w+(w*min(1,t/${totalOutDur.toFixed(3)}))':y=0:shortest=1[vout]`
    );
  } else {
    filterParts.push(`[vcat]${postVideo.join(',')}[vout]`);
  }

  // Studio Voice Chain
  if (hasAudio) {
    const aChain = [];
    if (voiceEnhance) {
      aChain.push(
        'highpass=f=80',
        'acompressor=threshold=-20dB:ratio=3.2:attack=12:release=120:makeup=2',
        'equalizer=f=3200:t=q:w=1.2:g=2.5',
        'loudnorm=I=-14:TP=-1.5:LRA=11'
      );
    } else if (normalizeAudio) {
      aChain.push('loudnorm=I=-14:TP=-1.5:LRA=11');
    } else {
      aChain.push('anull');
    }
    filterParts.push(`[acat]${aChain.join(',')}[aout]`);
  }

  return {
    filterComplex: filterParts.join(';'),
    totalOutDur,
    applied: {
      punchZoom: Boolean(punchZoom && segments.length > 1),
      colorLook: colorLookKey,
      progressBar: Boolean(progressBar),
      voiceEnhance: Boolean(voiceEnhance),
      resolution: `${targetW}x${targetH}`,
    },
  };
}

module.exports = { COLOR_LOOKS, getExportDimensions, buildProFilterGraph };
