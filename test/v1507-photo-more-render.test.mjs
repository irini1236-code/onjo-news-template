// v15.07: 🖼️ 본문 끝 '※ 사진 더보기: https://media.onjo.kr/…webp …' 생 URL 자동 사진 복원 + bodyPlainText 정제 + 괄호 파일명 잔여물 정리
//   ① expandPhotoMoreLinks — 단일/다중(3개+)/최대 다량 URL → <figure class="art-inline-photo"><img … loading="lazy"></figure> (캡션 없음 → figcaption 없음)
//   ② 중복 제거 — 같은 기사 내 반복 URL · 대표 사진(representativeImage) · 기존 <img src> 와 겹치면 건너뜀
//   ③ 공백 변형(※사진더보기: · ※  사진  더보기 :) · 끝 문장부호 · 기존 v14.98 <figure> 무손상
//   ④ 보안 — javascript: / data: / 외부 호스트 / 비이미지 확장자 / 자격증명·포트 URL 거부 + alt HTML 이스케이프
//   ⑤ stripLegacyAttachmentMarks — 옛 첨부 괄호 파일명([80-20230420092804.jpg]) 렌더 사본에서 제거
//   ⑥ bodyPlainText · listExcerpt — meta description · 목록 요약 · RSS 에 '※ 사진 더보기: URL'·괄호 파일명 비노출
//   ⑦ 실제 서버 — 단일/다중/대표중복/일반/v14.98 인라인/greeting_box/XSS/괄호 파일명 기사 렌더 · DB 원문 불변
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, setSetting } from '../src/db.mjs';
import {
  expandPhotoMoreLinks, stripLegacyAttachmentMarks, stripPhotoMorePlainText, photoMoreImageUrl, bodyToHtml, bodyPlainText,
} from '../src/util.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const M = 'https://media.onjo.kr';

/* ============================================================
 * 1) expandPhotoMoreLinks — 단일 · 다중 · 공백 변형 · 캡션 없음
 * ============================================================ */
const U1 = `${M}/fixture/data/editor/2401/a1.webp`;
const U2 = `${M}/fixture/data/editor/2401/a2.webp`;
const U3 = `${M}/fixture/data/editor/2401/a3.jpg`;
const U4 = `${M}/fixture/data/editor/2401/a4.jpeg`;
const U5 = `${M}/fixture/data/editor/2401/a5.png`;
const U6 = `${M}/fixture/data/editor/2401/a6.gif`;

// 단일 URL
const one = expandPhotoMoreLinks(`첫 문단입니다.\n\n둘째 문단입니다.\n※ 사진 더보기: ${U1}`, { alt: '기사 제목' });
assert.ok(one.includes(`<figure class="art-inline-photo"><img src="${U1}" alt="기사 제목" loading="lazy"></figure>`), '단일 URL → figure.art-inline-photo + alt=기사 제목 + loading=lazy');
assert.ok(!one.includes('※') && !one.includes('사진 더보기') && !one.includes('media.onjo.kr"'), '생 ' + '※ 사진 더보기' + ' 줄은 남지 않는다');
assert.ok(one.indexOf('첫 문단입니다') < one.indexOf('둘째 문단입니다') && one.indexOf('둘째 문단입니다') < one.indexOf(U1), '본문 글 뒤에 사진이 온다');
assert.ok(!one.includes('<figcaption'), '캡션 없는 사진에는 figcaption 자체가 없다(빈 회색 캡션칸 0)');

// 다중 URL(3개+) · 확장자 5종 · 끝 문장부호 제거
const multi = expandPhotoMoreLinks(`본문입니다.\n※ 사진 더보기: ${U1}, ${U2}. ${U3}; ${U4} ${U5} ${U6})`, { alt: '제목' });
for (const u of [U1, U2, U3, U4, U5, U6]) assert.ok(multi.includes(`<img src="${u}"`), '다중 URL 모두 복원: ' + u);
assert.equal((multi.match(/class="art-inline-photo"/g) || []).length, 6, '6장 모두 figure 로');
assert.ok(!multi.includes('.webp,') && !multi.includes('.jpg;'), 'URL 끝 문장부호는 떼어낸다');

