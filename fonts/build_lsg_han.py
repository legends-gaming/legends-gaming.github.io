"""Build LSG Han, the Chinese companion to LSG Cut.

Takes Noto Sans SC (SIL OFL 1.1, see OFL.txt), cuts the top-right and bottom-left
corners of the heading weight at the slope of the LG mark, and slices both weights
so a page only downloads the characters it shows.

Usage: python3 fonts/build_lsg_han.py path/to/NotoSansSC[wght].ttf
Needs: pip install fonttools brotli
Source: https://github.com/google/fonts/tree/main/ofl/notosanssc

Characters added later (news.md, new members) are covered by the numbered slices,
so there is no need to rebuild when the text changes.
"""
import html
import math
import re
import sys
from array import array
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._g_l_y_f import GlyphCoordinates
from fontTools.varLib import instancer

HERE = Path(__file__).parent
SITE = HERE.parent
OUT = HERE / "han"
WEIGHTS = {400: 400, 700: 760}      # CSS weight -> weight on the source axis
SLICE = 260
SLOPE = 0.63

def contours(gl, g):
    xy, ends, fl = gl.getCoordinates(g); out=[]; s=0
    for e in ends:
        out.append([(x,y,int(f)&1) for (x,y),f in zip(xy[s:e+1],fl[s:e+1])]); s=e+1
    return out

def flatten(c):
    pts=[];n=len(c)
    full=[]
    for i,p in enumerate(c):
        full.append(p);q=c[(i+1)%n]
        if not p[2] and not q[2]: full.append(((p[0]+q[0])/2,(p[1]+q[1])/2,1))
    n=len(full)
    for i,p in enumerate(full):
        if p[2]: pts.append(p[:2])
        else:
            a,b=full[i-1],full[(i+1)%n]
            for t in (.25,.5,.75): pts.append(((1-t)**2*a[0]+2*t*(1-t)*p[0]+t*t*b[0],(1-t)**2*a[1]+2*t*(1-t)*p[1]+t*t*b[1]))
    return pts

def winding(poly, x, y):
    w=0;n=len(poly)
    for i in range(n):
        x1,y1=poly[i-1];x2,y2=poly[i]
        if (y1<=y)!=(y2<=y):
            t=(y-y1)/(y2-y1)
            if x1+t*(x2-x1)>x: w+=1 if y2>y1 else -1
    return w

def corners(c, dx_max, ratio):
    """Yield (index, kind, dx) for square top-right and bottom-left corners."""
    n=len(c)
    for i,p in enumerate(c):
        a,b=c[i-1],c[(i+1)%n]
        if not(p[2] and a[2] and b[2]): continue
        ax,ay,bx,by=p[0]-a[0],p[1]-a[1],b[0]-p[0],b[1]-p[1]
        la,lb=math.hypot(ax,ay),math.hypot(bx,by)
        if la<24 or lb<24: continue
        if ax>0 and abs(ay)<.2*ax and by<0 and abs(bx)<.4*-by: kind=1
        elif ax<0 and abs(ay)<.2*-ax and by>0 and abs(bx)<.4*by: kind=-1
        else: continue
        dx=min(dx_max, ratio*la, .72*lb/SLOPE)
        if dx>=14: yield i,kind,dx,(ax/la,ay/la),(bx/lb,by/lb)

def cut_glyph(gl, g, dx_max=88, ratio=.58):
    cs=contours(gl,g); flat=[flatten(c) for c in cs]
    cand=[list(corners(c,dx_max,ratio)) for c in cs]; made=0
    def covered(k,x,y): return sum(winding(f,x,y) for j,f in enumerate(flat) if j!=k)!=0
    keep=[]
    for k,lst in enumerate(cand):
        ok={}
        for i,kind,dx,u,v in lst:
            px,py,_=cs[k][i]; dy=dx*SLOPE
            twins=[(j,t) for j,l in enumerate(cand) if j!=k for t in l if t[1]==kind and math.hypot(cs[j][t[0]][0]-px,cs[j][t[0]][1]-py)<8]
            A=(px-u[0]*dx,py-u[1]*dx); B=(px+v[0]*dy,py+v[1]*dy)
            e=5*kind
            outside=[(px+e,py+e),((A[0]+px)/2,(A[1]+py)/2+e),((B[0]+px)/2+e,(B[1]+py)/2),(A[0],A[1]+e),(B[0]+e,B[1])]
            if any(covered(k,*q) for q in outside): continue
            inside=[((A[0]+B[0]+px)/3,(A[1]+B[1]+py)/3),(px*.8+A[0]*.1+B[0]*.1,py*.8+A[1]*.1+B[1]*.1),(px*.15+A[0]*.8+B[0]*.05,py*.15+A[1]*.8+B[1]*.05),(px*.15+A[0]*.05+B[0]*.8,py*.15+A[1]*.05+B[1]*.8)]
            if any(covered(k,*q) for q in inside) and not twins: continue
            if twins:
                dx=min([dx]+[t[2] for _,t in twins]); dy=dx*SLOPE
                A=(px-u[0]*dx,py-u[1]*dx); B=(px+v[0]*dy,py+v[1]*dy)
            ok[i]=(A,B); made+=1
        keep.append(ok)
    if not made: return 0
    pts=[];flags=[];ends=[]
    for c,ok in zip(cs,keep):
        for i,p in enumerate(c):
            for q in (ok[i] if i in ok else (p[:2],)):
                pts.append((round(q[0]),round(q[1]))); flags.append(1 if i in ok else p[2])
        ends.append(len(pts)-1)
    gl.coordinates=GlyphCoordinates(pts); gl.flags=array('B',flags); gl.endPtsOfContours=ends; gl.numberOfContours=len(ends)
    gl.flags[0]|=0x40; gl.recalcBounds(g); return made


