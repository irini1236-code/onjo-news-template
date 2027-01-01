// v14.99: 🔴 LIVE 생중계 배너 + 16:9 실시간 영상 창 + 자동 OFF 안전장치(타이머 · 유튜브 종료 감지)
//   ① parseLiveUrl — @handle/live · watch?v= · youtu.be/ · live/ID · channel/UC…/live 만 안전 허용(다른 호스트·javascript:·data:·조작 ID 차단)
//   ② liveEmbedUrl — 개별 영상 embed/ID · @handle/live + channel_id → embed/live_stream?channel=CHANNEL_ID
//   ③ isLiveActive / liveView — live_enabled='1' AND 주소 유효 AND (타이머 '0' OR now < 시작+시간) · 만료 시 자동 숨김(HTML 0바이트)
//   ④ parseLiveProbe / triggerLiveEndedCheck — isLiveNow:true → 유지, isLiveNow:false · status OK+endTimestamp → 자동 OFF, 실패·불명확 → 유지
//   ⑤ live_enabled='0' 이면 유튜브 요청 0건(평상시 0ms)
//   ⑥ POST /admin/api/live — 비로그인 401 · 일반독자/기자 403 · CSRF · 관리자/본사 ON/OFF/save · 홈 캐시 즉시 무효화
//   ⑦ 홈 — 4스킨(A·B·C·D) 모두 헤더·티커 아래·히어로 위에 노출 · OFF/만료 시 흔적 0 · 접기(세션 기억) · XSS 차단
//   ⑧ GET /api/live/status — 공개 상태 API · 종료 감지 트리거 · 꺼져 있으면 유튜브 요청 0건
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, setSetting, getAllSettings } from '../src/db.mjs';
import { hashPassword, SESSION_COOKIE } from '../src/auth.mjs';
import {
  parseLiveUrl, liveEmbedUrl, isLiveActive, liveView, liveTitleOf, liveAutoOffAtMs, liveHomeCacheTtlMs,
  normalizeLiveAutoOffHours, liveChannelIdOf, parseLiveProbe, triggerLiveEndedCheck, resetLiveProbeState, liveProbeUrl,
} from '../src/live.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const CH = 'UCtestchannel0000000001'; // 시험용 채널 ID(UC + 20~30자)

/* ============================================================
 * 1) 주소 정규화 · XSS/악성 URL 차단
 * ============================================================ */
const h = parseLiveUrl('https://www.youtube.com/@irini1236/live');
assert.equal(h.ok, true); assert.equal(h.kind, 'handle'); assert.equal(h.handle, 'irini1236');
assert.equal(h.watchUrl, 'https://www.youtube.com/@irini1236/live');
assert.equal(parseLiveUrl('https://www.youtube.com/@sisapick/live').handle, 'sisapick');
assert.equal(parseLiveUrl('https://www.youtube.com/@sisapick').watchUrl, 'https://www.youtube.com/@sisapick/live', '/@handle 도 /live 로 정규화');
assert.equal(parseLiveUrl('https://m.youtube.com/@sisapick/live').ok, true);
assert.equal(parseLiveUrl('https://www.youtube.com/channel/' + CH + '/live').kind, 'channel');
assert.equal(parseLiveUrl('https://www.youtube.com/channel/' + CH + '/live').channelId, CH);

const w = parseLiveUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30s');
assert.equal(w.ok, true); assert.equal(w.kind, 'video'); assert.equal(w.videoId, 'dQw4w9WgXcQ');
assert.equal(w.embedUrl, 'https://www.youtube.com/embed/dQw4w9WgXcQ');
assert.equal(parseLiveUrl('https://youtu.be/dQw4w9WgXcQ').embedUrl, 'https://www.youtube.com/embed/dQw4w9WgXcQ');
assert.equal(parseLiveUrl('https://www.youtube.com/live/dQw4w9WgXcQ').videoId, 'dQw4w9WgXcQ');
assert.equal(parseLiveUrl('https://www.youtube.com/embed/dQw4w9WgXcQ').videoId, 'dQw4w9WgXcQ');

for (const bad of [
  'javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'https://evil.example/watch?v=dQw4w9WgXcQ',
  'https://www.youtube.com.evil.example/@irini1236/live', 'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/@x/',
  'https://www.youtube.com/channel/UCbad/live', 'https://www.youtube.com/watch?v=<script>', 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
  'ftp://www.youtube.com/watch?v=dQw4w9WgXcQ', '', '   ', 'https://www.youtube.com/@irini1236/videos',
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ"><script>alert(1)</script>', 'https://www.youtube.com/@a b/live',
]) {
  assert.equal(parseLiveUrl(bad).ok, false, '차단되어야 함: ' + bad);
}

// @handle/live + channel_id → embed/live_stream?channel=CHANNEL_ID · 개별 영상 → embed/ID
assert.equal(liveEmbedUrl({ live_url: 'https://www.youtube.com/@irini1236/live', live_channel_id: CH }), `https://www.youtube.com/embed/live_stream?channel=${CH}`);
assert.equal(liveEmbedUrl({ live_url: 'https://www.youtube.com/@irini1236/live', live_channel_id: 'javascript:alert(1)' }), '', '잘못된 channel_id 는 임베드 0');
assert.equal(liveEmbedUrl({ live_url: 'https://www.youtube.com/channel/' + CH + '/live' }), `https://www.youtube.com/embed/live_stream?channel=${CH}`);
assert.equal(liveEmbedUrl({ live_url: 'https://youtu.be/dQw4w9WgXcQ' }), 'https://www.youtube.com/embed/dQw4w9WgXcQ');
assert.equal(liveChannelIdOf({ live_url: 'https://www.youtube.com/channel/' + CH + '/live', live_channel_id: 'UCother000000000000000001' }), CH, 'URL 의 channel ID 우선');

