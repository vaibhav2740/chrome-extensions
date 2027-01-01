// Fair play: Pawnshot is for learning, never for help against a person in a game that is still being played.
// On chess.com, chesskid.com and lichess the panel locks itself while a game against another person (or a rated puzzle)
// is in progress on the tab. Everything else is open: games against the computer, games that are over, reviews,
// analysis boards, lessons, broadcasts. Every way of reading the board goes through this check (the page's board data,
// a video frame, a screenshot), so a live game can't be read by "taking a picture" instead.
//
// Where the answer comes from, best first:
//   1. the address: /play/computer is a bot, /analysis is not a game being played
//   2. chess.com's own game object, read in the page's world by the background (`game` below): its result is "*" while
//      the game is on and "1-0", "0-1" or "1/2-1/2" once it is over. Class names on the page change with every redesign
//      (that is how the first version of this file stayed locked after a game); this does not depend on them.
//   3. what is on the page
// It fails closed: a page where people play stays locked unless one of these clearly says otherwise.
//
// Injected before content.js (classic script, same isolated world). check(location, document, game) is pure, for the
// tests. game: { result, over, mode } or null when it is not known.
(() => {
  const any = (doc, sels) => sels.some((s) => { try { return !!doc.querySelector(s); } catch (e) { return false; } });

  // ---- chess.com / chesskid.com ----
  // Pages where people play. `/analysis/game/live/123` (reviewing a game) starts with /analysis and is not matched;
  // `/games/archive` is not `/game/`.
  const CC_PLAY = /^\/(play|game|live|daily|variants|4-player-chess)(\/|$)/i;
  const CC_BOT = /^\/(play|game)\/(computer|bots?|coach)(\/|$)/i;
  const CC_PUZZLE = /^\/(puzzles|solo-chess)(\/|$)/i;
  const CC_PUZZLE_OPEN = /^\/puzzles\/(learning|custom|problem|themes?)(\/|$)/i; // unrated practice, a puzzle looked up
  // Parts of names that have outlived several redesigns ("game-over-modal-…", "game-result", "game-review-…").
  const CC_OVER = ['[class*="game-over"]', '[class*="game-result"]', '[class*="game-review"]', '[data-cy^="game-over"]', '[data-cy="game-review-button"]'];
  const CC_RUNNING = [
    '.clock-running', '.clock-player-turn', '[class*="resign-button"]', '[class*="abort-button"]', '[class*="draw-button"]',
    '[data-cy="resign-button"]', '[data-cy="abort-button"]', '[data-cy="draw-button"]',
  ];
  const FINISHED = /^(1-0|0-1|1\/2-1\/2|½-½)$/;

  // A rated puzzle that is finished, solved or failed: its rating is settled, and chess.com offers its own analysis.
  // (Not Rush or Battle, where the next puzzle follows at once.) Read from what the person sees, since the class names
  // are chess.com's to change: the heading says "Solved" or "Incorrect", and neither "White to move" nor the Hint
  // button is there any more. The words are English: in another language it stays locked, as it does when in doubt.
  const CC_PUZZLE_ONE = /^\/puzzles(\/(rated|training)(\/.*)?)?\/?$/i;
  const PUZZLE_DONE = /^(puzzle )?(solved|incorrect|failed)[.!]?$/i;
  const PUZZLE_ON = /^((white|black) to move|hint)[.!]?$/i;
  const seen = (el) => {
    if (typeof el.checkVisibility === 'function') return el.checkVisibility({ visibilityProperty: true });
    const win = el.ownerDocument.defaultView;
    for (let e = el; e; e = e.parentElement) { const s = win.getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden') return false; }
    return true;
  };
  function puzzleFinished(doc) {
    let done = false;
    const walk = doc.createTreeWalker(doc.body || doc.documentElement, 4 /* text */);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const text = n.nodeValue.length < 60 ? n.nodeValue.trim() : '';
      const on = PUZZLE_ON.test(text);
      if (!on && (done || !PUZZLE_DONE.test(text))) continue;
      if (!n.parentElement || !seen(n.parentElement)) continue;
      if (on) return false;
      done = true;
    }
    return done && ![...doc.querySelectorAll('button[aria-label="Hint" i]')].some(seen);
  }

  function chesscom(path, doc, game) {
    if (CC_PUZZLE.test(path)) {
      if (CC_PUZZLE_OPEN.test(path)) return null;
      return CC_PUZZLE_ONE.test(path) && puzzleFinished(doc) ? null : 'puzzle';
    }
    if (!CC_PLAY.test(path) || CC_BOT.test(path)) return null;
    if (game) {
      if (game.over === true || FINISHED.test(String(game.result || ''))) return null;
      if (game.mode === 'playing') return 'game';
    }
    if (any(doc, CC_RUNNING)) return 'game';
    if (any(doc, CC_OVER)) return null;
    // Keep the same lock in the tournament lobby, without claiming a game has started.
    if (/^\/play\/online\/tournaments\/?$/i.test(path)) return 'lobby';
    return 'game'; // a play page that does not say the game is over: assume it is not
  }

  // ---- lichess (and lichess-based sites, which share its page structure) ----
  const LI_GAME_VIEW = ['main.round', '.round__app'];
  const LI_RUNNING = ['.rclock.running', '.rcontrols .ricons', '.rcontrols .resign', '.rcontrols .abort'];
  const LI_OVER = ['.result-wrap', '.rcontrols .follow-up', '.follow-up'];
  const LI_PUZZLE_PATH = /^\/(training|streak|storm|racer)(\/|$)/i;

  // The computer's row has a plain name ("Stockfish level 5"); a person's is a link to their profile, and a visitor
  // without an account cannot choose a name.
  const againstStockfish = (doc) => [...doc.querySelectorAll('.ruser')]
    .some((r) => !r.querySelector('a') && /stockfish/i.test((r.querySelector('name') || r).textContent || ''));

  function lichess(path, doc) {
    if (LI_PUZZLE_PATH.test(path) || any(doc, ['main.puzzle', 'main.storm', 'main.racer'])) {
      return any(doc, ['.puzzle__feedback.after']) ? null : 'puzzle'; // solved (or given up): lichess shows its own engine too
    }
    if (!any(doc, LI_GAME_VIEW)) return null; // analysis board, studies, broadcasts, editor...
    if (againstStockfish(doc)) return null;
    if (any(doc, LI_RUNNING)) return 'game';
    if (any(doc, LI_OVER)) return null;
    return 'game';
  }

  const REASON = {
    lobby: 'Open a finished game to review it.',
    game: 'Analysis resumes after the game.',
    puzzle: 'Finish the puzzle to see analysis.',
  };

  const siteOf = (loc) => {
    const host = String((loc && loc.hostname) || '').toLowerCase();
    if (/(^|\.)chess\.com$/.test(host)) return 'chesscom';
    if (/(^|\.)chesskid\.com$/.test(host)) return 'chesskid';
    if (/(^|\.)lichess\.org$/.test(host)) return 'lichess';
    return null;
  };

  function check(loc, doc, game = null) {
    const path = String((loc && loc.pathname) || '/');
    let site = siteOf(loc), kind = null;
    if (site === 'chesscom' || site === 'chesskid') kind = chesscom(path, doc, game);
    else if (site === 'lichess') kind = lichess(path, doc);
    else if (any(doc, LI_GAME_VIEW) && any(doc, ['cg-board'])) { site = 'lichess-like'; kind = lichess(path, doc); }
    return { site, locked: !!kind, kind, reason: kind ? REASON[kind] : '' };
  }

  // Is this a page where the page's own game object decides? (Asking for it is a round trip, so only then.)
  function asksGame(loc) {
    const path = String((loc && loc.pathname) || '/');
    return /^chess(com|kid)$/.test(siteOf(loc) || '') && CC_PLAY.test(path) && !CC_BOT.test(path);
  }

  globalThis.__pawnshotFairPlay = { check, asksGame };
})();
