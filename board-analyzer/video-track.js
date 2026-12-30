// Following a video without running the board reader on every picture.
//
// The page sends a small thumbnail of the board area (REGION px square: the board plus a margin). Comparing it with
// the thumbnail of the last known position says which squares were emptied and which were filled. When exactly one
// legal move (or one move by each side) explains that, it is the move: found in about a millisecond instead of a few
// hundred, with almost no work for the computer. Last-move highlights and the coordinates printed in the corners do
// not matter, because only the inside of each square is looked at and a flat square counts as empty whatever its
// colour.
//
// Squares that are covered or still moving (a pop-up on a stream, an arrow, a cursor) are left out: a move is only taken
// when every square it touches is in plain sight. Anything else unclear (a promotion, a cut to another position)
// returns `unsure` and the caller asks the neural reader instead, so a wrong guess is never forced.
//
// A piece the player already holds while the other side thinks, or a move made ahead of time (a premove), is not a
// move yet: what was really played is found underneath it (premove.js).

import { nameMoves, walker } from './notation.js';
import { explain, indexOf } from './premove.js';
import { colouredSquares } from './scanner/lastmove.js';

export const REGION = 160; // thumbnail edge
const K = 10; // looks per square, each way
const RIM = 8; // looks along each side of a square, close to its edge
const INSET = 0.2; // part of each square left out on every side: coordinates, highlight borders, a slightly-off box

function luminance(px, size, channels) {
  const L = new Float32Array(size * size);
  for (let i = 0; i < L.length; i++) L[i] = 0.299 * px[i * channels] + 0.587 * px[i * channels + 1] + 0.114 * px[i * channels + 2];
  return L;
}

// Per square (as drawn: row 0 at the top of the picture), the brightness at K x K points inside it, their average
// and their spread. box: where the board is in the thumbnail, { x, y, w, h } in thumbnail pixels.
export function boardStats(px, size, box, channels = 3) {
  const L = luminance(px, size, channels);
  const cw = box.w / 8, ch = box.h / 8;
  const lum = [], rim = [], mean = new Float32Array(64), sd = new Float32Array(64);
  const at = (x, y) => L[Math.min(size - 1, Math.max(0, Math.round(y))) * size + Math.min(size - 1, Math.max(0, Math.round(x)))];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const v = new Float32Array(K * K);
      let s = 0, k = 0;
      for (let a = 0; a < K; a++) {
        const y = Math.min(size - 1, Math.max(0, Math.round(box.y + (r + INSET + (1 - 2 * INSET) * (a + 0.5) / K) * ch)));
        for (let b = 0; b < K; b++) {
          const x = Math.min(size - 1, Math.max(0, Math.round(box.x + (c + INSET + (1 - 2 * INSET) * (b + 0.5) / K) * cw)));
          const l = L[y * size + x];
          v[k++] = l;
          s += l;
        }
      }
      const m = s / v.length;
      let q = 0;
      for (let i = 0; i < v.length; i++) q += (v[i] - m) * (v[i] - m);
      const i = r * 8 + c;
      lum.push(v);
      const edge = [];
      for (let k2 = 0; k2 < RIM; k2++) {
        const t = 0.12 + 0.76 * (k2 / (RIM - 1));
        for (const [u, w] of [[t, 0.1], [t, 0.9], [0.1, t], [0.9, t]]) edge.push(at(box.x + (c + u) * cw - 0.5, box.y + (r + w) * ch - 0.5));
      }
      rim.push(edge);
      mean[i] = m;
      sd[i] = Math.sqrt(q / v.length);
    }
  }
  return { lum, mean, sd, rim };
}

// Is something drawn over this square? A piece stands in the middle and leaves the rim of its square alone, and a
// highlight changes all of the rim alike; an arrow, a pop-up or a hand changes some of it.
function covered(a, b) {
  const d = b.map((v, i) => v - a[i]);
  const m = quantile(d, 0.5);
  let n = 0;
  for (const v of d) if (Math.abs(v - m) > 22) n++;
  return n > d.length * 0.2;
}

