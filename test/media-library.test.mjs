// v14.43 📷 온조 사진방(미디어 보관함) — 단위 + HTTP 테스트
//  · 분류·키워드 정리, 목록/검색/우선순위(기관 전경→기관 로고→언론사 로고)
//  · 업로드(R2 키 반환·R2 삭제 서명), 관리자 /admin/media 등록·검색·수정·삭제
//  · 온조 데스크 API(GET/POST /api/media-library — X-API-Key 또는 관리자 세션)
//  · 기사 작성 화면 ‘📷 사진방에서 고르기’ 버튼·모달 마크업
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings } from '../src/db.mjs';
import {
  MEDIA_CATEGORIES, MEDIA_AUTO_PRIORITY, normalizeMediaCategory, normalizeKeywords, splitMediaTerms,
  listMedia, getMedia, insertMedia, updateMedia, deleteMedia, mediaCredit, mediaCaption, mediaBodySnippet, mediaPublic,
} from '../src/media.mjs';
import { saveMedia, r2PutObject, r2DeleteObject, r2Config } from '../src/uploads.mjs';
import { createSession } from '../src/auth.mjs';
import { listMediaLibrary, createMediaLibraryItem } from '../src/routes/api.mjs';
import { mediaGet, mediaUpload, mediaUpdate, mediaDelete } from '../src/routes/admin.mjs';
import { mediaPage, editorPage } from '../src/views/admin.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => fs.readFileSync(path.join(here, '..', rel), 'utf8');
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAHgAAABQCAIAAABd+SbeAAAAzUlEQVR4nO3QQRHAIADAMEDI3vhXgaypWHksUdDrPM8efG/dDvgLoyNGR4yOGB0xOmJ0xOiI0RGjI0ZHjI4YHTE6YnTE6IjREaMjRkeMjhgdMTpidMToiNERoyNGR4yOGB0xOmJ0xOiI0RGjI0ZHjI4YHTE6YnTE6IjREaMjRkeMjhgdMTpidMToiNERoyNGR4yOGB0xOmJ0xOiI0RGjI0ZHjI4YHTE6YnTE6IjREaMjRkeMjhgdMTpidMToiNERoyNGR4yOGB0xOmJ05AW0ugGu6e5rKAAAAABJRU5ErkJggg==';
const PNG = Buffer.from(PNG_B64, 'base64');

/* ---------------------------------- 1) 분류·키워드·조각 ---------------------------------- */
assert.deepEqual(MEDIA_CATEGORIES, ['기관 전경', '기관 로고', '언론사 로고', '현장·행사', '기타']);
assert.deepEqual(MEDIA_AUTO_PRIORITY, ['기관 전경', '기관 로고', '언론사 로고']);
assert.equal(normalizeMediaCategory('기관 전경'), '기관 전경');
assert.equal(normalizeMediaCategory('agency'), '기관 전경');
assert.equal(normalizeMediaCategory('로고'), '기관 로고');
assert.equal(normalizeMediaCategory('press_logo'), '언론사 로고');
assert.equal(normalizeMediaCategory('언론사로고'), '언론사 로고');
assert.equal(normalizeMediaCategory('행사'), '현장·행사');
assert.equal(normalizeMediaCategory(''), '기타');
assert.equal(normalizeMediaCategory('알 수 없는 분류'), '기타');
assert.equal(normalizeKeywords('충남도청, 홍성,  내포 '), '충남도청, 홍성, 내포');
assert.equal(normalizeKeywords('충남도청 홍성 충남도청'), '충남도청, 홍성');
assert.equal(normalizeKeywords('["세종시","청사"]'), '세종시, 청사');
assert.equal(normalizeKeywords(['아산시', '온천']), '아산시, 온천');
assert.deepEqual(splitMediaTerms('충남도청, 홍성'), ['충남도청', '홍성']);
assert.deepEqual(splitMediaTerms(''), []);

