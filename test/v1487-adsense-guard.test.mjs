// v14.87: 구글 애드센스(AdSense) 수익광고 배너 삭제 보호 잠금 단위 테스트
//  · 보호 판별(isProtectedAdBanner) — 제목·코드·메모의 adsense/adsbygoogle/ca-pub- · ad_type='adsense'
//  · 관리자 /admin/banners UI — 🔒 수익광고 보호 배지 · 삭제 버튼 disabled+title · 미사용/사용 전환·수정은 그대로
//  · 서버 가드 — 보호 대상 삭제 POST → 409 adsense_protected(DB·파일 그대로), 일반 배너 삭제는 기존과 동일
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings } from '../src/db.mjs';
import { hashPassword, createSession, getSessionUser } from '../src/auth.mjs';
import { bannersPage, bannerFormPage } from '../src/views/admin.mjs';
import { bannerDelete, bannerToggle, bannersGet } from '../src/routes/admin.mjs';
import { isProtectedAdBanner, ADSENSE_PROTECTED_CODE, ADSENSE_LOCK_BADGE, ADSENSE_DELETE_LOCK_TITLE } from '../src/ad-guard.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const adminSrc = read('src/routes/admin.mjs');
const adminViewSrc = read('src/views/admin.mjs');
const cssSrc = read('src/public/admin.css');

/* ---------------------------------- ① 소스 가드 ---------------------------------- */
assert.ok(adminSrc.includes("from '../ad-guard.mjs'"), 'admin routes import ad-guard');
assert.ok(adminSrc.includes('isProtectedAdBanner(b)') && adminSrc.includes('sendJson(ctx.res, 409, adsenseProtectedPayload())'), 'bannerDelete guards protected adsense banner with 409');
assert.ok(adminViewSrc.includes("from '../ad-guard.mjs'"), 'admin views import ad-guard');
assert.ok(adminViewSrc.includes('ADSENSE_LOCK_BADGE') && adminViewSrc.includes('ADSENSE_DELETE_LOCK_TITLE'), 'banners page uses lock badge + lock title');
assert.ok(cssSrc.includes('.badge-adlock') && cssSrc.includes('.btn-adm-danger[disabled]'), 'admin.css has lock badge / disabled delete button styles');

/* ---------------------------------- ② 보호 판별 ---------------------------------- */
// 실제 수익광고 배너(제목 'AdSense 728×90', ad_type 'adsense')
assert.equal(isProtectedAdBanner({ id: 16, title: 'AdSense 728×90', ad_type: 'adsense', ad_slot: '8228808252' }), true, 'AdSense manual unit row protected');
// 제목만으로도 보호 — 대소문자 무시
assert.equal(isProtectedAdBanner({ id: 17, title: '구글 ADSENSE 수익광고 728x90', ad_type: 'image' }), true, 'title adsense (uppercase) protected');
assert.equal(isProtectedAdBanner({ id: 18, title: 'adsbygoogle 반응형 광고' }), true, 'title adsbygoogle protected');
assert.equal(isProtectedAdBanner({ id: 19, title: '수익광고 ca-pub-1234567890' }), true, 'title ca-pub- protected');
// 코드·메모 필드
assert.equal(isProtectedAdBanner({ id: 20, title: '본문 상단 광고', embed_code: '<ins class="adsbygoogle" data-ad-client="ca-pub-1"></ins>' }), true, 'embed_code adsbygoogle protected');
assert.equal(isProtectedAdBanner({ id: 21, title: '본문 하단 광고', html: '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=CA-PUB-999"></script>' }), true, 'html googleads script protected (CA-PUB- uppercase)');
assert.equal(isProtectedAdBanner({ id: 22, title: '사이드 광고', script: "<script>adsbygoogle.push({})</script>" }), true, 'script field protected');
assert.equal(isProtectedAdBanner({ id: 23, title: '날개 광고', memo: '구글 애드센스 수익금용 — 지우지 말 것' }), true, 'memo korean 애드센스 protected');
assert.equal(isProtectedAdBanner({ id: 24, title: '메인 광고', code: 'ca-pub-1234' }), true, 'code field protected');
// 일반 배너는 절대 잠기지 않는다
assert.equal(isProtectedAdBanner({ id: 3, title: '충청남도의회', ad_type: 'image', link_url: 'http://council.chungnam.go.kr/', image: '/uploads/council.gif' }), false, 'normal gif banner not protected');
assert.equal(isProtectedAdBanner({ id: 4, title: '2027 논산 세계딸기산업엑스포', notice_body: '기간 2027.1.1~1.31', link_url: 'https://www.2027nonsanexpo.or.kr/' }), false, 'normal notice banner not protected');
assert.equal(isProtectedAdBanner({ id: 5, title: '충청남도', image: 'https://example.com/adsense-less.png' }), false, 'image path not scanned for token');
assert.equal(isProtectedAdBanner({ id: 6, title: '온조 AI 통합 솔루션', ad_type: 'image', ad_slot: '' }), false, 'plain banner not protected');
assert.equal(isProtectedAdBanner(null), false, 'null not protected');
assert.equal(isProtectedAdBanner(undefined), false, 'undefined not protected');
assert.equal(ADSENSE_PROTECTED_CODE, 'adsense_protected');

