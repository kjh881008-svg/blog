/* 2089 Storyboard Studio — conti frame & motion arrows (P1)
 *
 * A pure 2D annotation layer. It never touches the 3D scene, camera, object
 * coordinates or pose: it paints on top of a finished frame. The same drawing
 * code paints the live viewport and the exported PNG, so what the director sees
 * is exactly what the two captures contain.
 *
 *   AI 레퍼런스용 PNG  → base render only (no letters, arrows, guides)
 *   콘티용 PNG         → base + safe zone + motion arrows + SC | PANEL frame
 */

const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, "Courier New", monospace';

/* ink / paper palettes: paper = sketch mode, dark = 3D previz */
const T = {
  paper: {
    ink: 'rgba(26, 23, 19, 0.93)',
    soft: 'rgba(26, 23, 19, 0.42)',
    accent: 'rgba(163, 96, 16, 0.95)',
    band: 'rgba(248, 247, 244, 0.96)',
    bandLine: 'rgba(26, 23, 19, 0.34)',
    paper: '#f8f7f4',
  },
  dark: {
    ink: 'rgba(255, 255, 255, 0.94)',
    soft: 'rgba(255, 255, 255, 0.46)',
    accent: 'rgba(232, 163, 61, 0.95)',
    band: 'rgba(9, 9, 12, 0.93)',
    bandLine: 'rgba(255, 255, 255, 0.24)',
    paper: '#08080a',
  },
};

export function themeFor(mode) {
  return mode === 'sketch' ? 'paper' : 'dark';
}

/* ------------------------------------------------------------- arrow presets
 * x, y   : start point, fraction of the frame (0..1)
 * rot    : degrees, 0 = pointing right, 90 = down
 * len    : length as a fraction of the frame's short side
 *          (for zoom in/out: the inset frame's size)
 */
export const ARROW_PRESETS = [
  { kind: 'zoom-in', ko: '줌인', en: 'PUSH IN', def: { x: 0.5, y: 0.5, rot: 0, len: 0.62 } },
  { kind: 'zoom-out', ko: '줌아웃', en: 'PULL OUT', def: { x: 0.5, y: 0.5, rot: 0, len: 0.62 } },
  { kind: 'pan-l', ko: '팬 ←', en: 'PAN', def: { x: 0.76, y: 0.5, rot: 180, len: 0.5 } },
  { kind: 'pan-r', ko: '팬 →', en: 'PAN', def: { x: 0.24, y: 0.5, rot: 0, len: 0.5 } },
  { kind: 'tilt-up', ko: '틸트 ↑', en: 'TILT', def: { x: 0.5, y: 0.72, rot: -90, len: 0.4 } },
  { kind: 'tilt-down', ko: '틸트 ↓', en: 'TILT', def: { x: 0.5, y: 0.28, rot: 90, len: 0.4 } },
  { kind: 'move', ko: '인물 →', en: 'MOVE', def: { x: 0.26, y: 0.62, rot: -12, len: 0.34 } },
  { kind: 'move-curve', ko: '인물 곡선', en: 'MOVE', def: { x: 0.26, y: 0.6, rot: -18, len: 0.34, bend: 1 } },
];

export const PRESET_BY_KIND = Object.fromEntries(ARROW_PRESETS.map((p) => [p.kind, p]));

export function newArrow(kind) {
  const preset = PRESET_BY_KIND[kind] || ARROW_PRESETS[0];
  return {
    id: 'a' + Math.random().toString(36).slice(2, 8),
    kind: preset.kind,
    bend: 1,
    rot: 0,
    ...preset.def,
  };
}

export function isBoxArrow(a) {
  return a.kind === 'zoom-in' || a.kind === 'zoom-out';
}

/* --------------------------------------------------------------------- frame */
export function bandHeight(W, H, panel) {
  if (!panel) return 0;
  return Math.round(H * (panel.note ? 0.072 : 0.046));
}

function specText(panel) {
  const bits = [];
  if (panel.secs != null && panel.secs !== '') bits.push(`${Number(panel.secs).toFixed(1)}s`);
  if (panel.shot) bits.push(`${panel.shot}${panel.lens ? ' ' + panel.lens + 'mm' : ''}`);
  return bits.join(' · ');
}

function fitText(ctx, text, maxW) {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 2 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s.trimEnd() + '…';
}

function mono(size, weight = 600) {
  return `${weight} ${Math.round(size)}px ${MONO}`;
}

