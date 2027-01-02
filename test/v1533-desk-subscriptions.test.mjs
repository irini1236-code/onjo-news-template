// v15.33: 고객사 ‘기사 자동 수신 설정’(/admin/desk) — 왼쪽(지역·기관 유형 5종·분야 태그 9종·산하기관 포함) ↔
//         오른쪽(우리 카테고리 · 담당 기자 · 활성) 매핑 UI · 저장/토글/삭제(CSRF · admin/hq 전용) · dry-run 미리보기
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';

/* ------------------------------ 0) 단위 시험 ------------------------------ */
const tax = await import('../src/taxonomy.mjs');
assert.deepEqual([...tax.HUB_ORG_TYPES], ['정부·지자체', '의회', '교육', '공공·산하기관', '기업·민간']);
assert.equal(tax.HUB_ORG_TYPES.length, 5);
assert.deepEqual([...tax.HUB_TOPIC_TAGS], ['정치', '사회', '경제', '부동산', 'IT·과학', '교육', '문화·관광', '스포츠', '복지']);
assert.equal(tax.HUB_TOPIC_TAGS.length, 9);
assert.equal(tax.HUB_REGIONS.length, 19);
assert.ok(tax.HUB_REGIONS.includes('중앙') && tax.HUB_REGIONS.includes('전남광주') && tax.HUB_REGIONS.includes('충남'));
for (const t of tax.HUB_ORG_TYPES) assert.ok(!/^[상중하]$/.test(t), '상·중·하 표현 금지');
const summary = tax.describeSubscriptionRule(
  { region_primary: '충남', region_secondary: '천안시', org_types: ['정부·지자체'], topic_tags: ['문화·관광'], include_subsidiary: 1 },
  { categoryName: '문화 > 여행', reporterName: '이명우' },
);
assert.equal(summary, '충남 · 천안시 / 정부·지자체 / 문화·관광 / 산하기관 포함 → 문화 > 여행 · 이명우');

/* ------------------------------ 1) 서버 fixture ------------------------------ */
const HUB_TOKEN = 'fixture-hub-token-v1533-desk';
const hub = http.createServer((req, res) => {
  if (String(req.headers.authorization || '') !== `Bearer ${HUB_TOKEN}`) {
    res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"ok":false}'); return;
  }
  const m = /^\/api\/tenants\/([^/]+)\/entitlements$/.exec(String(req.url || '').split('?')[0]);
  if (!m) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"ok":false}'); return; }
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({
    ok: true, slug: decodeURIComponent(m[1]), name: '시험 언론사', domain: 'fixture.test', status: 'active',
    modules: { home: true, desk: true, banner: false, cut: false },
    limits: { ai_monthly_limit: 300, storage_limit_gb: 25 },
    updated_at: new Date().toISOString(),
  }));
});
await new Promise((r) => hub.listen(0, '127.0.0.1', r));
const hubBase = `http://127.0.0.1:${hub.address().port}`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-desk-subs-'));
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
for (const k of ['RAILWAY_ENVIRONMENT', 'RAILWAY_ENVIRONMENT_ID', 'RAILWAY_ENVIRONMENT_NAME', 'RAILWAY_PROJECT_ID', 'RAILWAY_PUBLIC_DOMAIN', 'RAILWAY_STATIC_URL', 'RAILWAY_PRIVATE_DOMAIN', 'RAILWAY_SERVICE_NAME', 'SITE_URL', 'ALLOWED_HOSTS', 'ONJO_ALLOWED_HOSTS', 'ONJO_HQ_BOOTSTRAP_TENANT', 'ONJO_LICENSE_URL', 'ONJO_LICENSE_HOST', 'ONJO_LICENSE_KEY', 'ONJO_LICENSE_TENANT_SLUG', 'HUB_INGEST_TOKEN']) delete process.env[k];

const { initSchema, setSetting } = await import('../src/db.mjs');
const { hashPassword, SESSION_COOKIE } = await import('../src/auth.mjs');
const subs = await import('../src/subscriptions.mjs');
const { createNewsServer } = await import('../server.mjs');

