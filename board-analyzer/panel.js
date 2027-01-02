import { Chess } from './lib/chess.js';
import { drawBoard, gridFromGame, pieceSrc, squareFromPoint, squareName, startGhost } from './board-view.js';
import { checkPosition, createEditor, fenFrom, guessTurn, homeCastling } from './editor.js';
import { createCropSheet } from './crop-ui.js';
import { createScanFlow } from './scan-flow.js';
import { createEngineClient } from './engine-client.js';
import { chesscomUrl, copyText, lichessUrl, openExternal } from './links.js';
import { findLine, fmtScore, nameMoves, normalizeFen, pvToSan, scoreClass } from './notation.js';
import { explain, indexOf, takeBack } from './premove.js';
import { REGION, alignBoard, expandPlacement, fastMove, keepHidden } from './video-track.js';
import {
  effectiveGlass, loadCompact, loadDepth, loadGlassMode, loadLines, loadMore, loadTheme, onSettingsChange,
  saveCompact, saveDepth, saveLines, saveMore, weakDevice,
} from './settings.js';
import { FREE_LIMITS, THEMES, followLeft, limitsFor, loadPremium, scansLeft, themeAllowed, useFollow, useScan } from './plan.js';
import { createScanner } from './scanner/client.js';
import { gridToPlacement, placementToGrid, rotateGrid } from './scanner/core.js';
import { ClockWatch } from './scanner/clock.js';
import { checkBoard } from './scanner/grid.js';

export { chesscomUrl, lichessUrl }; // handy for tests and other pages

const $ = (id) => document.getElementById(id);
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

let flipped = false;
let curFen = null;
let game = null;
let lastAutoFen = null;
let autoTimer = null;

// ---------- plan (Free / Premium) ----------
let premium = false;
let limits = FREE_LIMITS;
let left = FREE_LIMITS.scansPerDay; // picture scans left today on the free plan (unlimited for now)
let followMs = FREE_LIMITS.followMinutes * 60000; // minutes of Follow on a video left today on the free plan

// ---------- the page around the panel (told by the host, content.js) ----------
// site: chess site or null; locked: a game is being played on this tab (fair play); board: the page has a chess
// board we can read directly; video: there is a video to read frames from.
let page = { site: null, locked: false, reason: '', board: false, video: false };
let shown = true; // false while the panel is hidden: no engine, no polling
let barMode = false; // only the eval bar is on screen (evalbar.js, drawn by the host): the panel works for it, unseen

// ---------- engine ----------

const engine = createEngineClient({
  getSettings: () => ({
    // the eval bar needs only the best line, and one line gets as deep three to four times sooner than three
    multipv: barMode ? 1 : Math.min(limits.maxLines, +$('multipv').value || 3),
    depth: Math.max(8, Math.min(limits.maxDepth, +$('depthMax').value || 20)),
  }),
  onLines: (lines, done) => { if (barMode) barLines(done); else scheduleAnalysisRender(); },
  onError: (message) => { if (!page.locked) setStatus(message, true); },
  hashMb: weakDevice() ? 16 : 64,
});

// The engine reports many lines per second. Drawing them is the costliest thing the panel does, so draw on the next
// frame and then at most about 8 times a second; a weak laptop stays responsive and the numbers are still readable.
const RENDER_GAP = 120;
let renderTimer = null, lastRender = 0;
function scheduleAnalysisRender() {
  if (renderTimer) return;
  const wait = Math.max(0, RENDER_GAP - (Date.now() - lastRender));
  const run = () => { renderTimer = null; lastRender = Date.now(); renderAnalysis(); };
  // a timer, not an animation frame: Chrome stops those in a frame that is not on screen (the panel shrunk to its bar)
  renderTimer = setTimeout(run, wait || 16);
}

// What is wrong with the position on the board, when it cannot be a real one (then it is shown, not analysed: the
// engine cannot cope with a king that could be taken).
let impossible = null;

function analyse() {
  if (!game || page.locked || !shown || editor.isOpen()) return;
  if (impossible || game.isGameOver()) engine.stop(); else engine.analyse(curFen);
}

// ---------- compact view, style, board colours ----------
// The host header owns the compact button; the panel owns the state (so it persists) and tells the host its width.
let compact = false;
const COMPACT_WIDTH = 296, FULL_WIDTH = 372;

function applyCompact(animate = false) {
  document.body.classList.toggle('compact', compact);
  parent.postMessage({ type: 'layout', compact, width: compact ? COMPACT_WIDTH : FULL_WIDTH, animate }, '*');
}

function setCompact(on) {
  compact = !!on;
  saveCompact(compact);
  applyCompact(true);
}

let glassMode = 'auto';
function applyGlass() {
  parent.postMessage({ type: 'glass', on: effectiveGlass(glassMode) }, '*');
}

let themeName = 'classic';
function applyTheme() {
  const t = THEMES[themeAllowed(themeName, premium) ? themeName : 'classic'];
  document.documentElement.style.setProperty('--sq-light', t.light);
  document.documentElement.style.setProperty('--sq-dark', t.dark);
}

// ---------- rendering ----------

const WEAK = 0.85;        // squares the reader is less sure about than this are outlined
let sel = null;           // selected square (click-to-move)
let dragFrom = null;      // square currently being dragged
let history = [];         // undo stack: { fen, lastMove }
let future = [];          // redo stack
let lastMove = null;      // { from, to } of the last move played on the panel
let pendingPromo = null;  // { from, to, color } while the promotion picker is open
let scanInfo = null;      // { weak: Set<square> } while the position on the board came from a picture
let lastShot = null;      // the last picture read, kept so the board can be selected on it
let boardKey = '';        // what the board shows now; it is only rebuilt when that changes

function renderBoard() {
  if (editor.isOpen()) { boardKey = ''; editor.render(); return; }
  if (!game) { $('board').textContent = ''; boardKey = ''; return; }
  const hl = new Set();
  const first = !page.locked && engine.lines[0] && engine.lines[0].pv[0];
  if (first && !sel) { hl.add(first.slice(0, 2)); hl.add(first.slice(2, 4)); }
  if (sel) hl.add(sel);
  const last = new Set(lastMove ? [lastMove.from, lastMove.to] : []);
  const targets = new Map(); // square -> true if it is a capture
  if (sel) {
    for (const m of legalMovesFrom(sel)) targets.set(m.to, !!m.captured || m.flags.includes('e'));
  }
  const weak = scanInfo && scanInfo.weak;
  const key = [curFen, flipped, dragFrom, [...hl].join(), [...last].join(), [...targets].join(), weak ? [...weak].join() : ''].join('|');
  if (key === boardKey) return;
  boardKey = key;
  drawBoard($('board'), {
    grid: gridFromGame(game), flipped, hidden: dragFrom,
    classFor: (name) => (hl.has(name) ? ' hl' : last.has(name) ? ' last' : '') +
      (targets.has(name) ? (targets.get(name) ? ' cap' : ' dot') : '') +
      (weak && weak.has(name) ? ' weak' : ''),
  });
}

// ---------- moving pieces on the panel board (like an analysis board) ----------
// Drag-and-drop or click-click, always on. Either side may move: if you pick up a piece that is not on the move,
// the turn simply follows it (snapshots often guess the side to move, and a wrong guess must never lock the board).

const squareAt = (x, y) => squareFromPoint($('board'), x, y, flipped);
const letterOf = (p) => (p.color === 'w' ? p.type.toUpperCase() : p.type);

// A position in which `color` is the side to move (en passant rights do not carry over a turn flip).
function positionFor(color) {
  if (color === game.turn()) return game;
  const f = curFen.split(' ');
  f[1] = color;
  f[3] = '-';
  try { return new Chess(f.join(' ')); } catch (e) { return null; }
}

function legalMovesFrom(sq) {
  const piece = game && game.get(sq);
  if (!piece) return [];
  const g = positionFor(piece.color);
  return g ? g.moves({ square: sq, verbose: true }) : [];
}

// Following the page or a video would overwrite what you are doing here, so stop it. Returns true if it was on.
function stopFollowing() {
  if (!$('auto').checked) return false;
  $('auto').checked = false;
  $('auto').onchange();
  return true;
}

// Returns true (played), 'promo' (waiting for a promotion choice) or false (illegal).
function tryMove(from, to, promotion) {
  const piece = game.get(from);
  if (!piece) return false;
  const g = positionFor(piece.color);
  if (!g) return false;
  const cands = g.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  if (!cands.length) return false;
  if (cands[0].promotion && !promotion) {
    pendingPromo = { from, to, color: piece.color };
    showPromo();
    return 'promo';
  }
  let m = null;
  try { m = g.move({ from, to, promotion: promotion || undefined }); } catch (e) { m = null; }
  if (!m) return false;
  history.push({ fen: curFen, lastMove });
  future = [];
  ownWork = true;
  setPosition(g.fen(), 'played on panel: ' + m.san, { lastMove: { from, to } });
  if (stopFollowing()) setStatus('Follow paused while you play moves here. Press Snapshot to go back to the real position.');
  return true;
}

function showPromo() {
  const box = $('promo');
  box.innerHTML = '';
  const card = document.createElement('div');
  card.className = 'promo-card';
  const names = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' };
  for (const t of ['q', 'r', 'b', 'n']) {
    const btn = document.createElement('button');
    btn.className = 'promo-btn';
    btn.dataset.piece = t;
    btn.title = 'Promote to ' + names[t];
    const img = document.createElement('img');
    img.src = pieceSrc(pendingPromo.color === 'w' ? t.toUpperCase() : t);
    img.alt = names[t];
    img.draggable = false;
    btn.appendChild(img);
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const p = pendingPromo;
      hidePromo();
      if (p) tryMove(p.from, p.to, t);
    };
    card.appendChild(btn);
  }
  box.appendChild(card);
  box.hidden = false;
}

function hidePromo() {
  pendingPromo = null;
  const box = $('promo');
  box.hidden = true;
  box.innerHTML = '';
  renderBoard();
}

function undoMove() {
  if (page.locked) return;
  const prev = history.pop();
  if (!prev) return;
  future.push({ fen: curFen, lastMove });
  setPosition(prev.fen, 'undo', { lastMove: prev.lastMove });
}

function redoMove() {
  if (page.locked) return;
  const next = future.pop();
  if (!next) {
    // following a video and looking back: → at the end catches up with the video
    if (follow.mode && track.live && !atLive()) {
      history.push({ fen: curFen, lastMove });
      setPosition(track.live, `${followed()}: caught up`, { lastMove: track.liveLast, live: true });
    }
    return;
  }
  history.push({ fen: curFen, lastMove });
  setPosition(next.fen, 'redo', { lastMove: next.lastMove });
}

let ghost = null;
$('board').addEventListener('pointerdown', (e) => {
  if (editor.isOpen()) { editor.pointer('down', e); return; }
  if (!game || e.button !== 0 || pendingPromo || page.locked) return;
  const sq = squareAt(e.clientX, e.clientY);
  if (!sq) return;
  if (sel && sel !== sq) {
    const r = tryMove(sel, sq);
    if (r === true) { sel = null; return; }
    if (r === 'promo') { sel = null; renderBoard(); return; }
  }
  const piece = game.get(sq);
  if (piece) {
    sel = sq;
    dragFrom = sq;
    ghost = startGhost(letterOf(piece), $('board'), e.clientX, e.clientY);
    try { $('board').setPointerCapture(e.pointerId); } catch (err) { /* synthetic event */ }
  } else {
    sel = null;
  }
  renderBoard();
});
$('board').addEventListener('pointermove', (e) => {
  if (editor.isOpen()) { editor.pointer('move', e); return; }
  if (ghost) ghost.move(e.clientX, e.clientY);
});
$('board').addEventListener('pointerup', (e) => {
  if (editor.isOpen()) { editor.pointer('up', e); return; }
  if (!ghost) return;
  const from = dragFrom;
  ghost.remove(); ghost = null; dragFrom = null;
  const to = squareAt(e.clientX, e.clientY);
  if (to && to !== from) {
    const r = tryMove(from, to);
    if (r === true) { sel = null; return; }
    if (r === 'promo') { sel = null; renderBoard(); return; }
  }
  renderBoard(); // dropped on the same square (keeps the selection for click-click) or illegal
});
$('board').addEventListener('pointercancel', (e) => {
  if (editor.isOpen()) { editor.pointer('cancel', e); return; }
  if (ghost) { ghost.remove(); ghost = null; dragFrom = null; renderBoard(); }
});

// Keyboard: ← undo, → redo, Esc deselect / cancel promotion (ignored while typing in a field or in a sheet).
document.addEventListener('keydown', (e) => {
  if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target && e.target.tagName) || '')) return;
  if (upsellOpen()) { if (e.key === 'Escape') closeUpsell(); return; }
  if (editor.isOpen() || cropSheet.isOpen()) return; // they have their own keys
  if (e.key === 'ArrowLeft') { e.preventDefault(); undoMove(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); redoMove(); }
  else if (e.key === 'Escape') { if (pendingPromo) hidePromo(); else { sel = null; renderBoard(); } }
});

function sqCenter(name) {
  const f = name.charCodeAt(0) - 97, r = 8 - +name[1];
  const x = flipped ? 7 - f : f, y = flipped ? 7 - r : r;
  return [x + 0.5, y + 0.5];
}

