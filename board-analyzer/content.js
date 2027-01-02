(() => {
  if (window.__pawnshot) {
    window.__pawnshot.toggle();
    return;
  }
  // A panel left on the page by an earlier copy of the extension (it was reloaded or updated) is dead: remove it.
  for (const old of document.querySelectorAll('[data-pawnshot-host]')) old.remove();

  // ---------- fair play ----------
  // fairplay.js is injected just before this file. Without it, chess sites stay locked (fail closed).
  let pageGame = null; // { path, game }: what chess.com's own game object said last, and on which page
  function fairPlay() {
    const fp = globalThis.__pawnshotFairPlay;
    if (fp) return fp.check(location, document, pageGame && pageGame.path === location.pathname ? pageGame.game : null);
    const chessSite = /(^|\.)(chess\.com|chesskid\.com|lichess\.org)$/i.test(location.hostname);
    return { site: null, locked: chessSite, kind: chessSite ? 'game' : null, reason: chessSite ? 'Pawnshot could not check this page for a live game, so it stays off here.' : '' };
  }

  // ---------- position reading ----------

  const PIECE_FEN = { p: 'p', n: 'n', b: 'b', r: 'r', q: 'q', k: 'k' };

  function areaOf(el) {
    const r = el.getBoundingClientRect();
    return r.width * r.height;
  }

  // Returns { grid: 8x8 (rank 8 first) of FEN letters or null, justMoved: 'w'|'b'|null, black, moving, src }
  // black: Black is at the bottom; moving: a piece is on its way, so the squares are not what they will be
  function readChessCom() {
    const boards = [...document.querySelectorAll('wc-chess-board, chess-board')].filter((b) => areaOf(b) > 0);
    if (!boards.length) return null;
    boards.sort((a, b) => areaOf(b) - areaOf(a));
    const board = boards[0];
    const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
    const colorAt = {};
    let count = 0;
    for (const el of board.querySelectorAll('.piece')) {
      let color = null, type = null, file = null, rank = null;
      for (const c of el.classList) {
        let m;
        if ((m = /^([wb])([pnbrqk])$/.exec(c))) { color = m[1]; type = m[2]; }
        else if ((m = /^square-(\d)(\d)$/.exec(c))) { file = +m[1]; rank = +m[2]; }
      }
      if (!color || file == null || file < 1 || file > 8 || rank < 1 || rank > 8) continue;
      const letter = color === 'w' ? PIECE_FEN[type].toUpperCase() : PIECE_FEN[type];
      grid[8 - rank][file - 1] = letter;
      colorAt[`${file}${rank}`] = color;
      count++;
    }
    if (!count) return null;
    let justMoved = null;
    for (const h of board.querySelectorAll('.highlight')) {
      for (const c of h.classList) {
        const m = /^square-(\d\d)$/.exec(c);
        if (m && colorAt[m[1]]) { justMoved = colorAt[m[1]]; }
      }
    }
    return { grid, justMoved, black: board.classList.contains('flipped'), moving: false, src: 'chess.com board' };
  }

  function readLichess() {
    const cgBoard = document.querySelector('cg-board');
    if (!cgBoard) return null;
    const rect = cgBoard.getBoundingClientRect();
    if (!rect.width) return null;
    const sq = rect.width / 8;
    const wrap = cgBoard.closest('.cg-wrap');
    const flipped = !!(wrap && wrap.classList.contains('orientation-black'));
    const pos = (el) => {
      const m = /translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px/.exec(el.style.transform || '');
      if (!m) return null;
      let f = Math.round(+m[1] / sq), r = Math.round(+m[2] / sq); // r: 0 = top row
      if (flipped) { f = 7 - f; r = 7 - r; }
      return f >= 0 && f < 8 && r >= 0 && r < 8 ? [f, r] : null;
    };
    const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
    const names = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };
    let count = 0, moving = false;
    for (const el of cgBoard.querySelectorAll('piece')) {
      const cls = [...el.classList];
      // lichess slides pieces with a transform: half-way, a piece looks as if it stood on a square in between
      if (cls.includes('anim') || cls.includes('dragging')) moving = true;
      if (cls.includes('ghost') || cls.includes('fading')) continue; // the shadow of a dragged piece, a captured one
      const color = cls.includes('white') ? 'w' : cls.includes('black') ? 'b' : null;
      const type = cls.map((c) => names[c]).find(Boolean);
      const p = pos(el);
      if (!color || !type || !p) continue;
      grid[p[1]][p[0]] = color === 'w' ? type.toUpperCase() : type;
      count++;
    }
    if (!count) return null;
    let justMoved = null;
    for (const el of cgBoard.querySelectorAll('square.last-move')) {
      const p = pos(el);
      const letter = p && grid[p[1]][p[0]];
      if (letter) justMoved = letter === letter.toUpperCase() ? 'w' : 'b';
    }
    return { grid, justMoved, black: flipped, moving, src: 'lichess board' };
  }

  const hasBoard = () => !!document.querySelector('wc-chess-board, chess-board, cg-board');

  function gridToFen(read) {
    const { grid, justMoved } = read;
    const rows = grid.map((row) => {
      let s = '', empty = 0;
      for (const c of row) {
        if (!c) empty++;
        else { if (empty) { s += empty; empty = 0; } s += c; }
      }
      return s + (empty || '');
    });
    // castling rights guessed from pieces still on their home squares
    let castle = '';
    if (grid[7][4] === 'K') {
      if (grid[7][7] === 'R') castle += 'K';
      if (grid[7][0] === 'R') castle += 'Q';
    }
    if (grid[0][4] === 'k') {
      if (grid[0][7] === 'r') castle += 'k';
      if (grid[0][0] === 'r') castle += 'q';
    }
    const turn = justMoved === 'w' ? 'b' : 'w';
    return `${rows.join('/')} ${turn} ${castle || '-'} - 0 1`;
  }

  const placement = (fen) => fen.split(' ')[0];

  // The page's own game object, read in the page's world by the background: the exact position, and on chess.com
  // whether the game is over.
  async function mainFen() {
    const path = location.pathname;
    const r = await new Promise((resolve) => {
      setTimeout(() => resolve(null), 1500); // the background never answered (the extension was just reloaded)
      try {
        chrome.runtime.sendMessage({ type: 'mainFen' }, (a) => { void chrome.runtime.lastError; resolve(a || null); });
      } catch (e) { resolve(null); }
    });
    pageGame = r && r.game ? { path, game: r.game } : null;
    return r;
  }
  // On a page where people play, ask the page itself whether the game is over before deciding.
  async function askFairPlay() {
    const fp = globalThis.__pawnshotFairPlay;
    if (fp && fp.asksGame(location)) await mainFen();
    return fairPlay();
  }

  // Follow asks several times a second. The page's own game object is read through the background (a round trip),
  // so only do that when the pieces on screen have changed; otherwise the last answer is still right.
  const readPage = () => readChessCom() || readLichess();
  let lastRead = null; // { domFen, result, tries }
  async function snapshot(auto) {
    let dom = readPage();
    if (dom && dom.moving) {
      if (auto) return { fen: null, src: 'a piece is moving' }; // the next look, a moment later, sees where it lands
      for (let i = 0; i < 12 && dom && dom.moving; i++) { await new Promise((r) => setTimeout(r, 50)); dom = readPage(); }
    }
    const domFen = dom ? gridToFen(dom) : null;
    const black = !!(dom && dom.black);
    if (auto && lastRead && lastRead.domFen === domFen && lastRead.tries > 3) return { ...lastRead.result, black };
    let result = null;
    const main = await mainFen();
    if (main && main.fen) {
      const f = main.fen.trim().split(/\s+/);
      while (f.length < 6) f.push(['w', '-', '-', '0', '1'][f.length - 1]);
      const full = f.join(' ');
      // Prefer the displayed board (DOM) for piece placement; use the game object for
      // turn/castling/en-passant only when it agrees with what is on screen.
      if (!domFen || placement(full) === placement(domFen)) result = { fen: full, src: main.src };
    }
    if (!result) result = domFen ? { fen: domFen, src: dom.src + ' (turn/castling guessed)' } : { fen: null, src: 'no board found on this page' };
    // The game object can be a moment behind the pieces (or ahead). Then its turn and castling could not be used yet,
    // so ask a few more times before settling for the guess.
    const settled = !main || !main.fen || !domFen || placement(main.fen.trim()) === placement(domFen);
    lastRead = { domFen, result, tries: settled ? 9 : (lastRead && lastRead.domFen === domFen ? lastRead.tries : 0) + 1 };
    return { ...result, black };
  }

  // ---------- videos (YouTube and other players) ----------
  // A frame straight from the <video> element is sharper than a screenshot, has no player buttons or captions on it,
  // needs no screenshot permission and does not make the panel blink. Some sites forbid reading their video
  // ("tainted" canvas); then the panel falls back to a screenshot.

  // loose: also a video that has no picture ready this instant (buffering, changing quality).
  function findVideo(loose = false) {
    let best = null, bestArea = 0;
    for (const v of document.querySelectorAll('video')) {
      if (!v.videoWidth || !v.videoHeight || (!loose && v.readyState < 2)) continue;
      // A camera or a shared screen (a live MediaStream) is not a video someone published. Reading one could follow
      // the reader's own game from another window, so Pawnshot leaves those alone.
      if (typeof MediaStream === 'function' && v.srcObject instanceof MediaStream) continue;
      const r = v.getBoundingClientRect();
      const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
      const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      if (w < 200 || h < 150) continue; // thumbnails and previews
      if (w * h > bestArea) { best = v; bestArea = w * h; }
    }
    return best;
  }

  // region: [x0, y0, x1, y1] as fractions of the video picture, or null for all of it.
  function videoRect(v, region) {
    const W = v.videoWidth, H = v.videoHeight;
    const [x0, y0, x1, y1] = region || [0, 0, 1, 1];
    return { sx: x0 * W, sy: y0 * H, sw: Math.max(1, (x1 - x0) * W), sh: Math.max(1, (y1 - y0) * H) };
  }

  const TAINTED = 'This video does not let other programs read its picture.';
  let lastWhole = null; // the whole picture last read, for a few seconds: the clocks are looked at in that same picture
  function grabVideo(v, region, maxEdge) {
    const { sx, sy, sw, sh } = videoRect(v, region);
    const scale = Math.min(1, maxEdge / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * scale));
    c.height = Math.max(1, Math.round(sh * scale));
    return new Promise((resolve) => {
      try {
        c.getContext('2d').drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
        if (!region) {
          const whole = lastWhole = { c, at: Date.now(), t: v.currentTime * 1000 };
          setTimeout(() => { if (lastWhole === whole) lastWhole = null; }, 8000);
        }
        c.toBlob((b) => resolve(b ? { ok: true, blob: b, size: [c.width, c.height] } : { ok: false, error: 'Could not read the video picture.' }), 'image/jpeg', 0.92);
      } catch (e) {
        resolve({ ok: false, tainted: true, error: TAINTED });
      }
    });
  }

  // The board and what stands around it (the players' clocks), small and grey. first: from the picture that was read,
  // so a move played since then shows. A paused video has nothing new to show.
  function aroundBoard(v, board, first) {
    const from = first && lastWhole ? lastWhole : null;
    if (!from && v.paused) return { ok: true, paused: true };
    const W = from ? from.c.width : v.videoWidth, H = from ? from.c.height : v.videoHeight;
    const bw = (board[2] - board[0]) * W, bh = (board[3] - board[1]) * H;
    const x0 = Math.max(0, board[0] * W - 0.35 * bw), x1 = Math.min(W, board[2] * W + 0.5 * bw);
    const y0 = Math.max(0, board[1] * H - 0.16 * bh), y1 = Math.min(H, board[3] * H + 0.16 * bh);
    const k = Math.min(1, 900 / (x1 - x0));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((x1 - x0) * k));
    c.height = Math.max(1, Math.round((y1 - y0) * k));
    try {
      const g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingQuality = 'high';
      g.drawImage(from ? from.c : v, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
      const d = g.getImageData(0, 0, c.width, c.height).data, px = new Uint8Array(c.width * c.height);
      for (let i = 0, o = 0; i < px.length; i++, o += 4) px[i] = (d[o] * 77 + d[o + 1] * 150 + d[o + 2] * 29) >> 8;
      return {
        ok: true, paused: !!v.paused, px, w: c.width, h: c.height, t: from ? from.t : v.currentTime * 1000,
        box: [(board[0] * W - x0) * k, (board[1] * H - y0) * k, (board[2] * W - x0) * k, (board[3] * H - y0) * k],
      };
    } catch (e) { return { ok: false }; }
  }

  // ---------- Follow a video ----------
  // Several times a second a small thumbnail of the board area (the board plus a margin, REGION px square) is taken
  // from the video. Once it has changed and then held still (the move is over), it goes to the panel, which usually
  // finds the move from it alone in about a millisecond. When it cannot, or now and then to make sure, the panel asks
  // for a sharp picture of the area for the neural reader (followGrab). One sharp picture at a time; the panel says
  // when it is done and how long the computer should rest before the next.
  const REGION = 160;
  const MOVED = 60; // thumbnail pixels that changed clearly: a piece moving changes a few hundred, video noise a few
  const STILL = 40;
  const SPOT = 12; // ...or this many on each of two squares: a white pawn in a soft picture changes little
  const slowDevice = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
  const follow = {
    board: null, region: null, box: null, timer: null, watchId: 0, seq: 0, sent: null, prev: null, changedAt: 0,
    want: false, wantAt: 0, inflight: 0, gap: 0, lastFrame: 0, cost: 0, partAt: 0,
  };

  let thumbCanvas = null;
  function thumbnail(v, region) {
    if (!thumbCanvas) { thumbCanvas = document.createElement('canvas'); thumbCanvas.width = thumbCanvas.height = REGION; }
    const g = thumbCanvas.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high'; // a smooth shrink, so every pixel stands for its whole patch of the board
    const { sx, sy, sw, sh } = videoRect(v, region);
    g.drawImage(v, sx, sy, sw, sh, 0, 0, REGION, REGION);
    const d = g.getImageData(0, 0, REGION, REGION).data; // throws on a tainted video
    const rgb = new Uint8Array(REGION * REGION * 3);
    for (let i = 0, j = 0; j < rgb.length; i += 4, j += 3) { rgb[j] = d[i]; rgb[j + 1] = d[i + 1]; rgb[j + 2] = d[i + 2]; }
    return rgb;
  }
  // How many pixels of the board itself changed (n), and on how many squares clearly so (spots). The margin around it
  // does not count: a camera, a clock or a chat right next to the board never holds still, and every move would wait
  // for it.
  function changed(a, b) {
    const [bx0, by0, bx1, by1] = (follow.box || [0, 0, 1, 1]).map((v) => Math.max(0, Math.min(1, v)) * REGION);
    const on = new Uint16Array(64), kx = 8 / (bx1 - bx0), ky = 8 / (by1 - by0);
    let n = 0;
    for (let y = Math.ceil(by0); y < Math.floor(by1); y++) {
      const row = Math.min(7, Math.floor((y + 0.5 - by0) * ky)) * 8;
      for (let x = Math.ceil(bx0), j = (y * REGION + x) * 3; x < Math.floor(bx1); x++, j += 3) {
        const d = (a[j] - b[j]) * 0.3 + (a[j + 1] - b[j + 1]) * 0.59 + (a[j + 2] - b[j + 2]) * 0.11;
        const g = a[j + 1] - b[j + 1]; // a premove being played: red turns to yellow, about as bright
        if (d > 28 || d < -28 || g > 45 || g < -45) { n++; on[row + Math.min(7, Math.floor((x + 0.5 - bx0) * kx))]++; }
      }
    }
    return { n, spots: on.reduce((k, c) => k + (c >= SPOT ? 1 : 0), 0) };
  }
  const movedSince = (px, sent) => { const c = changed(px, sent); return c.n >= MOVED || c.spots > 1; };

  function expand(b, m) {
    const w = b[2] - b[0], h = b[3] - b[1];
    return [Math.max(0, b[0] - w * m), Math.max(0, b[1] - h * m), Math.min(1, b[2] + w * m), Math.min(1, b[3] + h * m)];
  }

  function startFollow(board, watchId) {
    stopFollow();
    follow.watchId = watchId;
    follow.board = followedBoard = board;
    follow.region = expand(board, 0.06);
    const [rx0, ry0, rx1, ry1] = follow.region;
    // where the board sits inside the region, as fractions of the region (the panel turns it into pixels)
    follow.box = [(board[0] - rx0) / (rx1 - rx0), (board[1] - ry0) / (ry1 - ry0), (board[2] - rx0) / (rx1 - rx0), (board[3] - ry0) / (ry1 - ry0)];
    const v = findVideo();
    try { follow.sent = v ? thumbnail(v, follow.region) : null; } catch (e) { follow.sent = null; }
    follow.prev = follow.sent;
    follow.want = true; // one sharp picture first, so the panel learns what this board looks like
    follow.wantAt = Date.now();
    schedule(0);
  }

  function stopFollow() {
    clearTimeout(follow.timer);
    Object.assign(follow, { board: null, region: null, box: null, timer: null, sent: null, prev: null, changedAt: 0, want: false, inflight: 0 });
  }

  function schedule(ms) { clearTimeout(follow.timer); follow.timer = setTimeout(tick, ms); }

  // How long to wait before the next look: about 9 a second, less on a slow computer or when looking takes long,
  // and slowly while a paused video shows nothing new.
  function nextLook(v, still) {
    let ms = slowDevice ? 180 : 110;
    ms = Math.max(ms, follow.cost * 12);
    if (still && v && v.paused) ms = Math.max(ms, 400);
    return Math.min(1000, Math.round(ms));
  }

  async function sendFrame(v, px, region) {
    follow.want = false;
    follow.inflight = Date.now();
    const g = await grabVideo(v, region, 1024);
    // The player may have switched boards while the canvas encoded this crop.
    if (follow.region !== region) return;
    if (!g.ok) {
      follow.inflight = 0;
      if (g.tainted) { stopFollow(); toPanel({ type: 'followError', watchId: follow.watchId, error: g.error }); }
      return;
    }
    // the thumbnail goes along: it is what the next thumbnails are compared with once this picture is read
    toPanel({ type: 'followFrame', watchId: follow.watchId, seq: follow.seq, blob: g.blob, size: g.size, box: follow.box, region, px, pxSize: REGION });
  }

  async function tick() {
    follow.timer = null;
    if (!follow.board) return;
    if (follow.inflight && Date.now() - follow.inflight > 15000) follow.inflight = 0; // the panel never answered
    const v = findVideo();
    if (!v || document.hidden || host.style.display === 'none' || fairPlay().locked) { schedule(500); return; }
    const t0 = performance.now();
    let px;
    const region = follow.region;
    try { px = thumbnail(v, region); } catch (e) {
      stopFollow();
      toPanel({ type: 'followError', watchId: follow.watchId, error: TAINTED });
      return;
    }
    follow.cost = follow.cost * 0.8 + (performance.now() - t0) * 0.2;
    const was = follow.prev;
    const still = !!was && changed(px, was).n <= STILL;
    follow.prev = px;
    const moved = !follow.sent || movedSince(px, follow.sent);
    if (moved && !follow.changedAt) follow.changedAt = Date.now();
    // the move is over: send what the board shows now (a picture that never settles goes after a second anyway)
    if (moved && (still || Date.now() - follow.changedAt > 1000)) {
      follow.sent = px;
      follow.changedAt = 0;
      toPanel({ type: 'followTiles', watchId: follow.watchId, seq: ++follow.seq, px, size: REGION, ...(still ? {} : { was }) });
    } else if (moved && was && Date.now() - Math.max(follow.changedAt, follow.partAt) > 300) {
      // something keeps moving on a part of the board (a stream's pop-up): with the picture from a moment ago the
      // panel can tell which squares are at rest, and see a move on those without waiting
      follow.partAt = Date.now();
      toPanel({ type: 'followTiles', watchId: follow.watchId, seq: ++follow.seq, px, was, size: REGION, part: true });
    }
    // a sharp picture is taken when the board is still (a busy picture that never settles: after 1.5 s anyway)
    const ready = still || Date.now() - follow.wantAt > 1500;
    if (follow.want && ready && !follow.inflight && Date.now() - follow.lastFrame >= follow.gap) await sendFrame(v, px, region);
    if (follow.region === region && !follow.timer) schedule(nextLook(v, still));
  }

  const onSeek = () => { if (follow.board) { follow.want = true; follow.wantAt = Date.now(); schedule(60); } };
  document.addEventListener('seeked', onSeek, true);

  // ---------- where the followed board is on the screen ----------
  let followedBoard = null; // the board Follow watched last, as fractions of the video picture (kept while it is off screen)
  function onScreen(v, board) {
    const p = pictureRect(v);
    return { x: p.x + board[0] * p.w, y: p.y + board[1] * p.h, w: (board[2] - board[0]) * p.w, h: (board[3] - board[1]) * p.h };
  }
  function boardRect() {
    let r = null;
    const own = [...document.querySelectorAll('wc-chess-board, chess-board, cg-board')].filter((b) => areaOf(b) > 0).sort((a, b) => areaOf(b) - areaOf(a))[0];
    if (own) { const b = own.getBoundingClientRect(); r = { x: b.left, y: b.top, w: b.width, h: b.height, element: own }; }
    else {
      const v = followedBoard && findVideo(true);
      if (v) r = { ...onScreen(v, followedBoard), element: v };
    }
    return r && r.w > 60 && r.h > 60 ? r : null;
  }

  // ---------- showing which board is followed ----------
  // A green outline over the video around the board Follow has picked, for a moment. It is drawn on the page, not in
  // the video, so it is never in a picture the reader sees.
  let markEl = null, markTimer = null;
  function pictureRect(v) { // where the video's picture sits inside its element (object-fit)
    const r = v.getBoundingClientRect();
    const vw = v.videoWidth, vh = v.videoHeight;
    let fit = 'contain';
    try { fit = getComputedStyle(v).objectFit || 'contain'; } catch (e) { /* detached */ }
    if (fit === 'fill' || !vw || !vh) return { x: r.left, y: r.top, w: r.width, h: r.height };
    let k = fit === 'cover' ? Math.max(r.width / vw, r.height / vh) : Math.min(r.width / vw, r.height / vh);
    if (fit === 'none') k = 1;
    if (fit === 'scale-down') k = Math.min(1, k);
    return { x: r.left + (r.width - vw * k) / 2, y: r.top + (r.height - vh * k) / 2, w: vw * k, h: vh * k };
  }
  function hideMark() {
    clearTimeout(markTimer);
    if (markEl) markEl.remove();
  }
  function markBoard(board) {
    const v = findVideo();
    if (!v || host.style.display === 'none') return;
    const { x, y, w, h } = onScreen(v, board);
    if (!(w > 24 && h > 24) || x > innerWidth || y > innerHeight || x + w < 0 || y + h < 0) return;
    hideMark();
    if (!markEl) { markEl = document.createElement('div'); markEl.setAttribute('data-pawnshot-mark', ''); }
    markEl.style.cssText = 'all:initial;display:block;position:fixed;z-index:2147483646;pointer-events:none;box-sizing:border-box;' +
      `left:${Math.round(x) - 3}px;top:${Math.round(y) - 3}px;width:${Math.round(w) + 6}px;height:${Math.round(h) + 6}px;` +
      'border:3px solid #53d3af;border-radius:8px;box-shadow:0 0 0 1px rgba(0,0,0,.5),0 0 22px rgba(83,211,175,.6);' +
      'opacity:1;transition:opacity .7s ease;';
    (host.parentNode || document.documentElement).appendChild(markEl);
    markTimer = setTimeout(() => {
      if (markEl) markEl.style.opacity = '0';
      markTimer = setTimeout(hideMark, 750);
    }, 1500);
  }

  // ---------- panel UI ----------

  // The host is the glass shell; the panel iframe is transparent so the blur shows through.
  // The whole shell lives in a shadow root and the host starts from `all: initial`, so the page's own CSS (an `img`
  // margin, a `div` transition, a `* { box-sizing }`...) cannot reach it and it looks the same on every site.
  const host = document.createElement('div');
  host.setAttribute('data-pawnshot-host', '');
  host.style.cssText = 'all:initial;display:block;position:fixed;top:24px;right:16px;z-index:2147483647;box-sizing:border-box;overflow:hidden;' +
    'font:12px/1.35 -apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",system-ui,sans-serif;' +
    'border:1px solid rgba(255,255,255,.16);';

  const bar = document.createElement('div');
  bar.title = 'Drag to move · double-click for only the eval bar';
  bar.style.cssText = 'display:flex;align-items:center;gap:10px;height:46px;padding:0 10px 0 18px;box-sizing:border-box;' +
    'cursor:grab;user-select:none;-webkit-user-select:none;touch-action:none;';
  const logo = document.createElement('img');
  logo.src = chrome.runtime.getURL('icons/48.png');
  logo.alt = '';
  logo.draggable = false;
  logo.style.cssText = 'width:24px;height:24px;display:block;flex:none;margin:0;padding:0;border:0;max-width:none;filter:drop-shadow(0 2px 5px rgba(0,0,0,.35));';
  const title = document.createElement('span');
  title.textContent = 'Pawnshot';
  title.style.cssText = 'font-size:13px;font-weight:650;letter-spacing:-.01em;color:rgba(255,255,255,.94);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;font-variant-numeric:tabular-nums;';

  // a slim upright bar, half filled: what the panel turns into
  const ICON_MIN = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style="display:block"><rect x="5.3" y="1.8" width="5.4" height="12.4" rx="2.7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6.6 8h2.8v3.6a1.4 1.4 0 0 1-2.8 0z" fill="currentColor"/></svg>';
  const ICON_CLOSE = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style="display:block;fill:currentColor"><path d="M4.2 3 8 6.8 11.8 3 13 4.2 9.2 8l3.8 3.8-1.2 1.2L8 9.2 4.2 13 3 11.8 6.8 8 3 4.2z"/></svg>';
  const SVG_STROKE = 'viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" style="display:block;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round"';
  // Inward arrows switch to compact view, outward arrows restore the full panel.
  const ICON_COMPACT = '<svg ' + SVG_STROKE + '><path d="M16.6 3.4 11.5 8.5m0-4.75V8.5h4.75M3.4 16.6l5.1-5.1m-4.75 0H8.5v4.75"/></svg>';
  const ICON_FULL = '<svg ' + SVG_STROKE + '><path d="M11.75 3.5h4.75v4.75m-.25-4.5-5.15 5.15M8.25 16.5H3.5v-4.75m.25 4.5L8.9 11.1"/></svg>';
  function headerButton(html, label, hoverBg, hoverColor) {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = html;
    b.title = label;
    b.setAttribute('aria-label', label);
    const idle = 'rgba(235,238,255,.6)';
    b.style.cssText = 'all:unset;box-sizing:border-box;width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;' +
      'border-radius:50%;cursor:pointer;flex:none;color:' + idle + ';transition:background .16s,color .16s;';
    b.addEventListener('mouseenter', () => { b.style.background = hoverBg; b.style.color = hoverColor; });
    b.addEventListener('mouseleave', () => { b.style.background = 'transparent'; b.style.color = idle; });
    return b;
  }
  const compactBtn = headerButton(ICON_COMPACT, 'Compact view', 'rgba(255,255,255,.14)', '#fff');
  const minBtn = headerButton(ICON_MIN, 'Only the eval bar', 'rgba(255,255,255,.14)', '#fff');
  const closeBtn = headerButton(ICON_CLOSE, 'Hide (click the extension icon to show again)', 'rgba(255,69,58,.22)', '#ff6961');
  const actions = document.createElement('div');
  actions.style.cssText = 'margin-left:auto;display:flex;align-items:center;gap:2px;flex:none;';
  actions.append(compactBtn, minBtn, closeBtn);
  bar.append(logo, title, actions);

  const frame = document.createElement('iframe');
  frame.src = chrome.runtime.getURL('panel.html');
  frame.title = 'Pawnshot';
  // color-scheme must be the panel document's (panel.html, panel.css), said outright: when the two differ the browser
  // paints the frame solid white, and the panel's white text and buttons vanish. `normal` is not enough: it means "the
  // page's", which is dark on sites like X.
  frame.style.cssText = 'width:100%;height:600px;border:0;display:block;background:transparent;color-scheme:only light;';
  frame.setAttribute('allowtransparency', 'true');
  frame.allow = 'clipboard-write'; // lets the panel's "Copy FEN" use the async clipboard from inside a cross-origin frame
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.append(bar, frame);
  document.documentElement.appendChild(host);

  const panelOrigin = new URL(frame.src).origin;
  const toPanel = (msg, transfer) => { try { frame.contentWindow.postMessage(msg, panelOrigin, transfer); } catch (e) { /* panel not ready */ } };

  // ---- shell appearance: glass (blur) or basic (solid), minimized or open ----
  // Backdrop blur is re-computed whenever the content behind it changes (a playing video, an animated board), which is
  // the expensive case on weak GPUs. So: a modest blur radius, no blur at all while dragging, and a basic-style fallback.
  const GLASS_BG = 'linear-gradient(180deg,rgba(46,50,70,.70),rgba(22,24,36,.74))';
  const GLASS_DRAG_BG = 'linear-gradient(180deg,rgba(46,50,70,.90),rgba(22,24,36,.92))';
  const BASIC_BG = '#1e212d';
  function autoGlass() {
    try {
      if (window.matchMedia && ['(prefers-reduced-transparency: reduce)', '(prefers-contrast: more)'].some((q) => window.matchMedia(q).matches)) return false;
      if (navigator.deviceMemory && navigator.deviceMemory <= 2) return false;
      if (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2) return false;
    } catch (e) { /* unknown: assume capable */ }
    return true;
  }
  let glassOn = autoGlass();
  let view = 'panel';         // 'panel', or 'bar': only the eval bar is on screen
  let dragging = false;
  let compactOn = false;
  let resizeMotion;
  let baseWidth = 374;        // panel width + border, reported by the panel (differs in compact view)
  let lastPanelHeight = 600;
  // Keep the whole panel on screen: cap the frame to the viewport and slide the panel up if its bottom would be cut off.
  const HEADER_H = 46, BORDER = 2, MARGIN = 12;
  function frameMax() { return Math.max(200, innerHeight - HEADER_H - BORDER - 2 * MARGIN); }
  function hostHeight() { return HEADER_H + BORDER + (parseFloat(frame.style.height) || 0); }
  function fitIntoView() {
    frame.style.height = Math.max(200, Math.min(lastPanelHeight, frameMax())) + 'px';
    const maxTop = Math.max(MARGIN, innerHeight - hostHeight() - MARGIN);
    const top = parseFloat(host.style.top) || MARGIN;
    host.style.top = Math.max(MARGIN, Math.min(top, maxTop)) + 'px';
    if (host.style.left) {
      const maxLeft = Math.max(0, innerWidth - 60);
      host.style.left = Math.max(0, Math.min(parseFloat(host.style.left) || 0, maxLeft)) + 'px';
    }
  }
  window.addEventListener('resize', () => { fitIntoView(); evalBar.layoutSoon(); });

  function applyShell() {
    if (dragging || view === 'bar') resizeMotion?.cancel();
    const blur = glassOn && !dragging ? 'blur(20px) saturate(160%)' : 'none';
    host.style.backdropFilter = blur;
    host.style.webkitBackdropFilter = blur;
    host.style.background = !glassOn ? BASIC_BG : dragging ? GLASS_DRAG_BG : GLASS_BG;
    host.style.boxShadow = glassOn
      // the light catches the rim (brightest along the top); a large pane casts a deep, soft shadow
      ? '0 24px 60px rgba(0,0,0,.38),0 3px 12px rgba(0,0,0,.24),inset 0 1px 1px rgba(255,255,255,.34),inset 0 0 0 .5px rgba(255,255,255,.12),inset 0 -1px 1px rgba(255,255,255,.08)'
      : '0 10px 28px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.10)';
    host.style.borderRadius = '32px';
    // Behind the bar the panel keeps running, one see-through pixel large. It must stay on the page and on screen:
    // Chrome slows down timers in a frame nobody can see, and the bar would lag behind the video.
    const small = view === 'bar';
    host.style.width = small ? '1px' : baseWidth + 'px';
    host.style.height = small ? '1px' : 'auto';
    host.style.borderWidth = small ? '0' : '1px';
    host.style.opacity = small ? '0' : '1';
    host.style.pointerEvents = small ? 'none' : 'auto';
    host.toggleAttribute('inert', small);
    bar.style.display = small ? 'none' : 'flex';
    if (small) {
      host.style.backdropFilter = host.style.webkitBackdropFilter = 'none';
      host.style.boxShadow = 'none';
      host.style.background = 'none';
    }
    evalBar.setGlass(glassOn);
    compactBtn.innerHTML = compactOn ? ICON_FULL : ICON_COMPACT;
    const clabel = compactOn ? 'Full view' : 'Compact view';
    compactBtn.title = clabel;
    compactBtn.setAttribute('aria-label', clabel);
    host.dataset.glass = glassOn ? 'on' : 'off';
    host.dataset.view = view;
    host.dataset.compact = compactOn ? 'true' : 'false';
    fitIntoView();
  }

  // The panel pauses its engine and stops following while it is hidden, so it costs nothing in the background.
  // Shrunk to the eval bar is not hidden: the panel goes on following and thinking for it.
  let lastShown = null;
  function reportShown() {
    const shown = host.style.display !== 'none';
    if (shown === lastShown) return;
    lastShown = shown;
    toPanel({ type: 'shown', visible: shown });
  }
  function setHidden(v) {
    if (v) resizeMotion?.cancel();
    host.style.display = v ? 'none' : 'block';
    evalBar.show(!v && view === 'bar');
    if (v) stopFollow();
    reportShown();
  }

  // ---- the eval bar (evalbar.js) ----
  const store = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  const save = (o) => { try { if (store) store.set(o); } catch (e) { /* the extension was reloaded */ } };
  const evalBar = globalThis.__pawnshotBar({
    boardRect,
    send: (command) => toPanel({ type: 'bar', command }),
    onOpen: () => setView('panel'),
    onClose: () => setHidden(true),
    save: (barPlace) => save({ barPlace }),
  });
  (host.parentNode || document.documentElement).appendChild(evalBar.el);
  const tellView = () => toPanel({ type: 'view', bar: view === 'bar' });
  function setView(v, remember = true) {
    view = v;
    applyShell();
    evalBar.show(v === 'bar' && host.style.display !== 'none');
    tellView();
    if (remember) save({ view });
  }
  // The board can move without any event: another layout in the player, a page that is still loading.
  setInterval(() => { if (evalBar.visible && !document.hidden) evalBar.layout(); }, 400);
  window.addEventListener('scroll', () => evalBar.layoutSoon(), { capture: true, passive: true });
  applyShell();
  // Opened the way it was left: whoever watched with only the bar gets the bar, where there is something to follow.
  if (store) {
    host.style.visibility = 'hidden';
    const start = (v) => {
      if (host.style.visibility !== 'hidden') return;
      host.style.visibility = '';
      evalBar.setPlace(v && v.barPlace);
      if (followedBoard) evalBar.followBoard(); // detection can finish before storage returns
      if (v && v.view === 'bar' && view === 'panel' && (hasBoard() || findVideo(true))) setView('bar', false);
    };
    try { store.get(['view', 'barPlace'], start); } catch (e) { start(null); }
    setTimeout(() => start(null), 400);
  }

  minBtn.addEventListener('click', () => setView('bar'));
  compactBtn.addEventListener('click', () => toPanel({ type: 'toggleCompact' }));
  closeBtn.addEventListener('click', () => setHidden(true));
  bar.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) setView('bar'); });

  // drag (pointer capture keeps events flowing even over the iframe)
  let drag = null;
  bar.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return; // buttons are clicks, not drag handles
    dragging = true;
    bar.style.cursor = 'grabbing';
    applyShell();
    const r = host.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    bar.setPointerCapture(e.pointerId);
  });
  bar.addEventListener('pointermove', (e) => {
    if (!drag) return;
    host.style.left = Math.max(0, Math.min(innerWidth - 60, e.clientX - drag.dx)) + 'px';
    host.style.top = Math.max(0, Math.min(innerHeight - 30, e.clientY - drag.dy)) + 'px';
    host.style.right = 'auto';
  });
  const endDrag = () => {
    if (!drag) return;
    drag = null;
    dragging = false;
    bar.style.cursor = 'grab';
    applyShell();
  };
  bar.addEventListener('pointerup', endDrag);
  bar.addEventListener('pointercancel', endDrag);

  // Full-screen video hides everything outside the full-screen element, the panel included. Move the panel into it
  // (and back out afterwards). moveBefore keeps the panel's frame alive; without it the panel just stays outside.
  document.addEventListener('fullscreenchange', () => {
    const fs = document.fullscreenElement;
    const target = fs && fs.tagName !== 'VIDEO' && fs !== document.documentElement ? fs : document.documentElement;
    if (host.parentNode !== target && typeof target.moveBefore === 'function') {
      try { target.moveBefore(host, null); fitIntoView(); } catch (e) { /* stays where it is */ }
    }
    // the bar has no frame to keep alive, so it can always come along
    if (evalBar.el.parentNode !== target) target.appendChild(evalBar.el);
    evalBar.layoutSoon();
  });

  // Picture of the visible page for the scanner. The panel hides itself first so it is not in the picture; the
  // background does the capture (Chrome only allows it after the person clicked the toolbar icon on this tab).
  async function captureVisibleTab() {
    const was = host.style.visibility;
    host.style.visibility = 'hidden';
    evalBar.el.style.visibility = 'hidden';
    hideMark();
    try {
      // let the page repaint without the panel before the screenshot is taken
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 80))));
      const res = await new Promise((resolve) => {
        try {
          chrome.runtime.sendMessage({ type: 'capture' }, (r) => {
            const err = chrome.runtime.lastError;
            resolve(r || { ok: false, error: err ? err.message : 'No answer from the extension.' });
          });
        } catch (e) { resolve({ ok: false, error: String((e && e.message) || e) }); }
      });
      return res;
    } finally {
      host.style.visibility = was;
      evalBar.el.style.visibility = '';
    }
  }

  // ---- what the panel should know about this page: a chess site, a live game (locked), a video to read ----
  let lastInfo = '';
  function pageInfo() {
    const fp = fairPlay();
    return { site: fp.site, locked: fp.locked, kind: fp.kind, reason: fp.reason, board: hasBoard(), video: !!findVideo(true) };
  }
  async function reportPage(force) {
    await askFairPlay();
    const info = pageInfo();
    const key = JSON.stringify(info);
    if (!force && key === lastInfo) return;
    lastInfo = key;
    if (info.locked) stopFollow();
    toPanel({ type: 'page', ...info });
  }
  setInterval(() => { if (host.style.display !== 'none' && !document.hidden) reportPage(false); }, 1500);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reportPage(false); });

  window.addEventListener('message', async (e) => {
    if (e.origin !== panelOrigin || e.source !== frame.contentWindow) return;
    const d = e.data || {};
    if (d.type === 'hello') {
      tellView();
      reportPage(true);
      lastShown = null;
      reportShown();
    } else if (d.type === 'snapshot') {
      const fp = d.auto ? fairPlay() : await askFairPlay();
      if (fp.locked) { toPanel({ type: 'snapshot', fen: null, locked: true, reason: fp.reason, auto: !!d.auto, id: d.id }); reportPage(false); return; }
      const s = await snapshot(!!d.auto);
      toPanel({ type: 'snapshot', ...s, auto: !!d.auto, id: d.id });
    } else if (d.type === 'capture') {
      const fp = await askFairPlay();
      if (fp.locked) { toPanel({ type: 'captured', id: d.id, ok: false, locked: true, error: fp.reason }); return; }
      const res = await captureVisibleTab();
      toPanel({ type: 'captured', id: d.id, ...res });
    } else if (d.type === 'videoFrame') {
      const fp = fairPlay();
      const v = !fp.locked && findVideo();
      if (fp.locked) { toPanel({ type: 'videoFrame', id: d.id, ok: false, locked: true, error: fp.reason }); return; }
      if (!v) { toPanel({ type: 'videoFrame', id: d.id, ok: false, error: 'No video on this page.' }); return; }
      // maxEdge: a smaller picture is enough to see whether a board is on screen at all
      const g = await grabVideo(v, null, Math.max(480, Math.min(1920, +d.maxEdge || 1920)));
      toPanel({ type: 'videoFrame', id: d.id, ...g });
    } else if (d.type === 'clockLook') {
      const v = !fairPlay().locked && !document.hidden && findVideo();
      const ok = v && Array.isArray(d.board) && d.board.length === 4 && d.board.every((x) => Number.isFinite(+x)) && d.board[2] > d.board[0] && d.board[3] > d.board[1];
      toPanel({ type: 'clockLook', id: d.id, ...(ok ? aroundBoard(v, d.board.map(Number), !!d.first) : { ok: false }) });
    } else if (d.type === 'followStart') {
      if (!fairPlay().locked && Array.isArray(d.board) && d.board.length === 4 && d.board.every((x) => Number.isFinite(+x))) {
        startFollow(d.board.map(Number), d.watchId);
        if (d.mark) { try { markBoard(follow.board); } catch (err) { /* only a hint */ } }
        evalBar.followBoard();
      }
    } else if (d.type === 'followStop') {
      stopFollow();
      hideMark();
    } else if (d.type === 'followGrab') {
      if (follow.board) { if (!follow.want) follow.wantAt = Date.now(); follow.want = true; if (!follow.timer) schedule(0); }
    } else if (d.type === 'followDone' && d.watchId === follow.watchId) {
      follow.inflight = 0;
      follow.lastFrame = Date.now();
      follow.gap = Math.max(0, Math.min(3000, +d.gap || 0));
    } else if (d.type === 'followBox') {
      // the panel lined its grid up with the board: cut the sharp pictures for the reader the same way
      if (follow.board && Array.isArray(d.box) && d.box.length === 4 && d.box.every((x) => Number.isFinite(+x))) follow.box = d.box.map(Number);
    } else if (d.type === 'eval') {
      evalBar.update(d);
    } else if (d.type === 'close') {
      setHidden(true);
    } else if (d.type === 'glass') {
      glassOn = !!d.on;
      applyShell();
    } else if (d.type === 'layout') {
      const oldWidth = baseWidth;
      compactOn = !!d.compact;
      baseWidth = (Number(d.width) || 372) + BORDER;
      applyShell();
      // Size the iframe once, then animate only the outer shell on a manual toggle.
      if (oldWidth !== baseWidth) {
        resizeMotion?.cancel();
        if (d.animate && !dragging && view === 'panel' && host.style.display !== 'none' &&
            host.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches &&
            !(navigator.deviceMemory <= 2 || navigator.hardwareConcurrency <= 2)) {
          host.style.transformOrigin = host.style.left ? 'top left' : 'top right';
          resizeMotion = host.animate([{ transform: 'scale(' + oldWidth / baseWidth + ')', opacity: 0.96 }, { transform: 'none', opacity: 1 }],
            { duration: 150, easing: 'cubic-bezier(.22,.8,.24,1)' });
        }
      }
    } else if (d.type === 'height') {
      lastPanelHeight = d.height;
      fitIntoView();
    }
  });

  window.__pawnshot = {
    toggle() {
      setHidden(host.style.display !== 'none');
      if (host.style.display !== 'none') reportPage(true);
    },
  };
})();
