"""半自动拆层（方案C）：从单张立绘里切出「头部」「左右发梢」三块，带羽化 alpha。
不做精细抠图，只做「可小幅旋转/摆动」的软边贴片——够做点头、呼吸、发梢晃。
输出到 web/assets/layers/，同时生成 layers.json 记录各层在整图中的归一化位置。
"""
from __future__ import annotations

import json
import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
SRC = os.environ.get("AVATAR_SOURCE") or str(ROOT / "web" / "assets" / "avatar.jpg")
OUT_DIR = str(ROOT / "web" / "assets" / "layers")

# 归一化区域（相对整图）
REGIONS = {
    "head": {"box": (0.16, 0.015, 0.84, 0.535), "feather": 0.18, "anchor": (0.5, 0.50)},
    "hair_l": {"box": (0.08, 0.30, 0.32, 0.92), "feather": 0.28, "anchor": (0.32, 0.34)},
    "hair_r": {"box": (0.68, 0.30, 0.92, 0.92), "feather": 0.28, "anchor": (0.68, 0.34)},
}


def feathered_mask(size: tuple[int, int], feather: float, kind: str) -> Image.Image:
    w, h = size
    m = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(m)
    if kind == "head":
        # 椭圆，边缘羽化
        inset = int(min(w, h) * 0.04)
        d.ellipse((inset, inset, w - inset, h - inset), fill=255)
        blur = max(6, int(min(w, h) * feather))
        m = m.filter(ImageFilter.GaussianBlur(blur))
    else:
        # 发梢：靠内侧软、靠外侧不裁
        d.rectangle((0, 0, w, h), fill=255)
        # 内侧（朝脸的一侧）渐隐
        grad = Image.new("L", (w, h), 255)
        gp = grad.load()
        inner_w = int(w * 0.55)
        for x in range(inner_w):
            # hair_l 内侧在右，hair_r 内侧在左
            ratio = x / max(1, inner_w)
            v = int(255 * (ratio ** 1.4))
            for y in range(h):
                gp[x, y] = v
        if kind == "hair_r":
            grad = grad.transpose(Image.FLIP_LEFT_RIGHT)
        # 上下端也软一点
        top = Image.new("L", (w, h), 255)
        td = ImageDraw.Draw(top)
        td.rectangle((0, 0, w, int(h * 0.06)), fill=0)
        td.rectangle((0, int(h * 0.94), w, h), fill=0)
        top = top.filter(ImageFilter.GaussianBlur(max(4, int(h * 0.03))))
        m = Image.composite(m, Image.new("L", (w, h), 0), grad)
        m = Image.composite(m, Image.new("L", (w, h), 0), top)
    return m


def main() -> int:
    os.makedirs(OUT_DIR, exist_ok=True)
    im = Image.open(SRC).convert("RGBA")
    # 与网页版立绘同尺寸（864 宽），避免贴片过大
    target_w = 864
    scale = target_w / im.width
    im = im.resize((target_w, int(im.height * scale)), Image.LANCZOS)
    W, H = im.size
    meta = {"source": os.path.basename(SRC), "size": [W, H], "layers": {}}

    for name, cfg in REGIONS.items():
        x0, y0, x1, y1 = cfg["box"]
        box = (int(x0 * W), int(y0 * H), int(x1 * W), int(y1 * H))
        patch = im.crop(box)
        mask = feathered_mask(patch.size, cfg["feather"], name)
        patch.putalpha(mask)
        path = os.path.join(OUT_DIR, f"{name}.webp")
        patch.save(path, quality=92, method=4)
        meta["layers"][name] = {
            "file": f"layers/{name}.webp",
            "box": list(box),
            "norm": {"x": box[0] / W, "y": box[1] / H, "w": (box[2] - box[0]) / W, "h": (box[3] - box[1]) / H},
            "anchor": list(cfg["anchor"]),
            "size": list(patch.size),
            "bytes": os.path.getsize(path),
        }
        print(f"{name}: {patch.size} {os.path.getsize(path)//1024}KB")

    with open(os.path.join(OUT_DIR, "layers.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
    print("layers.json 已写入")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())