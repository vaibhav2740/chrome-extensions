#!/usr/bin/env python3
"""A chess video of our own for the store screenshots and the demo (macOS: qlmanage; Pillow, python-chess, ffmpeg).

    python3 scripts/store-demo.py OUT_FOLDER      # -> OUT_FOLDER/demo.mp4 and demo.html

Morphy's Opera game (1858), drawn from scratch with the pieces in pieces/, so no channel, face or stream of anybody
else is in the advert. Players' clocks stand beside the board, one run of moves is quick. Open demo.html through a
local web server (python3 -m http.server): Pawnshot can only be opened on http pages.
"""
import importlib.util
import os
import subprocess
import sys

import chess
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('art', os.path.join(HERE, 'store-art.py'))
art = importlib.util.module_from_spec(spec)
spec.loader.exec_module(art)

MOVES = ('e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 '
         'Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#').split()
QUICK = range(9, 15)  # these arrive one right after the other
# the page's buttons play up to these half-moves and stop there: 8... c6 (White is a little better), 15... Nxd7 (Qb8+ is coming)
STOPS = {'STOP_A': 16, 'STOP_B': 30}
W, H, FPS = 1080, 720, 30
SQ = 74
X, Y = 40, 64
LIGHT, DARK, BACK = (235, 236, 208), (115, 149, 82), (32, 34, 42)
HI_LIGHT, HI_DARK = (245, 246, 130), (185, 202, 67)


def at(sq):
    return X + chess.square_file(sq) * SQ, Y + (7 - chess.square_rank(sq)) * SQ


def main(out):
    os.makedirs(out, exist_ok=True)
    pieces = art.render_pieces(SQ)
    name = lambda p: ('w' if p.color else 'b') + p.symbol().upper()
    big, mid, small = art.font(30), art.font(23, 'Bold'), art.font(20, 'SemiBold')

    def base(board, last, left, done):
        img = Image.new('RGB', (W, H), BACK)
        d = ImageDraw.Draw(img)
        for sq in chess.SQUARES:
            x, y = at(sq)
            dark = (chess.square_file(sq) + chess.square_rank(sq)) % 2 == 0
            on = last and sq in (last.from_square, last.to_square)
            d.rectangle([x, y, x + SQ - 1, y + SQ - 1], fill=(HI_DARK if dark else HI_LIGHT) if on else (DARK if dark else LIGHT))
        for white, who, y in ((False, 'Duke Karl / Count Isouard', 14), (True, 'Paul Morphy', Y + 8 * SQ + 12)):
            d.text((X, y + 4), who, font=mid, fill=(236, 238, 246))
            runs = board.turn == white and not board.is_game_over()
            t = f'{int(left[white]) // 60}:{int(left[white]) % 60:02d}'
            bw = 96
            x = X + 8 * SQ - bw
            d.rounded_rectangle([x, y, x + bw, y + 38], 8, fill=(245, 246, 250) if runs else (58, 61, 72))
            tw = d.textlength(t, font=big)
            d.text((x + bw - 12 - tw, y - 1), t, font=big, fill=(24, 25, 30) if runs else (128, 132, 146))
        lx = X + 8 * SQ + 44
        d.text((lx, Y), 'The Opera Game', font=art.font(38), fill=(255, 255, 255))
        d.text((lx, Y + 50), 'Paris, 1858', font=mid, fill=(150, 226, 210))
        for i, san in enumerate(done):
            y = Y + 108 + (i // 2) * 27
            if i % 2 == 0:
                d.text((lx, y), f'{i // 2 + 1}.', font=small, fill=(130, 134, 150))
            d.text((lx + 44 + (i % 2) * 110, y), san, font=small, fill=(255, 255, 255) if i == len(done) - 1 else (188, 192, 206))
        return img

    def put(img, board, skip=()):
        for sq, p in board.piece_map().items():
            if sq not in skip:
                img.paste(pieces[name(p)], at(sq), pieces[name(p)])
        return img

    ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                           '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', os.path.join(out, 'demo.mp4')], stdin=subprocess.PIPE)
    board, left, done, last, clock = chess.Board(), {True: 300.0, False: 300.0}, [], None, 0

    def hold(seconds):
        nonlocal clock
        shown, raw = None, None
        for _ in range(round(seconds * FPS)):
            if done and not board.is_game_over():
                left[board.turn] -= 1 / FPS
            key = (int(left[True]), int(left[False]))
            if key != shown:
                shown, raw = key, put(base(board, last, left, done), board).tobytes()
            ff.stdin.write(raw)
            clock += 1

    hold(3)
    times = []
    for i, san in enumerate(MOVES):
        m = board.parse_san(san)
        moving = [(m.from_square, m.to_square, board.piece_at(m.from_square))]
        if board.is_castling(m):
            r = chess.square_rank(m.from_square)
            a, b = ((7, 5) if board.is_kingside_castling(m) else (0, 3))
            moving.append((chess.square(a, r), chess.square(b, r), board.piece_at(chess.square(a, r))))
        still = put(base(board, last, left, done), board, [q[0] for q in moving])
        for k in range(1, 6):  # the piece slides for a sixth of a second
            f = still.copy()
            for a, b, p in moving:
                (x0, y0), (x1, y1) = at(a), at(b)
                f.paste(pieces[name(p)], (round(x0 + (x1 - x0) * k / 6), round(y0 + (y1 - y0) * k / 6)), pieces[name(p)])
            ff.stdin.write(f.tobytes())
            clock += 1
        board.push(m)
        last = m
        done.append(san)
        times.append(clock / FPS)
        hold(0.35 if i in QUICK else 1.65)
    hold(5)
    ff.stdin.close()
    if ff.wait():
        raise SystemExit('ffmpeg failed')
    page = PAGE
    for key, ply in STOPS.items():
        page = page.replace(key, f'{times[ply - 1] + 1.1:.1f}')
    open(os.path.join(out, 'demo.html'), 'w').write(page)
    print(f'demo.mp4: {clock / FPS:.0f} s, {len(MOVES)} moves, the quick ones from {times[QUICK[0]]:.0f} s to {times[QUICK[-1]]:.0f} s')


