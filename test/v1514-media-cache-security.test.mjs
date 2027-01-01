// v15.14: 🛡️ 보안 패치 5종 + 영상판(/category/video) 고속화
//   ① 영상·포토 전용 서랍(media_drawer) — 트리거 + 배치 백필(5,000건) · 기존 articles 레코드 무변경
//   ② 개수 카운터 — 전체/롱폼/쇼츠를 서랍 스냅샷에서 계산(평시 articles COUNT(*) 0회)
//   ③ 인메모리 캐시(TTL 60초) — 기사 쓰기 시 즉시 무효화 · /category/video 응답 헤더 X-Media-Cache: MISS|HIT
//   ④ 로그인 무차별 대입 잠금(IP+계정 5회 연속 실패 → 15분 · 429 + Retry-After) · 공개 /signup·/report 레이트리밋
//   ⑤ 보안 응답 헤더 4종(HSTS·X-Frame-Options·nosniff·Referrer-Policy) + 최소 CSP · SameSite=Strict · 빈 Origin 방어
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, setSetting } from '../src/db.mjs';
import { hashPassword } from '../src/auth.mjs';
import * as store from '../src/store.mjs';
import { attachHomeCacheInvalidation } from '../src/home-cache.mjs';
import { drawerReady, startMediaDrawerBackfill, backfillMediaDrawerStep, resetMediaDrawer, videoShortsOf, effectiveTimeOf } from '../src/media-drawer.mjs';
import { isSameOrigin } from '../src/http.mjs';
import { securityHeaders, CSP_MINIMAL, loginLockStatus, recordLoginFailure, clearLoginFailures, resetLoginGuard, createRateLimiter, resetRateLimiters, SIGNUP_RATE_LIMIT, REPORT_RATE_LIMIT, LOGIN_MAX_FAILS, LOGIN_LOCK_MS, LOGIN_LOCK_MESSAGE } from '../src/security.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const repoRoot = fileURLToPath(new URL('../', import.meta.url));

/* ============================================================
 * 1) 소스 가드 — 서랍·캐시·보안 패치가 소스에 실제로 들어갔는가
 * ============================================================ */
const dbSrc = read('src/db.mjs');
assert.ok(dbSrc.includes('media_drawer') && dbSrc.includes('articles_media_drawer_ai') && dbSrc.includes('articles_media_drawer_au') && dbSrc.includes('articles_media_drawer_ad'), 'db: media_drawer 테이블·트리거 3종');
assert.ok(dbSrc.includes("AFTER UPDATE OF status, embargo_at, published_at, created_at, category_id, secondary_category_id, article_type, video_url, video_orientation, title, is_main_video, is_main_photo ON articles"), 'db: UPDATE 트리거는 판별 컬럼 변경 때만(조회수 views 증가엔 안 돎)');
const storeSrc = read('src/store.mjs');
assert.ok(storeSrc.includes('mediaCacheGet') && storeSrc.includes('mediaCacheSet') && storeSrc.includes('drawerReady') && storeSrc.includes('drawerMediaEntries'), 'store: 서랍+캐시 경로');
assert.ok(storeSrc.includes('mediaShapeCountsSql') && storeSrc.includes('mediaArticlesSql'), 'store: 서랍 준비 전 기존 SQL 폴백 유지');
assert.ok(storeSrc.includes('VIDEO_SHORTS_SQL') && storeSrc.includes('VIDEO_WIDE_SQL') && storeSrc.includes('videoShapeSql'), 'store: 비율 필터 상수 유지');
const hcSrc = read('src/home-cache.mjs');
assert.ok(hcSrc.includes('clearMediaCache'), 'home-cache: 기사 쓰기 시 영상 캐시 즉시 무효화');
const authSrc = read('src/auth.mjs');
assert.ok(authSrc.includes("sameSite: 'Strict'"), 'auth: 세션 쿠키 SameSite=Strict');
const httpSrc = read('src/http.mjs');
assert.ok(httpSrc.includes("req.headers.origin !== undefined") && httpSrc.includes("sec-fetch-site"), 'http: 빈 Origin·cross-site 방어');
const serverSrc = read('server.mjs');
assert.ok(serverSrc.includes('applySecurityHeaders') && serverSrc.includes('whenMediaDrawerReady'), 'server: 보안 헤더 + 서랍 준비 후 캐시 예열');
const readerSrc = read('src/routes/reader.mjs');
assert.ok(readerSrc.includes('signupLimiter') && readerSrc.includes('reportLimiter') && readerSrc.includes('X-Media-Cache'), 'reader: 레이트리밋 + X-Media-Cache');
const adminSrc = read('src/routes/admin.mjs');
assert.ok(adminSrc.includes('loginLockStatus') && adminSrc.includes('recordLoginFailure'), 'admin: 로그인 잠금');
const tenantSrc = read('src/tenant.mjs');
assert.ok(tenantSrc.includes('startMediaDrawerBackfill'), 'tenant: 기동 시 비동기 배치 백필');

/* ============================================================
 * 2) 서랍 경로 ↔ 기존 SQL 경로 결과 100% 일치 (단위)
 * ============================================================ */
const tmpUnit = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1514-unit-'));
const udb = new DatabaseSync(path.join(tmpUnit, 'u.db'));
initSchema(udb);
attachHomeCacheInvalidation(udb, 'unit-fixture'); // 실제 테넌트처럼 쓰기 시 캐시 무효화 훅
const U_NOW = '2027-01-01T12:00:00.000Z';
const ISO = (d) => new Date(d).toISOString();
const nowMs = Date.parse(U_NOW);
const ago = (min) => ISO(nowMs - min * 60_000);
const cat = (id, slug, name, sort, parent = null) => udb.prepare('INSERT INTO categories (id, slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?,?)').run(id, slug, name, sort, parent, ago(9999));
cat(1, 'news', '뉴스', 1);
cat(2, 'field', '현장n이슈', 2);
cat(10, 'video', '굿뉴스TV', 6);
cat(11, 'video2', '영상2', 7); // video 하위
cat(3, 'photo', '포토', 3);

