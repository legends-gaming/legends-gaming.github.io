"""Build LSG Cut, the site's display face (A-Z, 0-9, basic punctuation).

Every glyph is a heavy stroke whose corners are cut at the slope of the LG mark.
Usage: python3 fonts/build_lsg_cut.py   (needs: pip install fonttools brotli)
"""
import math
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

S = 146                      # stroke weight
H = S / 2
CAP = 700
W = 540                      # default glyph width
L, R, B, T, M = H, W - H, H, CAP - H, CAP / 2
CX, CY = 104, 68             # corner cut, same slope as the mark
MX, MY = 72, 47              # smaller cut where bowls meet the middle bar


def _offset(points, side, closed):
    """Mitred parallel of a polyline."""
    n, out = len(points), []
    for i, p in enumerate(points):
        prev = points[i - 1] if (closed or i > 0) else None
        nxt = points[(i + 1) % n] if (closed or i < n - 1) else None
        normals = []
        for a, b in ((prev, p), (p, nxt)):
            if a is None or b is None:
                continue
            dx, dy = b[0] - a[0], b[1] - a[1]
            d = math.hypot(dx, dy)
            normals.append((-dy / d, dx / d))
        if len(normals) == 1:
            nx, ny = normals[0]
        else:
            (ax, ay), (bx, by) = normals
            k = 1 + ax * bx + ay * by
            nx, ny = (ax + bx) / k, (ay + by) / k
        out.append((p[0] + side * H * nx, p[1] + side * H * ny))
    return out


def _area(c):
    return sum(c[i - 1][0] * c[i][1] - c[i][0] * c[i - 1][1] for i in range(len(c))) / 2


def line(*pts):
    return [("solid", _offset(pts, 1, False) + _offset(pts, -1, False)[::-1])]


def loop(*pts):
    a, b = _offset(pts, 1, True), _offset(pts, -1, True)
    outer, inner = (a, b) if abs(_area(a)) > abs(_area(b)) else (b, a)
    return [("solid", outer), ("hole", inner)]


def poly(*pts):
    return [("solid", list(pts))]


def rot(shapes, w=W):
    return [(k, [(w - x, CAP - y) for x, y in c]) for k, c in shapes]


def waist(x):
    """Close the sliver left where two bowls meet the middle bar."""
    return poly((x - H, M - 40), (x - H, M + 40), (x + H, M + 40), (x + H, M - 40))


six = (line((W - 24, T), (L + CX, T), (L, T - CY), (L, M))
       + loop((L, M + 8), (R - CX, M + 8), (R, M + 8 - CY), (R, B + CY), (R - CX, B), (L + CX, B), (L, B + CY)))
ring = ((L, B + CY), (L, T - CY), (L + CX, T), (R - CX, T), (R, T - CY), (R, B + CY), (R - CX, B), (L + CX, B))
pee = loop((L, T), (R - CX, T), (R, T - CY), (R, 262 + CY), (R - CX, 262), (L, 262))

