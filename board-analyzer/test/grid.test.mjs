// The board finder (scanner/grid.js) and what the reader does with it (scanner/core.js). Pictures are drawn here:
// plain boards with simple "pieces", inside busy frames like a stream (a webcam, an evaluation bar, text, a real
// board filmed at an angle). No network is run: the reader's two networks are replaced by fakes.
import { findBoards, checkBoard } from "../scanner/grid.js";
import { CLASSES, cropBoard, fixLegality, locateBoards, placementToGrid, readBoard, snapToStart } from "../scanner/core.js";

let fail = 0;
const check = (n, c, x = "") => { console.log(`  ${c ? "✓" : "✗"} ${n} ${c ? "" : x}`); if (!c) fail++; };
const rand = (seed) => { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; };

function canvas(w, h, rgb = [24, 26, 30]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[4 * i] = rgb[0]; data[4 * i + 1] = rgb[1]; data[4 * i + 2] = rgb[2]; data[4 * i + 3] = 255; }
  return { width: w, height: h, data };
}
function rect(img, x0, y0, x1, y1, rgb, alpha = 1) {
  for (let y = Math.max(0, Math.round(y0)); y < Math.min(img.height, Math.round(y1)); y++) {
    for (let x = Math.max(0, Math.round(x0)); x < Math.min(img.width, Math.round(x1)); x++) {
      const p = 4 * (y * img.width + x);
      for (let k = 0; k < 3; k++) img.data[p + k] = img.data[p + k] * (1 - alpha) + rgb[k] * alpha;
    }
  }
}
function disc(img, cx, cy, r, rgb) {
  for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
    if (x < 0 || y < 0 || x >= img.width || y >= img.height || (x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
    const p = 4 * (y * img.width + x);
    img.data[p] = rgb[0]; img.data[p + 1] = rgb[1]; img.data[p + 2] = rgb[2];
  }
}
const THEMES = { brown: [[240, 217, 181], [181, 136, 99]], green: [[235, 236, 208], [115, 149, 82]], blue: [[222, 227, 230], [140, 162, 173]], faint: [[120, 108, 84], [96, 86, 64]] };
// A board at (x, y), `size` wide, with a piece (a ring: dark outline, light or dark middle) on each listed square.
function board(img, x, y, size, { theme = "brown", placement = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR", highlight = [], border = 0 } = {}) {
  const [L, D] = THEMES[theme], sq = size / 8;
  if (border) rect(img, x - border, y - border, x + size + border, y + size + border, [60, 44, 30]);
  const grid = placementToGrid(placement);
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    rect(img, x + c * sq, y + r * sq, x + (c + 1) * sq, y + (r + 1) * sq, (r + c) % 2 === 0 ? L : D);
    if (highlight.includes(r * 8 + c)) rect(img, x + c * sq, y + r * sq, x + (c + 1) * sq, y + (r + 1) * sq, [246, 246, 105], 0.5);
    const p = grid[r][c];
    if (p) {
      disc(img, x + (c + 0.5) * sq, y + (r + 0.5) * sq, 0.34 * sq, [20, 20, 20]);
      disc(img, x + (c + 0.5) * sq, y + (r + 0.5) * sq, 0.26 * sq, p === p.toUpperCase() ? [250, 250, 250] : [70, 70, 70]);
    }
  }
}
// What surrounds a board on a stream: a webcam picture (soft blobs), an evaluation bar, lines of text, noise.
function clutter(img, seed, { evalBar = null } = {}) {
  const rnd = rand(seed);
  for (let i = 0; i < 60; i++) {
    const w = 20 + rnd() * 200, h = 8 + rnd() * 120;
    rect(img, rnd() * img.width, rnd() * img.height, rnd() * img.width + w, rnd() * img.height + h, [rnd() * 255, rnd() * 255, rnd() * 255], 0.35);
  }
  for (let i = 0; i < 40; i++) disc(img, rnd() * img.width, rnd() * img.height, 4 + rnd() * 40, [rnd() * 255, rnd() * 255, rnd() * 255]);
  for (let i = 0; i < 25; i++) { const y = rnd() * img.height, x = rnd() * img.width; for (let k = 0; k < 14; k++) rect(img, x + k * 11, y, x + k * 11 + 7, y + 10, [230, 230, 230]); }
  if (evalBar) { rect(img, evalBar.x, evalBar.y, evalBar.x + evalBar.w, evalBar.y + evalBar.h, [245, 245, 245]); rect(img, evalBar.x, evalBar.y, evalBar.x + evalBar.w, evalBar.y + evalBar.h * 0.42, [40, 40, 40]); }
}
function noise(img, amount, seed) {
  const rnd = rand(seed);
  for (let i = 0; i < img.data.length; i += 4) for (let k = 0; k < 3; k++) img.data[i + k] += (rnd() - 0.5) * 2 * amount;
}
// A real board filmed from the side: the same squares, but the far edge is narrower (not an upright grid).
function filmedBoard(img, x, y, size) {
  for (let r = 0; r < 8; r++) {
    const top = y + (r * size * 0.6) / 8, bottom = y + ((r + 1) * size * 0.6) / 8;
    const width = size * (0.62 + 0.38 * (r / 7)), left = x + (size - width) / 2;
    for (let c = 0; c < 8; c++) rect(img, left + (c * width) / 8, top, left + ((c + 1) * width) / 8, bottom, (r + c) % 2 === 0 ? [222, 200, 160] : [120, 80, 50]);
  }
}
const near = (b, x, y, size, tol = 1) => b && Math.abs(b.x - x) <= tol && Math.abs(b.y - y) <= tol && Math.abs(b.w - size) <= tol && Math.abs(b.h - size) <= tol;
const fmt = (b) => (b ? `${b.x.toFixed(1)},${b.y.toFixed(1)} ${b.w.toFixed(1)}x${b.h.toFixed(1)} c${b.corners} s${b.squares}` : "none");

console.log("1. finding a drawn board exactly");
{
  // the layout of the bug report: a stream frame with an evaluation bar left of the board and a webcam beside it
  const img = canvas(1280, 720);
  clutter(img, 11, { evalBar: { x: 596, y: 49, w: 22, h: 625 } });
  rect(img, 30, 60, 560, 660, [70, 90, 110]); // the "webcam"
  for (let i = 0; i < 30; i++) disc(img, 60 + (i * 53) % 480, 90 + (i * 97) % 540, 18 + (i % 5) * 9, [150 + (i * 13) % 90, 120 + (i * 7) % 60, 100]);
  board(img, 622, 49, 624, { theme: "green" });
  noise(img, 4, 3);
  const t0 = performance.now();
  const found = findBoards(img);
  const ms = performance.now() - t0;
  check("a stream frame (evaluation bar touching the board, webcam beside it): the board alone, to the pixel", found.length === 1 && near(found[0], 622, 49, 624, 0.7), found.map(fmt).join(" | "));
  check(`...in a few milliseconds (${ms.toFixed(0)} ms)`, ms < 400);
  check("it knows how many squares have a piece (roughly): 32 at the start", Math.abs(found[0].filled - 32) <= 2, String(found[0].filled));
}
{
  let ok = 0, worst = 0; const bad = [];
  const cases = [];
  for (const theme of ["brown", "green", "blue"]) for (const size of [176, 250, 313, 421, 540, 691]) cases.push({ theme, size });
  cases.forEach(({ theme, size }, i) => {
    const img = canvas(1280, 720);
    clutter(img, 100 + i);
    const x = 17.5 + ((i * 131) % (1280 - size - 40)), y = 9.25 + ((i * 71) % (720 - size - 20));
    board(img, Math.round(x), Math.round(y), size, { theme, placement: "r1bq1rk1/pp2ppbp/2n2np1/2pp4/4P3/2PP1NP1/PP1N1PBP/R1BQ1RK1", highlight: [36, 52], border: i % 3 === 0 ? 6 : 0 });
    noise(img, 5, i);
    const b = findBoards(img)[0];
    const hit = near(b, Math.round(x), Math.round(y), size, 1);
    ok += hit; if (!hit) bad.push(`${theme} ${size}: ${fmt(b)}`);
    if (b) worst = Math.max(worst, Math.abs(b.x - Math.round(x)), Math.abs(b.w - size));
  });
  check(`boards of every size from 176 to 691 px, three colour sets, with highlights, borders, clutter and noise: ${ok}/${cases.length} within a pixel`, ok === cases.length, bad.join("; "));
}
{
  const img = canvas(1280, 720);
  clutter(img, 5);
  board(img, 900, 380, 96, { theme: "brown", placement: "8/5k2/8/8/2K5/8/8/8" });
  const b = findBoards(img)[0];
  check("a very small board (96 px, squares of 12 px) is still found", near(b, 900, 380, 96, 1), fmt(b));
  check("...unless small boards are not wanted (minSize)", findBoards(img, { minSize: 200 }).length === 0);
}
{
  const img = canvas(1280, 720);
  clutter(img, 9);
  board(img, 300, 100, 480, { theme: "faint", placement: "2b2bk1/1r3rp1/p2p3R/q2Np2Q/4Pp1B/2p2P2/PPP4P/1K4R1" });
  noise(img, 3, 2);
  check("a low-contrast board (squares 24 grey levels apart) is found", near(findBoards(img)[0], 300, 100, 480, 1), fmt(findBoards(img)[0]));
}
{
  const img = canvas(1280, 720);
  board(img, 100, 100, 520, { placement: "8/8/8/8/8/8/8/8" });
  const b = findBoards(img)[0];
  check("an empty board is a board, with no square filled", near(b, 100, 100, 520, 0.7) && b.filled === 0, fmt(b) + " f" + (b && b.filled));
}

console.log("2. what is not a board");
{
  let none = 0;
  for (let i = 0; i < 12; i++) { const img = canvas(1280, 720); clutter(img, 300 + i, { evalBar: { x: 600, y: 40, w: 22, h: 620 } }); noise(img, 6, i); none += findBoards(img).length === 0; }
  check("frames with no board (webcam-like blobs, text, an evaluation bar): nothing found in 12 of 12", none === 12, String(none));
  const img = canvas(1280, 720);
  clutter(img, 21);
  filmedBoard(img, 120, 80, 560);
  check("a real board filmed at an angle is not taken for a diagram", findBoards(img).length === 0, findBoards(img).map(fmt).join(" | "));
  board(img, 760, 150, 420, { theme: "blue" });
  const found = findBoards(img, { all: true });
  check("with a filmed board AND a drawn one in the frame (a tournament broadcast), only the drawn one is found", found.length === 1 && near(found[0], 760, 150, 420, 1), found.map(fmt).join(" | "));
  const stripes = canvas(800, 600);
  for (let c = 0; c < 16; c++) rect(stripes, c * 50, 0, c * 50 + 50, 600, c % 2 ? [230, 230, 230] : [60, 60, 60]);
  check("stripes are not a board", findBoards(stripes).length === 0);
  check("a blank picture and a tiny one are handled", findBoards(canvas(640, 360, [255, 255, 255])).length === 0 && findBoards(canvas(20, 20)).length === 0);
}

console.log("3. several boards, and looking at a known place");
{
  const img = canvas(1920, 1080);
  clutter(img, 44);
  board(img, 80, 120, 640, { theme: "green" });
  board(img, 1100, 300, 360, { theme: "brown", placement: "8/4kp1p/5bp1/B2B4/8/1n5P/P3KPP1/8" });
  const all = findBoards(img, { all: true });
  check("two boards in one picture: both found, the larger first, no ghost copies", all.length === 2 && near(all[0], 80, 120, 640, 1) && near(all[1], 1100, 300, 360, 1), all.map(fmt).join(" | "));
  check("a quick look stops at the larger one", findBoards(img).length === 1 && near(findBoards(img)[0], 80, 120, 640, 1));
  check("locateBoards (what Follow uses while the board is off screen) lists both as boxes", (() => { const l = locateBoards(img); return l.length === 2 && l[0].box.length === 4 && Math.abs(l[1].box[2] - 1460) < 1.5 && l[0].filled > 20; })());
}
{
  // the thumbnail Follow looks at several times a second: 160 px, the board in the middle
  const big = canvas(640, 640);
  board(big, 34, 34, 572, { theme: "green", placement: "r1bqkb1r/pppp1ppp/2n2n2/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R" });
  const shrink = (src) => { const n = 160, out = new Uint8Array(n * n * 3); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const s = [0, 0, 0]; for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) { const p = 4 * ((y * 4 + v) * 640 + x * 4 + u); s[0] += src.data[p]; s[1] += src.data[p + 1]; s[2] += src.data[p + 2]; } const o = 3 * (y * n + x); out[o] = s[0] / 16; out[o + 1] = s[1] / 16; out[o + 2] = s[2] / 16; } return { width: n, height: n, data: out, channels: 3 }; };
  const at = { x: 8.5, y: 8.5, w: 143, h: 143 };
  const there = checkBoard(shrink(big), at);
  const other = canvas(640, 640); clutter(other, 77);
  const gone = checkBoard(shrink(other), at);
  const empty = canvas(640, 640); board(empty, 34, 34, 572, { theme: "green", placement: "8/8/8/8/8/8/8/8" });
  const bare = checkBoard(shrink(empty), at);
  check("in a 160 px thumbnail: the board is seen to be there (most of the 49 points), with pieces on it", there.corners >= 40 && there.filled >= 20, JSON.stringify(there));
  check("...seen to be gone when the video cuts to something else", gone.corners < 15, JSON.stringify(gone));
  check("...and an empty board is seen to be empty", bare.corners >= 40 && bare.filled === 0, JSON.stringify(bare));
}

