// The panel shrunk to nothing but its eval bar: a slim glass capsule that stands beside the board being followed.
// Injected with content.js, which tells it where the board is on screen; the panel (hidden, still running) sends what
// to show. It is drawn on the page itself, never in the video, so it is never in a picture the reader sees.
//
// Place: docked to the left or right edge of the board, as tall as the board, and it goes where the board goes (another
// layout, theatre mode, full screen, scrolling). Dragged away it stays where it was put and can be resized; dragged
// back to an edge of the board it docks again.
globalThis.__pawnshotBar = (() => {
  const GAP = 6, EDGE = 6, MIN_H = 120, SNAP = 34;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const widthFor = (h) => Math.round(clamp(h * 0.065, 24, 32));

  const CSS = `
* { box-sizing: border-box; }
.wrap { position: absolute; inset: 0; font: 12px/1.35 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
.cap { position: absolute; inset: 0; display: flex; flex-direction: column; padding: 3px; border-radius: 999px; cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; outline: none;
  background: linear-gradient(180deg, rgba(255,255,255,.20), rgba(255,255,255,.07) 30%, rgba(255,255,255,.12)), rgba(24,26,36,.42);
  -webkit-backdrop-filter: blur(12px) saturate(180%); backdrop-filter: blur(12px) saturate(180%);
  box-shadow: inset 0 0 0 .5px rgba(255,255,255,.38), inset 0 1px 1px rgba(255,255,255,.35), 0 0 0 .5px rgba(0,0,0,.35), 0 8px 24px rgba(0,0,0,.34); }
.basic .cap { background: #262936; -webkit-backdrop-filter: none; backdrop-filter: none; }
.moving .cap { cursor: grabbing; -webkit-backdrop-filter: none; backdrop-filter: none; background: rgba(38,41,54,.9); }
.snap .cap { box-shadow: 0 0 0 2px #0a84ff, 0 8px 24px rgba(0,0,0,.34); }
.cap:focus-visible { box-shadow: 0 0 0 2.5px #0a84ff, 0 8px 24px rgba(0,0,0,.34); }
.head { flex: none; height: 13px; display: flex; align-items: center; justify-content: center; }
.dot { width: 6px; height: 6px; border-radius: 50%; background: rgba(255,255,255,.45); box-shadow: 0 0 0 .5px rgba(0,0,0,.35); transition: background .25s; }
.live .dot { background: #30d158; }
.wait .dot, .busy .dot { background: #ff9f0a; animation: breathe 1.6s ease-in-out infinite; }
.err .dot { background: #ff453a; }
@keyframes breathe { 50% { opacity: .3; } }
.track { position: relative; flex: 1; min-height: 0; border-radius: 999px; overflow: hidden; background: linear-gradient(90deg, #3a3c46, #202229 45%, #17181e); box-shadow: inset 0 0 0 .5px rgba(0,0,0,.5); transition: opacity .3s; }
.fill { position: absolute; inset: 0; background: linear-gradient(90deg, #fff, #f4f5f8 55%, #dfe2ea); transform-origin: 50% 100%; transform: scaleY(.5); transition: transform .5s cubic-bezier(.22,.8,.24,1); will-change: transform; }
.black .fill { transform-origin: 50% 0; }
.mid { position: absolute; left: 0; right: 0; top: 50%; height: 1px; background: rgba(120,124,140,.55); }
.num { position: absolute; left: 0; right: 0; text-align: center; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -.03em; line-height: 1; white-space: nowrap; }
.num.w { color: #17181e; } .num.b { color: #f4f5f8; }
.num.low { bottom: 9px; } .num.high { top: 9px; }
.wait .track, .busy .track, .off .track, .locked .track { opacity: .5; }
.grip { position: absolute; left: 0; right: 0; bottom: -7px; height: 15px; cursor: ns-resize; touch-action: none; }
.grip::after { content: ''; position: absolute; left: 50%; bottom: 2px; width: 14px; height: 3px; margin-left: -7px; border-radius: 2px; background: rgba(255,255,255,.85); box-shadow: 0 0 2px rgba(0,0,0,.6); opacity: 0; transition: opacity .18s; }
.wrap:hover .grip::after { opacity: 1; }
.pod { position: absolute; width: 196px; padding: 12px; border-radius: 22px; color: rgba(255,255,255,.95); opacity: 0; visibility: hidden; transform: scale(.94); transition: opacity .16s, transform .22s cubic-bezier(.2,.9,.3,1.2), visibility .16s;
  background: linear-gradient(180deg, rgba(255,255,255,.13), rgba(255,255,255,.04)), rgba(26,28,40,.66);
  -webkit-backdrop-filter: blur(22px) saturate(180%); backdrop-filter: blur(22px) saturate(180%);
  box-shadow: inset 0 0 0 .5px rgba(255,255,255,.3), inset 0 1px 1px rgba(255,255,255,.28), 0 0 0 .5px rgba(0,0,0,.35), 0 16px 44px rgba(0,0,0,.42); }
.basic .pod { background: #1e212d; -webkit-backdrop-filter: none; backdrop-filter: none; }
.right .pod { left: calc(100% + 8px); transform-origin: 0 50%; } .left .pod { right: calc(100% + 8px); transform-origin: 100% 50%; }
.open .pod { opacity: 1; visibility: visible; transform: none; }
.best { display: flex; align-items: baseline; gap: 8px; min-height: 28px; }
.best b { font-size: 22px; font-weight: 700; letter-spacing: -.02em; line-height: 1.2; }
.best span { font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums; }
.best i { margin-left: auto; font-style: normal; font-size: 11px; font-weight: 500; color: rgba(235,238,255,.6); }
.txt { margin-top: 2px; font-size: 11.5px; color: rgba(235,238,255,.74); overflow-wrap: anywhere; }
.btns { display: flex; gap: 6px; margin-top: 10px; }
button { all: unset; box-sizing: border-box; cursor: pointer; height: 32px; min-width: 32px; display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; font: 600 12px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif; color: rgba(255,255,255,.95); background: rgba(255,255,255,.13); transition: background .16s; }
button:hover { background: rgba(255,255,255,.24); }
button:focus-visible { box-shadow: 0 0 0 2px #0a84ff; }
button[hidden] { display: none; }
button svg { width: 15px; height: 15px; display: block; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.main { flex: 1; padding: 0 10px; }
.turn { height: 24px; margin-top: 8px; padding: 0 10px 0 8px; gap: 6px; font-size: 11px; background: rgba(255,255,255,.09); }
.turn::before { content: ''; width: 9px; height: 9px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 1px rgba(255,255,255,.5); }
.turn.b::before { background: #17181e; }
.turn.guess { color: #ffd08a; background: rgba(255,159,10,.18); }
@media (prefers-reduced-motion: reduce) { .fill, .pod { transition: none; } .dot { animation: none !important; } }
`;
  const svg = (d) => `<svg viewBox="0 0 16 16" aria-hidden="true">${d}</svg>`;
  const ICON = {
    open: svg('<path d="M9.5 2.5h4v4M13.2 2.8 9 7M6.5 13.5h-4v-4M2.8 13.2 7 9"/>'),
    next: svg('<path d="M6 3.5 10.5 8 6 12.5"/>'),
    close: svg('<path d="m4 4 8 8M12 4l-8 8"/>'),
  };
  const STATES = ['live', 'wait', 'busy', 'off', 'locked', 'err'];

  // deps: boardRect() -> { x, y, w, h } of the board on screen or null; send(command) to the panel;
  //       onOpen() back to the panel; onClose(); save(place)
  return function createBar({ boardRect, send, onOpen, onClose, save = () => {} }) {
    const el = document.createElement('div');
    el.setAttribute('data-pawnshot-host', 'bar');
    el.setAttribute('data-pawnshot-bar', '');
    // `all: initial` on the element itself, so the page's own CSS cannot reach it
    el.style.cssText = 'all:initial;display:none;position:fixed;z-index:2147483647;';
    const root = el.attachShadow({ mode: 'open' });
    try {
      const sheet = new CSSStyleSheet(); // not subject to the page's own rules about inline styles
      sheet.replaceSync(CSS);
      root.adoptedStyleSheets = [sheet];
    } catch (e) {
      const st = document.createElement('style');
      st.textContent = CSS;
      root.appendChild(st);
    }
    const wrap = document.createElement('div');
    wrap.className = 'wrap right off';
    wrap.innerHTML = `
      <div class="cap" role="button" tabindex="0" aria-expanded="false">
        <div class="head"><span class="dot"></span></div>
        <div class="track"><div class="fill"></div><div class="mid"></div><div class="num w low"></div></div>
      </div>
      <div class="grip" title="Drag to resize"></div>
      <div class="pod" role="group" aria-label="Pawnshot">
        <div class="best"><b></b><span></span><i></i></div>
        <div class="txt" role="status"></div>
        <button class="turn" type="button" title="Wrong side to move? Click to change it"></button>
        <div class="btns">
          <button class="main" type="button"></button>
          <button class="next" type="button" title="Follow the next board in this video" aria-label="Next board" hidden>${ICON.next}</button>
          <button class="open" type="button" title="Open the panel" aria-label="Open the panel">${ICON.open}</button>
          <button class="close" type="button" title="Hide (click the extension icon to show again)" aria-label="Hide">${ICON.close}</button>
        </div>
      </div>`;
    root.appendChild(wrap);
    const q = (s) => wrap.querySelector(s);
    const cap = q('.cap'), fill = q('.fill'), num = q('.num'), pod = q('.pod'), grip = q('.grip');

    let place = { dock: true, side: 'left', x: 1, y: 0.5, h: 320 }; // x, y: free place, as shares of the room there is
    let at = null;      // where it is now: { x, y, w, h }
    let grab = null;    // while dragging or resizing
    const visible = () => el.style.display !== 'none';
    let shown = null;   // what it shows

    const setAt = (x, y, h) => {
      const w = widthFor(h);
      at = { x: Math.round(x), y: Math.round(y), w, h: Math.round(h) };
      el.style.left = at.x + 'px';
      el.style.top = at.y + 'px';
      el.style.width = w + 'px';
      el.style.height = at.h + 'px';
      num.style.fontSize = (w >= 30 ? 11 : w >= 27 ? 10 : 9.5) + 'px';
      // the details open on the side with room, away from the board if possible
      const podW = 196 + 8 + EDGE;
      const right = at.x + w + podW <= innerWidth, left = at.x - podW >= 0;
      const away = place.dock && dockedSide === 'left' ? 'left' : 'right';
      const side = away === 'left' ? (left ? 'left' : 'right') : (right ? 'right' : 'left');
      overBoard = place.dock && side !== dockedSide;
      wrap.classList.toggle('left', side === 'left');
      wrap.classList.toggle('right', side === 'right');
      const podH = pod.offsetHeight || 140;
      pod.style.top = Math.round(clamp(at.h / 2 - podH / 2, EDGE - at.y, innerHeight - EDGE - podH - at.y)) + 'px';
    };
    let dockedSide = 'left', overBoard = false; // overBoard: the details can only open across the board
    const roomH = (h) => clamp(h, MIN_H, Math.max(MIN_H, innerHeight - 2 * EDGE));
    // Where it stands at an edge of the board.
    const beside = (r, side) => {
      const h = roomH(r.h), w = widthFor(h);
      return { x: side === 'left' ? r.x - GAP - w : r.x + r.w + GAP, y: clamp(r.y, EDGE, Math.max(EDGE, innerHeight - EDGE - h)), w, h };
    };
    const fits = (p) => p.x >= EDGE - 2 && p.x + p.w <= innerWidth - EDGE + 2;

    function layout() {
      if (!visible() || grab) return;
      const r = place.dock ? boardRect() : null;
      if (r) {
        const other = place.side === 'left' ? 'right' : 'left';
        dockedSide = fits(beside(r, place.side)) || !fits(beside(r, other)) ? place.side : other;
        const p = beside(r, dockedSide);
        setAt(clamp(p.x, EDGE, Math.max(EDGE, innerWidth - EDGE - p.w)), p.y, p.h);
        return;
      }
      if (place.dock && at) { // no board on screen at the moment: stay put, only never outside the window
        const h = roomH(at.h);
        setAt(clamp(at.x, EDGE, Math.max(EDGE, innerWidth - EDGE - at.w)), clamp(at.y, EDGE, Math.max(EDGE, innerHeight - EDGE - h)), h);
        return;
      }
      const h = roomH(place.h), w = widthFor(h);
      setAt(EDGE + place.x * Math.max(0, innerWidth - w - 2 * EDGE), EDGE + place.y * Math.max(0, innerHeight - h - 2 * EDGE), h);
    }
    let frame = 0;
    const layoutSoon = () => { if (!frame && visible()) frame = requestAnimationFrame(() => { frame = 0; layout(); }); };

    // ---- dragging, resizing ----
    const free = () => {
      const w = Math.max(1, innerWidth - at.w - 2 * EDGE), h = Math.max(1, innerHeight - at.h - 2 * EDGE);
      place = { ...place, dock: false, x: clamp((at.x - EDGE) / w, 0, 1), y: clamp((at.y - EDGE) / h, 0, 1), h: at.h };
    };
    const snapSide = () => { // the edge of the board it is held close to, if any
      const r = boardRect();
      if (!r || at.y > r.y + r.h || at.y + at.h < r.y) return null;
      let best = null, dist = SNAP;
      for (const side of ['left', 'right']) {
        const p = beside(r, side), d = Math.abs(clamp(p.x, EDGE, innerWidth - EDGE - p.w) - at.x);
        if (d < dist) { best = side; dist = d; }
      }
      return best;
    };
    const capture = (node, id) => { try { node.setPointerCapture(id); } catch (e) { /* synthetic event */ } };
    cap.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      grab = { how: 'move', dx: e.clientX - at.x, dy: e.clientY - at.y, x: e.clientX, y: e.clientY, moved: false };
      capture(cap, e.pointerId);
    });
    cap.addEventListener('pointermove', (e) => {
      if (!grab || grab.how !== 'move') return;
      if (!grab.moved && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) < 5) return; // still a click
      if (!grab.moved) { grab.moved = true; wrap.classList.add('moving'); openPod(false); }
      setAt(clamp(e.clientX - grab.dx, EDGE, innerWidth - EDGE - at.w), clamp(e.clientY - grab.dy, EDGE, Math.max(EDGE, innerHeight - EDGE - at.h)), at.h);
      wrap.classList.toggle('snap', !!snapSide());
    });
    grip.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      grab = { how: 'size', y: e.clientY, h: at.h, moved: true };
      wrap.classList.add('moving');
      capture(grip, e.pointerId);
    });
    grip.addEventListener('pointermove', (e) => {
      if (!grab || grab.how !== 'size') return;
      setAt(at.x, at.y, clamp(grab.h + e.clientY - grab.y, MIN_H, innerHeight - EDGE - at.y));
    });
    const drop = (e) => {
      if (!grab) return;
      const g = grab;
      grab = null;
      wrap.classList.remove('moving', 'snap');
      if (!g.moved) { if (e.type === 'pointerup') openPod(!pinned, true); return; }
      const side = g.how === 'move' ? snapSide() : null;
      if (side) place = { ...place, dock: true, side }; else free();
      save(place);
      layout();
    };
    for (const node of [cap, grip]) { node.addEventListener('pointerup', drop); node.addEventListener('pointercancel', drop); }

    // ---- the details ----
    let pinned = false, hover = null;
    function openPod(on, pin = false) {
      clearTimeout(hover);
      pinned = on && (pin || pinned);
      wrap.classList.toggle('open', on);
      cap.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (on && at) setAt(at.x, at.y, at.h);
    }
    wrap.addEventListener('pointerenter', () => { clearTimeout(hover); if (!grab && !overBoard) hover = setTimeout(() => openPod(true), 220); }); // then only a click opens them
    wrap.addEventListener('pointerleave', () => { clearTimeout(hover); if (!pinned) hover = setTimeout(() => openPod(false), 320); });
    document.addEventListener('pointerdown', (e) => { if (pinned && !e.composedPath().includes(el)) openPod(false); }, true);
    cap.addEventListener('dblclick', () => { openPod(false); onOpen(); });
    wrap.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
      if (e.key === 'Escape' && wrap.classList.contains('open')) { openPod(false); cap.focus(); }
      else if (e.target === cap && (e.key === 'Enter' || e.key === ' ')) openPod(!pinned, true);
      else if (e.target === cap && step) {
        setAt(clamp(at.x + step[0], EDGE, innerWidth - EDGE - at.w), clamp(at.y + step[1], EDGE, Math.max(EDGE, innerHeight - EDGE - at.h)), at.h);
        free();
        save(place);
      } else if (e.key !== 'Enter' && e.key !== ' ') return; // on a button these two press it
      e.stopPropagation(); // Space and the arrows are also the video player's keys
      if (e.target === cap) e.preventDefault();
    });
    // In full screen the bar stands inside the player: a click on it must not also pause the video.
    for (const t of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'contextmenu']) {
      el.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
    }
    q('.main').addEventListener('click', () => send('follow'));
    q('.next').addEventListener('click', () => send('next'));
    q('.turn').addEventListener('click', () => send('turn'));
    q('.open').addEventListener('click', () => { openPod(false); onOpen(); });
    q('.close').addEventListener('click', () => { openPod(false); onClose(); });

    // ---- what it shows ----
    // d: { state, text, pct (White's share, 0-100, or null), score, full, best, depth, black, turn, following, boards }
    function update(d) {
      const pct = Number.isFinite(d.pct) ? clamp(d.pct, 0, 100) : null;
      shown = d;
      for (const s of STATES) wrap.classList.toggle(s, d.state === s);
      wrap.classList.toggle('black', !!d.black);
      // a sliver of the losing side always stays, so the bar is never mistaken for an empty one
      const share = pct == null ? 0.5 : d.over ? pct / 100 : clamp(pct / 100, 0.02, 0.98);
      fill.style.transform = `scaleY(${share.toFixed(4)})`;
      const white = pct == null || pct >= 50;
      num.textContent = pct == null ? '' : d.score || '';
      num.className = `num ${white ? 'w' : 'b'} ${white !== !!d.black ? 'low' : 'high'}`; // at the end of the side that is ahead
      q('.best b').textContent = d.best || '—';
      q('.best span').textContent = d.full || '';
      q('.best i').textContent = d.depth ? `depth ${d.depth}` : '';
      q('.txt').textContent = d.text || '';
      const turn = q('.turn');
      turn.hidden = !d.turn;
      turn.className = `turn ${d.turn || ''}${d.guess ? ' guess' : ''}`;
      turn.textContent = `${d.turn === 'b' ? 'Black' : 'White'} to move${d.guess ? '?' : ''}`;
      const main = q('.main');
      main.textContent = d.following ? 'Pause' : 'Follow';
      main.hidden = d.state === 'locked';
      q('.next').hidden = !(d.boards > 1);
      cap.setAttribute('aria-label', `Pawnshot eval bar. ${d.full ? `${d.full}${d.best ? `, best move ${d.best}` : ''}. ` : ''}${d.text || ''}`);
    }
    update({ state: 'busy', text: '', pct: null });

    return {
      el,
      get visible() { return visible(); },
      get place() { return place; },
      get shown() { return shown; },
      update,
      layout,
      layoutSoon,
      setPlace(p) {
        if (!p || typeof p !== 'object') return;
        const n = (v, lo, hi, or) => (Number.isFinite(v) ? clamp(v, lo, hi) : or);
        place = { dock: p.dock !== false, side: p.side === 'right' ? 'right' : 'left', x: n(p.x, 0, 1, 1), y: n(p.y, 0, 1, 0.5), h: n(p.h, MIN_H, 2000, 320) };
      },
      setGlass(on) { wrap.classList.toggle('basic', !on); },
      show(on) {
        el.style.display = on ? 'block' : 'none';
        if (!on) { openPod(false); grab = null; wrap.classList.remove('moving', 'snap'); } else layout();
      },
    };
  };
})();
