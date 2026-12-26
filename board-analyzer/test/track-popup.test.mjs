// Something moving over part of the board while moves are played (gifts and chat pop-ups on streams), or a piece still
// on its way: moves in plain sight are found, and nothing is ever played wrong.
import { Chess } from "../lib/chess.js";
import { REGION, fastMove, keepHidden } from "../video-track.js";
import { TRUE_BOX, frame, loadSet, rand } from "./synth.mjs";

const set = loadSet("P1_start__A_cburnett_brown.png");
const r = rand(99);
const S = TRUE_BOX.w / 8;
// a patch of c0..c1, r0..r1 (in squares, fractions allowed) with a picture on it that is never the same twice
function cover(px, [c0, r0, c1, r1], phase) {
  const out = px.slice();
  for (let y = Math.max(0, Math.round(TRUE_BOX.y + r0 * S)); y < Math.min(REGION, TRUE_BOX.y + r1 * S); y++) {
    for (let x = Math.max(0, Math.round(TRUE_BOX.x + c0 * S)); x < Math.min(REGION, TRUE_BOX.x + c1 * S); x++) {
      const o = (y * REGION + x) * 3, v = 128 + 100 * Math.sin((x + phase * 5) / 4) * Math.cos((y - phase * 3) / 5);
      out[o] = v; out[o + 1] = 40 + v / 2; out[o + 2] = 200;
    }
  }
  return out;
}
let seen = 0, waited = 0, wrong = 0, late = 0, n = 0;
for (let game = 0; game < 24; game++) {
  const g = new Chess(), black = game % 3 === 0;
  let fen = g.fen(), ref = frame(set, fen.split(" ")[0], { black, seed: game }), last = null;
  for (let ply = 0; ply < 24 && !g.isGameOver(); ply++) {
    const ms = g.moves({ verbose: true });
    const m = ms[Math.floor(r() * ms.length)];
    g.move(m);
    n++;
    const c0 = r() * 6, r0 = r() * 6, patch = [c0, r0, c0 + 1 + r() * 2.5, r0 + 1 + r() * 2];
    const pic = frame(set, g.fen().split(" ")[0], { black, highlight: [m.from, m.to], seed: ply });
    const a = { ref, box: TRUE_BOX, fen, black, lastMove: last };
    const still = ply % 2 === 1; // every other one has come to rest over the board
    let res = fastMove({ ...a, now: cover(pic, patch, ply), was: still ? null : cover(pic, patch, ply + 1) });
    const ok = (x) => x.moves && x.moves.length === 1 && x.moves[0].fen.split(" ")[0] === g.fen().split(" ")[0];
    if (res.moves) { if (ok(res)) seen++; else { wrong++; console.log("WRONG", fen, m.san, res.moves.map((q) => q.san)); } }
    else { // not in plain sight: the pop-up goes, and then it is
      waited++;
      const now = pic;
      res = fastMove({ ...a, now });
      if (res.moves) { if (!ok(res)) { wrong++; console.log("WRONG after", fen, m.san); } ref = now; } else { late++; ref = pic; }
      fen = g.fen(); last = { from: m.from, to: m.to };
      continue;
    }
    ref = keepHidden(ref, cover(pic, patch, ply), REGION, TRUE_BOX, res.hidden);
    fen = g.fen(); last = { from: m.from, to: m.to };
    // the pop-up is gone: nothing has moved, and what it covered is not taken for a change
    const calm = fastMove({ ref, now: frame(set, fen.split(" ")[0], { black, highlight: [m.from, m.to], seed: ply + 50 }), box: TRUE_BOX, fen, black, lastMove: last });
    if (calm.moves) { wrong++; console.log("WRONG calm", fen, calm.moves.map((q) => q.san)); }
  }
}
// a piece sliding across the board: each picture on the way differs from the one before
let slid = 0;
{
  const from = "4k3/8/8/8/8/8/8/R3K3 w Q - 0 1", at = (row) => ["4k3", "8", "8", "8", "8", "8", "8", "4K3"].map((x, i) => (i === row ? (i === 7 ? "R3K3" : "R7") : x)).join("/");
  const ref = frame(set, from.split(" ")[0], { seed: 1 });
  for (let row = 6; row >= 1; row--) {
    const res = fastMove({ ref, now: frame(set, at(row), { seed: row }), was: frame(set, at(row + 1), { seed: row + 9 }), box: TRUE_BOX, fen: from });
    if (res.moves) slid++;
  }
}
const checks = [
  [`${n} moves under a moving pop-up: none played wrong`, wrong === 0, wrong],
  [`many are played while it is still there (${seen}), the rest as soon as it is gone (${waited - late} of ${waited})`, seen > n * 0.4 && late < n * 0.05, `${seen} ${late}`],
  ["a rook on its way up the file is not taken for a move to a square it only passes", slid === 0, slid],
];
let fail = 0;
for (const [name, ok, x] of checks) { console.log(`  ${ok ? "✓" : "✗"} ${name} ${ok ? "" : x}`); if (!ok) fail++; }
process.exit(fail ? 1 : 0);