/* ============================================================
 * 2) 자동 OFF 타이머 — isLiveActive / liveView / 만료
 * ============================================================ */
const T0 = Date.parse('2027-01-01T06:00:00.000Z'); // 15:00 KST
const baseOn = {
  live_enabled: '1', live_url: 'https://www.youtube.com/@irini1236/live', live_channel_id: CH,
  live_title: '', live_started_at: new Date(T0).toISOString(), live_auto_off_hours: '2',
};
assert.equal(isLiveActive(baseOn, T0 + 3600_000), true, '1시간 뒤 아직 방송 중');
assert.equal(isLiveActive(baseOn, T0 + 2 * 3600_000 - 1), true, '2시간 - 1ms');
assert.equal(isLiveActive(baseOn, T0 + 2 * 3600_000), false, '2시간 지나면 즉시 자동 숨김(크론 없이)');
assert.equal(isLiveActive(baseOn, T0 + 5 * 3600_000), false);
assert.equal(isLiveActive({ ...baseOn, live_auto_off_hours: '1' }, T0 + 3600_000), false, '1시간 타이머');
assert.equal(isLiveActive({ ...baseOn, live_auto_off_hours: '3' }, T0 + 2 * 3600_000 + 1000), true, '3시간 타이머');
assert.equal(isLiveActive({ ...baseOn, live_auto_off_hours: '0' }, T0 + 100 * 3600_000), true, "'0' = 타이머 사용 안 함");
assert.equal(isLiveActive({ ...baseOn, live_enabled: '0' }, T0 + 1000), false, "live_enabled!=='1' 이면 꺼짐");
assert.equal(isLiveActive({ ...baseOn, live_url: 'javascript:alert(1)' }, T0 + 1000), false, '주소가 유효하지 않으면 꺼짐');
assert.equal(isLiveActive({ ...baseOn, live_started_at: '' }, T0 + 1000), false, '시작 시각이 없으면 안전하게 숨김');
assert.equal(normalizeLiveAutoOffHours(undefined), '2'); assert.equal(normalizeLiveAutoOffHours('9'), '2');
assert.equal(normalizeLiveAutoOffHours('1'), '1'); assert.equal(normalizeLiveAutoOffHours('0'), '0');

const lv = liveView(baseOn, T0 + 1000);
assert.equal(lv.title, '현장 생중계', '제목 비우면 현장 생중계');
assert.equal(lv.embedUrl, `https://www.youtube.com/embed/live_stream?channel=${CH}`);
assert.equal(lv.autoOffLabel, '17:00', '자동 종료 17:00 (KST)');
assert.equal(lv.watchUrl, 'https://www.youtube.com/@irini1236/live');
assert.equal(liveView(baseOn, T0 + 2 * 3600_000), null, '만료 → null');
assert.equal(liveTitleOf({ ...baseOn, live_title: '  세종시의회\n현장  ' }), '세종시의회 현장', '제목 1줄 정리');
assert.equal(liveTitleOf({ ...baseOn, live_title: '<script>alert(1)</script>' }).includes('\n'), false);
assert.equal(liveHomeCacheTtlMs(baseOn, T0 + 2 * 3600_000 - 5000), 5000, '만료 5초 전이면 홈 캐시 TTL 도 5초');
assert.equal(liveHomeCacheTtlMs(baseOn, T0 + 1000), 60_000, '최대 60초');
assert.equal(liveHomeCacheTtlMs({ ...baseOn, live_enabled: '0' }, T0), 0, '꺼짐 → 기본 TTL');
assert.equal(liveAutoOffAtMs(baseOn), T0 + 2 * 3600_000);

/* ============================================================
 * 3) 유튜브 종료 감지 파서 · 상태 머신 (가짜 fetch — 실제 요청 0건)
 * ============================================================ */
assert.equal(parseLiveProbe('xx "isLiveNow":true yy').state, 'live');
assert.equal(parseLiveProbe('xx "isLive":true yy').state, 'live');
assert.equal(parseLiveProbe('xx "isLiveNow":false "endTimestamp":"2027-01-01T07:00:00Z" yy').state, 'ended');
assert.equal(parseLiveProbe('{"status":"OK","liveBroadcastDetails":{"endTimestamp":"2027-01-01T07:00:00Z"}}').state, 'ended');
assert.equal(parseLiveProbe('<html>채널 홈 — 아무 표시 없음</html>').state, 'unknown');
assert.equal(parseLiveProbe('').state, 'unknown');
assert.equal(parseLiveProbe('"videoDetails":{"videoId":"abcDEF12345"} "isLiveNow":true').videoId, 'abcDEF12345');
assert.equal(parseLiveProbe('"isLiveNow":true "isLiveNow":false').state, 'live', 'live 신호가 있으면 종료로 보지 않는다(거짓 종료 방지)');