// 최대 28개(실측 최대) 한 줄 전부 · 프로토콜 http → https 정규화
const many = Array.from({ length: 28 }, (_, i) => `http://media.onjo.kr/fixture/news/photo/2401/img_${i}.webp`).join(' ');
const manyOut = expandPhotoMoreLinks(`본문.\n※ 사진 더보기: ${many}`, { alt: '많은 사진' });
assert.equal((manyOut.match(/class="art-inline-photo"/g) || []).length, 28, '한 줄 28개 URL 전부 복원');
assert.ok(manyOut.includes('src="https://media.onjo.kr/fixture/news/photo/2401/img_27.webp"'), 'http → https 정규화');
assert.ok(!manyOut.includes('http://media.onjo.kr'), 'http 주소를 그대로 내보내지 않는다');

// 공백 변형 — 공백 0~27칸 · nbsp/전각공백 · '※사진더보기:' · '더보기 :'
for (const line of [
  `※ 사진 더보기:${U1}`,
  `※ 사진 더보기:                          ${U1}`,
  `  \u00a0※\u00a0사진\u3000더보기: ${U1}`,
  `※사진더보기:${U1}`,
  `※  사진  더보기  :  ${U1}`,
]) {
  const out = expandPhotoMoreLinks(`본문.\n${line}`, { alt: 't' });
  assert.ok(out.includes(`src="${U1}"`) && !out.includes('더보기'), '공백 변형 흡수: ' + JSON.stringify(line.slice(0, 24)));
}

// 앞 줄에 다른 글이 붙어 있는 '※' 문장은 사진 더보기 줄이 아니다(그대로 보존)
const otherNote = expandPhotoMoreLinks('본문.\n※ 이 기사는 연구원 자문을 받아 작성했습니다.', { alt: 't' });
assert.ok(otherNote.includes('※ 이 기사는 연구원 자문을 받아 작성했습니다.'), '사진 더보기 가 아닌 ※ 줄은 그대로');
const noUrlNote = expandPhotoMoreLinks('본문.\n※ 사진 더보기: 관련 사진이 없습니다.', { alt: 't' });
assert.ok(noUrlNote.includes('※ 사진 더보기: 관련 사진이 없습니다.'), 'URL 이 전혀 없는 줄은 그대로');

/* ============================================================
 * 2) 중복 제거 — 같은 글 내 반복 · 대표 사진 · 기존 <img src>
 * ============================================================ */
const dup = expandPhotoMoreLinks(`본문.\n※ 사진 더보기: ${U1} ${U2} ${U1} ${U3} ${U2}`, { alt: 't' });
assert.equal((dup.match(new RegExp(U1.replace(/[.]/g, '\\.'), 'g')) || []).length, 1, '같은 URL 이 두 번 나와도 한 번만');
assert.equal((dup.match(new RegExp(U2.replace(/[.]/g, '\\.'), 'g')) || []).length, 1, '두 번째 URL 도 한 번만');
assert.equal((dup.match(/class="art-inline-photo"/g) || []).length, 3, '고유 URL 3장만');

const rep = expandPhotoMoreLinks(`본문.\n※ 사진 더보기: ${U1} ${U2}`, { alt: 't', representativeImage: U2 });
assert.ok(!rep.includes(`src="${U2}"`) && rep.includes(`src="${U1}"`), '대표 사진과 같은 URL 은 중복 노출하지 않는다');
const repHttp = expandPhotoMoreLinks(`본문.\n※ 사진 더보기: ${U1} ${U2}`, { alt: 't', representativeImage: U2.replace('https://', 'http://') });
assert.ok(!repHttp.includes(`src="${U2}"`), '대표 사진이 http 여도 같은 사진으로 보고 거른다');
const repAll = expandPhotoMoreLinks(`본문.\n※ 사진 더보기: ${U1}`, { alt: 't', representativeImage: U1 });
assert.ok(!repAll.includes('<figure') && !repAll.includes('※'), '모두 대표 사진과 겹치면 사진 없이 줄만 사라진다');

