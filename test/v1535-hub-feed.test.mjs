// v15.35: 중앙 허브 자동 수신 워커 — 기본 OFF(dry-run 미리보기 · 저장 0건) · 매칭 규칙 · 이중 중복 가드
//         (source_uid 확정 / 제목 유사는 '중복 후보' 경고) · 등록대기(draft) 저장 · ack 실패 시 자동 재전송 금지
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';

/* ------------------------------ 0) 단위 시험 ------------------------------ */
const hf = await import('../src/hub-feed.mjs');
assert.equal(hf.articleMatchesRule({ active: true, region_primary: '충남', org_types: ['정부·지자체'], topic_tags: ['문화·관광'], include_subsidiary: true }, { region_primary: '충남', org_type: '정부·지자체', topic_tags: ['문화·관광'], is_subsidiary: false }), true);
assert.equal(hf.articleMatchesRule({ active: true, region_primary: '충남' }, { region_primary: '세종' }), false);
assert.equal(hf.articleMatchesRule({ active: true, org_types: ['교육'] }, { region_primary: '충남', org_type: '정부·지자체' }), false);
assert.equal(hf.articleMatchesRule({ active: true, topic_tags: ['스포츠'] }, { region_primary: '충남', org_type: '정부·지자체', topic_tags: ['문화·관광'] }), false);
assert.equal(hf.articleMatchesRule({ active: true, include_subsidiary: false, region_primary: '' }, { region_primary: '충남', is_subsidiary: true }), false);
assert.equal(hf.articleMatchesRule({ active: false, region_primary: '' }, { region_primary: '충남' }), false);
assert.equal(hf.articleMatchesRule({ active: true, region_primary: '충남', region_secondary: '천안시' }, { region_primary: '충남', region_secondary: '천안시' }), true);
assert.equal(hf.articleMatchesRule({ active: true, region_primary: '충남', region_secondary: '천안시' }, { region_primary: '충남', region_secondary: '아산시' }), false);

// 제목 유사도 — 동일/유사/무관
assert.equal(hf.titleSimilarityScore('세종시 보통교부세 확보', '세종시 보통교부세 확보'), 1);
assert.ok(hf.titleSimilarityScore('세종시 2027년 보통교부세 역대 최대 2,542억 확보', '세종시 교부세 역대 최대…') >= 0.75, '부분 제목 유사');
assert.ok(hf.titlesSimilar('임웅순 외교부장관, 중동 지역 재외국민 안전 긴급 점검', '임웅순 외교부장관 중동 지역 재외국민 안전 긴급 점검'), '문장부호 차이 동일');
assert.equal(hf.titlesSimilar('충남도 새해 업무보고 개최', '경기도 한파쉼터 현장점검'), false, '무관한 제목은 유사 아님');
assert.equal(hf.titlesSimilar('충남도, 설 명절 물가 안정 대책 발표', '충남도, 설 명절 교통 안전 대책 발표'), false, '일부 단어만 같은 다른 제목');

/* ------------------------------ 1) 서버 fixture ------------------------------ */
const HUB_TOKEN = 'fixture-hub-token-v1535-feed';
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-hub-feed-'));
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

