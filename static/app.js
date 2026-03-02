/* ── AdLens Frontend ─────────────────────────────────────────────────────── */

// ── Background Particle Canvas ──────────────────────────────────────────────
(function initCanvas() {
  const canvas = document.getElementById('bg-canvas');
  const ctx = canvas.getContext('2d');
  let W, H, particles = [];

  const COLORS = ['rgba(162,89,255,', 'rgba(0,212,255,', 'rgba(255,94,170,'];

  function resize() {
    W = canvas.width = window.innerWidth;
    H = canvas.height = window.innerHeight;
  }

  function mkParticle() {
    return {
      x: Math.random() * W,
      y: Math.random() * H,
      r: Math.random() * 1.5 + 0.5,
      dx: (Math.random() - 0.5) * 0.3,
      dy: (Math.random() - 0.5) * 0.3,
      c: COLORS[Math.floor(Math.random() * COLORS.length)],
      a: Math.random() * 0.5 + 0.1,
    };
  }

  function init() {
    resize();
    particles = Array.from({ length: 80 }, mkParticle);
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    particles.forEach(p => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.c + p.a + ')';
      ctx.fill();
      p.x += p.dx;
      p.y += p.dy;
      if (p.x < 0 || p.x > W) p.dx *= -1;
      if (p.y < 0 || p.y > H) p.dy *= -1;
    });
    requestAnimationFrame(draw);
  }

  window.addEventListener('resize', resize);
  init();
  draw();
})();

// ── DOM References ───────────────────────────────────────────────────────────
const uploadZone    = document.getElementById('upload-zone');
const fileInput     = document.getElementById('file-input');
const uploadIcon    = document.getElementById('upload-icon');
const uploadText    = document.getElementById('upload-text');
const uploadPreview = document.getElementById('upload-preview');
const previewWrap   = document.getElementById('preview-media-wrap');
const previewName   = document.getElementById('preview-name');
const previewSize   = document.getElementById('preview-size');
const btnClear      = document.getElementById('btn-clear');
const uploadBrowse  = document.getElementById('upload-browse');
const btnAnalyze    = document.getElementById('btn-analyze');
const loadingSection= document.getElementById('loading-section');
const loadingStatus = document.getElementById('loading-status');
const resultsSection= document.getElementById('results-section');
const errorToast    = document.getElementById('error-toast');
const errorMsg      = document.getElementById('error-msg');
const errorClose    = document.getElementById('error-close');
const btnExport     = document.getElementById('btn-export');
const btnNew        = document.getElementById('btn-new');

let currentFile = null;
let lastResult  = null;

// ── File Handling ────────────────────────────────────────────────────────────
uploadZone.addEventListener('click', e => {
  if (e.target === btnClear || btnClear.contains(e.target)) return;
  fileInput.click();
});

uploadBrowse.addEventListener('click', e => { e.stopPropagation(); fileInput.click(); });

fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) setFile(fileInput.files[0]);
});

uploadZone.addEventListener('dragover', e => {
  e.preventDefault();
  uploadZone.classList.add('drag-over');
});

uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('drag-over'));

uploadZone.addEventListener('drop', e => {
  e.preventDefault();
  uploadZone.classList.remove('drag-over');
  const f = e.dataTransfer.files[0];
  if (f) setFile(f);
});

btnClear.addEventListener('click', e => { e.stopPropagation(); clearFile(); });

function setFile(file) {
  currentFile = file;
  uploadIcon.style.display = 'none';
  uploadText.style.display = 'none';
  uploadPreview.style.display = 'flex';

  previewName.textContent = file.name;
  previewSize.textContent = formatBytes(file.size);

  previewWrap.innerHTML = '';
  const url = URL.createObjectURL(file);

  if (file.type.startsWith('video/')) {
    const vid = document.createElement('video');
    vid.src = url;
    vid.controls = true;
    vid.muted = true;
    vid.style.maxHeight = '260px';
    previewWrap.appendChild(vid);
  } else {
    const img = document.createElement('img');
    img.src = url;
    img.alt = file.name;
    previewWrap.appendChild(img);
  }

  btnAnalyze.disabled = false;
}

