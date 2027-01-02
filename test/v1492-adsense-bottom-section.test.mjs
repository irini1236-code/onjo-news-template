// v14.92: 배너 관리 — 🔒 애드센스 수익광고 보호(AdSense) 배너를 표 맨 아래 별도 구역으로 분리
//  · 자주 교체하는 일반 배너만 위 메인 목록, 손댈 일 거의 없는 보호 배너는 표 맨 아래
//    `🔒 애드센스 수익광고 보호 · 손댈 일 거의 없음` 구역에 그대로(기존 v14.87 잠금·수정·ON/OFF 보존)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings } from '../src/db.mjs';
import { bannersPage } from '../src/views/admin.mjs';
import { ADSENSE_LOCK_BADGE, ADSENSE_DELETE_LOCK_TITLE } from '../src/ad-guard.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const adminViewSrc = read('src/views/admin.mjs');
const cssSrc = read('src/public/admin.css');

/* ---------------------------------- ① 소스 가드 ---------------------------------- */
assert.ok(adminViewSrc.includes('data-banner-group="normal"') && adminViewSrc.includes('data-banner-group="protected"'), 'banners page has normal + protected banner groups');
assert.ok(adminViewSrc.includes('normalBanners = banners.filter') && adminViewSrc.includes('protectedBanners = banners.filter'), 'banners are split by isProtectedAdBanner');
assert.ok(adminViewSrc.includes('🔒 애드센스 수익광고 보호') && adminViewSrc.includes('손댈 일 거의 없음'), 'protected section heading');
assert.ok(adminViewSrc.includes('admin.css?v=43'), 'admin.css cache version bumped to v35');
assert.ok(cssSrc.includes('.adm-card[data-banner-group="protected"]'), 'admin.css styles the protected section');
assert.ok(adminViewSrc.indexOf('data-banner-group="normal"') < adminViewSrc.indexOf('data-banner-group="protected"'), 'protected section is rendered after the normal one');

