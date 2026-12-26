// Whose clock runs (scanner/clock.js), on drawn pictures only: a still one with a lit and a pale clock, and a playing
// video where one clock ticks while cameras, chats and progress bars move around the board.
import { clockGlow, ClockWatch } from "../scanner/clock.js";
import { checker } from "./harness.mjs";

const { check, done } = checker();
const FONT = {
  0: "01110 10001 10011 10101 11001 10001 01110", 1: "00100 01100 00100 00100 00100 00100 01110", 2: "01110 10001 00001 00110 01000 10000 11111",
  3: "01110 10001 00001 00110 00001 10001 01110", 4: "00010 00110 01010 10010 11111 00010 00010", 5: "11111 10000 11110 00001 00001 10001 01110",
  6: "01110 10000 11110 10001 10001 10001 01110", 7: "11111 00001 00010 00100 01000 01000 01000", 8: "01110 10001 10001 01110 10001 10001 01110",
  9: "01110 10001 10001 01111 00001 00001 01110", ":": "0 1 1 0 1 1 0", ".": "0 0 0 0 0 1 1",
};
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const time = (s, tenths = false) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}${tenths ? "." + Math.floor((s * 10) % 10) : ""}`;

const W = 800, H = 640, BOARD = [150, 80, 630, 560]; // a board of 480
class Picture {
  constructor(rand) { this.w = W; this.h = H; this.px = new Uint8Array(W * H).fill(40); this.rand = rand; const [x0, y0] = BOARD; for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) this.box(x0 + c * 60, y0 + r * 60, 60, 60, (r + c) % 2 ? 120 : 225); }
  box(x, y, w, h, v) { for (let j = Math.max(0, y | 0); j < Math.min(H, y + h); j++) for (let i = Math.max(0, x | 0); i < Math.min(W, x + w); i++) this.px[j * W + i] = typeof v === "function" ? v(i, j) : v; return this; }
  // text that ends at `right`, letters 3 px a dot
  text(str, right, y, ink, k = 3) {
    let x = right;
    for (const ch of [...str].reverse()) {
      const rows = FONT[ch].split(" ");
      x -= rows[0].length * k;
      rows.forEach((row, j) => [...row].forEach((b, i) => { if (b === "1") this.box(x + i * k, y + j * k, k, k, ink); }));
      x -= k;
    }
    return this;
  }
  noise(n) { if (n) for (let i = 0; i < this.px.length; i++) this.px[i] = Math.max(0, Math.min(255, this.px[i] + (this.rand() - 0.5) * 2 * n)); return this; }
  rgba() { const d = new Uint8ClampedArray(W * H * 4).fill(255); for (let i = 0; i < this.px.length; i++) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = this.px[i]; return { width: W, height: H, data: d }; }
}
const TOP = 46, BOTTOM = 572, RIGHT = 622;
const clocks = (p, top, bottom, inkTop = 250, inkBottom = 250) => p.text(top, RIGHT, TOP, inkTop).text(bottom, RIGHT, BOTTOM, inkBottom);

console.log("1. a still picture");
{
  const glow = (f, n = 0) => { const p = new Picture(rng(1)); f(p); return clockGlow(p.noise(n).rgba(), BOARD); };
  check("the lit clock at the bottom", glow((p) => clocks(p, "1:46", "2:08", 95, 250)) === "bottom");
  check("the lit clock at the top", glow((p) => clocks(p, "1:46", "2:08", 250, 95)) === "top");
  check("the same in a noisy picture", glow((p) => clocks(p, "1:46", "2:08", 250, 95), 5) === "top");
  check("dark figures on a white clock against a pale one", glow((p) => { p.box(545, 38, 85, 36, 245).box(545, 565, 85, 36, 60); clocks(p, "1:46", "2:08", 30, 105); }) === "top");
  check("two clocks as bright as each other: no answer", glow((p) => clocks(p, "1:46", "2:08")) === null);
  check("only one clock in the picture: no answer", glow((p) => p.text("1:46", RIGHT, TOP, 250)) === null);
  check("text of another size at the other end is no clock", glow((p) => p.text("1:46", RIGHT, TOP, 250, 3).text("2:08", RIGHT, BOTTOM, 95, 1)) === null);
  check("no clocks at all: no answer", glow(() => {}) === null);
  const p = clocks(new Picture(rng(1)), "1:46", "2:08", 250, 95);
  check("a grey picture gives the same answer", clockGlow({ width: W, height: H, data: p.px, channels: 1 }, BOARD) === "top");
  check("a board too small to tell: no answer", clockGlow(p.rgba(), [150, 80, 330, 260]) === null);
}

// A video: the clock of `side` runs. -> { answer, after (ms) }
function watch({ side = "bottom", seed = 1, noise = 0, speed = 1, tenths = false, start = 95.3, look = 280, extras = () => {}, both = false, none = false, still = false, ms = 9000 }) {
  const rand = rng(seed), w = new ClockWatch(still);
  for (let real = 0, i = 0; real <= ms; i++, real += look + rand() * 40) {
    const t = real * speed, run = time(Math.max(0, start - t / 1000), tenths), rest = time(both ? Math.max(0, start + 40.5 - t / 1000) : start + 40, tenths);
    const p = new Picture(rand);
    if (!none) clocks(p, side === "top" ? run : rest, side === "top" ? rest : run);
    extras(p, t, i, rand);
    const answer = w.add({ px: p.noise(noise).px, w: W, h: H, box: BOARD, t: 5000 + t });
    if (answer) return { answer, after: real };
  }
  return { answer: null };
}
const camera = (x, y, w, h) => (p, t, i, rand) => { const s = rand() * 90; p.box(x, y, w, h, (a, b) => 60 + ((a * 7 + b * 3 + s * 9) % 130)); };
const chat = (p, t) => { for (let k = 0; k < 12; k++) p.text(String((Math.floor(t / 700) + k) * 7919).slice(-6).replace(/\D/g, "0"), 780, 90 + k * 36, 190, 2); };

console.log("2. a playing video: the clock that ticks");
{
  const a = watch({ side: "bottom" }), b = watch({ side: "top" });
  check(`the lower one (after ${(a.after / 1000).toFixed(1)} s)`, a.answer === "bottom" && a.after < 5000, JSON.stringify(a));
  check(`the upper one (after ${(b.after / 1000).toFixed(1)} s)`, b.answer === "top" && b.after < 5000, JSON.stringify(b));
  check("in a noisy picture", watch({ side: "top", noise: 6 }).answer === "top");
  check("with tenths of a second in the last seconds", watch({ side: "bottom", tenths: true, start: 19.7 }).answer === "bottom");
  check("beside a camera and a chat that never hold still", watch({ side: "top", extras: (p, t, i, r) => { camera(0, 80, 140, 200)(p, t, i, r); chat(p, t); } }).answer === "top");
  check("the video played at one and a half times the speed", watch({ side: "bottom", speed: 1.5 }).answer === "bottom");
  check("both clocks move: no answer", watch({ both: true }).answer === null);
  check("no clocks, only a camera and a chat: no answer", watch({ none: true, extras: (p, t, i, r) => { camera(660, 80, 130, 200)(p, t, i, r); chat(p, t); } }).answer === null);
  check("a counter with nothing at the other end of the board: no answer", watch({ none: true, extras: (p, t) => p.text(time(t / 1000), RIGHT, BOTTOM, 250) }).answer === null);
  check("a paused picture: no answer", watch({ speed: 0 }).answer === null);
  check("a clock lit in the picture that was read answers at once", (() => { const p = clocks(new Picture(rng(1)), "1:46", "2:08", 95, 250), s = { px: p.px, w: W, h: H, box: BOARD, t: 0 }; return new ClockWatch(true).add(s) === "bottom" && new ClockWatch(false).add(s) === null; })());
  check("a move on the board starts it again", watch({ extras: (p, t) => { if (t > 1500) p.box(270, 440, 60, 60, 20); } }).answer === "moved");
  check("a pointer over the board does not", watch({ extras: (p, t, i) => p.box(200 + i * 9, 300, 8, 12, 250) }).answer === "bottom");
}

console.log("3. many videos, each a little different");
{
  let right = 0, wrong = 0, quiet = 0, made = 0, said = 0;
  const t0 = Date.now();
  for (let s = 1; s <= 24; s++) {
    const r = rng(s * 77), side = r() < 0.5 ? "top" : "bottom";
    const o = { side, seed: s, noise: r() * 6, speed: 0.8 + r() * 0.6, start: 30 + r() * 300, look: 270 + r() * 60, extras: r() < 0.5 ? camera(0, 60 + r() * 200, 130, 150) : chat };
    const a = watch(o).answer;
    if (a === side) right++; else if (a === null) quiet++; else wrong++;
    made++;
    if (watch({ ...o, none: true, ms: 6000 }).answer) said++;
  }
  check(`the right clock in ${right} of ${made}, never the wrong one (${quiet} left open; ${Date.now() - t0} ms)`, wrong === 0 && right >= made * 0.85, `${wrong} wrong, ${quiet} open`);
  check("and nothing is said about a video without clocks", said === 0, String(said));
}
done("CLOCK");
