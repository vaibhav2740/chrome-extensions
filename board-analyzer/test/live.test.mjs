// Follow on a video as it plays: the panel must never claim to be behind when it is not, moves must arrive at once
// whatever else is going on, and whose move it is should be known from the first look.
import { Chess } from "../lib/chess.js";
import * as core from "../scanner/core.js";
import { REGION } from "../video-track.js";
import { FakeEngine, bootHost, bootPanel, checker, sleep } from "./harness.mjs";
import { TRUE_BOX, frame as thumbOf, loadSet } from "./synth.mjs";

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

P.w.close();
done("LIVE FOLLOW");
