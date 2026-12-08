from PIL import Image, ImageDraw, ImageFilter
import numpy as np
import os

OUT = r"D:\Documents\code\github\dsh-tree-learning\assets"

def bezier(p0, p1, p2, steps=300):
    pts = []
    for i in range(steps + 1):
        t = i / steps
        u = 1 - t
        pts.append((u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]))
    return pts

def stroke(draw, pts, width, fill):
    # 不用 draw.line：它在 Windows 上按扫描线落笔，斜线上会留下锯齿与缝隙，
    # 改成沿路径密集盖圆，圆本身抗锯齿，叠起来就是一条平滑的带
    r = width / 2
    step = max(0.5, r / 6)
    for i in range(len(pts) - 1):
        x0, y0 = pts[i]
        x1, y1 = pts[i + 1]
        n = max(1, int((((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5) / step))
        for j in range(n + 1):
            f = j / n
            draw.ellipse([x0 + (x1 - x0) * f - r, y0 + (y1 - y0) * f - r, x0 + (x1 - x0) * f + r, y0 + (y1 - y0) * f + r], fill=fill)

def dot(draw, c, r, fill):
    draw.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=fill)

def render(size, simplify=False):
    K = 4 if size >= 128 else 8
    BIG = size * K
    u = BIG / 1024.0

    top = np.array([79, 70, 229], dtype=float)
    bottom = np.array([124, 58, 237], dtype=float)
    yy = np.linspace(0, 1, BIG)[:, None]
    xx = np.linspace(0, 1, BIG)[None, :]
    t = np.clip(yy * 0.72 + xx * 0.28, 0, 1)
    grad = (top[None, None, :] * (1 - t[..., None]) + bottom[None, None, :] * t[..., None]).astype(np.uint8)
    base = Image.fromarray(grad, "RGB").convert("RGBA")

    glow = Image.new("L", (BIG, BIG), 0)
    ImageDraw.Draw(glow).ellipse([-380 * u, -520 * u, 780 * u, 620 * u], fill=70)
    glow = glow.filter(ImageFilter.GaussianBlur(180 * u))
    base = Image.composite(Image.new("RGBA", (BIG, BIG), (255, 255, 255, 255)), base, glow.point(lambda v: int(v * 0.40)))

    mask = Image.new("L", (BIG, BIG), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, BIG - 1, BIG - 1], radius=232 * u, fill=255)
    icon = Image.new("RGBA", (BIG, BIG), (0, 0, 0, 0))
    icon.paste(base, (0, 0), mask)

    tree = Image.new("RGBA", (BIG, BIG), (0, 0, 0, 0))
    d = ImageDraw.Draw(tree)
    W = (255, 255, 255, 255)

    # 小尺寸下笔画与节点都按比例加粗，否则缩到 16px 会糊成一团
    thick = {16: 1.9, 24: 1.75, 32: 1.6, 48: 1.45, 64: 1.3}.get(size, 1.0)
    root = (512 * u, 792 * u)
    kids = [(292 * u, 400 * u), (512 * u, 316 * u), (732 * u, 400 * u)]
    ctls = [(404 * u, 560 * u), (512 * u, 540 * u), (620 * u, 560 * u)]

    for kid, c in zip(kids, ctls):
        stroke(d, bezier(root, c, kid), 40 * u * thick, W)

    dot(d, root, 66 * u * thick, W)
    for kid in kids:
        dot(d, kid, 52 * u * thick, W)

    # 叶点：小尺寸下省掉，省得糊成一片
    if not simplify:
        leaves = [(214 * u, 292 * u), (512 * u, 196 * u), (810 * u, 292 * u)]
        for leaf, kid in zip(leaves, kids):
            stroke(d, [kid, leaf], 26 * u, W)
            dot(d, leaf, 30 * u, W)

    tree = tree.crop(tree.getbbox())
    centered = Image.new("RGBA", (BIG, BIG), (0, 0, 0, 0))
    centered.paste(tree, ((BIG - tree.width) // 2, (BIG - tree.height) // 2), tree)

    shadow = centered.split()[3].filter(ImageFilter.GaussianBlur(26 * u))
    sh = Image.new("RGBA", (BIG, BIG), (24, 12, 64, 0))
    sh.putalpha(shadow.point(lambda v: int(v * 0.34)))
    icon = Image.alpha_composite(icon, sh)
    icon = Image.alpha_composite(icon, centered)
    return icon.resize((size, size), Image.LANCZOS)

os.makedirs(OUT, exist_ok=True)

# 大图保留细节，小图单独渲染并简化，而不是把 1024 硬缩下去
render(1024).save(os.path.join(OUT, "icon-1024.png"))
render(256).save(os.path.join(OUT, "icon.png"))
render(180).save(os.path.join(OUT, "icon-180.png"))

frames = [(16, True), (24, True), (32, True), (48, False), (64, False), (128, False), (256, False)]
base = render(256)
base.save(
    os.path.join(OUT, "icon.ico"),
    format="ICO",
    sizes=[(s, s) for s, _ in frames],
    append_images=[render(s, simp) for s, simp in frames if s != 256],
)
print("ok")
