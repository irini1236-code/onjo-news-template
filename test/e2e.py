#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
End-to-end verification for onjo-news-template (demo tenant: 온조데일리 / onjodaily.kr).
Requires the server to be running on 127.0.0.1:3100 (see test/run-e2e.sh) and Chromium libs on LD_LIBRARY_PATH.

Covers:
  · Onjo REST API (auth, idempotency, create/patch, media, embargo auto-reveal, banners)
  · Reader pages PC 1440x900 + Mobile 390x844 (home, article, search, category, video, report form)
  · SEO endpoints (robots.txt, sitemap.xml, rss.xml) and meta/JSON-LD tags
  · Admin CMS (login, dashboard, article editor create/publish/delete, banners, categories, reports,
    settings, one-click layout type switch A → B → C → A, donation toggle, verification codes, API key, password)
  · Screenshots → /workspace/scratch/shots/e2e + /workspace/downloads/onjo_news_demo_*.png
"""
import base64
import datetime
import json
import os
import re
import shutil
import struct
import sys
import time
import zlib
import urllib.error
import urllib.parse
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INST_PATH = os.path.join(ROOT, "data/tenants/onjodaily/instance.json")
ASSETS = os.path.join(ROOT, "examples/demo-assets")
SHOTS = "/workspace/scratch/shots/e2e"
DL = "/workspace/downloads"
API = "http://127.0.0.1:3100"
BASE = "http://onjodaily.kr:3100"
os.makedirs(SHOTS, exist_ok=True)
os.makedirs(DL, exist_ok=True)

inst = json.load(open(INST_PATH, encoding="utf-8"))
KEY = inst["apiKey"]
ADMIN_ID = inst["admin"]["username"]
ADMIN_PW = inst["admin"]["password"]

RESULTS = []


def check(name, cond, detail=""):
    ok = bool(cond)
    RESULTS.append((name, ok, detail))
    print(("PASS  " if ok else "FAIL  ") + name + (("  :: " + str(detail)[:200]) if (detail != "" and not ok) else ""))
    return ok


def section(title):
    print("\n=== " + title + " ===")


# ------------------------------------------------------------------ HTTP helpers
def api(method, path, body=None, key=KEY):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if key:
        req.add_header("X-API-Key", key)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read().decode("utf-8")
            try:
                return r.status, json.loads(raw)
            except Exception:
                return r.status, {"raw": raw[:200]}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8")
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {"raw": raw[:200]}


def http_get(path, host=None):
    req = urllib.request.Request(API + path, method="GET")
    if host:
        req.add_header("Host", host)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.read().decode("utf-8", "replace"), dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace"), dict(e.headers)


def file_data_url(name):
    path = os.path.join(ASSETS, name)
    raw = open(path, "rb").read()
    mime = "image/png" if name.endswith(".png") else ("video/mp4" if name.endswith(".mp4") else "image/jpeg")
    import base64
    return "data:%s;base64,%s" % (mime, base64.b64encode(raw).decode("ascii"))


def png_data_url(w, h, bg=(30, 58, 138), band=(245, 166, 35)):
    """Two-tone PNG data URL of the given pixel size (for banner-size rendering checks)."""
    rows = []
    for y in range(h):
        color = band if int(h * 0.12) <= y < int(h * 0.18) else bg
        rows.append(b"\x00" + bytes(color) * w)
    raw = b"".join(rows)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))
    return "data:image/png;base64," + base64.b64encode(png).decode("ascii")


def kst_after(seconds):
    d = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(seconds=seconds, hours=9)
    return d.strftime("%Y-%m-%d %H:%M:%S")


# ------------------------------------------------------------------ Playwright helpers
def autoscroll(pg, step=650, pause=140):
    total = pg.evaluate("document.documentElement.scrollHeight")
    y = 0
    while y < total:
        pg.evaluate("window.scrollTo(0, %d)" % y)
        pg.wait_for_timeout(pause)
        y += step
        total = pg.evaluate("document.documentElement.scrollHeight")
    pg.evaluate("window.scrollTo(0, 0)")
    pg.wait_for_timeout(500)


def overflow_x(pg):
    return pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")


def missing_images(pg):
    # only visible images (hidden slots such as .ad-header on mobile are intentionally not loaded)
    return pg.evaluate(
        "Array.from(document.images).filter(function(i){ return i.getClientRects().length > 0 && (!i.complete || i.naturalWidth === 0); })"
        ".map(function(i){ return i.currentSrc || i.src; })"
    )


def shot(pg, name, full=True, dest=None):
    if full:
        autoscroll(pg)
        pg.wait_for_timeout(300)
    path = os.path.join(SHOTS, name + ".png")
    pg.screenshot(path=path, full_page=full)
    if dest:
        shutil.copyfile(path, os.path.join(DL, dest))
    print("   shot ->", path)
    return path


def flash_text(pg):
    loc = pg.locator(".adm-flash")
    return loc.first.inner_text() if loc.count() else ""


def unstick(pg):
    # sticky action bars overlap mid-page content in full-page screenshots; make them static for the capture
    pg.add_style_tag(content=".editor-actions{position:static !important; box-shadow:none !important;}")


# ================================================================== 1. API TESTS
def run_api_tests():
    section("Onjo REST API")
    s, j = api("GET", "/api/health", key=None)
    check("health 200 ok", s == 200 and j.get("ok") is True and j.get("tenant", {}).get("name") == "온조데일리", j)
    check("health tenant domain/type", j.get("tenant", {}).get("domain") == "onjodaily.kr", j.get("tenant"))

    req = urllib.request.Request(API + "/api/health")
    req.add_header("Host", "onjodaily.kr")
    with urllib.request.urlopen(req, timeout=10) as r:
        hj = json.loads(r.read().decode("utf-8"))
    check("Host 헤더 라우팅(onjodaily.kr)", hj["tenant"]["slug"] == "onjodaily" and hj["tenant"]["name"] == "온조데일리", hj)

    s, j = api("POST", "/api/onjo/articles", {"title": "x", "body": "y"}, key="wrong-key")
    check("API 키 오류 → 401", s == 401 and j.get("error") == "unauthorized", (s, j))

    s, j = api("POST", "/api/onjo/articles", {"title": "", "body": "y"})
    check("title 누락 → 400 missing_title", s == 400 and j.get("error") == "missing_title", (s, j))
    s, j = api("POST", "/api/onjo/articles", {"title": "x", "body": ""})
    check("body 누락 → 400 missing_body", s == 400 and j.get("error") == "missing_body", (s, j))
    s, j = api("POST", "/api/onjo/articles", {"title": "x", "body": "y", "status": "embargo"})
    check("embargo 시각 누락 → 400", s == 400 and j.get("error") == "missing_embargo_at", (s, j))

    # idempotency + PATCH
    ext = "e2e-%d" % int(time.time())
    payload = {
        "external_id": ext, "title": "E2E API 검증 기사", "subtitle": "초안 부제", "body": "첫 문단입니다.\n\n둘째 문단입니다.",
        "category": "society", "reporter": "테스트 기자", "status": "published", "is_top": False, "is_breaking": False,
        "image_base64": file_data_url("a4_snow.jpg"), "image_caption": "테스트 설명", "image_credit": "테스트 출처",
        "ai_summary": ["E2E 요약 첫째 줄", "E2E 요약 둘째 줄", "E2E 요약 셋째 줄"],
    }
    s, j = api("POST", "/api/onjo/articles", payload)
    check("POST article 201", s == 201 and j.get("ok") and j.get("id"), (s, j))
    api_id = j.get("id")
    s2, j2 = api("POST", "/api/onjo/articles", payload)
    check("external_id 멱등성(중복 송고 시 기존 기사 반환)", s2 == 200 and j2.get("duplicated") is True and j2.get("id") == api_id, (s2, j2))
    check("생성 응답 url 형식", isinstance(j.get("url"), str) and j["url"].endswith("/article/%s" % api_id), j.get("url"))
    check("AI 요약 저장(POST, 배열→줄바꿈)", j.get("article", {}).get("ai_summary") == "E2E 요약 첫째 줄\nE2E 요약 둘째 줄\nE2E 요약 셋째 줄", j.get("article", {}).get("ai_summary"))

    s, g = api("GET", "/api/onjo/articles/%s" % api_id)
    a = g.get("article", {})
    check("GET article → category 매칭(사회)", s == 200 and a.get("category", {}).get("slug") == "society", a.get("category"))
    check("이미지 캡션/출처 저장", a.get("image") and "/uploads/" in a.get("image", ""), a.get("image"))

    # PATCH: replace photo + correction + reporter email
    patch = {
        "title": "E2E API 검증 기사 (정정)", "image_base64": file_data_url("p2_skyline.jpg"),
        "image_caption": "정정된 설명", "image_credit": "온조데일리", "reporter_email": "e2e@onjodaily.kr",
        "ai_summary": "정정 요약 1\n정정 요약 2\n정정 요약 3",
    }
    s, p = api("PATCH", "/api/onjo/articles/%s" % api_id, patch)
    check("PATCH article 200", s == 200 and p.get("ok") and "title" in p.get("updated", []) and "image" in p.get("updated", []), (s, p))
    check("PATCH ai_summary 반영", "ai_summary" in p.get("updated", []) and p.get("article", {}).get("ai_summary", "").split("\n")[0] == "정정 요약 1", (p.get("updated"), p.get("article", {}).get("ai_summary")))
    # demo top story: make sure the AI core one-line summary sample exists for the reader checks
    # (reset-demo.sh seeds it; only PATCH when missing so the demo article keeps its clean timestamp)
    TOP_SUMMARY = "세종시의회가 내년도 예산안 1조 2천억 원을 편성해 복지·교통·행정수도에 집중한다."
    s, g1 = api("GET", "/api/onjo/articles/1")
    have_summary = (g1.get("article", {}).get("ai_summary") or "").strip()
    if not have_summary:
        s, p1 = api("PATCH", "/api/onjo/articles/1", {"ai_summary": TOP_SUMMARY})
        have_summary = p1.get("article", {}).get("ai_summary", "")
    check("톱기사 AI 핵심 한 줄 요약 샘플(1줄·45~60자 내외)", have_summary == TOP_SUMMARY and 40 <= len(have_summary) <= 65 and "\n" not in have_summary, (len(have_summary), have_summary[:60]))
    s, g = api("GET", "/api/onjo/articles/%s" % api_id)
    a = g.get("article", {})
    check("PATCH 결과 반영(제목·이미지 교체·기자 이메일)", a.get("title") == "E2E API 검증 기사 (정정)" and a.get("image") != j.get("article", {}).get("image"), a.get("title"))
    old_img = j.get("article", {}).get("image")
    s, g2 = api("GET", "/api/onjo/articles")
    check("GET articles 목록", s == 200 and g2.get("total", 0) >= 14, g2.get("total"))
    s, g3 = api("GET", "/api/onjo/articles/999999")
    check("없는 기사 PATCH/GET → 404", s == 404 and g3.get("error") == "not_found", (s, g3))
    s, g4 = api("PATCH", "/api/onjo/articles/999999", {"title": "x"})
    check("없는 기사 PATCH → 404", s == 404, s)

    # hide temp article → draft; public page 404
    s, p = api("PATCH", "/api/onjo/articles/%s" % api_id, {"status": "draft"})
    check("PATCH status=draft", s == 200 and p.get("article", {}).get("status") == "draft", (s, p.get("article", {}).get("status")))
    st, html, _ = http_get("/article/%s" % api_id)
    check("등록대기 기사는 독자 화면 404", st == 404, st)

    # Embargo auto-reveal
    s, e = api("POST", "/api/onjo/articles", {
        "external_id": "e2e-embargo-%d" % int(time.time()), "title": "세종시, 설 연휴 대비 물가 안정 대책 추진",
        "subtitle": "대형마트·전통시장 가격 점검…성수품 공급 확대", "body": "세종시가 설 연휴를 앞두고 물가 안정 대책을 추진한다.\n\n성수품 공급을 늘리고 유통 단계별 가격을 점검한다.",
        "category": "economy", "reporter": "박지훈 기자", "status": "embargo", "embargo_at": kst_after(32),
    })
    check("엠바고 예약 기사 생성", s == 201 and e.get("status") == "embargo", (s, e))
    emb_id = e.get("id")
    st, _, _ = http_get("/article/%s" % emb_id)
    check("엠바고 예약 시각 전 → 독자 화면 404", st == 404, st)
    s, lst = api("GET", "/api/onjo/articles?status=embargo&limit=50")
    check("엠바고 목록에 예약 기사 포함", any(x["id"] == emb_id for x in lst.get("articles", [])), [x["id"] for x in lst.get("articles", [])])

    # banner: auth + create article_mid + validation
    s, b = api("POST", "/api/onjo/banners", {"position": "top", "title": "x", "image_base64": file_data_url("banner_top.png")}, key="bad")
    check("배너 API 키 오류 → 401", s == 401, s)
    s, b = api("POST", "/api/onjo/banners", {"position": "nope", "title": "x"})
    check("배너 잘못된 position → 400", s == 400 and b.get("error") == "invalid_position", (s, b))
    s, b = api("POST", "/api/onjo/banners", {"position": "article_mid", "title": "E2E 본문 중간 배너", "image_base64": file_data_url("banner_strip.png"), "link_url": "/category/politics"})
    check("POST banner article_mid 201", s == 201 and b.get("position") == "article_mid" and b.get("media_type") == "image", (s, b))
    mid_banner_id = b.get("id")
    s, bl = api("GET", "/api/onjo/banners")
    check("GET banners 목록", s == 200 and len(bl.get("banners", [])) >= 5, len(bl.get("banners", [])))
    # header banner (234x60)
    s, b = api("POST", "/api/onjo/banners", {"position": "header", "title": "독자 제보를 기다립니다", "image_base64": file_data_url("banner_header.png"), "link_url": "/report"})
    check("POST banner header 201", s == 201 and b.get("position") == "header", (s, b))
    header_banner_id = b.get("id")

    # wait for embargo reveal
    print("   … waiting for embargo auto-reveal (~35s)")
    revealed = False
    for _ in range(24):
        time.sleep(2)
        st, html, _ = http_get("/article/%s" % emb_id)
        if st == 200 and "물가 안정 대책" in html:
            revealed = True
            break
    check("엠바고 시각 도래 → 자동 노출(200)", revealed)
    check("엠바고 기사는 노출 후에도 등록대기 전환 전 상태 유지(API)", api("GET", "/api/onjo/articles/%s" % emb_id)[1].get("article", {}).get("status") == "embargo")
    s, p = api("PATCH", "/api/onjo/articles/%s" % emb_id, {"status": "draft"})
    check("자동노출 검증 기사 → 등록대기 전환", s == 200 and p.get("article", {}).get("status") == "draft", s)
    st, _, _ = http_get("/article/%s" % emb_id)
    check("등록대기 전환 후 404", st == 404, st)

    return {"api_id": api_id, "emb_id": emb_id, "mid_banner_id": mid_banner_id, "header_banner_id": header_banner_id, "old_img": old_img}


# ================================================================== 2. READER (PC + MOBILE)
def run_reader_tests(browser):
    section("Reader — PC 1440x900 (classic / Type A)")
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR", device_scale_factor=1)
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    def _console(m):
        if m.type == "error" and "status of 400" not in m.text:
            errors.append("console:" + m.text)
    pg.on("console", _console)

    r = pg.goto(BASE + "/", wait_until="networkidle", timeout=45000)
    check("PC 홈 200 + data-type=classic", r.status == 200 and pg.get_attribute("body", "data-type") == "classic")
    check("홈 title/OG 메타", "온조데일리" in pg.title() and pg.locator('meta[property="og:title"]').count() == 1 and pg.locator('meta[name="twitter:card"]').count() == 1)
    check("상단 유틸 바(발행일·최종편집·제보·로그인)", all(pg.locator(s).count() > 0 for s in [".topbar-date", ".topbar-edit", ".topbar-report", ".topbar-right a[href='/admin/login']"]))
    check("최종편집 시각 표시", "최종편집" in pg.inner_text(".topbar-edit"), pg.inner_text(".topbar-edit"))
    check("제호 마스트헤드", "온조데일리" in pg.inner_text(".brand-classic"))
    check("제호 로고 마크 약자 = 온", pg.inner_text(".brand-classic .logo-mark").strip() == "온", pg.inner_text(".brand-classic .logo-mark"))
    check("카테고리 네비(전체+6개)", pg.locator(".nav-classic .nav-item").count() == 7, pg.locator(".nav-classic .nav-item").count())
    check("최신 뉴스 티커(라벨 ‘최신 뉴스’ · 오른쪽 시간 없음)", pg.locator(".ticker-item").count() >= 5 and pg.inner_text(".ticker-label").strip() == "최신 뉴스" and pg.locator(".ticker-time").count() == 0, pg.inner_text(".ticker-label") if pg.locator(".ticker-label").count() else "")
    check("헤드라인 톱기사 = 세종시의회 예산안", "세종시의회, 내년도 예산안" in pg.inner_text(".hero-main-title"))
    check("서브 기사 4건(헤드라인 옆 광고 없음)", pg.locator(".hero-sub").count() == 4 and pg.locator(".hero3 .ad-side").count() == 0, (pg.locator(".hero-sub").count(), pg.locator(".hero3 .ad-side").count()))
    check("주요 뉴스 섹션 5건(헤드라인 아래 가로 배치)", pg.locator(".major-section .news-list-item").count() == 5, pg.locator(".major-section .news-list-item").count())
    check("최신 뉴스 카드 그리드", pg.locator(".latest-grid .card").count() >= 3, pg.locator(".latest-grid .card").count())
    check("카테고리별 2열 섹션(5개, 오피니언 제외)", pg.locator(".cat2col .cat-block").count() == 5, pg.locator(".cat2col .cat-block").count())
    check("영상 섹션 분리(제목 ‘영상’ · 쇼츠 9:16 카드 4 · 전체보기 /videos)", pg.locator(".video-section h2").inner_text().strip() == "영상" and pg.locator(".video-section .media-track .shorts-card").count() == 4 and pg.locator(".video-section .media-track .photo-card").count() == 0 and pg.locator(".video-section .sec-more").get_attribute("href") == "/videos")
    check("포토 섹션 분리(제목 ‘포토’ · 포토 카드 2 · 전체보기 /photos)", pg.locator(".photo-section h2").inner_text().strip() == "포토" and pg.locator(".photo-section .media-track .photo-card").count() == 2 and pg.locator(".photo-section .media-track .shorts-card").count() == 0 and pg.locator(".photo-section .sec-more").get_attribute("href") == "/photos")
    check("가로 트랙 스크롤바 숨김 + ‹ › 화살표 버튼(aria-label 이전/다음)", pg.evaluate("Array.from(document.querySelectorAll('.media-track')).every(t => getComputedStyle(t).scrollbarWidth === 'none') && document.querySelectorAll('.video-section button.media-nav[aria-label=\"이전\"], .video-section button.media-nav[aria-label=\"다음\"]').length === 2 && document.querySelectorAll('.photo-section .media-nav').length === 2"))
    arrow_ok = pg.evaluate("""(() => { const sec = document.querySelector('.video-section'); const strip = sec ? sec.querySelector('[data-media-strip]') : null; if (!strip) return null; const track = strip.querySelector('[data-media-track]'); const prev = strip.querySelector('[data-media-prev]'); const next = strip.querySelector('[data-media-next]'); const cs = getComputedStyle(track); return { scrollable: track.scrollWidth > track.clientWidth + 1, startLeft: Math.round(track.scrollLeft), prevDisabled: prev.disabled, nextDisabled: next.disabled, step: Math.round(track.firstElementChild.getBoundingClientRect().width + (parseFloat(cs.columnGap || cs.gap || '0') || 0)) }; })()""")
    check("영상 스트립: 맨 앞에서 이전 비활성·다음 활성(카드 1개 폭+간격이 한 칸)", bool(arrow_ok) and arrow_ok["startLeft"] <= 4 and arrow_ok["prevDisabled"] and not arrow_ok["nextDisabled"] and arrow_ok["step"] > 100, arrow_ok)
    pg.locator(".video-section [data-media-next]").click()
    pg.wait_for_timeout(800)
    after = pg.evaluate("(() => { const track = document.querySelector('.video-section [data-media-track]'); const prev = document.querySelector('.video-section [data-media-prev]'); const next = document.querySelector('.video-section [data-media-next]'); return { left: Math.round(track.scrollLeft), max: Math.round(track.scrollWidth - track.clientWidth), prevDisabled: prev.disabled, nextDisabled: next.disabled, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()")
    check("영상 스트립 › 클릭 → 카드 한 칸만큼 이동 + 이전 버튼 활성", bool(after) and after["left"] > 4 and after["left"] <= arrow_ok["step"] + 6 and not after["prevDisabled"] and after["overflow"] == 0, (arrow_ok["step"], after))
    pg.locator(".video-section [data-media-prev]").click()
    pg.wait_for_timeout(800)
    back = pg.evaluate("(() => { const track = document.querySelector('.video-section [data-media-track]'); const prev = document.querySelector('.video-section [data-media-prev]'); return { left: Math.round(track.scrollLeft), prevDisabled: prev.disabled }; })()")
    check("영상 스트립 ‹ 클릭 → 맨 앞 복귀 + 이전 버튼 다시 비활성", bool(back) and back["left"] <= 4 and back["prevDisabled"], back)
    photo_nav = pg.evaluate("(() => { const strip = document.querySelector('.photo-section [data-media-strip]'); if (!strip) return null; const track = strip.querySelector('[data-media-track]'); return { scrollable: track.scrollWidth > track.clientWidth + 1, prevDisabled: strip.querySelector('[data-media-prev]').disabled, nextDisabled: strip.querySelector('[data-media-next]').disabled }; })()")
    check("포토 스트립: 카드가 모두 들어가면 양쪽 화살표 비활성", bool(photo_nav) and (not photo_nav["scrollable"]) and photo_nav["prevDisabled"] and photo_nav["nextDisabled"], photo_nav)
    dark = pg.evaluate("""(() => { const v = document.querySelector('.video-section'); const p = document.querySelector('.photo-section'); if (!v || !p) return null; const cs = (e) => getComputedStyle(e); const h2 = v.querySelector('h2'); const t = v.querySelector('.shorts-title'); const nav = v.querySelector('.media-nav'); const nr = nav.getBoundingClientRect(); return { vBg: cs(v).backgroundColor, vRadius: parseFloat(cs(v).borderTopLeftRadius), vPad: parseFloat(cs(v).paddingTop), h2Color: cs(h2).color, titleColor: cs(t).color, moreColor: cs(v.querySelector('.sec-more')).color, navBg: cs(nav).backgroundColor, navRadius: cs(nav).borderTopLeftRadius, navW: Math.round(nr.width), navH: Math.round(nr.height), pBg: cs(p).backgroundColor }; })()""")
    check("영상 섹션: 짙은 다크 배경 틀(#121826 · 둥근 모서리 · 안쪽 여백) + 흰색 제목·전체보기·카드 제목", bool(dark) and dark["vBg"] == "rgb(18, 24, 38)" and dark["vRadius"] >= 12 and dark["vPad"] >= 14 and dark["h2Color"] == "rgb(255, 255, 255)" and dark["titleColor"] == "rgb(255, 255, 255)" and dark["moreColor"].startswith("rgba(255, 255, 255"), dark)
    check("영상 섹션 화살표: 다크 위에서 잘 보이는 원형 버튼", bool(dark) and dark["navRadius"] == "50%" and 36 <= dark["navW"] <= 44 and abs(dark["navW"] - dark["navH"]) <= 1 and dark["navBg"].startswith("rgba(255, 255, 255"), dark)
    check("포토 섹션은 밝은 바탕 유지(다크 틀 미적용)", bool(dark) and dark["pBg"] == "rgba(0, 0, 0, 0)", dark)
    check("많이 본 뉴스 1~7 랭킹(최대 7개 · 날짜 메타 없음)", pg.locator(".home-side .rank-item").count() == 7 and pg.locator(".home-side .rank-meta").count() == 0 and pg.locator(".home-side .rank-num").first.inner_text().strip() == "1", pg.locator(".home-side .rank-item").count())
    side_ad = pg.evaluate("""(() => { const side = document.querySelector('.home-side'); if (!side) return null; const ad = side.querySelector(':scope > .ad-side'); const rank = side.querySelector(':scope > .rank-box'); if (!ad || !rank) return { ad: !!ad, rank: !!rank }; return { adBeforeRank: (ad.compareDocumentPosition(rank) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, gap: Math.round(rank.getBoundingClientRect().top - ad.getBoundingClientRect().bottom), imgs: ad.querySelectorAll('img').length }; })()""")
    check("오른쪽 사이드바: 광고 배너가 ‘많이 본 뉴스’ 바로 위", bool(side_ad) and side_ad.get("adBeforeRank") and 0 <= side_ad["gap"] <= 30 and side_ad["imgs"] >= 1, side_ad)
    rcta = pg.evaluate("(() => { const e = document.querySelector('.home-side .report-cta'); if (!e) return null; const r = e.getBoundingClientRect(); const btn = e.querySelector('.btn'); return { h: Math.round(r.height), w: Math.round(r.width), btnH: btn ? Math.round(btn.getBoundingClientRect().height) : null }; })()")
    check("제보하기 박스 슬림(높이 160px 이하)", bool(rcta) and rcta["h"] <= 160, rcta)
    check("오피니언·칼럼 박스", pg.locator(".home-side .opinion-box li").count() == 2, pg.locator(".home-side .opinion-box li").count())
    check("제보 CTA 박스", pg.locator(".home-side .report-cta").count() == 1)
    check("상단 배너 + 사이드 배너 로드", pg.evaluate("Array.from(document.querySelectorAll('.ad-top img, .ad-side img, .ad-header img')).filter(function(i){return i.complete && i.naturalWidth>0}).length") >= 3)
    check("헤더 배너 슬롯", pg.locator(".mast-left .ad-header img").count() == 1)
    footer = pg.inner_text("footer")
    check("법적 푸터(제호·등록번호·등록일·발행인·편집인·청소년보호책임자·주소·전화·이메일)", all(k in footer for k in ["제호", "등록번호", "등록일", "발행인", "편집인", "청소년보호책임자", "주소", "전화", "이메일", "세종 아00001", "김도윤", "이서연", "박지훈", "news@onjodaily.kr"]))
    check("PC 홈 가로 오버플로 없음", overflow_x(pg) == 0, overflow_x(pg))
    hero_a = pg.evaluate("(() => { const m = document.querySelector('.hero-main-thumb').getBoundingClientRect(); const row = document.querySelector('.hero3').getBoundingClientRect(); const t = document.querySelector('.hero-main-title').getBoundingClientRect(); const s = document.querySelector('.hero-main-sum').getBoundingClientRect(); const meta = document.querySelector('.hero-main-body .meta').getBoundingClientRect(); return { w: Math.round(m.width), h: Math.round(m.height), share: Math.round(m.width / row.width * 100), titleBottom: Math.round(t.bottom), sumBottom: Math.round(s.bottom), metaBottom: Math.round(meta.bottom), vh: innerHeight }; })()")
    check("A 홈: 헤드라인 사진 균형 크기(높이 320~400px · 폭 600~690px)", 320 <= hero_a["h"] <= 400 and 600 <= hero_a["w"] <= 690, hero_a)
    check("A 홈: 첫 화면에 톱사진+카테고리+제목+리드문+메타 전체 노출(900px, 하단 12px 여유)", hero_a["metaBottom"] <= hero_a["vh"] - 12 and hero_a["sumBottom"] <= hero_a["vh"] - 12, hero_a)
    flow_a = pg.evaluate("(() => { const y = (s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top + scrollY) : null; }; return { hero: y('.hero3'), major: y('.major-section'), latest: y('.latest-section'), video: y('.video-section'), photo: y('.photo-section'), cats: y('.cats-section') }; })()")
    check("A 홈 기본 흐름: 헤드라인 → 주요 뉴스 → 최신 뉴스 → 영상 → 포토 → 섹션별 기사 박스", None not in flow_a.values() and flow_a["hero"] < flow_a["major"] < flow_a["latest"] < flow_a["video"] < flow_a["photo"] < flow_a["cats"], flow_a)
    ff = pg.evaluate("getComputedStyle(document.body).fontFamily")
    check("본문 서체 Noto Sans KR 적용", "Noto Sans KR" in ff, ff)
    title_w = pg.evaluate("parseInt(getComputedStyle(document.querySelector('.hero-main-title')).fontWeight)")
    check("헤드라인 굵기 700(단정한 신문사 톤)", title_w == 700, title_w)
    thumb_r = pg.evaluate("getComputedStyle(document.querySelector('.hero-main-thumb')).borderRadius")
    check("기사 사진 모서리 6px(단정)", thumb_r == "6px", thumb_r)
    tag_pos = pg.evaluate("(() => { const t = document.querySelector('.mast-left .ad-header .ad-tag').getBoundingClientRect(); const i = document.querySelector('.mast-left .ad-header img').getBoundingClientRect(); return { tagRight: Math.round(i.right - t.right), tagLeftShare: Math.round((t.left - i.left) / i.width * 100), tagTop: Math.round(t.top - i.top) }; })()")
    check("헤더 배너 광고 뱃지가 글자 영역을 가리지 않음(우측 배치)", 0 <= tag_pos["tagRight"] <= 12 and tag_pos["tagLeftShare"] >= 70, tag_pos)
    pg.evaluate("window.scrollTo(0,0)")
    pg.wait_for_timeout(300)
    pg.screenshot(path=os.path.join(DL, "onjo_news_top_A.png"))
    print("   shot -> downloads/onjo_news_top_A.png (1440x900 first screen)")
    autoscroll(pg)
    pg.wait_for_timeout(500)
    mi = missing_images(pg)
    check("PC 홈 모든 이미지 로드(깨진 이미지 0)", len(mi) == 0, mi[:3])
    pg.evaluate("window.scrollTo(0,0)")
    pg.wait_for_timeout(300)
    pg.screenshot(path=os.path.join(SHOTS, "type_A.png"), full_page=True)
    print("   shot -> type_A.png")

    # --- article detail via hero click
    section("Article detail")
    pg.click(".hero-main-title a")
    pg.wait_for_load_state("networkidle")
    check("기사 상세 이동 /article/1", pg.url.endswith("/article/1"), pg.url)
    check("기사 제목 H1", "세종시의회, 내년도 예산안" in pg.inner_text(".art-title"))
    check("부제 표시", "행정수도 완성 사업" in pg.inner_text(".art-sub"))
    check("✨ AI 핵심 한 줄 요약 박스(본문 맨 위·1줄)", pg.locator(".ai-summary").count() == 1 and pg.locator(".ai-summary.is-single").count() == 1 and "AI 핵심 한 줄 요약" in pg.inner_text(".ai-summary") and pg.locator(".ai-summary-list li").count() == 1 and "예산안 1조 2천억" in pg.inner_text(".ai-summary-list") and pg.evaluate("(() => { const s = document.querySelector('.ai-summary'); const b = document.querySelector('.art-body'); return !!s && !!b && (s.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 && s.previousElementSibling.classList.contains('art-figure'); })()"), pg.locator(".ai-summary-list li").count())
    pg.locator(".ai-summary").scroll_into_view_if_needed()
    pg.wait_for_timeout(250)
    pg.screenshot(path=os.path.join(DL, "onjo_news_ai_summary.png"))
    pg.evaluate("window.scrollTo(0,0)")
    check("기자명·입력 시각", "김도윤 기자" in pg.inner_text(".art-meta") and "입력 2026." in pg.inner_text(".art-meta"))
    check("본문 말머리 [온조데일리]", pg.locator(".lead-prefix").first.inner_text() == "[온조데일리]")
    check("본문 문단 수(4문단)", pg.locator(".art-body p").count() >= 4, pg.locator(".art-body p").count())
    check("대표 이미지 + 캡션 형식(설명 / 사진=기관)", pg.locator(".art-figure img").count() == 1 and pg.locator(".art-figure figcaption").inner_text().strip() == "세종시의회 청사 전경 / 사진=세종시의회", pg.locator(".art-figure figcaption").inner_text() if pg.locator(".art-figure figcaption").count() else "no caption")
    check("SNS 공유 버튼 4종(X·FB·네이버·복사) + 본문 위 인쇄 버튼 분리", pg.locator(".art-tools .sh-btn").count() == 4 and pg.locator(".art-tools button[data-print]").count() == 1 and "인쇄" in pg.inner_text(".art-tools button[data-print]") and pg.locator(".art-tools button[data-print] svg").count() == 1, (pg.locator(".art-tools .sh-btn").count(), pg.locator(".art-tools button[data-print]").count()))
    check("본문 위 툴바: 글자 크기 버튼(가−/가+)", pg.locator(".art-tools [data-font-dec]").count() == 1 and pg.locator(".art-tools [data-font-inc]").count() == 1 and "가" in pg.inner_text(".art-tools [data-font-dec]") and "+" in pg.inner_text(".art-tools [data-font-inc]"))
    fs_before = pg.evaluate("parseFloat(getComputedStyle(document.querySelector('.art-body')).fontSize)")
    pg.click(".art-tools [data-font-inc]")
    fs_after = pg.evaluate("parseFloat(getComputedStyle(document.querySelector('.art-body')).fontSize)")
    check("글자 크기 가+ 클릭 → 본문 1px 확대", fs_after == fs_before + 1, (fs_before, fs_after))
    pg.click(".art-tools [data-font-dec]")
    check("독자 기사 메타: 입력 시각만 표시(수정 시각 미노출)", "수정" not in pg.inner_text(".art-meta") and "입력" in pg.inner_text(".art-meta"), pg.inner_text(".art-meta"))
    pg.emulate_media(media="print")
    pr = pg.evaluate("(() => { const vis = (s) => { const e = document.querySelector(s); if (!e) return null; const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; }; return { header: vis('.site-header'), nav: vis('.nav-classic'), side: vis('.article-side'), tools: vis('.art-tools'), share: vis('.share'), related: vis('.related'), ad: vis('.ad-slot'), title: vis('.art-title'), meta: vis('.art-meta'), reporter: vis('.art-meta .art-reporter'), fig: vis('.art-figure'), body: vis('.art-body'), copy: vis('.copyright-line') }; })()")
    check("@media print: 제목·기자명·입력시간·대표사진·본문·저작권만 인쇄(헤더/광고/사이드/툴바/공유/관련기사 숨김)", pr["header"] is False and pr["nav"] is False and pr["side"] is False and pr["tools"] is False and pr["share"] is False and pr["related"] is False and pr["ad"] is False and pr["title"] is True and pr["meta"] is True and pr["reporter"] is True and pr["fig"] is True and pr["body"] is True and pr["copy"] is True, pr)
    pg.emulate_media(media="screen")
    check("X 공유 링크", "twitter.com/intent/tweet" in (pg.locator(".art-tools .sh-x").get_attribute("href") or ""))
    check("기자 이메일 링크", pg.locator("a.reporter-mail").count() == 1 and "mailto:doyun@onjodaily.kr" in pg.locator("a.reporter-mail").get_attribute("href"))
    check("독자 후원 카드 노출", pg.locator(".donate-card").count() == 1 and "123-456-789012" in pg.inner_text(".donate-card"))
    check("저작권 문구", "무단 전재 및 재배포 금지" in pg.inner_text(".copyright-line"))
    check("본문 중간 배너 삽입(article_mid)", pg.locator(".art-body .ad-mid img").count() == 1)
    check("기사 하단 배너(article_bottom)", pg.locator(".ad-bottom img").count() == 1)
    check("관련 기사 3건", pg.locator(".related .card").count() == 3, pg.locator(".related .card").count())
    check("기사 사이드 랭킹 7건(많이 본 뉴스 최대 7개)", pg.locator(".article-side .rank-item").count() == 7)
    heads = pg.evaluate("({pub: document.querySelector('meta[property=\"article:published_time\"]')?.content || '', mod: document.querySelector('meta[property=\"article:modified_time\"]')?.content || '', ogt: document.querySelector('meta[property=\"og:type\"]')?.content || '', sec: document.querySelector('meta[property=\"article:section\"]')?.content || '', canon: document.querySelector('link[rel=canonical]')?.href || '', ld: Array.from(document.querySelectorAll('script[type=\"application/ld+json\"]')).map(s=>s.textContent).join('')})")
    check("SEO 메타(og:type=article, published/modified, section)", heads["ogt"] == "article" and heads["pub"].startswith("2026-") and heads["mod"].startswith("2026-") and heads["sec"] == "정치", heads)
    check("canonical = https://onjodaily.kr/article/1", heads["canon"] == "https://onjodaily.kr/article/1", heads["canon"])
    check("JSON-LD NewsArticle", '"@type":"NewsArticle"' in heads["ld"] and '"datePublished"' in heads["ld"] and '"publisher"' in heads["ld"])
    check("기사 PC 가로 오버플로 없음", overflow_x(pg) == 0, overflow_x(pg))
    autoscroll(pg)
    pg.wait_for_timeout(400)
    mi = missing_images(pg)
    check("기사 페이지 이미지 모두 로드", len(mi) == 0, mi[:3])
    pg.evaluate("window.scrollTo(0,0)")
    pg.wait_for_timeout(300)
    pg.screenshot(path=os.path.join(SHOTS, "pc_article.png"), full_page=True)
    print("   shot -> pc_article.png")

    # --- shorts / video article
    pg.goto(BASE + "/article/8", wait_until="networkidle")
    check("쇼츠 기사: 9:16 영상 임베드", pg.locator(".video-embed.is-shorts video").count() == 1 and ".mp4" in (pg.locator(".video-embed.is-shorts video").get_attribute("src") or ""))
    check("쇼츠 기사: 포스터 이미지", pg.locator(".art-figure img").count() == 1)
    pg.goto(BASE + "/article/11", wait_until="networkidle")
    check("와이드 영상 기사: 16:9 영상", pg.locator(".video-embed:not(.is-shorts) video").count() == 1)

    # --- search
    section("Search & category")
    pg.goto(BASE + "/search?q=%EC%98%88%EC%82%B0", wait_until="networkidle")  # 예산
    n = pg.locator(".list-card").count()
    check("검색 ‘예산’ 결과 ≥ 2", n >= 2 and "예산" in pg.inner_text(".list-cards"), n)
    check("검색 결과 건수 표시", "총" in pg.inner_text(".page-desc") and "건" in pg.inner_text(".page-desc"), pg.inner_text(".page-desc"))
    check("검색 페이지 noindex", pg.locator('meta[name="robots"]').get_attribute("content") == "noindex,follow")
    pg.screenshot(path=os.path.join(SHOTS, "search.png"), full_page=True)
    pg.goto(BASE + "/search?q=" + urllib.parse.quote("존재하지않는검색어xyz"), wait_until="networkidle")
    check("검색 결과 없음 안내", "검색 결과가 없습니다" in pg.inner_text(".listing-main"))

    pg.goto(BASE + "/category/politics", wait_until="networkidle")
    check("카테고리 /category/politics 목록", pg.locator(".list-card").count() >= 3 and "정치" in pg.inner_text(".page-head h1"), pg.locator(".list-card").count())
    check("카테고리 네비 활성 표시", pg.locator(".nav-item.is-active").inner_text() == "정치")
    pg.screenshot(path=os.path.join(SHOTS, "category.png"), full_page=True)

    pg.goto(BASE + "/videos", wait_until="networkidle")
    check("영상 전체보기 /videos (제목 ‘영상’ · 영상 기사만 목록)", pg.locator(".page-head h1").inner_text().strip() == "영상" and pg.locator(".list-card").count() >= 4 and pg.locator(".list-card .tb-video").count() >= 4 and pg.locator(".list-card .tb-photo").count() == 0 and "총" in pg.inner_text(".page-desc"), pg.locator(".list-card").count())
    pg.goto(BASE + "/photos", wait_until="networkidle")
    check("포토 전체보기 /photos (제목 ‘포토’ · 포토 기사만 목록)", pg.locator(".page-head h1").inner_text().strip() == "포토" and pg.locator(".list-card").count() >= 2 and pg.locator(".list-card .tb-photo").count() >= 2 and pg.locator(".list-card .tb-video").count() == 0, pg.locator(".list-card").count())

    # --- report form
    section("Report form (/report)")
    pg.goto(BASE + "/report", wait_until="networkidle")
    check("제보 폼 표시", pg.locator("form.report-form").count() == 1)
    pg.fill("input[name=name]", "홍길동")
    pg.fill("input[name=contact]", "010-1234-5678")
    pg.fill("input[name=email]", "reporter@example.com")
    pg.fill("input[name=title]", "도로 포트홀 제보합니다")
    pg.fill("textarea[name=body]", "세종로 100번길 부근에 큰 포트홀이 생겨 차량이 위험합니다. 빠른 보수가 필요해 보입니다.")
    pg.check("input[name=consent]")
    pg.click("form.report-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("제보 접수 완료 화면", pg.locator(".report-done").count() == 1 and "제보가 접수되었습니다" in pg.inner_text(".report-done"))
    m = re.search(r"#(\d+)", pg.inner_text(".report-done"))
    report_id = int(m.group(1)) if m else None
    check("제보 접수번호 발급", report_id is not None, pg.inner_text(".report-done")[:80])
    pg.screenshot(path=os.path.join(SHOTS, "report_done.png"), full_page=True)
    # validation error path
    pg.goto(BASE + "/report", wait_until="networkidle")
    pg.fill("input[name=contact]", "010")
    pg.fill("textarea[name=body]", "x")
    pg.click("form.report-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("제보 폼 유효성 검사(5자 미만 거부)", pg.locator(".alert-err").count() == 1, pg.locator(".alert-err").inner_text() if pg.locator(".alert-err").count() else "")

    # --- legal · media pages
    section("Legal & media pages (/about, /ombudsman, /ethics, /copyright, /email-policy)")
    expect_links = [
        ("/about", "매체소개"), ("/terms", "이용약관"), ("/privacy", "개인정보처리방침"), ("/youth", "청소년보호정책"),
        ("/ombudsman", "고충처리인"), ("/ethics", "윤리강령"), ("/copyright", "저작권보호정책"),
        ("/email-policy", "이메일무단수집거부"), ("/report", "기사제보"),
    ]
    pg.goto(BASE + "/", wait_until="networkidle")
    fl = pg.evaluate("Array.from(document.querySelectorAll('footer .fl-links a')).map(function(a){ return [a.getAttribute('href'), a.innerText.trim()]; })")
    check("푸터 법적 링크 9종 표준 순서(매체소개→이용약관→개인정보처리방침→청소년보호정책→고충처리인→윤리강령→저작권보호정책→이메일무단수집거부→기사제보)", fl == [[h, t] for h, t in expect_links], fl)
    footer = pg.inner_text("footer")
    check("푸터 법적 정보 줄에 고충처리인 표시", "고충처리인" in footer and "김도윤 (news@onjodaily.kr)" in footer, footer[-300:])
    for path in ["/terms", "/privacy", "/youth", "/about", "/ombudsman", "/ethics", "/copyright", "/email-policy"]:
        s, html, _ = http_get(path)
        ok_links = all(('href="%s"' % h) in html for h, _ in expect_links)
        check("법적 페이지 %s HTTP 200·제호 반영·푸터 링크 9종" % path, s == 200 and "온조데일리" in html and ok_links, (s, ok_links))

    pg.goto(BASE + "/about", wait_until="networkidle")
    check("/about 매체소개 H1·canonical·태그라인", pg.locator("h1").inner_text() == "매체소개" and pg.locator('link[rel=canonical]').get_attribute("href") == "https://onjodaily.kr/about" and "세종의 오늘을 가장 먼저 기록하는 지역 언론" in pg.inner_text(".page-head .page-desc"), pg.inner_text(".page-head"))
    ab_txt = pg.inner_text(".policy-body")
    check("/about 매체 소개문 표시(관리자 입력 about_text)", "세종특별자치시를 무대로" in ab_txt and "인터넷신문" in ab_txt)
    info = pg.inner_text(".about-info")
    check("/about 등록 정보(제호·등록번호·등록일·발행인·편집인·고충처리인·주소·전화·이메일)", all(k in info for k in ["제호", "온조데일리", "등록번호", "세종 아00001", "등록일", "2026-12-01", "발행인", "김도윤", "편집인", "이서연", "고충처리인", "주소", "세종특별자치시 한누리대로 100", "전화", "044-000-0000", "이메일", "news@onjodaily.kr"]), info[:300])
    ab_ld = pg.evaluate("Array.from(document.querySelectorAll('script[type=\"application/ld+json\"]')).map(function(s){ return s.textContent; }).join('')")
    check("/about JSON-LD NewsMediaOrganization + 정책 링크", '"NewsMediaOrganization"' in ab_ld and "https://onjodaily.kr/ethics" in ab_ld and "https://onjodaily.kr/ombudsman" in ab_ld)
    check("/about PC 가로 오버플로 없음", overflow_x(pg) == 0, overflow_x(pg))
    pg.screenshot(path=os.path.join(SHOTS, "about.png"), full_page=True)
    print("   shot -> about.png")

    pg.goto(BASE + "/ombudsman", wait_until="networkidle")
    check("/ombudsman 고충처리인 카드(김도윤·mailto news@onjodaily.kr)", pg.locator(".omb-card .omb-name").inner_text().strip() == "김도윤" and pg.locator(".omb-card a[href='mailto:news@onjodaily.kr']").count() == 1 and pg.locator(".omb-card a[href='/report']").count() == 1, pg.locator(".omb-card").inner_text() if pg.locator(".omb-card").count() else "")
    om_txt = pg.inner_text(".policy-body")
    check("/ombudsman 정정·반론·추후보도 청구 절차 4단계", pg.locator(".policy-steps li").count() == 4 and "정정보도·반론보도·추후보도" in om_txt)
    check("/ombudsman 언론 피해 구제(언론중재 및 피해구제 등에 관한 법률·언론중재위원회) + 제보/메일 연결", "언론중재 및 피해구제 등에 관한 법률" in om_txt and "언론중재위원회" in om_txt and pg.locator(".policy-body .policy-cta a[href='/report']").count() == 1 and pg.locator(".policy-body .policy-cta a[href='mailto:news@onjodaily.kr']").count() == 1)
    check("/ombudsman PC 가로 오버플로 없음", overflow_x(pg) == 0, overflow_x(pg))
    pg.screenshot(path=os.path.join(SHOTS, "ombudsman.png"), full_page=True)
    print("   shot -> ombudsman.png")

    pg.goto(BASE + "/ethics", wait_until="networkidle")
    et_txt = pg.inner_text(".policy-body")
    check("/ethics 언론윤리강령·편집규약(정론직필·편집 독립성·오보 정정·제보자 보호)", "언론윤리강령" in pg.inner_text(".page-head h1") and all(k in et_txt for k in ["정론직필", "편집의 독립성", "정정보도·반론보도·추후보도", "제보자 보호"]))
    check("/ethics PC 가로 오버플로 없음", overflow_x(pg) == 0, overflow_x(pg))
    pg.screenshot(path=os.path.join(SHOTS, "ethics.png"), full_page=True)
    print("   shot -> ethics.png")

    pg.goto(BASE + "/copyright", wait_until="networkidle")
    cp_txt = pg.inner_text(".policy-body")
    check("/copyright 저작권보호정책(귀속·무단 전재·AI 크롤링 금지·이용 허락 문의)", "저작권보호정책" in pg.inner_text(".page-head h1") and all(k in cp_txt for k in ["저작권의 귀속", "무단 전재·재배포 금지", "AI 크롤링", "이용 허락", "news@onjodaily.kr"]))
    check("/copyright PC 가로 오버플로 없음", overflow_x(pg) == 0, overflow_x(pg))
    pg.screenshot(path=os.path.join(SHOTS, "copyright.png"), full_page=True)
    print("   shot -> copyright.png")

    pg.goto(BASE + "/email-policy", wait_until="networkidle")
    ep_txt = pg.inner_text(".policy-body")
    check("/email-policy 이메일무단수집거부(정보통신망법 제50조의2·처벌 안내)", "이메일무단수집거부" in pg.inner_text(".page-head h1") and all(k in ep_txt for k in ["제50조의2", "전자우편주소", "무단으로 수집", "1년 이하의 징역"]))
    check("/email-policy PC 가로 오버플로 없음", overflow_x(pg) == 0, overflow_x(pg))
    pg.screenshot(path=os.path.join(SHOTS, "email_policy.png"), full_page=True)
    print("   shot -> email_policy.png")

    check("PC 리더 콘솔/JS 오류 없음", len(errors) == 0, errors[:3])

    # ------------------------------------------------------------ Mobile 390x844
    section("Reader — Mobile 390x844 (classic)")
    mctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="ko-KR", is_mobile=True, has_touch=True, device_scale_factor=1,
                               user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")
    mpg = mctx.new_page()
    merrors = []
    mpg.on("pageerror", lambda e: merrors.append(str(e)))
    mpg.goto(BASE + "/", wait_until="networkidle", timeout=45000)
    check("모바일 홈 200", "온조데일리" in mpg.title())
    check("모바일 가로 오버플로 없음(390px)", overflow_x(mpg) == 0, overflow_x(mpg))
    check("모바일 카테고리 가로 스크롤 바", mpg.evaluate("(() => { const n = document.querySelector('.nav-list'); return n && n.scrollWidth > n.clientWidth + 20; })()"))
    check("모바일 상단 검색창", mpg.locator(".mast-right .search-form").is_visible())
    check("모바일 톱기사/티커", mpg.locator(".ticker").is_visible() and "세종시의회" in mpg.inner_text(".hero-main-title"))
    check("모바일 배너 표시", mpg.locator(".ad-top img").is_visible())
    autoscroll(mpg, step=500)
    mpg.wait_for_timeout(500)
    mi = missing_images(mpg)
    check("모바일 홈 이미지 모두 로드", len(mi) == 0, mi[:3])
    mpg.evaluate("window.scrollTo(0,0)")
    mpg.wait_for_timeout(300)
    mpg.screenshot(path=os.path.join(SHOTS, "mobile_main.png"), full_page=True)
    print("   shot -> mobile_main.png")
    sh = mpg.evaluate("document.documentElement.scrollHeight")

    mpg.goto(BASE + "/article/1", wait_until="networkidle")
    check("모바일 기사 오버플로 없음", overflow_x(mpg) == 0, overflow_x(mpg))
    check("모바일 기사 제목/본문/후원카드", "세종시의회" in mpg.inner_text(".art-title") and mpg.locator(".donate-card").is_visible())
    check("모바일 공유 버튼 아이콘형", mpg.locator(".share-bottom .sh-btn").first.is_visible() and mpg.locator(".share-bottom .sh-btn").count() == 5)
    check("모바일 기사 본문 위 인쇄·글자크기 버튼 노출", mpg.locator(".art-tools button[data-print]").is_visible() and mpg.locator(".art-tools [data-font-inc]").is_visible() and mpg.locator(".art-tools .art-share").is_hidden())
    autoscroll(mpg, step=500)
    mpg.wait_for_timeout(400)
    check("모바일 기사 이미지 로드", len(missing_images(mpg)) == 0, missing_images(mpg)[:2])
    mpg.evaluate("window.scrollTo(0,0)")
    mpg.wait_for_timeout(300)
    mpg.screenshot(path=os.path.join(SHOTS, "mobile_article.png"), full_page=True)
    mpg.goto(BASE + "/about", wait_until="networkidle")
    check("모바일 /about 오버플로 없음 + 등록 정보 표시", overflow_x(mpg) == 0 and "등록 정보" in mpg.inner_text(".policy-body") and "세종특별자치시 한누리대로 100" in mpg.inner_text(".about-info"), overflow_x(mpg))
    mfl = mpg.evaluate("(() => { const l = document.querySelector('footer .fl-links'); const links = Array.from(l.querySelectorAll('a')).map(function(a){ const b = a.getBoundingClientRect(); return { t: a.innerText.trim(), l: Math.round(b.left), r: Math.round(b.right), y: Math.round(b.top) }; }); return { count: links.length, offscreen: links.filter(function(x){ return x.r > window.innerWidth + 1 || x.l < -1; }).length, rows: new Set(links.map(function(x){ return x.y; })).size, pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()")
    check("모바일 푸터 법적 링크 9종 줄바꿈 표시(화면 이탈·가로 오버플로 없음)", mfl["count"] == 9 and mfl["offscreen"] == 0 and mfl["rows"] >= 2 and mfl["pageOverflow"] == 0, mfl)
    autoscroll(mpg, step=500)
    mpg.wait_for_timeout(300)
    mpg.screenshot(path=os.path.join(SHOTS, "mobile_about.png"), full_page=True)
    print("   shot -> mobile_about.png")
    mpg.goto(BASE + "/ombudsman", wait_until="networkidle")
    check("모바일 /ombudsman 오버플로 없음", overflow_x(mpg) == 0, overflow_x(mpg))
    mpg.goto(BASE + "/", wait_until="networkidle")
    check("모바일 리더 JS 오류 없음", len(merrors) == 0, merrors[:3])

    return {"pctx": ctx, "pg": pg, "mctx": mctx, "mpg": mpg, "report_id": report_id}


# ================================================================== 3. ADMIN CMS
def run_admin_tests(browser, reader):
    section("Admin CMS — auth & dashboard")
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR", device_scale_factor=1)
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("dialog", lambda d: d.accept())

    pg.goto(BASE + "/admin", wait_until="networkidle")
    check("/admin 미로그인 → 로그인 페이지 리다이렉트", "/admin/login" in pg.url and pg.locator("form.adm-login-form").count() == 1, pg.url)
    check("로그인 페이지에 제호 표시", "온조데일리" in pg.inner_text(".adm-login-name"))
    pg.fill("input[name=username]", ADMIN_ID)
    pg.fill("input[name=password]", "wrong-password")
    pg.click("form.adm-login-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("잘못된 비밀번호 → 오류 메시지", "올바르지 않습니다" in flash_text(pg), flash_text(pg))
    pg.fill("input[name=username]", ADMIN_ID)
    pg.fill("input[name=password]", ADMIN_PW)
    pg.click("form.adm-login-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("로그인 성공 → /admin 대시보드", pg.url.rstrip("/").endswith("/admin") and pg.locator(".stat-grid").count() == 1, pg.url)
    stats_txt = pg.inner_text(".stat-grid")
    check("대시보드 통계 카드(전체 기사·노출 중·등록대기·엠바고·배너·제보)", all(k in stats_txt for k in ["전체 기사", "노출 중", "등록대기", "엠바고 예약", "활성 배너", "새 제보"]), stats_txt[:80])
    check("대시보드 저장 용량 30GB 플랜 표시", "30GB" in pg.inner_text(".adm-content") and pg.locator(".storage .bar i").count() == 1)
    check("대시보드에 적용 타입 표시(정통 종합형 A)", "정통 종합형" in pg.inner_text(".adm-content") and "타입 A" in pg.inner_text(".adm-content"))
    check("세션 쿠키(HttpOnly) 발급", any(c["name"] == "ns_sid" and c.get("httpOnly") for c in ctx.cookies()))
    pg.screenshot(path=os.path.join(SHOTS, "admin_dashboard.png"), full_page=True)
    print("   shot -> admin_dashboard.png")
    check("관리자 PC 오버플로 없음", overflow_x(pg) == 0, overflow_x(pg))

    section("Admin — articles list / editor / create / publish / delete")
    pg.goto(BASE + "/admin/articles", wait_until="networkidle")
    rows = pg.locator(".articles-table tbody tr").count()
    check("기사 목록 테이블(15건 이상)", rows >= 15, rows)
    check("상태 탭(전체·즉시출력·등록대기·엠바고 예약)", pg.locator(".adm-tab").count() == 4)
    pg.goto(BASE + "/admin/articles?status=embargo", wait_until="networkidle")
    check("엠바고 탭: 예약 기사(청년 주거지원) 표시", "청년 주거지원" in pg.inner_text(".articles-table") and "엠바고 예약" in pg.inner_text(".articles-table"))
    pg.goto(BASE + "/admin/articles?status=draft", wait_until="networkidle")
    check("등록대기 탭: API 검증 기사·물가 대책 표시", "E2E API 검증 기사" in pg.inner_text(".articles-table") and "물가 안정 대책" in pg.inner_text(".articles-table"))
    pg.goto(BASE + "/admin/articles?status=published&q=" + urllib.parse.quote("예산안"), wait_until="networkidle")
    check("기사 검색(관리자) ‘예산안’", pg.locator(".articles-table tbody tr").count() >= 1 and "예산안" in pg.inner_text(".articles-table"))

    # new article via editor
    pg.goto(BASE + "/admin/articles/new", wait_until="networkidle")
    check("기사 작성 화면 로드", pg.locator("#editorForm").count() == 1)
    check("상태 라디오 3종(즉시출력/엠바고 예약/등록대기)", pg.locator("input[name=status]").count() == 3)
    check("엠바고 시각 필드 숨김(즉시출력 선택 시)", not pg.locator("#embargoField").is_visible())
    pg.check("input[name=status][value=embargo]")
    check("엠바고 선택 → 예약 시각 필드 표시", pg.locator("#embargoField").is_visible())
    # --- 편집기 오른쪽 사이드바 배치 · 발행 설정 UX · 기자명 자동완성 · 유튜브 URL 전용
    check("대표 이미지 · 미디어 카드: 오른쪽 사이드바(.editor-side)로 이동", pg.locator(".editor-side .adm-card", has_text="대표 이미지 · 미디어").count() == 1 and pg.locator(".editor-main", has_text="대표 이미지 · 미디어").count() == 0)
    radio_vals = pg.evaluate("Array.from(document.querySelectorAll('.status-radios input[name=status]')).map(r => r.value)")
    check("발행 설정 라디오 순서: 즉시출력 → 등록대기 → 엠바고 예약", radio_vals == ["published", "draft", "embargo"], radio_vals)
    emb_pos = pg.evaluate("(() => { const f = document.querySelector('#embargoField'); if (!f) return null; const prev = f.previousElementSibling; const radios = prev ? Array.from(prev.querySelectorAll('.status-radio')) : []; const last = radios[radios.length - 1]; return { prevIsRadios: !!(prev && prev.classList.contains('status-radios')), count: radios.length, lastIsEmbargo: !!(last && last.querySelector('input[value=embargo]')), sameCard: !!(f.closest('.adm-card') && f.closest('.adm-card').querySelector('.status-radios')) }; })()")
    check("엠바고 해제 시각 필드 = 엠바고 예약 선택 박스 바로 아래(같은 카드)", bool(emb_pos) and emb_pos["prevIsRadios"] and emb_pos["count"] == 3 and emb_pos["lastIsEmbargo"] and emb_pos["sameCard"], emb_pos)
    ev = pg.input_value("input[name=embargo_at]")
    now_kst = datetime.datetime.now(datetime.timezone.utc).astimezone(datetime.timezone(datetime.timedelta(hours=9)))
    ev_ok = bool(re.match(r"^\d{4}-\d{2}-\d{2}T\d{2}:00$", ev))
    try:
        ev_dt = datetime.datetime.strptime(ev, "%Y-%m-%dT%H:%M").replace(tzinfo=datetime.timezone(datetime.timedelta(hours=9)))
        ev_ok = ev_ok and ev_dt > now_kst - datetime.timedelta(seconds=5) and (ev_dt - now_kst) <= datetime.timedelta(hours=1, seconds=5)
    except Exception:
        ev_ok = False
    ev_date_ok = ev.startswith(now_kst.strftime("%Y-%m-%d")) or (now_kst.hour == 23 and ev.startswith((now_kst + datetime.timedelta(days=1)).strftime("%Y-%m-%d")))
    check("새 기사 엠바고 해제 시각 기본값: 한국시간 오늘 날짜 + 다음 정각(datetime-local)", ev_ok and ev_date_ok, ev)
    check("새 기사 기자명·이메일 자동 기본값(로그인 사용자·settings.email)", pg.input_value("input[name=reporter]") == inst["admin"].get("name") and pg.input_value("input[name=reporter_email]") == "news@onjodaily.kr", (pg.input_value("input[name=reporter]"), pg.input_value("input[name=reporter_email]")))
    dl_opts = pg.evaluate("Array.from(document.querySelectorAll('#reporterNameList option')).map(o => o.value)")
    check("기자명 datalist: 사용자 + 기존 기사 기자명(중복 제거)", inst["admin"].get("name") in dl_opts and "김도윤 기자" in dl_opts and "이서연 기자" in dl_opts and len(dl_opts) == len(set(dl_opts)) and len(dl_opts) >= 7, dl_opts)
    check("영상 MP4 파일 업로드 UI 제거 · 유튜브/쇼츠 URL 전용", pg.locator("#editorForm input[type=file][name=video]").count() == 0 and pg.locator("select[name=article_type] option[value=video]").inner_text().strip() == "영상 (유튜브·쇼츠)" and "YouTube / Shorts URL" in (pg.get_attribute("input[name=video_url]", "placeholder") or ""), pg.get_attribute("input[name=video_url]", "placeholder"))
    pg.check("input[name=status][value=published]")
    pg.fill("input[name=title]", "e2e 편집기 검증 기사: 세종시 도서관 주말 연장 운영")
    pg.fill("textarea[name=subtitle]", "내년 1월부터 주말 밤 10시까지…시민 이용 편의 높여")
    pg.fill("textarea[name=body]", "세종시가 내년 1월부터 지역 도서관 주말 운영 시간을 밤 10시까지 연장한다.\n\n시는 시민 의견을 반영해 시범 운영 후 확대 여부를 결정할 계획이다.\n\n자세한 일정은 시 홈페이지에서 확인할 수 있다.")
    pg.select_option("select[name=category_id]", label="사회")
    pg.fill("input[name=reporter]", "테스트 기자")
    pg.fill("input[name=reporter_email]", "test@onjodaily.kr")
    pg.set_input_files("#editorForm input[name=image]", os.path.join(ASSETS, "a4_snow.jpg"))
    pg.fill("input[name=image_caption]", "세종시 도서관 전경")
    pg.fill("input[name=image_credit]", "세종시")
    pg.wait_for_timeout(400)
    check("이미지 선택 → 미리보기 표시", pg.locator("#imgPreview img").count() == 1)
    unstick(pg)
    pg.screenshot(path=os.path.join(SHOTS, "admin_editor_new.png"), full_page=True)
    pg.click("#editorForm button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("기사 저장 → 즉시출력 플래시", "즉시출력" in flash_text(pg) and "/admin/articles" in pg.url, flash_text(pg))
    pg.goto(BASE + "/admin/articles?q=e2e+%ED%8E%B8%EC%A7%91%EA%B8%B0", wait_until="networkidle")
    first_href = pg.locator(".td-article-title").first.get_attribute("href") or ""
    m = re.search(r"/admin/articles/(\d+)/edit", first_href)
    new_id = int(m.group(1)) if m else None
    check("작성 기사 목록에 등록", new_id is not None and "도서관 주말 연장" in pg.inner_text(".articles-table"), first_href)

    st, pub_html, _ = http_get("/article/%s" % new_id)
    check("작성 기사 독자 화면 즉시 노출", st == 200 and "도서관 주말 연장" in pub_html and "[온조데일리]" in pub_html)
    check("업로드 image + /uploads 경로", "/uploads/" in pub_html and "세종시 도서관 전경 / 사진=세종시" in pub_html)

    pg.goto(BASE + "/admin/articles/%s/edit" % new_id, wait_until="networkidle")
    check("기사 수정 화면: 기존 값 로드 + 관리자 내부에 입력·수정 시각 표시", pg.input_value("input[name=title]").startswith("e2e 편집기 검증 기사") and pg.locator("#imgPreview img").count() == 1 and "수정" in pg.inner_text(".kv"))
    check("기사 수정 화면: 저장된 기자명 유지(기본값으로 덮어쓰지 않음)", pg.input_value("input[name=reporter]") == "테스트 기자" and pg.input_value("input[name=reporter_email]") == "test@onjodaily.kr", (pg.input_value("input[name=reporter]"), pg.input_value("input[name=reporter_email]")))
    s, el = api("GET", "/api/onjo/articles?status=embargo&limit=50")
    emb_items = [x for x in el.get("articles", []) if x.get("embargo_at")]
    if emb_items:
        e0 = emb_items[0]
        pg.goto(BASE + "/admin/articles/%s/edit" % e0["id"], wait_until="networkidle")
        want_emb = (datetime.datetime.fromisoformat(e0["embargo_at"].replace("Z", "+00:00")) + datetime.timedelta(hours=9)).strftime("%Y-%m-%dT%H:%M")
        check("기사 수정 화면: 저장된 엠바고 해제 시각 유지", pg.input_value("input[name=embargo_at]") == want_emb and pg.locator("input[name=status][value=embargo]").is_checked(), (pg.input_value("input[name=embargo_at]"), want_emb))
        pg.goto(BASE + "/admin/articles/%s/edit" % new_id, wait_until="networkidle")
    unstick(pg)
    pg.screenshot(path=os.path.join(SHOTS, "admin_editor_edit.png"), full_page=True)
    pg.fill("textarea[name=subtitle]", "내년 1월부터 주말 밤 10시까지…시범 운영 후 확대 검토")
    pg.click("#editorForm button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("기사 수정 저장 플래시", "수정 저장" in flash_text(pg), flash_text(pg))
    st, pub_html, _ = http_get("/article/%s" % new_id)
    check("수정 내용 독자 화면 반영(수정 시각은 독자 화면 미노출, DB·관리자에만 보관)", "시범 운영 후 확대 검토" in pub_html and "수정 2026." not in pub_html and "입력 2026." in pub_html)
    # delete from editor
    pg.click(".editor-delete button")
    pg.wait_for_load_state("networkidle")
    check("기사 삭제 플래시", "삭제했습니다" in flash_text(pg), flash_text(pg))
    st, _, _ = http_get("/article/%s" % new_id)
    check("삭제 후 독자 화면 404", st == 404, st)

    section("Admin — banners")
    pg.goto(BASE + "/admin/banners", wait_until="networkidle")
    nb = pg.locator(".adm-table tbody tr").count()
    check("배너 목록(상단·사이드·띠·기사하단·본문중간·헤더 = 6건)", nb == 6, nb)
    check("배너 위치 라벨 표시", all(k in pg.inner_text(".adm-table") for k in ["상단 리더보드", "사이드바", "섹션 사이 띠배너", "기사 하단", "본문 중간", "헤더 우측"]), pg.inner_text(".adm-table")[:120])

    # --- 「배너 위치·권장 사이즈 안내」 카드 (미니 배치도 + 9개 위치 안내표 + API 키)
    guide = pg.locator("#bannerGuide")
    gtxt = guide.inner_text() if guide.count() else ""
    check("배너 위치·권장 사이즈 안내 카드 표시(펼침)", guide.count() == 1 and guide.evaluate("d => d.open") and "배너 위치 · 권장 사이즈 안내" in gtxt, gtxt[:80])
    check("안내표: 위치 9개 행 + 위치명", pg.locator("#bannerGuide .bg-row").count() == 9 and all(k in gtxt for k in ["상단 리더보드", "헤더 우측", "사이드바", "섹션 사이 띠배너", "본문 중간", "기사 하단", "메인 팝업", "좌측 날개 배너", "우측 날개 배너"]), pg.locator("#bannerGuide .bg-row").count())
    check("안내표: 온조 배너 API 키 이름 9종 표기", all(k in gtxt for k in ["top", "header", "side", "strip", "article_mid", "article_bottom", "popup", "wing_left", "wing_right"]))
    check("안내표: 권장 사이즈 + 모바일 자동 축소(320×80·320×100)", all(k in gtxt for k in ["728×90", "234×60", "300×80", "300×250", "970×90", "1200×90", "580×90", "480×600", "500×500", "160×600", "320×80", "320×100", "모바일에서는 표시 안 됨"]))
    side_row = pg.locator('#bannerGuide .bg-row[data-pos="side"]').inner_text()
    strip_row = pg.locator('#bannerGuide .bg-row[data-pos="strip"]').inner_text()
    popup_row = pg.locator('#bannerGuide .bg-row[data-pos="popup"]').inner_text()
    wl_row = pg.locator('#bannerGuide .bg-row[data-pos="wing_left"]').inner_text()
    wr_row = pg.locator('#bannerGuide .bg-row[data-pos="wing_right"]').inner_text()
    check("안내표 side: 기본 300×80 ~ 최대 300×250 (다단 가능) · 사이드바 상단 많이 본 뉴스 위", "300×80" in side_row and "기본" in side_row and "300×250" in side_row and "다단" in side_row and "많이 본 뉴스" in side_row and "사이드바 상단" in side_row, side_row)
    check("안내표 strip: 1개 전체(970×90·1200×90) / 2개 나란히(각 580×90)", "970×90" in strip_row and "1200×90" in strip_row and "2개 나란히" in strip_row and "580×90" in strip_row, strip_row)
    check("안내표 popup: 480×600·500×500 + 오늘 하루 보지 않기", "480×600" in popup_row and "500×500" in popup_row and "오늘 하루 보지 않기" in popup_row, popup_row)
    check("안내표 날개: wing_left·wing_right 160×600 + 1580px 이상 PC 전용", "160×600" in wl_row and "160×600" in wr_row and "1580" in wl_row and "PC 전용" in wl_row, (wl_row, wr_row))
    wire = pg.evaluate("""(() => { const slots = Array.from(document.querySelectorAll('#bannerGuide .bg-slot, #bannerGuide .bg-bar')); const keys = slots.map(s => s.innerText.replace(/\\s+/g, ' ').trim()); const over = slots.filter(s => s.scrollWidth > s.clientWidth + 1).map(s => s.innerText.replace(/\\s+/g, ' ').trim()); const pages = Array.from(document.querySelectorAll('#bannerGuide .bg-wire')).map(w => { const r = w.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; }); return { n: slots.length, keys, over, pages, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    joined = " | ".join(wire["keys"])
    check("미니 배치도: 메인·기사 2장 + 슬롯 12개(9개 위치 번호·키)", len(wire["pages"]) == 2 and wire["n"] == 12 and all(k in joined for k in ["1 top", "2 header", "3 side", "4 strip", "5 article_mid", "6 article_bottom", "7 popup", "8 wing_left", "9 wing_right"]) and sum(1 for k in wire["keys"] if k.startswith("3 side")) == 2, wire["keys"])
    check("미니 배치도: 슬롯 문구 잘림·가로 넘침 없음", len(wire["over"]) == 0 and wire["overflow"] == 0 and all(p["w"] >= 260 and p["h"] >= 200 for p in wire["pages"]), wire)
    pg.screenshot(path=os.path.join(SHOTS, "admin_banner_guide.png"), full_page=True)
    print("   shot -> admin_banner_guide.png")

    # --- 안내 카드: 등록·수정 화면에도 표시 + 위치 선택지 문구
    pg.goto(BASE + "/admin/banners/new", wait_until="networkidle")
    sel_txt = pg.locator('select[name="position"] option').all_inner_texts()
    check("배너 등록 화면: 위치·사이즈 안내 카드 표시", pg.locator("#bannerGuide").count() == 1 and pg.locator("#bannerGuide").evaluate("d => d.open") and pg.locator("#bannerGuide .bg-row").count() == 9, pg.locator("#bannerGuide .bg-row").count())
    check("배너 등록 화면: 위치 선택지에 side 300×80·strip 1개/2개·popup·날개 표기", any("300×80" in t and "300×250" in t for t in sel_txt) and any("2개 나란히" in t and "580×90" in t for t in sel_txt) and any("메인 팝업" in t and "480×600" in t for t in sel_txt) and any("좌측 날개" in t and "160×600" in t for t in sel_txt) and any("우측 날개" in t for t in sel_txt), sel_txt)
    check("배너 등록 화면: 권장 규격 안내문 갱신", "사이드바 300×80" in pg.inner_text(".editor-main") and "580×90" in pg.inner_text(".editor-main"))
    pg.goto(BASE + "/admin/banners", wait_until="networkidle")
    edit_href = pg.locator(".adm-table tbody tr", has_text="상단 리더보드").locator("a", has_text="수정").get_attribute("href") or ""
    pg.goto(BASE + edit_href, wait_until="networkidle")
    check("배너 수정 화면: 위치·사이즈 안내 카드 표시", pg.locator("#bannerGuide").count() == 1 and pg.locator("#bannerGuide .bg-row").count() == 9 and pg.locator("#bannerGuide").evaluate("d => d.open"), edit_href)
    pg.goto(BASE + "/admin/banners", wait_until="networkidle")

    # --- 사이드바 기본 300×80 배너: 홈·기사 PC와 모바일에서 비율 그대로 깔끔하게 출력되는지
    rpg, mpg = reader["pg"], reader["mpg"]
    s, b = api("POST", "/api/onjo/banners", {"position": "side", "title": "E2E 사이드 300x80 검증", "image_base64": png_data_url(300, 80), "link_url": "/category/society"})
    check("사이드바 300×80 배너 등록(API)", s == 201 and b.get("position") == "side", (s, b))
    rpg.goto(BASE + "/", wait_until="networkidle")
    sd = rpg.evaluate("""(() => { const img = Array.from(document.querySelectorAll('.ad-side img')).find(i => i.naturalWidth === 300 && i.naturalHeight === 80); if (!img) return null; const r = img.getBoundingClientRect(); const it = img.closest('.ad-item').getBoundingClientRect(); return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, itemW: Math.round(it.width * 10) / 10, itemH: Math.round(it.height * 10) / 10, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("홈 사이드바 300×80: 비율 유지·찌그러짐/여백 없음(PC)", bool(sd) and abs(sd["w"] / sd["h"] - 300 / 80) / (300 / 80) < 0.02 and abs(sd["itemH"] - sd["h"]) <= 1 and abs(sd["itemW"] - sd["w"]) <= 1 and 295 <= sd["w"] <= 325 and 78 <= sd["h"] <= 88 and sd["overflow"] == 0, sd)
    rpg.goto(BASE + "/article/1", wait_until="networkidle")
    sd2 = rpg.evaluate("""(() => { const img = Array.from(document.querySelectorAll('.article-side .ad-side img')).find(i => i.naturalWidth === 300 && i.naturalHeight === 80); if (!img) return null; const r = img.getBoundingClientRect(); const col = img.closest('.article-side').getBoundingClientRect(); return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, colW: Math.round(col.width * 10) / 10, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("기사 우측 사이드바 300×80: 열 폭에 맞춰 비율 유지(PC)", bool(sd2) and abs(sd2["w"] / sd2["h"] - 300 / 80) / (300 / 80) < 0.02 and abs(sd2["w"] - sd2["colW"]) <= 1 and sd2["colW"] >= 290 and sd2["overflow"] == 0, sd2)
    mpg.goto(BASE + "/", wait_until="networkidle")
    mpg.locator(".home-side .ad-side").scroll_into_view_if_needed()
    mpg.wait_for_timeout(800)
    sd3 = mpg.evaluate("""(() => { const img = Array.from(document.querySelectorAll('.ad-side img')).find(i => i.naturalWidth === 300 && i.naturalHeight === 80); if (!img) return null; const r = img.getBoundingClientRect(); return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, vw: innerWidth, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("모바일: 사이드바 300×80 배너 화면 안에 비율 유지 출력", bool(sd3) and abs(sd3["w"] / sd3["h"] - 300 / 80) / (300 / 80) < 0.02 and sd3["w"] <= sd3["vw"] - 24 and sd3["overflow"] == 0, sd3)

    # --- 섹션 사이 띠배너 1개(가운데 1열) → 2개(PC 2열 나란히 · 모바일 1열)
    rpg.goto(BASE + "/", wait_until="networkidle")
    one = rpg.evaluate("""(() => { const slot = document.querySelector('.ad-strip'); if (!slot) return null; const items = Array.from(slot.querySelectorAll('.ad-item')); if (!items.length) return null; const sr = slot.getBoundingClientRect(); const r = items[0].getBoundingClientRect(); const img = items[0].querySelector('img'); const ir = img.getBoundingClientRect(); return { cls: slot.className, n: items.length, centerOff: Math.round(Math.abs((r.left + r.right) / 2 - (sr.left + sr.right) / 2)), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, ratioDiff: Math.abs((ir.width / ir.height) - (img.naturalWidth / img.naturalHeight)) / (img.naturalWidth / img.naturalHeight) }; })()""")
    check("띠배너 1개: 1열 가운데 정렬(2열 클래스 없음)", bool(one) and one["n"] == 1 and "is-2col" not in one["cls"] and one["centerOff"] <= 1 and one["ratioDiff"] < 0.02, one)
    s, b = api("POST", "/api/onjo/banners", {"position": "strip", "title": "E2E 띠배너 580x90 검증", "image_base64": png_data_url(580, 90), "link_url": "/category/society"})
    check("띠배너 두 번째(580×90) 등록(API)", s == 201 and b.get("position") == "strip", (s, b))
    rpg.goto(BASE + "/", wait_until="networkidle")
    two = rpg.evaluate("""(() => { const slot = document.querySelector('.ad-strip'); if (!slot) return null; const items = Array.from(slot.querySelectorAll('.ad-item')); const cs = getComputedStyle(slot); const rects = items.map(it => { const r = it.getBoundingClientRect(); const img = it.querySelector('img'); const ir = img.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, nw: img.naturalWidth, nh: img.naturalHeight, ratioDiff: Math.abs((ir.width / ir.height) - (img.naturalWidth / img.naturalHeight)) / (img.naturalWidth / img.naturalHeight) }; }); return { cls: slot.className, n: items.length, display: cs.display, rects, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    same_row = bool(two) and two["n"] == 2 and abs((two["rects"][0]["t"] + two["rects"][0]["b"]) / 2 - (two["rects"][1]["t"] + two["rects"][1]["b"]) / 2) <= 2
    check("띠배너 2개: PC 2열 나란히(is-2col grid · 같은 행 · 같은 폭 · 겹침 없음)", bool(two) and two["n"] == 2 and "is-2col" in two["cls"] and two["display"] == "grid" and same_row and two["rects"][0]["r"] <= two["rects"][1]["l"] and abs(two["rects"][0]["w"] - two["rects"][1]["w"]) <= 1 and two["overflow"] == 0 and all(x["ratioDiff"] < 0.02 for x in two["rects"]), two)
    wide = [x for x in two["rects"] if x["nw"] == 580 and x["nh"] == 90]
    check("띠배너 2개: 580×90 배너 자동 맞춤(약 568×88, 비율 유지)", bool(wide) and 555 <= wide[0]["w"] <= 590 and 84 <= wide[0]["h"] <= 93 and wide[0]["ratioDiff"] < 0.02, wide)
    rpg.locator(".ad-strip").scroll_into_view_if_needed()
    rpg.wait_for_timeout(200)
    rpg.locator(".ad-strip").screenshot(path=os.path.join(SHOTS, "strip_2col_pc.png"))
    mpg.goto(BASE + "/", wait_until="networkidle")
    two_m = mpg.evaluate("""(() => { const slot = document.querySelector('.ad-strip'); if (!slot) return null; const items = Array.from(slot.querySelectorAll('.ad-item')); const cs = getComputedStyle(slot); return { cols: cs.gridTemplateColumns, n: items.length, rects: items.map(it => { const r = it.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }; }), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("띠배너 2개 모바일: 1열 세로 정렬·화면 안에 꽉 맞음·가로 넘침 없음", bool(two_m) and two_m["n"] == 2 and len(two_m["cols"].split(" ")) == 1 and two_m["rects"][0]["b"] <= two_m["rects"][1]["t"] and all(x["l"] >= 0 and x["r"] <= 390 for x in two_m["rects"]) and two_m["overflow"] == 0, two_m)
    mpg.locator(".ad-strip").scroll_into_view_if_needed()
    mpg.wait_for_timeout(200)
    mpg.locator(".ad-strip").screenshot(path=os.path.join(SHOTS, "strip_2col_mobile.png"))

    # toggle OFF header banner then verify home
    hdr_row = pg.locator(".adm-table tbody tr", has_text="헤더 우측")
    hdr_row.locator("button", has_text="OFF 전환").click()
    pg.wait_for_load_state("networkidle")
    check("배너 OFF 전환 플래시", "게재 OFF" in flash_text(pg), flash_text(pg))
    st, home_html, _ = http_get("/")
    check("OFF 배너 홈에서 제거", "ad-header" not in home_html)
    hdr_row = pg.locator(".adm-table tbody tr", has_text="헤더 우측")
    hdr_row.locator("button", has_text="ON 전환").click()
    pg.wait_for_load_state("networkidle")
    st, home_html, _ = http_get("/")
    check("배너 ON 복원 → 홈에 다시 표시", "ad-header" in home_html)
    # create via admin UI then delete
    pg.goto(BASE + "/admin/banners/new", wait_until="networkidle")
    pg.fill("input[name=title]", "e2e 임시 배너")
    pg.select_option("select[name=position]", "side")
    pg.fill("input[name=link_url]", "/category/society")
    pg.set_input_files('form.editor-form input[name="image"]', os.path.join(ASSETS, "banner_side.png"))
    pg.click("form.editor-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("배너 등록 플래시", "배너가 등록되었습니다" in flash_text(pg), flash_text(pg))
    st, home_html, _ = http_get("/")
    check("관리자 등록 배너 홈 노출", "e2e 임시 배너" in home_html)
    pg.locator(".adm-table tbody tr", has_text="e2e 임시 배너").locator("button", has_text="삭제").click()
    pg.wait_for_load_state("networkidle")
    check("배너 삭제 플래시", "삭제했습니다" in flash_text(pg), flash_text(pg))
    # cleanup: side 300×80 · strip 580×90 verification banners
    for t in ["E2E 사이드 300x80 검증", "E2E 띠배너 580x90 검증"]:
        pg.locator(".adm-table tbody tr", has_text=t).locator("button", has_text="삭제").click()
        pg.wait_for_load_state("networkidle")
        check("%s 배너 정리 삭제" % t, "삭제했습니다" in flash_text(pg), flash_text(pg))
    # delete the article_mid test banner (from API) → article body no longer has mid banner
    pg.locator(".adm-table tbody tr", has_text="E2E 본문 중간 배너").locator("button", has_text="삭제").click()
    pg.wait_for_load_state("networkidle")
    st, art_html, _ = http_get("/article/1")
    check("본문 중간 배너 삭제 후 기사에서 제거", "ad-mid" not in art_html)

    # --- 메인 팝업(popup) 배너: 메인 첫 화면 레이어 팝업 · 닫기(×) / 오늘 하루 보지 않기
    s, b = api("POST", "/api/onjo/banners", {"position": "popup", "title": "E2E 메인 팝업 480x600", "image_base64": png_data_url(480, 600), "link_url": "/category/society"})
    check("메인 팝업 배너 등록(API · position=popup)", s == 201 and b.get("position") == "popup", (s, b))
    temp_titles = ["E2E 메인 팝업 480x600"]
    rpg.evaluate("window.localStorage.clear()")
    rpg.goto(BASE + "/", wait_until="networkidle")
    pp = rpg.evaluate("""(() => { const root = document.getElementById('homePopup'); if (!root) return null; const card = root.querySelector('.home-popup-card'); const img = card.querySelector('img'); const cr = card.getBoundingClientRect(); const ir = img.getBoundingClientRect(); const link = card.querySelector('.home-popup-link'); return { hidden: root.hidden, disp: getComputedStyle(root).display, pos: getComputedStyle(root).position, cards: root.querySelectorAll('.home-popup-card').length, nw: img.naturalWidth, nh: img.naturalHeight, w: Math.round(cr.width), h: Math.round(cr.height), l: Math.round(cr.left), r: Math.round(cr.right), t: Math.round(cr.top), b: Math.round(cr.bottom), ratioDiff: Math.abs((ir.width / ir.height) - (img.naturalWidth / img.naturalHeight)) / (img.naturalWidth / img.naturalHeight), href: link ? link.getAttribute('href') : '', today: !!card.querySelector('[data-popup-today]'), close: !!card.querySelector('[data-popup-close]'), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("메인 팝업: 첫 화면 레이어(fixed)로 표시 · 480×600 비율 유지 · 중앙 정렬", bool(pp) and pp["hidden"] is False and pp["disp"] == "flex" and pp["pos"] == "fixed" and pp["cards"] == 1 and pp["nw"] == 480 and pp["nh"] == 600 and pp["ratioDiff"] < 0.01 and abs((pp["l"] + pp["r"]) / 2 - 720) <= 1 and pp["t"] >= 0 and pp["b"] <= 900 and pp["overflow"] == 0, pp)
    check("메인 팝업: 이미지 클릭 링크(/category/society) + 닫기·오늘 하루 보지 않기 버튼", bool(pp) and pp["href"] == "/category/society" and pp["today"] and pp["close"], pp)
    rpg.screenshot(path=os.path.join(SHOTS, "popup_home_pc.png"))
    rpg.locator(".home-popup-close").first.click()
    rpg.wait_for_timeout(150)
    check("메인 팝업 닫기(×): 즉시 닫힘", rpg.locator("#homePopup").count() == 0)
    rpg.reload(wait_until="networkidle")
    check("닫기(×)는 저장되지 않음 → 새로고침 시 다시 표시", rpg.locator("#homePopup").count() == 1 and rpg.locator("#homePopup").evaluate("r => !r.hidden"))
    rpg.locator(".home-popup-today").first.click()
    rpg.wait_for_timeout(150)
    ls = rpg.evaluate("Object.assign({}, localStorage)")
    hide_keys = [k for k in ls if k.startswith("onjo_popup_hide_")]
    now_ms = int(time.time() * 1000)
    check("오늘 하루 보지 않기: 팝업 닫힘 + localStorage에 다음 자정까지 저장", rpg.locator("#homePopup").count() == 0 and len(hide_keys) == 1 and int(ls[hide_keys[0]]) > now_ms and int(ls[hide_keys[0]]) <= now_ms + 25 * 3600 * 1000, ls)
    rpg.goto(BASE + "/", wait_until="networkidle")
    check("오늘 하루 보지 않기: 같은 날 새로고침·재방문 시 팝업 숨김", rpg.locator("#homePopup").count() == 0)
    rpg.evaluate("window.localStorage.clear()")
    rpg.goto(BASE + "/", wait_until="networkidle")
    check("숨김 기록 삭제 후 다시 방문 → 팝업 표시", rpg.locator("#homePopup").count() == 1 and rpg.locator("#homePopup").evaluate("r => !r.hidden"))
    # 2개 등록 → PC 2개 나란히 · 모바일 1열 중앙 정렬 (position 한글 별칭 '팝업' 사용)
    s, b = api("POST", "/api/onjo/banners", {"position": "팝업", "title": "E2E 메인 팝업 2 (한글 별칭)", "image_base64": png_data_url(500, 500), "link_url": "/report"})
    check("메인 팝업 2번째 등록(한글 별칭 '팝업' → popup)", s == 201 and b.get("position") == "popup", (s, b))
    temp_titles.append("E2E 메인 팝업 2 (한글 별칭)")
    rpg.evaluate("window.localStorage.clear()")
    rpg.goto(BASE + "/", wait_until="networkidle")
    p2 = rpg.evaluate("""(() => { const root = document.getElementById('homePopup'); if (!root) return null; const cards = Array.from(root.querySelectorAll('.home-popup-card')).map(c => { const r = c.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; }); return { isTwo: !!root.querySelector('.home-popup-cards.is-two'), cards, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("메인 팝업 2개: PC에서 2개 나란히(2열) 정렬", bool(p2) and p2["isTwo"] and len(p2["cards"]) == 2 and p2["cards"][0]["r"] <= p2["cards"][1]["l"] and p2["overflow"] == 0, p2)
    rpg.locator("#homePopup").screenshot(path=os.path.join(SHOTS, "popup_two_pc.png"))
    mpg.evaluate("window.localStorage.clear()")
    mpg.goto(BASE + "/", wait_until="networkidle")
    p2m = mpg.evaluate("""(() => { const root = document.getElementById('homePopup'); if (!root) return null; const cards = Array.from(root.querySelectorAll('.home-popup-card')).map(c => { const r = c.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width) }; }); return { hidden: root.hidden, cards, vw: innerWidth, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("메인 팝업 2개 모바일: 1열 중앙 정렬·화면 안에 맞춤·가로 넘침 없음", bool(p2m) and p2m["hidden"] is False and len(p2m["cards"]) == 2 and p2m["cards"][0]["b"] <= p2m["cards"][1]["t"] and all(c["l"] >= 0 and c["r"] <= p2m["vw"] and abs((c["l"] + c["r"]) / 2 - p2m["vw"] / 2) <= 2 for c in p2m["cards"]) and p2m["overflow"] == 0, p2m)
    mpg.screenshot(path=os.path.join(SHOTS, "popup_two_mobile.png"))

    # --- 좌·우 날개 배너(160×600): 넓은 PC(1920)에서만 고정 표시, 1440·모바일은 숨김
    for pos, title in [("wing_left", "E2E 좌측 날개 160x600"), ("우측날개", "E2E 우측 날개 160x600")]:
        s, b = api("POST", "/api/onjo/banners", {"position": pos, "title": title, "image_base64": png_data_url(160, 600), "link_url": "/category/politics"})
        temp_titles.append(title)
        check("날개 배너 등록(API · position=%s)" % pos, s == 201 and b.get("position") in ("wing_left", "wing_right"), (s, b))
    wctx = browser.new_context(viewport={"width": 1920, "height": 1000}, locale="ko-KR", device_scale_factor=1)
    wpg = wctx.new_page()
    wpg.goto(BASE + "/", wait_until="networkidle")
    wpg.evaluate("window.localStorage.clear()")
    wpg.goto(BASE + "/", wait_until="networkidle")
    wg = wpg.evaluate("""(() => { const box = (sel) => { const el = document.querySelector(sel); if (!el) return null; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); const img = el.querySelector('img'); const ir = img ? img.getBoundingClientRect() : null; return { disp: cs.display, pos: cs.position, l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), imgW: ir ? Math.round(ir.width) : 0, imgH: ir ? Math.round(ir.height) : 0 }; }; const cont = document.querySelector('main .container'); const cr = cont ? cont.getBoundingClientRect() : null; return { left: box('.wing-banner.wing-left'), right: box('.wing-banner.wing-right'), contL: cr ? Math.round(cr.left) : null, contR: cr ? Math.round(cr.right) : null, vw: innerWidth, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("날개 배너(1920px): 좌·우 fixed 고정 표시 · 160×600 비율 유지", bool(wg["left"]) and bool(wg["right"]) and wg["left"]["disp"] == "block" and wg["right"]["disp"] == "block" and wg["left"]["pos"] == "fixed" and wg["right"]["pos"] == "fixed" and wg["left"]["w"] == 160 and wg["left"]["h"] == 600 and wg["right"]["w"] == 160 and wg["right"]["h"] == 600 and wg["left"]["imgW"] == 160 and wg["left"]["imgH"] == 600 and wg["right"]["imgW"] == 160 and wg["right"]["imgH"] == 600 and wg["overflow"] == 0, wg)
    check("날개 배너(1920px): 본문 영역을 가리지 않음(좌측은 본문 왼쪽 밖 · 우측은 본문 오른쪽 밖)", wg["left"]["r"] <= wg["contL"] and wg["right"]["l"] >= wg["contR"] and wg["left"]["l"] >= 0 and wg["right"]["r"] <= wg["vw"], wg)
    wpg.evaluate("window.scrollTo(0, 1200)")
    wpg.wait_for_timeout(150)
    wtop = wpg.evaluate("Math.round(document.querySelector('.wing-banner.wing-left').getBoundingClientRect().top)")
    check("날개 배너(1920px): 스크롤해도 같은 자리(top 130px)에 고정", 125 <= wtop <= 135, wtop)
    wpg.locator(".home-popup-close").first.click()
    wpg.wait_for_timeout(150)
    wpg.screenshot(path=os.path.join(SHOTS, "wing_banners_1920.png"))
    wctx.close()
    rpg.goto(BASE + "/", wait_until="networkidle")
    check("날개 배너(1440px 노트북): 자동 숨김", rpg.evaluate("Array.from(document.querySelectorAll('.wing-banner')).every(w => getComputedStyle(w).display === 'none')"))
    mpg.goto(BASE + "/", wait_until="networkidle")
    check("날개 배너(모바일 390px): 자동 숨김", mpg.evaluate("Array.from(document.querySelectorAll('.wing-banner')).every(w => getComputedStyle(w).display === 'none')"))

    # cleanup: popup · wing verification banners
    pg.goto(BASE + "/admin/banners", wait_until="networkidle")
    for t in temp_titles:
        pg.locator(".adm-table tbody tr", has_text=t).locator("button", has_text="삭제").click()
        pg.wait_for_load_state("networkidle")
        check("%s 정리 삭제" % t, "삭제했습니다" in flash_text(pg), flash_text(pg))
    rpg.evaluate("window.localStorage.clear()")
    rpg.goto(BASE + "/", wait_until="networkidle")
    check("팝업·날개 정리 후 메인: 레이어 팝업·날개 배너 없음", rpg.locator("#homePopup").count() == 0 and rpg.locator(".wing-banner").count() == 0)
    pg.screenshot(path=os.path.join(SHOTS, "admin_banners.png"), full_page=True)

    section("Admin — categories")
    pg.goto(BASE + "/admin/categories", wait_until="networkidle")
    check("카테고리 6개 초기 목록", pg.locator(".cats-table tbody tr").count() == 6, pg.locator(".cats-table tbody tr").count())
    pg.fill(".inline-form input[name=name]", "스포츠")
    pg.click(".inline-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("카테고리 추가 플래시", "추가했습니다" in flash_text(pg), flash_text(pg))
    st, home_html, _ = http_get("/")
    check("추가 카테고리 네비·홈 반영", '/category/sports' in home_html and "스포츠" in home_html)
    row = pg.locator(".cats-table tbody tr").filter(has=pg.locator('input[name=name][value="스포츠"]'))
    row.locator("input[name=name]").fill("스포츠·레저")
    row.locator("button", has_text="저장").click()
    pg.wait_for_load_state("networkidle")
    check("카테고리 이름 수정", 'value="스포츠·레저"' in pg.content() and "저장했습니다" in flash_text(pg), flash_text(pg))
    row = pg.locator(".cats-table tbody tr").filter(has=pg.locator('input[name=name][value="스포츠·레저"]'))
    row.locator("button", has_text="삭제").click()
    pg.wait_for_load_state("networkidle")
    check("카테고리 삭제", "삭제했습니다" in flash_text(pg) and pg.locator(".cats-table tbody tr").count() == 6, flash_text(pg))

    section("Admin — reports")
    pg.goto(BASE + "/admin/reports", wait_until="networkidle")
    rtxt = pg.inner_text(".adm-content")
    check("독자 제보 폼 접수건이 관리자에 표시", "도로 포트홀 제보합니다" in rtxt and "홍길동" in rtxt and "010-1234-5678" in rtxt)
    check("새 제보 배지 표시", pg.locator(".adm-badge").count() >= 1 and "확인 대기" in rtxt)
    pg.locator(".report-card", has_text="도로 포트홀").locator("button", has_text="처리 완료").click()
    pg.wait_for_load_state("networkidle")
    check("제보 처리 완료 전환", "처리 완료" in flash_text(pg) and "처리 완료" in pg.inner_text(".report-card"), flash_text(pg))
    pg.screenshot(path=os.path.join(SHOTS, "admin_reports.png"), full_page=True)

    return {"actx": ctx, "apg": pg, "errors": errors}


def run_admin_settings_tests(browser, reader, admin, api_info):
    section("Admin — settings, one-click layout type switch (A → B → C → A)")
    pg = admin["apg"]
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    check("설정 화면: 레이아웃 타입 카드 3종", pg.locator(".type-card").count() == 3 and all(k in pg.inner_text(".type-switch") for k in ["정통 종합형", "모던 와이드형", "속보 브리핑형"]), pg.inner_text(".type-switch")[:120])
    check("설정 화면: 플랜 30GB + 저장 용량 바", "30GB" in pg.inner_text("#plan") and pg.locator("#plan .storage .bar i").count() == 1)
    api_key_field = pg.input_value("#apiKeyField")
    check("설정 화면: API 키 표시", api_key_field.startswith("onjo_live_") and api_key_field == KEY)
    check("설정 화면: 법적 정보 값 로드", pg.input_value("input[name=reg_number]") == "세종 아00001" and pg.input_value("input[name=publisher]") == "김도윤" and pg.input_value("input[name=youth_protector]") == "박지훈")
    check("설정 화면: 고충처리인·신문사(매체) 소개 값 로드", pg.input_value("input[name=ombudsman]") == "김도윤 (news@onjodaily.kr)" and "세종특별자치시를 무대로" in pg.input_value("textarea[name=about_text]"), pg.input_value("input[name=ombudsman]"))
    check("설정 화면: 대표 색상 프리셋 + 현재값", pg.input_value("#brandColorInput") == "#1E3A8A" and pg.locator(".swatch").count() == 8)
    unstick(pg)
    pg.screenshot(path=os.path.join(SHOTS, "admin_settings.png"), full_page=True)

    # --- one-click switch to magazine (B)
    pg.click('button.type-card[value="magazine"]')
    pg.wait_for_load_state("networkidle")
    check("타입 B 클릭 한 번 → 모던 와이드형 전환 플래시", "모던 와이드형" in flash_text(pg) and "타입 B" in flash_text(pg), flash_text(pg))
    check("대시보드/설정 표시가 타입 B로 갱신", "모던 와이드형" in pg.inner_text(".plan-badge"))
    pg.goto(BASE + "/", wait_until="networkidle")
    check("B 홈: data-type=magazine + 와이드 히어로", pg.get_attribute("body", "data-type") == "magazine" and pg.locator(".mag-hero").count() == 1 and "세종시의회" in pg.inner_text(".mag-hero-title"))
    check("B 홈: 와이드 컨테이너(1440px)", pg.evaluate("Math.round(document.querySelector('.mag-wrap').getBoundingClientRect().width)") >= 1380, pg.evaluate("Math.round(document.querySelector('.mag-wrap').getBoundingClientRect().width)"))
    check("B 홈: 풀폭 히어로 배너(전체 폭)", pg.evaluate("Math.round(document.querySelector('.mag-hero').getBoundingClientRect().width)") == 1440)
    mag_h = pg.evaluate("Math.round(document.querySelector('.mag-hero').getBoundingClientRect().height)")
    check("B 홈: 히어로 사진 높이 400~450px(균형)", 400 <= mag_h <= 450, mag_h)
    mag_title_fs = pg.evaluate("parseFloat(getComputedStyle(document.querySelector('.mag-hero-title')).fontSize)")
    check("B 홈: 히어로 제목 크기 48~56px", 48 <= mag_title_fs <= 56, mag_title_fs)
    b_fold = pg.evaluate("(() => { const h = document.querySelector('.mag-hero').getBoundingClientRect(); const ad = document.querySelector('.ad-wide'); const adr = ad ? ad.getBoundingClientRect() : null; const head = document.querySelector('.latest-section .mag-head').getBoundingClientRect(); const card = document.querySelector('.latest-section .card').getBoundingClientRect(); return { heroBottom: Math.round(h.bottom), adBottom: adr ? Math.round(adr.bottom) : null, headBottom: Math.round(head.bottom), cardTop: Math.round(card.top), vh: innerHeight }; })()")
    check("B 홈: 첫 화면에 히어로+띠배너+최신 뉴스 섹션 시작 노출(900px)", b_fold["heroBottom"] <= b_fold["vh"] and b_fold["adBottom"] is not None and b_fold["adBottom"] <= b_fold["vh"] and b_fold["headBottom"] <= b_fold["vh"] and b_fold["cardTop"] <= b_fold["vh"], b_fold)
    check("B 홈: 4열 카드 그리드", pg.evaluate("getComputedStyle(document.querySelector('.mag-cards')).gridTemplateColumns.split(' ').length") == 4)
    check("B 홈: 풀폭 영상·포토 갤러리 분리(영상 쇼츠 4 · 포토 2)", pg.locator(".mag-gallery .mag-gallery-block[data-media-section=\"video\"] h2").inner_text().strip() == "영상" and pg.locator(".mag-gallery .mag-gallery-block[data-media-section=\"photo\"] h2").inner_text().strip() == "포토" and pg.locator(".mag-gallery .shorts-card").count() == 4 and pg.locator(".mag-gallery .photo-card").count() == 2)
    check("B 홈: 다크 밴드 랭킹(7개) + 오피니언", pg.locator(".mag-band .rank-item").count() == 7 and pg.locator(".mag-band .opinion-box").count() == 1)
    check("B 홈: 가로 오버플로 없음", overflow_x(pg) == 0, overflow_x(pg))
    autoscroll(pg)
    pg.wait_for_timeout(600)
    mi = missing_images(pg)
    check("B 홈: 이미지 모두 로드", len(mi) == 0, mi[:3])
    pg.evaluate("window.scrollTo(0,0)")
    pg.wait_for_timeout(300)
    pg.screenshot(path=os.path.join(DL, "onjo_news_top_B.png"))
    print("   shot -> downloads/onjo_news_top_B.png (1440x900 first screen)")
    pg.screenshot(path=os.path.join(SHOTS, "type_B.png"), full_page=True)
    print("   shot -> type_B.png (height %s)" % pg.evaluate("document.documentElement.scrollHeight"))
    # mobile magazine
    mpg = reader["mpg"]
    mpg.goto(BASE + "/", wait_until="networkidle")
    check("B 홈 모바일: 오버플로 없음", overflow_x(mpg) == 0, overflow_x(mpg))
    check("B 홈 모바일: 히어로/갤러리", mpg.locator(".mag-hero").count() == 1 and mpg.locator(".mag-gallery .shorts-card").count() == 4)
    autoscroll(mpg, step=500)
    mpg.wait_for_timeout(500)
    mpg.evaluate("window.scrollTo(0,0)")
    mpg.wait_for_timeout(300)
    mpg.screenshot(path=os.path.join(SHOTS, "type_B_mobile.png"), full_page=True)

    # --- switch to briefing (C)
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.click('button.type-card[value="briefing"]')
    pg.wait_for_load_state("networkidle")
    check("타입 C 클릭 → 속보 브리핑형 전환 플래시", "속보 브리핑형" in flash_text(pg) and "타입 C" in flash_text(pg), flash_text(pg))
    pg.goto(BASE + "/", wait_until="networkidle")
    check("C 홈: data-type=briefing + 최상단 실시간 속보 타임라인", pg.get_attribute("body", "data-type") == "briefing" and pg.locator(".hdr-briefing .ticker-top").count() == 1 and pg.locator(".timeline .tl-item").count() >= 6)
    check("C 홈: 헤드라인 리스트 + 텍스트 중심", pg.locator(".brief-headlines li").count() == 5 and pg.locator(".brief-lead").count() == 1)
    check("C 홈: 우측 오피니언·인기 기사 1~7·배너", pg.locator(".brief-side .opinion-box").count() == 1 and pg.locator(".brief-side .rank-item").count() == 7 and pg.locator(".brief-side .ad-side img").count() == 1)
    check("C 홈: 가로 오버플로 없음", overflow_x(pg) == 0, overflow_x(pg))
    autoscroll(pg)
    pg.wait_for_timeout(500)
    check("C 홈: 이미지 모두 로드", len(missing_images(pg)) == 0, missing_images(pg)[:3])
    pg.evaluate("window.scrollTo(0,0)")
    pg.wait_for_timeout(300)
    pg.screenshot(path=os.path.join(DL, "onjo_news_top_C.png"))
    print("   shot -> downloads/onjo_news_top_C.png (1440x900 first screen)")
    pg.screenshot(path=os.path.join(SHOTS, "type_C.png"), full_page=True)
    print("   shot -> type_C.png (height %s)" % pg.evaluate("document.documentElement.scrollHeight"))
    mpg.goto(BASE + "/", wait_until="networkidle")
    check("C 홈 모바일: 오버플로 없음", overflow_x(mpg) == 0, overflow_x(mpg))
    autoscroll(mpg, step=500)
    mpg.wait_for_timeout(400)
    mpg.evaluate("window.scrollTo(0,0)")
    mpg.wait_for_timeout(300)
    mpg.screenshot(path=os.path.join(SHOTS, "type_C_mobile.png"), full_page=True)

    # --- back to classic (A) = final demo state
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.click('button.type-card[value="classic"]')
    pg.wait_for_load_state("networkidle")
    check("타입 A 복귀 → 정통 종합형 플래시", "정통 종합형" in flash_text(pg), flash_text(pg))
    pg.goto(BASE + "/", wait_until="networkidle")
    check("최종 상태: data-type=classic", pg.get_attribute("body", "data-type") == "classic")
    autoscroll(pg)
    pg.wait_for_timeout(600)
    pg.evaluate("window.scrollTo(0,0)")
    pg.wait_for_timeout(300)
    pg.screenshot(path=os.path.join(SHOTS, "type_A_final.png"), full_page=True)
    mpg.goto(BASE + "/", wait_until="networkidle")
    autoscroll(mpg, step=500)
    mpg.wait_for_timeout(500)
    mpg.evaluate("window.scrollTo(0,0)")
    mpg.wait_for_timeout(300)
    mpg.screenshot(path=os.path.join(SHOTS, "mobile_main_final.png"), full_page=True)

    # --- photo·video section position setting (after_hero / after_latest / bottom) on Type A
    section("Admin — 홈 섹션 배치(영상·포토 섹션 위치)")
    pos_ok = {}
    for pos_val in ["after_hero", "bottom", "after_latest"]:
        pg.goto(BASE + "/admin/settings", wait_until="networkidle")
        pg.select_option("select[name=video_section_position]", pos_val)
        pg.click("form.settings-form .sticky-save button[type=submit]")
        pg.wait_for_load_state("networkidle")
        pg.goto(BASE + "/", wait_until="networkidle")
        g = pg.evaluate("(() => { const v = document.querySelector('.video-section'); const p = document.querySelector('.photo-section'); const h = document.querySelector('.hero3'); const l = document.querySelector('.latest-section'); const c = document.querySelector('.cats-section'); if (!v || !p || !h || !l || !c) return null; const y = (e) => e.getBoundingClientRect().top + scrollY; const yb = (e) => e.getBoundingClientRect().bottom + scrollY; return { video: Math.round(y(v)), photo: Math.round(y(p)), heroBottom: Math.round(yb(h)), latest: Math.round(y(l)), latestBottom: Math.round(yb(l)), cats: Math.round(y(c)), catsBottom: Math.round(yb(c)) }; })()")
        order_ok = bool(g) and g["video"] < g["photo"]
        if pos_val == "after_hero":
            pos_ok[pos_val] = order_ok and g["video"] >= g["heroBottom"] - 2 and g["photo"] < g["latest"]
        elif pos_val == "bottom":
            pos_ok[pos_val] = order_ok and g["video"] >= g["catsBottom"] - 2
        else:
            pos_ok[pos_val] = order_ok and g["latestBottom"] - 2 <= g["video"] and g["photo"] < g["cats"]
        print("   pos=%-12s %s → %s" % (pos_val, g, pos_ok[pos_val]))
    check("영상·포토 섹션 위치 설정: 헤드라인 아래 → 맨 아래 → 최신 뉴스 아래(기본) 복원 (영상 → 포토 순서 유지)", all(pos_ok.values()) and len(pos_ok) == 3, pos_ok)

    # --- settings form save: verification codes
    section("Admin — settings save (SEARCH verification / donation / password / API key)")
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.fill("input[name=site_verification_naver]", "e2e-naver-verify-123")
    pg.fill("input[name=site_verification_google]", "e2e-google-verify-456")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("설정 저장 플래시", "설정이 저장되었습니다" in flash_text(pg), flash_text(pg))
    st, html, _ = http_get("/")
    check("naver/google 소유확인 메타태그 출력", '<meta name="naver-site-verification" content="e2e-naver-verify-123">' in html and '<meta name="google-site-verification" content="e2e-google-verify-456">' in html)
    # revert verification codes
    pg.fill("input[name=site_verification_naver]", "")
    pg.fill("input[name=site_verification_google]", "")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st, html, _ = http_get("/")
    check("소유확인 코드 비움 → 메타태그 제거", "naver-site-verification" not in html)

    # 고충처리인 · 신문사(매체) 소개 저장 → /ombudsman · /about 반영, 비우면 자동 기본값
    orig_omb = pg.input_value("input[name=ombudsman]")
    orig_about = pg.input_value("textarea[name=about_text]")
    pg.fill("input[name=ombudsman]", "박지훈 (ombudsman@onjodaily.kr)")
    pg.fill("textarea[name=about_text]", "E2E 매체 소개문 첫 문단입니다.\n\n둘째 문단입니다.")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st1, om_html, _ = http_get("/ombudsman")
    st2, ab_html, _ = http_get("/about")
    check("고충처리인·매체 소개 저장 → /ombudsman·/about 즉시 반영", st1 == 200 and st2 == 200 and "박지훈" in om_html and "mailto:ombudsman@onjodaily.kr" in om_html and "E2E 매체 소개문 첫 문단입니다." in ab_html and "<p>둘째 문단입니다.</p>" in ab_html, (st1, st2))
    pg.fill("input[name=ombudsman]", "")
    pg.fill("textarea[name=about_text]", "")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st1, om_html2, _ = http_get("/ombudsman")
    st2, ab_html2, _ = http_get("/about")
    check("about_text 비움 → 제호·지역·발행인 기반 기본 소개문 자동 생성", "온조데일리는 세종특별자치시를 무대로" in ab_html2 and "김도윤 발행인이 이끄는 지역 언론" in ab_html2)
    check("고충처리인 비움 → 편집인(이서연) 겸임 안내", "이서연" in om_html2 and "편집인 겸임" in om_html2)
    pg.fill("input[name=ombudsman]", orig_omb)
    pg.fill("textarea[name=about_text]", orig_about)
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st1, om_html3, _ = http_get("/ombudsman")
    st2, ab_html3, _ = http_get("/about")
    check("고충처리인·매체 소개 데모 값 복원", orig_omb in om_html3 and "세종특별자치시를 무대로" in ab_html3)

    # donation off → article page hides card; on → shows
    pg.uncheck("input[name=donation_enabled]")
    pg.select_option("select[name=plan]", "50GB")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st, art_html, _ = http_get("/article/1")
    check("후원 카드 OFF → 기사에서 숨김", "donate-card" not in art_html)
    # plan is a separate form (#plan)
    pg.select_option("select[name=plan]", "50GB")
    pg.click("form.plan-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("플랜 변경(30GB→50GB) 반영", "50GB" in pg.inner_text("#plan .plan-badge") and "50GB" in flash_text(pg), flash_text(pg))
    pg.select_option("select[name=plan]", "30GB")
    pg.click("form.plan-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("플랜 30GB 복원", "30GB" in pg.inner_text("#plan .plan-badge"))
    pg.check("input[name=donation_enabled]")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st, art_html, _ = http_get("/article/1")
    check("후원 카드 ON 복원 → 기사에 다시 표시", "donate-card" in art_html and "123-456-789012" in art_html)

    # ✨ AI 3줄 핵심 요약 ON/OFF
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.uncheck("input[name=show_ai_summary]")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st, art_off, _ = http_get("/article/1")
    check("AI 핵심 한 줄 요약 설정 OFF → 기사에서 숨김", "ai-summary" not in art_off)
    pg.check("input[name=show_ai_summary]")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st, art_on, _ = http_get("/article/1")
    check("AI 핵심 한 줄 요약 설정 ON → 본문 맨 위 한 줄 박스 노출", 'class="ai-summary is-single"' in art_on and art_on.count("ai-summary-dot") == 1 and "AI 핵심 한 줄 요약" in art_on and art_on.index("class=\"ai-summary") < art_on.index('class="art-body"'))

    # password change (wrong current → error; correct change → relogin with new; revert)
    pg.fill("input[name=current]", "not-my-password")
    pg.fill("input[name=next]", "TempPass!2026")
    pg.fill("input[name=confirm]", "TempPass!2026")
    pg.click("form.pw-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("비밀번호 변경: 현재 비밀번호 오류 거부", "현재 비밀번호가 올바르지 않습니다" in flash_text(pg), flash_text(pg))
    pg.fill("input[name=current]", ADMIN_PW)
    pg.fill("input[name=next]", "TempPass!2026")
    pg.fill("input[name=confirm]", "TempPass!2026")
    pg.click("form.pw-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("비밀번호 변경 성공", "비밀번호가 변경되었습니다" in flash_text(pg), flash_text(pg))
    # revert
    pg.fill("input[name=current]", "TempPass!2026")
    pg.fill("input[name=next]", ADMIN_PW)
    pg.fill("input[name=confirm]", ADMIN_PW)
    pg.click("form.pw-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("비밀번호 원복", "비밀번호가 변경되었습니다" in flash_text(pg), flash_text(pg))

    # API key regenerate → old key 401, new key works; persist to instance.json
    old_key = KEY
    pg.click('form[action="/admin/api-key/regenerate"] button[type=submit]')
    pg.wait_for_load_state("networkidle")
    check("API 키 재발급 플래시", "재발급" in flash_text(pg), flash_text(pg))
    new_key = pg.input_value("#apiKeyField")
    check("새 API 키 발급됨", new_key.startswith("onjo_live_") and new_key != old_key)
    s_old, _ = api("GET", "/api/onjo/articles", key=old_key)
    s_new, j_new = api("GET", "/api/onjo/articles", key=new_key)
    check("구 API 키 → 401 / 새 API 키 → 200", s_old == 401 and s_new == 200, (s_old, s_new))
    inst["apiKey"] = new_key
    inst["updatedAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    with open(INST_PATH, "w", encoding="utf-8") as f:
        json.dump(inst, f, ensure_ascii=False, indent=2)

    # cleanup: remove the throwaway API test article so the demo keeps only realistic entries
    pg.goto(BASE + "/admin/articles?q=E2E", wait_until="networkidle")
    for _ in range(5):
        row = pg.locator(".articles-table tbody tr", has_text="E2E API 검증 기사")
        if not row.count():
            break
        row.first.locator("button", has_text="삭제").click()
        pg.wait_for_load_state("networkidle")
        check("E2E 임시 기사 삭제 정리", "삭제했습니다" in flash_text(pg), flash_text(pg))

    # final clean dashboard capture (after cleanup, type restored to A, fresh API key)
    pg.goto(BASE + "/admin", wait_until="networkidle")
    check("최종 대시보드: 타입 A · 15건 · 새 제보 처리 상태", "정통 종합형" in pg.inner_text(".adm-content") and "15" in pg.inner_text(".stat-grid"))
    pg.screenshot(path=os.path.join(SHOTS, "admin_dashboard.png"), full_page=True)
    return new_key


def run_seo_tests():
    section("SEO endpoints")
    st, body, headers = http_get("/robots.txt")
    check("robots.txt 200 + Sitemap/Disallow", st == 200 and "Sitemap: https://onjodaily.kr/sitemap.xml" in body and "Disallow: /admin" in body and "Googlebot-News" in body, body[:100])
    st, body, headers = http_get("/sitemap.xml")
    check("sitemap.xml 200 + article/1 + category URL + lastmod", st == 200 and "<loc>https://onjodaily.kr/article/1</loc>" in body and "<loc>https://onjodaily.kr/category/politics</loc>" in body and "<lastmod>" in body and "<image:image>" in body, headers.get("Content-Type"))
    check("sitemap에 엠바고 예약 기사(14) 미포함", "/article/14</loc>" not in body)
    check("sitemap에 다른 테넌트/관리자 경로 미포함", "/admin" not in body.replace("/admin", "", 1) if False else "/admin" not in body)
    st, body, headers = http_get("/rss.xml")
    check("rss.xml 200 + RSS 2.0 + item + pubDate KST + enclosure", st == 200 and '<rss version="2.0"' in body and "<item>" in body and "+0900</pubDate>" in body and "<enclosure" in body and "예산안" in body, headers.get("Content-Type"))
    st, body, _ = http_get("/favicon.svg")
    check("favicon.svg 200 (브랜드 색)", st == 200 and "#1E3A8A" in body)


def main():
    section("Demo asset pre-check")
    for f in ["a1_council.jpg", "banner_top.png", "banner_header.png", "short_festival.mp4"]:
        check("asset " + f, os.path.exists(os.path.join(ASSETS, f)))

    api_info = run_api_tests()
    run_seo_tests()

    with sync_playwright() as p:
        browser = p.chromium.launch(args=[
            "--no-sandbox",
            "--host-resolver-rules=MAP onjodaily.kr 127.0.0.1, MAP www.onjodaily.kr 127.0.0.1",
            "--force-device-scale-factor=1",
        ])
        reader = run_reader_tests(browser)
        admin = run_admin_tests(browser, reader)
        run_admin_settings_tests(browser, reader, admin, api_info)
        check("관리자 페이지 JS 오류 없음", len(admin["errors"]) == 0, admin["errors"][:3])
        browser.close()

    # deliverables
    section("Deliverables → /workspace/downloads")
    copies = {
        "type_A_final.png": ["onjo_news_demo_type_A.png", "onjo_news_demo_pc_main.png"],
        "pc_article.png": ["onjo_news_demo_pc_article.png"],
        "admin_dashboard.png": ["onjo_news_demo_pc_admin.png", "onjo_news_demo_admin_dashboard.png"],
        "mobile_main_final.png": ["onjo_news_demo_mobile_main.png"],
        "type_B.png": ["onjo_news_demo_type_B.png"],
        "type_C.png": ["onjo_news_demo_type_C.png"],
        "admin_editor_new.png": ["onjo_news_demo_admin_editor.png"],
        "admin_settings.png": ["onjo_news_demo_admin_settings.png"],
        "mobile_article.png": ["onjo_news_demo_mobile_article.png"],
        "type_B_mobile.png": ["onjo_news_demo_type_B_mobile.png"],
        "type_C_mobile.png": ["onjo_news_demo_type_C_mobile.png"],
        "search.png": ["onjo_news_demo_search.png"],
        "category.png": ["onjo_news_demo_category.png"],
        "report_done.png": ["onjo_news_demo_report_done.png"],
        "admin_banners.png": ["onjo_news_demo_admin_banners.png"],
        "admin_banner_guide.png": ["onjo_admin_banner_guide.png"],
        "admin_reports.png": ["onjo_news_demo_admin_reports.png"],
    }
    for src, dests in copies.items():
        sp = os.path.join(SHOTS, src)
        if os.path.exists(sp):
            for d in dests:
                shutil.copyfile(sp, os.path.join(DL, d))
                print("   ->", os.path.join(DL, d))
        else:
            print("   MISSING", sp)

    passed = sum(1 for _, ok, _ in RESULTS if ok)
    failed = [(n, d) for n, ok, d in RESULTS if not ok]
    print("\n==================================================")
    print("E2E RESULT: %d passed, %d failed, %d total" % (passed, len(failed), len(RESULTS)))
    for n, d in failed:
        print("  FAILED:", n, "::", str(d)[:200])
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
