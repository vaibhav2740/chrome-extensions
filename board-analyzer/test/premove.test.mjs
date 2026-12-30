// Pieces that are not where they were played to: held ready in the hand, or premoved (chess.com draws a premove as if
// it had been played, on red squares). What was really played has to be found under them, at once, and never wrong.
import { Chess } from "../lib/chess.js";
import { explain, reaches, takeBack, indexOf } from "../premove.js";
import { colouredSquares } from "../scanner/lastmove.js";
import { fastMove, keepHidden, REGION } from "../video-track.js";
import { checker } from "./harness.mjs";
import { TRUE_BOX, expand, frame, loadSet, rand } from "./synth.mjs";

const { check, done } = checker();
const place = (fen) => fen.split(" ")[0];
const pack = (cells) => Array.from({ length: 8 }, (_, r) => cells.slice(r * 8, r * 8 + 8).join("").replace(/\.+/g, (d) => d.length)).join("/");
// the board as chess.com draws it with these premoves
const drawnWith = (fen, pre) => { const c = expand(place(fen)); for (const [a, b] of pre) { c[indexOf(b)] = c[indexOf(a)]; c[indexOf(a)] = "."; } return pack(c); };
const sets = {
  cburnett: loadSet("P1_start__A_cburnett_brown.png"),
  green: loadSet("P1_start__A_cburnett_brown.png", [[238, 238, 210], [118, 150, 86]]),
  merida: loadSet("P2_italian__B_merida_green.png"),
  alpha: loadSet("P3_najdorf__C_alpha_blue.png"),
};

console.log("1. red squares are told from other colours, on every board");
for (const [name, set] of Object.entries(sets)) {
  const px = frame(set, "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR", { red: ["b7", "c6", "f5"], highlight: ["b8", "e4"], noise: 4 });
  const s = colouredSquares({ width: REGION, height: REGION, data: px, channels: 3 }, [TRUE_BOX.x, TRUE_BOX.y, TRUE_BOX.x + TRUE_BOX.w, TRUE_BOX.y + TRUE_BOX.h]);
  const want = ["b7", "c6", "f5"].map(indexOf).sort().join(), lit = ["b8", "e4"].map(indexOf).sort().join();
  check(name, s.red.sort().join() === want && s.lit.sort().join() === lit, JSON.stringify(s));
}

// More games, or other ones: PREMOVE_GAMES=4 PREMOVE_SEED=100 node test/premove.test.mjs
const GAMES = +process.env.PREMOVE_GAMES || 1, SEED = +process.env.PREMOVE_SEED || 0;
// Random games. The side that is waiting does something ahead of time; then the other side moves.
const args = (set, fen, ref, now, black, last, more = {}) => ({ ref, now, box: TRUE_BOX, fen, black, lastMove: last, ...more });
function play(set, seed, each, plies = 26) {
  const rnd = rand(seed), g = new Chess(), black = seed % 2 === 0;
  let last = null, ref = frame(set, place(g.fen()), { black, seed });
  for (let ply = 0; ply < plies && !g.isGameOver(); ply++) {
    const legal = g.moves({ verbose: true }).filter((m) => !m.promotion && set.sprites[m.color === "w" ? m.piece.toUpperCase() : m.piece]);
    if (!legal.length) break;
    const m = legal[Math.floor(rnd() * legal.length)], fen = g.fen();
    g.move(m);
    each({ set, rnd, fen, next: g.fen(), m, ref, last, black, seed: seed * 100 + ply });
    last = { from: m.from, to: m.to };
    ref = frame(set, place(g.fen()), { black, highlight: [m.from, m.to], seed: ply });
  }
}
// (only pieces the picture set has a drawing of)
const waitingPieces = (set, fen, not) => expand(place(fen)).flatMap((p, i) => (set.sprites[p] && (p === p.toUpperCase()) !== (fen.split(" ")[1] === "w") && "abcdefgh"[i & 7] + (8 - (i >> 3)) !== not ? ["abcdefgh"[i & 7] + (8 - (i >> 3))] : []));