// 메모리 DB 로 종료 감지 상태 머신 검증
{
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const onSettings = { ...baseOn, live_started_at: new Date(Date.now() - 10 * 60_000).toISOString() };
  setSetting(db, 'live_enabled', '1'); setSetting(db, 'live_started_at', onSettings.live_started_at);
  setSetting(db, 'live_url', onSettings.live_url); setSetting(db, 'live_auto_off_hours', '2');

  const calls = [];
  const fake = (html, status = 200) => async (url) => { calls.push(url); return { ok: status === 200, status, url, text: async () => html }; };

  resetLiveProbeState('unit');
  // (a) live → 유지 · 영상 ID 기억
  let r = triggerLiveEndedCheck({ db, settings: onSettings, tenantSlug: 'unit', now: Date.now(), fetchImpl: fake('"videoDetails":{"videoId":"abcDEF12345"} "isLiveNow":true') });
  assert.equal(r.triggered, true);
  await r.promise;
  assert.equal(calls.length, 1); assert.match(calls[0], /\/channel\/UCtestchannel0000000001\/live$/, '채널 /live 확인');
  assert.equal(db.prepare("SELECT value FROM settings WHERE key='live_enabled'").get().value, '1', 'live → 유지');
  assert.equal(triggerLiveEndedCheck({ db, settings: onSettings, tenantSlug: 'unit', now: Date.now(), fetchImpl: fake('x') }).reason, 'cached', '60초 캐시 — 두 번째 요청 0건');

  // (b) 캐시 만료(now + 61초) 후 ended → 자동 OFF · 영상 ID 로 watch?v= 확인
  calls.length = 0;
  const later = Date.now() + 61_000;
  r = triggerLiveEndedCheck({ db, settings: onSettings, tenantSlug: 'unit', now: later, fetchImpl: fake('"isLiveNow":false "endTimestamp":"2027-01-01T07:00:00Z"') });
  assert.equal(r.triggered, true);
  await r.promise;
  assert.match(calls[0], /\/watch\?v=abcDEF12345$/, '기억한 라이브 영상으로 종료 확인');
  assert.equal(db.prepare("SELECT value FROM settings WHERE key='live_enabled'").get().value, '0', '명확한 종료 → live_enabled 0');

  // (c) 꺼진 상태에서는 요청 0건
  calls.length = 0;
  r = triggerLiveEndedCheck({ db, settings: { ...onSettings, live_enabled: '0' }, tenantSlug: 'unit', now: later + 61_000, fetchImpl: fake('x') });
  assert.equal(r.triggered, false); assert.equal(r.reason, 'off'); assert.equal(calls.length, 0);

  // (d) 실패 · 불명확 → 아무것도 바꾸지 않는다(기존 타이머 기준 유지)
  resetLiveProbeState('unit2');
  setSetting(db, 'live_enabled', '1'); setSetting(db, 'live_started_at', onSettings.live_started_at);
  r = triggerLiveEndedCheck({ db, settings: onSettings, tenantSlug: 'unit2', now: Date.now(), fetchImpl: async () => { throw new Error('network down'); } });
  await r.promise;
  assert.equal(db.prepare("SELECT value FROM settings WHERE key='live_enabled'").get().value, '1', '네트워크 오류 → 유지');
  resetLiveProbeState('unit2');
  r = triggerLiveEndedCheck({ db, settings: onSettings, tenantSlug: 'unit2', now: Date.now(), fetchImpl: fake('<html>channel home</html>') });
  await r.promise;
  assert.equal(db.prepare("SELECT value FROM settings WHERE key='live_enabled'").get().value, '1', '불명확(신호 없음) → 유지');
  resetLiveProbeState('unit2');
  r = triggerLiveEndedCheck({ db, settings: onSettings, tenantSlug: 'unit2', now: Date.now(), fetchImpl: fake('err', 500) });
  await r.promise;
  assert.equal(db.prepare("SELECT value FROM settings WHERE key='live_enabled'").get().value, '1', 'HTTP 500 → 유지');

  // (e) ON 직후 유예(60초) — 방송 시작 순간의 오판 방지: 요청 자체를 하지 않는다
  calls.length = 0;
  resetLiveProbeState('unit3');
  r = triggerLiveEndedCheck({ db, settings: { ...onSettings, live_started_at: new Date().toISOString() }, tenantSlug: 'unit3', now: Date.now(), fetchImpl: fake('x') });
  assert.equal(r.triggered, false); assert.equal(r.reason, 'grace'); assert.equal(calls.length, 0);
  // (f) 타이머 만료 → 요청 0건
  r = triggerLiveEndedCheck({ db, settings: { ...onSettings, live_started_at: new Date(Date.now() - 3 * 3600_000).toISOString() }, tenantSlug: 'unit3', now: Date.now(), fetchImpl: fake('x') });
  assert.equal(r.triggered, false); assert.equal(r.reason, 'inactive'); assert.equal(calls.length, 0);

  assert.match(liveProbeUrl(onSettings), /\/channel\/UCtestchannel0000000001\/live$/);
  assert.match(liveProbeUrl({ live_url: 'https://youtu.be/dQw4w9WgXcQ' }), /\/watch\?v=dQw4w9WgXcQ$/);
  assert.match(liveProbeUrl({ live_url: 'https://www.youtube.com/@someone/live' }), /\/@someone\/live$/);
  db.close();
}

