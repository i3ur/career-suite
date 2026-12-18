"""Draw the extension icon: a briefcase (career) with a rising arrow (growth).

Run: python3 make_icons.py  (needs Pillow). Writes 16, 32, 48 and 128 px PNGs.
"""
from pathlib import Path
from PIL import Image, ImageDraw

ACCENT = "#2f5bd3"  # --ck-accent in packages/ui/src/styles.css
WHITE = "#ffffff"
S = 8  # draw at 8x the 128 px grid, then scale down for smooth edges


def p(*xy):
    return [v * S for v in xy]


def line(d, points, width):
    pts = [(x * S, y * S) for x, y in points]
    d.line(pts, fill=ACCENT, width=width * S, joint="curve")
    r = width * S / 2
    for x, y in pts:  # round caps
        d.ellipse([x - r, y - r, x + r, y + r], fill=ACCENT)


img = Image.new("RGBA", (128 * S, 128 * S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle(p(0, 0, 127, 127), radius=28 * S, fill=ACCENT)
d.rounded_rectangle(p(44, 20, 84, 48), radius=10 * S, outline=WHITE, width=9 * S)  # handle
d.rounded_rectangle(p(16, 36, 112, 106), radius=12 * S, fill=WHITE)  # case
line(d, [(32, 90), (52, 70), (64, 80), (92, 52)], 9)  # rising line
line(d, [(74, 52), (92, 52), (92, 70)], 9)  # arrow head

out = Path(__file__).parent
for size in (16, 32, 48, 128):
    img.resize((size, size), Image.LANCZOS).save(out / f"{size}.png")