// Where exactly the board is. The board finder's box can be off by a fraction of a square. Knowing which squares are
// empty (the position was just read), the right box is the one where every empty square is one flat colour from edge
// to edge: shifted even a little, each one takes in a strip of its neighbour, which is always the other colour.
// Searches a third of a square each way and 6% in size. -> { x, y, w, h, score }
export function alignBoard(px, size, placement, black, guess, channels = 3) {
  const L = luminance(px, size, channels);
  const W = size + 1;
  const S = new Float64Array(W * W), Q = new Float64Array(W * W);
  for (let y = 0; y < size; y++) {
    let rs = 0, rq = 0;
    for (let x = 0; x < size; x++) {
      const l = L[y * size + x];
      rs += l; rq += l * l;
      S[(y + 1) * W + x + 1] = S[y * W + x + 1] + rs;
      Q[(y + 1) * W + x + 1] = Q[y * W + x + 1] + rq;
    }
  }
  const empty = [];
  drawnBoard(placement, black).forEach((p, i) => { if (p === '.') empty.push(i); });
  if (empty.length < 8) return guess;
  const clampi = (v) => Math.max(0, Math.min(size, Math.round(v)));
  const EDGE = 0.06; // the very edge of a square is blurred into its neighbour by the video in any case
  const score = (bx, by, bw, bh) => {
    let t = 0;
    const cw = bw / 8, chh = bh / 8;
    for (const i of empty) {
      const r = i >> 3, c = i & 7;
      const x0 = clampi(bx + (c + EDGE) * cw), x1 = clampi(bx + (c + 1 - EDGE) * cw);
      const y0 = clampi(by + (r + EDGE) * chh), y1 = clampi(by + (r + 1 - EDGE) * chh);
      const n = (x1 - x0) * (y1 - y0);
      if (n <= 0) return -Infinity;
      const sum = S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0];
      const sq = Q[y1 * W + x1] - Q[y0 * W + x1] - Q[y1 * W + x0] + Q[y0 * W + x0];
      const m = sum / n;
      t += Math.log1p(Math.sqrt(Math.max(0, sq / n - m * m)));
    }
    return -t / empty.length;
  };
  const aspect = guess.h / guess.w;
  const reach = Math.max(2, Math.round((guess.w / 8) * 0.35));
  const grow = Math.max(2, Math.round(guess.w * 0.06));
  let best = { x: guess.x, y: guess.y, w: guess.w, h: guess.h, score: score(guess.x, guess.y, guess.w, guess.h) };
  for (let dw = -grow; dw <= grow; dw++) {
    const w = guess.w + dw, h = w * aspect;
    // keep the middle where it was while trying sizes
    const cx = guess.x + guess.w / 2 - w / 2, cy = guess.y + guess.h / 2 - h / 2;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const s = score(cx + dx, cy + dy, w, h);
        if (s > best.score) best = { x: cx + dx, y: cy + dy, w, h, score: s };
      }
    }
  }
  return best;
}

// How differently two squares are drawn, ignoring a change of background colour (a highlight coming or going).
function shapeDiff(a, ma, b, mb) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs((a[i] - ma) - (b[i] - mb));
  return s / a.length;
}

// How alike two squares are drawn, from -1 to 1: the same piece on another square stays close to 1.
function alike(a, ma, b, mb) {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { const x = a[i] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; }
  return ab / Math.sqrt(aa * bb || 1);
}

const quantile = (arr, q) => {
  const s = [...arr].sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))] : 0;
};

// FEN placement -> 64 chars, row 0 = rank 8, '.' = empty
export function expandPlacement(placement) {
  const out = [];
  for (const ch of placement) {
    if (ch === '/') continue;
    if (ch >= '1' && ch <= '8') for (let i = 0; i < +ch; i++) out.push('.');
    else out.push(ch);
  }
  return out;
}

// The 64 squares as drawn (Black at the bottom turns the board around).
const drawnBoard = (placement, black) => {
  const b = expandPlacement(placement);
  return black ? b.reverse() : b;
};

// Drawn square index -> square name.
export function squareOf(i, black) {
  const w = black ? 63 - i : i;
  return 'abcdefgh'[w & 7] + (8 - (w >> 3));
}