/* ---------------------------------- ③ 관리자 배너 목록 UI ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const now = '2027-01-01T03:00:00.000Z';
const settings = { ...getAllSettings(db), site_name: '굿뉴스365' };
const adminUser = { id: 1, role: 'admin', username: 'admin', displayName: '관리자', token: 'csrf-token-1' };
const createdAt = '2026-12-30T00:00:00.000Z';
const insBanner = db.prepare('INSERT INTO banners (id, title, position, media_type, image, link_url, notice_body, notice_image, ad_type, ad_slot, ad_width, ad_height, ad_format, device, starts_at, ends_at, active, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
insBanner.run(16, 'AdSense 120×240', 'wing_left', 'image', '', '', '', '', 'adsense', '8102338250', 120, 240, '', 'pc', null, null, 1, 0, createdAt);
insBanner.run(17, 'AdSense 728×90', 'article_bottom', 'image', '', '', '', '', 'adsense', '8228808252', 728, 90, '', 'pc', null, null, 1, 1, createdAt);
insBanner.run(18, '구글 애드센스 수익광고 (이미지형)', 'side', 'image', '/uploads/ad.png', '', '', '', 'image', '', 0, 0, '', 'all', null, null, 1, 2, createdAt);
insBanner.run(3, '충청남도의회', 'side', 'gif', '/uploads/council.gif', 'http://council.chungnam.go.kr/', '', '', 'image', '', 0, 0, '', 'pc', null, null, 1, 3, createdAt);
insBanner.run(5, '충청남도', 'strip', 'gif', '/uploads/chungnam.gif', 'https://www.chungnam.go.kr/main.do', '', '', 'image', '', 0, 0, '', 'pc', null, null, 1, 4, createdAt);

const banners = db.prepare('SELECT * FROM banners ORDER BY sort ASC, id ASC').all();
const listHtml = bannersPage({ settings, user: adminUser, csrf: adminUser.token, banners, query: new URLSearchParams('') });
const badgeCount = listHtml.split(ADSENSE_LOCK_BADGE).length - 1;
assert.equal(badgeCount, 3, 'badge shown on all 3 protected banners');
assert.ok(listHtml.includes('🔒 수익광고 보호'), 'badge text');
assert.ok(listHtml.includes('badge badge-adlock'), 'badge class');
assert.ok(listHtml.includes('adm-adlock-note') && listHtml.includes('수익광고 보호</strong>(구글 애드센스) 배너 3개'), 'protected count notice');
assert.ok(listHtml.includes('삭제가 잠겨'), 'lock explanation shown');

// 보호 배너 행: 삭제 버튼 disabled + title, 미사용/사용 전환·수정 버튼은 그대로
const rowOf = (html, id) => {
  const start = html.indexOf(`action="/admin/banners/${id}/toggle"`);
  assert.ok(start >= 0, `row ${id} exists`);
  return html.slice(start, html.indexOf('</tr>', start));
};
const row16 = rowOf(listHtml, 16);
assert.ok(/<button type="submit"[^>]*disabled aria-disabled="true"[^>]*>삭제<\/button>/.test(row16), 'protected row delete button disabled');
assert.ok(row16.includes(`title="${ADSENSE_DELETE_LOCK_TITLE.replace(/'/g, '&#39;')}"`) || row16.includes(ADSENSE_DELETE_LOCK_TITLE), 'disabled delete button carries lock title');
assert.ok(!row16.includes('data-confirm'), 'protected delete form has no confirm prompt');
assert.ok(row16.includes('>미사용 전환</button>'), 'protected row still allows OFF toggle as 미사용 전환');
assert.ok(row16.includes(`href="/admin/banners/16/edit"`), 'protected row still has edit link');
const row17 = rowOf(listHtml, 17);
assert.ok(row17.includes('disabled') && row17.includes('>삭제</button>'), 'second adsense row locked');
const row18 = rowOf(listHtml, 18);
assert.ok(row18.includes('disabled'), 'title-keyword protected row locked too');
// 일반 배너는 기존 그대로 — 삭제 버튼 활성 + 확인창 + OFF 전환
const row3 = rowOf(listHtml, 3);
assert.ok(!row3.includes('disabled'), 'normal banner delete button stays enabled');
assert.ok(row3.includes('data-confirm="이 배너를 삭제하시겠습니까?"'), 'normal banner keeps confirm');
assert.ok(row3.includes('>OFF 전환</button>') && !row3.includes(ADSENSE_LOCK_BADGE), 'normal banner toggle untouched, no badge');
assert.ok(!row3.includes('badge-adlock'), 'normal banner has no lock badge');
// 일반 배너만 있을 때는 안내 줄 없음
const plainHtml = bannersPage({ settings, user: adminUser, csrf: adminUser.token, banners: banners.filter((b) => b.id === 3 || b.id === 5), query: new URLSearchParams('') });
assert.ok(!plainHtml.includes('adm-adlock-note') && !plainHtml.includes(ADSENSE_LOCK_BADGE), 'no lock notice when no protected banner');

// 수정 화면 — 보호 배너엔 잠금 안내, 일반 배너엔 없음
const editProtected = bannerFormPage({ settings, user: adminUser, csrf: adminUser.token, banner: banners.find((b) => b.id === 16), isNew: false, query: new URLSearchParams('') });
assert.ok(editProtected.includes('adm-adlock-note') && editProtected.includes('삭제가 잠겨'), 'edit form shows lock notice for protected banner');
assert.ok(editProtected.includes('배너 수정 저장'), 'edit save button still available');
const editNormal = bannerFormPage({ settings, user: adminUser, csrf: adminUser.token, banner: banners.find((b) => b.id === 3), isNew: false, query: new URLSearchParams('') });
assert.ok(!editNormal.includes('adm-adlock-note'), 'normal banner edit has no lock notice');

/* ---------------------------------- ④ 서버 가드 (HTTP 통합) ---------------------------------- */
db.prepare('INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?,?,?,?,?)')
  .run('admin', hashPassword('pw-test-123'), '관리자', 'admin', now);