// Geometry is in board squares. Start analysis arrows clear of the piece at the origin.
const ARROW_STYLE = {
  best: { color: '#00795c', width: 0.155, opacity: 0.97, headScale: 0.98, inset: 0.31 },
  alternative: { color: '#005b58', width: 0.09, opacity: 0.49, headScale: 0.74, inset: 0.31 },
  premove: { color: '#e5484d', width: 0.12, opacity: 0.55, headScale: 1, inset: 0 },
};

function arrow(uci, kind) {
  const { color, width, opacity, headScale, inset } = ARROW_STYLE[kind];
  const [x1, y1] = sqCenter(uci.slice(0, 2));
  const [x2, y2] = sqCenter(uci.slice(2, 4));
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
  const ux = dx / len, uy = dy / len, head = 0.38;
  const ex = x2 - ux * head * 0.8, ey = y2 - uy * head * 0.8;
  const half = head * 0.6 * headScale;
  return `<g class="${kind}" opacity="${opacity}" fill="${color}" stroke="${color}">
    <line x1="${x1 + ux * inset}" y1="${y1 + uy * inset}" x2="${ex}" y2="${ey}" stroke-width="${width}" stroke-linecap="round"/>
    <polygon stroke="none" points="${x2},${y2} ${ex - uy * half},${ey + ux * half} ${ex + uy * half},${ey - ux * half}"/>
  </g>`;
}

// Moves made ahead of time in the video, or in the picture just read: red, like the squares they come from.
const premoveArrows = () => (atLive() && follow.mode === 'video' ? track.premoves : shotPremove && shotPremove.fen === curFen ? [shotPremove] : [])
  .map((m) => arrow(m.from + m.to, 'premove')).join('');

// ---------- only the eval bar ----------
// The host draws it (evalbar.js); this decides what it shows. It must never show a number that is wrong for a moment:
//   - a search is only shown from depth 8 on (a few milliseconds): what it says before that still jumps about
//   - until then, and while the video shows no board, the last number stays
//   - nothing is shown before a position has been read

const BAR_DEPTH = 8;
let barEval = null;    // the last evaluation shown: { fen, pct, score, full, best, depth, over }
let barProblem = '';   // why there is nothing to follow
let ownWork = false;   // the position here was set up by the person: do not replace it by following something unasked
let barSent = '', barAt = 0;

function shortScore(l) { // at most four characters: it stands in a bar 20 px wide; which end it is at says who is ahead
  if (l.mate != null) return 'M' + Math.abs(l.mate);
  const v = Math.abs(l.cp) / 100;
  return v < 10 ? v.toFixed(1) : String(Math.round(v));
}

const LOCK_COPY = {
  game: { title: 'Game in progress', bar: 'Off during the game', done: 'The game is over. Press Snapshot to review it.' },
  puzzle: { title: 'Puzzle in progress', bar: 'Off until the puzzle is finished', done: 'The puzzle is finished.' },
  lobby: { title: 'Analysis paused', bar: 'Analysis paused', done: '' },
};
const lockCopy = (kind) => LOCK_COPY[kind] || LOCK_COPY.game;

function barState() {
  if (page.locked) return { state: 'locked', text: lockCopy(page.kind).bar };
  if (follow.mode === 'video') {
    if (follow.state === 'start') return { state: 'busy', text: 'Finding the board…' };
    if (follow.state === 'seek') return { state: 'wait', text: 'Looking for a board…' };
    if (follow.state === 'empty') return { state: 'wait', text: 'Waiting for the game to start' };
    if (follow.warned) return { state: 'wait', text: 'The board is hard to read right now' };
    return { state: 'live', text: follow.others.length > 1 ? boardLabel() : 'Following the video' };
  }
  if (follow.mode === 'dom') return { state: 'live', text: 'Following this page' };
  if (barProblem) return { state: 'err', text: barProblem };
  return { state: 'off', text: ownWork ? 'Your position. Not following.' : 'Not following' };
}

function pushBar(done = false) {
  if (!barMode) return;
  const over = game && game.isGameOver();
  const top = page.locked || impossible ? null : engine.lines[0];
  if (page.locked || (follow.mode && !track.live) || (!follow.mode && curFen === START)) barEval = null;
  else if (over) {
    const mate = game.isCheckmate(), white = game.turn() === 'b';
    barEval = { fen: curFen, pct: whiteShare(null), score: mate ? (white ? '1-0' : '0-1') : '½', full: mate ? 'Checkmate' : 'Draw', best: '', depth: 0, over: true };
  } else if (top && top.pv.length && (top.depth >= BAR_DEPTH || done || top.mate != null)) {
    let best = top.pv[0];
    try { best = new Chess(curFen).move({ from: best.slice(0, 2), to: best.slice(2, 4), promotion: best[4] }).san; } catch (e) { /* as it is */ }
    barEval = { fen: curFen, pct: whiteShare(top), score: shortScore(top), full: fmtScore(top), best, depth: top.depth, over: false };
  }
  const e = barEval || { pct: null };
  const now = e.fen === curFen; // the best move belongs to one position only
  const msg = {
    type: 'eval', ...barState(), pct: e.pct, score: e.score || '', full: e.full || '', best: now ? e.best : '', depth: now ? e.depth : 0, over: !!e.over,
    black: flipped, turn: barEval && !over ? game.turn() : null, guess: turnGuess, following: !!follow.mode, boards: follow.others.length,
  };
  const key = JSON.stringify(msg);
  if (key === barSent) return;
  barSent = key;
  barAt = Date.now();
  parent.postMessage(msg, '*');
}

// Straight from the engine's message, without a timer: Chrome slows timers down in a frame it thinks nobody sees.
function barLines(done) {
  if (done || !barEval || barEval.fen !== curFen || Date.now() - barAt > 90) pushBar(done);
}

function setBarMode(on) {
  if (on === barMode) { barSent = ''; pushBar(); return; }
  barMode = on;
  barSent = '';
  barProblem = '';
  autoTried = false;
  barRetries = 0;
  if (on) {
    if (follow.mode) catchUp(); // the bar is about what the video shows now
    autoFollow();
  }
  analyse(); // with one line for the bar, with all of them for the panel
  if (on) pushBar(); else { renderBoard(); renderAnalysis(); }
}

// With only the bar on screen there is no Follow button in sight: it follows by itself, once for each video or board.
let autoTried = false, barRetries = 0;
function autoFollow() {
  if (!barMode || autoTried || follow.mode || page.locked || ownWork || !(page.board || page.video)) return;
  autoTried = true;
  $('auto').checked = true;
  $('auto').onchange();
}

function barCommand(command) {
  if (command === 'follow') {
    barProblem = '';
    ownWork = false;
    autoTried = true;
    $('auto').checked = !follow.mode;
    $('auto').onchange();
  } else if (command === 'turn') otherTurn();
  else if (command === 'next') nextBoard();
  pushBar();
}

// White's share of the eval bar, 0 to 100.
function whiteShare(top) {
  if (game && game.isGameOver()) return !game.isCheckmate() ? 50 : game.turn() === 'w' ? 0 : 100;
  if (!top) return 50;
  if (top.mate != null) return top.mate > 0 ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-top.cp / 250)) - 1);
}