const ins = udb.prepare(`INSERT INTO articles (id, title, body, status, embargo_at, category_id, secondary_category_id, published_at, created_at, updated_at, image, is_top, views, article_type, video_url, video_orientation, is_main_video, is_main_photo)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
let seq = 0;
function add(id, title, { status = 'published', embargoAt = null, catId = 2, secId = null, pub = null, type = 'news', url = '', orient = '', isVideo = 0, isPhoto = 0, body = '<p>본문</p>' } = {}) {
  seq += 1;
  const pubAt = pub !== null ? pub : ago(2000 - seq);
  ins.run(id, title, body, status, embargoAt, catId, secId, pubAt, ago(2000 - seq), ago(2000 - seq), '', 0, 10, type, url, orient, isVideo, isPhoto);
}
// 다양한 영상·포토·비영상 사례
add(101, '롱폼 1 (watch)', { catId: 10, type: 'video', url: 'https://www.youtube.com/watch?v=AAAAAAAAAAA' });
add(102, '롱폼 2 (orientation wide)', { catId: 10, type: 'video', url: 'https://youtu.be/BBBBBBBBBBB', orient: 'wide' });
add(103, '쇼츠 1 (/shorts/)', { catId: 10, type: 'video', url: 'https://www.youtube.com/shorts/CCCCCCCCCCC' });
add(104, '쇼츠 2 (제목 #shorts)', { catId: 2, type: 'news', url: 'https://cdn.example/clip.mp4', titleSuffix: true });
add(105, '쇼츠 3 (제목 #쇼츠)', { catId: 2, type: 'video', url: '', titleSuffix: false });
add(106, '롱폼 3 (옛 영상기사 주소 없음)', { catId: 10, type: 'video', url: '' });
add(107, '영상 카테고리만(레거시)', { catId: 10, type: 'news', url: '' });
add(108, '하위 카테고리 영상', { catId: 2, secId: 11, type: 'video', url: 'https://www.youtube.com/embed/DDDDDDDDDDD' });
add(109, 'is_main_video 체크', { catId: 2, type: 'news', url: '', isVideo: 1 });
add(110, '쇼츠 4 (orientation vertical + wide 아님)', { catId: 2, type: 'video', url: 'https://www.youtube.com/watch?v=EEEEEEEEEEE', orient: 'vertical' });
add(111, 'wide 우선 (orientation wide + /shorts/)', { catId: 2, type: 'video', url: 'https://www.youtube.com/shorts/FFFFFFFFFFF', orient: 'wide' });
add(112, '엠바고 미래 영상', { catId: 10, type: 'video', url: 'https://www.youtube.com/watch?v=GGGGGGGGGGG', status: 'embargo', embargoAt: ISO(nowMs + 3600_000) });
add(113, '엠바고 해제 영상', { catId: 10, type: 'video', url: 'https://www.youtube.com/watch?v=HHHHHHHHHHH', status: 'embargo', embargoAt: ISO(nowMs - 3600_000) });
add(114, '출력대기 영상', { catId: 10, type: 'video', url: 'https://www.youtube.com/watch?v=IIIIIIIIIII', status: 'draft' });
add(115, '일반 기사(범위 밖)', { catId: 2, type: 'news', url: '' });
add(120, '포토 1', { catId: 3, type: 'photo' });
add(121, '포토 2 (is_main_photo)', { catId: 2, type: 'news', isPhoto: 1 });
add(122, '포토 + 영상 겹침', { catId: 3, type: 'video', url: 'https://www.youtube.com/watch?v=JJJJJJJJJJJ', isPhoto: 1 });
// 104·105 제목에 쇼츠 태그 보정
udb.prepare('UPDATE articles SET title = ? WHERE id = ?').run('쇼츠 2 #shorts', 104);
udb.prepare('UPDATE articles SET title = ? WHERE id = ?').run('쇼츠 3 #쇼츠', 105);

const SCOPE_VIDEO = [10, 11]; // 영상 카테고리 + 하위
const variants = [];
for (const categoryIds of [null, SCOPE_VIDEO]) {
  for (const shape of [null, 'wide', 'shorts']) {
    variants.push({ flag: 'is_main_video', categoryIds, shape });
  }
  variants.push({ flag: 'is_main_photo', categoryIds, shape: null });
}
const shapeOf = (id) => {
  const r = udb.prepare('SELECT title, video_url, video_orientation FROM articles WHERE id = ?').get(id);
  return videoShortsOf(r);
};
const snap = () => {
  const out = {};
  for (const v of variants) {
    const key = `${v.flag}|${v.categoryIds ? v.categoryIds.join(',') : '-'}|${v.shape || '-'}`;
    out[key] = {
      counts: store.mediaShapeCounts(udb, U_NOW, { flag: v.flag, categoryIds: v.categoryIds }),
      count: store.countMediaArticles(udb, U_NOW, { flag: v.flag, categoryIds: v.categoryIds, shape: v.shape }),
      ids: store.mediaArticles(udb, U_NOW, { flag: v.flag, categoryIds: v.categoryIds, shape: v.shape, limit: 50 }).map((r) => Number(r.id)),
      page: store.mediaArticles(udb, U_NOW, { flag: v.flag, categoryIds: v.categoryIds, shape: v.shape, limit: 3, offset: 2, excludeId: 106 }).map((r) => Number(r.id)),
    };
  }
  return out;
};
// 서랍 준비 전(기존 SQL 경로) 기준값
assert.equal(drawerReady(udb), false, '백필 전 drawerReady=false → 기존 SQL 경로');
const baseline = snap();
// 기대값 수동 확인 — 영상 범위: 101~114 중 공개/해제 엠바고(112 미래·114 드래프트 제외) = 12건, 107(카테고리만)은 categoryIds 포함 시만
const videoNoCat = baseline['is_main_video|-|-'].ids;
assert.ok(videoNoCat.includes(103) && videoNoCat.includes(109) && !videoNoCat.includes(107), '영상 범위(카테고리 없음): video·url·is_main_video 포함, 카테고리만은 제외');
assert.ok(videoNoCat.includes(113) && !videoNoCat.includes(112) && !videoNoCat.includes(114), '엠바고 해제만 포함 · 미래 엠바고·드래프트 제외');
assert.deepEqual(baseline['is_main_video|-|shorts'].ids.slice().sort((a, b) => a - b), [103, 104, 105, 110], '쇼츠 = 명시 쇼츠 신호만');
assert.ok(baseline['is_main_video|-|wide'].ids.includes(111) && !baseline['is_main_video|-|wide'].ids.includes(103), 'orientation wide 가 /shorts/ 보다 우선');
assert.equal(baseline['is_main_video|-|-'].counts.total, baseline['is_main_video|-|wide'].count + baseline['is_main_video|-|shorts'].count, '전체 = 롱폼 + 쇼츠');

// 배치 백필(작은 배치 3건씩) — 이벤트 루프 양보하며 완료
let steps = 0;
while (!drawerReady(udb)) { backfillMediaDrawerStep(udb, { batchSize: 3 }); steps += 1; assert.ok(steps < 50, '배치 백필이 종료된다'); }
assert.equal(drawerReady(udb), true, '백필 완료 후 drawerReady=true');
assert.ok(steps >= 2, '배치 단위로 나뉘어 백필된다');
const drawerRow = udb.prepare('SELECT COUNT(*) AS n FROM media_drawer').get();
assert.ok(Number(drawerRow.n) > 0, '서랍에 영상·포토 후보가 들어갔다');
const afterBackfill = snap();
assert.deepEqual(afterBackfill, baseline, '서랍 경로 결과 == 기존 SQL 경로 결과(전체 변형 100% 일치)');
assert.ok(udb.prepare("SELECT COUNT(*) AS n FROM articles WHERE id = 115 AND title = '일반 기사(범위 밖)'").get().n === 1, '기존 articles 레코드 값 무변경');
assert.equal(udb.prepare('SELECT COUNT(*) AS n FROM media_drawer WHERE article_id = 115').get().n, 0, '범위 밖 기사는 서랍에 안 들어간다');

// 캐시: 같은 조회 반복 → hits 증가·SQL 재계산 없음(stores 그대로)
const st1 = store.mediaCacheStats(udb);
store.mediaShapeCounts(udb, U_NOW, { flag: 'is_main_video', categoryIds: SCOPE_VIDEO });
const st2 = store.mediaCacheStats(udb);
assert.ok(st2.hits > st1.hits, '두 번째 조회는 메모리 캐시 히트');
assert.equal(st2.stores, st1.stores, '캐시 히트 때는 재구성하지 않는다');

// 쓰기(INSERT) → home-cache 훅이 캐시 즉시 무효화 → 새 영상이 바로 반영
add(130, '새 쇼츠 #shorts', { catId: 2, type: 'video', url: 'https://www.youtube.com/shorts/ZZZZZZZZZZZ' });
const after130 = store.mediaShapeCounts(udb, U_NOW, { flag: 'is_main_video', categoryIds: null });
assert.equal(after130.total, baseline['is_main_video|-|-'].counts.total + 1, '새 영상 INSERT 즉시 반영(캐시 무효화)');
assert.equal(after130.shorts, baseline['is_main_video|-|-'].counts.shorts + 1, '쇼츠 카운터 +1');
assert.ok(store.mediaArticles(udb, U_NOW, { flag: 'is_main_video', categoryIds: null, limit: 50 }).some((r) => Number(r.id) === 130), '새 영상이 목록에 보인다');
const orderAfter = store.mediaArticles(udb, U_NOW, { flag: 'is_main_video', categoryIds: null, limit: 50 }).map((r) => Number(r.id));
assert.ok(orderAfter.indexOf(130) >= 0 && orderAfter.indexOf(130) < orderAfter.indexOf(101), '최신 발행순 정렬 유지(새 글이 더 오래된 글보다 앞)');

// 쓰기(UPDATE) → 비율 판별이 바뀌면 서랍도 바뀐다( wide → shorts )
udb.prepare('UPDATE articles SET video_url = ? WHERE id = ?').run('https://www.youtube.com/shorts/WWWWWWWWWWW', 101);
const scAfterUpdate = store.mediaShapeCounts(udb, U_NOW, { flag: 'is_main_video', categoryIds: null });
assert.equal(scAfterUpdate.shorts, after130.shorts + 1, 'UPDATE 로 쇼츠 신호가 생기면 카운터 +1');
assert.equal(scAfterUpdate.total, after130.total, '전체 건수는 그대로');

// 쓰기(DELETE) → 서랍에서도 제거
udb.prepare('DELETE FROM articles WHERE id = ?').run(130);
assert.equal(store.mediaShapeCounts(udb, U_NOW, { flag: 'is_main_video', categoryIds: null }).total, after130.total - 1, 'DELETE 즉시 반영');

// 조회수 증가(UPDATE articles SET views = views + 1)는 캐시를 비우지 않는다
const stBeforeViews = store.mediaCacheStats(udb);
store.mediaShapeCounts(udb, U_NOW, { flag: 'is_main_video', categoryIds: null });
udb.prepare('UPDATE articles SET views = views + 1 WHERE id = 101').run();
const stAfterViews = store.mediaCacheStats(udb);
assert.equal(stAfterViews.hits >= stBeforeViews.hits + 1, true, '조회수 증가는 캐시 무효화 없음(히트 유지)');

// TTL 만료 → 재구성
store.setMediaCacheTtl(40);
store.clearMediaCache(udb);
const beforeTtl = store.mediaCacheStats(udb);
store.mediaShapeCounts(udb, U_NOW, { flag: 'is_main_video', categoryIds: null });
const hitTtl = store.mediaCacheStats(udb);
assert.equal(hitTtl.stores, beforeTtl.stores + 1, 'TTL 40ms 로 저장한 첫 조회는 재구성(store)');
store.mediaShapeCounts(udb, U_NOW, { flag: 'is_main_video', categoryIds: null });
assert.equal(store.mediaCacheStats(udb).stores, hitTtl.stores, 'TTL 안(40ms 이내) 재조회는 캐시 히트');
await new Promise((r) => setTimeout(r, 80));
store.mediaShapeCounts(udb, U_NOW, { flag: 'is_main_video', categoryIds: null });
assert.equal(store.mediaCacheStats(udb).stores, hitTtl.stores + 1, 'TTL 지나면 다시 재구성');
store.setMediaCacheTtl(60000);

// 서랍 초기화(테스트/버전 변경) 후에는 기존 SQL 경로로 자연 폴백
resetMediaDrawer(udb);
store.clearMediaCache(udb);
assert.equal(drawerReady(udb), false, '서랍 초기화 시 준비 전 상태');
assert.equal(store.mediaShapeCounts(udb, U_NOW, { flag: 'is_main_video', categoryIds: null }).total, scAfterUpdate.total - 1, '서랍 없이도 기존 SQL 경로가 같은 결과');
// startMediaDrawerBackfill 비동기 완료
const bf = await startMediaDrawerBackfill(udb, { batchSize: 4 });
assert.equal(bf.ready, true, '비동기 백필 완료');
assert.equal(drawerReady(udb), true, '비동기 백필 후 준비 완료');
udb.close();
fs.rmSync(tmpUnit, { recursive: true, force: true });

/* ============================================================
 * 3) 보안 유틸 단위 — 헤더 · isSameOrigin · 로그인 잠금 · 레이트리밋
 * ============================================================ */
assert.deepEqual(securityHeaders({ headers: {} }), {
  'X-Frame-Options': 'SAMEORIGIN', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin', 'Content-Security-Policy': CSP_MINIMAL,
}, 'HTTPS 가 아니면 HSTS 없이 헤더 4종');
assert.equal(CSP_MINIMAL, "frame-ancestors 'self'; object-src 'none'; base-uri 'self'", 'CSP 는 최소 지시어만(인라인·외부 영상·광고 무영향)');
const httpsHeaders = securityHeaders({ headers: { 'x-forwarded-proto': 'https' } });
assert.equal(httpsHeaders['Strict-Transport-Security'], 'max-age=31536000; includeSubDomains', 'HTTPS(프록시)면 HSTS');
assert.equal(securityHeaders({ socket: { encrypted: true }, headers: {} })['Strict-Transport-Security'], 'max-age=31536000; includeSubDomains', 'TLS 소켓이면 HSTS');
assert.ok(!('Content-Security-Policy' in httpsHeaders) || httpsHeaders['Content-Security-Policy'].includes("frame-ancestors 'self'"), 'CSP 는 최소 지시어만');

const reqOf = (headers) => ({ headers: { host: 'www.example.kr', ...headers } });
assert.equal(isSameOrigin(reqOf({})), true, 'Origin·Referer 없는 기존 fetch 허용');
assert.equal(isSameOrigin(reqOf({ origin: 'https://www.example.kr' })), true, '같은 Origin 허용');
assert.equal(isSameOrigin(reqOf({ origin: '' })), false, '빈 Origin(Origin: ) 거부');
assert.equal(isSameOrigin(reqOf({ origin: 'null' })), false, 'Origin: null 거부');
assert.equal(isSameOrigin(reqOf({ origin: 'https://evil.example' })), false, '다른 Origin 거부');
assert.equal(isSameOrigin(reqOf({ origin: 'javascript:alert(1)' })), false, '비 http(s) Origin 거부');
assert.equal(isSameOrigin(reqOf({ referer: '' })), false, '빈 Referer 거부');
assert.equal(isSameOrigin(reqOf({ referer: 'https://evil.example/x' })), false, '다른 Referer 거부');
assert.equal(isSameOrigin(reqOf({ referer: 'https://www.example.kr/article/1' })), true, '같은 Referer 허용');
assert.equal(isSameOrigin(reqOf({ 'sec-fetch-site': 'cross-site' })), false, 'Origin·Referer 없어도 Sec-Fetch-Site: cross-site 거부');
assert.equal(isSameOrigin(reqOf({ 'sec-fetch-site': 'same-origin' })), true, 'Sec-Fetch-Site: same-origin 허용');

resetLoginGuard();
const t0 = 1_800_000_000_000;
assert.equal(loginLockStatus('1.2.3.4', 'admin', t0).locked, false);
for (let i = 1; i <= LOGIN_MAX_FAILS - 1; i += 1) {
  const r = recordLoginFailure('1.2.3.4', 'admin', t0 + i);
  assert.equal(r.locked, false, `${i}회 실패는 아직 잠금 아님`);
  assert.equal(r.remaining, LOGIN_MAX_FAILS - i, '남은 횟수 감소');
}
const lockedRes = recordLoginFailure('1.2.3.4', 'admin', t0 + 10);
assert.equal(lockedRes.locked, true, '5회 연속 실패 → 잠금');
assert.equal(lockedRes.retryAfterSec, Math.ceil(LOGIN_LOCK_MS / 1000), 'Retry-After 15분(900초)');
const stLock = loginLockStatus('1.2.3.4', 'admin', t0 + 20);
assert.equal(stLock.locked, true, '잠금 상태 유지');
assert.ok(stLock.retryAfterSec > 0 && stLock.retryAfterSec <= 900, '남은 잠금 시간');
assert.equal(loginLockStatus('5.6.7.8', 'admin', t0 + 20).locked, false, '다른 IP 는 영향 없음');
assert.equal(loginLockStatus('1.2.3.4', 'reporter', t0 + 20).locked, false, '같은 IP 라도 다른 계정은 영향 없음');
assert.equal(loginLockStatus('1.2.3.4', 'admin', t0 + 10 + LOGIN_LOCK_MS + 1).locked, false, '15분 지나면 잠금 해제');
// 성공 시 초기화
clearLoginFailures('1.2.3.4', 'admin');
assert.equal(loginLockStatus('1.2.3.4', 'admin', t0 + 30).locked, false);
recordLoginFailure('9.9.9.9', 'admin', t0); recordLoginFailure('9.9.9.9', 'admin', t0 + 1);
clearLoginFailures('9.9.9.9', 'admin');
for (let i = 0; i < LOGIN_MAX_FAILS - 1; i += 1) assert.equal(recordLoginFailure('9.9.9.9', 'admin', t0 + 5 + i).locked, false, '성공 초기화 후 다시 4회까지는 잠금 아님');
assert.ok(LOGIN_LOCK_MESSAGE.includes('15분'), '잠금 안내는 한국어 15분 안내');
resetLoginGuard();

const rl = createRateLimiter({ name: 'unit', max: 3, windowMs: 1000 });
assert.equal(rl.take('ip|a', 0).allowed, true);
assert.equal(rl.take('ip|a', 100).allowed, true);
assert.equal(rl.take('ip|a', 200).allowed, true);
const rej = rl.take('ip|a', 300);
assert.equal(rej.allowed, false, 'max 초과 거부');
assert.ok(rej.retryAfterSec >= 1, 'Retry-After 제공');
assert.equal(rl.take('ip|b', 300).allowed, true, '다른 IP 허용');
assert.equal(rl.take('ip|a', 1100).allowed, true, '윈도우가 지나면 다시 허용(슬라이딩)');
assert.equal(SIGNUP_RATE_LIMIT.max, 5, '가입 5회/10분');
assert.equal(REPORT_RATE_LIMIT.max, 10, '제보 10회/10분');

/* ============================================================
 * 4) 실서버 E2E — 헤더 · SameSite=Strict · 빈 Origin · 로그인 잠금 · 레이트리밋 · X-Media-Cache
 * ============================================================ */
const freePort = await new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1514-e2e-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: 'v1514 시험 언론사' }],
}));
const dbPath = path.join(tenantDir, 'site.db');
const ADMIN_PW = 'v1514-Admin-Pass!';
{
  const sdb = new DatabaseSync(dbPath);
  initSchema(sdb);
  setSetting(sdb, 'site_name', 'v1514 시험 언론사');
  setSetting(sdb, 'domain', 'fixture.test');
  setSetting(sdb, 'site_type', 'classic');
  setSetting(sdb, 'video_category_slug', 'video');
  setSetting(sdb, 'api_key', 'v1514-fixture-key');
  const c = (id, slug, name, sort, parent = null) => sdb.prepare('INSERT INTO categories (id, slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?,?)').run(id, slug, name, sort, parent, U_NOW);
  c(1, 'news', '뉴스', 1);
  c(2, 'field', '현장n이슈', 2);
  c(10, 'video', '굿뉴스TV', 6);
  sdb.prepare("INSERT INTO users (username, password_hash, display_name, email, role, permissions, created_at) VALUES (?,?,?,?, 'admin', '{}', ?)")
    .run('admin', hashPassword(ADMIN_PW), '관리자', 'admin@fixture.test', U_NOW);
  const i2 = sdb.prepare(`INSERT INTO articles (id, title, body, status, category_id, published_at, created_at, updated_at, image, is_top, views, article_type, video_url, video_orientation, is_main_video)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  let n = 0;
  const addA = (id, title, catId, { type = 'news', url = '', orient = '', v = 0, isVideo = 0 } = {}) => { n += 1; i2.run(id, title, '<p>v1514 시험 기사 본문입니다.</p>', 'published', catId, ago(1000 - n), U_NOW, U_NOW, '', 0, 10, type, url, orient, isVideo); };
  for (let i = 1; i <= 5; i += 1) addA(10 + i, `v1514 일반 기사 ${i}`, 2);
  for (let i = 1; i <= 10; i += 1) addA(100 + i, `v1514 롱폼 ${String(i).padStart(2, '0')}`, 10, { type: 'video', url: `https://www.youtube.com/watch?v=WWWWWWWWW${String(i).padStart(2, '0')}` });
  for (let i = 1; i <= 6; i += 1) addA(200 + i, `v1514 쇼츠 ${i} #shorts`, 10, { type: 'video', url: `https://www.youtube.com/embed/SSSSSSSSS${String(i).padStart(2, '0')}` });
  addA(301, 'v1514 카테고리만 영상', 10);
  sdb.close();
}
const childEnv = {
  ...process.env, DATA_DIR: dataDir, TENANT: '', PORT: String(freePort), HOST: '127.0.0.1',
  ONJO_WARM_HOME: '0', NODE_NO_WARNINGS: '1', ONJO_HQ_KEY: 'v1514-hq-key',
};
delete childEnv.ONJO_HQ_BOOTSTRAP_TENANT;
delete childEnv.R2_ENDPOINT; delete childEnv.R2_BUCKET; delete childEnv.R2_ACCESS_KEY_ID; delete childEnv.R2_SECRET_ACCESS_KEY; delete childEnv.R2_PUBLIC_BASE_URL; delete childEnv.R2_KEY_PREFIX;
delete childEnv.MEDIA_CACHE_TTL_MS;
const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.mjs'], { cwd: repoRoot, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
let childLog = '';
child.stdout.on('data', (d) => { childLog += String(d); });
child.stderr.on('data', (d) => { childLog += String(d); });
const base = `http://127.0.0.1:${freePort}`;
let up = false;
for (let i = 0; i < 80; i += 1) {
  try { const hr = await fetch(`${base}/api/health`); if (hr.ok) { up = true; break; } } catch { /* wait */ }
  await new Promise((r) => setTimeout(r, 150));
}
assert.ok(up, 'test server did not start: ' + childLog.slice(-400));
// 서랍 배치 백필 완료 대기
let ready = false;
for (let i = 0; i < 100; i += 1) {
  const cdb = new DatabaseSync(dbPath);
  try { ready = drawerReady(cdb); } catch { ready = false; }
  cdb.close();
  if (ready) break;
  await new Promise((r) => setTimeout(r, 100));
}
assert.equal(ready, true, '서버 기동 후 서랍 백필이 완료된다');