const withImg = expandPhotoMoreLinks(`본문 <img src="${U3}" alt="기존 사진"> 끝.\n※ 사진 더보기: ${U3} ${U4}`, { alt: 't' });
assert.ok(withImg.includes('<img src="' + U3 + '" alt="기존 사진">'), '기존 <img> 태그는 그대로');
assert.ok(!withImg.includes(`src="${U3}" loading`), '기존 <img> 와 같은 URL 은 figure 로 또 넣지 않는다');
assert.ok(withImg.includes(`src="${U4}"`), '겹치지 않는 URL 은 복원');

/* ============================================================
 * 3) 기존 v14.98 <figure> 무손상 · 멱등
 * ============================================================ */
const INLINE = `<figure class="art-inline-photo"><img src="${M}/fixture/tenants/uploads/2027/01/inline-a.webp" alt="인라인 캡션"><figcaption>인라인 캡션 / 사진=시험</figcaption></figure>`;
const keep = expandPhotoMoreLinks(`앞 문단.\n\n${INLINE}\n\n끝 문단.\n※ 사진 더보기: ${U1} ${M}/fixture/tenants/uploads/2027/01/inline-a.webp`, { alt: 't' });
assert.ok(keep.includes(INLINE), 'v14.98 인라인 figure 는 글자 하나까지 그대로');
assert.ok(keep.includes(`<figure class="art-inline-photo"><img src="${U1}" alt="t" loading="lazy"></figure>`), '사진 더보기 URL 은 새 figure 로');
assert.equal((keep.match(/inline-a\.webp/g) || []).length, 1, '인라인 사진 URL 이 사진 더보기 줄에 또 있어도 중복하지 않는다');
assert.equal(expandPhotoMoreLinks(keep, { alt: 't' }), keep, '두 번 적용해도 그대로(멱등)');
const inFig = expandPhotoMoreLinks('<figure class="art-inline-photo"><img src="/uploads/x.webp" alt="x"><figcaption>※ 사진 더보기: ' + U1 + '</figcaption></figure>', { alt: 't' });
assert.ok(inFig.includes('※ 사진 더보기: ' + U1), '기존 figure 안쪽 글자는 건드리지 않는다');

/* ============================================================
 * 4) 보안 — 위험 주소·외부 호스트 거부 · alt 이스케이프
 * ============================================================ */
const bad = expandPhotoMoreLinks(`본문.\n※ 사진 더보기: javascript:alert(1) data:image/png;base64,AAAA https://evil.example/x.webp https://media.onjo.kr/fixture/a.svg https://user:pw@media.onjo.kr/fixture/a.webp https://media.onjo.kr:8443/fixture/a.webp https://media.onjo.kr/fixture/../secret.webp //media.onjo.kr/fixture/proto.webp ftp://media.onjo.kr/fixture/a.webp ${U1}`, { alt: 't' });
assert.ok(bad.includes(`src="${U1}"`), '허용 URL 은 복원');
assert.equal((bad.match(/<img/g) || []).length, 1, '거부된 주소는 figure 를 만들지 않는다');
for (const s of ['javascript:', 'data:image', 'evil.example', '.svg', 'user:pw', ':8443', 'secret.webp', 'proto.webp']) {
  assert.ok(!bad.includes(s), '거부되어야 함: ' + s);
}
assert.equal(photoMoreImageUrl('javascript:alert(1)'), '', 'javascript: 거부');
assert.equal(photoMoreImageUrl('data:image/webp;base64,AAAA'), '', 'data: 거부');
assert.equal(photoMoreImageUrl('https://media.onjo.kr.evil.com/a.webp'), '', '호스트 접미사 속임수 거부');
assert.equal(photoMoreImageUrl('https://media.onjo.kr/a.webp" onerror="alert(1)'), '', '따옴표·이벤트 주입 거부');
assert.equal(photoMoreImageUrl('https://media.onjo.kr/a.svg'), '', '이미지 확장자 외 거부');
assert.equal(photoMoreImageUrl(U1), U1, '허용 URL 통과');

