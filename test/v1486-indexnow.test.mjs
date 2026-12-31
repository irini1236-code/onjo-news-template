// v14.86: IndexNow 실시간 검색엔진 색인 알림 단위 테스트
//  · 실제 외부로 보내지 않는다(가짜 fetch). 키는 시험용으로만 쓴다.
//  · 키 자동 발급·검증 파일 서빙 · 초안/미래 엠바고 차단 · 공개/수정/내림/삭제 통보 · 과거 기사 백필 없음 검증.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

// 뉴스랭키가 시험 중 실제로 나가지 않도록 환경변수를 비운다(이 시험 프로세스에만 적용).
const savedRankey = process.env.NEWSRANKEY_KEY;
const savedIndexNow = process.env.INDEXNOW_KEY;
delete process.env.NEWSRANKEY_KEY;
delete process.env.INDEXNOW_KEY;

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const serverSrc = read('server.mjs');
const adminSrc = read('src/routes/admin.mjs');
const apiSrc = read('src/routes/api.mjs');
const adminViewSrc = read('src/views/admin.mjs');
const dbSrc = read('src/db.mjs');
const synSrc = read('src/syndication.mjs');
const inSrc = read('src/indexnow.mjs');

/* ---------------------------------- 소스 가드 ---------------------------------- */
assert.ok(serverSrc.includes("import * as indexnow from './src/indexnow.mjs'"), 'server imports indexnow');
assert.ok(serverSrc.includes('indexnow.isIndexNowKeyPath(decoded)') && serverSrc.includes('indexnow.indexNowKeyFile(ctx, res, decoded)'), 'server routes /{key}.txt to indexnow');
assert.ok(serverSrc.includes('indexnow.indexNowSweepDue(tenant)'), 'embargo due sweep hooked for indexnow');
assert.ok(synSrc.includes("import { notifyIndexNow } from './indexnow.mjs'") && synSrc.includes('notifyIndexNow(ctx, articleId)'), 'v14.85 notifyArticleChanged hook also calls IndexNow');
assert.ok(dbSrc.includes("indexnow_enabled: '1'") && dbSrc.includes("indexnow_key: ''"), 'IndexNow settings defaults');
assert.ok(dbSrc.includes('CREATE TABLE IF NOT EXISTS indexnow_log'), 'indexnow_log table defined');
assert.ok(adminSrc.includes('ensureIndexNowKey(ctx.db, settings)'), 'settings page ensures/displays key');
assert.ok(adminSrc.includes('indexnow_enabled: f.indexnow_enabled'), 'settingsPost persists indexnow_enabled');
assert.ok(adminViewSrc.includes('name="indexnow_enabled"') && adminViewSrc.includes('indexnow-key-hint'), 'admin settings card has IndexNow switch + key hint');
assert.ok(apiSrc.includes('notifyArticleChanged(ctx, id)'), 'API save/edit/delete hooks still go through notifyArticleChanged');
assert.ok(inSrc.includes("'https://api.indexnow.org/IndexNow'"), 'official IndexNow endpoint');
assert.ok(inSrc.includes('INDEXNOW_KEY') && inSrc.includes('INDEXNOW_KEY'), 'env INDEXNOW_KEY priority documented');

/* ---------------------------------- 준비 ---------------------------------- */
const { initSchema, getAllSettings, setSetting } = await import('../src/db.mjs');
await import('../src/syndication.mjs');
const inow = await import('../src/indexnow.mjs');

const db = new DatabaseSync(':memory:');
initSchema(db);
const created = '2026-12-30T00:00:00.000Z';
const catIns = db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)');
const politicsId = Number(catIns.run('politics', '정치·행정', 1, null, created).lastInsertRowid);

const ins = db.prepare(`INSERT INTO articles (id, title, body, category_id, reporter, status, embargo_at, published_at, created_at, updated_at, views, source)
  VALUES (?,?,?,?,?,?,?,?,?,?,0,'admin')`);