/* ============================================================
 * 4) 소스 가드레일 — 관리자 카드 · 홈 카드 · CSS · 라우트
 * ============================================================ */
const adminViewSrc = read('src/views/admin.mjs');
assert.ok(adminViewSrc.includes('🔴 LIVE 생중계') && adminViewSrc.includes('export function liveSettingsCard'), '관리자 LIVE 카드');
assert.ok(adminViewSrc.includes('data-live-card') && adminViewSrc.includes('/admin/api/live') && adminViewSrc.includes('name="live_url"') && adminViewSrc.includes('name="live_title"') && adminViewSrc.includes('name="live_auto_off_hours"'), '카드 입력·폼');
assert.ok(adminViewSrc.includes('[🔴 LIVE ON]') || adminViewSrc.includes('🔴 LIVE ON') && adminViewSrc.includes('LIVE OFF'), 'ON/OFF 버튼 라벨');
assert.ok(adminViewSrc.includes('유튜브에서 바로 열기'), '확인 링크');
assert.ok(adminViewSrc.includes('admin.css?v=37'), 'admin.css 캐시 버스터 37');

const homeSrc = read('src/views/home.mjs');
assert.ok(homeSrc.includes('export function liveBannerHtml') && homeSrc.includes('data-live-banner'), '홈 생중계 카드');
assert.ok(homeSrc.includes('접기 ✕') && homeSrc.includes('보기 ▸') && homeSrc.includes("onjo_live_collapsed") && homeSrc.includes('sessionStorage'), '접기 · 슬림 띠 · 세션 기억');
assert.ok(homeSrc.includes('/api/live/status'), '홈 자동 숨김 폴링');
assert.ok(homeSrc.includes('liveBannerHtml(settings, { wide: true })') && homeSrc.includes('liveBannerHtml(settings)'), '4스킨 공통 삽입');
assert.ok(homeSrc.includes('유튜브에서 보기 ↗'), '유튜브에서 보기 링크');
assert.equal((homeSrc.match(/\$\{liveBannerHtml\(settings/g) || []).length, 4, '4개 스킨 모두에 삽입');

const styleCss = read('src/public/style.css');
assert.ok(styleCss.includes('.live-banner') && styleCss.includes('.live-frame') && styleCss.includes('aspect-ratio: 16 / 9'), '16:9 반응형');
assert.ok(styleCss.includes('max-width: 760px'), 'PC 최대 760px 컴팩트');
assert.ok(styleCss.includes('.live-banner.is-collapsed .live-card { display: none; }') && styleCss.includes('.live-banner.is-collapsed .live-bar'), '접힘 상태');
assert.ok(styleCss.includes('@media (max-width: 680px)') && styleCss.includes('.live-banner { max-width: none; }'), '모바일 ≤680px');
const adminCss = read('src/public/admin.css');
assert.ok(adminCss.includes('.live-btn') && adminCss.includes('.live-btn-on') && adminCss.includes('.live-btn-off') && adminCss.includes('.live-state.is-on'), '관리자 카드 스타일');
assert.ok(adminCss.includes('min-height: 76px') && adminCss.includes('font-size: 25px'), '모바일 큰 버튼');
const layoutSrc = read('src/views/layout.mjs');
assert.ok(layoutSrc.includes('/assets/style.css?v=73'), 'style.css?v=73');
const dbSrc = read('src/db.mjs');
for (const k of ['live_enabled', 'live_url', 'live_title', 'live_started_at', 'live_auto_off_hours', 'live_channel_id']) assert.ok(dbSrc.includes(k + ':'), 'DEFAULT_SETTINGS ' + k);
const serverSrc = read('server.mjs');
assert.ok(serverSrc.includes("decoded === '/api/live/status'") && serverSrc.includes('api.liveStatus(ctx, res)'), '/api/live/status 라우트');
assert.ok(serverSrc.includes("decoded === '/admin/api/live'") && serverSrc.includes('admin.liveApi(ctx)'), 'POST /admin/api/live 라우트');
assert.ok(serverSrc.includes("if (decoded === '/admin/api/live') return sendJson(res, 401"), '비로그인 401 JSON');
assert.ok(serverSrc.includes("if (decoded === '/admin/api/live') return sendJson(res, 403"), '일반독자·기자 403 JSON');
assert.ok(serverSrc.includes('\\/body-image|\\/live)'), '관리자 화이트리스트에 /admin/api/live');
const readerSrc = read('src/routes/reader.mjs');
assert.ok(readerSrc.includes('triggerLiveEndedCheck') && readerSrc.includes('liveHomeCacheTtlMs(ctx.settings)'), '홈 렌더에서 종료 감지·TTL 보정');

/* ============================================================
 * 5) 실제 서버 E2E — 권한 · ON/OFF · 4스킨 · 만료 · 종료 감지(가짜 유튜브)
 * ============================================================ */
const freePort = await new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1499-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: 'v1499 시험 언론사' }],
}));