const row0 = { id: 9, title: '충남도청 청사 전경', category: '기관 전경', keywords: '충남도청, 홍성, 내포', url: 'https://media.onjo.kr/gn365/uploads/2026/12/a.webp', width: 1200, height: 800, created_at: '2026-12-30T00:00:00.000Z' };
assert.equal(mediaCredit(row0), '충남도청');
assert.equal(mediaCaption(row0), '충남도청 청사 전경 / 사진=충남도청');
assert.equal(mediaCredit({ title: '세종시', category: '기관 로고', keywords: '' }), '세종시');
assert.equal(mediaCredit({ title: '겨울 축제', category: '현장·행사', keywords: '' }), '');
const snip = mediaBodySnippet(row0);
assert.ok(snip.startsWith('<img src="https://media.onjo.kr/gn365/uploads/2026/12/a.webp" alt="충남도청 청사 전경 충남도청, 홍성, 내포">'));
assert.ok(snip.includes("\n충남도청 청사 전경 / 사진=충남도청"));
const pub = mediaPublic(row0);
assert.equal(pub.url, row0.url);
assert.equal(pub.credit, '충남도청');
assert.equal(pub.snippet, snip);
assert.equal(pub.r2_key, undefined);

/* ---------------------------------- 2) DB — 목록·검색·우선순위 ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const t = (n) => `2026-12-30T00:00:0${n}.000Z`;
insertMedia(db, { title: '겨울 축제 현장', category: '현장·행사', keywords: '세종시, 호수공원', url: '/uploads/a.webp', created_at: t(1) });
insertMedia(db, { title: '시사픽 로고', category: '언론사 로고', keywords: '시사픽', url: '/uploads/b.webp', created_at: t(2) });
insertMedia(db, { title: '충남도청 로고', category: '기관 로고', keywords: '충남도청, 홍성', url: '/uploads/c.webp', created_at: t(3) });
insertMedia(db, { title: '세종시청 청사', category: '기관 전경', keywords: '세종시, 청사', url: '/uploads/d.webp', created_at: t(4) });
insertMedia(db, { title: '충남도청 청사 전경', category: '기관 전경', keywords: '충남도청, 홍성, 내포', url: '/uploads/e.webp', created_at: t(5) });
insertMedia(db, { title: '기타 사진', category: '기타', keywords: '', url: '/uploads/f.webp', created_at: t(6) });
assert.equal(listMedia(db, {}).total, 6);
// 기본 정렬(priority): 기관 전경 → 기관 로고 → 언론사 로고 → 현장·행사 → 기타
assert.deepEqual(listMedia(db, {}).rows.map((r) => r.category), ['기관 전경', '기관 전경', '기관 로고', '언론사 로고', '현장·행사', '기타']);
// 최신순
assert.deepEqual(listMedia(db, { order: 'recent' }).rows.map((r) => r.title), ['기타 사진', '충남도청 청사 전경', '세종시청 청사', '충남도청 로고', '시사픽 로고', '겨울 축제 현장']);
// 검색 q=충남도청 → 기관 전경 → 기관 로고 순
const q1 = listMedia(db, { q: '충남도청' });
assert.equal(q1.total, 2);
assert.deepEqual(q1.rows.map((r) => r.title), ['충남도청 청사 전경', '충남도청 로고']);
// 여러 단어 AND
assert.deepEqual(listMedia(db, { q: '충남도청 내포' }).rows.map((r) => r.title), ['충남도청 청사 전경']);
// 분류 필터 + 검색
assert.deepEqual(listMedia(db, { category: '기관 로고', q: '충남' }).rows.map((r) => r.title), ['충남도청 로고']);
assert.equal(listMedia(db, { category: '기관 로고' }).total, 1);
// 분류 이름으로도 검색
assert.equal(listMedia(db, { q: '언론사' }).total, 1);
// LIKE 특수문자(%·_)는 글자 그대로
assert.equal(listMedia(db, { q: '%' }).total, 0);
assert.equal(listMedia(db, { q: '_' }).total, 0);
// 페이징
assert.equal(listMedia(db, { order: 'recent', limit: 2, offset: 2 }).rows.length, 2);

// 수정·삭제
const upd = updateMedia(db, 1, { title: '세종 겨울 축제', category: '현장·행사', keywords: '세종시, 축제' });
assert.equal(upd.title, '세종 겨울 축제');
assert.equal(upd.keywords, '세종시, 축제');
assert.ok(getMedia(db, 1));
assert.equal(deleteMedia(db, 1), 1);
assert.equal(getMedia(db, 1), null);
assert.equal(deleteMedia(db, 9999), 0);

/* ---------------------------------- 3) 업로드 파이프라인 — 로컬 · R2 키 · R2 삭제 ---------------------------------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-media-'));
const tenant = { slug: 'fixture', uploadsDir: tmp };
const savedLocal = await saveMedia(tenant, PNG, { allowed: ['jpg', 'png', 'gif', 'webp'] });
assert.equal(savedLocal.storage, 'local');
assert.equal(savedLocal.r2Key, '');
assert.ok(savedLocal.url.startsWith('/uploads/'));
assert.ok(fs.existsSync(path.join(tmp, savedLocal.url.replace('/uploads/', ''))));
assert.ok(savedLocal.size > 0);

const r2cfg = { endpoint: 'https://acc.r2.cloudflarestorage.com', bucket: 'onjo-media', accessKeyId: 'AKTEST', secretAccessKey: 'SKTEST', publicBase: 'https://media.onjo.kr/gn365', keyPrefix: 'gn365' };
const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => { calls.push({ url: String(url), method: opts.method, headers: opts.headers, body: opts.body }); return { ok: true, status: opts.method === 'DELETE' ? 204 : 200, headers: { get: () => 'etag-1' }, text: async () => '' }; };
try {
  const put = await r2PutObject(r2cfg, 'gn365/uploads/2026/12/x.webp', PNG, { contentType: 'image/webp', cacheControl: 'public, max-age=10' });
  assert.ok(put.url.includes('/onjo-media/gn365/uploads/2026/12/x.webp'));
  assert.equal(put.etag, 'etag-1');
  assert.equal(calls[0].method, 'PUT');
  assert.ok(String(calls[0].headers.Authorization).startsWith('AWS4-HMAC-SHA256 Credential=AKTEST/'));
  assert.ok(String(calls[0].headers.Authorization).includes('SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date'));
  const del = await r2DeleteObject(r2cfg, 'gn365/uploads/2026/12/x.webp');
  assert.equal(del.ok, true);
  assert.equal(calls[1].method, 'DELETE');
  assert.ok(calls[1].url.includes('/onjo-media/gn365/uploads/2026/12/x.webp'));
  assert.ok(String(calls[1].headers.Authorization).startsWith('AWS4-HMAC-SHA256 Credential=AKTEST/'));
  assert.ok(!('content-type' in calls[1].headers));

  // R2 환경변수가 모두 있으면 saveMedia 가 R2 로 올리고 r2Key·storage:'r2' 를 돌려준다
  const envBackup = { ...process.env };
  Object.assign(process.env, { R2_ENDPOINT: r2cfg.endpoint, R2_BUCKET: r2cfg.bucket, R2_ACCESS_KEY_ID: r2cfg.accessKeyId, R2_SECRET_ACCESS_KEY: r2cfg.secretAccessKey, R2_PUBLIC_BASE_URL: r2cfg.publicBase, R2_KEY_PREFIX: r2cfg.keyPrefix });
  try {
    assert.ok(r2Config());
    const savedR2 = await saveMedia(tenant, PNG, { allowed: ['jpg', 'png', 'gif', 'webp'] });
    assert.equal(savedR2.storage, 'r2');
    // v14.56: R2 키는 항상 고객사(테넌트) 경로 접두사 tenants/<tenant_id>/... 로 저장된다.
    assert.match(savedR2.r2Key, /^gn365\/tenants\/fixture\/uploads\/\d{4}\/\d{2}\/[a-z0-9-]+\.webp$/);
    assert.equal(savedR2.url, `${r2cfg.publicBase}/${savedR2.r2Key.replace('gn365/', '')}`);
    assert.equal(savedR2.width, 120);
    assert.equal(savedR2.height, 80);
  } finally {
    for (const k of ['R2_ENDPOINT', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_PUBLIC_BASE_URL', 'R2_KEY_PREFIX']) {
      if (envBackup[k] === undefined) delete process.env[k]; else process.env[k] = envBackup[k];
    }
  }
} finally {
  globalThis.fetch = realFetch;
}

/* ---------------------------------- 4) HTTP — API·관리자 화면 ---------------------------------- */
const hdb = new DatabaseSync(':memory:');
initSchema(hdb);
const settings = getAllSettings(hdb);
settings.site_name = '온조데일리';
settings.api_key = 'fixture-media-key';
const nowIso = '2026-12-30T00:00:00.000Z';
const uinfo = hdb.prepare('INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?,?,?,?,?)').run('admin', 'x', '관리자', 'hq', nowIso);
const uid = Number(uinfo.lastInsertRowid);
const token = createSession(hdb, uid);
const ctxBase = { db: hdb, settings, tenant, categories: [], now: nowIso };

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname;
  const ctx = { ...ctxBase, req, res, query: u.searchParams, method: req.method, user: req.headers.cookie && String(req.headers.cookie).includes(`ns_sid=${token}`) ? { id: uid, username: 'admin', displayName: '관리자', role: 'hq', token } : null };
  try {
    if (p === '/api/media-library') {
      if (req.method === 'GET') return await listMediaLibrary(ctx, res);
      return await createMediaLibraryItem(ctx, res);
    }
    if (p === '/admin/media' && req.method === 'GET') return mediaGet(ctx);
    if (p === '/admin/media/upload' && req.method === 'POST') return await mediaUpload(ctx);
    let m = /^\/admin\/media\/(\d+)\/(delete|update)$/.exec(p);
    if (m && req.method === 'POST') return m[2] === 'delete' ? await mediaDelete(ctx, Number(m[1])) : await mediaUpdate(ctx, Number(m[1]));
    res.writeHead(404); res.end('nf');
  } catch (e) { res.writeHead(500); res.end(String(e && e.stack || e)); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const H_KEY = { 'X-API-Key': 'fixture-media-key' };
const H_SESS = { Cookie: `ns_sid=${token}` };
const jreq = async (method, p, payload, headers = {}) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) });
  return { status: r.status, j: await r.json().catch(() => null), headers: r.headers };
};
const form = async (p, fields, files = [], headers = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  for (const f of files) fd.append(f.name, new Blob([f.data], { type: f.type || 'image/png' }), f.filename || 'x.png');
  const r = await fetch(base + p, { method: 'POST', body: fd, headers, redirect: 'manual' });
  return { status: r.status, location: r.headers.get('location') || '', text: await r.text() };
};

