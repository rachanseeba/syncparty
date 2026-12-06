// Frame renderer shared by grid phones, the host preview and the authoring
// preview. A frame is a pure function of (timeline, show time, view), drawn in
// one pass inside a single rAF callback, so a cut never shows half-drawn.
import { applyView, canvasSize, visibleRect, rectsOverlap, figureBoxes } from './layout.js';
import { drawFigure, DEFAULT_PALETTE, getPose, fitScale, partScaleFor } from './figure.js';
import { drawEffects, ELECTRIC, mulberry32 } from './effects.js';
import { segmentAt, poseAt, hatAt, scaleAt, figureLayout, rippleDelay, revealAt } from './timeline.js';

const FLASH_MS = 45; // "one frame" of black on a cut, robust to 30-120Hz screens

/**
 * R = {
 *   c: compiled timeline, t: show ms (may be negative), view: {rect, pxW, pxH, flipV, mirrorH},
 *   opts: {style, intensity, flashOnCut, palette, finaleText},
 *   finale: null | {beatT, beat, celebrateT}   (ms since finale anchor / since the celebration; null = not yet)
 *   test: null | {kind:'readability', scale} | {kind:'sync', now}
 * }
 */
export function renderFrame(ctx, R) {
  const { view } = R;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, view.pxW, view.pxH);
  const c = R.c;
  if (!c) return;
  const g = c.grid;
  const opts = R.opts || {};
  applyView(ctx, view, g);
  const vis = visibleRect(view, g);

  if (R.test?.kind === 'readability') drawReadabilityTest(ctx, c, R.test.scale || { mode: 'grid' }, opts);
  else if (R.test?.kind === 'sync') drawSyncTest(ctx, g, R.test.now);
  else if (R.finale) drawFinale(ctx, g, { ...R.finale, text: opts.finaleText });
  else if (R.t >= 0) {
    const seg = segmentAt(c, R.t);
    if (seg) {
      if (seg.type === 'pattern') drawEffects(ctx, seg, R.t, g);
      else if (seg.type === 'transition') drawReveal(ctx, c, seg, R.t, opts);
      else if (seg.type === 'figure') drawFigureSegment(ctx, c, seg, R.t, opts, vis);
      else if (seg.type === 'finale') drawFinale(ctx, g, { beatT: R.t - seg.start_ms, beat: 60000 / (seg.bpm || c.tl.bpm || 100), celebrateT: celebrateFromSeg(seg, R.t, c), text: opts.finaleText });
    }
  }

  // intensity cap: scale everything toward black
  const cap = opts.intensity ?? 0.8;
  if (cap < 1) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1 - cap;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, view.pxW, view.pxH);
    ctx.globalAlpha = 1;
  }
}

function celebrateFromSeg(seg, t, c) {
  if (seg.celebrate_after_beats == null) return null;
  const at = seg.start_ms + seg.celebrate_after_beats * (60000 / (seg.bpm || c.tl.bpm || 100));
  return t >= at ? t - at : null;
}

// Blink windows on a figure segment (drum rolls): seg.blinks = [{t, dur,
// period, colors}]. Each period has an "on" half (figure) and an "off" half
// (figure hidden, colour flash over the whole grid).
function blinkAt(seg, t) {
  for (const b of seg.blinks || []) {
    if (t < b.t || t >= b.t + b.dur) continue;
    const n = (t - b.t) / (b.period || 128);
    if (n % 1 < 0.5) return null;
    const cols = b.colors || [ELECTRIC.cyan, ELECTRIC.magenta];
    return { color: cols[Math.floor(n) % cols.length], level: b.level ?? 0.5 };
  }
  return null;
}

function drawFigureSegment(ctx, c, seg, t, opts, vis) {
  const { kf, scale } = scaleAt(seg, t);
  if (opts.flashOnCut && kf && kf._cut && t - kf.t < FLASH_MS) return; // black flash on a cut
  const blink = blinkAt(seg, t);
  if (blink) {
    const { w, h } = canvasSize(c.grid);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = blink.level;
    ctx.fillStyle = blink.color;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    return;
  }
  const L = figureLayout(c, scale);
  const mirrorVar = scale.variation === 'mirror';
  for (const box of L.boxes) {
    // a tossed hat can rise above its box, so pad the cull rect upward
    if (!rectsOverlap({ x: box.x, y: box.y - box.h * 0.2, w: box.w, h: box.h * 1.2 }, vis)) continue;
    const te = t - rippleDelay(scale, box, L, c.beat);
    drawFigure(ctx, poseAt(seg, te), {
      box, S: L.S, k: L.k, style: opts.style, palette: opts.palette || DEFAULT_PALETTE,
      mirror: mirrorVar && box.j % 2 === 1,
      hat: hatAt(seg, te, L.maxToss),
    });
  }
}

