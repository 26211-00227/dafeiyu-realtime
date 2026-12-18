"""嘴型贴片：把变体图的嘴部对齐贴回原图，产出三种状态的整图（用于前端切层）。

做法：
- 原图嘴部框固定（人工看过图，970×1085 一带）
- 变体图构图会变，靠 HSV 阈值（粉红、中等明度）在“下半脸”区域找嘴唇包围盒
- 按包围盒把变体嘴唇缩放贴到原图嘴位，边缘羽化
"""
from __future__ import annotations

import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

BASE = os.environ.get("AVATAR_SOURCE")
# 原图嘴部框（含上下唇），手工确认过
BASE_MOUTH = (758, 1078, 992, 1212)


def lips_bbox_hsv(img: Image.Image, region: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
    x0, y0, x1, y1 = region
    crop = img.crop(region).convert("HSV")
    h, s, v = (np.asarray(crop)[:, :, i].astype(np.int16) for i in range(3))
    mask = (s > 70) & (v > 55) & ((h < 30) | (h > 225))
    ys, xs = np.where(mask)
    if len(xs) < 50:
        raise RuntimeError(f"变体图没检测到嘴唇（{len(xs)} px）")
    px0, px1 = np.percentile(xs, [1, 99]).astype(int)
    py0, py1 = np.percentile(ys, [1, 99]).astype(int)
    return x0 + int(px0), y0 + int(py0), x0 + int(px1), y0 + int(py1)


def feather(size: tuple[int, int], radius: int) -> Image.Image:
    w, h = size
    m = Image.new("L", (w, h), 0)
    ImageDraw.Draw(m).ellipse((radius, radius, w - radius, h - radius), fill=255)
    return m.filter(ImageFilter.GaussianBlur(radius * 0.7))


def composite(variant_path: str, out_path: str, pad: float = 0.30,
              region=(int(1728 * 0.34), int(2304 * 0.36), int(1728 * 0.66), int(2304 * 0.54))) -> dict:
    if not BASE:
        raise RuntimeError("Set AVATAR_SOURCE to the original 1728x2304 portrait.")
    base = Image.open(BASE).convert("RGB")
    var = Image.open(variant_path).convert("RGB")

    vx0, vy0, vx1, vy1 = lips_bbox_hsv(var, region)
    bw, bh = BASE_MOUTH[2] - BASE_MOUTH[0], BASE_MOUTH[3] - BASE_MOUTH[1]
    vw, vh = vx1 - vx0, vy1 - vy0

    # 变体裁一块带外扩的嘴部
    vbox = (vx0 - int(vw * pad), vy0 - int(vh * (pad + 0.2)),
            vx1 + int(vw * pad), vy1 + int(vh * (pad + 0.2)))
    patch = var.crop(vbox).resize((bw, bh), Image.LANCZOS)

    comp = base.copy()
    mask = feather(patch.size, radius=int(min(patch.size) * 0.10))
    comp.paste(patch, (BASE_MOUTH[0], BASE_MOUTH[1]), mask)

    comp.save(out_path, quality=92)
    # 网页用的缩小版
    small = comp.resize((int(comp.width * 0.5), int(comp.height * 0.5)), Image.LANCZOS)
    web = out_path.replace(".png", "_web.jpg")
    small.save(web, quality=86, optimize=True)
    return {
        "variant": variant_path,
        "variant_lips": [vx0, vy0, vx1, vy1],
        "base_mouth": list(BASE_MOUTH),
        "composite": out_path,
        "web": web,
    }


if __name__ == "__main__":
    var = sys.argv[1]
    out = sys.argv[2]
    print(json.dumps(composite(var, out), ensure_ascii=False))