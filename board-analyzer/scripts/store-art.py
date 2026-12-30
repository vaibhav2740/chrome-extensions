#!/usr/bin/env python3
"""Icons and store artwork (macOS: needs qlmanage, which ships with it, and Pillow).

    python3 scripts/store-art.py

Drawn from the three pictures in store/art/ (icon.png, banner-wide.png, banner-small.png: made with an image model, no
text and no chess position in them). This adds what such a model gets wrong: a real position, the name, exact sizes.
  icons/16, 32, 48, 96.png         the icon edge to edge: toolbar, panel header, settings page
  icons/128.png                    the package icon, artwork 96x96 with 16 px of clear space (the store's rule)
  store/icon-128.png               the same, for the dashboard's "Store icon" box
  store/promo-small-440x280.png    "Small promo tile" (items without one are listed after items that have one)
  store/promo-marquee-1400x560.png "Marquee promo tile" (only used if the store features the item)

Pieces are lichess's cburnett set (pieces/), the font is Nunito (store/fonts, SIL OFL).
"""
import os
import re
import shutil
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STORE = os.path.join(ROOT, 'store')
ART = os.path.join(STORE, 'art')
FONT = os.path.join(STORE, 'fonts', 'Nunito.ttf')

# The Opera game, just before 16.Qb8+! Nxb8 17.Rd8#: the best move is a queen sacrifice.
FEN = '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4'
ARROW = ('b3', 'b8')
LIGHT, DARK = (240, 217, 181), (181, 136, 99)  # the panel's Classic board
SCREEN = (1, 31, 38)  # the empty screen in the banners


def font(size, weight='ExtraBold'):
    f = ImageFont.truetype(FONT, size)
    f.set_variation_by_name(weight)
    return f


def render_pieces(px):
    """cburnett SVGs -> RGBA images. Quick Look draws SVGs on white, so each piece is drawn on black and on white
    and the two are compared to recover the transparency exactly."""
    out = {}
    tmp = tempfile.mkdtemp()
    try:
        for name in ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP']:
            svg = open(os.path.join(ROOT, 'pieces', f'{name}.svg')).read()
            at = svg.index('>', svg.index('<svg')) + 1
            # Quick Look draws an SVG with a width/height at that size in the corner: keep only the viewBox
            tag = re.sub(r'\s(width|height)="[^"]*"', '', svg[:at])
            if 'viewBox' not in tag:
                tag = tag[:-1] + ' viewBox="0 0 45 45">'
            svg, at = tag + svg[at:], len(tag)
            shots = {}
            for bg in ('000', 'fff'):
                p = os.path.join(tmp, f'{name}_{bg}.svg')
                open(p, 'w').write(svg[:at] + f'<rect x="-50" y="-50" width="200" height="200" fill="#{bg}"/>' + svg[at:])
                subprocess.run(['qlmanage', '-t', '-s', str(px), '-o', tmp, p], check=True, capture_output=True)
                shots[bg] = Image.open(p + '.png').convert('RGB').resize((px, px), Image.LANCZOS)
            b, w = shots['000'].load(), shots['fff'].load()
            img = Image.new('RGBA', (px, px))
            o = img.load()
            for y in range(px):
                for x in range(px):
                    kb, kw = b[x, y], w[x, y]
                    a = max(0, min(255, 255 - round(sum(kw[i] - kb[i] for i in range(3)) / 3)))
                    o[x, y] = (0, 0, 0, 0) if a == 0 else tuple(min(255, round(kb[i] * 255 / a)) for i in range(3)) + (a,)
            out[name] = img
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return out


def board(size, pieces):
    sq = size // 8
    size = sq * 8
    img = Image.new('RGBA', (size, size))
    d = ImageDraw.Draw(img)
    rows = []
    for row in FEN.split('/'):
        r = []
        for ch in row:
            r.extend(['.'] * int(ch) if ch.isdigit() else [ch])
        rows.append(r)
    for r in range(8):
        for c in range(8):
            d.rectangle([c * sq, r * sq, (c + 1) * sq - 1, (r + 1) * sq - 1], fill=LIGHT if (r + c) % 2 == 0 else DARK)
            ch = rows[r][c]
            if ch != '.':
                name = ('w' if ch.isupper() else 'b') + ch.upper()
                img.alpha_composite(pieces[name].resize((sq, sq), Image.LANCZOS), (c * sq, r * sq))
    # the best-move arrow, drawn large and scaled down for smooth edges
    k = 4
    big = Image.new('RGBA', (size * k, size * k))
    bd = ImageDraw.Draw(big)
    centre = lambda s: (('abcdefgh'.index(s[0]) + 0.5) * sq * k, (8 - int(s[1]) + 0.5) * sq * k)
    (x0, y0), (x1, y1) = centre(ARROW[0]), centre(ARROW[1])
    head, width = sq * k * 0.5, sq * k * 0.2
    ux, uy = (x1 - x0), (y1 - y0)
    n = (ux * ux + uy * uy) ** 0.5
    ux, uy = ux / n, uy / n
    bx, by = x1 - ux * head, y1 - uy * head
    green = (21, 120, 27, 205)
    bd.line([(x0, y0), (bx, by)], fill=green, width=round(width))
    bd.polygon([(x1, y1), (bx - uy * head * 0.62, by + ux * head * 0.62), (bx + uy * head * 0.62, by - ux * head * 0.62)], fill=green)
    img.alpha_composite(big.resize((size, size), Image.LANCZOS))
    return img