const PW = 'pw-test-1535';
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
    title: '임웅순 외교부장관, 중동 지역 재외국민 안전 긴급 점검',
    subtitle: '재외공관 비상연락체계 가동',
    body_text: '외교부가 중동 지역 재외국민 안전을 긴급 점검했다.\n\n재외공관 비상연락체계를 가동했다.',
    body_html: '<p>외교부가 중동 지역 재외국민 안전을 긴급 점검했다.</p>',
    status: 'pending',
    hold_reason: '',
    embargo_at: null,
    photo_status: 'none',
    photo_count: 0,
    photos: [],
    source_sha256: 'a'.repeat(64),
    message_id: '<hub-msg-11@onjo.kr>',
    // v15.39: 첨부 없는 허브 기사는 scan_status='not_applicable' 로 온다(빈 값은 fail-closed 차단).
    attachment_count: 0,
    source_file_name: '',
    scan_status: 'not_applicable',
    ...over,
  };
}
const BASE_FEED = [
  hubArticle(), // ① 매칭 + 저장 대상
  hubArticle({ id: 6, source_uid: 'hub-uid-6', title: '세종시 2027년 보통교부세 역대 최대 2,542억 확보', region_primary: '충남', topic_tags: ['문화·관광'] }), // ② 제목 유사 후보
  hubArticle({ id: 12, source_uid: 'hub-uid-hold', title: '바이러스 첨부 보류 기사', status: 'hold', hold_reason: 'blocked_virus_attachment' }), // ③ 클라이언트 fail-closed 보류
  hubArticle({ id: 13, source_uid: 'hub-uid-unmatched', title: '세종시 새해 첫 업무보고', region_primary: '세종' }), // ④ 매칭 규칙 없음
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

try {
  const admin = await login('deskadmin');
  const rep = await login('leemw');
  const reader = await login('deskreader');

  /* ---------- 1) 기본 상태 — 자동 수신 기본 OFF · 미리보기 · 토글 버튼 ---------- */
  const page0 = await getPage('/admin/desk?refresh=1', admin.cookie);
  assert.equal(page0.status, 200);
  assert.ok(page0.body.includes('id="deskFeed"') && page0.body.includes('data-enabled="0"') && page0.body.includes('data-dry-run="1"'), '자동 수신 기본 OFF');
  assert.ok(page0.body.includes('미리보기 시험 (1회 조회, 저장 0건)'), '미리보기 시험 버튼');
  assert.ok(page0.body.includes('자동 수신 실연동 켜기 (ON)'), '실연동 토글(기본 OFF)');
  assert.ok(page0.body.includes('OFF — 미리보기 전용 (기본값)'));
  assert.ok(page0.body.includes('id="deskSubscriptions"') && page0.body.includes('data-dry-run="1"'), '기존 dry-run 표시 유지');
  assert.equal(dbGet("SELECT value FROM settings WHERE key='hub_feed_enabled'"), null, '설정 자체가 없으면 OFF');
  assert.equal(feedCalls, 0, '페이지를 열기만 해서는 허브를 조회하지 않는다');

  /* ---------- 2) 매핑 규칙 저장 ---------- */
  const okSave = await postForm('/admin/desk/subscriptions/save', {
    _csrf: admin.token, region_primary: '충남', region_secondary: '천안시', org_types: '정부·지자체', topic_tags: '문화·관광',
    include_subsidiary: '1', category_id: String(catTravelId), reporter_user_id: String(reporterId), active: '1',
  }, admin.cookie);
  assert.ok(okSave.status === 302 && okSave.location.includes('msg='), '규칙 저장');
  assert.equal(dbAll('SELECT * FROM hub_subscriptions WHERE active=1').length, 1);

  /* ---------- 3) [미리보기 시험] — 1회 조회 · 저장 0건 · ack 0건 · 중복 후보 경고 ---------- */
  const badPreview = await postForm('/admin/desk/feed/preview', { _csrf: 'wrong' }, admin.cookie);
  assert.ok(badPreview.status === 302 && badPreview.location.includes('err=1'), '미리보기 CSRF 불일치 거절');
  assert.equal(feedCalls, 0, 'CSRF 실패 시 조회 없음');

  assert.equal((await postForm('/admin/desk/feed/preview', { _csrf: rep.token }, rep.cookie)).status, 403, '기자 미리보기 403');
  assert.equal((await postForm('/admin/desk/feed/preview', { _csrf: reader.token }, reader.cookie)).status, 403, '독자 미리보기 403');

  const prev = await postForm('/admin/desk/feed/preview', { _csrf: admin.token }, admin.cookie);
  assert.equal(prev.status, 302);
  assert.ok(prev.location.includes('msg=') && !prev.location.includes('err=1'), '미리보기 성공: ' + decodeURIComponent(prev.location));
  const prevMsg = new URL(prev.location, base).searchParams.get('msg') || '';
  assert.ok(prevMsg.includes('조회 4건') && prevMsg.includes('규칙 매칭 2건') && prevMsg.includes('저장 예정 1건') && prevMsg.includes('중복 후보 1건') && prevMsg.includes('보류 1건') && prevMsg.includes('저장 0건'), prevMsg);
  assert.equal(feedCalls, 1, '1회 조회');
  assert.equal(ackCalls.length, 0, '미리보기는 ack 0건');
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM hub_feed_deliveries')[0].c, 0, '미리보기는 배달 기록 0건');
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM articles')[0].c, existingArticleCount, '미리보기는 기사 저장 0건');
  const saved = JSON.parse(dbGet("SELECT value FROM settings WHERE key='hub_feed_preview'").value);
  assert.equal(saved.mode, 'preview');
  assert.equal(saved.would_deliver, 1);
  assert.equal(saved.title_dup_candidates, 1);
  assert.equal(saved.skipped_hold, 1);
  assert.equal(saved.delivered, 0);
  const cand = saved.items.find((x) => x.action === 'title_dup_candidate');
  assert.ok(cand && cand.source_uid === 'hub-uid-6' && cand.existing_article_id, '제목 유사는 중복 후보로 구분');
  assert.ok(saved.items.find((x) => x.source_uid === 'hub-uid-11').action === 'deliver');
  assert.ok(saved.items.find((x) => x.source_uid === 'hub-uid-hold').action === 'skipped_hold');
  assert.ok(saved.items.find((x) => x.source_uid === 'hub-uid-unmatched').action === 'unmatched');

  const pagePreview = await getPage('/admin/desk?refresh=1', admin.cookie);
  assert.ok(pagePreview.body.includes('최근 미리보기 시험 결과'));
  assert.ok(pagePreview.body.includes('중복 후보') && pagePreview.body.includes('⚠ 중복 후보 (제목 유사) — 수동 확인'), 'dry-run 경고 표시');
  assert.ok(pagePreview.body.includes('저장 예정 (등록대기 예정)') && pagePreview.body.includes('보류 제외'));
  // 여전히 OFF
  assert.equal(dbGet("SELECT value FROM settings WHERE key='hub_feed_enabled'"), null);

  /* ---------- 4) 실연동 토글 — CSRF · 권한 · OFF → ON ---------- */
  const badToggle = await postForm('/admin/desk/feed/toggle', { _csrf: 'wrong' }, admin.cookie);
  assert.ok(badToggle.status === 302 && badToggle.location.includes('err=1'), '토글 CSRF 거절');
  assert.equal(dbGet("SELECT value FROM settings WHERE key='hub_feed_enabled'"), null, 'CSRF 실패 시 변경 없음');
  assert.equal((await postForm('/admin/desk/feed/toggle', { _csrf: rep.token }, rep.cookie)).status, 403, '기자 토글 403');
  assert.equal((await postForm('/admin/desk/feed/toggle', { _csrf: reader.token }, reader.cookie)).status, 403, '독자 토글 403');
  const onToggle = await postForm('/admin/desk/feed/toggle', { _csrf: admin.token }, admin.cookie);
  assert.ok(onToggle.status === 302 && onToggle.location.includes('msg=') && !onToggle.location.includes('err=1'), '토글 ON');
  assert.equal(dbGet("SELECT value FROM settings WHERE key='hub_feed_enabled'").value, '1');
  const pageOn = await getPage('/admin/desk?refresh=1', admin.cookie);
  assert.ok(pageOn.body.includes('data-enabled="1"') && pageOn.body.includes('data-dry-run="0"') && pageOn.body.includes('자동 수신 실연동 끄기 (OFF)'), 'ON 표시');

  /* ---------- 5) 실수신(live run) — 등록대기(draft) 저장 · ack · 중복 후보 보존 ---------- */
  const { getTenant } = await import('../src/tenant.mjs');
  const tenant = getTenant('fixture');
  const live1 = await hf.runHubFeed({ db: tenant.db, tenant, mode: 'live', now: () => '2027-01-02T15:30:00.000Z' });
  assert.equal(live1.ok, true);
  assert.equal(live1.fetched, 4);
  assert.equal(live1.delivered, 1, '매칭 + 중복 아님 1건만 등록대기 저장');
  assert.equal(live1.skipped_dup, 0);

  const arts = dbAll("SELECT * FROM articles ORDER BY id ASC");
  assert.equal(arts.length, existingArticleCount + 1, '새 기사는 1건만');
  const draft = arts[arts.length - 1];
  assert.equal(draft.status, 'draft', '등록대기(draft)로만 저장 — 즉시 공개 금지');
  assert.equal(draft.published_at, null, '공개 시각 없음');
  assert.equal(draft.external_id, 'hub:hub-uid-11');
  assert.equal(draft.title, '임웅순 외교부장관, 중동 지역 재외국민 안전 긴급 점검');
  assert.equal(Number(draft.category_id), catTravelId, '규칙의 우리 카테고리');
  assert.equal(Number(draft.author_user_id), reporterId, '규칙의 담당 기자');
  assert.match(draft.reporter, /이명우/);
  assert.ok(draft.body.includes('외교부가 중동 지역 재외국민 안전을 긴급 점검했다'));
  assert.equal(draft.source, 'hub');
  // 공개 화면에 안 나온다(등록대기)
  const pub = await fetch(`${base}/article/${draft.id}`, { redirect: 'manual' });
  assert.ok(pub.status === 404 || pub.status === 302 || pub.status === 403, '등록대기는 공개되지 않는다: ' + pub.status);

  // 배달 기록
  const ledgers = dbAll('SELECT * FROM hub_feed_deliveries ORDER BY id ASC');
  const byUid = Object.fromEntries(ledgers.map((l) => [l.source_uid, l]));
  assert.equal(byUid['hub-uid-11'].status, 'delivered');
  assert.equal(Number(byUid['hub-uid-11'].article_id), draft.id);
  assert.equal(byUid['hub-uid-11'].remote_article_id, String(draft.id));
  assert.equal(Number(byUid['hub-uid-11'].acked), 1);
  assert.equal(byUid['hub-uid-6'].status, 'candidate', '제목 유사는 확정 중복이 아니라 중복 후보로 기록');
  assert.equal(Number(byUid['hub-uid-6'].acked), 0, '중복 후보는 ack 하지 않는다(수동 확인)');
  assert.equal(byUid['hub-uid-hold'].status, 'skipped_hold');
  assert.equal(Number(byUid['hub-uid-hold'].acked), 1);
  assert.equal(byUid['hub-uid-unmatched'], undefined, '규칙 없는 기사는 기록하지 않는다');

  // ack 내용 — delivered + skipped_hold 만, 후보·규칙없음 ack 0
  assert.equal(ackCalls.length, 1);
  const acked = ackCalls[0].items;
  const ackByUid = Object.fromEntries(acked.map((a) => [a.source_uid, a]));
  assert.equal(ackByUid['hub-uid-11'].status, 'delivered');
  assert.equal(ackByUid['hub-uid-11'].remote_article_id, String(draft.id));
  assert.equal(ackByUid['hub-uid-11'].source_sha256, 'a'.repeat(64));
  assert.equal(ackByUid['hub-uid-11'].message_id, '<hub-msg-11@onjo.kr>');
  assert.equal(ackByUid['hub-uid-hold'].status, 'skipped_hold');
  assert.equal(ackByUid['hub-uid-6'], undefined, '중복 후보는 ack 안 함');
  assert.equal(ackByUid['hub-uid-unmatched'], undefined);
  assert.equal(ackCalls[0].tenant, 'fixture');

  /* ---------- 6) 같은 피드 재조회 — 확정 중복 차단·자동 재전송 0 · 새 기사 0 ---------- */
  const live2 = await hf.runHubFeed({ db: tenant.db, tenant, mode: 'live', now: () => '2027-01-02T15:35:00.000Z' });
  assert.equal(live2.delivered, 0, '재실행 저장 0건');
  assert.equal(live2.skipped_dup, 1, 'source_uid 기록으로 확정 중복 차단');
  assert.equal(live2.title_dup_candidates, 1);
  assert.equal(live2.skipped_hold, 1);
  assert.equal(ackCalls.length, 1, '이미 보고한 건 다시 ack 하지 않는다');
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM articles')[0].c, existingArticleCount + 1, '기사 추가 0건');

  // 미리보기 재실행 — 저장 예정 0 · 확정 중복 1 · 후보 1
  const prev2 = await hf.runHubFeed({ db: tenant.db, tenant, mode: 'preview', now: () => '2027-01-02T15:36:00.000Z' });
  assert.equal(prev2.would_deliver, 0);
  assert.equal(prev2.skipped_dup, 1);
  assert.equal(prev2.title_dup_candidates, 1);

  /* ---------- 7) ack 실패 — 자동 재POST 금지(status failed/acked=0 기록 후 수동 대기) ---------- */
  feedItems = [hubArticle({ id: 21, source_uid: 'hub-uid-21', title: '국방부장관, 신년 KF-21 지휘비행으로 대비태세 점검' })];
  ackFail = true;
  const ackCallsBefore = ackCalls.length;
  const live3 = await hf.runHubFeed({ db: tenant.db, tenant, mode: 'live', now: () => '2027-01-02T15:40:00.000Z' });
  assert.equal(live3.delivered, 1);
  assert.equal(live3.ack_failed, 1, 'ack 실패 기록');
  assert.equal(ackCalls.length, ackCallsBefore + 1, 'ack 1회 시도');
  const l21 = dbGet("SELECT * FROM hub_feed_deliveries WHERE source_uid='hub-uid-21'");
  assert.equal(l21.status, 'delivered');
  assert.equal(Number(l21.acked), 0, 'ack 실패 → acked=0 보존');
  const artsAfterFail = dbAll('SELECT COUNT(*) AS c FROM articles')[0].c;

  // 다음 주기 — ack 를 자동 재전송하지 않는다(요청 0), 새 기사도 0
  const live4 = await hf.runHubFeed({ db: tenant.db, tenant, mode: 'live', now: () => '2027-01-02T15:45:00.000Z' });
  assert.equal(ackCalls.length, ackCallsBefore + 1, '실패한 ack 자동 재POST 금지');
  assert.equal(live4.delivered, 0, '중복 저장 0건');
  assert.equal(dbAll('SELECT COUNT(*) AS c FROM articles')[0].c, artsAfterFail, '새 기사 0건');
  assert.equal(Number(dbGet("SELECT acked FROM hub_feed_deliveries WHERE source_uid='hub-uid-21'").acked), 0, '수동 확인 대기 유지');
  ackFail = false;

  /* ---------- 8) 주기 워커 — OFF 면 조회 0 · ON 이면 조회 ---------- */
  const tickBefore = feedCalls;
  feedItems = [];
  await hf.setHubFeedEnabled(tenant.db, false);
  const wOff = hf.startHubFeedWorker({ tenants: ['fixture'], getDb: () => tenant.db, env: { ...process.env, HUB_FEED_WORKER_ENABLED: '1', HUB_FEED_FIRST_DELAY_MS: '600000' } });
  await wOff.tick();
  assert.equal(feedCalls, tickBefore, 'OFF 면 워커가 허브를 조회하지 않는다');
  wOff.stop();
  await hf.setHubFeedEnabled(tenant.db, true);
  const wOn = hf.startHubFeedWorker({ tenants: ['fixture'], getDb: () => tenant.db, env: { ...process.env, HUB_FEED_WORKER_ENABLED: '1', HUB_FEED_FIRST_DELAY_MS: '600000' } });
  await wOn.tick();
  assert.equal(feedCalls, tickBefore + 1, 'ON 이면 워커가 1회 조회');
  wOn.stop();

  /* ---------- 9) 토글 OFF 후 live 실행은 거부(fail-closed) ---------- */
  const offToggle = await postForm('/admin/desk/feed/toggle', { _csrf: admin.token }, admin.cookie);
  assert.ok(offToggle.status === 302 && offToggle.location.includes('msg='), '토글 OFF');
  assert.equal(dbGet("SELECT value FROM settings WHERE key='hub_feed_enabled'").value, '0');
  const callsBeforeOff = feedCalls;
  const liveOff = await hf.runHubFeed({ db: tenant.db, tenant, mode: 'live' });
  assert.equal(liveOff.ok, false);
  assert.equal(liveOff.skipped, true);
  assert.equal(feedCalls, callsBeforeOff, 'OFF 실수신은 조회조차 하지 않는다');
  // 미리보기는 OFF 여도 항상 동작
  const prevOff = await hf.runHubFeed({ db: tenant.db, tenant, mode: 'preview' });
  assert.equal(prevOff.ok, true);
  assert.equal(feedCalls, callsBeforeOff + 1, 'OFF 에서도 미리보기 1회 조회');
} finally {
  server.close();
  hub.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('v1535 hub feed test OK');