/* ---------------------------------- ② 혼합 목록 렌더 ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const settings = { ...getAllSettings(db), site_name: '굿뉴스365' };
const adminUser = { id: 1, role: 'admin', username: 'admin', displayName: '관리자', token: 'csrf-token-1' };
const createdAt = '2026-12-30T00:00:00.000Z';
const insBanner = db.prepare('INSERT INTO banners (id, title, position, media_type, image, link_url, notice_body, notice_image, ad_type, ad_slot, ad_width, ad_height, ad_format, device, starts_at, ends_at, active, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
// 실제 순서처럼 애드센스(보호)가 위에 섞여 있어도 맨 아래로 내려가야 한다
insBanner.run(16, 'AdSense 120×240', 'wing_left', 'image', '', '', '', '', 'adsense', '8102338250', 120, 240, '', 'pc', null, null, 1, 0, createdAt);
insBanner.run(22, '충청남도', 'strip', 'gif', '/uploads/chungnam.gif', 'https://www.chungnam.go.kr/main.do', '', '', 'image', '', 0, 0, '', 'pc', null, null, 1, 1, createdAt);
insBanner.run(17, 'AdSense 728×90', 'article_bottom', 'image', '', '', '', '', 'adsense', '8228808252', 728, 90, '', 'pc', null, null, 1, 2, createdAt);
insBanner.run(14, '세종시 소상공인 특별금융', 'side', 'gif', '/uploads/sejong.gif', 'https://www.sejong.go.kr', '', '', 'image', '', 0, 0, '', 'all', null, null, 1, 3, createdAt);
insBanner.run(18, '구글 애드센스 수익광고 (이미지형)', 'side', 'image', '/uploads/ad.png', '', '', '', 'image', '', 0, 0, '', 'all', null, null, 0, 4, createdAt);
insBanner.run(3, '충청남도의회', 'side', 'gif', '/uploads/council.gif', 'http://council.chungnam.go.kr/', '', '', 'image', '', 0, 0, '', 'pc', null, null, 1, 5, createdAt);

const banners = db.prepare('SELECT * FROM banners ORDER BY sort ASC, id ASC').all();
const html = bannersPage({ settings, user: adminUser, csrf: adminUser.token, banners, query: new URLSearchParams('') });

const idxNormal = html.indexOf('id="banner-group-normal"');
const idxProtected = html.indexOf('id="banner-group-protected"');
assert.ok(idxNormal >= 0 && idxProtected > idxNormal, 'normal section first, protected section below it');
const normalSlice = html.slice(idxNormal, idxProtected);
const protectedSlice = html.slice(idxProtected);

// 표는 딱 2개(일반 목록 1 + 보호 구역 1)
assert.equal(html.split('<table class="adm-table">').length - 1, 2, 'two banner tables (normal + protected)');

// 보호 구역 제목·안내
assert.ok(protectedSlice.includes('🔒 애드센스 수익광고 보호') && protectedSlice.includes('손댈 일 거의 없음'), 'protected section heading text');
assert.ok(protectedSlice.includes('adm-adlock-note') && protectedSlice.includes('수익광고 보호</strong>(구글 애드센스) 배너 3개'), 'lock notice lives inside the protected section');
assert.ok(!normalSlice.includes('adm-adlock-note'), 'no lock notice in the normal section');
assert.ok(normalSlice.includes('배너 목록') && normalSlice.includes('자주 교체하는 일반 배너') && normalSlice.includes('3개'), 'normal section heading + count');

// 일반 배너 3개(22·14·3)는 위 메인 목록에, 순서 유지
const normalOrder = [22, 14, 3].map((id) => normalSlice.indexOf(`action="/admin/banners/${id}/toggle"`));
assert.ok(normalOrder.every((i) => i >= 0), 'all normal banners shown in main list');
assert.ok(normalOrder[0] < normalOrder[1] && normalOrder[1] < normalOrder[2], 'normal banners keep their list order');
assert.ok(!normalSlice.includes(ADSENSE_LOCK_BADGE) && !normalSlice.includes('badge-adlock'), 'no protected badge/row in the normal section');
for (const id of [16, 17, 18]) assert.ok(!normalSlice.includes(`action="/admin/banners/${id}/toggle"`), `protected banner ${id} is NOT in the main list`);
assert.ok(!/action="\/admin\/banners\/(16|17|18)\/delete"/.test(normalSlice), 'protected delete forms are NOT in the main list');

// 보호 배너 3개(16·17·18)는 맨 아래 보호 구역에, 순서 유지 — 전부 일반 배너 뒤
const protOrder = [16, 17, 18].map((id) => protectedSlice.indexOf(`action="/admin/banners/${id}/toggle"`));
assert.ok(protOrder.every((i) => i >= 0), 'all protected banners shown in protected section');
assert.ok(protOrder[0] < protOrder[1] && protOrder[1] < protOrder[2], 'protected banners keep their list order');
assert.ok(Math.max(...normalOrder) < idxProtected, 'every normal banner row precedes the protected section');
assert.equal(protectedSlice.split(ADSENSE_LOCK_BADGE).length - 1, 3, 'protected section: 3 lock badges');

// v14.87 잠금 동작 그대로 보존 — 배지·삭제 disabled+title·확인창 없음·미사용/사용 전환·수정 링크
const rowOf = (slice, id) => {
  const start = slice.indexOf(`action="/admin/banners/${id}/toggle"`);
  assert.ok(start >= 0, `row ${id} exists in its section`);
  return slice.slice(start, slice.indexOf('</tr>', start));
};
for (const id of [16, 17]) {
  const row = rowOf(protectedSlice, id);
  assert.ok(/<button type="submit"[^>]*disabled aria-disabled="true"[^>]*>삭제<\/button>/.test(row), `protected row ${id} delete button disabled`);
  assert.ok(row.includes(`title="${ADSENSE_DELETE_LOCK_TITLE.replace(/'/g, '&#39;')}"`) || row.includes(ADSENSE_DELETE_LOCK_TITLE), `protected row ${id} delete title`);
  assert.ok(!row.includes('data-confirm'), `protected row ${id} delete has no confirm`);
  assert.ok(row.includes('>미사용 전환</button>'), `protected row ${id} OFF toggle label kept`);
  assert.ok(row.includes(`href="/admin/banners/${id}/edit"`), `protected row ${id} edit link kept`);
}
const row18 = rowOf(protectedSlice, 18); // 꺼 둔(active=0) 보호 배너 — 사용 전환 + 삭제 잠금 유지
assert.ok(row18.includes('>사용 전환</button>'), 'inactive protected banner shows 사용 전환');
assert.ok(row18.includes('disabled') && row18.includes('>삭제</button>'), 'keyword-protected banner delete stays locked');

// 일반 배너 행은 기존 그대로 — OFF 전환·확인창·활성 삭제
const row14 = rowOf(normalSlice, 14);
assert.ok(row14.includes('>OFF 전환</button>') && !row14.includes('disabled'), 'normal row toggle/delete untouched');
assert.ok(row14.includes('data-confirm="이 배너를 삭제하시겠습니까?"'), 'normal row keeps delete confirm');
assert.ok(!row14.includes(ADSENSE_LOCK_BADGE), 'normal row has no lock badge');

/* ---------------------------------- ③ 경계 경우 ---------------------------------- */
// 일반 배너만 있으면 보호 구역 자체가 없다
const normalOnly = bannersPage({ settings, user: adminUser, csrf: adminUser.token, banners: banners.filter((b) => ![16, 17, 18].includes(b.id)), query: new URLSearchParams('') });
assert.ok(!normalOnly.includes('data-banner-group="protected"') && !normalOnly.includes('🔒 애드센스 수익광고 보호'), 'no protected section when no protected banners');
assert.ok(!normalOnly.includes(ADSENSE_LOCK_BADGE) && !normalOnly.includes('adm-adlock-note'), 'no lock badge/notice without protected banners');
assert.equal(normalOnly.split('<table class="adm-table">').length - 1, 1, 'only one table when no protected banners');