PAGE = '''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>The Opera Game, move by move</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; background: #14151b; color: #eceef6; font: 15px/1.5 -apple-system, system-ui, sans-serif; }
  main { width: 836px; margin: 16px 0 0 40px; } /* room for the eval bar on the left and the panel on the right */
  video { display: block; width: 836px; aspect-ratio: 1080 / 720; border-radius: 12px; background: #20222a; }
  .row { display: flex; align-items: center; gap: 8px; margin-top: 12px; }
  h1 { font-size: 20px; margin: 0 auto 0 0; }
  p { margin: 2px 0 0; color: #a9adbe; }
  button { font: inherit; font-size: 13px; color: #c9cddc; background: #262934; border: 0; border-radius: 8px; padding: 6px 12px; cursor: pointer; }
  button:hover { background: #343846; }
</style>
</head>
<body>
<main>
  <video id="v" muted playsinline></video>
  <div class="row">
    <h1>The Opera Game, move by move</h1>
    <button data-from="0">Play all</button>
    <button data-from="0" data-to="STOP_A">Play to move 8</button>
    <button data-from="0" data-to="STOP_B">Play to move 15</button>
    <button id="pp">Pause</button>
  </div>
  <p>Paul Morphy against Duke Karl and Count Isouard, Paris 1858.</p>
</main>
<script>
  // the whole file first: a plain local server cannot send parts of it, which jumping in a video needs
  const v = document.getElementById('v'), pp = document.getElementById('pp');
  let stop = Infinity;
  fetch('demo.mp4').then((r) => r.blob()).then((b) => { v.src = URL.createObjectURL(b); });
  const check = () => { if (v.currentTime >= stop) { stop = Infinity; v.pause(); } };
  v.ontimeupdate = check; // four times a second, also behind another window
  document.querySelectorAll('[data-from]').forEach((b) => { b.onclick = () => { stop = +b.dataset.to || Infinity; v.currentTime = +b.dataset.from; v.play(); }; });
  pp.onclick = () => { if (v.paused) v.play(); else v.pause(); };
  v.onplay = v.onpause = () => { pp.textContent = v.paused ? 'Resume' : 'Pause'; };
</script>
</body>
</html>
'''

if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(sys.argv[1])
