"""Render the Windows 11 style app icon PNG using pure Pillow primitives."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

SIZE = 512
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "resources" / "icons" / "appIcon.png"


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(len(a)))


def gradient(stops, t):
    for (p0, c0), (p1, c1) in zip(stops, stops[1:]):
        if t <= p1:
            f = max(0.0, min(1.0, (t - p0) / (p1 - p0)))
            return lerp(c0, c1, f)
    return stops[-1][1]


PAD = [
    (0.00, (105, 214, 255)),
    (0.45, (39, 184, 245)),
    (1.00, (8, 127, 212)),
]
LETTER = [
    (0.0, (255, 253, 243)),
    (1.0, (243, 230, 203)),
]

S = 4
w = SIZE * S

# Soft shadow under the rounded square.
shadow = Image.new("RGBA", (w, w), (0, 0, 0, 0))
sd = ImageDraw.Draw(shadow)
sd.rounded_rectangle((36*S, 46*S, 476*S, 486*S),
                     radius=112*S, fill=(7, 92, 168, 56))
shadow = shadow.filter(ImageFilter.GaussianBlur(9*S))

# Filled background square with its diagonal blue gradient.
pad = Image.new("RGBA", (w, w), (0, 0, 0, 0))
pd = ImageDraw.Draw(pad)
pd.rounded_rectangle((32*S, 32*S, 480*S, 480*S), radius=112*S, fill=(255, 255, 255, 255))
px = pad.load()
for y in range(32*S, 480*S):
    for x in range(32*S, 480*S):
        if px[x, y][3]:
            t = max(0.0, min(1.0, (y - 32*S) / (448*S) * 0.7 + (x - 32*S) / (448*S) * 0.3))
            px[x, y] = (*gradient(PAD, t), 255)

# Fluent-style top gloss and lower depth.
layer = Image.new("RGBA", (w, w), (0, 0, 0, 0))
ld = ImageDraw.Draw(layer)
ld.pieslice((32*S, 32*S, 256*S, 256*S), 180, 270, fill=(255, 255, 255, 33))
ld.pieslice((256*S, 32*S, 480*S, 256*S), 270, 360, fill=(255, 255, 255, 33))
ld.rectangle((144*S, 32*S, 368*S, 144*S), fill=(255, 255, 255, 33))
ld.pieslice((32*S, 256*S, 256*S, 480*S), 90, 180, fill=(6, 79, 155, 30))
ld.pieslice((256*S, 256*S, 480*S, 480*S), 0, 90, fill=(6, 79, 155, 30))
ld.rectangle((144*S, 368*S, 368*S, 480*S), fill=(6, 79, 155, 30))
pad.alpha_composite(layer)

# Double inner border, clipped by the outer rounded-square mask.
bd = ImageDraw.Draw(pad)
bd.rounded_rectangle((36*S, 36*S, 476*S, 476*S), radius=108*S,
                     outline=(255, 255, 255, 76), width=4*S)
bd.rounded_rectangle((44*S, 44*S, 468*S, 468*S), radius=100*S,
                     outline=(255, 255, 255, 26), width=2*S)

# White-cream M: smooth outline — two verticals, two diagonals, two lower stems.
letter_mask = Image.new("L", (w, w), 0)
md = ImageDraw.Draw(letter_mask)
outline = [
    (106, 356), (106, 156), (156, 156), (256, 258),
    (356, 156), (406, 156), (406, 356), (346, 356),
    (346, 238), (286, 312), (226, 312), (166, 238),
    (166, 356),
]
md.polygon([(x*S, y*S) for x, y in outline], fill=255)

letter = Image.new("RGBA", (w, w), (0, 0, 0, 0))
lp = letter.load()
ly0, ly1 = 150*S, 362*S
lm = letter_mask.load()
for y in range(ly0, ly1):
    t = max(0.0, min(1.0, (y - ly0) / (ly1 - ly0)))
    color = (*gradient(LETTER, t), 255)
    for x in range(w):
        if lm[x, y]:
            lp[x, y] = color
pad.alpha_composite(letter)

# Combine and downsample with high-quality antialiasing.
result = Image.alpha_composite(shadow, pad).resize((SIZE, SIZE), Image.Resampling.LANCZOS)
result.save(OUT, optimize=True)
print(f"Wrote {OUT} ({OUT.stat().st_size} bytes)")