// The two things read at a glance roll into place when they change (Apple's "numeric content transition"); while the
// engine is still changing its mind, not more often than the eye can follow.
const rolled = { bestMove: { text: '', at: 0 }, bestEval: { text: '', at: 0, v: 0 } };
function rollChanged() {
  let calm = false;
  try { calm = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* no such setting */ }
  for (const id of ['bestMove', 'bestEval']) {
    const el = $(id), r = rolled[id], text = el.textContent, now = Date.now();
    if (!text || text === '—' || text === r.text) continue;
    const v = parseFloat(text.replace('M', '9')) || 0, up = id === 'bestMove' || v >= r.v;
    Object.assign(r, { text, v });
    if (calm || !el.animate || now - r.at < 600) continue;
    r.at = now;
    el.animate([{ transform: `translateY(${up ? 40 : -40}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  }
}

function renderAnalysis() {
  document.body.style.setProperty('--lines', String(Math.min(limits.maxLines, +$('multipv').value || 3)));
  if (barMode) { pushBar(); return; }
  const lines = page.locked ? [] : engine.lines;
  const top = lines[0];
  $('bestMove').textContent = '—';
  $('bestEval').textContent = '';
  $('depth').textContent = '';
  $('lines').innerHTML = '';
  const ahead = premoveArrows();
  $('arrows').innerHTML = ahead;
  $('evalbar').classList.toggle('flipped', flipped);
  if (page.locked) { renderBoard(); return; }
  if (game && game.isGameOver()) {
    $('bestMove').textContent = game.isCheckmate() ? 'Checkmate' : 'Draw';
    $('bestEval').textContent = game.isCheckmate() ? (game.turn() === 'w' ? '0-1' : '1-0') : '½-½';
    $('evalfill').style.height = whiteShare(null) + '%';
    rollChanged();
    renderBoard();
    return;
  }
  if (!top || !top.pv.length) { renderBoard(); return; }

  const g = new Chess(curFen);
  let san = top.pv[0];
  try { san = g.move({ from: top.pv[0].slice(0, 2), to: top.pv[0].slice(2, 4), promotion: top.pv[0][4] }).san; } catch (e) {}
  $('bestMove').textContent = san;
  $('bestEval').textContent = fmtScore(top);
  $('depth').textContent = 'depth ' + top.depth;
  rollChanged();

  let svg = '';
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (!l || !l.pv.length) continue;
    svg += arrow(l.pv[0], i === 0 ? 'best' : 'alternative');
  }
  $('arrows').innerHTML = ahead + svg;

  $('lines').innerHTML = lines
    .map((l) => l && l.pv.length
      ? `<div class="line"><b class="${scoreClass(l)}">${fmtScore(l)}</b> ${pvToSan(curFen, l.pv)}</div>` : '')
    .join('');

  // eval bar (White's share; it turns with the board)
  $('evalfill').style.height = whiteShare(top) + '%';
  renderBoard();
}

// Whose move it is, on the card. `turnGuess`: nothing in the picture said so.
let turnGuess = false;
function renderTurn() {
  const over = !game || game.isGameOver() || !!impossible;
  $('turnBtn').hidden = over;
  if (over) return;
  const black = game.turn() === 'b';
  $('turnBtn').className = (black ? 'b' : 'w') + (turnGuess ? ' guess' : '');
  $('turnText').textContent = `${black ? 'Black' : 'White'} to move${turnGuess ? '?' : ''}`;
  $('turnBtn').title = turnGuess ? 'A guess: the picture does not show whose move it is. Click to change it' : 'Whose move it is. Click to change it';
  $('turnBtn').setAttribute('aria-label', `${$('turnText').textContent}. Change it`);
}

function setStatus(msg, err = false) {
  $('status').textContent = msg;
  $('status').className = err ? 'err' : '';
}

// ---------- flow ----------

// opts: lastMove (highlight), scanWeak (squares to outline: the position came from a picture),
//       keep (same pieces as before: leave the scan note and outlines alone),
//       live (this is what the followed video or page shows now),
//       guess (whose move it is is not known), leaned (...but the engine has been asked which side is likelier)
function setPosition(rawFen, src, opts = {}) {
  let fen, next;
  try {
    fen = normalizeFen(rawFen);
    next = new Chess(fen);
    impossible = checkPosition(gridFromGame(next), next.turn());
  } catch (e) {
    setStatus('Invalid position: ' + (e.message || e), true);
    return false;
  }
  game = next;
  curFen = fen;
  if (opts.live) track.live = curFen; // before anything is drawn: the strip compares the two
  sel = null;
  lastMove = opts.lastMove || null;
  if (!opts.keep) {
    scanInfo = opts.scanWeak ? { weak: opts.scanWeak } : null;
    if (!opts.scanWeak) hideNote();
  }
  if (pendingPromo) { pendingPromo = null; $('promo').hidden = true; $('promo').innerHTML = ''; }
  $('fen').value = fen;
  if (impossible) setStatus('This cannot be a real position, so it is not analysed. ' + impossible, true);
  else setStatus(src ? 'Source: ' + src : '');
  turnGuess = !!opts.guess;
  if (impossible || game.isGameOver()) engine.stop(); else if (turnGuess && !opts.leaned) lean(); else analyse();
  renderTurn();
  renderBoard();
  renderAnalysis();
  renderMoves();
  renderLive();
  return true;
}

// ---------- the note under the board ----------
// What was read from a picture, how sure the reader is, and what to do about it.

function showNote({ kind = 'info', text, actions = [] }) {
  if (kind === 'err') barProblem = text;
  const n = $('scanNote');
  n.className = kind === 'info' ? 'note' : `note ${kind}`;
  $('noteText').textContent = text;
  const box = $('noteActions');
  box.textContent = '';
  for (const a of actions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = a.label;
    b.onclick = a.run;
    box.appendChild(b);
  }
  n.hidden = false;
}

function hideNote() {
  $('scanNote').hidden = true;
  $('noteText').textContent = $('noteActions').textContent = '';
  lastShot = null; // the picture is only kept while its note can still offer to select the board on it
}

$('noteClose').onclick = () => {
  hideNote();
  if (scanInfo) { scanInfo = null; renderBoard(); } // acknowledged: drop the outlines too
};

// ---------- fair play ----------
// While a game is being played on this tab, nothing is read and nothing is analysed. The host (content.js) decides;
// every read it is asked for is refused while locked, so this is only what the panel shows.

const LOCKABLE = ['snap', 'editBtn', 'pictureBtn', 'auto', 'undo', 'redo', 'flip', 'fen', 'go', 'openLichess', 'openChesscom', 'copyFen', 'turnBtn', 'depthMax', 'multipv', 'moreBtn'];

function applyLock(was = null) { // was: what it was locked for
  const on = !!page.locked;
  document.body.classList.toggle('locked', on);
  $('lock').hidden = !on;
  $('lockText').textContent = page.reason || '';
  $('lockTitle').textContent = lockCopy(page.kind).title;
  for (const id of LOCKABLE) $(id).disabled = on;
  $('followChip').classList.toggle('off', on);
  if (on) {
    stopFollowing();
    engine.stop();
    if (busy) { cycle++; flow.cancel(); setBusy(false); }
    if (editor.isOpen()) $('eCancel').onclick();
    if (cropSheet.isOpen()) cropSheet.close();
    hideNote();
    sel = null;
    setStatus('');
  } else if (wasLocked) {
    autoTried = false;
    if (was === 'puzzle' && page.board && !barMode) {
      // what people want now is to see why: keep in step with the page's board, also while they step back through it
      $('auto').checked = true;
      $('auto').onchange();
      setStatus('The puzzle is finished. Following the board.');
    } else {
      setStatus(lockCopy(was).done);
      analyse();
    }
  }
  wasLocked = on;
  renderAnalysis();
  renderMoves();
  renderLive();
  updateFollowChip();
}
let wasLocked = false;

function updateFollowChip() {
  const chip = $('followChip'), on = !!follow.mode;
  document.body.classList.toggle('can-follow', on || page.board || page.video);
  $('followLabel').textContent = on ? 'Following' : page.video && !page.board ? 'Follow video' : 'Follow';
  chip.classList.toggle('seeking', on && ['start', 'seek'].includes(follow.state));
  chip.title = on ? 'Following. Click to stop' : page.board ? 'Keep the board in step with the board on this page' : 'Keep the board in step with the video as it plays';
}

// ---------- reading the page, a video or the screen ----------

// Requests to the host page, answered by a message carrying the same id.
const waits = new Map(); // `${answerType}:${id}` -> { resolve, timer }
let nextId = 0;
function ask(type, answerType, timeoutMs, onTimeout, extra = {}) {
  return new Promise((resolve) => {
    const id = ++nextId;
    const key = `${answerType}:${id}`;
    const timer = setTimeout(() => { if (waits.delete(key)) resolve(onTimeout); }, timeoutMs);
    waits.set(key, { resolve, timer });
    parent.postMessage({ ...extra, type, id, auto: false }, '*');
  });
}
function answered(d) {
  const key = `${d.type}:${d.id}`;
  const w = waits.get(key);
  if (!w) return false;
  waits.delete(key);
  clearTimeout(w.timer);
  w.resolve(d);
  return true;
}

// The host takes screenshots (it hides this panel first so the panel is not in the picture).
const captureTab = () => ask('capture', 'captured', 8000, { ok: false, error: 'The page did not answer. Paste a screenshot instead.' });
// The board as the page's own data describes it, or null.
const snapshotOnce = () => ask('snapshot', 'snapshot', 2500, null);
// The current picture of the video on the page (at most maxEdge pixels wide or tall).
const videoFrame = (maxEdge = 1920) => ask('videoFrame', 'videoFrame', 5000, { ok: false, error: 'The page did not answer.' }, { maxEdge });

function askSnapshot(auto) { // fire and forget: Follow polling on a chess site
  parent.postMessage({ type: 'snapshot', auto }, '*');
}

window.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'toggleCompact') { setCompact(!compact); return; }
  if (d.type === 'view') { setBarMode(!!d.bar); return; }
  if (d.type === 'bar') { barCommand(d.command); return; }
  if (d.type === 'page') { onPage(d); return; }
  if (d.type === 'shown') { onShown(!!d.visible); return; }
  // A frame or thumbnail can already be queued when the viewer selects another board.
  if (d.watchId !== undefined && d.watchId !== watchId) return;
  if (d.type === 'followFrame') { onFollowFrame(d); return; }
  if (d.type === 'followTiles') { onFollowTiles(d); return; }
  if (d.type === 'followError') { onFollowError(d.error); return; }
  if (d.id && answered(d)) return;
  if (d.type !== 'snapshot' || d.id) return;
  // a Follow tick on a chess site
  if (d.locked) { onPage({ ...page, locked: true, reason: d.reason || page.reason }); return; }
  if (!d.fen || editor.isOpen() || cropSheet.isOpen()) return; // nothing to show, or busy editing
  if (follow.mode === 'dom') followPage(d);
});

// A side to move that was only guessed (no last move on the page) and cannot be: it is the other side's.
function sureTurn(d) {
  if (!/guessed/.test(d.src || '')) return d.fen;
  try {
    const f = d.fen.split(' '), grid = placementToGrid(f[0]), other = f[1] === 'w' ? 'b' : 'w';
    if (checkPosition(grid, f[1]) && !checkPosition(grid, other)) { f[1] = other; return f.join(' '); }
  } catch (e) { /* setPosition says what is wrong */ }
  return d.fen;
}

// The page's board is shown the way the page shows it, until the person turns the one here around.
let pageBlack = null;
function sameWayUp(d) {
  if (typeof d.black !== 'boolean' || d.black === pageBlack) return;
  pageBlack = d.black;
  if (flipped !== d.black) { flipped = d.black; renderBoard(); renderAnalysis(); }
}

// Follow on a chess site: what the page's board shows now. Moves are played as moves, so there is a list of them, and
// stepping back and forth on the page steps back and forth here.
function followPage(d) {
  sameWayUp(d);
  const fen = sureTurn(d);
  if (fen === lastAutoFen) return;
  lastAutoFen = fen;
  const base = track.live, place = fen.split(' ')[0];
  const jump = () => {
    history = []; future = [];
    if (!setPosition(fen, d.src, { live: true })) return;
    Object.assign(track, { liveLast: null, recent: [] });
  };
  if (!base) { jump(); return; }
  if (place === base.split(' ')[0]) { // the same pieces: only the turn or castling is better known now
    if (atLive()) setPosition(fen, d.src, { keep: true, lastMove, live: true }); else track.live = fen;
    return;
  }
  const at = (same) => {
    if (!atLive()) return false;
    const k = timeline().findLastIndex(same);
    if (k < 0) return false;
    goTo(k, true);
    Object.assign(track, { live: curFen, liveLast: lastMove, recent: [] });
    return true;
  };
  if (at((p) => p.fen === fen)) return;
  const line = findLine(base, place, { maxPly: 3, prior: track.recent });
  if (line) {
    const last = line.moves[line.moves.length - 1];
    if (!/guessed/.test(d.src || '')) last.fen = fen; // the page knows the move counters and castling exactly
    playLive(line.moves);
    return;
  }
  if (at((p) => p.fen.split(' ')[0] === place)) return;
  jump();
}

function onPage(info) {
  const had = page;
  page = { site: info.site || null, locked: !!info.locked, kind: info.kind || null, reason: info.reason || '', board: !!info.board, video: !!info.video };
  const lockChanged = page.locked !== had.locked || (page.locked && (page.reason !== had.reason || page.kind !== had.kind));
  if (page.board !== had.board || page.video !== had.video) autoTried = false;
  if (lockChanged) applyLock(had.kind); else updateFollowChip();
  // A stream that is buffering or changing quality has no picture for a moment: only a video that stays away ends
  // Follow.
  clearTimeout(videoGone);
  videoGone = null;
  if (follow.mode === 'video' && !page.video) {
    videoGone = setTimeout(() => { if (follow.mode === 'video' && !page.video) stopFollowing(); }, 20000);
  }
  autoFollow();
}
let videoGone = null;

function onShown(visible) {
  if (visible === shown) return;
  shown = visible;
  if (!visible) {
    stopFollowing();
    engine.stop();
  } else {
    analyse();
    renderAnalysis();
    refreshPlan();
    autoTried = false;
    autoFollow();
  }
}

const STAGE_LABEL = { capturing: 'Capturing…', loading: 'Loading reader…', locating: 'Finding board…', reading: 'Reading pieces…' };
const SNAP_TITLE = $('snap').title;
let busy = false;
let cycle = 0;       // bumps whenever a read starts or is cancelled; a late answer from an older read is ignored

function setBusy(on, label) {
  busy = on;
  $('snap').classList.toggle('busy', on);
  $('snap').setAttribute('aria-busy', on ? 'true' : 'false');
  $('snap').title = on ? 'Click to cancel' : SNAP_TITLE;
  $('snapLabel').textContent = on ? label || 'Reading…' : 'Snapshot';
}

const flow = createScanFlow({
  capture: captureTab,
  makeScanner: (onStage) => createScanner({ onStage }),
  onStage: (stage) => { if (busy && STAGE_LABEL[stage]) $('snapLabel').textContent = STAGE_LABEL[stage]; },
});

function lowMemoryHint() {
  if (weakDevice()) setStatus('This device is on the slow side, so reading a picture may take a few seconds.');
}

// Picture scans have a daily allowance on the free plan (unlimited for now, see plan.js). Returns false (and explains)
// when today's are used up.
async function canScan() {
  if (premium) return true;
  left = await scansLeft(false);
  updatePlanText();
  if (left > 0) return true;
  openUpsell('scans');
  return false;
}

async function countScan(out) {
  if (premium || !out.ok || !out.result || out.result.pieces < 3) return;
  left = await useScan(false);
  updatePlanText();
}

// Read the current video frame. -> the scan flow's outcome, or null when there is no readable video.
let videoRefused = false; // the site does not let its video be read at all
async function readVideo(expectedWatch) {
  const v = await videoFrame();
  if (v.locked) { onPage({ ...page, locked: true, reason: v.error }); return { ok: false, kind: 'cancelled' }; }
  if (expectedWatch !== undefined && expectedWatch !== watchId) return null;
  videoRefused = !!v.tainted;
  if (!v.ok || !v.blob) return null;
  const out = await flow.scanBlob(v.blob, null, 'video');
  out.frameSize = v.size;
  return out;
}

// Snapshot: the page's own board data when the page has a chess board (exact, with turn and castling),
// otherwise the video on the page, otherwise a picture of the whole screen. Shift+click always takes the screenshot.
async function snapshot(ev) {
  if (page.locked) return;
  if (busy) { cycle++; flow.cancel(); setBusy(false); setStatus('Cancelled.'); return; }
  const token = ++cycle;
  lastAutoFen = null;
  hideNote();
  setBusy(true, 'Reading…');
  const shift = !!(ev && ev.shiftKey);
  if (!shift) {
    const s = await snapshotOnce();
    if (token !== cycle) return;
    if (s && s.locked) { setBusy(false); onPage({ ...page, locked: true, reason: s.reason }); return; }
    if (s && s.fen) {
      setBusy(false);
      history = []; future = [];
      ownWork = false;
      pageBlack = null;
      sameWayUp(s);
      setPosition(sureTurn(s), s.src);
      return;
    }
  }
  if (!(await canScan())) { if (token === cycle) setBusy(false); return; }
  if (token !== cycle) return;
  lowMemoryHint();
  if (!shift && page.video) {
    setBusy(true, 'Reading video…');
    const out = await readVideo();
    if (token !== cycle) return;
    if (out && (out.kind === 'cancelled' || (out.ok && out.result.pieces >= 3))) {
      setBusy(false);
      if (out.ok) { rememberVideoBoard(out); countScan(out); }
      handleOutcome(out);
      return;
    }
    // no board in the video picture (or it can't be read): look at the whole screen instead
  }
  const out = await flow.scanScreen();
  if (token !== cycle) return;
  setBusy(false);
  countScan(out);
  handleOutcome(out);
}

// A picture the person chose, pasted or dropped, or the boxed part of the last one.
async function readPicture(blob, crop = null) {
  if (page.locked) return;
  // A crop can come from a Snapshot or from the frame offered while Follow looks for a board.
  const fromVideo = crop && (blob === seek.frame?.blob ? seek.frame.size : blob === lastShot && shotFrame);
  if (busy) { cycle++; flow.cancel(); }
  const token = ++cycle;
  hideNote();
  setBusy(true, 'Reading…');
  if (!(await canScan())) { if (token === cycle) setBusy(false); return; }
  lowMemoryHint();
  const out = await flow.scanBlob(blob, crop, fromVideo ? 'video' : 'picture');
  if (token !== cycle) return;
  setBusy(false);
  countScan(out);
  if (fromVideo) {
    out.frameSize = fromVideo;
    if (out.ok && out.result.pieces >= 3) rememberVideoBoard(out, true); // Follow then watches the selected area
  }
  handleOutcome(out);
}

function acceptPicture(file) {
  if (!file || !/^image\//.test(file.type || '')) {
    showNote({ kind: 'err', text: 'That is not a picture. Use a PNG, JPEG or WebP image.' });
    return;
  }
  readPicture(file);
}

function handleOutcome(out) {
  if (out.kind === 'cancelled') return;
  if (out.blob) { lastShot = out.blob; shotFrame = out.source === 'video' ? out.frameSize || null : null; }
  if (out.ok) { applyScan(out); return; }
  const pick = { label: 'Choose a picture…', run: () => $('pictureInput').click() };
  const select = { label: 'Select board…', run: openCrop };
  if (out.kind === 'capture') {
    showNote({ kind: 'err', text: out.error, actions: [pick] });
  } else {
    showNote({
      kind: 'err',
      text: 'The board could not be read: ' + out.error,
      actions: [{ label: 'Try again', run: () => (out.blob ? readPicture(out.blob) : snapshot()) }, select, pick],
    });
  }
}

function openCrop() { if (lastShot) cropSheet.open(lastShot); }

// A square as drawn in the picture (row, column from the top-left) to its name.
const drawnSquare = (r, c, blackAtBottom) => (blackAtBottom ? squareName(7 - r, 7 - c) : squareName(r, c));
// The same square seen from the other end of the board (a1 <-> h8).
const rotateSquare = (name) => squareName(+name[1] - 1, 104 - name.charCodeAt(0));
const weakSquares = (res, black) => {
  const weak = new Set();
  (res.squareConfidence || []).forEach((c, i) => { if (c < WEAK) weak.add(drawnSquare(i >> 3, i & 7, black)); });
  return weak;
};

// Whose move it is. A picture has no "White to move" in it, but it often shows it all the same (`known`):
//   1. the two coloured squares of the last move
//   2. the players' clocks: the one that runs is lit (scanner/clock.js)
//   3. only one side can be to move (the other king is in check), or it is the starting position
// Otherwise it is a guess, and the card says so ("White to move?", one click changes it): the side for which the game
// is closer to level (lean), until a clock is seen ticking (watchClocks) or a move is played.
function readTurn(res, grid, black) {
  const m = res.moved;
  if (m && !checkPosition(grid, m.white ? 'b' : 'w')) {
    return { turn: m.white ? 'b' : 'w', known: true, last: { from: squareName(m.from[0], m.from[1]), to: squareName(m.to[0], m.to[1]) } };
  }
  const lit = res.clock && sideAt(res.clock, black);
  if (lit && !checkPosition(grid, lit)) return { turn: lit, known: true, last: null };
  const turn = guessTurn(grid);
  return { turn, known: gridToPlacement(grid) === START_PLACEMENT || onlyOneSide(grid), last: null };
}
const sideAt = (end, black) => ((end === 'bottom') !== !!black ? 'w' : 'b');
const onlyOneSide = (grid) => !checkPosition(grid, 'w') !== !checkPosition(grid, 'b');

// Nothing in the picture says whose move it is. Most positions in most games are fairly level, and it is rarely the
// move of someone who could simply take a piece: of the two, the side for which the engine sees the smaller advantage
// either way was right in 401 of 555 positions from real games, against half for a fixed guess.
const LEAN_DEPTH = 9;
let leanTimer = null;
function lean() {
  clearTimeout(leanTimer);
  if (!game || page.locked || !shown || editor.isOpen()) return;
  const fen = curFen, turn = game.turn() === 'w' ? 'b' : 'w';
  if (checkPosition(gridFromGame(game), turn)) { analyse(); return; }
  const f = fen.split(' ');
  let answered = false;
  const go = (scores) => {
    if (answered) return;
    answered = true;
    clearTimeout(leanTimer);
    if (curFen !== fen) return;
    if (turnGuess && scores && scores[0] != null && scores[1] != null && scores[1] < scores[0]) turnTo(turn, { guess: true, leaned: true });
    else analyse();
  };
  leanTimer = setTimeout(() => go(null), 1500); // an engine that is still loading: do not wait for it
  engine.probe([fen, [f[0], turn, f[2], '-', '0', '1'].join(' ')], LEAN_DEPTH, go);
}

// The clocks beside the board in a playing video: the one that ticks says whose move it is. Looked at for a few
// seconds, while the panel already shows its best guess. scanned: the position is from the whole picture just taken.
const clocks = { run: 0 };
async function watchClocks(board, scanned = true) {
  const run = ++clocks.run, place = curFen && curFen.split(' ')[0], black = flipped, t0 = Date.now();
  const on = () => run === clocks.run && turnGuess && shown && !page.locked && page.video && !editor.isOpen() && curFen.split(' ')[0] === place;
  let watch = new ClockWatch(scanned), first = scanned, looked = 0;
  while (board && on() && looked < 9000 && Date.now() - t0 < 60000) {
    const d = await ask('clockLook', 'clockLook', 2500, null, { board, first });
    if (!d || !d.ok || !on()) return;
    if (d.px) {
      const seen = watch.add(d);
      if (seen === 'moved') {
        if (follow.mode !== 'video') return; // the video has gone on; this position is not on screen any more
        watch = new ClockWatch(); // Follow says whether that was a move
      } else if (seen) {
        sureOf(sideAt(seen, black), 'the clock');
        return;
      }
    }
    first = false;
    const gap = d.paused ? 1000 : 280;
    if (!d.paused) looked += gap;
    await new Promise((resolve) => setTimeout(resolve, gap));
  }
}
// Whose move it is, now for certain.
function sureOf(turn, why) {
  if (!game || !turnGuess) return;
  if (turn !== game.turn()) {
    if (checkPosition(gridFromGame(game), turn)) return;
    turnTo(turn);
    setStatus(`${turn === 'w' ? 'White' : 'Black'} to move, says ${why}.`);
    return;
  }
  turnGuess = false;
  renderTurn();
  pushBar();
}

// The same position with the other side to move (when that is possible).
function otherTurn() {
  if (!game || page.locked) return;
  const turn = game.turn() === 'w' ? 'b' : 'w';
  const bad = checkPosition(gridFromGame(game), turn);
  if (bad) { setStatus(`It cannot be ${turn === 'w' ? 'White' : 'Black'} to move here. ${bad}`, true); return; }
  turnTo(turn);
}
function turnTo(turn, opts = {}) {
  const live = follow.mode && atLive();
  const f = curFen.split(' ');
  f[1] = turn;
  f[3] = '-';
  setPosition(f.join(' '), undefined, { ...opts, keep: true, lastMove, live });
  if (live && track.refFen) track.refFen = curFen;
}

// Show a position that came from a picture straight on the board and start analysing it.
// If it cannot be a real position, open the editor on it instead so it can be fixed.
let shotPremove = null; // the premove taken back from the picture that was read: { from, to, fen }
function applyScan(out, asDrawn = false) {
  const res = out.result;
  const black = res.bottom === 'black';
  const drawn = black ? rotateGrid(res.grid) : res.grid;
  // chess.com draws a premove as if it had been played
  const pre = asDrawn ? null : takeBack(drawn.flat().map((p) => p || '.'), res.red || [], res.lit || []);
  if (pre && !res.orientationUnsure && adoptWithout(pre, out, black)) return;
  const grid = drawn;
  const weak = weakSquares(res, black);
  const { turn, known, last } = readTurn(res, grid, black);
  const castle = homeCastling(grid);
  const select = { label: 'Select board…', run: openCrop };
  if (checkPosition(grid, turn)) {
    if (res.pieces < 3) {
      showNote({
        kind: 'err',
        text: `I could not find a chess board in the ${out.source}. Select the board, or try a clearer picture.`,
        actions: [select, { label: 'Choose a picture…', run: () => $('pictureInput').click() }],
      });
      return;
    }
    openEditor({ grid, flipped: black, turn, castle, weak });
    return;
  }
  const following = follow.mode === 'video' && out.source === 'video';
  adopt({ grid, flipped: black, turn, known, last, castle, weak, src: `scanned from the ${out.source}`, unsure: res.orientationUnsure, verb: following ? 'Following the video' : `Scanned from the ${out.source}` });
}

// A picture with a premove in it. When nothing else explains it, the position without the premove is taken at once.
// Otherwise the picture is taken as it is drawn, and one click takes the premove back.
function adoptWithout(pre, out, black, asked = false) {
  const grid = Array.from({ length: 8 }, (_, r) => pre.cells.slice(r * 8, r * 8 + 8).map((p) => (p === '.' ? null : p)));
  const turn = pre.white ? 'b' : 'w'; // it is the other side's move, or it would have been played
  if (checkPosition(grid, turn)) return false;
  const name = (i) => squareName(i >> 3, i & 7), from = name(pre.from), to = name(pre.to);
  const back = { label: 'As drawn', run: () => applyScan(out, true) };
  if (!pre.sure && !asked) {
    applyScan(out, true);
    if (!editor.isOpen()) {
      showNote({
        kind: 'warn', text: `${from}–${to} looks like a premove (red squares). If it is, it has not been played and the score is wrong.`,
        actions: [{ label: 'Take it back', run: () => adoptWithout(pre, out, black, true) }, { label: 'Edit', run: editCurrent }],
      });
    }
    return true;
  }
  const weak = weakSquares(out.result, black);
  weak.delete(from); weak.delete(to);
  if (pre.hidden) weak.add(to);
  adopt({ grid, flipped: black, turn, known: true, castle: homeCastling(grid), weak, src: `scanned from the ${out.source}`, unsure: false, verb: `Scanned from the ${out.source}` });
  shotPremove = { from, to, fen: curFen };
  renderAnalysis();
  showNote({
    kind: pre.hidden ? 'warn' : 'info', text: `Premove ${from}–${to} left out: it has not been played yet.${pre.hidden ? ` A piece may be hidden on ${to}.` : ''}`,
    actions: [back, { label: 'Edit', run: editCurrent }],
  });
  return true;
}

// Put a position on the board and say what it is.
function adopt({ grid, flipped: view, turn, known = true, last = null, castle, weak, src, unsure, verb }) {
  history = []; future = [];
  flipped = view; // show the board the way the picture showed it
  lastAutoFen = null;
  if (follow.mode !== 'video') stopFollowing();
  // with Follow on, what the video shows is now what the board shows, this way up
  const live = follow.mode === 'video';
  if (live) Object.assign(track, { liveLast: last, recent: [], black: view, unverified: 0 });
  setPosition(fenFrom({ grid, turn, castle }), src, { scanWeak: weak, lastMove: last, guess: !known, live });
  const parts = [`${verb} · ${turn === 'w' ? 'White' : 'Black'} to move.`];
  if (unsure) parts.push('Not sure which side is at the bottom.');
  if (weak.size) parts.push(`${weak.size} uncertain square${weak.size > 1 ? 's' : ''} outlined.`);
  const doubtful = unsure || weak.size > 0;
  const actions = [{ label: 'Edit', run: editCurrent }];
  if (unsure) actions.push({ label: 'Wrong way up', run: turnAround });
  if (doubtful && lastShot) actions.push({ label: 'Select board…', run: openCrop });
  if (!premium && left <= 3) parts.push(`${left} free scan${left === 1 ? '' : 's'} left today.`);
  // a clean read needs no box with buttons: the board and the card say it all
  if (doubtful || (!premium && left <= 3)) showNote({ kind: doubtful ? 'warn' : 'info', text: parts.join(' '), actions });
  else hideNote();
  // the picture did not say whose move it is: a playing video still can
  if (turnGuess && src === 'scanned from the video') watchClocks(videoBoard);
}

// The reader guessed the wrong side at the bottom: the same pieces, seen from the other end.
function turnAround() {
  if (!game) return;
  const grid = rotateGrid(gridFromGame(game));
  const weak = new Set([...(scanInfo ? scanInfo.weak : [])].map(rotateSquare));
  const turn = game.turn();
  const castle = homeCastling(grid);
  const view = !flipped;
  if (checkPosition(grid, turn)) { openEditor({ grid, flipped: view, turn, castle, weak }); return; }
  adopt({ grid, flipped: view, turn, castle, weak, src: 'turned around', unsure: false, verb: 'Turned around' });
}

// ---------- Follow ----------
// On chess.com and lichess: re-read the page's board data about four times a second (free).
// On a video: the host watches the board area and, each time it settles after a change, sends a small thumbnail
// (followTiles). Usually the move is found from that alone (video-track.js, about a millisecond). When it is not
// clear, and in quiet moments to make sure, the panel asks for a sharp picture (followGrab) and reads it with the
// neural reader (followFrame). Moves are played as moves, so turn, castling and the move list stay right; moves that
// came too fast to see one by one are filled in (findLine).
//
// A broadcast does not show the board all the time. Follow is in one of these states:
//   start  finding the board in the video for the first time
//   watch  a board with a game on it is being followed
//   empty  the board is there but has no pieces yet: waiting for the game (the host still watches the area)
//   seek   no board where it was (a camera view, an interview, another layout): the whole picture is looked at about
//          once a second, without the reader, until a drawn board is on screen again

const follow = { mode: null, board: null, fails: 0, relocating: false, state: null, gridless: false, others: [], pick: 0, warned: false };
const PRESENT = 28; // of the 49 points where four squares meet: with fewer in the thumbnail, the board is not there
const SEEK_EDGE = 1280; // pictures looked at while the board is off screen are at most this wide
const seek = { timer: null, n: 0, frame: null, dismissed: false };
const boardLabel = () => `Board ${follow.pick + 1} of ${follow.others.length}`;

function setFollowState(state) {
  if (state !== 'seek') { seek.frame = null; seek.dismissed = false; }
  follow.state = state;
  updateFollowChip();
  renderLive();
}

// What the video shows now ("live"), which is not always what the board here shows: the person may be looking back
// with ←. Thumbnails are compared with `ref`, a thumbnail of the live position; `box` is where the board is in it.
const track = {
  live: null, liveLast: null, recent: [], black: null, trust: 0, fresh: false, emptied: false, doubt: null,
  ref: null, refFen: null, box: null, size: REGION,
  unverified: 0, timer: null, asked: 0, reading: false, pending: null, moved: 0,
  checking: null, // while the reader double-checks: { fen, unverified } when its picture was taken
  premoves: [],   // drawn on the board in the video, not played yet: [{ from, to }]
  heldAt: 0,      // since when the video has shown a piece out of its place, which is not a move (yet)
  redMoves: false, // this video colours the last move red: there, red does not mean a premove
  strict: false,  // the last double-check was overtaken by moves and did not fit: hold still for the next one
};
// Each watched area has its own identity, even when switching A → B → A.
let watchId = 0;
function resetPicture() { // the board moved in the video, or Follow stopped: the old thumbnail means nothing now
  clearTimeout(track.timer);
  watchId++;
  follow.relocating = false;
  Object.assign(track, { reading: false, ref: null, refFen: null, box: null, unverified: 0, timer: null, asked: 0, pending: null, checking: null, strict: false, heldAt: 0 });
}
function resetTrack() {
  resetPicture();
  Object.assign(track, { live: null, liveLast: null, recent: [], black: null, trust: 0, fresh: false, emptied: false, doubt: null, moved: 0, premoves: [], redMoves: false });
}
// On how many squares two placements differ.
const differ = (a, b) => {
  const x = placementToGrid(a).flat(), y = placementToGrid(b).flat();
  return x.reduce((n, c, i) => n + (c !== y[i] ? 1 : 0), 0);
};
const sameSpot = (a, b) => !!a && !!b && a.split(' ').slice(0, 3).join(' ') === b.split(' ').slice(0, 3).join(' ');
const liveFen = () => track.live || curFen;
const atLive = () => !track.live || sameSpot(curFen, track.live);
const START_PLACEMENT = START.split(' ')[0];

function askFrame() {
  if (track.asked && Date.now() - track.asked < 4000) return; // asked already (and ask again if it got lost)
  track.asked = Date.now();
  parent.postMessage({ type: 'followGrab' }, '*');
}

// New moves from the video. On the board if the person is watching the live position; otherwise added after the
// moves they are looking at, so → reaches them.
const followed = () => (follow.mode === 'dom' ? 'page' : 'video');
function playLive(moves, weak = null) {
  if (!moves.length) return;
  track.heldAt = 0;
  const showing = atLive();
  const last = moves[moves.length - 1];
  if (showing) {
    let fen = curFen, lm = lastMove;
    for (const m of moves) { history.push({ fen, lastMove: lm }); fen = m.fen; lm = { from: m.from, to: m.to }; }
    future = [];
    setPosition(fen, `${followed()}: ` + moves.map((m) => m.san).join(' '), { lastMove: lm, scanWeak: weak && weak.size ? weak : null, live: true });
  } else {
    for (const m of moves) future.unshift({ fen: m.fen, lastMove: { from: m.from, to: m.to } });
    setStatus(`${followed() === 'page' ? 'Page' : 'Video'}: ${moves.map((m) => m.san).join(' ')}. Press → to catch up.`);
  }
  if (!showing) track.live = last.fen;
  track.liveLast = { from: last.from, to: last.to };
  track.recent = track.recent.concat(moves.map((m) => ({ from: m.from, to: m.to }))).slice(-2);
  if (!showing) { renderMoves(); renderLive(); }
}

// A position that is not a few moves on from the last one (the video cut to another game, or jumped).
// fresh: a new game (the starting position, or another board): the moves so far are not part of it.
function jumpLive(fen, weak, fresh = false, last = null, known = true) {
  if (atLive()) {
    if (fresh) history = [];
    else if (curFen) history.push({ fen: curFen, lastMove });
    future = [];
    flipped = track.black;
    setPosition(fen, fresh ? 'video: new game' : 'from the video', { scanWeak: weak && weak.size ? weak : null, lastMove: last, guess: !known, live: true });
  } else {
    track.live = fen;
    renderLive();
  }
  track.liveLast = last;
  track.recent = [];
}

// Premoves in the video: shown as arrows over the position that is really on the board, until they are played or
// taken back.
function setPremoves(list) {
  if (list.length === track.premoves.length && list.every((m, i) => m.from === track.premoves[i].from && m.to === track.premoves[i].to)) return;
  // in the order they were made: the ones known already first
  const known = track.premoves.filter((k) => list.some((m) => m.from === k.from && m.to === k.to));
  track.premoves = known.concat(list.filter((m) => !known.some((k) => m.from === k.from && m.to === k.to)));
  renderAnalysis();
  renderLive();
}

// Something out of place is not a move for as long as this. A hand can hold a piece for a long time while the other
// side thinks; a move by the side that is not on the move means the turn was wrong after all, if it stays.
const HELD = 30000, WRONG_SIDE = 2400;
const heldFor = () => { if (!track.heldAt) track.heldAt = Date.now(); return Date.now() - track.heldAt; };
function lookIn(ms) {
  clearTimeout(track.timer);
  track.timer = setTimeout(() => { if (follow.mode === 'video') askFrame(); }, ms);
}

const boxFractions = (b, size) => [b[0] / size[0], b[1] / size[1], b[2] / size[0], b[3] / size[1]].map((v) => Math.max(0, Math.min(1, v)));
function videoBoardOf(out) {
  const r = out && out.result;
  const size = (out && out.frameSize) || (r && r.imageSize);
  if (!r || !r.corners || !size) return null;
  const xs = r.corners.map((p) => p[0]), ys = r.corners.map((p) => p[1]);
  const b = [Math.min(...xs) / size[0], Math.min(...ys) / size[1], Math.max(...xs) / size[0], Math.max(...ys) / size[1]];
  return b.every((v) => Number.isFinite(v)) && b[2] - b[0] > 0.05 && b[3] - b[1] > 0.05 ? b.map((v) => Math.max(0, Math.min(1, v))) : null;
}
// Every drawn board the reader saw in the picture, as fractions of it.
function otherBoards(out) {
  const r = out && out.result;
  const size = (out && out.frameSize) || (r && r.imageSize);
  return r && size && Array.isArray(r.boards) ? r.boards.map((b) => boxFractions(b, size)) : [];
}
const shareOf = (a, b) => { // how much two boxes overlap, as a share of the smaller one
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 ? (w * h) / Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1])) : 0;
};

let videoBoard = null; // where the board was in the last video frame read, as fractions of the frame
let videoBoardAt = 0; // ...when that was
let videoBoardPicked = false; // ...and whether the person pointed it out (Select board…)
let videoBoardGridless = false; // ...and whether it took the locator network to find it (not a plain drawn board)
let videoBoards = []; // ...and every drawn board that frame had
let shotFrame = null; // the size of the video frame `lastShot` is, when it is one (Select board… then follows that area)
function rememberVideoBoard(out, picked = false) {
  videoBoard = videoBoardOf(out);
  videoBoardAt = Date.now();
  videoBoardPicked = picked;
  videoBoardGridless = !!out.result && out.result.found !== 'grid';
  videoBoards = picked ? [] : otherBoards(out); // a hand-picked part of the frame says nothing about the rest
  if (follow.mode === 'video' && videoBoard) {
    follow.others = videoBoards;
    follow.pick = Math.max(0, follow.others.findIndex((b) => shareOf(b, videoBoard) > 0.5));
    watchBoard(videoBoard, videoBoardGridless); // adopt() puts the position on the board and tells the tracker
  }
}

// Tell the host which part of the video to watch from now on (and to outline it for a moment).
function watchBoard(board, gridless = false, state = 'watch') {
  videoBoard = board;
  follow.board = board;
  follow.gridless = gridless;
  clearTimeout(seek.timer);
  resetPicture();
  setFollowState(state);
  parent.postMessage({ type: 'followStart', watchId, board, mark: true }, '*');
}

let followRun = 0; // Follow switched off and on again: an answer to the earlier start must not touch the new one
async function startVideoFollow() {
  const run = ++followRun;
  follow.mode = 'video'; // first, so reading the first position does not switch Follow off again
  Object.assign(follow, { fails: 0, others: [], pick: 0, gridless: false, board: null });
  resetTrack();
  setFollowState('start');
  // A board read by Snapshot a moment ago (then "Follow video") or pointed out by hand is where to start. Anything
  // else may be from another video by now, so look again: switching Follow off and on always starts afresh.
  const recent = videoBoard && Date.now() - videoBoardAt < (videoBoardPicked ? 10 * 60000 : 30000);
  if (recent) {
    follow.gridless = videoBoardGridless;
    follow.others = videoBoards;
    follow.pick = Math.max(0, follow.others.findIndex((b) => shareOf(b, videoBoard) > 0.5));
  } else {
    videoBoard = null;
    setBusy(true, 'Finding the board…');
    const out = await readVideo();
    if (run !== followRun) return;
    setBusy(false);
    if (!$('auto').checked || follow.mode !== 'video') return;
    if (out && out.kind === 'cancelled') { stopFollowing(); return; }
    if (!out) {
      stopFollowing();
      showNote({ kind: 'err', text: videoRefused ? 'This site does not let its video be read, so it cannot be followed. Shift+click Snapshot reads the screen instead.' : 'The video picture could not be read right now. Try again in a moment.' });
      if (barMode && !videoRefused && barRetries < 6) { // the player is still loading: nobody is there to press Follow again
        barRetries++;
        setTimeout(() => { autoTried = false; autoFollow(); }, 2500);
      }
      pushBar();
      return;
    }
    const res = out.ok && out.result;
    if (!res || res.pieces < 3) {
      // No game on screen right now (a camera view, a title card, a board with no pieces yet): stay on and start by
      // itself when there is one. A board drawn in an unusual way can still be pointed out.
      const board = res && res.found === 'grid' ? videoBoardOf(out) : null;
      hideNote();
      if (board) {
        follow.others = otherBoards(out);
        watchBoard(board, false, 'empty');
      } else {
        if (out.blob && out.frameSize) seek.frame = { blob: out.blob, size: out.frameSize };
        startSeek();
      }
      return;
    }
    if (out.blob) { lastShot = out.blob; shotFrame = out.frameSize || null; }
    videoBoard = videoBoardOf(out);
    videoBoardPicked = false;
    follow.gridless = videoBoardGridless = res.found !== 'grid';
    follow.others = videoBoards = otherBoards(out);
    follow.pick = 0;
    if (!videoBoard) { stopFollowing(); return; }
    // A picture caught in the middle of a move can show an impossible position. It is not worth opening the editor
    // for: the next look, a moment later, reads the real one.
    const grid = res.bottom === 'black' ? rotateGrid(res.grid) : res.grid;
    if (!checkPosition(grid, guessTurn(grid))) applyScan(out);
  }
  track.live = curFen;
  track.black = flipped;
  watchBoard(videoBoard, follow.gridless);
  if (turnGuess) watchClocks(videoBoard);
  setStatus('Following the video. Moves appear by themselves; ← and → step through them.');
}

// Is the board still in the thumbnail, and does it have pieces on it? (Only for a board found by its grid.)
function boardInThumb(d) {
  if (follow.gridless || !track.box) return null;
  const n = d.size || REGION;
  try { return checkBoard({ width: n, height: n, data: d.px, channels: 3 }, track.box); } catch (e) { return null; }
}

// A thumbnail of the board after it changed: find the move from it, or ask for a sharp picture.
function onFollowTiles(d) {
  if (follow.mode !== 'video' || !d.px || page.locked) return;
  if (follow.state === 'seek' || follow.state === 'start') return; // the old place means nothing now
  if (busy || editor.isOpen() || cropSheet.isOpen()) { lookLater(); return; }
  // While the reader only double-checks what is on the board already, moves go on being played. When it was asked
  // because something was unclear, they wait for its answer.
  if (track.reading && !track.checking) { if (!d.part) track.pending = d; return; }
  const seen = boardInThumb(d);
  if (seen && seen.corners < PRESENT) { startSeek(); return; } // the video cut away from the board
  if (follow.state === 'empty') {
    if (d.part) return;
    if (!seen || seen.filled >= 3) askFrame(); // pieces have appeared
    return;
  }
  const fen = liveFen();
  if (!track.ref || !track.box || !sameSpot(track.refFen, fen)) { if (!d.part) askFrame(); return; }
  const size = d.size || REGION;
  let r;
  try {
    r = fastMove({ ref: track.ref, now: d.px, was: d.was || null, size, box: track.box, fen, black: !!track.black, lastMove: track.liveLast, sure: !turnGuess, premoves: track.premoves, redMoves: track.redMoves });
  } catch (e) { r = { unsure: String((e && e.message) || e) }; }
  // nothing moved in plain sight; if something stays over a few squares, look underneath in a quiet moment
  if (r.none) {
    if (d.part) return;
    track.heldAt = 0;
    setPremoves(r.premoves || []);
    if (r.hidden.length) checkSoon();
    return;
  }
  if (!r.moves) { // (part: the picture is still moving, another one follows)
    if (d.part) return;
    // the side that is waiting holds its next piece ready: nothing to look at until something else changes
    // (unless it is the piece that moved last: it may only have hung over that square, and now stands on another)
    const waiting = r.held && !turnGuess && heldOf(fen, r.held) !== fen.split(' ')[1] && !(track.liveLast && track.liveLast.to === r.held);
    if (waiting && heldFor() < HELD) { lookIn(HELD - heldFor()); return; }
    askFrame();
    return;
  }
  if (r.other && !turnGuess) { // a move by the side that is not on the move: a sharp look, and time, will tell
    if (!d.part) { heldFor(); askFrame(); }
    return;
  }
  follow.fails = 0;
  if (r.red && !turnGuess) track.redMoves = true;
  playLive(r.moves);
  setPremoves(r.premoves || []);
  if (r.held) heldFor();
  track.ref = r.stale ? null : keepHidden(track.ref, d.px, size, track.box, r.hidden);
  track.refFen = liveFen();
  track.unverified += r.moves.length;
  // Check with the reader in the next quiet moment, or after a run of quick moves. While the checks keep agreeing,
  // check less often (1.5 s, 3 s, then 6 s of quiet; every 6, 9, then 12 moves): less work for a slow computer.
  if (track.unverified >= 6 + 3 * Math.min(track.trust, 2)) { clearTimeout(track.timer); askFrame(); } else checkSoon();
}
const checkSoon = () => lookIn(1500 * 2 ** Math.min(track.trust, 2));

const heldOf = (fen, sq) => { const p = expandPlacement(fen.split(' ')[0])[indexOf(sq)]; return p === p.toUpperCase() ? 'w' : 'b'; };

// The board moved while something else had the panel (a Snapshot being read, the board being selected): the host sends
// each change once, so look again as soon as there is time.
let laterTimer = null;
function lookLater() {
  if (laterTimer) return;
  laterTimer = setTimeout(() => {
    laterTimer = null;
    if (follow.mode !== 'video' || follow.state !== 'watch') return;
    if (busy || editor.isOpen() || cropSheet.isOpen()) lookLater(); else askFrame();
  }, 250);
}

async function onFollowFrame(d) {
  track.asked = 0;
  const readId = watchId;
  const done = (gap = 0) => parent.postMessage({ type: 'followDone', watchId: readId, gap }, '*');
  const idle = follow.mode !== 'video' || follow.state === 'seek' || follow.state === 'start';
  if (idle || busy || page.locked || editor.isOpen() || cropSheet.isOpen() || !d.blob) { done(); return; }
  track.reading = true;
  // everything on the board was seen move by move, and this only makes sure of it
  const checking = !track.strict && track.ref && track.box && sameSpot(track.refFen, liveFen()) && track.unverified > 0;
  track.checking = checking ? { fen: liveFen(), unverified: track.unverified } : null;
  track.strict = false;
  const t0 = Date.now();
  const size = d.size || [1, 1];
  const box = Array.isArray(d.box) ? [d.box[0] * size[0], d.box[1] * size[1], d.box[2] * size[0], d.box[3] * size[1]] : null;
  // A board found by its grid is only ever read where the grid is: if the video has cut to something else, the
  // reader is not even run, and nothing can be misread as a position.
  const out = await flow.scanBlob(d.blob, null, 'video', { ...(box ? { box } : {}), gridOnly: !follow.gridless });
  // a slow computer rests a little between reads (half as long as a read took)
  done(Math.min(2000, Math.round((Date.now() - t0) / 2)));
  if (readId !== watchId) return; // leave the new board's pending read and position alone
  track.reading = false;
  const c = track.checking;
  track.checking = null;
  if (follow.mode === 'video' && out.kind !== 'cancelled' && !(c && overtaken(out, c))) followResult(out, d);
  const p = track.pending;
  track.pending = null;
  if (p && follow.mode === 'video') onFollowTiles(p);
}

// Moves were played while the reader was double-checking, so its picture is a few moves old. If it shows a position on
// the way here, everything up to there is right. If not, look again, this time without going on meanwhile.
function overtaken(out, c) {
  const res = out.ok && out.result;
  if (sameSpot(c.fen, liveFen()) || !res || res.found === 'none' || res.pieces < 3) return false;
  const black = track.black == null ? flipped : track.black;
  const seen = gridToPlacement(black ? rotateGrid(res.grid) : res.grid);
  if (seen === liveFen().split(' ')[0]) return false; // it is this very position: the usual way
  const line = timeline(), k = line.findLastIndex((p) => sameSpot(p.fen, track.live));
  for (let i = k; i >= 0 && i >= k - track.unverified; i--) {
    if (line[i].fen.split(' ')[0] !== seen) continue;
    track.unverified = k - i;
    track.trust++;
    checkSoon();
    return true;
  }
  track.strict = true;
  askFrame();
  return true;
}

// Where the board is in the thumbnail that came with a sharp picture, from where the reader found its grid there.
function exactBox(res, d) {
  if (!d || !d.px || !d.size || !res.corners || res.found !== 'grid') return null;
  const n = d.pxSize || REGION, kx = n / d.size[0], ky = n / d.size[1];
  const xs = res.corners.map((p) => p[0]), ys = res.corners.map((p) => p[1]);
  const x = Math.min(...xs) * kx, y = Math.min(...ys) * ky;
  return { x, y, w: Math.max(...xs) * kx - x, h: Math.max(...ys) * ky - y };
}

// The board has shifted inside the watched area (the video's layout moved a little): watch its new place, so it
// stays in the middle of the thumbnails. -> true when the host was told (a new sharp picture follows).
function recentre(res, d) {
  if (res.found !== 'grid' || !res.corners || !d || !d.size || !Array.isArray(d.region) || !follow.board) return false;
  if (Date.now() - track.moved < 10000) return false; // at most now and then: never a loop
  const [rx0, ry0, rx1, ry1] = d.region;
  const xs = res.corners.map((p) => p[0] / d.size[0]), ys = res.corners.map((p) => p[1] / d.size[1]);
  const b = [rx0 + Math.min(...xs) * (rx1 - rx0), ry0 + Math.min(...ys) * (ry1 - ry0), rx0 + Math.max(...xs) * (rx1 - rx0), ry0 + Math.max(...ys) * (ry1 - ry0)];
  const w = follow.board[2] - follow.board[0], h = follow.board[3] - follow.board[1];
  const off = Math.max(Math.abs(b[0] - follow.board[0]) / w, Math.abs(b[2] - follow.board[2]) / w, Math.abs(b[1] - follow.board[1]) / h, Math.abs(b[3] - follow.board[3]) / h);
  if (!(off > 0.02) || !b.every((v) => Number.isFinite(v))) return false;
  track.moved = Date.now();
  watchBoard(b.map((v) => Math.max(0, Math.min(1, v))), false);
  return true;
}

// What the neural reader saw in a sharp picture of the board area.
function followResult(out, d = null) {
  const res = out.ok && out.result;
  if (!res) { followMiss(); return; }
  if (res.found === 'none') { startSeek(); return; } // no board where it was
  if (res.found === 'grid' && res.pieces < 3) { waitForGame(res, d); return; } // an empty board
  if (res.pieces < 3 || res.confidence < 0.5) { followMiss(); return; }
  follow.fails = 0;
  if (follow.warned) { follow.warned = false; hideNote(); }
  if (follow.state !== 'watch') setFollowState('watch');
  const shifted = recentre(res, d);

  // Which side is at the bottom. A game does not turn around between two moves, so the way the board has been is
  // tried first; the reader's own answer (when it is sure and differs) only wins if the position then follows on.
  const cur = track.black == null ? flipped : track.black;
  const read = res.bottom === 'black';
  const view = (black) => {
    const grid = black ? rotateGrid(res.grid) : res.grid;
    return { black, grid, placement: gridToPlacement(grid), weak: weakSquares(res, black) };
  };
  const ways = (res.orientationUnsure || read === cur ? [cur] : [cur, read]).map(view);

  // From now on, thumbnails are compared with this picture's, on a grid lined up with the board exactly.
  // off: squares (from a8) that do not show what really stands there. They keep the picture they had.
  const settle = (v, off = []) => {
    track.unverified = 0;
    track.black = v.black;
    clearTimeout(track.timer);
    if (shifted || !d || !d.px) return;
    const n = d.pxSize || REGION;
    const b = Array.isArray(d.box) ? d.box : [0.05, 0.05, 0.95, 0.95];
    const guess = { x: b[0] * n, y: b[1] * n, w: (b[2] - b[0]) * n, h: (b[3] - b[1]) * n };
    const exact = exactBox(res, d);
    const old = track.box && track.ref && track.size === n ? { px: track.ref, box: track.box } : null;
    if (exact) track.box = exact;
    else { try { track.box = alignBoard(d.px, n, v.placement, v.black, guess); } catch (e) { track.box = guess; } }
    const fits = old && Math.abs(old.box.x - track.box.x) < 1.5 && Math.abs(old.box.y - track.box.y) < 1.5;
    // (with no older picture to take them from, the reader has to look at every change until the board is itself again)
    track.ref = !off.length ? d.px : fits ? keepHidden(old.px, d.px, n, track.box, off.map((i) => (v.black ? 63 - i : i))) : null;
    track.refFen = liveFen();
    track.size = n;
    // the page cuts its sharp pictures for the reader with the same, better box
    const moved = Math.max(Math.abs(track.box.x - guess.x), Math.abs(track.box.y - guess.y), Math.abs(track.box.w - guess.w));
    if (moved > 1.5) {
      const f = [track.box.x / n, track.box.y / n, (track.box.x + track.box.w) / n, (track.box.y + track.box.h) / n];
      parent.postMessage({ type: 'followBox', box: f }, '*');
    }
  };

  const fen = liveFen();
  const fresh = track.fresh; // another board was chosen: whatever it shows starts a new list of moves
  track.fresh = false;
  // The board was cleared and now shows the starting position: the next game, not a step back to the first move.
  const reset = track.emptied && ways.some((v) => v.placement === START_PLACEMENT);
  track.emptied = false;
  const same = !fresh && fen && ways.find((v) => v.placement === fen.split(' ')[0]);
  if (same) { // the quick look was right (or only a highlight or an arrow changed)
    track.heldAt = 0;
    setPremoves([]);
    if (track.unverified) track.trust++;
    track.doubt = null;
    settle(same);
    // joined half-way with a guess at whose move it was, and now the picture shows the last move
    const seen = !track.recent.length && !track.liveLast && atLive() ? readTurn(res, same.grid, same.black) : null;
    if (seen && seen.known) {
      if (seen.turn !== game.turn()) turnTo(seen.turn);
      if (seen.last) lastMove = track.liveLast = seen.last;
      turnGuess = false;
      renderTurn();
      renderBoard();
      pushBar();
    }
    return;
  }
  // Premoves are drawn on the board, or a piece is in the hand: what was really played under them.
  const beneath = (hand) => {
    if (fresh || !fen) return null;
    for (const v of ways) {
      const cells = expandPlacement(v.placement), weak = new Set([...v.weak].map(indexOf));
      const r = explain({
        fen, hand, sure: !turnGuess, known: track.premoves, red: new Set(track.redMoves ? [] : v.black === read ? res.red || [] : []),
        see: (i, p) => (cells[i] === p ? 'ok' : hand && weak.has(i) ? 'half' : cells[i] === '.' ? 'empty' : 'piece'),
        like: (from, to, p) => (cells[to] === p || (p.toLowerCase() === 'p' && (to < 8 || to > 55)) ? 1 : 0),
      });
      if (r && (r.premoves.length || r.held)) return { v, r };
    }
    return null;
  };
  const accept = ({ v, r }) => {
    track.doubt = null;
    track.black = v.black;
    if (r.moves.length) { if (atLive()) flipped = v.black; playLive(nameMoves(fen, r.moves)); }
    setPremoves(r.premoves);
    if (r.stale) { track.ref = null; settle(v, r.off); track.ref = null; } else settle(v, r.off);
    if (r.held) lookIn(HELD - Math.min(HELD - 1000, heldFor())); else track.heldAt = 0;
  };
  const ahead = beneath(false);
  if (ahead) { accept(ahead); return; }
  if (track.unverified) track.trust = 0; // the quick look got something wrong: check it more often again
  // Moves the quick look found but the reader does not confirm: work the line out again from before them. If no line
  // leads from there, they were right after all and more moves have come since: go on from here.
  const taken = !fresh && track.unverified && atLive() && history.length >= track.unverified ? track.unverified : 0;
  const lineTo = (from, prior) => {
    for (const v of ways) { const line = findLine(from, v.placement, { maxPly: 4, prior }); if (line) return { v, line }; }
    return null;
  };
  const before = taken ? history[history.length - taken] : null;
  let next = fresh || !fen ? null : before ? lineTo(before.fen, []) : lineTo(fen, track.recent);
  // A move by the side that is not on the move: the presenter took a move back, or a piece is held over a square it
  // could go to. Only when it stays was it the turn that was wrong.
  const wrongSide = next && !before && !turnGuess && next.line.moves.length === 1 && new Chess(next.line.fen).turn() === fen.split(' ')[1];
  if (wrongSide) {
    if (atLive() && history.slice(-2).some((h) => h.fen.split(' ')[0] === next.v.placement)) next = null;
    else if (heldFor() < WRONG_SIDE) { settle(next.v, offSquares(fen, next.v.placement)); lookIn(WRONG_SIDE - heldFor() + 50); return; }
  }
  const kept = before && !next ? lineTo(fen, track.recent) : null;
  const stepBack = (v) => (fresh || reset || !atLive() ? -1 : [...history].reverse().slice(0, 12).findIndex((h) => h.fen.split(' ')[0] === v.placement));
  const revise = (v) => { // the piece hung over one square, which looked like the move, and was put down on another
    const h = history[history.length - 1], last = track.liveLast;
    if (fresh || before || !atLive() || !h || !last) return null;
    const line = findLine(h.fen, v.placement, { maxPly: 2 });
    return line && line.moves[0].from === last.from && new Chess(line.moves[0].fen).turn() !== h.fen.split(' ')[1] ? { v, line, h } : null;
  };
  const goesBack = !next && !kept && ways.some((v) => stepBack(v) >= 0);
  const again = next || kept || goesBack ? null : ways.map(revise).find(Boolean);
  if (again) {
    history.pop();
    setPosition(again.h.fen, 'video: corrected', { lastMove: again.h.lastMove, live: true });
    playLive(again.line.moves, again.v.weak);
    setPremoves([]);
    settle(again.v);
    return;
  }
  const held = next || kept || goesBack ? null : beneath(true);
  if (held && (held.r.moves.length || heldFor() < HELD)) { accept(held); return; }
  if (before && !kept && !goesBack) {
    history.splice(history.length - taken);
    future = [];
    setPosition(before.fen, 'video: corrected', { lastMove: before.lastMove, live: true });
    track.liveLast = before.lastMove;
    track.recent = [];
  }
  next = next || kept;
  if (next) {
    const { v, line } = next;
    if (atLive()) flipped = v.black;
    track.black = v.black;
    track.doubt = null;
    playLive(line.moves, v.weak);
    setPremoves([]);
    settle(v);
    return;
  }
  // back to a position of a few moves ago: the presenter stepping back through the moves, or a takeback
  for (const v of ways) {
    const k = stepBack(v);
    if (k < 0) continue;
    for (let i = 0; i <= k; i++) { future.push({ fen: curFen, lastMove }); const h = history.pop(); curFen = h.fen; lastMove = h.lastMove; }
    const fenNow = curFen;
    setPosition(fenNow, 'video: back', { lastMove, live: true });
    track.liveLast = lastMove;
    track.recent = [];
    track.heldAt = 0;
    setPremoves([]);
    settle(v);
    return;
  }
  // not a few moves away: the video jumped, or a misread. Only take it if it is a real position and fairly sure.
  const v = view(res.orientationUnsure ? cur : read);
  const { turn, known, last } = readTurn(res, v.grid, v.black);
  if (checkPosition(v.grid, turn) || v.weak.size > 3) { followMiss(); return; }
  // A few squares different and yet no line of moves leads there, or squares the reader is not sure about: most often
  // a piece caught in the air or a hand over the board. Look twice before believing it. (A new game, or a picture that
  // is clearly another position, is taken at once.)
  const odd = !fresh && fen && v.placement !== START_PLACEMENT && (v.weak.size > 0 || differ(v.placement, fen.split(' ')[0]) <= 4);
  if (odd && track.doubt !== v.placement) {
    track.doubt = v.placement;
    askFrame();
    return;
  }
  track.doubt = null;
  track.heldAt = 0;
  track.black = v.black;
  setPremoves([]);
  jumpLive(fenFrom({ grid: v.grid, turn, castle: homeCastling(v.grid) }), v.weak, fresh || v.placement === START_PLACEMENT, last, known);
  settle(v);
  if (turnGuess && atLive()) watchClocks(follow.board, false);
}

const offSquares = (fen, placement) => {
  const a = expandPlacement(fen.split(' ')[0]);
  return expandPlacement(placement).flatMap((p, i) => (p === a[i] ? [] : [i]));
};

// The board is there but empty: nothing to read until pieces appear (the host still watches the area).
function waitForGame(res, d) {
  follow.fails = 0;
  clearTimeout(track.timer);
  Object.assign(track, { ref: null, refFen: null, unverified: 0, timer: null });
  const exact = exactBox(res, d);
  if (exact) { track.box = exact; track.size = d.pxSize || REGION; }
  track.emptied = true;
  if (follow.state !== 'empty') setFollowState('empty');
}

// ---- the board is off screen: look for a drawn board in the whole picture, without the reader ----
const seekGap = () => Math.round((seek.n < 30 ? 1000 : 2000) * (weakDevice() ? 1.6 : 1));
function startSeek() {
  if (follow.mode !== 'video') return;
  if (follow.state !== 'seek') {
    seek.n = 0;
    parent.postMessage({ type: 'followStop' }, '*'); // nothing to watch where the board was
    resetPicture();
    setFollowState('seek');
  }
  clearTimeout(seek.timer);
  seek.timer = setTimeout(seekOnce, 350);
}

async function seekOnce() {
  seek.timer = null;
  const id = watchId;
  const seeking = () => id === watchId && follow.mode === 'video' && follow.state === 'seek';
  const again = () => { if (seeking()) { clearTimeout(seek.timer); seek.timer = setTimeout(seekOnce, seekGap()); } };
  if (!seeking()) return;
  if (busy || page.locked || !shown || document.hidden || editor.isOpen() || cropSheet.isOpen()) { again(); return; }
  const v = await videoFrame(SEEK_EDGE);
  if (!seeking()) return;
  if (v.locked) { onPage({ ...page, locked: true, reason: v.error }); return; }
  if (!v.ok || !v.blob) { again(); return; }
  const found = await flow.locate(v.blob);
  if (!seeking()) return;
  if (busy || cropSheet.isOpen()) { again(); return; }
  seek.n++;
  const size = found.imageSize || v.size;
  const boards = found.ok && size ? found.boards.map((b) => boxFractions(b.box, size)).filter((b) => b[2] - b[0] > 0.05) : [];
  if (!boards.length) {
    // Reuse the frame we just checked. No extra capture or timer for manual selection.
    if (!seek.dismissed && size && follow.others.length < 2) {
      const first = !seek.frame;
      seek.frame = { blob: v.blob, size };
      if (first) renderLive();
    }
    again();
    return;
  }
  // the board that was followed, if one is about where it was; otherwise the clearest, largest one
  let k = follow.board ? boards.findIndex((b) => shareOf(b, follow.board) > 0.5) : -1;
  if (k < 0) k = 0;
  follow.others = boards;
  follow.pick = k;
  watchBoard(boards[k], false); // the host sends a sharp picture, and the reader says what the board shows
}

// The video shows several boards: follow the next one.
function nextBoard() {
  if (follow.mode !== 'video' || follow.others.length < 2 || page.locked) return;
  clocks.run++; // a clock reading for the previous game cannot settle the new game's turn
  follow.pick = (follow.pick + 1) % follow.others.length;
  follow.fails = 0;
  track.fresh = true;
  track.black = null;
  watchBoard(follow.others[follow.pick], false);
  setStatus('');
}

// The board area no longer reads well. A board that needed the locator network is looked for again in the whole
// frame after a few misses; a board found by its grid is still there (it is only covered or mid-move), so wait.
async function followMiss() {
  follow.fails++;
  if (follow.fails === 3 && follow.gridless && !follow.relocating) {
    const id = watchId;
    follow.relocating = true;
    const out = await readVideo(id);
    if (id !== watchId) return;
    follow.relocating = false;
    if (out && out.ok && out.result.pieces >= 3) {
      const b = videoBoardOf(out);
      if (b) watchBoard(b, out.result.found !== 'grid');
      follow.fails = 0;
      followResult(out);
      return;
    }
  }
  if (follow.fails === 6) {
    follow.warned = true;
    pushBar();
    showNote({ kind: 'warn', text: 'The board in the video is hard to read right now. Following keeps trying; press Snapshot to read it now.' });
  }
}

function onFollowError(error) {
  if (follow.mode !== 'video') return;
  stopFollowing();
  showNote({ kind: 'err', text: (error || 'This video cannot be followed.') + ' Snapshot still works with a screenshot (Shift+click).' });
}

function stopVideoFollow() {
  if (follow.mode === 'video') parent.postMessage({ type: 'followStop' }, '*');
  follow.mode = null;
  follow.fails = 0;
  follow.others = [];
  clearTimeout(seek.timer);
  seek.timer = null;
  setPremoves([]);
  resetTrack();
  clearInterval(followClock);
  followClock = null;
  setFollowState(null);
}

// Back to what the video shows now, after looking back through the moves.
function catchUp() {
  if (!follow.mode || !track.live || atLive() || page.locked) return;
  const line = timeline();
  let k = -1;
  for (let i = line.length - 1; i >= 0 && k < 0; i--) if (sameSpot(line[i].fen, track.live)) k = i;
  if (k >= 0) { goTo(k); return; }
  history.push({ fen: curFen, lastMove });
  future = [];
  setPosition(track.live, `${followed()}: caught up`, { lastMove: track.liveLast, live: true });
}

// The free plan follows videos for FREE_LIMITS.followMinutes a day (counted only while the panel is on screen and a
// game is actually being followed: waiting for a board costs nothing).
let followClock = null;
async function startFreeFollow() {
  if (premium) { startVideoFollow(); return; }
  followMs = await followLeft(false);
  updatePlanText();
  if (followMs <= 0) { $('auto').checked = false; openUpsell('followTime'); return; }
  if (!$('auto').checked) return;
  await startVideoFollow();
  if (follow.mode !== 'video') return;
  if (follow.state === 'watch') setStatus(`Following the video. Free plan: ${Math.ceil(followMs / 60000)} min of Follow left today.`);
  let tick = Date.now();
  clearInterval(followClock);
  followClock = setInterval(async () => {
    const now = Date.now(), ms = now - tick;
    tick = now;
    if (follow.mode !== 'video' || premium) { clearInterval(followClock); followClock = null; return; }
    if (!shown || document.hidden || follow.state !== 'watch') return;
    followMs = await useFollow(false, ms);
    updatePlanText();
    if (followMs <= 0) {
      stopFollowing();
      openUpsell('followTime');
    }
  }, 5000);
}

$('auto').onchange = () => {
  clearInterval(autoTimer);
  autoTimer = null;
  lastAutoFen = null;
  stopVideoFollow();
  if (!$('auto').checked) { pushBar(); return; }
  if (page.locked) { $('auto').checked = false; return; }
  ownWork = false;
  barProblem = '';
  if (page.board) {
    follow.mode = 'dom';
    pageBlack = null;
    setFollowState('watch');
    askSnapshot(true);
    autoTimer = setInterval(() => { if (shown && !document.hidden) askSnapshot(true); }, weakDevice() ? 450 : 250);
  } else if (page.video) {
    startFreeFollow();
  } else {
    $('auto').checked = false;
    setStatus('Nothing to follow here. Follow works on chess.com and lichess boards, and on videos.');
  }
};

// ---------- the Follow strip and the list of moves ----------

// Every position there is to step through: the ones before the board's, the board's, and the ones after.
const timeline = () => [...history, { fen: curFen, lastMove }, ...[...future].reverse()];

function goTo(i, live = false) {
  if (page.locked || editor.isOpen()) return;
  const line = timeline();
  if (i < 0 || i >= line.length || i === history.length) return;
  history = line.slice(0, i);
  future = line.slice(i + 1).reverse();
  setPosition(line[i].fen, 'move list', { lastMove: line[i].lastMove, live });
}

// What a step is called ("Nf3"), or null when the two positions are not one move apart (a scan, an edit, a jump).
const sanCache = new Map();
function stepSan(prev, next) {
  if (!prev || !next || !next.lastMove) return null;
  const key = `${prev.fen}|${next.fen}`;
  if (sanCache.has(key)) return sanCache.get(key);
  const want = next.fen.split(' ')[0];
  let found = null;
  const f = prev.fen.split(' ');
  // either side may have moved here (the turn is often a guess), so try the position both ways
  for (const turn of [f[1], f[1] === 'w' ? 'b' : 'w']) {
    if (found) break;
    let g;
    try { g = new Chess([f[0], turn, f[2], turn === f[1] ? f[3] : '-', f[4], f[5]].join(' ')); } catch (e) { continue; }
    for (const m of g.moves({ verbose: true })) {
      if (m.from !== next.lastMove.from || m.to !== next.lastMove.to || m.after.split(' ')[0] !== want) continue;
      found = { san: m.san, white: turn === 'w', no: +f[5] || 1 };
      break;
    }
  }
  if (sanCache.size > 4000) sanCache.clear();
  sanCache.set(key, found);
  return found;
}

function renderMoves() {
  const box = $('moves');
  const line = curFen ? timeline() : [];
  const steps = line.map((p, i) => (i ? stepSan(line[i - 1], p) : null));
  if (!steps.some(Boolean) || page.locked) { box.hidden = true; box.textContent = ''; return; }
  const cur = history.length;
  const live = follow.mode && track.live && !atLive() ? line.findLastIndex((p) => sameSpot(p.fen, track.live)) : -1;
  box.textContent = '';
  const chip = (i, text, cls) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mv' + (cls ? ' ' + cls : '') + (i === cur ? ' on' : '') + (i === live ? ' live' : '');
    b.dataset.i = String(i);
    b.textContent = text;
    if (i === cur) b.setAttribute('aria-current', 'true');
    box.appendChild(b);
    return b;
  };
  const label = (text, cls) => { const s = document.createElement('span'); s.className = cls; s.textContent = text; box.appendChild(s); };
  let current = chip(0, 'Start', 'start');
  for (let i = 1; i < line.length; i++) {
    const s = steps[i];
    let b;
    if (!s) {
      // not a move from the position before: the list starts again from here
      label('·', 'gap');
      b = chip(i, 'Position', 'start');
    } else {
      if (s.white) label(`${s.no}.`, 'no');
      else if (!steps[i - 1] || !steps[i - 1].white) label(`${s.no}…`, 'no');
      b = chip(i, s.san, '');
    }
    if (i === cur) current = b;
  }
  box.hidden = false;
  // keep the move on the board in view (scrolls only this strip, never the page)
  box.scrollLeft = Math.max(0, current.offsetLeft - (box.clientWidth - current.offsetWidth) / 2);
}

function renderLive() {
  pushBar();
  const el = $('live');
  const on = !!follow.mode && !!follow.state && !page.locked;
  const seeking = on && follow.state === 'seek';
  const many = follow.others.length > 1;
  $('liveSelect').hidden = !seeking || !seek.frame;
  $('liveDismiss').hidden = !seeking || many;
  el.hidden = !on || (seeking && seek.dismissed);
  if (el.hidden) return;
  const behind = follow.state === 'watch' && !atLive();
  let cls = 'ok', text = follow.mode === 'dom' ? 'Live · in step with this page' : 'Live · in step with the video';
  if (follow.state === 'start') { cls = 'busy'; text = 'Finding the board…'; }
  else if (seeking) { cls = 'wait'; text = 'Looking for a board…'; }
  else if (follow.state === 'empty') { cls = 'wait'; text = 'Empty board · waiting for the game'; }
  else if (behind) {
    const n = future.length;
    cls = 'behind';
    text = n ? `${n} move${n === 1 ? '' : 's'} behind` : 'Behind';
    if (!many) text += ` the ${followed()}`;
  } else if (follow.state === 'watch' && track.premoves.length) {
    const [m] = track.premoves, n = track.premoves.length;
    text = n > 1 ? `Live · ${n} premoves, not played yet` : `Live · premove ${m.from}–${m.to}, not played yet`;
  } else if (many) text = `Live · ${boardLabel()}`;
  el.className = `live ${cls}${many ? ' many' : ''}`;
  $('liveText').textContent = text;
  $('liveCatch').hidden = !behind;
  $('liveNext').hidden = !many || follow.state === 'start';
  if (many) $('liveNext').title = `${boardLabel()}. Follow the next board`;
}

$('moves').addEventListener('click', (e) => {
  const b = e.target && e.target.closest ? e.target.closest('button.mv') : null;
  if (b) goTo(+b.dataset.i);
});
$('liveCatch').onclick = catchUp;
$('liveNext').onclick = nextBoard;
$('liveSelect').onclick = () => {
  if (!page.locked && seek.frame) cropSheet.open(seek.frame.blob);
};
$('liveDismiss').onclick = () => {
  seek.dismissed = true;
  seek.frame = null;
  renderLive();
};

// ---------- editing the position ----------

const rightsFrom = (field) => ({ K: /K/.test(field), Q: /Q/.test(field), k: /k/.test(field), q: /q/.test(field) });

function openEditor(spec) {
  engine.stop();
  hideNote();
  editor.open(spec);
}

function editCurrent() {
  if (!game || page.locked) return;
  openEditor({
    grid: gridFromGame(game), flipped, turn: game.turn(), castle: rightsFrom(curFen.split(' ')[2]),
    weak: scanInfo ? scanInfo.weak : [],
  });
}

const editor = createEditor({
  $,
  onDone: ({ grid, turn, castle, flipped: view }) => {
    if (curFen) history.push({ fen: curFen, lastMove });
    future = [];
    flipped = view;
    const wasFollowing = stopFollowing();
    ownWork = true;
    setPosition(fenFrom({ grid, turn, castle }), 'edited on the panel');
    if (wasFollowing) setStatus('Follow is off while you edit. Press Snapshot to go back to the page.');
  },
  onCancel: ({ flipped: view }) => {
    flipped = view;
    boardKey = '';
    renderBoard();
    if (game && !game.isGameOver()) { analyse(); renderAnalysis(); } // it was paused while editing
  },
});

const cropSheet = createCropSheet({ $, onRead: (blob, crop) => readPicture(blob, crop), onCancel: () => {} });

// ---------- Premium ----------

const UPSELL_WHY = {
  scans: `You have used today's ${FREE_LIMITS.scansPerDay} free scans. They come back tomorrow, or go unlimited with Premium.`,
  followTime: `You've used today's ${FREE_LIMITS.followMinutes} free minutes of Follow. They reset tomorrow. Snapshot still works.`,
  depth: `Free supports depth ${FREE_LIMITS.maxDepth} with ${FREE_LIMITS.maxLines} lines.`,
};
const upsellOpen = () => document.body.classList.contains('upsell');
function openUpsell(reason) {
  if (reason === 'followTime') { barProblem = `Today’s ${FREE_LIMITS.followMinutes} free minutes of Follow are used up`; pushBar(); }
  $('upsellWhy').textContent = UPSELL_WHY[reason] || '';
  $('upsellWhy').hidden = !UPSELL_WHY[reason];
  document.body.classList.add('upsell');
}
function closeUpsell() { document.body.classList.remove('upsell'); }

function openOptions(section) {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ type: 'openOptions', section });
      return;
    }
  } catch (e) { /* fall back to a plain link */ }
  openExternal('options.html' + (section ? '#' + section : ''));
}

