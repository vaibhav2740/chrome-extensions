// The eval bar: where it stands, dragging, what it shows (evalbar.js + content.js), and how the panel feeds it.
import { Chess } from "../lib/chess.js";
import { FakeEngine, bootHost, bootPanel, checker, sleep } from "./harness.mjs";
const { check, done } = checker();

console.log("1. on the page");
const storage = {};
let video;
function setupVideo(w, rect) {
  video = w.document.querySelector("video");
  Object.defineProperties(video, { videoWidth: { value: 1280 }, videoHeight: { value: 720 }, readyState: { value: 4 }, paused: { value: false } });
  rect(video, 100, 80, 800, 450); // the window is 1024 x 768
  w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {}, getImageData: (x, y, a, b) => ({ data: new Uint8ClampedArray(a * b * 4) }) });
  w.HTMLCanvasElement.prototype.toBlob = (cb) => cb(null);
}
const pageWithVideo = (extra = {}) => bootHost({
  html: '<div id="player"><video></video></div>', storage, before: setupVideo, ...extra,
});
const H = pageWithVideo();
await sleep(20);
const bar = () => H.w.document.querySelector("[data-pawnshot-bar]");
const box = (el) => ({ x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: parseFloat(el.style.width), h: parseFloat(el.style.height) });
const q = (s) => bar().shadowRoot.querySelector(s);
const [, minBtn] = H.host.shadowRoot.querySelectorAll("button");
check("the panel opens first, the bar is not on screen", H.host.dataset.view === "panel" && bar().style.display === "none" && H.host.style.visibility === "");
minBtn.click();
check("its button in the header leaves only the bar, and that is remembered", bar().style.display === "block" && storage.view === "bar" && H.last("view").bar === true);
const free0 = box(bar());
check("with no board known yet it waits at the right edge of the window", free0.x + free0.w > 1024 - 12 && free0.h === 320, JSON.stringify(free0));
// the board is the left-middle of the video: x 0.25..0.6, y 0.1..0.7222
const BOARD = [0.25, 0.1, 0.6, 0.7222];
H.fromPanel({ type: "followStart", board: BOARD, mark: false });
await sleep(40);
const L = 100 + 0.25 * 800, R = 100 + 0.6 * 800, T = 80 + 0.1 * 450, HT = (0.7222 - 0.1) * 450;
let b = box(bar());
check("it stands beside the board, as tall as the board, not over it", Math.abs(b.x + b.w + 6 - L) <= 1 && Math.abs(b.y - T) <= 1 && Math.abs(b.h - HT) <= 1 && b.w >= 24 && b.w <= 32, JSON.stringify(b));
H.rect(video, 0, 60, 1024, 576);
H.w.dispatchEvent(new H.w.Event("resize")); await sleep(40);
b = box(bar());
check("the player changes size (theatre mode): it goes along", Math.abs(b.x + b.w + 6 - 256) <= 1 && Math.abs(b.h - 0.6222 * 576) <= 1, JSON.stringify(b));
H.rect(video, 0, -200, 1024, 576);
H.w.dispatchEvent(new H.w.Event("scroll")); await sleep(40);
b = box(bar());
check("scrolled half away it stays inside the window", b.y >= 6 && b.y + b.h <= 768 - 6, JSON.stringify(b));
H.fromPanel({ type: "followStart", board: [0, 0.1, 0.35, 0.7222], mark: false }); H.rect(video, 0, 60, 1024, 576); await sleep(40);
H.w.dispatchEvent(new H.w.Event("resize")); await sleep(40);
b = box(bar());
check("no room on the left of the board: it takes the right side", Math.abs(b.x - 6 - 0.35 * 1024) <= 1, JSON.stringify(b));
H.fromPanel({ type: "followStart", board: BOARD, mark: false }); await sleep(40);
b = box(bar());
H.fromPanel({ type: "followStop" });
video.remove();
H.w.dispatchEvent(new H.w.Event("resize")); await sleep(40);
check("the video is gone for a moment: the bar stays where it was", JSON.stringify(box(bar())) === JSON.stringify(b), JSON.stringify(box(bar())));
H.w.document.getElementById("player").appendChild(video);