function clearFile() {
  currentFile = null;
  fileInput.value = '';
  uploadPreview.style.display = 'none';
  uploadIcon.style.display = '';
  uploadText.style.display = '';
  previewWrap.innerHTML = '';
  btnAnalyze.disabled = true;
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

// ── Analysis Flow ────────────────────────────────────────────────────────────
btnAnalyze.addEventListener('click', runAnalysis);

async function runAnalysis() {
  if (!currentFile) return;

  // Show loading
  hideResults();
  showLoading();
  setStep('upload');

  const formData = new FormData();
  formData.append('file', currentFile);

  try {
    setStatus('Uploading file...');
    setStep('process');

    const resp = await fetch('/api/analyze', {
      method: 'POST',
      body: formData,
    });

    setStep('analyze');
    setStatus('Analyzing with Gemini AI...');

    if (!resp.ok) {
      const err = await resp.json().catch(() => ({ detail: 'Unknown error' }));
      throw new Error(err.detail || `HTTP ${resp.status}`);
    }

    const data = await resp.json();
    lastResult = data;

    setStep('done');
    setStatus('Done!');

    await sleep(600);
    hideLoading();
    renderResults(data);

  } catch (err) {
    hideLoading();
    showError(err.message);
  }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ── Loading Steps ────────────────────────────────────────────────────────────
const STEPS = ['upload', 'process', 'analyze', 'done'];

function setStep(name) {
  const idx = STEPS.indexOf(name);
  STEPS.forEach((s, i) => {
    const el = document.getElementById('step-' + s);
    el.classList.remove('active', 'done');
    if (i < idx) el.classList.add('done');
    else if (i === idx) el.classList.add('active');
  });
}

function setStatus(msg) { loadingStatus.textContent = msg; }

function showLoading() {
  loadingSection.style.display = 'flex';
  resultsSection.style.display = 'none';
}

function hideLoading() {
  loadingSection.style.display = 'none';
}

function hideResults() {
  resultsSection.style.display = 'none';
}

// ── Render Results ───────────────────────────────────────────────────────────
function renderResults(data) {
  const isVideo = data._meta?.file_type === 'video';

  // ── Summary Banner
  const badges = document.getElementById('summary-badges');
  badges.innerHTML = '';
  addBadge(badges, data.ad_type?.replace(/_/g, ' '), 'purple');
  addBadge(badges, data.ad_format, 'cyan');
  if (data.platform_optimized_for) addBadge(badges, data.platform_optimized_for, 'pink');
  if (data.target_audience) addBadge(badges, data.target_audience, 'orange');

  document.getElementById('summary-text').textContent = data.summary || '';

  // ── Scores
  animateScore('creativity', data.overall_rating?.creativity);
  animateScore('clarity', data.overall_rating?.clarity);
  animateScore('engagement', data.overall_rating?.engagement_potential);

  // ── CTA
  const ctaMain = document.getElementById('cta-main');
  ctaMain.innerHTML = '';

  if (data.cta?.text) {
    const pill = el('div', 'cta-pill');
    pill.innerHTML = `<span>◉</span> ${esc(data.cta.text)}`;
    ctaMain.appendChild(pill);
  }

  ctaMain.appendChild(fieldRow('Type', data.cta?.type, true));
  ctaMain.appendChild(fieldRow('Placement', data.cta?.placement));

  const tsSection = document.getElementById('cta-timestamps');
  const tsList    = document.getElementById('timestamps-list');
  const timestamps = data.cta?.timestamps || [];

  if (isVideo && timestamps.length > 0) {
    tsSection.style.display = 'block';
    tsList.innerHTML = '';
    timestamps.forEach(ts => {
      const chip = el('div', 'timestamp-chip');
      chip.textContent = ts;
      tsList.appendChild(chip);
    });
  } else {
    tsSection.style.display = 'none';
  }

  // ── Creative Concept
  document.getElementById('concept-text').textContent = data.creative_concept || '—';

  const hookBox = document.getElementById('hook-box');
  hookBox.innerHTML = '';
  if (data.hook_strategy) {
    hookBox.innerHTML = `<p class="box-label">Hook Strategy</p><p class="box-content">${esc(data.hook_strategy)}</p>`;
    hookBox.style.display = '';
  } else hookBox.style.display = 'none';

  const narrativeBox = document.getElementById('narrative-box');
  narrativeBox.innerHTML = '';
  if (data.narrative_structure) {
    narrativeBox.innerHTML = `<p class="box-label">Narrative</p><p class="box-content">${esc(data.narrative_structure)}</p>`;
    narrativeBox.style.display = '';
  } else narrativeBox.style.display = 'none';

  // ── Aesthetic
  const aGrid = document.getElementById('aesthetic-grid');
  aGrid.innerHTML = '';
  const ae = data.aesthetic || {};

  // Color palette
  if (ae.color_palette?.length) {
    const item = el('div', 'aesthetic-item span-2');
    item.innerHTML = `<span class="field-label">Color Palette</span>`;
    const swatches = el('div', 'color-swatches');
    ae.color_palette.forEach(c => {
      const sw = el('div', 'color-swatch');
      const hex = colorToHex(c);
      sw.style.background = hex;
      sw.setAttribute('data-color', c);
      sw.title = c;
      swatches.appendChild(sw);
    });
    item.appendChild(swatches);
    aGrid.appendChild(item);
  }

  aGrid.appendChild(aestheticField('Color Scheme', ae.color_scheme));
  aGrid.appendChild(aestheticField('Visual Style', ae.visual_style?.replace(/_/g, ' ')));
  aGrid.appendChild(aestheticField('Motion', ae.motion_style?.replace(/_/g, ' ')));
  aGrid.appendChild(aestheticField('Mood', ae.mood));

  if (ae.visual_effects?.length) {
    const item = el('div', 'aesthetic-item span-2');
    item.innerHTML = `<span class="field-label">Visual Effects</span>`;
    const tags = el('div', 'tag-list');
    ae.visual_effects.forEach(fx => {
      const t = el('span', 'tag');
      t.textContent = fx;
      tags.appendChild(t);
    });
    item.appendChild(tags);
    aGrid.appendChild(item);
  }

  if (ae.composition_notes) {
    const item = el('div', 'aesthetic-item span-2');
    item.innerHTML = `<span class="field-label">Composition</span><span class="field-val">${esc(ae.composition_notes)}</span>`;
    aGrid.appendChild(item);
  }

  if (ae.typography_style) {
    const item = el('div', 'aesthetic-item span-2');
    item.innerHTML = `<span class="field-label">Typography</span><span class="field-val">${esc(ae.typography_style)}</span>`;
    aGrid.appendChild(item);
  }

  // ── Audio
  const cardAudio = document.getElementById('card-audio');
  const audioGrid = document.getElementById('audio-grid');
  const mu = data.music_audio || {};

  if (isVideo && mu.present !== false) {
    cardAudio.style.display = '';
    audioGrid.innerHTML = '';

    audioGrid.appendChild(audioStat(mu.genre || '—', 'Genre'));
    audioGrid.appendChild(audioStat(mu.tempo || '—', 'Tempo'));
    audioGrid.appendChild(audioStat(mu.energy || '—', 'Energy'));
    audioGrid.appendChild(audioStat(mu.mood || '—', 'Mood'));

    if (mu.sound_effects?.length) {
      const item = el('div', 'sfx-list aesthetic-item');
      item.innerHTML = `<span class="field-label">Sound FX</span>`;
      const tags = el('div', 'tag-list');
      mu.sound_effects.forEach(sfx => {
        const t = el('span', 'tag');
        t.textContent = sfx;
        tags.appendChild(t);
      });
      item.appendChild(tags);
      audioGrid.appendChild(item);
    }

    if (mu.voice_over && mu.voice_over_content) {
      const box = el('div', 'voiceover-box');
      box.innerHTML = `<p class="box-label">Voice Over</p><p class="voiceover-text">"${esc(mu.voice_over_content)}"</p>`;
      audioGrid.appendChild(box);
    } else if (mu.voice_over) {
      const box = el('div', 'voiceover-box');
      box.innerHTML = `<p class="box-label">Voice Over</p><p class="voiceover-text">Present (content not transcribed)</p>`;
      audioGrid.appendChild(box);
    }
  } else {
    cardAudio.style.display = 'none';
  }

  // ── Strategy
  const stratGrid = document.getElementById('strategy-grid');
  stratGrid.innerHTML = '';

  if (data.target_audience) {
    const item = el('div', 'strategy-item');
    item.innerHTML = `<p class="field-label">Target Audience</p><p class="field-val">${esc(data.target_audience)}</p>`;
    stratGrid.appendChild(item);
  }

  if (data.gameplay_shown !== undefined) {
    const item = el('div', 'strategy-item');
    item.innerHTML = `<p class="field-label">Gameplay Shown</p><p class="field-val highlight">${data.gameplay_shown ? '✓ Yes' : '✗ No'}${data.gameplay_description ? ' — ' + esc(data.gameplay_description) : ''}</p>`;
    stratGrid.appendChild(item);
  }

  if (data.platform_optimized_for) {
    const item = el('div', 'strategy-item');
    item.innerHTML = `<p class="field-label">Platform</p><p class="field-val highlight">${esc(data.platform_optimized_for)}</p>`;
    stratGrid.appendChild(item);
  }

  // ── Key Messages
  const msgList = document.getElementById('messages-list');
  msgList.innerHTML = '';
  const msgs = data.key_messages || [];
  if (msgs.length) {
    msgs.forEach(m => {
      const li = document.createElement('li');
      li.textContent = m;
      msgList.appendChild(li);
    });
  } else {
    msgList.innerHTML = '<li>No key messages extracted.</li>';
  }

  // ── Key Moments Timeline
  renderTimeline(data);

  // Show results
  resultsSection.style.display = 'block';
  resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ── Score Animation ──────────────────────────────────────────────────────────
function animateScore(name, value) {
  const v = parseInt(value) || 0;
  document.getElementById('val-' + name).textContent = v;

  const ring = document.querySelector(`.ring-${name}`);
  if (!ring) return;

  const circumference = 201; // 2π×32
  const offset = circumference - (v / 10) * circumference;

  // Force reflow then animate
  ring.style.strokeDashoffset = circumference;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      ring.style.strokeDashoffset = offset;
    });
  });
}