function updatePlanText() {
  const t = $('planText');
  if (premium) {
    t.textContent = '★ Premium';
    t.className = 'premium';
    $('planBtn').hidden = true;
    return;
  }
  if (Number.isFinite(left)) {
    t.textContent = left > 0 ? `Free · ${left} scan${left === 1 ? '' : 's'} left today` : 'Free · no scans left today';
    t.className = left <= 2 ? 'low' : '';
  } else {
    const min = Math.ceil(followMs / 60000);
    t.textContent = followMs > 0 ? `Free · ${min} min of Follow left today` : 'Free · Follow used up today';
    t.className = followMs <= 2 * 60000 ? 'low' : '';
  }
  $('planBtn').hidden = false;
}

function applyLimits() {
  limits = limitsFor(premium);
  $('depthMax').max = String(limits.maxDepth);
  if (+$('depthMax').value > limits.maxDepth) $('depthMax').value = String(limits.maxDepth);
  if (+$('multipv').value > limits.maxLines) $('multipv').value = String(limits.maxLines);
  for (const o of $('multipv').options) o.textContent = +o.value > FREE_LIMITS.maxLines && !premium ? `${o.value} ★` : o.value;
  applyTheme();
  updateFollowChip();
}

async function refreshPlan() {
  const was = premium;
  try { premium = await loadPremium(); } catch (e) { premium = false; }
  left = await scansLeft(premium);
  followMs = await followLeft(premium);
  applyLimits();
  updatePlanText();
  // losing Premium while following: carry on with the free minutes (if any are left today)
  if (was && !premium && follow.mode === 'video') { stopFollowing(); if (followMs > 0) { $('auto').checked = true; $('auto').onchange(); } }
}

