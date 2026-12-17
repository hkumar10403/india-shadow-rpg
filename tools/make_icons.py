"""Generate PWA icons for 1905: Shadow Over British India (offline, no external assets)."""
from PIL import Image, ImageDraw, ImageFont
import os

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "icons")
os.makedirs(OUT, exist_ok=True)


def make(size, path):
    s = size / 512.0
    img = Image.new("RGBA", (size, size), (26, 18, 11, 255))
    d = ImageDraw.Draw(img)
    cx = cy = size // 2
    r = int(230 * s)
    for col, rr in [
        ((110, 74, 18, 255), r),
        ((184, 134, 45, 255), int(214 * s)),
        ((244, 217, 139, 255), int(200 * s)),
        ((184, 134, 45, 255), int(186 * s)),
    ]:
        d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=col)
    inner = int(170 * s)
    d.ellipse([cx - inner, cy - inner, cx + inner, cy + inner], fill=(26, 18, 11, 255))
    # shadow figure silhouette
    pts = [(256, 120), (216, 190), (206, 260), (226, 320), (206, 350), (214, 392),
           (298, 392), (306, 350), (286, 320), (306, 260), (296, 190)]
    pts = [(int(x * s), int(y * s)) for x, y in pts]
    d.polygon(pts, fill=(232, 217, 181, 235))
    head = int(26 * s)
    d.ellipse([cx - head, cy - int(120 * s), cx + head, cy - int(68 * s)], fill=(244, 217, 139, 255))
    try:
        f = ImageFont.truetype("arial.ttf", int(52 * s))
    except Exception:
        f = ImageFont.load_default()
    d.text((cx, int(438 * s)), "1905", font=f, fill=(244, 217, 139, 255), anchor="mm")
    img.save(path)
    print("wrote", path, size)


make(192, os.path.join(OUT, "icon-192.png"))
make(512, os.path.join(OUT, "icon-512.png"))