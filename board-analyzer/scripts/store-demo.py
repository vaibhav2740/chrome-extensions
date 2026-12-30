#!/usr/bin/env python3
"""Our own chess lesson, video and pages, for the store screenshots and the demo (macOS: qlmanage; Pillow,
python-chess, ffmpeg).

    python3 scripts/store-demo.py OUT_FOLDER [--frame SECONDS out.png]

Writes demo.mp4 (Morphy's Opera game, 1080p60, drawn from scratch with the pieces in pieces/), demo.html (a video lesson
page), article.html (a page with a chess diagram to scan) and their pictures. The pages come from scripts/demo/. No
channel, face or stream of anybody else is in the advert. Players' clocks stand beside the board and one run of moves is
quick, as in a real stream. Open the pages through a local web server (python3 -m http.server): Pawnshot can only be
opened on http pages. --frame draws one moment of the video and stops, to look at the design.
"""
import functools
import importlib.util
import os
import random
import shutil
import subprocess
import sys

import chess
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('art', os.path.join(HERE, 'store-art.py'))
art = importlib.util.module_from_spec(spec)
spec.loader.exec_module(art)

MOVES = ('e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 '
         'Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#').split()
QUICK = range(9, 15)  # these arrive one right after the other
# what the lesson says, from this half-move on
WORDS = {
    0: ('An evening at the opera', 'Paul Morphy plays White against two noblemen.'),
    1: ("King's pawn", 'White takes the centre with the first move.'),
    4: ("Philidor's Defence", 'Solid, but a little passive.'),
    6: ('An early pin', 'It will cost Black the pair of bishops.'),
    9: ('Speed matters', 'White develops a new piece with almost every move.'),
    16: ('Count the pieces', 'White is well ahead in development.'),
    19: ('The knight goes in', 'A piece for two pawns and open lines.'),
    22: ('Tied up', "Black's pieces can hardly move."),
    23: ('Castle and attack', 'The rook joins the game with tempo.'),
    25: ('Another sacrifice', 'Every defender is removed or pinned.'),
    30: ('White to move', 'Can you see the finish?'),
    31: ('The queen!', 'It has to be taken.'),
    33: ('Checkmate', 'A rook and a bishop are all it takes.'),
}
# the page's buttons play up to these half-moves and stop there: 8... c6 (White is better), 15... Nxd7 (Qb8+ is coming)
STOPS = {'STOP_A': 16, 'STOP_B': 30}
W, H, FPS = 1920, 1080, 60
SQ = 112
X, Y = 96, 92
B = 8 * SQ
RX, RW = X + B + 76, W - (X + B + 76) - 76  # the column to the right of the board
LIGHT, DARK = (236, 238, 226), (92, 137, 124)
HI_LIGHT, HI_DARK = (214, 232, 142), (150, 188, 92)
INK, SOFT, FAINT, MINT = (244, 247, 250), (170, 184, 196), (110, 126, 140), (112, 232, 200)
SLIDE = 14  # frames a piece needs for its way


def at(sq):
    return X + chess.square_file(sq) * SQ, Y + (7 - chess.square_rank(sq)) * SQ


@functools.lru_cache(maxsize=None)
def font(size, weight):
    return art.font(size, weight)


@functools.lru_cache(maxsize=None)
def pill(w, h, r):
    """A rounded rectangle with smooth edges, as a mask."""
    m = Image.new('L', (w * 4, h * 4))
    ImageDraw.Draw(m).rounded_rectangle([0, 0, w * 4 - 1, h * 4 - 1], r * 4, fill=255)
    return m.resize((w, h), Image.LANCZOS)


def put_pill(img, x, y, w, h, r, color, alpha=1.0):
    m = pill(w, h, r)
    img.paste(color, (x, y, x + w, y + h), m if alpha >= 1 else m.point(lambda v: round(v * alpha)))