def fit(img, size):
    """Smaller in one step, then a touch sharper: small icons go soft otherwise."""
    out = img.resize((size, size), Image.LANCZOS)
    if size > 48:
        return out
    a = out.getchannel('A')
    out = out.convert('RGB').filter(ImageFilter.UnsharpMask(0.6, 60, 0)).convert('RGBA')
    out.putalpha(a)
    return out


def winning(img, box):
    """White mates in two here, so the evaluation bar (somewhere in box) is nearly full: lift its white part."""
    px = img.load()
    x0, top, x1, bottom = box
    mid = (x0 + x1) // 2
    white = next(y for y in range(top, bottom) if min(px[mid, y]) > 245)
    for y in range(top + (bottom - top) // 12, white + 3):
        for x in range(x0, x1):
            low = px[x, white + 20]
            if min(low) > 200:
                px[x, y] = low


def wide(pieces, icon):
    img = Image.open(os.path.join(ART, 'banner-wide.png')).convert('RGB')
    img.paste(board(328, pieces).convert('RGB'), (912, 92))
    winning(img, (850, 100, 900, 410))
    # the icon and the name, side by side in the free space on the left
    size, gap, f = 156, 34, font(104)
    d = ImageDraw.Draw(img)
    x0, _, x1, _ = d.textbbox((0, 0), 'Pawnshot', font=f)
    left = (822 - size - gap - (x1 - x0)) // 2
    small = icon.resize((size, size), Image.LANCZOS)
    for text, box in ((None, (left, 202)), ('Pawnshot', (left + size + gap - x0, 280))):
        soft = Image.new('L', img.size)
        if text:
            ImageDraw.Draw(soft).text((box[0], box[1] + 5), text, font=f, fill=120, anchor='lm')
        else:
            soft.paste(small.getchannel('A').point(lambda v: v * 130 // 255), (box[0], box[1] + 9))
        img = Image.composite(Image.new('RGB', img.size, (0, 34, 42)), img, soft.filter(ImageFilter.GaussianBlur(9)))
        if text:
            ImageDraw.Draw(img).text(box, text, font=f, fill=(255, 255, 255), anchor='lm')
        else:
            img.paste(small, box, small)
    return img


def small_tile(pieces):
    """The board goes on the screen behind the icon, only where the screen can be seen, under the icon's own shadow."""
    img = Image.open(os.path.join(ART, 'banner-small.png')).convert('RGB')
    px = img.load()
    row = [x for x in range(img.width) if max(abs(px[x, 400][i] - SCREEN[i]) for i in range(3)) <= 3]
    x0 = row[0]
    col = [y for y in range(img.height) if max(abs(px[x0 + 20, y][i] - SCREEN[i]) for i in range(3)) <= 3]
    y0, y1 = col[0], col[-1] + 1
    b = board(((y1 - y0) // 8 + 1) * 8, pieces).convert('RGB').resize((y1 - y0, y1 - y0), Image.LANCZOS).load()
    for y in range(y0, y1):
        for x in range(x0, x0 + y1 - y0):
            r, g, bl = px[x, y]
            if r > 6 or g > SCREEN[1] + 4:
                break  # the icon begins
            dim = min(1, (g + bl) / (SCREEN[1] + SCREEN[2]))
            px[x, y] = tuple(round(v * dim) for v in b[x - x0, y - y0])
    winning(img, (258, y0 + 8, 308, y1 - 8))
    return img.resize((440, 280), Image.LANCZOS)


def main():
    icon = Image.open(os.path.join(ART, 'icon.png')).convert('RGBA')
    icon = icon.crop(icon.getchannel('A').getbbox())
    for size in (16, 32, 48, 96):
        fit(icon, size).save(os.path.join(ROOT, 'icons', f'{size}.png'), optimize=True)
    store = Image.new('RGBA', (128, 128))
    store.alpha_composite(icon.resize((96, 96), Image.LANCZOS), (16, 16))
    store.save(os.path.join(ROOT, 'icons', '128.png'), optimize=True)
    store.save(os.path.join(STORE, 'icon-128.png'), optimize=True)

    pieces = render_pieces(200)
    small_tile(pieces).save(os.path.join(STORE, 'promo-small-440x280.png'), optimize=True)
    wide(pieces, icon).save(os.path.join(STORE, 'promo-marquee-1400x560.png'), optimize=True)
    print('wrote icons/16, 32, 48, 96, 128.png, store/icon-128.png, store/promo-small-440x280.png, store/promo-marquee-1400x560.png')


if __name__ == '__main__':
    main()