// ref, now: thumbnails (REGION x REGION, RGB) of the last known position and of the video now. box: alignBoard's
// result. fen: the position `ref` shows. black: Black is at the bottom of the picture. lastMove: {from, to} of the
// move that led to it (its squares may be highlighted). was: the thumbnail a moment before `now`, when the picture has
// not come to rest: squares that differ between the two are still moving. sure: whose move it is is known, not a guess.
// premoves: the ones shown already. redMoves: this video colours the last move red, so red does not mean a premove.
// -> { moves: [{san, from, to, fen}] } | { none: true } (nothing moved) | { unsure: reason }
//    with `hidden`: the drawn squares that could not be judged, if any (see keepHidden)
//    premoves: [{from, to}] drawn on the board, not played. held: the square whose piece is in the player's hand.
//    other: the only move that fits is by the side that is not on the move. red: the squares of the move are red.
export function fastMove({ ref, now, was = null, size = REGION, box, fen, black = false, lastMove = null, channels = 3, sure = true, premoves = [], redMoves = false }) {
  const A = boardStats(ref, size, box, channels), B = boardStats(now, size, box, channels);
  const W = was && boardStats(was, size, box, channels);
  const how = { A, B, W, fen, black, lastMove };
  // at rest: take the board as it looks. Only when that makes no sense may something be lying over it.
  const plain = W ? null : judge({ ...how, covers: false });
  if (plain && plain.none) return { ...plain, hidden: [] };
  const marks = colouredSquares({ width: size, height: size, data: now, channels }, [box.x, box.y, box.x + box.w, box.y + box.h], black);
  const red = new Set(marks ? marks.red : []);
  if (plain && plain.moves) {
    const [m] = plain.moves;
    plain.hidden = [];
    plain.other = byOther(plain.moves, fen);
    plain.red = plain.moves.length === 1 && red.has(indexOf(m.from)) && red.has(indexOf(m.to));
    const plainly = plain.moves.length === 1 ? !plain.red || (sure && !plain.other) : red.size < 2;
    if (plainly || redMoves) return plain;
  }
  const under = (hand) => beneath({ ...how, red: redMoves ? new Set() : red, sure, known: premoves, hand });
  const ahead = red.size > 1 ? under(false) : null;
  if (ahead) return ahead;
  if (plain && plain.moves) return plain;
  const r = judge({ ...how, covers: true });
  if (r.moves) return { ...r, other: byOther(r.moves, fen) };
  if (W && r.none) return r;
  return under(true) || (W ? r : { ...plain, hidden: r.hidden || [] });
}
// A single move after which it is the same side's turn as before: the other side made it.
const byOther = (moves, fen) => moves.length === 1 && moves[0].fen.split(' ')[1] === fen.split(' ')[1];

// What was played, when a piece is in the hand or premoves are drawn on the board.
function beneath({ A, B, W, fen, black, lastMove, red, sure, known, hand }) {
  const l = look({ A, B, W, before: drawnBoard(fen.split(' ')[0], black), covers: false, part: true });
  if (l.unsure) return null;
  const { occ0, d, dThr, kind } = l;
  const at = (i) => (black ? 63 - i : i); // from White's side to as drawn, and back
  const hl = new Set(lastMove ? [lastMove.from, lastMove.to] : []);
  const like = (f, t) => alike(A.lum[at(f)], A.mean[at(f)], B.lum[at(t)], B.mean[at(t)]);
  const see = (i, p, same) => {
    const k = at(i), what = kind[k];
    if (what === null) return null;
    if ((p !== '.') !== (what === 'piece') || what === 'half') return what;
    // the piece that stood here before must still look the same, and another one must not
    if (p !== '.' && occ0[k]) return same === (d[k] <= dThr * (hl.has(squareOf(k, black)) ? 3 : 1.5)) ? 'ok' : 'piece';
    return 'ok';
  };
  const r = explain({ fen, see, red, like, sure, known, hand });
  if (!r || (!r.premoves.length && !r.held)) return null;
  // the piece on the new square must be the one that left the old one
  if (r.moves.some((m) => m.promotion || like(indexOf(m.from), indexOf(m.to)) < 0.55)) return null;
  const more = { premoves: r.premoves, held: r.held, hidden: r.off.map(at), stale: r.stale };
  if (r.moves.length) return { moves: nameMoves(fen, r.moves), ...more };
  return r.held ? { unsure: 'a piece is in the hand', ...more } : { none: true, ...more };
}

