// Follow on a video as it plays: the panel must never claim to be behind when it is not, moves must arrive at once
// whatever else is going on, and whose move it is should be known from the first look.
import { Chess } from "../lib/chess.js";
import * as core from "../scanner/core.js";
import { REGION } from "../video-track.js";
import { FakeEngine, bootHost, bootPanel, checker, sleep } from "./harness.mjs";
import { TRUE_BOX, expand, frame as thumbOf, loadSet } from "./synth.mjs";

const { check, done } = checker();
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
const set = loadSet("P1_start__A_cburnett_brown.png");
const waitFor = async (fn, ms = 2000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(5); } return false; };
const BOX = [TRUE_BOX.x / REGION, TRUE_BOX.y / REGION, (TRUE_BOX.x + TRUE_BOX.w) / REGION, (TRUE_BOX.y + TRUE_BOX.h) / REGION];
const X0 = TRUE_BOX.x * (600 / REGION), X1 = (TRUE_BOX.x + TRUE_BOX.w) * (600 / REGION);
const blob = () => new Blob([new Uint8Array([1])], { type: "image/jpeg" });
const seen = (placement, over = {}) => ({
  grid: core.placementToGrid(placement), bottom: "white", bottomConfidence: 0.99, orientationUnsure: false, placement, confidence: 0.99,
  squareConfidence: Array(64).fill(0.99), legalityChanges: 0, pieces: placement.replace(/[^a-z]/gi, "").length, found: "grid",
  corners: [[X0, X0], [X1, X0], [X1, X1], [X0, X1]], boards: [[X0, X0, X1, X1]], imageSize: [600, 600], ms: { locate: 1, read: 1 }, ...over,
});

const P = await bootPanel({ page: { video: true } });
const { $, tell, last, count } = P;
const T = P.w.__panel.track, F = P.w.__panel.follow;
const fenNow = () => $("fen").value;
const chips = () => [...$("moves").querySelectorAll("button.mv")].map((b) => b.textContent).join(" ");
const inStep = () => !$("live").classList.contains("behind") && $("liveCatch").hidden && !$("moves").querySelector(".mv.live");
const g = new Chess();
const pl = () => g.fen().split(" ")[0];
const region = (b) => { const w = b[2] - b[0], h = b[3] - b[1]; return [b[0] - w * 0.06, b[1] - h * 0.06, b[2] + w * 0.06, b[3] + h * 0.06]; };
const tiles = (placement, opts = {}, extra = {}) => tell({ type: "followTiles", seq: 1, px: thumbOf(set, placement, opts), size: REGION, ...extra });
const send = (placement, opts = {}) => tell({ type: "followFrame", blob: blob(), size: [600, 600], box: BOX, region: region(F.board), px: thumbOf(set, placement, opts), pxSize: REGION });
const sharp = async (placement, opts = {}, over = {}) => { FakeEngine.read = () => seen(placement, over); const d = count("followDone"); send(placement, opts); await waitFor(() => count("followDone") > d); await sleep(15); };
// Follow switched on at a position the video shows; frame: what the reader sees in the whole picture
async function follow(placement, over = {}) {
  if ($("auto").checked) { $("auto").checked = false; $("auto").onchange(); }
  const whole = { found: "grid", corners: [[320, 90], [960, 90], [960, 630], [320, 630]], boards: [[320, 90, 960, 630]], imageSize: [1280, 720] };
  FakeEngine.read = () => seen(placement, { ...whole, ...over });
  const n = count("videoFrame"), f = count("followStart");
  $("auto").checked = true; $("auto").onchange();
  await waitFor(() => count("videoFrame") > n);
  tell({ type: "videoFrame", id: last("videoFrame").id, ok: true, blob: blob(), size: [1280, 720] });
  await waitFor(() => count("followStart") > f);
  await sleep(15);
}

