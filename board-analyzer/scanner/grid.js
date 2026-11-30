// Finding a drawn chess board exactly, without a neural network.
//
// A board on a screen (a stream, a video, a diagram) is an upright 8x8 grid of two alternating colours. Where four
// squares meet, the picture looks like an X: two opposite quarters light, the other two dark. A board has exactly
// 7 x 7 such meeting points, evenly spaced, and from one to the next the X flips. Nothing else in a video looks like
// that: not a webcam, not an evaluation bar next to the board, not a real board filmed at an angle. So the finder
// looks for that 7 x 7 pattern at every position and size, then measures the grid lines to a fraction of a pixel.
//
// Pieces do not matter (they sit in the middle of squares, the meeting points are at the corners), nor do highlights,
// arrows, coordinates or the colours of the board.
//
// An "image" is { width, height, data } with data an RGBA byte array (or RGB, with channels: 3). Pure JavaScript:
// worker, page and Node.

const CONTRAST = 10; // grey levels (of 255) between the two square colours at which a meeting point counts fully
const MIN_PITCH = 8, MAX_PITCH = 16; // square sizes looked for at each level of the pyramid (pixels of that level)
const FOUND = 30; // of 49 meeting points (each -1..1) for a place to be worth a closer look
const MIN_CORNERS = 38, MIN_SQUARES = 44; // of 49 and of 64, measured on the fitted grid, for it to be a board
const CLEAR_CORNERS = 44, CLEAR_SQUARES = 56; // ...and for it to be so clearly one that the search can stop

export function toGray(img) {
  const n = img.width * img.height, d = img.data, step = img.channels || 4;
  const L = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += step) L[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
  return L;
}

function halve(L, w, h) {
  const W = w >> 1, H = h >> 1;
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const a = 2 * y * w, b = a + w, o = y * W;
    for (let x = 0; x < W; x++) out[o + x] = (L[a + 2 * x] + L[a + 2 * x + 1] + L[b + 2 * x] + L[b + 2 * x + 1]) / 4;
  }
  return { L: out, w: W, h: H };
}

// Summed-area table: S[(y)(w+1) + x] = sum of L over [0,x) x [0,y).
function integral(L, w, h) {
  const W = w + 1;
  const S = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    const o = (y + 1) * W, up = y * W, src = y * w;
    for (let x = 0; x < w; x++) {
      row += L[src + x];
      S[o + x + 1] = S[up + x + 1] + row;
    }
  }
  return S;
}

