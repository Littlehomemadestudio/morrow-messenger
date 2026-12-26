from PIL import Image, ImageDraw
from pathlib import Path
import math

ROOT = Path(__file__).resolve().parents[1]
RES = ROOT / "android/app/src/main/res"

def bezier(p0, p1, p2, p3, count=36):
    points = []
    for i in range(count + 1):
        t = i / count
        u = 1 - t
        x = u**3*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t**3*p3[0]
        y = u**3*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t**3*p3[1]
        points.append((x, y))
    return points

def leaf(draw, start, c1, tip, c2, fill, outline, width=4):
    a = bezier(start, (start[0]-8,start[1]-25), (tip[0]-18,tip[1]+4), tip)
    b = bezier(tip, (tip[0]-10,tip[1]-18), (c2[0],c2[1]), start)
    points = a + b
    draw.polygon(points, fill=fill)
    draw.line(points + [points[0]], fill=outline, width=width, joint="curve")

def draw_glyph(size):
    scale = size / 432
    im = Image.new("RGBA", (size, size), (0,0,0,0))
    d = ImageDraw.Draw(im)
    def pt(x,y): return (round(x*scale),round(y*scale))
    def path(coords, color, width):
        pts = [pt(x,y) for x,y in coords]
        d.line(pts, fill=color, width=max(1,round(width*scale)), joint="curve")
    # Quiet sprout mark with a single rising stem and four leaves.
    stem = bezier((219,338),(207,278),(221,211),(232,111),58)
    path(stem, (83,119,91,255), 13)
    # Left lower leaf
    p0=pt(218,260); p1=pt(142,256); p2=pt(109,218); p3=pt(112,160)
    upper=bezier((218,260),(168,247),(128,219),(112,160),32)
    lower=bezier((112,160),(123,218),(160,256),(218,260),32)
    d.polygon(upper+lower, fill=(126,159,131,255))
    d.line(upper+lower+[upper[0]], fill=(97,133,103,255), width=max(1,round(4*scale)), joint="curve")
    # Right upper leaf
    upper=bezier((227,199),(229,137),(267,100),(329,94),34)
    lower=bezier((329,94),(321,154),(286,192),(227,199),34)
    d.polygon(upper+lower, fill=(151,183,149,255))
    d.line(upper+lower+[upper[0]], fill=(112,151,117,255), width=max(1,round(4*scale)), joint="curve")
    # Left upper leaf
    upper=bezier((229,225),(183,212),(160,181),(157,137),30)
    lower=bezier((157,137),(194,146),(220,176),(229,225),30)
    d.polygon(upper+lower, fill=(172,196,166,255))
    d.line(upper+lower+[upper[0]], fill=(126,159,131,255), width=max(1,round(4*scale)), joint="curve")
    # Subtle vein lines
    path(bezier((218,260),(178,231),(151,202),(130,174),24), (218,232,212,190), 3)
    path(bezier((229,225),(265,178),(293,137),(316,111),24), (229,241,222,190), 3)
    # Small grounding curve
    d.arc((pt(184,316)[0],pt(184,316)[1],pt(258,350)[0],pt(258,350)[1]), start=5, end=175, fill=(128,158,130,130), width=max(1,round(3*scale)))
    return im

def rounded_icon(size):
    bg=(232,240,231,255)
    im=Image.new("RGBA",(size,size),(0,0,0,0))
    # full-bleed for launcher mask, Android applies its own adaptive mask in modern APIs
    im.paste(bg,(0,0,size,size))
    glyph=draw_glyph(size)
    # Keep a generous 20% inset on legacy launcher icons.
    glyph=glyph.resize((round(size*.72),round(size*.72)),Image.Resampling.LANCZOS)
    im.alpha_composite(glyph,((size-glyph.width)//2,(size-glyph.height)//2))
    return im

for density, size in [("mdpi",48),("hdpi",72),("xhdpi",96),("xxhdpi",144),("xxxhdpi",192)]:
    folder=RES/f"mipmap-{density}"
    folder.mkdir(parents=True,exist_ok=True)
    draw_glyph(size).save(folder/"ic_launcher_foreground.png")
    icon=rounded_icon(size)
    icon.save(folder/"ic_launcher.png")
    icon.save(folder/"ic_launcher_round.png")

print("Morrow launcher icons generated for five Android densities.")
