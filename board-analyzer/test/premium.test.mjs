// Fair play (the lock during live games), Free vs Premium (licence keys, daily scans, gated features) and
// Follow on a video. Offline: jsdom pages, a fake scanner and a fake licence server.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { Chess } from "../lib/chess.js";
import { REGION } from "../video-track.js";
import { TRUE_BOX, frame as thumbOf, loadSet } from "./synth.mjs";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fail = 0;
const check = (n, c, x = "") => { console.log(`  ${c ? "✓" : "✗"} ${n} ${c ? "" : x}`); if (!c) fail++; };
const waitFor = async (fn, ms = 2000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(10); } return false; };

// ---------------- 1. fair play rules (fairplay.js) ----------------
console.log("1. fair play: which pages lock Pawnshot");
const fpCode = fs.readFileSync(`${SRC}/fairplay.js`, "utf8");
function fp(url, body = "", game = null) {
  const d = new JSDOM(`<!doctype html><body>${body}</body>`, { url, runScripts: "outside-only" });
  d.window.eval(fpCode);
  return { ...d.window.__pawnshotFairPlay.check(d.window.location, d.window.document, game), asks: d.window.__pawnshotFairPlay.asksGame(d.window.location) };
}
check("chess.com live game page is locked", fp("https://www.chess.com/game/live/123456", '<div class="clock-component clock-running"></div>').locked);
check("chess.com play page with no sign of the game being over is locked (fails closed)", fp("https://www.chess.com/play/online").locked);
const tournaments = "https://www.chess.com/play/online/tournaments";
{
  const lobby = fp(tournaments);
  check("tournaments stay locked without assuming a match has begun", lobby.locked && lobby.asks && lobby.kind === "lobby" && lobby.reason === "Open a finished game to review it.");
  check("an active game takes precedence over the tournament lobby", fp(tournaments, "", { mode: "playing" }).kind === "game" &&
    fp(tournaments + "/", '<div class="clock-running"></div>').kind === "game");
  check("a confirmed result still unlocks review", !fp(tournaments, "", { over: true }).locked);
}
check("chess.com daily games are locked too", fp("https://www.chess.com/game/daily/987").locked && fp("https://www.chess.com/daily/987").locked);
check("chess.com games against bots and the coach are open, clock or not", ["https://www.chess.com/play/computer", "https://www.chess.com/play/computer/martin-bot", "https://www.chess.com/play/coach", "https://www.chess.com/game/computer/55"].every((u) => !fp(u, '<div class="clock-player-turn"></div><button class="resign-button-component"></button>', { result: "*", over: false, mode: "playing" }).locked));
{
  const live = "https://www.chess.com/game/live/123456", on = { result: "*", over: false, mode: "playing" };
  check("chess.com's own game object says the game is on: locked, whatever the page looks like", fp(live, '<div class="game-over-modal"></div>', on).locked);
  check("...and that it is over: open, even with no sign of it on the page (the result dialog was closed)", ["1-0", "0-1", "1/2-1/2"].every((result) => !fp(live, "", { result, over: false, mode: "observing" }).locked) && !fp(live, "", { result: "*", over: true, mode: "playing" }).locked);
  check("...and that wins over a clock that still looks like it is running", !fp(live, '<div class="clock-component clock-player-turn"></div>', { result: "0-1", over: true, mode: "observing" }).locked);
  check("watching somebody else's live game stays locked", fp(live, '<div class="clock-running"></div>', { result: "*", over: false, mode: "observing" }).locked);
  check("without the game object, today's class names are understood (they were renamed once already)", ["game-result", "game-review-buttons-component", "game-over-modal-shell-content"].every((c) => !fp(live, `<div class="x"><div class="${c}"></div></div>`).locked));
  check("an odd answer from the page does not unlock it", [{}, { result: undefined }, { result: "?" }, { result: "* ", mode: "analysis" }].every((g) => fp(live, "", g).locked));
  check("the page's game object is only asked for where people play", fp(live).asks && fp("https://www.chess.com/play/online").asks && !fp("https://www.chess.com/play/computer").asks && !fp("https://www.chess.com/analysis").asks && !fp("https://lichess.org/abcdEFGH").asks && !fp("https://www.youtube.com/").asks);
}
check("chess.com unrated practice puzzles are open", ["https://www.chess.com/puzzles/learning", "https://www.chess.com/puzzles/problem/12"].every((u) => !fp(u).locked));
check("chess.com finished game (result shown, no clock running) is open", !fp("https://www.chess.com/game/live/123456", '<div class="game-over-modal-content">You won</div>').locked);
check("a running clock wins over an old game-over dialog", fp("https://www.chess.com/game/live/2", '<div class="game-over-modal-content"></div><div class="clock-component clock-player-turn"></div>').locked);
check("chess.com rated puzzles and Puzzle Rush are locked", fp("https://www.chess.com/puzzles/rated").locked && fp("https://www.chess.com/puzzles/rush").kind === "puzzle");
{
  // the side panel as it reads on chess.com (from screenshots): before, and once it is finished
  const rated = "https://www.chess.com/puzzles/rated";
  const on = '<div><div><span>White to move</span><p>In this puzzle, it’s your turn as white.</p></div><div>0</div><button><span class="i"></span><span>Hint</span></button><button aria-label="Next Move"></button></div>';
  const end = (word) => `<div><div><svg></svg><span> ${word} </span><p>Very good!</p></div><div>10 <b>+10</b></div><button aria-label="Retry"></button><button aria-label="Next"></button></div>`;
  check("a rated puzzle being solved is locked", fp(rated, on).kind === "puzzle" && fp(`${rated}/123`, on).locked && fp("https://www.chess.com/puzzles", on).locked);
  check("once it says Solved it is open", !fp(rated, end("Solved")).locked && !fp(`${rated}/123`, end("Solved")).locked && !fp("https://www.chess.com/puzzles", end("Solved")).locked);
  check("...and once it is failed: its rating is settled too", !fp(rated, end("Incorrect")).locked && !fp(rated, end("Puzzle failed")).locked);
  check("the next puzzle locks it again, even with the old word still about", fp(rated, end("Solved") + on).locked && fp(rated, on + end("Solved")).locked && fp(rated, end("Solved") + '<button aria-label="Hint"></button>').locked);
  check("a right move on the way is not the end", fp(rated, end("Correct")).locked && fp(rated, end("Best move")).locked);
  check("nor is the word inside a sentence, or one that cannot be seen", fp(rated, "<p>Puzzles solved today: 5</p><p>You solved it</p>").locked && fp(rated, `<div style="display:none">${end("Solved")}</div>`).locked && fp(rated, `<div style="visibility:hidden">${end("Solved")}</div>`).locked);
  check("something hidden does not keep it locked", !fp(rated, `<div style="display:none">${on}</div>${end("Solved")}`).locked);
  check("Puzzle Rush and Battle stay locked throughout", ["rush", "rush/abc", "battle"].every((m) => fp(`https://www.chess.com/puzzles/${m}`, end("Solved")).locked));
  check("and the word does nothing for a game against a person", fp("https://www.chess.com/game/live/1", end("Solved")).locked);
}
check("chess.com analysis, game review, lessons, articles and the archive are open",
  ["https://www.chess.com/analysis", "https://www.chess.com/analysis/game/live/123?tab=review", "https://www.chess.com/lessons/x", "https://www.chess.com/article/view/x", "https://www.chess.com/games/archive"].every((u) => !fp(u).locked));
check("chesskid.com follows the same rules", fp("https://www.chesskid.com/play").locked && !fp("https://www.chesskid.com/analysis").locked);
check("lichess game in progress (clock running) is locked", fp("https://lichess.org/abcdEFGH", '<main class="round"><div class="rclock running"></div></main>').locked);
check("lichess game page with resign buttons is locked", fp("https://lichess.org/abcdEFGH1234", '<main class="round"><div class="rcontrols"><div class="ricons"></div></div></main>').locked);
check("lichess finished game is open", !fp("https://lichess.org/abcdEFGH", '<main class="round"><div class="result-wrap"><p class="result">1-0</p></div></main>').locked);
check("lichess game view without a clear result stays locked", fp("https://lichess.org/abcdEFGH", '<main class="round"></main>').locked);
check("lichess analysis, studies and broadcasts are open", !fp("https://lichess.org/analysis", '<main class="analyse"><cg-board></cg-board></main>').locked && !fp("https://lichess.org/study/x", '<main class="analyse"></main>').locked);
const liAi = '<div class="user-link online ruser ruser-top"><icon class="line"></icon><name>Stockfish level 5</name></div><div class="ruser-bottom ruser user-link"><a class="text ulpt" href="/@/me">me</a></div>';
check("lichess game against Stockfish is open while it is played", !fp("https://lichess.org/abcdEFGH1234", `<main class="round"><div class="rclock running"></div><div class="rcontrols"><div class="ricons"></div></div>${liAi}</main>`).locked);
check("lichess: a person called Stockfish-something is still a person", fp("https://lichess.org/abcdEFGH1234", '<main class="round"><div class="rclock running"></div><div class="ruser-top ruser"><a class="ulpt" href="/@/stockfishfan"><name>stockfishfan</name></a></div></main>').locked);
check("lichess puzzle that is solved is open (lichess shows its own engine then)", !fp("https://lichess.org/training/abc", '<main class="puzzle"><div class="puzzle__feedback after"></div></main>').locked && fp("https://lichess.org/training/abc", '<main class="puzzle"><div class="puzzle__feedback play"></div></main>').locked);
check("lichess puzzles, Streak, Storm and Racer are locked", ["https://lichess.org/training", "https://lichess.org/training/abc", "https://lichess.org/streak", "https://lichess.org/storm", "https://lichess.org/racer/x"].every((u) => fp(u).locked));
check("lichess-based sites are recognised by their page structure", fp("https://playstrategy.org/xyz", '<main class="round"><cg-board></cg-board><div class="rclock running"></div></main>').locked);
check("YouTube and other sites are never locked", !fp("https://www.youtube.com/watch?v=x").locked && !fp("https://example.com/").locked);
check("the lock explains when analysis returns", fp("https://www.chess.com/play/online").reason === "Analysis resumes after the game." &&
  fp("https://lichess.org/training").reason === "Finish the puzzle to see analysis.");