/** SC | PANEL header band inside the top of the frame + the frame border. */
export function drawPanel(ctx, W, H, panel, theme) {
  if (!panel) return;
  const t = T[theme] || T.paper;
  const bh = bandHeight(W, H, panel);
  const two = !!panel.note;
  const S = Math.min(W, H);
  const lw = Math.max(1, S * 0.0017);
  const pad = W * 0.024;

  ctx.save();
  ctx.fillStyle = t.band;
  ctx.fillRect(0, 0, W, bh);
  ctx.fillStyle = t.accent;
  ctx.fillRect(0, 0, Math.max(2, W * 0.007), bh);

  ctx.strokeStyle = t.bandLine;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(0, bh - lw / 2);
  ctx.lineTo(W, bh - lw / 2);
  ctx.stroke();

  ctx.textBaseline = 'alphabetic';
  const f1 = bh * (two ? 0.30 : 0.36);
  const y1 = bh * (two ? 0.42 : 0.65);
  ctx.font = mono(f1, 700);
  ctx.fillStyle = t.ink;
  ctx.textAlign = 'left';
  ctx.fillText(`SC ${panel.sc || '001'} | PANEL ${panel.no || 1}`, pad, y1);

  const spec = specText(panel);
  if (spec) {
    ctx.font = mono(bh * (two ? 0.235 : 0.28), 500);
    ctx.fillStyle = t.soft;
    ctx.textAlign = 'right';
    ctx.fillText(spec, W - pad, y1 - Math.round(f1 * 0.03));
  }

  if (two) {
    ctx.font = mono(bh * 0.205, 500);
    ctx.fillStyle = t.ink;
    ctx.textAlign = 'left';
    ctx.globalAlpha = 0.82;
    ctx.fillText(fitText(ctx, panel.note, W - pad * 2), pad, bh * 0.86);
    ctx.globalAlpha = 1;
  }

  /* frame border */
  ctx.strokeStyle = t.soft;
  ctx.lineWidth = lw;
  ctx.strokeRect(lw / 2, lw / 2, W - lw, H - lw);
  ctx.restore();
}

/** title-safe dashed rectangle, starting under the header band */
export function drawSafe(ctx, W, H, theme, top = 0) {
  const t = T[theme] || T.paper;
  const S = Math.min(W, H);
  const lw = Math.max(1, S * 0.0016);
  const inset = 0.045;
  const y0 = top + (H - top) * 0.038;
  const y1 = H - H * 0.038;
  ctx.save();
  ctx.strokeStyle = t.soft;
  ctx.lineWidth = lw;
  ctx.setLineDash([lw * 7, lw * 6]);
  ctx.strokeRect(W * inset, y0, W * (1 - inset * 2), y1 - y0);
  ctx.restore();
}

/* -------------------------------------------------------------------- arrows */
function geom(a, W, H) {
  const S = Math.min(W, H);
  const r = ((a.rot || 0) * Math.PI) / 180;
  const L = Math.max(S * 0.05, (a.len || 0.35) * S);
  const sx = a.x * W;
  const sy = a.y * H;
  return { sx, sy, r, L, S, ex: sx + Math.cos(r) * L, ey: sy + Math.sin(r) * L };
}

function head(ctx, x, y, ang, lw) {
  const L = lw * 7.6;
  const s = 0.44;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - Math.cos(ang - s) * L, y - Math.sin(ang - s) * L);
  ctx.lineTo(x - Math.cos(ang + s) * L, y - Math.sin(ang + s) * L);
  ctx.closePath();
  ctx.fill();
}