console.log("2. the next piece is in the hand while the other side moves");
{
  let n = 0, right = 0, wrong = 0, early = 0;
  for (const [k, set] of Object.values(sets).entries()) for (let game = 0; game < GAMES; game++) {
    play(set, SEED + 40 + k * 7 + game * 31, ({ rnd, fen, next, m, ref, last, black, seed }) => {
      const own = waitingPieces(set, fen, m.to), from = own[Math.floor(rnd() * own.length)];
      if (!from || expand(place(next))[indexOf(from)] === ".") return; // taken in passing
      const held = { from, at: [0.3 + rnd() * 7.4, 0.3 + rnd() * 7.4] };
      const highlight = last ? [last.from, last.to] : [];
      const lifted = fastMove(args(set, fen, ref, frame(set, place(fen), { black, highlight, held, seed }), black, last));
      if (lifted.moves && !lifted.other) { early++; console.log("  early", fen, from, held.at, lifted.moves.map((x) => x.san)); }
      const now = frame(set, place(next), { black, highlight: [m.from, m.to], held, seed: seed + 1 });
      const r = fastMove(args(set, fen, ref, now, black, last));
      n++;
      if (!r.moves || r.other) return;
      if (r.moves[0].san !== m.san || (r.moves.length === 2 && r.moves[1].from !== from) || r.moves.length > 2) { wrong++; console.log("  WRONG", fen, m.san, from, held.at, r.moves.map((x) => x.san)); return; }
      right++;
    });
  }
  check(`lifting a piece is not a move (${n} times)`, early === 0, early);
  check(`the opponent's move is found under it at once (${right} of ${n}; before 2.4.0 it waited for the piece to be put down)`, right > n * 0.7, `${right}/${n}`);
  check("never a wrong one", wrong === 0, wrong);
}

console.log("3. premoves");
{
  let n = 0, kept = 0, asked = 0, right = 0, wrong = 0, back = 0, alone = 0;
  for (const [k, set] of Object.values(sets).entries()) for (let game = 0; game < GAMES; game++) {
    play(set, SEED + 90 + k * 5 + game * 31, ({ rnd, fen, next, m, ref, last, black, seed }) => {
      const c = expand(place(fen)), pairs = [];
      for (const a of waitingPieces(set, fen, m.to)) for (let i = 0; i < 64; i++) {
        const b = "abcdefgh"[i & 7] + (8 - (i >> 3)), p = c[indexOf(a)];
        if (/[pk]/i.test(p) && (i < 8 || i > 55 || Math.abs((i & 7) - (indexOf(a) & 7)) > 1)) continue; // no promotion, no castling here
        if (reaches(p, indexOf(a), i) && c[i].toLowerCase() !== "k" && b !== m.from && b !== m.to && !(c[i] === p)) pairs.push([a, b]);
      }
      if (!pairs.length) return;
      const pre = [pairs[Math.floor(rnd() * pairs.length)]], red = pre.flat();
      n++;
      const wait = frame(set, drawnWith(fen, pre), { black, highlight: last ? [last.from, last.to] : [], red, seed });
      const r = fastMove(args(set, fen, ref, wait, black, last));
      if (r.none && r.premoves && r.premoves.length === 1 && r.premoves[0].from === red[0] && r.premoves[0].to === red[1]) kept++;
      // (a move by the side that is waiting is never played on this alone: the panel has the reader look)
      if (r.moves && r.other) { asked++; } else if (r.moves) { wrong++; console.log("  WRONG before", fen, red, r.moves.map((x) => x.san)); }
      // the other side moves; the premove is still there
      const now = frame(set, drawnWith(next, pre), { black, highlight: [m.from, m.to], red, seed: seed + 1 });
      const q = fastMove(args(set, fen, ref, now, black, last, { premoves: r.premoves || [] }));
      if (q.moves && !q.other) {
        if (q.moves[0].san === m.san && (q.moves.length === 1 || q.moves[1].from === red[0])) right++;
        else { wrong++; console.log("  WRONG after", fen, m.san, red, q.moves.map((x) => x.san)); }
        // ...and is given up: nothing else happened
        if (q.moves.length === 1 && !q.stale) {
          alone++;
          const ref2 = keepHidden(ref, now, REGION, TRUE_BOX, q.hidden);
          const calm = fastMove(args(set, next, ref2, frame(set, place(next), { black, highlight: [m.from, m.to], seed: seed + 2 }), black, m));
          if (calm.none) back++; else if (calm.moves) { wrong++; console.log("  WRONG calm", next, calm.moves.map((x) => x.san)); }
        }
      }
    });
  }
  check(`a premove is seen for what it is (${kept} of ${n}, asked the reader ${asked}×)`, kept > n * 0.93, kept);
  check(`the opponent's move is found with the premove still on the board (${right} of ${n})`, right > n * 0.85, right);
  check(`a premove taken back leaves no trace (${back} of ${alone})`, back > alone * 0.95, back);
  check("never a wrong move", wrong === 0, wrong);
}
{
  const set = sets.green, g = new Chess("r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 0 1"), fen = g.fen();
  const ref = frame(set, place(fen), { black: true });
  const seen = (board, red, more = {}) => fastMove(args(set, more.fen || fen, ref, frame(set, board, { black: true, red, seed: 5, highlight: more.lit || [] }), true, null, more));
  const names = (r) => (r.premoves || []).map((m) => m.from + m.to).sort().join(" ");
  let r = seen(drawnWith(fen, [["h7", "h6"], ["a7", "a6"], ["d7", "e7"]]), ["h7", "h6", "a7", "a6", "d7", "e7"]);
  check("three in a row", r.none && names(r) === "a7a6 d7e7 h7h6", JSON.stringify(r.premoves));
  r = seen(drawnWith(fen, [["f6", "g4"], ["g4", "e3"]]), ["f6", "g4", "e3"]);
  check("one piece twice", r.none && names(r) === "f6e3", JSON.stringify(r.premoves));
  r = seen(drawnWith(fen, [["e8", "g8"], ["h8", "f8"]]), ["e8", "g8"]);
  check("castling", r.none && names(r) === "e8g8", JSON.stringify(r));
  // White castles, the first premove is played, the second is still waiting
  g.move("O-O"); g.move("h6");
  r = seen(drawnWith(g.fen(), [["a7", "a6"]]), ["a7", "a6"], { lit: ["h7", "h6"], premoves: [{ from: "h7", to: "h6" }, { from: "a7", to: "a6" }] });
  check("the first of two is played, the second waits", r.moves && r.moves.map((m) => m.san).join(" ") === "O-O h6" && names(r) === "a7a6", JSON.stringify(r));
  r = seen(place(fen), ["f6", "g4"]);
  check("squares marked red, with nothing moved, are only marks", r.none && !(r.premoves || []).length, JSON.stringify(r));
  g.load(fen); g.move("Ng5");
  r = seen(place(g.fen()), ["f3", "g5"]);
  check("a video that colours real moves red: the move is a move", r.moves && r.moves[0].san === "Ng5" && r.red, JSON.stringify(r));
}