console.log("1. in step means in step");
{
  await follow(START);
  await sharp(START, { seed: 1 });
  let m = g.move("e4");
  tiles(pl(), { highlight: [m.from, m.to], seed: 2 });
  check("one move from the video: on the board, and not called behind", fenNow().startsWith(pl()) && inStep(), $("liveText").textContent);
  g.move("e5"); m = g.move("Nf3");
  tiles(pl(), { highlight: [m.from, m.to], seed: 3 });
  check("two moves at once (Nf6 c3 in the report): the same", chips() === "Start e4 e5 Nf3" && inStep(), `${chips()} | ${$("liveText").textContent}`);
  g.move("Nc6"); g.move("Bb5"); g.move("a6"); m = g.move("Ba4");
  await sharp(pl(), { highlight: [m.from, m.to], seed: 4 });
  check("four moves filled in by the reader: the same", chips().endsWith("Nc6 Bb5 a6 Ba4") && inStep(), `${chips()} | ${$("liveText").textContent}`);
  g.undo(); g.undo();
  await sharp(pl(), { seed: 5 });
  check("the video going back: the same", fenNow().startsWith(pl()) && inStep(), $("liveText").textContent);
  const other = "r2q1rk1/pp2bppp/2n1pn2/3p4/3P4/2NBPN2/PP3PPP/R2Q1RK1";
  await sharp(other, { seed: 6 }, { moved: { from: [7, 5], to: [5, 3], white: true } });
  check("a cut to another game: the same", fenNow().startsWith(other) && inStep(), $("liveText").textContent);
  $("undo").click();
  check("only looking back is called behind", !inStep() && !$("liveCatch").hidden, $("liveText").textContent);
  $("liveCatch").click();
  check("and Catch up ends it", inStep() && fenNow().startsWith(other), $("liveText").textContent);
}

console.log("2. moves arrive at once, whatever else is going on");
{
  g.reset();
  await follow(START);
  await sharp(START, { seed: 10 });
  let m = g.move("d4");
  tiles(pl(), { highlight: [m.from, m.to], seed: 11 });
  // the reader double-checks d4, slowly; the game goes on meanwhile
  FakeEngine.readMs = 300;
  FakeEngine.read = () => seen(PLACED);
  const PLACED = pl();
  const d0 = count("followDone");
  send(PLACED, { seed: 12 });
  await sleep(30);
  m = g.move("d5"); tiles(pl(), { highlight: [m.from, m.to], seed: 13 });
  m = g.move("c4"); tiles(pl(), { highlight: [m.from, m.to], seed: 14 });
  check("moves played while the reader is checking an older picture are not kept waiting", chips() === "Start d4 d5 c4" && count("followDone") === d0, chips());
  await waitFor(() => count("followDone") > d0);
  await sleep(20);
  check("its answer, two moves old by now, confirms what it saw and takes nothing back", chips() === "Start d4 d5 c4" && T.unverified === 2 && inStep(), `${chips()} ${T.unverified}`);
  // now it is overtaken again, and what it saw is not on the way here: the quick look was wrong somewhere
  const wrong = "rnbqkbnr/ppp1pppp/8/3p4/3P4/2N5/PPP1PPPP/R1BQKBNR"; // Nc3, not c4
  FakeEngine.read = () => seen(wrong);
  const g0 = count("followGrab"), d1 = count("followDone");
  send(wrong, { seed: 15 });
  await sleep(30);
  m = g.move("e6"); tiles(pl(), { highlight: [m.from, m.to], seed: 16 });
  await waitFor(() => count("followDone") > d1);
  await sleep(20);
  check("one that does not fit asks for another look at once", count("followGrab") === g0 + 1 && T.strict === true, String(count("followGrab") - g0));
  FakeEngine.readMs = 5;
  await sharp(pl(), { seed: 17 });
  check("and that one settles it", chips() === "Start d4 d5 c4 e6" && T.unverified === 0 && inStep(), chips());

  // a pop-up moving over the board (a gift on a stream): e8 to h7
  const cover = (px, shade) => { const out = px.slice(), s = TRUE_BOX.w / 8; for (let y = Math.round(TRUE_BOX.y); y < TRUE_BOX.y + 2 * s; y++) for (let x = Math.round(TRUE_BOX.x + 4 * s); x < TRUE_BOX.x + TRUE_BOX.w; x++) { const o = (y * REGION + x) * 3, v = ((x * 7 + y * 13 + shade * 31) % 5) * 60; out[o] = v; out[o + 1] = 255 - v; out[o + 2] = 160; } return out; };
  m = g.move("Nc3");
  const now = thumbOf(set, pl(), { highlight: [m.from, m.to], seed: 18 });
  const g1 = count("followGrab");
  tell({ type: "followTiles", seq: 1, px: cover(now, 1), was: cover(now, 2), size: REGION, part: true });
  check("a move on the squares in plain sight is played while something moves over others", chips() === "Start d4 d5 c4 e6 Nc3" && count("followGrab") === g1, chips());
  m = g.move("Nf6");
  const n2 = thumbOf(set, pl(), { highlight: [m.from, m.to], seed: 19 });
  tell({ type: "followTiles", seq: 1, px: cover(n2, 3), was: cover(n2, 4), size: REGION, part: true });
  check("a move that comes from under it is not guessed", chips() === "Start d4 d5 c4 e6 Nc3", chips());
  tiles(pl(), { highlight: [m.from, m.to], seed: 20 });
  check("it is played as soon as the pop-up is gone, without the reader", chips() === "Start d4 d5 c4 e6 Nc3 Nf6" && count("followGrab") === g1 && inStep(), `${chips()} ${count("followGrab") - g1}`);
}

