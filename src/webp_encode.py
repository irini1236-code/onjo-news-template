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
    max_h = int(sys.argv[5]) if len(sys.argv) > 5 else 0
    article = max_h > 0
    try:
        from PIL import Image, ImageOps, ImageFilter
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
            # Article photographs: 800x1000, no upscale, no repeated sharpening.
            import io
            scale = min(1.0, max_w / w, max_h / h if max_h else 1.0)
            if article and im0.format == "WEBP" and scale == 1.0 and im.size == im0.size and im0.getexif().get(274, 1) == 1:
                with open(src, "rb") as original:
                    original_bytes = original.read()
                baseline_buf = io.BytesIO()
                im.save(baseline_buf, "WEBP", quality=quality, method=6)
                baseline_bytes = baseline_buf.getvalue()
                with open(dst, "wb") as target:
                    target.write(original_bytes if len(original_bytes) <= len(baseline_bytes) else baseline_bytes)
            else:
                if scale < 1:
                    im = im.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.Resampling.LANCZOS)
                def encoded(image):
                    buf = io.BytesIO()
                    image.save(buf, "WEBP", quality=quality, method=6)
                    return buf.getvalue()
                baseline = encoded(im)
                result = baseline
                # Small natural edge correction only; never increase stored bytes.
                if article and scale < 1 and im.mode == "RGB":
                    enhanced = im.filter(ImageFilter.UnsharpMask(radius=0.6, percent=22, threshold=4))
                    candidate = encoded(enhanced)
                    for delta in (1, 2):
                        if len(candidate) <= len(baseline) or quality - delta < 30:
                            break
                        buf = io.BytesIO()
                        enhanced.save(buf, "WEBP", quality=quality-delta, method=6)
                        candidate = buf.getvalue()
                    if len(candidate) <= len(baseline):
                        result = candidate
                with open(dst, "wb") as target:
                    target.write(result)
            out_w, out_h = im.size
        size = os.path.getsize(dst)
        print(json.dumps({"ok": True, "w": out_w, "h": out_h, "srcW": w, "srcH": h, "bytes": size, "quality": quality}))
        return 0
    except Exception as e:
        print(json.dumps({"ok": False, "error": "encode_failed", "detail": str(e)[:160]}))
        return 1


if __name__ == "__main__":
    sys.exit(main())