console.log("2. dragging");
const cap = q(".cap"), wrap = q(".wrap");
const ptr = (el, type, x, y) => el.dispatchEvent(new H.w.MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, composed: true }));
let leaked = 0;
for (const t of ["click", "pointerdown", "pointerup", "dblclick"]) H.w.document.body.addEventListener(t, () => leaked++);
H.w.document.documentElement.addEventListener("pointerup", () => leaked++);
b = box(bar());
ptr(cap, "pointerdown", b.x + 5, b.y + 50); ptr(cap, "pointermove", b.x + 7, b.y + 51); ptr(cap, "pointerup", b.x + 7, b.y + 51);
check("a click (even a slightly shaky one) opens the details and moves nothing", wrap.classList.contains("open") && box(bar()).x === b.x);
check("clicks on the bar do not reach the player underneath (in full screen it would pause)", leaked === 0, String(leaked));
ptr(cap, "pointerdown", b.x + 5, b.y + 50); ptr(cap, "pointerup", b.x + 5, b.y + 50);
check("another click closes them", !wrap.classList.contains("open"));
const enter = (t) => wrap.dispatchEvent(new H.w.MouseEvent(t));
enter("pointerenter"); await sleep(260);
check("resting the pointer on it opens them too (away from the board)", wrap.classList.contains("open") && wrap.classList.contains("left"));
enter("pointerleave"); await sleep(360);
check("and they close by themselves", !wrap.classList.contains("open"));
ptr(cap, "pointerdown", b.x + 5, b.y + 50); ptr(cap, "pointermove", 800, 300); ptr(cap, "pointerup", 800, 300);
let f = box(bar());
check("dragged away it stays there", Math.abs(f.x - 795) <= 1 && Math.abs(f.y - 250) <= 1 && storage.barPlace.dock === false, JSON.stringify(f));
H.w.dispatchEvent(new H.w.Event("resize")); await sleep(40);
check("and does not run after the board any more", Math.abs(box(bar()).x - f.x) <= 1);
const grip = q(".grip");
ptr(grip, "pointerdown", 800, f.y + f.h); ptr(grip, "pointermove", 800, f.y + f.h - 150); ptr(grip, "pointerup", 800, f.y + f.h - 150);
check("the end of it can be pulled to make it shorter", Math.abs(box(bar()).h - (f.h - 150)) <= 1 && storage.barPlace.h === box(bar()).h, JSON.stringify(box(bar())));
ptr(grip, "pointerdown", 800, 500); ptr(grip, "pointermove", 800, -900); ptr(grip, "pointerup", 800, -900);
check("but never too short to read", box(bar()).h === 120);
f = box(bar());
const rightEdge = 0.6 * 1024 + 6;
ptr(cap, "pointerdown", f.x + 5, f.y + 50); ptr(cap, "pointermove", rightEdge + 12, 300);
check("near an edge of the board it shows that it will dock", wrap.classList.contains("snap"));
ptr(cap, "pointerup", rightEdge + 12, 300);
b = box(bar());
check("let go there, it docks to that side at the board's height again", storage.barPlace.dock === true && storage.barPlace.side === "right" && Math.abs(b.x - rightEdge) <= 1 && Math.abs(b.h - 0.6222 * 576) <= 1, JSON.stringify(b));

