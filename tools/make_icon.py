"""Значок «Морячка»: голубая буква M по сетке значков Windows 11 (48×48).

Один источник для всех файлов: appIcon.svg, appIcon.png и moryachok.ico.
Нужен только Pillow:  python tools/make_icon.py
"""
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parents[1] / "resources" / "icons"
ICO_SIZES = [16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 256]

# слои в координатах сетки 48×48: ножки сзади, складка-«V» спереди
LEFT = [("M", 3, 8), ("Q", 3, 6, 5, 6), ("L", 12, 6), ("Q", 14, 6, 14, 8),
        ("L", 14, 40), ("Q", 14, 42, 12, 42), ("L", 5, 42), ("Q", 3, 42, 3, 40)]
RIGHT = [("M", 34, 8), ("Q", 34, 6, 36, 6), ("L", 43, 6), ("Q", 45, 6, 45, 8),
         ("L", 45, 40), ("Q", 45, 42, 43, 42), ("L", 36, 42), ("Q", 34, 42, 34, 40)]
FOLD = [("M", 3, 8), ("Q", 3, 6, 5, 6), ("L", 12.5, 6), ("Q", 13.6, 6, 14.3, 6.8),
        ("L", 24, 17.5), ("L", 33.7, 6.8), ("Q", 34.4, 6, 35.5, 6), ("L", 43, 6),
        ("Q", 45, 6, 45, 8), ("L", 45, 14), ("Q", 45, 15.2, 44.2, 16),
        ("L", 25.6, 33.2), ("Q", 24, 34.6, 22.4, 33.2), ("L", 3.8, 16),
        ("Q", 3, 15.2, 3, 14)]

# мягкий двухступенчатый градиент сверху вниз
LEG_COLORS = ((41, 164, 238), (12, 116, 208))
FOLD_COLORS = ((132, 220, 255), (40, 168, 244))
SHADOW = (3, 52, 112)


def points(path, scale):
    out, cur = [], (0, 0)
    for cmd, *v in path:
        if cmd == "Q":
            cx, cy, x, y = v
            for i in range(1, 13):
                t = i / 12
                out.append(tuple(((1 - t) ** 2 * a + 2 * (1 - t) * t * b + t * t * c) * scale
                                 for a, b, c in ((cur[0], cx, x), (cur[1], cy, y))))
        else:
            x, y = v
            out.append((x * scale, y * scale))
        cur = (x, y)
    return out


def mask(path, size):
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).polygon(points(path, size / 48), fill=255)
    return m


def gradient(size, colors, y0, y1):
    strip = Image.new("RGBA", (1, size))
    for y in range(size):
        t = min(1, max(0, (y * 48 / size - y0) / (y1 - y0)))
        strip.putpixel((0, y), tuple(round(a + (b - a) * t) for a, b in zip(*colors)) + (255,))
    return strip.resize((size, size))


def paint(img, shape, colors, y0, y1):
    layer = gradient(img.width, colors, y0, y1)
    layer.putalpha(shape)
    img.alpha_composite(layer)


def render(px):
    size = max(px * 8, 1024)
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    legs = ImageChops.lighter(mask(LEFT, size), mask(RIGHT, size))
    fold = mask(FOLD, size)
    paint(img, legs, LEG_COLORS, 6, 42)
    if px >= 30:  # на мелких размерах тень только грязнит
        u = size / 48
        sh = ImageChops.offset(fold, 0, round(1.4 * u)).filter(ImageFilter.GaussianBlur(1.3 * u))
        layer = Image.new("RGBA", (size, size), SHADOW + (0,))
        layer.putalpha(ImageChops.multiply(sh, legs).point(lambda a: a * 55 // 100))
        img.alpha_composite(layer)
    paint(img, fold, FOLD_COLORS, 6, 34)
    return img.resize((px, px), Image.Resampling.LANCZOS)


def svg():
    d = lambda p: "".join(c + " ".join(str(n) for n in v) for c, *v in p) + "Z"
    grad = lambda i, c, y1: (
        f'<linearGradient id="{i}" x1="0" y1="6" x2="0" y2="{y1}" gradientUnits="userSpaceOnUse">'
        f'<stop stop-color="#{bytes(c[0]).hex()}"/><stop offset="1" stop-color="#{bytes(c[1]).hex()}"/></linearGradient>')
    legs = d(LEFT) + d(RIGHT)
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="512" height="512">\n'
        f'<defs>{grad("leg", LEG_COLORS, 42)}{grad("fold", FOLD_COLORS, 34)}\n'
        f'<clipPath id="legs"><path d="{legs}"/></clipPath>\n'
        '<filter id="blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.3"/></filter></defs>\n'
        f'<path d="{legs}" fill="url(#leg)"/>\n'
        f'<g clip-path="url(#legs)"><path d="{d(FOLD)}" transform="translate(0 1.4)" '
        f'fill="#{bytes(SHADOW).hex()}" opacity=".55" filter="url(#blur)"/></g>\n'
        f'<path d="{d(FOLD)}" fill="url(#fold)"/>\n</svg>\n')


if __name__ == "__main__":
    (OUT / "appIcon.svg").write_text(svg(), encoding="utf-8")
    render(512).save(OUT / "appIcon.png", optimize=True)
    frames = [render(s) for s in ICO_SIZES]
    frames[-1].save(OUT / "moryachok.ico", sizes=[(s, s) for s in ICO_SIZES],
                    append_images=frames[:-1])
    print("Готово:", OUT)
