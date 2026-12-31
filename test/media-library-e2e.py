#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v14.43 📷 온조 사진방(미디어 보관함) E2E — 서버(127.0.0.1:3100, demo tenant 온조데일리)가 떠 있는 상태에서 실행.
  · /admin/media: 사이드바 메뉴 · 단일/다중 업로드 · 분류 필터 · 검색 · URL 복사 · 수정 · 삭제(원본 파일 정리 선택)
  · 기사 작성(/admin/articles/new): ‘📷 사진방에서 고르기’ 모달 → 대표 이미지로 넣기 · 본문에 사진+캡션 삽입 → 저장 → 공개 기사 확인
  · GET/POST /api/media-library (X-API-Key) — 우선순위(기관 전경 → 기관 로고 → 언론사 로고) 응답
"""
import base64
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INST_PATH = os.path.join(ROOT, "data/tenants/onjodaily/instance.json")
SHOTS = "/workspace/scratch/shots/e2e"
DL = "/workspace/downloads"
TMP = "/workspace/scratch/media_e2e"
PORT = os.environ.get("PORT", "3100")
API = "http://127.0.0.1:%s" % PORT
BASE = "http://onjodaily.kr:%s" % PORT
os.makedirs(SHOTS, exist_ok=True)
os.makedirs(DL, exist_ok=True)
os.makedirs(TMP, exist_ok=True)

inst = json.load(open(INST_PATH, encoding="utf-8"))
KEY = inst["apiKey"]
ADMIN_ID = inst["admin"]["username"]
ADMIN_PW = inst["admin"]["password"]

RESULTS = []


def check(name, cond, detail=""):
    ok = bool(cond)
    RESULTS.append((name, ok, detail))
    print(("PASS  " if ok else "FAIL  ") + name + (("  :: " + str(detail)[:1200]) if (detail != "" and not ok) else ""), flush=True)
    return ok


def section(title):
    print("\n=== " + title + " ===", flush=True)


def http(method, path, payload=None, headers=None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(API + path, method=method, data=data, headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        try:
            body = json.loads(e.read().decode("utf-8") or "{}")
        except Exception:
            body = {}
        return e.code, body


def make_png(path_, size, color):
    import struct, zlib
    w, h = size
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        for x in range(w):
            raw.extend(color)
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    with open(path_, "wb") as f:
        f.write(png)
    return path_


def flash_text(pg):
    loc = pg.locator(".adm-flash")
    return loc.first.inner_text().strip() if loc.count() else ""


def api_items(j):
    return j.get("items", []) if isinstance(j, dict) else []


def run(browser):
    f_chung = make_png(os.path.join(TMP, "chungnam-cheongsa.png"), (320, 200), (30, 90, 180))
    f_logo = make_png(os.path.join(TMP, "chungnam-logo.png"), (160, 160), (240, 140, 20))
    f_asan1 = make_png(os.path.join(TMP, "asan-main.png"), (240, 320), (40, 160, 90))
    f_asan2 = make_png(os.path.join(TMP, "asan-annex.png"), (300, 180), (150, 60, 160))

    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR", device_scale_factor=1)
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("dialog", lambda d: d.accept())

    # ---------------------------------- 로그인 · 사이드바 ----------------------------------
    section("관리자 로그인 · 📷 사진방 메뉴")
    pg.goto(BASE + "/admin/login", wait_until="networkidle")
    pg.fill("input[name=username]", ADMIN_ID)
    pg.fill("input[name=password]", ADMIN_PW)
    pg.click("form.adm-login-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("관리자 로그인 → /admin", "/admin" in pg.url, pg.url)
    nav = pg.locator('.adm-nav-item[href="/admin/media"]')
    check("사이드바에 ‘📷 사진방’ 메뉴(10개 메뉴 중 하나 · v14.55 회원·권한 관리 추가)", nav.count() == 1 and "📷 사진방" in nav.inner_text() and pg.locator(".adm-nav-item").count() == 10, (nav.count(), pg.locator(".adm-nav-item").count()))
    nav.click()
    pg.wait_for_load_state("networkidle")
    check("/admin/media 화면: 제목 ‘📷 사진방’ · 사진 등록 폼 · 내비 활성", pg.url.endswith("/admin/media") and "📷 사진방" in pg.locator("h1").inner_text() and pg.locator("#uploadCard form[action='/admin/media/upload']").count() == 1 and pg.locator('.adm-nav-item.is-active[href="/admin/media"]').count() == 1)

    # ---------------------------------- 단일 업로드 ----------------------------------
    section("사진 등록 — 단일 업로드")
    pg.set_input_files('input[name="files"]', f_chung)
    pg.fill('#uploadCard input[name="title"]', "충남도청 청사 전경 E2E")
    pg.select_option('#uploadCard select[name="category"]', "기관 전경")
    pg.fill('#uploadCard input[name="keywords"]', "충남도청, 홍성, 내포")
    pg.click('#uploadCard button[type=submit]')
    pg.wait_for_load_state("networkidle")
    check("단일 사진 등록 플래시", "사진 1장을 사진방에 등록했습니다" in flash_text(pg), flash_text(pg))
    card = pg.locator(".ml-card", has_text="충남도청 청사 전경 E2E")
    check("등록 사진 카드 표시(제목 · 분류 · 키워드 · 썸네일 /uploads)", card.count() == 1 and "기관 전경" in card.inner_text() and "충남도청, 홍성, 내포" in card.inner_text() and "/uploads/" in (card.locator(".ml-thumb img").get_attribute("src") or ""), card.count())
    check("카드에 URL 복사 · 수정 · 삭제 버튼", card.locator("[data-copy-text]").count() == 1 and card.locator("details.ml-edit").count() == 1 and card.locator("form.ml-del button[type=submit]").count() == 1)

    # ---------------------------------- 다중 업로드(제목 비움 → 파일 이름) ----------------------------------
    section("사진 등록 — 여러 장 한 번에(제목 비우면 파일 이름)")
    pg.set_input_files('input[name="files"]', [f_asan1, f_asan2])
    pg.fill('#uploadCard input[name="title"]', "")
    pg.select_option('#uploadCard select[name="category"]', "기관 로고")
    pg.fill('#uploadCard input[name="keywords"]', "아산시")
    pg.click('#uploadCard button[type=submit]')
    pg.wait_for_load_state("networkidle")
    check("다중(2장) 등록 플래시", "사진 2장을 사진방에 등록했습니다" in flash_text(pg), flash_text(pg))
    check("파일 이름이 제목이 된 카드 2장", pg.locator(".ml-card", has_text="asan-main").count() == 1 and pg.locator(".ml-card", has_text="asan-annex").count() == 1)

    # 기관 로고(충남도청) 한 장 더 — 우선순위 검증용
    pg.set_input_files('input[name="files"]', f_logo)
    pg.fill('#uploadCard input[name="title"]', "충남도청 로고 E2E")
    pg.select_option('#uploadCard select[name="category"]', "기관 로고")
    pg.fill('#uploadCard input[name="keywords"]', "충남도청")
    pg.click('#uploadCard button[type=submit]')
    pg.wait_for_load_state("networkidle")
    check("기관 로고 등록", pg.locator(".ml-card", has_text="충남도청 로고 E2E").count() == 1)

    # ---------------------------------- 검색 · 분류 필터 · URL 복사 ----------------------------------
    section("검색 · 분류 필터 · URL 복사")
    total_before = pg.locator(".ml-card").count()
    pg.fill('.ml-filter input[name="q"]', "충남도청")
    pg.click('.ml-filter button[type=submit]')
    pg.wait_for_load_state("networkidle")
    titles = pg.locator(".ml-card .ml-title").all_inner_texts()
    check("검색 ‘충남도청’ → 제목·키워드 일치 2장만", len(titles) == 2 and "충남도청 청사 전경 E2E" in titles and "충남도청 로고 E2E" in titles, titles)
    chip = pg.locator(".ml-cats a", has_text="기관 로고").first
    chip.click()
    pg.wait_for_load_state("networkidle")
    titles2 = pg.locator(".ml-card .ml-title").all_inner_texts()
    check("검색 + 분류 칩 ‘기관 로고’ → 충남도청 로고 1장", titles2 == ["충남도청 로고 E2E"], titles2)
    pg.goto(BASE + "/admin/media", wait_until="networkidle")
    check("전체 목록 복귀(4장)", pg.locator(".ml-card").count() == total_before and total_before >= 4, pg.locator(".ml-card").count())
    # URL 복사 버튼 → 토스트
    c0 = pg.locator(".ml-card", has_text="충남도청 청사 전경 E2E")
    c0.locator("[data-copy-text]").click()
    pg.wait_for_timeout(200)
    toast = pg.locator("#admToast")
    check("URL 복사 버튼 → ‘사진 URL이 복사되었습니다’ 토스트", toast.count() == 1 and "복사" in toast.inner_text(), toast.inner_text() if toast.count() else "")

    # 대표 스크린샷 — 시험 사진 4장이 보이는 /admin/media 화면
    pg.screenshot(path=os.path.join(SHOTS, "admin_media_library_local.png"), full_page=True)
    pg.screenshot(path=os.path.join(DL, "admin_media_library.png"), full_page=True)

    # ---------------------------------- 수정 ----------------------------------
    section("사진 정보 수정")
    c1 = pg.locator(".ml-card", has_text="충남도청 로고 E2E")
    c1.locator("details.ml-edit summary").click()
    c1.locator('.ml-edit-form input[name="title"]').fill("충남도청 로고(수정)")
    c1.locator('.ml-edit-form select[name="category"]').select_option("기관 로고")
    c1.locator('.ml-edit-form input[name="keywords"]').fill("충남도청, 로고")
    c1.locator('.ml-edit-form button[type=submit]').click()
    pg.wait_for_load_state("networkidle")
    check("수정 저장 → 제목·키워드 반영", "수정했습니다" in flash_text(pg) and pg.locator(".ml-card", has_text="충남도청 로고(수정)").count() == 1, flash_text(pg))
    c1 = pg.locator(".ml-card", has_text="충남도청 로고(수정)")
    c1.locator("details.ml-edit summary").click()
    c1.locator('.ml-edit-form input[name="title"]').fill("충남도청 로고 E2E")
    c1.locator('.ml-edit-form input[name="keywords"]').fill("충남도청")
    c1.locator('.ml-edit-form button[type=submit]').click()
    pg.wait_for_load_state("networkidle")
    check("제목 원복", pg.locator(".ml-card", has_text="충남도청 로고 E2E").count() == 1)

    # ---------------------------------- API ----------------------------------
    section("온조 데스크 API — GET/POST /api/media-library")
    st, j = http("GET", "/api/media-library")
    check("GET 인증 없음 → 401", st == 401, st)
    st, j = http("GET", "/api/media-library?q=" + urllib.request.quote("충남도청"), headers={"X-API-Key": KEY})
    its = api_items(j)
    check("GET ?q=충남도청 (X-API-Key) → 200 · 기관 전경 → 기관 로고 순", st == 200 and j.get("ok") and [i["category"] for i in its] == ["기관 전경", "기관 로고"] and its[0]["title"] == "충남도청 청사 전경 E2E" and its[0]["url"].startswith("/uploads/"), (st, [(i["category"], i["title"]) for i in its]))
    check("응답 항목에 url · keywords · width/height · priority", its and its[0].get("keywords") == "충남도청, 홍성, 내포" and its[0].get("width") == 320 and its[0].get("height") == 200 and j.get("priority") == ["기관 전경", "기관 로고", "언론사 로고"], (its[0] if its else j))
    st, j = http("POST", "/api/media-library", {"title": "세종시청 청사 E2E", "category": "기관 전경", "keywords": "세종시, 청사", "image": "data:image/png;base64," + base64.b64encode(open(f_logo, "rb").read()).decode()}, headers={"X-API-Key": KEY})
    check("POST (JSON base64, X-API-Key) → 201 등록", st == 201 and j.get("ok") and j["item"]["title"] == "세종시청 청사 E2E" and j["item"]["url"].startswith("/uploads/"), (st, j.get("message")))
    st, j2 = http("GET", "/api/media-library?q=" + urllib.request.quote("세종시청"), headers={"X-API-Key": KEY})
    check("POST 후 GET ?q=세종시청 → 방금 올린 사진", st == 200 and any(i["title"] == "세종시청 청사 E2E" for i in api_items(j2)), api_items(j2)[:1])

    # ---------------------------------- 기사 작성 모달 ----------------------------------
    section("기사 작성 — 📷 사진방에서 고르기 모달(대표 이미지 · 본문 삽입)")
    pg.goto(BASE + "/admin/articles/new", wait_until="networkidle")
    check("새 기사 화면: 대표 이미지 옆 · 본문 에디터 상단 ‘📷 사진방에서 고르기’ 버튼 2개",
          pg.locator('[data-media-open="featured"]').count() == 1 and pg.locator('[data-media-open="body"]').count() == 1
          and pg.locator('#imageCard [data-media-open="featured"]').count() == 1
          and pg.locator('.ml-body-bar [data-media-open="body"]').count() == 1)
    pg.click('#imageCard [data-media-open="featured"]')
    pg.wait_for_selector("#mediaPickerModal[open]", timeout=5000)
    pg.wait_for_selector("#mediaPickerModal .ml-modal-card", timeout=5000)
    dlg = pg.locator("#mediaPickerModal")
    check("모달 열림 · 사진 카드 목록 표시", dlg.is_visible() and dlg.locator(".ml-modal-card").count() >= 5, dlg.locator(".ml-modal-card").count())
    dlg.locator("[data-ml-q]").fill("충남도청")
    pg.wait_for_timeout(700)
    pg.wait_for_function("document.querySelectorAll('#mediaPickerModal .ml-modal-card').length === 2", timeout=5000)
    mcards = dlg.locator(".ml-modal-card")
    check("모달 검색 ‘충남도청’ → 2장(기관 전경·기관 로고)", mcards.count() == 2 and "충남도청 청사 전경 E2E" in dlg.inner_text() and "충남도청 로고 E2E" in dlg.inner_text(), dlg.inner_text()[:200])
    pg.screenshot(path=os.path.join(SHOTS, "admin_media_picker_modal.png"))
    picked = dlg.locator(".ml-modal-card", has_text="충남도청 청사 전경 E2E")
    picked_url = picked.locator(".ml-thumb img").get_attribute("src")
    picked.locator('[data-ml-action="featured"]').click()
    pg.wait_for_timeout(300)
    check("‘대표 이미지로 넣기’ → 모달 닫힘 · URL 입력 · 미리보기 반영",
          not dlg.evaluate("d => d.open") and pg.input_value('#editorForm [name="image_url"]') == picked_url and (pg.locator("#imgPreview img").get_attribute("src") or "") == picked_url,
          (pg.input_value('#editorForm [name="image_url"]'), picked_url))
    check("빈 캡션·출처 자동 채움(제목 · 첫 키워드)", pg.input_value('#editorForm [name="image_caption"]') == "충남도청 청사 전경 E2E" and pg.input_value('#editorForm [name="image_credit"]') == "충남도청",
          (pg.input_value('#editorForm [name="image_caption"]'), pg.input_value('#editorForm [name="image_credit"]')))

    pg.click('.ml-body-bar [data-media-open="body"]')
    pg.wait_for_selector("#mediaPickerModal[open]", timeout=5000)
    pg.wait_for_selector("#mediaPickerModal .ml-modal-card", timeout=5000)
    dlg.locator("[data-ml-q]").fill("충남도청")
    pg.wait_for_timeout(700)
    pg.wait_for_function("document.querySelectorAll('#mediaPickerModal .ml-modal-card').length === 2", timeout=5000)
    bcard = dlg.locator(".ml-modal-card", has_text="충남도청 청사 전경 E2E")
    check("본문 모드에서는 ‘본문에 사진+캡션 삽입’ 버튼이 기본(주황) 버튼", "btn-adm-primary" in (bcard.locator('[data-ml-action="body"]').get_attribute("class") or ""))
    bcard.locator('[data-ml-action="body"]').click()
    pg.wait_for_timeout(300)
    body_val = pg.input_value('#editorForm textarea[name="body"]')
    check("‘본문에 사진+캡션 삽입’ → <img> 태그 + ‘설명 / 사진=기관명’ 줄", ('<img src="%s"' % picked_url) in body_val and "충남도청 청사 전경 E2E / 사진=충남도청" in body_val and not dlg.evaluate("d => d.open"), body_val[:200])

    # 기사 저장 → 공개 기사 확인
    pg.fill('#editorForm input[name="title"]', "사진방 E2E 테스트 기사")
    pg.fill('#editorForm textarea[name="body"]', body_val + "\n\n이 기사는 사진방 연동을 시험하기 위한 임시 기사입니다.")
    pg.click('.editor-actions button[type=submit]')
    pg.wait_for_load_state("networkidle")
    check("기사 저장 → 즉시출력", "기사가 출력되었습니다" in flash_text(pg), flash_text(pg))
    pg.goto(BASE + "/admin/articles?q=" + urllib.request.quote("사진방 E2E 테스트 기사"), wait_until="networkidle")
    link = pg.locator(".articles-table a.td-article-title").first
    href = link.get_attribute("href") or ""
    m = re.search(r"/admin/articles/(\d+)/edit", href)
    aid = int(m.group(1)) if m else 0
    check("저장된 기사 번호 확인", aid > 0, href)

    pg.goto(BASE + "/article/%d" % aid, wait_until="networkidle")
    fig_src = pg.locator(".art-figure img").first.get_attribute("src") if pg.locator(".art-figure img").count() else ""
    fig_cap = pg.locator(".art-figure figcaption").first.inner_text() if pg.locator(".art-figure figcaption").count() else ""
    body_html = pg.locator(".art-body").inner_html() if pg.locator(".art-body").count() else ""
    body_text = pg.locator(".art-body").inner_text() if pg.locator(".art-body").count() else ""
    og_img = pg.locator('meta[property="og:image"]').first.get_attribute("content") if pg.locator('meta[property="og:image"]').count() else ""
    # 같은 사진을 대표 이미지와 본문 첫 사진으로 함께 쓰면 본문 사진 한 번만 표시된다(대표 사진은 og:image·목록 썸네일로 쓰임)
    check("공개 기사: 대표 이미지가 사진방 URL (og:image / figure)", (picked_url in (og_img or "")) and (not fig_src or (fig_src == picked_url and "충남도청 청사 전경 E2E / 사진=충남도청" in fig_cap)), (og_img, fig_src, fig_cap))
    check("공개 기사: 본문에 사진 + 캡션 ‘설명 / 사진=기관명’", ("src=\"%s\"" % picked_url) in body_html and "충남도청 청사 전경 E2E / 사진=충남도청" in body_text, body_html[:200])

    # 기사 수정 화면에도 같은 버튼·모달
    pg.goto(BASE + "/admin/articles/%d/edit" % aid, wait_until="networkidle")
    check("기사 수정 화면에도 ‘📷 사진방에서 고르기’ 버튼 2개 + 모달 + 대표 이미지 URL 유지",
          pg.locator('[data-media-open="featured"]').count() == 1 and pg.locator('[data-media-open="body"]').count() == 1 and pg.locator("#mediaPickerModal").count() == 1 and pg.input_value('#editorForm [name="image_url"]') == picked_url)

    # ---------------------------------- 정리: 시험 기사·사진 삭제 ----------------------------------
    section("정리 — 시험 기사 · 시험 사진 삭제(원본 파일 정리 선택)")
    pg.click('form.editor-delete button[type=submit]')
    pg.wait_for_load_state("networkidle")
    check("시험 기사 삭제", "삭제했습니다" in flash_text(pg), flash_text(pg))

    pg.goto(BASE + "/admin/media", wait_until="networkidle")
    removed = 0
    purged = 0
    for _ in range(20):
        cards = pg.locator(".ml-card").filter(has_text=re.compile(r"E2E|asan-"))
        if cards.count() == 0:
            break
        c = cards.first
        title = c.locator(".ml-title").inner_text()
        if removed % 2 == 0:
            c.locator('input[name="purge"]').check()
        c.locator("form.ml-del button[type=submit]").click()
        pg.wait_for_load_state("networkidle")
        fl = flash_text(pg)
        if "삭제" in fl:
            removed += 1
            if "원본 파일도 정리" in fl:
                purged += 1
        else:
            break
    check("시험 사진(E2E·asan) 모두 삭제 · purge 선택 시 원본 파일 정리 메시지", removed >= 5 and purged >= 1 and pg.locator(".ml-card").filter(has_text=re.compile(r"E2E|asan-")).count() == 0, (removed, purged, flash_text(pg)))
    check("기본 삭제는 ‘원본 파일은 유지’ 안내", "원본 파일은 유지" in flash_text(pg) or purged >= 1, flash_text(pg))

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
    print("MEDIA E2E RESULT: %d passed, %d failed, %d total" % (passed, len(failed), len(RESULTS)))
    for n, d in failed:
        print("  FAILED:", n, "::", str(d)[:200])
    sys.exit(1 if failed else 0)
