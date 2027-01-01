#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""High-quality WebP encoder used by uploads.mjs (Pillow).

Usage: python3 webp_encode.py <input> <output.webp> [quality=85] [maxWidth=1200] [maxHeight=0]
                              [wm_type] [wm_text] [wm_logo_path] [wm_opacity] [wm_position] [wm_size] [wm_tone]

- Keeps sharpness: Lanczos downscale only when the image is wider than maxWidth (never upscales).
- Preserves alpha (RGBA) and respects EXIF orientation.
- Animated WebP / GIF inputs are reported as skipped so the original is kept.
- v15.12 photo watermark: wm_type 'text' | 'logo' composites a watermark ONCE onto the freshly
  encoded photo (text: `wm_text`, logo: `wm_logo_path`) with opacity 10~80%, one of 9 grid
  positions (tl/tc/tr/ml/mc/mr/bl/bc/br) and size sm(12%)/md(18%)/lg(26%) of the image width.
  A watermarked WebP carries an XMP marker (`onjo-watermark:v1`) so it is never composited twice.
- v15.13: logo tone `wm_tone` — 'white'(기본, RGB #FFFFFF) | 'gray'(옅은 회색 RGB #D1D5DB) |
  'original'(원본 컬러). The logo's alpha channel is kept (opaque logos get a white background turned
  transparent via luminance). Margins moved up: top/bottom 6.5% of the photo height (min 28px),
  left/right 4.5% of the width (min 20px) — the old 3.5% bottom edge was too close to the floor.