try {
  /* ---- 보안 응답 헤더 ---- */
  const hHttps = await fetch(`${base}/`, { headers: { 'x-forwarded-proto': 'https' } });
  assert.equal(hHttps.status, 200, 'home 200');
  await hHttps.text();
  assert.equal(hHttps.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains', 'HSTS (HTTPS 프록시)');
  assert.equal(hHttps.headers.get('x-frame-options'), 'SAMEORIGIN', 'X-Frame-Options');
  assert.equal(hHttps.headers.get('x-content-type-options'), 'nosniff', 'X-Content-Type-Options');
  assert.equal(hHttps.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', 'Referrer-Policy');
  const csp = hHttps.headers.get('content-security-policy') || '';
  assert.ok(csp.includes("frame-ancestors 'self'") && csp.includes("object-src 'none'") && csp.includes("base-uri 'self'"), '최소 CSP 3지시어');
  assert.ok(!/script-src|style-src|default-src|img-src|frame-src/.test(csp), 'CSP 가 인라인 스크립트·유튜브 iframe·AdSense·이미지를 막는 지시어를 넣지 않는다');
  const hHttp = await fetch(`${base}/api/health`);
  await hHttp.text();
  assert.equal(hHttp.headers.get('strict-transport-security'), null, 'HTTP(비프록시)에는 HSTS 미전송');
  assert.equal(hHttp.headers.get('x-frame-options'), 'SAMEORIGIN', '헬스 응답에도 보안 헤더');
  const loginPageRes = await fetch(`${base}/admin/login`, { headers: { 'x-forwarded-proto': 'https' } });
  await loginPageRes.text();
  assert.equal(loginPageRes.status, 200, '/admin/login 200');
  assert.ok(loginPageRes.headers.get('content-security-policy')?.includes("frame-ancestors 'self'"), '/admin/login 에도 CSP');
  assert.equal(loginPageRes.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains', '/admin/login HSTS');
  const assetRes = await fetch(`${base}/assets/style.css?v=85`, { headers: { 'x-forwarded-proto': 'https' } });
  await assetRes.text();
  assert.equal(assetRes.headers.get('x-content-type-options'), 'nosniff', '정적 자산에도 nosniff');
  assert.equal(assetRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', '정적 자산에도 Referrer-Policy');
  const nfRes = await fetch(`${base}/no-such-page-xyz`, { headers: { 'x-forwarded-proto': 'https' } });
  await nfRes.text();
  assert.equal(nfRes.status, 404, '404 응답');
  assert.equal(nfRes.headers.get('x-frame-options'), 'SAMEORIGIN', '404 오류 페이지에도 보안 헤더');

  /* ---- 로그인: SameSite=Strict · 빈 Origin 방어 · 잠금 ---- */
  const form = (u, p) => new URLSearchParams({ username: u, password: p });
  const ipA = '203.0.113.10', ipB = '203.0.113.20', ipC = '203.0.113.30', ipD = '203.0.113.40';
  // 빈 Origin · cross-site · 다른 Origin → 403
  for (const [label, headers] of [
    ['빈 Origin', { origin: '' }],
    ['다른 Origin', { origin: 'https://evil.example' }],
    ['Origin: null', { origin: 'null' }],
    ['Sec-Fetch-Site: cross-site', { 'sec-fetch-site': 'cross-site' }],
  ]) {
    const r = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipA, ...headers }, body: form('admin', ADMIN_PW), redirect: 'manual' });
    assert.equal(r.status, 403, `${label} 로그인 POST 거부`);
    await r.text();
  }
  // 정상 로그인(같은 Origin) → 302 + SameSite=Strict 쿠키
  const okLogin = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipA, origin: base }, body: form('admin', ADMIN_PW), redirect: 'manual' });
  assert.equal(okLogin.status, 302, '정상 로그인 302');
  const setCookie = okLogin.headers.get('set-cookie') || '';
  assert.ok(/ns_sid=/.test(setCookie) && /SameSite=Strict/i.test(setCookie) && /HttpOnly/i.test(setCookie), '세션 쿠키 SameSite=Strict · HttpOnly');
  const sessionCookie = setCookie.split(';')[0];
  // 로그인 성공 뒤에는 그 IP·계정의 실패 기록이 초기화되어 있어야 한다(1회 실패는 401).
  { const r0 = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipA }, body: form('admin', 'wrong-after-success'), redirect: 'manual' }); await r0.text(); assert.equal(r0.status, 401, '성공한 IP·계정은 실패 0에서 다시 시작'); }
  // 기존 세션은 잠금과 무관하게 계속 동작(잠금 전에 만든 세션)
  const adminRes = await fetch(`${base}/admin`, { headers: { cookie: sessionCookie } });
  await adminRes.text();
  assert.equal(adminRes.status, 200, '기존 세션으로 /admin 200');

  // 무차별 대입 — ipB 로 admin 5회 연속 실패 → 5번째 429 잠금
  let lastFail;
  for (let i = 1; i <= LOGIN_MAX_FAILS; i += 1) {
    lastFail = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipB }, body: form('admin', 'wrong-' + i), redirect: 'manual' });
    await lastFail.text();
    if (i < LOGIN_MAX_FAILS) assert.equal(lastFail.status, 401, `${i}회 실패는 401`);
  }
  assert.equal(lastFail.status, 429, `5회 연속 실패는 429 잠금 (실제 ${lastFail.status})`);
  assert.ok(Number(lastFail.headers.get('retry-after')) > 0, '잠금 응답에 Retry-After');
  // 잠긴 동안 올바른 비밀번호도 429
  const lockedTry = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipB }, body: form('admin', ADMIN_PW), redirect: 'manual' });
  const lockedBody = await lockedTry.text();
  assert.equal(lockedTry.status, 429, '잠긴 IP+계정은 올바른 비밀번호도 429');
  assert.ok(lockedBody.includes('15분'), '잠금 안내 한국어 표시');
  // 다른 IP 는 정상 로그인 가능
  const otherIp = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipC }, body: form('admin', ADMIN_PW), redirect: 'manual' });
  assert.equal(otherIp.status, 302, '다른 IP 는 정상 로그인');
  assert.ok(/SameSite=Strict/i.test(otherIp.headers.get('set-cookie') || ''), '같은 쿠키 속성');
  // 잠긴 IP 라도 기존 세션은 그대로 동작
  const adminStill = await fetch(`${base}/admin`, { headers: { cookie: sessionCookie, 'x-forwarded-for': ipB } });
  await adminStill.text();
  assert.equal(adminStill.status, 200, '잠금 중에도 기존 세션은 정상');
  // 성공 시 초기화 — ipD 로 3회 실패 후 성공, 다시 실패해도 잠기지 않음
  for (let i = 0; i < 3; i += 1) { const r = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipD }, body: form('admin', 'bad' + i), redirect: 'manual' }); await r.text(); assert.equal(r.status, 401, 'ipD 실패 401'); }
  const okD = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipD }, body: form('admin', ADMIN_PW), redirect: 'manual' });
  await okD.text();
  assert.equal(okD.status, 302, 'ipD 성공 후 초기화');
  const failAfterReset = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipD }, body: form('admin', 'bad-again'), redirect: 'manual' });
  await failAfterReset.text();
  assert.equal(failAfterReset.status, 401, '성공 뒤 다시 1회 실패는 401(잠금 아님)');
  // 로그아웃 쿠키도 SameSite=Strict 로 삭제
  const logoutRes = await fetch(`${base}/admin/logout`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: sessionCookie }, body: 'back=/' , redirect: 'manual' });
  await logoutRes.text();
  const clearCookie = logoutRes.headers.get('set-cookie') || '';
  assert.ok(/ns_sid=;/.test(clearCookie) && /SameSite=Strict/i.test(clearCookie) && /Max-Age=0/i.test(clearCookie), '로그아웃 쿠키 Max-Age=0 + SameSite=Strict');

  /* ---- API 토큰(Bearer/X-API-Key) 요청은 SameSite Strict·Origin 검사에 영향 없음 ---- */
  const apiRes = await fetch(`${base}/api/onjo/reporters`, { headers: { 'x-api-key': 'v1514-fixture-key' } });
  assert.equal(apiRes.status, 200, 'X-API-Key API 요청 정상(쿠키 무관)');
  await apiRes.text();
  const apiBearer = await fetch(`${base}/api/onjo/reporters`, { headers: { authorization: 'Bearer v1514-fixture-key' } });
  assert.equal(apiBearer.status, 200, 'Bearer API 요청 정상');
  await apiBearer.text();

  /* ---- 공개 /signup · /report 레이트리밋 ---- */
  const ipS1 = '198.51.100.1', ipS2 = '198.51.100.2';
  const signupBody = (n) => new URLSearchParams({ username: `v1514user${n}`, display_name: `시험독자${n}`, email: `u${n}@example.kr`, password: 'pass1234', password_confirm: 'pass1234' });
  for (let i = 1; i <= SIGNUP_RATE_LIMIT.max; i += 1) {
    const r = await fetch(`${base}/signup`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipS1 }, body: signupBody(i), redirect: 'manual' });
    const t = await r.text();
    assert.equal(r.status, 302, `가입 ${i}회 정상(302) — ${t.slice(0, 80)}`);
  }
  const signupBlocked = await fetch(`${base}/signup`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipS1 }, body: signupBody(99), redirect: 'manual' });
  const signupBlockedBody = await signupBlocked.text();
  assert.equal(signupBlocked.status, 429, '가입 6회째 429');
  assert.ok(Number(signupBlocked.headers.get('retry-after')) > 0, '가입 429 Retry-After');
  assert.ok(signupBlockedBody.includes('너무 많습니다'), '가입 429 한국어 안내');
  const signupOther = await fetch(`${base}/signup`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipS2 }, body: signupBody(50), redirect: 'manual' });
  assert.equal(signupOther.status, 302, '다른 IP 가입은 정상');
  await signupOther.text();

  const ipR1 = '198.51.100.3', ipR2 = '198.51.100.4';
  const reportBody = new URLSearchParams({ name: '홍길동', contact: '010-0000-0000', email: '', title: '제보', body: '' });
  for (let i = 1; i <= REPORT_RATE_LIMIT.max; i += 1) {
    const r = await fetch(`${base}/report`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipR1 }, body: reportBody, redirect: 'manual' });
    await r.text();
    assert.equal(r.status, 400, `제보 시도 ${i}/10 은 유효성 오류 400`);
  }
  const repBlocked = await fetch(`${base}/report`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipR1 }, body: reportBody, redirect: 'manual' });
  const repBlockedBody = await repBlocked.text();
  assert.equal(repBlocked.status, 429, '제보 11회째 429');
  assert.ok(Number(repBlocked.headers.get('retry-after')) > 0, '제보 429 Retry-After');
  assert.ok(repBlockedBody.includes('너무 많습니다'), '제보 429 한국어 안내');
  const repOther = await fetch(`${base}/report`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ipR2 }, body: reportBody, redirect: 'manual' });
  await repOther.text();
  assert.equal(repOther.status, 400, '다른 IP 제보는 정상 경로(유효성 400)');

  /* ---- 영상판 고속화: X-Media-Cache MISS → HIT · 건수 정확 · 내용 동일 ---- */
  const fetchVideo = async (q = '') => { const r = await fetch(`${base}/category/video${q}`); return { status: r.status, cache: r.headers.get('x-media-cache'), html: await r.text() }; };
  const v1 = await fetchVideo();
  assert.equal(v1.status, 200, '/category/video 200');
  assert.ok(v1.cache === 'MISS' || v1.cache === 'HIT', `X-Media-Cache 헤더 존재 (${v1.cache})`);
  const v2 = await fetchVideo();
  assert.equal(v2.cache, 'HIT', '두 번째 요청은 캐시 히트');
  assert.equal(v2.html, v1.html, '캐시 히트 HTML == 처음 HTML');
  const v3 = await fetchVideo();
  assert.equal(v3.cache, 'HIT', '세 번째도 히트');
  assert.equal(v3.html, v1.html, 'HTML 동일');
  // 탭 건수 배지 — 서랍 카운터가 기존 SQL 집계와 같아야 한다
  assert.ok(v1.html.includes('굿뉴스TV') || v1.html.includes('vt-'), '영상판 렌더');
  assert.ok((v1.html.match(/data-video-card/g) || []).length > 0, '롱폼 카드 렌더');
  assert.ok((v1.html.match(/data-shorts-card/g) || []).length > 0, '쇼츠 카드 렌더');
  assert.ok(v1.html.includes('v1514 쇼츠 1 #shorts') || v1.html.includes('v1514 쇼츠 6 #shorts'), '쇼츠 기사 노출');
  const cardIds = [...v1.html.matchAll(/data-(?:video-card|shorts-card)[\s\S]{0,160}?data-article-id="(\d+)"/g)].map((m) => Number(m[1]));
  assert.ok(cardIds.length > 0, '영상 카드에 data-article-id');
  assert.ok(cardIds.every((id) => id >= 100), '영상판 카드에는 일반 기사(11~15)가 안 나온다');
  // wide 탭 · shorts 탭 · 2쪽
  const vWide = await fetchVideo('?type=wide');
  const vShorts = await fetchVideo('?type=shorts');
  const vPage2 = await fetchVideo('?type=wide&page=2');
  for (const v of [vWide, vShorts, vPage2]) { assert.equal(v.status, 200, '탭 200'); assert.equal(v.cache, 'HIT', '탭 요청도 캐시 히트'); }
  assert.ok((vWide.html.match(/data-video-card/g) || []).length >= 1 && !vWide.html.includes('data-shorts-card'), 'wide 탭: 롱폼만');
  assert.ok((vShorts.html.match(/data-shorts-card/g) || []).length >= 1 && !vShorts.html.includes('data-video-card'), 'shorts 탭: 쇼츠만');
  assert.ok(vPage2.html.includes('pag') || vPage2.html.includes('page=2') || vPage2.status === 200, '2쪽 200');
  assert.ok(!/TypeError|ReferenceError/.test(childLog), '서버 오류 없음: ' + childLog.slice(-300));
  // 광고·영상 iframe 관련 기존 마크업 유지 확인 (CSP 가 막지 않는 최소 지시어)
  assert.ok(!csp.includes('frame-src') && !csp.includes('script-src'), 'CSP 는 유튜브 iframe·AdSense 스크립트를 막지 않는다');
} finally {
  try { child.kill('SIGTERM'); } catch { /* ignore */ }
  await new Promise((res) => { if (child.exitCode != null) return res(); child.once('exit', res); setTimeout(res, 2000); });
  fs.rmSync(tmp, { recursive: true, force: true });
}

function loginLockStatusUnused() { return null; }
console.log('PASS: v15.14 영상·포토 전용 서랍(트리거·배치 백필) + 개수 카운터 + 인메모리 캐시(TTL 60초·쓰기 즉시 무효화·X-Media-Cache HIT/MISS) + 보안 패치 5종(로그인 잠금·보안 헤더 4종+CSP·가입/제보 레이트리밋·SameSite=Strict·빈 Origin 방어)');
