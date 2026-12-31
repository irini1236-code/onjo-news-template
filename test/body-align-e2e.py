#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v14.47 기사 본문 정렬 E2E — 서버(127.0.0.1:3100, demo tenant 온조데일리)가 떠 있는 상태에서 실행.
  · 기사 작성 화면: ‘양쪽 정렬’(기본) / ‘왼쪽 정렬’ 버튼 → 본문 textarea 미리보기 정렬 즉시 반영
  · 왼쪽 정렬로 저장 → 공개 기사 .art-body.align-left (text-align: left)
  · 양쪽 정렬로 수정 저장 → 공개 기사 .art-body (text-align: justify · 마지막 줄 왼쪽 · keep-all)
  · 모바일(390px)에서도 양쪽 정렬 · 가로 넘침 없음 · 시험 기사는 삭제
"""
import json
import os
import re
import sys
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INST_PATH = os.path.join(ROOT, "data/tenants/onjodaily/instance.json")
SHOTS = "/workspace/scratch/shots/e2e"
PORT = os.environ.get("PORT", "3100")
API = "http://127.0.0.1:%s" % PORT
BASE = "http://onjodaily.kr:%s" % PORT
os.makedirs(SHOTS, exist_ok=True)

inst = json.load(open(INST_PATH, encoding="utf-8"))
ADMIN_ID = inst["admin"]["username"]
ADMIN_PW = inst["admin"]["password"]

TITLE = "본문 정렬 E2E 시험 기사"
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


def body_style(pg, sel=".art-body"):
    return pg.evaluate(
        """(sel) => { const el = document.querySelector(sel); if (!el) return null;
        const cs = getComputedStyle(el); const p = el.querySelector('p'); const ps = p ? getComputedStyle(p) : null;
        return { cls: el.className, align: cs.textAlign, last: cs.textAlignLast, wb: cs.wordBreak, ow: cs.overflowWrap, pAlign: ps ? ps.textAlign : null }; }""",
        sel,
    )


def run(browser):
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

    section("새 기사 작성 — 본문 정렬 버튼 · textarea 미리보기 즉시 반영")
    pg.goto(BASE + "/admin/articles/new", wait_until="networkidle")
    field = pg.locator(".body-align-field")
    check("본문 칸 위 ‘본문 정렬’ 버튼(양쪽 정렬 / 왼쪽 정렬)", field.count() == 1 and field.inner_text().find("양쪽 정렬") >= 0 and field.inner_text().find("왼쪽 정렬") >= 0, field.inner_text() if field.count() else "")
    check("버튼이 본문 textarea 위(사진방에서 고르기 옆)에 위치", pg.evaluate("""() => { const r = document.querySelector('.body-align-field').getBoundingClientRect(); const t = document.querySelector('#editorForm textarea[name="body"]').getBoundingClientRect(); return r.bottom <= t.top + 2; }"""))
    check("새 기사 기본 선택 = 양쪽 정렬", pg.is_checked('input[name="body_align"][value="justify"]') and not pg.is_checked('input[name="body_align"][value="left"]'))
    st0 = pg.evaluate("""() => { const ta = document.querySelector('#editorForm textarea[name="body"]'); return { align: getComputedStyle(ta).textAlign, data: ta.getAttribute('data-body-align') }; }""")
    check("기본 textarea 미리보기 text-align = justify", st0["align"] == "justify" and st0["data"] == "justify", st0)

    pg.check('input[name="body_align"][value="left"]')
    st1 = pg.evaluate("""() => { const ta = document.querySelector('#editorForm textarea[name="body"]'); return { align: getComputedStyle(ta).textAlign, data: ta.getAttribute('data-body-align') }; }""")
    check("‘왼쪽 정렬’ 클릭 → textarea 미리보기 즉시 left", st1["align"] == "left" and st1["data"] == "left", st1)
    pg.check('input[name="body_align"][value="justify"]')
    st2 = pg.evaluate("""() => { const ta = document.querySelector('#editorForm textarea[name="body"]'); return { align: getComputedStyle(ta).textAlign, data: ta.getAttribute('data-body-align') }; }""")
    check("‘양쪽 정렬’ 클릭 → textarea 미리보기 즉시 justify", st2["align"] == "justify" and st2["data"] == "justify", st2)

    section("왼쪽 정렬로 저장 → 공개 기사")
    pg.check('input[name="body_align"][value="left"]')
    pg.fill('#editorForm input[name="title"]', TITLE)
    pg.fill('#editorForm textarea[name="body"]', "첫 문단입니다. 기사 본문 정렬을 시험하기 위한 임시 문단으로, 문장이 길어져도 가지런하게 보이는지 확인합니다.\n\n둘째 문단입니다. 줄바꿈과 줄 간격이 자연스러운지 확인합니다.")
    pg.click(".editor-actions button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("기사 저장 → 즉시출력", "기사가 출력되었습니다" in flash_text(pg), flash_text(pg))
    pg.goto(BASE + "/admin/articles?q=" + urllib.request.quote(TITLE), wait_until="networkidle")
    href = pg.locator(".articles-table a.td-article-title").first.get_attribute("href") or ""
    m = re.search(r"/admin/articles/(\d+)/edit", href)
    aid = int(m.group(1)) if m else 0
    check("저장된 기사 번호 확인", aid > 0, href)

    pg.goto(BASE + "/article/%d" % aid, wait_until="networkidle")
    s_left = body_style(pg)
    check("공개 기사: .art-body.align-left · text-align left", s_left and "align-left" in s_left["cls"].split() and s_left["align"] == "left" and s_left["pAlign"] == "left", s_left)

    pg.goto(BASE + "/admin/articles/%d/edit" % aid, wait_until="networkidle")
    check("수정 화면: 저장된 ‘왼쪽 정렬’ 선택 + 미리보기 left", pg.is_checked('input[name="body_align"][value="left"]')
          and pg.evaluate("""() => getComputedStyle(document.querySelector('#editorForm textarea[name="body"]')).textAlign""") == "left")

    section("양쪽 정렬로 수정 저장 → 공개 기사 기본 양쪽 정렬")
    pg.check('input[name="body_align"][value="justify"]')
    pg.click(".editor-actions button[type=submit]")
    pg.wait_for_load_state("networkidle")
    check("수정 저장", "수정 저장되었습니다" in flash_text(pg) or "수정되었습니다" in flash_text(pg), flash_text(pg))
    pg.goto(BASE + "/article/%d" % aid, wait_until="networkidle")
    s_j = body_style(pg)
    check("공개 기사: .art-body(align-left 없음) · text-align justify · 문단 justify", s_j and "align-left" not in s_j["cls"].split() and s_j["align"] == "justify" and s_j["pAlign"] == "justify", s_j)
    check("양쪽 정렬 설정: 마지막 줄 왼쪽(text-align-last: left) · keep-all 아님(word-break normal) · overflow-wrap break-word", s_j and s_j["last"] == "left" and s_j["wb"] == "normal" and s_j["ow"] == "break-word", s_j)

    # 모바일 390px — 로그인하지 않은 독자 화면(새 컨텍스트)으로 확인(관리자 로그인 상단 바는 별개)
    mctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="ko-KR", device_scale_factor=1)
    mpg = mctx.new_page()
    mpg.goto(BASE + "/article/%d" % aid, wait_until="networkidle")
    s_m = body_style(mpg)
    overflow = mpg.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    offenders = mpg.evaluate("""() => { const w = window.innerWidth; return Array.from(document.querySelectorAll('body *')).filter(e => { const r = e.getBoundingClientRect(); return r.right > w + 1 && r.width > 0 && getComputedStyle(e).position !== 'fixed'; }).slice(0, 6).map(e => e.tagName + '.' + String(e.className || '').slice(0, 40) + ' r=' + Math.round(e.getBoundingClientRect().right)); }""")
    check("모바일 390px: 양쪽 정렬 유지 · 가로 넘침 없음", s_m and s_m["align"] == "justify" and overflow <= 0, (s_m, overflow, offenders))
    mctx.close()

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
    print("BODY ALIGN E2E RESULT: %d passed, %d failed, %d total" % (passed, len(failed), len(RESULTS)))
    for n, d in failed:
        print("  FAILED:", n, "::", str(d)[:200])
    sys.exit(1 if failed else 0)
