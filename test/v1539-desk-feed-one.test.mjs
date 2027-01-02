// v15.39: 매핑 폼 다중 체크박스(urlencoded 반복 키 → 배열) + [1건 등록대기 시험] 단건 경로(UI·API)
//         · 선택한 source_uid 딱 1건만 비공개 draft 저장 · 자동 수신 스위치(hub_feed_enabled)는 OFF 그대로
//         · 중복 가드(source_uid/external_id/제목 유사) · 첨부·백신 fail-closed(clean 또는 not_applicable 만) · ack 는 test:true 플래그
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';

/* ------------------------------ 0) 단위 시험 ------------------------------ */
const httpMod = await import('../src/http.mjs');
const hf = await import('../src/hub-feed.mjs');

// urlencoded 반복 키 → 배열 보존 · 단일 키는 기존처럼 문자열(호환 100%)
{
  const mkReq = (body, ct = 'application/x-www-form-urlencoded') => {
    const req = Readable.from([Buffer.from(body, 'utf8')]);
    req.headers = { 'content-type': ct };
    return req;
  };
  const multi = await httpMod.parseRequest(mkReq('org_types=%EC%A0%95%EB%B6%80%C2%B7%EC%A7%80%EC%9E%90%EC%B2%B4&org_types=%EA%B8%B0%EC%97%85%C2%B7%EB%AF%BC%EA%B0%84&topic_tags=%EC%A0%95%EC%B9%98&topic_tags=%EA%B2%BD%EC%A0%9C&topic_tags=%EC%82%AC%ED%9A%8C&_csrf=abc&region_primary=%EC%B6%A9%EB%82%A8'));
  assert.deepEqual(multi.fields.org_types, ['정부·지자체', '기업·민간'], '반복 키 org_types → 배열');
  assert.deepEqual(multi.fields.topic_tags, ['정치', '경제', '사회'], '반복 키 topic_tags → 배열');
  assert.equal(multi.fields._csrf, 'abc', '단일 키는 문자열 그대로');
  assert.equal(multi.fields.region_primary, '충남');

  const single = await httpMod.parseRequest(mkReq('a=1&b=%ED%95%9C%EA%B8%80&empty='));
  assert.equal(single.fields.a, '1');
  assert.equal(single.fields.b, '한글');
  assert.equal(single.fields.empty, '');
  assert.ok(!Array.isArray(single.fields.a), '반복되지 않은 키는 배열이 아니다');

  // JSON 본문 파싱은 그대로
  const js = await httpMod.parseRequest(mkReq(JSON.stringify({ source_uid: 'x', n: 2 }), 'application/json'));
  assert.equal(js.fields.source_uid, 'x');
}

// 첨부·백신 fail-closed 게이트 — clean(실제 통과) 또는 not_applicable(첨부 없음)만 통과
assert.equal(hf.isFeedScanAllowed({ scan_status: 'not_applicable', attachment_count: 0, source_file_name: '' }), true);
assert.equal(hf.isFeedScanAllowed({ scan_status: 'clean', attachment_count: 1, source_file_name: 'a.hwpx' }), true);
assert.equal(hf.isFeedScanAllowed({ scan_status: '', attachment_count: 0, source_file_name: '' }), false, '빈 값 차단');
assert.equal(hf.isFeedScanAllowed({ scan_status: 'unverified', attachment_count: 0, source_file_name: '' }), false);
assert.equal(hf.isFeedScanAllowed({ scan_status: 'unscanned', attachment_count: 1, source_file_name: 'a.hwpx' }), false);
assert.equal(hf.isFeedScanAllowed({ scan_status: 'infected', attachment_count: 1, source_file_name: 'a.hwpx' }), false);
assert.equal(hf.isFeedScanAllowed({ scan_status: 'blocked', attachment_count: 1, source_file_name: 'a.hwpx' }), false);
assert.equal(hf.isFeedScanAllowed({ scan_status: 'not_applicable', attachment_count: 1, source_file_name: 'a.hwpx' }), false, '첨부 있는데 not_applicable 거부');
assert.equal(hf.isFeedScanAllowed({ scan_status: 'clean', attachment_count: 0, source_file_name: '' }), false, '첨부 없는데 clean 은 인정하지 않음');
assert.equal(hf.isFeedScanAllowed(null), false);