- Prints a single JSON line: {"ok": true, "w": .., "h": .., "bytes": .., "quality": 85, "watermark": true|false}
"""
import io
import json
import os
import struct
import sys

WM_MARKER = b'onjo-watermark:v1'
WM_SIZES = {"sm": 0.12, "md": 0.18, "lg": 0.26}
WM_POSITIONS = ("tl", "tc", "tr", "ml", "mc", "mr", "bl", "bc", "br")
WM_OPACITY_MIN, WM_OPACITY_MAX, WM_OPACITY_DEFAULT = 10, 80, 35
# v15.13: 로고 모노크롬 톤 — 흰색(기본) / 옅은 회색 / 원본 컬러 그대로
WM_TONES = ("white", "gray", "original")
WM_TONE_RGB = {"white": (255, 255, 255), "gray": (209, 213, 219)}  # #FFFFFF / #D1D5DB
# v15.13: 여백 상향 — 위·아래 사진 높이의 6.5%(최소 28px), 좌·우 사진 가로의 4.5%(최소 20px)
WM_MARGIN_Y_RATIO, WM_MARGIN_Y_MIN = 0.065, 28
WM_MARGIN_X_RATIO, WM_MARGIN_X_MIN = 0.045, 20


def watermark_font():
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.environ.get("ONJO_WATERMARK_FONT", ""),
        os.path.join(here, "fonts", "Pretendard-Bold.ttf"),
        "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf",
        "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/nanum/NanumGothic.ttf",
    ]
    for p in candidates:
        if p and os.path.isfile(p):
            return p
    return ""


def add_marker_chunk(webp_bytes):
    """Attach a small XMP chunk carrying the watermark marker (RIFF-safe, no re-encode)."""
    if WM_MARKER in webp_bytes:
        return webp_bytes
    xmp = (
        '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
        '<rdf:Description xmlns:onjo="https://onjo.kr/ns/watermark/1.0/" onjo:watermark="onjo-watermark:v1"/>'
        '</rdf:RDF></x:xmpmeta>'
    ).encode("utf-8")
    chunk = b"XMP " + struct.pack("<I", len(xmp)) + xmp
    if len(xmp) % 2:
        chunk += b"\x00"
    out = bytearray(webp_bytes)
    try:
        size = struct.unpack("<I", out[4:8])[0]
        out[4:8] = struct.pack("<I", size + len(chunk))
        out += chunk
        return bytes(out)
    except Exception:
        return webp_bytes


def _wm_margins(W, H):
    """v15.13: 워터마크 기본 여백 — 위·아래 6.5%(최소 28px), 좌·우 4.5%(최소 20px)."""
    mx = max(WM_MARGIN_X_MIN, int(round(W * WM_MARGIN_X_RATIO)))
    my = max(WM_MARGIN_Y_MIN, int(round(H * WM_MARGIN_Y_RATIO)))
    return mx, my


def _wm_xy(W, H, w, h, pos, margin_x, margin_y):
    p = str(pos or "br").strip().lower()
    if p not in WM_POSITIONS:
        p = "br"
    row, col = p[0], p[1]
    x = margin_x if col == "l" else ((W - w) // 2 if col == "c" else W - margin_x - w)
    y = margin_y if row == "t" else ((H - h) // 2 if row == "m" else H - margin_y - h)
    x = max(0, min(max(0, W - w), x))
    y = max(0, min(max(0, H - h), y))
    return int(x), int(y)


def _tone_logo(logo, tone):
    """v15.13: 로고 RGB를 흰색/옅은 회색 단색으로 바꾼다(알파 유지). 'original' 은 그대로."""
    from PIL import Image

    tone = str(tone or "white").strip().lower()
    if tone not in WM_TONES:
        tone = "white"
    if tone == "original":
        return logo
    _r, _g, _b, a = logo.split()
    # 투명 배경이 아닌 로고(흰 배경 JPEG 등)는 흰 배경을 투명으로 — 어두운 부분이 진하게 남는다
    if a.getextrema()[0] >= 250:
        lum = logo.convert("L")
        a = Image.eval(lum, lambda v: 255 - v)
    tr, tg, tb = WM_TONE_RGB[tone]
    return Image.merge("RGBA", (
        Image.new("L", logo.size, tr),
        Image.new("L", logo.size, tg),
        Image.new("L", logo.size, tb),
        a,
    ))


def apply_watermark(im, wm_type, wm_text, wm_logo, wm_opacity, wm_position, wm_size, wm_tone="white"):
    """Composite the watermark onto `im` (returns (image, applied_bool))."""
    from PIL import Image, ImageDraw, ImageFont, ImageOps

    wm_type = str(wm_type or "").strip().lower()
    if wm_type not in ("text", "logo"):
        return im, False
    try:
        opacity = int(str(wm_opacity or WM_OPACITY_DEFAULT).strip())
    except Exception:
        opacity = WM_OPACITY_DEFAULT
    opacity = max(WM_OPACITY_MIN, min(WM_OPACITY_MAX, opacity))
    alpha_pct = opacity / 100.0
    alpha_byte = max(0, min(255, int(round(255 * alpha_pct))))
    ratio = WM_SIZES.get(str(wm_size or "md").strip().lower(), WM_SIZES["md"])
    W, H = im.size
    target_w = max(1, int(round(W * ratio)))
    margin_x, margin_y = _wm_margins(W, H)
    orig_mode = im.mode
    base = im.convert("RGBA")

    if wm_type == "text":
        text = str(wm_text or "").strip()
        if not text:
            return im, False
        font_path = watermark_font()
        if not font_path:
            return im, False
        try:
            ref = ImageFont.truetype(font_path, 100)
            rb = ref.getbbox(text)
            ref_w = max(1, int(rb[2] - rb[0]))
            size = max(8, int(round(100.0 * target_w / ref_w)))
            font = ImageFont.truetype(font_path, size)
            bbox = font.getbbox(text)
            tw, th = max(1, int(bbox[2] - bbox[0])), max(1, int(bbox[3] - bbox[1]))
        except Exception:
            return im, False
        x, y = _wm_xy(W, H, tw, th, wm_position, margin_x, margin_y)
        layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
        ImageDraw.Draw(layer).text(
            (x - int(bbox[0]), y - int(bbox[1])), text, font=font, fill=(255, 255, 255, alpha_byte)
        )
    else:  # logo
        logo_path = str(wm_logo or "").strip()
        if not logo_path or logo_path == "-" or not os.path.isfile(logo_path):
            return im, False
        try:
            with Image.open(logo_path) as lm0:
                logo = ImageOps.exif_transpose(lm0).convert("RGBA")
                lw, lh = logo.size
                if lw <= 0 or lh <= 0:
                    return im, False
                # Watermark logo width is the chosen % of the photo width (never scale beyond 3x).
                new_w = max(1, int(round(target_w)))
                if new_w > lw * 3:
                    new_w = lw * 3
                new_h = max(1, int(round(lh * new_w / lw)))
                if (new_w, new_h) != (lw, lh):
                    logo = logo.resize((new_w, new_h), Image.Resampling.LANCZOS)
                logo = _tone_logo(logo, wm_tone)
                r, g, b, a = logo.split()
                a = a.point(lambda v: int(v * alpha_pct))
                logo.putalpha(a)
        except Exception:
            return im, False
        tw, th = logo.size
        x, y = _wm_xy(W, H, tw, th, wm_position, margin_x, margin_y)
        layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
        layer.alpha_composite(logo, (x, y))

    out = Image.alpha_composite(base, layer)
    if orig_mode not in ("RGBA", "LA", "PA"):
        out = out.convert("RGB")
    return out, True


def main():
    if len(sys.argv) < 3:
        print(json.dumps({"ok": False, "error": "usage"}))
        return 2
    src, dst = sys.argv[1], sys.argv[2]
    quality = int(sys.argv[3]) if len(sys.argv) > 3 else 85
    max_w = int(sys.argv[4]) if len(sys.argv) > 4 else 1200
    max_h = int(sys.argv[5]) if len(sys.argv) > 5 else 0
    article = max_h > 0
    wm_type = sys.argv[6].strip().lower() if len(sys.argv) > 6 else ""
    wm_text = sys.argv[7] if len(sys.argv) > 7 else ""
    wm_logo = sys.argv[8] if len(sys.argv) > 8 else ""
    wm_opacity = sys.argv[9] if len(sys.argv) > 9 else ""
    wm_position = sys.argv[10] if len(sys.argv) > 10 else ""
    wm_size = sys.argv[11] if len(sys.argv) > 11 else ""
    wm_tone = sys.argv[12] if len(sys.argv) > 12 else ""
    try:
        from PIL import Image, ImageOps, ImageFilter
    except Exception as e:  # Pillow not installed
        print(json.dumps({"ok": False, "error": "no_pil", "detail": str(e)[:120]}))
        return 3
    try:
        with open(src, "rb") as fh:
            input_bytes = fh.read()
        already_marked = WM_MARKER in input_bytes
        want_wm = wm_type in ("text", "logo") and not already_marked
        wm_done = False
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
            scale = min(1.0, max_w / w, max_h / h if max_h else 1.0)
            if not want_wm and article and im0.format == "WEBP" and scale == 1.0 and im.size == im0.size and im0.getexif().get(274, 1) == 1:
                with open(src, "rb") as original:
                    original_bytes = original.read()
                baseline_buf = io.BytesIO()
                im.save(baseline_buf, "WEBP", quality=quality, method=6)
                baseline_bytes = baseline_buf.getvalue()
                with open(dst, "wb") as target:
                    chosen = original_bytes if len(original_bytes) <= len(baseline_bytes) else baseline_bytes
                    if already_marked:
                        chosen = add_marker_chunk(chosen)
                    target.write(chosen)
            else:
                if scale < 1:
                    im = im.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.Resampling.LANCZOS)
                if want_wm:
                    im, wm_done = apply_watermark(im, wm_type, wm_text, wm_logo, wm_opacity, wm_position, wm_size, wm_tone)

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
                        enhanced.save(buf, "WEBP", quality=quality - delta, method=6)
                        candidate = buf.getvalue()
                    if len(candidate) <= len(baseline):
                        result = candidate
                if wm_done or already_marked:
                    result = add_marker_chunk(result)
                with open(dst, "wb") as target:
                    target.write(result)
            out_w, out_h = im.size
        size = os.path.getsize(dst)
        print(json.dumps({"ok": True, "w": out_w, "h": out_h, "srcW": w, "srcH": h, "bytes": size, "quality": quality, "watermark": wm_done, "watermark_skipped": already_marked}))
        return 0
    except Exception as e:
        print(json.dumps({"ok": False, "error": "encode_failed", "detail": str(e)[:160]}))
        return 1


if __name__ == "__main__":
    sys.exit(main())