// ── Helpers ──────────────────────────────────────────────────────────────────
function el(tag, cls = '') {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}

function esc(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function addBadge(container, text, color) {
  if (!text) return;
  const b = el('span', `badge badge-${color}`);
  b.textContent = text;
  container.appendChild(b);
}

function fieldRow(label, value, highlight = false) {
  const row = el('div', 'field-row');
  row.innerHTML = `<span class="field-label">${esc(label)}</span><span class="field-val${highlight ? ' highlight' : ''}">${esc(value || '—')}</span>`;
  return row;
}

function aestheticField(label, value) {
  const item = el('div', 'aesthetic-item');
  item.innerHTML = `<span class="field-label">${esc(label)}</span><span class="field-val">${esc(value || '—')}</span>`;
  return item;
}

function audioStat(value, label) {
  const stat = el('div', 'audio-stat');
  stat.innerHTML = `<span class="audio-stat-val">${esc(value)}</span><span class="audio-stat-label">${esc(label)}</span>`;
  return stat;
}

function colorToHex(color) {
  // If already looks like a hex return it, otherwise use as-is (named colors work in CSS)
  if (/^#[0-9a-fA-F]{3,6}$/.test(color)) return color;
  // Some named colors we can map
  const named = {
    black: '#000', white: '#fff', red: '#e74c3c', blue: '#3498db',
    green: '#2ecc71', yellow: '#f1c40f', orange: '#e67e22', purple: '#9b59b6',
    pink: '#ff69b4', cyan: '#00bcd4', teal: '#009688', gold: '#ffd700',
    gray: '#95a5a6', grey: '#95a5a6', brown: '#795548',
  };
  return named[color.toLowerCase()] || color;
}

// ── Toolbar Buttons ──────────────────────────────────────────────────────────
btnExport.addEventListener('click', () => {
  if (!lastResult) return;
  const blob = new Blob([JSON.stringify(lastResult, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'adlens-analysis.json';
  a.click();
  URL.revokeObjectURL(url);
});

btnNew.addEventListener('click', () => {
  clearFile();
  hideResults();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

// ── Error Toast ──────────────────────────────────────────────────────────────
function showError(msg) {
  errorMsg.textContent = msg;
  errorToast.style.display = 'flex';
}

errorClose.addEventListener('click', () => {
  errorToast.style.display = 'none';
});

// ── Key Moments Timeline ──────────────────────────────────────────────────────

const MOMENT_TYPE_LABELS = {
  hook_open:        'Hook Open',
  hook_end:         'Hook End',
  gameplay_reveal:  'Gameplay',
  tension_peak:     'Tension Peak',
  reward_moment:    'Reward',
  social_proof:     'Social Proof',
  feature_highlight:'Feature',
  cta_first:        'CTA First',
  cta_repeat:       'CTA Repeat',
  end_card:         'End Card',
  transition:       'Transition',
  emotional_peak:   'Emotional Peak',
};

function renderTimeline(data) {
  const section = document.getElementById('timeline-section');
  const track   = document.getElementById('timeline-track');
  track.innerHTML = '';

  const moments   = data.key_moments || [];
  const sessionId = data._meta?.session_id;
  const isVideo   = data._meta?.file_type === 'video';

  if (!isVideo || moments.length === 0) {
    section.style.display = 'none';
    return;
  }

  section.style.display = '';

  moments.forEach((moment, idx) => {
    const card = buildMomentCard(moment, sessionId, idx);
    track.appendChild(card);
  });
}

function buildMomentCard(moment, sessionId, idx) {
  const type  = moment.type || 'transition';
  const ts    = moment.timestamp || '0:00';
  const label = moment.label || MOMENT_TYPE_LABELS[type] || type;
  const desc  = moment.description || '';

  const card = el('div', 'moment-card');

  // Timeline dot
  const dot = el('div', `moment-dot dot-${type}`);
  card.appendChild(dot);

  // Frame thumbnail
  const frame = el('div', 'moment-frame');
  const tsOverlay = el('span', 'moment-ts');
  tsOverlay.textContent = ts;

  if (sessionId) {
    // Show spinner while loading
    const placeholder = el('div', 'frame-placeholder');
    placeholder.innerHTML = '<div class="frame-spinner"></div><span>Loading frame...</span>';
    frame.appendChild(placeholder);
    frame.appendChild(tsOverlay);

    // Fetch frame async
    fetchFrame(sessionId, ts).then(b64 => {
      frame.innerHTML = '';
      const img = document.createElement('img');
      img.src = `data:image/jpeg;base64,${b64}`;
      img.alt = label;
      img.loading = 'lazy';
      frame.appendChild(img);
      frame.appendChild(tsOverlay);

      // Open lightbox on click
      frame.addEventListener('click', () => openLightbox(img.src, ts, label, desc));
    }).catch(() => {
      frame.innerHTML = '';
      const errIcon = el('div', 'frame-placeholder');
      errIcon.innerHTML = '<span class="frame-error-icon">⚠</span><span>Frame unavailable</span>';
      frame.appendChild(errIcon);
      frame.appendChild(tsOverlay);
    });
  } else {
    // No session (shouldn't happen for video but handle gracefully)
    frame.innerHTML = '<div class="frame-placeholder"><span class="frame-error-icon">⬡</span></div>';
    frame.appendChild(tsOverlay);
  }

  card.appendChild(frame);

  // Info below frame
  const info = el('div', 'moment-info');

  const typeBadge = el('span', `moment-type-badge type-${type}`);
  typeBadge.textContent = MOMENT_TYPE_LABELS[type] || type.replace(/_/g, ' ');
  info.appendChild(typeBadge);

  const lbl = el('div', 'moment-label');
  lbl.textContent = label;
  info.appendChild(lbl);

  if (desc) {
    const d = el('div', 'moment-desc');
    d.textContent = desc;
    info.appendChild(d);
  }

  card.appendChild(info);
  return card;
}

async function fetchFrame(sessionId, timestamp) {
  const resp = await fetch(`/api/frame/${sessionId}?t=${encodeURIComponent(timestamp)}`);
  if (!resp.ok) throw new Error(`Frame fetch failed: ${resp.status}`);
  const data = await resp.json();
  return data.frame; // base64 string
}

// ── Lightbox ──────────────────────────────────────────────────────────────────
function openLightbox(src, ts, label, desc) {
  const box = el('div', 'lightbox');

  const img = document.createElement('img');
  img.src = src;
  img.alt = label;

  const caption = el('div', 'lightbox-caption');
  caption.innerHTML = `
    <span class="lightbox-ts">@ ${esc(ts)}</span><br>
    <strong>${esc(label)}</strong><br>
    <span>${esc(desc)}</span>
  `;

  box.appendChild(img);
  box.appendChild(caption);
  document.body.appendChild(box);

  box.addEventListener('click', () => box.remove());

  // Also close on Escape
  const onKey = e => { if (e.key === 'Escape') { box.remove(); document.removeEventListener('keydown', onKey); } };
  document.addEventListener('keydown', onKey);
}
