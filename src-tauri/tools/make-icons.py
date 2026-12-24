"""Draws the app icon (ui/assets/logo.svg) at every size Windows asks for. Run: python3 src-tauri/tools/make-icons.py  (needs Pillow)
Small sizes get bigger dots on whole pixels, because the logo's own turn to mush there."""
import os
from PIL import Image, ImageDraw
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'icons')
BG, DOT, LIT = '#17211d', '#7d9a8c', '#f2b33d'

def draw(size):
    k = 8 if size <= 256 else 4; n = size * k; im = Image.new('RGBA', (n, n)); d = ImageDraw.Draw(im)
    if size >= 40:  # the logo without its outer margin
        u = n / 28; d.rounded_rectangle([0, 0, n - 1, n - 1], 7 * u, fill=BG); dot = '#5f7a6e' if size >= 128 else DOT
        def c(x, y, r, f): x, y = (x - 2) * u, (y - 2) * u; r *= u; d.ellipse([x - r, y - r, x + r, y + r], fill=f)
        for y in (10, 16, 22):
            for x in (10, 16, 22):
                if (x, y) != (22, 16): c(x, y, 2.2, dot)
        c(25.5 if size >= 64 else 24.5, 15, 3.2 if size >= 64 else 3.5, LIT)
    else:  # whole-pixel grid
        g = {16: (3, 2, 4), 20: (4, 2, 5), 24: (5, 2, 6), 32: (6, 4, 8)}[size]; r, gap, lit = g  # dot, gap, lit dot, in pixels
        d.rounded_rectangle([0, 0, n - 1, n - 1], size * k * .22, fill=BG); w = 3 * r + 2 * gap; o = (size - w) // 2
        for j in range(3):
            for i in range(3):
                if (i, j) == (2, 1): continue
                x, y = (o + i * (r + gap)) * k, (o + j * (r + gap)) * k; d.ellipse([x, y, x + r * k - 1, y + r * k - 1], fill=DOT)
        cx, cy = (o + 2 * (r + gap) + r / 2 + (1 if size > 16 else .5)) * k, (o + r + gap + r / 2) * k; h = lit * k / 2; d.ellipse([cx - h, cy - h, cx + h - 1, cy + h - 1], fill=LIT)
    return im.resize((size, size), Image.LANCZOS)

os.makedirs(OUT, exist_ok=True)
for name, s in {'32x32.png': 32, '128x128.png': 128, '128x128@2x.png': 256, 'icon.png': 512}.items(): draw(s).save(os.path.join(OUT, name), optimize=True)
sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]; ims = [draw(s) for s in sizes]
ims[-1].save(os.path.join(OUT, 'icon.ico'), sizes=[(s, s) for s in sizes], append_images=ims[:-1])