const altBad = expandPhotoMoreLinks(`본문.\n※ 사진 더보기: ${U1}`, { alt: '<img src=x onerror="alert(2)">' });
assert.ok(!altBad.includes('<img src=x') && altBad.includes('alt="&lt;img src=x onerror=&quot;alert(2)&quot;&gt;"'), 'alt HTML 이스케이프');
const xssLine = expandPhotoMoreLinks(`본문.\n※ 사진 더보기: javascript:alert(1)`, { alt: 't' });
assert.ok(!xssLine.includes('javascript:') && !xssLine.includes('더보기'), 'URL 처럼 보이는 위험 주소 줄은 통째로 버린다');

/* ============================================================
 * 5) stripLegacyAttachmentMarks — 옛 괄호 파일명 잔여물
 * ============================================================ */
assert.equal(stripLegacyAttachmentMarks('[80-20230420092804.jpg]\n본문 첫 줄입니다.\n둘째 줄'), '본문 첫 줄입니다.\n둘째 줄', '첫머리 괄호 파일명 제거 + 본문 유지');
assert.equal(stripLegacyAttachmentMarks('본문 [12-20240101123045.webp] 뒤'), '본문 뒤', '본문 중간 괄호 파일명도 제거');
assert.equal(stripLegacyAttachmentMarks('[사진] 본문 [2024-01-01] [1-123.jpg]'), '[사진] 본문 [2024-01-01] [1-123.jpg]', '괄호 파일명 패턴이 아니면 그대로');
const brk = expandPhotoMoreLinks(stripLegacyAttachmentMarks(`[80-20230420092804.jpg]\n본문.\n※ 사진 더보기: ${U1}`), { alt: 't' });
assert.ok(!brk.includes('20230420092804') && brk.includes('본문.') && brk.includes(U1), '괄호 파일명 정리 뒤에도 사진 복원');

/* ============================================================
 * 6) bodyPlainText · stripPhotoMorePlainText — 발췌·meta·RSS 정제
 * ============================================================ */
const plain = bodyPlainText(`첫 문단입니다.\n\n둘째 문단입니다.\n※ 사진 더보기: ${U1} ${U2}`);
assert.equal(plain, '첫 문단입니다. 둘째 문단입니다.', '생 URL 줄이 평문에 새지 않는다');
const plainBrk = bodyPlainText(`[80-20230420092804.jpg]\n본문 글입니다.\n※ 사진 더보기: ${U1}`);
assert.equal(plainBrk, '본문 글입니다.', '괄호 파일명 잔여물도 평문에서 제거');
const plainHtml = bodyPlainText(`<p>앞 문단.</p>\n${INLINE}\n<p>뒤 문단.</p>\n<p>※ 사진 더보기: ${U1}</p>`);
assert.ok(plainHtml.includes('앞 문단.') && plainHtml.includes('인라인 캡션 / 사진=시험') && !plainHtml.includes('media.onjo.kr') && !plainHtml.includes('※'), 'HTML 본문 + 사진 더보기 줄 → 글자만');
assert.equal(stripPhotoMorePlainText('보통 기사 본문입니다.'), '보통 기사 본문입니다.', '일반 문장 그대로');
assert.equal(bodyPlainText('※ 사진 더보기: https://media.onjo.kr/a/b.webp'), '', '사진 더보기 줄만 있으면 빈 문자열');

/* ============================================================
 * 7) 소스 가드레일 — 3곳 공통 util·pages 배선
 * ============================================================ */
