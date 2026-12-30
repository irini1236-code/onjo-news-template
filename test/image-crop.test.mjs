// v14.47 ✂ 대표 이미지 자르기(위·아래·왼쪽·오른쪽 %) — 편집 화면 버튼·모달 + /admin/image-crop 업로드 단위·HTTP 테스트
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings } from '../src/db.mjs';
import { createSession } from '../src/auth.mjs';
import { editorPage } from '../src/views/admin.mjs';
import { imageCropUpload } from '../src/routes/admin.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAHgAAABQCAIAAABd+SbeAAAAzUlEQVR4nO3QQRHAIADAMEDI3vhXgaypWHksUdDrPM8efG/dDvgLoyNGR4yOGB0xOmJ0xOiI0RGjI0ZHjI4YHTE6YnTE6IjREaMjRkeMjhgdMTpidMToiNERoyNGR4yOGB0wOmJ0xOiI0RGjI0ZHjI4YHTE6YnTE6IjREaMjRkeMjhgdMTpidMToiNERoyNGR4yOGB0wOmJ0xOiI0RGjI0ZHjI4YHTE6YnTE6IjREaMjRkeMjhgdMTpidMToiNERoyNGR4wOmJ05AW0ugGu6e5rKAAAAABJRU5ErkJggg==';
const PNG = Buffer.from(PNG_B64, 'base64');

/* 1) 편집 화면 — 미리보기 아래 ‘✂ 자르기’ 버튼 + 모달(위·아래·왼쪽·오른쪽 · 프리셋 · 자르기 적용) */
const db = new DatabaseSync(':memory:');
initSchema(db);
const st = getAllSettings(db);
const cats = [{ id: 1, slug: 'society', name: '사회', sort: 1, parent_id: null }];
const ua = { role: 'admin', username: 'admin', displayName: '관리자', token: 't' };
const q = new URLSearchParams();
const baseArticle = {
  id: 1, title: '제목', subtitle: '', body: '본문', ai_summary: '', tags: '', category_id: 1, reporter: '', reporter_email: '',
  status: 'published', embargo_at: null, published_at: '2026-12-30T00:00:00.000Z', created_at: '2026-12-30T00:00:00.000Z', updated_at: '2026-12-30T00:00:00.000Z',
  image: '/uploads/202612/a.webp', image_caption: '', image_credit: '', image_layout: '', body_layout: '', body_align: 'justify',
  is_top: 0, is_breaking: 0, is_main_photo: 0, is_main_video: 0, body_prefix: 1, article_type: 'news', video_url: '', video_orientation: '', views: 0, source: 'admin',
};
for (const [label, article, isNew] of [['새 기사', null, true], ['수정', baseArticle, false]]) {
  const ed = editorPage({ settings: st, user: ua, csrf: 'c', article, categories: cats, isNew, query: q, reporterOptions: [] });
  assert.ok(ed.includes('data-crop-open'), label + ' ✂ 자르기 버튼');
  assert.ok(ed.includes('✂ 자르기'));
  assert.ok(ed.includes('id="cropModal"'), label + ' 자르기 모달');
  assert.ok(ed.includes('data-crop-canvas') && ed.includes('data-crop-apply') && ed.includes('data-crop-dims'));
  for (const k of ['top', 'bottom', 'left', 'right']) assert.ok(ed.includes(`data-crop-range="${k}"`) && ed.includes(`data-crop-num="${k}"`), label + ' ' + k);
  for (const p of ['위·아래 15%', '좌우 15%', '정사각형(가운데)', '초기화', '자르기 적용']) assert.ok(ed.includes(p), label + ' ' + p);
  assert.ok(ed.includes('양쪽 정렬') && ed.includes('왼쪽 정렬'), label + ' 본문 정렬 버튼 유지');
  assert.ok(ed.indexOf('id="imgPreview"') < ed.indexOf('data-crop-open'), label + ' 자르기 버튼은 미리보기 아래');
  assert.ok(ed.includes('name="image_url"') && ed.includes('name="image"'), label + ' 기존 업로드·URL 칸 유지');
}