const PUB = 348201, DRAFT = 348202, FUTURE = 348203, DUE = 348204, OLD = 348205;
ins.run(PUB, '공개 기사', '본문', politicsId, '송경화', 'published', null, '2027-01-01T00:30:00.000Z', '2027-01-01T00:30:00.000Z', '2027-01-01T00:30:00.000Z');
ins.run(DRAFT, '출력대기 초안', '본문', politicsId, '송경화', 'draft', null, null, '2026-12-31T12:00:00.000Z', '2026-12-31T12:00:00.000Z');
ins.run(FUTURE, '미래 엠바고', '본문', politicsId, '송경화', 'embargo', '2099-01-02T00:00:00.000Z', '2099-01-02T00:00:00.000Z', '2026-12-31T12:00:00.000Z', '2026-12-31T12:00:00.000Z');
ins.run(DUE, '곧 해제된 엠바고', '본문', politicsId, '송경화', 'embargo', '2027-01-01T03:40:00.000Z', '2027-01-01T03:40:00.000Z', '2026-12-31T12:00:00.000Z', '2026-12-31T12:00:00.000Z');
ins.run(OLD, '배치 전 오래된 엠바고', '본문', politicsId, '송경화', 'embargo', '2027-01-01T01:00:00.000Z', '2027-01-01T01:00:00.000Z', '2026-12-30T12:00:00.000Z', '2026-12-30T12:00:00.000Z');

setSetting(db, 'site_name', '굿뉴스365');
setSetting(db, 'site_url', 'https://www.goodnews365.net');
setSetting(db, 'domain', 'goodnews365.net');
let settings = getAllSettings(db);

/* ---------------------------------- ① 키 발급·우선순위 ---------------------------------- */
const key = inow.ensureIndexNowKey(db, settings, {});
assert.match(key, /^[0-9a-f]{32}$/, 'auto-generated key is 32 hex chars');
assert.equal(settings.indexnow_key, key, 'settings object reflects generated key');
assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'indexnow_key'").get().value, key, 'generated key saved in DB settings');
assert.equal(inow.ensureIndexNowKey(db, getAllSettings(db), {}), key, 'same key returned on next call');
assert.equal(inow.ensureIndexNowKey(db, getAllSettings(db), { INDEXNOW_KEY: 'ENVKEY-abcdefghijklmnopqrstuvwxyz-0123456789' }), 'ENVKEY-abcdefghijklmnopqrstuvwxyz-0123456789', 'INDEXNOW_KEY env wins');
assert.equal(inow.ensureIndexNowKey(db, getAllSettings(db), { INDEXNOW_KEY: 'too-short' }), key, 'invalid env key ignored → DB key used');
assert.ok(inow.indexNowEnabled({}), 'default enabled');
assert.ok(!inow.indexNowEnabled({ indexnow_enabled: '0' }), 'disabled when 0');
assert.ok(inow.isIndexNowKeyPath(`/${key}.txt`), '32-char key path matches');
assert.ok(inow.isIndexNowKeyPath('/' + 'A1-'.repeat(11) + '.txt'), 'hyphen/upper key path matches');
assert.ok(!inow.isIndexNowKeyPath('/robots.txt'), 'robots.txt not matched');
assert.ok(!inow.isIndexNowKeyPath('/' + 'a'.repeat(31) + '.txt'), '31 chars not matched');
assert.ok(!inow.isIndexNowKeyPath('/' + 'a'.repeat(129) + '.txt'), '129 chars not matched');
assert.ok(!inow.isIndexNowKeyPath(`/${key}.txt/extra`), 'extra segment not matched');
assert.ok(!inow.isIndexNowKeyPath(`/x/${key}.txt`), 'nested path not matched');