const utilSrc = read('src/util.mjs');
assert.ok(utilSrc.includes('v15.07: 본문 끝') && utilSrc.includes('export function expandPhotoMoreLinks') && utilSrc.includes('export function photoMoreImageUrl') && utilSrc.includes('export function stripLegacyAttachmentMarks') && utilSrc.includes('export function stripPhotoMorePlainText') && utilSrc.includes('export function stripPhotoMoreLines'), 'util: v15.07 헬퍼 export');
assert.ok(utilSrc.includes('return stripPhotoMorePlainText(s);'), 'util: bodyPlainText 가 stripPhotoMorePlainText 를 거친다');
assert.ok(utilSrc.includes("const PHOTO_MORE_HOSTS = ['media.onjo.kr'];"), 'util: media.onjo.kr 화이트리스트');
const pagesSrc = read('src/views/pages.mjs');
assert.ok(pagesSrc.includes('expandPhotoMoreLinks, stripLegacyAttachmentMarks, stripPhotoMorePlainText'), 'pages: util import');
assert.ok(pagesSrc.includes('rawBody = stripLegacyAttachmentMarks(rawBody).trim();'), 'pages: 렌더 사본 괄호 파일명 정리');
assert.ok(pagesSrc.includes('rawBody = expandPhotoMoreLinks(rawBody, { alt: a.title, representativeImage'), 'pages: 본문 사진 더보기 자동 복원 호출');
assert.ok(pagesSrc.includes('text = stripPhotoMorePlainText(text);'), 'pages: listExcerpt 평문 정리');
assert.ok(pagesSrc.includes('text = stripPhotoMoreLines(text);'), 'pages: listExcerpt 발췌 전 사진 더보기 줄 제거');
assert.ok(pagesSrc.includes('const bodyHtml = bodyToHtml(rawBody, prefixHtml);'), 'pages: 복원한 렌더 사본을 bodyToHtml 로');
// DB 원문을 저장·수정하는 곳(라우트)에서는 '※ 사진 더보기' 를 지우거나 바꾸지 않는다
const apiSrc = read('src/routes/api.mjs');
assert.ok(!apiSrc.includes('expandPhotoMoreLinks') && !apiSrc.includes('stripLegacyAttachmentMarks'), 'api: DB 원문 무수정(렌더 전용)');

/* ============================================================
 * 8) 실제 서버 — 기사 화면 렌더 · 평문 비노출 · DB 원문 불변
 * ============================================================ */