// How much each pixel corner looks like four squares meeting (-1..1): the mean of the two diagonal quarters minus the
// mean of the other two, less how unequal each diagonal pair is. That last part is what makes a plain edge, the rim
// of the board and a piece's outline score nothing.
function meetingMap(S, w, h, q) {
  const W = w + 1;
  const R = new Float32Array(W * (h + 1));
  const k = 1 / (q * q * 2 * CONTRAST);
  for (let y = q; y <= h - q; y++) {
    const t = (y - q) * W, m = y * W, b = (y + q) * W;
    for (let x = q; x <= w - q; x++) {
      const A = S[m + x] - S[t + x] - S[m + x - q] + S[t + x - q];
      const B = S[m + x + q] - S[t + x + q] - S[m + x] + S[t + x];
      const C = S[b + x] - S[m + x] - S[b + x - q] + S[m + x - q];
      const D = S[b + x + q] - S[m + x + q] - S[b + x] + S[m + x];
      const s = A + D - B - C;
      const e = Math.abs(A - D) + Math.abs(B - C);
      let v = s > 0 ? s - e : s + e;
      if ((v > 0) !== (s > 0)) v = 0;
      v *= k;
      R[m + x] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
  }
  // A meeting point answers only within a pixel of where it is, and the pattern below is laid out in whole pixels:
  // let each point speak for its eight neighbours too (the strongest answer of the nine, with its sign).
  const M = new Float32Array(R.length);
  for (let y = q; y <= h - q; y++) {
    const m = y * W;
    for (let x = q; x <= w - q; x++) {
      const a = R[m + x - 1], b = R[m + x], c = R[m + x + 1];
      let v = Math.abs(a) > Math.abs(b) ? a : b;
      if (Math.abs(c) > Math.abs(v)) v = c;
      M[m + x] = v;
    }
  }
  for (let y = q; y <= h - q; y++) {
    const m = y * W;
    for (let x = q; x <= w - q; x++) {
      const a = y > q ? M[m - W + x] : 0, b = M[m + x], c = y < h - q ? M[m + W + x] : 0;
      let v = Math.abs(a) > Math.abs(b) ? a : b;
      if (Math.abs(c) > Math.abs(v)) v = c;
      R[m + x] = v;
    }
  }
  return R;
}

// All places in one pyramid level where a 7 x 7 pattern of flipping meeting points is found.
// -> [{ x, y, pitch, score }]: x, y is the first meeting point (one square in from the board's top-left corner).
function searchLevel(lv) {
  const { w, h } = lv;
  const W = w + 1;
  const found = [];
  const maps = {};
  const T = new Float32Array(W * (h + 1));
  for (let pitch = MIN_PITCH; pitch <= MAX_PITCH; pitch += 0.5) {
    const q = Math.max(2, Math.round(pitch * 0.2));
    // the pattern is laid out from its middle point, so a square size that is slightly off costs the least
    const o1 = Math.round(pitch), o2 = Math.round(2 * pitch), o3 = Math.round(3 * pitch);
    if (2 * (o3 + q) > Math.min(w, h)) break;
    if (!maps[q]) maps[q] = meetingMap(lv.S, w, h, q);
    const R = maps[q];
    const x0 = q + o3, x1 = w - q - o3, y0 = q + o3, y1 = h - q - o3;
    for (let y = q; y <= h - q; y++) {
      const m = y * W;
      for (let x = x0; x <= x1; x++) {
        const p = m + x;
        T[p] = R[p - o3] - R[p - o2] + R[p - o1] - R[p] + R[p + o1] - R[p + o2] + R[p + o3];
      }
    }
    const r1 = o1 * W, r2 = o2 * W, r3 = o3 * W;
    for (let y = y0; y <= y1; y++) {
      const m = y * W;
      for (let x = x0; x <= x1; x++) {
        const p = m + x;
        // positive: the top-left square is the lighter one, as on every chess board
        const v = T[p - r3] - T[p - r2] + T[p - r1] - T[p] + T[p + r1] - T[p + r2] + T[p + r3];
        if (v >= FOUND) found.push({ x: x - 3 * pitch, y: y - 3 * pitch, pitch, score: v });
      }
    }
  }
  return found;
}

// Keep the best of each cluster of overlapping finds. Boxes are in full-picture pixels.
function distinct(list) {
  list.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const c of list) {
    const cx = c.x + 3 * c.pitch, cy = c.y + 3 * c.pitch;
    if (kept.some((k) => Math.abs(k.x + 3 * k.pitch - cx) < 2 * Math.max(k.pitch, c.pitch) && Math.abs(k.y + 3 * k.pitch - cy) < 2 * Math.max(k.pitch, c.pitch))) continue;
    kept.push(c);
  }
  return kept;
}