console.log("3. what it shows");
const say = (o) => H.fromPanel({ type: "eval", state: "live", text: "Following the video", pct: 50, score: "0.0", full: "0.00", best: "", depth: 0, over: false, black: false, turn: "w", following: true, boards: 1, ...o });
const scale = () => +/scaleY\(([\d.]+)\)/.exec(q(".fill").style.transform)[1];
say({ pct: 62, score: "1.2", full: "+1.24", best: "Nf3", depth: 18 });
check("White ahead: White's share grows from the bottom, the number stands at White's end", scale() === 0.62 && q(".num").textContent === "1.2" && q(".num").classList.contains("low") && q(".num").classList.contains("w"));
check("the details name the move, the evaluation, the depth and whose turn it is", q(".best b").textContent === "Nf3" && q(".best span").textContent === "+1.24" && /18/.test(q(".depth").textContent) && q(".turn").textContent === "White to move" && q(".txt").textContent === "Following the video");
check("and a screen reader hears it", /\+1\.24, best move Nf3/.test(cap.getAttribute("aria-label")));
say({ pct: 30, score: "2.1", full: "-2.10" });
check("Black ahead: the number moves to Black's end", q(".num").classList.contains("high") && q(".num").classList.contains("b"));
say({ pct: 30, score: "2.1", full: "-2.10", black: true });
check("a video that shows Black at the bottom: the bar is turned like the board", wrap.classList.contains("black") && q(".num").classList.contains("low") && q(".num").classList.contains("b"));
say({ pct: 100, score: "M3", full: "+M3" });
check("mate in 3 leaves a sliver of the other colour", scale() === 0.98);
say({ pct: 100, score: "1-0", full: "Checkmate", over: true });
check("checkmate does not", scale() === 1);
say({ state: "wait", text: "No board on screen. Watching for it.", pct: 62, score: "1.2", full: "+1.24" });
check("while the video shows no board the last number stays, dimmed", wrap.classList.contains("wait") && q(".num").textContent === "1.2");
{
  const syms = ["live", "wait", "busy", "off", "locked", "err"].map((state) => { say({ state }); const s = [...wrap.querySelectorAll(".sym")].map((x) => x.innerHTML); return s[0] === s[1] ? s[0] : ""; });
  check("every state has a symbol of its own, the same in the bar and in the details (not only a colour)", syms.every((s) => s.includes("<svg")) && new Set(syms).size === 6);
  const css = [...bar().shadowRoot.querySelectorAll("style")].map((s) => s.textContent).join("") + [...(bar().shadowRoot.adoptedStyleSheets || [])].flatMap((s) => [...s.cssRules].map((r) => r.cssText)).join("");
  const sizes = [...css.matchAll(/font(?:-size)?:[^;}]*?([\d.]+)px/g)].map((m) => +m[1]).concat(parseFloat(q(".num").style.fontSize));
  check("no text is smaller than 11 px, in the shortest bar as well", sizes.length > 5 && Math.min(...sizes) >= 11, sizes.join());
  const moved = [], count = (n) => moved.filter((c) => c === n).length;
  H.w.HTMLElement.prototype.animate = function (f, o) { moved.push(this.className.split(" ")[0] || this.tagName); check.last = o.duration; };
  say({ pct: 62, score: "1.2", full: "+1.24", best: "Nf3" });
  const n0 = count("num");
  say({ pct: 63, score: "1.2", full: "+1.24", best: "Nf3", depth: 20 });
  check("a deeper look that changes nothing moves nothing", count("num") === n0);
  say({ pct: 66, score: "1.5", full: "+1.50", best: "Nf3" });
  check("a new number rolls in, for less than 2 seconds, and is there at once", count("num") === n0 + 1 && check.last < 2000 && q(".num").textContent === "1.5");
  H.w.matchMedia = () => ({ matches: true });
  say({ pct: 60, score: "0.9", full: "+0.90", best: "Nf3" });
  check("not for those who asked for less motion", count("num") === n0 + 1 && q(".num").textContent === "0.9");
  delete H.w.matchMedia; delete H.w.HTMLElement.prototype.animate;
  say({ following: true }); const a = q(".main").innerHTML; say({ following: false }); const b2 = q(".main").innerHTML;
  check("Follow and Pause have a symbol each", /svg.*Pause/.test(a) && /svg.*Follow/.test(b2) && a !== b2);
  const order = [...wrap.querySelectorAll(".pod .txt, .pod .best, .pod .about, .pod .main")].map((x) => x.className.split(" ")[0]).join();
  check("the details keep the order of the bar: state, evaluation, then the buttons", order === "txt,best,about,main", order);
}
say({ state: "busy", pct: null, score: "" });
check("before anything was read it shows no number", q(".num").textContent === "" && scale() === 0.5);
say({ boards: 2 });
q(".next").click(); q(".turn").click(); q(".main").click();
check("the buttons reach the panel", !q(".next").hidden && H.toPanel.filter((m) => m.type === "bar").map((m) => m.command).join() === "next,turn,follow");
q(".close").click();
check("Hide hides the bar and pauses the panel", bar().style.display === "none" && H.last("shown").visible === false);
H.run();
check("the toolbar icon brings the bar back, not the panel", bar().style.display === "block" && H.host.dataset.view === "bar" && H.last("shown").visible === true);
cap.dispatchEvent(new H.w.MouseEvent("dblclick", { bubbles: true, composed: true }));
check("a double-click opens the panel", H.host.dataset.view === "panel" && bar().style.display === "none" && storage.view === "panel");
await sleep(30);
H.w.close();
{
  storage.view = "bar";
  const V = pageWithVideo();
  await sleep(20);
  const vb = V.w.document.querySelector("[data-pawnshot-bar]");
  check("next time, on a page with a video, it opens as the bar straight away", V.host.dataset.view === "bar" && vb.style.display === "block");
  V.fromPanel({ type: "hello" });
  await sleep(20);
  check("and the panel is told as soon as it is up", V.toPanel.some((m) => m.type === "view" && m.bar === true) && V.toPanel.findIndex((m) => m.type === "view") < V.toPanel.findIndex((m) => m.type === "page"));
  V.w.close();
  const N = bootHost({ storage });
  await sleep(20);
  check("on a page with nothing to follow the panel opens instead", N.host.dataset.view === "panel");
  await sleep(30);
  N.w.close();
}

