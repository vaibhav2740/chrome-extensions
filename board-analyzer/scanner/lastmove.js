// Who moved last, from the picture: sites and broadcasts colour the two squares of the last move. A picture has no
// "White to move" in it, so without this a game joined half-way is a coin toss.
//
// The rim of every square (away from the piece in the middle) is compared with the usual colour of light or dark
// squares on this board. The odd ones out are the coloured squares. It only counts when exactly one pair of them,
// an empty square and a piece, is a move that piece could have made; anything else (arrows, squares marked by the
// presenter, a check glow) says nothing.

const median = (a) => { const s = a.sort((x, y) => x - y); return s[s.length >> 1]; };
const shade = (row, col) => (row + col) & 1;

// Could the piece now on `to` have come from `from`? Squares are [row, col] from White's side, row 0 = rank 8.
export function couldMove(grid, from, to) {
  const piece = grid[to[0]][to[1]];
  if (!piece || grid[from[0]][from[1]]) return false;
  const white = piece === piece.toUpperCase();
  const dr = to[0] - from[0], dc = to[1] - from[1], ar = Math.abs(dr), ac = Math.abs(dc);
  const clear = () => {
    const n = Math.max(ar, ac), sr = Math.sign(dr), sc = Math.sign(dc);
    for (let i = 1; i < n; i++) if (grid[from[0] + i * sr][from[1] + i * sc]) return false;
    return true;
  };
  const forward = white ? -1 : 1;
  switch (piece.toLowerCase()) {
    case 'p': return to[0] !== (white ? 0 : 7) && from[0] !== (white ? 7 : 0) &&
      ((dr === forward && ac <= 1) || (dc === 0 && dr === 2 * forward && from[0] === (white ? 6 : 1) && clear()));
    case 'k': return (ar <= 1 && ac <= 1) || (dr === 0 && ac === 2 && from[1] === 4 && from[0] === (white ? 7 : 0)); // or castling
    case 'n': if (ar * ac === 2) return true; break;
    case 'b': if (ar === ac && clear()) return true; break;
    case 'r': if ((!ar || !ac) && clear()) return true; break;
    case 'q': if ((ar === ac || !ar || !ac) && clear()) return true; break;
    default: return false;
  }
  // a pawn that has just become this piece
  return dr === forward && ac <= 1 && to[0] === (white ? 0 : 7);
}

// The colour of every square, taken along its rim, and how far it is from the usual colour of its kind on this board.
// img: { width, height, data, channels (4) }; box: [x0, y0, x1, y1] of the board, lined up exactly; black: Black is at
// the bottom of the picture. Squares are numbered from White's side, 0 = a8.
// -> { red: [squares], lit: [squares coloured in some other way], odd: how many are coloured } or null
export function colouredSquares(img, box, black = false) {
  const cw = (box[2] - box[0]) / 8, ch = (box[3] - box[1]) / 8, step = img.channels || 4;
  if (cw < 12 || ch < 12) return null; // too small: the rim is all blur
  const N = 24;
  const colour = [];
  for (let i = 0; i < 64; i++) {
    const k = black ? 63 - i : i;
    const x0 = box[0] + (k & 7) * cw, y0 = box[1] + (k >> 3) * ch;
    const s = [[], [], []];
    for (let a = 2; a < N - 2; a++) {
      const t = (a + 0.5) / N;
      for (const e of [0.07, 0.11]) {
        for (const [u, v] of [[t, e], [t, 1 - e], [e, t], [1 - e, t]]) {
          const x = Math.min(img.width - 1, Math.max(0, Math.round(x0 + u * cw))), y = Math.min(img.height - 1, Math.max(0, Math.round(y0 + v * ch)));
          const o = (y * img.width + x) * step;
          for (let c = 0; c < 3; c++) s[c].push(img.data[o + c]);
        }
      }
    }
    colour.push(s.map(median));
  }
  const usual = [0, 1].map((l) => [0, 1, 2].map((c) => median(colour.filter((_, i) => shade(i >> 3, i & 7) === l).map((q) => q[c]))));
  const off = colour.map((q, i) => { const u = usual[shade(i >> 3, i & 7)]; return Math.hypot(q[0] - u[0], q[1] - u[1], q[2] - u[2]); });
  const limit = Math.max(16, 5 * median([...off]));
  const out = { red: [], lit: [], odd: 0 };
  for (let i = 0; i < 64; i++) {
    if (off[i] <= limit) continue;
    out.odd++;
    // red: a premove, a mark the presenter drew, or a king in check, not a last move
    const u = usual[shade(i >> 3, i & 7)], q = colour[i], red = q[0] - q[1];
    (red > 60 && red - (u[0] - u[1]) > 20 ? out.red : out.lit).push(i);
  }
  return out;
}

// The last move, from the coloured squares (see above). grid: White's view of the pieces.
// -> { from: [row, col], to: [row, col], white } or null
export function lastMoveFrom(squares, grid) {
  if (!squares || squares.odd > 8) return null; // a picture over the board, or a board whose squares are not plain
  const at = squares.lit.map((i) => [i >> 3, i & 7]);
  const from = at.filter(([r, c]) => !grid[r][c]), to = at.filter(([r, c]) => grid[r][c]);
  const pairs = from.flatMap((f) => to.filter((t) => couldMove(grid, f, t)).map((t) => ({ from: f, to: t })));
  if (pairs.length !== 1) return null;
  const p = grid[pairs[0].to[0]][pairs[0].to[1]];
  return { ...pairs[0], white: p === p.toUpperCase() };
}