// ---------------- 2. licences (license.js) ----------------
console.log("2. licence keys");
const L = await import(`file://${SRC}/license.js`);
const LS_CONF = { provider: "lemonsqueezy", lemonsqueezy: { storeId: 42, productIds: [7] }, gumroad: { productId: "" }, maxActivations: 3 };
const GR_CONF = { provider: "gumroad", lemonsqueezy: { storeId: 0, productIds: [] }, gumroad: { productId: "prod_1" }, maxActivations: 3 };
const calls = [];
const fakeFetch = (handler) => async (url, init) => { const body = Object.fromEntries(new URLSearchParams(init.body)); calls.push({ url, body }); const [status, data] = handler(url, body); return { status, json: async () => data }; };
const NOW = 1_800_000_000_000;
const DAY = 24 * 3600 * 1000;

let r = await L.activateKey("ABCD-1234-EFGH", { config: LS_CONF, now: NOW, fetchFn: fakeFetch((u) => [200, { activated: true, instance: { id: "inst1" }, meta: { store_id: 42, product_id: 7, customer_email: "a@b.c" } }]) });
check("Lemon Squeezy: a key from our store activates", r.ok && r.record.status === "active" && r.record.instanceId === "inst1" && r.record.provider === "lemonsqueezy" && r.record.email === "a@b.c", JSON.stringify(r));
check("the activation call sends only the key and a browser label", calls.at(-1).url.endsWith("/v1/licenses/activate") && Object.keys(calls.at(-1).body).sort().join() === "instance_name,license_key");
calls.length = 0;
r = await L.activateKey("ABCD-1234-EFGH", { config: LS_CONF, now: NOW, fetchFn: fakeFetch((u) => [200, u.endsWith("activate") ? { activated: true, instance: { id: "x" }, meta: { store_id: 99, product_id: 7 } } : { deactivated: true }]) });
check("a key sold by another Lemon Squeezy store is refused, and its slot given back", !r.ok && /different product/.test(r.message) && calls.some((c) => c.url.endsWith("/deactivate")), JSON.stringify(r));
r = await L.activateKey("ABCD-1234-EFGH", { config: LS_CONF, now: NOW, fetchFn: fakeFetch(() => [400, { activated: false, error: "license_key not found." }]) });
check("an unknown key shows the shop's message", !r.ok && /not found/.test(r.message));
r = await L.activateKey("ABCD-1234-EFGH", { config: LS_CONF, now: NOW, fetchFn: async () => { throw new TypeError("Failed to fetch"); } });
check("offline: a clear message, nothing stored", !r.ok && /reach the license server/.test(r.message));
check("a too-short key is refused without asking the server", !(await L.activateKey("abc", { config: LS_CONF })).ok);
check("nothing is on sale while the provider is 'none'", /not on sale/.test((await L.activateKey("ABCD-1234-EFGH", { config: { ...LS_CONF, provider: "none" } })).message));

r = await L.activateKey("GUM-KEY-1234", { config: GR_CONF, now: NOW, fetchFn: fakeFetch(() => [200, { success: true, uses: 1, purchase: { email: "g@h.i" } }]) });
check("Gumroad: a good key activates (and counts one use)", r.ok && r.record.provider === "gumroad" && calls.at(-1).body.increment_uses_count === "true" && calls.at(-1).body.product_id === "prod_1");
r = await L.activateKey("GUM-KEY-1234", { config: GR_CONF, now: NOW, fetchFn: fakeFetch(() => [200, { success: true, uses: 1, purchase: { refunded: true } }]) });
check("a refunded Gumroad purchase is refused", !r.ok && /refunded/.test(r.message));
r = await L.activateKey("GUM-KEY-1234", { config: GR_CONF, now: NOW, fetchFn: fakeFetch(() => [200, { success: true, uses: 4, purchase: {} }]) });
check("a Gumroad key already used on 3 browsers is refused", !r.ok && /3 browsers/.test(r.message));

const rec = { key: "ABCD-1234-EFGH", provider: "lemonsqueezy", instanceId: "inst1", status: "active", checkedAt: NOW, okAt: NOW };
check("an active key is Premium", L.isPremium(rec, { now: NOW + DAY, config: LS_CONF }));
check("offline for 3 weeks: still Premium (grace period)", L.isPremium(rec, { now: NOW + 21 * DAY, config: LS_CONF }));
check("after 30 days without a successful check it lapses", !L.isPremium(rec, { now: NOW + 31 * DAY, config: LS_CONF }));
check("a key for a different provider than the one configured does not count", !L.isPremium(rec, { now: NOW, config: GR_CONF }));
check("the developer switch counts only in an unpacked copy", L.isPremium({ status: "dev" }, { unpacked: true }) && !L.isPremium({ status: "dev" }, { unpacked: false }));
check("checked again after a week, not before", !L.needsCheck(rec, NOW + 6 * DAY) && L.needsCheck(rec, NOW + 8 * DAY));
let next = await L.revalidate(rec, { config: LS_CONF, now: NOW + 8 * DAY, fetchFn: fakeFetch(() => [200, { valid: true, meta: { store_id: 42, product_id: 7 } }]) });
check("weekly check OK: the grace clock restarts", next.status === "active" && next.okAt === NOW + 8 * DAY);
next = await L.revalidate(rec, { config: LS_CONF, now: NOW + 8 * DAY, fetchFn: fakeFetch(() => [200, { valid: false, error: "license_key has been disabled." }]) });
check("a disabled or refunded key turns Premium off, with the reason", next.status === "invalid" && /disabled/.test(next.message) && !L.isPremium(next, { config: LS_CONF, now: NOW + 8 * DAY }));
next = await L.revalidate(rec, { config: LS_CONF, now: NOW + 8 * DAY, fetchFn: async () => { throw new TypeError("offline"); } });
check("offline during the weekly check: nothing changes except the time of the attempt", next.status === "active" && next.okAt === NOW && next.checkedAt === NOW + 8 * DAY);
next = await L.revalidate(rec, { config: LS_CONF, now: NOW + 8 * DAY, fetchFn: fakeFetch(() => [503, {}]) });
check("server trouble (5xx) is treated like being offline", next.status === "active");