/* ------------------------------ 1) 서버 fixture ------------------------------ */
const HUB_TOKEN = 'fixture-hub-token-v1539-one';
let feedItems = [];
let ackFail = false;
let feedCalls = 0;
let ackCalls = [];
const hub = http.createServer((req, res) => {
  const url = String(req.url || '').split('?')[0];
  if (String(req.headers.authorization || '') !== `Bearer ${HUB_TOKEN}`) {
    res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"ok":false}'); return;
  }
  const mEnt = /^\/api\/tenants\/([^/]+)\/entitlements$/.exec(url);
  if (mEnt) {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, slug: decodeURIComponent(mEnt[1]), name: '시험 언론사', domain: 'fixture.test', status: 'active', modules: { home: true, desk: true, banner: false, cut: false }, limits: { ai_monthly_limit: 300, storage_limit_gb: 25 }, updated_at: new Date().toISOString() }));
    return;
  }
  if (url === '/api/hub/feed') {
    feedCalls += 1;
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, tenant: 'fixture', generated_at: new Date().toISOString(), total: feedItems.length, count: feedItems.length, limit: 100, offset: 0, articles: feedItems }));
    return;
  }
  if (url === '/api/hub/feed/ack' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let parsed = null; try { parsed = JSON.parse(body); } catch { /* ignore */ }
      ackCalls.push(parsed);
      if (ackFail) { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"ok":false,"error":"forced_fail"}'); return; }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, recorded: (parsed && parsed.items ? parsed.items.length : 0), duplicates: 0, failed: 0 }));
    });
    return;
  }
  res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"ok":false}');
});
await new Promise((r) => hub.listen(0, '127.0.0.1', r));
const hubBase = `http://127.0.0.1:${hub.address().port}`;

/* ------------------------------ 2) 테넌트 fixture ------------------------------ */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1539-one-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: '시험 언론사' }],
}));
process.env.DATA_DIR = dataDir;
process.env.TENANT = '';
process.env.NODE_ENV = 'test';
process.env.ONJO_HUB_URL = hubBase;
process.env.ONJO_TENANT_SLUG = 'fixture';
process.env.ONJO_ENTITLEMENTS_TOKEN = HUB_TOKEN;
process.env.HUB_FEED_WORKER_ENABLED = '0';
for (const k of ['RAILWAY_ENVIRONMENT', 'RAILWAY_ENVIRONMENT_ID', 'RAILWAY_ENVIRONMENT_NAME', 'RAILWAY_PROJECT_ID', 'RAILWAY_PUBLIC_DOMAIN', 'RAILWAY_STATIC_URL', 'RAILWAY_PRIVATE_DOMAIN', 'RAILWAY_SERVICE_NAME', 'SITE_URL', 'ALLOWED_HOSTS', 'ONJO_ALLOWED_HOSTS', 'ONJO_HQ_BOOTSTRAP_TENANT', 'ONJO_LICENSE_URL', 'ONJO_LICENSE_HOST', 'ONJO_LICENSE_KEY', 'ONJO_LICENSE_TENANT_SLUG', 'HUB_INGEST_TOKEN']) delete process.env[k];

const { initSchema, setSetting } = await import('../src/db.mjs');
const { hashPassword, SESSION_COOKIE } = await import('../src/auth.mjs');
const { createNewsServer } = await import('../server.mjs');

const PW = 'pw-test-1539';
let catCultureId, catTravelId, reporterId, adminId, readerId;
{
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(db);
  setSetting(db, 'site_name', '시험 언론사');
  setSetting(db, 'site_type', 'classic');
  setSetting(db, 'domain', 'fixture.test');
  const now = new Date().toISOString();
  const insCat = db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)');
  catCultureId = Number(insCat.run('culture', '문화', 1, null, now).lastInsertRowid);
  catTravelId = Number(insCat.run('travel', '여행', 2, catCultureId, now).lastInsertRowid);
  insCat.run('politics', '정치', 3, null, now);
  const ins = db.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  adminId = Number(ins.run('deskadmin', hashPassword(PW), '데스크 관리자', 'admin@fixture.test', 'admin', now).lastInsertRowid);
  reporterId = Number(ins.run('leemw', hashPassword(PW), '이명우', 'lee@fixture.test', 'reporter', now).lastInsertRowid);
  ins.run('deskhq', hashPassword(PW), '온조 본사 관리자', 'hq@onjo.kr', 'hq', now);
  readerId = Number(ins.run('deskreader', hashPassword(PW), '일반독자', 'r@example.kr', 'reader', now).lastInsertRowid);
  // 기존 기사 — 제목 유사 중복 후보 판정용(이미 발행된 기사)
  db.prepare(`INSERT INTO articles (external_id, title, subtitle, body, category_id, reporter, status, published_at, created_at, updated_at, source)
              VALUES (NULL, ?, '', '기존 기사 본문', ?, '김기자 기자', 'published', ?, ?, ?, 'admin')`).run(
    '세종시 교부세 역대 최대…', null, now, now, now,
  );
  db.close();
}
const existingArticleCount = 1;