console.log("4. the reader uses the grid");
{
  const img = canvas(1280, 720);
  clutter(img, 8, { evalBar: { x: 596, y: 49, w: 22, h: 625 } });
  board(img, 622, 49, 624, { theme: "green" });
  // fake networks: the locator answers a box that takes in the webcam (as the real one did); the reader says "start"
  const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
  const logits = (placement) => { const g = placementToGrid(placement), sq = new Float32Array(64 * 13).fill(-6); for (let i = 0; i < 64; i++) sq[i * 13 + CLASSES.indexOf(g[i >> 3][i & 7] || "1")] = 6; return sq; };
  let located = 0, read = 0, lastInput = null;
  const nets = {
    runLocator: async () => { located++; return new Float32Array([0.2, 0.2, 0.95, 0.2, 0.95, 0.8, 0.2, 0.8]); },
    runBoard: async (input) => { read++; lastInput = input; return { squares: logits(START), orientation: new Float32Array([4, -4]) }; },
  };
  let r = await readBoard(img, nets);
  const c = r.corners;
  check("a drawn board is cut out by its grid; the locator network is not even asked", r.found === "grid" && located === 0 && read === 1 && Math.abs(c[0][0] - 622) < 1 && Math.abs(c[2][0] - 1246) < 1 && Math.abs(c[0][1] - 49) < 1, JSON.stringify(c));
  check("the result lists the boards in the picture", r.boards.length === 1 && Math.abs(r.boards[0][0] - 622) < 1);
  // told a place that is a little off (Follow's box from an earlier picture): the board found there is used
  r = await readBoard(img, { ...nets, box: [630, 40, 1240, 660] });
  check("given a box that is a few pixels off, the board found there is read, lined up exactly", r.found === "grid" && Math.abs(r.corners[0][0] - 622) < 1 && Math.abs(r.corners[2][1] - 673) < 1, JSON.stringify(r.corners));
  // the video has cut away
  const camera = canvas(1280, 720); clutter(camera, 31);
  const before = read;
  r = await readBoard(camera, { ...nets, box: [622, 49, 1246, 673], gridOnly: true });
  check("when the board is gone from its place (the video cut away), nothing is read: found 'none', no network run", r.found === "none" && r.pieces === 0 && read === before && located === 0);
  r = await readBoard(camera, { ...nets, gridOnly: true });
  check("...and the same for a whole frame with no drawn board", r.found === "none" && read === before);
  r = await readBoard(camera, nets);
  check("a picture with no drawn board (a photo) still goes to the locator network, as before", r.found === "locator" && located > 0);
  // two boards: pick the second
  const two = canvas(1920, 1080);
  board(two, 80, 120, 640, { theme: "green" });
  board(two, 1100, 300, 360, { theme: "brown" });
  r = await readBoard(two, { ...nets, pick: 1 });
  check("with several boards, the one asked for is read", r.found === "grid" && Math.abs(r.corners[0][0] - 1100) < 1.5 && r.boards.length === 2, JSON.stringify(r.corners));
  // a small board is enlarged from its exact place
  const small = canvas(400, 300); board(small, 100.0, 60.0, 120, { theme: "brown" });
  const cut = cropBoard(small, [100, 60, 220, 180]);
  const px = (u, v) => cut.data[4 * (v * 256 + u)];
  // rank 6 is empty: its first square is light (red 240), the next dark (red 181), and they meet at 32 of 256
  check("a board smaller than the reader's input is enlarged smoothly from its exact place", cut.width === 256 && Math.abs(px(16, 80) - 240) < 4 && Math.abs(px(29, 80) - 240) < 6 && Math.abs(px(35, 80) - 181) < 6 && Math.abs(px(48, 80) - 181) < 4, [px(16, 80), px(29, 80), px(35, 80), px(48, 80)].join());
}