console.log("3b. automatic video docking during player interaction");
{
  const saved = { view: "bar", barPlace: { dock: false, x: 0.8, y: 0.4, h: 320, side: "left" } };
  let resized, observed;
  const V = pageWithVideo({ storage: saved, before(w, rect) {
    setupVideo(w, rect);
    w.ResizeObserver = class {
      constructor(cb) { resized = cb; }
      observe(el) { observed = el; }
      disconnect() { observed = null; }
    };
  } });
  const { w } = V;
  const meter = w.document.querySelector("[data-pawnshot-bar]");
  const handle = meter.shadowRoot.querySelector(".grip"), face = meter.shadowRoot.querySelector(".cap");
  const read = () => box(meter);
  const gesture = (node, dx, dy, end = "pointerup") => {
    const x = read().x + 5, y = read().y + (node === handle ? read().h : 15);
    for (const [type, step] of [["pointerdown", 0], ["pointermove", 1], [end, 1]]) {
      node.dispatchEvent(new w.MouseEvent(type, { clientX: x + step * dx, clientY: y + step * dy, bubbles: true }));
    }
  };
  const key = (key, shiftKey = false) => face.dispatchEvent(new w.KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true, composed: true }));
  const follow = async (board) => { V.fromPanel({ type: "followStart", board }); await sleep(45); };
  const aligned = (left, top, height) => {
    const p = read();
    return Math.abs(p.x + p.w + 6 - left) <= 1 && Math.abs(p.y - top) <= 1 && Math.abs(p.h - height) <= 1;
  };
  check("restores a free position while waiting", read().h === 320);
  await follow(BOARD);
  check("detection overrides manual placement from another video", aligned(L, T, HT));
  gesture(face, 480, 0);
  check("a deliberate drag detaches and releases the observer", !saved.barPlace.dock && !observed);
  gesture(face, -480, 0);
  check("dragging back restores automatic placement", saved.barPlace.dock && aligned(L, T, HT));
  face.focus();
  let passed = 0;
  w.document.addEventListener("keydown", () => passed++);
  for (const code of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"]) {
    check(code + " stays available to the player", key(code) && aligned(L, T, HT));
  }
  check("all four keys bubble out of the bar", passed === 4);
  for (const dy of [0, 2, -2]) gesture(handle, 0, dy);
  check("grip taps and jitter keep the bar attached and the card closed", saved.barPlace.dock && aligned(L, T, HT) && face.getAttribute("aria-expanded") === "false");
  for (const node of [handle, face]) {
    gesture(node, 400, -75, "pointercancel");
    check("an interrupted " + node.className + " gesture rolls back", saved.barPlace.dock && aligned(L, T, HT));
  }
  gesture(handle, 0, 35, "lostpointercapture");
  check("losing pointer capture releases the gesture", saved.barPlace.dock && aligned(L, T, HT));
  const player = w.document.getElementById("player");
  Object.defineProperty(w.document, "fullscreenElement", { value: player, writable: true });
  V.rect(video, 0, 60, 1024, 576);
  w.document.dispatchEvent(new w.Event("fullscreenchange")); await sleep(45);
  check("fullscreen repositions and grows the bar without dragging", meter.parentNode === player && aligned(256, 118, 358), JSON.stringify(read()));
  V.rect(video, 80, 50, 864, 486);
  resized?.(); await sleep(45);
  check("video resize works without a window event", observed === video && aligned(296, 99, 302), JSON.stringify(read()));
  w.document.fullscreenElement = null;
  V.rect(video, 100, 80, 800, 450);
  w.document.dispatchEvent(new w.Event("fullscreenchange")); await sleep(45);
  check("leaving fullscreen restores alignment", meter.parentNode === w.document.documentElement && aligned(L, T, HT));
  const x = read().x;
  check("Shift + arrow deliberately moves the bar", !key("ArrowRight", true) && read().x === x + 8 && saved.barPlace.dock === false);
  await follow([0.7, 0.5, 0.925, 0.9]);
  check("switching to a smaller board reattaches and resizes", aligned(660, 305, 180));
  gesture(handle, 0, -30);
  check("an intentional resize still works", !saved.barPlace.dock && read().h === 150);
  await follow(BOARD);
  check("returning to the larger board restores its height", aligned(L, T, HT) && observed === video);
  meter.shadowRoot.querySelector(".open").click();
  check("returning to the panel releases the video observer", !observed);
  V.w.close();
}

