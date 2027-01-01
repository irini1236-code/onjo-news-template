// v14.89: ZUM 검색제휴 피드(/bbs/zum.php) — 기사별 섹션 코드 자동 매핑
//  · 옛 넷프로는 모든 기사에 설정 기본값 하나만 찍었다. 이제 기사의 2차 → 1차 섹션(이름·슬러그)으로
//    ZUM 코드(01 정치 · 02 사회(전국) · 03 경제 · 04 국제 · 05 스포츠 · 06 연예 · 07 문화 · 08 IT.과학 · 09 사설.칼럼 · 00 종합)를
//    기사마다 자동으로 고르고, 지역(세종시·충남도·천안시…)·지역 보도자료처럼 매핑이 없는 기사만 설정 기본값 zum_feed_section 으로 보낸다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const synSrc = read('src/syndication.mjs');
assert.ok(synSrc.includes('LEFT JOIN categories c ON c.id = a.category_id LEFT JOIN categories p ON p.id = c.parent_id'), 'ZUM 피드 조회에 기사 카테고리(2차·1차) 조인');
assert.ok(synSrc.includes('export function zumCodeForCategory') && synSrc.includes('export function zumSectionForArticle') && synSrc.includes('export const ZUM_SECTION_RULES'), '자동 매핑 헬퍼·규칙 공개');

const { initSchema, getAllSettings } = await import('../src/db.mjs');
const syn = await import('../src/syndication.mjs');

/* ---------------------------------- ① 섹션 이름·슬러그 → ZUM 코드 ---------------------------------- */
const cases = [
  // [기사 섹션, 기대 코드]
  [{ categoryName: '정치·행정', categorySlug: 'politics', parentName: '뉴스', parentSlug: 'news' }, '01', '정치·행정 → 01 정치'],
  [{ categoryName: '정치', categorySlug: 'politics' }, '01', '정치 → 01'],
  [{ categoryName: '국회', categorySlug: '' }, '01', '국회 → 01'],
  [{ categoryName: '경제', categorySlug: 'economy', parentName: '뉴스', parentSlug: 'news' }, '03', '경제 → 03'],
  [{ categoryName: '산업·기업', categorySlug: '' }, '03', '산업·기업 → 03'],
  [{ categoryName: '사회', categorySlug: 'society', parentName: '뉴스', parentSlug: 'news' }, '02', '사회 → 02 사회(전국)'],
  [{ categoryName: '교육', categorySlug: 'education', parentName: '뉴스', parentSlug: 'news' }, '02', '교육 → 02 사회'],
  [{ categoryName: '사건·사고', categorySlug: '' }, '02', '사건·사고 → 02'],
  [{ categoryName: '국제', categorySlug: 'world' }, '04', '국제 → 04'],
  [{ categoryName: '외교', categorySlug: '' }, '04', '외교 → 04'],
  [{ categoryName: '스포츠', categorySlug: 'sports' }, '05', '스포츠 → 05'],
  [{ categoryName: '야구', categorySlug: '' }, '05', '야구 → 05'],
  [{ categoryName: '연예', categorySlug: 'entertainment' }, '06', '연예 → 06'],
  [{ categoryName: '문화', categorySlug: 'culture' }, '07', '문화 → 07'],
  [{ categoryName: '문화·연예', categorySlug: '' }, '07', '문화·연예 → 07 문화'],
  [{ categoryName: '굿라이프', categorySlug: 'goodlife' }, '07', '굿라이프 → 07 문화'],
  [{ categoryName: '픽기행', categorySlug: 'trip' }, '07', '픽기행 → 07 문화'],
  [{ categoryName: 'IT·과학', categorySlug: 'it' }, '08', 'IT·과학 → 08'],
  [{ categoryName: '과학', categorySlug: 'science' }, '08', '과학 → 08'],
  [{ categoryName: '사설·칼럼', categorySlug: '' }, '09', '사설·칼럼 → 09'],
  [{ categoryName: '칼럼', categorySlug: 'column', parentName: '오피니언', parentSlug: 'opinion' }, '09', '칼럼 → 09'],
  [{ categoryName: '오피니언', categorySlug: 'opinion' }, '09', '오피니언 → 09'],
  [{ categoryName: '기자수첩', categorySlug: 'reporter-note' }, '09', '기자수첩 → 09'],
  [{ categoryName: '인터뷰', categorySlug: 'interview' }, '09', '인터뷰 → 09'],
  [{ categoryName: '특별기고', categorySlug: 'guest' }, '09', '특별기고 → 09'],
  [{ categoryName: '포토뉴스', categorySlug: 'photo' }, '00', '포토뉴스 → 00 종합'],
  [{ categoryName: '현장n이슈', categorySlug: 'field' }, '00', '현장n이슈 → 00 종합'],
  [{ categoryName: '기획·특집', categorySlug: 'special' }, '00', '기획·특집 → 00 종합'],
  [{ categoryName: '이슈픽', categorySlug: 'issue' }, '00', '이슈픽 → 00 종합'],
  [{ categoryName: '굿뉴스TV', categorySlug: 'video' }, '00', '굿뉴스TV → 00 종합'],
  [{ categoryName: '픽TV', categorySlug: 'video' }, '00', '픽TV → 00 종합'],
  // 매핑 없음 → '' (설정 기본값 폴백)
  [{ categoryName: '세종시', categorySlug: 'sejong', parentName: '지역 보도자료', parentSlug: 'local' }, '', '세종시(지역 보도자료) → 매핑 없음'],
  [{ categoryName: '충남도', categorySlug: 'chungnam', parentName: '지역 보도자료', parentSlug: 'local' }, '', '충남도 → 매핑 없음'],
  [{ categoryName: '천안시', categorySlug: 'cheonan', parentName: '지역 보도자료', parentSlug: 'local' }, '', '천안시 → 매핑 없음'],
  [{ categoryName: '지역 보도자료', categorySlug: 'local' }, '', '지역 보도자료 → 매핑 없음'],
  [{ categoryName: '뉴스', categorySlug: 'news' }, '', '뉴스(상위 뉴스) → 매핑 없음'],
  [{ categoryName: '대전시', categorySlug: 'daejeon', parentName: '지역 보도자료', parentSlug: 'local' }, '', '대전시 → 매핑 없음(‘전시’ 부분 문자열 오탐 금지)'],
  [{ categoryName: '대전광역시', categorySlug: 'daejeon' }, '', '대전광역시 → 매핑 없음'],
  [{ categoryName: '부산시', categorySlug: 'busan' }, '', '부산시 → 매핑 없음'],
  [{ categoryName: '기획전시', categorySlug: '' }, '00', '기획전시 → 00 종합(기획 우선)'],
  [{ categoryName: '', categorySlug: '', parentName: '', parentSlug: '' }, '', '분류 없음 → 매핑 없음'],
];
for (const [info, want, label] of cases) {
  assert.equal(syn.zumCodeForCategory(info), want, `매핑: ${label}`);
}
// 섹션 이름이 있으면 슬러그보다 이름을 먼저 본다(지역 슬러그가 영어 단어와 겹쳐도 안전)
assert.equal(syn.zumCodeForCategory({ categoryName: '세종시', categorySlug: 'sejong', parentName: '지역 보도자료', parentSlug: 'local' }), '', '지역은 영어 슬러그와 무관하게 매핑 없음');
// ZUM 코드는 모두 ZUM_SECTIONS 에 있는 유효 코드
for (const r of syn.ZUM_SECTION_RULES) assert.ok(Object.prototype.hasOwnProperty.call(syn.ZUM_SECTIONS, r.code), `규칙 코드 ${r.code} 유효`);

