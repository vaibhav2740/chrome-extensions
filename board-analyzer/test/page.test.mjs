// Follow on chess.com and lichess: reading the page's board (content.js) and keeping step with it (panel.js).
import { Chess } from "../lib/chess.js";
import fs from "node:fs";
import { FakeEngine, ROOT, bootHost, bootPanel, checker, sleep } from "./harness.mjs";
const { check, done } = checker();

console.log("0. the panel stays see-through on a dark site");
{
  // X says it is dark. A frame whose colour scheme differs from its document's is painted solid white by the browser,
  // and `normal` (or none) takes the page's: both sides must name the same one.
  const H = bootHost({ url: "https://x.com/home", html: '<meta name="color-scheme" content="dark"><style>:root{color-scheme:dark}</style><video></video>' });
  const frame = /color-scheme:\s*([^;]+)/.exec(H.frame.getAttribute("style"))?.[1].trim();
  const css = /html\s*\{[^}]*color-scheme:\s*([^;}]+)/.exec(fs.readFileSync(`${ROOT}/panel.css`, "utf8"))?.[1].trim();
  const meta = /<meta name="color-scheme" content="([^"]+)"/.exec(fs.readFileSync(`${ROOT}/panel.html`, "utf8"))?.[1];
  check("the frame and the panel name the same colour scheme, whatever the page says", frame === "only light" && css === frame && meta === frame, `${frame} | ${css} | ${meta}`);
  H.w.close();
}

console.log("1. reading the page's board");
{
  const NAMES = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
  // chessground: 8 squares of 50 px, pieces placed with a transform
  const cg = (fen, black = false, extra = "") => {
    let out = "";
    fen.split(" ")[0].split("/").forEach((row, r) => { let f = 0; for (const ch of row) { if (/\d/.test(ch)) { f += +ch; continue; } const x = (black ? 7 - f : f) * 50, y = (black ? 7 - r : r) * 50; out += `<piece class="${ch === ch.toUpperCase() ? "white" : "black"} ${NAMES[ch.toLowerCase()]}" style="transform: translate(${x}px, ${y}px);"></piece>`; f++; } });
    return `<main class="analyse"><div class="cg-wrap orientation-${black ? "black" : "white"}"><cg-board>${out}${extra}</cg-board></div></main>`;
  };
  const START = new Chess().fen();
  const before = (w, rect) => rect(w.document.querySelector("cg-board"), 0, 0, 400, 400);
  const H = bootHost({ url: "https://lichess.org/analysis", html: cg(START, true, '<piece class="ghost white pawn" style="transform: translate(0px, 0px);"></piece>'), before });
  const ask = async (auto, id) => { const n = H.toPanel.length; H.fromPanel({ type: "snapshot", auto, id }); for (let i = 0; i < 100 && !H.toPanel.slice(n).some((m) => m.type === "snapshot"); i++) await sleep(10); return H.last("snapshot"); };
  let s = await ask(false, 1);
  check("lichess with Black at the bottom: White's view of the pieces, and which way up it is", s.fen.startsWith(START.split(" ")[0]) && s.black === true, JSON.stringify(s));
  const pieces = [...H.w.document.querySelectorAll("piece")];
  const e2 = pieces.find((p) => p.className === "white pawn" && p.style.transform.includes("translate(150px, 50px)"));
  e2.classList.add("anim"); e2.style.transform = "translate(150px, 101px)"; // e2-e4, half-way: it looks like e3
  s = await ask(true);
  check("while a piece is sliding, Follow reads nothing (no move to a square in between)", s.fen === null);
  setTimeout(() => { e2.classList.remove("anim"); e2.style.transform = "translate(150px, 150px)"; }, 120);
  s = await ask(false, 2);
  check("Snapshot waits until it has landed", s.fen.startsWith("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR"), s.fen);
  H.w.close();
}
{
  const sq = (c, f, r) => `<div class="piece ${c} square-${f}${r}"></div>`;
  let game = "4k3/8/8/8/8/8/4P3/4K3 w - - 3 40", calls = 0;
  const H = bootHost({
    url: "https://www.chess.com/analysis", html: `<wc-chess-board class="board flipped">${sq("wk", 5, 1)}${sq("wp", 5, 2)}${sq("bk", 5, 8)}</wc-chess-board>`,
    mainFen: () => { calls++; return { fen: game, src: "chess.com game", game: { result: "*", over: false } }; },
    before: (w, rect) => rect(w.document.querySelector("wc-chess-board"), 0, 0, 400, 400),
  });
  const ask = async (auto, id) => { const n = H.toPanel.length; H.fromPanel({ type: "snapshot", auto, id }); for (let i = 0; i < 100 && !H.toPanel.slice(n).some((m) => m.type === "snapshot"); i++) await sleep(10); return H.last("snapshot"); };
  let s = await ask(true);
  check("chess.com: the exact position from the page's game, and Black at the bottom", s.fen === game && s.black === true, JSON.stringify(s));
  const n = calls;
  await ask(true); await ask(true);
  check("an unchanged board does not ask the page's game again and again", calls <= n + 1, `${calls - n}`);
  H.w.document.querySelector(".wp").className = "piece wp square-54"; // the pieces moved, the game object is late
  s = await ask(true);
  check("pieces ahead of the game object: the pieces win, the turn is a guess", s.fen.startsWith("4k3/8/8/8/4P3/8/8/4K3") && /guessed/.test(s.src), s.src);
  game = "4k3/8/8/8/4P3/8/8/4K3 b - e3 0 40";
  s = await ask(true);
  check("and it is asked again until it has caught up", s.fen === game && !/guessed/.test(s.src), s.fen);
  H.w.close();
}