const realNow = new Date().toISOString();
const PW = 'pw-test-1499';
{
  const sdb = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(sdb);
  setSetting(sdb, 'site_name', 'v1499 시험 언론사');
  setSetting(sdb, 'api_key', 'fixture-v1499-key');
  setSetting(sdb, 'live_auto_off_hours', '2');
  sdb.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)').run('news', '뉴스', 1, null, realNow);
  sdb.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)').run('politics', '정치', 2, null, realNow);
  const insUser = sdb.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)');
  insUser.run('v1499admin', hashPassword(PW), '관리자', 'admin@fixture.test', 'admin', realNow);
  insUser.run('v1499rep', hashPassword(PW), '기자', 'rep@fixture.test', 'reporter', realNow);
  insUser.run('v1499reader', hashPassword(PW), '독자', 'reader@fixture.test', 'reader', realNow);
  const insArt = sdb.prepare(`INSERT INTO articles (title, subtitle, body, status, category_id, published_at, created_at, updated_at, source) VALUES (?,?,?,?,?,?,?,?, 'admin')`);
  for (let i = 0; i < 4; i += 1) insArt.run(`v1499 생중계 시험 기사 ${i + 1}`, '', '<p>본문입니다.</p>', 'published', 1, realNow, realNow, realNow);
  sdb.close();
}

// 가짜 유튜브 서버 — ONJO_LIVE_PROBE_BASE 로 가리켜 종료 감지를 E2E 로 검증한다.
let ytMode = 'live'; // live | ended | unknown | error
let ytHits = [];
const ytServer = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  ytHits.push(u.pathname + u.search);
  if (u.pathname.startsWith('/@')) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<html><script>var x={"externalId":"' + CH + '"};</script>@testhandle</html>');
    return;
  }
  if (ytMode === 'error') { res.writeHead(500); res.end('err'); return; }
  if (ytMode === 'live') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<html>"videoDetails":{"videoId":"LIVEVID001"} "isLiveNow":true</html>');
    return;
  }
  if (ytMode === 'ended') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<html>"isLiveNow":false "status":"OK" "endTimestamp":"2027-01-01T07:00:00Z"</html>');
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end('<html>channel home — no live signal</html>');
});
await new Promise((r) => ytServer.listen(0, '127.0.0.1', r));
const ytBase = `http://127.0.0.1:${ytServer.address().port}`;

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const childEnv = {
  ...process.env, DATA_DIR: dataDir, TENANT: '', PORT: String(freePort), HOST: '127.0.0.1',
  ONJO_WARM_HOME: '0', NODE_NO_WARNINGS: '1', ONJO_LIVE_PROBE_BASE: ytBase,
};
delete childEnv.ONJO_HQ_BOOTSTRAP_TENANT;
delete childEnv.R2_ENDPOINT; delete childEnv.R2_BUCKET; delete childEnv.R2_ACCESS_KEY_ID; delete childEnv.R2_SECRET_ACCESS_KEY; delete childEnv.R2_PUBLIC_BASE_URL; delete childEnv.R2_KEY_PREFIX;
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

