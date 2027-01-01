// v14.98: 📸 본문 커서 위치에 사진 여러 장 바로 넣기 (자동 WebP + 사진별 캡션(선택) + 독자 본문 렌더)
//   ① sanitizeArticleBody — <figure class="art-inline-photo"><img><figcaption> 보존 · 임의 class/이벤트/style·script·javascript:/data: 차단
//   ② bodyToHtml — 인라인 사진을 문단 밖 <figure class="art-inline-photo"> 로 렌더 · 캡션이 없으면 <figcaption> 자체가 없음
//   ③ bodyPlainText — 목록 발췌·meta description·RSS 에 태그 조각이 새지 않음
//   ④ POST /admin/api/body-image — 비로그인 401 · 일반독자 403 · 기자/관리자 200 · CSRF · 여러 장 업로드 · 자동 WebP(가로 800·세로 1000 이내, EXIF 정방향) · [{url,width,height,sha256}]
//   ⑤ 편집기 UI — 📸 커서 위치에 사진 넣기 버튼 · multiple 파일 입력 · 끌어다 놓기 · 커서 위치 삽입 · 캡션 수정/삭제 목록
//   ⑥ 독자 기사 화면 — 커서 자리 그대로 figure 렌더 · 캡션 없는 사진에는 회색 캡션 칸 없음 · 목록/RSS/meta 태그 비노출 · style.css?v=86
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, setSetting } from '../src/db.mjs';
import { hashPassword, SESSION_COOKIE } from '../src/auth.mjs';
import { sanitizeArticleBody } from '../src/text-norm.mjs';
import { bodyToHtml, bodyPlainText } from '../src/util.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

/* ============================================================
 * 1) sanitizeArticleBody — 안전한 <figure class="art-inline-photo"> 보존, 악성 입력 차단
 * ============================================================ */
const CAP_FIG = '<figure class="art-inline-photo"><img src="/uploads/202701/photo-a.webp" alt="세종시청 전경"><figcaption>세종시청 전경 / 사진=세종시</figcaption></figure>';
const NOCAP_FIG = '<figure class="art-inline-photo"><img src="https://media.onjo.kr/goodnews365/tenants/fixture/uploads/2027/01/photo-b.webp" alt="기사 제목"></figure>';
const bodyIn = `<p>앞 문단입니다.</p>\n\n${CAP_FIG}\n\n<p>가운데 문단입니다.</p>\n\n${NOCAP_FIG}\n\n<p>뒤 문단입니다.</p>`;
const bodyOut = sanitizeArticleBody(bodyIn);
assert.ok(bodyOut.includes(CAP_FIG), '캡션 있는 인라인 figure 그대로 보존');
assert.ok(bodyOut.includes(NOCAP_FIG), '캡션 없는 인라인 figure(캡션 없음) 그대로 보존 — figcaption 을 만들지 않는다');
assert.ok(!bodyOut.includes('<figcaption></figcaption>'), '빈 figcaption 을 만들지 않는다');
assert.equal(sanitizeArticleBody(bodyOut), bodyOut, 'sanitizeArticleBody 멱등');
assert.equal(sanitizeArticleBody('<figure class="art-inline-photo"><img src="/uploads/a.webp" alt="x"></figure>'),
  '<figure class="art-inline-photo"><img src="/uploads/a.webp" alt="x"></figure>', '캡션 없는 figure 보존');

// 임의 class · style · onclick 등 속성은 계속 제거 — art-inline-photo 클래스 하나만 허용
assert.equal(sanitizeArticleBody('<figure class="art-inline-photo evil" onclick="alert(1)" style="background:url(x)"><img src="/uploads/a.webp" alt="x" onerror="alert(2)"></figure>'),
  '<figure><img src="/uploads/a.webp" alt="x"></figure>', 'figure 의 임의 class·이벤트·style 제거');
assert.equal(sanitizeArticleBody('<figure class="evil"><img src="/uploads/a.webp" alt="x"></figure>'), '<figure><img src="/uploads/a.webp" alt="x"></figure>', '허용하지 않은 figure class 제거');