$('upsellClose').onclick = closeUpsell;
$('upsellGo').onclick = () => { closeUpsell(); openOptions('premium'); };
$('planBtn').onclick = () => openUpsell('info');
$('settingsBtn').onclick = () => openOptions('');

// ---------- pictures from files, the clipboard and drag-and-drop ----------

$('pictureBtn').onclick = () => $('pictureInput').click();
$('pictureInput').onchange = (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (f) acceptPicture(f);
};
const busyEditing = () => editor.isOpen() || cropSheet.isOpen() || upsellOpen() || page.locked;
document.addEventListener('paste', (e) => {
  if (busyEditing()) return;
  const item = Array.from((e.clipboardData && e.clipboardData.items) || []).find((it) => it.kind === 'file' && /^image\//.test(it.type || ''));
  if (!item) return;
  e.preventDefault();
  acceptPicture(item.getAsFile());
});
const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
document.addEventListener('dragover', (e) => { if (hasFiles(e) && !busyEditing()) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  if (!hasFiles(e) || busyEditing()) return;
  e.preventDefault();
  const f = Array.from(e.dataTransfer.files || []).find((x) => /^image\//.test(x.type || ''));
  if (f) acceptPicture(f);
});

// ---------- More ----------
function showMore(on, remember = true) {
  $('more').hidden = !on;
  $('moreBtn').setAttribute('aria-expanded', on ? 'true' : 'false');
  if (remember) saveMore(on);
}
$('moreBtn').onclick = () => {
  const more = $('more');
  const on = more.hidden;
  showMore(on);
  if (!on) return;
  more.scrollIntoView?.({ block: 'nearest' });
  if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    more.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 110, easing: 'ease-out' });
  }
};