/* 2) 관리자 JS·CSS — Canvas 크롭 · /admin/image-crop 업로드 · CORS 안내 */
const js = read('src/public/admin.js');
assert.ok(js.includes('initImageCrop'));
assert.ok(js.includes("'/admin/image-crop'"));
assert.ok(js.includes("out.toBlob(done, 'image/jpeg', 0.9)"));
assert.ok(js.includes('crossOrigin = \'anonymous\''));
assert.ok(js.includes('CORS_MSG') && js.includes('CORS'));
assert.ok(js.includes("urlField.value = d.url"));
assert.ok(js.includes("fileInput.value = ''"));
const css = read('src/public/admin.css');
assert.ok(css.includes('.crop-modal') && css.includes('.crop-canvas') && css.includes('.ed-crop-btn'));
const adminSrc = read('src/routes/admin.mjs');
assert.ok(adminSrc.includes('export async function imageCropUpload'));
assert.ok(adminSrc.includes('articlePhoto: true'));
const srv = read('server.mjs');
assert.ok(srv.includes("decoded === '/admin/image-crop'"));
assert.ok(/image-crop\|media\(/.test(srv), 'role=admin 허용 목록에 image-crop');

/* 3) HTTP — POST /admin/image-crop (세션+CSRF, multipart) */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-crop-'));
const hdb = new DatabaseSync(':memory:');
initSchema(hdb);
const hs = getAllSettings(hdb);
const uinfo = hdb.prepare('INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?,?,?,?,?)').run('admin', 'x', '관리자', 'hq', '2026-12-30T00:00:00.000Z');
const uid = Number(uinfo.lastInsertRowid);
const token = createSession(hdb, uid);
const user = { id: uid, username: 'admin', displayName: '관리자', role: 'hq', token };
const tenant = { slug: 'fixture', uploadsDir: tmp };
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const ctx = { db: hdb, settings: hs, tenant, categories: [], now: '2026-12-30T00:00:00.000Z', req, res, query: u.searchParams, method: req.method, user };
  try {
    if (u.pathname === '/admin/image-crop' && req.method === 'POST') return await imageCropUpload(ctx);
    res.writeHead(404); res.end('nf');
  } catch (e) { res.writeHead(500); res.end(String((e && e.stack) || e)); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const postForm = async (fields, file) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (file) fd.append('image', new Blob([file.data], { type: file.type || 'image/png' }), file.name || 'crop.jpg');
  const r = await fetch(base + '/admin/image-crop', { method: 'POST', body: fd, headers: { Cookie: `ns_sid=${token}` } });
  return { status: r.status, j: await r.json().catch(() => null) };
};
try {
  // CSRF 없음·틀림 → 403
  assert.equal((await postForm({}, { data: PNG })).status, 403);
  assert.equal((await postForm({ _csrf: 'wrong' }, { data: PNG })).status, 403);
  // 파일 없음 → 400
  const noFile = await postForm({ _csrf: token });
  assert.equal(noFile.status, 400);
  assert.equal(noFile.j.ok, false);
  // 정상 — 잘라 낸 JPEG/PNG 업로드 → 200 { ok, url }
  const ok = await postForm({ _csrf: token }, { data: PNG, type: 'image/png', name: 'crop.png' });
  assert.equal(ok.status, 200, JSON.stringify(ok.j));
  assert.equal(ok.j.ok, true);
  assert.ok(ok.j.url.startsWith('/uploads/'), ok.j.url);
  assert.ok(fs.existsSync(path.join(tmp, ok.j.url.replace('/uploads/', ''))), '업로드 파일 저장');
  assert.ok(ok.j.width > 0 && ok.j.height > 0);
  // 잘못된 파일(텍스트) → 400
  const bad = await postForm({ _csrf: token }, { data: Buffer.from('not an image'), type: 'text/plain', name: 'x.txt' });
  assert.equal(bad.status, 400);
  assert.equal(bad.j.ok, false);
} finally {
  await new Promise((r) => server.close(r));
}

console.log('PASS image-crop');