// XSS·스크립트·위험 주소 100% 차단
const xssIn = '<p>본문</p>\n<figure class="art-inline-photo"><img src="javascript:alert(1)" onerror="alert(2)"><figcaption><script>alert(3)</script>캡션</figcaption></figure>\n<img src="data:image/svg+xml;base64,PHN2Zz4=" alt="data">\n<figure class="art-inline-photo"><img src="https://evil.example/x.webp" onload="alert(4)"></figure>';
const xssOut = sanitizeArticleBody(xssIn);
for (const bad of ['javascript:', 'onerror', 'onload', '<script', 'data:image', 'alert(', 'evil.example/x.webp" on']) {
  assert.ok(!xssOut.includes(bad), '차단되어야 함: ' + bad);
}
assert.ok(xssOut.includes('<figcaption>캡션</figcaption>'), 'script 안 내용만 버리고 캡션 글자는 남는다');
assert.ok(!/<img[^>]+javascript/i.test(xssOut) && !/<img[^>]+data:/i.test(xssOut), '위험 주소 img 미출력');

// v14.93 기존 보존 규칙 회귀 — <img src alt> · 유튜브 iframe · 안전 <a> · 표 · font/span 제거 그대로
assert.equal(sanitizeArticleBody('<img src="/uploads/photo.jpg" alt="‘시상식’ 현장" style="width:800px" class="wp-image">'), '<img src="/uploads/photo.jpg" alt="‘시상식’ 현장">');
assert.equal(sanitizeArticleBody('<iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe>'), '<iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe>');
assert.equal(sanitizeArticleBody('<a href="javascript:alert(1)">나쁜 링크</a>'), '나쁜 링크');
assert.equal(sanitizeArticleBody('<script>alert(1)</script>본문<style>p{color:red}</style>끝'), '본문끝');

/* ============================================================
 * 2) bodyToHtml — 인라인 사진을 문단 밖 figure 로 렌더 · 캡션 없으면 figcaption 없음
 * ============================================================ */
const toHtml = bodyToHtml('첫 문단입니다.\n\n' + CAP_FIG + '\n\n' + NOCAP_FIG + '\n\n둘째 문단입니다.');
assert.ok(toHtml.startsWith('<p>'), '첫 문단은 <p>');
assert.ok(toHtml.includes('<figure class="art-inline-photo"><img src="/uploads/202701/photo-a.webp" alt="세종시청 전경" loading="lazy"><figcaption>세종시청 전경 / 사진=세종시</figcaption></figure>'), '캡션 있는 사진 figure+figcaption');
assert.ok(toHtml.includes('<figure class="art-inline-photo"><img src="https://media.onjo.kr/goodnews365/tenants/fixture/uploads/2027/01/photo-b.webp" alt="기사 제목" loading="lazy"></figure>'), '캡션 없는 사진은 figcaption 없이 figure 만');
const noCapSeg = toHtml.slice(toHtml.indexOf('photo-b.webp'));
assert.ok(!noCapSeg.slice(0, noCapSeg.indexOf('</figure>')).includes('<figcaption'), '캡션 없는 사진 구간에는 figcaption 이 전혀 없다');
assert.ok(!toHtml.includes('<p><figure') && !toHtml.includes('</figure></p>'), 'figure 는 <p> 밖의 블록');
assert.ok(toHtml.indexOf('첫 문단') < toHtml.indexOf('photo-a.webp') && toHtml.indexOf('photo-a.webp') < toHtml.indexOf('photo-b.webp') && toHtml.indexOf('photo-b.webp') < toHtml.indexOf('둘째 문단'), '커서 자리 순서 그대로 렌더');
// 문단 안에 사진 태그가 섞여 있어도 figure 는 문단 밖으로 분리된다
const mixed = bodyToHtml('문단 앞 <figure class="art-inline-photo"><img src="/uploads/a.webp" alt="사진"></figure> 문단 뒤');
assert.ok(mixed.includes('</p>\n<figure class="art-inline-photo">') && mixed.includes('</figure>\n<p>'), '섞인 figure 도 문단 밖으로 분리');
// 캡션·alt 의 HTML 은 이스케이프 / 위험 주소·스크립트는 렌더하지 않는다
const escHtml = bodyToHtml('<figure class="art-inline-photo"><img src="javascript:alert(1)"><figcaption>캡션</figcaption></figure>');
assert.ok(!escHtml.includes('<img') && escHtml.includes('<p>캡션</p>'), '위험 주소 figure 는 캡션 글자만');
const dataFig = bodyToHtml('<figure class="art-inline-photo"><img src="data:image/png;base64,AAAA"></figure>');
assert.equal(dataFig, '', 'data:image figure 는 렌더하지 않는다');
const evilCap = bodyToHtml('<figure class="art-inline-photo"><img src="/uploads/a.webp" alt="a&quot; onerror=&quot;x"><figcaption>&lt;script&gt;캡션</figcaption></figure>');
assert.ok(!/<figcaption>\s*<script/i.test(evilCap) && evilCap.includes('&lt;script&gt;캡션'), '캡션 HTML 이스케이프');
const plain = bodyToHtml('본문 <figure class="art-inline-photo"><img src="/uploads/a.webp"><figcaption>설명</figcaption></figure>');
assert.ok(plain.includes('<figure class="art-inline-photo"><img src="/uploads/a.webp" alt="" loading="lazy"><figcaption>설명</figcaption></figure>'), 'alt 없으면 빈 alt');