console.log("2. keeping step");
{
  const P = await bootPanel({ page: { site: "lichess", board: true } });
  const { $, tell, posted } = P;
  const fen = () => $("fen").value;
  const chips = () => [...$("moves").querySelectorAll("button.mv")].map((b) => b.textContent).join(" ");
  const g = new Chess();
  const show = async (f, over = {}) => { tell({ type: "snapshot", auto: true, fen: f, src: "lichess analysis", black: false, ...over }); await sleep(5); };
  $("auto").checked = true; $("auto").onchange();
  await show(g.fen());
  const polls = P.count("snapshot"); await sleep(1000);
  check("the page is looked at several times a second", P.count("snapshot") - polls >= 3, String(P.count("snapshot") - polls));
  check("the strip says it is live", !$("live").hidden && /in step with this page/.test($("liveText").textContent));
  g.move("e4"); await show(g.fen());
  g.move("e5"); await show(g.fen());
  check("moves are played as moves: a list, and the last one marked", chips() === "Start e4 e5" && fen() === g.fen() && [...P.w.document.querySelectorAll("#board .sq.last")].map((e) => e.dataset.sq).sort().join() === "e5,e7", chips() + fen());
  g.move("Nf3"); g.move("Nc6"); await show(g.fen());
  check("two moves at once are filled in", chips() === "Start e4 e5 Nf3 Nc6", chips());
  const back = new Chess(); back.move("e4");
  await show(back.fen());
  check("stepping back on the page steps back here, and keeps the moves after it", fen() === back.fen() && chips() === "Start e4 e5 Nf3 Nc6" && $("moves").querySelector(".mv.on").textContent === "e4", chips());
  await show(g.fen());
  check("and forward again", fen() === g.fen() && $("moves").querySelector(".mv.on").textContent === "Nc6");
  await show(back.fen()); back.move("c5"); await show(back.fen());
  check("another move from there starts a new line", chips() === "Start e4 c5" && fen() === back.fen(), chips());
  $("undo").click(); await sleep(5);
  check("looking back here is allowed while following", $("moves").querySelector(".mv.on").textContent === "e4" && $("auto").checked && /1 move behind the page/.test($("liveText").textContent), $("liveText").textContent);
  back.move("Nf3"); await show(back.fen());
  check("moves on the page meanwhile are added, not forced on you", /2 moves behind/.test($("liveText").textContent) && chips() === "Start e4 c5 Nf3", chips() + $("liveText").textContent);
  $("liveCatch").click(); await sleep(5);
  check("Catch up goes there", fen() === back.fen() && $("liveCatch").hidden, fen());
  await show("8/8/4k3/8/8/4K3/4P3/8 w - - 0 1");
  check("another position altogether starts a new list", $("moves").hidden && fen().startsWith("8/8/4k3"));
  await show("8/8/4k3/8/4K3/8/4P3/8 w - - 0 1", { src: "lichess board (turn/castling guessed)" });
  check("the side to move follows from the move, even when the page could only guess it", fen().split(" ")[1] === "b", fen());
  await show("3k4/3R4/8/8/8/8/8/3K4 w - - 0 1", { src: "lichess board (turn/castling guessed)" });
  check("a guess that cannot be is put right (Black is in check, so Black moves)", fen().split(" ")[1] === "b" && $("status").className !== "err", fen());
  const top = () => P.w.document.querySelector("#board .sq").dataset.sq;
  await show(new Chess().fen(), { black: true });
  check("the board here is the same way up as the page's", top() === "h1");
  $("flip").click();
  await show(g.fen(), { black: true });
  check("until you turn it yourself", top() === "a8");
  $("auto").checked = false; $("auto").onchange();
  const f0 = fen(); await show(new Chess().fen());
  check("a late answer after Follow is off changes nothing", fen() === f0 && $("live").hidden);
}
console.log("3. a rated puzzle: locked until it is finished, then of use at once");
{
  const P = await bootPanel({ page: { site: "chesscom", locked: true, kind: "puzzle", reason: "Rated puzzles are yours to solve.", board: true } });
  const { $, tell, last, count } = P;
  await sleep(20);
  check("locked while it is being solved, and nothing is read", !$("lock").hidden && $("lockTitle").textContent === "Puzzle in progress" && count("snapshot") === 0 && !$("auto").checked);
  // the engine is started before the page is known to be locked: if it fails then, that is no news for the lock
  const failed = FakeEngine.last;
  failed.onerror({});
  check("an engine that fails to load says nothing over the lock", $("status").textContent === "", $("status").textContent);
  tell({ type: "page", site: "chesscom", locked: false, kind: null, reason: "", board: true, video: false });
  await sleep(60);
  check("solved: the lock lifts and the board on the page is followed", $("lock").hidden && $("auto").checked && count("snapshot") > 0 && /puzzle is finished/.test($("status").textContent), $("status").textContent);
  const show = async (f) => { const n = count("snapshot"); for (let i = 0; i < 200 && count("snapshot") === n; i++) await sleep(5); tell({ type: "snapshot", fen: f, src: "chess.com game", auto: true, id: last("snapshot").id }); await sleep(15); };
  await show("5R1k/6pp/8/8/8/8/8/7K b - - 0 1");
  check("the final position is there (Rf8, mate)", $("bestMove").textContent === "Checkmate", $("bestMove").textContent);
  await show("7k/6pp/8/8/8/8/8/5R1K w - - 0 1");
  check("and it is tried again once there is something to analyse", FakeEngine.last !== failed && FakeEngine.last.sent.some((m) => /^position fen 7k/.test(m)));
  check("stepping back on the page shows the puzzle, ready to be analysed", $("fen").value.startsWith("7k/6pp/8/8/8/8/8/5R1K w"), $("fen").value);
  tell({ type: "page", site: "chesscom", locked: true, kind: "puzzle", reason: "x", board: true, video: false });
  await sleep(20);
  check("the next puzzle locks it again and Follow stops", !$("lock").hidden && !$("auto").checked && $("bestMove").textContent === "—");
  P.w.close();
}
done("PAGE FOLLOW");