/* ---------------------------------- ② 키 검증 파일 서빙 ---------------------------------- */
function fakeRes() {
  return {
    status: 0, headers: {}, body: undefined, ended: false,
    writeHead(s, h) { this.status = s; this.headers = h; },
    end(b) { this.body = b; this.ended = true; },
  };
}
const s1 = { ...getAllSettings(db), indexnow_key: key };
const r1 = fakeRes();
inow.indexNowKeyFile({ db, settings: s1, method: 'GET' }, r1, `/${key}.txt`);
assert.equal(r1.status, 200, 'key file HTTP 200');
assert.equal(r1.headers['Content-Type'], 'text/plain; charset=utf-8', 'text/plain; charset=utf-8');
assert.equal(r1.body, key, 'body is the key itself');
const r2 = fakeRes();
inow.indexNowKeyFile({ db, settings: s1, method: 'GET' }, r2, '/' + 'f'.repeat(32) + '.txt');
assert.equal(r2.status, 404, 'wrong key → 404');
const r3 = fakeRes();
inow.indexNowKeyFile({ db, settings: s1, method: 'HEAD' }, r3, `/${key}.txt`);
assert.equal(r3.status, 200, 'HEAD returns 200');
assert.ok(r3.body === undefined, 'HEAD has no body');
// 환경변수 키가 우선이면 그 키 파일이 제공된다
const envKey2 = 'b'.repeat(32);
const savedEnv = process.env.INDEXNOW_KEY;
process.env.INDEXNOW_KEY = envKey2;
const r4 = fakeRes();
inow.indexNowKeyFile({ db, settings: s1, method: 'GET' }, r4, `/${envKey2}.txt`);
assert.equal(r4.status, 200, 'env key file served');
assert.equal(r4.body, envKey2, 'env key body');
if (savedEnv === undefined) delete process.env.INDEXNOW_KEY; else process.env.INDEXNOW_KEY = savedEnv;

/* ---------------------------------- ③ 통보 (가짜 fetch) ---------------------------------- */
const calls = [];
const fakeFetch = async (url, opts) => {
  calls.push({ url, opts, body: JSON.parse(opts.body) });
  return { ok: true, status: 200, text: async () => '' };
};
const nowMs = Date.parse('2027-01-01T04:00:00.000Z');
settings = { ...getAllSettings(db), indexnow_key: key };
const ctx = { db, settings, tenant: { slug: 'goodnews365' } };

// 공개 기사 → upsert 1회 · 표준 JSON 본문
let out = await inow.indexNowSyncArticle(ctx, PUB, { fetchImpl: fakeFetch, env: {}, nowMs });
assert.ok(out.sent && out.act === 'upsert' && out.ok, 'public article → upsert sent');
assert.equal(calls.length, 1);
assert.equal(calls[0].url, 'https://api.indexnow.org/IndexNow', 'official endpoint');
assert.equal(calls[0].opts.method, 'POST');
assert.equal(calls[0].opts.headers['Content-Type'], 'application/json; charset=utf-8');
assert.deepEqual(Object.keys(calls[0].body).sort(), ['host', 'key', 'keyLocation', 'urlList'], 'payload keys exactly host/key/keyLocation/urlList');
assert.equal(calls[0].body.host, 'www.goodnews365.net');
assert.equal(calls[0].body.key, key);
assert.equal(calls[0].body.keyLocation, `https://www.goodnews365.net/${key}.txt`);
assert.deepEqual(calls[0].body.urlList, [`https://www.goodnews365.net/article/${PUB}`]);

// 수정 저장 → 같은 URL 을 다시 upsert
db.prepare("UPDATE articles SET title='공개 기사 수정', updated_at='2027-01-01T03:50:00.000Z' WHERE id=?").run(PUB);
out = await inow.indexNowSyncArticle(ctx, PUB, { fetchImpl: fakeFetch, env: {}, nowMs });
assert.ok(out.sent && out.act === 'upsert', 'edited public article → upsert');
assert.equal(calls.length, 2);