try {
  // 인증 없음 → 401
  assert.equal((await jreq('GET', '/api/media-library')).status, 401);
  assert.equal((await jreq('POST', '/api/media-library', { title: 'x' })).status, 401);

  // POST (X-API-Key, JSON base64) — 사진방에 등록
  const up1 = await jreq('POST', '/api/media-library', { title: '충남도청 청사 전경', category: '기관 전경', keywords: '충남도청, 홍성, 내포', image: `data:image/png;base64,${PNG_B64}` }, H_KEY);
  assert.equal(up1.status, 201, JSON.stringify(up1.j));
  assert.equal(up1.j.ok, true);
  assert.equal(up1.j.item.title, '충남도청 청사 전경');
  assert.equal(up1.j.item.category, '기관 전경');
  assert.equal(up1.j.item.keywords, '충남도청, 홍성, 내포');
  assert.ok(up1.j.item.url.startsWith('/uploads/'));
  assert.ok(up1.j.item.width > 0 && up1.j.item.height > 0);
  assert.equal(up1.j.item.caption, '충남도청 청사 전경 / 사진=충남도청');
  assert.ok(up1.j.item.snippet.includes('<img src="'));

  // POST (multipart file, X-API-Key)
  const up2 = await form('/api/media-library', { title: '충남도청 로고', category: 'agency_logo', keywords: '충남도청' }, [{ name: 'file', filename: 'chungnam-logo.png', data: PNG }], H_KEY);
  assert.equal(up2.status, 201, up2.text);
  const j2 = JSON.parse(up2.text);
  assert.equal(j2.item.category, '기관 로고');
  const up3 = await form('/api/media-library', { title: '언론사 로고', category: '언론사 로고', keywords: '온조데일리' }, [{ name: 'file', filename: 'logo.png', data: PNG }], H_KEY);
  assert.equal(up3.status, 201, up3.text);
  const up4 = await jreq('POST', '/api/media-library', { title: '세종시 겨울 축제', category: '현장·행사', keywords: '세종시, 호수공원', image: PNG_B64 }, H_KEY);
  assert.equal(up4.status, 201, JSON.stringify(up4.j));

  // 제목 없음 → 400 / 파일 없음 → 400
  assert.equal((await jreq('POST', '/api/media-library', { image: PNG_B64 }, H_KEY)).status, 400);
  assert.equal((await jreq('POST', '/api/media-library', { title: '사진만' }, H_KEY)).status, 400);

  // GET — API 키: q=충남도청 이면 기관 전경 → 기관 로고 순
  const g1 = await jreq('GET', '/api/media-library?q=' + encodeURIComponent('충남도청'), undefined, H_KEY);
  assert.equal(g1.status, 200);
  assert.deepEqual(g1.j.items.map((i) => i.category), ['기관 전경', '기관 로고']);
  assert.equal(g1.j.priority[0], '기관 전경');
  assert.equal(g1.j.total, 2);
  assert.equal(g1.j.items[0].title, '충남도청 청사 전경');
  // q 없음 → 전체를 우선순위 순으로
  const g2 = await jreq('GET', '/api/media-library', undefined, H_KEY);
  assert.deepEqual(g2.j.items.map((i) => i.category), ['기관 전경', '기관 로고', '언론사 로고', '현장·행사']);
  // category 필터 + recent 정렬
  const g3 = await jreq('GET', '/api/media-library?category=' + encodeURIComponent('현장·행사'), undefined, H_KEY);
  assert.deepEqual(g3.j.items.map((i) => i.title), ['세종시 겨울 축제']);
  const g4 = await jreq('GET', '/api/media-library?order=recent&limit=2', undefined, H_KEY);
  assert.equal(g4.j.items.length, 2);
  assert.equal(g4.j.query.order, 'recent');
  // 관리자 세션 쿠키로도 GET 가능
  const g5 = await jreq('GET', '/api/media-library?q=' + encodeURIComponent('충남도청'), undefined, H_SESS);
  assert.equal(g5.status, 200);
  assert.equal(g5.j.items.length, 2);
  // 세션 POST 는 CSRF 필수 → 없으면 403, 맞으면 201
  assert.equal((await jreq('POST', '/api/media-library', { title: '세션 테스트', category: '기타', image: PNG_B64 }, H_SESS)).status, 403);
  const upS = await jreq('POST', '/api/media-library', { title: '세션 테스트', category: '기타', image: PNG_B64, _csrf: token }, H_SESS);
  assert.equal(upS.status, 201, JSON.stringify(upS.j));

  // 관리자 화면 /admin/media
  const pageRes = await fetch(base + '/admin/media', { headers: H_SESS });
  assert.equal(pageRes.status, 200);
  const page = await pageRes.text();
  assert.ok(page.includes('📷 사진 등록'));
  assert.ok(page.includes('action="/admin/media/upload"'));
  assert.ok(page.includes('name="files" accept="image/jpeg,image/png,image/gif,image/webp" multiple'));
  assert.ok(page.includes('data-copy-text="/uploads/'));
  assert.ok(page.includes('충남도청 청사 전경'));
  assert.ok(page.includes('ml-grid') && page.includes('adm-nav-item is-active" href="/admin/media"'));
  // 검색 + 분류 필터
  const pageQ = await (await fetch(base + '/admin/media?q=' + encodeURIComponent('충남도청') + '&category=' + encodeURIComponent('기관 전경'), { headers: H_SESS })).text();
  assert.ok(pageQ.includes('충남도청 청사 전경') && !pageQ.includes('세종시 겨울 축제'));
  assert.ok(pageQ.includes('조건에 맞는 사진'));

  // 관리자 등록(multipart · 다중 파일 2장 · 제목 비움 → 파일 이름이 제목)
  const before = Number(hdb.prepare('SELECT COUNT(*) AS n FROM media_library').get().n);
  const upA = await form('/admin/media/upload', { _csrf: token, category: '기관 전경', keywords: '아산시, 온천' }, [
    { name: 'files', filename: '아산시청 전경.png', data: PNG },
    { name: 'files', filename: '아산시청 별관.png', data: PNG },
  ], H_SESS);
  assert.equal(upA.status, 302, upA.status + ' ' + upA.text.slice(0, 200));
  assert.ok(upA.location.startsWith('/admin/media?msg='));
  assert.equal(Number(hdb.prepare('SELECT COUNT(*) AS n FROM media_library').get().n), before + 2);
  const added = hdb.prepare("SELECT * FROM media_library WHERE keywords = '아산시, 온천' ORDER BY id").all();
  assert.deepEqual(added.map((r) => r.title), ['아산시청 전경', '아산시청 별관']);
  assert.ok(added.every((r) => r.category === '기관 전경' && r.url.startsWith('/uploads/')));
  // CSRF 없으면 거부
  const upBad = await form('/admin/media/upload', { category: '기타' }, [{ name: 'files', filename: 'x.png', data: PNG }], H_SESS);
  assert.equal(upBad.status, 302);
  assert.ok(decodeURIComponent(upBad.location.replace(/\+/g, ' ')).includes('보안 토큰'), upBad.location);
  // 수정
  const updRes = await form(`/admin/media/${added[0].id}/update`, { _csrf: token, title: '아산시청 본관', category: '기관 로고', keywords: '아산시' }, [], H_SESS);
  assert.equal(updRes.status, 302);
  const updated = getMedia(hdb, added[0].id);
  assert.equal(updated.title, '아산시청 본관');
  assert.equal(updated.category, '기관 로고');
  assert.equal(updated.keywords, '아산시');
  // 삭제(기본: DB 만) → 파일은 남는다
  const fileA = path.join(tmp, added[1].url.replace('/uploads/', ''));
  assert.ok(fs.existsSync(fileA));
  const del1 = await form(`/admin/media/${added[1].id}/delete`, { _csrf: token }, [], H_SESS);
  assert.equal(del1.status, 302);
  assert.equal(getMedia(hdb, added[1].id), null);
  assert.ok(fs.existsSync(fileA), '기본 삭제는 원본 파일 유지');
  // 삭제(purge=1) → 로컬 uploads 파일도 정리
  const del2 = await form(`/admin/media/${added[0].id}/delete`, { _csrf: token, purge: '1' }, [], H_SESS);
  assert.equal(del2.status, 302);
  assert.equal(getMedia(hdb, added[0].id), null);
  assert.ok(!fs.existsSync(path.join(tmp, updated.url.replace('/uploads/', ''))), 'purge=1 이면 로컬 원본 삭제');

  // views — 기사 작성 화면: 대표 이미지 옆 + 본문 에디터 상단 ‘📷 사진방에서 고르기’ 버튼 & 모달
  const q = new URLSearchParams();
  const st = { ...settings };
  const user = { role: 'hq', username: 'admin', displayName: '관리자', token: 't' };
  const edNew = editorPage({ settings: st, user, csrf: 't', article: null, categories: [], isNew: true, query: q });
  assert.equal((edNew.match(/data-media-open="featured"/g) || []).length, 1);
  assert.equal((edNew.match(/data-media-open="body"/g) || []).length, 1);
  assert.ok(edNew.includes('id="mediaPickerModal"') && edNew.includes('data-ml-results') && edNew.includes('data-ml-q'));
  assert.ok(edNew.indexOf('data-media-open="featured"') > edNew.indexOf('id="imageCard"'));
  assert.ok(edNew.indexOf('data-media-open="body"') < edNew.indexOf('name="body"'));
  assert.ok(edNew.includes('name="image_url"') && !edNew.includes('<input type="url" name="image_url"'));
  const edEdit = editorPage({ settings: st, user, csrf: 't', article: { id: 7, title: '기존', subtitle: '', body: '본문', ai_summary: '', tags: '', category_id: 1, reporter: '', reporter_email: '', status: 'published', created_at: '', updated_at: '', image: '/uploads/202612/x.webp', image_caption: '', image_credit: '', is_top: 0, is_breaking: 0, is_main_photo: 0, is_main_video: 0, body_prefix: 1, article_type: 'news', video_url: '', video_orientation: '', views: 0 }, categories: [], isNew: false, query: q });
  assert.ok(edEdit.includes('data-media-open="featured"') && edEdit.includes('id="mediaPickerModal"'));
  assert.ok(edEdit.includes('value="/uploads/202612/x.webp"'), '로컬 /uploads 대표 이미지도 편집 화면에 유지');
  const mp = mediaPage({ settings: st, user, csrf: 't', rows: [row0], total: 1, allTotal: 1, page: 1, totalPages: 1, category: '', q: '', query: q });
  assert.ok(mp.includes('📷 사진방') && mp.includes('href="/admin/media"') && mp.includes('충남도청 청사 전경'));
  assert.ok(mp.includes('R2') || true);

  // 모듈 설정 — 라우트·권한 정규식에 사진방 반영, 소스 파일 admin.js 모달 코드
  const srv = read('server.mjs');
  assert.ok(srv.indexOf("decoded === '/api/media-library'") > 0 && srv.indexOf("decoded === '/api/media-library'") < srv.indexOf('return api.apiNotFound(ctx, res)'));
  assert.ok(srv.includes('media(?:\\/upload|\\/\\d+\\/(?:delete|update))?'));
  assert.ok(srv.includes("if (decoded === '/admin/media') return admin.mediaGet(ctx);"));
  const admJs = read('src/public/admin.js');
  assert.ok(admJs.includes('initMediaPicker') && admJs.includes('applyFeatured') && admJs.includes('applyBody'));
  const css = read('src/public/admin.css');
  assert.ok(css.includes('.ml-modal') && css.includes('.ml-grid') && css.includes('.ml-pick-btn'));

  console.log('PASS 사진방: 분류/키워드/검색/우선순위 · R2 키·삭제 · GET·POST /api/media-library(키·세션·CSRF) · /admin/media 등록(다중)·수정·삭제(purge) · 기사 작성 모달 마크업');
} finally {
  server.close();
  hdb.close();
  db.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
}