// 보호 배너만 있으면 위 메인 목록은 빈 안내, 아래 보호 구역에 표 1개
const protectedOnly = bannersPage({ settings, user: adminUser, csrf: adminUser.token, banners: banners.filter((b) => [16, 17, 18].includes(b.id)), query: new URLSearchParams('') });
assert.ok(protectedOnly.includes('id="banner-group-normal"') && protectedOnly.includes('자주 교체하는 일반 배너가 아직 없습니다'), 'normal section shows empty notice when only protected banners exist');
assert.ok(!protectedOnly.includes('등록된 배너가 없습니다'), 'does not claim there are no banners at all');
assert.ok(protectedOnly.includes('id="banner-group-protected"') && protectedOnly.includes('🔒 애드센스 수익광고 보호'), 'protected section still rendered');
assert.equal(protectedOnly.split('<table class="adm-table">').length - 1, 1, 'only the protected table when no normal banners');
assert.ok(protectedOnly.indexOf('자주 교체하는 일반 배너가 아직 없습니다') < protectedOnly.indexOf('id="banner-group-protected"'), 'empty normal notice above protected section');

// 배너가 하나도 없으면 기존 빈 안내만, 보호 구역 없음
const emptyHtml = bannersPage({ settings, user: adminUser, csrf: adminUser.token, banners: [], query: new URLSearchParams('') });
assert.ok(emptyHtml.includes('등록된 배너가 없습니다') && emptyHtml.includes('첫 배너를 등록해 보세요.'), 'original empty state kept');
assert.ok(!emptyHtml.includes('data-banner-group="protected"') && !emptyHtml.includes(ADSENSE_LOCK_BADGE), 'no protected section when empty');

console.log('v14.92 adsense protected banners bottom section: all assertions passed');