// 공개 기사가 초안으로 내려감 → delete 통보 1회, 다시 저장해도 중복 없음
db.prepare("UPDATE articles SET status='draft', updated_at='2027-01-01T03:55:00.000Z' WHERE id=?").run(PUB);
out = await inow.indexNowSyncArticle(ctx, PUB, { fetchImpl: fakeFetch, env: {}, nowMs });
assert.ok(out.sent && out.act === 'delete', 'unpublished article → delete');
assert.deepEqual(calls[2].body.urlList, [`https://www.goodnews365.net/article/${PUB}`]);
assert.equal(calls.length, 3);
out = await inow.indexNowSyncArticle(ctx, PUB, { fetchImpl: fakeFetch, env: {}, nowMs });
assert.equal(out.skipped, 'not_public', 'draft again → skipped');
assert.equal(calls.length, 3);

// 초안은 절대 보내지 않는다
out = await inow.indexNowSyncArticle(ctx, DRAFT, { fetchImpl: fakeFetch, env: {}, nowMs });
assert.equal(out.skipped, 'not_public', 'draft never sent');
assert.equal(calls.length, 3);

// 미래 엠바고도 절대 보내지 않는다
out = await inow.indexNowSyncArticle(ctx, FUTURE, { fetchImpl: fakeFetch, env: {}, nowMs });
assert.equal(out.skipped, 'not_public', 'future embargo never sent');
assert.equal(calls.length, 3);
assert.equal(db.prepare('SELECT COUNT(*) n FROM indexnow_log WHERE article_id=?').get(FUTURE).n, 0, 'future embargo not logged as visible');

// 공개였던 기사를 실제 삭제 → delete 통보(URL 은 기사 번호로 만든다)
const DEL = 348206;
ins.run(DEL, '곧 삭제될 공개 기사', '본문', politicsId, '송경화', 'published', null, '2027-01-01T02:00:00.000Z', '2027-01-01T02:00:00.000Z', '2027-01-01T02:00:00.000Z');
out = await inow.indexNowSyncArticle(ctx, DEL, { fetchImpl: fakeFetch, env: {}, nowMs });
assert.equal(out.act, 'upsert', 'created public article upsert');
db.prepare('DELETE FROM articles WHERE id=?').run(DEL);
out = await inow.indexNowSyncArticle(ctx, DEL, { fetchImpl: fakeFetch, env: {}, nowMs });
assert.ok(out.sent && out.act === 'delete', 'deleted public article → delete');
assert.deepEqual(calls[calls.length - 1].body.urlList, [`https://www.goodnews365.net/article/${DEL}`]);
const afterDel = calls.length;
out = await inow.indexNowSyncArticle(ctx, DEL, { fetchImpl: fakeFetch, env: {}, nowMs });
assert.equal(out.skipped, 'not_tracked', 'deleted article not sent twice');
assert.equal(calls.length, afterDel);

// 실패해도 던지지 않고 로그만 남긴다
const failFetch = async () => { throw new Error('network down'); };
const FAIL = 348207;
ins.run(FAIL, '전송 실패 시험', '본문', politicsId, '송경화', 'published', null, '2027-01-01T02:10:00.000Z', '2027-01-01T02:10:00.000Z', '2027-01-01T02:10:00.000Z');
out = await inow.indexNowSyncArticle(ctx, FAIL, { fetchImpl: failFetch, env: {}, nowMs });
assert.ok(out.sent && out.ok === false, 'fetch failure does not throw');
const failLog = db.prepare('SELECT * FROM indexnow_log WHERE article_id=?').get(FAIL);
assert.equal(Number(failLog.ok), 0, 'failed attempt logged as ok=0');
assert.ok(String(failLog.response).includes('network down'), 'failure reason logged');

