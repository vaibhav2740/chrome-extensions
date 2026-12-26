// The engine client (engine-client.js) with a stand-in engine: crashes, remembered lines, impossible positions.
import { checkPosition } from "../editor.js";
import { placementToGrid } from "../scanner/core.js";

let fail = 0;
const check = (n, c, x = "") => { console.log(`  ${c ? "✓" : "✗"} ${n} ${c ? "" : x}`); if (!c) fail++; };
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

const made = [];
let mute = false; // an engine that takes orders but never answers
class FakeEngine {
  constructor() { this.sent = []; this.dead = false; made.push(this); }
  postMessage(m) {
    this.sent.push(m);
    queueMicrotask(() => {
      if (this.dead || mute) return;
      if (m === "uci") this.onmessage({ data: "uciok" });
      if (m === "isready") this.onmessage({ data: "readyok" });
    });
  }
  say(line) { this.onmessage({ data: line }); }
  crash() { this.dead = true; this.onerror({ message: "exit(1)" }); }
  terminate() { this.dead = true; }
  gos() { return this.sent.filter((m) => /^go /.test(m)).length; }
}
globalThis.Worker = FakeEngine;
const { createEngineClient } = await import("../engine-client.js");

const A = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const B = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
const settings = { multipv: 1, depth: 12 };
let errors = [], drawn = 0, finished = 0;
const engine = createEngineClient({ getSettings: () => settings, onLines: (l, done) => { drawn++; if (done) finished++; }, onError: (m) => errors.push(m) });

console.log("1. searching");
engine.analyse(A); await tick();
const e1 = made[0];
check("one engine, asked for the position", made.length === 1 && e1.sent.includes("position fen " + A) && e1.sent.includes("go depth 12"));
e1.say("info depth 9 multipv 1 score cp 30 pv e2e4 e7e5");
e1.say("info depth 12 multipv 1 score cp 33 pv e2e4 e7e5 g1f3");
e1.say("bestmove e2e4 ponder e7e5");
check("lines come through, and the end of the search is told", engine.lines[0].cp === 33 && finished === 1);

console.log("2. stepping through moves");
engine.analyse(B); await tick();
check("a new position starts with no lines", engine.lines.length === 0);
e1.say("info depth 7 multipv 1 score cp -20 pv e7e5");
check("the score is White's even when Black is to move", engine.lines[0].cp === 20, JSON.stringify(engine.lines[0]));
const gos = e1.gos();
engine.analyse(A);
check("back to a finished position: its line is there at once", engine.lines[0] && engine.lines[0].cp === 33 && engine.lines[0].depth === 12);
await tick();
check("and it is not searched again", e1.gos() === gos, `${e1.gos()} / ${gos}`);
e1.say("info depth 8 multipv 1 score cp 99 pv a2a3");
check("nor does a late line for the other position replace it", engine.lines[0].cp === 33 || engine.lines[0].depth === 12, JSON.stringify(engine.lines[0]));
engine.analyse(B); await tick();
check("a half-searched one shows what was known and goes on", engine.lines[0].cp === 20 && e1.gos() === gos + 1);
e1.say("info depth 3 multipv 1 score cp 80 pv a7a6");
check("shallower news does not replace deeper", engine.lines[0].cp === 20);
e1.say("info depth 8 multipv 1 score cp -25 pv e7e5");
check("deeper news does", engine.lines[0].cp === 25);
settings.multipv = 3;
engine.analyse(A); await tick();
check("asking for more lines searches again, with the known one shown meanwhile", engine.lines[0].cp === 33 && e1.sent.at(-1) === "go depth 12" && e1.sent.includes("setoption name MultiPV value 3"));
settings.multipv = 1;