// Where exactly the seven inner grid lines run, from the brightness steps across them. Only rows close to where
// squares meet are looked at, because pieces never reach there.
// `slack` is how far off the starting grid may be, as a share of a square (its place) and a third of that share of
// its size. -> { origin, pitch } of the best straight fit, or null.
function fitLines(L, w, h, x0, y0, sx, sy, vertical, slack) {
  // work in (along, across): for vertical lines `across` is x and `along` is y
  const size = vertical ? w : h, other = vertical ? h : w;
  const a0 = vertical ? x0 : y0, pa = vertical ? sx : sy; // across
  const b0 = vertical ? y0 : x0, pb = vertical ? sy : sx; // along
  const lo = Math.max(1, Math.floor(a0 - 0.5 * pa)), hi = Math.min(size - 1, Math.ceil(a0 + 8.5 * pa));
  if (hi - lo < 8) return null;
  const G = new Float32Array(hi - lo + 1);
  const band = Math.max(1, 0.18 * pb);
  for (let j = 0; j <= 8; j++) {
    const from = Math.max(0, Math.max(Math.ceil(b0 + 0.04 * pb), Math.round(b0 + j * pb - band)));
    const to = Math.min(other - 1, Math.min(Math.floor(b0 + 7.96 * pb), Math.round(b0 + j * pb + band)));
    for (let t = from; t <= to; t++) {
      if (vertical) {
        const row = t * w;
        for (let a = lo; a <= hi; a++) G[a - lo] += Math.abs(L[row + a] - L[row + a - 1]);
      } else {
        for (let a = lo; a <= hi; a++) G[a - lo] += Math.abs(L[a * w + t] - L[(a - 1) * w + t]);
      }
    }
  }
  // the step between pixel a-1 and a sits at coordinate a
  const at = (a) => { const i = Math.round(a) - lo; return i >= 0 && i < G.length ? G[i] : 0; };
  // 1. Seven evenly spaced lines, tried at every place and spacing within the slack: the strongest set wins. The
  //    set is laid out from its middle line, and never moves a whole square (that would fit as well).
  let mid = a0 + 4 * pa, pitch = pa, top = -1;
  const reach = slack * pa, stretch = (slack / 3) * pa;
  const dp = Math.max(0.05, Math.min(0.15, pa / 200));
  for (let p = pa - stretch; p <= pa + stretch; p += dp) {
    for (let c = a0 + 4 * pa - reach; c <= a0 + 4 * pa + reach; c += 0.5) {
      let v = 0;
      for (let i = -3; i <= 3; i++) { const q = c + i * p; v += at(q) + 0.5 * (at(q - 1) + at(q + 1)); }
      if (v > top) { top = v; mid = c; pitch = p; }
    }
  }
  if (top <= 0) return null;
  // 2. Each line's exact place (the centre of its peak), then the straight line through them; a line that does not
  //    sit with the others (an arrow or a highlight ran along it) is left out and the rest fitted again.
  const win = Math.max(2, Math.round(0.05 * pa));
  const pts = [];
  for (let i = -3; i <= 3; i++) {
    const e = Math.round(mid + i * pitch);
    let best = -1, bi = 0;
    for (let a = Math.max(lo + 1, e - win); a <= Math.min(hi - 1, e + win); a++) if (G[a - lo] > best) { best = G[a - lo]; bi = a; }
    if (best <= 0) continue;
    let floor = Infinity;
    for (let a = Math.max(lo, bi - win - 2); a <= Math.min(hi, bi + win + 2); a++) floor = Math.min(floor, G[a - lo]);
    let m = 0, mp = 0;
    for (let a = Math.max(lo, bi - 2); a <= Math.min(hi, bi + 2); a++) {
      const v = Math.max(0, G[a - lo] - floor);
      m += v; mp += v * a;
    }
    if (m > 0) pts.push({ i, p: mp / m, w: best - floor });
  }
  if (pts.length < 5) return null;
  // the spacing most pairs of lines agree on, and where that puts the middle line (two lines astray change nothing)
  const slopes = [];
  for (let m = 0; m < pts.length; m++) for (let n = m + 1; n < pts.length; n++) slopes.push((pts[n].p - pts[m].p) / (pts[n].i - pts[m].i));
  const k0 = median(slopes), c0 = median(pts.map((t) => t.p - k0 * t.i));
  const near = Math.max(0.5, 0.008 * pa);
  const good = pts.filter((t) => Math.abs(t.p - (c0 + k0 * t.i)) <= near);
  let fit = { mid: c0, pitch: k0 };
  if (good.length >= 4) {
    let sw = 0, swi = 0, swp = 0, swii = 0, swip = 0;
    for (const t of good) { sw += t.w; swi += t.w * t.i; swp += t.w * t.p; swii += t.w * t.i * t.i; swip += t.w * t.i * t.p; }
    const den = sw * swii - swi * swi;
    if (Math.abs(den) > 1e-9) { const k = (sw * swip - swi * swp) / den; fit = { mid: (swp - k * swi) / sw, pitch: k }; }
  }
  return { origin: fit.mid - 4 * fit.pitch, pitch: fit.pitch };
}

const median = (a) => { const s = Float64Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0; };