/* ------------------------------ 3) 피드 기사 픽스처 ------------------------------ */
function hubArticle(over = {}) {
  return {
    id: 11,
    source_uid: 'hub-uid-11',
    source_org: '외교부',
    region_primary: '충남',
    region_secondary: '천안시',
    org_type: '정부·지자체',
    topic_tags: ['문화·관광'],
    is_subsidiary: false,
    // 굽은따옴표를 일부러 섞어 보낸다 — 저장 시 직선 따옴표(' ")로 통일되는지 확인
    title: '임웅순 외교부장관, “중동” 지역 재외국민 안전 긴급 점검',
    subtitle: '‘재외공관’ 비상연락체계 가동',
    body_text: '외교부는 “중동 지역” 재외국민 안전을 긴급 점검했다.\n\n‘재외공관’ 비상연락체계를 가동했다.',
    body_html: '<p>외교부는 “중동 지역” 재외국민 안전을 긴급 점검했다.</p>',
    status: 'pending',
    hold_reason: '',
    embargo_at: null,
    photo_status: 'none',
    photo_count: 0,
    photos: [],
    source_sha256: 'a'.repeat(64),
    message_id: '<hub-msg-11@onjo.kr>',
    // v15.39: 첨부 없는 허브 기사는 scan_status='not_applicable'
    attachment_count: 0,
    source_file_name: '',
    scan_status: 'not_applicable',
    ...over,
  };
}
const BASE_FEED = [
  hubArticle(), // ① 매칭 + 저장 대상 (#11)
  hubArticle({ id: 6, source_uid: 'hub-uid-6', title: '세종시 2027년 보통교부세 역대 최대 2,542억 확보', region_primary: '충남', topic_tags: ['문화·관광'] }), // ② 제목 유사 후보
  hubArticle({ id: 12, source_uid: 'hub-uid-hold', title: '바이러스 첨부 보류 기사', status: 'hold', hold_reason: 'blocked_virus_attachment' }), // ③ 보류
  hubArticle({ id: 14, source_uid: 'hub-uid-blank-scan', title: '첨부·백신 미검증 기사', scan_status: '', attachment_count: 1, source_file_name: '보도자료.hwpx' }), // ④ 백신 미검증 → 차단
];
feedItems = BASE_FEED.slice();

const server = createNewsServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

async function login(username, password = PW) {
  const r = await fetch(`${base}/admin/login`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, password }), redirect: 'manual',
  });
  assert.equal(r.status, 302, `login ${username}`);
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(cookie.startsWith(SESSION_COOKIE + '='));
  return { cookie, token: cookie.slice(SESSION_COOKIE.length + 1) };
}
async function postForm(p, fields, cookie) {
  const r = await fetch(base + p, {
    method: 'POST', headers: { cookie: cookie || '', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields), redirect: 'manual',
  });
  return { status: r.status, location: r.headers.get('location') || '', body: await r.text() };
}
async function postRaw(p, bodyString, cookie) {
  const r = await fetch(base + p, {
    method: 'POST', headers: { cookie: cookie || '', 'content-type': 'application/x-www-form-urlencoded' },
    body: bodyString, redirect: 'manual',
  });
  return { status: r.status, location: r.headers.get('location') || '', body: await r.text() };
}
async function getPage(p, cookie) {
  const r = await fetch(base + p, { headers: cookie ? { cookie } : {}, redirect: 'manual' });
  return { status: r.status, body: await r.text(), location: r.headers.get('location') || '' };
}
function dbAll(sql, ...args) {
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  try { return db.prepare(sql).all(...args); } finally { db.close(); }
}
function dbGet(sql, ...args) {
  const rows = dbAll(sql, ...args);
  return rows[0] || null;
}
const msgOf = (loc) => new URL(loc, base).searchParams.get('msg') || '';
const hasCurly = (s) => /[\u2018\u2019\u201C\u201D]/.test(String(s || ''));