def glow(size, spots, base):
    """A dark ground with soft coloured lights; a little noise keeps the gradients from showing steps."""
    w, h = size
    small = Image.new('RGB', (w // 8, h // 8), base)
    for (cx, cy, r, color) in spots:
        m = Image.new('L', small.size)
        ImageDraw.Draw(m).ellipse([(cx - r) / 8, (cy - r) / 8, (cx + r) / 8, (cy + r) / 8], fill=255)
        small = Image.composite(Image.blend(small, Image.new('RGB', small.size, color), 0.75), small, m.filter(ImageFilter.GaussianBlur(r / 16)))
    img = small.filter(ImageFilter.GaussianBlur(6)).resize(size, Image.BICUBIC)
    rnd = random.Random(7)
    noise = Image.frombytes('L', (w // 2, h // 2), bytes(rnd.choices(range(0, 5), k=(w // 2) * (h // 2)))).resize(size)
    return ImageChops.add(img, Image.merge('RGB', (noise,) * 3))


class Film:
    def __init__(self):
        self.pieces = art.render_pieces(SQ)
        self.mini = {k: self.pieces[k].resize((44, 44), Image.LANCZOS) for k in ('wK', 'bK')}
        g = glow((W, H), [(300, 120, 900, (24, 74, 78)), (1700, 1000, 800, (28, 48, 92)), (1500, 80, 500, (20, 60, 66))], (13, 18, 26))
        # the board lies on the ground: a deep, soft shadow
        shadow = Image.new('L', (W, H))
        ImageDraw.Draw(shadow).rounded_rectangle([X - 6, Y + 10, X + B + 6, Y + B + 26], 14, fill=150)
        g = Image.composite(Image.new('RGB', (W, H), (4, 7, 11)), g, shadow.filter(ImageFilter.GaussianBlur(26)))
        d = ImageDraw.Draw(g)
        d.text((RX, 84), 'GREAT GAMES  ·  LESSON 1', font=font(26, 'Bold'), fill=MINT)
        d.text((RX - 3, 116), 'The Opera Game', font=font(82, 'ExtraBold'), fill=INK)
        d.text((RX, 224), 'Morphy – Duke Karl and Count Isouard, Paris 1858', font=font(29, 'SemiBold'), fill=SOFT)
        self.ground = g
        self.glass(296, 552)
        self.glass(872, 124)

    def glass(self, y, h):
        g = self.ground
        put_pill(g, RX, y, RW, h, 24, (255, 255, 255), 0.13)
        inner = g.crop((RX + 2, y + 2, RX + RW - 2, y + h - 2))
        put_pill(g, RX + 2, y + 2, RW - 4, h - 4, 22, (18, 27, 37), 0.80)
        del inner

    def scene(self, board, last, left, done, words, alpha=1.0, before=None, moving=()):
        """One picture. moving: [(piece, x, y)] on their way; before: the words that fade out while alpha < 1."""
        img = self.ground.copy()
        d = ImageDraw.Draw(img)
        for sq in chess.SQUARES:
            x, y = at(sq)
            dark = (chess.square_file(sq) + chess.square_rank(sq)) % 2 == 0
            on = last and sq in (last.from_square, last.to_square)
            d.rectangle([x, y, x + SQ - 1, y + SQ - 1], fill=(HI_DARK if dark else HI_LIGHT) if on else (DARK if dark else LIGHT))
        small = font(19, 'Bold')
        for i in range(8):
            d.text((X + i * SQ + SQ - 16, Y + B - 26), 'abcdefgh'[i], font=small, fill=LIGHT if i % 2 == 0 else DARK)
            d.text((X + 6, Y + i * SQ + 3), str(8 - i), font=small, fill=DARK if i % 2 == 0 else LIGHT)
        over = board.is_game_over()
        for white, who, y in ((False, 'Duke Karl & Count Isouard', 20), (True, 'Paul Morphy', Y + B + 20)):
            put_pill(img, X, y, 52, 52, 14, (226, 232, 236) if not white else (62, 78, 92))
            k = self.mini['wK' if white else 'bK']
            img.paste(k, (X + 4, y + 4), k)
            d.text((X + 68, y + 6), who, font=font(30, 'Bold'), fill=INK)
            runs = board.turn == white and not over
            t = f'{int(left[white]) // 60}:{int(left[white]) % 60:02d}'
            f, bw = font(38, 'ExtraBold'), 132
            x = X + B - bw
            put_pill(img, x, y, bw, 52, 12, (246, 248, 250) if runs else (40, 51, 62))
            d.text((x + bw - 16 - d.textlength(t, font=f), y - 1), t, font=f, fill=(18, 24, 30) if runs else (122, 136, 148))
        for i, san in enumerate(done):  # two columns of moves: 1-9 and 10-17
            n = i // 2
            x, y = RX + 28 + (n // 9) * (RW // 2 - 6), 296 + 21 + (n % 9) * 57
            now = i == len(done) - 1
            f = font(31, 'Bold')
            if i % 2 == 0:
                d.text((x, y + 5), f'{n + 1}', font=font(26, 'SemiBold'), fill=FAINT)
            mx = x + 48 + (i % 2) * 142
            if now:
                put_pill(img, mx - 12, y - 3, round(d.textlength(san, font=f)) + 24, 47, 12, (38, 128, 112))
            d.text((mx, y), san, font=f, fill=INK if now else SOFT)
        for text, a in ((before, 1 - alpha), (words, alpha)):
            if not text or a <= 0:
                continue
            m = Image.new('L', (RW, 124))
            t = ImageDraw.Draw(m)
            t.text((28, 17), text[0], font=font(34, 'ExtraBold'), fill=round(255 * a))
            t.text((28, 66), text[1], font=font(27, 'SemiBold'), fill=round(190 * a))
            img.paste(INK, (RX, 872, RX + RW, 996), m)
        for sq, p in board.piece_map().items():
            self.piece(img, p, *at(sq))
        for p, x, y in moving:
            self.piece(img, p, round(x), round(y))
        return img

    def piece(self, img, p, x, y):
        im = self.pieces[('w' if p.color else 'b') + p.symbol().upper()]
        img.paste(im, (x, y), im)


def words_at(ply):
    return WORDS[max(k for k in WORDS if k <= ply)]


def main(out, frame=None):
    film = Film()
    left, last, done, clock, times = {True: 300.0, False: 300.0}, None, [], 0, []
    board = chess.Board()
    ff = None
    if not frame:
        os.makedirs(out, exist_ok=True)
        ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                               '-c:v', 'libx264', '-preset', 'fast', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
                               os.path.join(out, 'demo.mp4')], stdin=subprocess.PIPE)

    cache = (None, None)

    def show(key, draw):
        nonlocal clock, cache
        if ff:
            if key is None or key != cache[0]:
                cache = (key, draw().tobytes())
            ff.stdin.write(cache[1])
        elif clock == round(frame[0] * FPS):
            draw().save(frame[1])
            raise SystemExit(f'saved {frame[1]}')
        clock += 1

    def hold(seconds, before=None):
        for k in range(round(seconds * FPS)):
            if done and not board.is_game_over():
                left[board.turn] -= 1 / FPS
            a = min(1, (k + 1) / 18) if before and before != words_at(len(done)) else 1.0
            show((int(left[True]), int(left[False]), a), lambda: film.scene(board, last, left, done, words_at(len(done)), a, before))
        cache_reset()

    def cache_reset():
        nonlocal cache
        cache = (None, None)

    hold(3)
    for i, san in enumerate(MOVES):
        m = board.parse_san(san)
        way = [(board.piece_at(m.from_square), at(m.from_square), at(m.to_square))]
        if board.is_castling(m):
            r = chess.square_rank(m.from_square)
            a, b = (7, 5) if board.is_kingside_castling(m) else (0, 3)
            way.append((board.piece_at(chess.square(a, r)), at(chess.square(a, r)), at(chess.square(b, r))))
        rest = board.copy()
        for p, a, b in way:
            for sq in chess.SQUARES:
                if at(sq) == a:
                    rest.remove_piece_at(sq)
        for k in range(1, SLIDE):  # starts and ends gently
            e = k / SLIDE
            e = e * e * (3 - 2 * e)
            show(None, lambda: film.scene(rest, last, left, done, words_at(i), moving=[(p, a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e) for p, a, b in way]))
        before = words_at(i)
        board.push(m)
        last = m
        done.append(san)
        times.append(clock / FPS)
        hold(0.35 if i in QUICK else 1.6, before)
    hold(5)
    ff.stdin.close()
    if ff.wait():
        raise SystemExit('ffmpeg failed')
    pages(out, film, {key: times[ply - 1] + 1.1 for key, ply in STOPS.items()}, clock / FPS)
    print(f'demo.mp4: {clock / FPS:.0f} s, {len(MOVES)} moves, the quick ones from {times[QUICK[0]]:.0f} s to {times[QUICK[-1]]:.0f} s')


def pages(out, film, stops, length):
    for f in ('demo.html', 'article.html', 'site.css'):
        s = open(os.path.join(HERE, 'demo', f), encoding='utf-8').read()
        for key, sec in stops.items():
            s = s.replace(key, f'{sec:.1f}')
        s = s.replace('LENGTH', f'{int(length) // 60}:{int(length) % 60:02d}')
        open(os.path.join(out, f), 'w', encoding='utf-8').write(s)
    film.scene(chess.Board(), None, {True: 300, False: 300}, [], WORDS[0]).save(os.path.join(out, 'poster.jpg'), quality=92)
    # covers of the other lessons: two large pieces in coloured light (no boards: there is one board on the page)
    big = art.render_pieces(300)
    covers = [('wK', 'bN', (122, 62, 40), (216, 142, 62)), ('wB', 'bR', (40, 54, 128), (92, 128, 232)),
              ('wR', 'bQ', (92, 34, 92), (206, 92, 148)), ('wQ', 'bB', (20, 92, 82), (84, 206, 160))]
    for n, (a, b, lo, hi) in enumerate(covers, 1):
        im = glow((640, 360), [(480, 60, 330, hi), (80, 330, 260, lo)], tuple(v // 3 for v in lo))
        for name, x, y, blur in ((b, 330, 70, 5), (a, 110, 50, 0)):
            p = big[name]
            sh = Image.new('L', (640, 360))
            sh.paste(p.getchannel('A').point(lambda v: v * 5 // 10), (x + 12, y + 18))
            im = Image.composite(Image.new('RGB', im.size, (0, 0, 0)), im, sh.filter(ImageFilter.GaussianBlur(14)))
            p = p.filter(ImageFilter.GaussianBlur(blur)) if blur else p
            im.paste(p, (x, y), p)
        im.save(os.path.join(out, f'cover-{n}.jpg'), quality=90)
    article_board(out)


def article_board(out):
    """Legal's trap after 4... g6: White to move wins with Nxe5. A wooden book board, the last move coloured."""
    sq = 124  # twice the size on the page
    pieces = art.render_pieces(sq)
    board = chess.Board()
    for san in 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6'.split():
        last = board.push_san(san)
    img = Image.new('RGB', (8 * sq, 8 * sq))
    d = ImageDraw.Draw(img)
    for s in chess.SQUARES:
        x, y = chess.square_file(s) * sq, (7 - chess.square_rank(s)) * sq
        dark = (chess.square_file(s) + chess.square_rank(s)) % 2 == 0
        on = s in (last.from_square, last.to_square)
        d.rectangle([x, y, x + sq - 1, y + sq - 1], fill=((170, 162, 58) if dark else (205, 210, 106)) if on else ((181, 136, 99) if dark else (240, 217, 181)))
        p = board.piece_at(s)
        if p:
            im = pieces[('w' if p.color else 'b') + p.symbol().upper()]
            img.paste(im, (x, y), im)
    img.save(os.path.join(out, 'legal-trap.png'))


if __name__ == '__main__':
    if len(sys.argv) == 5 and sys.argv[2] == '--frame':
        main(sys.argv[1], (float(sys.argv[3]), sys.argv[4]))
    elif len(sys.argv) == 2:
        main(sys.argv[1])
    else:
        raise SystemExit(__doc__)