console.log("3. a camera picture right beside the board");
{
  let board = 0, tick = 0;
  const H = bootHost({
    html: "<video></video>",
    before(w, rect) {
      const v = w.document.querySelector("video");
      Object.defineProperties(v, { videoWidth: { value: 1280 }, videoHeight: { value: 720 }, readyState: { value: 4 }, paused: { value: false } });
      rect(v, 0, 0, 960, 540);
      // the right edge of the watched area never holds still; one square of the board changes when a move is played
      w.HTMLCanvasElement.prototype.getContext = () => ({
        drawImage() {},
        getImageData: (x, y, a, b) => {
          const d = new Uint8ClampedArray(a * b * 4).fill(100);
          tick++;
          for (let r = 0; r < b; r++) for (let c = 0; c < a; c++) {
            const v = c > a * 0.955 ? (c * 5 + r * 3 + tick * 37) % 200 : r > 40 && r < 60 && c > 40 && c < 60 ? board : null;
            if (v !== null) d.fill(v, (r * a + c) * 4, (r * a + c) * 4 + 3);
          }
          return { data: d };
        },
      });
      w.HTMLCanvasElement.prototype.toBlob = (cb) => cb(new w.Blob([new Uint8Array([1])]));
    },
  });
  H.fromPanel({ type: "hello" });
  await sleep(20);
  H.fromPanel({ type: "followStart", board: [0.25, 0.125, 0.75, 0.875] });
  await sleep(300);
  H.fromPanel({ type: "followDone", gap: 0 });
  const quiet = H.toPanel.filter((m) => m.type === "followTiles").length;
  await sleep(700);
  check("the camera alone sends nothing: only the board counts", H.toPanel.filter((m) => m.type === "followTiles").length === quiet);
  const took = [];
  for (let i = 0; i < 7; i++) {
    board = i % 2 ? 0 : 230;
    const t = Date.now(), n = H.toPanel.length;
    await waitFor(() => H.toPanel.slice(n).some((m) => m.type === "followTiles" && !m.part), 3000);
    took.push(Date.now() - t);
    await sleep(200 + 40 * i);
  }
  const mid = [...took].sort((a, b) => a - b)[3];
  check(`a move reaches the panel at once all the same (${mid} ms; it was about 700)`, mid < 350, took.join(" "));
  H.w.close();
}

console.log("3b. the Follow button shows what it is doing, without relying on colour");
{
  const chip = $("followChip");
  check("off and on have a symbol each", !!chip.querySelector("svg.sym-off") && !!chip.querySelector("svg.sym-on"));
  P.w.__panel.follow.state = "watch";
  $("auto").checked = false; $("auto").onchange();
  check("not following: nothing moves", !chip.classList.contains("seeking"));
  $("auto").checked = true; $("auto").onchange();
  await waitFor(() => F.state === "start", 500);
  check("while it looks for the board, the symbol moves", chip.classList.contains("seeking"), F.state);
  $("auto").checked = false; $("auto").onchange();
  await follow(START);
  await sharp(START, { seed: 30 });
  await sleep(5100); // longer than the first start waits for its picture, which never came
  check("switched off and on again before it had an answer: the old start does not end the new one", F.mode === "video" && $("auto").checked, String(F.mode));
  check("found: it rests", F.state === "watch" && !chip.classList.contains("seeking"), F.state);
}