// ---------------- 3. the panel: lock, limits, Premium, Follow on a video ----------------
console.log("3. panel");
const core = await import(`file://${SRC}/scanner/core.js`);
const html = fs.readFileSync(`${SRC}/panel.html`, "utf8").replace(/<script[^>]*><\/script>/, "").replace(/<link[^>]*>/, "");
const dom = new JSDOM(html, { url: "chrome-extension://abc/panel.html", pretendToBeVisual: true });
const w = dom.window;
const posted = [];
class FakeWorker {
  constructor(url) {
    this.url = String(url); this.sent = [];
    this.kind = /scanner\/worker\.js$/.test(this.url) ? "scan" : "engine";
    if (this.kind === "scan") { FakeWorker.scan = this; setTimeout(() => this.onmessage && this.onmessage({ data: { type: "ready" } }), 0); }
    else FakeWorker.engine = this;
  }
  postMessage(m) {
    this.sent.push(m);
    if (this.kind === "engine") queueMicrotask(() => { if (m === "uci") this.onmessage({ data: "uciok" }); if (m === "isready") this.onmessage({ data: "readyok" }); });
    else if (m && m.type === "scan") setTimeout(() => { const res = nextResult(m); this.onmessage({ data: { type: "result", id: m.id, result: res } }); }, 5);
    else if (m && m.type === "locate") setTimeout(() => { this.onmessage({ data: { type: "result", id: m.id, result: nextLocate(m) } }); }, 5);
  }
  terminate() {}
}
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
const AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR";
const AFTER_E5 = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR";
const read = (placement, over = {}) => ({
  grid: core.placementToGrid(placement), bottom: "white", bottomConfidence: 0.99, orientationUnsure: false, placement,
  confidence: 0.99, squareConfidence: Array(64).fill(0.99), legalityChanges: 0, pieces: placement.replace(/[^a-z]/gi, "").length,
  corners: [[320, 90], [960, 90], [960, 630], [320, 630]], imageSize: [1280, 720], ms: { locate: 1, read: 1 }, ...over,
});
let nextResult = () => read(START);
let nextLocate = () => ({ boards: [], imageSize: [1280, 720] });
const store = {};
const listeners = [];
let manifest = { version: "2.0.0", update_url: "https://clients2.google.com/service/update2/crx" }; // a store install
const sentToBg = [];
globalThis.chrome = {
  runtime: { getManifest: () => manifest, sendMessage: (m) => sentToBg.push(m) },
  storage: { local: { get: async (k) => (k in store ? { [k]: store[k] } : {}), set: async (o) => Object.assign(store, o), remove: async (k) => { delete store[k]; } }, onChanged: { addListener: (fn) => listeners.push(fn) } },
};
const storageChange = (o) => { Object.assign(store, o); const ch = {}; for (const [k, v] of Object.entries(o)) ch[k] = { newValue: v }; listeners.forEach((fn) => fn(ch, "local")); };
Object.assign(globalThis, { window: w, document: w.document, parent: { postMessage: (m) => posted.push(m) }, Worker: FakeWorker });
globalThis.ResizeObserver = class { observe() {} };
Object.defineProperty(globalThis, "navigator", { value: { deviceMemory: 8, hardwareConcurrency: 8, clipboard: { writeText: async () => {} } }, configurable: true, writable: true });
w.open = () => null;
const $ = (id) => w.document.getElementById(id);
const reply = (data) => w.dispatchEvent(new w.MessageEvent("message", { data }));
const last = (type) => posted.filter((m) => m.type === type).at(-1);
const count = (type) => posted.filter((m) => m.type === type).length;
const fenNow = () => $("fen").value;
const idle = () => !$("snap").classList.contains("busy");
const blob = () => new w.Blob([new Uint8Array([255, 216, 255])], { type: "image/jpeg" });
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();

await import(`file://${SRC}/panel.js?t=${Date.now()}`);
await sleep(60);
check("the panel says hello so the host tells it about the page", posted.some((m) => m.type === "hello"));
check("free plan by default, with today's free minutes of Follow video shown", /Free · 10 min of Follow left today/.test($("planText").textContent) && !$("planBtn").hidden, $("planText").textContent);

console.log("3a. fair play lock");
const stopsBefore = FakeWorker.engine.sent.filter((m) => m === "stop").length;
FakeWorker.engine.onmessage({ data: "info depth 12 multipv 1 score cp 40 pv e2e4 e7e5" });
await sleep(40);
check("(analysis was showing)", $("bestMove").textContent === "e4");
reply({ type: "page", ...fp("https://www.chess.com/game/live/123456"), board: true, video: false });
await sleep(20);
check("a live game locks the panel: lock card with the reason", w.document.body.classList.contains("locked") && !$("lock").hidden && $("lockText").textContent === "Analysis resumes after the game." && $("lockTitle").textContent === "Game in progress");
check("the engine stops and no best move, arrow or line is left on screen", FakeWorker.engine.sent.filter((m) => m === "stop").length > stopsBefore && $("bestMove").textContent === "—" && $("arrows").innerHTML === "" && $("lines").innerHTML === "");
check("every way to read or analyse is disabled", ["snap", "editBtn", "pictureBtn", "auto", "fen", "go", "undo", "redo"].every((id) => $(id).disabled));
reply({ type: "view", bar: true });
check("the eval bar says it is off and shows no number", last("eval").state === "locked" && last("eval").pct === null && /Off during the game/.test(last("eval").text));
reply({ type: "view", bar: false });
const asksBefore = count("snapshot") + count("capture") + count("videoFrame");
$("snap").onclick({});
await sleep(20);
check("Snapshot does nothing while locked (no read is even asked for)", count("snapshot") + count("capture") + count("videoFrame") === asksBefore);
$("auto").checked = true; $("auto").onchange();
check("Follow cannot be switched on", !$("auto").checked);
const posBefore = fenNow();
$("board").getBoundingClientRect = () => ({ left: 0, top: 0, right: 320, bottom: 320, width: 320, height: 320 });
$("board").setPointerCapture = () => {};
$("board").dispatchEvent(new w.MouseEvent("pointerdown", { clientX: 180, clientY: 260, button: 0, bubbles: true }));
$("board").dispatchEvent(new w.MouseEvent("pointerup", { clientX: 180, clientY: 180, button: 0, bubbles: true }));
check("no moves can be tried on the board either", fenNow() === posBefore);
const posCount = FakeWorker.engine.sent.filter((m) => String(m).startsWith("position")).length;
reply({ type: "page", site: "chesscom", locked: false, board: true, video: false });
await sleep(30);
check("when the game ends the panel unlocks by itself and says so", !w.document.body.classList.contains("locked") && $("lock").hidden && /game is over/.test($("status").textContent) && !$("snap").disabled);
check("and analysis resumes", FakeWorker.engine.sent.filter((m) => String(m).startsWith("position")).length > posCount);
reply({ type: "page", ...fp(tournaments) });
check("paused in the lobby with no Snapshot or Follow", !$("lock").hidden && $("lockTitle").textContent === "Analysis paused" &&
  $("lockText").textContent === "Open a finished game to review it." && $("snap").disabled && $("auto").disabled);
reply({ type: "page", ...fp(tournaments, "", { mode: "playing" }) });
check("when a game starts the message updates without lifting the lock", $("lockTitle").textContent === "Game in progress" && $("snap").disabled);
reply({ type: "page", ...fp(tournaments) });
reply({ type: "page", ...fp("https://www.chess.com/analysis"), board: true });
check("leaving the lobby does not announce a game result", $("lock").hidden && !$("snap").disabled && $("status").textContent === "");
$("snap").onclick({});
await sleep(10);
reply({ type: "snapshot", id: last("snapshot").id, fen: null, locked: true, reason: "A game is being played on this tab." });
await sleep(20);
check("a refused read (the host found a live game) locks the panel too", w.document.body.classList.contains("locked") && idle());
reply({ type: "page", site: null, locked: false, board: false, video: false });
await sleep(20);