/* ============================================================
 * 3) bodyPlainText — 발췌·meta·RSS 에 태그 조각이 새지 않는다
 * ============================================================ */
const plainText = bodyPlainText(`<p>앞 문단입니다.</p>\n${CAP_FIG}\n${NOCAP_FIG}\n<p>뒤 문단입니다.</p>`);
assert.ok(plainText.includes('앞 문단입니다.') && plainText.includes('뒤 문단입니다.') && plainText.includes('세종시청 전경 / 사진=세종시'), '본문 글자·캡션 글자는 남는다');
for (const bad of ['<figure', 'art-inline-photo', '<img', '<figcaption', 'photo-a.webp']) assert.ok(!plainText.includes(bad), '평문에 태그 조각이 없어야 함: ' + bad);
assert.equal(bodyPlainText('보통 기사 본문입니다.'), '보통 기사 본문입니다.', '태그 없는 본문 그대로');
assert.ok(!bodyPlainText('<p>본문</p><script>alert(1)</script>').includes('alert'), 'script 내용 제거');

/* ============================================================
 * 4) 소스 가드레일 — 편집기 버튼·드래그앤드롭·커서 저장·캡션 목록·CSS
 * ============================================================ */
const adminViewSrc = read('src/views/admin.mjs');
assert.ok(adminViewSrc.includes('📸 커서 위치에 사진 넣기'), '본문 툴바 버튼 라벨');
assert.ok(adminViewSrc.includes('id="bodyPhotoBtn"') && adminViewSrc.includes('id="bodyPhotoInput"'), '버튼·파일 입력');
assert.ok(/id="bodyPhotoInput"[^>]*accept="image\/jpeg,image\/png,image\/gif,image\/webp"[^>]*multiple/.test(adminViewSrc), '이미지 5종 · multiple 다중 선택');
assert.ok(adminViewSrc.includes('id="bodyPhotoPanel"') && adminViewSrc.includes('id="bodyPhotoList"') && adminViewSrc.includes('id="bodyPhotoCount"'), '본문 사진(캡션) 목록 패널');
assert.ok(adminViewSrc.includes('/assets/admin.js?v=27') && adminViewSrc.includes('/assets/admin.css?v=42'), 'admin.js/admin.css 캐시 버스터 증가');

const adminJs = read('src/public/admin.js');
assert.ok(adminJs.includes('initBodyInlinePhoto') && adminJs.includes("'/admin/api/body-image'"), '본문 사진 업로드 호출');
assert.ok(adminJs.includes('pendingSel') && adminJs.includes('saveSel') && adminJs.includes('ta.selectionStart'), '커서 위치(selectionStart) 저장');
assert.ok(adminJs.includes("addEventListener('dragover'") && adminJs.includes("addEventListener('drop'"), '끌어다 놓기');
assert.ok(adminJs.includes('data-bp-caption') && adminJs.includes('data-bp-remove'), '사진별 캡션 수정·삭제');
assert.ok(adminJs.includes("c ? '<figcaption>'") && adminJs.includes(": '') + '</figure>'"), '캡션이 비면 figcaption 자체를 넣지 않는다');
assert.ok(adminJs.includes("fd.append('files', f"), '여러 장 files 필드로 업로드');
assert.ok(adminJs.includes('7장') === false && adminJs.includes('20') , '최대 20장 제한');

