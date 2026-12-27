#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""High-quality WebP encoder used by uploads.mjs (Pillow).

Usage: python3 webp_encode.py <input> <output.webp> [quality=85] [maxWidth=1200]

- Keeps sharpness: Lanczos downscale only when the image is wider than maxWidth (never upscales).
- Preserves alpha (RGBA) and respects EXIF orientation.
- Animated WebP / GIF inputs are reported as skipped so the original is kept.
- Prints a single JSON line: {"ok": true, "w": .., "h": .., "bytes": .., "quality": 85}
"""
import json
import os
import sys


def main():
    if len(sys.argv) < 3:
        print(json.dumps({"ok": False, "error": "usage"}))
        return 2
    src, dst = sys.argv[1], sys.argv[2]
    quality = int(sys.argv[3]) if len(sys.argv) > 3 else 85
    max_w = int(sys.argv[4]) if len(sys.argv) > 4 else 1200
    try:
        from PIL import Image, ImageOps
    except Exception as e:  # Pillow not installed
        print(json.dumps({"ok": False, "error": "no_pil", "detail": str(e)[:120]}))
        return 3
    try:
        with Image.open(src) as im0:
            if getattr(im0, "is_animated", False) or getattr(im0, "n_frames", 1) > 1:
                print(json.dumps({"ok": False, "error": "animated_skip"}))
                return 4
            try:
                im = ImageOps.exif_transpose(im0)
            except Exception:
                im = im0
            w, h = im.size
            if w <= 0 or h <= 0:
                print(json.dumps({"ok": False, "error": "bad_size"}))
                return 5
            if im.mode in ("P", "PA"):
                im = im.convert("RGBA")
            elif im.mode in ("CMYK", "YCbCr", "LAB", "1", "I", "I;16", "F", "LA"):
                im = im.convert("RGB")
            elif im.mode not in ("RGB", "RGBA"):
                im = im.convert("RGB")
            if w > max_w:
                nh = max(1, round(h * max_w / w))
                im = im.resize((max_w, nh), Image.Resampling.LANCZOS)
            out_w, out_h = im.size
            im.save(dst, "WEBP", quality=quality, method=6)
        size = os.path.getsize(dst)
        print(json.dumps({"ok": True, "w": out_w, "h": out_h, "srcW": w, "srcH": h, "bytes": size, "quality": quality}))
        return 0
    except Exception as e:
        print(json.dumps({"ok": False, "error": "encode_failed", "detail": str(e)[:160]}))
        return 1


if __name__ == "__main__":
    sys.exit(main())
