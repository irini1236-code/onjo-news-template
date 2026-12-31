#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v14.47 ✂ 대표 이미지 자르기 E2E — 서버(127.0.0.1:3100, demo tenant 온조데일리)가 떠 있는 상태에서 실행.
  · ‘대표 이미지’ 미리보기 아래 ‘✂ 자르기’ 버튼 → 모달(위·아래·왼쪽·오른쪽 % · 프리셋 · 실시간 미리보기)
  · 자르기 적용 → /admin/image-crop 업로드 → 대표 이미지 미리보기·URL 즉시 갱신 → 저장 → 공개 기사에 잘린 크기 반영
  · 이미지가 없을 때 안내 · 시험 기사는 삭제
"""
import json
import os
import re
import struct
import sys
import urllib.request
import zlib

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INST_PATH = os.path.join(ROOT, "data/tenants/onjodaily/instance.json")
SHOTS = "/workspace/scratch/shots/e2e"
TMP = "/workspace/scratch/crop_e2e"
PORT = os.environ.get("PORT", "3100")
API = "http://127.0.0.1:%s" % PORT
BASE = "http://onjodaily.kr:%s" % PORT
os.makedirs(SHOTS, exist_ok=True)
os.makedirs(TMP, exist_ok=True)

inst = json.load(open(INST_PATH, encoding="utf-8"))
ADMIN_ID = inst["admin"]["username"]
ADMIN_PW = inst["admin"]["password"]

TITLE = "자르기 E2E 시험 기사"
RESULTS = []


def check(name, cond, detail=""):
    ok = bool(cond)
    RESULTS.append((name, ok, detail))
    print(("PASS  " if ok else "FAIL  ") + name + (("  :: " + str(detail)[:1200]) if (detail != "" and not ok) else ""), flush=True)
    return ok


def section(title):
    print("\n=== " + title + " ===", flush=True)


def flash_text(pg):
    loc = pg.locator(".adm-flash")
    return loc.first.inner_text().strip() if loc.count() else ""


def make_png(path_, size, top_color, bottom_color):
    w, h = size
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        color = top_color if y < h // 2 else bottom_color
        for x in range(w):
            raw.extend(color)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    with open(path_, "wb") as f:
        f.write(png)
    return path_


def crop_dims(pg):
    return (pg.locator("[data-crop-dims]").inner_text() or "").strip()


def run(browser):
    src_png = make_png(os.path.join(TMP, "crop-source.png"), (400, 300), (220, 60, 60), (40, 80, 200))

    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR", device_scale_factor=1)
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("dialog", lambda d: d.accept())

    section("관리자 로그인")
    pg.goto(BASE + "/admin/login", wait_until="networkidle")
    pg.fill("input[name=username]", ADMIN_ID)
    pg.fill("input[name=password]", ADMIN_PW)
    pg.click("form.adm-login-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("관리자 로그인 → /admin", "/admin" in pg.url, pg.url)

    section("새 기사 화면 — ‘✂ 자르기’ 버튼 · 이미지 없을 때 안내")
    pg.goto(BASE + "/admin/articles/new", wait_until="networkidle")
    btn = pg.locator("#imageCard [data-crop-open]")
    check("대표 이미지 미리보기 아래 ‘✂ 자르기’ 버튼", btn.count() == 1 and "자르기" in btn.inner_text(), btn.inner_text() if btn.count() else "")
    check("버튼이 #imgPreview 아래에 위치", pg.evaluate("""() => { const r = document.querySelector('#imageCard [data-crop-open]').getBoundingClientRect(); const p = document.querySelector('#imageCard #imgPreview').getBoundingClientRect(); return r.top >= p.bottom - 1; }"""))
    btn.click()
    pg.wait_for_selector("#cropModal[open]", timeout=5000)
    msg = pg.locator("#cropModal [data-crop-msg]")
    check("이미지 없이 클릭 → 모달 열림 · ‘먼저 대표 이미지…’ 안내", msg.is_visible() and "먼저 대표 이미지" in msg.inner_text(), msg.inner_text() if msg.count() else "")
    pg.locator("#cropModal [data-crop-close]").first.click()
    check("취소 → 모달 닫힘", not pg.locator("#cropModal").evaluate("d => d.open"))

    section("이미지 업로드 후 자르기 — 실시간 미리보기 · 프리셋 · 적용")
    pg.set_input_files('#editorForm input[type="file"][name="image"]', src_png)
    pg.wait_for_timeout(300)
    btn.click()
    pg.wait_for_selector("#cropModal[open]", timeout=5000)
    pg.wait_for_function("document.querySelector('[data-crop-dims]').textContent.includes('400×300')", timeout=5000)
    check("모달: 원본 400×300 미리보기", "400×300" in crop_dims(pg), crop_dims(pg))
    check("위·아래·왼쪽·오른쪽 조절칸(범위+숫자) 4개씩", pg.locator("#cropModal [data-crop-range]").count() == 4 and pg.locator("#cropModal [data-crop-num]").count() == 4)

    pg.click('#cropModal [data-crop-preset="tb15"]')
    check("프리셋 ‘위·아래 15%’ → 400×210", crop_dims(pg).startswith("400×210"), crop_dims(pg))
    pg.fill('#cropModal [data-crop-num="left"]', "10")
    pg.fill('#cropModal [data-crop-num="right"]', "10")
    pg.wait_for_timeout(150)
    check("왼쪽 10% · 오른쪽 10% 입력 → 320×210 실시간 반영", crop_dims(pg).startswith("320×210"), crop_dims(pg))
    check("슬라이더·숫자 동기화", pg.input_value('#cropModal [data-crop-range="left"]') == "10" and pg.input_value('#cropModal [data-crop-range="right"]') == "10")
    pg.click('#cropModal [data-crop-preset="reset"]')
    check("‘초기화’ → 400×300", crop_dims(pg).startswith("400×300"), crop_dims(pg))
    pg.click('#cropModal [data-crop-preset="tb15"]')
    pg.fill('#cropModal [data-crop-num="left"]', "10")
    pg.fill('#cropModal [data-crop-num="right"]', "10")
    pg.wait_for_timeout(150)
    pg.screenshot(path=os.path.join(SHOTS, "crop_modal_local.png"))

    pg.click("#cropModal [data-crop-apply]")
    pg.wait_for_function("!document.querySelector('#cropModal').open", timeout=10000)
    url_now = pg.input_value('#editorForm [name="image_url"]')
    prev_src = pg.locator("#imgPreview img").get_attribute("src") or ""
    check("‘자르기 적용’ → 모달 닫힘 · image_url 새 주소 · 미리보기 갱신", (url_now.startswith("/uploads/") or url_now.startswith("http")) and prev_src == url_now, (url_now, prev_src))
    check("적용 안내 메시지", "잘라 낸 이미지" in (pg.locator("#admToast").inner_text() if pg.locator("#admToast").count() else ""), pg.locator("#admToast").inner_text() if pg.locator("#admToast").count() else "")
    check("파일 입력은 비워짐(저장 시 새 URL 사용)", pg.evaluate("""() => { const f = document.querySelector('#editorForm input[type="file"][name="image"]'); return !f || !f.files || f.files.length === 0; }"""))

    section("저장 → 공개 기사에 잘린 이미지(320×210)")
    pg.fill('#editorForm input[name="title"]', TITLE)
    pg.fill('#editorForm textarea[name="body"]', "자르기 기능을 시험하기 위한 임시 기사입니다.\n\n잘린 대표 이미지가 공개 기사에 반영되는지 확인합니다.")
    pg.click(".editor-actions button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("기사 저장 → 즉시출력", "기사가 출력되었습니다" in flash_text(pg), flash_text(pg))
    pg.goto(BASE + "/admin/articles?q=" + urllib.request.quote(TITLE), wait_until="networkidle")
    href = pg.locator(".articles-table a.td-article-title").first.get_attribute("href") or ""
    m = re.search(r"/admin/articles/(\d+)/edit", href)
    aid = int(m.group(1)) if m else 0
    check("저장된 기사 번호 확인", aid > 0, href)

    pg.goto(BASE + "/article/%d" % aid, wait_until="networkidle")
    og_img = pg.locator('meta[property="og:image"]').first.get_attribute("content") if pg.locator('meta[property="og:image"]').count() else ""
    dims = pg.evaluate("""(u) => new Promise(res => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => res([0, 0]); im.src = u; })""", url_now)
    check("공개 기사 og:image = 자른 이미지 주소", url_now.replace("/uploads/", "") in (og_img or ""), (og_img, url_now))
    check("자른 이미지 실제 크기 320×210 (JPEG/WebP 저장)", dims == [320, 210], dims)

    section("정리 — 시험 기사 삭제")
    pg.goto(BASE + "/admin/articles/%d/edit" % aid, wait_until="networkidle")
    pg.click("form.editor-delete button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("시험 기사 삭제", "삭제했습니다" in flash_text(pg), flash_text(pg))

    check("관리자 페이지 JS 오류 없음", len(errors) == 0, errors[:3])
    ctx.close()


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(args=[
            "--no-sandbox",
            "--host-resolver-rules=MAP onjodaily.kr 127.0.0.1, MAP www.onjodaily.kr 127.0.0.1",
            "--force-device-scale-factor=1",
        ])
        try:
            run(browser)
        finally:
            browser.close()
    passed = sum(1 for _, ok, _ in RESULTS if ok)
    failed = [(n, d) for n, ok, d in RESULTS if not ok]
    print("\n==================================================")
    print("IMAGE CROP E2E RESULT: %d passed, %d failed, %d total" % (passed, len(failed), len(RESULTS)))
    for n, d in failed:
        print("  FAILED:", n, "::", str(d)[:200])
    sys.exit(1 if failed else 0)
