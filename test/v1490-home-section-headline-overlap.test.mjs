// v14.90: 홈 섹션 블록(현장n이슈·기획·특집·포토뉴스·지역 보도자료 등) 헤드라인·탑뉴스 중복 허용
//  · 섹션 블록은 1면(헤드라인·탑뉴스)에 노출된 기사라도 자기 카테고리 최신 기사 그대로 보여 준다(leadIds 제외 없음).
//  · 블록 안의 같은 기사 중복만 막는다(sectionBlockPick).
//  · 홈 탑뉴스 내부끼리의 중복 방지(heroTaken·topNewsPicked)·v14.89 제외 지역 규칙·최신 뉴스 목록의 리드 제외는 그대로 보존.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, setSetting } from '../src/db.mjs';
import { sectionBlockPick } from '../src/views/home.mjs';
import * as reader from '../src/routes/reader.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const homeSrc = read('src/views/home.mjs');
const readerSrc = read('src/routes/reader.mjs');

/* ---------------------------------- 소스 가드 ---------------------------------- */
assert.ok(homeSrc.includes('export function sectionBlockPick'), 'sectionBlockPick 헬퍼 export');
assert.ok(/import \{[^}]*sectionBlockPick[^}]*\} from '\.\.\/views\/home\.mjs'/.test(readerSrc), 'reader 가 sectionBlockPick import');
assert.ok(readerSrc.includes("articles: leadWithPhoto(sectionBlockPick(pool, need), 1)") || readerSrc.includes("articles: sectionBlockPick(photoFirst, need)"), '카테고리 섹션 블록은 sectionBlockPick 사용');
assert.ok(readerSrc.includes('sectionBlockPick(store.visibleArticles(db, now, { categoryId: ch.id, limit: 60 }), 5)'), '지역 멀티 칼럼(regionSections)은 sectionBlockPick 사용');
assert.ok(/sectionBlockPick\(pool, (feedRegionCount|5)\), 1\)/.test(readerSrc), 'feed_news_cols 칼럼은 sectionBlockPick 사용');
assert.ok(readerSrc.includes('const latestPool = dedupe(latestSource,'), '최신 뉴스 목록(latestPool)은 기존 리드 제외(dedupe) 유지');
// v14.89 제외 지역 규칙 보존
assert.ok(homeSrc.includes('export function isTopNewsExcluded') && homeSrc.includes('isTopNewsExcluded(a, topExclude)'), 'v14.89 탑뉴스 제외 지역 규칙 보존');
// 홈 탑뉴스 내부끼리의 중복 방지(헤드라인에 나온 기사는 탑뉴스에 넣지 않음)
assert.ok(homeSrc.includes('if (!a || heroTaken.has(a.id) || topNewsPicked.has(a.id)) continue;'), '탑뉴스 지정 기사는 헤드라인(heroTaken)과 겹치지 않음');
assert.ok(homeSrc.includes('!topNewsPicked.has(a.id) && !picked.has(a.id) && !isTopNewsExcluded(a, topExclude)'), '탑뉴스 자동 채움도 헤드라인·중복 기사 제외 유지');

/* ---------------------------------- sectionBlockPick 단위 ---------------------------------- */
const a = (id) => ({ id, title: `기사 ${id}` });
assert.deepEqual(sectionBlockPick([a(3), a(1), a(2)]).map((x) => x.id), [3, 1, 2], '순서 그대로');
assert.deepEqual(sectionBlockPick([a(1), a(2), a(1), a(2), a(3)]).map((x) => x.id), [1, 2, 3], '블록 안 중복 제거');
assert.deepEqual(sectionBlockPick([a(1), a(2), a(3), a(4)], 2).map((x) => x.id), [1, 2], '개수 제한');
assert.deepEqual(sectionBlockPick([a(1), a(1), a(2)], 2).map((x) => x.id), [1, 2], '중복 제거 뒤 개수 제한');
assert.deepEqual(sectionBlockPick([null, a(5), undefined]), [a(5)], '빈 항목 무시');
assert.deepEqual(sectionBlockPick(null), [], 'null 안전');