// Check a fitted grid on the full picture: how many of the 49 meeting points really are, and how many of the 64
// squares have the colour their place calls for (looked at in the corners of each square, clear of the piece).
function measure(L, S, w, h, g, quick = false) {
  const { x, y, sx, sy } = g;
  const W = w + 1;
  const box = (x0, y0, x1, y1) => {
    x0 = Math.max(0, Math.min(w, Math.round(x0))); x1 = Math.max(0, Math.min(w, Math.round(x1)));
    y0 = Math.max(0, Math.min(h, Math.round(y0))); y1 = Math.max(0, Math.min(h, Math.round(y1)));
    const n = (x1 - x0) * (y1 - y0);
    return n > 0 ? (S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0]) / n : NaN;
  };
  const qx = Math.max(2, 0.2 * sx), qy = Math.max(2, 0.2 * sy);
  const vals = [];
  for (let j = 1; j <= 7; j++) {
    for (let i = 1; i <= 7; i++) {
      const cx = x + i * sx, cy = y + j * sy;
      const A = box(cx - qx, cy - qy, cx, cy), B = box(cx, cy - qy, cx + qx, cy);
      const C = box(cx - qx, cy, cx, cy + qy), D = box(cx, cy, cx + qx, cy + qy);
      const s = (A + D - B - C) / 2, e = (Math.abs(A - D) + Math.abs(B - C)) / 2;
      const v = Number.isFinite(s) ? Math.max(0, Math.abs(s) - e) * Math.sign(s) : 0;
      vals.push(((i + j) % 2 === 0 ? 1 : -1) * v);
    }
  }
  const contrast = median(vals);
  const need = Math.max(3, 0.35 * contrast);
  const corners = vals.filter((v) => v >= need).length;
  if (quick) return { corners, contrast };
  // square colours, from the four corners of each square
  const ix = 0.07 * sx, iy = 0.07 * sy, px = Math.max(1.5, 0.16 * sx), py = Math.max(1.5, 0.16 * sy);
  const bg = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const l = x + c * sx, t = y + r * sy, rr = l + sx, bb = t + sy;
      const four = [box(l + ix, t + iy, l + ix + px, t + iy + py), box(rr - ix - px, t + iy, rr - ix, t + iy + py),
        box(l + ix, bb - iy - py, l + ix + px, bb - iy), box(rr - ix - px, bb - iy - py, rr - ix, bb - iy)].filter(Number.isFinite);
      bg.push(four.length ? median(four) : NaN);
    }
  }
  const light = median(bg.filter((v, i) => Number.isFinite(v) && ((i >> 3) + (i & 7)) % 2 === 0));
  const dark = median(bg.filter((v, i) => Number.isFinite(v) && ((i >> 3) + (i & 7)) % 2 === 1));
  let squares = 0;
  bg.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    const own = ((i >> 3) + (i & 7)) % 2 === 0 ? light : dark, oth = own === light ? dark : light;
    if (Math.abs(v - own) < Math.abs(v - oth)) squares++;
  });
  return { corners, squares, contrast, light, dark, filled: countFilled(L, w, h, g, Math.abs(light - dark)) };
}

// How many squares have something on them: a piece is a shape with an outline, so the middle of its square is
// uneven; an empty square is flat (or a gentle wood or marble texture). No network, so it is only a rough count,
// good for telling an empty board from one with a game on it.
function countFilled(L, w, h, g, contrast) {
  const dev = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const xa = Math.max(0, Math.round(g.x + (c + 0.2) * g.sx)), xb = Math.min(w, Math.round(g.x + (c + 0.8) * g.sx));
      const ya = Math.max(0, Math.round(g.y + (r + 0.2) * g.sy)), yb = Math.min(h, Math.round(g.y + (r + 0.8) * g.sy));
      let n = 0, sum = 0, sq = 0;
      for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) { const v = L[y * w + x]; n++; sum += v; sq += v * v; }
      dev.push(n ? Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)) : 0);
    }
  }
  // flat squares set the level: the quietest quarter of the board is empty on any position
  const quiet = median([...dev].sort((a, b) => a - b).slice(0, 16));
  const need = Math.max(9, 2.5 * quiet, 0.15 * contrast);
  return dev.filter((d) => d >= need).length;
}