const userId = db.prepare("SELECT id FROM users WHERE username = 'admin'").get().id;
const sessionToken = createSession(db, userId);
const tenant = { slug: 'test', db, uploadsDir: path.join(os.tmpdir(), 'onjo-adsense-guard-test-uploads'), dbPath: ':memory:' };

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const origin = req.headers.host ? `http://${req.headers.host}` : '';
  req.headers.origin = req.headers['x-test-origin'] || origin;
  const user = req.headers['x-test-noauth'] ? null : getSessionUser(db, { headers: req.headers });
  const ctx = { req, res, db, tenant, user, query: u.searchParams, now, settings: getAllSettings(db) };
  let m;
  if (req.method === 'GET' && u.pathname === '/admin/banners') return bannersGet(ctx);
  if (req.method === 'POST' && (m = u.pathname.match(/^\/admin\/banners\/(\d+)\/delete$/))) return bannerDelete(ctx, Number(m[1]));
  if (req.method === 'POST' && (m = u.pathname.match(/^\/admin\/banners\/(\d+)\/toggle$/))) return bannerToggle(ctx, Number(m[1]));
  res.writeHead(404); res.end('nf');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const post = async (urlPath, fields, headers = {}) => {
  const r = await fetch(base + urlPath, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `ns_sid=${sessionToken}`, ...headers }, body: new URLSearchParams(fields).toString() });
  return { status: r.status, loc: r.headers.get('location') || '', type: r.headers.get('content-type') || '', body: await r.text() };
};
const cnt = (id) => db.prepare('SELECT * FROM banners WHERE id = ?').get(id);
const locText = (l) => decodeURIComponent(String(l).replace(/\+/g, ' '));
try {
  // (a) 보호 대상 삭제 POST → 409 adsense_protected · DB 그대로
  let r = await post('/admin/banners/16/delete', { _csrf: sessionToken });
  assert.equal(r.status, 409, 'protected adsense delete rejected with 409');
  assert.ok(r.type.includes('application/json'), '409 body is JSON');
  let j = JSON.parse(r.body);
  assert.equal(j.ok, false);
  assert.equal(j.error, 'adsense_protected');
  assert.equal(j.code, 'adsense_protected');
  assert.ok(String(j.message).includes('삭제가 잠겨') && String(j.message).includes('미사용'), '409 message explains lock + 미사용 전환');
  assert.ok(cnt(16), 'protected banner row still exists');
  assert.ok(cnt(17) && cnt(18), 'other protected rows untouched');

  // (b) 제목에 adsense 가 있는 이미지형 배너도 409
  r = await post('/admin/banners/18/delete', { _csrf: sessionToken });
  assert.equal(r.status, 409, 'title-keyword protected banner also 409');
  assert.equal(JSON.parse(r.body).error, 'adsense_protected');
  assert.ok(cnt(18), 'title-keyword banner still exists');

  // (c) 일반 배너 삭제는 기존과 동일 — 302 + 안내 + 행 삭제
  r = await post('/admin/banners/5/delete', { _csrf: sessionToken });
  assert.equal(r.status, 302, 'normal banner delete still redirects');
  assert.ok(locText(r.loc).includes('삭제했습니다'), 'normal delete success message: ' + r.loc);
  assert.equal(cnt(5), undefined, 'normal banner actually deleted');
  assert.ok(cnt(3), 'other normal banner untouched');

  // (d) 권한 없는(비로그인) 요청 → 403 (기존 권한 검사 유지)
  r = await post('/admin/banners/16/delete', { _csrf: sessionToken }, { 'x-test-noauth': '1' });
  assert.equal(r.status, 403, 'anonymous delete forbidden');
  assert.ok(cnt(16), 'protected row still exists after forbidden attempt');

  // (e) 잘못된 CSRF → 기존 오류 안내(302) · 행 유지
  r = await post('/admin/banners/16/delete', { _csrf: 'wrong-token' });
  assert.equal(r.status, 302);
  assert.ok(r.loc.includes('err=1') && locText(r.loc).includes('보안 토큰'), 'csrf reject as before');
  assert.ok(cnt(16), 'protected row still exists after csrf reject');

  // (f) 일시 중단(미사용 전환)은 그대로 허용 — active 1→0, 행 유지
  r = await post('/admin/banners/16/toggle', { _csrf: sessionToken });
  assert.equal(r.status, 302, 'protected banner toggle allowed');
  assert.ok(locText(r.loc).includes('게재 OFF'), 'toggle off message: ' + r.loc);
  assert.equal(cnt(16).active, 0, 'protected banner deactivated (미사용)');
  assert.ok(cnt(16), 'protected banner not deleted by toggle');
  // 꺼 둔 상태에서도 삭제는 여전히 409
  r = await post('/admin/banners/16/delete', { _csrf: sessionToken });
  assert.equal(r.status, 409, 'deactivated protected banner still cannot be deleted');
  assert.equal(JSON.parse(r.body).error, 'adsense_protected');
  // 다시 사용 전환 — active 0→1
  r = await post('/admin/banners/16/toggle', { _csrf: sessionToken });
  assert.equal(r.status, 302);
  assert.equal(cnt(16).active, 1, 'protected banner back ON (사용)');
  assert.ok(locText(r.loc).includes('게재 ON'), 'toggle on message: ' + r.loc);

  // (g) 목록 화면(HTTP) — 보호 배지 3개 + 잠긴 삭제 버튼, 일반 배너는 활성
  const page = await fetch(base + '/admin/banners', { headers: { cookie: `ns_sid=${sessionToken}` } });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.equal(html.split(ADSENSE_LOCK_BADGE).length - 1, 3, 'live page shows 3 lock badges');
  assert.ok(html.includes('admin.css?v=33'), 'admin.css cache version bumped');
  assert.ok(html.includes('disabled aria-disabled="true"'), 'locked delete button rendered disabled');
} finally {
  await new Promise((r) => server.close(r));
}

console.log('v14.87 adsense guard: all assertions passed');