/* ---------------------------------- ② zumSectionForArticle — 매핑 우선 · 없으면 설정 기본값 ---------------------------------- */
const settings03 = { zum_feed_section: '03' };
assert.equal(syn.zumSectionForArticle({ category_name: '정치·행정', category_slug: 'politics' }, settings03), '01', '매핑된 섹션은 기본값보다 우선');
assert.equal(syn.zumSectionForArticle({ category_name: '충남도', category_slug: 'chungnam', parent_category_name: '지역 보도자료', parent_category_slug: 'local' }, settings03), '03', '매핑 없는 지역은 설정 기본값 폴백');
assert.equal(syn.zumSectionForArticle({}, { zum_feed_section: 'XX' }), '01', '비정상 기본값은 01');
assert.equal(syn.zumSectionForArticle({ category_name: '경제' }, {}), '03', '설정 없어도 섹션 매핑');

/* ---------------------------------- ③ buildZumXml — 기사별 코드가 실제로 갈라져 찍힌다 ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const created = '2026-12-30T00:00:00.000Z';
const catIns = db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)');
const newsId = Number(catIns.run('news', '뉴스', 1, null, created).lastInsertRowid);
const politicsId = Number(catIns.run('politics', '정치·행정', 1, newsId, created).lastInsertRowid);
const economyId = Number(catIns.run('economy', '경제', 2, newsId, created).lastInsertRowid);
const societyId = Number(catIns.run('society', '사회', 3, newsId, created).lastInsertRowid);
const educationId = Number(catIns.run('education', '교육', 4, newsId, created).lastInsertRowid);
const columnId = Number(catIns.run('column', '칼럼', 5, newsId, created).lastInsertRowid);
const localId = Number(catIns.run('local', '지역 보도자료', 2, null, created).lastInsertRowid);
const sejongId = Number(catIns.run('sejong', '세종시', 1, localId, created).lastInsertRowid);
const chungnamId = Number(catIns.run('chungnam', '충남도', 2, localId, created).lastInsertRowid);
const photoId = Number(catIns.run('photo', '포토뉴스', 3, null, created).lastInsertRowid);

const ins = db.prepare(`INSERT INTO articles (id, title, subtitle, body, category_id, reporter, reporter_email, status, embargo_at, published_at, created_at, updated_at, image, image_caption, image_alt, views, source)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,'admin')`);
const mk = (id, title, catId, iso) => ins.run(id, title, '', '본문', catId, '송경화', '', 'published', null, iso, iso, iso, '', '', '');
mk(349001, '정치 기사', politicsId, '2027-01-01T00:50:00.000Z');
mk(349002, '경제 기사', economyId, '2027-01-01T00:40:00.000Z');
mk(349003, '사회 기사', societyId, '2027-01-01T00:30:00.000Z');
mk(349004, '교육 기사', educationId, '2027-01-01T00:25:00.000Z');
mk(349005, '칼럼 기사', columnId, '2027-01-01T00:20:00.000Z');
mk(349006, '세종시 지역 기사', sejongId, '2027-01-01T00:15:00.000Z');
mk(349007, '충남도 지역 기사', chungnamId, '2027-01-01T00:10:00.000Z');
mk(349008, '포토 기사', photoId, '2027-01-01T00:05:00.000Z');
mk(349009, '분류 없는 기사', null, '2027-01-01T00:01:00.000Z');

const settings = { ...getAllSettings(db), site_name: '굿뉴스365', site_url: 'https://www.goodnews365.net', domain: 'goodnews365.net', zum_feed_enabled: '1', zum_feed_section: '01' };
const nowMs = Date.parse('2027-01-01T01:00:00.000Z');
const xml = syn.buildZumXml(db, settings, { limit: 100, nowMs });
const blocks = xml.split('<news>\n').slice(1).map((b) => b.split('</news>')[0]);
const codeOf = (id) => {
  const b = blocks.find((x) => x.includes(`<newsId>${id}</newsId>`));
  assert.ok(b, `기사 ${id} 블록`);
  return /<code>(\d\d)<\/code>/.exec(b)[1];
};
const expect = {
  349001: '01', // 정치·행정
  349002: '03', // 경제
  349003: '02', // 사회
  349004: '02', // 교육 → 사회
  349005: '09', // 칼럼
  349006: '01', // 세종시(지역) → 기본값 01
  349007: '01', // 충남도(지역) → 기본값 01
  349008: '00', // 포토뉴스 → 종합
  349009: '01', // 분류 없음 → 기본값 01
};
for (const [id, code] of Object.entries(expect)) assert.equal(codeOf(Number(id)), code, `XML <code> 기사 #${id}`);
// 서로 다른 코드가 실제로 여러 개 찍힌다
assert.ok(new Set(Object.values(expect)).size >= 5, '여러 섹션 코드가 실제로 갈라져 찍힘: ' + [...new Set(Object.values(expect))].join(','));
// 기본값을 바꾸면 매핑 없는 기사만 따라 움직인다
const xml03 = syn.buildZumXml(db, { ...settings, zum_feed_section: '03' }, { limit: 100, nowMs });
const b03 = xml03.split('<news>\n').slice(1).map((b) => b.split('</news>')[0]);
const codeIn = (list, id) => /<code>(\d\d)<\/code>/.exec(list.find((x) => x.includes(`<newsId>${id}</newsId>`)))[1];
assert.equal(codeIn(b03, 349006), '03', '기본값 변경 → 세종시(매핑 없음)는 03');
assert.equal(codeIn(b03, 349001), '01', '기본값 변경해도 정치·행정은 01 유지');
assert.equal(codeIn(b03, 349005), '09', '기본값 변경해도 칼럼은 09 유지');
// range 조회(INDEXED BY 인덱스 + LEFT JOIN)도 그대로 동작한다
const ranged = syn.buildZumXml(db, settings, { range: 60, nowMs });
assert.ok(ranged.includes('<newsId>349001</newsId>') && ranged.includes('<code>01</code>'), 'range 조회에서도 카테고리 조인·매핑 동작');
// 피드의 나머지 규격은 그대로(채널·CDATA·기사 주소)
assert.ok(xml.includes('<name><![CDATA[ 굿뉴스365 ]]></name>') && xml.includes('<url>https://www.goodnews365.net</url>'), '채널 정보 유지');
assert.ok(xml.includes('<url><![CDATA[ https://www.goodnews365.net/article/349001 ]]></url>'), '기사 주소 유지');

db.close();
console.log('PASS v1489 ZUM section automap: 정치·경제·사회·교육(사회)·국제·스포츠·연예·문화·IT·오피니언(09)·종합(00) 자동 매핑 · 지역(세종시·충남도·천안시)·지역 보도자료는 설정 기본값 폴백 · XML <code> 기사별 출력 · range/기본값 변경 동작');