G = {
    "zero": (W, loop(*ring)),
    "one": (330, poly((110, 0), (110, 520), (0, 520), (0, 612), (134, 700), (256, 700), (256, 0))),
    "two": (W, line((24, T), (R - CX, T), (R, T - CY), (R, M + MY), (R - MX, M), (L + MX, M), (L, M - MY), (L, B), (W - 10, B))),
    "three": (W, line((24, T), (R - CX, T), (R, T - CY), (R, M + MY), (R - MX, M), (130, M))
              + line((130, M), (R - MX, M), (R, M - MY), (R, B + CY), (R - CX, B), (24, B)) + waist(R)),
    "four": (W + 10, line((L, 700), (L, 226), (W + 10, 226)) + line((R - 30, 700), (R - 30, 0))),
    "five": (W, line((W - 24, T), (L, T), (L, M + 14), (R - CX, M + 14), (R, M + 14 - CY), (R, B + CY), (R - CX, B), (24, B))),
    "six": (W, six),
    "seven": (W - 20, poly((10, 700), (510, 700), (510, 520), (300, 0), (140, 0), (352, 526), (352, 554), (10, 554))),
    "eight": (W, loop((L + MX, M), (L, M + MY), (L, T - CY), (L + CX, T), (R - CX, T), (R, T - CY), (R, M + MY), (R - MX, M))
              + loop((L + MX, M), (R - MX, M), (R, M - MY), (R, B + CY), (R - CX, B), (L + CX, B), (L, B + CY), (L, M - MY)) + waist(L) + waist(R)),
    "nine": (W, rot(six)),
    "A": (W, line((L, 0), (L, T - CY), (L + CX, T), (R - CX, T), (R, T - CY), (R, 0)) + line((L, 262), (R, 262))),
    "B": (W, loop((L, M), (L, T), (R - CX, T), (R, T - CY), (R, M + MY), (R - MX, M))
          + loop((L, B), (L, M), (R - MX, M), (R, M - MY), (R, B + CY), (R - CX, B)) + waist(R)),
    "C": (W - 10, line((W - 20, T), (L + CX, T), (L, T - CY), (L, B + CY), (L + CX, B), (W - 20, B))),
    "D": (W, loop((L, B), (L, T), (R - CX, T), (R, T - CY), (R, B + CY), (R - CX, B))),
    "E": (W - 40, line((W - 50, T), (L, T), (L, B), (W - 50, B)) + line((L, M), (W - 90, M))),
    "F": (W - 50, line((W - 60, T), (L, T), (L, 0)) + line((L, M - 22), (W - 100, M - 22))),
    "G": (W, line((W - 14, T), (L + CX, T), (L, T - CY), (L, B + CY), (L + CX, B), (R, B), (R, 318), (272, 318))),
    "H": (W, line((L, 0), (L, 700)) + line((R, 0), (R, 700)) + line((L, M), (R, M))),
    "I": (S + 4, line((H + 2, 0), (H + 2, 700))),
    "J": (W - 40, line((R - 40, 700), (R - 40, B + CY), (R - 40 - CX, B), (10, B))),
    "K": (W + 10, line((L, 0), (L, 700)) + poly((130, 420), (350, 700), (540, 700), (300, 385), (548, 0), (364, 0), (130, 330))),
    "L": (W - 70, line((L, 700), (L, B), (W - 80, B))),
    "M": (700, line((L, 0), (L, 700)) + line((700 - H, 0), (700 - H, 700))
          + poly((0, 700), (170, 700), (350, 470), (530, 700), (700, 700), (700, 560), (350, 190), (0, 560))),
    "N": (W + 30, line((L, 0), (L, 700)) + line((R + 30, 0), (R + 30, 700)) + poly((0, 700), (170, 700), (570, 170), (570, 0), (400, 0), (0, 530))),
    "O": (W, loop(*ring)),
    "P": (W, line((L, 0), (L, 700)) + pee),
    "Q": (W, loop(*ring) + poly((262, 236), (392, 236), (560, -60), (392, -60))),
    "R": (W, line((L, 0), (L, 700)) + pee + poly((220, 300), (390, 300), (540, 0), (368, 0))),
    "S": (W, line((W - 24, T), (L + CX, T), (L, T - CY), (L, M + MY), (L + MX, M), (R - MX, M), (R, M - MY), (R, B + CY), (R - CX, B), (24, B))),
    "T": (W - 20, line((4, T), (W - 24, T)) + line(((W - 20) / 2, 0), ((W - 20) / 2, T))),
    "U": (W, line((L, 700), (L, B + CY), (L + CX, B), (R - CX, B), (R, B + CY), (R, 700))),
    "V": (W + 20, poly((0, 700), (160, 700), (280, 236), (400, 700), (560, 700), (366, 0), (194, 0))),
    "W": (800, poly((0, 700), (152, 700), (216, 262), (322, 640), (478, 640), (584, 262), (648, 700), (800, 700), (674, 0), (504, 0), (400, 372), (296, 0), (126, 0))),
    "X": (W + 20, poly((0, 700), (180, 700), (280, 500), (380, 700), (560, 700), (376, 356), (560, 0), (380, 0), (280, 212), (180, 0), (0, 0), (184, 356))),
    "Y": (W + 20, poly((0, 700), (170, 700), (280, 460), (390, 700), (560, 700), (353, 276), (353, 0), (207, 0), (207, 276))),
    "Z": (W - 20, poly((16, 700), (504, 700), (504, 560), (214, 146), (504, 146), (504, 0), (16, 0), (16, 140), (306, 554), (16, 554))),
    "period": (S + 24, poly((12, 0), (12, S), (S + 12, S), (S + 12, 0))),
    "comma": (S + 24, poly((12, S), (S + 12, S), (S + 12, 20), (90, -110), (20, -110), (56, 0), (12, 0))),
    "colon": (S + 24, poly((12, 60), (12, 60 + S), (S + 12, 60 + S), (S + 12, 60)) + poly((12, 380), (12, 380 + S), (S + 12, 380 + S), (S + 12, 380))),
    "hyphen": (330, poly((10, 280), (10, 280 + S - 14), (320, 280 + S - 14), (320, 280))),
    "slash": (400, poly((0, 0), (130, 0), (400, 700), (270, 700))),
    "quotesingle": (S, poly((14, 700), (S - 14, 700), (S - 32, 460), (32, 460))),
    "numbersign": (600, poly((110, 0), (228, 0), (298, 700), (180, 700)) + poly((330, 0), (448, 0), (518, 700), (400, 700))
                   + poly((20, 190), (20, 300), (560, 300), (560, 190)) + poly((40, 410), (40, 520), (580, 520), (580, 410))),
    "ampersand": (W + 40, loop((L + 40, T - 40), (L + 80, T), (300, T), (340, T - 40), (340, 440), (250, 380), (130, 440))
                  + line((250, 380), (L, 270), (L, B + 60), (L + 90, B), (330, B), (470, 330)) + poly((180, 430), (330, 430), (580, 0), (400, 0))),
    "space": (230, []),
}