// 설정 OFF → 아무것도 보내지 않는다
const OFF = 348208;
ins.run(OFF, '스위치 OFF 시험', '본문', politicsId, '송경화', 'published', null, '2027-01-01T02:20:00.000Z', '2027-01-01T02:20:00.000Z', '2027-01-01T02:20:00.000Z');
const beforeOff = calls.length;
out = await inow.indexNowSyncArticle({ db, settings: { ...settings, indexnow_enabled: '0' } }, OFF, { fetchImpl: fakeFetch, env: {}, nowMs });
assert.equal(out.skipped, 'disabled', 'disabled skips');
assert.equal(calls.length, beforeOff);

/* ---------------------------------- ④ 엠바고 해제 스윕 · 백필 금지 ---------------------------------- */
// nowMs=04:00Z, sinceMs=03:00Z → DUE(03:40 해제)만 대상, OLD(01:00 해제)는 제외
const beforeSweep = calls.length;
let n = await inow.indexNowSweepDue({ db }, { fetchImpl: fakeFetch, env: {}, nowMs, sinceMs: Date.parse('2027-01-01T03:00:00.000Z') });
assert.equal(n, 1, 'sweep sends only due-after-boot embargo');
assert.equal(calls.length, beforeSweep + 1);
assert.deepEqual(calls[calls.length - 1].body.urlList, [`https://www.goodnews365.net/article/${DUE}`]);
n = await inow.indexNowSweepDue({ db }, { fetchImpl: fakeFetch, env: {}, nowMs, sinceMs: Date.parse('2027-01-01T03:00:00.000Z') });
assert.equal(n, 0, 'sweep idempotent (no duplicate)');
assert.equal(calls.length, beforeSweep + 1);
// 배치 전 오래된 엠바고(OLD)는 기록도 남기지 않는다 → 과거 기사 백필 0건
assert.equal(db.prepare('SELECT COUNT(*) n FROM indexnow_log WHERE article_id=?').get(OLD).n, 0, 'old embargo before boot never notified');
// 배치 직후 부팅 경계 기본값 시험: sinceMs 를 아주 미래로 두면 아무것도 보내지 않는다
const FUTURE2 = 348209;
ins.run(FUTURE2, '경계 시험', '본문', politicsId, '송경화', 'embargo', '2027-01-01T03:59:00.000Z', '2027-01-01T03:59:00.000Z', '2027-01-01T02:30:00.000Z', '2027-01-01T02:30:00.000Z');
const beforeBoundary = calls.length;
n = await inow.indexNowSweepDue({ db }, { fetchImpl: fakeFetch, env: {}, nowMs, sinceMs: Date.parse('2027-01-01T04:30:00.000Z') });
assert.equal(n, 0, 'embargo released before process boot is not swept');
assert.equal(calls.length, beforeBoundary);

/* ---------------------------------- ⑤ notifyArticleChanged 훅 연결(fire-and-forget) ---------------------------------- */
const HOOK = 348210;
ins.run(HOOK, '훅 연결 시험', '본문', politicsId, '송경화', 'published', null, '2027-01-01T02:40:00.000Z', '2027-01-01T02:40:00.000Z', '2027-01-01T02:40:00.000Z');
const oldFetch = globalThis.fetch;
globalThis.fetch = fakeFetch;
try {
  const beforeHook = calls.length;
  const syn = await import('../src/syndication.mjs');
  syn.notifyArticleChanged(ctx, HOOK);
  for (let i = 0; i < 50 && calls.length === beforeHook; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, beforeHook + 1, 'notifyArticleChanged also notifies IndexNow asynchronously');
  assert.deepEqual(calls[calls.length - 1].body.urlList, [`https://www.goodnews365.net/article/${HOOK}`]);
} finally {
  globalThis.fetch = oldFetch;
}

if (savedRankey === undefined) delete process.env.NEWSRANKEY_KEY; else process.env.NEWSRANKEY_KEY = savedRankey;
if (savedIndexNow !== undefined) process.env.INDEXNOW_KEY = savedIndexNow;

console.log('PASS v1486-indexnow');
