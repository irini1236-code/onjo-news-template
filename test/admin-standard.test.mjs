// v14.32: 3곳 공통 관리자 표준화 — 표준 설정·상단 비밀번호 카드·사이드바 로고/로그아웃·배너 순서·후원 카드 하단·콤팩트 기사 편집
// v14.43: 사이드바에 ‘📷 사진방’(/admin/media) 메뉴 추가 — 표준 관리자 메뉴 9개
// v14.55: ‘회원 · 권한 관리’(/admin/users) 메뉴 추가 — 표준 관리자 메뉴 10개 (admin·hq 전용)
//         + v14.32 헤드라인(is_top=1 지정 기사만 최신 발행순, 없을 때만 최신 기사 폴백)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings } from '../src/db.mjs';
import { headlineStories, visibleArticles } from '../src/store.mjs';
import { editorPage, settingsPage, bannersPage, bannerFormPage } from '../src/views/admin.mjs';

// 1) headlineStories — is_top=1 지정 기사만 최신 발행순, 지정 기사가 없을 때만 최신 기사로 폴백
const db = new DatabaseSync(':memory:');
initSchema(db);
const now = '2026-12-30T00:00:00.000Z';
const ins = db.prepare(`INSERT INTO articles (title, body, status, published_at, created_at, updated_at, is_top, source) VALUES (?,?,?,?,?,?,?,?)`);
ins.run('구 헤드라인', '본문', 'published', '2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z', 1, 'admin');
ins.run('새 헤드라인', '본문', 'published', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z', 1, 'admin');
ins.run('최신 일반', '본문', 'published', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z', 0, 'admin');
let h = headlineStories(db, now, 6);
assert.deepEqual(h.map((a) => a.title), ['새 헤드라인', '구 헤드라인']);
assert.deepEqual(visibleArticles(db, now, { limit: 5 }).map((a) => a.title), ['최신 일반', '새 헤드라인', '구 헤드라인']);
db.prepare('UPDATE articles SET is_top = 0').run();
h = headlineStories(db, now, 6);
assert.deepEqual(h.map((a) => a.title), ['최신 일반', '새 헤드라인', '구 헤드라인']);

// 2) 관리자 메뉴 8개 · 사이드바 로고 · 레이아웃 표시 박스 제거 · 로그아웃 상단 · 설정 제목/아이콘 · 표준 설정 화면
const st = getAllSettings(db);
const cats = [{ id: 1, slug: 'politics', name: '정치', sort: 1, parent_id: null }];
const ua = { role: 'admin', username: 'admin', displayName: '관리자', token: 't' };
const uh = { role: 'hq', username: 'hq', displayName: '본사', token: 't' };
const q = new URLSearchParams();
const sa = settingsPage({ settings: st, user: ua, csrf: 'c', storage: null, categories: cats, query: q });
const sh = settingsPage({ settings: st, user: uh, csrf: 'c', storage: null, categories: cats, query: q });
for (const page of [sa, sh]) {
  assert.equal((page.match(/class="adm-nav-item/g) || []).length, 10);
  for (const label of ['대시보드', '기사 관리', '새 기사 작성', '📷 사진방', '배너 관리', '카테고리', '제보 관리', '네티즌 의견', '회원관리', '설정']) assert.ok(page.includes(label + '</span>'), label); // v14.88: 사이드바 메뉴명 '회원관리'로 축약
  assert.ok(page.includes('href="/admin/media"'));
  assert.ok(!page.includes('>언론사 설정<'));
  assert.ok(!page.includes('adm-type-pill') && !page.includes('adm-side-foot'));
  assert.ok(page.includes('class="adm-logout-form"'));
  assert.ok(page.includes('class="adm-brand-mark"><img'));
  assert.ok(page.includes('class="adm-ico"'), 'gear icon');
  assert.ok(page.includes('<h1 class="has-ico"><svg class="adm-ico"'));
  for (const k of ['언론사 기본 정보', 'header_logo_pos', 'cursor_pet_enabled', '관리자 비밀번호 변경']) assert.ok(page.includes(k), k);
  const pw = page.indexOf('id="password"'), basic = page.indexOf('언론사 기본 정보');
  assert.ok(pw > 0 && pw < basic, 'password card at top');
  assert.ok(page.includes('admin.css?v=38'));
}
assert.ok(!sa.includes('id="type"') && !sa.includes('type-switch'));
assert.ok(sh.includes('id="type"') && sh.includes('type-switch'));
assert.ok(!sa.includes('action="/admin/plan"') && sh.includes('action="/admin/plan"'));

// 3) 배너 관리 — 등록 폼·목록이 먼저, 위치·규격 안내는 아래로
const bp = bannersPage({ settings: st, user: ua, csrf: 'c', banners: [], query: q });
assert.ok(bp.indexOf('등록된 배너가 없습니다') > 0 && bp.indexOf('id="bannerGuide"') > bp.indexOf('등록된 배너가 없습니다'));
const bf = bannerFormPage({ settings: st, user: ua, csrf: 'c', banner: null, isNew: true, query: q });
assert.ok(bf.indexOf('action="/admin/banners/save"') < bf.indexOf('id="bannerGuide"'));

// 4) 기사 편집 콤팩트 — 오른쪽: 대표 이미지 → 발행 설정 → 기사 유형 → 노출 위치 / 왼쪽: 태그 아래 분류·기자 한 줄
const ed = editorPage({ settings: st, user: ua, csrf: 'c', article: null, categories: cats, isNew: true, query: q, reporterOptions: [] });
const side = ed.slice(ed.indexOf('<aside class="editor-side">'), ed.indexOf('</aside>', ed.indexOf('<aside class="editor-side">')));
assert.ok(side.indexOf('id="imageCard"') > 0 && side.indexOf('id="imageCard"') < side.indexOf('id="publishCard"'));
assert.ok(side.indexOf('대표 이미지') < side.indexOf('발행 설정'));
assert.ok(side.indexOf('articleTypeField') > side.indexOf('publishCard') && side.indexOf('expo-chips') > side.indexOf('articleTypeField'));
assert.ok(!side.includes('표준 노출 위치'));
const mainCol = ed.slice(ed.indexOf('<div class="editor-main">'), ed.indexOf('<aside class="editor-side">'));
assert.ok(mainCol.indexOf('class="ed-inline-row') > mainCol.indexOf('name="tags"'));
assert.ok(mainCol.includes('name="category_id"') && mainCol.includes('name="reporter"') && mainCol.includes('name="reporter_email"'));
for (const f of ['name="is_top"', 'name="is_breaking"', 'name="is_main_photo"', 'name="is_main_video"', 'name="body_prefix"']) assert.ok(side.includes(f), f);

// 5) 기사 상세 후원 카드 — 네티즌 의견 아래로 내림
const pagesSrc = readFileSync(new URL('../src/views/pages.mjs', import.meta.url), 'utf8');
assert.ok(pagesSrc.indexOf("renderCommentsSection({ article: a") < pagesSrc.indexOf('${donationCard(settings)}'));
const css = readFileSync(new URL('../src/public/style.css', import.meta.url), 'utf8');
assert.ok(css.includes('.article-main > .donate-card'));
// 대문 헤더 로고 레이어가 메뉴줄 위(z-index)
assert.ok(css.includes('.hdr-feed .feed-top { position: relative; z-index: 6;'));

// 6) role=admin 서버 접근 허용(카테고리·제보·댓글) + 본사 전용 잠금 유지
const srv = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
assert.ok(srv.includes('categories(?:') && srv.includes('reports(?:') && srv.includes('comments(?:'));
assert.ok(!srv.includes("['dash','articles','new','banners','settings']"));
const routeSrc = readFileSync(new URL('../src/routes/admin.mjs', import.meta.url), 'utf8');
assert.ok(!routeSrc.includes("if(user.role!=='hq'){"));
console.log('PASS admin-standard');