const PW = 'pw-test-1533';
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
  db.close();
}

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

try {
  const admin = await login('deskadmin');
  const hq = await login('deskhq');
  const rep = await login('leemw');
  const reader = await login('deskreader');

  /* ---------- 1) 페이지 — 메뉴명·매핑 UI·선택지(실제 카테고리·기자) ---------- */
  const dash = await getPage('/admin?refresh=1', admin.cookie);
  assert.equal(dash.status, 200);
  assert.ok(dash.body.includes('href="/admin/desk"') && dash.body.includes('기사 자동 수신 설정</span>'), '사이드바 라벨 = 기사 자동 수신 설정');
  assert.ok(!dash.body.includes('출입처 수신'), '기존 라벨 제거');

  const page = await getPage('/admin/desk?refresh=1', admin.cookie);
  assert.equal(page.status, 200);
  assert.ok(page.body.includes('<title>기사 자동 수신 설정'), '페이지 제목');
  assert.ok(page.body.includes('id="deskSubscriptions"') && page.body.includes('data-dry-run="1"'), '수신 매핑 UI · dry-run');
  assert.ok(page.body.includes('action="/admin/desk/subscriptions/save"'), '저장 폼');
  assert.ok(page.body.includes('id="deskRegionPrimary"') && page.body.includes('name="region_primary"'));
  assert.ok(page.body.includes('<option value="충남">충남</option>') && page.body.includes('<option value="중앙">중앙</option>'));
  assert.ok(page.body.includes('name="region_secondary"'), '하위 지역 입력');
  for (const t of tax.HUB_ORG_TYPES) assert.ok(page.body.includes(`name="org_types" value="${t}"`), '기관 유형 ' + t);
  for (const t of tax.HUB_TOPIC_TAGS) assert.ok(page.body.includes(`name="topic_tags" value="${t}"`), '분야 ' + t);
  assert.ok(page.body.includes('name="include_subsidiary"') && page.body.includes('산하기관 포함'), '산하기관 포함 토글');
  assert.ok(page.body.includes('문화 &gt; 여행'), '실제 카테고리 트리 선택지');
  assert.ok(page.body.includes('이명우 (기자)'), '실제 reporter 계정 선택지');
  assert.ok(page.body.includes('데스크 관리자 (관리자)'), 'admin 계정 선택지');
  assert.ok(!page.body.includes('일반독자'), 'reader 는 담당 기자 후보에서 제외');
  assert.ok(page.body.includes('아직 저장된 수신 규칙이 없습니다'), '빈 목록 안내');
  assert.ok(page.body.includes('이중으로 겹치지 않습니다'), '실제 자동 수신 미연결(dry-run) 정직 안내');

  assert.equal((await getPage('/admin/desk?refresh=1', rep.cookie)).status, 403, '기자 403');
  assert.equal((await getPage('/admin/desk?refresh=1', reader.cookie)).status, 403, '일반독자 403');
  const anon = await getPage('/admin/desk?refresh=1');
  assert.equal(anon.status, 302);
  assert.ok(anon.location.includes('/admin/login'));

  /* ---------- 2) 저장 — CSRF · 검증 · 정상 저장 ---------- */
  const badCsrf = await postForm('/admin/desk/subscriptions/save', { _csrf: 'wrong', region_primary: '충남' }, admin.cookie);
  assert.ok(badCsrf.status === 302 && badCsrf.location.includes('err=1'), 'CSRF 불일치 거절');
  assert.equal(dbAll('SELECT * FROM hub_subscriptions').length, 0);

  const badRegion = await postForm('/admin/desk/subscriptions/save', { _csrf: admin.token, region_primary: '상', org_types: '의회' }, admin.cookie);
  assert.ok(badRegion.location.includes('err=1'), '지역 검증');
  assert.equal(dbAll('SELECT * FROM hub_subscriptions').length, 0);

  const badCat = await postForm('/admin/desk/subscriptions/save', { _csrf: admin.token, category_id: '99999' }, admin.cookie);
  assert.ok(badCat.location.includes('err=1'), '없는 카테고리 거절');
  const badRep = await postForm('/admin/desk/subscriptions/save', { _csrf: admin.token, reporter_user_id: String(readerId) }, admin.cookie);
  assert.ok(badRep.location.includes('err=1'), 'reader 는 담당 기자로 지정 불가');
  assert.equal(dbAll('SELECT * FROM hub_subscriptions').length, 0);

  // 기자·독자 POST 403 · 비로그인 302
  assert.equal((await postForm('/admin/desk/subscriptions/save', { _csrf: rep.token, region_primary: '충남' }, rep.cookie)).status, 403);
  assert.equal((await postForm('/admin/desk/subscriptions/save', { _csrf: reader.token, region_primary: '충남' }, reader.cookie)).status, 403);
  const anonPost = await postForm('/admin/desk/subscriptions/save', { region_primary: '충남' }, '');
  assert.ok(anonPost.status === 302 && anonPost.location.includes('/admin/login'));

  const okSave = await postForm('/admin/desk/subscriptions/save', {
    _csrf: admin.token,
    region_primary: '충남',
    region_secondary: '천안시',
    org_types: '정부·지자체',
    topic_tags: '문화·관광',
    include_subsidiary: '1',
    category_id: String(catTravelId),
    reporter_user_id: String(reporterId),
    active: '1',
  }, admin.cookie);
  assert.equal(okSave.status, 302);
  assert.ok(okSave.location.includes('/admin/desk') && okSave.location.includes('msg='), '저장 성공');
  let rows = dbAll('SELECT * FROM hub_subscriptions');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].region_primary, '충남');
  assert.equal(rows[0].region_secondary, '천안시');
  assert.deepEqual(JSON.parse(rows[0].org_types), ['정부·지자체']);
  assert.deepEqual(JSON.parse(rows[0].topic_tags), ['문화·관광']);
  assert.equal(Number(rows[0].include_subsidiary), 1);
  assert.equal(Number(rows[0].category_id), catTravelId);
  assert.equal(Number(rows[0].reporter_user_id), reporterId);
  assert.equal(Number(rows[0].active), 1);
  const firstId = Number(rows[0].id);

  // hq 도 저장 가능 — 체크박스 해제(산하기관 제외·비활성), 유형/분야 미선택 = 전체
  const hqSave = await postForm('/admin/desk/subscriptions/save', {
    _csrf: hq.token, region_primary: '세종', category_id: String(catCultureId),
  }, hq.cookie);
  assert.ok(hqSave.location.includes('msg='), 'hq 저장');
  rows = dbAll('SELECT * FROM hub_subscriptions ORDER BY id ASC');
  assert.equal(rows.length, 2);
  assert.deepEqual(JSON.parse(rows[1].org_types), []);
  assert.deepEqual(JSON.parse(rows[1].topic_tags), []);
  assert.equal(Number(rows[1].include_subsidiary), 0, '체크 해제 = 산하기관 제외');
  assert.equal(Number(rows[1].active), 0, '체크 해제 = 꺼짐');
  const secondId = Number(rows[1].id);

  /* ---------- 3) 목록 — 규칙 요약 · 카테고리·기자명 · 미리보기 ---------- */
  const list = await getPage('/admin/desk?refresh=1', admin.cookie);
  assert.ok(list.body.includes('저장된 수신 규칙 <b>2</b>개 · 활성 <b>1</b>개'), '개수 요약');
  assert.ok(list.body.includes('충남 · 천안시') && list.body.includes('정부·지자체') && list.body.includes('문화·관광') && list.body.includes('산하기관 포함'));
  assert.ok(list.body.includes('문화 &gt; 여행'), '우리 카테고리 표시');
  assert.ok(list.body.includes('이명우'), '담당 기자 표시');
  assert.ok(list.body.includes('미리보기(dry-run)'), '미리보기 요약');
  assert.ok(list.body.includes('산하기관 제외') && list.body.includes('전체 기관 유형') && list.body.includes('전체 분야'), '기본값 = 전체·제외');
  assert.ok(list.body.includes('활성 ON') && list.body.includes('꺼짐'), '상태 배지');
  assert.ok(!list.body.includes('>상<') && !list.body.includes('>중<') && !list.body.includes('>하<'), '상·중·하 표현 없음');

  // 직접 함수 시험 — 스키마 idempotent · 알 수 없는 유형 무시 정규화
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  subs.ensureHubSubscriptionSchema(db);
  subs.ensureHubSubscriptionSchema(db);
  const saved = subs.saveHubSubscription(db, { id: firstId, region_primary: '충남', org_types: ['정부·지자체', '상', '없음'], topic_tags: ['복지', '연예'] }, { now: '2027-01-02T00:00:00.000Z' });
  assert.deepEqual(saved.rule.org_types, ['정부·지자체']);
  assert.deepEqual(saved.rule.topic_tags, ['복지']);
  const data = subs.hubSubscriptionPageData(db);
  assert.equal(data.dryRun, true);
  assert.ok(data.rules.every((r) => typeof r.summary === 'string' && r.summary.includes('→')));
  db.close();

  /* ---------- 4) 활성 토글 · 삭제 ---------- */
  const badToggle = await postForm(`/admin/desk/subscriptions/${firstId}/toggle`, { _csrf: 'wrong' }, admin.cookie);
  assert.ok(badToggle.location.includes('err=1'), 'CSRF 불일치 토글 거절');
  assert.equal(Number(dbAll('SELECT active FROM hub_subscriptions WHERE id=?', firstId)[0].active), 1);

  const offToggle = await postForm(`/admin/desk/subscriptions/${firstId}/toggle`, { _csrf: admin.token }, admin.cookie);
  assert.ok(offToggle.location.includes('msg='), '토글 성공');
  assert.equal(Number(dbAll('SELECT active FROM hub_subscriptions WHERE id=?', firstId)[0].active), 0);
  await postForm(`/admin/desk/subscriptions/${firstId}/toggle`, { _csrf: admin.token }, admin.cookie);
  assert.equal(Number(dbAll('SELECT active FROM hub_subscriptions WHERE id=?', firstId)[0].active), 1);
  assert.equal((await postForm(`/admin/desk/subscriptions/${firstId}/toggle`, { _csrf: rep.token }, rep.cookie)).status, 403, '기자 토글 403');

  const badDel = await postForm(`/admin/desk/subscriptions/${firstId}/delete`, { _csrf: 'wrong' }, admin.cookie);
  assert.ok(badDel.location.includes('err=1'), 'CSRF 불일치 삭제 거절');
  assert.equal(dbAll('SELECT * FROM hub_subscriptions').length, 2);
  assert.equal((await postForm(`/admin/desk/subscriptions/${firstId}/delete`, { _csrf: reader.token }, reader.cookie)).status, 403);

  const okDel = await postForm(`/admin/desk/subscriptions/${firstId}/delete`, { _csrf: admin.token }, admin.cookie);
  assert.ok(okDel.location.includes('msg='), '삭제 성공');
  const left = dbAll('SELECT id FROM hub_subscriptions');
  assert.equal(left.length, 1);
  assert.equal(Number(left[0].id), secondId);
  const notFound = await postForm(`/admin/desk/subscriptions/${firstId}/toggle`, { _csrf: admin.token }, admin.cookie);
  assert.ok(notFound.location.includes('err=1'), '없는 규칙 토글 → 안내');

  /* ---------- 5) OFF(권한 없음) — 페이지·저장 모두 403 ---------- */
  assert.equal((await postForm('/admin/desk/subscriptions/save', { _csrf: rep.token, region_primary: '세종' }, rep.cookie)).status, 403);
} finally {
  server.close();
  hub.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('v1533 desk subscriptions test OK');
