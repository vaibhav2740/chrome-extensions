// Pieces that stand somewhere without having been played there.
//
//   in the hand  a player holds the next piece ready while the other side is still thinking: it is gone from its
//                square and hangs over some other place on the board
//   premoves     chess.com draws a move made ahead of time as if it had been played (what it takes is hidden) and
//                turns its squares red until it really is
//
// Neither is a move. explain() tells what was really played under them: the position as known, or a move or two on,
// such that everything that does not fit is one piece in the hand, or red. takeBack() does what can be done for a
// single picture, where nothing is known from before.
//
// Squares are numbered 0..63 from a8 to h1 here; positions are 64 characters, '.' = empty.

import { walker } from './notation.js';

export const nameOf = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
const isWhite = (p) => p === p.toUpperCase();
const colourOf = (p) => (isWhite(p) ? 'w' : 'b');

// Could this piece ever go there, whatever stands in the way? (That is what a premove may be.)
export function reaches(p, from, to) {
  const dr = (to >> 3) - (from >> 3), dc = (to & 7) - (from & 7), ar = Math.abs(dr), ac = Math.abs(dc);
  if (!ar && !ac) return false;
  const straight = !ar || !ac, slant = ar === ac;
  switch (p.toLowerCase()) {
    case 'p': {
      const f = isWhite(p) ? -1 : 1;
      return (dr === f && ac <= 1) || (dr === 2 * f && !ac && from >> 3 === (isWhite(p) ? 6 : 1));
    }
    case 'n': return ar * ac === 2;
    case 'b': return slant;
    case 'r': return straight;
    case 'q': return straight || slant;
    default: return (ar <= 1 && ac <= 1) || isCastling(p, from, to);
  }
}
const isCastling = (p, from, to) => p.toLowerCase() === 'k' && from === (isWhite(p) ? 60 : 4) && (to === from + 2 || to === from - 2);

// Everything out of place is red, and is one side's pieces gone from some squares and standing on others.
// -> [{ from, to }] or null
function premoved(cells, off, red, like) {
  const gone = off.filter((o) => o.kind === 'empty' && cells[o.i] !== '.');
  const put = off.filter((o) => o.kind !== 'empty');
  if (!gone.length || !put.length || put.length > gone.length) return null;
  if (gone.some((o) => colourOf(cells[o.i]) !== colourOf(cells[gone[0].i]))) return null;
  const left = gone.map((o) => o.i), out = [];
  // the king first: of a castling premove, only the king's squares have to be red
  const king = left.find((i) => cells[i].toLowerCase() === 'k' && put.some((o) => isCastling(cells[i], i, o.i)));
  if (king != null) {
    const to = put.find((o) => isCastling(cells[king], king, o.i)).i;
    const rook = to > king ? king + 3 : king - 4, beside = (king + to) / 2;
    const rest = off.filter((o) => ![king, to, rook, beside].includes(o.i));
    if (!red.has(king) || !red.has(to)) return null;
    const more = rest.length ? premoved(cells, rest, red, like) : [];
    return more && [{ from: king, to }, ...more];
  }
  if (off.some((o) => !red.has(o.i))) return null;
  for (const { i: to } of put) {
    // red squares besides these two: the piece may have gone there in more than one step
    const can = left.filter((i) => red.size > 2 || reaches(cells[i], i, to));
    const best = can.map((i) => ({ i, s: like(i, to, cells[i]) })).sort((a, b) => b.s - a.s)[0];
    // one piece, two red squares, and it could go there: that says enough, however it looks in a poor picture
    if (!best || (best.s < 0.5 && (red.size > 2 || put.length > 1))) return null;
    left.splice(left.indexOf(best.i), 1);
    out.push({ from: best.i, to });
  }
  return out;
}

// One piece is gone from its square, and all else that does not fit is where it hangs: at most four squares that touch.
function inHand(cells, off, move) {
  const gone = off.filter((o) => o.kind === 'empty');
  if (gone.length !== 1 || off.length > 5) return null;
  const from = gone[0].i, p = cells[from];
  const over = off.filter((o) => o.i !== from).map((o) => o.i);
  const rows = over.map((i) => i >> 3), cols = over.map((i) => i & 7);
  if (over.length && (Math.max(...rows) - Math.min(...rows) > 1 || Math.max(...cols) - Math.min(...cols) > 1)) return null;
  if (p.toLowerCase() === 'p' && rows.some((r) => r === (isWhite(p) ? 0 : 7))) return null; // being promoted
  // king and rook both on the way: castling, not a rook move with the king in the hand
  if (move && /[kr]/i.test(p) && /[kr]/i.test(cells[move.to]) && colourOf(p) === colourOf(cells[move.to])) return null;
  return { from };
}