console.log("4. whose move it is, from the first look");
{
  const MID = "r1bq1rk1/pp2bppp/2n1pn2/3p4/3P4/2NBPN2/PP3PPP/R1BQ1RK1";
  const turn = () => $("turnText").textContent;
  const off = () => { $("auto").checked = false; $("auto").onchange(); };
  // the engine: with White to move it is +9 (a piece hangs), with Black to move about level
  const depth = [];
  FakeEngine.think = (fen, go) => { depth.push(go); const white = fen.split(" ")[1] === "w"; return [`info depth 9 multipv 1 score cp ${white ? 900 : -20} pv a2a3`, "bestmove a2a3"]; };
  await follow(MID);
  await waitFor(() => turn() === "Black to move?");
  check("nothing in the picture says so: the side for which the game is closer to level, still marked as a guess", turn() === "Black to move?" && fenNow().startsWith(MID + " b") && inStep(), `${turn()} ${$("liveText").textContent}`);
  check("the quick look is shallow; the real search follows", depth[0] === "go depth 9" && depth[1] === "go depth 9" && depth.at(-1) !== "go depth 9", depth.join(" | "));

  // the clocks beside the board: the host sends small grey pictures, in which the lower one ticks
  let ticks = "bottom", t0 = Date.now();
  const DIGIT = ["7b6f", "2492", "73e7", "73cf", "5bc9", "79cf", "79ef", "7249", "7bef", "7bcf"].map((h) => parseInt(h, 16));
  const picture = () => {
    const w = 700, h = 520, px = new Uint8Array(w * h).fill(40), [x0, y0, x1, y1] = [100, 60, 500, 460];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px[y * w + x] = ((x - x0) / 50 ^ (y - y0) / 50) & 1 ? 120 : 220;
    const put = (n, y) => [...String(n)].forEach((ch, i) => { for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if ((DIGIT[+ch] >> (14 - r * 3 - c)) & 1) for (let b = 0; b < 3; b++) px.fill(250, (y + r * 3 + b) * w + 430 + i * 14 + c * 4, (y + r * 3 + b) * w + 434 + i * 14 + c * 4); });
    const s = 9000 - Math.floor((Date.now() - t0) / 1000);
    put(ticks === "top" ? s : 8888, 32); put(ticks === "bottom" ? s : 8888, 474);
    return { ok: true, paused: false, px, w, h, box: [x0, y0, x1, y1], t: Date.now() - t0 };
  };
  let looks = 0, answered = P.posted.length;
  const host = setInterval(() => { for (; answered < P.posted.length; answered++) { const m = P.posted[answered]; if (m.type === "clockLook") { looks++; tell({ type: "clockLook", id: m.id, ...picture() }); } } }, 5);
  FakeEngine.think = (fen) => [`info depth 9 multipv 1 score cp ${fen.split(" ")[1] === "w" ? 900 : -20} pv a2a3`, "bestmove a2a3"];
  off();
  await follow(MID);
  await waitFor(() => turn() === "White to move", 7000);
  check("a clock that ticks settles it a few seconds later, whatever the engine thought", turn() === "White to move" && fenNow().startsWith(MID + " w") && inStep(), `${turn()} ${looks}`);
  const n = looks;
  await sleep(700);
  check("and then the clocks are left alone", looks === n, String(looks - n));

  off();
  FakeEngine.think = null;
  await follow(MID, { clock: "top" });
  check("a clock that is lit says so at once, without the engine or a second look", turn() === "Black to move" && looks === n && inStep(), `${turn()} ${looks - n}`);
  off();
  await follow("4k3/8/8/8/8/8/4R3/4K3");
  check("a king in check: it must be that side's move", turn() === "Black to move" && looks === n, turn());
  off();
  ticks = "top"; t0 = Date.now();
  await follow(MID);
  const m = new Chess(MID + " w - - 0 1").move("e4");
  await sharp(MID, { seed: 40 });
  tiles("r1bq1rk1/pp2bppp/2n1pn2/3p4/3PP3/2NB1N2/PP3PPP/R1BQ1RK1", { highlight: [m.from, m.to], seed: 41 });
  await sleep(400);
  const k = looks;
  await sleep(700);
  check("a move played meanwhile answers it as well, and ends the watching", turn() === "Black to move" && inStep() && looks === k, `${turn()} ${fenNow()} ${looks - k}`);
  clearInterval(host);
  off();
}