try {
  const admin = await login('deskadmin');
  const hq = await login('deskhq');
  const rep = await login('leemw');
  const reader = await login('deskreader');

  /* ---------- 1) 매핑 폼 다중 체크박스 저장 — urlencoded 반복 키(org_types · topic_tags) ---------- */
  const multiBody = new URLSearchParams();
  multiBody.append('_csrf', admin.token);
  multiBody.append('region_primary', '충남');
  multiBody.append('region_secondary', '천안시');
  multiBody.append('org_types', '정부·지자체');
  multiBody.append('org_types', '기업·민간');
  multiBody.append('topic_tags', '문화·관광');
  multiBody.append('topic_tags', '경제');
  multiBody.append('topic_tags', '정치');
  multiBody.append('include_subsidiary', '1');
  multiBody.append('category_id', String(catTravelId));
  multiBody.append('reporter_user_id', String(reporterId));
  multiBody.append('active', '1');
  const saveMulti = await postRaw('/admin/desk/subscriptions/save', multiBody.toString(), admin.cookie);
  assert.ok(saveMulti.status === 302 && saveMulti.location.includes('msg=') && !saveMulti.location.includes('err=1'), '다중 체크박스 저장 성공: ' + decodeURIComponent(saveMulti.location));
  const rule = dbGet('SELECT * FROM hub_subscriptions ORDER BY id DESC LIMIT 1');
  assert.deepEqual(JSON.parse(rule.org_types), ['정부·지자체', '기업·민간'], '기관 유형 2개 모두 저장');
  assert.deepEqual(JSON.parse(rule.topic_tags), ['문화·관광', '경제', '정치'], '분야 태그 3개 모두 저장');
  assert.equal(rule.region_primary, '충남');
  assert.equal(rule.region_secondary, '천안시');
  assert.equal(Number(rule.include_subsidiary), 1);
  assert.equal(Number(rule.active), 1);
  assert.equal(Number(rule.category_id), catTravelId);
  assert.equal(Number(rule.reporter_user_id), reporterId);
  // 화면에도 여러 태그가 함께 표시된다
  const deskPage1 = await getPage('/admin/desk?refresh=1', admin.cookie);
  assert.equal(deskPage1.status, 200);
  assert.ok(deskPage1.body.includes('정부·지자체 · 기업·민간'), '규칙 행에 기관 유형 2개 표시');
  assert.ok(deskPage1.body.includes('문화·관광 · 경제 · 정치'), '규칙 행에 분야 태그 3개 표시');

  // 단일 키 호환 — 기존처럼 문자열 하나만 보내도 그대로 저장된다
  const singleSave = await postForm('/admin/desk/subscriptions/save', {
    _csrf: admin.token, region_primary: '세종', org_types: '교육', topic_tags: '사회', category_id: String(catCultureId), reporter_user_id: String(reporterId), active: '1',
  }, admin.cookie);
  assert.ok(singleSave.status === 302 && !singleSave.location.includes('err=1'), '단일 값 저장 호환');
  const rule2 = dbGet('SELECT * FROM hub_subscriptions ORDER BY id DESC LIMIT 1');
  assert.deepEqual(JSON.parse(rule2.org_types), ['교육']);
  assert.deepEqual(JSON.parse(rule2.topic_tags), ['사회']);
  assert.equal(Number(rule2.include_subsidiary), 0, '체크박스 안 보내면 제외(기존 동작 그대로)');
  // 세종 규칙은 지워 충남 규칙만 남긴다(시험 대상 #11 은 충남·천안시·정부·지자체·문화·관광)
  assert.equal((await postForm(`/admin/desk/subscriptions/${rule2.id}/delete`, { _csrf: admin.token }, admin.cookie)).status, 302);
  assert.equal(dbAll('SELECT id FROM hub_subscriptions').length, 1);

  /* ---------- 2) [미리보기 시험] — 저장 예정 행마다 [1건 등록대기 시험] 버튼 ---------- */
  assert.equal(dbGet("SELECT value FROM settings WHERE key='hub_feed_enabled'"), null, '자동 수신 스위치는 처음에 아예 없음(OFF)');
  const prev = await postForm('/admin/desk/feed/preview', { _csrf: admin.token }, admin.cookie);
  assert.ok(prev.status === 302 && prev.location.includes('msg=') && !prev.location.includes('err=1'), '미리보기 성공: ' + decodeURIComponent(prev.location));
  const prevMsg = msgOf(prev.location);
  assert.ok(prevMsg.includes('조회 4건') && prevMsg.includes('규칙 매칭 2건') && prevMsg.includes('저장 예정 1건'), prevMsg);
  assert.ok(prevMsg.includes('보류 1건') && prevMsg.includes('첨부·백신 차단 1건'), '보류·백신 차단 집계: ' + prevMsg);
  assert.equal(ackCalls.length, 0, '미리보기는 ack 0건');
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM articles')[0].c, existingArticleCount, '미리보기는 기사 저장 0건');
  const previewSaved = JSON.parse(dbGet("SELECT value FROM settings WHERE key='hub_feed_preview'").value);
  assert.equal(previewSaved.skipped_scan, 1, '첨부·백신 미검증 1건 차단');
  assert.equal(previewSaved.items.find((x) => x.source_uid === 'hub-uid-blank-scan').action, 'skipped_scan');
  assert.equal(previewSaved.items.find((x) => x.source_uid === 'hub-uid-11').action, 'deliver');
  assert.equal(previewSaved.items.find((x) => x.source_uid === 'hub-uid-hold').action, 'skipped_hold');

  const pagePrev = await getPage('/admin/desk?refresh=1', admin.cookie);
  assert.ok(pagePrev.body.includes('저장 예정 (등록대기 예정)'), '저장 예정 라벨');
  assert.ok(pagePrev.body.includes('1건 등록대기 시험'), '저장 예정 행에 [1건 등록대기 시험] 버튼');
  assert.ok(pagePrev.body.includes('action="/admin/desk/feed/test-one"'), 'test-one 폼 action');
  assert.ok(pagePrev.body.includes('name="source_uid" value="hub-uid-11"'), '버튼에 선택 source_uid');
  // 버튼은 저장 예정(deliver) 행에만 — 중복 후보·보류·백신 차단 행에는 붙지 않는다
  const btnForms = [...pagePrev.body.matchAll(/data-test-one="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(btnForms, ['hub-uid-11'], '저장 예정 행 1개에만 시험 버튼');
  assert.ok(!pagePrev.body.includes('data-test-one="hub-uid-6"') && !pagePrev.body.includes('data-test-one="hub-uid-hold"'));
  assert.ok(pagePrev.body.includes('첨부·백신 검증 미통과 — 차단 (fail-closed)'), '백신 차단 라벨 표시');
  assert.ok(pagePrev.body.includes('data-enabled="0"') && pagePrev.body.includes('data-dry-run="1"'), '자동 수신 OFF 유지');

  /* ---------- 3) [1건 등록대기 시험] — 권한 · CSRF · 검증 실패(저장 0건) ---------- */
  // CSRF 불일치 → 저장 0
  const badCsrf = await postForm('/admin/desk/feed/test-one', { _csrf: 'wrong', source_uid: 'hub-uid-11' }, admin.cookie);
  assert.ok(badCsrf.status === 302 && badCsrf.location.includes('err=1'), 'CSRF 불일치 거절');
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM articles')[0].c, existingArticleCount, 'CSRF 실패 시 저장 0');
  // 기자·독자 → 403
  assert.equal((await postForm('/admin/desk/feed/test-one', { _csrf: rep.token, source_uid: 'hub-uid-11' }, rep.cookie)).status, 403, '기자 403');
  assert.equal((await postForm('/admin/desk/feed/test-one', { _csrf: reader.token, source_uid: 'hub-uid-11' }, reader.cookie)).status, 403, '독자 403');
  // source_uid 없음 → 오류
  const noUid = await postForm('/admin/desk/feed/test-one', { _csrf: admin.token }, admin.cookie);
  assert.ok(noUid.status === 302 && noUid.location.includes('err=1'), 'source_uid 필수');
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM articles')[0].c, existingArticleCount);

  // 첨부·백신 미검증 기사는 fail-closed 차단 — 저장 0 · 배달 기록 0 · ack 0
  const callsBefore = feedCalls;
  const ackBefore = ackCalls.length;
  const blocked = await postForm('/admin/desk/feed/test-one', { _csrf: admin.token, source_uid: 'hub-uid-blank-scan' }, admin.cookie);
  assert.ok(blocked.status === 302 && blocked.location.includes('err=1'), '백신 미검증 차단: ' + decodeURIComponent(blocked.location));
  assert.ok(msgOf(blocked.location).includes('백신 검증 미통과'), msgOf(blocked.location));
  assert.equal(feedCalls, callsBefore + 1, '허브 피드 1회 조회');
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM articles')[0].c, existingArticleCount, '차단 시 기사 저장 0');
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM hub_feed_deliveries')[0].c, 0, '차단 시 배달 기록 0');
  assert.equal(ackCalls.length, ackBefore, '차단 시 ack 0');
  // 보류 기사도 저장 0
  const holdRes = await postForm('/admin/desk/feed/test-one', { _csrf: admin.token, source_uid: 'hub-uid-hold' }, admin.cookie);
  assert.ok(holdRes.status === 302 && holdRes.location.includes('err=1'), '보류 기사 차단');
  assert.ok(msgOf(holdRes.location).includes('보류 제외'), msgOf(holdRes.location));
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM articles')[0].c, existingArticleCount);
  // 제목 유사(중복 후보) 기사도 저장 0
  const candRes = await postForm('/admin/desk/feed/test-one', { _csrf: admin.token, source_uid: 'hub-uid-6' }, admin.cookie);
  assert.ok(candRes.status === 302 && candRes.location.includes('err=1'), '제목 유사 후보 차단');
  assert.ok(msgOf(candRes.location).includes('중복 후보'), msgOf(candRes.location));
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM articles')[0].c, existingArticleCount, '후보 차단 시 저장 0');
  assert.equal(ackCalls.length, ackBefore, '후보 차단 시 ack 0');

  /* ---------- 4) [1건 등록대기 시험] — #11 딱 1건만 비공개 등록대기(draft) 저장 ---------- */
  const okOne = await postForm('/admin/desk/feed/test-one', { _csrf: admin.token, source_uid: 'hub-uid-11' }, admin.cookie);
  assert.equal(okOne.status, 302);
  assert.ok(okOne.location.includes('msg=') && !okOne.location.includes('err=1'), '단건 시험 성공: ' + decodeURIComponent(okOne.location));
  const okMsg = msgOf(okOne.location);
  assert.ok(okMsg.includes('1건 등록대기 시험 완료') && okMsg.includes('등록대기(비공개) 기사 #'), okMsg);
  assert.ok(okMsg.includes('자동 수신 스위치는 OFF 그대로'), okMsg);

  const arts = dbAll('SELECT * FROM articles ORDER BY id ASC');
  assert.equal(arts.length, existingArticleCount + 1, '기사는 딱 1건만 추가');
  const draft = arts[arts.length - 1];
  assert.equal(draft.status, 'draft', '등록대기(draft) — 즉시 공개 금지');
  assert.equal(draft.published_at, null, '공개 시각 없음');
  assert.equal(draft.external_id, 'hub:hub-uid-11');
  assert.match(draft.title, /임웅순 외교부장관/, '제목 유지');
  assert.ok(!hasCurly(draft.title) && !hasCurly(draft.subtitle) && !hasCurly(draft.body), '직선 따옴표 통일(굽은따옴표 0)');
  assert.ok(draft.title.includes('"중동"'), '제목 직선 큰따옴표: ' + draft.title);
  assert.ok(draft.body.includes('"중동 지역"') && draft.body.includes("'재외공관'"), '본문 직선 따옴표: ' + draft.body);
  assert.equal(Number(draft.category_id), catTravelId, '매칭 규칙의 우리 카테고리(문화 > 여행)');
  assert.equal(Number(draft.author_user_id), reporterId, '매칭 규칙의 담당 기자');
  assert.match(draft.reporter, /이명우/, '담당 기자 이름');
  assert.equal(Number(draft.body_prefix), 1, '[제호] 말머리 자동 표시');
  assert.equal(draft.source, 'hub');
  assert.equal(draft.article_type, 'news');

  // 배달 기록 — delivered · acked=1
  const ledger = dbGet("SELECT * FROM hub_feed_deliveries WHERE source_uid='hub-uid-11'");
  assert.equal(ledger.status, 'delivered');
  assert.equal(Number(ledger.article_id), draft.id);
  assert.equal(ledger.remote_article_id, String(draft.id));
  assert.equal(Number(ledger.acked), 1, '허브 ack 완료');
  // ack 는 test:true 시험 플래그로 나간다
  assert.equal(ackCalls.length, 1);
  const ackItem = ackCalls[0].items[0];
  assert.equal(ackCalls[0].items.length, 1, 'ack 도 딱 1건만');
  assert.equal(ackItem.source_uid, 'hub-uid-11');
  assert.equal(ackItem.status, 'delivered');
  assert.equal(ackItem.remote_article_id, String(draft.id));
  assert.equal(ackItem.test, true, '단건 시험 플래그 test:true');
  assert.equal(ackItem.source_sha256, 'a'.repeat(64));
  assert.equal(ackItem.message_id, '<hub-msg-11@onjo.kr>');

  // 자동 수신 스위치는 OFF 그대로 — 설정을 만들지도 바꾸지도 않는다
  assert.equal(dbGet("SELECT value FROM settings WHERE key='hub_feed_enabled'"), null, 'hub_feed_enabled 는 여전히 없음(OFF)');
  const pageAfter = await getPage('/admin/desk?refresh=1', admin.cookie);
  assert.ok(pageAfter.body.includes('data-enabled="0"') && pageAfter.body.includes('data-dry-run="1"'), '화면에도 OFF 유지');
  assert.ok(pageAfter.body.includes('OFF — 미리보기 전용 (기본값)'));
  assert.ok(!pageAfter.body.includes('id="deskFeedToggle" data-on'), 'ON 으로 바뀌지 않음');
  assert.ok(pageAfter.body.includes('id="deskFeedTestOneResult"'), '마지막 1건 시험 결과 블록');
  assert.ok(pageAfter.body.includes('등록대기 저장 완료') && pageAfter.body.includes('저장 기사 #' + draft.id), '결과 블록에 저장 기사 번호');
  assert.ok(pageAfter.body.includes('허브 보고 완료(시험 플래그)'), '결과 블록에 시험 플래그 ack');
  assert.ok(pageAfter.body.includes('등록대기 저장 <b>1</b>'), '누적 카운트에도 반영');

  // 공개 화면·목록·피드에서 절대 미노출
  const pub = await fetch(`${base}/article/${draft.id}`, { redirect: 'manual' });
  assert.ok(pub.status === 404 || pub.status === 302 || pub.status === 403, '등록대기 기사 공개 URL 비노출: ' + pub.status);
  const homeRes = await getPage('/', '');
  assert.ok(!homeRes.body.includes('임웅순'), '홈 목록 미노출');
  const listRes = await getPage('/articles', '');
  assert.ok(!listRes.body.includes('임웅순'), '전체 기사 목록 미노출');
  const searchRes = await getPage('/search?q=' + encodeURIComponent('임웅순'), '');
  assert.ok(!searchRes.body.includes('임웅순 외교부장관') && !searchRes.body.includes(`/article/${draft.id}`), '검색 미노출');
  const rssRes = await getPage('/rss.xml', '');
  assert.ok(!rssRes.body.includes('임웅순'), 'RSS 미노출');
  const smRes = await getPage('/sitemap.xml', '');
  assert.ok(!smRes.body.includes(`/article/${draft.id}`), '사이트맵 미노출');

  // 관리자 미리보기(독자 화면 그대로)에는 [제호] 말머리가 본문 첫머리에 붙는다
  const preview = await getPage(`/admin/articles/${draft.id}/preview`, admin.cookie);
  assert.equal(preview.status, 200, '관리자 미리보기 200');
  const plain = preview.body.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const pIdx = plain.indexOf('[시험 언론사] 외교부는');
  assert.ok(pIdx >= 0, '미리보기 본문 첫머리 [시험 언론사] 말머리: ' + plain.slice(Math.max(0, plain.indexOf('[시험 언론사]') - 60), plain.indexOf('[시험 언론사]') + 80));
  // 편집 화면도 확인 가능
  const editPage = await getPage(`/admin/articles/${draft.id}/edit`, admin.cookie);
  assert.equal(editPage.status, 200, '관리자 편집 화면 200');

  /* ---------- 5) 같은 #11 두 번째 시험 → 중복 가드가 duplicate 로 차단 · 기사 2건 안 생김 ---------- */
  const callsBefore2 = feedCalls;
  const dupRes = await postForm('/admin/desk/feed/test-one', { _csrf: admin.token, source_uid: 'hub-uid-11' }, admin.cookie);
  assert.equal(dupRes.status, 302);
  assert.ok(dupRes.location.includes('err=1'), '두 번째 시험은 차단(오류 안내)');
  const dupMsg = msgOf(dupRes.location);
  assert.ok(dupMsg.includes('중복 차단'), '중복 차단 안내: ' + dupMsg);
  assert.ok(dupMsg.includes('이미 등록대기로 저장한 기사'), dupMsg);
  assert.ok(dupMsg.includes('저장 0건'), dupMsg);
  assert.equal(feedCalls, callsBefore2, '로컬 배달 기록(source_uid)으로 먼저 차단 — 허브 재조회 0');
  assert.equal(ackCalls.length, 1, '중복 시 ack 0(추가 없음)');
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM articles')[0].c, existingArticleCount + 1, '기사 2건 안 생김');
  assert.equal(dbAll("SELECT COUNT(*) AS c FROM articles WHERE external_id='hub:hub-uid-11'")[0].c, 1);
  assert.equal(dbAll("SELECT COUNT(*) AS c FROM hub_feed_deliveries WHERE source_uid='hub-uid-11'")[0].c, 1);
  // 마지막 시험 결과 블록에도 중복 차단이 남는다
  const pageDup = await getPage('/admin/desk?refresh=1', admin.cookie);
  assert.ok(pageDup.body.includes('id="deskFeedTestOneResult"') && pageDup.body.includes('중복 차단 (확정)'), '중복 차단 결과 표시');
  assert.ok(pageDup.body.includes('data-enabled="0"'), '스위치는 여전히 OFF');

  /* ---------- 6) hq(본사)도 같은 단건 시험 경로 사용 가능 — 단 중복은 역시 차단 ---------- */
  const hqDup = await postForm('/admin/desk/feed/test-one', { _csrf: hq.token, source_uid: 'hub-uid-11' }, hq.cookie);
  assert.equal(hqDup.status, 302, 'hq 허용');
  assert.ok(msgOf(hqDup.location).includes('중복 차단'), 'hq 도 중복은 차단: ' + msgOf(hqDup.location));

  /* ---------- 7) ack 실패 시에도 저장 1건 · ack_failed 기록 · 자동 재전송 없음 ---------- */
  feedItems = [hubArticle({ id: 21, source_uid: 'hub-uid-21', title: '국방부장관, 신년 KF-21 지휘비행으로 대비태세 점검', region_primary: '충남', region_secondary: '천안시', org_type: '정부·지자체', topic_tags: ['문화·관광'] })];
  ackFail = true;
  const ackBeforeFail = ackCalls.length;
  const oneFailAck = await postForm('/admin/desk/feed/test-one', { _csrf: admin.token, source_uid: 'hub-uid-21' }, admin.cookie);
  assert.ok(oneFailAck.status === 302 && oneFailAck.location.includes('msg=') && !oneFailAck.location.includes('err=1'), 'ack 실패해도 저장은 완료: ' + decodeURIComponent(oneFailAck.location));
  assert.ok(msgOf(oneFailAck.location).includes('허브 보고 실패'), msgOf(oneFailAck.location));
  const l21 = dbGet("SELECT * FROM hub_feed_deliveries WHERE source_uid='hub-uid-21'");
  assert.equal(l21.status, 'delivered');
  assert.equal(Number(l21.acked), 0, 'ack 실패 → acked=0 보존');
  assert.equal(ackCalls.length, ackBeforeFail + 1, 'ack 1회 시도');
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM articles')[0].c, existingArticleCount + 2, 'ack 실패해도 기사는 1건 저장');
  // 같은 기사 다시 시험 → 로컬 기록으로 차단 · ack 자동 재전송 없음(요청 0)
  const retry = await postForm('/admin/desk/feed/test-one', { _csrf: admin.token, source_uid: 'hub-uid-21' }, admin.cookie);
  assert.ok(msgOf(retry.location).includes('중복 차단'), '재시도 차단: ' + msgOf(retry.location));
  assert.equal(ackCalls.length, ackBeforeFail + 1, '실패한 ack 자동 재전송 금지');
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM articles')[0].c, existingArticleCount + 2, '추가 저장 0');
  ackFail = false;

  /* ---------- 8) 허브 피드에 없는 source_uid — 저장 0 ---------- */
  const notInFeed = await postForm('/admin/desk/feed/test-one', { _csrf: admin.token, source_uid: 'hub-uid-nope' }, admin.cookie);
  assert.ok(notInFeed.status === 302 && notInFeed.location.includes('err=1'), '피드에 없는 기사');
  assert.ok(msgOf(notInFeed.location).includes('허브 피드에 없음'), msgOf(notInFeed.location));
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM articles')[0].c, existingArticleCount + 2);

  // 마지막으로 스위치는 여전히 OFF · 공개 출력 0건(공개 상태 기사는 기존 1건뿐)
  assert.equal(dbGet("SELECT value FROM settings WHERE key='hub_feed_enabled'"), null, 'hub_feed_enabled OFF 유지');
  assert.equal(dbAll("SELECT COUNT(*) AS c FROM articles WHERE status='published'")[0].c, 1, '공개 기사 수 변동 0(기존 1건)');
  assert.equal(dbAll("SELECT COUNT(*) AS c FROM articles WHERE source='hub' AND status <> 'draft'")[0].c, 0, '허브 기사는 전부 등록대기');
} finally {
  server.close();
  hub.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('v1539 desk feed test-one OK');