{
  let restore;
  const V = pageWithVideo({ storage: {}, before(w, rect) {
    setupVideo(w, rect);
    w.chrome.storage.local.get = (_, cb) => { restore = cb; };
  } });
  V.fromPanel({ type: "followStart", board: BOARD });
  restore({ view: "bar", barPlace: { dock: false, h: 320 } });
  const p = box(V.w.document.querySelector("[data-pawnshot-bar]"));
  check("late storage cannot detach an already detected board", p.x === 267 && p.h === 280, JSON.stringify(p));
  V.w.close();
}

console.log("4. the panel behind it");
{
  const P = await bootPanel();
  const { $, tell } = P;
  const evals = () => P.posted.filter((m) => m.type === "eval");
  const engine = () => FakeEngine.last;
  const orders = (re) => engine().sent.filter((m) => re.test(m));
  tell({ type: "view", bar: true });
  check("nothing to follow on this page: it says so", P.last("eval").state === "off" && P.last("eval").pct === null, JSON.stringify(P.last("eval")));
  tell({ type: "page", site: "lichess", locked: false, board: true, video: false });
  check("a board turns up: Follow starts by itself (there is no button in sight)", $("auto").checked && P.posted.some((m) => m.type === "snapshot" && m.auto));
  const g = new Chess();
  const show = async () => { tell({ type: "snapshot", auto: true, fen: g.fen(), src: "lichess analysis", black: false }); await sleep(10); };
  g.move("e4"); await show();
  check("one line is searched, not three (it gets as deep in a third of the time)", orders(/MultiPV/).at(-1) === "setoption name MultiPV value 1", orders(/MultiPV/).at(-1));
  let n = evals().length;
  engine().say("info depth 5 multipv 1 score cp 90 pv a7a6");
  check("a shallow search is not shown yet: it would jump about", evals().slice(n).every((m) => m.pct === null || m.score !== "0.9") && P.last("eval").score !== "0.9");
  engine().say("info depth 9 multipv 1 score cp -40 pv c7c5 g1f3");
  let e = P.last("eval");
  check("from depth 8 on it is, at once, without waiting for a timer", e.score === "0.4" && e.full === "+0.40" && e.best === "c5" && e.pct > 50 && e.state === "live" && e.turn === "b", JSON.stringify(e));
  n = evals().length;
  for (let d = 10; d < 16; d++) engine().say(`info depth ${d} multipv 1 score cp -4${d - 10} pv c7c5`);
  check("many reports in a row are not all passed on", evals().length - n <= 1, String(evals().length - n));
  engine().say("info depth 20 multipv 1 score cp -33 pv c7c5"); engine().say("bestmove c7c5");
  check("but the final one always is", P.last("eval").depth === 20 && P.last("eval").score === "0.3");
  g.move("c5"); await show();
  e = P.last("eval");
  check("a new move: the bar keeps its number until the new one is ready, but no longer names the old best move", e.score === "0.3" && e.best === "" && e.turn === "w", JSON.stringify(e));
  engine().say("info depth 8 multipv 1 score cp 1240 pv g1f3");
  check("large scores fit the bar", P.last("eval").score === "12" && P.last("eval").full === "+12.40");
  engine().say("info depth 12 multipv 1 score mate 3 pv g1f3"); engine().say("bestmove g1f3");
  check("and so does mate", P.last("eval").score === "M3" && P.last("eval").pct === 100);
  tell({ type: "bar", command: "turn" });
  check("the side to move can be changed from the bar", / b /.test($("fen").value) && P.last("eval").turn === "b", $("fen").value);
  tell({ type: "bar", command: "follow" });
  check("Pause stops following, and it is not started again behind your back", !$("auto").checked && P.last("eval").state === "off" && P.last("eval").following === false);
  tell({ type: "page", site: "lichess", locked: false, board: true, video: false });
  check("(not by the next word from the page either)", !$("auto").checked);
  tell({ type: "bar", command: "follow" }); await show();
  check("Follow goes on", $("auto").checked && P.last("eval").state === "live");
  tell({ type: "page", site: "lichess", locked: true, reason: "a game", board: true, video: false });
  check("a game starts on this page: the bar goes blank", P.last("eval").state === "locked" && P.last("eval").pct === null && P.last("eval").best === "" && P.last("eval").turn === null);
  tell({ type: "page", site: "lichess", locked: false, board: true, video: false });
  check("and follows again when it is over", $("auto").checked && P.last("eval").state === "live");
  const m = new Chess(); for (const s of ["f3", "e5", "g4", "Qh4"]) m.move(s);
  tell({ type: "snapshot", auto: true, fen: m.fen(), src: "lichess analysis", black: false }); await sleep(10);
  check("checkmate fills the bar for the winner", P.last("eval").pct === 0 && P.last("eval").score === "0-1" && P.last("eval").over === true, JSON.stringify(P.last("eval")));
  tell({ type: "view", bar: false }); await sleep(10);
  const c = evals().length;
  g.move("Nf3"); await show();
  check("back in the panel: all lines again, no more messages for the bar", orders(/MultiPV/).at(-1) === "setoption name MultiPV value 3" && evals().length === c, orders(/MultiPV/).at(-1));
  $("auto").checked = false; $("auto").onchange();
  $("fen").value = "8/8/4k3/8/8/4K3/4P3/8 w - - 0 1"; $("go").click(); await sleep(10);
  tell({ type: "view", bar: true });
  check("your own position is not replaced by following when you shrink the panel", !$("auto").checked && $("fen").value.startsWith("8/8/4k3") && /Your position/.test(P.last("eval").text));
}
done("EVAL BAR");