function drawReveal(ctx, c, seg, t, opts) {
  const L = figureLayout(c, { mode: 'grid' });
  const rv = revealAt(seg, t, c.beat);
  if (rv.hat <= 0) return; // the black hold
  drawFigure(ctx, getPose(seg.pose || 'idle_a'), {
    box: L.boxes[0], S: L.S, k: L.k, style: opts.style,
    palette: opts.palette || DEFAULT_PALETTE, reveal: rv, hatFloat: rv.float,
  });
}

// Static hat/gloves/shoes at a given scale, to judge readability through the glass.
function drawReadabilityTest(ctx, c, scale, opts) {
  const L = figureLayout(c, scale);
  for (const box of L.boxes) {
    drawFigure(ctx, getPose('arms_v'), { box, S: L.S, k: L.k, style: opts.style, palette: opts.palette || DEFAULT_PALETTE });
  }
}

// Sync test: a bar sweeping across the whole canvas once per second plus a
// full flash on each whole second. Film it in slow motion to see drift.
function drawSyncTest(ctx, g, now) {
  const { w, h } = canvasSize(g);
  const ms = ((now % 1000) + 1000) % 1000;
  if (ms < 80) {
    ctx.fillStyle = ELECTRIC.white;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  const x = (ms / 1000) * (w + 1) - 0.5;
  ctx.fillStyle = ELECTRIC.cyan;
  ctx.fillRect(x - 0.15, 0, 0.3, h);
  const sec = Math.floor(now / 1000) % 10;
  ctx.save();
  ctx.scale(0.01, 0.01);
  ctx.fillStyle = ELECTRIC.magenta;
  ctx.font = `900 ${Math.round(g.aspect * 60)}px Outfit, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let r = 0; r < g.rows; r++) for (let col = 0; col < g.cols; col++) ctx.fillText(String(sec), (col + 0.5) * 100, (r + 0.5) * g.aspect * 100);
  ctx.restore();
}

// Finale text: lines split by '/'. Empty = HAPPY / NEW YEAR / the coming
// year (next year from October, this year until then).
export function finaleLines(text) {
  const t = (text || '').trim();
  if (t) return t.split('/').map((x) => x.trim()).filter(Boolean).slice(0, 4);
  const d = new Date();
  return ['HAPPY', 'NEW YEAR', String(d.getFullYear() + (d.getMonth() >= 9 ? 1 : 0))];
}

// Finale on the grid: an electric pulse + ring on every beat; on the
// celebration, fireworks and the finale text across the whole grid.
export function drawFinale(ctx, g, F) {
  const { w, h } = canvasSize(g);
  const phase = ((F.beatT / F.beat) % 1 + 1) % 1;
  const beatN = Math.floor(F.beatT / F.beat);
  const pulse = Math.exp(-phase * 4);
  const cel = F.celebrateT != null ? Math.min(1, F.celebrateT / 1200) : 0;
  const col = beatN % 2 ? ELECTRIC.magenta : ELECTRIC.cyan;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const cx = w / 2, cy = h / 2, R = Math.hypot(w, h) / 2;
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
  grad.addColorStop(0, col);
  grad.addColorStop(0.6, ELECTRIC.violet);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = (0.15 + 0.6 * pulse) * (1 - cel * 0.85);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = (1 - phase) * 0.9 * (1 - cel);
  ctx.strokeStyle = ELECTRIC.white;
  const rr = 0.01 + phase * R;
  ctx.lineWidth = Math.min(0.7, rr);
  ctx.beginPath();
  ctx.arc(cx, cy, rr, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  if (cel > 0) {
    drawFireworks(ctx, g, F.celebrateT);
    drawFinaleText(ctx, g, finaleLines(F.text), cel, F.celebrateT);
  }
}

// Deterministic fireworks: burst i starts at i*BURST_MS, at a seeded spot.
const BURST_MS = 420, BURST_LIFE = 1600;
function drawFireworks(ctx, g, t) {
  const { w, h } = canvasSize(g);
  const cols = [ELECTRIC.cyan, ELECTRIC.magenta, ELECTRIC.lime, ELECTRIC.violet, ELECTRIC.white, ELECTRIC.blue];
  const size = Math.min(w, h);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  const last = Math.floor(t / BURST_MS);
  for (let i = Math.max(0, last - Math.ceil(BURST_LIFE / BURST_MS)); i <= last; i++) {
    const age = t - i * BURST_MS;
    if (age < 0 || age > BURST_LIFE) continue;
    const rng = mulberry32(5000 + i);
    const x = w * (0.1 + 0.8 * rng()), y = h * (0.08 + 0.84 * rng());
    const c1 = cols[Math.floor(rng() * cols.length)], c2 = cols[Math.floor(rng() * cols.length)];
    const u = age / BURST_LIFE;
    const rad = size * (0.16 + 0.14 * rng()) * (1 - Math.pow(1 - Math.min(1, u * 1.6), 3));
    const fall = size * 0.06 * u * u;
    const n = 16 + Math.floor(rng() * 8);
    const fade = Math.pow(1 - u, 1.4);
    // flash at the burst centre
    if (age < 120) {
      ctx.globalAlpha = 1 - age / 120;
      ctx.fillStyle = ELECTRIC.white;
      ctx.beginPath(); ctx.arc(x, y, size * 0.05, 0, Math.PI * 2); ctx.fill();
    }
    for (let p = 0; p < n; p++) {
      const a = (p / n) * Math.PI * 2 + rng() * 0.2;
      const r1 = rad, r0 = rad * 0.72;
      const px = x + Math.cos(a) * r1, py = y + Math.sin(a) * r1 + fall;
      ctx.strokeStyle = p % 2 ? c1 : c2;
      ctx.globalAlpha = fade * 0.9;
      ctx.lineWidth = size * 0.024;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0 + fall * 0.8);
      ctx.lineTo(px, py);
      ctx.stroke();
      // twinkle at the tip
      if ((Math.floor(age / 60) + p) % 3) {
        ctx.globalAlpha = fade;
        ctx.fillStyle = ELECTRIC.white;
        ctx.beginPath(); ctx.arc(px, py, size * 0.016, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  ctx.restore();
}

// Neon text: wide glow, then a bright core, each line fitted to the width.
function drawFinaleText(ctx, g, lines, a, t) {
  const { w, h } = canvasSize(g);
  const n = lines.length;
  const lineH = Math.min(h * 0.8 / n, h * 0.24);
  const top = h / 2 - (lineH * n) / 2;
  const cols = [ELECTRIC.cyan, ELECTRIC.magenta, ELECTRIC.lime, ELECTRIC.violet];
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.scale(0.01, 0.01);
  lines.forEach((txt, i) => {
    ctx.font = '900 100px Outfit, sans-serif';
    const mw = ctx.measureText(txt).width || 1;
    const size = Math.min((w * 0.92 * 100 * 100) / mw, lineH * 0.82 * 100);
    ctx.font = `900 ${Math.round(size)}px Outfit, sans-serif`;
    const x = (w / 2) * 100, y = (top + lineH * (i + 0.5)) * 100;
    const flick = 0.9 + 0.1 * Math.sin(t / 70 + i * 1.7);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = cols[i % cols.length];
    for (const [lw, al] of [[size * 0.22, 0.18], [size * 0.1, 0.45]]) {
      ctx.globalAlpha = a * al * flick;
      ctx.lineWidth = lw;
      ctx.strokeText(txt, x, y);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = a;
    ctx.fillStyle = ELECTRIC.white;
    ctx.fillText(txt, x, y);
  });
  ctx.restore();
}

// Crowd phone colour for the finale: electric pulse on the beat; after the
// celebration, fast colour flashes, in sync on every crowd phone.
export function crowdFrame(F) {
  const phase = ((F.beatT / F.beat) % 1 + 1) % 1;
  const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  if (F.celebrateT != null) {
    const cols = [ELECTRIC.cyan, ELECTRIC.magenta, ELECTRIC.lime, ELECTRIC.violet, ELECTRIC.white, ELECTRIC.blue];
    const tick = Math.floor(F.celebrateT / 180);
    const [r, g, b] = hex(cols[Math.floor(mulberry32(tick)() * cols.length)]);
    const k = 0.55 + 0.45 * Math.exp(-((F.celebrateT % 180) / 180) * 3);
    return { color: `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`, celebrate: true };
  }
  const pulse = Math.exp(-phase * 4);
  const beatN = Math.floor(F.beatT / F.beat);
  const [r, g, b] = hex(beatN % 2 ? ELECTRIC.magenta : ELECTRIC.cyan);
  const k = 0.12 + 0.88 * pulse;
  return { color: `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`, celebrate: false };
}

// Sizing helpers for UI readouts
export function layoutInfo(c, scale) {
  const L = figureLayout(c, scale);
  return { figures: L.boxes.length, hatSlots: L.read.hat, gloveSlots: L.read.glove, shoeSlots: L.read.shoe, partScale: L.k };
}

export { figureBoxes, fitScale, partScaleFor };