console.log("4. one picture, with nothing known from before");
{
  const drawn = expand("r2qkbnr/4pppp/p1p3b1/3pN3/6P1/1PN4P/P1PP1P2/R1BQKB1R");
  let r = takeBack(drawn, ["b7", "c6"].map(indexOf), ["b8"].map(indexOf));
  check("a pawn waiting to take back on the square the last move went to: the knight under it is found", r && r.sure && !r.hidden && pack(r.cells) === "r2qkbnr/1p2pppp/p1n3b1/3pN3/6P1/1PN4P/P1PP1P2/R1BQKB1R", JSON.stringify(r && pack(r.cells)));
  r = takeBack(drawn, ["b7", "c6"].map(indexOf), []);
  check("without the last move it is only likely, and what it hides is not known", r && !r.sure && r.hidden);
  check("two marked squares no piece could have moved between: nothing", takeBack(drawn, ["e3", "c6"].map(indexOf), []) === null);
  check("two marked pieces, or more marks: nothing", takeBack(drawn, ["d5", "c6"].map(indexOf), []) === null && takeBack(drawn, ["b7", "c6", "e4"].map(indexOf), []) === null);
  const fen = "r2qkbnr/1p2pppp/p1n3b1/3pN3/6P1/1PN4P/P1PP1P2/R1BQKB1R w KQkq - 0 1";
  const e = explain({ fen, see: (i, p) => (drawn[i] === p ? "ok" : drawn[i] === "." ? "empty" : "piece"), red: new Set(["b7", "c6"].map(indexOf)), like: (a, b, p) => (drawn[b] === p ? 1 : 0) });
  check("read by the reader while following: the premove, and nothing played", e && !e.moves.length && e.premoves.length === 1 && e.premoves[0].from === "b7", JSON.stringify(e));
}
done("PREMOVE");