console.log("5. what the host shows of the clocks");
{
  let paused = false;
  const drawn = [];
  const H = bootHost({
    html: "<video></video>",
    before(w, rect) {
      const v = w.document.querySelector("video");
      Object.defineProperties(v, { videoWidth: { value: 1920 }, videoHeight: { value: 1080 }, readyState: { value: 4 }, paused: { get: () => paused }, currentTime: { value: 12.5 } });
      rect(v, 0, 0, 960, 540);
      w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage: (...a) => drawn.push(a), getImageData: (x, y, a, b) => ({ data: new Uint8ClampedArray(a * b * 4).fill(100) }) });
      w.HTMLCanvasElement.prototype.toBlob = (cb) => cb(new w.Blob([new Uint8Array([1])]));
    },
  });
  H.fromPanel({ type: "hello" });
  await sleep(20);
  const board = [0.25, 0.15, 0.65, 0.85];
  const look = (over = {}) => { H.fromPanel({ type: "clockLook", id: 7, board, ...over }); return H.last("clockLook"); };
  const a = look();
  check("the board and what is around it, small and grey, with the time of the video", a.ok && a.px.length === a.w * a.h && a.w <= 900 && a.t === 12500 && a.px[0] === 100, JSON.stringify({ ...a, px: a.px && a.px.length }));
  const [x0, y0, x1, y1] = a.box;
  check("and where the board is in it", x0 > 0 && y0 > 0 && x1 < a.w && y1 < a.h && Math.abs((x1 - x0) / (y1 - y0) - (0.4 * 1920) / (0.7 * 1080)) < 0.02, a.box.join());
  paused = true;
  check("a paused video: it says so, and sends no picture", look().paused === true && !look().px);
  H.fromPanel({ type: "videoFrame", id: 8 });
  await sleep(20);
  check("except the picture that was just read", !!look({ first: true }).px && drawn.at(-1)[0].tagName === "CANVAS");
  check("nonsense is refused", [null, [1, 2], [0.5, 0.5, 0.2, 0.9], ["a", 0, 1, 1]].every((b) => look({ board: b }).ok === false));
  H.w.close();
  const L = bootHost({ url: "https://www.chess.com/game/live/1", html: '<video></video><div class="clock-component clock-running"></div>' });
  L.fromPanel({ type: "clockLook", id: 9, board });
  check("a game being played on this tab: no picture of its clocks", L.last("clockLook").ok === false && !L.last("clockLook").px);
  L.w.close();
}