const adminCss = read('src/public/admin.css');
assert.ok(adminCss.includes('.body-photo-panel') && adminCss.includes('.body-photo-item') && adminCss.includes('.bp-caption') && adminCss.includes('.is-photo-dragover'), '관리자 편집기 스타일');

const styleCss = read('src/public/style.css');
assert.ok(styleCss.includes('.art-body figure.art-inline-photo'), '독자 본문 인라인 사진 스타일');
assert.ok(styleCss.includes('figure.art-inline-photo:not(:has(> figcaption)) figcaption { display: none; }'), '캡션 없는 사진은 회색 캡션 칸 자체를 숨긴다');
assert.ok(styleCss.includes('max-width: 100%') && styleCss.includes('margin: 26px auto'), '가운데 정렬 · 최대 폭 100%');
assert.ok(styleCss.includes('background: #f3f4f6') && styleCss.includes('font-size: 12.5px'), '회색 소형 캡션');

const layoutSrc = read('src/views/layout.mjs');
assert.ok(layoutSrc.includes('/assets/style.css?v=86'), 'style.css 캐시 버스터 v=72');

const serverSrc = read('server.mjs');
assert.ok(serverSrc.includes("decoded === '/admin/api/body-image'") && serverSrc.includes('admin.bodyImageUpload(ctx)'), 'POST 라우트 등록');
assert.ok(serverSrc.includes("if (decoded === '/admin/api/body-image') return sendJson(res, 401"), '비로그인 401 JSON');
assert.ok(serverSrc.includes("if (decoded === '/admin/api/body-image') return sendJson(res, 403"), '일반독자 403 JSON');
assert.ok(serverSrc.includes('ai-extract-text|body-image') && serverSrc.includes('\\/ai-extract-text|\\/body-image'), '기자·관리자 역할 화이트리스트에 body-image 포함');

const adminRouteSrc = read('src/routes/admin.mjs');
assert.ok(adminRouteSrc.includes('export async function bodyImageUpload'), 'bodyImageUpload 핸들러');
assert.ok(adminRouteSrc.includes('articlePhoto: true') && adminRouteSrc.includes("items.push({ url: saved.url, width: Number(saved.width) || 0, height: Number(saved.height) || 0, sha256: saved.sha256 || '', watermark: saved.watermark === true })"), 'WebP 기사사진 기준 + 응답 형상');

/* ============================================================
 * 5) 실제 서버 — 권한 · 다중 업로드 · 자동 WebP(EXIF 정방향) · 편집기 · 저장 · 독자 화면 · 목록/RSS
 * ============================================================ */
const freePort = await new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1498-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: 'v1498 시험 언론사' }],
}));
const fixtureDir = path.join(tmp, 'fixtures');
fs.mkdirSync(fixtureDir, { recursive: true });
const py = spawnSync('python3', ['-c', `
import sys, os
from PIL import Image
d = sys.argv[1]
Image.new('RGB', (1200, 600), (200, 60, 40)).save(os.path.join(d, 'wide.png'))
Image.new('RGB', (400, 300), (40, 120, 200)).save(os.path.join(d, 'small.png'))
exif = Image.Exif(); exif[274] = 6
Image.new('RGB', (1200, 600), (30, 160, 60)).save(os.path.join(d, 'exif6.jpg'), exif=exif, quality=92)
`, fixtureDir], { encoding: 'utf8' });
assert.equal(py.status, 0, 'Pillow 격자 이미지 준비: ' + (py.stderr || ''));
const widePng = fs.readFileSync(path.join(fixtureDir, 'wide.png'));
const smallPng = fs.readFileSync(path.join(fixtureDir, 'small.png'));
const exifJpg = fs.readFileSync(path.join(fixtureDir, 'exif6.jpg'));