const dbPath = path.join(tenantDir, 'site.db');
const setDb = (key, value) => { const d = new DatabaseSync(dbPath); d.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value)); d.close(); };
const getDb = (key, dflt = undefined) => { const d = new DatabaseSync(dbPath); const r = d.prepare('SELECT value FROM settings WHERE key=?').get(key); d.close(); return r ? r.value : dflt; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  async function login(username) {
    const lr = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username, password: PW }), redirect: 'manual' });
    assert.equal(lr.status, 302, 'login ' + username);
    const cookie = (lr.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie.startsWith(SESSION_COOKIE + '='), 'cookie');
    return { cookie, token: cookie.slice(SESSION_COOKIE.length + 1) };
  }
  const admin = await login('v1499admin');
  const rep = await login('v1499rep');
  const reader = await login('v1499reader');
  const API = `${base}/admin/api/live`;
  const postLive = (form, { cookie = '', csrf = '', accept = '*/*' } = {}) => fetch(API, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}), accept },
    body: new URLSearchParams(form), redirect: 'manual',
  });

  // (a) OFF 기본값 — 홈에 LIVE 흔적 0 · 상태 API live:false · 유튜브 요청 0건
  ytHits = [];
  let r = await fetch(`${base}/`);
  let home = await r.text();
  assert.equal(r.status, 200);
  assert.ok(!home.includes('live-banner') && !home.includes('live-wrap') && !home.includes('data-live') && !home.includes('/api/live/status'), 'OFF 홈 — LIVE 흔적 0바이트');
  assert.ok(home.includes('<main id="main" class="home home-classic">\n    <div class="container">\n      <section class="hero3"'), 'OFF 홈 — 기존 레이아웃 그대로(여백·줄바꿈 1px도 안 바뀜)');
  assert.ok(home.includes('/assets/style.css?v=73'), 'style.css?v=73');
  r = await fetch(`${base}/api/live/status`);
  let j = await r.json();
  assert.deepEqual(j, { ok: true, live: false }, 'OFF 상태 API');
  r = await fetch(`${base}/?nocache=1`); await r.text();
  await sleep(200);
  assert.equal(ytHits.length, 0, '꺼져 있으면 유튜브 요청 0건');

  // (b) 권한 — 비로그인 401 · 일반독자 403 · 기자 403 · CSRF 누락 403
  r = await postLive({ action: 'on', live_url: 'https://www.youtube.com/@irini1236/live' });
  assert.equal(r.status, 401, '비로그인 401'); j = await r.json(); assert.equal(j.ok, false);
  r = await postLive({ action: 'on', _csrf: reader.token }, { cookie: reader.cookie });
  assert.equal(r.status, 403, '일반독자 403'); j = await r.json(); assert.equal(j.ok, false);
  r = await postLive({ action: 'on', _csrf: rep.token }, { cookie: rep.cookie });
  assert.equal(r.status, 403, '기자 403'); j = await r.json(); assert.equal(j.ok, false);
  r = await postLive({ action: 'on', live_url: 'https://www.youtube.com/@irini1236/live' }, { cookie: admin.cookie });
  assert.equal(r.status, 403, 'CSRF 누락 403'); j = await r.json(); assert.equal(j.error, 'csrf');
  assert.equal(getDb('live_enabled', '0'), '0', '실패 요청은 상태를 바꾸지 않는다');

  // (c) 잘못된 주소(javascript: · 다른 호스트) → 400 · 켜지지 않음
  for (const bad of ['javascript:alert(1)', 'https://evil.example/@x/live', 'https://www.youtube.com/watch?v=<script>']) {
    r = await postLive({ action: 'on', live_url: bad, _csrf: admin.token }, { cookie: admin.cookie });
    assert.equal(r.status, 400, '잘못된 주소 400: ' + bad); j = await r.json(); assert.equal(j.error, 'invalid_url');
  }
  assert.equal(getDb('live_enabled', '0'), '0');

  // (d) @handle/live ON — 채널 ID 자동 확인(mock /@testhandle) · live_started_at 기록 · 홈 즉시 반영(캐시 무효화)
  r = await postLive({ action: 'on', live_url: 'https://www.youtube.com/@testhandle/live', live_title: '세종시의회 현장 생중계', live_auto_off_hours: '2', _csrf: admin.token }, { cookie: admin.cookie });
  assert.equal(r.status, 200, 'ON 200: ' + await r.clone().text().catch(() => '')); j = await r.json();
  assert.equal(j.ok, true); assert.equal(j.live, true); assert.equal(j.live_enabled, '1');
  assert.equal(j.live_channel_id, CH, '@handle → channel_id 자동 확인·저장');
  assert.match(j.startedAt, /^\d{4}-\d\d-\d\dT/); assert.match(j.autoOffLabel, /^\d\d:\d\d$/);
  assert.equal(j.live_url, 'https://www.youtube.com/@testhandle/live');
  assert.equal(getDb('live_channel_id'), CH);
  assert.ok(getDb('live_started_at'), 'live_started_at 서버 기록');
  assert.equal(getDb('live_enabled', '0'), '1');

  // 홈(캐시 무효화 확인 — 바로 요청해도 생중계 카드가 나와야 한다)
  r = await fetch(`${base}/`);
  home = await r.text();
  assert.ok(home.includes('data-live-banner') && home.includes('🔴 LIVE 생중계 중'), 'ON 홈 — LIVE 카드');
  assert.ok(home.includes('세종시의회 현장 생중계'), '방송 제목');
  assert.ok(home.includes(`https://www.youtube.com/embed/live_stream?channel=${CH}`), '@handle/live + channel_id → embed/live_stream');
  assert.ok(home.includes('유튜브에서 보기 ↗') && home.includes('https://www.youtube.com/@testhandle/live'), '유튜브에서 보기 링크');
  assert.ok(home.includes('접기 ✕') && home.includes('보기 ▸') && home.includes('class="live-bar"'), '접기 · 슬림 1줄 띠');
  assert.ok(home.includes('data-live-collapse') && home.includes('data-live-expand'), '접기/펼치기 버튼');
  assert.ok(home.includes("sessionStorage"), '접힘 상태 세션 기억');
  assert.ok(home.includes('자동 종료') && home.includes('자동으로 사라집니다'), '자동 종료 안내');
  assert.ok(home.indexOf('data-live-banner') < home.indexOf('hero3'), '헤더 아래 · 히어로 위');
  assert.ok(home.includes('/assets/style.css?v=73'));
  // 상태 API
  r = await fetch(`${base}/api/live/status`); j = await r.json();
  assert.equal(j.ok, true); assert.equal(j.live, true); assert.equal(j.title, '세종시의회 현장 생중계');
  assert.equal(j.embedUrl, `https://www.youtube.com/embed/live_stream?channel=${CH}`);
  assert.equal(j.watchUrl, 'https://www.youtube.com/@testhandle/live');

  // (e) ON 직후 유예(60초) — 유튜브 종료 감지 요청 없음(방송 시작 순간 오판 방지)
  ytHits = [];
  await fetch(`${base}/api/live/status`); await sleep(250);
  assert.equal(ytHits.length, 0, 'ON 직후 60초 유예 — 유튜브 요청 0건');

  // (f) 4개 스킨(A·B·C·D) 모두 노출 + 히어로 위
  const skins = [
    ['classic', ['hero3'], null],
    ['magazine', ['mag-roll'], null],
    ['briefing', ['brief-layout'], null],
    ['feed', ['home-modules', 'data-section="feed-hero"', 'class="feed-layout'], 'ticker-feed'],
  ];
  for (const [skin, heroMarks, afterMark] of skins) {
    setDb('site_type', skin);
    const hr = await fetch(`${base}/?skin=${skin}`);
    const h2 = await hr.text();
    assert.equal(hr.status, 200, skin + ' 200');
    assert.ok(h2.includes('data-live-banner'), skin + ' LIVE 카드 노출');
    assert.ok(h2.includes(`https://www.youtube.com/embed/live_stream?channel=${CH}`), skin + ' iframe');
    const heroPos = Math.min(...heroMarks.map((m) => { const i = h2.indexOf(m); return i < 0 ? Infinity : i; }));
    assert.ok(Number.isFinite(heroPos) && h2.indexOf('data-live-banner') < heroPos, skin + ' — 히어로 위');
    if (afterMark) assert.ok(h2.indexOf(afterMark) < h2.indexOf('data-live-banner'), skin + ' — 티커 아래');
    assert.ok(h2.includes('class="container live-wrap"') || h2.includes('class="container wide live-wrap"'), skin + ' 컨테이너');
  }
  setDb('site_type', 'classic');

  // (g) 종료 감지 — 명확한 '종료'만 자동 OFF · 실패/불명확은 유지
  const reOn = async () => {
    const rr = await postLive({ action: 'on', live_url: 'https://www.youtube.com/@testhandle/live', live_title: '세종시의회 현장 생중계', _csrf: admin.token }, { cookie: admin.cookie });
    assert.equal(rr.status, 200, '다시 ON 200');
    setDb('live_started_at', new Date(Date.now() - 10 * 60_000).toISOString()); // 유예 지남(시험용으로 10분 전으로)
  };
  const waitProbe = async (ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (getDb('live_enabled', '0') === '0') return true; await sleep(100); } return false; };

  // (g1) 불명확(신호 없음) → 유지
  await reOn(); ytMode = 'unknown'; ytHits = [];
  await fetch(`${base}/api/live/status`); await sleep(600);
  assert.ok(ytHits.some((x) => x.startsWith('/channel/')), '채널 /live 확인 요청');
  assert.equal(getDb('live_enabled', '0'), '1', '불명확 → 유지(타이머 기준)');
  // (g2) 오류(500) → 유지
  await reOn(); ytMode = 'error'; ytHits = [];
  await fetch(`${base}/api/live/status`); await sleep(600);
  assert.equal(getDb('live_enabled', '0'), '1', 'HTTP 500 → 유지');
  // (g3) live → 유지 · 영상 ID 기억
  await reOn(); ytMode = 'live'; ytHits = [];
  await fetch(`${base}/api/live/status`); await sleep(600);
  assert.equal(getDb('live_enabled', '0'), '1', 'isLiveNow:true → 유지');
  r = await fetch(`${base}/api/live/status`); j = await r.json(); assert.equal(j.live, true);
  // (g4) ended → 자동 OFF(≈1분 안) → 홈에서 즉시 사라짐 · 상태 API live:false
  await reOn(); ytMode = 'ended'; ytHits = [];
  r = await fetch(`${base}/api/live/status`); j = await r.json();
  assert.equal(j.live, true, '그 순간까지는 방송 중으로 응답');
  assert.equal(await waitProbe(4000), true, 'ended 확인 → live_enabled 0 자동');
  assert.ok(ytHits.some((x) => x.startsWith('/channel/') || x.startsWith('/watch?')), '유튜브 확인 요청');
  r = await fetch(`${base}/api/live/status`); j = await r.json();
  assert.deepEqual(j, { ok: true, live: false }, '자동 OFF 후 상태 API');
  r = await fetch(`${base}/?after=autooff`);
  home = await r.text();
  assert.ok(!home.includes('live-banner') && !home.includes('data-live'), '자동 OFF 후 홈 — LIVE 창 사라짐(흔적 0)');

  // (h) 일반 설정 저장(POST /admin/settings)은 LIVE 설정을 건드리지 않는다
  r = await fetch(`${base}/admin/settings`, { method: 'POST', headers: { cookie: admin.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: admin.token, site_name: 'v1499 시험 언론사', live_url: 'https://evil.example/x' }), redirect: 'manual' });
  assert.equal(r.status, 302);
  assert.equal(getDb('live_url'), 'https://www.youtube.com/@testhandle/live', 'settingsPost 는 live_url 을 바꾸지 않는다');

  // (i) 개별 영상 URL(youtu.be) ON + 제목 XSS 이스케이프 + auto_off_hours 1시간
  r = await postLive({ action: 'on', live_url: 'https://youtu.be/dQw4w9WgXcQ', live_title: '<script>alert(1)</script>현장', live_auto_off_hours: '1', live_channel_id: '', _csrf: admin.token }, { cookie: admin.cookie });
  assert.equal(r.status, 200); j = await r.json();
  assert.equal(j.live_url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtu.be → watch?v 정규화');
  assert.equal(j.live_auto_off_hours, '1');
  r = await fetch(`${base}/?yt=1`); home = await r.text();
  assert.ok(home.includes('https://www.youtube.com/embed/dQw4w9WgXcQ'), '개별 영상은 embed/ID');
  assert.ok(!home.includes('<script>alert(1)</script>'), '제목 XSS 차단');
  assert.ok(home.includes('&lt;script&gt;alert(1)&lt;/script&gt;현장'), '제목 HTML 이스케이프');
  assert.ok(!home.includes('live_stream?channel='), '개별 영상일 때 live_stream 임베드 없음');

  // (j) 타이머 만료(1시간) → 홈에서 자동 숨김(크론 없이)
  setDb('live_started_at', new Date(Date.now() - 3600_000 - 1000).toISOString());
  r = await fetch(`${base}/?expired=1`); home = await r.text();
  assert.ok(!home.includes('live-banner') && !home.includes('youtube.com/embed'), '타이머 만료 → 홈에서 즉시 숨김');
  r = await fetch(`${base}/api/live/status`); j = await r.json();
  assert.deepEqual(j, { ok: true, live: false }, '만료 후 상태 API');
  // 관리자 카드: 만료 상태 배지
  r = await fetch(`${base}/admin/settings`, { headers: { cookie: admin.cookie } });
  let admHtml = await r.text();
  assert.equal(r.status, 200);
  assert.ok(admHtml.includes('🔴 LIVE 생중계') && admHtml.includes('data-live-card') && admHtml.includes('live-btn-on') && admHtml.includes('🔴 LIVE ON'), '관리자 카드 · ON 버튼');
  assert.ok(admHtml.includes('자동 종료 시간이 지나 홈에서 숨김'), '만료 배지');

  // (k) 폼 전송(브라우저 Accept: text/html) → 302 리다이렉트 · OFF · 홈 흔적 0 · 관리자 카드 OFF 버튼
  r = await postLive({ action: 'on', live_url: 'https://www.youtube.com/@testhandle/live', live_title: '폼 테스트', live_auto_off_hours: '2', live_channel_id: CH, _csrf: admin.token }, { cookie: admin.cookie, accept: 'text/html,application/xhtml+xml' });
  assert.equal(r.status, 302, '폼 ON → 302'); assert.match(decodeURIComponent(r.headers.get('location') || ''), /\/admin\/settings\?msg=/);
  assert.equal(getDb('live_enabled', '0'), '1');
  r = await fetch(`${base}/admin/settings`, { headers: { cookie: admin.cookie } });
  admHtml = await r.text();
  assert.ok(admHtml.includes('live-btn-off') && admHtml.includes('LIVE OFF') && admHtml.includes('🔴 방송 중 · 자동 종료'), '관리자 카드 — 방송 중 배지 + OFF 버튼');
  assert.ok(admHtml.includes('유튜브에서 바로 열기'), '유튜브에서 바로 열기 링크');
  assert.ok(admHtml.includes('name="live_auto_off_hours"') && admHtml.includes('1시간 후 자동 닫힘') && admHtml.includes('2시간 후 자동 닫힘 (기본)') && admHtml.includes('3시간 후 자동 닫힘'), '타이머 1/2/3시간');
  assert.ok(admHtml.includes('/assets/admin.css?v=37'), 'admin.css?v=37');
  r = await postLive({ action: 'off', _csrf: admin.token }, { cookie: admin.cookie, accept: 'text/html' });
  assert.equal(r.status, 302); assert.equal(getDb('live_enabled', '0'), '0');
  r = await fetch(`${base}/?off=1`); home = await r.text();
  assert.ok(!home.includes('live-banner') && !home.includes('live-wrap') && !home.includes('data-live') && !home.includes('youtube.com/embed'), 'OFF → 홈 HTML 0바이트(흔적 0)');
  // OFF 뒤에는 상태 API·홈 요청에도 유튜브 요청 0건
  ytHits = [];
  await fetch(`${base}/api/live/status`); await fetch(`${base}/?off2=1`); await sleep(300);
  assert.equal(ytHits.length, 0, 'OFF 상태 — 유튜브 요청 0건(평상시 성능 영향 0ms)');
  // (l) save 액션 — 방송은 켜지 않고 주소·제목·타이머만 저장
  r = await postLive({ action: 'save', live_url: 'https://www.youtube.com/@sisapick/live', live_title: '시사픽 현장', live_auto_off_hours: '3', _csrf: admin.token }, { cookie: admin.cookie });
  assert.equal(r.status, 200); j = await r.json();
  assert.equal(j.live, false); assert.equal(getDb('live_enabled', '0'), '0');
  assert.equal(getDb('live_url'), 'https://www.youtube.com/@sisapick/live'); assert.equal(getDb('live_title'), '시사픽 현장'); assert.equal(getDb('live_auto_off_hours'), '3');
  assert.equal(j.live_channel_id, CH, '@handle 이 바뀌어도(같은 핸들 아님) 채널 ID 재확인 실패 시 기존 값 유지');
  // (m) CSS 제공
  r = await fetch(`${base}/assets/style.css?v=73`); const liveCss = await r.text();
  assert.equal(r.status, 200); assert.ok(liveCss.includes('.live-banner') && liveCss.includes('aspect-ratio: 16 / 9') && liveCss.includes('.live-banner.is-collapsed .live-bar'));
  r = await fetch(`${base}/assets/admin.css?v=37`); const acss = await r.text();
  assert.equal(r.status, 200); assert.ok(acss.includes('.live-btn') && acss.includes('.live-btn-on'));
} finally {
  try { child.kill('SIGTERM'); } catch { /* ignore */ }
  await new Promise((r) => { if (child.exitCode != null) return r(); child.once('exit', r); setTimeout(r, 2000); });
  try { ytServer.close(); } catch { /* ignore */ }
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('PASS: v14.99 🔴 LIVE 생중계 배너(4스킨 · 16:9 · 접기) · 자동 OFF 안전장치(타이머 1/2/3h · 유튜브 종료 감지 · 실패 시 유지) · /admin/api/live(401/403/CSRF · ON/OFF/save) · /api/live/status · OFF 0바이트');