TRACK = 64
glyphs, metrics = {}, {}
notdef = TTGlyphPen(None)
glyphs[".notdef"], metrics[".notdef"] = notdef.glyph(), (W, 0)
for name, (width, shapes) in G.items():
    pen = TTGlyphPen(None)
    for kind, contour in shapes:
        clockwise = _area(contour) < 0
        if clockwise != (kind == "solid"):
            contour = contour[::-1]
        pts = [(round(x + TRACK / 2), round(y)) for x, y in contour]
        pen.moveTo(pts[0])
        for p in pts[1:]:
            pen.lineTo(p)
        pen.closePath()
    glyph = pen.glyph()
    if shapes:
        glyph.flags[0] |= 0x40   # contours overlap on purpose
        glyph.recalcBounds(None)
    glyphs[name] = glyph
    metrics[name] = (round(width + TRACK), getattr(glyph, "xMin", 0) if shapes else 0)

cmap = {ord(c): c for c in "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}
cmap.update({ord(c.lower()): c for c in "ABCDEFGHIJKLMNOPQRSTUVWXYZ"})
cmap.update({ord(str(i)): n for i, n in enumerate("zero one two three four five six seven eight nine".split())})
cmap.update({0x2E: "period", 0x2C: "comma", 0x3A: "colon", 0x2D: "hyphen", 0x2F: "slash",
             0x27: "quotesingle", 0x23: "numbersign", 0x26: "ampersand", 0x20: "space", 0xA0: "space"})

fb = FontBuilder(1000, isTTF=True)
fb.setupGlyphOrder(list(glyphs))
fb.setupCharacterMap(cmap)
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics(metrics)
fb.setupHorizontalHeader(ascent=820, descent=-180)
fb.setupNameTable({"familyName": "LSG Cut", "styleName": "Regular"})
fb.setupOS2(sTypoAscender=820, sTypoDescender=-180, usWinAscent=820, usWinDescent=180, sCapHeight=CAP, usWeightClass=800)
fb.setupPost()
fb.font.flavor = "woff2"
out = Path(__file__).with_name("lsg-cut.woff2")
fb.save(out)
print(out.name, out.stat().st_size, "bytes")