console.log("6. premoves, and pieces held ready");
{
  // the board as chess.com draws it with these premoves
  const ahead = (...pre) => { const c = expand(pl()); const at = (q) => (8 - +q[1]) * 8 + q.charCodeAt(0) - 97; for (const [a, b] of pre) { c[at(b)] = c[at(a)]; c[at(a)] = "."; } return core.gridToPlacement(Array.from({ length: 8 }, (_, r) => c.slice(r * 8, r * 8 + 8).map((p) => (p === "." ? null : p)))); };
  const arrows = () => ($("arrows").innerHTML.match(/#e5484d" stroke/g) || []).length;
  const strip = () => $("liveText").textContent;
  FakeEngine.think = null; FakeEngine.readMs = 5;
  g.reset();
  await follow(START);
  await sharp(START, { seed: 60 });
  let m;
  for (const san of ["e4", "e5", "Nf3", "Nc6"]) { m = g.move(san); tiles(pl(), { highlight: [m.from, m.to], seed: 61 }); }
  const lit = { highlight: ["b8", "c6"] };
  tiles(ahead(["b7", "c6"]), { ...lit, red: ["b7", "c6"], seed: 62 });
  check("a premove (b7 takes back on c6): the position stays the real one, White to move", fenNow().startsWith(pl() + " w") && chips() === "Start e4 e5 Nf3 Nc6", fenNow());
  check("it is shown as a red arrow, and the strip says what it is", arrows() === 1 && strip() === "Live · premove b7–c6, not played yet", `${arrows()} ${strip()}`);
  await sharp(ahead(["b7", "c6"]), { ...lit, red: ["b7", "c6"], seed: 63 }, { red: [9, 18], lit: [1] });
  check("the reader's sharp look agrees", fenNow().startsWith(pl() + " w") && arrows() === 1 && T.unverified === 0 && inStep(), `${fenNow()} ${arrows()}`);
  $("undo").click();
  check("looking back at an earlier move: no arrow there", arrows() === 0);
  $("liveCatch").click();
  check("and there again on catching up", arrows() === 1);
  tiles(pl(), { ...lit, seed: 64 });
  check("taken back: the arrow goes, nothing else changes", arrows() === 0 && strip() === "Live · in step with the video" && fenNow().startsWith(pl() + " w"), strip());
  tiles(ahead(["b7", "c6"]), { ...lit, red: ["b7", "c6"], seed: 65 });
  m = g.move("Bb5");
  tiles(ahead(["b7", "c6"]), { highlight: [m.from, m.to], red: ["b7", "c6"], seed: 66 });
  check("the opponent moves, the premove is still drawn: the move is played at once", chips().endsWith("Nc6 Bb5") && fenNow().startsWith(pl() + " b") && arrows() === 1, `${chips()} ${arrows()}`);
  m = g.move("a6"); tiles(pl(), { highlight: [m.from, m.to], seed: 67 });
  tiles(ahead(["b7", "c6"]), { highlight: [m.from, m.to], red: ["b7", "c6"], seed: 68 });
  g.move("Bxc6"); m = g.move("bxc6");
  tiles(pl(), { highlight: [m.from, m.to], seed: 69 });
  check("it is played: both moves, no arrow left", chips().endsWith("a6 Bxc6 bxc6") && arrows() === 0 && inStep(), chips());

  // Black holds the bishop ready while White is thinking, and White moves
  const grabs = count("followGrab");
  const held = { from: "f8", at: [4.2, 4.6] };
  tiles(pl(), { highlight: [m.from, m.to], held, seed: 70 });
  check("a piece in the hand of the side that waits: nothing happens, and the reader is not even asked", chips().endsWith("bxc6") && count("followGrab") === grabs && inStep(), chips());
  m = g.move("d3");
  tiles(pl(), { highlight: [m.from, m.to], held, seed: 71 });
  check("the opponent's move shows at once, not when the piece is put down", chips().endsWith("bxc6 d3") && count("followGrab") === grabs, chips());
  m = g.move("Bd6");
  tiles(pl(), { highlight: [m.from, m.to], seed: 72 });
  check("and the held piece's move when it is", chips().endsWith("d3 Bd6") && fenNow().startsWith(pl()), chips());
  // the presenter takes that move back
  g.undo();
  FakeEngine.read = () => seen(pl());
  T.asked = 0;
  const g2 = count("followGrab");
  tiles(pl(), { seed: 73 });
  check("a move taken back is not played as one", chips().endsWith("d3 Bd6") && count("followGrab") === g2 + 1, chips());
  await sharp(pl(), { seed: 74 });
  check("it is stepped back", fenNow().startsWith(pl() + " b"), fenNow());
  tiles(ahead(["g8", "f6"]), { red: ["g8", "f6"], seed: 75 });
  check("Black is to move here, so red squares with a black piece moved are a move", chips().endsWith("d3 Nf6"), chips());
  T.redMoves = false;
  m = { from: "g8", to: "f6" }; g.move("Nf6");
  tiles(ahead(["f6", "g4"]), { red: ["f6", "g4"], seed: 76 });
  const on = arrows();
  $("auto").checked = false; $("auto").onchange();
  check("Follow off: the arrow goes", on === 1 && arrows() === 0, `${on} ${arrows()}`);
}

console.log("7. a premove in a Snapshot");
{
  const shot = "r2qkbnr/4pppp/p1p3b1/3pN3/6P1/1PN4P/P1PP1P2/R1BQKB1R", real = "r2qkbnr/1p2pppp/p1n3b1/3pN3/6P1/1PN4P/P1PP1P2/R1BQKB1R";
  const whole = { found: "grid", corners: [[320, 90], [960, 90], [960, 630], [320, 630]], boards: [[320, 90, 960, 630]], imageSize: [1280, 720] };
  const act = (label) => [...$("scanNote").querySelectorAll("button")].find((b) => b.textContent === label);
  const snap = async (over) => {
    FakeEngine.read = () => seen(shot, { ...whole, ...over });
    const n = count("videoFrame"), a = count("snapshot");
    $("snap").click();
    await waitFor(() => count("videoFrame") > n || count("snapshot") > a);
    if (count("snapshot") > a) tell({ type: "snapshot", fen: null, src: "none", auto: false, id: last("snapshot").id });
    await waitFor(() => count("videoFrame") > n);
    tell({ type: "videoFrame", id: last("videoFrame").id, ok: true, blob: blob(), size: [1280, 720] });
    await sleep(60);
  };
  await snap({ red: [9, 18], lit: [1] });
  check("the knight under it is known from the last move: the real position, White to move", fenNow().startsWith(real + " w"), fenNow());
  check("the note says what was done", /Premove b7–c6 left out/.test($("noteText").textContent), $("noteText").textContent);
  check("and shows it", /#e5484d/.test($("arrows").innerHTML));
  act("As drawn").click();
  check("one click takes the picture as it is drawn", fenNow().startsWith(shot) && !/#e5484d/.test($("arrows").innerHTML), fenNow());
  await snap({ red: [9, 18], lit: [] });
  check("without that proof the picture stays as drawn, with a warning", fenNow().startsWith(shot) && /looks like a premove/.test($("noteText").textContent), $("noteText").textContent);
  act("Take it back").click();
  check("one click takes the premove back, and marks what may be hidden", fenNow().startsWith("r2qkbnr/1p2pppp/p5b1/3pN3") && /may be hidden on c6/.test($("noteText").textContent), `${fenNow()} ${$("noteText").textContent}`);
  await snap({ red: [], lit: [] });
  check("no red: nothing is said", !/premove/i.test($("noteText").textContent) || $("scanNote").hidden, $("noteText").textContent);
}

console.log("8. a white pawn moves in a soft picture, no colours for the last move");
{
  const soft = loadSet("P2_italian__B_merida_green.png", [[220, 220, 220], [171, 171, 171]]);
  const A = "1nbqkbnr/rpppp1pp/p4p2/8/1P4P1/P7/2PPPP1P/RNBQKBNR", B = "1nbqkbnr/rpppp1pp/p4p2/8/1P3PP1/P7/2PPP2P/RNBQKBNR"; // f4
  const pics = [A, A, B, B].map((p, i) => thumbOf(soft, p, { blur: true, seed: 80 + i }));
  let shown = 0, k = 0;
  const H = bootHost({
    html: "<video></video>",
    before(w, rect) {
      const v = w.document.querySelector("video");
      Object.defineProperties(v, { videoWidth: { value: 1280 }, videoHeight: { value: 720 }, readyState: { value: 4 }, paused: { value: false } });
      rect(v, 0, 0, 960, 540);
      w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {}, getImageData: (x, y, a, b) => {
        const d = new Uint8ClampedArray(a * b * 4).fill(255), px = pics[shown + (k++ & 1)];
        if (a === REGION && b === REGION) for (let i = 0; i < a * b; i++) for (let c = 0; c < 3; c++) d[i * 4 + c] = px[i * 3 + c];
        return { data: d };
      } });
      w.HTMLCanvasElement.prototype.toBlob = (cb) => cb(new w.Blob([new Uint8Array([1])]));
    },
  });
  H.fromPanel({ type: "hello" });
  await sleep(20);
  H.fromPanel({ type: "followStart", board: [0.25, 0.125, 0.75, 0.875] });
  await sleep(500);
  const sent = () => H.toPanel.filter((x) => x.type === "followTiles" && !x.part).length, n = sent();
  shown = 2;
  await waitFor(() => sent() > n, 1500);
  check("it reaches the panel, and the video's own noise does not", n === 0 && sent() === 1, `${n} ${sent()}`);
  H.w.close();
}

P.w.close();

console.log("A video starts with an empty board");
{
  const { $, tell, last, w } = await bootPanel({ page: { video: true } });
  FakeEngine.read = () => seen("8/8/8/8/8/8/8/8");
  $("auto").click();
  await waitFor(() => last("videoFrame"));
  tell({ type: "videoFrame", id: last("videoFrame").id, ok: true, blob: blob(), size: [600, 600] });
  await waitFor(() => last("followStart"));
  check("the empty board is tracked with one waiting message before the next frame", !!last("followStart") &&
    $("live").classList.contains("wait") && /waiting for the game/.test($("liveText").textContent) &&
    $("scanNote").hidden && $("liveSelect").hidden);
  $("auto").click();
  w.close();
}

console.log("Manual selection from the compact search row");
{
  const panel = await bootPanel({ store: { compactMode: true }, page: { video: true } });
  const { $, tell, last, w } = panel;
  FakeEngine.read = () => seen("8/8/8/8/8/8/8/8", { found: "none", corners: null, boards: [] });
  $("auto").click();
  await waitFor(() => last("videoFrame"));
  tell({ type: "videoFrame", id: last("videoFrame").id, ok: true, blob: blob(), size: [1280, 720] });
  await waitFor(() => w.__panel.follow.state === "seek");
  check("one waiting message with a manual action", !$("live").hidden && $("scanNote").hidden && !$("liveSelect").hidden);
  $("liveSelect").click();
  check("Select board opens the crop tool", w.__panel.cropSheet.isOpen());
  $("cropImg").getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 180 });
  const drag = (type, x, y) => $("cropWrap").dispatchEvent(new w.MouseEvent(type, { clientX: x, clientY: y, button: 0 }));
  drag("pointerdown", 40, 30);
  drag("pointerup", 160, 150);
  FakeEngine.read = () => seen(START, { corners: [[160, 120], [640, 120], [640, 600], [160, 600]] });
  $("cropRead").click();
  await waitFor(() => last("followStart"));
  check("Follow uses coordinates from the video frame and clears the search row", last("followStart")?.board[0] === 0.125 &&
    last("followStart").board[2] === 0.5 && $("auto").checked && $("liveSelect").hidden && !w.__panel.seek.frame);
  $("auto").click();
  w.close();
}