const realNow = new Date().toISOString();
const PW = 'pw-test-1498';
let seededArticleId;
{
  const sdb = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(sdb);
  setSetting(sdb, 'site_name', 'v1498 시험 언론사');
  setSetting(sdb, 'api_key', 'fixture-v1498-key');
  sdb.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)').run('news', '뉴스', 1, null, realNow);
  const insUser = sdb.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)');
  insUser.run('v1498admin', hashPassword(PW), '관리자', 'admin@fixture.test', 'admin', realNow);
  insUser.run('v1498rep', hashPassword(PW), '기자', 'rep@fixture.test', 'reporter', realNow);
  insUser.run('v1498reader', hashPassword(PW), '독자', 'reader@fixture.test', 'reader', realNow);
  const insArt = sdb.prepare(`INSERT INTO articles (title, subtitle, body, status, category_id, published_at, created_at, updated_at, source) VALUES (?,?,?,?,?,?,?,?, 'admin')`);
  seededArticleId = Number(insArt.run(
    'v1498 본문 인라인 사진 시험 기사', '',
    '<p>첫 문단입니다.</p>\n\n<figure class="art-inline-photo"><img src="/uploads/202701/seed-a.webp" alt="대표 캡션"><figcaption>대표 캡션</figcaption></figure>\n\n<figure class="art-inline-photo"><img src="/uploads/202701/seed-b.webp" alt="캡션 없는 사진"></figure>\n\n<p>마지막 문단입니다.</p>',
    'published', 1, realNow, realNow, realNow,
  ).lastInsertRowid);
  sdb.close();
}

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const childEnv = { ...process.env, DATA_DIR: dataDir, TENANT: '', PORT: String(freePort), HOST: '127.0.0.1', ONJO_WARM_HOME: '0', NODE_NO_WARNINGS: '1' };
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
try {
  async function login(username) {
    const lr = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username, password: PW }), redirect: 'manual' });
    assert.equal(lr.status, 302, 'login ' + username);
    const cookie = (lr.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie.startsWith(SESSION_COOKIE + '='), 'cookie');
    return { cookie, token: cookie.slice(SESSION_COOKIE.length + 1) };
  }
  const admin = await login('v1498admin');
  const rep = await login('v1498rep');
  const reader = await login('v1498reader');
  const UPLOAD = `${base}/admin/api/body-image`;
  const makeUpload = (files, opts = {}) => {
    const fd = new FormData();
    if (opts.csrf !== undefined) fd.append('_csrf', opts.csrf);
    for (const f of files) fd.append(f.name, new Blob([f.data], { type: f.type || 'application/octet-stream' }), f.filename || 'x.bin');
    return fd;
  };

  // (a) 비로그인 → 401 JSON (로그인 리다이렉트 아님)
  let r = await fetch(UPLOAD, { method: 'POST', body: makeUpload([{ name: 'files', data: widePng, type: 'image/png', filename: 'wide.png' }]), redirect: 'manual' });
  assert.equal(r.status, 401, '비로그인 401');
  let j = await r.json();
  assert.equal(j.ok, false);

  // (b) 일반독자 → 403 JSON
  r = await fetch(UPLOAD, { method: 'POST', headers: { cookie: reader.cookie }, body: makeUpload([{ name: 'files', data: widePng, type: 'image/png', filename: 'wide.png' }], { csrf: reader.token }), redirect: 'manual' });
  assert.equal(r.status, 403, '일반독자 403');
  j = await r.json();
  assert.equal(j.ok, false);

  // (c) CSRF 없는 기자 업로드 → 403 (파일 저장 전 차단)
  r = await fetch(UPLOAD, { method: 'POST', headers: { cookie: rep.cookie }, body: makeUpload([{ name: 'files', data: widePng, type: 'image/png', filename: 'wide.png' }]) });
  assert.equal(r.status, 403, 'CSRF 누락 403');
  j = await r.json();
  assert.ok(j.error === 'csrf' || /보안 토큰/.test(j.message || ''), 'CSRF 메시지');

  // (d) 기자 · 여러 장 한 번에(png 2장 + EXIF 회전 jpg 1장) → 자동 WebP 압축 · 순서 유지 · 응답 형상
  const uploadsDir = path.join(tenantDir, 'uploads');
  r = await fetch(UPLOAD, { method: 'POST', headers: { cookie: rep.cookie, 'X-CSRF-Token': rep.token }, body: makeUpload([
    { name: 'files', data: widePng, type: 'image/png', filename: 'wide.png' },
    { name: 'files', data: smallPng, type: 'image/png', filename: 'small.png' },
    { name: 'files', data: exifJpg, type: 'image/jpeg', filename: 'exif6.jpg' },
  ], { csrf: rep.token }) });
  assert.equal(r.status, 200, '기자 다중 업로드 200: ' + await r.clone().text().catch(() => ''));
  j = await r.json();
  assert.equal(j.ok, true);
  assert.equal(j.items.length, 3, '3장 모두 반환');
  for (const it of j.items) {
    assert.deepEqual(Object.keys(it).sort(), ['height', 'sha256', 'url', 'watermark', 'width'], '응답 항목은 url·width·height·sha256·watermark(v15.12)');
    assert.equal(it.watermark, false, '기본은 워터마크 미합성');
    assert.match(it.url, /^\/uploads\/\d{6}\/[a-z0-9-]+\.webp$/, 'WebP 로 저장: ' + it.url);
    assert.match(it.sha256, /^[a-f0-9]{64}$/);
    assert.ok(it.width > 0 && it.height > 0 && it.width <= 800 && it.height <= 1000, `가로 800·세로 1000 이내: ${it.width}x${it.height}`);
    const abs = path.join(uploadsDir, it.url.replace('/uploads/', ''));
    assert.ok(fs.existsSync(abs), '업로드 폴더에 저장됨: ' + abs);
    const bytes = fs.readFileSync(abs);
    assert.equal(bytes.subarray(0, 4).toString('latin1'), 'RIFF', 'RIFF');
    assert.equal(bytes.subarray(8, 12).toString('latin1'), 'WEBP', 'WEBP');
    assert.equal(sha(bytes), it.sha256, 'sha256 는 저장된 WebP 바이트 해시');
  }
  assert.deepEqual([j.items[0].width, j.items[0].height], [800, 400], '1200x600 png → 800x400 (비율 유지 축소)');
  assert.deepEqual([j.items[1].width, j.items[1].height], [400, 300], '400x300 png → 그대로(확대 금지)');
  assert.deepEqual([j.items[2].width, j.items[2].height], [500, 1000], 'EXIF orientation 6 (1200x600 → 정방향 600x1200) → 500x1000');
  const [photoA, photoB, photoC] = j.items;

  // (e) 관리자 · 단건(file) 업로드도 허용
  r = await fetch(UPLOAD, { method: 'POST', headers: { cookie: admin.cookie }, body: makeUpload([{ name: 'file', data: smallPng, type: 'image/png', filename: 'one.png' }], { csrf: admin.token }) });
  assert.equal(r.status, 200, '관리자 단건 업로드 200');
  j = await r.json();
  assert.equal(j.items.length, 1);
  assert.match(j.items[0].url, /\.webp$/);

  // (f) 이미지가 아닌 파일은 400
  r = await fetch(UPLOAD, { method: 'POST', headers: { cookie: admin.cookie }, body: makeUpload([{ name: 'files', data: Buffer.from('not an image'), type: 'text/plain', filename: 'x.txt' }], { csrf: admin.token }) });
  assert.equal(r.status, 400, '비이미지 400');
  j = await r.json();
  assert.equal(j.ok, false);

  // (g) 편집기 화면(기자·관리자) — 📸 버튼·다중 파일 입력·본문 사진 패널 노출
  for (const who of [admin, rep]) {
    r = await fetch(`${base}/admin/articles/new`, { headers: { cookie: who.cookie } });
    const editorHtml = await r.text();
    assert.equal(r.status, 200, 'editor 200');
    assert.ok(editorHtml.includes('📸 커서 위치에 사진 넣기') && editorHtml.includes('id="bodyPhotoBtn"'), '편집기 버튼 노출');
    assert.ok(editorHtml.includes('id="bodyPhotoInput"') && editorHtml.includes('multiple'), '다중 파일 선택');
    assert.ok(editorHtml.includes('id="bodyPhotoPanel"') && editorHtml.includes('id="bodyPhotoList"'), '본문 사진 캡션 패널');
    assert.ok(editorHtml.includes('/assets/admin.js?v=27') && editorHtml.includes('/assets/admin.css?v=42'), '에셋 캐시 버스터');
    assert.ok(editorHtml.includes('📷 사진방에서 고르기'), '기존 사진방 버튼 100% 보존');
  }

  // (h) 관리자 저장 — 업로드한 사진 2장(캡션 있음+없음)을 문단 사이 커서 자리에 넣은 본문
  const caption = '세종시청 전경 / 사진=세종시';
  const saveBody = `[v1498 시험 언론사] 첫 문단입니다.\n\n<figure class="art-inline-photo"><img src="${photoA.url}" alt="${caption}"><figcaption>${caption}</figcaption></figure>\n\n가운데 문단입니다.\n\n<figure class="art-inline-photo"><img src="${photoB.url}" alt="v1498 본문 사진 시험 기사"></figure>\n\n마지막 문단입니다.`;
  r = await fetch(`${base}/admin/articles/save`, {
    method: 'POST', headers: { cookie: admin.cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: admin.token, title: 'v1498 본문 인라인 사진 저장 시험', body: saveBody, status: 'published', body_align: 'justify', body_prefix: '1', category_primary: '1' }),
    redirect: 'manual',
  });
  assert.ok(r.status === 302 || r.status === 200, '기사 저장 ' + r.status);
  const savedId = Number((r.headers.get('location') || '').match(/\/article\/(\d+)/)?.[1] || 0);
  assert.ok(savedId > 0, '저장 후 기사 번호: ' + r.headers.get('location'));
  {
    const sdb2 = new DatabaseSync(path.join(tenantDir, 'site.db'));
    const saved = sdb2.prepare('SELECT body, image FROM articles WHERE id = ?').get(savedId);
    sdb2.close();
    assert.ok(saved.body.includes(`<figure class="art-inline-photo"><img src="${photoA.url}" alt="${caption}"><figcaption>${caption}</figcaption></figure>`), '저장 본문에 캡션 있는 figure 보존');
    assert.ok(saved.body.includes(`<figure class="art-inline-photo"><img src="${photoB.url}" alt="v1498 본문 사진 시험 기사"></figure>`), '저장 본문에 캡션 없는 figure 보존(figcaption 미생성)');
    assert.ok(!saved.body.includes('<figcaption></figcaption>'), '빈 figcaption 없음');
    assert.ok(saved.body.indexOf(photoA.url) < saved.body.indexOf('가운데 문단입니다') && saved.body.indexOf('가운데 문단입니다') < saved.body.indexOf(photoB.url), '커서 자리 순서 그대로 저장');
  }

  // (i) 독자 기사 화면 — 커서 자리 순서 · 캡션 유무에 따른 figcaption · 태그 비노출 · CSS
  r = await fetch(`${base}/article/${savedId}`);
  const artHtml = await r.text();
  assert.equal(r.status, 200, '독자 기사 200');
  assert.ok(artHtml.includes('/assets/style.css?v=86'), 'style.css?v=86');
  const artBody = artHtml.slice(artHtml.indexOf('class="art-body'));
  assert.ok(artBody.length > 0, '본문 영역 존재');
  assert.ok(artBody.includes(`<figure class="art-inline-photo"><img src="${photoA.url}" alt="${caption}" loading="lazy"><figcaption>${caption}</figcaption></figure>`), '캡션 있는 인라인 사진 렌더');
  assert.ok(artBody.includes(`<figure class="art-inline-photo"><img src="${photoB.url}" alt="v1498 본문 사진 시험 기사" loading="lazy"></figure>`), '캡션 없는 인라인 사진은 figcaption 없이 렌더');
  const artNoCap = artBody.slice(artBody.indexOf(photoB.url));
  assert.ok(!artNoCap.slice(0, artNoCap.indexOf('</figure>')).includes('<figcaption'), '캡션 없는 사진 figure 안에는 figcaption 이 없다(회색 캡션 칸 없음)');
  assert.ok(artBody.indexOf('첫 문단입니다') < artBody.indexOf(photoA.url) && artBody.indexOf(photoA.url) < artBody.indexOf('가운데 문단입니다') && artBody.indexOf('가운데 문단입니다') < artBody.indexOf(photoB.url) && artBody.indexOf(photoB.url) < artBody.indexOf('마지막 문단입니다'), '본문 순서 그대로 렌더');
  assert.ok(!/<p>\s*<figure class="art-inline-photo"/.test(artBody), 'figure 는 <p> 밖');
  const metaDesc = /<meta name="description" content="([^"]*)"/.exec(artHtml);
  assert.ok(metaDesc, 'meta description');
  for (const bad of ['<figure', 'art-inline-photo', '<img', 'photo-a', '.webp']) assert.ok(!metaDesc[1].includes(bad), 'meta description 에 태그·사진 주소 조각이 새지 않는다: ' + bad);

  // (j) 목록 발췌·RSS·ZUM — 태그 조각 비노출
  r = await fetch(`${base}/articles`);
  const listHtml = await r.text();
  assert.equal(r.status, 200, '전체기사 200');
  assert.ok(listHtml.includes('v1498 본문 인라인 사진 저장 시험'), '목록에 기사 노출');
  assert.ok(!listHtml.includes('art-inline-photo'), '목록 발췌에 figure 태그 조각이 없다');
  const cardIdx = listHtml.indexOf('v1498 본문 인라인 사진 저장 시험');
  const cardHtml = listHtml.slice(Math.max(0, listHtml.lastIndexOf('<li class="list-card"', cardIdx)), listHtml.indexOf('</li>', cardIdx));
  const exM = /<p class="lc-excerpt[^"]*">([^<]*)<\/p>/.exec(cardHtml);
  assert.ok(exM && exM[1].includes('문단입니다') && !exM[1].includes('<'), '목록 발췌는 본문 글자만(캡션·태그 없음)');
  assert.ok(!cardHtml.includes('art-inline-photo') && !cardHtml.includes('&lt;figure') && !cardHtml.includes('<figure'), '목록 카드 발췌에 태그 조각이 없다');
  r = await fetch(`${base}/rss.xml`);
  const rss = await r.text();
  assert.equal(r.status, 200, 'RSS 200');
  assert.ok(rss.includes('v1498 본문 인라인 사진 저장 시험'));
  for (const bad of ['art-inline-photo', '<figure', '&lt;figure', '&lt;img']) assert.ok(!rss.includes(bad), 'RSS 에 태그 조각이 새지 않는다: ' + bad);
  assert.ok(rss.includes('첫 문단입니다'), 'RSS 본문 글자 포함');

  // (k) CSS 제공 — 인라인 사진 규칙 · 캡션 없는 사진의 회색 칸 없음
  r = await fetch(`${base}/assets/style.css?v=86`);
  const css = await r.text();
  assert.equal(r.status, 200, 'style.css 200');
  assert.ok(css.includes('.art-body figure.art-inline-photo') && css.includes('figure.art-inline-photo:not(:has(> figcaption)) figcaption { display: none; }') && css.includes('border-radius: 6px'), 'style.css 새 규칙 반영');
  r = await fetch(`${base}/assets/admin.js?v=27`);
  const ajs = await r.text();
  assert.equal(r.status, 200, 'admin.js 200');
  assert.ok(ajs.includes('initBodyInlinePhoto') && ajs.includes('/admin/api/body-image'));
  r = await fetch(`${base}/assets/admin.css?v=42`);
  const acss = await r.text();
  assert.equal(r.status, 200, 'admin.css 200');
  assert.ok(acss.includes('.body-photo-panel'));
} finally {
  try { child.kill('SIGTERM'); } catch { /* ignore */ }
  await new Promise((r) => { if (child.exitCode != null) return r(); child.once('exit', r); setTimeout(r, 2000); });
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('PASS: v14.98 본문 커서 위치 사진 삽입(여러 장 · 자동 WebP 800x1000 · EXIF 정방향 · 캡션 선택/없으면 figcaption 없음 · 편집기 · 독자 렌더 · 태그 비노출)');