console.log("5. rules that tidy up a read");
{
  const idxOf = (placement) => placementToGrid(placement).flat().map((p) => CLASSES.indexOf(p || "1"));
  let idx = idxOf("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR");
  idx[1] = CLASSES.indexOf("b"); idx[62] = CLASSES.indexOf("K"); // two misread pieces
  check("a full board with two wrong pieces is the starting position", snapToStart(idx) === "white" && idx[1] === CLASSES.indexOf("n") && idx[62] === CLASSES.indexOf("N"));
  idx = idxOf("RNBKQBNR/PPPPPPPP/8/8/8/8/pppppppp/rnbkqbnr");
  check("...also seen from Black's side", snapToStart(idx) === "black");
  idx = idxOf("bnrqkrnb/pppppppp/8/8/8/8/PPPPPPPP/BNRQKRNB");
  check("a Chess960 start is left alone", snapToStart(idx) === null && idx[0] === CLASSES.indexOf("b"));
  idx = idxOf("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR");
  check("a game that has begun is left alone", snapToStart(idx) === null);
  // three knights with all eight pawns: one is not a knight
  const P = idxOf("r1bqkbnr/pppppppp/2n5/8/8/2N2N2/PPPPPPPP/RN1QKB1R").map((c) => { const p = new Array(13).fill(0.0005); p[c] = 0.99; return p; });
  const b1 = 57; // the third white knight (on b1) is a doubtful read: knight 0.45, bishop 0.40
  P[b1] = new Array(13).fill(0.01); P[b1][CLASSES.indexOf("N")] = 0.45; P[b1][CLASSES.indexOf("B")] = 0.4;
  const fixed = fixLegality(P);
  check("a third knight with all eight pawns still on the board is read again as its next best guess", fixed[b1] === CLASSES.indexOf("B") && fixed.filter((c) => c === CLASSES.indexOf("N")).length === 2, CLASSES[fixed[b1]]);
  const Q = idxOf("4k3/8/8/8/8/8/3QQ3/3QK3").map((c) => { const p = new Array(13).fill(0.0005); p[c] = 0.99; return p; });
  check("three queens are fine when the pawns are gone (they were promoted)", fixLegality(Q).filter((c) => c === CLASSES.indexOf("Q")).length === 3);
}

console.log(fail ? `\n${fail} GRID CHECK(S) FAILED` : "\nall grid checks passed");
process.exit(fail ? 1 : 0);