// ---------- wiring ----------

$('snap').onclick = snapshot;
$('editBtn').onclick = editCurrent;
$('undo').onclick = undoMove;
$('redo').onclick = redoMove;
const pasteFen = () => { ownWork = true; setPosition($('fen').value); };
$('go').onclick = pasteFen;
$('fen').addEventListener('keydown', (e) => { if (e.key === 'Enter') pasteFen(); });
$('flip').onclick = () => { flipped = !flipped; renderBoard(); renderAnalysis(); };
$('turnBtn').onclick = otherTurn;
$('multipv').onchange = () => {
  if (+$('multipv').value > limits.maxLines) { $('multipv').value = String(limits.maxLines); openUpsell('depth'); }
  saveLines(+$('multipv').value);
  if (curFen) setPosition(curFen, undefined, { keep: true, lastMove, guess: turnGuess, leaned: true });
};
$('depthMax').onchange = () => {
  let d = Math.round(+$('depthMax').value || 20);
  if (d > limits.maxDepth) { d = limits.maxDepth; openUpsell('depth'); }
  d = Math.max(8, d);
  $('depthMax').value = String(d);
  saveDepth(d);
  if (curFen) setPosition(curFen, undefined, { keep: true, lastMove, guess: turnGuess, leaned: true });
};