def is_han(c):
    return "\u3400" <= c <= "\u9fff"


def charsets():
    """Characters shown now (all text, and the bold part of it), plus all of GB2312."""
    pages = [SITE / "index.html", *sorted((SITE / "page").glob("*.html"))]
    pages = [p.read_text() for p in pages if p.name != "archived.html"]
    news = (SITE / "news.md").read_text()
    script = (SITE / "js/news.js").read_text()
    text = "".join(pages) + news + script
    bold = "".join(re.findall(r"^###+ .+$|\*\*.+?\*\*", news, re.M)) + "".join(re.findall(r'"([^"]*)"', script))
    for page in pages:
        bold += "".join(m[1] for m in re.findall(r"<(h1|h2|h3|strong|dd|nav)\b[^>]*>(.*?)</\1>", page, re.S))
        bold += "".join(re.findall(r'class="(?:button|text-link|member-avatar|story-footer)"[^>]*>(.*?)<', page, re.S))
    gb = {bytes([a, b]).decode("gb2312", "ignore") for a in range(0xB0, 0xF8) for b in range(0xA1, 0xFF)} - {""}
    marks = set(map(chr, range(0x20, 0x7F))) | set("\u3000\u00b7、。…—～‘’“”〈〉《》「」『』【】！（），：；？％￥♥→←↑↓×")
    return {400: {c for c in text if is_han(c)} | marks, 700: {c for c in html.unescape(bold) if is_han(c)} | marks}, gb, marks


def ranges(codes):
    out = []
    for c in sorted(codes):
        if out and c == out[-1][1] + 1:
            out[-1][1] = c
        else:
            out.append([c, c])
    return ", ".join(f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in out)


def keep(font, codes):
    opts = subset.Options()
    opts.layout_features = ["kern", "locl", "ccmp", "halt", "chws"]
    opts.name_IDs = [0, 1, 2, 4, 6, 13, 14]
    opts.hinting = False
    s = subset.Subsetter(opts)
    s.populate(unicodes=codes)
    s.subset(font)


def base(job):
    source, weight, codes = job
    font = TTFont(source, lazy=True)
    keep(font, codes)
    font = instancer.instantiateVariableFont(font, {"wght": WEIGHTS[weight]})
    for record in font["name"].names:
        if record.nameID in (1, 4, 6):
            record.string = "LSGHan" if record.nameID == 6 else "LSG Han"
    if weight == 700:
        table, cmap = font["glyf"], font.getBestCmap()
        for name in {n for c, n in cmap.items() if is_han(chr(c))}:
            if table[name].numberOfContours > 0:
                cut_glyph(table[name], table)
    path = OUT / f"{weight}.tmp.ttf"
    font.save(path)
    return path


def write_slice(job):
    path, codes, target = job
    font = TTFont(path)
    keep(font, codes)
    font.flavor = "woff2"
    font.save(target)
    return target.stat().st_size


def main(source):
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob("*.woff2"):
        old.unlink()
    used, gb, marks = charsets()
    everything = [ord(c) for c in used[400] | used[700] | gb]
    han = sorted(ord(c) for c in gb | {c for c in used[400] if is_han(c)})
    css = ["/* 由 build_lsg_han.py 生成，不要手改 */"]
    face = '@font-face {{ font-family: "LSG Han"; font-weight: {}; font-display: swap; src: url("han/{}") format("woff2"); unicode-range: {}; }}'
    jobs = []
    with ProcessPoolExecutor() as pool:
        bases = dict(zip(WEIGHTS, pool.map(base, [(source, w, everything) for w in WEIGHTS])))
        for w, path in bases.items():
            for i in range(0, len(han), SLICE):
                chunk, name = han[i:i + SLICE], f"{w}-{i // SLICE:02d}.woff2"
                jobs.append((path, chunk, OUT / name))
                css.append(face.format(w, name, f"U+{chunk[0]:X}-{chunk[-1]:X}"))
            # declared last, so it wins for every character it holds
            codes = [ord(c) for c in used[w]]
            jobs.append((path, codes, OUT / f"{w}-site.woff2"))
            css.append(face.format(w, f"{w}-site.woff2", ranges(codes)))
        sizes = list(pool.map(write_slice, jobs))
    for path in bases.values():
        path.unlink()
    (HERE / "lsg-han.css").write_text("\n".join(css) + "\n")
    print(len(jobs), "files", sum(sizes) // 1024, "KB total;", {j[2].name: s // 1024 for j, s in zip(jobs, sizes) if "site" in j[2].name}, "KB on a normal visit")


if __name__ == "__main__":
    main(sys.argv[1])