// fen:   the position known to have been on the board.
// see:   (square, piece expected, the same as before?) -> 'ok', or what is there instead: 'empty', 'piece' or 'half'
//        (something half over the square); null when the square cannot be judged now.
// red:   Set of the squares that are red. like: (from, to, piece) -> 0..1, is that piece now on `to`?
// sure:  whose move it is in `fen` is known, not guessed.
// hand:  look for a piece in the hand as well.
// -> { moves: [{from, to, promotion}] (played since), premoves: [{from, to}] (names), held: name or null,
//      off: [squares that do not show what really stands there], stale: such a square was changed by the moves }
//    or null
export function explain({ fen, see, red = new Set(), like, sure = true, hand = true, known = [] }) {
  const parts = fen.split(' ');
  let w;
  try { w = walker(fen); } catch (e) { return null; }
  const all = () => Array.from({ length: 64 }, (_, i) => w.cell(i));
  const before = all();
  const look = (line) => {
    const off = [];
    for (let i = 0; i < 64; i++) {
      const p = w.cell(i), kind = see(i, p, p === before[i]);
      if (kind === 'ok') continue;
      if (kind === null) { if (p === before[i]) continue; return null; } // a move that cannot be seen is not taken
      if (off.push({ i, kind }) > 12) return null;
    }
    if (!off.length) return line.length ? { line, premoves: [], held: null, off, cells: all() } : null;
    const cells = all();
    if (red.size > 1) {
      const pre = premoved(cells, off, red, like);
      // before anything else is played, only the side that is not on the move has something to play ahead
      if (pre && (line.length || !sure || colourOf(cells[pre[0].from]) !== parts[1])) return { line, premoves: pre, held: null, off, cells };
    }
    const h = hand && line.length < 2 && !line.some((m) => m.promotion) ? inHand(cells, off, line[0] && { to: indexOf(line[0].to) }) : null;
    return h ? { line, premoves: [], held: h.from, off, cells } : null;
  };
  const finish = (r) => ({
    moves: r.line, premoves: r.premoves.map((m) => ({ from: nameOf(m.from), to: nameOf(m.to) })), held: r.held == null ? null : nameOf(r.held),
    off: r.off.map((o) => o.i), stale: r.off.some((o) => r.cells[o.i] !== before[o.i]),
  });

  const now = look([]);
  if (now) return finish(now);
  const one = [], two = [];
  for (const m of w.moves()) {
    const p = w.plain(m);
    w.make(m);
    const r = look([p]);
    if (r) one.push(r);
    // the first of several premoves is played the moment it can be, the others stay red
    else if (red.size > 1) {
      for (const n of w.moves()) {
        const q = w.plain(n);
        w.make(n);
        const s = look([p, q]);
        if (s) two.push(s);
        w.undo();
      }
    }
    w.undo();
  }
  if (one.length) return one.length === 1 ? finish(one[0]) : null;
  const first = known[0];
  const right = two.length > 1 && first ? two.filter((r) => r.line[1].from === first.from && r.line[1].to === first.to) : two;
  return right.length === 1 ? finish(right[0]) : null;
}
export const indexOf = (sq) => (8 - +sq[1]) * 8 + sq.charCodeAt(0) - 97;

// A single picture. cells: what is drawn; red, lit: the squares that are red, and those coloured otherwise (the last
// move). -> null, or { from, to, white, cells, sure, hidden }: the premove, and the position without it.
//   sure    it cannot be anything else: the last move ended on that very square, and it is not this piece that made it
//   hidden  what it covered is not known (`cells` has the square empty)
// Two squares marked in red by a presenter can look the same, so without that proof it is only a likely one.
export function takeBack(cells, red, lit = []) {
  const gone = red.filter((i) => cells[i] === '.'), put = red.filter((i) => cells[i] !== '.');
  if (gone.length !== 1 || put.length !== 1) return null;
  const [from] = gone, [to] = put, p = cells[to];
  if (!reaches(p, from, to) || isCastling(p, from, to)) return null;
  const out = cells.slice();
  out[from] = p;
  out[to] = '.';
  const white = isWhite(p);
  // The square the last move left is coloured, the one it went to is not: the premove's red is over it. It was a move
  // by the side that is not on the move now, the premover's own.
  const left = lit.length === 1 && cells[lit[0]] === '.' && lit[0] !== from ? lit[0] : null;
  const proof = left != null && !reaches(p, left, to);
  if (proof && reaches('n', left, to)) { out[to] = white ? 'N' : 'n'; return { from, to, white, cells: out, sure: true, hidden: false }; }
  return { from, to, white, cells: out, sure: false, hidden: proof || (p.toLowerCase() === 'p' && (from & 7) !== (to & 7)) };
}
