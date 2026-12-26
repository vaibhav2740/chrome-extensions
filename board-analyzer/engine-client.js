// Stockfish in a worker. analyse(fen) (re)starts the search; the engine's lines arrive through onLines.
//   lines[i] = { cp, mate, depth, pv: [uci...] } for the i-th best line, scores from White's point of view.
//
// The engine must only be given positions that can exist (checkPosition in editor.js): it exits on a king that can be
// taken, two kings side by side or too many pieces. Should it stop anyway, it is started again by itself.

const KEEP = 60;        // positions whose lines are remembered, so stepping back and forth shows them at once
const SILENT = 6000;    // ms without an answer to "are you ready?" after which the engine counts as stopped

// deps: { getSettings() -> { multipv, depth }, onLines(lines, done), onError(message), hashMb }
// hashMb: the engine's table size. Smaller on weak devices (memory is what runs out first there).
export function createEngineClient({ getSettings, onLines, onError, hashMb = 64 }) {
  let worker = null;
  let ready = false;
  let everReady = false;
  let pending = null; // search request waiting for the engine to be ready / flushed
  let current = null; // the request being searched
  let searchId = 0;
  let active = false; // false while stopped: late output for an old position is ignored
  let sign = 1;       // +1 when White is to move in the searched position
  let lines = [];
  let watchdog = null;
  let probing = null; // a quick question about a few positions (probe): { fens, depth, scores, last, then }
  const known = new Map(); // fen -> { lines, multipv, depth }, oldest first

  function start() {
    const w = new Worker(new URL('./engine/stockfish-19-lite-single.js', import.meta.url));
    worker = w;
    ready = false;
    w.onmessage = (e) => { if (w === worker) onEngine(String(e.data)); };
    w.onerror = (e) => { if (w === worker) crashed('Engine error: ' + ((e && e.message) || 'failed to load')); };
    w.postMessage('uci');
  }

  // The engine stopped. Start a new one and search the position again, once; a second time on the same position
  // means it cannot cope with it, so say so instead of going round in circles.
  function crashed(message) {
    clearTimeout(watchdog);
    const w = worker;
    worker = null;
    ready = false;
    if (probing) { const p = probing; probing = null; try { if (w && w.terminate) w.terminate(); } catch (e) { /* gone */ } p.then(null); return; }
    try { if (w && w.terminate) w.terminate(); } catch (e) { /* gone already */ }
    const req = pending || current;
    pending = null;
    if (!everReady || !active || !req || req.id !== searchId || req.again) {
      active = false;
      onError(message);
      return;
    }
    req.again = true;
    pending = req;
    start();
  }

  function onEngine(line) {
    if (line === 'uciok') {
      worker.postMessage('setoption name Threads value 1');
      worker.postMessage('setoption name Hash value ' + hashMb);
      worker.postMessage('isready');
    } else if (line === 'readyok') {
      clearTimeout(watchdog);
      ready = everReady = true;
      if (pending) { const p = pending; pending = null; run(p); } else if (probing) askNext();
    } else if (ready && probing) {
      const m = /^info .* score (cp|mate) (-?\d+)\b(?! (?:lower|upper)bound)/.exec(line);
      if (m) probing.last = m[1] === 'mate' ? 30000 : Math.abs(+m[2]);
      if (line.startsWith('bestmove')) { probing.scores.push(probing.last); probing.last = null; askNext(); }
    } else if (ready && line.startsWith('info') && line.includes(' pv ')) {
      parseInfo(line);
    } else if (ready && active && line.startsWith('bestmove')) {
      if (current && current.id === searchId) current.done = true;
      onLines(lines, true);
    }
  }

  function parseInfo(line) {
    if (!active) return;
    const t = line.split(' ');
    const get = (k) => { const i = t.indexOf(k); return i >= 0 ? t[i + 1] : null; };
    const multipv = +(get('multipv') || 1);
    const depth = +get('depth');
    const si = t.indexOf('score');
    if (si < 0) return;
    const kind = t[si + 1], val = +t[si + 2];
    // "lowerbound"/"upperbound" lines are half-finished guesses; showing them makes the eval jump about.
    if (t[si + 3] === 'lowerbound' || t[si + 3] === 'upperbound') return;
    // searched before, and deeper than this: keep showing that until the search gets there again
    const have = lines[multipv - 1];
    if (have && have.old && have.depth > depth) return;
    const pv = t.slice(t.indexOf('pv') + 1);
    // Stockfish scores are from the side to move; convert to White's perspective.
    lines[multipv - 1] = { cp: kind === 'cp' ? val * sign : null, mate: kind === 'mate' ? val * sign : null, depth, pv };
    onLines(lines, false);
  }

  function askNext() {
    const p = probing, fen = p.fens[p.scores.length];
    if (!fen) { probing = null; p.then(p.scores); return; }
    worker.postMessage('setoption name MultiPV value 1');
    worker.postMessage('position fen ' + fen);
    worker.postMessage('go depth ' + p.depth);
  }

  function run(req) {
    if (req.id !== searchId) return;
    worker.postMessage('setoption name MultiPV value ' + req.multipv);
    worker.postMessage('position fen ' + req.fen);
    worker.postMessage('go depth ' + req.depth);
  }

  function remember() {
    if (!current || !lines.length) return;
    known.delete(current.fen);
    known.set(current.fen, { lines, multipv: current.multipv, depth: current.done ? current.depth : 0 });
    if (known.size > KEEP) known.delete(known.keys().next().value);
  }

  // Ask the engine to stop and say when it has: whatever it printed for the old position comes before that answer.
  function flush() {
    ready = false;
    worker.postMessage('stop');
    worker.postMessage('isready');
    clearTimeout(watchdog);
    watchdog = setTimeout(() => { if (!ready) crashed('The engine stopped answering.'); }, SILENT);
  }

  return {
    get lines() { return lines; },

    // How far from level each of these positions is, after a very quick look (a few milliseconds each):
    // then([centipawns...]), or then(null) if the engine cannot say. The next analyse() or stop() cancels it.
    probe(fens, depth, then) {
      remember();
      searchId++;
      pending = current = null;
      active = false;
      lines = [];
      probing = { fens, depth, scores: [], last: null, then };
      if (!worker) start(); else if (ready) flush();
    },

    analyse(fen) {
      remember();
      probing = null;
      const { multipv, depth } = getSettings();
      const req = { fen, multipv, depth, id: ++searchId, again: false, done: false };
      current = req;
      active = true;
      sign = fen.split(' ')[1] === 'b' ? -1 : 1;
      const seen = known.get(fen);
      lines = seen ? seen.lines.slice(0, multipv).map((l) => l && { ...l, old: true }) : [];
      if (seen && seen.multipv >= multipv && seen.depth >= depth) {
        // searched to the end already: nothing to think about
        req.done = true;
        pending = null;
        if (worker && ready) flush();
        onLines(lines, true);
        return;
      }
      if (!worker) start();
      pending = req;
      if (ready) flush();
    },

    // Stop thinking and forget the lines (the position is being edited, or it is already over).
    stop() {
      remember();
      probing = null;
      searchId++;
      pending = null;
      current = null;
      active = false;
      lines = [];
      if (worker && ready) worker.postMessage('stop');
    },
  };
}