function dot(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function arrowLine(ctx, sx, sy, ex, ey, lw, { tail = false, bar = false } = {}) {
  const ang = Math.atan2(ey - sy, ex - sx);
  if (bar) {
    const px = Math.cos(ang + Math.PI / 2) * lw * 5;
    const py = Math.sin(ang + Math.PI / 2) * lw * 5;
    ctx.beginPath();
    ctx.moveTo(sx - px, sy - py);
    ctx.lineTo(sx + px, sy + py);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(sx + (tail ? Math.cos(ang) * lw * 2.2 : 0), sy + (tail ? Math.sin(ang) * lw * 2.2 : 0));
  ctx.lineTo(ex - Math.cos(ang) * lw * 4.4, ey - Math.sin(ang) * lw * 4.4);
  ctx.stroke();
  if (tail) dot(ctx, sx, sy, lw * 2.3);
  head(ctx, ex, ey, ang, lw);
}

function drawOne(ctx, a, W, H, lw, t) {
  ctx.strokeStyle = t.ink;
  ctx.fillStyle = t.ink;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (isBoxArrow(a)) {
    const w = (a.len || 0.6) * W;
    const h = (a.len || 0.6) * H;
    const cx = a.x * W;
    const cy = a.y * H;
    const x0 = cx - w / 2;
    const y0 = cy - h / 2;
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = lw * 0.85;
    ctx.strokeRect(x0, y0, w, h);
    ctx.restore();
    const d = Math.min(w, h) * 0.17;
    const inw = a.kind === 'zoom-in';
    for (const i of [-1, 1]) {
      for (const j of [-1, 1]) {
        const px = cx + (i * w) / 2;
        const py = cy + (j * h) / 2;
        const ux = (-i * Math.SQRT1_2);
        const uy = (-j * Math.SQRT1_2);
        if (inw) arrowLine(ctx, px, py, px + ux * d, py + uy * d, lw);
        else arrowLine(ctx, px + ux * d, py + uy * d, px, py, lw);
      }
    }
    return;
  }

  const g = geom(a, W, H);
  if (a.kind === 'pan-l' || a.kind === 'pan-r' || a.kind === 'tilt-up' || a.kind === 'tilt-down') {
    arrowLine(ctx, g.sx, g.sy, g.ex, g.ey, lw, { bar: true });
    return;
  }
  if (a.kind === 'move-curve') {
    const mx = (g.sx + g.ex) / 2;
    const my = (g.sy + g.ey) / 2;
    const bend = (a.bend == null ? 1 : a.bend) * g.L * 0.34;
    const cx = mx - Math.sin(g.r) * bend;
    const cy = my + Math.cos(g.r) * bend;
    ctx.beginPath();
    ctx.moveTo(g.sx, g.sy);
    ctx.quadraticCurveTo(cx, cy, g.ex, g.ey);
    ctx.stroke();
    dot(ctx, g.sx, g.sy, lw * 2.3);
    head(ctx, g.ex, g.ey, Math.atan2(g.ey - cy, g.ex - cx), lw);
    return;
  }
  arrowLine(ctx, g.sx, g.sy, g.ex, g.ey, lw, { tail: true });
}

export function drawArrows(ctx, W, H, arrows, theme, opts = {}) {
  if (!arrows || !arrows.length) return;
  const t = T[theme] || T.paper;
  const lw = Math.max(1.2, Math.min(W, H) * 0.0027);
  for (const a of arrows) drawOne(ctx, a, W, H, lw, t);
  if (opts.ui && opts.selected) {
    const a = arrows.find((x) => x.id === opts.selected);
    if (a) drawSelection(ctx, a, W, H, t, lw);
  }
}

function drawSelection(ctx, a, W, H, t, lw) {
  const tip = arrowTip(a, W, H);
  let box;
  if (isBoxArrow(a)) {
    const w = (a.len || 0.6) * W;
    const h = (a.len || 0.6) * H;
    box = { x: a.x * W - w / 2, y: a.y * H - h / 2, w, h };
  } else {
    const g = geom(a, W, H);
    const pad = lw * 10;
    box = {
      x: Math.min(g.sx, g.ex) - pad,
      y: Math.min(g.sy, g.ey) - pad,
      w: Math.abs(g.ex - g.sx) + pad * 2,
      h: Math.abs(g.ey - g.sy) + pad * 2,
    };
  }
  ctx.save();
  ctx.strokeStyle = t.accent;
  ctx.lineWidth = Math.max(1, lw * 0.8);
  ctx.setLineDash([lw * 3, lw * 3]);
  ctx.strokeRect(box.x, box.y, box.w, box.h);
  ctx.setLineDash([]);
  ctx.fillStyle = t.accent;
  ctx.beginPath();
  ctx.arc(tip.x, tip.y, Math.max(7, lw * 3.4), 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = Math.max(1, lw * 0.7);
  ctx.beginPath();
  ctx.arc(tip.x, tip.y, Math.max(7, lw * 3.4) + 1.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** the draggable handle: arrow tip, or the top edge centre of a zoom box */
export function arrowTip(a, W, H) {
  if (isBoxArrow(a)) return { x: a.x * W, y: a.y * H - ((a.len || 0.6) * H) / 2 };
  const g = geom(a, W, H);
  return { x: g.ex, y: g.ey };
}

function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy || 1;
  let t = ((px - x1) * dx + (py - y1) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/** topmost arrow under a point (px, py in frame pixels) */
export function arrowHit(arrows, px, py, W, H) {
  if (!arrows || !arrows.length) return null;
  const tol = Math.max(12, Math.min(W, H) * 0.016);
  for (let i = arrows.length - 1; i >= 0; i -= 1) {
    const a = arrows[i];
    if (isBoxArrow(a)) {
      const w = (a.len || 0.6) * W;
      const h = (a.len || 0.6) * H;
      const x0 = a.x * W - w / 2;
      const y0 = a.y * H - h / 2;
      if (px >= x0 - tol && px <= x0 + w + tol && py >= y0 - tol && py <= y0 + h + tol) return a;
      continue;
    }
    const g = geom(a, W, H);
    if (segDist(px, py, g.sx, g.sy, g.ex, g.ey) <= tol) return a;
  }
  return null;
}

/* ------------------------------------------------------------------ capture */
/** base render → annotation composite (safe zone, arrows, SC | PANEL band) */
export function composeConti(base, W, H, { arrows, panel, theme, safe = true } = {}) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  ctx.drawImage(base, 0, 0, W, H);
  const top = bandHeight(W, H, panel);
  if (safe) drawSafe(ctx, W, H, theme, top);
  if (arrows && arrows.length) drawArrows(ctx, W, H, arrows, theme);
  if (panel) drawPanel(ctx, W, H, panel, theme);
  return c.toDataURL('image/png');
}