// What each square shows now, next to the reference picture. part: say so when a square is half covered, instead of
// giving up. kind: 'empty', 'piece', 'half', or null for a square that is still moving.
function look({ A, B, W, before, covers, part = false }) {
  const occ0 = before.map((p) => p !== '.');

  // What an empty and an occupied square look like in this video, learnt from the reference picture.
  const empties = [], occs = [];
  for (let i = 0; i < 64; i++) (occ0[i] ? occs : empties).push(A.sd[i]);
  if (empties.length < 8 || occs.length < 2) return { unsure: 'few squares to learn from' };
  const e = quantile(empties, 0.9), o = quantile(occs, 0.1);
  if (o < 2 * e + 6) return { unsure: 'pieces and squares look too alike' };
  const thr = Math.sqrt(Math.max(e, 1) * o);

  // How much the drawing of each square changed. Most occupied squares did not change, so their middle value is the
  // video's own noise.
  const d = new Float32Array(64);
  const occD = [];
  for (let i = 0; i < 64; i++) {
    d[i] = shapeDiff(A.lum[i], A.mean[i], B.lum[i], B.mean[i]);
    if (occ0[i]) occD.push(d[i]);
  }
  const dThr = Math.max(14, quantile(occD, 0.5) * 3 + 6);

  // A square that looks as before keeps what it had; one that changed is empty or occupied by how busy it looks.
  const kind = [];
  for (let i = 0; i < 64; i++) {
    const s = B.sd[i];
    if (W && (shapeDiff(W.lum[i], W.mean[i], B.lum[i], B.mean[i]) > dThr / 2 || Math.abs(W.mean[i] - B.mean[i]) > 24)) { kind.push(null); continue; }
    if (covers && !W && d[i] > dThr / 2 && covered(A.rim[i], B.rim[i])) { kind.push(null); continue; }
    const looksSame = d[i] < dThr && Math.abs(s - A.sd[i]) < Math.max(4, 0.3 * Math.min(s, A.sd[i]));
    if (looksSame) { kind.push(occ0[i] ? 'piece' : 'empty'); continue; }
    if (s > thr / 1.5 && s < thr * 1.5) { // neither empty nor a piece: something half over it
      if (part) { kind.push('half'); continue; }
      if (!covers) return { unsure: 'a square is half covered' };
      kind.push(null);
      continue;
    }
    kind.push(s > thr ? 'piece' : 'empty');
  }
  return { occ0, d, dThr, kind };
}

