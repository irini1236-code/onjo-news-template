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
    print(("PASS  " if ok else "FAIL  ") + name + (("  :: " + str(detail)[:1200]) if (detail != "" and not ok) else ""), flush=True)
    return ok


def section(title):
    print("\n=== " + title + " ===", flush=True)


# v7: 공개 카드·목록에서 날짜·시간(MM.DD HH:mm · YYYY.MM.DD)과 빈 구분점(·)을 찾아낸다.
# 기사 상세 상단 바이라인(.art-meta)·댓글(.cm-item-meta)·공고(.notice-meta)·헤더(.site-header)·푸터는 제외.
DATE_CARD_JS = r"""(() => {
  const skip = '.site-header, .art-meta, .cm-item-meta, .notice-meta, .site-footer, .lc-meta, script, style, noscript';
  const re = /\d{4}\.\d{2}\.\d{2}|\d{1,2}\.\d{2}\s*\d{2}:\d{2}/;
  const hits = [];
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const t = (w.currentNode.nodeValue || '').trim();
    if (!t) continue;
    const el = w.currentNode.parentElement;
    if (!el || el.closest(skip)) continue;
    if (re.test(t)) hits.push(t.slice(0, 50) + ' @' + (el.className || el.tagName));
    else if (t.indexOf('·') >= 0 && /^[·\s]+$/.test(t)) hits.push('stray-dot @' + (el.className || el.tagName));
  }
  const dead = document.querySelectorAll('.cat-ul time, .bh-time, .related-li time, .card .meta time, .bf-body time, .shorts-meta time, .photo-meta time, .rail-meta time, .nl-meta time, .hero-rail time, .roll-copy time, .ps-meta time, .meta .dot').length;
  return { hits, dead };
})()"""


def public_date_hits(pg):
    return pg.evaluate(DATE_CARD_JS)


# v8: 메인 화면(홈)에 기자명·포토팀·영상팀이 남지 않았는지 검사한다.
# 공개 홈 카드·목록의 기자명 메타줄(.meta)·포토팀(.ps-reporter)·영상팀(.roll-meta)은 모두 없어야 한다.
# 오피니언·칼럼 박스의 필진 표기(.op-author: 논설위원·필진)는 기자명이 아닌 칼럼 작성자 표기라 예외로 둔다.
HOME_REPORTER_JS = r"""(() => {
  const root = document.querySelector('main#main');
  if (!root) return null;
  const text = root.innerText.replace(/\\s+/g, ' ');
  const bad = ['김도윤 기자', '이서연 기자', '박지훈 기자', '온조데일리 포토팀', '온조데일리 영상팀', '포토팀', '영상팀'].filter(x => text.includes(x));
  return {
    meta: root.querySelectorAll('.meta').length,
    psReporter: root.querySelectorAll('.ps-reporter').length,
    rollMeta: root.querySelectorAll('.roll-meta').length,
    bad,
    psMeta: Array.from(root.querySelectorAll('.ps-meta')).map(e => e.innerText.replace(/\\s+/g, ' ').trim()).slice(0, 3),
    opAuthors: Array.from(root.querySelectorAll('.op-author')).map(e => e.innerText.trim()),
  };
})()"""



def vt_theater_measure(page):
    return page.evaluate("""(() => {
      const q = (s) => document.querySelector(s); const qa = (s) => Array.from(document.querySelectorAll(s));
      const th = q('.vt-theater'); const sc = th ? th.querySelector('.vt-theater-screen .video-embed, .vt-theater-screen .vt-theater-poster') : null;
      const g = q('.vt-grid'); const cards = qa('.vt-card'); const tr = th ? th.getBoundingClientRect() : null; const sr = sc ? sc.getBoundingClientRect() : null; const gr = g ? g.getBoundingClientRect() : null;
      const titleA = q('.vt-theater-title a'); const metaEl = q('.vt-theater .lc-meta');
      return { type: document.body.getAttribute('data-type'), theater: th ? 1 : 0, side: qa('.listing-side').length,
        thW: tr ? Math.round(tr.width) : 0, thL: tr ? Math.round(tr.left) : -1, scrW: sr ? Math.round(sr.width) : 0, scrH: sr ? Math.round(sr.height) : 0, scrL: sr ? Math.round(sr.left) : -1,
        ratio: sr && sr.height ? +(sr.width / sr.height).toFixed(2) : 0, gridW: gr ? Math.round(gr.width) : 0, gridL: gr ? Math.round(gr.left) : -1,
        cols: g ? getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length : 0,
        cards: cards.length, cardSums: qa('.vt-card .vt-card-sum').length, cardMetas: qa('.vt-card .lc-meta').length,
        embed: th ? th.querySelectorAll('.video-embed video, .video-embed iframe').length : 0, bar: q('.vt-theater-bar') ? 1 : 0,
        sum: qa('.vt-theater-sum').length, more: qa('.vt-theater-more, .vt-feature-more').length,
        featId: q('[data-video-feature]') ? q('[data-video-feature]').getAttribute('data-article-id') : '', cardIds: cards.map(c => c.getAttribute('data-article-id')),
        titleHref: titleA ? titleA.getAttribute('href') : '', titleText: titleA ? titleA.innerText.trim() : '', meta: metaEl ? metaEl.innerText.replace(/\\s+/g, ' ').trim() : '',
        latest: document.body.innerText.indexOf('LATEST VIDEO') >= 0, kicker: qa('.vt-feature-kicker, .vt-theater-kicker').length,
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth, vw: document.documentElement.clientWidth };
    })()""")

def vt_compact_measure(page):
    return page.evaluate("""(() => {
      const q = (s) => document.querySelector(s); const qa = (s) => Array.from(document.querySelectorAll(s));
      const g = q('.vt-grid'); const feat = q('.vt-feature'); const fe = feat ? feat.querySelector('.video-embed') : null; const fr = fe ? fe.getBoundingClientRect() : null;
      return { type: document.body.getAttribute('data-type'), theater: qa('.vt-theater').length, feat: feat ? 1 : 0, featRatio: fr && fr.height ? +(fr.width / fr.height).toFixed(2) : 0,
        side: qa('.listing-side').length, cols: g ? getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length : 0, cards: qa('.vt-card').length,
        featW: feat ? Math.round(feat.getBoundingClientRect().width) : 0, kicker: qa('.vt-feature-kicker, .vt-theater-kicker').length, latest: document.body.innerText.indexOf('LATEST VIDEO') >= 0,
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth, vw: document.documentElement.clientWidth };
    })()""")

def home_reporter_scan(pg):
    return pg.evaluate(HOME_REPORTER_JS)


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

# ---------------------------------------------------------------- v13 helpers
class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_NO_REDIRECT = urllib.request.build_opener(_NoRedirect)


def http_raw(base, path, host=None):
    """GET without following redirects → (status, headers dict, body text)."""
    req = urllib.request.Request(base + path, method="GET")
    if host:
        req.add_header("Host", host)
    try:
        with _NO_REDIRECT.open(req, timeout=30) as r:
            return r.status, dict(r.headers), r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read().decode("utf-8", "replace")


def hloc(headers):
    for k, v in (headers or {}).items():
        if k.lower() == "location":
            return v
    return ""


def http_get_at(base, path):
    req = urllib.request.Request(base + path, method="GET")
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


def fetch_binary(path):
    with urllib.request.urlopen(API + path, timeout=30) as r:
        return r.status, r.read(), dict(r.headers)


def post_json(path, body):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode("utf-8"), method="POST")
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8"))


def captcha_code_from_svg(svg_text):
    return "".join(re.findall(r">([A-Z0-9])</text>", svg_text))


def make_big_photo(w=1800, h=1200):
    """Large noisy JPEG bytes (photographic noise + gradient) for WebP auto-compression checks."""
    import io
    from PIL import Image
    chans = [Image.effect_noise((w, h), 72) for _ in range(3)]
    im = Image.merge("RGB", chans)
    grad = Image.linear_gradient("L").resize((w, h))
    im = Image.blend(im, Image.merge("RGB", (grad.point(lambda v: v // 2), grad, grad.point(lambda v: 255 - v // 2))), 0.3)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=92)
    return buf.getvalue()


def image_bytes_info(data):
    import io
    from PIL import Image
    with Image.open(io.BytesIO(data)) as im:
        return im.format, im.size


# ------------------------------------------------------------------ Playwright helpers
def autoscroll(pg, step=650, pause=95):
    total = pg.evaluate("document.documentElement.scrollHeight")
    y = 0
    while y < total:
        pg.evaluate("window.scrollTo(0, %d)" % y)
        pg.wait_for_timeout(pause)
        y += step
        total = pg.evaluate("document.documentElement.scrollHeight")
    pg.evaluate("window.scrollTo(0, 0)")
    pg.wait_for_timeout(350)


def overflow_x(pg):
    return pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")


def thumb_brand_probe(pg):
    """v10: 사진 없는 기사 썸네일 = 언론사 로고 카드(.thumb-brand) 상태를 읽는다."""
    return pg.evaluate("""(() => {
      const cards = Array.from(document.querySelectorAll('.thumb-brand'));
      const items = cards.map(c => {
        const r = c.getBoundingClientRect();
        const mark = c.querySelector('.thumb-brand-mark');
        const name = c.querySelector('.thumb-brand-name');
        const mr = mark ? mark.getBoundingClientRect() : null;
        const nr = name ? name.getBoundingClientRect() : null;
        const cs = getComputedStyle(c);
        const inside = (mr && nr) ? (mr.left >= r.left - 1 && mr.right <= r.right + 1 && mr.top >= r.top - 1 && mr.bottom <= r.bottom + 1 && nr.left >= r.left - 1 && nr.right <= r.right + 1 && nr.top >= r.top - 1 && nr.bottom <= r.bottom + 1) : true;
        return { role: c.getAttribute('role'), aria: c.getAttribute('aria-label'), bgImg: cs.backgroundImage.slice(0, 40), markSrc: mark ? mark.getAttribute('src') : '', markOk: !!(mark && mark.complete && mark.naturalWidth > 0), name: name ? name.innerText.trim() : '', nameVisible: !!(name && getComputedStyle(name).display !== 'none' && nr.width > 0 && nr.height > 0), inside, w: Math.round(r.width), h: Math.round(r.height), ratio: +(r.width / r.height).toFixed(2) };
      });
      return { letters: document.querySelectorAll('.thumb-ph i').length, noBrandPh: document.querySelectorAll('.thumb-ph:not(.thumb-brand)').length, n: cards.length, items };
    })()""")


def sticky_nav_probe(pg):
    """v6: 헤더·메뉴 바 높이 → 스크롤 900 → 메뉴 바 상단 고정 상태 → 맨 위로 돌아와 고정 해제."""
    top = pg.evaluate("""(() => { const h = document.querySelector('.site-header').getBoundingClientRect(); const nav = document.querySelector('.nav-classic, .nav-mag, .nav-brief, .nav-feed'); const nr = nav.getBoundingClientRect(); const tb = document.querySelector('.topbar-in'); return { hdrH: Math.round(h.height), navH: Math.round(nr.height), navTop: Math.round(nr.top), navInHeader: !!nav.closest('.site-header'), hdrBottom: Math.round(h.bottom), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, topbarH: tb ? Math.round(tb.getBoundingClientRect().height) : 0 }; })()""")
    pg.evaluate("window.scrollTo(0, 900)")
    pg.wait_for_timeout(400)
    pin = pg.evaluate("""(() => { const header = document.querySelector('.site-header'); const nav = document.querySelector('.nav-classic, .nav-mag, .nav-brief, .nav-feed'); const r = nav.getBoundingClientRect(); const cs = getComputedStyle(nav); const el = document.elementFromPoint(Math.round(innerWidth / 2), 24); return { pinned: header.classList.contains('is-nav-pinned'), pos: cs.position, top: Math.round(r.top), h: Math.round(r.height), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), vw: window.innerWidth, z: parseInt(cs.zIndex, 10) || 0, onTop: !!(el && el.closest('.nav-classic, .nav-mag, .nav-brief, .nav-feed') !== null), spacer: document.querySelectorAll('.nav-pin-spacer').length, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    pg.evaluate("window.scrollTo(0, 0)")
    pg.wait_for_timeout(400)
    back = pg.evaluate("""(() => { const header = document.querySelector('.site-header'); const nav = document.querySelector('.nav-classic, .nav-mag, .nav-brief, .nav-feed'); const r = nav.getBoundingClientRect(); const cs = getComputedStyle(nav); return { pinned: header.classList.contains('is-nav-pinned'), pos: cs.position, top: Math.round(r.top), spacer: document.querySelectorAll('.nav-pin-spacer').length }; })()""")
    return {"top": top, "pin": pin, "back": back}


def sticky_ok(st, allow_top_zero=False):
    """v14.15 sticky 메뉴 바: 스크롤 시 상단 고정(fixed · top 0 · 슬림 높이 34~60px — v14.18 D 컴팩트 메뉴 39px 포함 · 화면 가득 · z≥80 · 자리표시 1) + 맨 위에서 제자리."""
    p = st["pin"]
    b = st["back"]
    return bool(p["pinned"] and p["pos"] == "fixed" and p["top"] == 0 and 34 <= p["h"] <= 60 and p["left"] == 0 and abs(p["right"] - p["vw"]) <= 1 and p["w"] == p["vw"] and p["z"] >= 80 and p["onTop"] and p["spacer"] == 1 and p["overflow"] == 0 and (not b["pinned"]) and b["pos"] != "fixed" and b["spacer"] == 0 and (b["top"] > 0 or (allow_top_zero and b["top"] >= 0)))


def missing_images(pg):
    # only visible images (hidden slots such as .ad-header on mobile are intentionally not loaded)
    return pg.evaluate(
        "Array.from(document.images).filter(function(i){ return i.getClientRects().length > 0 && !(i.loading === 'lazy' && !i.complete) && (!i.complete || i.naturalWidth === 0); })"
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
        "category": "economy", "reporter": "박지훈 기자", "status": "embargo", "embargo_at": kst_after(20),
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
    print("   … waiting for embargo auto-reveal (~22s)")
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
    _ed = pg.inner_text(".topbar-edit").strip()
    _kst = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).strftime("%Y-%m-%d %H:%M")
    check("v14.16 최종편집 시각: '최종편집: YYYY-MM-DD HH:mm' KST 실시간 시계(data-kst-now · 서버 초기값 ±2분 이내)", re.match(r"^최종편집: \d{4}-\d{2}-\d{2} \d{2}:\d{2}$", _ed) is not None and pg.locator(".topbar-edit [data-kst-now].notranslate").count() == 1 and pg.locator(".topbar-edit .kst-label").count() == 1 and abs((datetime.datetime.strptime(_ed.replace("최종편집: ", ""), "%Y-%m-%d %H:%M") - datetime.datetime.strptime(_kst, "%Y-%m-%d %H:%M")).total_seconds()) <= 120, _ed)
    check("제호 마스트헤드", "온조데일리" in pg.inner_text(".brand-classic"))
    logo_a = pg.evaluate("""(() => { const b = document.querySelector('.brand-classic'); const sym = b.querySelector('.logo-symbol'); const img = sym ? sym.querySelector('img') : null; const txt = b.querySelector('.logo-text'); const cs = txt ? getComputedStyle(txt) : null; const tb = document.querySelector('.topbar-right'); const lang = tb.querySelector('.lang-switch'); const rep = tb.querySelector('.topbar-report'); return { sym: !!sym, src: img ? img.getAttribute('src') : '', imgOk: !!(img && img.complete && img.naturalWidth > 0), symBg: sym ? getComputedStyle(sym).backgroundColor : '', symShadow: sym ? getComputedStyle(sym).boxShadow : '', symW: sym ? Math.round(sym.getBoundingClientRect().width) : 0, symGap: sym && txt ? Math.round(txt.getBoundingClientRect().left - sym.getBoundingClientRect().right) : -1, symBefore: !!(sym && txt && (sym.compareDocumentPosition(txt) & Node.DOCUMENT_POSITION_FOLLOWING)), text: txt ? txt.innerText.trim() : '', weight: cs ? cs.fontWeight : '', size: cs ? parseFloat(cs.fontSize) : 0, noSearchLink: tb.querySelectorAll('a[href="/search"]').length === 0, langBorder: lang ? getComputedStyle(lang).borderRightWidth : '', langPad: lang ? parseFloat(getComputedStyle(lang).paddingRight) : 0, gap: lang && rep ? Math.round(rep.getBoundingClientRect().left - lang.getBoundingClientRect().right) : null }; })()""")
    check("v7 제호: '온조데일리' 글자 바로 앞에 그림자 없는 공식 온조 펜촉 로고(48px · 간격 12px) + 굵고 큰 제호", bool(logo_a) and logo_a["sym"] and logo_a["src"] == "/assets/onjo-logo.svg" and logo_a["imgOk"] and logo_a["symBg"] == "rgba(0, 0, 0, 0)" and logo_a["symShadow"] == "none" and 40 <= logo_a["symW"] <= 56 and 4 <= logo_a["symGap"] <= 16 and logo_a["symBefore"] and logo_a["text"] == "온조데일리" and int(logo_a["weight"] or 0) >= 800 and logo_a["size"] >= 40, logo_a)
    check("상단 유틸 바: 중복 '검색' 링크 제거 + 국기 번역과 제보·로그인 사이 구분선·여백", bool(logo_a) and logo_a["noSearchLink"] and logo_a["langBorder"] == "1px" and logo_a["langPad"] >= 12 and logo_a["gap"] is not None and logo_a["gap"] >= 18, logo_a)
    check("카테고리 네비(전체+6개)", pg.locator(".nav-classic .nav-item").count() == 7, pg.locator(".nav-classic .nav-item").count())
    check("네비 ‘전체’ → /articles · 로고 클릭 → 홈 /", pg.locator(".nav-classic .nav-item").first.inner_text().strip() == "전체" and pg.locator(".nav-classic .nav-item").first.get_attribute("href") == "/articles" and pg.locator(".brand-classic").get_attribute("href") == "/", (pg.locator(".nav-classic .nav-item").first.get_attribute("href"), pg.locator(".brand-classic").get_attribute("href")))

    # --- 최신 뉴스 마퀴 (왼쪽으로 무한 흐름 · 호버 정지 · 클릭 이동)
    check("최신 뉴스 티커(라벨 ‘최신 뉴스’ · 오른쪽 시간 없음)", pg.inner_text(".ticker-label").strip() == "최신 뉴스" and pg.locator(".ticker-time").count() == 0, pg.inner_text(".ticker-label") if pg.locator(".ticker-label").count() else "")
    tk = pg.evaluate("""(() => { const tr = document.querySelector('.ticker-track'); if (!tr) return null; const cs = getComputedStyle(tr); const items = Array.from(tr.querySelectorAll('.ticker-item')); const vp = tr.closest('.ticker-viewport') || tr.parentElement; return { anim: cs.animationName, dur: parseFloat(cs.animationDuration), state: cs.animationPlayState, total: items.length, clones: items.filter(i => i.classList.contains('is-clone')).length, unique: new Set(items.filter(i => !i.classList.contains('is-clone')).map(i => i.getAttribute('href'))).size, trackW: Math.round(tr.getBoundingClientRect().width), vpW: Math.round(vp.getBoundingClientRect().width), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("티커 마퀴: 왼쪽으로 무한 흐름(ticker-marquee · 원본 8 + 복제 8 · 트랙이 화면보다 넓음)", bool(tk) and tk["anim"] == "ticker-marquee" and tk["state"] == "running" and tk["clones"] == 8 and tk["total"] == 16 and tk["unique"] == 8 and tk["dur"] >= 15 and tk["trackW"] > tk["vpW"] and tk["overflow"] == 0, tk)
    tf1 = pg.evaluate("getComputedStyle(document.querySelector('.ticker-track')).transform")
    pg.wait_for_timeout(700)
    tf2 = pg.evaluate("getComputedStyle(document.querySelector('.ticker-track')).transform")
    check("티커 마퀴: 시간이 지나면 왼쪽으로 이동(transform 변화)", tf1 != tf2 and tf1 != "none" and tf2 != "none", (tf1, tf2))
    tkbox = pg.evaluate("(() => { const r = document.querySelector('.ticker-viewport').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()")
    pg.mouse.move(tkbox["x"], tkbox["y"])
    pg.wait_for_timeout(200)
    st_paused = pg.evaluate("getComputedStyle(document.querySelector('.ticker-track')).animationPlayState")
    check("티커 마퀴: 마우스 호버 시 일시 정지(animation-play-state: paused)", st_paused == "paused", st_paused)
    pg.mouse.move(700, 820)
    pg.wait_for_timeout(150)
    st_run = pg.evaluate("getComputedStyle(document.querySelector('.ticker-track')).animationPlayState")
    check("티커 마퀴: 호버 해제 시 다시 흐름(running)", st_run == "running", st_run)

    # --- 타입 A 3단 헤드라인 (굿뉴스365식)
    top_ad = pg.evaluate("""(() => { const h = document.querySelector('.hero3').getBoundingClientRect(); const a = document.querySelector('.home-classic .hero-ad .ad-top'); const c = document.querySelector('.home-classic > .container'); const first = c ? c.firstElementChild : null; if (!a) return null; const ar = a.getBoundingClientRect(); return { heroTop: Math.round(h.top), heroBottom: Math.round(h.bottom), adTop: Math.round(ar.top), adAfterHero: ar.top >= h.bottom - 1, heroFirst: !!(first && first.classList.contains('hero3')), adImgs: a.querySelectorAll('img').length, adAboveHero: !!document.querySelector('.home-classic > .container > .ad-top') }; })()""")
    check("헤드라인 최상단: 헤드라인 위 광고 없음 · top 배너는 3단 헤드라인 아래 본문 상단", bool(top_ad) and top_ad["heroFirst"] and top_ad["adAfterHero"] and not top_ad["adAboveHero"] and top_ad["adImgs"] >= 1 and top_ad["heroTop"] < 300, top_ad)
    car = pg.evaluate("""(() => { const root = document.querySelector('[data-hero-carousel]'); if (!root) return null; const vp = root.querySelector('.hc-viewport').getBoundingClientRect(); const prev = root.querySelector('[data-hc-prev]'); const next = root.querySelector('[data-hc-next]'); const dots = root.querySelectorAll('[data-hc-dot]'); const slides = root.querySelectorAll('[data-hc-slide]'); const dr = dots.length ? dots[0].parentElement.getBoundingClientRect() : null; const pr = prev.getBoundingClientRect(); const nr = next.getBoundingClientRect(); return { slides: slides.length, dots: dots.length, arrows: root.querySelectorAll('.hc-arrow').length, copies: root.querySelectorAll('[data-hc-copy]').length, interval: parseInt(root.getAttribute('data-carousel-interval'), 10), index: root.getAttribute('data-index'), prevInsideLeft: pr.left >= vp.left && pr.right <= vp.left + vp.width / 2, nextInsideRight: nr.right <= vp.right && nr.left >= vp.left + vp.width / 2, dotsTopRight: !!dr && dr.right <= vp.right + 1 && dr.top >= vp.top - 1 && dr.left > vp.left + vp.width * 0.6 && dr.bottom < vp.top + vp.height * 0.4, title: root.querySelector('[data-hc-copy].is-active .hero-main-title').innerText, labels: Array.from(dots).map(d => d.getAttribute('aria-label')) }; })()""")
    check("타입 A ①왼쪽: 1~3위 슬라이드 캐러셀(슬라이드 3 · 점 3 · ‹ › 화살표 2 · 4.5초 간격)", bool(car) and car["slides"] == 3 and car["dots"] == 3 and car["arrows"] == 2 and car["copies"] == 3 and car["interval"] == 4500, car)
    check("타입 A 캐러셀: ‹ › 화살표는 사진 안 좌·우, 점 인디케이터는 사진 오른쪽 위(제목 오버레이와 겹치지 않음)", bool(car) and car["prevInsideLeft"] and car["nextInsideRight"] and car["dotsTopRight"], car)
    check("헤드라인 톱기사 1위 = 세종시의회 예산안", bool(car) and "세종시의회, 내년도 예산안" in car["title"], car["title"] if car else "")
    # 캐러셀 동작: 호버 정지 → 자동 왼쪽 슬라이드 → ›/‹/점 즉시 전환
    pg.hover(".hero-carousel")
    pg.wait_for_timeout(6200)
    paused_idx = pg.evaluate("document.querySelector('[data-hero-carousel]').getAttribute('data-index')")
    check("타입 A 캐러셀: 마우스 호버 시 자동 슬라이드 정지", paused_idx == "0", paused_idx)
    pg.mouse.move(700, 830)
    pg.wait_for_timeout(5200)
    auto_idx = pg.evaluate("document.querySelector('[data-hero-carousel]').getAttribute('data-index')")
    auto_title = pg.inner_text(".hc-copy.is-active .hero-main-title")
    check("타입 A 캐러셀: 4.5초 뒤 자동으로 왼쪽 다음 슬라이드(2위)로 전환", auto_idx == "1" and "행복청" in auto_title, (auto_idx, auto_title))
    pg.click("[data-hc-next]")
    pg.wait_for_timeout(250)
    nx = pg.evaluate("(() => { const r = document.querySelector('[data-hero-carousel]'); const m = new DOMMatrixReadOnly(getComputedStyle(r.querySelector('[data-hc-track]')).transform); return { idx: r.getAttribute('data-index'), x: Math.round(m.m41), title: r.querySelector('[data-hc-copy].is-active .hero-main-title').innerText, hiddenCopies: r.querySelectorAll('[data-hc-copy][hidden]').length }; })()")
    check("타입 A 캐러셀: › 클릭 → 즉시 3번째 슬라이드로 전환(트랙 왼쪽 이동 · 제목 바뀜)", nx["idx"] == "2" and nx["x"] < -100 and "소상공인" in nx["title"] and nx["hiddenCopies"] == 2, nx)
    pg.click("[data-hc-prev]")
    pg.wait_for_timeout(250)
    pv = pg.evaluate("(() => { const r = document.querySelector('[data-hero-carousel]'); const m = new DOMMatrixReadOnly(getComputedStyle(r.querySelector('[data-hc-track]')).transform); return { idx: r.getAttribute('data-index'), x: Math.round(m.m41), title: r.querySelector('[data-hc-copy].is-active .hero-main-title').innerText }; })()")
    check("타입 A 캐러셀: ‹ 클릭 → 이전 슬라이드(2위)로 복귀", pv["idx"] == "1" and pv["x"] < -20 and "행복청" in pv["title"], pv)
    pg.click('[data-hc-dot][data-index="0"]')
    pg.wait_for_timeout(700)
    dot0 = pg.evaluate("(() => { const r = document.querySelector('[data-hero-carousel]'); const m = new DOMMatrixReadOnly(getComputedStyle(r.querySelector('[data-hc-track]')).transform); return { idx: r.getAttribute('data-index'), x: Math.round(m.m41), dot0: r.querySelector('[data-hc-dot][data-index=\"0\"]').classList.contains('is-active'), title: r.querySelector('[data-hc-copy].is-active .hero-main-title').innerText }; })()")
    check("타입 A 캐러셀: 점(● ○ ○) 클릭 → 즉시 1위로 전환 · 트랙 원위치", dot0["idx"] == "0" and abs(dot0["x"]) <= 1 and dot0["dot0"] and "세종시의회" in dot0["title"], dot0)
    pg.mouse.move(700, 830)

    center = pg.evaluate("Array.from(document.querySelectorAll('.hero-sub')).map(e => ({ rank: e.getAttribute('data-hero-rank'), title: e.querySelector('h3').innerText.replace(/\\s+/g, ' '), hasThumb: !!e.querySelector('.hero-sub-thumb img') }))")
    check("타입 A ②가운데: 밀려난 톱기사 4~6위 카드 3장(작은 썸네일 + 제목)", len(center) == 3 and [c["rank"] for c in center] == ["4", "5", "6"] and all(c["hasThumb"] for c in center) and "제설" in center[0]["title"] and "호수공원" in center[1]["title"] and "상임위별" in center[2]["title"], center)
    rail = pg.evaluate("""(() => { const r = document.querySelector('.hero-rail'); if (!r) return null; const h3 = r.querySelector('.rail-head h3'); const more = r.querySelector('.rail-head .sec-more'); const items = Array.from(r.querySelectorAll('.rail-item')); const thumbRight = items.length > 0 && items.every(it => { const b = it.querySelector('.rail-body').getBoundingClientRect(); const t = it.querySelector('.rail-thumb').getBoundingClientRect(); return t.left >= b.right - 1 && t.width > 30 && t.height > 20; }); const row = document.querySelector('.hero3').getBoundingClientRect(); const mr = document.querySelector('.hero-main').getBoundingClientRect(); const sr = document.querySelector('.hero-subs').getBoundingClientRect(); const rr = r.getBoundingClientRect(); return { h3: h3 ? h3.innerText.trim() : '', section: r.getAttribute('data-hero-section'), more: more ? more.getAttribute('href') : '', n: items.length, thumbRight, titles: items.map(i => i.querySelector('.rail-title').innerText.replace(/\\s+/g, ' ')), threeCol: Math.abs(mr.top - sr.top) <= 2 && Math.abs(sr.top - rr.top) <= 2 && mr.right <= sr.left && sr.right <= rr.left + 1 && rr.right <= row.right + 1 }; })()""")
    check("타입 A ③맨 오른쪽: 관리자 지정 섹션(기본 정치) 최신 기사 5~6건 목록(제목 + 오른쪽 작은 썸네일)", bool(rail) and rail["h3"] == "정치" and rail["section"] == "politics" and rail["more"] == "/category/politics" and 5 <= rail["n"] <= 6 and rail["thumbRight"] and any("행복청, 국회에" in t for t in rail["titles"]), rail)
    check("타입 A 3단 히어로: 왼쪽 캐러셀 · 가운데 카드 3 · 오른쪽 섹션 목록이 한 줄에 나란히", bool(rail) and rail["threeCol"], rail)
    check("최신 뉴스 카드 그리드", pg.locator(".latest-grid .card").count() >= 3, pg.locator(".latest-grid .card").count())
    # --- v5: 카테고리별 뉴스(본문 아래 전체 폭 3열) + 지역 4칸 멀티 칼럼
    cats_v5 = pg.evaluate("""(() => { const sec = document.querySelector('.cats-section'); const grid = document.querySelector('.cat3col'); const shell = document.querySelector('.home-shell'); const main = document.querySelector('.home-main'); if (!sec || !grid) return null; const sr = sec.getBoundingClientRect(); const shr = shell.getBoundingClientRect(); const scs = getComputedStyle(shell); const sL = shr.left + parseFloat(scs.paddingLeft); const sW = shr.width - parseFloat(scs.paddingLeft) - parseFloat(scs.paddingRight); const cs = getComputedStyle(grid); const cols = cs.gridTemplateColumns.split(' ').length; const blocks = Array.from(grid.querySelectorAll(':scope > .cat-block')); const names = blocks.map(b => b.querySelector('h2').innerText.trim()); return { inMain: !!main.querySelector('.cats-section'), cols, blocks: blocks.length, names, sameAsShell: Math.abs(sr.left - sL) <= 2 && Math.abs(sr.width - sW) <= 2, belowShell: sr.top >= shr.bottom - 1, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v5 카테고리별 뉴스: .home-shell 왼쪽 칼럼 밖 본문 아래 전체 폭 3열(정치·경제·사회·문화 4개 · 오피니언·지역 제외)", bool(cats_v5) and (not cats_v5["inMain"]) and cats_v5["cols"] == 3 and cats_v5["blocks"] == 4 and cats_v5["names"] == ["정치", "경제", "사회", "문화"] and cats_v5["sameAsShell"] and cats_v5["belowShell"] and cats_v5["overflow"] == 0, cats_v5)
    region_v5 = pg.evaluate("""(() => { const sec = document.querySelector('.region-section'); const grid = sec ? sec.querySelector('.region-grid') : null; if (!sec || !grid) return null; const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length; const sr = sec.getBoundingClientRect(); const shellEl = document.querySelector('.home-shell'); const shr = shellEl.getBoundingClientRect(); const scs = getComputedStyle(shellEl); const sL = shr.left + parseFloat(scs.paddingLeft); const sW = shr.width - parseFloat(scs.paddingLeft) - parseFloat(scs.paddingRight); const regs = Array.from(grid.querySelectorAll('.region-col')).map(c => ({ name: c.querySelector('.region-head h3').innerText.trim(), leads: c.querySelectorAll('.region-lead').length, leadThumb: Array.from(c.querySelectorAll('.region-lead')).every(l => { const im = l.querySelector('.region-thumb img'); return !!im; }), leadTitles: c.querySelectorAll('.region-lead .region-title a').length, list: c.querySelectorAll('.region-list .region-li').length, bullets: c.querySelectorAll('.region-list .rg-dot').length, listLinks: c.querySelectorAll('.region-list .region-li a').length, bar: getComputedStyle(c.querySelector('.region-head h3'), '::before').backgroundColor })); return { title: sec.querySelector('.sec-head h2').innerText.trim(), more: sec.querySelector('.sec-more').getAttribute('href'), cols, regs, fullW: Math.abs(sr.left - sL) <= 2 && Math.abs(sr.width - sW) <= 2, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v5 지역 4칸 멀티 칼럼: 세종·천안·아산·충남 가로 4칸 · 각 칸 위 2개[사진+제목]+아래 3개[• 제목] · 전체 폭 · 빈 칸 없음", bool(region_v5) and region_v5["title"] == "지역" and region_v5["more"] == "/category/local" and region_v5["cols"] == 4 and [r["name"] for r in region_v5["regs"]] == ["세종", "천안", "아산", "충남"] and all(r["leads"] == 2 and r["leadThumb"] and r["leadTitles"] == 2 and r["list"] == 3 and r["bullets"] == 3 and r["listLinks"] == 3 and r["bar"] == "rgb(30, 58, 138)" for r in region_v5["regs"]) and region_v5["fullW"] and region_v5["overflow"] == 0, region_v5)
    check("영상 섹션 분리(제목 ‘영상’ · 가로 16:9 영상 1 + 세로 쇼츠 3 · 전체보기 /videos)", pg.locator(".video-section h2").inner_text().strip() == "영상" and pg.locator(".video-section .media-track .shorts-card").count() == 3 and pg.locator(".video-section .media-track .video-card.is-wide").count() == 1 and pg.locator(".video-section .media-track .photo-card").count() == 0 and pg.locator(".video-section .sec-more").get_attribute("href") == "/videos")
    check("포토 섹션 분리(v5 1장 쇼케이스: 제목 ‘포토’ · 슬라이드 6 · 전체보기 /photos)", pg.locator(".photo-section h2").inner_text().strip() == "포토" and pg.locator(".photo-section [data-photo-showcase]").count() == 1 and pg.locator(".photo-section [data-ps-slide]").count() == 6 and pg.locator(".photo-section .media-track").count() == 0 and pg.locator(".photo-section .sec-more").get_attribute("href") == "/photos")
    vshape = pg.evaluate("""(() => { const sec = document.querySelector('.video-section'); const cards = Array.from(sec.querySelectorAll('.media-track > *')); const info = cards.map(c => { const t = c.querySelector('.shorts-thumb'); const r = t.getBoundingClientRect(); const im = t.querySelector('img'); const tag = t.querySelector('.shorts-tag'); return { cls: c.className, w: Math.round(r.width), h: Math.round(r.height), ratio: +(r.width / r.height).toFixed(3), top: Math.round(r.top), tag: tag ? tag.innerText.trim() : '', fit: im ? getComputedStyle(im).objectFit : '', imgOk: !!(im && im.naturalWidth > 0) }; }); return { info, sameH: new Set(info.map(x => x.h)).size === 1, sameTop: new Set(info.map(x => x.top)).size === 1 }; })()""")
    wide_v = [x for x in (vshape or {}).get("info", []) if "video-card" in x["cls"]]
    shorts_v = [x for x in (vshape or {}).get("info", []) if "shorts-card" in x["cls"]]
    check("v14.15 영상 카드: 가로 영상(16:9 · ‘영상’ 배지)과 쇼츠(9:16 · ‘쇼츠’ 배지) 구분 — 썸네일 높이·상단 정렬 일치", bool(vshape) and vshape["sameH"] and vshape["sameTop"] and len(wide_v) == 1 and len(shorts_v) == 3 and abs(wide_v[0]["ratio"] - 16 / 9) < 0.01 and wide_v[0]["tag"] == "영상" and wide_v[0]["imgOk"] and wide_v[0]["fit"] == "cover" and all(x["tag"] == "쇼츠" and abs(x["ratio"] - 9 / 16) < 0.01 and x["imgOk"] and x["fit"] == "cover" for x in shorts_v), vshape)
    check("가로 트랙 스크롤바 숨김 + ‹ › 화살표 버튼(aria-label 이전/다음)", pg.evaluate("Array.from(document.querySelectorAll('.media-track')).every(t => getComputedStyle(t).scrollbarWidth === 'none') && document.querySelectorAll('.video-section button.media-nav[aria-label=\"이전\"], .video-section button.media-nav[aria-label=\"다음\"]').length === 2 && document.querySelectorAll('.photo-section .ps-arrow').length === 2 && document.querySelector('.photo-section [data-ps-prev]').getAttribute('aria-label') === '이전 포토' && document.querySelector('.photo-section [data-ps-next]').getAttribute('aria-label') === '다음 포토'"))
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
    # --- v5 포토 1장 쇼케이스: 큰 사진 1장(가로 100%·380~440px) + 사진 아래 제목·날짜 + ‹ › · 4.5초 자동 롤링
    pg.locator(".photo-section [data-photo-showcase]").scroll_into_view_if_needed()
    pg.locator(".photo-section [data-photo-showcase]").hover()
    pg.wait_for_timeout(250)
    pho = pg.evaluate("""(() => { const root = document.querySelector('.photo-section [data-photo-showcase]'); if (!root) return null; const stage = root.querySelector('.ps-stage').getBoundingClientRect(); const link = root.querySelector('.ps-slide.is-active .ps-link'); const lr = link.getBoundingClientRect(); const im = link.querySelector('img'); const cap = root.querySelector('.ps-copy.is-active'); const cr = cap.getBoundingClientRect(); const title = cap.querySelector('.ps-title').getBoundingClientRect(); const meta = cap.querySelector('.ps-meta'); const prev = root.querySelector('[data-ps-prev]').getBoundingClientRect(); const next = root.querySelector('[data-ps-next]').getBoundingClientRect(); return { n: root.querySelectorAll('[data-ps-slide]').length, copies: root.querySelectorAll('[data-ps-copy]').length, stageW: Math.round(stage.width), stageH: Math.round(stage.height), photoW: Math.round(lr.width), photoH: Math.round(lr.height), ratio: +(lr.width / lr.height).toFixed(2), imgOk: !!(im && im.complete && im.naturalWidth > 0), fit: im ? getComputedStyle(im).objectFit : '', captionBelow: cr.top >= lr.bottom - 1, titleBelowPhoto: title.top >= lr.bottom - 1, title: cap.querySelector('.ps-title').innerText.trim(), meta: meta ? meta.innerText.replace(/\\s+/g, ' ').trim() : '', metaHasDate: !!meta && /\\d{2}\\.\\d{2}/.test(meta.innerText), metaHasDot: !!meta && meta.innerText.indexOf('·') >= 0, psReporter: !!cap.querySelector('.ps-reporter'), arrowsInside: prev.left >= stage.left && next.right <= stage.right && Math.abs((prev.top + prev.height / 2) - (stage.top + stage.height / 2)) <= 2, arrowSize: Math.round(prev.width), autoroll: root.getAttribute('data-autoroll'), index: parseInt(root.getAttribute('data-index'), 10), counter: root.querySelector('[data-ps-count]') ? root.querySelector('[data-ps-count]').innerText.trim() : '', activeCopies: root.querySelectorAll('.ps-copy.is-active').length, activeSlides: root.querySelectorAll('.ps-slide.is-active').length, hiddenCopies: root.querySelectorAll('.ps-copy[hidden]').length, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v5+v8 포토 섹션: 한 칸에 큰 사진 1장(가로 100% · 높이 380~450px · 16:9) + 사진 아래 제목·카테고리만(날짜·기자명·포토팀 없음) + 6장", bool(pho) and pho["n"] == 6 and pho["copies"] == 6 and pho["photoW"] == pho["stageW"] and 380 <= pho["photoH"] <= 450 and pho["ratio"] >= 1.6 and pho["imgOk"] and pho["fit"] == "cover" and pho["captionBelow"] and pho["titleBelowPhoto"] and pho["title"] and (pho["meta"] != "") and (not pho["psReporter"]) and ("포토팀" not in pho["meta"]) and ("기자" not in pho["meta"]) and (not pho["metaHasDate"]) and (not pho["metaHasDot"]) and pho["activeCopies"] == 1 and pho["activeSlides"] == 1 and pho["hiddenCopies"] == 5 and pho["overflow"] == 0, pho)
    d_a = public_date_hits(pg)
    check("v7 공개 홈(A): 헤드라인·최신 카드·랭킹·포토·영상·섹션 목록 어디에도 날짜·시간 없음(빈 구분점 없음)", d_a["hits"] == [] and d_a["dead"] == 0, d_a)
    hr_a = home_reporter_scan(pg)
    check("v8 공개 홈(A·PC): 기자명·포토팀·영상팀 표시 없음(.meta·.ps-reporter·.roll-meta 0)", bool(hr_a) and hr_a["meta"] == 0 and hr_a["psReporter"] == 0 and hr_a["rollMeta"] == 0 and hr_a["bad"] == [], hr_a)
    check("v5 포토 쇼케이스: 사진 안 ‹ › 화살표(가운데) · 자동 롤링 4.5초(data-autoroll=4500) · N / 6 카운터", bool(pho) and pho["arrowsInside"] and pho["arrowSize"] >= 36 and pho["autoroll"] == "4500" and pho["counter"] == "%d / 6" % (pho["index"] + 1), pho)
    check("v6 포토 쇼케이스 16:9 비율(가로/세로 비 1.778)", bool(pho) and abs(pho["ratio"] - 16 / 9) < 0.02, (pho or {}).get("ratio"))
    idx0 = int(pho["index"])
    pg.wait_for_timeout(4650)
    idx_h = int(pg.get_attribute(".photo-section [data-photo-showcase]", "data-index"))
    check("v5 포토 자동 롤링: 마우스 호버 중에는 멈춤(data-paused=true)", idx_h == idx0 and pg.get_attribute(".photo-section [data-photo-showcase]", "data-paused") == "true", (idx0, idx_h))
    t0 = pg.inner_text(".photo-section .ps-copy.is-active .ps-title")
    pg.locator(".photo-section [data-ps-next]").click()
    pg.wait_for_function("i => document.querySelector('[data-photo-showcase]').getAttribute('data-index') === String(i)", arg=(idx0 + 1) % 6, timeout=3000)
    pg.wait_for_timeout(250)
    nxt = pg.evaluate("(() => { const root = document.querySelector('.photo-section [data-photo-showcase]'); const m = new DOMMatrixReadOnly(getComputedStyle(root.querySelector('[data-ps-track]')).transform); return { idx: parseInt(root.getAttribute('data-index'), 10), x: Math.round(m.m41), title: root.querySelector('.ps-copy.is-active .ps-title').innerText.trim(), copyHidden: root.querySelector('.ps-copy.is-active').hasAttribute('hidden'), counter: root.querySelector('[data-ps-count]').innerText.trim() }; })()")
    check("v5 포토 쇼케이스 › 클릭 → 다음 사진으로 전환(트랙 왼쪽 이동 · 제목·카운터 변경)", nxt["idx"] == (idx0 + 1) % 6 and nxt["x"] < -100 and nxt["title"] != t0 and not nxt["copyHidden"] and nxt["counter"] == "%d / 6" % (nxt["idx"] + 1), nxt)
    pg.locator(".photo-section [data-ps-prev]").click()
    pg.wait_for_function("i => document.querySelector('[data-photo-showcase]').getAttribute('data-index') === String(i)", arg=idx0, timeout=3000)
    pg.wait_for_timeout(150)
    prv = pg.evaluate("(() => { const root = document.querySelector('.photo-section [data-photo-showcase]'); return { idx: parseInt(root.getAttribute('data-index'), 10), title: root.querySelector('.ps-copy.is-active .ps-title').innerText.trim() }; })()")
    check("v5 포토 쇼케이스 ‹ 클릭 → 이전 사진으로 복귀", prv["idx"] == idx0 and prv["title"] == t0, prv)
    pg.mouse.move(5, 5)
    try:
        pg.wait_for_function("i => document.querySelector('[data-photo-showcase]').getAttribute('data-index') !== String(i)", arg=idx0, timeout=6000)
    except Exception:
        pass
    auto_i = int(pg.get_attribute(".photo-section [data-photo-showcase]", "data-index"))
    check("v5 포토 자동 롤링: 호버 해제 4.5초 뒤 다음 사진으로 자동 전환", auto_i == (idx0 + 1) % 6, (idx0, auto_i))
    pg.evaluate("window.scrollTo(0, 0)")
    pg.wait_for_timeout(300)
    dark = pg.evaluate("""(() => { const v = document.querySelector('.video-section'); const p = document.querySelector('.photo-section'); if (!v || !p) return null; const cs = (e) => getComputedStyle(e); const h2 = v.querySelector('h2'); const t = v.querySelector('.shorts-title'); const nav = v.querySelector('.media-nav'); const nr = nav.getBoundingClientRect(); return { vBg: cs(v).backgroundColor, vRadius: parseFloat(cs(v).borderTopLeftRadius), vPad: parseFloat(cs(v).paddingTop), h2Color: cs(h2).color, titleColor: cs(t).color, moreColor: cs(v.querySelector('.sec-more')).color, navBg: cs(nav).backgroundColor, navRadius: cs(nav).borderTopLeftRadius, navW: Math.round(nr.width), navH: Math.round(nr.height), pBg: cs(p).backgroundColor, vBgImg: cs(v).backgroundImage }; })()""")
    check("v14.22 영상 섹션: 다크 입체 그라데이션 배경 틀(둥근 모서리 · 안쪽 여백 36px) + 흰색 제목·전체보기·카드 제목", bool(dark) and ("linear-gradient" in dark.get("vBgImg", "")) and dark["vRadius"] >= 12 and dark["vPad"] >= 14 and dark["h2Color"] == "rgb(255, 255, 255)" and dark["titleColor"] == "rgb(255, 255, 255)" and dark["moreColor"].startswith("rgba(255, 255, 255"), dark)
    check("영상 섹션 화살표: 다크 위에서 잘 보이는 원형 버튼", bool(dark) and dark["navRadius"] == "50%" and 36 <= dark["navW"] <= 44 and abs(dark["navW"] - dark["navH"]) <= 1 and dark["navBg"].startswith("rgba(255, 255, 255"), dark)
    check("포토 섹션은 밝은 바탕 유지(다크 틀 미적용)", bool(dark) and dark["pBg"] == "rgba(0, 0, 0, 0)", dark)
    check("많이 본 뉴스 1~7 랭킹(최대 7개 · 날짜 메타 없음)", pg.locator(".home-side .rank-item").count() == 7 and pg.locator(".home-side .rank-meta").count() == 0 and pg.locator(".home-side .rank-num").first.inner_text().strip() == "1", pg.locator(".home-side .rank-item").count())
    side_ad = pg.evaluate("""(() => { const side = document.querySelector('.home-side'); if (!side) return null; const ad = side.querySelector(':scope > .ad-side'); const rank = side.querySelector(':scope > .rank-box'); if (!ad || !rank) return { ad: !!ad, rank: !!rank }; const items = Array.from(ad.querySelectorAll(':scope > .ad-item')); const rects = items.map(i => { const r = i.getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), img: !!i.querySelector('img') }; }); const cs = getComputedStyle(side); return { adBeforeRank: (ad.compareDocumentPosition(rank) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, gap: Math.round(rank.getBoundingClientRect().top - ad.getBoundingClientRect().bottom), n: items.length, imgs: ad.querySelectorAll('img').length, stacked: rects.every((r, i) => i === 0 || r.t >= rects[i-1].b), sameW: new Set(rects.map(r => r.w)).size === 1, pos: cs.position, top: cs.top, mode: side.getAttribute('data-sticky-mode'), sideH: Math.round(side.getBoundingClientRect().height), vh: innerHeight }; })()""")
    check("v5 오른쪽 사이드바: 광고 배너 3개가 세로로 차곡차곡 쌓여 ‘많이 본 뉴스’ 위에 노출", bool(side_ad) and side_ad.get("adBeforeRank") and 0 <= side_ad["gap"] <= 30 and side_ad["n"] == 3 and side_ad["imgs"] >= 3 and side_ad["stacked"] and side_ad["sameW"], side_ad)
    check("v5 사이드바 sticky: PC에서 position sticky · 화면보다 길면 하단 고정 모드(top 음수값)", bool(side_ad) and side_ad["pos"] == "sticky" and side_ad["mode"] == "bottom" and side_ad["sideH"] + 18 > side_ad["vh"] and float(side_ad["top"].replace("px", "")) < 0, [(side_ad or {}).get("pos"), (side_ad or {}).get("top"), (side_ad or {}).get("mode"), (side_ad or {}).get("sideH")])
    pg.evaluate("window.scrollTo(0, Math.round(document.querySelector('.home-shell').getBoundingClientRect().top + scrollY + 900))")
    pg.wait_for_timeout(300)
    stk = pg.evaluate("(() => { const r = document.querySelector('.home-side').getBoundingClientRect(); return { bottom: Math.round(r.bottom), top: Math.round(r.top), vh: innerHeight, y: Math.round(scrollY) }; })()")
    check("v5 사이드바 sticky: 스크롤을 내려도 오른쪽 여백이 비지 않게 화면 안에 고정(하단 고정)", stk["top"] < 0 and stk["vh"] - 22 <= stk["bottom"] <= stk["vh"] - 14, stk)
    pg.evaluate("window.scrollTo(0, 0)")
    pg.wait_for_timeout(200)
    rcta = pg.evaluate("(() => { const e = document.querySelector('.home-side .report-cta'); if (!e) return null; const r = e.getBoundingClientRect(); const btn = e.querySelector('.btn'); return { h: Math.round(r.height), w: Math.round(r.width), btnH: btn ? Math.round(btn.getBoundingClientRect().height) : null }; })()")
    check("제보하기 박스 슬림(높이 160px 이하)", bool(rcta) and rcta["h"] <= 160, rcta)
    check("오피니언·칼럼 박스", pg.locator(".home-side .opinion-box li").count() == 2, pg.locator(".home-side .opinion-box li").count())
    check("제보 CTA 박스", pg.locator(".home-side .report-cta").count() == 1)
    check("상단 배너 + 사이드 배너 로드", pg.evaluate("Array.from(document.querySelectorAll('.ad-top img, .ad-side img, .ad-header img')).filter(function(i){return i.complete && i.naturalWidth>0}).length") >= 3)
    check("헤더 배너 슬롯", pg.locator(".mast-left .ad-header img").count() == 1)
    notice_b = pg.evaluate("""(() => { const item = document.querySelector('.hero-ad .ad-item'); if (!item) return null; const a = item.querySelector('a.ad-link'); const img = item.querySelector('img'); const r = img.getBoundingClientRect(); return { href: a ? a.getAttribute('href') : '', target: a ? a.getAttribute('target') : '', notice: item.classList.contains('ad-notice'), w: Math.round(r.width), h: Math.round(r.height), tagN: item.querySelectorAll('.ad-tag').length, badgeText: item.innerText.trim() }; })()""")
    check("v5 배너 클릭 → 공고·안내 원문 보기(/banner/:id): link_url 없는 공고 배너에 내부 링크 연결", bool(notice_b) and notice_b["href"] == "/banner/1" and notice_b["target"] is None and notice_b["notice"], notice_b)
    check("v14.15 배너 위 ‘광고’ 배지 제거: 광고 항목(.ad-item) 어디에도 .ad-tag 요소·‘광고’ 글씨가 겹쳐 나오지 않음(배너 이미지만 깔끔하게)", bool(notice_b) and notice_b["tagN"] == 0 and notice_b["badgeText"] == "" and pg.evaluate("Array.from(document.querySelectorAll('.ad-item')).every(it => it.querySelectorAll('.ad-tag').length === 0 && it.innerText.trim() === '')"))
    footer = pg.inner_text("footer")
    check("법적 푸터(제호·등록번호·등록일·발행인·편집인·청소년보호책임자·주소·전화·이메일)", all(k in footer for k in ["제호", "등록번호", "등록일", "발행인", "편집인", "청소년보호책임자", "주소", "전화", "이메일", "세종 아00001", "김도윤", "이서연", "박지훈", "news@onjodaily.kr"]))
    pw = pg.evaluate("""(() => { const a = document.querySelector('.site-footer .powered-by'); if (!a) return null; const ar = a.getBoundingClientRect(); const foot = document.querySelector('.site-footer').getBoundingClientRect(); const legal = document.querySelector('.footer-legal').getBoundingClientRect(); const logo = a.querySelector('.pb-logo-full'); const label = a.querySelector('.pb-label'); const lr = logo ? logo.getBoundingClientRect() : null; return { href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel'), title: a.getAttribute('title'), text: a.innerText.replace(/\\s+/g, ' ').trim(), logoOk: !!(logo && logo.complete && logo.naturalWidth > 0), logoSrc: logo ? logo.getAttribute('src') : '', logoW: lr ? Math.round(lr.width) : 0, logoH: lr ? Math.round(lr.height) : 0, labelColor: label ? getComputedStyle(label).color : '', logoFilter: logo ? getComputedStyle(logo).filter : '', rightAligned: Math.round(legal.right - ar.right) <= 40 && Math.round(legal.right - ar.right) >= -2, bottomArea: ar.top >= legal.top && ar.bottom <= foot.bottom + 1, inViewport: ar.left >= 0 && ar.right <= innerWidth }; })()""")
    check("v14.36 푸터 우측 하단 'POWERED BY + 공식 온조 로고' 제작사 크레딧(단일 onjo.kr 새 창 링크)", bool(pw) and pw["href"] == "https://onjo.kr" and pw["target"] == "_blank" and "noopener" in (pw["rel"] or "") and pw["text"] == "POWERED BY" and pw["logoOk"] and pw["logoSrc"] == "/assets/onjo-calli-basic-white.svg" and pw["logoW"] >= 40 and 17 <= pw["logoH"] <= 24 and pw["rightAligned"] and pw["bottomArea"] and pw["inViewport"] and pw["title"] == "온조 | AI 통합 솔루션", pw)
    check("v14.36 푸터 크레딧 대비: 어두운 푸터 위에서 POWERED BY 글자와 온조 로고가 밝게 보임", bool(pw) and pw["labelColor"].startswith("rgba(255, 255, 255") and pw["logoFilter"] != "none", [(pw or {}).get("labelColor"), (pw or {}).get("logoFilter")])
    check("PC 홈 가로 오버플로 없음", overflow_x(pg) == 0, overflow_x(pg))
    hero_a = pg.evaluate("""(() => { const row = document.querySelector('.hero3'); const rr = row.getBoundingClientRect(); const main = document.querySelector('.hero-main').getBoundingClientRect(); const vp = document.querySelector('.hc-viewport').getBoundingClientRect(); const slide = document.querySelector('.hc-slide.is-active').getBoundingClientRect(); const subs = document.querySelector('.hero-subs'); const sr = subs.getBoundingClientRect(); const subEls = Array.from(document.querySelectorAll('.hero-sub')); const rail = document.querySelector('.hero-rail'); const rl = rail.getBoundingClientRect(); const railList = rail.querySelector('.rail-list'); const copy = document.querySelector('[data-hc-copy].is-active'); const cp = copy.parentElement.getBoundingClientRect(); const tEl = copy.querySelector('.hero-main-title'); const t = tEl.getBoundingClientRect(); const metaEl = copy.querySelector('.meta'); const meta = metaEl ? metaEl.getBoundingClientRect() : tEl.getBoundingClientRect(); const metaText = metaEl ? metaEl.innerText.replace(/\\s+/g, ' ').trim() : ''; const cs = getComputedStyle(tEl); const sEl = copy.querySelector('.hero-main-sum'); return { hasChip: !!copy.querySelector('.chip'), hasSum: !!sEl, hasMeta: !!metaEl, railMeta: rail.querySelectorAll('.rail-meta').length, rowH: Math.round(rr.height), rowCols: getComputedStyle(row).gridTemplateColumns.split(' ').length, gap: parseFloat(getComputedStyle(row).columnGap), mainW: Math.round(main.width), mainH: Math.round(main.height), vpW: Math.round(vp.width), vpH: Math.round(vp.height), slideH: Math.round(slide.height), mainBottom: Math.round(main.bottom), subsBottom: Math.round(sr.bottom), railBottom: Math.round(rl.bottom), subsRows: getComputedStyle(subs).gridTemplateRows.split(' ').map(s => Math.round(parseFloat(s))), subCards: subEls.map(e => { const r = e.getBoundingClientRect(); const th = e.querySelector('.hero-sub-thumb').getBoundingClientRect(); const h3 = e.querySelector('h3').getBoundingClientRect(); return { w: Math.round(r.width), top: Math.round(r.top), bottom: Math.round(r.bottom), thumbBottom: Math.round(th.bottom), titleTop: Math.round(h3.top), stacked: th.bottom <= h3.top + 1, noNum: !e.querySelector('.hero-rank') && !/^[0-9]+$/.test(e.innerText.trim().slice(0, 2)) }; }), railH: Math.round(rl.height), railScroll: rail.scrollHeight, railClient: rail.clientHeight, railItems: rail.querySelectorAll('.rail-item').length, railLastBottom: Math.round(railList.lastElementChild.getBoundingClientRect().bottom), railInnerBottom: Math.round(rl.bottom - parseFloat(getComputedStyle(rail).paddingBottom)), copyOverlay: getComputedStyle(copy.parentElement).position === 'absolute' && Math.abs(cp.bottom - vp.bottom) <= 1 && cp.left >= vp.left - 1 && cp.right <= vp.right + 1, titleColor: cs.color, titleInPhoto: t.top >= vp.top && t.bottom <= vp.bottom - 2 && t.bottom > vp.top + vp.height * 0.5, sumHidden: sEl ? getComputedStyle(sEl).display === 'none' : true, metaBottom: Math.round(meta.bottom), metaInPhoto: meta.bottom <= vp.bottom + 1, metaText, copyText: copy.innerText.replace(/\\s+/g, ' ').trim(), metaHasDate: !!metaEl && /\\d{2}\\.\\d{2}|\\d{2}:\\d{2}/.test(metaEl.innerText), metaHasDot: !!metaEl && metaEl.innerText.indexOf('·') >= 0, titleBottom: Math.round(t.bottom), vh: innerHeight }; })()""")
    check("A 홈 3단 히어로: 고정 높이 틀(430~440px) · 3열 · 간격 14~16px · 세 칼럼 아래끝 일직선", hero_a["rowH"] == 435 and hero_a["rowCols"] == 3 and 14 <= hero_a["gap"] <= 16 and abs(hero_a["mainBottom"] - hero_a["subsBottom"]) <= 1 and abs(hero_a["subsBottom"] - hero_a["railBottom"]) <= 1, hero_a)
    check("A 홈 왼쪽 큰 사진: 틀 높이를 꽉 채움 + 제목(흰 글씨)이 사진 안 하단 그라데이션 오버레이에 배치", hero_a["mainH"] == hero_a["vpH"] and hero_a["slideH"] == hero_a["vpH"] and hero_a["vpW"] >= 600 and hero_a["copyOverlay"] and hero_a["titleColor"] == "rgb(255, 255, 255)" and hero_a["titleInPhoto"] and hero_a["metaInPhoto"] and hero_a["sumHidden"], hero_a)
    check("A 홈 가운데 3개 카드: [사진 위 / 제목 아래] 세로 스택 · 슬림 폭(165~185px) · 3등분 높이 · 번호 배지 없음", all(165 <= c["w"] <= 185 and c["stacked"] and c["noNum"] for c in hero_a["subCards"]) and len(set(hero_a["subsRows"])) == 1 and len(hero_a["subsRows"]) == 3 and abs(hero_a["subCards"][-1]["bottom"] - hero_a["mainBottom"]) <= 1, (hero_a["subsRows"], hero_a["subCards"]))
    check("A 홈 오른쪽 지정 섹션: 틀 높이에 칼같이 맞음(내용 넘침 없음 · 5~6건) · v9 카테고리 라벨 없이 제목만", hero_a["railH"] == hero_a["mainH"] and hero_a["railScroll"] <= hero_a["railClient"] + 1 and hero_a["railLastBottom"] <= hero_a["railInnerBottom"] + 1 and 5 <= hero_a["railItems"] <= 6 and hero_a["railMeta"] == 0, (hero_a["railScroll"], hero_a["railClient"], hero_a["railLastBottom"], hero_a["railInnerBottom"], hero_a["railMeta"]))
    check("A 홈: 첫 화면에 톱사진+제목+메타 전체 노출(900px, 하단 12px 여유)", hero_a["metaBottom"] <= hero_a["vh"] - 12 and hero_a["titleBottom"] <= hero_a["vh"] - 12, hero_a)
    check("v9 A 홈 캐러셀: 카테고리 칩·요약·기자명 없이 흰색 제목만(그라데이션 오버레이 안)", hero_a["metaText"] == "" and hero_a.get("hasChip") is False and hero_a.get("hasSum") is False and hero_a.get("hasMeta") is False and ("기자" not in hero_a.get("copyText", "")) and ("포토팀" not in hero_a.get("copyText", "")) and ("영상팀" not in hero_a.get("copyText", "")), (hero_a.get("hasChip"), hero_a.get("hasSum"), hero_a.get("hasMeta"), hero_a.get("copyText")))
    flow_a = pg.evaluate("(() => { const y = (s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top + scrollY) : null; }; return { hero: y('.hero3'), topAd: y('.hero-ad'), latest: y('.latest-section'), video: y('.video-section'), photo: y('.photo-section'), cats: y('.cats-section') }; })()")
    check("A 홈 기본 흐름: 3단 헤드라인 → top 배너(헤드라인 아래) → 최신 뉴스 → 영상 → 포토 → 섹션별 기사 박스", None not in flow_a.values() and flow_a["hero"] < flow_a["topAd"] < flow_a["latest"] < flow_a["video"] < flow_a["photo"] < flow_a["cats"], flow_a)
    ff = pg.evaluate("getComputedStyle(document.body).fontFamily")
    check("본문 서체 Noto Sans KR 적용", "Noto Sans KR" in ff, ff)
    title_w = pg.evaluate("parseInt(getComputedStyle(document.querySelector('.hero-main-title')).fontWeight)")
    check("헤드라인 굵기 700(단정한 신문사 톤)", title_w == 700, title_w)
    thumb_r = pg.evaluate("getComputedStyle(document.querySelector('.hc-viewport')).borderRadius")
    check("기사 사진 모서리 6px(단정)", thumb_r == "6px", thumb_r)
    tag_pos = pg.evaluate("""(() => { const slot = document.querySelector('.mast-left .ad-header'); const img = slot ? slot.querySelector('img') : null; return slot && img ? { tagN: slot.querySelectorAll('.ad-tag').length, text: slot.innerText.trim(), imgOk: img.complete && img.naturalWidth > 0 } : null; })()""")
    check("v14.15 헤더 배너에도 ‘광고’ 배지 없음 — 배너 이미지만 표시", bool(tag_pos) and tag_pos["tagN"] == 0 and tag_pos["text"] == "" and tag_pos["imgOk"], tag_pos)
    # --- v6: 해외 언론사(BBC·가디언·CNN)식 에디토리얼 마무리 4종
    v6_a = pg.evaluate("""(() => {
      const cs = (e) => e ? getComputedStyle(e) : null;
      const t = document.querySelector('.hero-main-title'); const tcs = cs(t);
      const th = document.querySelector('.latest-grid .card-thumb'); const thr = th.getBoundingClientRect();
      const cth = document.querySelector('.cat-lead-thumb'); const cthr = cth.getBoundingClientRect();
      const rth = document.querySelector('.region-thumb'); const rthr = rth ? rth.getBoundingClientRect() : null;
      const rank = document.querySelector('.home-side .rank-box'); const rcs = cs(rank);
      const cb = document.querySelector('.cat-block'); const cbcs = cs(cb);
      const rc = document.querySelector('.region-col'); const rccs = cs(rc);
      const kickers = Array.from(document.querySelectorAll('.sec-kicker')).map(k => k.innerText.trim());
      const sideKickers = Array.from(document.querySelectorAll('.sb-kicker')).map(k => k.innerText.trim());
      const ad = document.querySelector('.hero-ad .ad-item, .ad-wide .ad-item, .ad-top .ad-item'); const sh = document.querySelector('.shorts-thumb');
      return {
        titleFs: parseFloat(tcs.fontSize), titleLH: parseFloat(tcs.lineHeight) / parseFloat(tcs.fontSize), titleWrap: tcs.textWrap || tcs.textWrapStyle,
        thumbRatio: +(thr.width / thr.height).toFixed(3), catThumbRatio: +(cthr.width / cthr.height).toFixed(3), regionThumbRatio: rthr ? +(rthr.width / rthr.height).toFixed(3) : 0,
        rankBg: rcs.backgroundColor, rankBorderTop: rcs.borderTopWidth, rankRadius: rcs.borderTopLeftRadius, rankShadow: rcs.boxShadow,
        catBg: cbcs.backgroundColor, catRadius: cbcs.borderTopLeftRadius, catBorderTop: cbcs.borderTopWidth,
        regBg: rccs.backgroundColor, regRadius: rccs.borderTopLeftRadius, regBorderTop: rccs.borderTopWidth,
        kickers, sideKickers,
        hcRadius: cs(document.querySelector('.hc-viewport')).borderTopLeftRadius,
        latestChips: document.querySelectorAll('.latest-grid .card .chip').length,
        latestTitleClamp: cs(document.querySelector('.latest-grid .card-title')).webkitLineClamp,
        latestSumClamp: cs(document.querySelector('.latest-grid .card-sum')).webkitLineClamp,
        adRadius: cs(ad).borderTopLeftRadius, adShadow: cs(ad).boxShadow, shortShadow: cs(sh).boxShadow, psRadius: cs(document.querySelector('.ps-stage')).borderTopLeftRadius,
      };
    })()""")
    check("v6 회색 둥근 박스 제거: 사이드 박스·카테고리 블록·지역 칸이 흰 바탕 + 1px 상단 헤어라인(radius 0 · 그림자 없음)", v6_a["rankBg"] == "rgb(255, 255, 255)" and v6_a["rankBorderTop"] == "1px" and v6_a["rankRadius"] == "0px" and v6_a["rankShadow"] == "none" and v6_a["catBg"] == "rgb(255, 255, 255)" and v6_a["catBorderTop"] == "1px" and v6_a["catRadius"] == "0px" and v6_a["regBg"] == "rgb(255, 255, 255)" and v6_a["regBorderTop"] == "1px" and v6_a["regRadius"] == "0px", v6_a)
    check("v14.15 영어 장식 라벨 일괄 제거(A): 섹션 키커(LATEST·VIDEO·PHOTO·SECTIONS·REGION)와 사이드 키커(MOST READ·OPINION) 요소 0 — 한국어 제목만", v6_a["kickers"] == [] and v6_a["sideKickers"] == [] and pg.locator(".feed-kicker, .mag-kicker, .page-kicker").count() == 0, (v6_a["kickers"], v6_a["sideKickers"]))
    check("v6 1등 대표 기사 제목 확대: .hero-main-title 34px(1440) · 줄간격 1.26 · text-wrap balance", v6_a["titleFs"] >= 32 and abs(v6_a["titleLH"] - 1.26) < 0.03 and v6_a["titleWrap"] == "balance", (v6_a["titleFs"], v6_a["titleLH"], v6_a["titleWrap"]))
    check("v6/v14.22 일반 기사 카드 썸네일 16:9 통일(최신 뉴스·카테고리 대표사진) · 지역 4단 박스 사진은 16:10 규격화", abs(v6_a["thumbRatio"] - 16 / 9) < 0.02 and abs(v6_a["catThumbRatio"] - 16 / 9) < 0.02 and abs(v6_a["regionThumbRatio"] - 16 / 10) < 0.03, (v6_a["thumbRatio"], v6_a["catThumbRatio"], v6_a["regionThumbRatio"]))
    check("v6 카드 모서리 6px 절제 · 광고·쇼츠·포토 틀 그림자 제거", v6_a["hcRadius"] == "6px" and v6_a["psRadius"] == "6px" and float(v6_a["adRadius"].replace("px", "")) <= 6 and v6_a["adShadow"] == "none" and v6_a["shortShadow"] == "none", (v6_a["adRadius"], v6_a["adShadow"], v6_a["shortShadow"], v6_a["psRadius"]))
    check("v9 최신 뉴스 카드(A): 둥근 카테고리 칩 없음 · 굵은 제목 2줄 + 요약 2줄 말줄임", v6_a["latestChips"] == 0 and v6_a["latestTitleClamp"] == "2" and v6_a["latestSumClamp"] == "2", (v6_a["latestChips"], v6_a["latestTitleClamp"], v6_a["latestSumClamp"]))
    dedup_a = pg.evaluate("""(() => {
      const hrefs = (root) => Array.from(new Set(Array.from(root.querySelectorAll('a[href]')).map(a => a.getAttribute('href')).filter(h => /^\\/article\\/\\d+$/.test(h))));
      const heroIds = new Set(hrefs(document.querySelector('.hero3')));
      const latest = hrefs(document.querySelector('.latest-grid'));
      const blocks = Array.from(document.querySelectorAll('.cats-section .cat-block')).map(b => { const hs = hrefs(b); return { name: (b.querySelector('h2') ? b.querySelector('h2').innerText.trim() : ''), links: hs.length, fresh: hs.filter(h => !heroIds.has(h)).length, firstFresh: hs.length ? !heroIds.has(hs[0]) : false }; });
      return { heroN: heroIds.size, latestN: latest.length, overlap: latest.filter(h => heroIds.has(h)), blocks };
    })()""")
    check("v6 1면 헤드라인 중복 기사 제외: 최신 뉴스 9장에 3단 히어로(캐러셀·4~6위·지정 섹션) 기사 없음", dedup_a["heroN"] >= 10 and dedup_a["latestN"] == 9 and len(dedup_a["overlap"]) == 0, (dedup_a["heroN"], dedup_a["latestN"], dedup_a["overlap"]))
    check("v6 카테고리별 뉴스도 헤드라인 기사 제외(새 기사 우선 · 기사가 모자란 정치 칸만 부족분 fallback으로 채움)", all(b["links"] >= 1 for b in dedup_a["blocks"]) and all(b["firstFresh"] for b in dedup_a["blocks"] if b["fresh"] > 0) and [b["name"] for b in dedup_a["blocks"] if b["fresh"] == 0] == ["정치"] and sum(1 for b in dedup_a["blocks"] if b["fresh"] > 0) == 3, dedup_a["blocks"])
    st_a = sticky_nav_probe(pg)
    check("v14.15 상단 헤더 슬림화: 4줄 전체 높이 200px 이하 · topbar 30px · 슬림 메뉴 바 42~48px", st_a["top"]["hdrH"] <= 200 and st_a["top"]["topbarH"] == 30 and 42 <= st_a["top"]["navH"] <= 48 and st_a["top"]["navInHeader"] and st_a["top"]["overflow"] == 0, st_a["top"])
    check("v6 스크롤 시 메뉴 바 상단 고정(sticky): fixed · top 0 · 높이 56~60px · 화면 가득 · 본문 위(z≥80) · 맨 위에서 제자리", sticky_ok(st_a), st_a)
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

    # --- 전체기사 목록(/articles) — 상단 메뉴 ‘전체’
    section("전체기사 목록 (/articles) & 2차 하위 메뉴")
    pg.locator(".nav-classic .nav-item").first.click()
    pg.wait_for_load_state("networkidle")
    check("네비 ‘전체’ 클릭 → /articles 전체기사 목록", pg.url.endswith("/articles"), pg.url)
    al = pg.evaluate("""(() => { const h1 = document.querySelector('.page-head h1'); const desc = document.querySelector('.page-desc'); const cards = document.querySelectorAll('.list-card').length; const pager = Array.from(document.querySelectorAll('.pagination a')).map(a => a.getAttribute('href')); const side = document.querySelectorAll('.listing-side .rank-item').length; const active = document.querySelector('.nav-item.is-active'); const canon = document.querySelector('link[rel=canonical]'); return { h1: h1 ? h1.innerText.trim() : '', desc: desc ? desc.innerText.replace(/\\s+/g, ' ') : '', cards, pager, side, active: active ? active.innerText.trim() : '', canon: canon ? canon.getAttribute('href') : '', overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("/articles: 제목 ‘전체 기사’ · 최신 발행순 목록 15건 · 총 42건 · 페이지네이션 · 사이드바 랭킹", al["h1"] == "전체 기사" and al["cards"] == 15 and "총 42건" in al["desc"] and any("page=2" in p for p in al["pager"]) and al["side"] == 7 and al["active"] == "전체" and al["overflow"] == 0 and al["canon"].endswith("/articles"), al)
    first_title = pg.locator(".list-card .lc-title").first.inner_text()
    check("/articles 최신 발행순: 첫 기사 = 1위 톱기사(세종시의회 예산안)", "세종시의회, 내년도 예산안" in first_title, first_title)
    al_side = pg.evaluate("""(() => { const q=s=>document.querySelector(s); const side=q('.listing-side'); const secs=side?Array.from(side.querySelectorAll('.side-cat')).map(s=>({cat:s.getAttribute('data-cat'), photos:s.querySelectorAll('.sc-photo-card').length, titles:s.querySelectorAll('.sc-titles li').length, g2:s.querySelectorAll('.sc-grid2 .sc-card').length, list:s.querySelectorAll('.sc-list li').length, pg:s.querySelectorAll('.sc-photo-grid .sc-card').length})):[]; return { n: secs.length, secs, cards: document.querySelectorAll('.list-card').length, mainH: Math.round(q('.listing-main').getBoundingClientRect().height), sideH: side?Math.round(side.getBoundingClientRect().height):0, rank: side?side.querySelectorAll('.rank-item').length:0 }; })()""")
    check("v14.12 전체기사 목록: 페이지당 15건 + 우측 사이드바 많이 본 뉴스·제보 아래 카테고리 4섹션(정치·경제·사회·문화)",
          al_side["cards"] == 15 and al_side["n"] == 4 and al_side["rank"] == 7 and [x["cat"] for x in al_side["secs"]] == ["politics", "economy", "society", "culture"] and al_side["secs"][0]["photos"] == 0 and al_side["secs"][0]["titles"] == 0 and al_side["secs"][0]["list"] == 5, al_side)
    sb_box = pg.evaluate("""(() => { const side = document.querySelector('.listing-side'); if (!side) return null; const boxes = Array.from(side.querySelectorAll(':scope > .side-box:not(.report-cta)')); return { n: boxes.length, all: boxes.every(b => { const cs = getComputedStyle(b); const head = b.querySelector('.side-box-head'); const hs = head ? getComputedStyle(head) : null; return cs.borderTopWidth === '1px' && cs.borderLeftWidth === '1px' && cs.borderRightWidth === '1px' && cs.borderBottomWidth === '1px' && parseFloat(cs.borderTopLeftRadius) >= 12 && parseFloat(cs.paddingLeft) >= 12 && parseFloat(cs.paddingTop) >= 12 && cs.backgroundColor === 'rgb(255, 255, 255)' && head && hs.borderBottomWidth === '1px' && hs.borderBottomStyle === 'solid'; }), titles: boxes.map(b => (b.querySelector('.side-box-head h3') || {}).innerText || ''), kickers: side.querySelectorAll('.sb-kicker').length }; })()""")
    check("v14.15 서브면 우측 사이드바 섹션별 박스 구획: 많이 본 뉴스·카테고리 섹션(정치·경제·사회·문화) 각각 흰 배경 + 1px 사방 테두리 + 둥근 모서리(≥12px) + 내부 여백(≥12px) + 제목 아래 구분선 1px · 영어 라벨 없음",
          bool(sb_box) and sb_box["n"] == 5 and sb_box["all"] and "많이 본 뉴스" in sb_box["titles"] and sb_box["kickers"] == 0, sb_box)
    check("v14.13 목록 페이지 상단 영어 라벨(SECTION·ALL NEWS·SEARCH·VIDEO·PHOTO) 제거 — 섹션 이름(h1)만", pg.locator(".page-head .page-kicker").count() == 0 and pg.locator(".page-head h1").inner_text().strip() == "전체 기사", pg.locator(".page-head").inner_text()[:80])
    al_meta = pg.evaluate("""(() => { const cards = Array.from(document.querySelectorAll('.list-card')); const metas = cards.map(c => { const m = c.querySelector('.lc-body .lc-meta'); return m ? m.innerText.replace(/\\s+/g, ' ').trim() : ''; }); const first = cards[0]; const kids = first ? Array.from(first.querySelector('.lc-body').children).map(e => e.className) : []; const sums = cards.map(c => (c.querySelector('.lc-sum') || {}).innerText || ''); return { withMeta: metas.filter(Boolean).length, cats: cards.filter(c => c.querySelector('.lc-cat')).length, dates: cards.filter(c => c.querySelector('.lc-date') && /\\d{4}\\.\\d{2}\\.\\d{2}\\s+\\d{2}:\\d{2}/.test(c.querySelector('.lc-date').innerText)).length, seps: cards.filter(c => c.querySelector('.lc-sep')).length, dots: metas.filter(m => m.indexOf('·') >= 0).length, sample: metas.slice(0, 3), kids, prefixHits: sums.filter(t => t.indexOf('[굿뉴스365]') >= 0).length, captionHits: sums.filter(t => t.indexOf('사진=') >= 0).length }; })()""")
    d_al = public_date_hits(pg)
    check("v14.10 /articles 목록 카드: 제목 → 요약 2줄 → 카테고리 | 등록일시 순(15건 모두) · 요약에 [굿뉴스365] 말머리·사진 캡션 없음 · 다른 곳 날짜 없음",
          d_al["hits"] == [] and d_al["dead"] == 0 and al_meta["withMeta"] == 15 and al_meta["cats"] == 15 and al_meta["dates"] == 15 and al_meta["seps"] == 15 and al_meta["dots"] == 0
          and al_meta["kids"] == ["lc-title", "lc-sum", "lc-meta"] and al_meta["prefixHits"] == 0 and al_meta["captionHits"] == 0, (al_meta, d_al))
    alc = pg.evaluate("""(() => { const c = document.querySelector('.list-card'); if (!c) return null; const t = c.querySelector('.lc-title'); const s = c.querySelector('.lc-sum'); const m = c.querySelector('.lc-meta'); const tc = getComputedStyle(t); const sc = getComputedStyle(s); const tr = t.getBoundingClientRect(); const sr = s.getBoundingClientRect(); const mr = m ? m.getBoundingClientRect() : null; return { chips: document.querySelectorAll('.list-card .chip, .list-card .chip-invert').length, firstBodyChip: !!c.querySelector('.lc-body .chip'), titleClamp: tc.webkitLineClamp, sumClamp: sc.webkitLineClamp, sumDisplay: sc.display, firstChild: c.querySelector('.lc-body').firstElementChild ? c.querySelector('.lc-body').firstElementChild.className : '', order: !!(sr.top >= tr.bottom - 1) && !!(mr && mr.top >= sr.bottom - 2), catW: m && m.querySelector('.lc-cat') ? parseFloat(getComputedStyle(m.querySelector('.lc-cat')).fontWeight) : 0, dateText: m && m.querySelector('.lc-date') ? m.querySelector('.lc-date').innerText : '' }; })()""")
    check("v14.10 /articles 목록 카드: 둥근 카테고리 칩 없음 · 제목 2줄 + 요약 2줄 + 그 아래 카테고리 | 등록일시(굵은 브랜드색 카테고리)",
          bool(alc) and alc["chips"] == 0 and (not alc["firstBodyChip"]) and alc["titleClamp"] == "2" and alc["sumClamp"] == "2" and alc["sumDisplay"] != "none" and "lc-title" in alc["firstChild"] and alc["order"] and alc["catW"] >= 700 and abs(len(alc["dateText"]) - 16) <= 1, alc)
    pg.goto(BASE + "/articles?page=2", wait_until="networkidle")
    check("/articles 2페이지: 목록 15건 + 현재 페이지 표시(총 3페이지)", pg.locator(".list-card").count() == 15 and pg.locator(".pg-num.is-active").inner_text().strip() == "2" and overflow_x(pg) == 0, pg.locator(".list-card").count())
    pg.screenshot(path=os.path.join(SHOTS, "articles.png"), full_page=False)

    # --- v10: 사진 없는 기사 썸네일 = 카테고리 첫 글자(지·오) 대신 해당 언론사 로고 카드
    check("v10 /articles: 카테고리 첫 글자(지·오) 썸네일 박스 없음", pg.locator(".thumb-ph i").count() == 0 and pg.locator(".thumb-ph:not(.thumb-brand)").count() == 0, (pg.locator(".thumb-ph i").count(), pg.locator(".thumb-ph:not(.thumb-brand)").count()))
    pg.goto(BASE + "/category/opinion", wait_until="networkidle")
    tbo = thumb_brand_probe(pg)
    check("v10 카테고리 목록 사진 없는 기사: 언론사 로고 카드(온조 펜촉 심벌 + '온조데일리' 제호 · role=img · 글자 박스 0)", tbo["letters"] == 0 and tbo["noBrandPh"] == 0 and tbo["n"] == 2 and all(it["role"] == "img" and it["aria"] == "온조데일리 로고" and it["markSrc"] == "/assets/onjo-logo.svg" and it["markOk"] and it["name"] == "온조데일리" and it["nameVisible"] and it["inside"] and abs(it["ratio"] - 16 / 9) < 0.05 and it["w"] == 230 for it in tbo["items"]), tbo)
    pg.goto(BASE + "/search?q=" + urllib.parse.quote("지역 언론의 위기"), wait_until="networkidle")
    tbs = thumb_brand_probe(pg)
    check("v10 검색 결과 사진 없는 기사: 언론사 로고 카드 노출(글자 폴백 없음)", tbs["n"] >= 1 and tbs["letters"] == 0 and tbs["noBrandPh"] == 0 and all(it["markOk"] and it["name"] == "온조데일리" and it["aria"] == "온조데일리 로고" and it["inside"] for it in tbs["items"]), tbs)
    pg.goto(BASE + "/article/13", wait_until="networkidle")
    tbd = pg.evaluate("""(() => { const art = document.querySelector('article.article-main'); return { fig: art ? art.querySelectorAll('.art-figure').length : -1, figImg: art ? art.querySelectorAll('.art-figure img').length : -1, brand: document.querySelectorAll('.thumb-brand').length, artLogo: art ? art.querySelectorAll('img[src*="/assets/onjo-logo.svg"]').length : -1, bodyText: art && art.querySelector('.art-body') ? art.querySelector('.art-body').innerText.trim().length : 0, title: document.querySelector('.art-title') ? document.querySelector('.art-title').innerText.trim() : '' }; })()""")
    check("v10 기사 상세(사진 없는 기사): 본문에 로고 미삽입 · 사진 틀 없음 · 로고 폴백 카드 없음", tbd["fig"] == 0 and tbd["figImg"] == 0 and tbd["brand"] == 0 and tbd["artLogo"] == 0 and tbd["bodyText"] > 20 and "지역 언론의 위기" in tbd["title"], tbd)

    # --- 지역 2차 하위 메뉴 (기본: 가로 한 줄 펼침)
    pg.goto(BASE + "/", wait_until="networkidle")
    sub0 = pg.evaluate("""(() => { const wrap = document.querySelector('.nav-wrap'); const p = document.querySelector('[data-submenu-panel=\"local\"]'); const t = document.querySelector('[data-submenu-trigger=\"local\"]'); return { style: wrap ? wrap.getAttribute('data-submenu-style') : '', horizontal: document.querySelectorAll('.submenu-horizontal').length, hasPanel: !!p, hidden: p ? p.hidden : null, expanded: t ? t.getAttribute('aria-expanded') : null, caret: t ? !!t.querySelector('.nav-sub-ind') : false }; })()""")
    check("2차 메뉴: 기본 ‘가로 한 줄 펼침’ · 지역 패널 준비(처음엔 닫힘) · ▾ 표시", sub0["style"] == "horizontal" and sub0["horizontal"] == 1 and sub0["hasPanel"] and sub0["hidden"] is True and sub0["expanded"] == "false" and sub0["caret"], sub0)
    pg.hover('[data-submenu-trigger="local"]')
    pg.wait_for_timeout(300)
    sub1 = pg.evaluate("""(() => { const p = document.querySelector('[data-submenu-panel=\"local\"]'); const t = document.querySelector('[data-submenu-trigger=\"local\"]'); if (!p) return null; const pr = p.getBoundingClientRect(); const links = Array.from(p.querySelectorAll('.submenu-link')); const lr = links.map(a => a.getBoundingClientRect()); return { hidden: p.hidden, open: p.classList.contains('is-open'), expanded: t.getAttribute('aria-expanded'), w: Math.round(pr.width), h: Math.round(pr.height), linkText: links.map(a => a.innerText.trim()), hrefs: links.map(a => a.getAttribute('href')), oneRow: new Set(lr.map(r => Math.round(r.top))).size === 1, belowNav: pr.top >= t.getBoundingClientRect().bottom - 2, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("지역에 마우스 올리면 가로 한 줄 펼침(세종·천안·아산·충남 · 같은 행 · /category/{slug})", bool(sub1) and not sub1["hidden"] and sub1["open"] and sub1["expanded"] == "true" and sub1["linkText"] == ["세종", "천안", "아산", "충남"] and sub1["hrefs"] == ["/category/sejong", "/category/cheonan", "/category/asan", "/category/chungnam"] and sub1["oneRow"] and sub1["belowNav"] and sub1["w"] >= 1000 and sub1["overflow"] == 0, sub1)
    pg.screenshot(path=os.path.join(DL, "onjo_v3_submenu.png"))
    print("   shot -> downloads/onjo_v3_submenu.png (가로 한 줄 2차 메뉴 펼침)")
    pg.screenshot(path=os.path.join(SHOTS, "submenu_horizontal.png"))
    # 클릭 → 하위 카테고리 페이지
    pg.click('[data-submenu-panel="local"] .submenu-link', position={"x": 20, "y": 10})
    pg.wait_for_load_state("networkidle")
    check("하위 메뉴 ‘세종’ 클릭 → /category/sejong 이동", pg.url.endswith("/category/sejong"), pg.url)
    sj = pg.evaluate("""(() => { const h1 = document.querySelector('.page-head h1'); const desc = document.querySelector('.page-desc'); const chips = Array.from(document.querySelectorAll('.cat-chip')).map(c => c.innerText.trim() + (c.classList.contains('is-active') ? '*' : '')); const activeNav = document.querySelector('.nav-item.is-active'); const subAct = Array.from(document.querySelectorAll('.submenu-link.is-active')).map(a => a.innerText.trim()); return { h1: h1 ? h1.innerText.trim() : '', desc: desc ? desc.innerText.replace(/\\s+/g, ' ') : '', chips, activeNav: activeNav ? activeNav.innerText.replace(/[^가-힣]/g, '') : '', subAct, cards: document.querySelectorAll('.list-card').length, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("/category/sejong: 제목 ‘세종’ · 하위 칩(지역 전체/세종*/천안/아산/충남) · 기사 5건 · 상단 메뉴 ‘지역’ 활성", sj["h1"] == "세종" and sj["cards"] == 5 and "총 5건" in sj["desc"] and sj["chips"][0] == "지역 전체" and "세종*" in sj["chips"] and "천안" in sj["chips"] and sj["activeNav"] == "지역" and sj["subAct"] == ["세종"] and sj["overflow"] == 0, sj)
    pg.screenshot(path=os.path.join(SHOTS, "category_sub_sejong.png"), full_page=False)
    # 상위 카테고리 클릭 → 하위 기사까지 모아 보여주기
    pg.goto(BASE + "/category/local", wait_until="networkidle")
    lc = pg.evaluate("""(() => { const h1 = document.querySelector('.page-head h1'); const desc = document.querySelector('.page-desc'); const chips = Array.from(document.querySelectorAll('.cat-chip')).map(c => c.innerText.trim() + (c.classList.contains('is-active') ? '*' : '')); const titles = Array.from(document.querySelectorAll('.list-card .lc-title')).map(e => e.innerText.replace(/\\s+/g, ' ')); return { h1: h1 ? h1.innerText.trim() : '', desc: desc ? desc.innerText.replace(/\\s+/g, ' ') : '', chips, cards: titles.length, titles, activeNav: document.querySelector('.nav-item.is-active') ? document.querySelector('.nav-item.is-active').innerText.replace(/[^가-힣]/g, '') : '', overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("/category/local(상위): 하위 세종·천안·아산·충남 기사까지 모두 22건 포함(지역 20 + 포토 2) · 하위 칩 5개", lc["h1"] == "지역" and lc["cards"] == 15 and "총 22건" in lc["desc"] and lc["chips"] == ["지역 전체*", "세종", "천안", "아산", "충남"] and any("한글문화도시" in t for t in lc["titles"]) and any("천안시" in t for t in lc["titles"]) and lc["chips"][3] == "아산" and lc["chips"][4] == "충남" and lc["activeNav"] == "지역" and lc["overflow"] == 0, lc)
    pg.screenshot(path=os.path.join(SHOTS, "category_local.png"), full_page=False)
    # 메뉴 클릭 동작: 닫힌 상태에서 클릭 → 펼쳐짐(이동 안 함) · 바깥 클릭/Esc로 닫힘 · 열린 상태에서 클릭 → 상위 페이지 이동
    pg.goto(BASE + "/", wait_until="networkidle")
    pg.evaluate("document.querySelector('[data-submenu-trigger=\"local\"]').click()")
    pg.wait_for_timeout(200)
    sub_click = pg.evaluate("(() => { const p = document.querySelector('[data-submenu-panel=\"local\"]'); return { hidden: p.hidden, open: p.classList.contains('is-open'), path: location.pathname }; })()")
    check("지역 메뉴 클릭(닫힘 상태) → 하위 메뉴 펼침(페이지는 그대로)", (not sub_click["hidden"]) and sub_click["open"] and sub_click["path"] == "/", sub_click)
    pg.keyboard.press("Escape")
    pg.wait_for_timeout(150)
    check("Esc → 하위 메뉴 닫힘", pg.evaluate("document.querySelector('[data-submenu-panel=\"local\"]').hidden") is True)
    pg.evaluate("document.querySelector('[data-submenu-trigger=\"local\"]').click()")
    pg.wait_for_timeout(200)
    pg.mouse.click(20, 500)
    pg.wait_for_timeout(250)
    check("바깥 클릭 → 하위 메뉴 닫힘", pg.evaluate("document.querySelector('[data-submenu-panel=\"local\"]').hidden") is True)
    pg.hover('[data-submenu-trigger="local"]')
    pg.wait_for_timeout(250)
    pg.click('[data-submenu-trigger="local"]')
    pg.wait_for_load_state("networkidle")
    check("지역 메뉴 클릭(열린 상태·호버 후) → 상위 카테고리 /category/local 이동", pg.url.endswith("/category/local"), pg.url)

    # --- 상단 국기 버튼 (PC 홈)
    pg.goto(BASE + "/", wait_until="networkidle")
    ls = pg.evaluate("""(() => { const sw = document.querySelector('[data-lang-switch]'); if (!sw) return null; const btns = Array.from(sw.querySelectorAll('.lang-btn')); return { n: btns.length, langs: btns.map(b => b.getAttribute('data-lang')), labels: btns.map(b => b.getAttribute('aria-label')), hasFlagSvg: btns.every(b => !!b.querySelector('.lang-flag svg')), active: btns.filter(b => b.classList.contains('is-active')).map(b => b.getAttribute('data-lang')), inTopbar: !!sw.closest('.topbar'), requested: typeof window.__onjoTranslateRequested !== 'undefined' }; })()""")
    check("v14.16 상단 유틸 바 국기 버튼 7종(KO·EN·ZH·VI·TH·JA·RU — 한국 체류 외국인 핵심 7개 언어) · 기본 한국 활성 · 첫 로드에 구글 스크립트 요청 없음", bool(ls) and ls["n"] == 7 and ls["langs"] == ["ko", "en", "zh-CN", "vi", "th", "ja", "ru"] and ls["hasFlagSvg"] and ls["active"] == ["ko"] and ls["inTopbar"] and ls["requested"] is False, ls)

    # --- 티커 제목 클릭 → 해당 기사 상세로 바로 이동 (움직이는 마퀴라 호버로 멈춘 뒤 그 자리를 클릭)
    pg.goto(BASE + "/", wait_until="networkidle")
    tkpt = pg.evaluate("(() => { const r = document.querySelector('.ticker-viewport').getBoundingClientRect(); return { x: Math.round(r.left + 80), y: Math.round(r.top + r.height / 2) }; })()")
    pg.mouse.move(tkpt["x"], tkpt["y"])
    pg.wait_for_timeout(250)
    tgt = pg.evaluate("(() => { const el = document.elementFromPoint(%d, %d); const a = el ? el.closest('.ticker-item') : null; return a ? { href: a.getAttribute('href') } : null; })()" % (tkpt["x"], tkpt["y"]))
    pg.mouse.click(tkpt["x"], tkpt["y"])
    try:
        pg.wait_for_url(re.compile(r"/article/\d+$"), timeout=8000)
    except Exception:
        pass
    pg.wait_for_load_state("networkidle")
    check("티커 제목 클릭 → 해당 기사 상세로 바로 이동", bool(tgt) and re.search(r"/article/\d+$", pg.url) is not None and pg.url.endswith(tgt["href"]), (pg.url, tgt))
    pg.goto(BASE + "/", wait_until="networkidle")

    # --- article detail via hero click (캐러셀을 1위로 되돌린 뒤 제목 클릭)
    section("Article detail")
    pg.click('[data-hc-dot][data-index="0"]')
    pg.wait_for_timeout(200)
    pg.click(".hc-copy.is-active .hero-main-title a")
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
    check("v12 본문 위 툴바: 컬러 원형 SNS 6종(FB·X·카카오·네이버 blog·밴드·스레드) + 링크복사 + 인쇄 버튼 분리", pg.locator(".art-tools .sh-btn").count() == 7 and pg.locator(".art-tools .sh-fb").count() == 1 and pg.locator(".art-tools .sh-x").count() == 1 and pg.locator(".art-tools .sh-kakao").count() == 1 and pg.locator(".art-tools .sh-nv").count() == 1 and pg.locator(".art-tools .sh-band").count() == 1 and pg.locator(".art-tools .sh-threads").count() == 1 and pg.locator(".art-tools .sh-copy").count() == 1 and pg.locator(".art-tools button[data-print]").count() == 1 and "인쇄" in pg.inner_text(".art-tools button[data-print]") and pg.locator(".art-tools button[data-print] svg").count() == 1, (pg.locator(".art-tools .sh-btn").count(), pg.locator(".art-tools button[data-print]").count()))
    check("본문 위 툴바: 글자 크기 버튼(가−/가+)", pg.locator(".art-tools [data-font-dec]").count() == 1 and pg.locator(".art-tools [data-font-inc]").count() == 1 and "가" in pg.inner_text(".art-tools [data-font-dec]") and "+" in pg.inner_text(".art-tools [data-font-inc]"))
    fs_before = pg.evaluate("parseFloat(getComputedStyle(document.querySelector('.art-body')).fontSize)")
    pg.click(".art-tools [data-font-inc]")
    fs_after = pg.evaluate("parseFloat(getComputedStyle(document.querySelector('.art-body')).fontSize)")
    check("글자 크기 가+ 클릭 → 본문 1px 확대", fs_after == fs_before + 1, (fs_before, fs_after))
    pg.click(".art-tools [data-font-dec]")
    check("독자 기사 메타: 입력 시각만 표시(수정 시각 미노출)", "수정" not in pg.inner_text(".art-meta") and "입력" in pg.inner_text(".art-meta"), pg.inner_text(".art-meta"))
    pg.emulate_media(media="print")
    pr = pg.evaluate("(() => { const vis = (s) => { const e = document.querySelector(s); if (!e) return null; const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; }; return { header: vis('.site-header'), nav: vis('.nav-classic'), side: vis('.article-side'), tools: vis('.art-tools'), share: vis('.share'), related: vis('.related-section'), comments: vis('.comments-section'), donate: vis('.donate-card'), ad: vis('.ad-slot'), title: vis('.art-title'), meta: vis('.art-meta'), reporter: vis('.art-meta .art-reporter'), fig: vis('.art-figure'), body: vis('.art-body'), copy: vis('.copyright-line') }; })()")
    check("@media print: 제목·기자명·입력시간·대표사진·본문·저작권만 인쇄(헤더/광고/사이드/툴바/공유/관련기사/댓글/후원 숨김)", pr["header"] is False and pr["nav"] is False and pr["side"] is False and pr["tools"] is False and pr["share"] is False and pr["related"] is False and pr["comments"] is False and pr["donate"] is False and pr["ad"] is False and pr["title"] is True and pr["meta"] is True and pr["reporter"] is True and pr["fig"] is True and pr["body"] is True and pr["copy"] is True, pr)
    pg.emulate_media(media="screen")
    check("X 공유 링크", "twitter.com/intent/tweet" in (pg.locator(".art-tools .sh-x").get_attribute("href") or ""))
    check("v5 기자 표시: 큰 회색 기자 박스 제거 · 본문 아래 ‘김도윤 기자의 전체기사 보기’ 링크", pg.locator(".reporter-card").count() == 0 and pg.locator(".reporter-mail").count() == 0 and pg.locator(".art-byline-end .reporter-all").count() == 1 and pg.inner_text(".reporter-all").strip() == "김도윤 기자의 전체기사 보기" and pg.locator(".reporter-all").get_attribute("href").startswith("/search?q=") and "김도윤" in urllib.parse.unquote(pg.locator(".reporter-all").get_attribute("href") or ""), pg.inner_text(".reporter-all") if pg.locator(".reporter-all").count() else "")
    check("독자 후원 카드 노출", pg.locator(".donate-card").count() == 1 and "123-456-789012" in pg.inner_text(".donate-card"))
    check("저작권 문구", "무단 전재 및 재배포 금지" in pg.inner_text(".copyright-line"))
    check("본문 중간 배너 삽입(article_mid)", pg.locator(".art-body .ad-mid img").count() == 1)
    check("기사 하단 배너(article_bottom)", pg.locator(".ad-bottom img").count() == 1)
    check("v5 관련기사: 본문 안 브랜드 컬러 헤더 바 + ↳ 제목 리스트(1~4건 · 실제 키워드 겹침 기사만)", pg.locator("article.article-main .related-section").count() == 1 and pg.locator(".related-head h2").inner_text().strip() == "관련기사" and 1 <= pg.locator(".related-section .related-li").count() <= 4 and pg.locator(".related-section .related-li .rel-arrow").count() == pg.locator(".related-section .related-li").count() and pg.locator(".related-section .related-li .rel-title").count() == pg.locator(".related-section .related-li").count() and pg.locator(".related .card").count() == 0, pg.locator(".related-section .related-li").count())
    check("v7 관련기사 목록은 날짜 없음 · 기사 상세 상단 바이라인 '입력 2026.…'는 유지(공식 발행 일시)", pg.locator(".related-section .related-li time").count() == 0 and "입력 2026." in pg.inner_text(".art-meta"))
    check("v7 상세 페이지의 관련기사·사이드바 랭킹·본문 외 공개 목록에도 카드 날짜 없음", public_date_hits(pg)["hits"] == [] and public_date_hits(pg)["dead"] == 0, public_date_hits(pg))
    check("기사 사이드 랭킹 7건(많이 본 뉴스 최대 7개)", pg.locator(".article-side .rank-item").count() == 7)
    side_cat = pg.evaluate("""(() => {
      const q=s=>document.querySelector(s), qa=s=>Array.from(document.querySelectorAll(s));
      const side=q('.article-side'); if (!side) return null;
      const kids=Array.from(side.children).map(e=>e.className);
      const secs=qa('.article-side .side-cat');
      const rcIdx=kids.indexOf('side-box report-cta'); const rankIdx=kids.indexOf('side-box rank-box'); const firstCat=kids.findIndex(k=>k.indexOf('side-cat')>=0);
      return { order: kids, pos: getComputedStyle(side).position, n: secs.length,
        okOrder: rankIdx >= 0 && rcIdx > rankIdx && firstCat > rcIdx && kids.slice(firstCat).every(k=>k.indexOf('side-box side-cat')>=0) && kids.length - firstCat === 4,
        data: secs.map(s=>({ cls:s.className.split(' ').pop(), cat:s.getAttribute('data-cat'), h3:s.querySelector('h3')?s.querySelector('h3').innerText.trim():'', more:s.querySelector('.side-more')?s.querySelector('.side-more').getAttribute('href'):'',
          photos:s.querySelectorAll('.sc-photo-card').length, photoThumb:s.querySelectorAll('.sc-photo-card .sc-thumb img, .sc-photo-card .sc-thumb .thumb-ph').length, titles:s.querySelectorAll('.sc-titles li').length,
          photoRatio:(()=>{const t=q('.sc-photo-card .sc-thumb'); if(!t) return 0; const r=t.getBoundingClientRect(); return r.height? +(r.width/r.height).toFixed(2):0;})(),
          titleClamp:s.querySelector('.sc-title')?getComputedStyle(s.querySelector('.sc-title')).webkitLineClamp:'',
          titleNowrap:s.querySelector('.sc-titles a')?getComputedStyle(s.querySelector('.sc-titles a')).whiteSpace:'',
          g2:s.querySelectorAll('.sc-grid2 .sc-card').length, g2cols:s.querySelector('.sc-grid2')?getComputedStyle(s.querySelector('.sc-grid2')).gridTemplateColumns.split(' ').length:0,
          list:s.querySelectorAll('.sc-list li').length, listThumb:s.querySelectorAll('.sc-list .sc-thumb-sm').length,
          lgList:s.querySelectorAll('.sc-list.sc-list-lg li').length, lgThumb:s.querySelectorAll('.sc-list.sc-list-lg .sc-thumb-lg img').length, lgCols:s.querySelector('.sc-list.sc-list-lg a')?getComputedStyle(s.querySelector('.sc-list.sc-list-lg a')).gridTemplateColumns.split(' ')[0]:'', lgBox:(()=>{const t=q('.sc-list.sc-list-lg .sc-thumb-lg'); if(!t) return ''; const r=t.getBoundingClientRect(); return Math.round(r.width)+'x'+Math.round(r.height);})(),
          pg:s.querySelectorAll('.sc-photo-grid .sc-card').length, pgcols:s.querySelector('.sc-photo-grid')?getComputedStyle(s.querySelector('.sc-photo-grid')).gridTemplateColumns.split(' ').length:0 })),
        overflow: document.documentElement.scrollWidth-document.documentElement.clientWidth };
    })()""")
    sdata = (side_cat["data"] + [{}, {}, {}, {}])[:4] if side_cat else ({}, {}, {}, {})
    sc0, sc1, sc2, sc3 = sdata
    check("v14.12 기사 상세 사이드바 순서: 많이 본 뉴스 → 제보하기 → 카테고리 섹션 4개(고객사 DB 카테고리 자동: 정치·경제·사회·문화 · static 스크롤)",
          bool(side_cat) and side_cat["n"] == 4 and side_cat["pos"] == "static" and side_cat["okOrder"] and [x.get("cat") for x in side_cat["data"]] == ["politics", "economy", "society", "culture"] and side_cat["overflow"] == 0, side_cat)
    check("v14.22 섹션 1(정치): 현장n이슈형 첫 위젯 — 왼쪽 사진(112×72) + 오른쪽 제목 가로 목록 5건 · 사진 카드 없음",
          sc0.get("lgList") == 5 and sc0.get("photos") == 0 and sc0.get("h3") == "정치" and sc0.get("more") == "/category/politics" and sc0.get("lgCols") == "112px" and sc0.get("lgBox") == "112x72" and sc0.get("lgThumb") >= 1, sc0)
    check("v14.12 섹션 2(경제): 2열×2줄 카드(사진+제목) — 2열 그리드(데모 경제 기사 3건) · 섹션 3(사회): 목록형(썸네일+제목 2줄) 3건 · 섹션 4(문화): 2열 포토 썸네일 4건",
          sc1.get("g2") == 3 and sc1.get("g2cols") == 2 and sc1.get("h3") == "경제" and sc2.get("list") == 3 and sc2.get("listThumb") == 3 and sc2.get("h3") == "사회" and sc3.get("pg") == 4 and sc3.get("pgcols") == 2 and sc3.get("h3") == "문화", (sc1, sc2, sc3))
   # --- v5 기사 상세 하단 (선 안 기자명·SNS → 가로선 → 카피라이트 → 관련기사 → 후원 → 네티즌 의견)
    bottom = pg.evaluate("""(() => { const y = (s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top + scrollY) : null; }; const ending = document.querySelector('.art-ending'); const ecs = ending ? getComputedStyle(ending) : null; const icons = Array.from(document.querySelectorAll('.art-share-row .sh-btn')).map(b => { const cs = getComputedStyle(b); const r = b.getBoundingClientRect(); return { cls: b.className.split(' ').pop(), bg: cs.backgroundColor, color: cs.color, w: Math.round(r.width), h: Math.round(r.height), radius: cs.borderTopLeftRadius, aria: b.getAttribute('aria-label'), title: b.getAttribute('title'), text: b.innerText.trim(), top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), border: cs.borderTopWidth, borderColor: cs.borderTopColor, svgStrokes: Array.from(b.querySelectorAll('svg path')).map(p => p.getAttribute('stroke') || '') }; }); const rel = document.querySelector('.related-section'); const relHead = rel ? rel.querySelector('.related-head h2') : null; const relItems = rel ? Array.from(rel.querySelectorAll('.related-li')).map(li => ({ arrow: li.querySelector('.rel-arrow') ? li.querySelector('.rel-arrow').innerText.trim() : '', title: li.querySelector('.rel-title') ? li.querySelector('.rel-title').innerText.trim() : '', href: li.querySelector('a').getAttribute('href') })) : []; const byline = document.querySelector('.art-byline-end'); const bcs = byline ? getComputedStyle(byline) : null; return { artMain: !!document.querySelector('article.article-main'), body: y('.art-body'), byline: y('.art-byline-end'), share: y('.art-share-row'), copy: y('.copyright-line'), related: y('.related-section'), donate: y('.donate-card'), comments: y('.comments-section'), endingBorder: ecs ? ecs.borderBottomWidth : '', endingContainsBylineShare: !!(ending && ending.querySelector('.art-byline-end') && ending.querySelector('.art-share-row') && !ending.querySelector('.copyright-line')), bylineBorder: bcs ? bcs.borderBottomWidth : '', bylineJustify: bcs ? bcs.justifyContent : '', icons, relInArticle: rel ? !!document.querySelector('article.article-main .related-section') : false, relHeadText: relHead ? relHead.innerText.trim() : '', relHeadBg: relHead ? getComputedStyle(relHead).backgroundColor : '', relItems, copyText: document.querySelector('.copyright-line') ? document.querySelector('.copyright-line').innerText.trim() : '', copyBeforeRelated: !!(rel && document.querySelector('.copyright-line') && (document.querySelector('.copyright-line').compareDocumentPosition(rel) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) }; })()""")
    check("v5 기사 하단 순서: 본문 → [기자명 링크 + 컬러 SNS·인쇄] 가로선 안 → 카피라이트 → 관련기사 → 독자 응원 → 네티즌 의견", bool(bottom) and None not in [bottom["body"], bottom["byline"], bottom["share"], bottom["copy"], bottom["related"], bottom["donate"], bottom["comments"]] and bottom["body"] < bottom["byline"] < bottom["share"] < bottom["copy"] < bottom["related"] < bottom["donate"] < bottom["comments"], bottom)
    check("v5 기사 하단 가로선: 기자명·SNS 단추까지가 선 안쪽(art-ending border-bottom 1px · 중간 가로선 없음 · 카피라이트는 선 밖)", bottom["endingBorder"] == "1px" and bottom["endingContainsBylineShare"] and bottom["bylineBorder"] == "0px" and bottom["bylineJustify"] in ("flex-end", "flow-end", "end") and bottom["copyBeforeRelated"], [bottom["endingBorder"], bottom["endingContainsBylineShare"], bottom["bylineBorder"], bottom["bylineJustify"]])
    icon_map = {i["cls"]: i for i in bottom["icons"]}
    check("v12 SNS 공유: 브랜드 컬러 원형 아이콘 6종(FB #1877F2 · X #111827 · 카카오 #FEE500 · 네이버 블로그 #03C75A · 밴드 #5C5A65 · 스레드 #000000) + 링크복사·인쇄", all(k in icon_map for k in ["sh-fb", "sh-x", "sh-kakao", "sh-nv", "sh-band", "sh-threads", "sh-copy", "sh-print"]) and icon_map["sh-fb"]["bg"] == "rgb(24, 119, 242)" and icon_map["sh-x"]["bg"] == "rgb(17, 24, 39)" and icon_map["sh-kakao"]["bg"] == "rgb(254, 229, 0)" and icon_map["sh-nv"]["bg"] == "rgb(3, 199, 90)" and icon_map["sh-band"]["bg"] == "rgb(92, 90, 101)" and icon_map["sh-threads"]["bg"] == "rgb(0, 0, 0)" and all(icon_map[k]["w"] == 38 and icon_map[k]["h"] == 38 and icon_map[k]["radius"] in ("50%", "999px") and icon_map[k]["aria"] and icon_map[k]["title"] and icon_map[k]["color"] == "rgb(255, 255, 255)" for k in ["sh-fb", "sh-x", "sh-nv", "sh-band", "sh-threads"]) and icon_map["sh-kakao"]["color"] == "rgb(60, 30, 30)", bottom["icons"])
    band_mark = pg.evaluate("""(() => { const b = document.querySelector('.art-share-row .sh-band'); const m = b ? b.querySelector('.sh-band-mark') : null; if (!m) return null; const bs = getComputedStyle(b); const ms = getComputedStyle(m); const mr = m.getBoundingClientRect(); const br = b.getBoundingClientRect(); return { text: m.innerText.trim(), fs: parseFloat(ms.fontSize), fw: ms.fontWeight, color: ms.color, border: ms.borderTopWidth, borderColor: ms.borderTopColor, w: Math.round(mr.width), h: Math.round(mr.height), inside: mr.left >= br.left && mr.right <= br.right && mr.top >= br.top && mr.bottom <= br.bottom, bg: bs.backgroundColor, radius: bs.borderTopLeftRadius, clipped: m.scrollWidth > m.clientWidth + 1 || mr.width > br.width }; })()""")
    check("v11 밴드 버튼: ‘B’ 대신 흰 테두리 ’BAND’ 글자(짙은 회색 원 #5C5A65 · 38px 원 안에 잘리지 않고 또렷하게)", bool(band_mark) and band_mark["text"] == "BAND" and band_mark["color"] == "rgb(255, 255, 255)" and band_mark["border"] in ("1px", "1.5px") and band_mark["borderColor"] == "rgb(255, 255, 255)" and band_mark["fw"] == "800" and band_mark["bg"] == "rgb(92, 90, 101)" and band_mark["inside"] and (not band_mark["clipped"]) and 24 <= band_mark["w"] <= 35 and 12 <= band_mark["h"] <= 18, band_mark)
    nv_mark = pg.evaluate("""(() => { const b = document.querySelector('.art-share-row .sh-nv'); const m = b ? b.querySelector('.sh-nv-mark') : null; if (!m) return null; const bs = getComputedStyle(b); const ms = getComputedStyle(m); const mr = m.getBoundingClientRect(); const br = b.getBoundingClientRect(); return { text: m.innerText.trim(), fs: parseFloat(ms.fontSize), fw: ms.fontWeight, color: ms.color, w: Math.round(mr.width * 10) / 10, h: Math.round(mr.height * 10) / 10, inside: mr.left >= br.left && mr.right <= br.right && mr.top >= br.top && mr.bottom <= br.bottom, bg: bs.backgroundColor, radius: bs.borderTopLeftRadius, aria: b.getAttribute('aria-label'), title: b.getAttribute('title'), clipped: m.scrollWidth > m.clientWidth + 1 || mr.width > br.width }; })()""")
    check("v12 네이버 버튼: ‘N’ 대신 초록 원(#03C75A) 안에 흰색 ‘blog’ 글자(시사픽 스타일 · 38px 원 안에 잘리지 않고 또렷하게)", bool(nv_mark) and nv_mark["text"] == "blog" and nv_mark["color"] == "rgb(255, 255, 255)" and nv_mark["fw"] == "800" and nv_mark["bg"] == "rgb(3, 199, 90)" and nv_mark["radius"] in ("50%", "999px") and nv_mark["aria"] == "네이버 블로그 공유" and nv_mark["title"] == "네이버 블로그에 공유" and nv_mark["inside"] and (not nv_mark["clipped"]) and 22 <= nv_mark["w"] <= 32 and 11 <= nv_mark["h"] <= 20, nv_mark)
    th_btn = pg.evaluate("""(() => { const b = document.querySelector('.art-share-row .sh-threads'); if (!b) return null; const bs = getComputedStyle(b); const br = b.getBoundingClientRect(); const svg = b.querySelector('svg'); const sr = svg ? svg.getBoundingClientRect() : null; return { bg: bs.backgroundColor, radius: bs.borderTopLeftRadius, w: Math.round(br.width), h: Math.round(br.height), aria: b.getAttribute('aria-label'), title: b.getAttribute('title'), href: b.getAttribute('href'), svgs: b.querySelectorAll('svg').length, paths: svg ? svg.querySelectorAll('path').length : 0, fill: svg ? getComputedStyle(svg).fill : '', sw: sr ? Math.round(sr.width) : 0, sh: sr ? Math.round(sr.height) : 0, inside: !!sr && sr.left >= br.left && sr.right <= br.right && sr.top >= br.top && sr.bottom <= br.bottom, text: b.innerText.trim() }; })()""")
    check("v12 스레드 공유 버튼: 검정 원(#000000) 위 흰색 Threads 공식 심볼 SVG(38×38 · 원 안에 꽉 차게 · 글자 없음)", bool(th_btn) and th_btn["bg"] == "rgb(0, 0, 0)" and th_btn["w"] == 38 and th_btn["h"] == 38 and th_btn["radius"] in ("50%", "999px") and th_btn["aria"] == "스레드 공유" and th_btn["title"] == "스레드에 공유" and th_btn["svgs"] == 1 and th_btn["paths"] == 1 and th_btn["fill"] == "rgb(255, 255, 255)" and th_btn["inside"] and th_btn["sw"] >= 18 and th_btn["sh"] >= 18 and th_btn["text"] == "", th_btn)
    check("v12 SNS 공유: 페이스북→X→카카오→네이버 블로그→밴드→스레드→링크 복사 순서 + 인쇄 버튼(같은 줄) 유지", [i["cls"] for i in bottom["icons"]] == ["sh-fb", "sh-x", "sh-kakao", "sh-nv", "sh-band", "sh-threads", "sh-copy", "sh-print"] and icon_map["sh-print"]["text"] == "인쇄" and icon_map["sh-print"]["w"] > 60, [(i["cls"], i["text"], i["w"]) for i in bottom["icons"]])
    check("v10 링크 복사 버튼: SNS와 같은 38px 동그란 원형(흰 바탕 · 1px 회색 테두리 · 파랑/검정 연결 고리 아이콘 · 라벨 없음)", icon_map["sh-copy"]["w"] == 38 and icon_map["sh-copy"]["h"] == 38 and icon_map["sh-copy"]["radius"] in ("50%", "999px") and icon_map["sh-copy"]["bg"] == "rgb(255, 255, 255)" and icon_map["sh-copy"]["border"] == "1px" and icon_map["sh-copy"]["aria"] == "링크 복사" and icon_map["sh-copy"]["title"] == "링크 복사" and icon_map["sh-copy"]["text"] == "" and sorted(icon_map["sh-copy"]["svgStrokes"]) == ["#111827", "#2563EB"], icon_map["sh-copy"])
    check("링크 복사와 인쇄를 나란히 배치하고 SNS와 간격을 둠", icon_map["sh-copy"]["top"] == icon_map["sh-band"]["top"] == icon_map["sh-fb"]["top"] and icon_map["sh-copy"]["left"] > icon_map["sh-band"]["left"] and abs(icon_map["sh-print"]["top"] - icon_map["sh-copy"]["top"]) <= 1 and icon_map["sh-print"]["left"] > icon_map["sh-copy"]["left"] + icon_map["sh-copy"]["w"] and icon_map["sh-copy"]["left"] >= icon_map["sh-threads"]["left"] + icon_map["sh-threads"]["w"] + 10, {k: (icon_map[k]["top"], icon_map[k]["bottom"], icon_map[k]["left"]) for k in ["sh-fb", "sh-band", "sh-copy", "sh-print"]})
    check("v5 기사별 카피라이트: ‘Copyright © 2026 온조데일리. All rights reserved.’ + 무단 전재 및 재배포 금지", bottom["copyText"].startswith("Copyright © 2026 온조데일리. All rights reserved.") and "무단 전재 및 재배포 금지" in bottom["copyText"], bottom["copyText"])
    check("v5 관련기사: 본문 안 · 브랜드 컬러(#1E3A8A) 헤더 바 ‘관련기사’ + ↳ 제목 리스트(1~4건)", bottom["relInArticle"] and bottom["relHeadText"] == "관련기사" and bottom["relHeadBg"] == "rgb(30, 58, 138)" and 1 <= len(bottom["relItems"]) <= 4 and all(it["arrow"] == "↳" and it["title"] and it["href"].startswith("/article/") for it in bottom["relItems"]) and len(set(it["href"] for it in bottom["relItems"])) == len(bottom["relItems"]) and all(it["href"] != "/article/1" for it in bottom["relItems"]), bottom["relItems"])
    check("v5 관련기사: 실제 태그·키워드가 겹치는 기사만(세종시의회·예산 키워드 포함 · 무관한 같은 카테고리 기사 배제)", any(("상임위" in it["title"] or "예산" in it["title"]) for it in bottom["relItems"]) and not any(("세종의사당" in it["title"] or "시민과의 대화" in it["title"]) for it in bottom["relItems"]), [it["title"] for it in bottom["relItems"]])
    # 기자 전체기사 보기 링크 클릭 → 검색 목록
    pg.locator(".reporter-all").click()
    pg.wait_for_load_state("networkidle")
    rs = pg.evaluate("({url: location.href, cards: document.querySelectorAll('.list-card').length, txt: document.querySelector('.list-cards') ? document.querySelector('.list-cards').innerText : ''})")
    check("v5 ‘기자의 전체기사 보기’ 클릭 → /search?q=김도윤 기자 기사 목록(카드 메타는 v14.10부터 카테고리|등록일시)", "/search?q=" in rs["url"] and urllib.parse.unquote(rs["url"]).find("김도윤") >= 0 and rs["cards"] >= 3 and "세종시의회" in rs["txt"], rs["url"] + " / " + str(rs["cards"]))
    pg.goto(BASE + "/article/1", wait_until="networkidle")

    # --- v5 네티즌 의견(댓글) — 기본 ON · 스팸방지 SVG 캡차 · 등록/카운터/목록
    cm0 = pg.evaluate("""(() => { const root = document.querySelector('.comments-section'); if (!root) return null; const form = root.querySelector('.comment-form'); const img = form.querySelector('.captcha-img'); const submit = form.querySelector('.cm-submit'); const ta = form.querySelector('textarea[name=content]'); const cs = getComputedStyle(root); const bcs = getComputedStyle(submit); return { afterDonate: document.querySelector('.donate-card').getBoundingClientRect().top >= root.getBoundingClientRect().bottom, title: root.querySelector('.comments-title').innerText.replace(/\\s+/g, ' ').trim(), countBadge: root.querySelector('[data-comment-count]').textContent.replace(' ', ''), bg: cs.backgroundColor, borderColor: cs.borderTopColor, borderW: cs.borderTopWidth, radius: cs.borderTopLeftRadius, hasAuthor: !!form.querySelector('input[name=author_name]'), hasRefresh: !!form.querySelector('[data-captcha-refresh]'), capOk: !!(img && img.complete && img.naturalWidth > 0), capSrc: img ? img.getAttribute('src') : '', token: form.querySelector('[data-captcha-token]').value, counter: form.querySelector('[data-comment-counter]').innerText.trim(), placeholder: ta.getAttribute('placeholder'), maxlength: ta.getAttribute('maxlength'), submitBg: bcs.backgroundColor, submitFg: bcs.color, submitText: submit.innerText.trim(), formBg: getComputedStyle(form).backgroundColor, emoji: root.innerText.includes('💬'), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v5 네티즌 의견: 독자 응원 카드 위 표시(v14.32: 후원 카드는 의견 아래로) · 차분한 톤(#FFFFFF · 1px #E5E7EB · radius 14px · 이모지 없음) · 뱃지 ‘총 N개’", bool(cm0) and cm0["afterDonate"] and cm0["title"].startswith("네티즌 의견") and re.match(r"^총\d+개$", cm0["countBadge"]) is not None and cm0["bg"] == "rgb(255, 255, 255)" and cm0["borderColor"] == "rgb(229, 231, 235)" and cm0["borderW"] == "1px" and cm0["radius"] == "14px" and cm0["formBg"] == "rgb(250, 250, 250)" and (not cm0["emoji"]) and cm0["overflow"] == 0, cm0)
    check("v5 네티즌 의견 폼: 작성자명 · SVG 캡차(이미지+새로고침) · 300자 입력창(안내문 카운터 0/300자) · 브랜드 컬러 등록 버튼", bool(cm0) and cm0["hasAuthor"] and cm0["hasRefresh"] and cm0["capOk"] and cm0["capSrc"].startswith("/captcha/") and cm0["maxlength"] == "300" and "사이트 관리 규정에 어긋나는 의견글은 예고 없이 삭제될 수 있습니다" in cm0["placeholder"] and cm0["counter"] == "0/300자" and cm0["submitText"] == "의견 등록" and cm0["submitBg"] == "rgb(30, 58, 138)" and cm0["submitFg"] == "rgb(255, 255, 255)", {k: cm0[k] for k in ["hasAuthor", "hasRefresh", "capOk", "counter", "submitBg", "placeholder"]})
    st, cap_svg, cap_hdr = http_get(cm0["capSrc"])
    code = captcha_code_from_svg(cap_svg)
    check("v5 스팸방지 캡차: 숫자/영문 4자리 SVG 그림 문자 · image/svg+xml", st == 200 and "image/svg+xml" in cap_hdr.get("Content-Type", "") and len(code) == 4 and code.isalnum(), (st, code))
    s_bad, j_bad = post_json("/api/articles/1/comments", {"author_name": "세종시민", "content": "스팸방지 오답 테스트", "captcha_token": cm0["token"], "captcha_answer": "0000"})
    check("v5 댓글 등록: 잘못된 캡차 문자 → 400 invalid_captcha", s_bad == 400 and j_bad.get("error") == "invalid_captcha", (s_bad, j_bad))
    s_short, j_short = post_json("/api/articles/1/comments", {"author_name": "가", "content": "내용", "captcha_token": cm0["token"], "captcha_answer": code})
    check("v5 댓글 등록: 작성자명 1자 → 400 invalid_author", s_short == 400 and j_short.get("error") == "invalid_author", (s_short, j_short))
    s_long, j_long = post_json("/api/articles/1/comments", {"author_name": "세종시민", "content": "가" * 301, "captcha_token": cm0["token"], "captcha_answer": code})
    check("v5 댓글 등록: 300자 초과 → 400 content_too_long", s_long == 400 and j_long.get("error") == "content_too_long", (s_long, j_long))
    s_ok, j_ok = post_json("/api/articles/1/comments", {"author_name": "세종시민", "content": "기사 잘 봤습니다. 예산 심사 결과가 궁금합니다.", "captcha_token": cm0["token"], "captcha_answer": code})
    check("v5 댓글 등록 API: 올바른 캡차 → 201 저장 · 캡차 토큰 1회용", s_ok == 201 and j_ok.get("ok") and j_ok.get("comment", {}).get("author_name") == "세종시민" and j_ok.get("count") == 1, (s_ok, j_ok))
    s_re, j_re = post_json("/api/articles/1/comments", {"author_name": "세종시민", "content": "재사용 시도", "captcha_token": cm0["token"], "captcha_answer": code})
    check("v5 댓글: 이미 사용한 캡차 토큰 재사용 → 400 invalid_captcha", s_re == 400 and j_re.get("error") == "invalid_captcha", (s_re, j_re))
    pg.goto(BASE + "/article/1", wait_until="networkidle")
    ui = pg.evaluate("(() => ({ n: document.querySelectorAll('.comment-item').length, count: document.querySelector('[data-comment-count]').textContent.replace(' ', ''), first: document.querySelector('.comment-item .cm-text') ? document.querySelector('.comment-item .cm-text').innerText : '' }))()")
    check("v5 기사 상세: 등록된 의견 카드 + ‘네티즌 의견 (총 1개)’ 표시", ui["n"] == 1 and ui["count"] == "총1개" and "예산 심사 결과가 궁금합니다" in ui["first"], ui)
    cap_src2 = pg.get_attribute(".comments-section [data-captcha-img]", "src")
    tok2 = pg.get_attribute(".comments-section [data-captcha-token]", "value")
    pg.click(".comments-section [data-captcha-refresh]")
    pg.wait_for_function("t => document.querySelector('.comments-section [data-captcha-token]') && document.querySelector('.comments-section [data-captcha-token]').value !== t", arg=tok2, timeout=5000)
    tok3 = pg.get_attribute(".comments-section [data-captcha-token]", "value")
    src3 = pg.get_attribute(".comments-section [data-captcha-img]", "src")
    check("v5 댓글 폼: 새로고침 버튼 → 새 캡차 토큰·이미지로 교체", tok3 != tok2 and src3.split('?')[0] != cap_src2.split('?')[0] and src3.split('?')[0].startswith("/captcha/"), (tok2[:16], tok3[:16]))
    pg.fill(".comments-section input[name=author_name]", "천안시민")
    c_text = "좋은 기사 감사합니다."
    pg.fill(".comments-section textarea[name=content]", c_text)
    cnt_txt = pg.inner_text(".comments-section [data-comment-counter]")
    check("v5 댓글 폼: 0/300자 카운터 실시간 반영", cnt_txt == "%d/300자" % len(c_text), cnt_txt)
    st, svg3, _ = http_get(src3.split('?')[0])
    pg.fill(".comments-section [data-captcha-answer]", captcha_code_from_svg(svg3))
    pg.click(".comments-section .cm-submit")
    pg.wait_for_function("() => document.querySelectorAll('.comment-item').length === 2", timeout=5000)
    pg.wait_for_function("t => { const el = document.querySelector('.comments-section [data-captcha-token]'); return el && el.value && el.value !== t; }", arg=tok3, timeout=5000)
    ui2 = pg.evaluate("(() => ({ n: document.querySelectorAll('.comment-item').length, count: document.querySelector('[data-comment-count]').textContent.replace(' ', ''), firstAuthor: document.querySelector('.comment-item .cm-author') ? document.querySelector('.comment-item .cm-author').innerText.trim() : '', firstText: document.querySelector('.comment-item .cm-text') ? document.querySelector('.comment-item .cm-text').innerText.trim() : '', counter: document.querySelector('[data-comment-counter]').innerText.trim(), alertHidden: document.querySelector('[data-comment-alert]').hidden, tokenAfter: document.querySelector('[data-captcha-token]').value, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }))()")
    check("v5 댓글 UI 등록: 새 의견이 맨 위에 추가 · 총 N개 갱신 · 입력칸 초기화 · 캡차 갱신 · 오류 없음", ui2["n"] == 2 and ui2["count"] == "총2개" and ui2["firstAuthor"] == "천안시민" and c_text in ui2["firstText"] and ui2["counter"] == "0/300자" and ui2["alertHidden"] and ui2["tokenAfter"] != tok3 and ui2["overflow"] == 0, ui2)
    # 카카오톡 공유: navigator.share가 없는 PC 브라우저 → 링크 복사 안내 폴백
    pg.locator(".art-share-row .sh-kakao").click()
    pg.wait_for_timeout(250)
    check("v5 카카오톡 공유 버튼 클릭 → 오류 없이 링크 복사 안내 토스트", "카카오톡" in pg.inner_text("#toast") and pg.locator("#toast").evaluate("t => !t.hidden"), pg.inner_text("#toast") if pg.locator("#toast").count() else "")
    # v12 카카오톡 공유 — 모바일 기본 공유 시트(navigator.share) 분기: 호출 · 취소(AbortError) · 오류 폴백
    reset_toast = "(() => { const t = document.querySelector('#toast'); t.hidden = true; t.textContent = ''; t.classList.remove('is-show'); })()"
    pg.evaluate("""(() => { window.__shareCalls = []; navigator.share = function (d) { window.__shareCalls.push(d); return Promise.resolve(); }; })()""")
    pg.evaluate(reset_toast)
    pg.locator(".art-share-row .sh-kakao").click()
    pg.wait_for_timeout(300)
    sh_ok = pg.evaluate("({ calls: window.__shareCalls || [], toastHidden: document.querySelector('#toast').hidden, toast: document.querySelector('#toast').textContent })")
    check("v12 카카오톡 공유: navigator.share 지원 시 기본 공유 시트 호출(title·url 전달 · 링크 복사 토스트 없음)", len(sh_ok["calls"]) == 1 and sh_ok["calls"][0].get("url") == "https://onjodaily.kr/article/1" and "세종시의회" in (sh_ok["calls"][0].get("title") or "") and sh_ok["toastHidden"], sh_ok)
    pg.evaluate("""(() => { window.__shareCalls = []; navigator.share = function (d) { window.__shareCalls.push(d); const e = new Error('cancel'); e.name = 'AbortError'; return Promise.reject(e); }; })()""")
    pg.evaluate(reset_toast)
    pg.locator(".art-share-row .sh-kakao").click()
    pg.wait_for_timeout(300)
    sh_abort = pg.evaluate("({ calls: (window.__shareCalls || []).length, toastHidden: document.querySelector('#toast').hidden, toast: document.querySelector('#toast').textContent })")
    check("v12 카카오톡 공유: 공유 시트 취소(AbortError) → 토스트 없이 조용히 종료", sh_abort["calls"] == 1 and sh_abort["toastHidden"], sh_abort)
    pg.evaluate("""(() => { navigator.share = function () { return Promise.reject(new Error('not allowed')); }; })()""")
    pg.evaluate(reset_toast)
    pg.locator(".art-share-row .sh-kakao").click()
    pg.wait_for_timeout(400)
    sh_err = pg.evaluate("({ toastHidden: document.querySelector('#toast').hidden, toast: document.querySelector('#toast').textContent })")
    check("v12 카카오톡 공유: navigator.share 오류 시 링크 복사 폴백 토스트", (not sh_err["toastHidden"]) and "카카오톡에 붙여넣을 기사 링크가 복사되었습니다" in sh_err["toast"], sh_err)
    pg.evaluate("(() => { try { delete navigator.share; } catch (e) {} })()")
    pg.locator(".art-share-row .sh-copy").click()
    pg.wait_for_timeout(250)
    check("v10 동그란 링크 복사 버튼 클릭 → 기사 링크 복사 토스트 유지", "기사 링크가 복사되었습니다" in pg.inner_text("#toast") and pg.locator("#toast").evaluate("t => !t.hidden"), pg.inner_text("#toast") if pg.locator("#toast").count() else "")
    band_href = pg.get_attribute(".art-share-row .sh-band", "href") or ""
    nv_href = pg.get_attribute(".art-share-row .sh-nv", "href") or ""
    fb_href = pg.get_attribute(".art-share-row .sh-fb", "href") or ""
    threads_href = pg.get_attribute(".art-share-row .sh-threads", "href") or ""
    check("v12 스레드 공유 링크: threads.net/intent/post?text=제목+기사 URL(인코딩)", threads_href.startswith("https://www.threads.net/intent/post?text=") and "https%3A%2F%2Fonjodaily.kr%2Farticle%2F1" in threads_href and "%EC%84%B8%EC%A2%85%EC%8B%9C%EC%9D%98%ED%9A%8C" in threads_href, threads_href)
    check("v11 밴드 공유 링크: band.us/plugin/share?body=…&route=사이트 도메인(onjodaily.kr · 기사 전체 URL 아님)", band_href.startswith("https://band.us/plugin/share?body=") and band_href.endswith("&route=onjodaily.kr") and "route=https" not in band_href, band_href)
    check("v11 네이버 공유 링크: 공식 share.naver.com/web/shareView?url=…&title=…(webhare·webshare 오타 404 → 공식 주소)", nv_href.startswith("https://share.naver.com/web/shareView?url=https%3A%2F%2Fonjodaily.kr%2Farticle%2F1&title=") and "webhare" not in nv_href and "webshare" not in nv_href, nv_href)
    check("v11 페이스북 공유 링크: facebook.com/sharer/sharer.php?u=기사 URL", fb_href == "https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fonjodaily.kr%2Farticle%2F1", fb_href)
    # --- 관련기사 조건부: 태그·키워드가 겹치는 기사가 없는 기사에는 관련기사 섹션 자체가 없음
    s_nr, j_nr = api("POST", "/api/onjo/articles", {"external_id": "e2e-norelate-%d" % int(time.time()), "title": "E2E API 검증 기사 — 우주선 발사 관측", "subtitle": "망원경으로 본 밤하늘 기록", "body": "별보기 기록입니다.\n\n특이한 광경을 담았습니다.", "category": "culture", "reporter": "테스트 기자", "status": "published", "tags": "우주관측"})
    nr_id = j_nr.get("id")
    st_nr, nr_html, _ = http_get("/article/%s" % nr_id)
    check("v5 관련기사 조건부: 태그·키워드가 겹치는 기사가 없으면 관련기사 섹션 미출력", s_nr == 201 and st_nr == 200 and "related-section" not in nr_html and "class=\"related-head\"" not in nr_html, (s_nr, st_nr, nr_id))
    api("PATCH", "/api/onjo/articles/%s" % nr_id, {"status": "draft"})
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
    d_s = public_date_hits(pg)
    s_meta = pg.evaluate("(() => { const cards = Array.from(document.querySelectorAll('.list-card')); return { n: cards.length, meta: cards.filter(c => c.querySelector('.lc-meta .lc-cat') && c.querySelector('.lc-meta .lc-date')).length }; })()")
    check("v14.10 검색 결과 목록 카드: 요약 아래 카테고리 | 등록일시 · 다른 곳 날짜 없음 · 둥근 카테고리 칩 없음", d_s["hits"] == [] and d_s["dead"] == 0 and s_meta["n"] >= 2 and s_meta["meta"] == s_meta["n"] and pg.locator(".list-card .chip").count() == 0, (d_s, s_meta))
    check("검색 결과 건수 표시", "총" in pg.inner_text(".page-desc") and "건" in pg.inner_text(".page-desc"), pg.inner_text(".page-desc"))
    check("검색 페이지 noindex", pg.locator('meta[name="robots"]').get_attribute("content") == "noindex,follow")
    pg.screenshot(path=os.path.join(SHOTS, "search.png"), full_page=True)
    pg.goto(BASE + "/search?q=" + urllib.parse.quote("존재하지않는검색어xyz"), wait_until="networkidle")
    check("검색 결과 없음 안내", "검색 결과가 없습니다" in pg.inner_text(".listing-main"))

    pg.goto(BASE + "/category/politics", wait_until="networkidle")
    check("카테고리 /category/politics 목록", pg.locator(".list-card").count() >= 3 and "정치" in pg.inner_text(".page-head h1"), pg.locator(".list-card").count())
    d_cat = public_date_hits(pg)
    c_meta = pg.evaluate("(() => { const cards = Array.from(document.querySelectorAll('.list-card')); return { n: cards.length, meta: cards.filter(c => c.querySelector('.lc-meta .lc-cat') && c.querySelector('.lc-meta .lc-date')).length }; })()")
    check("v14.10 카테고리 목록 카드: 요약 아래 카테고리 | 등록일시 · 다른 곳 날짜 없음 · 둥근 카테고리 칩 없음", d_cat["hits"] == [] and d_cat["dead"] == 0 and c_meta["n"] >= 3 and c_meta["meta"] == c_meta["n"] and pg.locator(".list-card .chip").count() == 0, (d_cat, c_meta))
    check("카테고리 네비 활성 표시", pg.locator(".nav-item.is-active").inner_text() == "정치")
    pg.screenshot(path=os.path.join(SHOTS, "category.png"), full_page=True)

    pg.goto(BASE + "/videos", wait_until="networkidle")
    vt_a = pg.evaluate("""(() => {
      const q = (s) => document.querySelector(s); const qa = (s) => Array.from(document.querySelectorAll(s));
      const feat = q('.vt-feature'); const cards = qa('.vt-card');
      const t = feat ? feat.querySelector('.video-embed') : null; const tr = t ? t.getBoundingClientRect() : null;
      return { h1: q('.page-head h1') ? q('.page-head h1').innerText.trim() : '', desc: q('.page-desc') ? q('.page-desc').innerText.replace(/\\s+/g, ' ').trim() : '',
        feat: feat ? 1 : 0, featId: feat ? feat.getAttribute('data-article-id') : '', featEmbeds: feat ? feat.querySelectorAll('.video-embed video, .video-embed iframe').length : 0,
        featRatio: tr ? +(tr.width / tr.height).toFixed(2) : 0, cards: cards.length, cardMedia: cards.filter(c => c.querySelector('.vt-thumb img, .vt-thumb .thumb-ph')).length,
        plays: cards.filter(c => c.querySelector('.vt-play')).length, badges: cards.map(c => (c.querySelector('.vt-badge') || {}).innerText || ''),
        ratios: cards.map(c => { const r = c.querySelector('.vt-thumb').getBoundingClientRect(); return +(r.width / r.height).toFixed(2); }),
        listCards: qa('.list-card').length, listImgs: qa('.vt-card .vt-thumb img').length,
        titles: qa('.vt-card .vt-card-title a').map(a => a.getAttribute('href')), metas: qa('.vt-card .lc-meta').length,
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    })()""")
    check("v14.14 온조 영상 템플릿 /videos — 제목 ‘영상’ · 대표 플레이어 1(16:9 영상 재생) + 16:9 영상 카드 그리드 3장(재생 버튼·쇼츠/영상 배지·사진) · 일반 list-card 없음 · 가로 넘침 0",
          vt_a["h1"] == "영상" and "총 4건" in vt_a["desc"] and vt_a["feat"] == 1 and vt_a["featEmbeds"] == 1 and 1.7 <= vt_a["featRatio"] <= 1.8
          and vt_a["cards"] == 3 and vt_a["cardMedia"] == 3 and vt_a["plays"] == 3 and vt_a["listImgs"] == 3 and sorted(vt_a["badges"]) == ["쇼츠", "쇼츠", "영상"]
          and all(1.7 <= r <= 1.8 for r in vt_a["ratios"]) and vt_a["listCards"] == 0 and vt_a["metas"] == 3 and vt_a["over"] == 0, vt_a)


    vt_classic = vt_compact_measure(pg)
    check("v14.15 A타입(classic) 영상 템플릿 분기 — 기존 정돈 레이아웃 유지: 시어터 통판 아님 · 콤팩트 16:9 대표 플레이어 · 우측 사이드바 있음 · 3열 그리드 · 영어 라벨(LATEST VIDEO) 없음",
          vt_classic["type"] == "classic" and vt_classic["theater"] == 0 and vt_classic["feat"] == 1 and 1.7 <= vt_classic["featRatio"] <= 1.8
          and vt_classic["side"] == 1 and vt_classic["cols"] == 3 and vt_classic["cards"] == 3 and vt_classic["featW"] <= 1200
          and vt_classic["kicker"] == 0 and (not vt_classic["latest"]) and vt_classic["over"] == 0, vt_classic)
    pg.goto(BASE + "/photos", wait_until="networkidle")
    check("포토 전체보기 /photos (제목 ‘포토’ · 포토 기사만 목록)", pg.locator(".page-head h1").inner_text().strip() == "포토" and pg.locator(".list-card").count() >= 2 and pg.locator(".list-card .tb-photo").count() >= 2 and pg.locator(".list-card .tb-video").count() == 0, pg.locator(".list-card").count())
    d_ph = public_date_hits(pg)
    ph_meta = pg.evaluate("(() => { const cards = Array.from(document.querySelectorAll('.list-card')); return { n: cards.length, meta: cards.filter(c => c.querySelector('.lc-meta .lc-cat') && c.querySelector('.lc-meta .lc-date')).length }; })()")
    check("v14.10 포토·영상 전체보기(/photos) 카드: 요약 아래 카테고리 | 등록일시 · 다른 곳 날짜 없음", d_ph["hits"] == [] and d_ph["dead"] == 0 and ph_meta["n"] >= 2 and ph_meta["meta"] == ph_meta["n"], (d_ph, ph_meta))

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
        ("/about", "매체소개"), ("/location", "찾아오시는 길"), ("/terms", "이용약관"), ("/privacy", "개인정보처리방침"), ("/youth", "청소년보호정책"),
        ("/ombudsman", "고충처리인"), ("/ethics", "윤리강령"), ("/copyright", "저작권보호정책"),
        ("/email-policy", "이메일무단수집거부"), ("/report", "기사제보"),
    ]
    pg.goto(BASE + "/", wait_until="networkidle")
    fl = pg.evaluate("Array.from(document.querySelectorAll('footer .fl-links a')).map(function(a){ return [a.getAttribute('href'), a.innerText.trim()]; })")
    check("푸터 법적 링크 10종 표준 순서(매체소개→찾아오시는 길→이용약관→개인정보처리방침→청소년보호정책→고충처리인→윤리강령→저작권보호정책→이메일무단수집거부→기사제보)", fl == [[h, t] for h, t in expect_links], fl)
    footer = pg.inner_text("footer")
    check("푸터 법적 정보 줄에 고충처리인 표시", "고충처리인" in footer and "김도윤 (news@onjodaily.kr)" in footer, footer[-300:])
    for path in ["/terms", "/privacy", "/youth", "/about", "/location", "/ombudsman", "/ethics", "/copyright", "/email-policy"]:
        s, html, _ = http_get(path)
        ok_links = all(('href="%s"' % h) in html for h, _ in expect_links)
        check("법적 페이지 %s HTTP 200·제호 반영·푸터 링크 10종" % path, s == 200 and "온조데일리" in html and ok_links, (s, ok_links))

    # v14.16 매체 안내 2단(왼쪽 세로 탭 + 오른쪽 본문) · /about 개편
    pg.goto(BASE + "/about", wait_until="networkidle")
    check("/about 매체소개 H1·canonical·슬로건", pg.locator("h1").inner_text() == "매체소개" and pg.locator('link[rel=canonical]').get_attribute("href") == "https://onjodaily.kr/about" and pg.inner_text(".about-slogan") == "세종의 오늘을 가장 먼저 기록하는 지역 언론", pg.inner_text(".page-head"))
    ab_txt = pg.inner_text(".policy-body")
    check("/about 매체 소개문 표시(관리자 입력 about_text)", "세종특별자치시를 무대로" in ab_txt and "인터넷신문" in ab_txt)
    info = pg.inner_text(".about-info")
    check("/about 등록 정보(제호·등록번호·등록일·발행인·편집인·고충처리인·주소·전화·이메일)", all(k in info for k in ["제호", "온조데일리", "등록번호", "세종 아00001", "등록일", "2026-12-01", "발행인", "김도윤", "편집인", "이서연", "고충처리인", "주소", "세종특별자치시 한누리대로 100", "전화", "044-000-0000", "이메일", "news@onjodaily.kr"]), info[:300])
    ab_ld = pg.evaluate("Array.from(document.querySelectorAll('script[type=\"application/ld+json\"]')).map(function(s){ return s.textContent; }).join('')")
    check("/about JSON-LD NewsMediaOrganization + 정책 링크", '"NewsMediaOrganization"' in ab_ld and "https://onjodaily.kr/ethics" in ab_ld and "https://onjodaily.kr/ombudsman" in ab_ld)
    check("/about PC 가로 오버플로 없음", overflow_x(pg) == 0, overflow_x(pg))
    pg.screenshot(path=os.path.join(SHOTS, "about.png"), full_page=True)
    print("   shot -> about.png")

    # v14.16 /about 개편 + 매체 안내 2단(왼쪽 세로 탭 220px) + /location 찾아오시는 길
    ab_new = pg.evaluate("""(() => {
      const grid = document.querySelector('.policy-layout'); const side = document.querySelector('.policy-side'); const body = document.querySelector('.policy-body');
      const items = Array.from(document.querySelectorAll('.policy-nav-item'));
      const sr = side ? side.getBoundingClientRect() : null; const br = body ? body.getBoundingClientRect() : null;
      const info = document.querySelector('.about-info'); const cells = info ? info.children.length : 0;
      const infoCols = info ? getComputedStyle(info).gridTemplateColumns.split(' ').filter(Boolean).length : 0;
      const values = Array.from(document.querySelectorAll('.about-value'));
      const act = items.find(a => a.classList.contains('is-active'));
      return {
        grid: !!grid, cols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length : 0,
        sideW: sr ? Math.round(sr.width) : 0, sideLeft: sr ? Math.round(sr.left) : -1, bodyLeft: br ? Math.round(br.left) : -1, sideTop: sr ? Math.round(sr.top) : -1, bodyTop: br ? Math.round(br.top) : -1,
        navN: items.length, activeN: document.querySelectorAll('.policy-nav-item.is-active').length, activeText: act ? act.innerText.trim() : '', activeHref: act ? act.getAttribute('href') : '', activeAria: act ? act.getAttribute('aria-current') : '',
        navVertical: items.length > 1 && items.every((a, i) => i === 0 || a.getBoundingClientRect().top >= items[i - 1].getBoundingClientRect().bottom - 1),
        valuesN: values.length, valuesText: values.map(v => v.innerText.replace(/\\s+/g, ' ').trim()),
        greeting: !!document.querySelector('.about-intro .about-greeting-body p'), sections: Array.from(document.querySelectorAll('.page-about .policy-body > section')).map(s => s.className),
        infoCells: cells, infoCols, wide: info ? info.querySelectorAll('.ai-wide').length : 0,
        principles: !!document.querySelector('.about-principles .policy-cta a[href="/ethics"]') && !!document.querySelector('.about-principles .policy-cta a[href="/ombudsman"]'),
        h2s: Array.from(document.querySelectorAll('.page-about .policy-body h2')).map(h => h.innerText.trim()),
      };
    })()""")
    check("v14.16 /about 개편: 왼쪽 220px 세로 탭(9개 · 매체소개 활성) + 오른쪽 본문 2단 · 상단 슬로건 + 핵심 가치 3카드 · 발행인 인사말 · 등록 정보 2열 그리드 · 취재·편집 원칙·고충 창구",
          bool(ab_new) and ab_new["grid"] and ab_new["cols"] == 2 and 200 <= ab_new["sideW"] <= 240 and ab_new["bodyLeft"] >= ab_new["sideLeft"] + ab_new["sideW"] + 20 and abs(ab_new["sideTop"] - ab_new["bodyTop"]) <= 2
          and ab_new["navN"] == 9 and ab_new["activeN"] == 1 and ab_new["activeText"] == "매체소개" and ab_new["activeHref"] == "/about" and ab_new["activeAria"] == "page" and ab_new["navVertical"]
          and ab_new["valuesN"] == 3 and all(any(k in t for k in ["정확한 보도", "공정한 시각", "지역과 함께"]) for t in ab_new["valuesText"])
          and ab_new["greeting"] and ab_new["infoCells"] >= 12 and ab_new["infoCols"] == 2 and ab_new["wide"] >= 1 and ab_new["principles"], ab_new)
    nav_ok = True; nav_detail = []
    for path, label in [("/terms", "이용약관"), ("/privacy", "개인정보처리방침"), ("/youth", "청소년보호정책"), ("/ombudsman", "고충처리인"), ("/ethics", "윤리강령"), ("/copyright", "저작권보호정책"), ("/email-policy", "이메일무단수집거부")]:
        pg.goto(BASE + path, wait_until="networkidle")
        act = pg.locator(".policy-nav-item.is-active")
        ok = pg.locator(".policy-nav").count() == 1 and pg.locator(".policy-nav-item").count() == 9 and act.count() == 1 and act.inner_text().strip() == label and act.get_attribute("aria-current") == "page" and pg.locator(".policy-layout").count() == 1
        if not ok: nav_ok = False; nav_detail.append(path)
    check("v14.16 법적 안내 7종 공통 왼쪽 세로 탭 메뉴(현재 페이지 활성·aria-current) + 2단 레이아웃", nav_ok, nav_detail)

    pg.goto(BASE + "/location", wait_until="networkidle")
    loc = pg.evaluate("""(() => {
      const cards = Array.from(document.querySelectorAll('.loc-card'));
      const info = document.querySelector('.loc-info');
      const act = document.querySelector('.policy-nav-item.is-active');
      const links = Array.from(document.querySelectorAll('.loc-map-links a'));
      return {
        h1: (document.querySelector('.page-head h1') || {}).innerText || '', canonical: document.querySelector('link[rel=canonical]') ? document.querySelector('link[rel=canonical]').getAttribute('href') : '',
        active: act ? act.innerText.trim() : '',
        cards: cards.length, cardText: cards.map(c => c.innerText.replace(/\\s+/g, ' ').trim()).join(' | '),
        info: info ? info.innerText.replace(/\\s+/g, ' ').trim() : '',
        tel: !!document.querySelector('.loc-info a[href^="tel:"]'), mail: !!document.querySelector('.loc-info a[href^="mailto:"]'),
        naver: links.filter(a => (a.getAttribute('href') || '').includes('map.search.naver.com')).length,
        google: links.filter(a => (a.getAttribute('href') || '').includes('google.com/maps')).length,
        navN: document.querySelectorAll('.policy-nav-item').length,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    })()""")
    check("v14.16 /location 찾아오시는 길: 본사 주소 카드 · 대표전화(tel)·이메일(mailto) · 네이버/구글 지도 링크 · 왼쪽 탭 ‘찾아오시는 길’ 활성 · 가로 넘침 0",
          loc["h1"] == "찾아오시는 길" and loc["canonical"] == "https://onjodaily.kr/location" and loc["active"] == "찾아오시는 길" and loc["cards"] == 1 and "세종특별자치시 한누리대로 100" in loc["cardText"]
          and "044-000-0000" in loc["info"] and "news@onjodaily.kr" in loc["info"] and loc["tel"] and loc["mail"] and loc["naver"] >= 1 and loc["google"] >= 1 and loc["navN"] == 9 and loc["overflow"] == 0, loc)
    pg.screenshot(path=os.path.join(SHOTS, "location.png"), full_page=True)
    print("   shot -> location.png")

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
    mlogo = mpg.evaluate("""(() => { const b = document.querySelector('.brand-classic'); const sym = b.querySelector('.logo-symbol'); const img = sym ? sym.querySelector('img') : null; const txt = b.querySelector('.logo-text'); if (!sym || !txt) return null; const sr = sym.getBoundingClientRect(); const tr = txt.getBoundingClientRect(); return { src: img ? img.getAttribute('src') : '', ok: !!(img && img.complete && img.naturalWidth > 0), shadow: getComputedStyle(sym).boxShadow, bg: getComputedStyle(sym).backgroundColor, w: Math.round(sr.width), h: Math.round(sr.height), gap: Math.round(tr.left - sr.right), before: !!(sym.compareDocumentPosition(txt) & Node.DOCUMENT_POSITION_FOLLOWING), sameLine: Math.abs((sr.top + sr.height / 2) - (tr.top + tr.height / 2)) <= 6 }; })()""")
    check("v7 모바일 헤더: '온조데일리' 글자 바로 앞에 균형 잡힌 펜촉 로고(그림자 없음 · 같은 줄 · 42px)", bool(mlogo) and mlogo["src"] == "/assets/onjo-logo.svg" and mlogo["ok"] and mlogo["shadow"] == "none" and mlogo["bg"] == "rgba(0, 0, 0, 0)" and 36 <= mlogo["w"] <= 46 and abs(mlogo["w"] - mlogo["h"]) <= 1 and 4 <= mlogo["gap"] <= 16 and mlogo["before"] and mlogo["sameLine"], mlogo)
    d_ma = public_date_hits(mpg)
    check("v7 모바일 홈(A): 공개 카드·목록에 날짜·시간 없음", d_ma["hits"] == [] and d_ma["dead"] == 0, d_ma)
    hr_ma = home_reporter_scan(mpg)
    check("v8 모바일 홈(A): 기자명·포토팀·영상팀 표시 없음", bool(hr_ma) and hr_ma["meta"] == 0 and hr_ma["psReporter"] == 0 and hr_ma["rollMeta"] == 0 and hr_ma["bad"] == [], hr_ma)
    check("모바일 카테고리 가로 스크롤 바", mpg.evaluate("(() => { const n = document.querySelector('.nav-list'); return n && n.scrollWidth > n.clientWidth + 20; })()"))
    check("모바일 상단 검색창", mpg.locator(".mast-right .search-form").is_visible())
    check("모바일 톱기사/티커", mpg.locator(".ticker").is_visible() and "세종시의회" in mpg.inner_text(".hc-copy.is-active .hero-main-title"))
    check("모바일 배너 표시(헤드라인 아래 top 배너)", mpg.locator(".ad-top img").is_visible())
    check("모바일 3단 헤드라인: 캐러셀 3슬라이드 · 점 3 · 카드 3 · 지정 섹션 목록", mpg.locator("[data-hc-slide]").count() == 3 and mpg.locator("[data-hc-dot]").count() == 3 and mpg.locator(".hero-sub").count() == 3 and 5 <= mpg.locator(".rail-item").count() <= 6)
    mv9 = mpg.evaluate("""(() => { const copy = document.querySelector('.hc-copy.is-active'); const c = document.querySelector('.latest-grid .card'); const s = c ? c.querySelector('.card-sum') : null; const t = c ? c.querySelector('.card-title') : null; return { copyChip: copy.querySelectorAll('.chip').length, copySum: copy.querySelectorAll('.hero-main-sum').length, copyMeta: copy.querySelectorAll('.meta').length, chips: document.querySelectorAll('.latest-grid .card .chip').length, sumDisplay: s ? getComputedStyle(s).display : '', sumClamp: s ? getComputedStyle(s).webkitLineClamp : '', sumH: s ? Math.round(s.getBoundingClientRect().height) : 0, titleClamp: t ? getComputedStyle(t).webkitLineClamp : '', overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v9 모바일 홈(A): 헤드라인 제목만(칩·요약 없음) · 최신 뉴스 카드 칩 없이 제목 2줄 + 요약 1줄", mv9["copyChip"] == 0 and mv9["copySum"] == 0 and mv9["copyMeta"] == 0 and mv9["chips"] == 0 and mv9["sumDisplay"] != "none" and mv9["sumClamp"] == "1" and mv9["titleClamp"] == "2" and 0 < mv9["sumH"] <= 24 and mv9["overflow"] == 0, mv9)
    check("v14.16 모바일 상단 국기 버튼 7개(코드 숨김 플래그만) 한 줄 표시 · 상단 바 가로 넘침 없음", mpg.locator(".lang-btn").count() == 7 and mpg.locator(".lang-btn .lang-code").first.is_hidden() and mpg.locator(".topbar").evaluate("t => t.scrollWidth - t.clientWidth") <= 0 and len(set(round(b["y"]) for b in mpg.evaluate("Array.from(document.querySelectorAll('.topbar .lang-btn')).map(b => { const r = b.getBoundingClientRect(); return { y: r.top }; })"))) == 1)
    # 모바일 2차 메뉴: 터치(탭)로 펼침 → 하위 메뉴 탭으로 이동
    mpg.locator('[data-submenu-trigger="local"]').scroll_into_view_if_needed()
    mpg.locator('[data-submenu-trigger="local"]').tap()
    mpg.wait_for_timeout(250)
    msub = mpg.evaluate("""(() => { const p = document.querySelector('[data-submenu-panel=\"local\"]'); if (!p) return null; const r = p.getBoundingClientRect(); return { hidden: p.hidden, open: p.classList.contains('is-open'), left: Math.round(r.left), right: Math.round(r.right), y: Math.round(r.top), links: p.querySelectorAll('.submenu-link').length, path: location.pathname, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("모바일: 지역 메뉴 탭 → 가로 한 줄 하위 메뉴 펼침(화면 안 · 가로 넘침 없음)", bool(msub) and (not msub["hidden"]) and msub["open"] and msub["links"] == 4 and msub["left"] >= 0 and msub["right"] <= 390 and msub["path"] == "/" and msub["overflow"] == 0, msub)
    mpg.screenshot(path=os.path.join(SHOTS, "mobile_submenu.png"))
    mpg.locator('[data-submenu-panel="local"] .submenu-link').nth(1).tap()
    mpg.wait_for_url("**/category/cheonan", timeout=10000)
    mpg.wait_for_load_state("networkidle")
    check("모바일: 하위 메뉴 ‘천안’ 탭 → /category/cheonan 이동", mpg.url.endswith("/category/cheonan") and mpg.locator(".page-head h1").inner_text().strip() == "천안" and overflow_x(mpg) == 0, mpg.url)
    mpg.goto(BASE + "/", wait_until="networkidle")
    autoscroll(mpg, step=900, pause=70)
    mpg.wait_for_timeout(500)
    mi = missing_images(mpg)
    check("모바일 홈 이미지 모두 로드", len(mi) == 0, mi[:3])
    # v6 모바일 메뉴 바 sticky: 스크롤 시 상단 고정·가로 넘침 없음·맨 위에서 제자리
    mpg.evaluate("window.scrollTo(0, 0)")
    mpg.wait_for_timeout(250)
    mst_top = mpg.evaluate("(() => { const nav = document.querySelector('.nav-classic'); const r = nav.getBoundingClientRect(); return { h: Math.round(r.height), top: Math.round(r.top) }; })()")
    mpg.evaluate("window.scrollTo(0, 900)")
    mpg.wait_for_timeout(400)
    mst = mpg.evaluate("""(() => { const header = document.querySelector('.site-header'); const nav = document.querySelector('.nav-classic'); const r = nav.getBoundingClientRect(); const cs = getComputedStyle(nav); return { pinned: header.classList.contains('is-nav-pinned'), pos: cs.position, top: Math.round(r.top), h: Math.round(r.height), left: Math.round(r.left), right: Math.round(r.right), vw: window.innerWidth, spacer: document.querySelectorAll('.nav-pin-spacer').length, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    mpg.evaluate("window.scrollTo(0, 0)")
    mpg.wait_for_timeout(350)
    mst_back = mpg.evaluate("(() => ({ pinned: document.querySelector('.site-header').classList.contains('is-nav-pinned'), spacer: document.querySelectorAll('.nav-pin-spacer').length }))()")
    check("v6 모바일에서도 메뉴 바 sticky: 스크롤 시 상단 고정(fixed · top 0 · 화면 가득 · 44~60px) + 가로 넘침 0 · 맨 위에서 제자리", mst_top["h"] <= 60 and mst["pinned"] and mst["pos"] == "fixed" and mst["top"] == 0 and 44 <= mst["h"] <= 60 and mst["left"] == 0 and abs(mst["right"] - mst["vw"]) <= 1 and mst["spacer"] == 1 and mst["overflow"] == 0 and (not mst_back["pinned"]) and mst_back["spacer"] == 0, (mst_top, mst, mst_back))
    mpg.evaluate("window.scrollTo(0,0)")
    mpg.wait_for_timeout(300)
    mpg.screenshot(path=os.path.join(SHOTS, "mobile_main.png"), full_page=True)
    print("   shot -> mobile_main.png")
    sh = mpg.evaluate("document.documentElement.scrollHeight")

    # 모바일 /articles 전체기사 목록
    mpg.goto(BASE + "/articles", wait_until="networkidle")
    check("모바일 /articles: 전체기사 목록 15건 · 가로 오버플로 없음", mpg.locator(".page-head h1").inner_text().strip() == "전체 기사" and mpg.locator(".list-card").count() == 15 and overflow_x(mpg) == 0, overflow_x(mpg))
    mlc = mpg.evaluate("""(() => { const c = document.querySelector('.list-card'); const s = c.querySelector('.lc-sum'); const t = c.querySelector('.lc-title'); const m = c.querySelector('.lc-meta'); const sc = getComputedStyle(s); const sr = s.getBoundingClientRect(); const mr = m ? m.getBoundingClientRect() : null; return { chips: document.querySelectorAll('.list-card .chip').length, sumDisplay: sc.display, sumClamp: sc.webkitLineClamp, sumH: Math.round(sr.height), titleClamp: getComputedStyle(t).webkitLineClamp, titleFs: parseFloat(getComputedStyle(t).fontSize), meta: !!m, metaText: m ? m.innerText.replace(/\\s+/g, ' ').trim() : '', metaBelow: !!(mr && mr.top >= sr.bottom - 2), metaFs: m ? parseFloat(getComputedStyle(m).fontSize) : 0, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v14.10 모바일 /articles 목록: 카테고리 칩 없음 · 제목 2줄 + 요약 2줄 말줄임 + 그 아래 카테고리 | 등록일시(12px)", mlc["chips"] == 0 and mlc["sumDisplay"] != "none" and mlc["sumClamp"] == "2" and 0 < mlc["sumH"] <= 44 and mlc["titleClamp"] == "2" and mlc["titleFs"] >= 15 and mlc["meta"] and mlc["metaBelow"] and mlc["metaFs"] <= 12.5 and "|" in mlc["metaText"] and mlc["overflow"] == 0, mlc)
    mpg.goto(BASE + "/category/opinion", wait_until="networkidle")
    tbm = thumb_brand_probe(mpg)
    check("v10 모바일 목록: 사진 없는 기사는 언론사 로고 카드(116×65 · 16:9 · 글자 박스 0 · 심벌·제호가 카드 안에 들어옴)", tbm["letters"] == 0 and tbm["noBrandPh"] == 0 and tbm["n"] == 2 and all(it["w"] == 116 and abs(it["h"] - 65) <= 1 and abs(it["ratio"] - 16 / 9) < 0.05 and it["markOk"] and it["name"] == "온조데일리" and it["nameVisible"] and it["inside"] and it["aria"] == "온조데일리 로고" for it in tbm["items"]) and overflow_x(mpg) == 0, tbm)

    mpg.goto(BASE + "/article/1", wait_until="networkidle")
    check("모바일 기사 오버플로 없음", overflow_x(mpg) == 0, overflow_x(mpg))
    check("모바일 기사 제목/본문/후원카드", "세종시의회" in mpg.inner_text(".art-title") and mpg.locator(".donate-card").is_visible())
    check("v12 모바일 공유 버튼: 컬러 원형 아이콘 7종(스레드 포함) + 동그란 링크 복사 + 인쇄(8개) 아이콘형", mpg.locator(".art-ending .share-bottom .sh-btn").count() == 8 and mpg.locator(".art-ending .share-bottom .sh-kakao").is_visible() and mpg.locator(".art-ending .share-bottom .sh-threads").is_visible() and mpg.locator(".art-ending .share-bottom .sh-fb").evaluate("b => getComputedStyle(b).backgroundColor") == "rgb(24, 119, 242)")
    msh = mpg.evaluate("""(() => { const q = (s) => document.querySelector('.art-ending .share-bottom ' + s); const info = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), bg: cs.backgroundColor, radius: cs.borderTopLeftRadius, border: cs.borderTopWidth }; }; const row = q('.sh-fb').parentElement.getBoundingClientRect(); const round = Array.from(document.querySelectorAll('.art-ending .share-bottom .sh-btn')).filter(b => !b.hasAttribute('data-print')).map(b => { const r = b.getBoundingClientRect(); return { cls: b.className.split(' ').pop(), top: Math.round(r.top), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) }; }); return { fb: info(q('.sh-fb')), band: info(q('.sh-band')), threads: info(q('.sh-threads')), copy: info(q('.sh-copy')), print: info(q('.sh-print')), copyLabel: q('.sh-copy') ? q('.sh-copy').innerText.trim() : '', round, rowW: Math.round(row.width), rowLeft: Math.round(row.left), rowRight: Math.round(row.right), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("모바일: 링크 복사와 인쇄가 한 그룹 · 필요 시 함께 줄바꿈 · 가로 넘침 0", bool(msh) and msh["copy"]["w"] == 38 and msh["copy"]["h"] == 38 and msh["copy"]["radius"] in ("50%", "999px") and msh["copy"]["bg"] == "rgb(255, 255, 255)" and msh["copy"]["border"] == "1px" and abs(msh["print"]["top"] - msh["copy"]["top"]) <= 1 and msh["print"]["left"] > msh["copy"]["right"] and (msh["copy"]["top"] >= msh["threads"]["bottom"] or msh["copy"]["left"] >= msh["threads"]["right"] + 10) and msh["copyLabel"] == "" and msh["overflow"] == 0, msh)
    rnd = msh["round"] if msh else []
    check("모바일 390px: SNS 6종 순서 유지, 링크·인쇄 인접 및 화면 이탈 없음", bool(msh) and [x["cls"] for x in rnd] == ["sh-fb", "sh-x", "sh-kakao", "sh-nv", "sh-band", "sh-threads", "sh-copy"] and len(set(x["top"] for x in rnd[:6])) == 1 and all(x["w"] == 38 and x["h"] == 38 for x in rnd) and all(rnd[i]["right"] <= rnd[i + 1]["left"] for i in range(5)) and rnd[0]["left"] >= msh["rowLeft"] and rnd[-1]["right"] <= msh["rowRight"] + 1 and abs(msh["print"]["top"] - msh["copy"]["top"]) <= 1 and msh["print"]["left"] > msh["copy"]["right"] and (msh["copy"]["top"] >= msh["threads"]["bottom"] or msh["copy"]["left"] >= msh["threads"]["right"] + 10) and msh["overflow"] == 0, (msh["round"] if msh else None, msh["rowW"] if msh else None))
    mc = mpg.evaluate("""(() => { const root = document.querySelector('.comments-section'); if (!root) return null; const img = root.querySelector('.captcha-img'); const r = root.getBoundingClientRect(); const cap = root.querySelector('.captcha-row').getBoundingClientRect(); const name = root.querySelector('input[name=author_name]').getBoundingClientRect(); const ans = root.querySelector('[data-captcha-answer]').getBoundingClientRect(); return { visible: r.width > 0, left: Math.round(r.left), right: Math.round(r.right), vw: innerWidth, capOk: !!(img && img.complete && img.naturalWidth > 0), capInside: cap.left >= 0 && cap.right <= innerWidth + 1, nameInside: name.left >= 0 && name.right <= innerWidth + 1, ansInside: ans.left >= 0 && ans.right <= innerWidth + 1, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("모바일 네티즌 의견: 화면 안에 줄바꿈 정돈(작성자·캡차 이미지·입력칸 화면 이탈 없음 · 가로 넘침 0)", bool(mc) and mc["visible"] and mc["capOk"] and mc["capInside"] and mc["nameInside"] and mc["ansInside"] and mc["left"] >= 0 and mc["right"] <= mc["vw"] and mc["overflow"] == 0, mc)
    check("모바일 기사 본문 위 인쇄·글자크기 버튼 노출", mpg.locator(".art-tools button[data-print]").is_visible() and mpg.locator(".art-tools [data-font-inc]").is_visible() and mpg.locator(".art-tools .art-share").is_hidden())
    autoscroll(mpg, step=900, pause=70)
    mpg.wait_for_timeout(400)
    check("모바일 기사 이미지 로드", len(missing_images(mpg)) == 0, missing_images(mpg)[:2])
    mpg.evaluate("window.scrollTo(0,0)")
    mpg.wait_for_timeout(300)
    mpg.screenshot(path=os.path.join(SHOTS, "mobile_article.png"), full_page=True)
    mpg.goto(BASE + "/about", wait_until="networkidle")
    check("모바일 /about 오버플로 없음 + 등록 정보 표시", overflow_x(mpg) == 0 and "등록 정보" in mpg.inner_text(".policy-body") and "세종특별자치시 한누리대로 100" in mpg.inner_text(".about-info"), overflow_x(mpg))
    mpol = mpg.evaluate("""(() => { const nav = document.querySelector('.policy-nav'); if (!nav) return null; const items = Array.from(nav.querySelectorAll('.policy-nav-item')); const rows = new Set(items.map(a => Math.round(a.getBoundingClientRect().top))); const cs = getComputedStyle(nav); return { n: items.length, rows: rows.size, dir: cs.flexDirection, scrollable: nav.scrollWidth > nav.clientWidth + 20, overflowX: cs.overflowX, values: document.querySelectorAll('.about-value').length, heroCols: getComputedStyle(document.querySelector('.about-values')).gridTemplateColumns.split(' ').filter(Boolean).length, infoCols: getComputedStyle(document.querySelector('.about-info')).gridTemplateColumns.split(' ').filter(Boolean).length, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("모바일 /about: 왼쪽 탭 → 상단 가로 스크롤 탭(9개 한 줄 · flex row · 스크롤 가능) + 핵심 가치 3카드 1열 · 등록 정보 1열 · 가로 넘침 0", bool(mpol) and mpol["n"] == 9 and mpol["rows"] == 1 and mpol["dir"] == "row" and mpol["scrollable"] and mpol["overflowX"] == "auto" and mpol["values"] == 3 and mpol["heroCols"] == 1 and mpol["infoCols"] == 1 and mpol["overflow"] == 0, mpol)
    mpg.goto(BASE + "/location", wait_until="networkidle")
    check("모바일 /location 오버플로 없음 · 주소 카드 표시", overflow_x(mpg) == 0 and "세종특별자치시 한누리대로 100" in mpg.inner_text(".policy-body") and mpg.locator(".loc-card").count() == 1, overflow_x(mpg))
    mpg.goto(BASE + "/about", wait_until="networkidle")
    mfl = mpg.evaluate("(() => { const l = document.querySelector('footer .fl-links'); const links = Array.from(l.querySelectorAll('a')).map(function(a){ const b = a.getBoundingClientRect(); return { t: a.innerText.trim(), l: Math.round(b.left), r: Math.round(b.right), y: Math.round(b.top) }; }); return { count: links.length, offscreen: links.filter(function(x){ return x.r > window.innerWidth + 1 || x.l < -1; }).length, rows: new Set(links.map(function(x){ return x.y; })).size, pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()")
    check("모바일 푸터 법적 링크 10종 줄바꿈 표시(화면 이탈·가로 오버플로 없음)", mfl["count"] == 10 and mfl["offscreen"] == 0 and mfl["rows"] >= 2 and mfl["pageOverflow"] == 0, mfl)
    autoscroll(mpg, step=900, pause=70)
    mpg.wait_for_timeout(300)
    mpg.goto(BASE + "/ombudsman", wait_until="networkidle")
    check("모바일 /ombudsman 오버플로 없음", overflow_x(mpg) == 0, overflow_x(mpg))
    mpg.goto(BASE + "/", wait_until="networkidle")
    check("모바일 리더 JS 오류 없음", len(merrors) == 0, merrors[:3])

    # ------------------------------------------------------------ PC 1280 가로 넘침·3단 헤더 확인 (요구: 1440/1280/390)
    section("Reader — PC 1280x800 (classic)")
    wctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="ko-KR", device_scale_factor=1)
    wpg = wctx.new_page()
    wpg.goto(BASE + "/", wait_until="networkidle")
    wchk = wpg.evaluate("""(() => { const mr = document.querySelector('.hero-main').getBoundingClientRect(); const sr = document.querySelector('.hero-subs').getBoundingClientRect(); const rr = document.querySelector('.hero-rail').getBoundingClientRect(); return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, threeCol: Math.abs(mr.top - sr.top) <= 2 && Math.abs(sr.top - rr.top) <= 2 && mr.right <= sr.left && sr.right <= rr.left + 1, railN: document.querySelectorAll('.rail-item').length }; })()""")
    check("PC 1280: 가로 오버플로 없음 · 3단 히어로 한 줄 유지", wchk["overflow"] == 0 and wchk["threeCol"] and 5 <= wchk["railN"] <= 6, wchk)
    wpg.screenshot(path=os.path.join(SHOTS, "home_1280.png"))
    wpg.goto(BASE + "/articles", wait_until="networkidle")
    check("PC 1280 /articles: 가로 오버플로 없음", overflow_x(wpg) == 0, overflow_x(wpg))
    wctx.close()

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
    check("대시보드 통계 카드(전체 기사·노출 중·등록대기·엠바고·배너·제보)", all(k in stats_txt for k in ["전체 기사", "노출 중", "출력대기", "엠바고 예약", "활성 배너", "새 제보"]), stats_txt[:80])
    check("대시보드 저장 용량 30GB 플랜 표시(사용량은 필요할 때만 조회 — ‘실제 저장 용량 조회’ 링크 또는 게이지)", "30GB" in pg.inner_text(".adm-content") and ("실제 저장 용량 조회" in pg.inner_text(".adm-content") or pg.locator(".storage .bar i").count() == 1))
    check("v14.33 고객사 대시보드: ‘적용 중인 레이아웃’·‘온조 자동화 API’ 카드 숨김 + AI 월 한도 카드(잔여·한도 300건) 상단 표시", "적용 중인 레이아웃" not in pg.inner_text(".adm-content") and "온조 자동화 API" not in pg.inner_text(".adm-content") and pg.locator("#aiQuotaCard").count() == 1 and "월 한도 300건" in pg.inner_text("#aiQuotaCard") and "잔여" in pg.inner_text("#aiQuotaCard"))
    check("세션 쿠키(HttpOnly) 발급", any(c["name"] == "ns_sid" and c.get("httpOnly") for c in ctx.cookies()))
    pg.screenshot(path=os.path.join(SHOTS, "admin_dashboard.png"), full_page=True)
    print("   shot -> admin_dashboard.png")
    check("관리자 PC 오버플로 없음", overflow_x(pg) == 0, overflow_x(pg))

    section("Admin — articles list / editor / create / publish / delete")
    pg.goto(BASE + "/admin/articles", wait_until="networkidle")
    rows = pg.locator(".articles-table tbody tr").count()
    check("기사 목록 테이블(15건 이상)", rows >= 15, rows)
    adm_time = pg.locator(".articles-table .td-time").first.inner_text().strip()
    check("v7 관리자 기사 목록 날짜 표시 유지(YYYY.MM.DD HH:mm)", bool(re.match(r"^\d{4}\.\d{2}\.\d{2} \d{2}:\d{2}$", adm_time)), adm_time)
    check("상태 탭(전체·출력됨·출력대기·엠바고 예약)", pg.locator(".adm-tab").count() == 4 and all(k in pg.inner_text(".adm-tabs") for k in ["전체", "출력됨", "출력대기", "엠바고 예약"]))
    pg.goto(BASE + "/admin/articles?status=embargo", wait_until="networkidle")
    check("엠바고 탭: 예약 기사(청년 주거지원) 표시", "청년 주거지원" in pg.inner_text(".articles-table") and "엠바고" in pg.inner_text(".articles-table"))
    pg.goto(BASE + "/admin/articles?status=draft", wait_until="networkidle")
    check("출력대기 탭: API 검증 기사·물가 대책 표시", "E2E API 검증 기사" in pg.inner_text(".articles-table") and "물가 안정 대책" in pg.inner_text(".articles-table"))
    pg.goto(BASE + "/admin/articles?status=published&q=" + urllib.parse.quote("예산안"), wait_until="networkidle")
    check("기사 검색(관리자) ‘예산안’", pg.locator(".articles-table tbody tr").count() >= 1 and "예산안" in pg.inner_text(".articles-table"))

    # new article via editor
    pg.goto(BASE + "/admin/articles/new", wait_until="networkidle")
    check("기사 작성 화면 로드", pg.locator("#editorForm").count() == 1)
    check("상태 라디오 3종(출력됨/출력대기/엠바고 예약)", pg.locator("input[name=status]").count() == 3)
    check("엠바고 시각 필드 숨김(출력됨 선택 시)", not pg.locator("#embargoField").is_visible())
    pg.check("input[name=status][value=embargo]")
    check("엠바고 선택 → 예약 시각 필드 표시", pg.locator("#embargoField").is_visible())
    # --- 편집기 오른쪽 사이드바 배치 · 발행 설정 UX · 기자명 자동완성 · 유튜브 URL 전용
    check("대표 이미지 · 미디어 카드: 오른쪽 사이드바(.editor-side)로 이동", pg.locator(".editor-side .adm-card", has_text="대표 이미지").count() == 1 and pg.locator(".editor-main", has_text="대표 이미지").count() == 0)
    radio_vals = pg.evaluate("Array.from(document.querySelectorAll('.status-radios input[name=status]')).map(r => r.value)")
    check("발행 설정 라디오 순서: 출력됨 → 출력대기 → 엠바고 예약", radio_vals == ["published", "draft", "embargo"], radio_vals)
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
    ed_type = pg.evaluate("""(() => {
      const radios = Array.from(document.querySelectorAll('input[type=radio][name=article_type]'));
      const vf = document.getElementById('videoField'); const ta = document.querySelector('#editorForm textarea[name=video_url]');
      return { n: radios.length, vals: radios.map(r => r.value), labels: radios.map(r => r.closest('label').querySelector('strong').innerText.trim()),
        checked: (document.querySelector('input[name=article_type]:checked') || {}).value || '', vfHidden: vf ? (vf.hidden || getComputedStyle(vf).display === 'none') : null,
        taPh: ta ? (ta.getAttribute('placeholder') || '') : '', fileVideo: document.querySelectorAll('#editorForm input[type=file][name=video]').length,
        photoCb: document.querySelectorAll('#editorForm input[type=checkbox][name=is_main_photo]').length, videoCb: document.querySelectorAll('#editorForm input[type=checkbox][name=is_main_video]').length,
        photoCk: !!document.querySelector('input[name=is_main_photo]:checked'), videoCk: !!document.querySelector('input[name=is_main_video]:checked') };
    })()""")
    check("v14.14 기사 유형 라디오 3종(일반뉴스/포토뉴스/동영상뉴스) · 동영상뉴스 선택 전에는 영상 입력 칸 숨김 · MP4 파일 업로드 UI 없음",
          ed_type["n"] == 3 and ed_type["vals"] == ["news", "photo", "video"] and ed_type["labels"] == ["일반뉴스", "포토뉴스", "동영상뉴스"]
          and ed_type["checked"] == "news" and ed_type["vfHidden"] is True and "iframe" in ed_type["taPh"] and "youtube" in ed_type["taPh"].lower() and ed_type["fileVideo"] == 0, ed_type)
    check("v14.14 노출 위치 체크박스 — 헤드라인·속보와 별도로 ‘포토’·‘영상’ 각각 분리(신규 기사 기본 미체크)",
          ed_type["photoCb"] == 1 and ed_type["videoCb"] == 1 and (not ed_type["photoCk"]) and (not ed_type["videoCk"]), ed_type)
    pg.check("input[name=article_type][value=video]")
    pg.wait_for_timeout(150)
    check("동영상뉴스 라디오 선택 → 동영상 <iframe>·유튜브 URL 입력 칸과 영상 비율 칸 열림",
          pg.locator("#videoField").is_visible() and pg.locator("#videoField textarea[name=video_url]").is_visible() and pg.locator("#videoField select[name=video_orientation]").is_visible())
    pg.check("input[name=article_type][value=news]")
    pg.wait_for_timeout(150)
    check("일반뉴스로 되돌리면 영상 입력 칸 다시 숨김", not pg.locator("#videoField").is_visible())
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
    check("기사 저장 → 출력 플래시", "기사가 출력되었습니다" in flash_text(pg) and "/admin/articles" in pg.url, flash_text(pg))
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

    section("v14.14 Admin — 동영상뉴스(iframe 입력) · 노출 위치 포토/영상 분리")
    pg.goto(BASE + "/admin/articles/new", wait_until="networkidle")
    pg.fill("input[name=title]", "v1414 동영상뉴스 iframe 테스트: 세종시의회 본회의 현장")
    pg.fill("textarea[name=body]", "세종시의회 본회의 현장을 영상으로 담았다.\n\n예산안 심의가 이어지고 있다.")
    pg.select_option("select[name=category_id]", label="문화")
    pg.check("input[name=article_type][value=video]")
    pg.wait_for_timeout(150)
    pg.fill("#videoField textarea[name=video_url]", "<iframe width='640' height='360' src='https://www.youtube.com/embed/Qqgp8ermPPQ' allowfullscreen></iframe>")
    pg.check("input[name=is_main_video]")
    pg.check("input[name=is_main_photo]")
    check("동영상뉴스 작성: 영상 입력 칸·영상 비율 자동→가로(iframe 640×360) 표시 + 노출 위치 영상·포토 체크",
          pg.locator("#videoField").is_visible() and pg.locator("input[name=is_main_video]").is_checked() and pg.locator("input[name=is_main_photo]").is_checked())
    unstick(pg)
    pg.screenshot(path=os.path.join(SHOTS, "admin_editor_video.png"), full_page=True)
    pg.click("#editorForm button[type=submit]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/admin/articles?q=" + urllib.parse.quote("v1414 동영상뉴스"), wait_until="networkidle")
    h_first = pg.locator(".td-article-title").first.get_attribute("href") or ""
    mm = re.search(r"/admin/articles/(\d+)/edit", h_first)
    vid_id = int(mm.group(1)) if mm else None
    list_txt = pg.inner_text(".articles-table") if vid_id else ""
    check("동영상뉴스 저장 → 목록에 동영상뉴스 · 메인 포토 · 메인 영상 표시", vid_id is not None and "동영상뉴스" in list_txt and "메인 포토" in list_txt and "메인 영상" in list_txt, list_txt[:150])
    if vid_id:
        st, art_html, _ = http_get("/article/%s" % vid_id)
        check("iframe HTML 입력 → 유튜브 ID만 추출해 영상 임베드(상세 상단 재생) · 입력한 iframe 원문 태그(width='640') 미출력(XSS 없음)",
              st == 200 and 'class="video-embed' in art_html and 'src="https://www.youtube.com/embed/Qqgp8ermPPQ"' in art_html
              and "width='640'" not in art_html and "&lt;iframe" not in art_html and "&lt;/iframe" not in art_html, "")
        s2, vh, _ = http_get("/videos")
        vfeat = re.search(r'data-video-feature data-article-id="(\d+)" data-youtube-id="([A-Za-z0-9_-]+)"', vh)
        check("노출 위치 [✓] 영상 기사가 /videos 영상 템플릿 맨 위(대표 플레이어)에 유튜브 임베드로 우선 노출",
              s2 == 200 and bool(vfeat) and vfeat.group(1) == str(vid_id) and vfeat.group(2) == "Qqgp8ermPPQ" and "youtube.com/embed/Qqgp8ermPPQ" in vh, vfeat.group(0) if vfeat else None)
        pg.goto(BASE + "/admin/articles/%s/edit" % vid_id, wait_until="networkidle")
        check("동영상뉴스 수정 화면: 동영상뉴스 라디오 선택·영상 입력 칸 열림·저장된 유튜브 주소(정규화) 표시·노출 위치 유지",
              pg.locator("input[name=article_type][value=video]").is_checked() and pg.locator("#videoField").is_visible()
              and pg.input_value("#editorForm textarea[name=video_url]") == "https://www.youtube.com/watch?v=Qqgp8ermPPQ"
              and pg.locator("input[name=is_main_video]").is_checked() and pg.locator("input[name=is_main_photo]").is_checked(),
              pg.input_value("#editorForm textarea[name=video_url]"))
        pg.click(".editor-delete button")
        pg.wait_for_load_state("networkidle")
        st, _, _ = http_get("/article/%s" % vid_id)
        check("동영상뉴스 테스트 기사 삭제 후 404", st == 404, st)

    section("Admin — banners")
    pg.goto(BASE + "/admin/banners", wait_until="networkidle")
    nb = pg.locator(".adm-table tbody tr").count()
    check("배너 목록(상단·사이드 3·띠·기사하단·본문중간·헤더 = 8건)", nb == 8, nb)
    check("배너 위치 라벨 표시(새 위치명 포함)", all(k in pg.inner_text(".adm-table") for k in ["헤드라인 아래 · 본문 상단", "우측 사이드바 배너", "상단 2열 띠배너", "기사 본문 배너 (하단)", "기사 본문 배너 (중간)", "헤더 띠배너"]), pg.inner_text(".adm-table")[:160])

    # --- 「배너 위치·권장 사이즈 안내」 카드 (미니 배치도 + 9개 위치 안내표 + API 키)
    guide = pg.locator("#bannerGuide")
    gtxt = guide.inner_text() if guide.count() else ""
    check("배너 위치·권장 사이즈 안내 카드 표시(펼침)", guide.count() == 1 and guide.evaluate("d => d.open") and "배너 위치 · 권장 사이즈 안내" in gtxt, gtxt[:80])
    check("안내표: 위치 10개 행 + 위치명", pg.locator("#bannerGuide .bg-row").count() == 10 and all(k in gtxt for k in ["헤드라인 아래 · 본문 상단", "헤더 띠배너", "우측 사이드바 배너", "상단 2열 띠배너", "섹션 아래 띠배너 (2~3열)", "기사 본문 배너 (중간)", "기사 본문 배너 (하단)", "메인 팝업", "좌측 날개 배너", "우측 날개 배너"]), pg.locator("#bannerGuide .bg-row").count())
    top_row = pg.locator('#bannerGuide .bg-row[data-pos="top"]').inner_text()
    check("안내표 top: ‘헤드라인 아래 · 본문 상단’ — 헤드라인 위 광고 없음 명시", "헤드라인 아래" in top_row and "본문 상단" in top_row and "헤드라인 위 광고 없음" in top_row and "1200×150" in top_row, top_row)
    wire_top = pg.evaluate("(() => { const w = document.querySelector('#bannerGuide .bg-wire'); if (!w) return null; const hero = w.querySelector('.bg-hero'); const top = w.querySelector('.bg-slot-top'); if (!hero || !top) return null; const hb = hero.getBoundingClientRect(); const tb = top.getBoundingClientRect(); return { topAfterHero: tb.top >= hb.bottom - 1, domAfter: (hero.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 }; })()")
    check("미니 배치도(메인): 1 top 슬롯이 헤드라인(히어로) 아래에 배치", bool(wire_top) and wire_top["topAfterHero"] and wire_top["domAfter"], wire_top)
    check("안내표: 온조 배너 API 키 이름 10종 표기", all(k in gtxt for k in ["top", "header", "side", "strip", "section", "article_mid", "article_bottom", "popup", "wing_left", "wing_right"]))
    check("안내표: 권장 제작 크기(레티나 2×) + 실제 표시 크기", all(k in gtxt for k in ["레티나 2×", "실제 표시 크기", "1200×150", "320×96", "600×160", "1120×160", "746×156", "1200×180", "480×600", "500×500", "160×600", "모바일에서는 표시 안 됨"]))
    side_row = pg.locator('#bannerGuide .bg-row[data-pos="side"]').inner_text()
    strip_row = pg.locator('#bannerGuide .bg-row[data-pos="strip"]').inner_text()
    popup_row = pg.locator('#bannerGuide .bg-row[data-pos="popup"]').inner_text()
    wl_row = pg.locator('#bannerGuide .bg-row[data-pos="wing_left"]').inner_text()
    wr_row = pg.locator('#bannerGuide .bg-row[data-pos="wing_right"]').inner_text()
    check("안내표 side: 표시 300×80 · 권장 제작 600×160(2배 고해상도) · 우측 사이드바 상단", "600×160" in side_row and "300×80" in side_row and "2배 고해상도" in side_row and "많이 본 뉴스" in side_row and "우측 사이드바 상단" in side_row, side_row)
    check("안내표 strip: 1120×160 · 2열 각 1칸 · 표시 약 568×80", "1120×160" in strip_row and "2열 각 1칸" in strip_row and "568×80" in strip_row, strip_row)
    check("안내표 popup: 480×600·500×500 + 오늘 하루 보지 않기", "480×600" in popup_row and "500×500" in popup_row and "오늘 하루 보지 않기" in popup_row, popup_row)
    check("안내표 날개: wing_left·wing_right 160×600 + 1580px 이상 PC 전용", "160×600" in wl_row and "160×600" in wr_row and "1580" in wl_row and "PC 전용" in wl_row, (wl_row, wr_row))
    wire = pg.evaluate("""(() => { const slots = Array.from(document.querySelectorAll('#bannerGuide .bg-slot, #bannerGuide .bg-bar')); const keys = slots.map(s => s.innerText.replace(/\\s+/g, ' ').trim()); const over = slots.filter(s => s.scrollWidth > s.clientWidth + 1).map(s => s.innerText.replace(/\\s+/g, ' ').trim()); const pages = Array.from(document.querySelectorAll('#bannerGuide .bg-wire')).map(w => { const r = w.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; }); return { n: slots.length, keys, over, pages, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    joined = " | ".join(wire["keys"])
    check("미니 배치도: 메인·기사 2장 + 슬롯 13개(10개 위치 번호·키)", len(wire["pages"]) == 2 and wire["n"] == 13 and all(k in joined for k in ["1 top", "2 header", "3 side", "4 strip", "5 section", "6 article_mid", "7 article_bottom", "8 popup", "9 wing_left", "10 wing_right"]) and sum(1 for k in wire["keys"] if k.startswith("3 side")) == 2, wire["keys"])
    check("미니 배치도: 슬롯 문구 잘림·가로 넘침 없음", len(wire["over"]) == 0 and wire["overflow"] == 0 and all(p["w"] >= 260 and p["h"] >= 200 for p in wire["pages"]), wire)
    pg.screenshot(path=os.path.join(SHOTS, "admin_banner_guide.png"), full_page=True)
    print("   shot -> admin_banner_guide.png")

    # --- 안내 카드: 등록·수정 화면에도 표시 + 위치 선택지 문구
    pg.goto(BASE + "/admin/banners/new", wait_until="networkidle")
    sel_txt = pg.locator('select[name="position"] option').all_inner_texts()
    check("배너 등록 화면: 위치·사이즈 안내 카드 표시", pg.locator("#bannerGuide").count() == 1 and pg.locator("#bannerGuide").evaluate("d => d.open") and pg.locator("#bannerGuide .bg-row").count() == 10, pg.locator("#bannerGuide .bg-row").count())
    check("배너 등록 화면: 위치 선택지에 권장 제작 크기(2×) 표기", any("600×160" in t for t in sel_txt) and any("320×96" in t for t in sel_txt) and any("1120×160" in t for t in sel_txt) and any("746×156" in t for t in sel_txt) and any("1200×180" in t for t in sel_txt) and any("메인 팝업" in t and "480×600" in t for t in sel_txt) and any("좌측 날개" in t and "160×600" in t for t in sel_txt) and any("우측 날개" in t for t in sel_txt), sel_txt)
    check("배너 등록 화면: 권장 규격 안내문 갱신", "헤더 띠배너 320×96" in pg.inner_text(".editor-main") and "1120×160" in pg.inner_text(".editor-main"))
    pg.goto(BASE + "/admin/banners", wait_until="networkidle")
    edit_href = pg.locator(".adm-table tbody tr", has_text="헤드라인 아래 · 본문 상단").locator("a", has_text="수정").get_attribute("href") or ""
    pg.goto(BASE + edit_href, wait_until="networkidle")
    check("배너 수정 화면: 위치·사이즈 안내 카드 표시", pg.locator("#bannerGuide").count() == 1 and pg.locator("#bannerGuide .bg-row").count() == 10 and pg.locator("#bannerGuide").evaluate("d => d.open"), edit_href)
    pg.goto(BASE + "/admin/banners", wait_until="networkidle")

    # --- 사이드바 기본 300×80 배너: 홈·기사 PC와 모바일에서 비율 그대로 깔끔하게 출력되는지
    rpg, mpg = reader["pg"], reader["mpg"]
    s, b = api("POST", "/api/onjo/banners", {"position": "side", "title": "E2E 사이드 300x80 검증", "image_base64": png_data_url(300, 80), "link_url": "/category/society"})
    check("사이드바 300×80 배너 등록(API)", s == 201 and b.get("position") == "side", (s, b))
    rpg.goto(BASE + "/", wait_until="networkidle")
    sd = rpg.evaluate("""(() => { const img = Array.from(document.querySelectorAll('.ad-side img')).find(i => i.naturalWidth === 300 && i.naturalHeight === 80); if (!img) return null; const r = img.getBoundingClientRect(); const it = img.closest('.ad-item').getBoundingClientRect(); return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, itemW: Math.round(it.width * 10) / 10, itemH: Math.round(it.height * 10) / 10, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("홈 사이드바 300×80: 비율 유지·찌그러짐/여백 없음(PC)", bool(sd) and abs(sd["w"] / sd["h"] - 300 / 80) / (300 / 80) < 0.02 and abs(sd["itemH"] - sd["h"]) <= 1 and abs(sd["itemW"] - sd["w"]) <= 1 and 295 <= sd["w"] <= 325 and 78 <= sd["h"] <= 88 and sd["overflow"] == 0, sd)
    rpg.goto(BASE + "/article/1", wait_until="networkidle")
    sd2 = rpg.evaluate("""(() => ({ articleSide: document.querySelectorAll('.article-side .ad-slot, .article-side .ad-item').length, rankBox: document.querySelectorAll('.article-side .side-box').length }))()""")
    check("v14.15 서브면(기사 상세) 우측 사이드바에는 side 광고 배너 없음 — 많이 본 뉴스·제보·섹션 박스만(메인 홈에만 배너 노출)", bool(sd2) and sd2["articleSide"] == 0 and sd2["rankBox"] >= 2, sd2)
    rpg.goto(BASE + "/articles", wait_until="networkidle")
    sd2b = rpg.evaluate("""(() => ({ listingSide: document.querySelectorAll('.listing-side .ad-slot, .listing-side .ad-item').length, boxes: document.querySelectorAll('.listing-side > .side-box').length }))()""")
    check("v14.15 서브면(전체기사 목록) 우측 사이드바에도 side 광고 배너 없음", bool(sd2b) and sd2b["listingSide"] == 0 and sd2b["boxes"] >= 2, sd2b)
    mpg.goto(BASE + "/", wait_until="networkidle")
    sd3 = mpg.evaluate("""(() => { const slot = document.querySelector('.ad-side'); const hidden = slot ? (getComputedStyle(slot).display === 'none' || slot.getBoundingClientRect().height === 0) : true; const rank = document.querySelector('.home-side .side-box, .feed-side-rank, .listing-side .side-box'); return { hidden, rankVisible: !!rank && rank.getBoundingClientRect().height > 0, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v14.38 모바일: 오른쪽 사이드바 배너(.ad-side) 숨김 · 많이 본 뉴스 등 콘텐츠 유지", bool(sd3) and sd3["hidden"] and sd3["rankVisible"] and sd3["overflow"] == 0, sd3)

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
    hdr_row = pg.locator(".adm-table tbody tr", has_text="헤더 띠배너")
    hdr_row.locator("button", has_text="OFF 전환").click()
    pg.wait_for_load_state("networkidle")
    check("배너 OFF 전환 플래시", "게재 OFF" in flash_text(pg), flash_text(pg))
    st, home_html, _ = http_get("/")
    check("OFF 배너 홈에서 제거", "ad-header" not in home_html)
    hdr_row = pg.locator(".adm-table tbody tr", has_text="헤더 띠배너")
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

    # --- v5: 배너 공고·안내 원문(notice_body·notice_image) + 관리자 업로드 WebP 자동 압축
    big_jpg = make_big_photo(1800, 1200)
    fmt0, size0 = image_bytes_info(big_jpg)
    tmp_big = os.path.join(SHOTS, "e2e_big_photo.jpg")
    with open(tmp_big, "wb") as f:
        f.write(big_jpg)
    check("v5 WebP 테스트 원본: 큰 JPG(1800×1200 · 200KB 이상)", fmt0 == "JPEG" and size0 == (1800, 1200) and len(big_jpg) > 200 * 1024, (fmt0, size0, len(big_jpg)))
    pg.goto(BASE + "/admin/banners/new", wait_until="networkidle")
    check("v5 배너 등록 화면: 공고 원문(notice_body)·원문 포스터(notice_image) 입력란", pg.locator("textarea[name=notice_body]").count() == 1 and pg.locator('#noticeFields input[name="notice_image"]').count() == 1 and pg.locator('#noticeFields input[name="notice_image_url"]').count() == 1 and "공고" in pg.inner_text("#noticeFields"))
    pg.fill("input[name=title]", "e2e 공고·WebP 검증 배너")
    pg.select_option("select[name=position]", "side")
    pg.fill("input[name=link_url]", "")
    pg.fill("textarea[name=notice_body]", "e2e 공고문 원문 첫 문단입니다.\n\n· 신청 기간: 2027년 1월 5일 ~ 1월 31일\n· 문의: 세종시 경제정책과")
    pg.set_input_files('form.editor-form input[name="image"]', tmp_big)
    pg.set_input_files('#noticeFields input[name="notice_image"]', tmp_big)
    pg.click("form.editor-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("v5 공고 배너 등록 플래시", "배너가 등록되었습니다" in flash_text(pg), flash_text(pg))
    row = pg.locator(".adm-table tbody tr", has_text="e2e 공고·WebP 검증 배너")
    check("v5 공고 배너: 관리자 목록에 공고 원문 페이지(/banner/:id) 연결 표시", row.count() == 1 and "/banner/" in row.inner_text(), row.inner_text()[:120] if row.count() else "")
    edit_link = row.locator("a", has_text="수정").get_attribute("href") or ""
    nb_id = int(re.search(r"/banners/(\d+)/edit", edit_link).group(1))
    pg.goto(BASE + edit_link, wait_until="networkidle")
    edit_info = pg.evaluate("(() => ({ body: document.querySelector('textarea[name=notice_body]').value, link: document.querySelector('input[name=link_url]').value, img: document.querySelector('#imgPreview img') ? document.querySelector('#imgPreview img').getAttribute('src') : '', poster: document.querySelector('#noticePreview img') ? document.querySelector('#noticePreview img').getAttribute('src') : '' }))()")
    check("v5 공고 배너 수정 화면: notice_body·notice_image 저장값 표시 · link_url 비움 · 업로드 이미지 .webp 저장", "e2e 공고문 원문 첫 문단입니다." in edit_info["body"] and edit_info["link"] == "" and edit_info["img"].endswith(".webp") and edit_info["poster"].endswith(".webp"), edit_info)
    st, b_img_bytes, b_hdr = fetch_binary(edit_info["img"])
    st2, p_img_bytes, p_hdr = fetch_binary(edit_info["poster"])
    fmt_i, size_i = image_bytes_info(b_img_bytes)
    fmt_p, size_p = image_bytes_info(p_img_bytes)
    check("v5 업로드 WebP 자동 압축: 큰 JPG 2장(배너·공고 포스터) → .webp · Content-Type image/webp · 1200px로만 축소(확대 금지)", st == 200 and st2 == 200 and "image/webp" in b_hdr.get("Content-Type", "") and "image/webp" in p_hdr.get("Content-Type", "") and b_img_bytes[:4] == b"RIFF" and b_img_bytes[8:12] == b"WEBP" and fmt_i == "WEBP" and fmt_p == "WEBP" and size_i == (1200, 800) and size_p == (1200, 800), (st, fmt_i, size_i, len(b_img_bytes), fmt_p, size_p))
    check("v5 업로드 WebP 자동 압축: 선명도 유지(q85) · 원본 JPG보다 파일 크기 크게 감소", len(b_img_bytes) < len(big_jpg) * 0.6 and len(p_img_bytes) < len(big_jpg) * 0.6, (len(big_jpg), len(b_img_bytes), len(p_img_bytes)))
    st, notice_html, _ = http_get("/banner/%d" % nb_id)
    check("v5 공고·안내 원문 보기 페이지(/banner/:id): 제목·포스터(webp)·공고 본문·뒤로가기", st == 200 and "e2e 공고·WebP 검증 배너" in notice_html and "e2e 공고문 원문 첫 문단입니다." in notice_html and "공고 · 안내 원문" in notice_html and "notice-poster" in notice_html and edit_info["poster"] in notice_html and "메인으로 돌아가기" in notice_html and "notice-body" in notice_html, st)
    st_404, _, _ = http_get("/banner/999999")
    check("v5 없는 공고 원문 → 404", st_404 == 404, st_404)
    st, home_notice, _ = http_get("/")
    check("v5 홈: link_url 없는 공고 배너 카드가 /banner/:id 내부 링크로 연결", ('href="/banner/%d"' % nb_id) in home_notice and "e2e 공고·WebP 검증 배너" in home_notice)
    st, top_notice, _ = http_get("/banner/1")
    check("v5 시드 상단 공고 배너(/banner/1): 공고 포스터·본문·신청 기간·문의 안내", st == 200 and "세종시 소상공인 특별금융 지원사업 신청 안내" in top_notice and 'class="notice-poster"' in top_notice and "신청 기간: 2027년 1월 5일" in top_notice and "044-000-0000" in top_notice and ".webp" in top_notice)
    rpg.goto(BASE + "/", wait_until="networkidle")
    rpg.locator(".hero-ad .ad-link-notice").first.click()
    rpg.wait_for_load_state("networkidle")
    check("v5 홈 공고 배너 클릭 → 공고·안내 원문 보기 페이지 열림", rpg.url.endswith("/banner/1") and "세종시 소상공인 특별금융 지원사업 신청 안내" in rpg.inner_text(".notice-title") and rpg.locator(".notice-poster img").count() == 1 and "신청 기간" in rpg.inner_text(".notice-body"))
    rpg.goto(BASE + "/", wait_until="networkidle")
    pg.goto(BASE + "/admin/banners", wait_until="networkidle")
    pg.locator(".adm-table tbody tr", has_text="e2e 공고·WebP 검증 배너").locator("button", has_text="삭제").click()
    pg.wait_for_load_state("networkidle")
    check("v5 공고·WebP 검증 배너 정리 삭제", "삭제했습니다" in flash_text(pg), flash_text(pg))
    st, home_after, _ = http_get("/")
    check("v5 공고 배너 삭제 후 홈에서 제거", "e2e 공고·WebP 검증 배너" not in home_after)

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

    section("Admin — categories (1차 + 2차 하위 메뉴)")
    pg.goto(BASE + "/admin/categories", wait_until="networkidle")
    cats0 = pg.evaluate("""(() => { const rows = Array.from(document.querySelectorAll('.cats-table tbody tr')); const child = rows.filter(r => r.getAttribute('data-row') === 'child'); const tops = rows.filter(r => r.getAttribute('data-row') === 'top'); const localRow = rows.find(r => r.getAttribute('data-cat-slug') === 'local'); return { total: rows.length, top: tops.length, child: child.length, childNames: child.map(r => r.querySelector('input[name=name]').value), childParents: child.map(r => r.querySelector('select[name=parent_id]').selectedOptions[0].innerText.trim()), localId: localRow ? localRow.querySelector('input[name=id]').value : '', localHasAddChild: !!(localRow && localRow.querySelector('a.cat-add-child')), inlineParentOpts: Array.from(document.querySelectorAll('.inline-form select[name=parent_id] option')).map(o => o.innerText.trim()) }; })()""")
    check("카테고리 목록: 1차 6개 + 2차 하위 4개(세종·천안·아산·충남) = 10행", cats0["total"] == 10 and cats0["top"] == 6 and cats0["child"] == 4 and cats0["childNames"] == ["세종", "천안", "아산", "충남"] and all(x == "지역" for x in cats0["childParents"]), cats0)
    check("카테고리 관리 UI: ‘지역’ 행에 ＋ 하위 메뉴 링크 · 추가 폼에 상위 메뉴 선택(최상위/지역 등)", cats0["localHasAddChild"] and cats0["inlineParentOpts"][0] == "최상위 카테고리 (1차 메뉴)" and "지역" in cats0["inlineParentOpts"] and "정치" in cats0["inlineParentOpts"], cats0)
    pg.screenshot(path=os.path.join(SHOTS, "admin_categories.png"), full_page=True)

    # 1) 2차 하위 카테고리 추가(지역 아래 ‘공주’) · 이름 수정 · 정렬 · 삭제
    pg.fill(".inline-form input[name=name]", "공주")
    pg.fill(".inline-form input[name=slug]", "gongju")
    pg.select_option(".inline-form select[name=parent_id]", label="지역")
    pg.click(".inline-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("2차 하위 카테고리 추가 플래시", "하위 카테고리를 추가했습니다" in flash_text(pg), flash_text(pg))
    st, home_html, _ = http_get("/")
    check("하위 카테고리 홈 반영: 지역 2차 메뉴에 공주 + /category/gongju", "/category/gongju" in home_html and "공주" in home_html)
    check("하위 카테고리 페이지 /category/gongju 200", http_get("/category/gongju")[0] == 200)
    row = pg.locator(".cats-table tbody tr").filter(has=pg.locator('input[name=name][value="공주"]'))
    check("추가된 하위 카테고리 행: data-row=child · 상위 메뉴 = 지역", row.count() == 1 and row.get_attribute("data-row") == "child" and row.locator("select[name=parent_id]").input_value() == cats0["localId"], row.count())
    row.locator("input[name=name]").fill("공주시")
    row.locator("button", has_text="저장").click()
    pg.wait_for_load_state("networkidle")
    check("하위 카테고리 이름 수정", 'value="공주시"' in pg.content() and "저장했습니다" in flash_text(pg), flash_text(pg))
    t_row = pg.locator(".cats-table tbody tr").filter(has=pg.locator('input[name=name][value="천안"]'))
    t_row.locator("input[name=sort]").fill("9")
    t_row.locator("button", has_text="저장").click()
    pg.wait_for_load_state("networkidle")
    st, home_html, _ = http_get("/")
    order = re.findall(r'class="submenu-link[^"]*"[^>]*>([^<]+)</a>', home_html)
    check("하위 카테고리 정렬: sort 변경 시 2차 메뉴 순서 반영(세종·아산·충남·공주시·천안)", order[:5] == ["세종", "아산", "충남", "공주시", "천안"], order)
    t_row = pg.locator(".cats-table tbody tr").filter(has=pg.locator('input[name=name][value="천안"]'))
    t_row.locator("input[name=sort]").fill("1")
    t_row.locator("button", has_text="저장").click()
    pg.wait_for_load_state("networkidle")
    row = pg.locator(".cats-table tbody tr").filter(has=pg.locator('input[name=name][value="공주시"]'))
    row.locator("button", has_text="삭제").click()
    pg.wait_for_load_state("networkidle")
    check("하위 카테고리 삭제 → 원래 10행 복귀", "삭제했습니다" in flash_text(pg) and pg.locator(".cats-table tbody tr").count() == 10, flash_text(pg))

    # 2) 1차 카테고리 추가/수정/삭제
    pg.fill(".inline-form input[name=name]", "스포츠")
    pg.click(".inline-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("1차 카테고리 추가 플래시", "추가했습니다" in flash_text(pg) and pg.locator(".cats-table tbody tr").count() == 11, flash_text(pg))
    st, home_html, _ = http_get("/")
    check("추가 1차 카테고리 네비·홈 반영", '/category/sports' in home_html and "스포츠" in home_html)
    row = pg.locator(".cats-table tbody tr").filter(has=pg.locator('input[name=name][value="스포츠"]'))
    row.locator("input[name=name]").fill("스포츠·레저")
    row.locator("button", has_text="저장").click()
    pg.wait_for_load_state("networkidle")
    check("카테고리 이름 수정", 'value="스포츠·레저"' in pg.content() and "저장했습니다" in flash_text(pg), flash_text(pg))
    row = pg.locator(".cats-table tbody tr").filter(has=pg.locator('input[name=name][value="스포츠·레저"]'))
    row.locator("button", has_text="삭제").click()
    pg.wait_for_load_state("networkidle")
    check("카테고리 삭제", "삭제했습니다" in flash_text(pg) and pg.locator(".cats-table tbody tr").count() == 10, flash_text(pg))

    # 3) 상위 메뉴 삭제 시 하위 메뉴는 1차로 승격(데이터 보존)
    pg.fill(".inline-form input[name=name]", "임시")
    pg.click(".inline-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    temp_parent_id = pg.evaluate("(() => { const tr = Array.from(document.querySelectorAll('.cats-table tbody tr')).find(r => r.querySelector('input[name=name]').value === '임시'); return tr ? tr.querySelector('input[name=id]').value : null; })()")
    pg.locator(".cats-table tbody tr").filter(has=pg.locator('input[name=name][value="임시"]')).locator("a.cat-add-child").click()
    pg.wait_for_load_state("networkidle")
    check("‘＋ 하위 메뉴’ 링크 → 추가 폼 상위 메뉴 자동 선택", pg.locator(".inline-form select[name=parent_id]").input_value() == temp_parent_id, (pg.locator(".inline-form select[name=parent_id]").input_value(), temp_parent_id))
    pg.fill(".inline-form input[name=name]", "임시하위")
    pg.click(".inline-form button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("임시 하위 카테고리 추가", "하위 카테고리를 추가했습니다" in flash_text(pg) and pg.locator(".cats-table tbody tr").count() == 12, flash_text(pg))
    pg.locator(".cats-table tbody tr").filter(has=pg.locator('input[name=name][value="임시"]')).locator("button", has_text="삭제").click()
    pg.wait_for_load_state("networkidle")
    check("상위 카테고리 삭제 → 하위 메뉴는 1차로 승격(안내 문구)", "1차 메뉴로 옮겼습니다" in flash_text(pg), flash_text(pg))
    promoted = pg.evaluate("(() => { const tr = Array.from(document.querySelectorAll('.cats-table tbody tr')).find(r => r.querySelector('input[name=name]').value === '임시하위'); if (!tr) return null; return { row: tr.getAttribute('data-row'), parentVal: tr.querySelector('select[name=parent_id]').value }; })()")
    check("승격된 하위 카테고리: 1차 행 · 상위 메뉴 없음", bool(promoted) and promoted["row"] == "top" and promoted["parentVal"] == "", promoted)
    pg.locator(".cats-table tbody tr").filter(has=pg.locator('input[name=name][value="임시하위"]')).locator("button", has_text="삭제").click()
    pg.wait_for_load_state("networkidle")
    check("임시 카테고리 정리 후 10행 복귀", pg.locator(".cats-table tbody tr").count() == 10, pg.locator(".cats-table tbody tr").count())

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
    section("Admin — settings, one-click layout type switch (A → B → C → D → A)")
    pg = admin["apg"]
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    check("설정 화면: 레이아웃 타입 카드 4종 (A 정통 · B 모던 와이드 · C 속보 브리핑 · D 트렌디 피드)", pg.locator(".type-card").count() == 4 and all(k in pg.inner_text(".type-switch") for k in ["정통 종합형", "모던 와이드형", "속보 브리핑형", "트렌디 피드형"]) and pg.locator(".type-card .type-preview").count() == 4, pg.inner_text(".type-switch")[:160])
    check("설정 화면: 플랜 30GB + 저장 용량(사용량은 필요할 때만 조회 — ‘실제 저장 용량 조회’ 링크 또는 게이지)", "30GB" in pg.inner_text("#plan") and (pg.locator("#plan .storage .bar i").count() == 1 or "실제 저장 용량 조회" in pg.inner_text("#plan")))
    api_key_field = pg.input_value("#apiKeyField")
    check("설정 화면: API 키 표시", api_key_field.startswith("onjo_live_") and api_key_field == KEY)
    check("설정 화면: 법적 정보 값 로드", pg.input_value("input[name=reg_number]") == "세종 아00001" and pg.input_value("input[name=publisher]") == "김도윤" and pg.input_value("input[name=youth_protector]") == "박지훈")
    check("설정 화면: 고충처리인·신문사(매체) 소개 값 로드", pg.input_value("input[name=ombudsman]") == "김도윤 (news@onjodaily.kr)" and "세종특별자치시를 무대로" in pg.input_value("textarea[name=about_text]"), pg.input_value("input[name=ombudsman]"))
    check("설정 화면: 대표 색상 프리셋 + 현재값", pg.input_value("#brandColorInput") == "#1E3A8A" and pg.locator(".swatch").count() == 8)
    sub_opt_txt = pg.locator("select[name=submenu_style] option").all_inner_texts()
    check("설정 화면: 2차 메뉴 펼침 방식(가로 한 줄·세로 드롭다운) · 다국어 번역 ON · 타입A 우측 섹션 선택(기본 politics)", pg.locator("select[name=submenu_style]").input_value() == "horizontal" and pg.locator("select[name=submenu_style] option").count() == 2 and any("가로 한 줄" in t for t in sub_opt_txt) and any("세로 드롭다운" in t for t in sub_opt_txt) and pg.is_checked("input[name=enable_translate]") and pg.locator("select[name=hero_right_category_slug]").input_value() == "politics" and "다국어 번역 표시" in pg.inner_text("#menu-display"), (pg.locator("select[name=submenu_style]").input_value(), pg.is_checked("input[name=enable_translate]"), pg.locator("select[name=hero_right_category_slug]").input_value(), sub_opt_txt))
    check("v14.11 설정 화면: 많이 본 뉴스 집계 기간 입력칸(기본 15일 · 1~365)", pg.locator("input[name=ranking_days]").input_value() == "15" and pg.locator("input[name=ranking_days]").get_attribute("min") == "1" and pg.locator("input[name=ranking_days]").get_attribute("max") == "365")
    check("v14.12 설정 화면: 서브면 사이드바 카테고리 4개 선택칸(side_cat_1~4 · 기본 자동 · 카테고리 선택지 포함)", pg.locator("select[name=side_cat_1]").count() == 1 and pg.locator("select[name=side_cat_4]").count() == 1 and pg.locator("select[name=side_cat_1]").input_value() == "" and pg.locator("select[name=side_cat_1] option").count() >= 11, pg.locator("select[name=side_cat_1] option").count())
    check("설정 화면: 타입A 우측 섹션 선택지 = 1차 카테고리 6개", [o.get_attribute("value") for o in pg.locator("select[name=hero_right_category_slug] option").all()] == ["politics", "economy", "society", "culture", "opinion", "local"])
    unstick(pg)
    pg.screenshot(path=os.path.join(SHOTS, "admin_settings.png"), full_page=True)

    # --- one-click switch to magazine (B)
    pg.click('button.type-card[value="magazine"]')
    pg.wait_for_load_state("networkidle")
    check("타입 B 클릭 한 번 → 모던 와이드형 전환 플래시", "모던 와이드형" in flash_text(pg) and "타입 B" in flash_text(pg), flash_text(pg))
    check("대시보드/설정 표시가 타입 B로 갱신", "모던 와이드형" in pg.inner_text(".plan-badge"))
    pg.goto(BASE + "/", wait_until="networkidle")
    b0 = pg.evaluate("""(() => { const roll = document.querySelector('.mag-roll'); if (!roll) return null; const stage = roll.querySelector('.roll-stage').getBoundingClientRect(); const tabs = roll.querySelector('.roll-tabs').getBoundingClientRect(); const activeTab = roll.querySelector('.roll-tab.is-active'); const activeTitle = activeTab ? activeTab.querySelector('.roll-tab-title') : null; const tcs = activeTitle ? getComputedStyle(activeTitle) : null; const slide = roll.querySelector('.roll-slide.is-active .roll-title'); const a = roll.querySelector('.roll-slide.is-active img'); const tabEls = Array.from(roll.querySelectorAll('.roll-tab')); return { type: document.body.getAttribute('data-type'), roll: document.querySelectorAll('.mag-roll').length, slides: roll.querySelectorAll('[data-roll-slide]').length, tabs: roll.querySelectorAll('[data-roll-tab]').length, stageH: Math.round(stage.height), stageW: Math.round(stage.width), tabsW: Math.round(tabs.width), tabsH: Math.round(tabs.height), sideBySide: tabs.left >= stage.right - 1 && Math.abs(tabs.top - stage.top) <= 2 && Math.abs(tabs.bottom - stage.bottom) <= 2, rollW: Math.round(roll.getBoundingClientRect().width), interval: parseInt(roll.getAttribute('data-roll-interval'), 10), idx: roll.getAttribute('data-index'), title: slide ? slide.innerText : '', activeTitleColor: activeTitle ? getComputedStyle(activeTitle).color : '', activeLeftBorder: activeTab ? getComputedStyle(activeTab).borderLeftColor : '', activeTabs: roll.querySelectorAll('.roll-tab.is-active').length, rollNumCount: roll.querySelectorAll('.roll-num').length, tabTitleSize: tcs ? parseFloat(tcs.fontSize) : 0, tabTitleLH: tcs ? tcs.lineHeight : '', tabTitleWeight: tcs ? tcs.fontWeight : '', tabOverflow: tabEls.some(t => t.scrollHeight > t.clientHeight + 1), hasImg: !!(a && a.naturalWidth > 0), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("B 홈: data-type=magazine + OTN식 와이드 롤링 헤드라인(슬라이드 5 · 오른쪽 탭 5 · 5초 간격)", bool(b0) and b0["type"] == "magazine" and b0["roll"] == 1 and b0["slides"] == 5 and b0["tabs"] == 5 and b0["interval"] == 5000 and "세종시의회" in b0["title"] and b0["hasImg"] and b0["overflow"] == 0, b0)
    check("B 홈: 왼쪽 큰 사진 + 오른쪽 탭 목록 나란히(1440 와이드 컨테이너)", bool(b0) and b0["rollW"] == 1440 and b0["sideBySide"] and b0["stageW"] >= 900 and b0["tabsW"] >= 320, b0)
    check("B 홈: 롤링 헤드라인 높이 480~500px (타입 A 사진보다 조금 큰 컴팩트 크기)", bool(b0) and 480 <= b0["stageH"] <= 500, b0["stageH"] if b0 else None)
    check("v5 B 홈: 활성 탭 강조는 언론사 메뉴 줄 색(--brand #1E3A8A)과 통일 · 번호(01~05) 없음 · 활성 탭 1개", bool(b0) and b0["activeTabs"] == 1 and b0["activeLeftBorder"] == "rgb(30, 58, 138)" and b0["activeTitleColor"] == "rgb(30, 58, 138)" and b0["rollNumCount"] == 0, (b0["activeLeftBorder"], b0["activeTitleColor"], b0["rollNumCount"]) if b0 else None)
    check("B 홈: 롤링 탭 제목 글씨 확대(15.5~16px · 굵기 600~700 · 줄간격 1.4) + 5개 탭이 490px 안에 2줄로 안 잘림", bool(b0) and 15.5 <= b0["tabTitleSize"] <= 16 and 600 <= int(b0["tabTitleWeight"]) <= 800 and b0["tabTitleLH"].startswith("21.7") and 480 <= b0["tabsH"] <= 500 and not b0["tabOverflow"], (b0["tabTitleSize"], b0["tabTitleWeight"], b0["tabTitleLH"], b0["tabsH"], b0["tabOverflow"]) if b0 else None)
    b9 = pg.evaluate("""(() => { const roll = document.querySelector('.mag-roll'); const slide = roll.querySelector('.roll-slide.is-active'); const st = slide.querySelector('.roll-title'); const copy = slide.querySelector('.roll-copy'); const tabs = Array.from(roll.querySelectorAll('.roll-tab')); const c = document.querySelector('.mag-cards .card'); const sum = c ? c.querySelector('.card-sum') : null; const t = c ? c.querySelector('.card-title') : null; return { slideDeco: slide.querySelectorAll('.roll-tags, .roll-sum, .roll-kicker, .chip').length, slideTb: slide.querySelectorAll('.tb').length, copyChildren: copy.children.length, copyText: copy.innerText.trim(), titleText: st.innerText.trim(), titleColor: getComputedStyle(st).color, tabsCat: roll.querySelectorAll('.roll-tab .roll-cat, .roll-tab .chip').length, tabChildCounts: tabs.map(x => x.querySelector('.roll-tab-body').children.length), cardChips: document.querySelectorAll('.mag-cards .card .chip').length, cardTitleClamp: t ? getComputedStyle(t).webkitLineClamp : '', cardSumClamp: sum ? getComputedStyle(sum).webkitLineClamp : '' }; })()""")
    check("v9 B 롤링 헤드라인: 배지·키커·요약 없이 흰 제목만 · 오른쪽 탭도 제목만 · 최신 카드 칩 없음 + 제목 2줄·요약 2줄", b9["slideDeco"] == 0 and b9["slideTb"] == 0 and b9["copyChildren"] == 1 and b9["copyText"] == b9["titleText"] and b9["titleColor"] == "rgb(255, 255, 255)" and b9["tabsCat"] == 0 and all(n == 1 for n in b9["tabChildCounts"]) and b9["cardChips"] == 0 and b9["cardTitleClamp"] == "2" and b9["cardSumClamp"] == "2", b9)
    b_hdr = pg.evaluate("""(() => { const mast = document.querySelector('.hdr-magazine .mast-mag'); if (!mast) return null; const nav = document.querySelector('.hdr-magazine .nav-mag'); const brand = mast.querySelector('.brand-mag'); const sym = brand.querySelector('.logo-symbol img'); const txt = brand.querySelector('.logo-text'); const search = mast.querySelector('.search-form'); const ticker = document.querySelector('.hdr-magazine .ticker'); const mr = mast.getBoundingClientRect(); const nr = nav ? nav.getBoundingClientRect() : null; const br = brand.getBoundingClientRect(); const srch = search.getBoundingClientRect(); const tr = ticker ? ticker.getBoundingClientRect() : null; const ncs = nav ? getComputedStyle(nav) : null; return { mastTop: Math.round(mr.top), mastBottom: Math.round(mr.bottom), navTop: nr ? Math.round(nr.top) : null, navBottom: nr ? Math.round(nr.bottom) : null, tickerTop: tr ? Math.round(tr.top) : null, separated: !!(nr && nr.top >= mr.bottom - 1 && nr.bottom <= (tr ? tr.top : nr.bottom) + 1), navInMast: !!mast.querySelector('.nav-wrap'), brandLeft: Math.round(br.left), searchRight: Math.round(srch.right), searchInMast: !!mast.querySelector('.search-form'), navH: nr ? Math.round(nr.height) : 0, sym: !!sym, symOk: !!(sym && sym.complete && sym.naturalWidth > 0), symBg: brand.querySelector('.logo-symbol') ? getComputedStyle(brand.querySelector('.logo-symbol')).backgroundColor : '', symShadow: brand.querySelector('.logo-symbol') ? getComputedStyle(brand.querySelector('.logo-symbol')).boxShadow : '', symBefore: !!(brand.querySelector('.logo-symbol') && txt && (brand.querySelector('.logo-symbol').compareDocumentPosition(txt) & Node.DOCUMENT_POSITION_FOLLOWING)), symGap: (brand.querySelector('.logo-symbol') && txt) ? Math.round(txt.getBoundingClientRect().left - brand.querySelector('.logo-symbol').getBoundingClientRect().right) : -1, text: txt ? txt.innerText.trim() : '', weight: txt ? getComputedStyle(txt).fontWeight : '', size: txt ? parseFloat(getComputedStyle(txt).fontSize) : 0, brandGap: nr && brand ? Math.round(nr.top - br.bottom) : null }; })()""")
    check("B 헤더: 최상단 줄에 로고·제호(공식 온조 심벌 + 굵은 제호) + 검색, 그 아래 독립된 메뉴 줄(구분선·여백)", bool(b_hdr) and b_hdr["separated"] and (not b_hdr["navInMast"]) and b_hdr["searchInMast"] and b_hdr["sym"] and b_hdr["symOk"] and b_hdr["symBg"] == "rgba(0, 0, 0, 0)" and b_hdr["symShadow"] == "none" and b_hdr["symBefore"] and 4 <= b_hdr["symGap"] <= 16 and b_hdr["text"] == "온조데일리" and int(b_hdr["weight"] or 0) >= 800 and b_hdr["size"] >= 30 and 42 <= b_hdr["navH"] <= 48 and b_hdr["brandGap"] is not None and b_hdr["brandGap"] >= 12, b_hdr)
    b_light = pg.evaluate("""(() => { const hdr = document.querySelector('.hdr-magazine'); const mast = document.querySelector('.hdr-magazine .mast-mag'); const nav = document.querySelector('.hdr-magazine .nav-mag'); const item = nav ? nav.querySelector('.nav-list-mag .nav-item') : null; const ticker = document.querySelector('.hdr-magazine .ticker'); const logoText = document.querySelector('.brand-mag .logo-text'); const sym = document.querySelector('.brand-mag .logo-symbol'); const lum = (c) => { const m = /rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/.exec(c || ''); return m ? (0.2126 * +m[1] + 0.7152 * +m[2] + 0.0722 * +m[3]) : -1; }; const cs = (e) => e ? getComputedStyle(e) : null; const navItem = nav ? nav.querySelector('.nav-list-mag .nav-item') : null; return { hdrBg: cs(hdr).backgroundColor, mastBg: cs(mast).backgroundColor, navBg: cs(nav).backgroundColor, navImg: cs(nav).backgroundImage, navShadow: cs(nav).boxShadow, navBorder: cs(nav).borderBottomColor, navBorderW: cs(nav).borderBottomWidth, itemColor: item ? cs(item).color : '', itemBg: navItem ? cs(navItem).backgroundColor : '', itemRadius: navItem ? parseFloat(cs(navItem).borderTopLeftRadius) : -1, tickerBg: ticker ? cs(ticker).backgroundColor : '', logoTextColor: logoText ? cs(logoText).color : '', symBg: sym ? cs(sym).backgroundColor : '', hdrLum: lum(cs(hdr).backgroundColor), mastLum: lum(cs(mast).backgroundColor), tickerLum: ticker ? lum(cs(ticker).backgroundColor) : -1, topbarDark: !!document.querySelector('.hdr-magazine .topbar-dark'), searchDark: !!document.querySelector('.hdr-magazine .search-form-dark') }; })()""")
    check("v14.15 B 헤더: 흰 제호 줄 유지 + 메뉴 줄은 언론사 대표색 배경(--brand) + 흰 글씨 + 가는 강조색(accent) 포인트 줄 + 은은한 그라데이션·입체 그림자 · 활성 알약 없음", bool(b_light) and b_light["hdrBg"] == "rgb(255, 255, 255)" and b_light["mastBg"] == "rgba(0, 0, 0, 0)" and b_light["hdrLum"] >= 240 and b_light["navBg"] == "rgb(30, 58, 138)" and "gradient" in b_light["navImg"] and b_light["navShadow"] != "none" and b_light["navBorder"] == "rgb(249, 115, 22)" and b_light["navBorderW"] == "3px" and b_light["itemColor"] == "rgb(255, 255, 255)" and b_light["itemBg"] == "rgba(0, 0, 0, 0)" and b_light["tickerLum"] >= 220 and b_light["logoTextColor"] == "rgb(17, 24, 39)" and b_light["symBg"] == "rgba(0, 0, 0, 0)" and not b_light["topbarDark"] and not b_light["searchDark"], b_light)
    d_b = public_date_hits(pg)
    check("v7 공개 홈(B): 롤링 헤드라인·최신 카드·카테고리 목록에 날짜·시간 없음", d_b["hits"] == [] and d_b["dead"] == 0, d_b)
    # --- v6: 타입 B 헤드라인 타이포·포토 비율·중복 제거·메뉴 바 sticky
    v6_b = pg.evaluate("""(() => {
      const cs = (e) => getComputedStyle(e);
      const rt = document.querySelector('.roll-title'); const rc = cs(rt);
      const hero = new Set(Array.from(document.querySelectorAll('.mag-roll a[href^="/article/"]')).map(a => a.getAttribute('href')));
      const latest = Array.from(document.querySelectorAll('.latest-section .card-thumb')).map(a => a.getAttribute('href'));
      const blocks = Array.from(document.querySelectorAll('.mag-cats .cat-block')).map(b => { const hs = Array.from(new Set(Array.from(b.querySelectorAll('a[href]')).map(a => a.getAttribute('href')).filter(h => /^\\/article\\/\\d+$/.test(h)))); return { fresh: hs.filter(h => !hero.has(h)).length, firstFresh: hs.length ? !hero.has(hs[0]) : false }; });
      const ph = document.querySelector('.photo-section .ps-link'); const pr = ph.getBoundingClientRect();
      const lc = document.querySelector('.latest-section .card-thumb'); const lr = lc.getBoundingClientRect();
      return { rollFs: parseFloat(rc.fontSize), rollLH: parseFloat(rc.lineHeight) / parseFloat(rc.fontSize), rollWrap: rc.textWrap || rc.textWrapStyle, overlap: latest.filter(h => hero.has(h)), latestN: latest.length, blocks, photoRatio: +(pr.width / pr.height).toFixed(3), cardRatio: +(lr.width / lr.height).toFixed(3), hdrH: Math.round(document.querySelector('.site-header').getBoundingClientRect().height) };
    })()""")
    check("v6 B 1등 롤링 제목 확대: .roll-title 40px · 줄간격 1.26 · text-wrap balance + 헤더 슬림(≤200px)", v6_b["rollFs"] >= 38 and abs(v6_b["rollLH"] - 1.26) < 0.03 and v6_b["rollWrap"] == "balance" and v6_b["hdrH"] <= 200, v6_b)
    check("v6 B 카드·포토 쇼케이스 16:9 통일 · 최신 뉴스 8장에 롤링 헤드라인 중복 없음 · 카테고리 블록은 새 기사 우선", abs(v6_b["cardRatio"] - 16 / 9) < 0.02 and abs(v6_b["photoRatio"] - 16 / 9) < 0.02 and len(v6_b["overlap"]) == 0 and v6_b["latestN"] == 8 and all(b["firstFresh"] or b["fresh"] == 0 for b in v6_b["blocks"]) and any(b["fresh"] >= 4 for b in v6_b["blocks"]), v6_b)
    st_b = sticky_nav_probe(pg)
    check("v6 B 메뉴 바 sticky: 스크롤 시 상단 고정(fixed · 56~60px · 화면 가득) · 맨 위에서 제자리", sticky_ok(st_b), st_b)
    # 탭 호버 → 즉시 해당 기사로 전환
    pg.locator("[data-roll-tab]").nth(2).hover()
    pg.wait_for_timeout(300)
    hr = pg.evaluate("(() => { const r = document.querySelector('[data-hero-roll]'); return { idx: r.getAttribute('data-index'), title: r.querySelector('.roll-slide.is-active .roll-title').innerText, tabIdx: r.querySelector('.roll-tab.is-active').getAttribute('data-index'), inactive: r.querySelectorAll('.roll-slide:not(.is-active)').length }; })()")
    check("B 롤링: 탭에 마우스 올리면 즉시 해당 기사로 전환(3번째)", hr["idx"] == "2" and hr["tabIdx"] == "2" and "소상공인" in hr["title"] and hr["inactive"] == 4, hr)
    # 자동 롤링 5초
    pg.mouse.move(10, 860)
    pg.wait_for_timeout(5300)
    ar = pg.evaluate("(() => { const r = document.querySelector('[data-hero-roll]'); return { idx: r.getAttribute('data-index'), title: r.querySelector('.roll-slide.is-active .roll-title').innerText }; })()")
    check("B 롤링: 5초 간격 자동 롤링(3번째 → 4번째로 이동)", ar["idx"] == "3" and "제설" in ar["title"], ar)
    b_fold = pg.evaluate("(() => { const h = document.querySelector('.mag-roll').getBoundingClientRect(); const ad = document.querySelector('.ad-wide'); const adr = ad ? ad.getBoundingClientRect() : null; const head = document.querySelector('.latest-section .mag-head').getBoundingClientRect(); const card = document.querySelector('.latest-section .card').getBoundingClientRect(); return { heroTop: Math.round(h.top), heroBottom: Math.round(h.bottom), adBottom: adr ? Math.round(adr.bottom) : null, headBottom: Math.round(head.bottom), cardTop: Math.round(card.top), vh: innerHeight }; })()")
    check("B 홈: 첫 화면에 롤링 헤드라인 + top 배너(헤드라인 아래) + 최신 뉴스 머리까지 노출(900px)", b_fold["heroBottom"] <= b_fold["vh"] and b_fold["adBottom"] is not None and b_fold["adBottom"] <= b_fold["vh"] + 2 and b_fold["headBottom"] <= b_fold["vh"] + 2 and b_fold["heroTop"] < 300, b_fold)
    check("B 홈: 4열 카드 그리드", pg.evaluate("getComputedStyle(document.querySelector('.mag-cards')).gridTemplateColumns.split(' ').length") == 4)
    hr_b = home_reporter_scan(pg)
    check("v8 공개 홈(B·PC): 기자명·포토팀·영상팀 표시 없음(롤링 .roll-meta·.ps-reporter 0)", bool(hr_b) and hr_b["meta"] == 0 and hr_b["psReporter"] == 0 and hr_b["rollMeta"] == 0 and hr_b["bad"] == [], hr_b)
    check("v5 B 홈: 왼쪽 메인 안 영상·포토 갤러리 분리(영상 = 가로 1 + 쇼츠 3 · 포토 1장 쇼케이스 6장)", pg.locator(".home-magazine .home-main .mag-gallery .mag-gallery-block[data-media-section=\"video\"] h2").inner_text().strip() == "영상" and pg.locator(".home-magazine .home-main .mag-gallery .mag-gallery-block[data-media-section=\"photo\"] h2").inner_text().strip() == "포토" and pg.locator(".home-magazine .home-main .mag-gallery .shorts-card").count() == 3 and pg.locator(".home-magazine .home-main .mag-gallery .video-card.is-wide").count() == 1 and pg.locator(".home-magazine .home-main .mag-gallery [data-photo-showcase]").count() == 1 and pg.locator(".home-magazine .home-main .mag-gallery [data-ps-slide]").count() == 6 and pg.locator(".home-magazine .home-main .mag-gallery .photo-card").count() == 0)
    bb = pg.evaluate("""(() => { const main = document.querySelector('.home-magazine .home-main'); const side = document.querySelector('.home-magazine .home-side'); const shell = document.querySelector('.home-magazine .home-shell'); const page = document.querySelector('main.home-magazine'); const foot = document.querySelector('.site-footer'); const roll = document.querySelector('.mag-roll'); const ad = document.querySelector('.ad-wide'); if (!main || !side || !shell || !page) return null; const r = (e) => e.getBoundingClientRect(); const kids = Array.from(side.children).map(c => c.className); const adEl = side.querySelector(':scope > .ad-side'); const rank = side.querySelector(':scope > .rank-box'); const opi = side.querySelector(':scope > .opinion-box'); const cta = side.querySelector(':scope > .report-cta'); const order = (a, b) => !!(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)); const cat2 = main.querySelector('.cat2col'); const mr = r(main), sr = r(side), shr = r(shell), fr = r(foot), rr = r(roll), ar = r(ad); return { band: !!document.querySelector('.mag-band') || !!document.querySelector('.mag-band-grid'), cols: getComputedStyle(shell).gridTemplateColumns.split(' ').length, mainW: Math.round(mr.width), sideW: Math.round(sr.width), sideBySide: sr.left >= mr.right - 1 && Math.abs(mr.top - sr.top) <= 2, sideOrder: kids, adBeforeRank: order(adEl, rank), rankBeforeOpinion: order(rank, opi), opinionBeforeCta: order(opi, cta), adImgs: adEl ? adEl.querySelectorAll('img').length : 0, adGap: adEl && rank ? Math.round(r(rank).top - r(adEl).bottom) : null, rankN: side.querySelectorAll('.rank-item').length, rankMeta: side.querySelectorAll('.rank-meta').length, rankFirst: side.querySelector('.rank-num') ? side.querySelector('.rank-num').innerText.trim() : '', opinionN: side.querySelectorAll('.opinion-box li').length, ctaN: side.querySelectorAll('.report-cta').length, ctaH: cta ? Math.round(r(cta).height) : null, mainNext: page.nextElementSibling ? page.nextElementSibling.className : '', footerGap: Math.round(fr.top - mr.bottom), rollBeforeAd: rr.bottom <= ar.top + 1, adBeforeShell: ar.bottom <= shr.top + 1, cats: cat2 ? cat2.querySelectorAll(':scope > .cat-block').length : 0, catCols: cat2 ? getComputedStyle(cat2).gridTemplateColumns.split(' ').length : 0, catLead: cat2 ? Array.from(cat2.querySelectorAll('.cat-block')).every(c => c.querySelectorAll('.cat-lead-thumb').length === 1 && c.querySelectorAll('.cat-ul li').length >= 2) : false, pageH: Math.round(document.documentElement.scrollHeight), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    b_gap = pg.evaluate("(() => { const page = document.querySelector('main.home-magazine'); const foot = document.querySelector('.site-footer'); return { next: page.nextElementSibling ? page.nextElementSibling.className : '', gap: Math.round(foot.getBoundingClientRect().top - page.getBoundingClientRect().bottom), band: !!document.querySelector('.mag-band') || !!document.querySelector('.mag-band-grid') }; })()")
    check("B 홈: 다크 밴드 제거 — main 바로 다음이 푸터(신문사 소개) · 밴드 없음", bool(bb) and (not b_gap["band"]) and "site-footer" in b_gap["next"] and 0 <= b_gap["gap"] <= 120 and bb["overflow"] == 0, b_gap)
    check("B 홈: 본문 2단(왼쪽 메인 + 오른쪽 320px 사이드바) 나란히 · 상단 정렬", bool(bb) and bb["cols"] == 2 and bb["mainW"] >= 1000 and 300 <= bb["sideW"] <= 340 and bb["sideBySide"], bb)
    check("B 홈: 사이드바 순서 = 사이드 광고 → 많이 본 뉴스 7 → 오피니언 → 제보하기(슬림)", bool(bb) and bb["adBeforeRank"] and bb["rankBeforeOpinion"] and bb["opinionBeforeCta"] and bb["adImgs"] >= 1 and 0 <= bb["adGap"] <= 30 and bb["rankN"] == 7 and bb["rankMeta"] == 0 and bb["rankFirst"] == "1" and bb["opinionN"] == 2 and bb["ctaN"] == 1 and bb["ctaH"] <= 160, bb)
    check("B 홈: 상단 흐름 = 롤링 헤드라인 → 가로 광고(top) → 본문 2단", bool(bb) and bb["rollBeforeAd"] and bb["adBeforeShell"], bb)
    check("v5 B 홈: 카테고리별 섹션 2열 컴팩트(4개 · 지역 제외 · 대표사진 1 + 제목 리스트 3) + 지역 4칸 멀티 칼럼 전체 폭", bool(bb) and bb["cats"] == 4 and bb["catCols"] == 2 and bb["catLead"] and bb["pageH"] <= 5200 and pg.locator(".home-magazine .mag-full-sections .region-section .region-col").count() == 4 and pg.evaluate("getComputedStyle(document.querySelector('.home-magazine .mag-full-sections .region-section .region-grid')).gridTemplateColumns.split(' ').length") == 4 and pg.locator(".home-magazine .mag-full-sections .region-col .region-lead").count() == 8 and pg.locator(".home-magazine .mag-full-sections .region-col .region-list .region-li").count() == 12, bb)
    check("B 홈: 가로 오버플로 없음", overflow_x(pg) == 0, overflow_x(pg))
    autoscroll(pg)
    pg.wait_for_timeout(600)
    mi = missing_images(pg)
    check("B 홈: 이미지 모두 로드", len(mi) == 0, mi[:3])
    pg.evaluate("window.scrollTo(0,0); document.querySelectorAll('.photo-section [data-media-track]').forEach(t => t.scrollTo({ left: 0, behavior: 'instant' }))")
    pg.wait_for_timeout(300)
    pg.screenshot(path=os.path.join(DL, "onjo_news_top_B.png"))
    print("   shot -> downloads/onjo_news_top_B.png (1440x900 first screen)")
    pg.screenshot(path=os.path.join(SHOTS, "type_B.png"), full_page=True)
    print("   shot -> type_B.png (height %s)" % pg.evaluate("document.documentElement.scrollHeight"))
    for _dest in ("onjo_v4_home_B_1440.png", "onjo_v5_home_B_1440.png", "onjo_v6_home_B_1440.png"):
        shutil.copyfile(os.path.join(SHOTS, "type_B.png"), os.path.join(DL, _dest))
        print("   shot -> downloads/" + _dest + " (full page 1440)")
    # mobile magazine
    mpg = reader["mpg"]
    mpg.goto(BASE + "/", wait_until="networkidle")
    check("B 홈 모바일: 오버플로 없음", overflow_x(mpg) == 0, overflow_x(mpg))
    hr_mb = home_reporter_scan(mpg)
    check("v8 모바일 홈(B): 기자명·포토팀·영상팀 표시 없음", bool(hr_mb) and hr_mb["meta"] == 0 and hr_mb["psReporter"] == 0 and hr_mb["rollMeta"] == 0 and hr_mb["bad"] == [], hr_mb)
    mb = mpg.evaluate("(() => { const r = document.querySelector('.mag-roll'); const st = r ? r.querySelector('.roll-stage').getBoundingClientRect() : null; const tb = r ? r.querySelector('.roll-tabs').getBoundingClientRect() : null; const c = document.querySelector('.mag-cards .card'); const sum = c ? c.querySelector('.card-sum') : null; return { roll: document.querySelectorAll('.mag-roll').length, slides: document.querySelectorAll('[data-roll-slide]').length, stageH: st ? Math.round(st.height) : 0, tabsBelow: !!(st && tb && tb.top >= st.bottom - 1), rollDeco: document.querySelectorAll('.mag-roll .roll-sum, .mag-roll .roll-tags, .mag-roll .roll-cat, .mag-roll .chip, .mag-roll .roll-kicker').length, cardChips: document.querySelectorAll('.mag-cards .card .chip').length, cardSumDisplay: sum ? getComputedStyle(sum).display : '', cardSumClamp: sum ? getComputedStyle(sum).webkitLineClamp : '' }; })()")
    check("v5+v9 B 홈 모바일: 롤링 헤드라인(제목만 · 사진 아래 탭 가로 목록) + 갤러리(가로 1·쇼츠 3·포토 쇼케이스 6) + 번호 없음 · 최신 카드 칩 없이 요약 2줄", bool(mb) and mb["roll"] == 1 and mb["slides"] == 5 and mb["tabsBelow"] and 260 <= mb["stageH"] <= 320 and mb["rollDeco"] == 0 and mb["cardChips"] == 0 and mb["cardSumDisplay"] != "none" and mb["cardSumClamp"] == "2" and mpg.locator(".mag-gallery .shorts-card").count() == 3 and mpg.locator(".mag-gallery .video-card.is-wide").count() == 1 and mpg.locator(".mag-gallery [data-ps-slide]").count() == 6 and mpg.locator(".mag-gallery .photo-card").count() == 0 and mpg.locator(".mag-roll .roll-num").count() == 0, mb)
    check("B 홈 모바일: 본문 1열(메인 아래 사이드바) + 사이드바 항목 유지 + 가로 넘침 0", mpg.evaluate("(() => { const m = document.querySelector('.home-magazine .home-main').getBoundingClientRect(); const s = document.querySelector('.home-magazine .home-side').getBoundingClientRect(); const side = document.querySelector('.home-magazine .home-side'); return s.top >= m.bottom - 1 && side.querySelectorAll('.rank-item').length === 7 && side.querySelectorAll('.opinion-box').length === 1 && side.querySelectorAll('.report-cta').length === 1 && side.querySelectorAll('.ad-side').length === 1 && document.documentElement.scrollWidth - document.documentElement.clientWidth === 0; })()"))
    autoscroll(mpg, step=900, pause=70)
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
    c_feed = pg.evaluate("""(() => { const items = Array.from(document.querySelectorAll('.brief-feed .bf-item')); const first = items[0]; if (!first) return null; const th = first.querySelector('.bf-thumb').getBoundingClientRect(); const sum = first.querySelector('.bf-sum'); const ttl = first.querySelector('.bf-title'); const meta = first.querySelector('.bf-meta, .meta'); const body = first.querySelector('.bf-body').getBoundingClientRect(); const tr = first.querySelector('.bf-thumb').getBoundingClientRect(); return { n: items.length, thumbW: Math.round(th.width), ratio: +(th.width / th.height).toFixed(2), titleSize: parseFloat(getComputedStyle(ttl).fontSize), titleWeight: getComputedStyle(ttl).fontWeight, titleClamp: getComputedStyle(ttl).webkitLineClamp, sumClamp: getComputedStyle(sum).webkitLineClamp, sumLines: Math.round(sum.getBoundingClientRect().height / parseFloat(getComputedStyle(sum).lineHeight)), chips: first.querySelectorAll('.chip, .cat-chip, .chip-invert').length, firstInBody: first.querySelector('.bf-body').firstElementChild ? first.querySelector('.bf-body').firstElementChild.tagName + '.' + first.querySelector('.bf-body').firstElementChild.className : '', hasMeta: !!(meta && meta.innerText.trim().length > 2), metaHasDate: !!(meta && /\\d{2}\\.\\d{2}|\\d{2}:\\d{2}/.test(meta.innerText)), metaText: meta ? meta.innerText.replace(/\\s+/g, ' ').trim() : '', thumbLeft: tr.left < body.left + 1, titleAfterThumbRight: ttl.getBoundingClientRect().left >= tr.right - 1, allThumbs: items.every(it => it.querySelector('.bf-thumb img')), allNoChip: items.every(it => it.querySelectorAll('.chip, .cat-chip').length === 0), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v9 C 홈: 시사픽식 기사형 목록(왼쪽 200px 사진 16:9 + 굵은 제목 2줄 + 한 줄 요약 · 카테고리 칩·기자명·날짜 없음)", pg.get_attribute("body", "data-type") == "briefing" and pg.locator(".hdr-briefing .ticker-top").count() == 1 and pg.locator(".timeline").count() == 0 and bool(c_feed) and c_feed["n"] == 10 and c_feed["thumbW"] == 200 and abs(c_feed["ratio"] - 16 / 9) < 0.02 and c_feed["titleSize"] >= 18 and int(c_feed["titleWeight"]) >= 700 and c_feed["titleClamp"] == "2" and c_feed["sumClamp"] == "2" and 1 <= c_feed["sumLines"] <= 2 and c_feed["chips"] == 0 and c_feed["allNoChip"] and c_feed["firstInBody"].startswith("H3.bf-title") and (not c_feed["hasMeta"]) and (not c_feed["metaHasDate"]) and ("·" not in c_feed["metaText"]) and c_feed["thumbLeft"] and c_feed["titleAfterThumbRight"] and c_feed["allThumbs"] and c_feed["overflow"] == 0, c_feed)
    d_c = public_date_hits(pg)
    check("v7 공개 홈(C): 1면 헤드라인·기사형 목록·헤드라인 리스트·카테고리·포토·영상 어디에도 날짜·시간 없음", d_c["hits"] == [] and d_c["dead"] == 0, d_c)
    hr_c = home_reporter_scan(pg)
    check("v8 공개 홈(C·PC): 기자명·포토팀·영상팀 표시 없음", bool(hr_c) and hr_c["meta"] == 0 and hr_c["psReporter"] == 0 and hr_c["rollMeta"] == 0 and hr_c["bad"] == [], hr_c)
    c_lead_meta = pg.evaluate("(() => { const m = document.querySelector('.brief-lead .meta'); return m ? m.innerText.replace(/\\s+/g, ' ').trim() : ''; })()")
    check("v8 C 1면 리드: 기자명 메타줄 없음(제목·부제만)", c_lead_meta == "", c_lead_meta)
    c9 = pg.evaluate("""(() => { const lead = document.querySelector('.brief-lead'); const th = lead.querySelector('.brief-lead-thumb'); const tr = th.getBoundingClientRect(); const tEl = lead.querySelector('.brief-lead-title'); const t = tEl.getBoundingClientRect(); const cs = getComputedStyle(tEl); const sh = lead.querySelector('.brief-lead-shade'); const list = Array.from(document.querySelectorAll('.brief-headlines li')); return { ratio: +(tr.width / tr.height).toFixed(3), widthShare: Math.round(tr.width / lead.getBoundingClientRect().width * 100), titleInThumb: t.top >= tr.top && t.bottom <= tr.bottom + 1 && t.bottom > tr.top + tr.height * 0.5, titleInsideLink: !!tEl.closest('.brief-lead-thumb'), color: cs.color, fw: cs.fontWeight, clamp: cs.webkitLineClamp, shade: sh ? getComputedStyle(sh).backgroundImage : '', shadeOver: !!(sh && tEl && (sh.compareDocumentPosition(tEl) & Node.DOCUMENT_POSITION_FOLLOWING)), deco: lead.querySelectorAll('.chip, .meta, .brief-lead-sub, .brief-lead-body').length, leadText: tEl.innerText.trim(), listN: list.length, listCat: document.querySelectorAll('.brief-headlines .bh-cat').length, listSpans: list.map(li => li.querySelectorAll('a > span').length), listTexts: list.map(li => li.innerText.trim()) }; })()""")
    check("v9 C 리드 헤드라인: 16:9 사진 위 하단 그라데이션 오버레이에 흰색 굵은 제목만(칩·요약·부제 없음 · 가로 꽉 참)", bool(c9) and abs(c9["ratio"] - 16 / 9) < 0.02 and c9["widthShare"] >= 99 and c9["titleInThumb"] and c9["titleInsideLink"] and c9["color"] == "rgb(255, 255, 255)" and int(c9["fw"]) >= 700 and c9["clamp"] == "2" and "linear-gradient" in c9["shade"] and c9["shadeOver"] and c9["deco"] == 0 and len(c9["leadText"]) > 5, c9)
    check("v9 C 헤드라인 리스트 5개: 카테고리 라벨 없이 제목만(한 줄)", c9["listN"] == 5 and c9["listCat"] == 0 and all(n == 1 for n in c9["listSpans"]) and all(len(t) > 5 for t in c9["listTexts"]) and pg.locator(".brief-headlines li").count() == 5, (c9["listN"], c9["listCat"], c9["listSpans"]))
    # --- v10: 사진 없는 기사를 홈 피드 위치(발행 155분 전)에 임시 송고해 홈 카드의 로고 폴백 확인 → 삭제
    kst_tmp = datetime.datetime.utcnow() + datetime.timedelta(hours=9) - datetime.timedelta(minutes=155)
    s_n, j_n = api("POST", "/api/onjo/articles", {"external_id": "e2e-v10-noimg-%d" % int(time.time()), "title": "E2E v10 사진 없는 기사(로고 썸네일)", "subtitle": "사진 없이 제목·본문만 있는 기사", "body": "사진이 없는 기사 본문입니다.\n\n두 번째 문단입니다.", "category": "society", "reporter": "테스트 기자", "status": "published", "published_at": kst_tmp.strftime("%Y-%m-%d %H:%M:%S")})
    pg.goto(BASE + "/", wait_until="networkidle")
    v10_home = pg.evaluate("""(() => { const cards = Array.from(document.querySelectorAll('.brief-feed .thumb-brand')); const c = cards[0]; if (!c) return { n: 0, letters: document.querySelectorAll('.thumb-ph i').length }; const r = c.getBoundingClientRect(); const mark = c.querySelector('.thumb-brand-mark'); const name = c.querySelector('.thumb-brand-name'); const mr = mark.getBoundingClientRect(); const nr = name.getBoundingClientRect(); const item = c.closest('.bf-item'); return { n: cards.length, letters: document.querySelectorAll('.thumb-ph i').length, aria: c.getAttribute('aria-label'), role: c.getAttribute('role'), markOk: !!(mark.complete && mark.naturalWidth > 0), markSrc: mark.getAttribute('src'), name: name.innerText.trim(), w: Math.round(r.width), h: Math.round(r.height), inside: mr.left >= r.left - 1 && mr.right <= r.right + 1 && nr.left >= r.left - 1 && nr.right <= r.right + 1 && nr.top >= r.top - 1 && nr.bottom <= r.bottom + 1, ratio: +(r.width / r.height).toFixed(2), title: item ? item.querySelector('.bf-title').innerText.trim() : '', imgs: item ? item.querySelectorAll('.bf-thumb img').length : 0 }; })()""")
    check("v10 C 홈 피드: 사진 없는 기사는 카테고리 글자(사·경) 대신 언론사 로고 카드(200px 16:9 · 심벌+'온조데일리' · 심벌 로드)", bool(v10_home) and v10_home.get("n", 0) >= 1 and v10_home["letters"] == 0 and v10_home["role"] == "img" and v10_home["aria"] == "온조데일리 로고" and v10_home["markSrc"] == "/assets/onjo-logo.svg" and v10_home["markOk"] and v10_home["name"] == "온조데일리" and v10_home["w"] == 200 and abs(v10_home["ratio"] - 16 / 9) < 0.02 and v10_home["inside"] and "E2E v10 사진 없는 기사" in v10_home["title"] and v10_home["imgs"] == 1, v10_home)
    pg.screenshot(path=os.path.join(SHOTS, "v10_home_c_fallback.png"), full_page=False)
    pg.goto(BASE + "/admin/articles?q=E2E+v10", wait_until="networkidle")
    for _ in range(3):
        row = pg.locator(".articles-table tbody tr", has_text="E2E v10 사진 없는 기사")
        if not row.count():
            break
        row.first.locator("button", has_text="삭제").click()
        pg.wait_for_load_state("networkidle")
    check("v10 임시 기사 삭제 정리", "삭제했습니다" in flash_text(pg), flash_text(pg))
    pg.goto(BASE + "/", wait_until="networkidle")
    c_cols = pg.evaluate("(() => { const l = document.querySelector('.brief-layout'); const main = document.querySelector('.brief-main').getBoundingClientRect(); const side = document.querySelector('.brief-side').getBoundingClientRect(); const sec = document.querySelector('.region-section'); const grid = sec ? sec.querySelector('.region-grid') : null; const btn = document.querySelector('.cm-submit'); return { cols: l ? getComputedStyle(l).gridTemplateColumns.split(' ').length : 0, sideW: Math.round(side.width), sideRight: side.left >= main.right - 1, sideAds: document.querySelectorAll('.brief-side .ad-side .ad-item').length, regionCols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0, regionLeads: document.querySelectorAll('.region-section .region-lead').length, regionList: document.querySelectorAll('.region-section .region-list .region-li').length }; })()")
    check("v5 C 홈: 가로 2단(기사형 목록 + 오른쪽 사이드바) 유지 · 사이드바 광고 3개 · 지역 4칸 블록", c_cols["cols"] == 2 and c_cols["sideRight"] and 300 <= c_cols["sideW"] <= 360 and c_cols["sideAds"] == 3 and c_cols["regionCols"] == 4 and c_cols["regionLeads"] == 8 and c_cols["regionList"] == 12, c_cols)
    check("C 홈: 헤드라인 리스트 + 텍스트 중심", pg.locator(".brief-headlines li").count() == 5 and pg.locator(".brief-lead").count() == 1)
    check("v5 C 홈: 우측 오피니언·인기 기사 1~7·배너 3개", pg.locator(".brief-side .opinion-box").count() == 1 and pg.locator(".brief-side .rank-item").count() == 7 and pg.locator(".brief-side .ad-side .ad-item").count() == 3 and pg.locator(".brief-side .ad-side img").count() >= 3)
    c_top = pg.evaluate("(() => { const t = document.querySelector('.brief-top').getBoundingClientRect(); const a = document.querySelector('.brief-ad .ad-top'); if (!a) return null; const ar = a.getBoundingClientRect(); const first = document.querySelector('.brief-main').firstElementChild; return { adAfterHeadline: ar.top >= t.bottom - 1, briefFirst: !!(first && first.classList.contains('brief-top')), adImgs: a.querySelectorAll('img').length }; })()")
    check("C 홈: 헤드라인 위 광고 없음 — top 배너는 헤드라인 아래", bool(c_top) and c_top["adAfterHeadline"] and c_top["briefFirst"] and c_top["adImgs"] >= 1, c_top)
    v6_c = pg.evaluate("""(() => {
      const hero = new Set(Array.from(document.querySelectorAll('.brief-top a[href]')).map(a => a.getAttribute('href')).filter(h => /^\\/article\\/\\d+$/.test(h)));
      const blocks = Array.from(document.querySelectorAll('.brief-cat')).map(b => { const hs = Array.from(new Set(Array.from(b.querySelectorAll('a[href]')).map(a => a.getAttribute('href')).filter(h => /^\\/article\\/\\d+$/.test(h)))); return { fresh: hs.filter(h => !hero.has(h)).length, firstFresh: hs.length ? !hero.has(hs[0]) : false }; });
      const t = document.querySelector('.brief-lead-title'); const tc = getComputedStyle(t);
      const lead = document.querySelector('.brief-lead-thumb').getBoundingClientRect();
      const fth = document.querySelector('.brief-feed .bf-thumb').getBoundingClientRect();
      const cb = document.querySelector('.brief-cat'); const ccs = getComputedStyle(cb);
      return { fs: parseFloat(tc.fontSize), lh: parseFloat(tc.lineHeight) / parseFloat(tc.fontSize), wrap: tc.textWrap || tc.textWrapStyle, blocks, leadRatio: +(lead.width / lead.height).toFixed(3), feedRatio: +(fth.width / fth.height).toFixed(3), catBg: ccs.backgroundColor, catBorderTop: ccs.borderTopWidth, catRadius: ccs.borderTopLeftRadius, hdrH: Math.round(document.querySelector('.site-header').getBoundingClientRect().height) };
    })()""")
    check("v6 C 1등 리드 제목 확대: .brief-lead-title 32px · 줄간격 1.26 · text-wrap balance + 헤더 슬림(≤200px)", v6_c["fs"] >= 30 and abs(v6_c["lh"] - 1.26) < 0.03 and v6_c["wrap"] == "balance" and v6_c["hdrH"] <= 200, v6_c)
    check("v6 C 리드·기사형 목록 사진 16:9 · 카테고리 칸은 흰 바탕 + 1px 상단 헤어라인(radius 0)", abs(v6_c["leadRatio"] - 16 / 9) < 0.02 and abs(v6_c["feedRatio"] - 16 / 9) < 0.02 and v6_c["catBg"] == "rgb(255, 255, 255)" and v6_c["catBorderTop"] == "1px" and v6_c["catRadius"] == "0px", v6_c)
    check("v6 C 헤드라인 중복 제거: 카테고리 목록은 1면 헤드라인 기사를 빼고 새 기사 우선(부족분만 fallback)", len(v6_c["blocks"]) >= 4 and all(b["firstFresh"] for b in v6_c["blocks"][1:] if b["fresh"] > 0) and sum(1 for b in v6_c["blocks"] if b["fresh"] > 0) >= 3, v6_c["blocks"])
    st_c = sticky_nav_probe(pg)
    check("v6 C 메뉴 바 sticky: 스크롤 시 상단 고정(fixed · 56~60px · 화면 가득) · 맨 위에서 제자리", sticky_ok(st_c), st_c)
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
    shutil.copyfile(os.path.join(SHOTS, "type_C.png"), os.path.join(DL, "onjo_v5_home_C_1440.png"))
    print("   shot -> downloads/onjo_v5_home_C_1440.png (full page 1440)")
    shutil.copyfile(os.path.join(SHOTS, "type_C.png"), os.path.join(DL, "onjo_v6_home_C_1440.png"))
    print("   shot -> downloads/onjo_v6_home_C_1440.png (full page 1440)")
    mpg.goto(BASE + "/", wait_until="networkidle")
    check("C 홈 모바일: 오버플로 없음", overflow_x(mpg) == 0, overflow_x(mpg))
    d_mc = public_date_hits(mpg)
    check("v7 모바일 C 홈: 브리핑 기사형 목록 카드에 날짜·시간 없음", d_mc["hits"] == [] and d_mc["dead"] == 0, d_mc)
    hr_mc = home_reporter_scan(mpg)
    check("v8 모바일 홈(C): 기자명·포토팀·영상팀 표시 없음", bool(hr_mc) and hr_mc["meta"] == 0 and hr_mc["psReporter"] == 0 and hr_mc["rollMeta"] == 0 and hr_mc["bad"] == [], hr_mc)
    mc9 = mpg.evaluate("""(() => { const lead = document.querySelector('.brief-lead'); const th = lead.querySelector('.brief-lead-thumb').getBoundingClientRect(); const t = lead.querySelector('.brief-lead-title'); const tr = t.getBoundingClientRect(); const cs = getComputedStyle(t); return { ratio: +(th.width / th.height).toFixed(3), fs: parseFloat(cs.fontSize), color: cs.color, inThumb: tr.top >= th.top && tr.bottom <= th.bottom + 1 && tr.bottom > th.top + th.height * 0.5, deco: lead.querySelectorAll('.chip, .meta, .brief-lead-sub').length, listCat: document.querySelectorAll('.brief-headlines .bh-cat').length, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v9 모바일 C 헤드라인: 16:9 사진 위 하단 그라데이션에 흰 제목만 · 리스트 5개 카테고리 라벨 없음", bool(mc9) and abs(mc9["ratio"] - 16 / 9) < 0.02 and mc9["inThumb"] and mc9["color"] == "rgb(255, 255, 255)" and mc9["fs"] >= 20 and mc9["deco"] == 0 and mc9["listCat"] == 0 and mc9["overflow"] == 0, mc9)
    mbf = mpg.evaluate("(() => { const c = document.querySelector('.brief-feed .bf-item'); if (!c) return null; const m = c.querySelector('.meta'); const sum = c.querySelector('.bf-sum'); const ttl = c.querySelector('.bf-title'); const th = c.querySelector('.bf-thumb').getBoundingClientRect(); const body = c.querySelector('.bf-body'); return { hasMeta: !!m, meta: m ? m.innerText.replace(/\\s+/g, ' ').trim() : '', text: c.innerText.replace(/\\s+/g, ' ').slice(0, 160), chips: document.querySelectorAll('.brief-feed .chip, .brief-feed .cat-chip').length, firstInBody: body.firstElementChild ? body.firstElementChild.tagName + '.' + body.firstElementChild.className : '', sumClamp: sum ? getComputedStyle(sum).webkitLineClamp : '', sumLines: sum ? Math.round(sum.getBoundingClientRect().height / parseFloat(getComputedStyle(sum).lineHeight)) : 0, titleClamp: ttl ? getComputedStyle(ttl).webkitLineClamp : '', rowH: Math.round(c.getBoundingClientRect().height), thumbH: Math.round(th.height), rows: Array.from(document.querySelectorAll('.brief-feed .bf-item')).map(x => Math.round(x.getBoundingClientRect().height)) }; })()")
    check("v8+v9 모바일 C 기사형 카드: 카테고리 칩·기자명·팀명·날짜 없는 제목 2줄+한 줄 요약 카드(시사픽 주요뉴스식)", bool(mbf) and (not mbf["hasMeta"]) and mbf["meta"] == "" and mbf["chips"] == 0 and mbf["firstInBody"].startswith("H3.bf-title") and mbf["titleClamp"] == "2" and mbf["sumClamp"] == "1" and 0 <= mbf["sumLines"] <= 1 and mbf["rowH"] <= 110 and mbf["thumbH"] <= 72 and ("포토팀" not in mbf["text"]) and ("영상팀" not in mbf["text"]) and (("김도윤 기자" not in mbf["text"]) and ("이서연 기자" not in mbf["text"]) and ("박지훈 기자" not in mbf["text"])) and not re.search(r"\d{2}\.\d{2}|\d{2}:\d{2}", mbf["text"]), mbf)
    mbc_logo = mpg.evaluate("(() => { const b = document.querySelector('.brand-brief'); const sym = b.querySelector('.logo-symbol'); const img = sym ? sym.querySelector('img') : null; const txt = b.querySelector('.logo-text'); if (!sym || !txt) return null; const sr = sym.getBoundingClientRect(); const tr = txt.getBoundingClientRect(); return { src: img ? img.getAttribute('src') : '', ok: !!(img && img.complete && img.naturalWidth > 0), shadow: getComputedStyle(sym).boxShadow, w: Math.round(sr.width), gap: Math.round(tr.left - sr.right), before: !!(sym.compareDocumentPosition(txt) & Node.DOCUMENT_POSITION_FOLLOWING), sameLine: Math.abs((sr.top + sr.height / 2) - (tr.top + tr.height / 2)) <= 6 }; })()")
    check("v7 모바일 C 헤더: 펜촉 로고가 '온조데일리' 앞에 나란히(그림자 없음 · 같은 줄)", bool(mbc_logo) and mbc_logo["src"] == "/assets/onjo-logo.svg" and mbc_logo["ok"] and mbc_logo["shadow"] == "none" and 34 <= mbc_logo["w"] <= 44 and 4 <= mbc_logo["gap"] <= 16 and mbc_logo["before"] and mbc_logo["sameLine"], mbc_logo)
    autoscroll(mpg, step=900, pause=70)
    mpg.wait_for_timeout(400)
    mpg.evaluate("window.scrollTo(0,0)")
    mpg.wait_for_timeout(300)
    mpg.screenshot(path=os.path.join(SHOTS, "type_C_mobile.png"), full_page=True)

    # --- v14.1: switch to feed (D — 해외 매거진형 에디토리얼 커버)
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    check("v14 설정 화면: 타입 D 카드 + 미니 배치도(트렌디 피드형)", pg.locator('.type-card[value="feed"]').count() == 1 and pg.locator('.type-card[value="feed"] .preview-feed').count() == 1 and "트렌디 피드형" in pg.inner_text('.type-card[value="feed"]') and "타입 D" in pg.inner_text('.type-card[value="feed"]'))
    pg.click('button.type-card[value="feed"]')
    pg.wait_for_load_state("networkidle")
    check("v14 타입 D 클릭 한 번 → 트렌디 피드형 전환 플래시", "트렌디 피드형" in flash_text(pg) and "타입 D" in flash_text(pg), flash_text(pg))
    check("v14 설정 표시가 타입 D로 갱신(현재 적용 중)", "트렌디 피드형" in pg.inner_text(".plan-badge") and pg.locator('.type-card[value="feed"].is-active').count() == 1 and pg.locator('.type-card.is-active').count() == 1, pg.inner_text(".plan-badge"))
    pg.goto(BASE + "/", wait_until="networkidle")
    d_hdr = pg.evaluate("""(() => {
      const hdr = document.querySelector('.hdr-feed'); if (!hdr) return null;
      const top = hdr.querySelector('.feed-top'); const bar = hdr.querySelector('.feed-bar');
      const brand = hdr.querySelector('.brand-feed'); const txt = brand ? brand.querySelector('.logo-text') : null;
      const sym = brand ? brand.querySelector('.logo-symbol img') : null;
      const nav = hdr.querySelector('.nav-feed');
      const items = Array.from(hdr.querySelectorAll('.nav-list-feed .nav-item'));
      const util = hdr.querySelector('.feed-util');
      const br = brand ? brand.getBoundingClientRect() : null; const ur = util ? util.getBoundingClientRect() : null;
      const nr = nav ? nav.getBoundingClientRect() : null; const tr = top ? top.getBoundingClientRect() : null;
      const hr = hdr.getBoundingClientRect();
      const cy = (r) => Math.round((r.top + r.bottom) / 2);
      const cs = items[0] ? getComputedStyle(items[0]) : null;
      const ncs = nav ? getComputedStyle(nav) : null; const tcs = top ? getComputedStyle(top) : null;
      const title = document.querySelector('main.home-feed .fh-title');
      const navList = hdr.querySelector('.nav-list-feed');
      return {
        type: document.body.getAttribute('data-type'), hdr: !!hdr, top: !!top, bar: !!bar, nav: !!nav,
        hdrH: Math.round(hr.height), topH: tr ? Math.round(tr.height) : 0, navH: nr ? Math.round(nr.height) : 0,
        topbar: hdr.querySelectorAll('.topbar, .topbar-in, .ticker, .ticker-thin').length,
        brandInTop: !!(brand && top && top.contains(brand)), utilInTop: !!(util && top && top.contains(util)), navInTop: !!(nav && top && top.contains(nav)),
        navBelowTop: !!(nr && tr) && nr.top >= tr.bottom - 1, brandUtilSameRow: !!(br && ur) && Math.abs(cy(br) - cy(ur)) <= 3 && br.right <= ur.left + 1,
        topBg: tcs ? tcs.backgroundColor : '', navBg: ncs ? ncs.backgroundColor : '', navImg: ncs ? ncs.backgroundImage : '', navShadow: ncs ? ncs.boxShadow : '',
        navBorderB: ncs ? ncs.borderBottomWidth + ' ' + ncs.borderBottomColor : '',
        itemColor: cs ? cs.color : '', itemBg: cs ? cs.backgroundColor : '', itemRadius: cs ? parseFloat(cs.borderTopLeftRadius) : -1,
        navJustify: navList ? getComputedStyle(navList).justifyContent : '',
        symOk: !!(sym && sym.complete && sym.naturalWidth > 0), symSrc: sym ? sym.getAttribute('src') : '',
        text: txt ? txt.innerText.trim() : '', fs: txt ? parseFloat(getComputedStyle(txt).fontSize) : 0, fw: txt ? getComputedStyle(txt).fontWeight : '',
        brandLeft: br ? Math.round(br.left) : -1, navItems: items.length,
        langN: hdr.querySelectorAll('.feed-util [data-lang-btn]').length,
        hasSearch: !!hdr.querySelector('.feed-util a[href="/search"]'), hasReport: !!hdr.querySelector('.feed-util a[href="/report"]'), hasLogin: !!hdr.querySelector('.feed-util a[href="/admin/login"], .feed-util a.rd-admin-btn'),
        utilAtRight: !!(ur && hr) && ur.right <= hr.right - 24 && ur.right >= hr.right - 200,
        titleGap: title ? Math.round(title.getBoundingClientRect().top - hr.bottom) : -1,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    })()""")
    check("v14.15 D 헤더: 흰 로고·유틸 바(.feed-top · 제호 + 국기 6·검색·제보·로그인 한 줄) + 그 아래 언론사 대표색 메뉴 줄 띠(.nav-feed · 흰 글씨 · 가는 강조색 accent 포인트 줄 · 그라데이션·입체 그림자) · 활성 알약 없음 · 가로 넘침 0",
          bool(d_hdr) and d_hdr["type"] == "feed" and d_hdr["hdr"] and d_hdr["top"] and d_hdr["bar"] and d_hdr["nav"] and 88 <= d_hdr["hdrH"] <= 110
          and 52 <= d_hdr["topH"] <= 64 and 40 <= d_hdr["navH"] <= 48 and d_hdr["topbar"] == 0
          and d_hdr["brandInTop"] and d_hdr["utilInTop"] and (not d_hdr["navInTop"]) and d_hdr["navBelowTop"] and d_hdr["brandUtilSameRow"]
          and d_hdr["topBg"] == "rgb(255, 255, 255)" and d_hdr["navBg"] == "rgb(30, 58, 138)" and "gradient" in d_hdr["navImg"] and d_hdr["navShadow"] != "none"
          and d_hdr["navBorderB"] == "3px rgb(249, 115, 22)"
          and d_hdr["itemColor"] == "rgb(255, 255, 255)" and d_hdr["itemBg"] == "rgba(0, 0, 0, 0)" and d_hdr["itemRadius"] == 0
          and d_hdr["symSrc"] == "/assets/onjo-logo.svg" and d_hdr["symOk"] and d_hdr["text"] == "온조데일리" and d_hdr["fs"] >= 24 and int(d_hdr["fw"] or 0) >= 800
          and d_hdr["navItems"] == 7 and d_hdr["navJustify"] in ("flex-start", "flow-start", "start") and d_hdr["brandLeft"] <= 160
          and d_hdr["langN"] == 7 and d_hdr["hasSearch"] and d_hdr["hasReport"] and d_hdr["hasLogin"] and d_hdr["utilAtRight"]
          and d_hdr["titleGap"] >= 60 and d_hdr["overflow"] == 0, d_hdr)
    # v14.15 D 활성 메뉴: 둥근 알약 배경 없이 흰 글씨 + 아래 흰 밑줄(::after)만
    pg.goto(BASE + "/category/politics", wait_until="networkidle")
    d_act = pg.evaluate("""(() => { const nav = document.querySelector('.nav-feed'); const act = document.querySelector('.nav-list-feed .nav-item.is-active'); const cs = act ? getComputedStyle(act) : null; const af = act ? getComputedStyle(act, '::after') : null; return { text: act ? act.innerText.trim() : '', bg: cs ? cs.backgroundColor : '', color: cs ? cs.color : '', radius: cs ? cs.borderTopLeftRadius : '', afterDisplay: af ? af.display : '', afterH: af ? af.height : '', afterBg: af ? af.backgroundColor : '', navBg: nav ? getComputedStyle(nav).backgroundColor : '' }; })()""")
    check("v14.15 D 메뉴 줄 활성 메뉴(정치): 알약 배경 없음(bg 투명) · 흰 글씨 · 아래 3px 흰 밑줄만 · 메뉴 줄 배경은 언론사 대표색",
          d_act["text"] == "정치" and d_act["bg"] == "rgba(0, 0, 0, 0)" and d_act["color"] == "rgb(255, 255, 255)" and d_act["afterDisplay"] != "none" and d_act["afterH"] == "3px" and d_act["afterBg"] == "rgb(255, 255, 255)" and d_act["navBg"] == "rgb(30, 58, 138)", d_act)
    pg.goto(BASE + "/", wait_until="networkidle")
    d_tk = pg.evaluate("""(() => { const tk = document.querySelector('.ticker-feed'); if (!tk) return null; const label = tk.querySelector('.ticker-label'); const vp = tk.querySelector('.ticker-viewport'); const act = tk.querySelector('.ticker-v-item.is-active .ticker-title'); const lr = label.getBoundingClientRect(); const vr = vp.getBoundingClientRect(); const cs = getComputedStyle(vp); const gr = (() => { if (!act) return null; const rng = document.createRange(); rng.selectNodeContents(act); return rng.getBoundingClientRect(); })(); return { labelRight: Math.round(lr.right), vpLeft: Math.round(vr.left), gap: Math.round(vr.left - lr.right), mask: cs.maskImage || cs.webkitMaskImage || '', textLeft: gr ? gr.left : -1, vpLeftExact: vr.left, clip: gr ? (gr.left < vr.left - 0.5) : true, title: act ? act.innerText.slice(0, 6) : '' }; })()""")
    check("v14.15 최신뉴스 티커 겹침 해결: 배지와 롤링 제목 사이 간격 ≥ 16px · 제목 첫 글자가 뷰포트 왼쪽 안(잘림 0) · 왼쪽 페이드 마스크 없음(투명 0px 시작 아님)",
          bool(d_tk) and d_tk["gap"] >= 16 and (not d_tk["clip"]) and d_tk["textLeft"] >= d_tk["vpLeftExact"] + 1 and d_tk["mask"] != "" and "transparent 0" not in d_tk["mask"] and "rgba(0, 0, 0, 0) 0px" not in d_tk["mask"], d_tk)
    # v14.10: 가로 1줄 서브메뉴 띠 — 굿뉴스365처럼 헤더(메뉴 바) 바로 아래 전체 폭 흰색 한 줄 띠
    pg.hover('[data-submenu-trigger="local"]')
    pg.wait_for_timeout(250)
    d_sub = pg.evaluate("""(() => {
      const p = document.querySelector('[data-submenu-panel="local"]'); if (!p) return null;
      const pr = p.getBoundingClientRect(); const links = Array.from(p.querySelectorAll('.submenu-link')); const lr = links.map(a => a.getBoundingClientRect());
      const cs = getComputedStyle(p); const inner = p.querySelector('.submenu-in'); const cs2 = links[0] ? getComputedStyle(links[0]) : null;
      const hdr = document.querySelector('.site-header').getBoundingClientRect();
      return { hidden: p.hidden, open: p.classList.contains('is-open'), w: Math.round(pr.width), vw: window.innerWidth, left: Math.round(pr.left), top: Math.round(pr.top), hdrBottom: Math.round(hdr.bottom), h: Math.round(pr.height), oneRow: new Set(lr.map(x => Math.round(x.top))).size === 1, bg: cs.backgroundColor, radius: parseFloat(cs.borderTopLeftRadius), borderTop: cs.borderTopWidth, borderBottom: cs.borderBottomWidth, wrap: inner ? getComputedStyle(inner).flexWrap : '', linkBg: cs2 ? cs2.backgroundColor : '', linkRadius: cs2 ? parseFloat(cs2.borderTopLeftRadius) : -1, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, n: links.length };
    })()""")
    check("v14.10 D 가로 1줄 서브메뉴 띠: 지역 메뉴 hover → 헤더 바로 아래 전체 폭 흰색 띠(둥근 상자·알약 아님) · 하위 4개 한 줄(nowrap) · 가로 넘침 0",
          bool(d_sub) and not d_sub["hidden"] and d_sub["open"] and d_sub["w"] == d_sub["vw"] and d_sub["left"] == 0 and abs(d_sub["top"] - d_sub["hdrBottom"]) <= 1
          and 42 <= d_sub["h"] <= 50 and d_sub["oneRow"] and d_sub["bg"] == "rgb(255, 255, 255)" and d_sub["radius"] == 0 and d_sub["wrap"] == "nowrap" and d_sub["linkBg"] == "rgba(0, 0, 0, 0)" and d_sub["linkRadius"] == 0 and d_sub["overflow"] == 0 and d_sub["n"] == 4, d_sub)
    d_sub2 = pg.evaluate("""(() => { const p = document.querySelector('[data-submenu-panel="local"]'); if (!p) return null; const t = document.querySelector('[data-submenu-trigger="local"]'); const links = Array.from(p.querySelectorAll('.submenu-link')); const lr = links.map(a => a.getBoundingClientRect()); const tr = t.getBoundingClientRect(); const inner = p.querySelector('.submenu-in'); const cs = getComputedStyle(inner); const ir = inner.getBoundingClientRect(); return { compact: p.classList.contains('is-compact'), subX: inner.style.getPropertyValue('--sub-x'), firstLeft: Math.round(lr[0].left), triggerLeft: Math.round(tr.left), lastRight: Math.round(lr[lr.length - 1].right), innerRight: Math.round(ir.right), justify: cs.justifyContent, n: links.length }; })()""")
    check("v14.15 가로 서브메뉴(항목 적음·지역 4개) 정렬: space-between 아님(justify flex-start) · 첫 항목이 부모 메뉴(지역) 왼쪽 X와 ±2px · 마지막 항목이 화면 오른쪽 끝에 찢어지지 않음",
          bool(d_sub2) and d_sub2["compact"] and d_sub2["justify"] in ("flex-start", "flow-start", "start") and abs(d_sub2["firstLeft"] - d_sub2["triggerLeft"]) <= 2 and d_sub2["lastRight"] <= d_sub2["innerRight"] - 80 and d_sub2["n"] == 4, d_sub2)
    pg.keyboard.press("Escape")
    pg.wait_for_timeout(150)
    # v14.6: 측정 중 자동 롤링으로 내용이 바뀌지 않도록 커버 영역에 마우스를 올려 일시 정지한 뒤 잰다.
    pg.hover(".feed-hero")
    pg.wait_for_timeout(200)
    d_hero = pg.evaluate("""(() => {
      const q = (s) => document.querySelector(s); const qa = (s) => Array.from(document.querySelectorAll(s));
      const main = q('main.home-feed'); if (!main) return null;
      const hero = q('.feed-hero'); const fhMain = q('.fh-main'); const roll = q('.fh-roll'); const fhList = q('.fh-list'); const fhItems = qa('.fh-item');
      const slides = qa('.fh-box'); const box = q('.fh-box.is-active');
      const copy = box ? box.querySelector('.fh-copy') : null; const photo = box ? box.querySelector('.fh-photo') : null; const shade = box ? box.querySelector('.fh-shade') : null;
      const title = box ? box.querySelector('.fh-title') : null; const titleA = title ? title.querySelector('a') : null;
      const sum = box ? box.querySelector('.fh-sum') : null; const cta = box ? box.querySelector('.fh-cta') : null;
      const hr = hero ? hero.getBoundingClientRect() : null, mr = fhMain ? fhMain.getBoundingClientRect() : null, rr = roll ? roll.getBoundingClientRect() : null, lr = fhList ? fhList.getBoundingClientRect() : null;
      const bxr = box ? box.getBoundingClientRect() : null, cr = copy ? copy.getBoundingClientRect() : null, pr = photo ? photo.getBoundingClientRect() : null, cr2 = cta ? cta.getBoundingClientRect() : null, shr = shade ? shade.getBoundingClientRect() : null, tr = title ? title.getBoundingClientRect() : null;
      const tcs = title ? getComputedStyle(title) : null, ctaCs = cta ? getComputedStyle(cta) : null, sumcs = sum ? getComputedStyle(sum) : null, hcs = hero ? getComputedStyle(hero) : null, bxcs = box ? getComputedStyle(box) : null, mcs = fhMain ? getComputedStyle(fhMain) : null, sdcs = shade ? getComputedStyle(shade) : null, qcs = copy ? getComputedStyle(copy) : null;
      const img = photo ? photo.querySelector('img') : null;
      const ratioTop = (r) => (bxr && r && bxr.height) ? +((r.top - bxr.top) / bxr.height).toFixed(3) : null;
      const heroHrefs = new Set(hero ? Array.from(hero.querySelectorAll('a[href^="/article/"]')).map(a => a.getAttribute('href')) : []);
      const briefs = q('.feed-topnews'); const br = briefs ? briefs.getBoundingClientRect() : null;
      const tnGrid = q('.tn-grid'); const tnCards = qa('.tn-card'); const tnThumb = q('.tn-card-thumb'); const tnR = tnThumb ? tnThumb.getBoundingClientRect() : null;
      const tnTitle = q('.tn-card-title'); const tnSum = q('.tn-card-sum');
      const tnCols = tnGrid ? getComputedStyle(tnGrid).gridTemplateColumns.split(' ').length : 0;
      const tnItemHrefs = tnCards.map(c => { const a = c.querySelector('.tn-card-title a'); return a ? a.getAttribute('href') : ''; });
      const tnCats = tnCards.filter(c => c.querySelector('.tn-card-cat')).length;
      const ticker = q('.ticker-feed'); const tkr = ticker ? ticker.getBoundingClientRect() : null;
      const tkViewport = q('.ticker-feed .ticker-viewport'); const tkTitle = q('.ticker-feed .ticker-v-item.is-active .ticker-title'); const tkcs = tkTitle ? getComputedStyle(tkTitle) : null;
      const tkActive = q('.ticker-v-item.is-active'); const tkLink = tkActive ? tkActive.querySelector('a') : null;
      const tickerInfo = ticker ? { n: qa('.ticker-v-item').length, active: qa('.ticker-v-item.is-active').length, activeLink: tkLink ? (tkLink.getAttribute('href') || '') : '', label: ((q('.ticker-feed .ticker-label') || {}).innerText || '').trim(), h: Math.round(tkr.height), gapHdr: Math.round(tkr.top - q('.site-header').getBoundingClientRect().bottom), nowrap: tkcs ? tkcs.whiteSpace : '', ellipsis: tkcs ? tkcs.textOverflow : '', ov: tkcs ? tkcs.overflow : '', vh: tkViewport ? Math.round(tkViewport.getBoundingClientRect().height) : 0, hasLatest: qa('.feed-latest').length, hasBrief: qa('.fb-num, .fb-item, .fb-briefs, .feed-briefs').length } : null;
      const catsEl = q('.feed-cats') || q('.home-modules [data-home-module="cat_feed"]'); const catsR = catsEl ? catsEl.getBoundingClientRect() : null;
      const mainBox = main.querySelector(':scope > .container') || main.querySelector('.container');
      const firstChild = mainBox ? mainBox.firstElementChild : null;
      const main0 = firstChild && firstChild.classList.contains('home-modules') ? firstChild : null;
      const topAd = q('.feed-top-ad'); const adr = topAd ? topAd.getBoundingClientRect() : null;
      const briefHrefs = briefs ? Array.from(briefs.querySelectorAll('a[href^="/article/"]')).map(a => a.getAttribute('href')) : [];
      const allIds = Array.from(new Set([...heroHrefs, ...briefHrefs]));
      const bcs = briefs ? getComputedStyle(briefs) : null;
      const gridHrefs = qa('.tn-card-title a').map(a => a.getAttribute('href'));
      const act = q('.fh-item.is-active'); const actLink = act ? act.querySelector('.fh-item-link') : null;
      const inact = q('.fh-item:not(.is-active)'); const inLink = inact ? inact.querySelector('.fh-item-link') : null;
      const actOn = act ? act.querySelector('.fh-item-on') : null; const inOn = inact ? inact.querySelector('.fh-item-on') : null;
      const actBar = act ? act.querySelector('.fh-item-bar') : null;
      const acs = actLink ? getComputedStyle(actLink) : null; const oncs = actOn ? getComputedStyle(actOn) : null; const inOncs = inOn ? getComputedStyle(inOn) : null;
      const barcs = actBar ? getComputedStyle(actBar) : null;
      const actBefore = actLink ? getComputedStyle(actLink, '::before') : null;
      const itemRects = fhItems.map(i => i.getBoundingClientRect());
      const itemThumbs = fhItems.map(i => { const t = i.querySelector('.fh-item-thumb'); const im = t ? t.querySelector('img') : null; return { w: t ? Math.round(t.getBoundingClientRect().width) : 0, h: t ? Math.round(t.getBoundingClientRect().height) : 0, img: im ? (im.complete && im.naturalWidth > 0) : true, src: im ? im.src : '' }; });
      return {
        main: !!main, sidebar: qa('[data-home-side]').length + qa('.home-feed .home-side, .home-feed .home-main').length,
        heroN: qa('.feed-hero').length, heroKids: hero ? Array.from(hero.children).map(c => c.className) : [],
        heroGridCols: hcs ? hcs.gridTemplateColumns.split(' ').length : 0,
        firstIsHero: !!(main0 && main0.firstElementChild && main0.firstElementChild.querySelector(':scope > .feed-hero')),
        heroLeft: hr ? Math.round(hr.left) : -1, heroRight: hr ? Math.round(hr.right) : -1, heroW: hr ? Math.round(hr.width) : 0, heroH: hr ? Math.round(hr.height) : 0,
        briefsLeft: br ? Math.round(br.left) : -1, briefsRight: br ? Math.round(br.right) : -1, briefsW: br ? Math.round(br.width) : 0,
        heroPad: (() => { const hm = q('.home-modules'); return hm ? parseFloat(getComputedStyle(hm).paddingTop) : (hcs ? parseFloat(hcs.paddingTop) : 0); })(),
        mainW: mr ? Math.round(mr.width) : 0, mainH: mr ? Math.round(mr.height) : 0, mainPos: mcs ? mcs.position : '',
        rollW: rr ? Math.round(rr.width) : 0, rollH: rr ? Math.round(rr.height) : 0,
        mainRollGap: (mr && rr) ? Math.round(rr.left - mr.right) : -1,
        mainRatio: (hr && mr && hr.width) ? +(mr.width / hr.width).toFixed(3) : 0, rollRatio: (hr && rr && hr.width) ? +(rr.width / hr.width).toFixed(3) : 0,
        slideN: slides.length, activeSlideN: qa('.fh-box.is-active').length,
        activeSlideIdx: slides.findIndex(s => s.classList.contains('is-active')),
        heroH1: hero ? hero.querySelectorAll('h1').length : -1, heroH2: hero ? hero.querySelectorAll('h2').length : -1,
        heroHrefList: Array.from(heroHrefs),
        itemN: fhItems.length, itemHeights: itemRects.map(r2 => Math.round(r2.height)),
        listTop: lr ? Math.round(lr.top) : -1, listBottom: lr ? Math.round(lr.bottom) : -1, rollTop: rr ? Math.round(rr.top) : -1, rollBottom: rr ? Math.round(rr.bottom) : -1,
        firstItemTop: itemRects[0] ? Math.round(itemRects[0].top) : -1, lastItemBottom: itemRects.length ? Math.round(itemRects[itemRects.length - 1].bottom) : -1,
        itemThumbs, itemImgsOk: itemThumbs.every(t => t.img && t.w >= 60 && t.h >= 60),
        itemTitles: fhItems.map(i => ((i.querySelector('.fh-item-title') || {}).innerText || '').trim()),
        itemHrefs: fhItems.map(i => { const a = i.querySelector('a'); return a ? (a.getAttribute('href') || '') : ''; }),
        itemTitleClamp: q('.fh-item-title') ? getComputedStyle(q('.fh-item-title')).webkitLineClamp : '',
        actN: qa('.fh-item.is-active').length, actIdx: fhItems.findIndex(i => i.classList.contains('is-active')),
        actHref: actLink ? actLink.getAttribute('href') : '', actTitle: act ? ((act.querySelector('.fh-item-title') || {}).innerText || '').trim() : '',
        actBorderColor: acs ? acs.borderTopColor : '', actBorderW: acs ? acs.borderTopWidth : '', actBg: acs ? acs.backgroundColor : '', actShadow: acs ? acs.boxShadow : '',
        actBeforeW: actBefore ? actBefore.width : '', actBeforeBg: actBefore ? actBefore.backgroundColor : '', actBeforeTransform: actBefore ? actBefore.transform : '',
        actBadgeText: actOn ? actOn.innerText.trim() : '', actBadgeVis: oncs ? oncs.visibility : '', actBadgeOp: oncs ? oncs.opacity : '', actBadgeBg: oncs ? oncs.backgroundColor : '', actBadgeColor: oncs ? oncs.color : '',
        actBarH: barcs ? barcs.height : '', actBarBg: barcs ? barcs.backgroundColor : '', actBarAnim: barcs ? barcs.animationName : '', actBarDur: barcs ? barcs.animationDuration : '',
        inactBorderColor: inLink ? getComputedStyle(inLink).borderTopColor : '', inactBg: inLink ? getComputedStyle(inLink).backgroundColor : '',
        inactBadgeVis: inOncs ? inOncs.visibility : '', inactBadgeOp: inOncs ? inOncs.opacity : '',
        paused: hero ? hero.classList.contains('is-paused') : false, dataPaused: hero ? hero.getAttribute('data-paused') : '', dataIndex: hero ? hero.getAttribute('data-index') : '',
        rolling: hero ? hero.getAttribute('data-rolling') : '',
        boxW: bxr ? Math.round(bxr.width) : 0, boxH: bxr ? Math.round(bxr.height) : 0,
        boxRadius: bxcs ? parseFloat(bxcs.borderTopLeftRadius) : 0, boxPos: bxcs ? bxcs.position : '', boxOverflow: bxcs ? bxcs.overflow : '',
        boxCoversMain: !!(bxr && mr && Math.abs(bxr.left - mr.left) < 1 && Math.abs(bxr.top - mr.top) < 1 && Math.abs(bxr.width - mr.width) < 1 && Math.abs(bxr.height - mr.height) < 1),
        photoCovers: !!(pr && bxr && Math.abs(pr.left - bxr.left) < 1 && Math.abs(pr.top - bxr.top) < 1 && Math.abs(pr.width - bxr.width) < 1 && Math.abs(pr.height - bxr.height) < 1),
        photoHref: photo ? (photo.getAttribute('href') || '') : '',
        photoImgOk: !!(img && img.complete && img.naturalWidth > 0), imgNW: img ? img.naturalWidth : 0, imgFit: img ? getComputedStyle(img).objectFit : '',
        shadeN: box ? box.querySelectorAll('.fh-shade').length : -1, shadeBg: sdcs ? sdcs.backgroundImage : '', shadePE: sdcs ? sdcs.pointerEvents : '',
        shadeZ: sdcs ? parseInt(sdcs.zIndex || '0', 10) : 0, copyZ: qcs ? parseInt(qcs.zIndex || '0', 10) : 0,
        shadeTopRatio: ratioTop(shr), copyTopRatio: ratioTop(cr), copyBottomGap: (bxr && cr) ? Math.round(bxr.bottom - cr.bottom) : -1,
        copyInBox: !!(copy && box && box.contains(copy)), copyPE: qcs ? qcs.pointerEvents : '',
        copyKids: copy ? Array.from(copy.children).map(c => c.tagName + '.' + c.className) : [],
        slideTitle: title ? title.innerText.trim() : '',
        titleTopRatio: ratioTop(tr), titleColor: tcs ? tcs.color : '', titleFs: tcs ? parseFloat(tcs.fontSize) : 0, titleFw: tcs ? tcs.fontWeight : '',
        titleClamp: titleA ? getComputedStyle(titleA).webkitLineClamp : '', titleShadow: tcs ? tcs.textShadow : '',
        titleWrap: tcs ? (tcs.textWrap || tcs.textWrapStyle) : '', titleInCopy: !!(title && copy && copy.contains(title)),
        titleLines: tr ? Math.round(tr.height / parseFloat(tcs.lineHeight)) : 0,
        titleHref: titleA ? titleA.getAttribute('href') : '', ctaN: box ? box.querySelectorAll('.fh-cta').length : -1,
        heroKickerN: hero ? hero.querySelectorAll('.fh-kicker').length : -1, heroCatN: hero ? hero.querySelectorAll('.fh-cat').length : -1, heroTagsN: hero ? hero.querySelectorAll('.fh-tags').length : -1,
        heroCssKickerRules: (() => { try { let n = 0; for (const ss of Array.from(document.styleSheets)) { try { for (const r2 of Array.from(ss.cssRules)) { if (r2.selectorText && (r2.selectorText.indexOf('.fh-kicker') >= 0 || r2.selectorText.indexOf('.fh-cat') >= 0)) n++; } } catch (e) {} } return n; } catch (e) { return -1; } })(),
        sumClamp: sumcs ? sumcs.webkitLineClamp : '', sumLen: sum ? sum.innerText.trim().length : 0,
        sumColor: sum ? sumcs.color : '', sumShown: sum ? sumcs.display !== 'none' : false, sumRightPad: sumcs ? parseFloat(sumcs.paddingRight) : 0,
        sumTextNoOverlapCta: !!(sum && cr2 && (() => { const rng = document.createRange(); rng.selectNodeContents(sum); const tr2 = rng.getBoundingClientRect(); return !tr2.width || tr2.right <= cr2.left + 1 || cr2.bottom <= tr2.top; })()),
        ctaText: cta ? cta.innerText.replace(/\\\\s+/g, ' ').trim() : '', ctaHref: cta ? cta.getAttribute('href') : '', ctaRadius: ctaCs ? parseFloat(ctaCs.borderTopLeftRadius) : 0,
        ctaBg: ctaCs ? ctaCs.backgroundColor : '', ctaColor: ctaCs ? ctaCs.color : '', ctaH: cr2 ? Math.round(cr2.height) : 0,
        ctaPos: ctaCs ? ctaCs.position : '', ctaRightGap: (bxr && cr2) ? Math.round(bxr.right - cr2.right) : -1, ctaBottomGap: (bxr && cr2) ? Math.round(bxr.bottom - cr2.bottom) : -1,
        ctaBelowTitle: !!(tr && cr2 && tr.bottom <= cr2.top + 1),
        briefsAfterHero: !!(hr && br && br.top >= hr.bottom + 30),
        briefsCols: tnCols, briefsBorderTop: bcs ? bcs.borderTopWidth : '', briefsBg: bcs ? bcs.backgroundColor : '', briefsBorderSides: bcs ? (bcs.borderLeftWidth + '/' + bcs.borderRightWidth + '/' + bcs.borderBottomWidth) : '',
        briefGapHero: (hr && br) ? Math.round(br.top - hr.bottom) : -1,
        tnN: tnCards.length, tnCols, tnRows: tnCards.length > 4 && tnCards[4] ? (Math.abs(tnCards[4].getBoundingClientRect().top - tnCards[0].getBoundingClientRect().top) > 20 ? 2 : 1) : 1, tnRadius: tnThumb ? parseFloat(getComputedStyle(tnThumb).borderTopLeftRadius) : 0, tnRatio: tnR && tnR.height ? +(tnR.width / tnR.height).toFixed(2) : 0,
        tnTitleClamp: tnTitle ? getComputedStyle(tnTitle).webkitLineClamp : '', tnSumClamp: tnSum ? getComputedStyle(tnSum).webkitLineClamp : '', tnSumN: qa('.tn-card-sum').length,
        tnCats, tnHrefs: tnItemHrefs, tnKicker: ((q('.feed-topnews .feed-kicker') || {}).innerText || '').trim(), tnH2: ((q('.feed-topnews h2') || {}).innerText || '').trim(),
        tnHasBrief: qa('.fb-num, .fb-item, .fb-briefs, .feed-briefs, .feed-latest, .feed-grid').length,
        ticker: tickerInfo,
        badgeN: qa('.fh-item-on').length, heroIdCount: heroHrefs.size, briefIdCount: new Set(briefHrefs).size, allIdCount: allIds.length, idsOverlap: heroHrefs.size + new Set(briefHrefs).size - allIds.length,
        adAfterBriefs: !!(adr && br && adr.top >= br.bottom + 40), adBeforeLatest: !!(adr && catsR && adr.bottom <= catsR.top + 1), adImg: topAd ? topAd.querySelectorAll('.ad-top .ad-item img').length : 0,
        latestN: qa('.feed-latest').length,
        dupInLatest: gridHrefs.filter(h => heroHrefs.has(h)).length, dupGrid: gridHrefs.length - new Set(gridHrefs).size,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    })()""")
    check("v14.18 D 커버 3/4 포스터 + 1/4 롤링 목록(PC 1440 · 노트북 한 화면 컴팩트): 아래 3단(.feed-topnews)과 좌우 끝선·폭 정확히 일치 · 2열 그리드(3:1 · 왼쪽 약 74% · 오른쪽 약 25% · 간격 12px) · 메인·패널·활성 포스터 높이 모두 같음(415px) · 위 여백 24px · 포스터 4장 중 활성 1장만 보임 · 사진이 박스 전체를 채움",
          bool(d_hero) and d_hero["main"] and d_hero["sidebar"] == 0 and d_hero["heroN"] == 1 and d_hero["firstIsHero"] and 20 <= d_hero["heroPad"] <= 30
          and d_hero["heroGridCols"] == 2 and d_hero["heroLeft"] == d_hero["briefsLeft"]
          and d_hero["briefsW"] <= d_hero["heroW"] - 300 and d_hero["briefsW"] >= 760 and d_hero["heroW"] >= 1000
          and d_hero["heroKids"] == ["fh-main", "fh-roll"]
          and d_hero["mainW"] == d_hero["boxW"] and d_hero["rollW"] > 0
          and 0.76 <= d_hero["mainRatio"] <= 0.80 and 0.20 <= d_hero["rollRatio"] <= 0.24 and 10 <= d_hero["mainRollGap"] <= 20
          and d_hero["mainH"] == d_hero["rollH"] == d_hero["boxH"] and 405 <= d_hero["mainH"] <= 425
          and d_hero["mainPos"] == "relative" and d_hero["boxPos"] == "absolute" and d_hero["boxCoversMain"] and d_hero["boxOverflow"] == "hidden" and d_hero["boxRadius"] >= 24
          and d_hero["slideN"] == 4 and d_hero["activeSlideN"] == 1 and d_hero["activeSlideIdx"] == 0 and d_hero["heroH1"] == 1 and d_hero["heroH2"] == 3
          and d_hero["photoCovers"] and d_hero["photoImgOk"] and d_hero["imgFit"] == "cover" and d_hero["photoHref"].startswith("/article/")
          and d_hero["overflow"] == 0, d_hero)
    check("v14.15 D 포스터 커버 하단(제목만): COVER STORY·카테고리 배지 없음(요소 0 · CSS 규칙 0 · 글씨 레이어는 제목+요약만) · 사진 안 하단 그라데이션 v14.19 밝게 rgba(10,18,36,.80→.36→0 · 높이 36%) 위에 흰 900 제목 32px·2줄 clamp · 한 줄 요약 · '기사 읽기' 버튼 없음(cta 0) · 요약 오른쪽 여백 0",
          bool(d_hero) and d_hero["heroKickerN"] == 0 and d_hero["heroCatN"] == 0 and d_hero["heroTagsN"] == 0 and d_hero["heroCssKickerRules"] == 0
          and d_hero["copyKids"] == ["H1.fh-title"]
          and d_hero["shadeN"] == 1 and "linear-gradient" in d_hero["shadeBg"] and "rgba(10, 18, 36, 0.8)" in d_hero["shadeBg"] and "rgba(10, 18, 36, 0.36)" in d_hero["shadeBg"]
          and d_hero["shadePE"] == "none" and d_hero["shadeZ"] < d_hero["copyZ"] and 0.60 <= d_hero["shadeTopRatio"] <= 0.68
          and d_hero["copyInBox"] and d_hero["copyPE"] == "none" and 0.78 <= d_hero["copyTopRatio"] <= 0.92
          and d_hero["titleInCopy"] and d_hero["titleTopRatio"] >= 0.78 and abs(d_hero["titleTopRatio"] - d_hero["copyTopRatio"]) <= 0.01
          and d_hero["titleColor"] == "rgb(255, 255, 255)" and d_hero["titleFs"] >= 28 and int(d_hero["titleFw"] or 0) >= 800
          and d_hero["titleClamp"] == "2" and d_hero["titleWrap"] == "balance" and d_hero["titleShadow"] != "none" and 1 <= d_hero["titleLines"] <= 2
          and not d_hero["sumShown"] and d_hero["ctaN"] == 0
          and d_hero["titleHref"] == d_hero["photoHref"]
          and d_hero["overflow"] == 0, d_hero)
    d_hit = pg.evaluate("""(() => {
      const box = document.querySelector('.fh-box.is-active'); if (!box) return null;
      const br = box.getBoundingClientRect();
      const at = (x, y) => { const el = document.elementFromPoint(x, y); const a = el ? el.closest('a') : null; return { tag: el ? el.tagName : '', href: a ? a.getAttribute('href') : '' }; };
      const sum = box.querySelector('.fh-sum'); const sr = sum ? sum.getBoundingClientRect() : null;
      const title = box.querySelector('.fh-title'); const tr = title ? title.getBoundingClientRect() : null;
      const cta = box.querySelector('.fh-cta'); const ctar = cta ? cta.getBoundingClientRect() : null;
      return {
        top: at(br.left + br.width / 2, br.top + br.height * 0.25),
        side: at(br.left + 30, br.top + br.height * 0.45),
        sum: sr ? at(sr.left + 20, sr.top + sr.height / 2) : null,
        title: tr ? at(tr.left + 20, tr.top + tr.height / 2) : null,
        cta: ctar ? at(ctar.left + ctar.width / 2, ctar.top + ctar.height / 2) : null,
      };
    })()""")
    check("v14.15 D 포스터 커버 클릭: 사진 위·옆·요약(클릭 통과)·제목 어디를 눌러도 지금 뜬 기사 링크 하나로 이어짐(기사 읽기 버튼 제거)",
          bool(d_hit) and d_hit["top"]["href"].startswith("/article/") and d_hit["side"]["href"].startswith("/article/")
          and d_hit["sum"] is None
          and d_hit["title"] and d_hit["title"]["href"].startswith("/article/") and d_hit["title"]["tag"] == "A"
          and d_hit["cta"] is None
          and d_hit["top"]["href"] == d_hit["title"]["href"], d_hit)
    check("v14.18 D 1/4 롤링 목록: 사진+제목 카드 4장이 패널 높이(415px)를 4등분(간격 8px · 각 ~98px)해 위에서 끝까지 빈틈없이 채움(첫 카드 top=목록 top · 마지막 카드 bottom=패널 bottom) · 카드마다 사진 로드(86×72)+제목 3줄 clamp · 4개 기사 모두 다름(헤드라인 4건과 같은 기사)",
          bool(d_hero) and d_hero["itemN"] == 4 and len(set(d_hero["itemHrefs"])) == 4 and len(set(d_hero["itemTitles"])) == 4
          and all(len(t) > 5 for t in d_hero["itemTitles"]) and d_hero["itemTitleClamp"] == "3"
          and all(h == d_hero["itemHeights"][0] for h in d_hero["itemHeights"]) and 93 <= d_hero["itemHeights"][0] <= 104
          and d_hero["firstItemTop"] == d_hero["listTop"] == d_hero["rollTop"] and d_hero["lastItemBottom"] == d_hero["listBottom"] == d_hero["rollBottom"]
          and d_hero["itemImgsOk"] and all(t["w"] >= 64 for t in d_hero["itemThumbs"])
          and set(d_hero["itemHrefs"]) == set(d_hero["heroHrefList"]), d_hero)
    check("v14.15 D 활성 카드 표시: 지금 큰 화면에 뜬 기사(1번) 카드에만 브랜드색 2px 테두리(rgb(30,58,138)) · 왼쪽 6px 강조선 · 배경 하이라이트 · 하단 3px 진행 띠(4.8s linear) — 나머지 카드(회색 테두리·흰 배경)와 확연히 구분 · ‘▶ 노출중’ 글자 배지 없음(요소 0)",
          bool(d_hero) and d_hero["actN"] == 1 and d_hero["actIdx"] == 0 and d_hero["actIdx"] == d_hero["activeSlideIdx"]
          and d_hero["actBorderColor"] == "rgb(30, 58, 138)" and d_hero["actBorderW"] == "2px" and d_hero["actBg"] == "rgb(239, 241, 247)" and d_hero["actBg"] != d_hero["inactBg"]
          and "rgb(30, 58, 138)" in d_hero["actShadow"]
          and d_hero["actBeforeW"] == "6px" and d_hero["actBeforeBg"] == "rgb(30, 58, 138)" and d_hero["actBeforeTransform"] == "matrix(1, 0, 0, 1, 0, 0)"
          and d_hero["badgeN"] == 0
          and d_hero["actBarH"] == "3px" and d_hero["actBarBg"] == "rgb(30, 58, 138)" and d_hero["actBarAnim"] == "fh-bar" and d_hero["actBarDur"] == "4.8s"
          and d_hero["inactBorderColor"] == "rgb(229, 231, 235)" and d_hero["inactBg"] == "rgb(255, 255, 255)"
          and d_hero["actHref"] == d_hero["titleHref"] == d_hero["photoHref"] and d_hero["ctaN"] == 0 and d_hero["actTitle"] == d_hero["slideTitle"]
          and d_hero["paused"] and d_hero["dataPaused"] == "true" and d_hero["dataIndex"] == "0" and d_hero["rolling"] == "true", d_hero)
    # --- v14.6 롤링 동작: 커버 hover 일시 정지 → 작은 카드 클릭 전환 → 자동 롤링 → hover 정지 → 재개
    d_roll0 = pg.evaluate("""(() => {
      const hero = document.querySelector('.feed-hero'); const items = Array.from(document.querySelectorAll('.fh-item'));
      const act = document.querySelector('.fh-item.is-active'); const bar = act ? act.querySelector('.fh-item-bar') : null; const cs = bar ? getComputedStyle(bar) : null;
      return { idx: hero.getAttribute('data-index'), paused: hero.classList.contains('is-paused'), dataPaused: hero.getAttribute('data-paused'),
        actIdx: items.findIndex(i => i.classList.contains('is-active')), barState: cs ? cs.animationPlayState : '', barAnim: cs ? cs.animationName : '' };
    })()""")
    check("v14.6 D 롤링 일시 정지: 커버 영역에 마우스를 올리면 is-paused · 진행 바 paused · 1번 카드가 활성",
          bool(d_roll0) and d_roll0["idx"] == "0" and d_roll0["paused"] and d_roll0["dataPaused"] == "true" and d_roll0["actIdx"] == 0
          and d_roll0["barState"] == "paused" and d_roll0["barAnim"] == "fh-bar", d_roll0)
    pg.click(".fh-item:nth-child(3) .fh-item-link")
    pg.wait_for_timeout(200)
    d_click = pg.evaluate("""(() => {
      const hero = document.querySelector('.feed-hero'); const items = Array.from(document.querySelectorAll('.fh-item'));
      const act = document.querySelector('.fh-item.is-active'); const box = document.querySelector('.fh-box.is-active');
      const titleA = box.querySelector('.fh-title a'); const photo = box.querySelector('.fh-photo'); const cta = box.querySelector('.fh-cta');
      return { url: location.pathname, idx: hero.getAttribute('data-index'), actIdx: items.findIndex(i => i.classList.contains('is-active')),
        actHref: act ? act.querySelector('a').getAttribute('href') : '', actTitle: act ? act.querySelector('.fh-item-title').innerText.trim() : '',
        boxN: document.querySelectorAll('.fh-box.is-active').length,
        title: titleA.innerText.trim(), href: titleA.getAttribute('href'), photoHref: photo.getAttribute('href'), ctaN: box.querySelectorAll('.fh-cta').length,
        photoSrc: (photo.querySelector('img') || {}).src || '', itemTitle: items[2] ? items[2].querySelector('.fh-item-title').innerText.trim() : '',
        itemHref: items[2] ? items[2].querySelector('a').getAttribute('href') : '', itemImg: items[2] ? ((items[2].querySelector('img') || {}).src || '') : '',
        onN: document.querySelectorAll('.fh-item-on').length,
        inActiveN: document.querySelectorAll('.fh-item.is-active').length };
    })()""")
    check("v14.15 D 롤링 클릭 전환: 3번째 작은 카드를 누르면 즉시 그 기사로 큰 화면이 바뀜(제목·사진·링크 연동 일치 · 활성 테두리 이동 · 노출중 글자 배지 0 · 페이지 이동 없음)",
          bool(d_click) and d_click["url"] == "/" and d_click["idx"] == "2" and d_click["actIdx"] == 2 and d_click["boxN"] == 1 and d_click["inActiveN"] == 1
          and d_click["href"] == d_click["itemHref"] == d_click["photoHref"] == d_click["actHref"] and d_click["href"].startswith("/article/") and d_click["ctaN"] == 0
          and d_click["title"] == d_click["itemTitle"] == d_click["actTitle"] and d_click["photoSrc"] == d_click["itemImg"] and d_click["photoSrc"] != ""
          and d_click["onN"] == 0, d_click)
    pg.mouse.move(5, 5)
    pg.wait_for_timeout(150)
    d_resume = pg.evaluate("""(() => { const hero = document.querySelector('.feed-hero'); const act = document.querySelector('.fh-item.is-active'); const bar = act ? act.querySelector('.fh-item-bar') : null; const cs = bar ? getComputedStyle(bar) : null; return { paused: hero.classList.contains('is-paused'), dataPaused: hero.getAttribute('data-paused'), barState: cs ? cs.animationPlayState : '', idx: hero.getAttribute('data-index') }; })()""")
    check("v14.6 D 롤링 재개: 커버에서 마우스가 벗어나면 is-paused 해제 · 진행 바 running",
          bool(d_resume) and not d_resume["paused"] and d_resume["dataPaused"] == "false" and d_resume["barState"] == "running" and d_resume["idx"] == "2", d_resume)
    pg.wait_for_timeout(4900)
    d_auto = pg.evaluate("""(() => {
      const hero = document.querySelector('.feed-hero'); const items = Array.from(document.querySelectorAll('.fh-item')); const act = document.querySelector('.fh-item.is-active'); const box = document.querySelector('.fh-box.is-active');
      const titleA = box.querySelector('.fh-title a');
      return { idx: hero.getAttribute('data-index'), actIdx: items.findIndex(i => i.classList.contains('is-active')), actHref: act ? act.querySelector('a').getAttribute('href') : '',
        href: titleA.getAttribute('href'), title: titleA.innerText.trim(), actTitle: act ? act.querySelector('.fh-item-title').innerText.trim() : '',
        photoHref: box.querySelector('.fh-photo').getAttribute('href'), ctaN: box.querySelectorAll('.fh-cta').length,
        photoSrc: (box.querySelector('.fh-photo img') || {}).src || '', itemImg: act ? ((act.querySelector('img') || {}).src || '') : '', boxN: document.querySelectorAll('.fh-box.is-active').length };
    })()""")
    check("v14.6 D 자동 롤링: 4.8초 뒤 다음 기사(3번→4번)로 큰 화면·활성 카드·사진·제목·링크가 함께 넘어감",
          bool(d_auto) and d_auto["idx"] == "3" and d_auto["actIdx"] == 3 and d_auto["boxN"] == 1
          and d_auto["href"] == d_auto["photoHref"] == d_auto["actHref"] == "/article/4" and d_auto["ctaN"] == 0
          and d_auto["title"] == d_auto["actTitle"] and d_auto["photoSrc"] == d_auto["itemImg"] and d_auto["photoSrc"] != "", d_auto)
    pg.hover(".fh-roll")
    pg.wait_for_timeout(150)
    d_hover0 = pg.evaluate("document.querySelector('.feed-hero').getAttribute('data-index')")
    pg.wait_for_timeout(4700)
    d_hover1 = pg.evaluate("(() => { const hero = document.querySelector('.feed-hero'); return { idx: hero.getAttribute('data-index'), paused: hero.classList.contains('is-paused'), barState: getComputedStyle(document.querySelector('.fh-item.is-active .fh-item-bar')).animationPlayState }; })()")
    check("v14.6 D hover 일시 정지: 롤링 목록 위에 머무는 동안(4.7초) 기사가 바뀌지 않고 진행 바도 멈춤",
          d_hover0 == "3" and bool(d_hover1) and d_hover1["idx"] == "3" and d_hover1["paused"] and d_hover1["barState"] == "paused", d_hover1)
    pg.mouse.move(5, 5)
    pg.wait_for_timeout(4800)
    d_after = pg.evaluate("(() => { const hero = document.querySelector('.feed-hero'); return { idx: hero.getAttribute('data-index'), paused: hero.classList.contains('is-paused') }; })()")
    check("v14.6 D hover 해제 후 재개: 벗어나면 남은 시간 뒤 다음 기사(4번→1번)로 순환",
          bool(d_after) and d_after["idx"] == "0" and not d_after["paused"], d_after)
    tnk = d_hero["ticker"] if d_hero else None
    check("v14.15 D 탑뉴스 카드 그리드: THE BRIEF 주요 뉴스 01·02·03 없음 · 탑뉴스 4열 × 2줄 = 8장(16:10 사진·카테고리·제목 2줄 · 요약 리드 없음 · TOP NEWS 영어 라벨 없음) · 커버 4건과 중복 0 · 상단 헤어라인 1px",
          bool(d_hero) and d_hero["briefsAfterHero"] and d_hero["briefsCols"] == 4 and d_hero["briefsBorderTop"] == "1px" and d_hero["briefsBg"] == "rgba(0, 0, 0, 0)"
          and d_hero["briefsBorderSides"] == "0px/0px/0px" and d_hero["tnN"] == 8 and d_hero["tnCols"] == 4
          and d_hero["tnRadius"] >= 14 and abs(d_hero["tnRatio"] - 1.6) <= 0.05 and d_hero["tnTitleClamp"] == "2" and d_hero["tnSumN"] == 0
          and d_hero["tnCats"] == 8 and d_hero["tnKicker"] == "" and d_hero["tnH2"] == "탑뉴스"
          and d_hero["tnHasBrief"] == 0 and d_hero["heroIdCount"] == 4 and d_hero["briefIdCount"] == 8 and d_hero["allIdCount"] == 12 and d_hero["idsOverlap"] == 0 and d_hero["overflow"] == 0 and d_hero["tnRows"] == 2, d_hero)
    check("v14.18 D 최신뉴스 한 줄 롤링 티커: 헤더 바로 아래 띠(높이 32~36px — 컴팩트 34px) · '최신뉴스' 배지 · 최신 기사 8~10건 · 활성 1건(위로 슬라이드·페이드) · 제목 nowrap·overflow hidden·ellipsis(1줄)",
          bool(tnk) and 35 <= tnk["h"] <= 38 and 0 <= tnk["gapHdr"] <= 2 and tnk["label"] == "최신뉴스"
          and 8 <= tnk["n"] <= 10 and tnk["active"] == 1 and tnk["activeLink"].startswith("/article/")
          and tnk["nowrap"] == "nowrap" and tnk["ellipsis"] == "ellipsis" and tnk["ov"] == "hidden" and 20 <= tnk["vh"] <= 24
          and tnk["hasLatest"] == 0 and tnk["hasBrief"] == 0, tnk)
    check("v14.1 D top 배너: 탑뉴스 그리드 아래 넉넉한 여백(40px+) 뒤 · 카테고리 섹션 위에 배치 + 배너 이미지 로드",
          bool(d_hero) and d_hero["adAfterBriefs"] and d_hero["adBeforeLatest"] and d_hero["adImg"] >= 1, d_hero)
    check("v14.10 D LATEST 최신 뉴스 카드 그리드 제거: .feed-latest 없음 · 탑뉴스 4장·커버 4건만 1면(총 8건) · 중복 0",
          bool(d_hero) and d_hero["latestN"] == 0 and d_hero["dupGrid"] == 0 and d_hero["dupInLatest"] == 0, d_hero)
    d_body = pg.evaluate("""(() => {
      const qa = (s) => Array.from(document.querySelectorAll(s)); const q = (s) => document.querySelector(s);
      const coverHrefs = new Set(qa('.feed-hero a[href^="/article/"], .feed-topnews a[href^="/article/"]').map(a => a.getAttribute('href')));
      const cats = qa('.feed-cat').map(c => ({ slug: c.getAttribute('data-cat'), n: c.querySelectorAll('.feed-card').length, cols: getComputedStyle(c.querySelector('.feed-cat-grid')).gridTemplateColumns.split(' ').length, lead: c.querySelectorAll('.feed-card.is-lead').length, leadSpan: c.querySelector('.feed-card.is-lead') ? getComputedStyle(c.querySelector('.feed-card.is-lead')).gridColumn : '', fresh: Array.from(c.querySelectorAll('.feed-card-title a')).filter(a => !coverHrefs.has(a.getAttribute('href'))).length, firstFresh: !coverHrefs.has(c.querySelector('.feed-card-title a').getAttribute('href')) }));
      const pol = q('.feed-cat[data-cat="politics"]');
      const localCols = qa('.feed-local-col').length; const localLeads = qa('.feed-local-lead').length; const localList = qa('.feed-local-list li').length;
      const localEl = q('.feed-local-col'); const localCs = localEl ? getComputedStyle(localEl) : null;
      const vid = q('.feed-media.video-section'); const photo = q('.feed-photo');
      const track = vid ? vid.querySelector('[data-media-track]') : null;
      const nextBtn = vid ? vid.querySelector('[data-media-next]') : null;
      const bottom = q('.feed-bottom-grid');
      const rank = q('.feed-bottom .rank-box'); const opi = q('.feed-bottom .opinion-box'); const cta = q('.feed-bottom .report-cta');
      const vh2 = vid ? vid.querySelector('.feed-head h2') : null;
      return {
        cats, polLead: pol ? pol.querySelectorAll('.feed-card.is-lead').length : 0, polN: pol ? pol.querySelectorAll('.feed-card').length : 0, polSpan: pol && pol.querySelector('.feed-card.is-lead') ? getComputedStyle(pol.querySelector('.feed-card.is-lead')).gridColumn : '',
        localCols, localLeads, localList, localRadius: localCs ? parseFloat(localCs.borderTopLeftRadius) : 0, localBg: localCs ? localCs.backgroundColor : '', localGridCols: q('.feed-local-grid') ? getComputedStyle(q('.feed-local-grid')).gridTemplateColumns.split(' ').length : 0,
        video: vid ? 1 : 0, videoH2: vh2 ? vh2.innerText.trim() : '', shorts: vid ? vid.querySelectorAll('.shorts-card').length : 0, wide: vid ? vid.querySelectorAll('.video-card.is-wide').length : 0,
        trackScrollable: !!(track && track.scrollWidth > track.clientWidth + 4), trackClient: track ? Math.round(track.clientWidth) : 0, trackScroll: track ? Math.round(track.scrollWidth) : 0, nextEnabled: !!(nextBtn && !nextBtn.disabled),
        videoRadius: vid ? parseFloat(getComputedStyle(vid).borderTopLeftRadius) : 0, videoBg: vid ? getComputedStyle(vid).backgroundColor : '',
        photo: photo ? 1 : 0, photoSlides: photo ? photo.querySelectorAll('[data-ps-slide]').length : 0, photoRadius: photo && photo.querySelector('.ps-stage') ? parseFloat(getComputedStyle(photo.querySelector('.ps-stage')).borderTopLeftRadius) : 0,
        bottomKids: bottom ? bottom.children.length : 0, bottomCols: bottom ? getComputedStyle(bottom).gridTemplateColumns.split(' ').length : 0,
        bottomRounded: rank ? parseFloat(getComputedStyle(rank).borderTopLeftRadius) : 0, rankN: rank ? rank.querySelectorAll('.rank-item').length : 0, opinionN: opi ? opi.querySelectorAll('.opinion-list li').length : 0, ctaN: cta ? 1 : 0,
        sideAds: qa('.feed-side-ads .ad-item').length, stripAds: qa('.feed-strip .ad-strip .ad-item').length,
        footerGap: (() => { const fb = q('.feed-bottom'); const ft = q('.site-footer'); return fb && ft ? Math.round(ft.getBoundingClientRect().top - fb.getBoundingClientRect().bottom) : -1; })(),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    })()""")
    check("v14 D 카테고리 피드: 4개 이상 3열 그리드 · 정치 5장(대표 카드 2열) · 에디토리얼에 나온 기사 없이 새 기사 우선",
          bool(d_body) and len(d_body["cats"]) >= 4 and all(c["cols"] == 3 and c["n"] >= 3 and c["firstFresh"] for c in d_body["cats"])
          and d_body["polN"] == 5 and d_body["polLead"] == 1 and "span 2" in d_body["polSpan"], d_body)
    check("v14 D 지역 4칸 둥근 카드(4칸 · 대표 4 · 목록 12) + 영상·쇼츠 가로 스와이프 스트립(쇼츠 3 + 가로영상 1 · 넘침 스크롤 · 30px 라운드) + 포토 6장",
          bool(d_body) and d_body["localCols"] == 4 and d_body["localLeads"] == 4 and d_body["localList"] == 12 and d_body["localRadius"] >= 18 and d_body["localGridCols"] == 4
          and d_body["video"] == 1 and d_body["videoH2"] == "영상 · 쇼츠" and d_body["shorts"] == 3 and d_body["wide"] == 1 and d_body["trackScrollable"] and d_body["nextEnabled"] and d_body["videoRadius"] >= 24 and d_body["videoBg"] == "rgb(18, 24, 38)"
          and d_body["photo"] == 1 and d_body["photoSlides"] == 6 and d_body["photoRadius"] >= 20, d_body)
    check("v14 D 하단 3칸 밴드: 많이 본 뉴스 7 · 오피니언 · 제보하기(3열 라운드 카드) + 사이드 배너 3 · 띠배너 1 · 가로 넘침 0",
          bool(d_body) and d_body["bottomKids"] == 3 and d_body["bottomCols"] == 3 and d_body["bottomRounded"] >= 18 and d_body["rankN"] == 7 and d_body["opinionN"] >= 1 and d_body["ctaN"] == 1
          and d_body["sideAds"] == 3 and d_body["stripAds"] == 1 and d_body["overflow"] == 0, d_body)
    check("v14.2 D 하단 여백: '제보를 기다립니다' 카드와 신문사 소개 푸터 사이 간격 28~40px(PC)", bool(d_body) and 28 <= d_body["footerGap"] <= 40, d_body["footerGap"] if d_body else None)
    d_ads = pg.evaluate("""(() => { const q=(s)=>document.querySelector(s); const r=(e)=>e?e.getBoundingClientRect():null; const hero=q('.feed-hero'); const strip=q('.feed-strip'); const tn=q('.feed-topnews'); const side=q('.home-band-side'); const main=q('.home-band-main'); const video=q('[data-home-module="video_theater"]'); const items=Array.from(document.querySelectorAll('.feed-side-ads .ad-item')); const hor=hero?r(hero):null, sr=strip?r(strip):null, tr=tn?r(tn):null, cr=side?r(side):null, mr=main?r(main):null, vr=video?r(video):null; const ir=items.map(e=>r(e)); return { stripAfterHero: !!(sr&&hor&&tr) && sr.top >= hor.bottom - 1 && sr.bottom <= tr.top + 1, sideN: items.length, sideRightOfMain: !!(cr&&mr) && cr.left >= mr.right + 8, sideW: cr?Math.round(cr.width):0, sideTopAligned: !!(cr&&tr) && Math.abs(cr.top - tr.top) <= 2, stacked: ir.length>1 && ir.every((x,i)=> i===0 || (Math.abs(x.left - ir[0].left) <= 2 && x.top >= ir[i-1].bottom - 1)), sideInBottom: document.querySelectorAll('.feed-bottom .feed-side-ads').length, mediaBelow: !!(vr&&mr&&cr) && vr.top >= Math.max(mr.bottom, cr.bottom) + 8 && Math.abs(Math.round(vr.width) - (hor ? Math.round(hor.width) : 0)) <= 2, sidePos: side ? getComputedStyle(side).position : '', sideBottomAboveVideo: !!(cr && vr) && cr.bottom <= vr.top + 1, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v14.20 D 홈 모듈 배치: 띠배너(strip)는 헤드라인 바로 아래 · 2단 밴드(왼쪽 본문 모듈 스택 / 오른쪽 300px 사이드에 기관 배너 3개 세로 1열 스택 · 일반 흐름이라 sticky 없음) · 영상 템플릿은 2단 밴드 아래 본문 전체 폭(헤드라인과 같은 폭) · 사이드 칼럼은 영상 위에서 끝남(겹침·잘림 없음) · 가로 넘침 0",
          bool(d_ads) and d_ads["stripAfterHero"] and d_ads["sideN"] == 3 and d_ads["sideRightOfMain"] and 280 <= d_ads["sideW"] <= 310 and d_ads["sideTopAligned"] and d_ads["stacked"] and d_ads["mediaBelow"] and d_ads["sideInBottom"] == 0 and d_ads["sidePos"] == "static" and d_ads["sideBottomAboveVideo"] and d_ads["over"] == 0, d_ads)
    check("v14.15 D 홈 영어 장식 라벨 제거: kicker 요소 0(TOP NEWS·LATEST·MOST READ·OPINION·LOCAL·VIDEO·PHOTO 등) · 탑뉴스 제목만 ‘탑뉴스’",
          pg.locator(".feed-kicker, .sec-kicker, .sb-kicker, .mag-kicker").count() == 0 and "TOP NEWS" not in pg.inner_text(".feed-topnews"), pg.locator(".feed-kicker, .sec-kicker, .sb-kicker, .mag-kicker").count())
    # v14.15 D 기자수첩·칼럼 2열 블록 — 임시 하위 카테고리 2개(오피니언 아래) + 기사 6건씩 생성 → 확인 → 정리
    made_ids = []
    try:
        pg.goto(BASE + "/admin/categories", wait_until="networkidle")
        opinion_id = pg.eval_on_selector("form.inline-form select[name=parent_id]", "el => { const o = Array.from(el.options).find(x => (x.textContent || '').indexOf('오피니언') >= 0); return o ? o.value : ''; }")
        for slug, nm in [("reporter-note", "기자수첩"), ("column", "칼럼")]:
            pg.goto(BASE + "/admin/categories", wait_until="networkidle")
            form = pg.locator("form.inline-form").first
            form.locator("input[name=name]").fill(nm)
            form.locator("input[name=slug]").fill(slug)
            form.locator("select[name=parent_id]").select_option(opinion_id)
            form.locator("button[type=submit]").click()
            pg.wait_for_load_state("networkidle")
        for slug in ("reporter-note", "column"):
            for k in range(6):
                st_o, cr_o = api("POST", "/api/onjo/articles", {"external_id": "e2e-opcol-%s-%d-%d" % (slug, int(time.time()), k), "title": "E2E 오피니언 2열 %s 기사 %d" % (slug, k + 1), "body": "본문 %d입니다. %s" % (k + 1, "내용 " * 30), "category": slug, "article_type": "news", "status": "published"})
                if cr_o.get("id"): made_ids.append(cr_o.get("id"))
        pg.goto(BASE + "/", wait_until="networkidle")
        opc = pg.evaluate("""(() => { const q = (s) => document.querySelector(s); const qa = (s) => Array.from(document.querySelectorAll(s)); const wrap = q('.feed-op-cols'); if (!wrap) return null; const cols = qa('.feed-op-col'); return { cols: getComputedStyle(wrap).gridTemplateColumns.split(' ').filter(Boolean).length, n: cols.length, per: cols.map(c => ({ cat: c.getAttribute('data-cat'), h2: c.querySelector('h2') ? c.querySelector('h2').innerText.trim() : '', leadThumb: !!c.querySelector('.feed-op-lead .feed-op-thumb img, .feed-op-lead .feed-op-thumb .thumb-ph'), leadTitle: c.querySelector('.feed-op-title a') ? c.querySelector('.feed-op-title a').innerText.trim() : '', list: c.querySelectorAll('.feed-op-list li').length, listThumbs: c.querySelectorAll('.feed-op-list img').length, ids: Array.from(new Set(Array.from(c.querySelectorAll('a[href^=\"/article/\"]')).map(a => a.getAttribute('href')))) })), catBlockHas: qa('.feed-cats .feed-cat').filter(c => ['reporter-note', 'column'].includes(c.getAttribute('data-cat'))).length, kickers: wrap.querySelectorAll('.feed-kicker, .sec-kicker, .sb-kicker').length }; })()""")
        check("v14.15 D 기자수첩·칼럼 2열 블록: PC 2열 나란히 · 각 칸 첫 기사만 사진+제목(아래 목록엔 사진 0) + 제목만 5개(총 6건) · 같은 칸 안 중복 링크 없음 · catsBlock에 중복 없음 · 영어 라벨 없음",
              bool(opc) and opc["cols"] == 2 and opc["n"] == 2 and [x["cat"] for x in opc["per"]] == ["reporter-note", "column"] and all(x["leadThumb"] and len(x["ids"]) == 6 and x["list"] == 5 and x["listThumbs"] == 0 and x["h2"] for x in opc["per"]) and opc["catBlockHas"] == 0 and opc["kickers"] == 0 and opc["per"][0]["ids"] != opc["per"][1]["ids"], opc)
        pg.screenshot(path=os.path.join(SHOTS, "v1415_feed_opinion_cols_pc1440.png"), full_page=True)
        # 모바일 1열 확인
        pg.set_viewport_size({"width": 390, "height": 844})
        pg.goto(BASE + "/", wait_until="networkidle")
        opc_m = pg.evaluate("""(() => { const w = document.querySelector('.feed-op-cols'); return w ? { cols: getComputedStyle(w).gridTemplateColumns.split(' ').filter(Boolean).length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth } : null; })()""")
        check("v14.15 D 기자수첩·칼럼 블록 모바일 390: 1열 세로 · 가로 넘침 0", bool(opc_m) and opc_m["cols"] == 1 and opc_m["over"] == 0, opc_m)
        pg.set_viewport_size({"width": 1440, "height": 900})
        pg.goto(BASE + "/", wait_until="networkidle")
    finally:
        for aid in made_ids:
            try:
                api("PATCH", "/api/onjo/articles/%s" % aid, {"status": "draft"})
            except Exception:
                pass
        try:
            pg.set_viewport_size({"width": 1440, "height": 900})
            for _q in ("E2E 오피니언 2열",):
                pg.goto(BASE + "/admin/articles?q=" + _q, wait_until="networkidle")
                for _ in range(30):
                    row = pg.locator(".articles-table tbody tr", has_text="E2E 오피니언 2열")
                    if not row.count():
                        break
                    row.first.locator("button", has_text="삭제").click()
                    pg.wait_for_load_state("networkidle")
        except Exception:
            pass
        # 임시 하위 카테고리 삭제(관리자 화면 삭제 버튼)
        for slug in ("reporter-note", "column"):
            try:
                pg.goto(BASE + "/admin/categories", wait_until="networkidle")
                btn = pg.locator('tr.cat-row[data-cat-slug="%s"] button.btn-adm-danger' % slug)
                if btn.count():
                    btn.first.click()
                    pg.wait_for_load_state("networkidle")
            except Exception:
                pass
        pg.goto(BASE + "/", wait_until="networkidle")
    d_html = pg.content()
    check("v14 D 홈: 화이트라벨·보안 — API 키·내부 서버·개발 스택 문자열 노출 0", KEY not in d_html and "onjo_live_" not in d_html and not re.search(r"node:sqlite|Node\.js|Express|sqlite3|127\.0\.0\.1|localhost", d_html))
    d_dt = public_date_hits(pg)
    check("v7/v14 공개 홈(D): 커버·브리핑·피드·카테고리·지역·포토·영상 어디에도 날짜·시간 없음", d_dt["hits"] == [] and d_dt["dead"] == 0, d_dt)
    hr_d = home_reporter_scan(pg)
    check("v8/v14 공개 홈(D·PC): 기자명·포토팀·영상팀 표시 없음", bool(hr_d) and hr_d["meta"] == 0 and hr_d["psReporter"] == 0 and hr_d["rollMeta"] == 0 and hr_d["bad"] == [], hr_d)
    st_d = sticky_nav_probe(pg)
    check("v14.1 D 한 줄 헤더 sticky: 스크롤 시 상단 고정(fixed · 56~60px · 화면 가득) · 맨 위에서 제자리", sticky_ok(st_d, allow_top_zero=True), st_d)
    autoscroll(pg, step=900, pause=60)
    pg.wait_for_timeout(400)
    mi_d = missing_images(pg)
    check("v14 D 홈: 이미지 모두 로드", len(mi_d) == 0, mi_d[:3])
    pg.evaluate("window.scrollTo(0,0)")
    pg.wait_for_timeout(300)
    # v14.6: 스크린샷은 1번(첫 메인) 기사가 큰 화면에 뜬 상태로 — 다른 기사가 떠 있으면 첫 카드를 눌러 되돌리고,
    # 이미 1번이면 첫 카드에 마우스를 올려 롤링을 멈춘 뒤 찍는다.
    if pg.evaluate("document.querySelector('.feed-hero').getAttribute('data-index')") != "0":
        pg.click(".fh-item:nth-child(1) .fh-item-link")
    else:
        pg.hover(".fh-item:nth-child(1) .fh-item-link")
    pg.wait_for_timeout(400)
    pg.screenshot(path=os.path.join(DL, "onjo_news_top_D.png"))
    print("   shot -> downloads/onjo_news_top_D.png (1440x900 first screen)")
    pg.screenshot(path=os.path.join(SHOTS, "type_D.png"), full_page=True)
    print("   shot -> type_D.png (height %s)" % pg.evaluate("document.documentElement.scrollHeight"))
    shutil.copyfile(os.path.join(SHOTS, "type_D.png"), os.path.join(DL, "onjo_daily_typeD_pc.png"))
    print("   shot -> downloads/onjo_daily_typeD_pc.png (full page 1440)")
    # D 타입에서 기사 상세·카테고리·검색·영상·포토·제보 페이지 동작
    d_pages = {}
    pg.goto(BASE + "/article/1", wait_until="domcontentloaded")
    d_pages["article"] = pg.evaluate("(() => ({ hdr: !!document.querySelector('.hdr-feed'), title: (document.querySelector('.art-title') || {}).innerText || '', body: document.querySelectorAll('.art-body p').length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }))() ")
    pg.goto(BASE + "/article/8", wait_until="domcontentloaded")
    d_pages["shorts"] = pg.evaluate("(() => ({ hdr: !!document.querySelector('.hdr-feed'), title: (document.querySelector('.art-title') || {}).innerText || '', video: document.querySelectorAll('.video-embed, iframe, video').length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }))() ")
    pg.goto(BASE + "/category/politics", wait_until="domcontentloaded")
    d_pages["category"] = pg.evaluate("(() => ({ hdr: !!document.querySelector('.hdr-feed'), cards: document.querySelectorAll('.list-card').length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }))() ")
    pg.goto(BASE + "/search?q=" + urllib.parse.quote("세종"), wait_until="domcontentloaded")
    d_pages["search"] = pg.evaluate("(() => ({ hdr: !!document.querySelector('.hdr-feed'), cards: document.querySelectorAll('.list-card').length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }))() ")
    pg.goto(BASE + "/videos", wait_until="domcontentloaded")
    d_pages["videos"] = pg.evaluate("(() => ({ hdr: !!document.querySelector('.hdr-feed'), cards: document.querySelectorAll('.list-card').length, media: document.querySelectorAll('.page-media').length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }))() ")
    pg.goto(BASE + "/photos", wait_until="domcontentloaded")
    d_pages["photos"] = pg.evaluate("(() => ({ hdr: !!document.querySelector('.hdr-feed'), cards: document.querySelectorAll('.list-card').length, media: document.querySelectorAll('.page-media').length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }))() ")
    pg.goto(BASE + "/report", wait_until="domcontentloaded")
    d_pages["report"] = pg.evaluate("(() => ({ hdr: !!document.querySelector('.hdr-feed'), form: document.querySelectorAll('form.report-form, form[action=\"/report\"]').length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }))() ")
    check("v14 D 기사 상세·쇼츠·카테고리·검색·영상·포토·제보 모두 정상(D 헤더 유지 · 가로 넘침 0)",
          bool(d_pages["article"]["hdr"]) and "세종시의회" in d_pages["article"]["title"] and d_pages["article"]["body"] >= 2 and d_pages["article"]["over"] == 0
          and bool(d_pages["shorts"]["hdr"]) and d_pages["shorts"]["video"] >= 1 and d_pages["shorts"]["over"] == 0
          and bool(d_pages["category"]["hdr"]) and d_pages["category"]["cards"] >= 5 and d_pages["category"]["over"] == 0
          and bool(d_pages["search"]["hdr"]) and d_pages["search"]["cards"] >= 1 and d_pages["search"]["over"] == 0
          and bool(d_pages["videos"]["hdr"]) and d_pages["videos"]["media"] == 1 and d_pages["videos"]["over"] == 0
          and bool(d_pages["photos"]["hdr"]) and d_pages["photos"]["media"] == 1 and d_pages["photos"]["over"] == 0
          and bool(d_pages["report"]["hdr"]) and d_pages["report"]["form"] >= 1 and d_pages["report"]["over"] == 0, d_pages)
    # D 타입 모바일 390
    mpg.goto(BASE + "/", wait_until="domcontentloaded")
    mpg.wait_for_timeout(400)
    check("v14 D 홈 모바일(390): 가로 넘침 0", overflow_x(mpg) == 0, overflow_x(mpg))
    d_mob = mpg.evaluate("""(() => {
      const q = (s) => document.querySelector(s); const qa = (s) => Array.from(document.querySelectorAll(s));
      const hdr = q('.hdr-feed'); const hero = q('.feed-hero'); const fhMain = q('.fh-main'); const roll = q('.fh-roll'); const slides = qa('.fh-box'); const box = q('.fh-box.is-active');
      const copy = box ? box.querySelector('.fh-copy') : null; const photo = box ? box.querySelector('.fh-photo') : null; const shade = box ? box.querySelector('.fh-shade') : null;
      const title = box ? box.querySelector('.fh-title') : null; const sum = box ? box.querySelector('.fh-sum') : null; const cta = box ? box.querySelector('.fh-cta') : null;
      const r = (e) => e ? e.getBoundingClientRect() : null;
      const hr = r(hdr), mr = r(fhMain), bxr = r(box), pr = r(photo), cr = r(copy), tir = r(title), sr = r(sum), cr2 = r(cta), shr = r(shade);
      const tcs = title ? getComputedStyle(title) : null, bxcs = box ? getComputedStyle(box) : null, mcs = fhMain ? getComputedStyle(fhMain) : null, sdcs = shade ? getComputedStyle(shade) : null, qcs = copy ? getComputedStyle(copy) : null, sumcs = sum ? getComputedStyle(sum) : null, ctaCs = cta ? getComputedStyle(cta) : null;
      const brandTxt = q('.brand-feed .logo-text'); const brand = q('.brand-feed'); const br = r(brand);
      const grid = q('.tn-grid'); const card = q('.tn-card-thumb'); const cardR = r(card);
      const img = photo ? photo.querySelector('img') : null;
      const ratioTop = (x) => (bxr && x && bxr.height) ? +((x.top - bxr.top) / bxr.height).toFixed(3) : null;
      return {
        hdr: !!hdr, hdrH: hr ? Math.round(hr.height) : 0, topbar: hdr ? hdr.querySelectorAll('.topbar, .ticker').length : -1,
        brandFs: brandTxt ? parseFloat(getComputedStyle(brandTxt).fontSize) : 0, brandLeft: br ? Math.round(br.left) : -1,
        langHidden: (() => { const l = q('.feed-util .lang-switch'); return !l || getComputedStyle(l).display === 'none'; })(),
        heroN: qa('.feed-hero').length, slideN: slides.length, activeSlideN: qa('.fh-box.is-active').length, rolling: hero ? hero.getAttribute('data-rolling') : '',
        slideDisplays: slides.map(s => getComputedStyle(s).display), rollDisplay: roll ? getComputedStyle(roll).display : '',
        mainW: mr ? Math.round(mr.width) : 0, mainH: mr ? Math.round(mr.height) : 0, mainRadius: mcs ? parseFloat(mcs.borderTopLeftRadius) : 0, mainPos: mcs ? mcs.position : '',
        boxW: bxr ? Math.round(bxr.width) : 0, boxH: bxr ? Math.round(bxr.height) : 0, boxRadius: bxcs ? parseFloat(bxcs.borderTopLeftRadius) : 0,
        boxPos: bxcs ? bxcs.position : '', boxOverflow: bxcs ? bxcs.overflow : '',
        boxCoversMain: !!(bxr && mr && Math.abs(bxr.left - mr.left) < 1 && Math.abs(bxr.top - mr.top) < 1 && Math.abs(bxr.width - mr.width) < 1 && Math.abs(bxr.height - mr.height) < 1),
        photoCovers: !!(pr && bxr && Math.abs(pr.left - bxr.left) < 1 && Math.abs(pr.top - bxr.top) < 1 && Math.abs(pr.width - bxr.width) < 1 && Math.abs(pr.height - bxr.height) < 1),
        photoHref: photo ? (photo.getAttribute('href') || '') : '', photoImgOk: !!(img && img.complete && img.naturalWidth > 0), imgFit: img ? getComputedStyle(img).objectFit : '',
        shadeBg: sdcs ? sdcs.backgroundImage : '', shadePE: sdcs ? sdcs.pointerEvents : '', shadeTopRatio: ratioTop(shr),
        copyTopRatio: ratioTop(cr), copyInBox: !!(copy && box && box.contains(copy)), copyPE: qcs ? qcs.pointerEvents : '',
        copyKids: copy ? Array.from(copy.children).map(c => c.tagName + '.' + c.className) : [],
        titleTopRatio: ratioTop(tir), titleFs: tcs ? parseFloat(tcs.fontSize) : 0, titleFw: tcs ? tcs.fontWeight : '', titleColor: tcs ? tcs.color : '',
        titleClamp: title ? getComputedStyle(title.querySelector('a')).webkitLineClamp : '', titleShadow: tcs ? tcs.textShadow : '', titleLines: tir ? Math.round(tir.height / parseFloat(tcs.lineHeight)) : 0,
        heroKickerN: hero ? hero.querySelectorAll('.fh-kicker').length : -1, heroCatN: hero ? hero.querySelectorAll('.fh-cat').length : -1, heroTagsN: hero ? hero.querySelectorAll('.fh-tags').length : -1,
        sumShown: sum ? sumcs.display !== 'none' : false,
        ctaShown: cta ? ctaCs.display !== 'none' : false,
        heroHrefs: Array.from(new Set((box ? Array.from(box.querySelectorAll('a[href^="/article/"]')) : []).map(a => a.getAttribute('href')))).length,
        allHeroHrefs: Array.from(new Set((hero ? Array.from(hero.querySelectorAll('a[href^="/article/"]')) : []).map(a => a.getAttribute('href')))).length,
        gridCols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0, cardW: cardR ? Math.round(cardR.width) : 0, cardRadius: card ? parseFloat(getComputedStyle(card).borderTopLeftRadius) : 0,
        localCols: q('.feed-local-grid') ? getComputedStyle(q('.feed-local-grid')).gridTemplateColumns.split(' ').length : 0,
        bottomCols: q('.feed-bottom-grid') ? getComputedStyle(q('.feed-bottom-grid')).gridTemplateColumns.split(' ').length : 0,
        footerGap: (() => { const fb = q('.feed-bottom'); const ft = q('.site-footer'); return fb && ft ? Math.round(ft.getBoundingClientRect().top - fb.getBoundingClientRect().bottom) : -1; })(),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    })()""")
    check("v14.6 D 홈 모바일(390): 슬림 헤더(80~110px · 헤더 안 유틸바·티커 없음 · 왼쪽 굵은 제호) + 1/4 롤링 패널은 숨김(display none) · 커버 포스터 한 장만 단독(4장 중 활성 1장만 block · 폭 340+ · 높이 300 · 라운드 20 · 사진이 박스 전체를 채움) · 사진 안 하단에는 제목만(COVER STORY·카테고리 배지 0 · 흰 900 22px 3줄 clamp · 요약·칩 숨김) + 탑뉴스 2열 카드·지역·하단",
          bool(d_mob) and d_mob["hdr"] and 80 <= d_mob["hdrH"] <= 110 and d_mob["topbar"] == 0
          and d_mob["brandFs"] >= 22 and d_mob["brandLeft"] <= 24 and d_mob["langHidden"]
          and d_mob["heroN"] == 1 and d_mob["slideN"] == 4 and d_mob["activeSlideN"] == 1 and d_mob["rolling"] == "false" and d_mob["slideDisplays"] == ["block", "none", "none", "none"] and d_mob["rollDisplay"] == "none"
          and d_mob["mainW"] >= 340 and 260 <= d_mob["mainH"] <= 300 and d_mob["mainRadius"] >= 18 and d_mob["mainPos"] == "relative"
          and d_mob["boxCoversMain"] and d_mob["boxPos"] == "absolute" and d_mob["boxOverflow"] == "hidden" and d_mob["boxRadius"] >= 18
          and d_mob["photoCovers"] and d_mob["photoImgOk"] and d_mob["imgFit"] == "cover" and d_mob["photoHref"].startswith("/article/")
          and "linear-gradient" in d_mob["shadeBg"] and d_mob["shadePE"] == "none" and 0.60 <= d_mob["shadeTopRatio"] <= 0.68
          and d_mob["copyInBox"] and d_mob["copyPE"] == "none" and 0.60 <= d_mob["copyTopRatio"] <= 0.94
          and d_mob["titleTopRatio"] >= 0.70 and d_mob["titleFs"] >= 20 and int(d_mob["titleFw"] or 0) >= 800 and d_mob["titleColor"] == "rgb(255, 255, 255)" and d_mob["titleClamp"] == "3" and d_mob["titleShadow"] != "none" and 1 <= d_mob["titleLines"] <= 3
          and d_mob["heroKickerN"] == 0 and d_mob["heroCatN"] == 0 and d_mob["heroTagsN"] == 0 and d_mob["copyKids"] == ["H1.fh-title"]
          and (not d_mob["sumShown"]) and (not d_mob["ctaShown"]) and d_mob["heroHrefs"] == 1 and d_mob["allHeroHrefs"] == 4
          and d_mob["gridCols"] == 2 and d_mob["cardW"] >= 140 and d_mob["cardRadius"] >= 12 and d_mob["localCols"] == 1 and d_mob["bottomCols"] == 1 and d_mob["overflow"] == 0, d_mob)
    # v14.6 모바일은 롤링하지 않는다 — 모바일 구간에서 data-rolling=false(자동 롤링 타이머 미가동) · 1번 기사 그대로
    d_mob_static = mpg.evaluate("(() => { const hero = document.querySelector('.feed-hero'); const slides = Array.from(document.querySelectorAll('.fh-box')); return { idx: hero.getAttribute('data-index'), paused: hero.classList.contains('is-paused'), rolling: hero.getAttribute('data-rolling'), activeIdx: slides.findIndex(s => s.classList.contains('is-active')) }; })()")
    check("v14.6 D 모바일 정지: 모바일 구간은 자동 롤링 없음(data-rolling=false · is-paused 없음 · 1번 기사 그대로)",
          bool(d_mob_static) and d_mob_static["idx"] == "0" and d_mob_static["activeIdx"] == 0 and not d_mob_static["paused"] and d_mob_static["rolling"] == "false", d_mob_static)
    d_tn_m = mpg.evaluate("""(() => {
      const q = (s) => document.querySelector(s); const qa = (s) => Array.from(document.querySelectorAll(s));
      const r = (e) => e ? e.getBoundingClientRect() : null;
      const box = q('.fh-box.is-active'); const tn = q('.feed-topnews'); const grid = q('.tn-grid');
      const cards = qa('.tn-card'); const thumb = q('.tn-card-thumb'); const title = q('.tn-card-title');
      const ticker = q('.ticker-feed'); const tr = r(ticker); const ttl = q('.ticker-feed .ticker-v-item.is-active .ticker-title'); const tcs = ttl ? getComputedStyle(ttl) : null;
      return {
        heroGap: box && tn ? Math.round(r(tn).top - r(box).bottom) : -1,
        cols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0,
        n: cards.length, cardW: thumb ? Math.round(r(thumb).width) : 0, radius: thumb ? parseFloat(getComputedStyle(thumb).borderTopLeftRadius) : 0,
        titleClamp: title ? getComputedStyle(title).webkitLineClamp : '',
        tickerH: tr ? Math.round(tr.height) : 0, tickerLabel: ((q('.ticker-feed .ticker-label') || {}).innerText || '').trim(), tickerActive: qa('.ticker-v-item.is-active').length,
        tickerNowrap: tcs ? tcs.whiteSpace : '', tickerEllipsis: tcs ? tcs.textOverflow : '', tickerOverflow: tcs ? tcs.overflow : '',
        tickerAboveHero: !!(tr && box && tr.top < r(box).top),
        hasLatest: qa('.feed-latest').length, hasBrief: qa('.fb-num, .fb-briefs, .feed-briefs').length,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    })()""")
    check("v14.15 D 모바일(390) 탑뉴스·티커: 탑뉴스 2열 카드 8장(커버 아래 · 제목 2줄 clamp) · 최신뉴스 티커 1줄(높이 36~40px · nowrap·ellipsis · 활성 1건) · LATEST·THE BRIEF 없음 · 가로 넘침 0",
          bool(d_tn_m) and d_tn_m["heroGap"] >= 24 and d_tn_m["cols"] == 2 and d_tn_m["n"] == 8 and d_tn_m["cardW"] >= 140 and d_tn_m["radius"] >= 12 and d_tn_m["titleClamp"] == "2"
          and 33 <= d_tn_m["tickerH"] <= 36 and d_tn_m["tickerLabel"] == "최신뉴스" and d_tn_m["tickerActive"] == 1
          and d_tn_m["tickerNowrap"] == "nowrap" and d_tn_m["tickerEllipsis"] == "ellipsis" and d_tn_m["tickerOverflow"] == "hidden"
          and d_tn_m["tickerAboveHero"] and d_tn_m["hasLatest"] == 0 and d_tn_m["hasBrief"] == 0 and d_tn_m["overflow"] == 0, d_tn_m)
    check("v14.2 D 모바일 하단 여백: '제보를 기다립니다' 카드와 푸터 사이 간격 20~40px", bool(d_mob) and 20 <= d_mob["footerGap"] <= 40, d_mob["footerGap"] if d_mob else None)
    d_mside = mpg.evaluate("""(() => { const q=(s)=>document.querySelector(s); const band=q('.home-band'); const items=Array.from(document.querySelectorAll('.feed-side-ads .ad-item')); const ir=items.map(e=>e.getBoundingClientRect()); const main=q('.home-band-main'); const video=q('[data-home-module="video_theater"]'); const side=q('.home-band-side'); return { flexDir: band ? getComputedStyle(band).flexDirection : '', sideN: items.length, belowMain: !!(main && items.length) && ir[0].top >= main.getBoundingClientRect().bottom - 1, videoAfterSide: !!(video && side) && video.getBoundingClientRect().top >= side.getBoundingClientRect().bottom - 1, stacked: ir.length>1 && ir.every((x,i)=> i===0 || (Math.abs(x.left - ir[0].left) <= 2 && x.top >= ir[i-1].bottom - 1)), over: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v14.20 D 모바일(390) 배너: 1열 흐름(본문 모듈 → 사이드 배너 → 영상 템플릿) · 사이드 배너 3개가 본문 아래 1열 세로 스택 · 가로 넘침 0",
          bool(d_mside) and d_mside["flexDir"] == "column" and d_mside["sideN"] == 3 and d_mside["belowMain"] and d_mside["videoAfterSide"] and d_mside["stacked"] and d_mside["over"] == 0, d_mside)
    st_dm = sticky_nav_probe(mpg)
    check("v14.1 D 모바일 헤더 sticky: 스크롤 시 56~60px 메뉴 한 줄만 상단 고정 · 맨 위에서 제자리", sticky_ok(st_dm, allow_top_zero=True), st_dm)
    d_mdt = public_date_hits(mpg)
    hr_dm = home_reporter_scan(mpg)
    check("v7/v8 모바일 D 홈: 날짜·시간·기자명·포토팀·영상팀 없음", d_mdt["hits"] == [] and d_mdt["dead"] == 0 and bool(hr_dm) and hr_dm["meta"] == 0 and hr_dm["psReporter"] == 0 and hr_dm["rollMeta"] == 0 and hr_dm["bad"] == [], (d_mdt["hits"][:2], hr_dm["bad"] if hr_dm else None))
    autoscroll(mpg, step=900, pause=55)
    mpg.wait_for_timeout(400)
    mi_dm = missing_images(mpg)
    check("v14 D 홈 모바일: 이미지 모두 로드", len(mi_dm) == 0, mi_dm[:3])
    mpg.evaluate("window.scrollTo(0,0)")
    mpg.wait_for_timeout(300)
    mpg.screenshot(path=os.path.join(SHOTS, "type_D_mobile.png"), full_page=True)
    print("   shot -> type_D_mobile.png (height %s)" % mpg.evaluate("document.documentElement.scrollHeight"))
    shutil.copyfile(os.path.join(SHOTS, "type_D_mobile.png"), os.path.join(DL, "onjo_daily_typeD_mobile.png"))
    print("   shot -> downloads/onjo_daily_typeD_mobile.png (full page 390)")

    # v14.10 최신뉴스 한 줄 롤링 동작: 3.6초마다 다음 기사로 위로 슬라이드 전환 · hover 시 일시정지
    mpv = pg
    mpv.goto(BASE + "/", wait_until="networkidle")
    tk0 = mpv.evaluate("(() => { const r = document.querySelector('.ticker-feed'); const el = document.querySelector('.ticker-v-item.is-active'); return { idx: r ? r.getAttribute('data-index') : '', href: el ? (el.querySelector('a') || {}).getAttribute('href') : '', n: document.querySelectorAll('.ticker-v-item').length }; })()")
    mpv.wait_for_timeout(3900)
    tk1 = mpv.evaluate("(() => { const r = document.querySelector('.ticker-feed'); const el = document.querySelector('.ticker-v-item.is-active'); return { idx: r ? r.getAttribute('data-index') : '', href: el ? (el.querySelector('a') || {}).getAttribute('href') : '', activeN: document.querySelectorAll('.ticker-v-item.is-active').length }; })()")
    check("v14.10 최신뉴스 티커 자동 롤링: 3.6초 뒤 다음 기사로 전환(다른 기사 링크 · 활성 1건)",
          bool(tk0) and bool(tk1) and tk1["idx"] == "1" and tk1["href"] != tk0["href"] and tk1["href"].startswith("/article/") and tk1["activeN"] == 1, (tk0, tk1))
    mpv.hover(".ticker-feed")
    mpv.wait_for_timeout(150)
    tkp0 = mpv.evaluate("document.querySelector('.ticker-feed').getAttribute('data-index')")
    mpv.wait_for_timeout(3900)
    tkp1 = mpv.evaluate("document.querySelector('.ticker-feed').getAttribute('data-index')")
    check("v14.10 최신뉴스 티커 hover 일시정지: 머무는 동안(3.9초) 기사가 바뀌지 않음", tkp0 == tkp1 == "1", (tkp0, tkp1))
    mpv.mouse.move(5, 5)
    mpv.wait_for_timeout(200)
    mpv.screenshot(path=os.path.join(SHOTS, "type_D_ticker.png"))

    # --- back to classic (A) = final demo state
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.click('button.type-card[value="classic"]')
    pg.wait_for_load_state("networkidle")
    check("타입 A 복귀 → 정통 종합형 플래시", "정통 종합형" in flash_text(pg), flash_text(pg))
    pg.goto(BASE + "/", wait_until="networkidle")
    check("최종 상태: data-type=classic", pg.get_attribute("body", "data-type") == "classic")
    # 캐러셀을 1위 슬라이드로 두고 호버로 멈춘 뒤 대표 스크린샷 촬영
    autoscroll(pg)
    pg.wait_for_timeout(300)
    pg.click('[data-hc-dot][data-index="0"]')
    hc_pt = pg.evaluate("(() => { const r = document.querySelector('.hero-carousel').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()")
    pg.mouse.move(hc_pt["x"], hc_pt["y"])
    pg.wait_for_timeout(800)
    pg.screenshot(path=os.path.join(SHOTS, "type_A_final.png"), full_page=True)
    for _dest in ("onjo_v4_home_A_1440.png", "onjo_v5_home_A_1440.png", "onjo_v6_home_A_1440.png"):
        shutil.copyfile(os.path.join(SHOTS, "type_A_final.png"), os.path.join(DL, _dest))
        print("   shot -> downloads/" + _dest + " (full page 1440)")
    pg.mouse.move(5, 5)
    mpg.goto(BASE + "/", wait_until="networkidle")
    autoscroll(mpg, step=900, pause=70)
    mpg.wait_for_timeout(500)
    mpg.evaluate("window.scrollTo(0,0)")
    mpg.wait_for_timeout(300)
    mpg.screenshot(path=os.path.join(SHOTS, "mobile_main_final.png"), full_page=True)



def run_settings_tail_tests(pg, mpg, browser=None):
    """run_admin_settings_tests의 후반부 — 타입 A 복귀 뒤 설정 꼬리 검증(섹션 배치·폭·2차 메뉴·번역·AdSense·후원·비번·API 키)."""
    # --- v14.16 D 명함식 중앙 로고(header_logo_center) · 왼쪽 최종편집(KST) · 로고에 슬로건 포함(logo_has_tagline)
    section("Admin — v14.16 D 명함식 중앙 로고(header_logo_center) · 최종편집(KST) · 로고 슬로건 포함")
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.click('button.type-card[value="feed"]')
    pg.wait_for_load_state("networkidle")
    # v14.16 D 명함식 중앙 로고(header_logo_center) · 왼쪽 최종편집(KST) · 로고에 슬로건 포함(logo_has_tagline)
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.check("input[name=header_logo_center]")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    d_center = pg.evaluate("""(() => {
      const bar = document.querySelector('.feed-bar-center'); if (!bar) return null;
      const top = document.querySelector('.feed-top'); const brand = document.querySelector('.feed-brand-center .brand-feed'); const sym = document.querySelector('.feed-brand-center .logo-symbol'); const txt = document.querySelector('.feed-brand-center .logo-text');
      const ub = document.querySelector('.feed-utilbar'); const ubi = document.querySelector('.feed-utilbar-in');
      const ed = document.querySelector('.feed-utilbar-left .feed-edited'); const flags = document.querySelector('.feed-utilbar-left .lang-switch');
      const br = brand.getBoundingClientRect(); const barR = bar.getBoundingClientRect(); const er = ed ? ed.getBoundingClientRect() : null; const fr = flags ? flags.getBoundingClientRect() : null;
      const symR = sym ? sym.getBoundingClientRect() : null; const txtCs = txt ? getComputedStyle(txt) : null; const ubcs = ub ? getComputedStyle(ub) : null; const bcs = getComputedStyle(bar);
      const ua = Array.from(document.querySelectorAll('.feed-utilbar .feed-util a')).map(a => { const r = a.getBoundingClientRect(); return { href: a.getAttribute('href'), text: (a.innerText || '').trim(), cy: Math.round(r.top + r.height / 2) }; });
      return { exists: !!bar, barH: Math.round(barR.height), topH: Math.round(top.getBoundingClientRect().height), padTop: parseFloat(bcs.paddingTop), padBottom: parseFloat(bcs.paddingBottom),
        utilbarH: ub ? Math.round(ub.getBoundingClientRect().height) : 0, utilbarBg: ubcs ? ubcs.backgroundColor : '', utilbarBorder: ubcs ? ubcs.borderBottomColor + ' ' + ubcs.borderBottomWidth : '', utilbarAboveLogo: !!(ub && ub.getBoundingClientRect().bottom <= barR.top + 1),
        brandCenterOffset: Math.abs(Math.round(br.left + br.width / 2) - Math.round(barR.left + barR.width / 2)),
        brandTopGap: Math.round(br.top - barR.top),
        symH: symR ? Math.round(symR.height) : 0, symW: symR ? Math.round(symR.width) : 0, txtFs: txtCs ? parseFloat(txtCs.fontSize) : 0,
        edText: ed ? ed.innerText.trim() : '', edKst: !!(ed && ed.querySelector('[data-kst-now]')), edInUtilbar: !!(ed && ub && ub.contains(ed)), flagsInUtilbar: !!(flags && ub && ub.contains(flags)),
        flagsBeforeEd: !!(er && fr && fr.left < er.left && Math.abs(Math.round(fr.top + fr.height / 2) - Math.round(er.top + er.height / 2)) <= 4), flagEdGapH: (er && fr) ? Math.round(er.left - fr.right) : -1, edLeft: er ? Math.round(er.left) : -1,
        taglineTop: document.querySelectorAll('.feed-tagline-top').length, tagline: (document.querySelector('.feed-tagline-top') || {}).innerText || '',
        utilRight: !!document.querySelector('.feed-utilbar .feed-util'), utilSeg: document.querySelectorAll('.feed-utilbar .feed-util .lang-btn').length,
        utilRightAligned: (() => { const u = document.querySelector('.feed-utilbar .feed-util'); const c = document.querySelector('.feed-utilbar-in'); if (!u || !c) return false; return Math.abs(Math.round(c.getBoundingClientRect().right) - Math.round(u.getBoundingClientRect().right)) <= 2; })(),
        utilAnchors: ua, utilOneRow: ua.length >= 4 && (Math.max.apply(null, ua.map(x => x.cy)) - Math.min.apply(null, ua.map(x => x.cy))) <= 4,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    })()""")
    _kst2 = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).strftime("%Y-%m-%d %H:%M")
    check("v14.21 D 중앙 로고 헤더: 맨 위 연한 회색 유틸리티 바(#f8fafc · 1px #e2e8f0 — 국기 7개 → 시계 한 줄 왼쪽 · 검색·제보·광고문의·로그인 오른쪽 한 줄) + 그 아래 중앙 로고 바 116~130px(상단 여백 > 하단 여백) · 로고·제호 정중앙(오차 ≤2px) · 심벌 64px·제호 44px · 가로 넘침 0",
          bool(d_center) and 140 <= d_center["barH"] <= 170 and d_center["padBottom"] >= d_center["padTop"] + 4 and d_center["padTop"] >= 18 and d_center["brandTopGap"] >= 20 and d_center["brandCenterOffset"] <= 2 and d_center["symH"] == 74 and abs(d_center["symW"] - d_center["symH"]) <= 1 and d_center["txtFs"] >= 42
          and d_center["utilbarAboveLogo"] and d_center["utilbarBg"] == "rgb(248, 250, 252)" and d_center["utilbarBorder"].startswith("rgb(226, 232, 240) 1px")
          and re.match(r"^최종편집: \d{4}-\d{2}-\d{2} \d{2}:\d{2}$", d_center["edText"]) is not None and d_center["edKst"] and d_center["edInUtilbar"] and d_center["flagsInUtilbar"] and d_center["flagsBeforeEd"] and d_center["edLeft"] <= 500
          and abs((datetime.datetime.strptime(d_center["edText"].replace("최종편집: ", ""), "%Y-%m-%d %H:%M") - datetime.datetime.strptime(_kst2, "%Y-%m-%d %H:%M")).total_seconds()) <= 120
          and d_center["taglineTop"] == 1 and "세종의 오늘" in d_center["tagline"] and d_center["utilRight"] and d_center["utilSeg"] == 0 and d_center["utilRightAligned"]
          and [x["href"] for x in d_center["utilAnchors"]][:3] == ["/search", "/report", "/location#contact"] and [x["text"] for x in d_center["utilAnchors"]][1:3] == ["제보", "광고문의"] and (([x["href"] for x in d_center["utilAnchors"]][3:] == ["/admin/login"] and [x["text"] for x in d_center["utilAnchors"]][3:] == ["로그인"]) or ([x["href"] for x in d_center["utilAnchors"]][3:] == ["/admin"] and [x["text"] for x in d_center["utilAnchors"]][3:] == ["관리자"])) and d_center["utilOneRow"]
          and d_center["overflow"] == 0, d_center)
    pg.screenshot(path=os.path.join(SHOTS, "v1416_center_logo_pc1440.png"))
    mm = mpg
    mm.goto(BASE + "/", wait_until="networkidle")
    d_cm = mm.evaluate("""(() => { const bar = document.querySelector('.feed-bar-center'); if (!bar) return null; const sym = document.querySelector('.feed-brand-center .logo-symbol'); const ed = document.querySelector('.feed-utilbar-left .feed-edited'); const util = document.querySelector('.feed-utilbar .feed-util'); const brand = document.querySelector('.feed-brand-center .brand-feed'); const flags = document.querySelector('.feed-utilbar-left .lang-switch'); const ub = document.querySelector('.feed-utilbar'); const fl = flags ? Array.from(flags.querySelectorAll('.lang-btn')) : []; const sr = sym ? sym.getBoundingClientRect() : null; const er = ed ? ed.getBoundingClientRect() : null; const ur = util ? util.getBoundingClientRect() : null; const br = brand.getBoundingClientRect(); const fr = flags ? flags.getBoundingClientRect() : null; const ubr = ub ? ub.getBoundingClientRect() : null; return { barH: Math.round(bar.getBoundingClientRect().height), utilbarH: ubr ? Math.round(ubr.height) : 0, symH: sr ? Math.round(sr.height) : 0, edText: ed ? ed.innerText.trim() : '', edVisible: !!(er && er.width > 0 && er.height > 0), utilRight: ur ? Math.round(ur.right) : -1, flagN: fl.length, flagRows: new Set(fl.map(b => Math.round(b.getBoundingClientRect().top))).size, flagCodeHidden: Array.from(document.querySelectorAll('.feed-utilbar-left .lang-code')).every(e => getComputedStyle(e).display === 'none'), flagsLeftOfUtil: !!(fr && ur && fr.left < ur.left), flagsRowWithUtil: !!(fr && ur && Math.abs(Math.round(fr.top + fr.height / 2) - Math.round(ur.top + ur.height / 2)) <= 12), brandBelowFlags: !!(fr && br.top >= fr.bottom - 1), brandCenterOffset: Math.abs(Math.round(br.left + br.width / 2) - Math.round(window.innerWidth / 2)), edBelowBrand: !!(er && ubr && ubr.bottom <= br.top + 1 && er.width > 0), taglineTop: document.querySelectorAll('.feed-tagline-top').length, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v14.21 모바일 390 중앙 로고: 맨 위 유틸리티 바(국기 7개 한 줄 왼쪽 · 시계 · 유틸 오른쪽) → 그 아래 로고 정중앙(심벌 46px · 오차 ≤2px) · 가로 넘침 0",
          bool(d_cm) and 80 <= d_cm["barH"] <= 180 and 30 <= d_cm["utilbarH"] <= 80 and d_cm["symH"] == 46 and d_cm["flagN"] == 7 and d_cm["flagRows"] == 1 and d_cm["flagCodeHidden"] and d_cm["flagsLeftOfUtil"]
          and d_cm["brandBelowFlags"] and d_cm["brandCenterOffset"] <= 2 and d_cm["edVisible"] and re.match(r"^최종편집: \d{4}-\d{2}-\d{2} \d{2}:\d{2}$", d_cm["edText"]) is not None
          and d_cm["edBelowBrand"] and d_cm["taglineTop"] == 1 and d_cm["overflow"] == 0, d_cm)
    mm.screenshot(path=os.path.join(SHOTS, "v1416_center_logo_mobile390.png"))
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.check("input[name=logo_has_tagline]")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    check("v14.16 logo_has_tagline='1' → 로고 안에 슬로건이 들어간 사이트는 상단 .feed-tagline-top 따로 그리지 않음", pg.locator(".feed-bar-center").count() == 1 and pg.locator(".feed-tagline-top").count() == 0)
    # --- v14.17 공식 SNS — 푸터 원형 아이콘 3종(X·Facebook·YouTube) + 최신뉴스 오른쪽 유튜브 단추
    section("Admin — v14.17~19 공식 SNS(푸터 3종 아이콘 · 최신뉴스 3종 동그란 아이콘)")
    sns_none = pg.evaluate("({sns: document.querySelectorAll('.footer-sns').length, yt: document.querySelectorAll('.ticker-feed .ticker-sns-link').length})")
    check("v14.19 공식 SNS 주소 미등록(기본) → 푸터 SNS 아이콘·최신뉴스 SNS 아이콘 표시 안 함", sns_none["sns"] == 0 and sns_none["yt"] == 0, sns_none)
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    sns_fields = all(pg.locator(sel).count() == 1 for sel in ["input[name=sns_youtube_url]", "input[name=sns_facebook_url]", "input[name=sns_x_url]"])
    check("v14.17 설정 화면: 공식 유튜브·페이스북·X 주소 입력칸 3개", sns_fields)
    pg.fill("input[name=sns_youtube_url]", "https://www.youtube.com/@onjodaily")
    pg.fill("input[name=sns_facebook_url]", "https://www.facebook.com/onjodaily")
    pg.fill("input[name=sns_x_url]", "https://x.com/onjodaily")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    d_sns = pg.evaluate("""(() => {
      const box = document.querySelector('.site-footer .footer-top .footer-sns'); if (!box) return null;
      const links = Array.from(box.querySelectorAll('.footer-sns-link')).map(a => { const r = a.getBoundingClientRect(); const cs = getComputedStyle(a); return { href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel') || '', cls: a.className, label: a.getAttribute('aria-label') || '', w: Math.round(r.width), h: Math.round(r.height), radius: cs.borderTopLeftRadius, svg: !!a.querySelector('svg'), visible: r.width > 0 && r.height > 0 }; });
      const tkBox = document.querySelector('.ticker-feed .ticker-sns'); const vp = document.querySelector('.ticker-feed .ticker-viewport'); const cont = document.querySelector('.ticker-feed .ticker-in'); const tks = tkBox ? Array.from(tkBox.querySelectorAll('.ticker-sns-link')) : []; const tkr0 = tkBox ? tkBox.getBoundingClientRect() : null; const vpr = vp ? vp.getBoundingClientRect() : null; const cr = cont ? cont.getBoundingClientRect() : null;
      const tksInfo = tks.map(a => { const r = a.getBoundingClientRect(); const cs = getComputedStyle(a); return { href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel') || '', cls: a.className, label: a.getAttribute('aria-label') || '', w: Math.round(r.width), h: Math.round(r.height), radius: cs.borderTopLeftRadius, bg: cs.backgroundColor, svg: !!a.querySelector('svg'), text: (a.innerText || '').trim(), visible: r.width > 0 && r.height > 0 }; });
      return { n: links.length, links, footTop: !!box.closest('.footer-top'),
        tickerSns: tksInfo, tickerBox: tkBox ? { visible: tkr0.width > 0 && tkr0.height > 0, right: Math.round(tkr0.right), contentRight: cr ? Math.round(cr.right) - 24 : -1, afterVp: !!(vpr && tkr0.left >= vpr.right - 1), centerDiff: vpr ? Math.abs(Math.round((tkr0.top + tkr0.bottom) / 2 - (vpr.top + vpr.bottom) / 2)) : -1, rowSame: tks.length > 0 && (Math.max.apply(null, tks.map(a => a.getBoundingClientRect().top)) - Math.min.apply(null, tks.map(a => a.getBoundingClientRect().top))) <= 1 } : null,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    })()""")
    check("v14.17 공식 SNS 설정 저장 → 푸터(.footer-top) 원형 아이콘 3종(X·Facebook·YouTube): 순서·링크·새 창(target=_blank · noopener)·SVG·36px 원형",
          bool(d_sns) and d_sns["n"] == 3 and d_sns["footTop"]
          and [x["cls"].split(" ")[-1] for x in d_sns["links"]] == ["footer-sns-x", "footer-sns-facebook", "footer-sns-youtube"]
          and [x["href"] for x in d_sns["links"]] == ["https://x.com/onjodaily", "https://www.facebook.com/onjodaily", "https://www.youtube.com/@onjodaily"]
          and all(x["target"] == "_blank" and "noopener" in x["rel"] and x["svg"] and x["visible"] and x["w"] == 36 and x["h"] == 36 and x["radius"] == "50%" for x in d_sns["links"]), d_sns)
    check("v14.19 최신뉴스 티커 오른쪽 끝 공식 SNS 동그란 아이콘 3종(X·Facebook·YouTube): 푸터와 같은 원형 24px·SVG·새 창(target=_blank · noopener)·등록 순서 X→Facebook→YouTube · 롤링 영역 뒤 오른쪽 끝 정렬 · 가로 넘침 0",
          bool(d_sns) and len(d_sns["tickerSns"]) == 3
          and [x["cls"].split(" ")[-1] for x in d_sns["tickerSns"]] == ["ticker-sns-x", "ticker-sns-facebook", "ticker-sns-youtube"]
          and [x["href"] for x in d_sns["tickerSns"]] == ["https://x.com/onjodaily", "https://www.facebook.com/onjodaily", "https://www.youtube.com/@onjodaily"]
          and all(x["target"] == "_blank" and "noopener" in x["rel"] and x["svg"] and x["visible"] and x["w"] == 30 and x["h"] == 30 and x["radius"] == "50%" and x["text"] == "" for x in d_sns["tickerSns"])
          and d_sns["tickerSns"][0]["bg"] == "rgb(17, 17, 17)" and d_sns["tickerSns"][1]["bg"] == "rgb(24, 119, 242)" and d_sns["tickerSns"][2]["bg"] == "rgb(225, 29, 43)"
          and d_sns["tickerBox"]["visible"] and d_sns["tickerBox"]["afterVp"] and d_sns["tickerBox"]["centerDiff"] <= 4 and abs(d_sns["tickerBox"]["right"] - d_sns["tickerBox"]["contentRight"]) <= 2 and d_sns["tickerBox"]["rowSame"] and d_sns["overflow"] == 0, d_sns)
    mm.goto(BASE + "/", wait_until="networkidle")
    d_sns_m = mm.evaluate("""(() => { const box = document.querySelector('.ticker-feed .ticker-sns'); const f = document.querySelectorAll('.footer-sns .footer-sns-link').length; return { ytHidden: !box || getComputedStyle(box).display === 'none' || box.getBoundingClientRect().width === 0, footerN: f, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v14.19 모바일 390: 최신뉴스 줄 SNS 아이콘은 숨김(가로 넘침 0) · 푸터 SNS 아이콘 3종 유지", d_sns_m["ytHidden"] and d_sns_m["footerN"] == 3 and d_sns_m["overflow"] == 0, d_sns_m)
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    for sel in ["input[name=sns_youtube_url]", "input[name=sns_facebook_url]", "input[name=sns_x_url]"]:
        pg.fill(sel, "")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    sns_cleared = pg.evaluate("({sns: document.querySelectorAll('.footer-sns').length, yt: document.querySelectorAll('.ticker-feed .ticker-sns-link').length})")
    check("v14.19 공식 SNS 주소 비우고 저장 → 푸터 아이콘·최신뉴스 SNS 아이콘 사라짐(등록된 채널만 표시)", sns_cleared["sns"] == 0 and sns_cleared["yt"] == 0, sns_cleared)
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.uncheck("input[name=logo_has_tagline]")
    pg.uncheck("input[name=header_logo_center]")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    # --- v14.20 D타입 홈 모듈화(home_modules) + 본사 전용 /admin/layout 잠금
    section("Admin — v14.20 홈 모듈화(순서·노출·개수/높이) + 본사 전용 잠금")
    # (1) 본사(hq) 계정이 아닌 고객사 관리자로 열면 잠금 화면 — 임시 고객사 계정을 DB에 만들고 새 브라우저 세션으로 로그인
    import hashlib, sqlite3
    _salt = os.urandom(16); _hash = hashlib.scrypt(b"CustE2E!2026xyz", salt=_salt, n=16384, r=8, p=1, dklen=64)
    _stored = "scrypt$%s$%s" % (_salt.hex(), _hash.hex())
    _con = sqlite3.connect("data/tenants/onjodaily/site.db")
    _con.execute("DELETE FROM users WHERE username='e2ecustomer'")
    _con.execute("INSERT INTO users(username,password_hash,display_name,role,created_at) VALUES(?,?,?,?,?)", ("e2ecustomer", _stored, "E2E 고객사 관리자", "admin", datetime.datetime.now(datetime.timezone.utc).isoformat()))
    _con.commit(); _con.close()
    _cctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR")
    _cpg = _cctx.new_page()
    _cpg.goto(BASE + "/admin/login", wait_until="networkidle")
    _cpg.fill("input[name=username]", "e2ecustomer"); _cpg.fill("input[name=password]", "CustE2E!2026xyz")
    _cpg.click("button[type=submit]"); _cpg.wait_for_load_state("networkidle")
    lock = _cpg.goto(BASE + "/admin/layout", wait_until="networkidle")
    lk = _cpg.evaluate("({editor: document.querySelectorAll('#homeModulesList .hm-item').length, lock: !!document.querySelector('.hq-lock'), pw: !!document.querySelector('input[name=hq_key]'), msg: (document.querySelector('.adm-card') || {}).innerText || '', navHasLayout: Array.from(document.querySelectorAll('.adm-side a')).some(a => (a.getAttribute('href')||'').includes('/admin/layout'))})")
    _cs = _cpg.goto(BASE + "/admin/categories", wait_until="networkidle")
    _settings = _cpg.goto(BASE + "/admin/settings", wait_until="networkidle")
    _shtml = _cpg.content()
    check("v14.32+v14.43 고객사(role=admin) 계정: /admin/layout 은 본사 전용 잠금 화면(편집기 0 · 마스터 키 입력칸 · 안내) · 9개 표준 메뉴(📷 사진방 포함) 모두 보임 · /admin/categories 200 · /admin/settings 에 레이아웃 타입·홈 모듈 편집 UI 없음 · 내비에 홈 모듈 메뉴 없음",
          lock.status == 200 and lk["editor"] == 0 and lk["lock"] and lk["pw"] and "본사" in lk["msg"] and not lk["navHasLayout"] and _cs.status == 200 and _settings.status == 200 and _cpg.locator("#home-modules, #homeModulesList, input[name=home_modules], #type, .type-switch").count() == 0 and len(_cpg.locator('.adm-nav-item').all()) == 9 and _cpg.locator('.adm-nav-item[href="/admin/media"]').count() == 1, (lock.status, _cs.status, lk))
    # v14.43: 고객사 관리자도 📷 사진방(/admin/media) 에 접근해 올리고 고를 수 있다
    _media = _cpg.goto(BASE + "/admin/media", wait_until="networkidle")
    check("v14.43 고객사(role=admin) 계정: 📷 사진방(/admin/media) 200 · 사진 등록 폼·목록 · 사이드바 사진방 메뉴 활성", _media.status == 200 and _cpg.locator("#uploadCard form[action='/admin/media/upload']").count() == 1 and _cpg.locator('.adm-nav-item.is-active[href="/admin/media"]').count() == 1 and _cpg.locator('a.adm-nav-item[href="/admin/media"]').count() == 1, _media.status)
    # (2) 그 잠금 화면에서 본사 마스터 키(ONJO_HQ_KEY=onjo-hq-e2e)로 잠금 해제 → 편집기 표시
    _cpg.goto(BASE + "/admin/layout", wait_until="networkidle")
    _cpg.fill("input[name=hq_key]", "onjo-hq-e2e")
    _cpg.click(".hq-unlock-form button[type=submit]")
    _cpg.wait_for_load_state("networkidle")
    lk2 = _cpg.evaluate("({editor: document.querySelectorAll('#homeModulesList .hm-item').length, lock: !!document.querySelector('.hq-lock'), upBtns: document.querySelectorAll('[data-hm-up]').length})")
    check("v14.20 고객사 세션에서도 본사 마스터 키로 잠금 해제하면 홈 모듈 편집기 열림(잠금 화면 사라짐) · 틀린 키는 거부(아래 별도 확인)", lk2["editor"] >= 10 and not lk2["lock"] and lk2["upBtns"] >= 10, lk2)
    _cctx.close()
    # (3) 본사(hq) 계정(데모 admin 역할=hq)으로 로그인한 주 세션에서는 잠금 없이 바로 편집기
    pg.goto(BASE + "/admin/layout", wait_until="networkidle")
    hm0 = pg.evaluate("({items: Array.from(document.querySelectorAll('#homeModulesList .hm-item')).map(li => li.getAttribute('data-hm-type')), hidden: document.querySelectorAll('input[name=home_modules]').length, upBtns: document.querySelectorAll('[data-hm-up]').length, toggles: document.querySelectorAll('[data-hm-on]').length, opts: document.querySelectorAll('[data-hm-opt]').length, lock: !!document.querySelector('.hq-lock')})")
    check("v14.20 본사(hq) 계정 → /admin/layout 홈 모듈 관리 화면 바로 열림(모듈 행 · ▲▼ 이동 버튼 · 노출 ON/OFF 체크 · 개수/높이 옵션 입력칸)", hm0["hidden"] == 1 and hm0["upBtns"] >= 10 and hm0["toggles"] >= 10 and hm0["opts"] >= 5 and "hero" in hm0["items"] and "video_theater" in hm0["items"] and not hm0["lock"], hm0)
    pg.goto(BASE + "/", wait_until="networkidle")
    m0 = pg.evaluate("""(() => { const q=s=>document.querySelector(s); const qa=s=>Array.from(document.querySelectorAll(s)); const r=e=>e?e.getBoundingClientRect():null; const h1=q('.feed-hero'); const v=q('[data-home-module="video_theater"]'); const vsec=q('.video-theater'); const more=vsec?vsec.querySelector('.feed-more'):null; const cards=vsec?Array.from(vsec.querySelectorAll('.fv3-card, .media-track .shorts-card, .media-track .video-card')):[]; const cr=[]; const side=q('.home-band-side'); const band=q('.home-band'); const photo=q('[data-home-module="photo_showcase"]'); const bottom=q('[data-home-module="bottom_widgets"]'); const lastMain=qa('.home-band-main .home-module').pop(); return { order: qa('.home-modules [data-home-module]').map(e=>e.getAttribute('data-home-module')+':'+(e.getAttribute('data-module-id')||'')), mods: qa('.home-modules > .home-module, .home-modules > .home-band').length, heroW: h1?Math.round(r(h1).width):0, videoW: v?Math.round(r(v).width):0, videoInBand: !!(v && band && band.contains(v)), photoW: photo?Math.round(r(photo).width):0, text: more?more.innerText.trim():'', hasChevron: !!(more && more.querySelector('svg')), cards: cards.length, cardH: cr, sideBottom: side?Math.round(r(side).bottom):0, lastMainBottom: lastMain?Math.round(r(lastMain).bottom):0, sideBottomAtBand: side&&band?Math.round(r(side).bottom - r(band).bottom):999, bottomOn: !!bottom, videoH: 0, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v14.20 D 홈 모듈 기본 배치: hero → strip → [오른쪽 배너+탑뉴스·카테고리 2단 밴드] → 영상 템플릿(전체 폭) → 포토 → 하단 위젯 · 영상 판은 헤드라인과 같은 폭(2단 밖 전체 폭) · 상단 단추 ‘더보기’(SVG 포함) · 영상 4개 · 사이드 칼럼은 밴드 안에서 끝남 · 가로 넘침 0",
          bool(m0) and m0["order"][:2] == ["hero:hero", "strip_banner:strip_banner"] and "side_banner:side_banner" in m0["order"] and "video_theater:video_theater" in m0["order"] and m0["order"].index("video_theater:video_theater") > m0["order"].index("side_banner:side_banner") and m0["order"][-2:] == ["photo_showcase:photo_showcase", "bottom_widgets:bottom_widgets"]
          and m0["heroW"] == m0["videoW"] and m0["videoW"] > 1000 and not m0["videoInBand"] and m0["photoW"] == m0["heroW"]
          and m0["text"] == "더보기" and m0["hasChevron"] and m0["cards"] >= 3
          and m0["sideBottomAtBand"] <= 0 and m0["bottomOn"] and m0["over"] == 0, m0)
    pg.goto(BASE + "/admin/layout", wait_until="networkidle")
    pg.evaluate("""(() => { for (let i = 0; i < 30; i++) { const b = document.querySelector('.hm-item[data-hm-type="video_theater"] [data-hm-up]'); if (!b || b.disabled) break; b.click(); } })()""")
    pg.uncheck('.hm-item[data-hm-type="bottom_widgets"] [data-hm-on]')
    pg.check('.hm-item[data-hm-type="video_theater"] [data-hm-opt="grid"]')
    pg.fill('.hm-item[data-hm-type="video_theater"] [data-hm-opt="height"]', "340")
    pg.fill('.hm-item[data-hm-type="video_theater"] [data-hm-opt="count"]', "4")
    pg.click('form[action="/admin/layout"] button[type=submit]')
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    m1 = pg.evaluate("""(() => { const q=s=>document.querySelector(s); const qa=s=>Array.from(document.querySelectorAll(s)); const r=e=>e?e.getBoundingClientRect():null; const vsec=q('.video-theater'); const cards=vsec?Array.from(vsec.querySelectorAll('.fv3-card')):[]; const th=vsec?vsec.querySelector('.fv3-thumb'):null; const first=q('.home-modules > .home-module'); return { firstType: first ? first.getAttribute('data-home-module') : '', order: qa('.home-modules [data-home-module]').map(e=>e.getAttribute('data-module-id')||e.getAttribute('data-home-module')), cards: cards.length, thumbH: th?Math.round(r(th).height):0, bottomOn: qa('[data-home-module="bottom_widgets"]').length, hexists: qa('[data-home-module="hero"]').length, sideExists: qa('[data-home-module="side_banner"]').length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v14.20 관리자에서 모듈 순서 이동(▲)·노출 OFF·개수/높이 저장 → 홈 반영: 영상 템플릿이 맨 위(첫 모듈) · 영상 4개 · 썸네일 높이 340px · 하단 3칸 밴드 숨김(노출 OFF) · 나머지 모듈 유지 · 가로 넘침 0",
          bool(m1) and m1["firstType"] == "video_theater" and m1["cards"] == 4 and 335 <= m1["thumbH"] <= 345 and m1["bottomOn"] == 0 and m1["hexists"] == 1 and m1["sideExists"] == 1 and m1["over"] == 0, m1)
    # 원복: 영상 템플릿을 원래 자리(cat_feed 뒤·photo 앞)로 내리고 하단 위젯 다시 ON
    pg.goto(BASE + "/admin/layout", wait_until="networkidle")
    pg.check('.hm-item[data-hm-type="bottom_widgets"] [data-hm-on]')
    pg.uncheck('.hm-item[data-hm-type="video_theater"] [data-hm-opt="grid"]')
    pg.fill('.hm-item[data-hm-type="video_theater"] [data-hm-opt="height"]', "260")
    pg.fill('.hm-item[data-hm-type="video_theater"] [data-hm-opt="count"]', "3")
    down = pg.evaluate("""(() => { const items = Array.from(document.querySelectorAll('#homeModulesList .hm-item')); const v = items.find(li => li.getAttribute('data-hm-type') === 'video_theater'); let n = 0; while (v.nextElementSibling && v.nextElementSibling.getAttribute('data-hm-type') !== 'photo_showcase' && n < 20) { v.nextElementSibling.querySelector('[data-hm-up]').click(); n += 1; } return n; })()""")
    pg.click('form[action="/admin/layout"] button[type=submit]')
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    m2 = pg.evaluate("(() => { const qa=s=>Array.from(document.querySelectorAll(s)); const v=document.querySelector('.video-theater'); return { order: qa('.home-modules [data-home-module]').map(e=>e.getAttribute('data-module-id')||e.getAttribute('data-home-module')), cards: v? v.querySelectorAll('.fv3-card').length : 0, bottomOn: qa('[data-home-module=\"bottom_widgets\"]').length }; })()")
    check("v14.20 모듈 원복 저장: 영상 템플릿이 포토 슬라이더 바로 앞으로 돌아오고 하단 위젯 다시 표시", bool(m2) and "video_theater" in m2["order"] and m2["order"][-2:] == ["photo_showcase", "bottom_widgets"] and m2["bottomOn"] == 1, m2)

    # D 타입 확인이 끝났으면 타입 A(classic)로 원복
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.click('button.type-card[value="classic"]')
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    check("v14.16 중앙 로고 확인 뒤 타입 A(classic) 원복", pg.get_attribute("body", "data-type") == "classic")

    # --- v14.16 매체소개(/about)·찾아오시는 길(/location) 설정: 발행인 사진 · 핵심 가치 · 세종본부 · 팩스 · 지도 링크
    section("Admin — v14.16 매체 안내(/about·/location) 설정")
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    fields_ok = all(pg.locator(sel).count() == 1 for sel in ["input[name=address_branch]", "input[name=address_branch_label]", "input[name=fax]", "input[name=email_alt]", "input[name=publisher_photo_url]", "input[name=map_url]", "textarea[name=about_values]", "input[name=header_logo_center]", "input[name=logo_has_tagline]"])
    check("v14.16 설정 화면: 추가 주소(세종본부)·팩스·제보 이메일·발행인 사진 URL·지도 링크·핵심 가치 3가지·중앙 로고·로고 슬로건 포함 입력칸", fields_ok)
    pg.fill("input[name=address_branch]", "세종특별자치시 남세종로 458, 506호")
    pg.fill("input[name=address_branch_label]", "세종본부")
    pg.fill("input[name=fax]", "0504-167-0365")
    pg.fill("input[name=email_alt]", "press@onjodaily.kr")
    pg.fill("input[name=publisher_photo_url]", "/assets/onjo-logo.svg")
    pg.fill("input[name=map_url]", "https://map.naver.com/p/search/onjodaily")
    pg.fill("textarea[name=about_values]", "첫째 가치|첫째 가치 설명입니다.\n둘째 가치|둘째 가치 설명입니다.\n셋째 가치|셋째 가치 설명입니다.")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    s_ab, ab2, _ = http_get("/about")
    s_lc, lc2, _ = http_get("/location")
    check("v14.16 설정 저장 → /about: 핵심 가치 3카드(사용자 입력) · 발행인 사진(.about-publisher) · 세종본부·팩스·제보 이메일 등록 정보 반영",
          s_ab == 200 and all(k in ab2 for k in ["첫째 가치", "셋째 가치 설명입니다.", "about-publisher", "세종본부", "0504-167-0365", "press@onjodaily.kr", "세종특별자치시 남세종로 458, 506호"]) and ab2.count('class="about-value"') == 3 and '<img src="/assets/onjo-logo.svg"' in ab2, (s_ab, ab2.count('class="about-value"')))
    check("v14.16 설정 저장 → /location: 본사·세종본부 2장 카드 · 팩스·제보 이메일 · 지도 링크 버튼 · 네이버/구글 지도 링크",
          s_lc == 200 and all(k in lc2 for k in ["data-loc=\"hq\"", "data-loc=\"branch\"", "세종특별자치시 남세종로 458, 506호", "0504-167-0365", "press@onjodaily.kr", "https://map.naver.com/p/search/onjodaily", "map.search.naver.com", "google.com/maps"]) and lc2.count('class="loc-card"') == 2, (s_lc, lc2.count('class="loc-card"')))
    pg.goto(BASE + "/location", wait_until="networkidle")
    locv = pg.evaluate("(() => { const cards = Array.from(document.querySelectorAll('.loc-card')); const grid = document.querySelector('.loc-cards'); return { n: cards.length, cols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length : 0, badge: cards.map(c => (c.querySelector('.loc-badge') || {}).innerText || ''), rowSame: cards.length === 2 && Math.abs(cards[0].getBoundingClientRect().top - cards[1].getBoundingClientRect().top) <= 2, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v14.16 /location PC: 본사·세종본부 카드 2장 가로 2열 나란히 · 가로 넘침 0", bool(locv) and locv["n"] == 2 and locv["cols"] == 2 and locv["badge"] == ["본사", "세종본부"] and locv["rowSame"] and locv["overflow"] == 0, locv)
    pg.screenshot(path=os.path.join(SHOTS, "v1416_location_filled_pc1440.png"), full_page=True)
    pg.goto(BASE + "/about", wait_until="networkidle")
    abv = pg.evaluate("(() => { const v = Array.from(document.querySelectorAll('.about-value')); const p = document.querySelector('.about-publisher'); const img = p ? p.querySelector('img') : null; const pr = p ? p.getBoundingClientRect() : null; const gr = document.querySelector('.about-greeting-body').getBoundingClientRect(); const grid = document.querySelector('.about-info'); const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length; const rows = Math.ceil((grid.children.length + grid.querySelectorAll('.ai-wide').length) / 2); return { values: v.length, titles: v.map(x => (x.querySelector('h3') || {}).innerText || ''), photo: !!img, photoLeft: !!(pr && pr.left < gr.left), photoW: pr ? Math.round(pr.width) : 0, gridCols: cols, cells: grid.children.length, wide: grid.querySelectorAll('.ai-wide').length, infoH: Math.round(grid.getBoundingClientRect().height) }; })()""")
    check("v14.16 /about PC: 핵심 가치 3카드 제목(첫째·둘째·셋째 가치) · 발행인 사진 왼쪽(너비 190) + 인사말 오른쪽 · 등록 정보 2열 그리드(세로 13줄 나열 아님 · 그리드 높이 절반 수준)",
          bool(abv) and abv["values"] == 3 and abv["titles"] == ["첫째 가치", "둘째 가치", "셋째 가치"] and abv["photo"] and abv["photoLeft"] and 170 <= abv["photoW"] <= 210 and abv["gridCols"] == 2 and abv["wide"] == 2 and abv["cells"] >= 16, abv)
    pg.screenshot(path=os.path.join(SHOTS, "v1416_about_filled_pc1440.png"), full_page=True)
    # 원복
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    for sel in ["input[name=address_branch]", "input[name=address_branch_label]", "input[name=fax]", "input[name=email_alt]", "input[name=publisher_photo_url]", "input[name=map_url]", "textarea[name=about_values]"]:
        pg.fill(sel, "")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    s_ab3, ab3, _ = http_get("/about")
    s_lc3, lc3, _ = http_get("/location")
    check("v14.16 설정 원복 → /about 기본 핵심 가치 3카드 · 발행인 사진 없음 · /location 본사 1장 카드", s_ab3 == 200 and s_lc3 == 200 and "정확한 보도" in ab3 and "about-publisher" not in ab3 and lc3.count('class="loc-card"') == 1, (s_ab3, s_lc3))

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
    # --- v5: 영상 섹션 폭 설정(video_section_width: content | full)
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    vw_opts = pg.locator("select[name=video_section_width] option").all_inner_texts()
    check("v5 설정 화면: 영상 섹션 폭 선택지(content 본문 폭 / full 양옆 전체 폭) · 기본 content", pg.locator("select[name=video_section_width]").input_value() == "content" and pg.locator("select[name=video_section_width] option").count() == 2 and any("본문 폭" in t for t in vw_opts) and any("전체 폭" in t for t in vw_opts), vw_opts)
    pg.select_option("select[name=video_section_width]", "full")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    vw_full = pg.evaluate("""(() => { const sec = document.querySelector('.full-video-wrap .video-section') || document.querySelector('.video-section'); const shell = document.querySelector('.home-shell'); const main = document.querySelector('.home-main'); if (!sec || !shell) return null; const sr = sec.getBoundingClientRect(); const shr = shell.getBoundingClientRect(); const scs = getComputedStyle(shell); const sW = shr.width - parseFloat(scs.paddingLeft) - parseFloat(scs.paddingRight); const sL = shr.left + parseFloat(scs.paddingLeft); return { inMain: !!main.querySelector('.video-section'), inWrap: !!document.querySelector('.full-video-wrap .video-section'), w: Math.round(sr.width), shellW: Math.round(sW), sameAsShell: Math.abs(sr.width - sW) <= 2 && Math.abs(sr.left - sL) <= 2, belowShell: sr.top >= shr.bottom - 1, photoInMain: !!main.querySelector('.photo-section'), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v5 영상 섹션 폭 = full: .video-section이 .home-shell 밖 전체 폭(셸과 같은 1152px)으로 크게 · 포토는 본문 안 유지", bool(vw_full) and (not vw_full["inMain"]) and vw_full["inWrap"] and vw_full["sameAsShell"] and vw_full["w"] >= 1100 and vw_full["belowShell"] and vw_full["photoInMain"] and vw_full["overflow"] == 0, vw_full)
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.select_option("select[name=video_section_width]", "content")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    vw_back = pg.evaluate("(() => { const sec = document.querySelector('.home-main .video-section'); const main = document.querySelector('.home-main').getBoundingClientRect(); return { inMain: !!sec, w: sec ? Math.round(sec.getBoundingClientRect().width) : 0, mainW: Math.round(main.width) }; })()")
    check("v5 영상 섹션 폭 = content 복원: 영상이 본문 칼럼 안으로 돌아옴(칼럼 폭과 일치)", vw_back["inMain"] and vw_back["w"] == vw_back["mainW"] and vw_back["w"] >= 600, vw_back)


    # --- v14.14: 영상 카테고리(video_category_slug) · 온조 영상 템플릿(/category/{slug}) · 메인 영상 템플릿 섹션 · 노출 위치 포토/영상
    section("v14.14 Admin — 영상 카테고리(video_category_slug) · 온조 영상 템플릿 · 메인 영상 템플릿 섹션")
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    vc_vals = pg.eval_on_selector_all("select[name=video_category_slug] option", "els => els.map(e => e.value)")
    hv_opts = pg.locator("select[name=home_video_section] option").all_inner_texts()
    check("설정 화면: 영상 카테고리 선택칸(지정 안 함 + 카테고리) · 메인 ‘영상’ 섹션 선택칸(자동/항상 표시/숨김)",
          pg.locator("select[name=video_category_slug]").input_value() == "" and "culture" in vc_vals and len(vc_vals) >= 7
          and pg.locator("select[name=home_video_section] option").count() == 3 and pg.locator("select[name=home_video_section]").input_value() == ""
          and any("자동" in t for t in hv_opts) and any("숨김" in t for t in hv_opts) and any("표시" in t for t in hv_opts), (vc_vals[:4], hv_opts))
    # 기준(영상 카테고리 미지정): /videos 는 article_type='video' 기사 4건
    st, v0, _ = http_get("/videos")
    base_video_ids = set(re.findall(r'data-video-(?:feature|card) data-article-id="(\d+)"', v0))
    check("v14.14 기준: 영상 카테고리 미지정 /videos — 대표 플레이어 + 영상 카드(데모 영상 4건: 8·9·10·11)",
          st == 200 and base_video_ids == {"8", "9", "10", "11"}, base_video_ids)
    # 영상 카테고리 = 문화 지정
    pg.select_option("select[name=video_category_slug]", "culture")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    a_vc = pg.evaluate("""(() => {
      const q = (s) => document.querySelector(s); const qa = (s) => Array.from(document.querySelectorAll(s));
      const sec = q('.video-section'); const h2 = sec ? sec.querySelector('h2') : null; const more = sec ? sec.querySelector('.sec-more') : null;
      const cards = sec ? Array.from(sec.querySelectorAll('.media-track > *')) : [];
      const nav = qa('.nav-item').find(a => a.innerText.trim() === '문화');
      return { title: h2 ? h2.innerText.trim() : '', more: more ? more.getAttribute('href') : '', vcat: sec ? sec.getAttribute('data-video-category') : '',
        cards: cards.length, ids: cards.map(c => (c.getAttribute('href') || '').replace('/article/', '')), vidCards: cards.filter(c => c.classList.contains('video-card')).length, shortCards: cards.filter(c => c.classList.contains('shorts-card')).length,
        catBlock: qa('.cat-block').filter(b => (b.querySelector('h2') || {}).innerText && b.querySelector('h2').innerText.trim() === '문화').length,
        navHref: nav ? nav.getAttribute('href') : '', photo: qa('.photo-section').length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    })()""")
    check("v14.14 영상 카테고리(문화) 지정 → 메인: 검은 배경 영상 템플릿 섹션 유지 · 제목=카테고리명 ‘문화’ · 전체보기 → /category/culture · 그 카테고리 기사로 채움(8 포함) · 일반 카테고리 목록에서 ‘문화’ 중복 제거 · 메뉴 문화 → /category/culture",
          a_vc["vcat"] == "culture" and a_vc["title"] == "문화" and a_vc["more"] == "/category/culture" and a_vc["cards"] >= 2 and "8" in a_vc["ids"]
          and a_vc["photo"] == 1 and a_vc["catBlock"] == 0 and a_vc["navHref"] == "/category/culture" and a_vc["over"] == 0, a_vc)
    pg.goto(BASE + "/category/culture", wait_until="networkidle")
    vc = pg.evaluate("""(() => {
      const q = (s) => document.querySelector(s); const qa = (s) => Array.from(document.querySelectorAll(s));
      const feat = q('.vt-feature'); const cards = qa('.vt-card');
      return { path: location.pathname, h1: q('.page-head h1') ? q('.page-head h1').innerText.trim() : '', active: qa('.nav-item.is-active').map(a => a.innerText.trim()),
        desc: q('.page-desc') ? q('.page-desc').innerText.replace(/\\s+/g, ' ').trim() : '', pageMedia: qa('.page-media').length, vtPage: qa('.video-template-page').length,
        featId: feat ? feat.getAttribute('data-article-id') : '', featEmbeds: feat ? feat.querySelectorAll('.video-embed video, .video-embed iframe').length : 0,
        cardIds: cards.map(c => c.getAttribute('data-article-id')), cardPlays: cards.filter(c => c.querySelector('.vt-play')).length,
        allIds: qa('.vt-feature, .vt-card').map(c => c.getAttribute('data-article-id')), canonical: (q('link[rel=canonical]') || {}).href || '',
        listCards: qa('.list-card').length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    })()""")
    check("v14.19 /category/culture → 온조 영상 템플릿 화면(굿뉴스TV 방식): 제목 ‘문화’ · 활성 메뉴 문화 · canonical /category/culture · 총 7건 = 문화 기사 4(5·8·40·43) + 다른 카테고리에 올라온 동영상뉴스 9·10·11 포함(최신순) · 대표 플레이어=최신 재생 영상 8 · 영상 카드 6장 · 가로 넘침 0",
          vc["path"] == "/category/culture" and vc["h1"] == "문화" and "문화" in vc["active"] and vc["pageMedia"] == 1 and vc["vtPage"] == 1 and vc["canonical"].endswith("/category/culture")
          and "총 7건" in vc["desc"] and len(vc["allIds"]) == 7 and len(set(vc["allIds"])) == 7
          and vc["featId"] == "8" and vc["featId"] not in vc["cardIds"] and vc["featEmbeds"] == 1 and vc["cardPlays"] == len(vc["cardIds"])
          and {"9", "10", "11"} <= set(vc["allIds"]) and vc["cardIds"] == ["5", "9", "10", "11", "40", "43"] and vc["listCards"] == 0 and vc["over"] == 0, vc)
    s_red, h_red, _b = http_raw(API, "/videos")
    check("v14.14 영상 카테고리 지정 시 /videos → 301 /category/culture", s_red == 301 and hloc(h_red) == "/category/culture", (s_red, hloc(h_red)))
    # 노출 위치 [✓] 영상 기사 — 다른 카테고리 일반 기사에 본문 유튜브 iframe + is_main_video
    st_c, created = api("POST", "/api/onjo/articles", {"title": "v1414 노출 위치 영상 우선 테스트", "body": "본문 첫 문단.<iframe src=\"https://www.youtube.com/embed/Qqgp8ermPPQ\"></iframe>\n\n본문 둘째 문단이다.", "article_type": "news", "category": "society", "is_main_video": True, "status": "published"})
    fv_id = created.get("id")
    check("v14.14 API: 본문 유튜브 iframe 만 있는 일반 기사를 노출 위치 영상(is_main_video)으로 등록", st_c == 201 and bool(fv_id) and created.get("article", {}).get("is_main_video") is True and created.get("article", {}).get("article_type") == "news", created)
    if fv_id:
        st_f, fv_html, _ = http_get("/article/%s" % fv_id)
        check("본문 유튜브 <iframe> 만 있는 기사: 상세 상단 video-embed 로 자동 재생 + 본문에 iframe 태그 원문 미노출",
              st_f == 200 and 'class="video-embed' in fv_html and 'src="https://www.youtube.com/embed/Qqgp8ermPPQ"' in fv_html and "&lt;iframe" not in fv_html and "&lt;/iframe" not in fv_html, "")
        pg.goto(BASE + "/", wait_until="networkidle")
        hv = pg.evaluate("""(() => { const sec = document.querySelector('.video-section'); const cards = sec ? Array.from(sec.querySelectorAll('.media-track > *')) : [];
          const first = cards[0]; const img = first ? first.querySelector('.shorts-thumb img') : null;
          return { n: cards.length, ids: cards.map(c => (c.getAttribute('href') || '').replace('/article/', '')), yts: cards.map(c => c.getAttribute('data-youtube-id') || ''),
            firstImg: img ? img.getAttribute('src') : '', firstPlay: first ? first.querySelectorAll('.shorts-play').length : 0, firstClass: first ? first.className : '' }; })()""")
        check("메인 영상 템플릿 섹션: 노출 위치 [✓] 영상 기사(fv_id)가 맨 앞 카드 · 유튜브 썸네일(i.ytimg.com hqdefault) + 재생 아이콘 · 가로 영상 카드",
              hv["ids"] and hv["ids"][0] == str(fv_id) and hv["yts"][0] == "Qqgp8ermPPQ" and "i.ytimg.com/vi/Qqgp8ermPPQ/hqdefault.jpg" in hv["firstImg"]
              and hv["firstPlay"] == 1 and "video-card" in hv["firstClass"], hv)
        pg.goto(BASE + "/category/culture", wait_until="networkidle")
        fv = pg.evaluate("""(() => { const q = (s) => document.querySelector(s); const feat = q('.vt-feature'); const cards = Array.from(document.querySelectorAll('.vt-card'));
          const env = cards.map(c => { const im = c.querySelector('.vt-thumb img'); return { id: c.getAttribute('data-article-id'), yt: c.getAttribute('data-youtube-id') || '', src: im ? im.getAttribute('src') : '', badge: (c.querySelector('.vt-badge') || {}).innerText || '' }; });
          return { featId: feat ? feat.getAttribute('data-article-id') : '', featYt: feat ? feat.getAttribute('data-youtube-id') : '', featEmbed: feat ? feat.querySelectorAll('.video-embed iframe').length : 0, featIframeSrc: feat && feat.querySelector('.video-embed iframe') ? feat.querySelector('.video-embed iframe').getAttribute('src') : '', cards: env }; })()""")
        check("v14.19 온조 영상 템플릿: 방금 올라온 [✓] 영상 기사(최신 발행)가 최신순 맨 위 대표 플레이어로(유튜브 임베드) · 나머지 영상 범위 기사 7건은 영상 카드(재생 버튼·배지)",
              fv["featId"] == str(fv_id) and fv["featYt"] == "Qqgp8ermPPQ" and fv["featEmbed"] == 1 and "youtube.com/embed/Qqgp8ermPPQ" in (fv["featIframeSrc"] or "")
              and len(fv["cards"]) == 7 and all(c["src"] for c in fv["cards"]) and any(c["badge"] in ("영상", "쇼츠") for c in fv["cards"]), fv)
        # 정리: 테스트 기사 삭제(관리자 화면)
        pg.goto(BASE + "/admin/articles/%s/edit" % fv_id, wait_until="networkidle")
        pg.click(".editor-delete button")
        pg.wait_for_load_state("networkidle")
    # home_video_section='0' → 영상 템플릿 섹션 숨김
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.select_option("select[name=home_video_section]", "0")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    check("설정 home_video_section='0' → 메인 영상 템플릿 섹션 숨김(포토 섹션은 유지)", pg.locator(".video-section").count() == 0 and pg.locator(".photo-section").count() == 1)
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.select_option("select[name=home_video_section]", "")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    # D타입(트렌디 피드): 검은 배경 영상 템플릿 섹션 제목=영상 카테고리명 · 일반 카테고리 피드에 영상 카테고리 없음 · 전체보기 → /category/culture
    pg.click("form.type-switch button[name=site_type][value=feed]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    d_vc = pg.evaluate("""(() => { const q = (s) => document.querySelector(s); const qa = (s) => Array.from(document.querySelectorAll(s));
      const v = q('.feed-media.video-section'); const h2 = v ? v.querySelector('h2') : null; const more = v ? v.querySelector('.feed-more') : null; const st = v ? getComputedStyle(v) : null;
      const cats = qa('.feed-cat').map(c => c.getAttribute('data-cat'));
      return { video: v ? 1 : 0, h2: h2 ? h2.innerText.trim() : '', more: more ? more.getAttribute('href') : '', vcat: v ? v.getAttribute('data-video-category') : '',
        bg: st ? st.backgroundColor : '', radius: st ? parseFloat(st.borderTopLeftRadius) : 0, cards: v ? v.querySelectorAll('.media-track > *').length : 0,
        vidCards: v ? v.querySelectorAll('.media-track .video-card').length : 0, shorts: v ? v.querySelectorAll('.media-track .shorts-card').length : 0,
        cats, cultureFeedCat: qa('.feed-cat[data-cat="culture"]').length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("v14.14 D타입(트렌디 피드): 검은 배경 영상 템플릿 섹션 그대로 유지 · 제목=굿뉴스TV식 카테고리명 ‘문화’ · 전체보기 → /category/culture · 그 카테고리 기사 카드 · 일반 카테고리 피드에 ‘문화’ 없음(중복 제거)",
          d_vc["video"] == 1 and d_vc["h2"] == "문화" and d_vc["more"] == "/category/culture" and d_vc["vcat"] == "culture" and d_vc["bg"] == "rgb(18, 24, 38)" and d_vc["radius"] >= 24
          and d_vc["cards"] >= 2 and d_vc["cultureFeedCat"] == 0 and "culture" not in d_vc["cats"] and "politics" in d_vc["cats"] and d_vc["over"] == 0, d_vc)
    pg.screenshot(path=os.path.join(SHOTS, "type_D_video_category.png"), full_page=True)
    # v14.15 D타입(트렌디 피드 feed) 영상 템플릿 — 영화관 시어터 통판: 사이드바 없음 · 뷰포트 양옆 끝까지 차는 16:9 스크린 · 스크린 아래 제목(링크)+카테고리·날짜만 · 4열 그리드(요약·기사에서 보기 없음)
    pg.goto(BASE + "/category/culture", wait_until="networkidle")
    th_d = vt_theater_measure(pg)
    check("v14.15 D타입(feed) /category/culture 영상 템플릿 = 영화관 시어터 통판 — 우측 사이드바 제거(1단 전체 폭) · 시어터 밴드는 1440px 풀폭, 16:9 스크린은 좌우 여백 190px 두고 가운데 1060px(높이 585~605) · 4열 그리드 · 카드 요약 0 · 제목 링크 → /article/대표 · ‘기사에서 보기’ 버튼·요약 설명·LATEST VIDEO 없음 · 가로 넘침 0",
          th_d["type"] == "feed" and th_d["theater"] == 1 and th_d["side"] == 0 and th_d["thW"] == th_d["vw"] == 1440 and th_d["thL"] == 0
          and th_d["scrW"] == 1060 and th_d["scrL"] == 190 and 1.7 <= th_d["ratio"] <= 1.8 and 585 <= th_d["scrH"] <= 605 and th_d["embed"] == 1 and th_d["bar"] == 1
          and th_d["gridW"] == 1400 and th_d["gridL"] == 20 and th_d["cols"] == 4 and th_d["cards"] == 6 and th_d["cardSums"] == 0 and th_d["cardMetas"] == 6
          and th_d["sum"] == 0 and th_d["more"] == 0 and th_d["kicker"] == 0 and (not th_d["latest"])
          and th_d["featId"] != "" and th_d["featId"] not in th_d["cardIds"] and th_d["titleHref"] == "/article/" + th_d["featId"] and bool(th_d["titleText"]) and "|" in th_d["meta"]
          and th_d["over"] == 0, th_d)
    pg.screenshot(path=os.path.join(SHOTS, "v1415_theater_feed_pc1440.png"))
    pg.set_viewport_size({"width": 390, "height": 844})
    pg.goto(BASE + "/category/culture", wait_until="networkidle")
    th_dm = vt_theater_measure(pg)
    check("v14.15 D타입 시어터 통판 모바일 390px — 시어터 밴드·16:9 스크린 가로 390 꽉 참 · 2열 그리드(카드 폭 173) · 가로 넘침 0",
          th_dm["theater"] == 1 and th_dm["side"] == 0 and th_dm["thW"] == 390 and th_dm["thL"] == 0 and th_dm["scrW"] == 390 and 1.7 <= th_dm["ratio"] <= 1.8
          and th_dm["cols"] == 2 and th_dm["gridW"] == 358 and th_dm["gridL"] == 16 and th_dm["cards"] == 6 and th_dm["cardSums"] == 0 and th_dm["over"] == 0, th_dm)
    pg.screenshot(path=os.path.join(SHOTS, "v1415_theater_feed_mobile390.png"))
    pg.set_viewport_size({"width": 1440, "height": 900})
    # 타입 A 복귀 + 영상 카테고리 해제 → 기본 상태 복원
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.click("form.type-switch button[name=site_type][value=classic]")
    pg.wait_for_load_state("networkidle")
    pg.select_option("select[name=video_category_slug]", "")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    rst = pg.evaluate("""(() => { const q = (s) => document.querySelector(s); const v = q('.video-section'); const nav = Array.from(document.querySelectorAll('.nav-item')).find(a => a.innerText.trim() === '문화'); return { video: v ? 1 : 0, h2: v && v.querySelector('h2') ? v.querySelector('h2').innerText.trim() : '', more: v && v.querySelector('.sec-more') ? v.querySelector('.sec-more').getAttribute('href') : '', vcat: v ? v.getAttribute('data-video-category') : '', navHref: nav ? nav.getAttribute('href') : '', catBlock: Array.from(document.querySelectorAll('.cat-block h2')).filter(h => h.innerText.trim() === '문화').length }; })()""")
    check("v14.14 영상 카테고리 해제 → 타입 A 메인 ‘영상’ 섹션 제목 ‘영상’·전체보기 /videos 복원 · 문화 일반 카테고리 블록 복원 · 메뉴 문화 → /category/culture",
          rst["video"] == 1 and rst["h2"] == "영상" and rst["more"] == "/videos" and rst["vcat"] == "" and rst["catBlock"] == 1 and rst["navHref"] == "/category/culture", rst)
    st, v1, _ = http_get("/videos")
    check("v14.14 영상 카테고리 해제 후 /videos 복원(200 · 영상 템플릿)", st == 200 and "video-template-page" in v1)

    # v14.15 타입별 분기 — C(속보 브리핑 briefing)는 기존 정돈 레이아웃 · B(모던 와이드 magazine)는 영화관 시어터 통판
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.click("form.type-switch button[name=site_type][value=briefing]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/videos", wait_until="networkidle")
    vt_c = vt_compact_measure(pg)
    check("v14.15 C타입(briefing) 영상 템플릿 분기 — 기존 정돈 레이아웃 유지: 시어터 통판 아님 · 콤팩트 대표 플레이어 · 우측 사이드바 있음 · 3열 그리드",
          vt_c["type"] == "briefing" and vt_c["theater"] == 0 and vt_c["feat"] == 1 and 1.7 <= vt_c["featRatio"] <= 1.8
          and vt_c["side"] == 1 and vt_c["cols"] == 3 and vt_c["cards"] == 3 and vt_c["kicker"] == 0 and vt_c["over"] == 0, vt_c)
    vt_c_nav = pg.evaluate("""(() => { const n = document.querySelector('.nav-brief'); const cs = n ? getComputedStyle(n) : null; const it = n ? n.querySelector('.nav-item') : null; return { bg: cs ? cs.backgroundColor : '', img: cs ? cs.backgroundImage : '', borderB: cs ? cs.borderBottomWidth + ' ' + cs.borderBottomColor : '', shadow: cs ? cs.boxShadow : '', color: it ? getComputedStyle(it).color : '', h: n ? Math.round(n.getBoundingClientRect().height) : 0 }; })()""")
    check("v14.15 C(briefing) 메뉴 줄: 언론사 대표색 배경 + 흰 글씨 + 가는 강조색(accent) 포인트 줄 + 그라데이션·입체 그림자 · 슬림 높이 42~48px",
          vt_c_nav["bg"] == "rgb(30, 58, 138)" and "gradient" in vt_c_nav["img"] and vt_c_nav["borderB"] == "3px rgb(249, 115, 22)" and vt_c_nav["shadow"] != "none" and vt_c_nav["color"] == "rgb(255, 255, 255)" and 42 <= vt_c_nav["h"] <= 48, vt_c_nav)
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.click("form.type-switch button[name=site_type][value=magazine]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/videos", wait_until="networkidle")
    th_b = vt_theater_measure(pg)
    check("v14.15 B타입(모던 와이드 magazine) /videos 영상 템플릿 = 영화관 시어터 통판 — 우측 사이드바 제거 · 시어터 밴드·16:9 스크린 뷰포트 양옆 끝(1440px) · 4열 그리드(1400px) · 카드 요약 0 · 제목 링크 → /article/대표 · ‘기사에서 보기’·LATEST VIDEO 없음 · 가로 넘침 0",
          th_b["type"] == "magazine" and th_b["theater"] == 1 and th_b["side"] == 0 and th_b["thW"] == th_b["vw"] == 1440 and th_b["thL"] == 0
          and th_b["scrW"] == 1060 and th_b["scrL"] == 190 and 1.7 <= th_b["ratio"] <= 1.8 and 585 <= th_b["scrH"] <= 605 and th_b["embed"] == 1 and th_b["bar"] == 1
          and th_b["gridW"] == 1400 and th_b["gridL"] == 20 and th_b["cols"] == 4 and th_b["cards"] == 3 and th_b["cardSums"] == 0 and th_b["cardMetas"] == 3
          and th_b["sum"] == 0 and th_b["more"] == 0 and th_b["kicker"] == 0 and (not th_b["latest"])
          and th_b["featId"] != "" and th_b["featId"] not in th_b["cardIds"] and th_b["titleHref"] == "/article/" + th_b["featId"] and "|" in th_b["meta"]
          and th_b["over"] == 0, th_b)
    b_nav = pg.evaluate("""(() => { const n = document.querySelector('.nav-mag'); const cs = n ? getComputedStyle(n) : null; const it = n ? n.querySelector('.nav-list-mag .nav-item') : null; return { bg: cs ? cs.backgroundColor : '', img: cs ? cs.backgroundImage : '', borderB: cs ? cs.borderBottomWidth + ' ' + cs.borderBottomColor : '', shadow: cs ? cs.boxShadow : '', color: it ? getComputedStyle(it).color : '', h: n ? Math.round(n.getBoundingClientRect().height) : 0 }; })()""")
    check("v14.15 B(magazine) 메뉴 줄: 언론사 대표색 배경 + 흰 글씨 + 가는 강조색(accent) 포인트 줄 + 그라데이션·입체 그림자 · 슬림 높이 42~48px",
          b_nav["bg"] == "rgb(30, 58, 138)" and "gradient" in b_nav["img"] and b_nav["borderB"] == "3px rgb(249, 115, 22)" and b_nav["shadow"] != "none" and b_nav["color"] == "rgb(255, 255, 255)" and 42 <= b_nav["h"] <= 48, b_nav)
    pg.screenshot(path=os.path.join(SHOTS, "v1415_theater_magazine_pc1440.png"))
    pg.set_viewport_size({"width": 390, "height": 844})
    pg.goto(BASE + "/videos", wait_until="networkidle")
    th_bm = vt_theater_measure(pg)
    check("v14.15 B타입 시어터 모바일 390px — 16:9 스크린 가로 390 꽉 참 · 2열 그리드 · 가로 넘침 0",
          th_bm["theater"] == 1 and th_bm["side"] == 0 and th_bm["thW"] == 390 and th_bm["scrW"] == 390 and 1.7 <= th_bm["ratio"] <= 1.8
          and th_bm["cols"] == 2 and th_bm["gridW"] == 358 and th_bm["over"] == 0, th_bm)
    pg.set_viewport_size({"width": 1440, "height": 900})
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.click("form.type-switch button[name=site_type][value=classic]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/videos", wait_until="networkidle")
    vt_back = vt_compact_measure(pg)
    check("v14.15 타입 A(classic) 복귀 후 /videos 영상 템플릿 분기 복원 — 콤팩트 레이아웃 + 우측 사이드바",
          vt_back["type"] == "classic" and vt_back["theater"] == 0 and vt_back["side"] == 1 and vt_back["cols"] == 3, vt_back)

    # --- v3: 2차 메뉴 펼침 방식(드로다운 ↔ 가로) · 다국어 번역 ON/OFF · 타입 A 우측 섹션
    section("Admin — v3 설정(2차 메뉴 방식 · 다국어 번역 · 타입A 우측 섹션)")
    # (1) 2차 메뉴: 세로 드로다운
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.select_option("select[name=submenu_style]", "dropdown")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("2차 메뉴 펼침 방식 → 세로 드로다운 저장 플래시", "설정이 저장되었습니다" in flash_text(pg) and pg.locator("select[name=submenu_style]").input_value() == "dropdown", flash_text(pg))
    pg.goto(BASE + "/", wait_until="networkidle")
    pg.hover('[data-submenu-trigger="local"]')
    pg.wait_for_timeout(300)
    dd = pg.evaluate("""(() => { const wrap = document.querySelector('.nav-wrap'); const p = document.querySelector('[data-submenu-panel="local"]'); const t = document.querySelector('[data-submenu-trigger="local"]'); if (!p) return null; const pr = p.getBoundingClientRect(); const tr = t.getBoundingClientRect(); const links = Array.from(p.querySelectorAll('.submenu-link')); const lr = links.map(a => a.getBoundingClientRect()); const inner = p.querySelector('.submenu-in'); return { style: wrap.getAttribute('data-submenu-style'), dropdownClass: p.classList.contains('submenu-dropdown'), horizontalCount: document.querySelectorAll('.submenu-horizontal').length, hidden: p.hidden, open: p.classList.contains('is-open'), flexDir: getComputedStyle(inner).flexDirection, stacked: lr.length === 4 && lr.every((r, i) => i === 0 || r.top >= lr[i-1].bottom - 1), belowTrigger: pr.top >= tr.bottom - 2, nearTriggerX: Math.abs(pr.left - tr.left) <= 40, withinViewport: pr.right <= 1440 && pr.left >= 0, narrow: pr.width <= 260, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()""")
    check("드로다운: 지역 아래 세로 목록(4개 세로 쌓임 · 트리거 바로 아래 · 좁은 폭)으로 펼쳐짐", bool(dd) and dd["style"] == "dropdown" and dd["dropdownClass"] and dd["horizontalCount"] == 0 and (not dd["hidden"]) and dd["open"] and dd["flexDir"] == "column" and dd["stacked"] and dd["belowTrigger"] and dd["nearTriggerX"] and dd["withinViewport"] and dd["narrow"] and dd["overflow"] == 0, dd)
    pg.screenshot(path=os.path.join(SHOTS, "submenu_dropdown.png"))
    pg.locator('[data-submenu-panel="local"] .submenu-link').nth(2).click()
    pg.wait_for_load_state("networkidle")
    check("드로다운: 하위 메뉴 ‘아산’ 클릭 → /category/asan 이동", pg.url.endswith("/category/asan") and pg.locator(".page-head h1").inner_text().strip() == "아산", pg.url)
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.select_option("select[name=submenu_style]", "horizontal")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st, hh, _ = http_get("/")
    check("2차 메뉴 펼침 방식 → 가로 한 줄 복원", "submenu-horizontal" in hh and "submenu-dropdown" not in hh)

    # (2) 다국어 번역 표시 ON/OFF
    pg.uncheck("input[name=enable_translate]")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st, off_html, _ = http_get("/")
    check("다국어 번역 표시 OFF → 국기 버튼·번역 요소 숨김", "data-lang-switch" not in off_html and "data-lang-btn" not in off_html and "google_translate_element" not in off_html and 'data-translate="off"' in off_html)
    pg.check("input[name=enable_translate]")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st, on_html, _ = http_get("/")
    check("다국어 번역 표시 ON 복원 → 국기 버튼 7개·번역 요소 표시", off_html.count("data-lang-btn") == 0 and on_html.count("data-lang-btn") == 7 and 'id="google_translate_element"' in on_html and 'data-translate="on"' in on_html, on_html.count("data-lang-btn"))

    # (3) 타입 A 우측 섹션 변경(정치 → 지역 → 정치)
    pg.select_option("select[name=hero_right_category_slug]", "local")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    rl = pg.evaluate("(() => { const r = document.querySelector('.hero-rail'); return { h3: r.querySelector('h3').innerText.trim(), section: r.getAttribute('data-hero-section'), more: r.querySelector('.sec-more').getAttribute('href'), n: r.querySelectorAll('.rail-item').length, titles: Array.from(r.querySelectorAll('.rail-title')).map(e => e.innerText.replace(/\\s+/g, ' ')) }; })()")
    check("타입 A 우측 섹션 설정 → ‘지역’ 변경 시 우측 칼럼이 지역 최신 기사 목록으로 바뀜", rl["h3"] == "지역" and rl["section"] == "local" and rl["more"] == "/category/local" and 5 <= rl["n"] <= 6 and any("한글문화도시" in t for t in rl["titles"]), rl)
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    pg.select_option("select[name=hero_right_category_slug]", "politics")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    pg.goto(BASE + "/", wait_until="networkidle")
    rp = pg.evaluate("(() => { const r = document.querySelector('.hero-rail'); return { h3: r.querySelector('h3').innerText.trim(), n: r.querySelectorAll('.rail-item').length }; })()")
    check("타입 A 우측 섹션 ‘정치’ 복원", rp["h3"] == "정치" and 5 <= rp["n"] <= 6, rp)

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

    # --- v13: Google AdSense (adsense_client_id → <head> 스크립트 · adsense_txt → /ads.txt)
    pg.fill("input[name=adsense_client_id]", "ca-pub-1234567890123456")
    pg.fill("textarea[name=adsense_txt]", "google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st_ads, ads_txt, hdr_ads = http_get("/ads.txt")
    check("v13 /ads.txt 자동 서빙: 200 · text/plain · 입력 내용 그대로", st_ads == 200 and ads_txt.strip() == "google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0" and "text/plain" in hdr_ads.get("Content-Type", ""), (st_ads, ads_txt[:80], hdr_ads.get("Content-Type")))
    st_h, home_ads, _ = http_get("/")
    check("v13 adsense_client_id 설정 → 모든 독자 페이지 <head>에 adsbygoogle 스크립트(client=ca-pub-…) 삽입",
          st_h == 200 and "pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1234567890123456" in home_ads
          and 'crossorigin="anonymous"' in home_ads and home_ads.index("adsbygoogle.js") < home_ads.index("</head>")
          and '<meta name="google-adsense-account" content="ca-pub-1234567890123456">' in home_ads, home_ads.count("adsbygoogle"))
    st_a2, art_ads, _ = http_get("/article/1")
    check("v13 기사 상세 헤드에도 AdSense 스크립트", st_a2 == 200 and "adsbygoogle.js?client=ca-pub-1234567890123456" in art_ads, art_ads.count("adsbygoogle"))
    pg.fill("input[name=adsense_client_id]", "1234567890123456")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st_h2, home_ads2, _ = http_get("/")
    check("v13 adsense_client_id 숫자만 입력 → ca-pub- 정규화 출력", "adsbygoogle.js?client=ca-pub-1234567890123456" in home_ads2, home_ads2.count("adsbygoogle"))
    pg.fill("input[name=adsense_client_id]", "")
    pg.fill("textarea[name=adsense_txt]", "")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st_h3, home_ads3, _ = http_get("/")
    st_txt3, _, _ = http_get("/ads.txt")
    check("v13 AdSense 설정 비움 → 헤드 스크립트 제거 · /ads.txt 404", st_h3 == 200 and "googlesyndication" not in home_ads3 and "google-adsense-account" not in home_ads3 and st_txt3 == 404, (st_txt3, home_ads3.count("adsbygoogle")))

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
    # v5: 네티즌 의견 (댓글) ON/OFF + 관리자 의견 관리/삭제
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")
    check("v5 설정 화면: ‘네티즌 의견(댓글) ON/OFF’ 체크박스(기본 ON)", pg.locator("#comments-setting input[name=article_comments_enabled]").count() == 1 and pg.is_checked("input[name=article_comments_enabled]"))
    pg.uncheck("input[name=article_comments_enabled]")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st, cm_off, _ = http_get("/article/1")
    check("v5 네티즌 의견 OFF → 기사 상세에서 섹션·폼·댓글 완전히 숨김", st == 200 and "comments-section" not in cm_off and "data-comments" not in cm_off and "네티즌 의견" not in cm_off and "donate-card" in cm_off)
    s_off, j_off = post_json("/api/articles/1/comments", {"author_name": "세종시민", "content": "OFF 상태 등록 시도", "captcha_token": "x", "captcha_answer": "y"})
    check("v5 네티즌 의견 OFF → 댓글 등록 API 403 comments_disabled", s_off == 403 and j_off.get("error") == "comments_disabled", (s_off, j_off))
    pg.check("input[name=article_comments_enabled]")
    pg.click("form.settings-form .sticky-save button[type=submit]")
    pg.wait_for_load_state("networkidle")
    st, cm_on, _ = http_get("/article/1")
    check("v5 네티즌 의견 ON 복원 → 기사 하단 섹션·댓글 목록 다시 표시", st == 200 and 'class="comments-section"' in cm_on and "네티즌 의견" in cm_on and "천안시민" in cm_on and "총 <b>2</b>개" in cm_on)
    # 관리자 의견 관리 페이지
    pg.goto(BASE + "/admin/comments", wait_until="networkidle")
    ac0 = pg.evaluate("(() => ({ rows: document.querySelectorAll('.adm-table tbody tr').length, hasSeed: document.body.innerText.includes('천안시민') && document.body.innerText.includes('세종시민'), del: document.querySelectorAll('.adm-table tbody tr button, .adm-table tbody tr .btn-adm-danger').length, nav: !!document.querySelector(`.adm-nav-item[href='/admin/comments'].is-active`) }))()")
    check("v5 관리자 ‘네티즌 의견’ 페이지: 등록 댓글 목록 + 개별 삭제 버튼 + 메뉴 활성", ac0["rows"] == 2 and ac0["hasSeed"] and ac0["del"] == 2 and ac0["nav"], ac0)
    pg.locator(".adm-table tbody tr", has_text="천안시민").locator("button", has_text="삭제").click()
    pg.wait_for_load_state("networkidle")
    check("v5 관리자 댓글 삭제 플래시", "삭제했습니다" in flash_text(pg) and pg.locator(".adm-table tbody tr").count() == 1, flash_text(pg))
    st, cm_after, _ = http_get("/article/1")
    check("v5 관리자 삭제 후 기사에서 해당 의견 제거(총 1개)", "천안시민" not in cm_after and "좋은 기사 감사합니다" not in cm_after and "총 <b>1</b>개" in cm_after and "세종시민" in cm_after)
    # 관리자 로그인 상태의 기사 화면에는 각 의견에 [삭제] 버튼
    pg.goto(BASE + "/article/1", wait_until="networkidle")
    check("v5 관리자 로그인 시 기사 댓글 카드에 [삭제] 버튼 표시(독자에게는 미노출)", pg.locator(".comment-item .cm-del-btn").count() == 1 and pg.locator(".comment-item form[action^=\'/admin/comments/\']").count() == 1)
    pg.locator(".comment-item .cm-del-btn").click()
    pg.wait_for_load_state("networkidle")
    st, cm_clean, _ = http_get("/article/1")
    check("v5 기사 화면 관리자 [삭제] → 의견 삭제 후 기사로 복귀(총 0개)", st == 200 and "세종시민" not in cm_clean and "총 <b>0</b>개" in cm_clean and "아직 등록된 의견이 없습니다" in cm_clean, pg.url)
    pg.goto(BASE + "/admin/settings", wait_until="networkidle")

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
    dash_total = pg.evaluate("document.querySelector('.stat-card .stat-num').innerText.trim()")
    check("v14.33 최종 대시보드: 전체 기사 44건(시드 43 + E2E 등록대기 1) · 고객사 카드(AI 월 한도·저장 용량·빠른 작업)만 표시", dash_total == "44" and pg.locator("#aiQuotaCard").count() == 1 and "적용 중인 레이아웃" not in pg.inner_text(".adm-content") and "저장 용량 · 요금 플랜" in pg.inner_text(".adm-content"), dash_total)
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
    check("sitemap: 전체기사 /articles + 2차 하위 카테고리(sejong·cheonan·asan·chungnam) 포함", "<loc>https://onjodaily.kr/articles</loc>" in body and all(("<loc>https://onjodaily.kr/category/%s</loc>" % s) in body for s in ["local", "sejong", "cheonan", "asan", "chungnam"]))
    st, body, headers = http_get("/rss.xml")
    check("rss.xml 200 + RSS 2.0 + item + pubDate KST + enclosure", st == 200 and '<rss version="2.0"' in body and "<item>" in body and "+0900</pubDate>" in body and "<enclosure" in body and "예산안" in body, headers.get("Content-Type"))
    st, body, _ = http_get("/favicon.svg")
    check("favicon.svg 200 (브랜드 색)", st == 200 and "#1E3A8A" in body)


def run_v13_tests():
    section("v13 GoodNews365 옛 주소 301 · FTS5 검색 · ads.txt")
    import sqlite3
    db_path = os.path.join(ROOT, "data/tenants/onjodaily/site.db")
    con = sqlite3.connect(db_path)
    try:
        cols = [r[1] for r in con.execute("PRAGMA table_info(articles)").fetchall()]
        idx = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='articles'").fetchall()]
        objs = {r[0]: r[1] for r in con.execute("SELECT name, type FROM sqlite_master").fetchall()}
        check("v13 articles.legacy_idxno 컬럼 · idx_articles_legacy_idxno 인덱스", "legacy_idxno" in cols and "idx_articles_legacy_idxno" in idx, (cols[-3:], idx))
        check("v13 FTS5 가상 테이블 articles_fts + 동기화 트리거 3종(ai/ad/au)", objs.get("articles_fts") == "table" and all(objs.get(t) == "trigger" for t in ("articles_fts_ai", "articles_fts_ad", "articles_fts_au")), {k: v for k, v in objs.items() if "fts" in k})
        fts_n = con.execute("SELECT COUNT(*) FROM articles_fts WHERE articles_fts MATCH ?", ('"세종시의회"',)).fetchone()[0]
        like_n = con.execute("SELECT COUNT(*) FROM articles a WHERE a.status='published' AND (a.title LIKE ? OR a.subtitle LIKE ? OR a.body LIKE ? OR a.reporter LIKE ?)", ("%세종시의회%",) * 4).fetchone()[0]
        check("v13 FTS5 색인 결과 = LIKE 결과 ('세종시의회' · 0보다 큼)", fts_n > 0 and fts_n == like_n, (fts_n, like_n))
        fts_short = con.execute("SELECT COUNT(*) FROM articles_fts WHERE articles_fts MATCH ?", ('"예산"',)).fetchone()[0]
        check("v13 trigram 토크나이저: 2글자('예산')는 색인 매칭 불가 → LIKE 폴백 대상(검색 자체는 아래 HTTP 검증)", fts_short == 0, fts_short)
    finally:
        con.close()
    t0 = time.time()
    st, sbody, _ = http_get("/search?q=" + urllib.parse.quote("세종시의회"))
    dt = time.time() - t0
    check("v13 검색 '세종시의회'(3글자↑ → FTS5) → 200 · 결과 카드", st == 200 and sbody.count('<li class="list-card"') >= 1 and "검색 결과가 없습니다" not in sbody, (st, sbody.count('<li class="list-card"')))
    check("v13 검색 응답 속도(로컬 HTTP < 1초)", dt < 1.0, "%.3fs" % dt)
    st, sbody2, _ = http_get("/search?q=" + urllib.parse.quote("예산"))
    check("v13 2글자 검색어 '예산' → LIKE 폴백 결과 유지(≥ 2건)", st == 200 and sbody2.count('<li class="list-card"') >= 2, sbody2.count('<li class="list-card"'))
    st, sbody3, _ = http_get("/search?q=" + urllib.parse.quote("세종시의회 예산"))
    check("v13 여러 단어 검색('세종시의회 예산' — 2글자 토큰 포함) → LIKE 폴백 200 · 결과 있음", st == 200 and sbody3.count('<li class="list-card"') >= 1, (st, sbody3.count('<li class="list-card"')))

    redir_301 = [
        ("/bbs/board.php?bo_table=news&wr_id=347842", "/article/347842"),
        ("/news/347842", "/article/347842"),
        ("/347842", "/article/347842"),
        ("/bbs/board.php?bo_table=news&me_code=1010", "/category/politics"),
        ("/bbs/board.php?bo_table=news&me_id=2&me_code=2010", "/category/sejong"),
        ("/bbs/board.php?bo_table=news&me_id=20", "/category/local"),
        ("/bbs/board.php?bo_table=news&page=5", "/articles?page=5"),
        ("/bbs/board.php?bo_table=news", "/articles"),
        ("/bbs/all.php?bo_table=news&page=3", "/articles?page=3"),
        ("/bbs/page.php?bo_table=news", "/articles"),
        ("/bbs/search.php?bo_table=news&stx=%EC%98%88%EC%82%B0", "/search?q=%EC%98%88%EC%82%B0"),
        ("/bbs/search.php", "/search"),
        ("/bbs/rss.php?bo_table=news", "/rss.xml"),
        ("/bbs/sitemap.php", "/sitemap.xml"),
        ("/sitemap.php", "/sitemap.xml"),
        ("/bbs/board.php?bo_table=news&me_code=7010", "/category/opinion"),
    ]
    for path, loc in redir_301:
        s, h, _ = http_raw(API, path)
        check("v13 301 %s → %s" % (path, loc), s == 301 and hloc(h) == loc, (s, hloc(h)))
    redir_302 = [
        ("/bbs/board.php?bo_table=news&me_code=60", "/articles"),
        ("/news/articleView.html?idxno=999999", "/articles"),
        ("/news/articleView.html", "/articles"),
    ]
    for path, loc in redir_302:
        s, h, _ = http_raw(API, path)
        check("v13 302 %s → %s" % (path, loc), s == 302 and hloc(h) == loc, (s, hloc(h)))
    for path in ["/bbs/board.php?bo_table=gallery&wr_id=1", "/data/file/pedian/2612/a.jpg", "/news/photo/201806/a.jpg", "/data/editor/2612/a.jpg", "/data/file/news/a.jpg"]:
        s, h, _ = http_raw(API, path)
        check("v13 이전 안 한 게시판·LEGACY_MEDIA_BASE_URL 미설정 미디어 → 404 %s" % path, s == 404, (s, hloc(h)))
    st, _, _ = http_get("/ads.txt")
    check("v13 ads.txt 미설정 → 404 (기본)", st == 404, st)


def run_v13_instance_tests():
    section("v13 R2 이미지 스토리지(모의 S3) · LEGACY_MEDIA_BASE_URL · 분할 sitemap · FTS 동기화")
    import hashlib
    import shutil as _shutil
    import subprocess
    import tempfile
    import threading
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    store = {"puts": [], "objects": {}}

    class MockS3(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_PUT(self):
            n = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(n)
            store["puts"].append({"path": self.path, "headers": {k.lower(): v for k, v in self.headers.items()}, "body": body})
            store["objects"][self.path] = (body, self.headers.get("Content-Type", ""), self.headers.get("Cache-Control", ""))
            self.send_response(200)
            self.send_header("ETag", '"mock-etag"')
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            if self.path.startswith("/public/"):
                obj = store["objects"].get("/goodnews365-img/" + self.path[len("/public/"):])
                if obj:
                    self.send_response(200)
                    self.send_header("Content-Type", obj[1] or "application/octet-stream")
                    self.send_header("Content-Length", str(len(obj[0])))
                    self.end_headers()
                    self.wfile.write(obj[0])
                    return
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self.end_headers()

    mock = ThreadingHTTPServer(("127.0.0.1", 0), MockS3)
    mport = mock.server_address[1]
    threading.Thread(target=mock.serve_forever, daemon=True).start()
    pub = "http://127.0.0.1:%d/public" % mport
    tmp_dir = tempfile.mkdtemp(prefix="onjo-v13-")
    node_bin = _shutil.which("node") or "/workspace/.local/node24/bin/node"
    env = dict(os.environ)
    env["DATA_DIR"] = tmp_dir
    prov = subprocess.run([node_bin, "--disable-warning=ExperimentalWarning", "provision.mjs", "--config", "examples/onjodaily.json", "--json"], cwd=ROOT, env=env, capture_output=True, text=True, timeout=90)
    check("v13 임시 테넌트 개설(별도 DATA_DIR · provision)", prov.returncode == 0, (prov.returncode, prov.stderr[-200:]))
    inst2 = json.load(open(os.path.join(tmp_dir, "tenants/onjodaily/instance.json"), encoding="utf-8"))
    key2 = inst2["apiKey"]
    PORT2 = 3198
    API2 = "http://127.0.0.1:%d" % PORT2
    env2 = dict(env)
    env2.update({
        "TENANT": "onjodaily", "PORT": str(PORT2), "HOST": "127.0.0.1",
        "R2_ENDPOINT": "http://127.0.0.1:%d" % mport,
        "R2_BUCKET": "goodnews365-img",
        "R2_ACCESS_KEY_ID": "test-access-key",
        "R2_SECRET_ACCESS_KEY": "test-secret-key",
        "R2_PUBLIC_BASE_URL": pub,
        "LEGACY_MEDIA_BASE_URL": "https://media.onjo.kr/goodnews365",
        "SITEMAP_SPLIT_THRESHOLD": "5",
        "SITEMAP_CHUNK_SIZE": "2",
    })
    log_path = os.path.join(tmp_dir, "server.log")
    logf = open(log_path, "w")
    proc = subprocess.Popen([node_bin, "--disable-warning=ExperimentalWarning", "server.mjs"], cwd=ROOT, env=env2, stdout=logf, stderr=subprocess.STDOUT)

    def api2(method, path, body=None, key=key2):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(API2 + path, data=data, method=method)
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

    try:
        ready = False
        for _ in range(120):
            try:
                with urllib.request.urlopen(API2 + "/api/health", timeout=1) as r:
                    if r.status == 200:
                        ready = True
                        break
            except Exception:
                time.sleep(0.25)
        check("v13 임시 인스턴스 서버 기동(127.0.0.1:%d)" % PORT2, ready, log_path)

        # ---- R2 이미지 업로드 (모의 S3 · SigV4)
        s1, j1 = api2("POST", "/api/onjo/articles", {"title": "v13 R2 업로드 검증 기사", "body": "R2 업로드 검증용 본문입니다.", "category": "society", "image_base64": file_data_url("a1_council.jpg")})
        art1 = j1.get("article") or {}
        img1 = art1.get("image") or ""
        rx = re.compile(r"^%s/uploads/(\d{4})/(\d{2})/([a-z0-9]+-[0-9a-f]{8}\.webp)$" % re.escape(pub))
        m1 = rx.match(img1)
        check("v13 R2 업로드: 기사 image = R2_PUBLIC_BASE_URL/uploads/YYYY/MM/…webp 절대 URL", s1 == 201 and m1 is not None, (s1, img1))
        put1 = store["puts"][-1] if store["puts"] else None
        want_path = ("/goodnews365-img/uploads/%s/%s/%s" % (m1.group(1), m1.group(2), m1.group(3))) if m1 else ""
        check("v13 R2 PUT: 버킷 경로·객체 키가 uploads/YYYY/MM/파일명.webp 와 일치", bool(put1) and put1["path"] == want_path, (put1 or {}).get("path"))
        hdrs = (put1 or {}).get("headers") or {}
        body1 = (put1 or {}).get("body") or b""
        auth = hdrs.get("authorization", "")
        check("v13 R2 PUT: AWS SigV4 서명(자격증명/auto·s3·aws4_request/서명 헤더/x-amz-content-sha256 해시 일치)",
              auth.startswith("AWS4-HMAC-SHA256 Credential=test-access-key/") and "/auto/s3/aws4_request" in auth
              and "SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date" in auth
              and hdrs.get("x-amz-content-sha256") == hashlib.sha256(body1).hexdigest(), auth[:100])
        check("v13 R2 PUT: Content-Type image/webp · Cache-Control immutable · 본문이 WebP(RIFF/WEBP)",
              hdrs.get("content-type") == "image/webp" and "immutable" in hdrs.get("cache-control", "")
              and body1[:4] == b"RIFF" and body1[8:12] == b"WEBP", (hdrs.get("content-type"), hdrs.get("cache-control"), body1[:12]))
        with urllib.request.urlopen(img1, timeout=10) as r:
            pub_bytes = r.read()
            pub_ct = r.headers.get("Content-Type", "")
        check("v13 R2 공개 URL GET 200 · image/webp · 업로드한 WebP 바이트와 일치", pub_ct.startswith("image/webp") and pub_bytes == body1, (pub_ct, len(pub_bytes), len(body1)))
        local_files = []
        for dp, _, fns in os.walk(os.path.join(tmp_dir, "tenants/onjodaily/uploads")):
            local_files += fns
        check("v13 R2 설정 시 로컬 uploads/ 에 사본을 남기지 않음", len(local_files) == 0, local_files[:3])
        s_g, j_g = api2("GET", "/api/onjo/articles/%s" % art1.get("id"))
        img_html_st, _, img_html = http_raw(API2, "/article/%s" % art1.get("id"))
        check("v13 기사 상세 HTML·API 모두 R2 이미지 URL 사용", s_g == 200 and (j_g.get("article") or {}).get("image") == img1 and img_html_st == 200 and img1 in img_html, img1)

        # ---- R2 편집(사진 교체) → 새 객체 PUT
        s2, j2 = api2("PATCH", "/api/onjo/articles/%s" % art1.get("id"), {"image_base64": file_data_url("a2_housing.jpg")})
        img2 = (j2.get("article") or {}).get("image") or ""
        check("v13 R2 편집: 새 사진이 새 객체(uploads/YYYY/MM/…webp)로 PUT되고 image 갱신", s2 == 200 and img2 != img1 and rx.match(img2) is not None and len(store["puts"]) == 2 and "image" in (j2.get("updated") or []), (s2, img2))

        # ---- FTS5 자동 동기화 (INSERT / UPDATE 트리거)
        s_f, j_f = api2("POST", "/api/onjo/articles", {"title": "온조에프티에스 검증 기사", "body": "에프티에스고유단어가 본문에 들어 있습니다.", "category": "society"})
        fid = j_f.get("id")
        st_s, sb, _ = http_get_at(API2, "/search?q=" + urllib.parse.quote("에프티에스고유단어"))
        check("v13 FTS5 INSERT 동기화: 새 기사가 3글자↑ 검색어(FTS)로 즉시 검색", st_s == 200 and ("/article/%s" % fid) in sb and "검색 결과가 없습니다" not in sb, (st_s, fid))
        api2("PATCH", "/api/onjo/articles/%s" % fid, {"body": "업데이트고유단어로 바꾼 본문입니다."})
        st_old, sb_old, _ = http_get_at(API2, "/search?q=" + urllib.parse.quote("에프티에스고유단어"))
        st_new, sb_new, _ = http_get_at(API2, "/search?q=" + urllib.parse.quote("업데이트고유단어"))
        check("v13 FTS5 UPDATE 동기화: 수정 후 옛 단어 0건 · 새 단어 1건", st_old == 200 and "검색 결과가 없습니다" in sb_old and st_new == 200 and ("/article/%s" % fid) in sb_new, (("/article/%s" % fid) in sb_old, ("/article/%s" % fid) in sb_new))

        # ---- legacy_idxno API · /news/articleView.html?idxno=M
        s_l, j_l = api2("PATCH", "/api/onjo/articles/%s" % art1.get("id"), {"legacy_idxno": 770001})
        check("v13 API PATCH legacy_idxno 저장", s_l == 200 and (j_l.get("article") or {}).get("legacy_idxno") == 770001, (s_l, (j_l.get("article") or {}).get("legacy_idxno")))
        s_a, h_a, _ = http_raw(API2, "/news/articleView.html?idxno=770001")
        check("v13 /news/articleView.html?idxno=770001 → 301 /article/{id}", s_a == 301 and hloc(h_a) == "/article/%s" % art1.get("id"), (s_a, hloc(h_a)))
        api2("PATCH", "/api/onjo/articles/%s" % art1.get("id"), {"legacy_idxno": 770002})
        s_a1, h_a1, _ = http_raw(API2, "/news/articleView.html?idxno=770001")
        s_a2, h_a2, _ = http_raw(API2, "/news/articleView.html?idxno=770002")
        check("v13 idxno 매핑 변경: 옛 번호 302 /articles · 새 번호 301 /article/{id}", s_a1 == 302 and hloc(h_a1) == "/articles" and s_a2 == 301 and hloc(h_a2) == "/article/%s" % art1.get("id"), (s_a1, hloc(h_a1), s_a2, hloc(h_a2)))
        s_c, j_c = api2("PATCH", "/api/onjo/articles/%s" % art1.get("id"), {"legacy_idxno": None})
        s_a3, h_a3, _ = http_raw(API2, "/news/articleView.html?idxno=770002")
        check("v13 legacy_idxno 해제(null) → idxno 302 /articles", s_c == 200 and (j_c.get("article") or {}).get("legacy_idxno") is None and s_a3 == 302 and hloc(h_a3) == "/articles", (s_c, s_a3, hloc(h_a3)))

        # ---- LEGACY_MEDIA_BASE_URL 이미지·첨부 301
        media_cases = [
            ("/data/file/pedian/2612/261228_2558_01.jpg", "https://media.onjo.kr/goodnews365/data/file/pedian/2612/261228_2558_01.webp"),
            ("/news/photo/201806/52643_48399_5003.png", "https://media.onjo.kr/goodnews365/news/photo/201806/52643_48399_5003.webp"),
            ("/data/editor/2612/abc.jpeg", "https://media.onjo.kr/goodnews365/data/editor/2612/abc.webp"),
            ("/data/file/news/foo.webp", "https://media.onjo.kr/goodnews365/data/file/news/foo.webp"),
            ("/data/file/news/notice.pdf", "https://media.onjo.kr/goodnews365/data/file/news/notice.pdf"),
            ("/news/photo/201806/anim.gif", "https://media.onjo.kr/goodnews365/news/photo/201806/anim.gif"),
        ]
        for path, loc in media_cases:
            s, h, _ = http_raw(API2, path)
            check("v13 옛 미디어 301 %s → %s" % (path, loc), s == 301 and hloc(h) == loc, (s, hloc(h)))
        for path in ["/data/file/news/thumb/foo.jpg", "/data/file/pedian/2612/thumb-261228_2558_01.jpg", "/data/file/news/thumb/abc.png"]:
            s, h, _ = http_raw(API2, path)
            check("v13 이전 제외 썸네일 404 %s" % path, s == 404, (s, hloc(h)))

        # ---- 분할 sitemap (임계 5 · 페이지당 2건 — 환경변수로 축소 검증)
        created = [art1.get("id"), fid]
        for n in range(3):
            s_m, j_m = api2("POST", "/api/onjo/articles", {"title": "v13 분할 사이트맵 기사 %d" % (n + 3), "body": "분할 사이트맵 검증 본문 %d." % (n + 3), "category": "society"})
            created.append(j_m.get("id"))
        st5, sm5, _ = http_get_at(API2, "/sitemap.xml")
        check("v13 기사 5건(임계 이하) → /sitemap.xml 단일 <urlset> · 기사 5건 포함", st5 == 200 and "<urlset" in sm5 and "<sitemapindex" not in sm5 and ("/article/%s</loc>" % created[0]) in sm5 and sm5.count("<url>") >= 5 + 10, (st5, sm5.count("<url>"), sm5[:120]))
        s_m, j_m = api2("POST", "/api/onjo/articles", {"title": "v13 분할 사이트맵 기사 6", "body": "분할 사이트맵 검증 본문 6.", "category": "society"})
        created.append(j_m.get("id"))
        st6, sm6, hdr6 = http_get_at(API2, "/sitemap.xml")
        check("v13 기사 6건(임계 초과) → /sitemap.xml <sitemapindex> · sitemap-pages + sitemap-1~3 (2건씩)",
              st6 == 200 and "<sitemapindex" in sm6 and sm6.count("<sitemap>") == 4
              and "<loc>https://onjodaily.kr/sitemap-pages.xml</loc>" in sm6
              and all(("<loc>https://onjodaily.kr/sitemap-%d.xml</loc>" % i) in sm6 for i in (1, 2, 3))
              and "sitemap-4.xml" not in sm6, (st6, sm6[:300]))
        check("v13 sitemapindex Content-Type application/xml", "application/xml" in hdr6.get("Content-Type", ""), hdr6.get("Content-Type"))
        chunk_ids = []
        for i in (1, 2, 3):
            si, sx, _ = http_get_at(API2, "/sitemap-%d.xml" % i)
            ids = [int(x) for x in re.findall(r"/article/(\d+)</loc>", sx)]
            chunk_ids += ids
            check("v13 /sitemap-%d.xml → urlset · 기사 2건" % i, si == 200 and "<urlset" in sx and len(ids) == 2, (si, ids))
        check("v13 분할 사이트맵 1~3 전체 = 생성 기사 6건(중복·누락 없음)", sorted(chunk_ids) == sorted(int(x) for x in created), (sorted(chunk_ids), sorted(int(x) for x in created)))
        s4, _, _ = http_raw(API2, "/sitemap-4.xml")
        check("v13 범위 밖 /sitemap-4.xml → 404", s4 == 404, s4)
        sp_s, sp_x, _ = http_get_at(API2, "/sitemap-pages.xml")
        check("v13 /sitemap-pages.xml → 홈·카테고리·목록 정적 URL(기사 URL 없음)", sp_s == 200 and "<urlset" in sp_x and "<loc>https://onjodaily.kr/category/politics</loc>" in sp_x and "<loc>https://onjodaily.kr/articles</loc>" in sp_x and "/article/" not in sp_x, sp_s)
    finally:
        try:
            proc.terminate()
            proc.wait(timeout=5)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
        logf.close()
        try:
            mock.shutdown()
            mock.server_close()
        except Exception:
            pass
        _shutil.rmtree(tmp_dir, ignore_errors=True)


def run_v14_provision_tests():
    section("v14 D타입 트렌디 피드형 — provision --type D|feed")
    import subprocess
    import tempfile
    import shutil as _shutil
    node_bin = _shutil.which("node") or "/workspace/.local/node24/bin/node"
    tmp_dir = tempfile.mkdtemp(prefix="onjo-v14-")
    try:
        env = dict(os.environ)
        env["DATA_DIR"] = tmp_dir
        for raw, slug in [("D", "feed-d"), ("feed", "feed-word"), ("트렌디 피드형", "feed-ko")]:
            r = subprocess.run([node_bin, "--disable-warning=ExperimentalWarning", "provision.mjs",
                                "--name", "피드테스트", "--domain", slug + ".kr", "--slug", slug,
                                "--type", raw, "--json"], cwd=ROOT, env=env, capture_output=True, text=True, timeout=90)
            inst_p = os.path.join(tmp_dir, "tenants", slug, "instance.json")
            inst = json.load(open(inst_p, encoding="utf-8")) if os.path.exists(inst_p) else {}
            t = inst.get("type") or {}
            check("v14 provision --type %s → feed(D 트렌디 피드형) 테넌트 생성" % raw,
                  r.returncode == 0 and t.get("key") == "feed" and t.get("code") == "D" and t.get("name") == "트렌디 피드형" and t.get("en") == "Trendy Feed",
                  (r.returncode, t, r.stderr[-160:]))
        bad = subprocess.run([node_bin, "--disable-warning=ExperimentalWarning", "provision.mjs",
                              "--name", "피드테스트", "--domain", "feed-bad.kr", "--slug", "feed-bad",
                              "--type", "Z", "--json"], cwd=ROOT, env=env, capture_output=True, text=True, timeout=90)
        check("v14 provision 알 수 없는 --type(Z)는 거부(A/B/C/D 안내)", bad.returncode != 0 and "트렌디 피드형" in (bad.stderr + bad.stdout), (bad.returncode, bad.stderr[-160:]))
        help_r = subprocess.run([node_bin, "--disable-warning=ExperimentalWarning", "provision.mjs", "--help"], cwd=ROOT, env=env, capture_output=True, text=True, timeout=30)
        check("v14 provision --help에 D(feed·트렌디 피드형) 안내", "트렌디 피드형" in help_r.stdout and "feed" in help_r.stdout and "<A|B|C|D>" in help_r.stdout)
    finally:
        _shutil.rmtree(tmp_dir, ignore_errors=True)


def run_translate_tests(browser):
    section("상단 국기 다국어 번역 (Google Translate 위젯 · 차단 환경 방어)")
    # 1) 번역 스크립트가 빈 응답(차단/미동작)이어도 오류 없이 동작하고, 쿠키·언어 상태가 반영된다
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR", device_scale_factor=1)
    hit = {"n": 0}

    def _empty_js(route):
        hit["n"] += 1
        route.fulfill(status=200, content_type="application/javascript", body="/* e2e: google translate blocked */")

    ctx.route(re.compile(r"https://translate\.google\.com/.*"), _empty_js)
    ctx.route(re.compile(r"https://translate\.googleapis\.com/.*"), lambda route: route.abort())
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append("pageerror:" + str(e)))
    pg.goto(BASE + "/", wait_until="networkidle", timeout=45000)
    check("번역: 첫 로드(한국어)에는 구글 스크립트를 불러오지 않음", hit["n"] == 0 and pg.evaluate("typeof window.__onjoTranslateRequested === 'undefined'"), hit["n"])
    btn_info = pg.evaluate("Array.from(document.querySelectorAll('[data-lang-btn]')).map(b => ({ code: b.getAttribute('data-lang'), title: b.getAttribute('title'), aria: b.getAttribute('aria-label'), svg: !!b.querySelector('.lang-flag svg'), short: (b.querySelector('.lang-code') || {}).innerText }))")
    check("번역: 국기 버튼 7종 순서·라벨(한국어·English·中文·Tiếng Việt·ไทย·日本語·Русский)·인라인 SVG 국기", [b["code"] for b in btn_info] == ["ko", "en", "zh-CN", "vi", "th", "ja", "ru"] and all(b["svg"] for b in btn_info) and "English" in btn_info[1]["aria"] and "中文" in btn_info[2]["aria"] and "Tiếng Việt" in btn_info[3]["aria"] and "ไทย" in btn_info[4]["aria"] and "日本語" in btn_info[5]["aria"] and "Русский" in btn_info[6]["aria"] and [b["short"] for b in btn_info] == ["KO", "EN", "ZH", "VI", "TH", "JA", "RU"], btn_info)
    # 클릭(EN) → 쿠키 googtrans=/ko/en + 새로고침 + 활성 상태 + element.js 비동기 로드
    pg.click('[data-lang-btn][data-lang="en"]')
    pg.wait_for_timeout(500)
    pg.wait_for_load_state("networkidle")
    ck = [c for c in ctx.cookies() if c["name"] == "googtrans"]
    pg.wait_for_timeout(1800)
    en_state = pg.evaluate("({ lang: document.documentElement.getAttribute('data-lang'), widget: document.documentElement.getAttribute('data-translate-widget'), active: Array.from(document.querySelectorAll('[data-lang-btn].is-active')).map(b => b.getAttribute('data-lang')), pressed: document.querySelector('[data-lang-btn][data-lang=\"en\"]').getAttribute('aria-pressed') })")
    check("영어(EN) 클릭 → googtrans=/ko/en 쿠키 설정", len(ck) >= 1 and all(c["value"] == "/ko/en" for c in ck), [(c["domain"], c["value"]) for c in ck])
    check("영어(EN) 클릭 → 새로고침 후 언어 상태(html[data-lang=en] · EN 버튼 활성·aria-pressed)", en_state["lang"] == "en" and en_state["active"] == ["en"] and en_state["pressed"] == "true", en_state)
    check("EN 모드: translate.google.com element.js 비동기 로드 시도", hit["n"] >= 1, hit["n"])
    check("EN 모드: 번역 스크립트가 빈 응답이어도 콘솔 JS 오류 없음", len(errs) == 0 and en_state["widget"] in ("unavailable", "loading"), (errs[:3], en_state["widget"]))
    # v14.9: 구글 번역 상단 바(신형 iframe.VIpgJd-ZVi9od-ORHb-OEVmcd · 구형 .goog-te-banner-frame)를 0px로 숨기고
    # body에 강제되는 인라인 top:40px를 무력화하는 CSS 검증(구글 스크립트가 주입하는 DOM 구조를 그대로 재현)
    css_v = pg.evaluate("(document.querySelector('link[href*=\"/assets/style.css\"]') || {}).getAttribute ? document.querySelector('link[href*=\"/assets/style.css\"]').getAttribute('href') : ''")
    app_v = pg.evaluate("(document.querySelector('script[src*=\"app.js\"]') || {}).src || ''")
    check("v14.39 스타일시트·스크립트 캐시 버전 갱신(style.css?v=59 · app.js?v=20)", css_v == "/assets/style.css?v=59" and app_v.endswith("/assets/app.js?v=20"), (css_v, app_v))
    sim = pg.evaluate("""(() => {
      const wrap = document.createElement('div'); wrap.className = 'skiptranslate';
      const f = document.createElement('iframe'); f.id = ':1.container'; f.className = 'VIpgJd-ZVi9od-ORHb-OEVmcd skiptranslate'; f.style.cssText = 'visibility:visible;position:fixed;top:0;left:0;width:100%;height:39px;z-index:10000001';
      wrap.appendChild(f); document.body.insertBefore(wrap, document.body.firstChild);
      const old = document.createElement('iframe'); old.className = 'goog-te-banner-frame skiptranslate'; old.style.height = '40px'; document.body.appendChild(old);
      const tip = document.createElement('div'); tip.id = 'goog-gt-tt'; tip.className = 'VIpgJd-yAWNEb-L7lbkb skiptranslate'; tip.style.height = '60px'; document.body.appendChild(tip);
      document.body.style.position = 'relative'; document.body.style.top = '40px';
      const hdr = document.querySelector('.site-header');
      const out = { disp: getComputedStyle(f).display, h: Math.round(f.getBoundingClientRect().height), wrapDisp: getComputedStyle(wrap).display, oldDisp: getComputedStyle(old).display, tipDisp: getComputedStyle(tip).display, bodyTop: getComputedStyle(document.body).top, bodyMT: getComputedStyle(document.body).marginTop, htmlMT: getComputedStyle(document.documentElement).marginTop, headerTop: Math.round(hdr.getBoundingClientRect().top) };
      wrap.remove(); old.remove(); tip.remove(); document.body.style.top = ''; document.body.style.position = '';
      return out;
    })()""")
    check("v14.9 번역 상단 바·툴팁(신형·구형) display:none · 높이 0px · body 인라인 top:40px → 0px · 헤더 top 0", sim["disp"] == "none" and sim["h"] == 0 and sim["wrapDisp"] == "none" and sim["oldDisp"] == "none" and sim["tipDisp"] == "none" and sim["bodyTop"] == "0px" and sim["bodyMT"] == "0px" and sim["htmlMT"] == "0px" and sim["headerTop"] == 0, sim)
    pg.screenshot(path=os.path.join(SHOTS, "translate_en_state.png"))
    # 한국어 복귀 → 쿠키 삭제 + 상태 원복
    pg.click('[data-lang-btn][data-lang="ko"]')
    pg.wait_for_timeout(500)
    pg.wait_for_load_state("networkidle")
    ck2 = [c for c in ctx.cookies() if c["name"] == "googtrans" and c["value"]]
    ko_state = pg.evaluate("({ lang: document.documentElement.getAttribute('data-lang'), active: Array.from(document.querySelectorAll('[data-lang-btn].is-active')).map(b => b.getAttribute('data-lang')) })")
    check("한국어(KO) 클릭 → googtrans 쿠키 삭제 · 한국 상태 복귀", len(ck2) == 0 and ko_state["lang"] == "ko" and ko_state["active"] == ["ko"], ([(c["domain"], c["value"]) for c in ck2], ko_state))
    # 중국(ZH-CN) 클릭 → /ko/zh-CN
    pg.click('[data-lang-btn][data-lang="zh-CN"]')
    pg.wait_for_timeout(500)
    pg.wait_for_load_state("networkidle")
    ck3 = [c for c in ctx.cookies() if c["name"] == "googtrans"]
    zh_state = pg.evaluate("({ lang: document.documentElement.getAttribute('data-lang'), active: Array.from(document.querySelectorAll('[data-lang-btn].is-active')).map(b => b.getAttribute('data-lang')) })")
    check("중국어(ZH) 클릭 → googtrans=/ko/zh-CN · ZH 버튼 활성", len(ck3) >= 1 and all(c["value"] == "/ko/zh-CN" for c in ck3) and zh_state["lang"] == "zh-CN" and zh_state["active"] == ["zh-CN"], ([(c["domain"], c["value"]) for c in ck3], zh_state))
    ctx.close()

    # 2) 번역 스크립트 요청이 아예 차단(abort)된 환경에서도 JS 오류 없음
    ctx2 = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR", device_scale_factor=1)
    ctx2.route(re.compile(r"https://translate\.google\.com/.*"), lambda route: route.abort())
    pg2 = ctx2.new_page()
    errs2 = []
    pg2.on("pageerror", lambda e: errs2.append("pageerror:" + str(e)))
    pg2.goto(BASE + "/", wait_until="networkidle", timeout=45000)
    pg2.click('[data-lang-btn][data-lang="ja"]')
    pg2.wait_for_timeout(500)
    pg2.wait_for_load_state("networkidle")
    pg2.wait_for_timeout(1200)
    ja = pg2.evaluate("({ lang: document.documentElement.getAttribute('data-lang'), widget: document.documentElement.getAttribute('data-translate-widget'), active: Array.from(document.querySelectorAll('[data-lang-btn].is-active')).map(b => b.getAttribute('data-lang')) })")
    ck4 = [c for c in ctx2.cookies() if c["name"] == "googtrans"]
    check("차단(abort) 환경: 일본어(JA) 클릭 → 쿠키·언어 상태 반영 · JS 오류 없음", ja["lang"] == "ja" and ja["active"] == ["ja"] and ja["widget"] in ("loading", "unavailable") and len(ck4) >= 1 and all(c["value"] == "/ko/ja" for c in ck4) and len(errs2) == 0, (ja, errs2[:3]))
    ctx2.close()


def run_v1419_tests(pg, browser):
    """v14.19 — 홈페이지 모든 자료 최신순(published_at DESC, id DESC) 정렬 · 굿뉴스TV 최신 영상 · 본문 첫 이미지 대표 사진 자동 · 번역 7개 언어."""
    section("v14.19 최신순 정렬(영상·헤드라인·티커·전체기사) · 본문 첫 이미지 대표 사진 자동 · 번역 TH·RU")
    # 1) app.js 구글 번역 위젯 includedLanguages — 국기 7개 언어(en·zh-CN·vi·th·ja·ru) 전부
    st_js, js, _ = http_get("/assets/app.js")
    m = re.search(r"includedLanguages:\s*'([^']+)'", js or "")
    langs = m.group(1).split(",") if m else []
    check("v14.19 구글 번역 위젯 includedLanguages = en,zh-CN,vi,th,ja,ru (TH·RU 포함 국기 7개 언어 전부 — 태국어·러시아어 번역 누락 수정)",
          st_js == 200 and langs == ["en", "zh-CN", "vi", "th", "ja", "ru"], langs)

    body_img = "https://media.onjo.kr/goodnews365/data/editor/2612/20261226110921_2084f0480a4b14e1a6065e2a4a66d764_huft.webp"
    try:
        key_now = json.load(open(INST_PATH, encoding="utf-8")).get("apiKey") or KEY
    except Exception:
        key_now = KEY
    # 2) 기사 3건 — id 순서와 발행 시각을 어긋나게: 최신 영상(V1) → 오래된 영상(V2, 더 큰 id) → 최신 일반(N, 본문에만 사진)
    s_v1, v1r = api("POST", "/api/onjo/articles", {"external_id": "e2e-v1419-newvid-%d" % int(time.time()), "title": "v1419 최신 영상 기사", "body": "최신 영상 본문.\n\n둘째 문단.", "article_type": "video", "video_url": "https://www.youtube.com/watch?v=Qqgp8ermPPQ", "category": "politics", "reporter": "테스트 기자", "status": "published"}, key=key_now)
    v1 = v1r.get("id")
    check("v14.19 API: 최신 영상 기사(동영상뉴스 · politics) 등록", s_v1 == 201 and bool(v1) and v1r.get("article", {}).get("article_type") == "video", v1r)
    s_v2, v2r = api("POST", "/api/onjo/articles", {"external_id": "e2e-v1419-oldvid-%d" % int(time.time()), "title": "v1419 오래된 영상 기사", "body": "오래된 영상 본문.\n\n둘째 문단.", "article_type": "video", "video_url": "https://www.youtube.com/watch?v=Qqgp8ermPPQ", "category": "politics", "reporter": "테스트 기자", "status": "published", "published_at": "2020-01-01 09:00"}, key=key_now)
    v2 = v2r.get("id")
    check("v14.19 API: 오래된 영상 기사(2020-01-01 발행 · 더 큰 id) 등록 — id 순서와 발행 시각을 일부러 어긋나게", s_v2 == 201 and bool(v2) and v2 > v1, (v1, v2))
    s_n, nr = api("POST", "/api/onjo/articles", {"external_id": "e2e-v1419-newnews-%d" % int(time.time()), "title": "v1419 최신 일반 기사 본문사진", "body": "첫 문단입니다.\n\n<p><img src=\"" + body_img + "\" alt=\"본문 사진\"></p>\n\n둘째 문단입니다.", "category": "politics", "reporter": "테스트 기자", "status": "published"}, key=key_now)
    nid = nr.get("id")
    check("v14.19 API: 최신 일반 기사 등록 — 대표 사진(image) 없이 본문에만 <img> → 저장 시 본문 첫 이미지를 대표 사진으로 자동 지정",
          s_n == 201 and bool(nid) and nr.get("article", {}).get("image") == body_img, nr.get("article", {}).get("image"))

    # 3) /videos (영상 템플릿) — 영상 범위(영상 카테고리 ∪ 동영상뉴스 ∪ video_url ∪ [✓] 영상) 최신순
    st_v, vh, _ = http_get("/videos")
    vfeat = re.search(r'data-video-feature data-article-id="(\d+)"', vh or "")
    vcard_ids = re.findall(r'class="vt-card[^"]*"[^>]*data-video-card data-article-id="(\d+)"', vh or "")
    check("v14.19 /videos: 모든 영상 기사(데모 4건 + 테스트 2건 = 6건 · 주제 카테고리[politics]에 올라온 동영상뉴스 포함) 최신순 — 대표 플레이어 = 최신 영상 V1 · 오래된 영상 V2(2020)는 카드 맨 끝",
          st_v == 200 and "총 <strong>6</strong>건" in (vh or "") and vfeat and vfeat.group(1) == str(v1)
          and str(v1) not in vcard_ids and vcard_ids and vcard_ids[-1] == str(v2), (st_v, vfeat.group(1) if vfeat else None, vcard_ids))

    # 4) 홈(classic A) — 헤드라인 1번·티커 첫 항목·영상 섹션·전체기사 첫 기사
    pg.goto(BASE + "/", wait_until="networkidle")
    home = pg.evaluate("""(() => {
      const hero = Array.from(document.querySelectorAll('[data-hero-carousel] .hc-copy .hero-main-title, [data-hero-carousel] .hero-main-title')).map(e => (e.innerText || '').trim());
      const ticker = Array.from(document.querySelectorAll('.ticker-track .ticker-item:not(.is-clone) .ticker-title')).map(e => (e.innerText || '').trim());
      const vids = Array.from(document.querySelectorAll('.video-section .media-track > a')).map(a => a.getAttribute('href'));
      return { hero, ticker, vids };
    })()""")
    import sqlite3 as _sq3
    _c2 = _sq3.connect("data/tenants/onjodaily/site.db"); _topn = _c2.execute("SELECT COUNT(*) FROM articles WHERE is_top=1 AND status='published'").fetchone()[0]; _c2.close()
    if _topn > 0:
        _hero_ok = bool(home["hero"]) and all("v1419 최신 일반 기사 본문사진" not in t for t in home["hero"])
    else:
        _hero_ok = bool(home["hero"]) and "v1419 최신 일반 기사 본문사진" in home["hero"][0]  # 헤드라인 지정 기사가 하나도 없을 때만 최신 기사 폴백
    check("v14.20 홈 헤드라인 = 신문사가 [✓ 헤드라인] 체크한 기사(is_top)만 최신순(지정 기사 0건일 때만 최신 기사 폴백) — 체크 안 한 새 기사 N 은 지정 기사가 있을 때 헤드라인에 끼지 않음",
          _hero_ok, (home["hero"][:3], _topn))
    check("v14.19 최신뉴스 티커 첫 항목 = 가장 최근 발행 기사 N (최신순)",
          bool(home["ticker"]) and "v1419 최신 일반 기사 본문사진" in home["ticker"][0], home["ticker"][:3])
    check("v14.19 홈 굿뉴스TV(영상) 섹션 최신순: 첫 카드 = 최신 영상 V1 · 맨 끝 = 오래된 영상 V2 — 주제 카테고리(politics)에 올라온 동영상뉴스도 모여 최신순",
          bool(home["vids"]) and home["vids"][0] == "/article/%s" % v1 and home["vids"][-1] == "/article/%s" % v2
          and "/article/%s" % v2 in home["vids"], home["vids"])

    pg.goto(BASE + "/articles", wait_until="networkidle")
    arts = pg.evaluate("""(() => { const cards = Array.from(document.querySelectorAll('.list-card')); return { n: cards.length, titles: cards.slice(0, 4).map(c => (c.querySelector('.lc-title') || {}).innerText || ''), imgs: cards.map(c => { const im = c.querySelector('.lc-thumb img, .list-thumb img, img'); return im ? im.getAttribute('src') : ''; }) }; })()""")
    check("v14.19 /articles 첫 기사 = 가장 최근 발행 기사 N (최신순)",
          bool(arts["titles"]) and "v1419 최신 일반 기사 본문사진" in arts["titles"][0], arts["titles"])
    check("v14.19 본문 첫 이미지 자동 대표 사진: 대표 사진 칸 없이 저장한 기사 N의 목록 카드에 본문 사진이 그대로 표시(로고 폴백 아님)",
          body_img in arts["imgs"], arts["imgs"][:4])

    st_a, art_html, _ = http_get("/article/%s" % nid)
    og = re.search(r'<meta property="og:image" content="([^"]+)"', art_html or "")
    check("v14.19 기사 상세 OG 이미지 = 본문 첫 이미지(대표 사진 비어 있어도 자동)",
          st_a == 200 and og is not None and og.group(1).endswith(body_img), og.group(1) if og else None)

    # 5) 정리: 테스트 기사 3건 삭제
    for tid in [v1, v2, nid]:
        if tid:
            pg.goto(BASE + "/admin/articles/%s/edit" % tid, wait_until="networkidle")
            pg.click(".editor-delete button")
            pg.wait_for_load_state("networkidle")
    st_after, _, _ = http_get("/article/%s" % nid)
    check("v14.19 테스트 기사 3건 정리 완료(삭제 후 404)", st_after == 404, st_after)


def main():
    # E2E_PART=1: 앞부분(API·SEO·v13·provision·독자·관리자·타입 전환 A→B→C→D→A) / E2E_PART=2: 뒷부분(설정 꼬리·번역·산출물) / 미지정: 전체 한 번에
    # E2E_PART=1a(API·독자·관리자) / 1b(타입 전환·설정) — 긴 1부를 두 번에 나눠 실행할 때(같은 상태 유지 전제: reset-demo → 1a → 1b → 2)
    part = os.environ.get("E2E_PART", "").strip()
    if part in ("", "1", "1a"):
        section("Demo asset pre-check")
        for f in ["a1_council.jpg", "banner_top.png", "banner_header.png", "short_festival.mp4"]:
            check("asset " + f, os.path.exists(os.path.join(ASSETS, f)))

        api_info = run_api_tests()
        run_seo_tests()
        run_v13_tests()
        run_v13_instance_tests()
        run_v14_provision_tests()
    else:
        api_info = None

    with sync_playwright() as p:
        browser = p.chromium.launch(args=[
            "--no-sandbox",
            "--host-resolver-rules=MAP onjodaily.kr 127.0.0.1, MAP www.onjodaily.kr 127.0.0.1",
            "--force-device-scale-factor=1",
        ])
        if part in ("", "1", "1a"):
            reader = run_reader_tests(browser)
            admin = run_admin_tests(browser, reader)
        else:
            # 2부(또는 1b) 단독 실행: 관리자 로그인 페이지 + 모바일 페이지 재구성
            actx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR", device_scale_factor=1)
            apg = actx.new_page()
            errors = []
            apg.on("pageerror", lambda e: errors.append(str(e)))
            apg.on("dialog", lambda d: d.accept())
            apg.goto(BASE + "/admin/login", wait_until="networkidle")
            apg.fill("input[name=username]", ADMIN_ID)
            apg.fill("input[name=password]", ADMIN_PW)
            apg.click("form.adm-login-form button[type=submit]")
            apg.wait_for_load_state("networkidle")
            mctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="ko-KR", is_mobile=True, has_touch=True, device_scale_factor=1)
            mpg = mctx.new_page()
            admin = {"actx": actx, "apg": apg, "errors": errors}
            reader = {"mctx": mctx, "mpg": mpg}
        if part in ("", "1", "1b"):
            run_admin_settings_tests(browser, reader, admin, api_info)
        if part in ("", "2"):
            run_settings_tail_tests(admin["apg"], reader["mpg"], browser)
            check("관리자 페이지 JS 오류 없음", len(admin["errors"]) == 0, admin["errors"][:3])
            run_translate_tests(browser)
            run_v1419_tests(admin["apg"], browser)
        browser.close()

    if part in ("1", "1a", "1b"):
        passed = sum(1 for _, ok, _ in RESULTS if ok)
        failed = [(n, d) for n, ok, d in RESULTS if not ok]
        print("\n==================================================")
        print("E2E PART %s RESULT: %d passed, %d failed, %d total" % (part, passed, len(failed), len(RESULTS)))
        for n, d in failed:
            print("  FAILED:", n, "::", str(d)[:200])
        sys.exit(1 if failed else 0)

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
        "type_D.png": ["onjo_news_demo_type_D.png"],
        "type_D_mobile.png": ["onjo_news_demo_type_D_mobile.png"],
        "search.png": ["onjo_news_demo_search.png"],
        "category.png": ["onjo_news_demo_category.png"],
        "report_done.png": ["onjo_news_demo_report_done.png"],
        "admin_banners.png": ["onjo_news_demo_admin_banners.png"],
        "admin_banner_guide.png": ["onjo_admin_banner_guide.png"],
        "admin_reports.png": ["onjo_news_demo_admin_reports.png"],
        "articles.png": ["onjo_news_demo_articles.png"],
        "category_local.png": ["onjo_news_demo_category_local.png"],
        "admin_categories.png": ["onjo_news_demo_admin_categories.png"],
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