$('openLichess').onclick = () => curFen && openExternal(lichessUrl(curFen, flipped));
$('openChesscom').onclick = () => curFen && openExternal(chesscomUrl(curFen, flipped));
$('copyFen').onclick = async () => {
  if (!curFen) return;
  const ok = await copyText(curFen);
  setStatus(ok ? 'FEN copied to the clipboard' : 'Copy was blocked by the browser', !ok);
};

// Settings changed on the options page (or in another tab): apply them here too.
onSettingsChange((ch) => {
  if ('glassMode' in ch) { glassMode = ch.glassMode || 'auto'; applyGlass(); }
  if ('boardTheme' in ch) { themeName = ch.boardTheme || 'classic'; applyTheme(); }
  if ('compactMode' in ch && !!ch.compactMode !== compact) { compact = !!ch.compactMode; applyCompact(); }
  if ('license' in ch) refreshPlan();
});

async function boot() {
  const [mode, isCompact, theme, depth, lines, more] = await Promise.all([loadGlassMode(), loadCompact(), loadTheme(), loadDepth(), loadLines(), loadMore()]);
  showMore(more, false);
  glassMode = mode; applyGlass();
  compact = isCompact; applyCompact();
  themeName = theme;
  const engineChanged = $('depthMax').value !== String(depth) || $('multipv').value !== String(lines);
  $('depthMax').value = String(depth);
  $('multipv').value = String(lines);
  await refreshPlan();
  if (engineChanged) analyse(); // search again with the saved depth / lines
  try { if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) chrome.runtime.sendMessage({ type: 'checkLicense' }); } catch (e) { /* tests */ }
}

setPosition(START);
boot();
parent.postMessage({ type: 'hello' }, '*'); // the host answers with what it knows about the page

// Tell the host how tall the panel is, now and whenever the content changes (more engine lines, status text...).
let lastHeight = 0;
function reportHeight() {
  const h = Math.ceil(document.body.getBoundingClientRect().height) + 4;
  if (h === lastHeight) return;
  lastHeight = h;
  parent.postMessage({ type: 'height', height: h }, '*');
}
reportHeight();
if (typeof ResizeObserver === 'function') new ResizeObserver(reportHeight).observe(document.body);

window.__panel = { editor, cropSheet, flow, follow, track, seek }; // for the offline tests; invisible to web pages (extension origin)