function judge({ A, B, W, fen, black, lastMove, covers }) {
  const before = drawnBoard(fen.split(' ')[0], black);
  const l = look({ A, B, W, before, covers });
  if (l.unsure) return l;
  const { occ0, d, dThr, kind } = l;
  // a square that cannot be judged is left out, and keeps what it had
  const open = kind.map((k) => k !== null), hidden = [];
  open.forEach((v, i) => { if (!v) hidden.push(i); });
  const occ1 = kind.map((k, i) => (k === null ? occ0[i] : k === 'piece'));
  if (hidden.length > 20) return { unsure: 'too much of the board is covered', hidden };

  const hl = new Set(lastMove ? [lastMove.from, lastMove.to] : []);
  if (occ0.every((v, i) => v === occ1[i])) {
    // no square was emptied or filled: no move. A piece changing in place is a cut to another position, or an arrow.
    for (let i = 0; i < 64; i++) {
      if (open[i] && occ0[i] && d[i] > dThr * 1.5 && !hl.has(squareOf(i, black))) return { unsure: 'pieces changed in place', hidden };
    }
    return { none: true, hidden };
  }

  // Legal moves (or one move by each side) whose result has pieces on exactly the squares that now look occupied.
  // (Squares here are numbered as drawn; the walker numbers them from a8, so map through `w64`.)
  const w64 = (i) => (black ? 63 - i : i);
  const parts = fen.split(' ');
  const starts = [fen, [parts[0], parts[1] === 'w' ? 'b' : 'w', parts[2], '-', parts[4], parts[5]].join(' ')];
  const found = []; // { start, plain: [moves], cells: drawn board after }
  const cellsOf = (w) => Array.from({ length: 64 }, (_, i) => w.cell(w64(i)));
  const wrong = (w) => { let n = 0; for (let i = 0; i < 64; i++) if (open[i] && (w.cell(w64(i)) !== '.') !== occ1[i]) n++; return n; };
  // every square the move changes is in plain sight
  const inSight = (cells) => cells.every((c, i) => open[i] || c === before[i]);
  const walkers = [];
  for (const start of starts) {
    try { walkers.push({ start, w: walker(start) }); } catch (err) { /* that side cannot move here */ }
  }
  for (const { start, w } of walkers) {
    for (const m of w.moves()) {
      w.make(m);
      if (wrong(w) === 0) { const cells = cellsOf(w); found.push({ start, plain: [w.plain(m)], cells }); }
      w.undo();
    }
  }
  if (!found.length && !covers && walkers.length && walkers[0].start === fen) {
    const { w } = walkers[0];
    for (const m1 of w.moves()) {
      w.make(m1);
      if (wrong(w) <= 4) {
        for (const m2 of w.moves()) {
          w.make(m2);
          if (wrong(w) === 0) found.push({ start: fen, plain: [w.plain(m1), w.plain(m2)], cells: cellsOf(w) });
          w.undo();
        }
      }
      w.undo();
    }
  }
  if (!found.length) return { unsure: 'no legal move fits', hidden };

  // a move that goes on partly out of sight explains it as well (castling, with the king covered): not certain then
  if (found.some((f) => !inSight(f.cells))) return { unsure: 'part of the move is covered', hidden };

  // Of those, keep the ones whose captured squares really changed and whose other pieces really did not.
  const drawn = (sq) => { const k = (8 - +sq[1]) * 8 + sq.charCodeAt(0) - 97; return black ? 63 - k : k; };
  const fits = found.filter(({ plain, cells }) => {
    if (covers) { // with things lying about, what now stands on the square must be the piece that left the other one
      const f = drawn(plain[0].from), t = drawn(plain[0].to);
      if (alike(A.lum[f], A.mean[f], B.lum[t], B.mean[t]) < 0.55) return false;
    }
    // two moves on four squares: each must have brought the piece that left, or it was another pair
    if (plain.length === 2 && plain.some((m, k) => {
      const f = drawn(m.from), t = drawn(m.to);
      if (m.promotion || before[f] !== cells[t]) return false; // taken back at once, or one piece moved twice
      return alike(A.lum[f], A.mean[f], B.lum[t], B.mean[t]) < 0.4;
    })) return false;
    for (let i = 0; i < 64; i++) {
      if (!open[i] || !(occ0[i] && occ1[i])) continue;
      const sq = squareOf(i, black);
      if (before[i] !== cells[i]) { if (d[i] < dThr) return false; }
      else if (d[i] > dThr * 1.5 && !hl.has(sq) && !plain.some((m) => m.from === sq || m.to === sq)) return false;
    }
    return true;
  });
  // promotions (four pieces on the same squares) and real look-alikes go to the reader
  if (fits.length !== 1) return { unsure: fits.length ? 'more than one move fits' : 'the pieces do not match', hidden };
  if (fits[0].plain.some((m) => m.promotion)) return { unsure: 'promotion', hidden };
  return { moves: nameMoves(fits[0].start, fits[0].plain), hidden };
}

// The thumbnail to compare with from now on: the new one, but with what stood on the hidden squares before, so what
// covered them is not taken for a piece once it is gone.
export function keepHidden(ref, now, size, box, hidden, channels = 3) {
  if (!hidden || !hidden.length) return now;
  const out = now.slice();
  for (const i of hidden) {
    const x0 = Math.max(0, Math.floor(box.x + (i & 7) * box.w / 8)), x1 = Math.min(size, Math.ceil(box.x + ((i & 7) + 1) * box.w / 8));
    const y0 = Math.max(0, Math.floor(box.y + (i >> 3) * box.h / 8)), y1 = Math.min(size, Math.ceil(box.y + ((i >> 3) + 1) * box.h / 8));
    for (let y = y0; y < y1; y++) out.set(ref.subarray((y * size + x0) * channels, (y * size + x1) * channels), (y * size + x0) * channels);
  }
  return out;
}