console.log("3. the engine stops");
engine.analyse(B); await tick();
e1.crash(); await tick();
check("another one starts and searches the same position", made.length === 2 && made[1].sent.includes("position fen " + B) && errors.length === 0, `${made.length} ${errors}`);
made[1].crash(); await tick();
check("twice on one position: it says so and stops, no endless loop", made.length === 2 && errors.length === 1, `${made.length} ${errors.length}`);
engine.analyse(A.replace(" 0 1", " 4 9")); await tick();
check("the next position works again", made.length === 3 && made[2].sent.some((m) => /4 9$/.test(m)) && made[2].gos() === 1);
errors = [];
const never = createEngineClient({ getSettings: () => settings, onLines: () => {}, onError: (m) => errors.push(m) });
never.analyse(A); made.at(-1).crash(); await tick();
check("an engine that cannot even load is reported, not retried for ever", errors.length === 1 && made.length === 4);
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => realTimeout(fn, ms === 6000 ? 20 : ms, ...a);
mute = true;
engine.analyse(B.replace(" 0 1", " 0 7"));
realTimeout(() => { mute = false; }, 10);
await new Promise((r) => realTimeout(r, 60));
globalThis.setTimeout = realTimeout;
check("an engine that goes quiet is replaced too", made.length === 5 && made[4].sent.some((m) => /0 7$/.test(m)), String(made.length));

console.log("3b. a quick question about two positions (whose move is it?)");
{
  let got = "none";
  const n = made.length, eng = createEngineClient({ getSettings: () => settings, onLines: () => { drawn++; }, onError: (m) => errors.push(m) });
  const K = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", L = K.replace(" w ", " b ");
  errors = [];
  eng.probe([K, L], 9, (s) => { got = s; }); await tick();
  const e = made[n];
  check("both are asked, shallow, one after the other", e.sent.at(-1) === "go depth 9" && e.sent.includes("position fen " + K) && !e.sent.includes("position fen " + L));
  const before = drawn;
  e.say("info depth 9 multipv 1 score cp -310 pv e2e4"); e.say("info depth 9 multipv 1 score cp 999 lowerbound pv e2e4"); e.say("bestmove e2e4");
  e.say("info depth 9 multipv 1 score mate -3 pv e8e7"); e.say("bestmove e8e7");
  check("how far from level each one is", JSON.stringify(got) === "[310,30000]" && e.sent.includes("position fen " + L), JSON.stringify(got));
  check("nothing of it is drawn", drawn === before && eng.lines.length === 0);
  eng.analyse(K); await tick();
  check("the normal search follows", e.sent.at(-1) === "go depth 12" && made.length === n + 1);
  got = "none";
  eng.probe([K, L], 9, (s) => { got = s; }); await tick();
  eng.analyse(A); await tick();
  e.say("info depth 9 multipv 1 score cp 40 pv e2e4"); e.say("bestmove e2e4");
  check("a new position cancels the question", got === "none" && eng.lines[0].cp === 40, JSON.stringify(got));
  eng.probe([K, L], 9, (s) => { got = s; }); await tick();
  e.crash(); await tick();
  check("an engine that stops at it: no answer, no error on screen", got === null && errors.length === 0, `${got} ${errors}`);
  eng.analyse(K); await tick();
  check("and the next search starts a new one", made.length === n + 2 && made.at(-1).gos() === 1);
}

console.log("4. positions the engine cannot take are caught before it sees them");
// each of these makes Stockfish 19 exit, although chess.js accepts all but the last (measured with the shipped engine)
const bad = [
  ["the king could be taken", "4k3/8/8/8/8/8/4R3/4K3", "w"],
  ["kings side by side", "8/8/8/3kK3/8/8/8/8", "w"],
  ["33 pieces", "rnbqkbnr/pppppppp/8/8/8/P7/PPPPPPPP/RNBQKBNR", "w"],
  ["ten queens and all the pawns", "4k3/pppppppp/8/8/QQQQQ3/QQQQQ3/PPPPPPPP/4K3", "w"],
  ["a pawn on the last row", "P3k3/8/8/8/8/8/8/4K3", "b"],
];
for (const [why, placement, turn] of bad) check(why, !!checkPosition(placementToGrid(placement), turn));
check("nine queens and no pawns is a real position", checkPosition(placementToGrid("QQQQQQQQ/8/8/Q7/7k/8/8/4K3"), "b") === null, checkPosition(placementToGrid("QQQQQQQQ/8/8/Q7/7k/8/8/4K3"), "b"));
check("the starting position is fine either way", !checkPosition(placementToGrid(A.split(" ")[0]), "w") && !checkPosition(placementToGrid(A.split(" ")[0]), "b"));

console.log(fail ? `\n${fail} FAILED` : "\nENGINE CLIENT CHECKS PASSED");
process.exit(fail ? 1 : 0);