console.log("Switching boards with a frame in flight");
{
  const encoded = [];
  let thumbnails = 0;
  const H = bootHost({
    html: "<video></video>",
    before(w, rect) {
      const v = w.document.querySelector("video");
      Object.defineProperties(v, { videoWidth: { value: 1280 }, videoHeight: { value: 720 }, readyState: { value: 4 } });
      rect(v, 0, 0, 960, 540);
      w.HTMLCanvasElement.prototype.getContext = () => ({
        drawImage() {}, getImageData() { thumbnails++; return { data: new Uint8ClampedArray(REGION * REGION * 4) }; },
      });
      w.HTMLCanvasElement.prototype.toBlob = (cb) => encoded.push(cb);
    },
  });
  H.fromPanel({ type: "followStart", watchId: 1, board: [0.05, 0.1, 0.5, 0.9] });
  await waitFor(() => encoded.length === 1);
  H.fromPanel({ type: "followStart", watchId: 2, board: [0.65, 0.3, 0.875, 0.7] });
  await waitFor(() => encoded.length === 2);
  encoded[0](blob());
  await sleep(0);
  check("the first crop cannot be sent with the second board's coordinates", !H.last("followFrame"));
  encoded[1](blob());
  await sleep(0);
  check("the new crop arrives normally", H.last("followFrame")?.watchId === 2 && H.last("followFrame").size[0] === 323);
  const before = thumbnails;
  const seek = () => H.w.document.querySelector("video").dispatchEvent(new H.w.Event("seeked"));
  H.fromPanel({ type: "followDone", watchId: 1, gap: 0 });
  seek();
  await waitFor(() => thumbnails > before);
  check("the old reply cannot release the new board's read", thumbnails > before && encoded.length === 2);
  H.fromPanel({ type: "followDone", watchId: 2, gap: 0 });
  seek();
  await waitFor(() => encoded.length === 3);
  check("the current reply allows the next frame", encoded.length === 3);
  H.w.close();
}
{
  const { $, tell, last, count, w } = await bootPanel({ page: { video: true } });
  const { follow, flow, track } = w.__panel;
  const boards = [[64, 72, 640, 648], [832, 216, 1120, 504]];
  FakeEngine.read = () => seen(START, { boards, corners: [[64, 72], [640, 72], [640, 648], [64, 648]], imageSize: [1280, 720] });
  $("auto").click();
  await waitFor(() => last("videoFrame"));
  tell({ type: "videoFrame", id: last("videoFrame").id, ok: true, blob: blob(), size: [1280, 720] });
  await waitFor(() => last("followStart"));

  // Hold the answer until after Next board, without depending on the speed of the machine.
  const reads = [];
  flow.scanBlob = () => new Promise((resolve) => reads.push(resolve));
  const frame = () => ({ type: "followFrame", watchId: last("followStart").watchId,
    blob: blob(), size: [600, 600], region: region(follow.board), box: BOX });
  const first = frame();
  tell(first);
  $("liveNext").click();
  const second = frame();
  const starts = count("followStart");
  reads[0]({ ok: true, result: seen(START) });
  await sleep(0);
  check("a delayed read cannot recenter the second board on the first", follow.pick === 1 &&
    follow.board[0] === 0.65 && count("followStart") === starts && track.fresh);
  check("the old reply only acknowledges the first board", first.watchId !== second.watchId &&
    last("followDone")?.watchId === first.watchId);
  tell(second);
  tell(first); // a queued message from the previous watch
  check("only the selected board starts a new read", reads.length === 2);
  const other = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R";
  reads[1]({ ok: true, result: seen(other) });
  await sleep(0);
  check("the new board's position is accepted and its index stays correct", $("fen").value.startsWith(other) &&
    follow.pick === 1 && follow.board[0] === 0.65 && !track.reading && last("followDone")?.watchId === second.watchId);

  // Same coordinates as before, different watch. A stale miss must not trigger a whole-video search.
  tell(frame());
  tell({ type: "bar", command: "next" });
  tell({ type: "bar", command: "next" });
  const current = frame();
  tell(current);
  reads.at(-2)({ ok: true, result: { found: "none" } });
  await sleep(0);
  check("rapid switches leave the newest read in flight", follow.state === "watch" && track.reading && follow.pick === 1);
  reads.at(-1)({ ok: true, result: seen(other) });
  await sleep(0);
  check("the latest watch still completes", !track.reading && follow.state === "watch" && follow.pick === 1);
  $("auto").click();
  w.close();
}
done("LIVE FOLLOW");