console.log("3b. free plan limits");
store.scanQuota = { day: today, used: 500 };
const capsBefore = count("capture");
$("snap").onclick({ shiftKey: true });
await waitFor(() => count("capture") === capsBefore + 1);
check("picture scans are unlimited on the free plan (like other scanners; they cost nothing, it all runs here)", count("capture") === capsBefore + 1 && !w.document.body.classList.contains("upsell"));
nextResult = () => read(START);
reply({ type: "captured", id: last("capture").id, ok: true, dataUrl: "data:image/png;base64,iVBORw0KGgo=" });
await waitFor(idle);
await sleep(20);
check("and the plan line does not count them", /Free · 10 min of Follow left today/.test($("planText").textContent), $("planText").textContent);
const plan = await import(`file://${SRC}/plan.js`);
{
  const { FREE_LIMITS: free, PREMIUM_LIMITS: paid, THEMES } = plan;
  const themes = Object.values(THEMES);
  const table = $("upsell").querySelector("table");
  const row = (label) => [...table.tBodies[0].rows].find(r => r.cells[0].textContent === label);
  const values = (label) => [...row(label).cells].slice(1).map(c => c.textContent).join("|");
  check("the plan comparison has column and row headers", table.querySelectorAll('th[scope="col"]').length === 3 && table.querySelectorAll('th[scope="row"]').length === 4);
  check("the comparison matches the Follow allowance and analysis limits",
    values("Video Follow") === `${free.followMinutes} min/day|Unlimited` && paid.followMinutes === Infinity &&
    values("Max depth") === `${free.maxDepth}|${paid.maxDepth}` && values("Analysis lines") === `${free.maxLines}|${paid.maxLines}`);
  check("the comparison counts the included board themes", values("Board themes") === `${themes.filter(t => t.free).length}|${themes.length}`);
}
store.followQuota = { day: today, used: 0 };
check("the free plan follows videos for 10 minutes a day", (await plan.followLeft(false)) === 600000);
check("time spent following is counted and kept", (await plan.useFollow(false, 90000)) === 510000 && store.followQuota.used === 90000);
check("Premium follows without a limit", (await plan.followLeft(true)) === Infinity);
store.followQuota = { day: "2001-01-01", used: 600000 };
check("a new day brings the free minutes back", (await plan.followLeft(false)) === 600000);
$("multipv").value = "5"; $("multipv").onchange();
check("5 lines on the free plan: back to 3, and Premium is explained", $("multipv").value === "3" && w.document.body.classList.contains("upsell") && /depth 20 with 3 lines/.test($("upsellWhy").textContent));
check("the sheet shows the limit that triggered it", !$("upsellWhy").hidden);
$("upsellClose").click();
$("depthMax").value = "26"; $("depthMax").onchange();
check("depth 26 on the free plan: capped at 20", $("depthMax").value === "20" && w.document.body.classList.contains("upsell"));
w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
check("Esc closes the Premium sheet", !w.document.body.classList.contains("upsell"));
check("the engine never searches past the free limits", FakeWorker.engine.sent.filter((m) => /^go depth/.test(String(m))).every((m) => +String(m).split(" ")[2] <= 20) && FakeWorker.engine.sent.filter((m) => /MultiPV/.test(String(m))).every((m) => +String(m).split(" ").at(-1) <= 3));
reply({ type: "page", site: null, locked: false, board: false, video: true });
await sleep(10);
check("on a video page the Follow chip offers to follow the video ", $("followLabel").textContent === "Follow video" && w.document.body.classList.contains("can-follow"));
store.followQuota = { day: today, used: 600000 };
$("auto").checked = true; $("auto").onchange();
await waitFor(() => w.document.body.classList.contains("upsell"));
check("when today's free minutes are used, Follow video opens the Premium sheet instead", !$("auto").checked && w.document.body.classList.contains("upsell") && /today's 10 free minutes/.test($("upsellWhy").textContent), $("upsellWhy").textContent);
$("upsellClose").click();
store.followQuota = { day: today, used: 0 };
const vfFree = count("videoFrame");
$("auto").checked = true; $("auto").onchange();
await waitFor(() => count("videoFrame") > vfFree);
check("with minutes left, the free plan follows the video (it starts by reading the frame)", count("videoFrame") === vfFree + 1 && !w.document.body.classList.contains("upsell"));
reply({ type: "videoFrame", id: last("videoFrame").id, ok: false, error: "No video" });
await sleep(30);
check("(the video's picture cannot be had: it stops and says so)", !$("auto").checked && /could not be read/.test($("noteText").textContent), $("noteText").textContent);
$("planBtn").click();
check("opening Premium from More clears the previous limit message", $("upsellWhy").hidden && !$("upsellWhy").textContent);
$("upsellGo").click();
check("Get Premium opens the options page at the Premium section", sentToBg.some((m) => m.type === "openOptions" && m.section === "premium") && !w.document.body.classList.contains("upsell"));
$("settingsBtn").click();
check("the gear opens the settings page", sentToBg.filter((m) => m.type === "openOptions").length === 2);

console.log("3c. Premium");
storageChange({ license: { status: "dev" } });
await sleep(30);
check("a developer licence does nothing in a store install", !/Premium/.test($("planText").textContent));
manifest = { version: "2.0.0" }; // unpacked copy
storageChange({ license: { status: "dev" } });
await sleep(30);
check("in an unpacked copy it turns Premium on, live", $("planText").textContent === "★ Premium" && $("planBtn").hidden && $("followLabel").textContent === "Follow video");
check("Premium lifts the depth cap to 30 and allows 5 lines", $("depthMax").max === "30" && (() => { $("multipv").value = "5"; $("multipv").onchange(); return $("multipv").value === "5" && !w.document.body.classList.contains("upsell"); })());
storageChange({ boardTheme: "purple" });
check("Premium board colours apply", w.document.documentElement.style.getPropertyValue("--sq-dark") === "#8d78b5");

console.log("3d. Follow a video");
nextResult = () => read(START);
$("auto").checked = true; $("auto").onchange();
await waitFor(() => count("videoFrame") > 0);
check("Follow video first reads the current frame of the video", !!last("videoFrame") && typeof last("videoFrame").id === "number");
reply({ type: "videoFrame", id: last("videoFrame").id, ok: true, blob: blob(), size: [1280, 720] });
await waitFor(() => count("followStart") > 0);
const start = last("followStart");
check("then tells the host where the board is in the video (fractions of the frame)", start && start.board.map((v) => v.toFixed(3)).join() === "0.250,0.125,0.750,0.875", JSON.stringify(start));
check("the position from the video is on the board and Follow stays on", fenNow().startsWith(START + " w") && $("auto").checked);
check("the button says Following, and a clean read needs no note", $("followLabel").textContent === "Following" && $("scanNote").hidden);
const scans = () => FakeWorker.scan.sent.filter((m) => m.type === "scan");
nextResult = () => read(AFTER_E4);
const doneBefore = count("followDone");
reply({ type: "followFrame", blob: blob(), size: [600, 600], box: [0.05, 0.05, 0.95, 0.95] });
await waitFor(() => count("followDone") > doneBefore);
await sleep(20);
check("a changed frame is read with the board's known place (no searching: faster)", JSON.stringify(scans().at(-1).opts.box) === "[30,30,570,570]", JSON.stringify(scans().at(-1).opts));
check("one legal move away: the move is played, so the turn is right", fenNow().startsWith(AFTER_E4 + " b") && /video: e4/.test($("status").textContent), fenNow() + " | " + $("status").textContent);
check("the move is highlighted like a move on the panel", [...w.document.querySelectorAll("#board .sq.last")].map((e) => e.dataset.sq).sort().join() === "e2,e4");
check("after a sharp read the host is told how long the computer should rest (half the read time)", typeof last("followDone").gap === "number" && last("followDone").gap >= 0 && last("followDone").gap <= 2000);
nextResult = () => read(AFTER_E5);
reply({ type: "followFrame", blob: blob(), size: [600, 600], box: [0.05, 0.05, 0.95, 0.95] });
await waitFor(() => fenNow().startsWith(AFTER_E5));
check("and the next one", fenNow().startsWith(AFTER_E5 + " w"));
nextResult = () => read(AFTER_E5);
const fenSame = fenNow();
reply({ type: "followFrame", blob: blob(), size: [600, 600], box: [0.05, 0.05, 0.95, 0.95] });
await sleep(60);
check("a frame that changed but shows the same position (an arrow drawn, a highlight) changes nothing", fenNow() === fenSame);
$("undo").click();
check("← steps back through the moves the video played", fenNow().startsWith(AFTER_E4 + " b"));
$("redo").click();
nextResult = () => read("8/8/8/8/8/8/8/8", { pieces: 0, confidence: 0.3 });
const vfBefore = count("videoFrame");
for (let i = 0; i < 3; i++) { reply({ type: "followFrame", blob: blob(), size: [600, 600], box: [0.05, 0.05, 0.95, 0.95] }); await sleep(40); }
await waitFor(() => count("videoFrame") > vfBefore);
check("after three bad reads it looks for the board in the whole frame again", count("videoFrame") === vfBefore + 1);
nextResult = () => read(AFTER_E5, { corners: [[100, 100], [500, 100], [500, 500], [100, 500]] });
const startsBefore = count("followStart");
reply({ type: "videoFrame", id: last("videoFrame").id, ok: true, blob: blob(), size: [1280, 720] });
await waitFor(() => count("followStart") > startsBefore);
check("and follows the board at its new place", last("followStart").board.map((v) => v.toFixed(3)).join() === "0.078,0.139,0.391,0.694", JSON.stringify(last("followStart")));
check("the position did not jump on a bad read", fenNow().startsWith(AFTER_E5));

console.log("3e. Follow a video, the quick way (a thumbnail instead of a sharp read)");
{
  const set = loadSet("P1_start__A_cburnett_brown.png");
  const BOX = [TRUE_BOX.x / REGION, TRUE_BOX.y / REGION, (TRUE_BOX.x + TRUE_BOX.w) / REGION, (TRUE_BOX.y + TRUE_BOX.h) / REGION];
  const g = new Chess(fenNow());
  const pl = () => g.fen().split(" ")[0];
  const tiles = (opts = {}) => ({ type: "followTiles", seq: 1, px: thumbOf(set, pl(), opts), size: REGION });
  const sharp = (opts = {}) => ({ type: "followFrame", blob: blob(), size: [600, 600], box: BOX, px: thumbOf(set, pl(), opts), pxSize: REGION });
  // a sharp read gives the panel the thumbnail of a known position to compare with
  nextResult = () => read(pl());
  const d0 = count("followDone");
  reply(sharp({ seed: 1 }));
  await waitFor(() => count("followDone") > d0);
  await sleep(20);
  const T = w.__panel.track;
  check("a sharp read leaves the panel a thumbnail of the known position, with the board lined up in it", !!T.ref && !!T.box && Math.abs(T.box.x - TRUE_BOX.x) <= 2 && Math.abs(T.box.w - TRUE_BOX.w) <= 2, JSON.stringify(T.box));
  const scansAt = scans().length, grabsAt = count("followGrab");
  let m = g.move("Nf3");
  const t0 = performance.now();
  reply(tiles({ highlight: [m.from, m.to], seed: 2 }));
  const ms = performance.now() - t0;
  check(`a move in the thumbnail is played at once, without the neural reader (${ms.toFixed(0)} ms)`, fenNow().startsWith(pl() + " b") && /video: Nf3/.test($("status").textContent) && scans().length === scansAt && count("followGrab") === grabsAt, fenNow() + " | " + $("status").textContent);
  const g1 = count("followGrab");
  reply(tiles({ highlight: [m.from, m.to], arrows: [["c7", "c5"]], seed: 3 }));
  await sleep(10);
  check("an arrow drawn over the board changes nothing (at most a sharp look is asked for)", fenNow().startsWith(pl() + " b") && count("followGrab") <= g1 + 1);
  if (count("followGrab") > g1) { // answer it: by then the arrow is gone, the reader sees the same position
    nextResult = () => read(pl());
    const dd = count("followDone");
    reply(sharp({ highlight: [m.from, m.to], seed: 3 }));
    await waitFor(() => count("followDone") > dd);
    await sleep(20);
  }
  m = g.move("Nc6");
  const afterNc6 = pl();
  const m2 = g.move("Bb5");
  reply(tiles({ highlight: [m2.from, m2.to], seed: 4 }));
  check("two moves between two looks are both played, in order", fenNow().startsWith(pl() + " b") && /video: Nc6 Bb5/.test($("status").textContent), $("status").textContent);
  $("undo").click();
  check("and ← steps back through each of them", fenNow().startsWith(afterNc6 + " w"), fenNow());
  const beforeA6 = g.fen();
  m = g.move("a6");
  reply(tiles({ highlight: [m.from, m.to], seed: 5 }));
  check("while you look back, a new move from the video does not move the board", !fenNow().startsWith(pl()) && /Press → to catch up/.test($("status").textContent), $("status").textContent);
  $("redo").click();
  $("redo").click();
  check("→ then reaches the moves the video played meanwhile", fenNow().startsWith(pl() + " w"), fenNow());
  // in the next quiet moment the reader checks the quick look
  const grabs = count("followGrab");
  await waitFor(() => count("followGrab") > grabs, 4000);
  check("after a quiet moment the panel asks for one sharp picture to make sure (later while the checks keep agreeing)", count("followGrab") === grabs + 1 && w.__panel.track.trust === 1, String(w.__panel.track.trust));
  // the reader sees something else than the quick look thought: the quick moves are taken back and replaced
  const wrong = new Chess(beforeA6); wrong.move("a5"); // the video really played ...a5, not ...a6
  nextResult = () => read(wrong.fen().split(" ")[0]);
  const d1 = count("followDone");
  reply({ type: "followFrame", blob: blob(), size: [600, 600], box: BOX, px: thumbOf(set, wrong.fen().split(" ")[0], { seed: 6 }), pxSize: REGION });
  await waitFor(() => count("followDone") > d1);
  await sleep(20);
  check("a quick move the reader does not confirm is corrected (…a6 becomes …a5)", fenNow().startsWith(wrong.fen().split(" ")[0] + " w") && /a5/.test($("status").textContent), fenNow() + " | " + $("status").textContent);
  $("undo").click();
  check("and the move list has the right move: one step back is the position before it", fenNow().startsWith(beforeA6.split(" ")[0] + " b"), fenNow());
  $("redo").click();
  g.load(wrong.fen());
  // something the quick look cannot explain goes to the reader
  const grabs2 = count("followGrab");
  const other = new Chess(); for (const x of ["d4", "d5", "c4"]) other.move(x);
  reply({ type: "followTiles", seq: 9, px: thumbOf(set, other.fen().split(" ")[0], { seed: 7 }), size: REGION });
  check("a picture the quick look cannot explain (a cut to another game) asks for a sharp read", count("followGrab") === grabs2 + 1);
  nextResult = () => read(other.fen().split(" ")[0]);
  const d2 = count("followDone");
  reply({ type: "followFrame", blob: blob(), size: [600, 600], box: BOX, px: thumbOf(set, other.fen().split(" ")[0], { seed: 8 }), pxSize: REGION });
  await waitFor(() => count("followDone") > d2);
  await sleep(20);
  check("and the reader's position is taken as a new start", fenNow().startsWith(other.fen().split(" ")[0]), fenNow());
  // the video steps back a move: the board steps back too, instead of 'playing' the piece back
  const back = new Chess(other.fen()); back.undo();
  nextResult = () => read(back.fen().split(" ")[0]);
  const d3 = count("followDone");
  reply({ type: "followFrame", blob: blob(), size: [600, 600], box: BOX, px: thumbOf(set, back.fen().split(" ")[0], { seed: 9 }), pxSize: REGION });
  await waitFor(() => count("followDone") > d3);
  await sleep(20);
  check("when the video goes back a move, so does the board (→ goes forward again)", /video: back/.test($("status").textContent) || fenNow().startsWith(back.fen().split(" ")[0]), $("status").textContent + " " + fenNow());
}

console.log("3f. Follow a broadcast: the board comes and goes");
{
  const set = loadSet("P1_start__A_cburnett_brown.png");
  const BOX = [TRUE_BOX.x / REGION, TRUE_BOX.y / REGION, (TRUE_BOX.x + TRUE_BOX.w) / REGION, (TRUE_BOX.y + TRUE_BOX.h) / REGION];
  const K = 600 / REGION, x0 = TRUE_BOX.x * K, x1 = (TRUE_BOX.x + TRUE_BOX.w) * K;
  const EMPTY = "8/8/8/8/8/8/8/8";
  // what the reader answers for a board it found by its grid, in a sharp 600 px picture of the watched area
  const seen = (placement, over = {}) => read(placement, { found: "grid", corners: [[x0, x0], [x1, x0], [x1, x1], [x0, x1]], imageSize: [600, 600], boards: [[x0, x0, x1, x1]], ...over });
  const gone = () => read(EMPTY, { found: "none", pieces: 0, confidence: 0, corners: null, boards: [], imageSize: [600, 600] });
  const F = w.__panel.follow, T = w.__panel.track;
  const regionOf = (b) => { const bw = b[2] - b[0], bh = b[3] - b[1]; return [Math.max(0, b[0] - bw * 0.06), Math.max(0, b[1] - bh * 0.06), Math.min(1, b[2] + bw * 0.06), Math.min(1, b[3] + bh * 0.06)]; };
  const sharp = async (placement, result, opts = {}) => {
    nextResult = () => result;
    const d = count("followDone");
    reply({ type: "followFrame", blob: blob(), size: [600, 600], box: BOX, region: regionOf(F.board), px: thumbOf(set, placement, opts), pxSize: REGION });
    await waitFor(() => count("followDone") > d);
    await sleep(20);
  };
  const tilesOf = (placement, opts = {}) => reply({ type: "followTiles", seq: 1, px: thumbOf(set, placement, opts), size: REGION });
  const locates = () => FakeWorker.scan.sent.filter((m) => m.type === "locate");
  const chips = () => [...$("moves").querySelectorAll("button.mv")];

  $("auto").checked = false; $("auto").onchange();
  check("with Follow off there is no Follow strip", $("live").hidden);
  nextResult = () => read(START, { found: "grid", boards: [[320, 90, 960, 630]] });
  const vf0 = count("videoFrame"), fs0 = count("followStart");
  $("auto").checked = true; $("auto").onchange();
  check("while the board is being found, the strip says so", !$("live").hidden && /Finding the board/.test($("liveText").textContent) && $("live").classList.contains("busy"));
  await waitFor(() => count("videoFrame") > vf0);
  check("switching Follow off and on always looks at the video afresh (never at an old place)", count("videoFrame") === vf0 + 1);
  reply({ type: "videoFrame", id: last("videoFrame").id, ok: true, blob: blob(), size: [1280, 720] });
  await waitFor(() => count("followStart") > fs0);
  check("the host is asked to outline the board that is followed", last("followStart").mark === true && last("followStart").board.map((v) => v.toFixed(3)).join() === "0.250,0.125,0.750,0.875");
  check("the strip says Live and the button says Following", $("live").classList.contains("ok") && /Live/.test($("liveText").textContent) && $("followLabel").textContent === "Following", $("liveText").textContent + " | " + $("noteText").textContent);
  check("there is no move list before a move is played", $("moves").hidden && fenNow().startsWith(START + " w"));

  await sharp(START, seen(START), { seed: 11 });
  check("a board found by its grid is only ever read where the grid is", scans().at(-1).opts.gridOnly === true && JSON.stringify(scans().at(-1).opts.box.map(Math.round)) === JSON.stringify([x0, x0, x1, x1].map(Math.round)));
  check("the thumbnail grid is taken from the board's own grid, exactly", !!T.box && Math.abs(T.box.x - TRUE_BOX.x) < 0.01 && Math.abs(T.box.w - TRUE_BOX.w) < 0.01, JSON.stringify(T.box));

  const g = new Chess();
  const pl = () => g.fen().split(" ")[0];
  for (const [i, san] of ["e4", "e5", "Nf3"].entries()) { const m = g.move(san); tilesOf(pl(), { highlight: [m.from, m.to], seed: 20 + i }); }
  check("moves seen in the thumbnails are played", fenNow().startsWith(pl() + " b"), fenNow());
  check("the move list shows them, numbered, with the move on the board marked", !$("moves").hidden && chips().map((b) => b.textContent).join(" ") === "Start e4 e5 Nf3" && [...$("moves").querySelectorAll(".no")].map((e) => e.textContent).join(" ") === "1. 2." && $("moves").querySelector(".mv.on").textContent === "Nf3", $("moves").textContent);
  chips()[1].click();
  check("clicking a move in the list goes to it", fenNow().startsWith(AFTER_E4 + " b") && $("moves").querySelector(".mv.on").textContent === "e4", fenNow());
  check("the strip says how far behind the video the board is, and offers to catch up", $("live").classList.contains("behind") && /2 moves behind/.test($("liveText").textContent) && !$("liveCatch").hidden, $("liveText").textContent);
  check("the video's own position is marked in the list", $("moves").querySelector(".mv.live") && $("moves").querySelector(".mv.live").textContent === "Nf3");
  const m4 = g.move("Nc6");
  tilesOf(pl(), { highlight: [m4.from, m4.to], seed: 24 });
  check("a move the video plays meanwhile is added to the list, not to the board", fenNow().startsWith(AFTER_E4 + " b") && chips().map((b) => b.textContent).join(" ") === "Start e4 e5 Nf3 Nc6" && /3 moves behind/.test($("liveText").textContent), $("moves").textContent + " | " + $("liveText").textContent);
  $("liveCatch").click();
  check("Catch up goes to what the video shows now", fenNow().startsWith(pl() + " w") && /Live/.test($("liveText").textContent) && $("liveCatch").hidden && !$("moves").querySelector(".mv.live"), fenNow());
  chips()[0].click();
  check("Start goes back to the first position", fenNow().startsWith(START + " w"));
  $("liveCatch").click();

  // the reader is sure Black is at the bottom, but the picture shows the very position the game is at
  const fenA = fenNow();
  await sharp(pl(), seen(pl(), { bottom: "black", bottomConfidence: 0.98 }), { seed: 30 });
  check("a game does not turn around between two moves: a reader that suddenly sees it the other way up is not believed", fenNow() === fenA && T.black === false, fenNow());

  // the video cuts to a camera view
  const camera = new Uint8ClampedArray(REGION * REGION * 3);
  for (let i = 0; i < REGION * REGION; i++) { const v = 90 + 60 * Math.sin(i / 97) + 40 * Math.sin((i % REGION) / 11); camera[3 * i] = v; camera[3 * i + 1] = v * 0.8; camera[3 * i + 2] = v * 0.6; }
  const stops0 = count("followStop"), vf1 = count("videoFrame"), scans0 = scans().length, grabs0 = count("followGrab");
  reply({ type: "followTiles", seq: 2, px: camera, size: REGION });
  check("a thumbnail with no board in it means the video cut away: no move is guessed, nothing is read", fenNow() === fenA && count("followGrab") === grabs0 && scans().length === scans0);
  check("the host stops watching that place and the strip says it is looking for the board", count("followStop") === stops0 + 1 && F.state === "seek" && $("live").classList.contains("wait") && $("liveText").textContent === "Looking for a board…", $("liveText").textContent);
  await waitFor(() => count("videoFrame") > vf1, 1500);
  check("the whole picture is then looked at, in a smaller size", last("videoFrame").maxEdge === 1280);
  const l0 = locates().length;
  nextLocate = () => ({ boards: [], imageSize: [1280, 720] });
  reply({ type: "videoFrame", id: last("videoFrame").id, ok: true, blob: blob(), size: [1280, 720] });
  await waitFor(() => locates().length > l0);
  await sleep(20);
  check("only the board finder runs on it, not the reader", scans().length === scans0 && F.state === "seek");
  check("one search row offers manual selection from the current frame", !$("liveSelect").hidden && !$("liveDismiss").hidden && $("scanNote").hidden && !!w.__panel.seek.frame);
  $("liveDismiss").click();
  check("dismissing the row releases the frame and leaves Follow running", $("live").hidden && !w.__panel.seek.frame && $("auto").checked && F.state === "seek");
  await waitFor(() => count("videoFrame") > vf1 + 1, 2500);
  check("it looks again about a second later, for as long as it takes", count("videoFrame") === vf1 + 2);
  nextLocate = () => ({ boards: [{ box: [100, 100, 500, 500], corners: 49, squares: 64, filled: 30 }], imageSize: [1280, 720] });
  const fs1 = count("followStart");
  reply({ type: "videoFrame", id: last("videoFrame").id, ok: true, blob: blob(), size: [1280, 720] });
  await waitFor(() => count("followStart") > fs1);
  check("when a board is on screen again (here at a new place) it is followed there", last("followStart").board.map((v) => v.toFixed(3)).join() === "0.078,0.139,0.391,0.694" && F.state === "watch" && /Live/.test($("liveText").textContent), JSON.stringify(last("followStart")));
  check("the position was kept all the while", fenNow() === fenA);
  check("finding the board resets dismissal and clears the search actions", !w.__panel.seek.dismissed && $("liveSelect").hidden && $("liveDismiss").hidden);
  g.move("Bb5"); g.move("a6");
  await sharp(pl(), seen(pl()), { seed: 31 });
  check("the moves played while the board was off screen are filled in", fenNow().startsWith(pl() + " w") && /video: Bb5 a6/.test($("status").textContent) && chips().map((b) => b.textContent).join(" ") === "Start e4 e5 Nf3 Nc6 Bb5 a6", $("status").textContent);

  // a sharp picture in which the board is not where it was
  const stops1 = count("followStop"), fenB = fenNow();
  await sharp(pl(), gone(), { seed: 32 });
  check("a sharp picture with no board at its place also starts the search (and changes nothing)", F.state === "seek" && count("followStop") === stops1 + 1 && fenNow() === fenB);
  await waitFor(() => count("videoFrame") > vf1 + 2, 1500);
  nextLocate = () => ({ boards: [{ box: [100, 100, 500, 500], corners: 49, squares: 64, filled: 0 }], imageSize: [1280, 720] });
  const fs2 = count("followStart");
  reply({ type: "videoFrame", id: last("videoFrame").id, ok: true, blob: blob(), size: [1280, 720] });
  await waitFor(() => count("followStart") > fs2);

  // the board is back, but empty: the next game has not started
  const stops2 = count("followStop");
  await sharp(EMPTY, seen(EMPTY, { pieces: 0 }), { seed: 33 });
  check("an empty board: the strip says it is waiting for the game, the last position stays", F.state === "empty" && /waiting for the game/.test($("liveText").textContent) && fenNow() === fenB && count("followStop") === stops2, $("liveText").textContent);
  const grabs1 = count("followGrab");
  tilesOf(EMPTY, { seed: 34 });
  check("while the board stays empty nothing is read", count("followGrab") === grabs1);
  tilesOf(START, { seed: 35 });
  check("when pieces appear, a sharp picture is asked for", count("followGrab") === grabs1 + 1);
  await sharp(START, seen(START, { start: true }), { seed: 36 });
  check("the starting position on the video is a new game: the old moves are gone", fenNow().startsWith(START + " w") && /new game/.test($("status").textContent) && $("moves").hidden && F.state === "watch", $("status").textContent);
  $("undo").click();
  check("and ← has nothing to go back to", fenNow().startsWith(START + " w"));

  // a broadcast with two boards
  $("auto").checked = false; $("auto").onchange();
  nextResult = () => read(START, { found: "grid", boards: [[320, 90, 960, 630], [1000, 100, 1200, 300]] });
  const vf2 = count("videoFrame"), fs3 = count("followStart");
  $("auto").checked = true; $("auto").onchange();
  await waitFor(() => count("videoFrame") > vf2);
  reply({ type: "videoFrame", id: last("videoFrame").id, ok: true, blob: blob(), size: [1280, 720] });
  await waitFor(() => count("followStart") > fs3);
  check("when the video shows two boards, Next board sits beside the current index", !$("liveNext").hidden && $("liveText").textContent === "Live · Board 1 of 2");
  await sharp(START, seen(START), { seed: 40 });
  const g2 = new Chess(); const mm = g2.move("d4");
  tilesOf(g2.fen().split(" ")[0], { highlight: [mm.from, mm.to], seed: 41 });
  check("(a move is played on the first board)", /video: d4/.test($("status").textContent));
  $("liveNext").click();
  check("Next board updates the target and index at once, without a second message", last("followStart").board.map((v) => v.toFixed(3)).join() === "0.781,0.139,0.938,0.417" && $("liveText").textContent === "Live · Board 2 of 2" && !$("status").textContent, JSON.stringify(last("followStart").board));
  await sharp(AFTER_E5, seen(AFTER_E5), { seed: 42 });
  check("what it shows starts a new list of moves (the other game's moves are not mixed in)", fenNow().startsWith(AFTER_E5) && $("moves").hidden, fenNow() + " | " + $("moves").textContent);
  check("the board number survives the first new position", $("liveText").textContent === "Live · Board 2 of 2");
  $("undo").click();
  check("...so ← does not step into the other game", fenNow().startsWith(AFTER_E5));

  // a read with a piece gone and no moves that lead to it: it is in the player's hand, for as long as they think
  {
    const fen0 = fenNow(), grabs = count("followGrab");
    const odd = AFTER_E5.replace("RNBQKBNR", "RNBQKB1R"); // the knight on g1 is missing
    await sharp(odd, seen(odd), { seed: 31 });
    check("a piece that vanished is in someone's hand: the position stays, and nothing more is asked", fenNow() === fen0 && count("followGrab") === grabs, fenNow());
    await sharp(AFTER_E5, seen(AFTER_E5), { seed: 32 });
    check("and when it is back, nothing has happened", fenNow() === fen0 && T.doubt === null);
    await sharp(odd, seen(odd), { seed: 33 });
    await sharp(odd, seen(odd), { seed: 33 });
    check("seen again, it still is", fenNow() === fen0, fenNow());
    T.heldAt -= 31000; // half a minute later
    await sharp(odd, seen(odd), { seed: 33 });
    check("gone for half a minute: a second look is asked for", fenNow() === fen0 && T.doubt === odd, fenNow());
    await sharp(odd, seen(odd, { moved: { from: [6, 4], to: [4, 4], white: true } }), { seed: 34 });
    check("and then it is taken, with the side to move from the last-move squares", fenNow().startsWith(odd + " b") && [...w.document.querySelectorAll("#board .sq.last")].map((e) => e.dataset.sq).sort().join() === "e2,e4", fenNow());
    await sharp(odd, seen(odd), { seed: 35 });
    const other = "r2q1rk1/pp2bppp/2n1pn2/3p4/3P4/2NBPN2/PP3PPP/R2Q1RK1";
    const g1 = count("followGrab");
    await sharp(other, seen(other), { seed: 36 });
    check("another game altogether is taken at once", fenNow().startsWith(other + " w") && count("followGrab") === g1, fenNow());
    await sharp(other, seen(other, { moved: { from: [7, 5], to: [5, 3], white: true } }), { seed: 37 });
    check("a side to move that was a guess is put right as soon as the picture shows the last move", fenNow().startsWith(other + " b"), fenNow());
    await sharp(AFTER_E5, seen(AFTER_E5), { seed: 38 }); // back to the first game
  }

  // a stream that buffers for a moment
  reply({ type: "page", site: null, locked: false, board: false, video: false });
  await sleep(20);
  check("a video with no picture for a moment (buffering) does not end Follow", $("auto").checked && F.mode === "video");
  reply({ type: "page", site: null, locked: false, board: false, video: true });
  await sleep(10);
}

reply({ type: "followError", error: "This video does not let other programs read its picture." });
await sleep(10);
check("a video that forbids reading stops Follow with an explanation", !$("auto").checked && /does not let/.test($("noteText").textContent) && last("followStop"));
$("auto").checked = true; $("auto").onchange();
await sleep(10);
const stopsAt = count("followStop");
const board = $("board");
board.dispatchEvent(new w.MouseEvent("pointerdown", { clientX: 20 + 6 * 40, clientY: 20 + 7 * 40, button: 0, bubbles: true })); // g1
board.dispatchEvent(new w.MouseEvent("pointerup", { clientX: 20 + 5 * 40, clientY: 20 + 5 * 40, button: 0, bubbles: true })); // f3
check("playing your own move stops Follow so the video does not overwrite it", !$("auto").checked && count("followStop") === stopsAt + 1 && /Follow paused/.test($("status").textContent), $("status").textContent);
reply({ type: "shown", visible: false });
const stopsHidden = FakeWorker.engine.sent.filter((m) => m === "stop").length;
check("hiding the panel stops the engine", stopsHidden > 0);
const posHidden = FakeWorker.engine.sent.filter((m) => String(m).startsWith("position")).length;
$("fen").value = AFTER_E4 + " b KQkq - 0 1"; $("go").click();
await sleep(20);
check("and nothing is analysed while hidden", FakeWorker.engine.sent.filter((m) => String(m).startsWith("position")).length === posHidden);
reply({ type: "shown", visible: true });
await sleep(20);
check("showing it again picks up where it was", FakeWorker.engine.sent.filter((m) => String(m).startsWith("position")).length > posHidden);

// ---------------- 4. the host page (content.js) ----------------
console.log("4. host page: fair play, video frames, Follow");
const contentCode = fs.readFileSync(`${SRC}/content.js`, "utf8");
let ccGame = null; // what chess.com's own game object says (through the background)
function hostPage(url, body = "<p>page</p>") {
  const d = new JSDOM(`<!doctype html><body>${body}</body>`, { url, runScripts: "outside-only", pretendToBeVisual: true });
  const hw = d.window;
  hw.chrome = { runtime: { getURL: (p) => `chrome-extension://abc/${p}`, lastError: undefined, sendMessage: (m, cb) => setTimeout(() => cb && cb(m.type === "capture" ? { ok: true, dataUrl: "data:image/png;base64,AAAA" } : m.type === "mainFen" && ccGame ? { fen: "8/8/8/8/8/8/8/4K2k w - - 0 1", src: "chess.com game", game: ccGame } : null), 0) } };
  hw.eval(fpCode);
  hw.eval(fs.readFileSync(`${SRC}/evalbar.js`, "utf8"));
  hw.eval(contentCode);
  const host = hw.document.querySelector("[data-pawnshot-host]");
  const frame = host.shadowRoot.querySelector("iframe");
  Object.defineProperty(frame, "contentWindow", { value: {}, configurable: true });
  const out = [];
  frame.contentWindow.postMessage = (m) => out.push(m);
  const origin = new hw.URL(frame.src).origin;
  const send = (data) => hw.dispatchEvent(new hw.MessageEvent("message", { data, origin, source: frame.contentWindow }));
  return { hw, host, frame, out, send, code: contentCode };
}
let H = hostPage("https://www.chess.com/play/online", '<wc-chess-board><div class="piece wk square-51"></div><div class="piece bk square-58"></div></wc-chess-board>');
H.send({ type: "hello" });
await sleep(10);
check("on a chess.com play page the host reports a locked page", H.out.some((m) => m.type === "page" && m.locked && m.site === "chesscom"), JSON.stringify(H.out));
H.send({ type: "snapshot", id: 3, auto: false });
await sleep(30);
check("the board is not read: the answer says locked, with no position", H.out.some((m) => m.type === "snapshot" && m.id === 3 && m.locked && m.fen === null));
H.send({ type: "capture", id: 4 });
await sleep(150);
check("a screenshot is refused too", H.out.some((m) => m.type === "captured" && m.id === 4 && !m.ok && m.locked));
H.send({ type: "videoFrame", id: 5 });
await sleep(30);
check("and so is a video frame", H.out.some((m) => m.type === "videoFrame" && m.id === 5 && !m.ok && m.locked));
{
  const G = (url) => hostPage(url, '<wc-chess-board><div class="piece wk square-51"></div><div class="piece bk square-58"></div></wc-chess-board>');
  ccGame = { result: "*", over: false, mode: "playing" };
  const g = G("https://www.chess.com/game/live/9");
  g.send({ type: "hello" });
  await sleep(20);
  check("a live game against a person: locked", g.out.filter((m) => m.type === "page").at(-1).locked);
  ccGame = { result: "1-0", over: true, mode: "observing" };
  g.send({ type: "snapshot", id: 21, auto: false });
  await sleep(30);
  check("the moment it ends, Snapshot works (it asks the page again, no waiting for the next check)", g.out.some((m) => m.type === "snapshot" && m.id === 21 && !m.locked && m.fen));
  await waitFor(() => !g.out.filter((m) => m.type === "page").at(-1).locked, 2500);
  check("and the lock lifts by itself", !g.out.filter((m) => m.type === "page").at(-1).locked);
  g.hw.close();
  ccGame = { result: "*", over: false, mode: "playing" };
  const b = G("https://www.chess.com/play/computer");
  b.send({ type: "hello" });
  await sleep(20);
  check("a game against a bot is never locked", !b.out.find((m) => m.type === "page").locked);
  b.hw.close();
  ccGame = null;
}
H.hw.eval(H.code); // toolbar icon again
check("the toolbar icon still toggles the panel", H.host.style.display === "none");
H.hw.eval(H.code);
check("and brings it back", H.host.style.display === "block");

H = hostPage("https://www.youtube.com/watch?v=abc", "<video></video>");
const video = H.hw.document.querySelector("video");
Object.defineProperties(video, { videoWidth: { value: 1280 }, videoHeight: { value: 720 }, readyState: { value: 4 }, paused: { value: false, configurable: true } });
video.getBoundingClientRect = () => ({ left: 0, top: 0, right: 960, bottom: 540, width: 960, height: 540 });
// what the video shows: one grey level, plus `moved` pixels that changed (a piece moving)
let scene = 100, moved = 0;
let taint = false;
const draws = [];
H.hw.HTMLCanvasElement.prototype.getContext = function () {
  return {
    drawImage: (...a) => { if (taint) { const e = new Error("tainted"); e.name = "SecurityError"; throw e; } draws.push(a); },
    getImageData: (x, y, wd, ht) => { const d = new Uint8ClampedArray(wd * ht * 4).fill(scene); for (let i = 0; i < moved; i++) d[i * 4 * 7] = 230; return { data: d }; },
  };
};
H.hw.HTMLCanvasElement.prototype.toBlob = function (cb, type) { if (taint) throw new Error("SecurityError"); cb(new H.hw.Blob([new Uint8Array([1, 2, 3])], { type })); };
H.send({ type: "hello" });
await sleep(10);
check("on YouTube the host reports a video and no lock", H.out.some((m) => m.type === "page" && m.video && !m.locked));
H.send({ type: "videoFrame", id: 9 });
await sleep(30);
const vf = H.out.find((m) => m.type === "videoFrame" && m.id === 9);
check("a frame is taken straight from the video, full size, as a JPEG", vf && vf.ok && vf.blob.type === "image/jpeg" && vf.size.join() === "1280,720" && draws.at(-1).slice(1).join() === "0,0,1280,720,0,0,1280,720", JSON.stringify(vf && vf.size) + " " + JSON.stringify(draws.at(-1) && draws.at(-1).slice(1)));
check("the panel is never hidden for it (no blinking)", H.host.style.visibility !== "hidden");
H.send({ type: "videoFrame", id: 11, maxEdge: 640 });
await sleep(30);
check("a smaller frame can be asked for (enough to see whether a board is on screen)", H.out.find((m) => m.type === "videoFrame" && m.id === 11).size.join() === "640,360");
H.send({ type: "followStart", board: [0.25, 0.125, 0.75, 0.875], mark: true });
const mark = H.hw.document.querySelector("[data-pawnshot-mark]");
check("the board that is followed is outlined on the page for a moment, exactly over it", !!mark && mark.style.left === "237px" && mark.style.top === "65px" && mark.style.width === "486px" && mark.style.height === "411px" && mark.style.pointerEvents === "none", mark && mark.style.cssText);
await waitFor(() => H.out.some((m) => m.type === "followFrame"), 1500);
const ff = H.out.find((m) => m.type === "followFrame");
check("a sharp picture says which part of the video it shows", ff && ff.region.map((v) => v.toFixed(3)).join() === "0.220,0.080,0.780,0.920", JSON.stringify(ff && ff.region));
check("Follow starts with one sharp picture of the board area, and its thumbnail", !!ff && ff.blob && ff.size.join() === "717,605" && ff.box.map((v) => v.toFixed(3)).join() === "0.054,0.054,0.946,0.946" && ff.px.length === 160 * 160 * 3 && ff.pxSize === 160, JSON.stringify(ff && { size: ff.size, box: ff.box, px: ff.px && ff.px.length }));
H.send({ type: "followDone", gap: 0 });
await sleep(700);
check("while the board area does not change, nothing more is sent", !H.out.some((m) => m.type === "followTiles") && H.out.filter((m) => m.type === "followFrame").length === 1);
const draws0 = draws.length;
check("but it is looked at several times a second (a thumbnail each time)", draws0 > 0);
moved = 400; // a piece moved
const tMove = Date.now();
await waitFor(() => H.out.some((m) => m.type === "followTiles"), 1500);
const ft = H.out.find((m) => m.type === "followTiles");
const tookMs = Date.now() - tMove;
check(`a move reaches the panel a moment after the board settles (${tookMs} ms; it was 1.2 to 2.5 s)`, !!ft && tookMs < 600, String(tookMs));
check("as a small thumbnail of the board area (160 px), not a full picture", !!ft && ft.px.length === 160 * 160 * 3 && ft.size === 160 && !ft.blob);
check("a sharp picture only goes when the panel asks for one", H.out.filter((m) => m.type === "followFrame").length === 1);
H.send({ type: "followGrab" });
await waitFor(() => H.out.filter((m) => m.type === "followFrame").length === 2, 1500);
check("when it asks, it gets one", H.out.filter((m) => m.type === "followFrame").length === 2);
H.send({ type: "followGrab" });
await sleep(500);
check("one sharp picture at a time: the next waits until the panel is done with this one", H.out.filter((m) => m.type === "followFrame").length === 2);
H.send({ type: "followBox", box: [0.06, 0.05, 0.94, 0.95] });
H.send({ type: "followDone", gap: 0 });
await waitFor(() => H.out.filter((m) => m.type === "followFrame").length === 3, 1500);
check("then the waiting one is sent, cut with the better box the panel worked out", H.out.filter((m) => m.type === "followFrame").at(-1).box.join() === "0.06,0.05,0.94,0.95", JSON.stringify(H.out.filter((m) => m.type === "followFrame").at(-1).box));
taint = true;
scene = 30;
H.send({ type: "followDone", gap: 0 });
await waitFor(() => H.out.some((m) => m.type === "followError"), 2000);
check("a video that forbids reading stops following and says why", H.out.some((m) => m.type === "followError" && /does not let/.test(m.error)));
H.send({ type: "videoFrame", id: 10 });
await sleep(20);
check("and a frame request on it fails cleanly (the panel then uses a screenshot)", H.out.some((m) => m.type === "videoFrame" && m.id === 10 && !m.ok && m.tainted));
{
  // a camera or a shared screen in a <video> is never read: it could be the reader's own game in another window
  const S2 = hostPage("https://meet.example.com/", "<video></video>");
  S2.hw.MediaStream = class MediaStream {};
  const cam = S2.hw.document.querySelector("video");
  Object.defineProperties(cam, { videoWidth: { value: 1280 }, videoHeight: { value: 720 }, readyState: { value: 4 }, srcObject: { value: new S2.hw.MediaStream() } });
  cam.getBoundingClientRect = () => ({ left: 0, top: 0, right: 960, bottom: 540, width: 960, height: 540 });
  S2.send({ type: "hello" });
  await sleep(10);
  S2.send({ type: "videoFrame", id: 1 });
  await sleep(20);
  check("a live camera or shared screen is not treated as a video (no frame, no Follow)", S2.out.some((m) => m.type === "page" && !m.video) && S2.out.some((m) => m.type === "videoFrame" && !m.ok));
  // a stream that is buffering has no picture this instant, but it is still the video on the page
  const S3 = hostPage("https://www.youtube.com/watch?v=live", "<video></video>");
  const buf = S3.hw.document.querySelector("video");
  Object.defineProperties(buf, { videoWidth: { value: 1280 }, videoHeight: { value: 720 }, readyState: { value: 1 } });
  buf.getBoundingClientRect = () => ({ left: 0, top: 0, right: 960, bottom: 540, width: 960, height: 540 });
  S3.send({ type: "hello" });
  await sleep(10);
  S3.send({ type: "videoFrame", id: 1 });
  await sleep(20);
  check("a video that is buffering still counts as the page's video (Follow is not dropped), though no frame can be had", S3.out.some((m) => m.type === "page" && m.video) && S3.out.some((m) => m.type === "videoFrame" && !m.ok));
}

// A panel left behind by an earlier copy of the extension (reloaded while the page stayed open) is removed.
const D = new JSDOM('<!doctype html><body></body>', { url: "https://example.com/", runScripts: "outside-only", pretendToBeVisual: true });
const old = D.window.document.createElement("div");
old.setAttribute("data-pawnshot-host", "");
D.window.document.documentElement.appendChild(old);
D.window.chrome = { runtime: { getURL: (p) => `chrome-extension://new/${p}`, sendMessage: () => {} } };
D.window.eval(fs.readFileSync(`${SRC}/evalbar.js`, "utf8"));
D.window.eval(contentCode);
check("a dead panel from before an extension update is replaced, not doubled", D.window.document.querySelectorAll("[data-pawnshot-host]:not([data-pawnshot-bar])").length === 1 && !D.window.document.documentElement.contains(old));

// ---------------- 5. files and manifest ----------------
console.log("5. package");
const man = JSON.parse(fs.readFileSync(`${SRC}/manifest.json`, "utf8"));
check("store name carries the search words people use", /Pawnshot/.test(man.name) && /Chess/.test(man.name) && /Video/.test(man.name) && /Scanner/.test(man.name) && man.name.length <= 75);
check("the summary says what it does: follow a video, Stockfish, fair play", /Follow a chess video/.test(man.description) && /Stockfish/.test(man.description) && /Fair-play/.test(man.description));
check("description fits the 132-character limit", man.description.length <= 132, String(man.description.length));
check("the fair-play check is injected before the panel", /files: \['fairplay\.js', 'evalbar\.js', 'content\.js'\]/.test(fs.readFileSync(`${SRC}/background.js`, "utf8")));
check("options page and module background are declared", man.options_ui.page === "options.html" && man.background.type === "module");
for (const f of ["fairplay.js", "video-track.js", "license.js", "plan.js", "premium-config.js", "options.html", "options.js", "options.css", "PRIVACY.md"]) check(`${f} exists`, fs.existsSync(`${SRC}/${f}`));
const pc = await import(`file://${SRC}/premium-config.js`);
check("premium-config ships with a known provider", ["none", "lemonsqueezy", "gumroad"].includes(pc.PREMIUM_CONFIG.provider));
const lic = await import(`file://${SRC}/license.js`);
check("the manifest lets the extension ask for the shop it sells through (and no other)", pc.PREMIUM_CONFIG.provider === "none" || JSON.stringify(man.optional_host_permissions) === JSON.stringify([lic.PROVIDER_ORIGINS[pc.PREMIUM_CONFIG.provider]]));

console.log(fail ? `\n${fail} PREMIUM CHECK(S) FAILED` : "\nPREMIUM CHECKS PASSED");
process.exit(fail ? 1 : 0);