/* ---------------------------------- 실제 홈 렌더(classic) ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const now = new Date().toISOString();
const past = (m) => new Date(Date.now() - m * 60_000).toISOString();
setSetting(db, 'site_name', '시험 언론사');
setSetting(db, 'site_type', 'classic');
db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)').run('field', '현장n이슈', 2, null, now);
db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)').run('news', '뉴스', 1, null, now);
const fieldId = db.prepare("SELECT id FROM categories WHERE slug = 'field'").get().id;
const newsId = db.prepare("SELECT id FROM categories WHERE slug = 'news'").get().id;
const ins = db.prepare(`INSERT INTO articles (title, body, status, category_id, published_at, created_at, updated_at, views, source, is_top, image)
  VALUES (?, ?, 'published', ?, ?, ?, ?, 0, 'admin', ?, ?)`);
// 현장n이슈 최신 기사 = 헤드라인(is_top=1) — 예전에는 1면 리드 제외로 현장n이슈 블록에서 빠졌다.
const topFieldId = Number(ins.run('세종시 교부세 역대 최대 재정특례 공백 여전', '본문입니다.', fieldId, past(1), past(1), past(1), 1, '/uploads/top.webp').lastInsertRowid);
for (let i = 2; i <= 8; i += 1) {
  ins.run(`현장n이슈 기사 ${i}`, '본문입니다.', fieldId, past(i), past(i), past(i), 0, `/uploads/field${i}.webp`);
}
for (let i = 1; i <= 12; i += 1) {
  ins.run(`뉴스 기사 ${i}`, '본문입니다.', newsId, past(10 + i), past(10 + i), past(10 + i), 0, `/uploads/news${i}.webp`);
}
const tenant = { slug: 'test', db };
const ctx = {
  ...reader.baseCtx(tenant),
  req: { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36' } },
  query: new URLSearchParams(), method: 'GET', path: '/', url: new URL('http://localhost/'), homeCacheKey: null,
};
let html = '';
const res = {
  headersSent: false, writableEnded: false, status: 0,
  writeHead(status) { this.status = status; this.headersSent = true; return this; },
  setHeader() {}, getHeader() { return undefined; },
  write(chunk) { html += chunk == null ? '' : String(chunk); },
  end(chunk) { if (chunk != null) html += String(chunk); this.writableEnded = true; },
};
reader.home(ctx, res);
db.close();
assert.equal(res.status, 200, '홈 200');
const heroHtml = (/(<div class="hero-main hero-carousel"[\s\S]*?<div class="hero-subs")|(<section[^>]*data-hero-carousel[\s\S]*?<\/section>)/.exec(html) || [''])[0];
assert.ok(heroHtml.includes(`/article/${topFieldId}`), '맨 위 헤드라인에 최신 현장n이슈 기사 노출');
const fieldBlock = (html.match(/<section class="cat-block">[\s\S]*?<\/section>/g) || []).find((s) => s.includes('/category/field'));
assert.ok(fieldBlock, '현장n이슈 섹션 블록 존재');
const leadOfField = (/<article class="cat-lead">[\s\S]*?<a class="cat-lead-thumb" href="\/article\/(\d+)"/.exec(fieldBlock) || [])[1];
assert.equal(Number(leadOfField), topFieldId, '현장n이슈 블록 1번 기사 = 헤드라인에 올라간 그 기사(중복 허용)');
const fieldIds = [...fieldBlock.matchAll(/\/article\/(\d+)/g)].map((m) => Number(m[1]));
assert.equal(new Set(fieldIds).size, 5, '현장n이슈 블록 기사 5건(1번 기사 + 목록 4건)');
assert.equal(fieldIds.length, 6, '리드 1건은 사진·제목 링크 2번, 나머지는 1번씩 — 같은 기사가 목록에 두 번 중복되지 않음');
const latestBlock = (/<section class="section latest-section">[\s\S]*?<\/section>/.exec(html) || [''])[0];
assert.ok(latestBlock, '최신 뉴스 블록 존재');
assert.ok(!latestBlock.includes(`href="/article/${topFieldId}"`), '최신 뉴스 목록은 기존대로 헤드라인 기사를 뺀다');

console.log('PASS v1490 home section block headline overlap: 섹션 블록(현장n이슈 등)은 헤드라인 기사도 그대로 노출·블록 내부 중복만 제거 · 탑뉴스 내부 중복 방지·v14.89 규칙·최신 뉴스 리드 제외 유지');
