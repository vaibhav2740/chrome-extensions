// Whose clock is running, from the picture. On most sites and streams the two clocks stand just above and just below
// the right end of the board, the same size and in the same place. The one that runs belongs to the side to move.
// chess.com fades the clock that is not running, so in a still picture one is clearly paler than the other
// (clockGlow). Two clocks that are equally bright (most broadcasts) say nothing here; in a playing video the one that
// ticks does (ClockWatch).

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const LEAST = 14; // a change of brightness smaller than this is noise

// The brightness of a part of a picture (RGBA, or grey already: channels 1), as rows of numbers.
function greyOf(img, x0, y0, x1, y1) {
  x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0));
  x1 = Math.min(img.width, Math.round(x1)); y1 = Math.min(img.height, Math.round(y1));
  const w = x1 - x0, h = y1 - y0;
  if (w < 1 || h < 1) return null;
  const px = new Float32Array(w * h);
  for (let y = 0, i = 0; y < h; y++) {
    const at = (y + y0) * img.width + x0;
    if (img.channels === 1) { for (let x = 0; x < w; x++) px[i++] = img.data[at + x]; continue; }
    for (let x = 0, o = at * 4; x < w; x++, o += 4) px[i++] = 0.299 * img.data[o] + 0.587 * img.data[o + 1] + 0.114 * img.data[o + 2];
  }
  return { w, h, px, x0, y0 };
}

// The strokes a row of a picture crosses: every clear change from bright to dark and back.
function strokes(g, y) {
  const sizes = [];
  const at = y * g.w;
  let lo = g.px[at], hi = lo, dir = 0, first = -1, last = -1;
  for (let x = 1; x < g.w; x++) {
    const v = g.px[at + x];
    if (dir >= 0 && v > hi) hi = v;
    if (dir <= 0 && v < lo) lo = v;
    if (dir >= 0 && hi - v > LEAST && (dir > 0 || hi - v >= v - lo)) { if (dir) sizes.push(hi - lo); else first = x; dir = -1; last = x; lo = v; }
    else if (dir <= 0 && v - lo > LEAST) { if (dir) sizes.push(hi - lo); else first = x; dir = 1; last = x; hi = v; }
  }
  return { sizes, first, last };
}

// Lines of text in a part of the picture: { y0, y1, right (x of the last stroke), contrast }.
function textLines(g, minH, maxH) {
  const out = [];
  let run = null;
  const close = () => {
    if (run) run.rows.length -= run.thin;
    if (run && run.rows.length >= minH && run.rows.length <= maxH) {
      out.push({ y0: run.y0, y1: run.y0 + run.rows.length, right: Math.max(...run.rows.map((r) => r.last)), contrast: median(run.rows.filter((r) => r.size).map((r) => r.size)) });
    }
    run = null;
  };
  for (let y = 0; y < g.h; y++) {
    const s = strokes(g, y);
    // "1:46" crosses five strokes or more, the edges of a box two; a few rows of a figure can have fewer than four
    if (s.sizes.length < 4) {
      if (run && s.sizes.length >= 2 && run.thin < maxH / 6) { run.thin++; run.rows.push({ last: s.last, size: 0 }); } else close();
      continue;
    }
    const sorted = [...s.sizes].sort((a, b) => a - b);
    if (!run) run = { y0: y, rows: [], thin: 0 }; // thin: rows with few strokes at the end so far
    run.thin = 0;
    run.rows.push({ last: s.last, size: sorted[Math.floor(sorted.length * 0.7)] });
  }
  close();
  return out;
}

// img: { width, height, data (RGBA; grey with channels: 1) }; box: [x0, y0, x1, y1] of the board, lined up exactly.
// -> 'top' | 'bottom': the side whose clock is lit, or null
export function clockGlow(img, box) {
  const w = box[2] - box[0];
  if (w < 200) return null; // digits too small to compare
  // the whole clock first; then only its last digits, in case something is drawn over the rest (a stream's pop-up)
  // (one figure and a half: a part of one must not pass for a small line of text)
  return glowFrom(img, box, w, 0.87, 0.014) || glowFrom(img, box, w, 0.93, 0.0155);
}

function glowFrom(img, box, w, from, least) {
  const x0 = box[0] + from * w, x1 = box[2];
  const strips = [
    greyOf(img, x0, box[1] - 0.1 * w, x1, box[1] - 0.004 * w),
    greyOf(img, x0, box[3] + 0.004 * w, x1, box[3] + 0.1 * w),
  ];
  if (!strips[0] || !strips[1]) return null;
  const lines = strips.map((g) => textLines(g, Math.max(6, least * w), 0.05 * w));
  let best = null;
  for (const a of lines[0]) {
    for (const b of lines[1]) {
      const ha = a.y1 - a.y0, hb = b.y1 - b.y0;
      if (Math.min(ha, hb) < 0.7 * Math.max(ha, hb) || Math.abs(a.right - b.right) > 0.03 * w) continue;
      const lit = Math.max(a.contrast, b.contrast), pale = Math.min(a.contrast, b.contrast);
      if (lit < 130 || lit < 1.6 * pale) continue;
      if (!best || lit / pale > best.k) best = { k: lit / pale, side: a.contrast > b.contrast ? 'top' : 'bottom' };
    }
  }
  return best && best.side;
}