const freePort = await new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1507-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: 'v1507 시험 언론사' }],
}));
const realNow = new Date().toISOString();
const ids = {};
{
  const sdb = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(sdb);
  setSetting(sdb, 'site_name', 'v1507 시험 언론사');
  sdb.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)').run('news', '뉴스', 1, null, realNow);
  const insArt = sdb.prepare(`INSERT INTO articles (title, subtitle, body, status, category_id, published_at, created_at, updated_at, source, image, body_layout) VALUES (?,?,?,?,?,?,?,?, 'admin', ?, ?)`);
  const seed = (key, title, body, image = '', layout = '') => {
    ids[key] = Number(insArt.run(title, '', body, 'published', 1, realNow, realNow, realNow, image, layout).lastInsertRowid);
  };
  seed('single', 'v1507 단일 사진 기사', `첫 문단입니다.\n\n둘째 문단입니다.\n※ 사진 더보기: ${M}/fixture/data/editor/2401/s1.webp`);
  seed('multi', 'v1507 다중 중복 사진 기사', `본문 문단입니다.\n※ 사진 더보기: ${M}/fixture/data/editor/2401/m1.webp ${M}/fixture/data/editor/2401/m2.webp ${M}/fixture/data/editor/2401/m3.webp ${M}/fixture/data/editor/2401/m1.webp`);
  seed('repdup', 'v1507 대표사진 중복 기사', `대표 사진이 있는 기사입니다.\n※ 사진 더보기: ${M}/fixture/data/editor/2401/r1.webp ${M}/fixture/data/editor/2401/rep.webp`, `${M}/fixture/data/editor/2401/rep.webp`);
  seed('normal', 'v1507 일반 대표사진 기사', '일반 기사 첫 문단입니다.\n\n일반 기사 둘째 문단입니다.', `${M}/fixture/tenants/uploads/2027/01/normal-rep.webp`);
  seed('inline', 'v1507 인라인 사진 기사', `앞 문단입니다.\n\n<figure class="art-inline-photo"><img src="${M}/fixture/tenants/uploads/2027/01/inline-a.webp" alt="인라인 캡션"><figcaption>인라인 캡션 / 사진=시험</figcaption></figure>\n\n끝 문단입니다.\n※ 사진 더보기: ${M}/fixture/data/editor/2401/e1.webp ${M}/fixture/tenants/uploads/2027/01/inline-a.webp`);
  seed('greeting', 'v1507 신년사 인사말 시험', `존경하는 시민 여러분.\n\n새해 복 많이 받으십시오.\n※ 사진 더보기: ${M}/fixture/data/editor/2401/f1.webp`, '', 'greeting_box');
  seed('xss', 'v1507 위험 주소 기사', `본문입니다.\n※ 사진 더보기: javascript:alert(1) data:image/png;base64,AAAA https://evil.example/x.webp ${M}/fixture/data/editor/2401/g1.svg ${M}/fixture/data/editor/2401/g2.webp`);
  seed('bracket', 'v1507 괄호 파일명 기사', `[80-20230420092804.jpg]\n본문 첫 줄입니다.\n\n본문 둘째 줄입니다.\n※ 사진 더보기: ${M}/fixture/data/editor/2401/h1.webp`);
  seed('tight', 'v1507 공백 없는 변형 기사', `본문입니다.\n   ※   사진   더보기 :   ${M}/fixture/data/editor/2401/i1.webp`);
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
const countIn = (s, needle) => s.split(needle).length - 1;
const bodyOf = (html) => {
  const start = html.indexOf('class="art-body');
  assert.ok(start >= 0, 'art-body 영역');
  const end = html.indexOf('class="art-ending"', start);
  return html.slice(start, end > start ? end : undefined);
};
try {
  // (a) 단일 URL 기사 — 생 URL 텍스트 0 · figure 1장 · 캡션 없음(figcaption 없음) · meta description 정제
  let r = await fetch(`${base}/article/${ids.single}`);
  assert.equal(r.status, 200, '단일 기사 200');
  let html = await r.text();
  let body = bodyOf(html);
  assert.ok(body.includes(`<figure class="art-inline-photo"><img src="${M}/fixture/data/editor/2401/s1.webp" alt="v1507 단일 사진 기사" loading="lazy"></figure>`), '단일 URL → figure 사진 복원');
  assert.ok(!body.includes('※') && !body.includes('사진 더보기'), '생 ' + '※ 사진 더보기' + ' 텍스트 0');
  assert.ok(body.includes('첫 문단입니다.') && body.includes('둘째 문단입니다.'), '본문 글 보존');
  assert.ok(!body.includes('<figcaption'), '캡션 없는 사진에는 회색 캡션칸이 없다');
  assert.ok(!/<p>\s*<figure/.test(body), 'figure 는 <p> 밖의 블록');
  let meta = (/<meta name="description" content="([^"]*)"/.exec(html) || [])[1] || '';
  assert.ok(meta.includes('첫 문단입니다') && !meta.includes('※') && !meta.includes('media.onjo.kr') && !meta.includes('.webp'), 'meta description 에 생 URL 이 새지 않는다');
  let og = (/property="og:description" content="([^"]*)"/.exec(html) || [])[1] || '';
  assert.ok(!og.includes('media.onjo.kr') && !og.includes('※'), 'og:description 정제');

  // (b) 다중 + 한 글 안 중복 URL — m1 은 한 번만
  r = await fetch(`${base}/article/${ids.multi}`);
  html = await r.text();
  body = bodyOf(html);
  assert.equal(countIn(body, 'class="art-inline-photo"'), 3, '중복 제외 고유 3장만 figure');
  assert.equal(countIn(body, '/2401/m1.webp'), 1, '반복 URL 은 한 번만');
  assert.ok(body.includes('/2401/m2.webp') && body.includes('/2401/m3.webp'), '나머지 사진 모두');
  assert.ok(!body.includes('※') && !body.includes('더보기'), '생 URL 텍스트 0');

  // (c) 대표 사진과 같은 URL 제외 — 대표 사진은 art-figure 로 한 번, 본문 인라인에는 r1 만
  r = await fetch(`${base}/article/${ids.repdup}`);
  html = await r.text();
  body = bodyOf(html);
  assert.equal(countIn(body, 'class="art-inline-photo"'), 1, '대표 사진과 겹치는 URL 은 인라인으로 또 넣지 않는다');
  assert.ok(body.includes('/2401/r1.webp') && !body.includes('/2401/rep.webp'), '본문 사진은 r1 만, rep 은 본문에 없음');
  assert.ok(countIn(html, '/fixture/data/editor/2401/rep.webp') >= 1, '대표 사진은 화면 어딘가에 한 번은 보인다');
  assert.ok(!body.includes('※') && !body.includes('더보기'));

  // (d) 정상 기사 회귀 0 — 사진 더보기 없는 기사는 그대로(인라인 figure 0 · 대표사진 figure 유지)
  r = await fetch(`${base}/article/${ids.normal}`);
  html = await r.text();
  body = bodyOf(html);
  assert.equal(countIn(body, 'art-inline-photo'), 0, '일반 기사에는 인라인 사진이 생기지 않는다');
  assert.ok(body.includes('일반 기사 첫 문단입니다.') && body.includes('일반 기사 둘째 문단입니다.'), '본문 그대로');
  assert.ok(html.includes('/fixture/tenants/uploads/2027/01/normal-rep.webp'), '일반 기사 대표 사진 그대로');

  // (e) v14.98 인라인 사진 기사 회귀 0 — 기존 figure(캡션 포함) 그대로 + 새 사진만 추가
  r = await fetch(`${base}/article/${ids.inline}`);
  html = await r.text();
  body = bodyOf(html);
  assert.ok(body.includes(`<figure class="art-inline-photo"><img src="${M}/fixture/tenants/uploads/2027/01/inline-a.webp" alt="인라인 캡션" loading="lazy"><figcaption>인라인 캡션 / 사진=시험</figcaption></figure>`), 'v14.98 인라인 figure·캡션 그대로');
  assert.equal(countIn(body, '/inline-a.webp'), 1, '인라인 사진 URL 이 사진 더보기 줄과 겹쳐도 한 번만');
  assert.ok(body.includes(`<figure class="art-inline-photo"><img src="${M}/fixture/data/editor/2401/e1.webp" alt="v1507 인라인 사진 기사" loading="lazy"></figure>`), '새 사진은 캡션 없이 추가');
  assert.ok(!body.includes('※') && !body.includes('더보기'));

  // (f) greeting_box — 원문 글 보존 + 끝 사진만 복원
  r = await fetch(`${base}/article/${ids.greeting}`);
  html = await r.text();
  body = bodyOf(html);
  assert.ok(body.includes('art-greeting'), 'greeting_box 레이아웃 유지');
  assert.ok(body.includes('존경하는 시민 여러분.') && body.includes('새해 복 많이 받으십시오.'), '신년사 원문 글 보존');
  assert.ok(body.includes('/2401/f1.webp') && countIn(body, 'class="art-inline-photo"') === 1, '신년사 끝 사진 복원');
  assert.ok(!body.includes('※') && !body.includes('더보기'), '신년사 본문에도 생 URL 없음');

  // (g) 위험 주소 차단 — 허용 URL(g2)만, javascript:/data:/외부 호스트/.svg 없음
  r = await fetch(`${base}/article/${ids.xss}`);
  html = await r.text();
  body = bodyOf(html);
  assert.equal(countIn(body, 'class="art-inline-photo"'), 1, '허용 URL 1장만 figure');
  assert.ok(body.includes('/2401/g2.webp'), 'media.onjo.kr webp 는 복원');
  for (const s of ['javascript:', 'data:image', 'evil.example', '.svg', '더보기']) assert.ok(!body.includes(s), '본문에 새지 않아야 함: ' + s);

  // (h) 옛 괄호 파일명 잔여물 — 렌더에서 사라지고 본문은 남는다
  r = await fetch(`${base}/article/${ids.bracket}`);
  html = await r.text();
  body = bodyOf(html);
  assert.ok(!body.includes('20230420092804') && !body.includes('[80-'), '괄호 파일명 잔여물 제거');
  assert.ok(body.includes('본문 첫 줄입니다.') && body.includes('본문 둘째 줄입니다.'), '본문 글 보존');
  assert.ok(body.includes('/2401/h1.webp'), '사진 복원');
  assert.ok(!body.includes('※') && !body.includes('더보기'));

  // (i) 공백 변형('※   사진   더보기 :') 도 복원
  r = await fetch(`${base}/article/${ids.tight}`);
  html = await r.text();
  body = bodyOf(html);
  assert.ok(body.includes('/2401/i1.webp') && countIn(body, 'class="art-inline-photo"') === 1, '공백 변형 줄도 사진 복원');
  assert.ok(!body.includes('더보기'), '생 문자열 없음');

  // (j) 목록 발췌·RSS — 생 URL·괄호 파일명 비노출
  r = await fetch(`${base}/articles`);
  const listHtml = await r.text();
  assert.equal(r.status, 200, '전체기사 200');
  assert.ok(listHtml.includes('v1507 단일 사진 기사'), '목록에 기사 노출');
  assert.ok(!listHtml.includes('※ 사진 더보기') && !listHtml.includes('20230420092804'), '목록 발췌에 생 문자열·괄호 파일명이 새지 않는다');
  const excerpts = [...listHtml.matchAll(/<p class="lc-excerpt[^"]*">([\s\S]*?)<\/p>/g)].map((m) => m[1]);
  assert.ok(excerpts.length >= 5, '기사 카드 발췌가 있다: ' + excerpts.length);
  for (const ex of excerpts) {
    assert.ok(!/media\.onjo\.kr|\.webp|※|더보기|20230420092804/.test(ex), '발췌 글자에 생 URL·괄호 파일명 없음: ' + ex.slice(0, 80));
  }
  assert.ok(excerpts.some((x) => x.includes('첫 문단입니다')), '단일 사진 기사의 발췌 글은 남는다');
  r = await fetch(`${base}/rss.xml`);
  const rss = await r.text();
  assert.equal(r.status, 200, 'RSS 200');
  assert.ok(rss.includes('v1507 단일 사진 기사'), 'RSS 에 기사 포함');
  assert.ok(rss.includes('첫 문단입니다'), 'RSS 본문 글자 포함');
  const rssDescs = [...rss.matchAll(/<description>([\s\S]*?)<\/description>/g)].map((m) => m[1]);
  assert.ok(rssDescs.length >= 5, 'RSS 설명이 있다: ' + rssDescs.length);
  for (const d of rssDescs) {
    assert.ok(!/※|더보기|media\.onjo\.kr\/fixture\/data\/editor|20230420092804/.test(d), 'RSS 설명에 생 URL·괄호 파일명이 새지 않는다: ' + d.slice(0, 100));
  }
  assert.ok(rssDescs.some((d) => d.includes('첫 문단입니다')), '단일 사진 기사 RSS 설명에 본문 글은 남는다');

  // (k) DB 원문 불변 — 렌더해도 저장된 body 는 손대지 않는다(33만 건 원문 보존)
  {
    const chk = new DatabaseSync(path.join(tenantDir, 'site.db'), { readOnly: true });
    const rows = chk.prepare('SELECT id, body FROM articles').all();
    chk.close();
    const byId = Object.fromEntries(rows.map((x) => [x.id, x.body]));
    assert.ok(byId[ids.single].includes('※ 사진 더보기: ' + M + '/fixture/data/editor/2401/s1.webp'), '단일 기사 DB 원문 그대로');
    assert.ok(byId[ids.bracket].startsWith('[80-20230420092804.jpg]'), '괄호 파일명 DB 원문 그대로');
    assert.ok(!byId[ids.single].includes('art-inline-photo'), '렌더 결과를 DB 에 쓰지 않는다');
    assert.equal(byId[ids.multi], `본문 문단입니다.\n※ 사진 더보기: ${M}/fixture/data/editor/2401/m1.webp ${M}/fixture/data/editor/2401/m2.webp ${M}/fixture/data/editor/2401/m3.webp ${M}/fixture/data/editor/2401/m1.webp`, '다중 기사 DB 원문 그대로');
  }
} finally {
  try { child.kill('SIGTERM'); } catch { /* ignore */ }
  await new Promise((res) => { if (child.exitCode != null) return res(); child.once('exit', res); setTimeout(res, 2000); });
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('PASS: v15.07 본문 ※ 사진 더보기 생 URL 자동 사진 복원 · bodyPlainText 정제 · 괄호 파일명 정리');