// img -> boards found, best first:
//   [{ x, y, w, h, pitch, corners (of 49), squares (of 64), filled (of 64, roughly), contrast, light, dark, score }]
// x, y, w, h: the 8x8 board in the picture's pixels (fractions allowed; may reach slightly past the picture's edge).
// opts.all:     look at every size even after a clear find (to list every board in the picture).
// opts.minSize: boards narrower than this many pixels are not looked for (the finest levels cost the most time).
export function findBoards(img, opts = {}) {
  const W = img.width, H = img.height;
  if (W < 40 || H < 40) return [];
  const levels = [{ L: toGray(img), w: W, h: H, scale: 1 }];
  while (Math.min(levels.at(-1).w, levels.at(-1).h) >= 2 * (6 * MIN_PITCH + 6)) {
    const p = levels.at(-1);
    levels.push({ ...halve(p.L, p.w, p.h), scale: p.scale * 2 });
  }
  const base = levels[0];
  base.S = integral(base.L, W, H);
  const minSize = opts.minSize || 0;
  let results = [];
  // big boards first: they are the usual case and cost almost nothing to look for
  for (let k = levels.length - 1; k >= 0; k--) {
    const lv = levels[k];
    if (8 * MAX_PITCH * lv.scale < minSize) break;
    if (!lv.S) lv.S = integral(lv.L, lv.w, lv.h);
    const cands = distinct(searchLevel(lv).map((c) => ({ x: c.x * lv.scale, y: c.y * lv.scale, pitch: c.pitch * lv.scale, score: c.score })));
    for (const c of cands.slice(0, 6)) {
      const g = { x: c.x - c.pitch, y: c.y - c.pitch, sx: c.pitch, sy: c.pitch };
      // the coarse find is good to about a sixth of a square; each pass lines the grid up closer
      for (const slack of [0.3, 0.12, 0.05]) {
        const fx = fitLines(base.L, W, H, g.x, g.y, g.sx, g.sy, true, slack);
        if (fx) { g.x = fx.origin; g.sx = fx.pitch; }
        const fy = fitLines(base.L, W, H, g.x, g.y, g.sx, g.sy, false, slack);
        if (fy) { g.y = fy.origin; g.sy = fy.pitch; }
      }
      if (Math.abs(g.sx - g.sy) > 0.06 * Math.max(g.sx, g.sy)) continue; // squares are square
      // The pattern also fits one square off diagonally (36 of the 49 points) or two squares off sideways (35):
      // if the grid is not complete where it was found, see whether it is next door.
      let quick = measure(base.L, base.S, W, H, g, true);
      if (quick.corners < CLEAR_CORNERS && quick.corners >= 20) {
        let best = null;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if ((dx + dy) % 2 || (!dx && !dy)) continue;
            const t = { ...g, x: g.x + dx * g.sx, y: g.y + dy * g.sy };
            const mt = measure(base.L, base.S, W, H, t, true);
            if (mt.corners > quick.corners && (!best || mt.corners > best.m.corners)) best = { g: t, m: mt };
          }
        }
        if (best) { g.x = best.g.x; g.y = best.g.y; quick = best.m; }
      }
      if (quick.corners < MIN_CORNERS) continue;
      const m = measure(base.L, base.S, W, H, g);
      if (m.corners < MIN_CORNERS || m.squares < MIN_SQUARES) continue;
      results.push({ x: g.x, y: g.y, w: 8 * g.sx, h: 8 * g.sy, pitch: (g.sx + g.sy) / 2, ...m, score: (m.corners / 49) * (m.squares / 64) });
    }
    // anything at a finer level is a smaller board: a clear find here is the one wanted
    if (!opts.all && results.some(clear)) break;
  }
  // The same board can turn up twice, the second time two squares off (35 of its 49 points still line up): of two
  // finds that overlap, only the better is a board. Two real boards never overlap.
  results.sort((a, b) => b.corners + b.squares / 64 - (a.corners + a.squares / 64));
  const kept = [];
  for (const r of results) if (!kept.some((k) => shared(k, r) > 0.2)) kept.push(r);
  // clear finds first, larger before smaller
  kept.sort((a, b) => clear(b) - clear(a) || b.w * b.h * b.score - a.w * a.h * a.score);
  return kept;
}

const clear = (r) => (r.corners >= CLEAR_CORNERS && r.squares >= CLEAR_SQUARES ? 1 : 0);
const shared = (a, b) => { // the overlap of two boards, as a share of the smaller one
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
};

// Is the board still where it was? For a small picture cut around a known board (Follow looks at one many times a
// second): `at` is { x, y, w, h } of the board in this picture. -> { corners, squares, filled }, as for findBoards.
export function checkBoard(img, at) {
  const L = toGray(img);
  const m = measure(L, integral(L, img.width, img.height), img.width, img.height, { x: at.x, y: at.y, sx: at.w / 8, sy: at.h / 8 });
  return { corners: m.corners, squares: m.squares, filled: m.filled, contrast: m.contrast };
}

export const findBoard = (img, opts) => findBoards(img, opts)[0] || null;