// Which clock ticks. Give it a picture of the board and what is around it about three times a second (add); once one
// clock has changed three times at a clock's pace, while its counterpart at the other end of the board stood still, it
// says which. Cameras, chats and animations change too much, too fast, or have no such counterpart.
//   still: the first picture is the one the position was read from, so a clock lit in it is an answer already
//   s: { px (grey), w, h, box (of the board in it), t (ms of the video) }
//   -> 'top' | 'bottom', 'moved' when the board itself changed (a move: start again), or null
export class ClockWatch {
  constructor(still = false) { this.still = still; this.last = null; this.looks = 0; this.places = []; }

  add(s) {
    const prev = this.last;
    this.last = s;
    if (!prev) return !this.still ? null : clockGlow({ width: s.w, height: s.h, data: s.px, channels: 1 }, s.box);
    if (prev.w !== s.w || prev.h !== s.h) return 'moved';
    if (s.t - prev.t < 40) return null; // the same picture of the video
    this.looks++;
    const [x0, y0, x1, y1] = s.box, w = x1 - x0;
    const cell = Math.max(3, Math.round(0.011 * w)), nx = Math.floor(s.w / cell), ny = Math.floor(s.h / cell);
    const hot = new Uint8Array(nx * ny);
    let onBoard = 0;
    for (let cy = 0; cy < ny; cy++) {
      for (let cx = 0; cx < nx; cx++) {
        let d = 0;
        for (let y = cy * cell; y < (cy + 1) * cell; y++) for (let x = cx * cell, o = y * s.w + x; x < (cx + 1) * cell; x++, o++) d += Math.abs(s.px[o] - prev.px[o]);
        if (d < 12 * cell * cell) continue;
        const mx = (cx + 0.5) * cell, my = (cy + 0.5) * cell;
        if (mx > x0 && mx < x1 && my > y0 && my < y1) onBoard++; else hot[cy * nx + cx] = 1;
      }
    }
    if (onBoard > 36) return 'moved'; // about a third of a square: more than a pointer
    for (const b of patches(hot, nx, ny)) {
      const bw = (b.x1 - b.x0 + 1) * cell, bh = (b.y1 - b.y0 + 1) * cell;
      if (bw > 0.2 * w || bh > 0.075 * w) continue; // larger than the digits of a clock
      const cx = (b.x0 + b.x1 + 1) / 2 * cell, cy = (b.y0 + b.y1 + 1) / 2 * cell;
      let p = this.places.find((q) => Math.abs(q.y - cy) < 0.025 * w && Math.abs(q.x - cx) < 0.08 * w);
      if (!p) this.places.push(p = { x: cx, y: cy, at: [] });
      if (p.at.at(-1) !== s.t) p.at.push(s.t);
    }
    return this.verdict(s, w);
  }

  verdict(s, w) {
    const middle = (s.box[1] + s.box[3]) / 2;
    const ticking = this.places.filter((p) => {
      if (Math.abs(p.y - middle) < 0.04 * w || p.at.length < 3) return false;
      const gaps = p.at.slice(1).map((t, i) => t - p.at[i]);
      const seconds = gaps.every((g) => g > 550 && g < 1500);
      const tenths = p.at.length >= 6 && p.at.length >= 0.85 * this.looks; // the last seconds, shown with tenths
      if (!seconds && !tenths) return false;
      const other = { x: p.x, y: 2 * middle - p.y };
      const still = !this.places.some((q) => q !== p && Math.abs(q.y - other.y) < 0.06 * w && Math.abs(q.x - other.x) < 0.12 * w);
      return still && this.digits(s, p, w) && this.digits(s, other, w);
    });
    const sides = new Set(ticking.map((p) => (p.y < middle ? 'top' : 'bottom')));
    return sides.size === 1 ? [...sides][0] : null;
  }

  // Is there a line of digits here?
  digits(s, p, w) {
    const g = greyOf({ width: s.w, height: s.h, data: s.px, channels: 1 }, p.x - 0.1 * w, p.y - 0.055 * w, p.x + 0.1 * w, p.y + 0.055 * w);
    return !!g && textLines(g, Math.max(5, 0.014 * w), 0.06 * w).some((l) => l.contrast > 40);
  }
}

// Changed cells that touch (or nearly), as rectangles.
function patches(hot, nx, ny) {
  const out = [];
  for (let i = 0; i < hot.length; i++) {
    if (!hot[i]) continue;
    const b = { x0: nx, y0: ny, x1: 0, y1: 0 }, todo = [i];
    hot[i] = 0;
    while (todo.length) {
      const k = todo.pop(), x = k % nx, y = (k - x) / nx;
      b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const X = x + dx, Y = y + dy;
        if (X >= 0 && Y >= 0 && X < nx && Y < ny && hot[Y * nx + X]) { hot[Y * nx + X] = 0; todo.push(Y * nx + X); }
      }
    }
    out.push(b);
  }
  return out;
}
