// v14.25: 마우스 커서를 따라다니는 캐릭터(온조 친구) — 고객사 설정 + 독자 화면 렌더링 단위 테스트
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, setSettings, CURSOR_PET_TYPES, cursorPetType, cursorPetUrl } from '../src/db.mjs';
import { renderDocument } from '../src/views/layout.mjs';
import { settingsPage } from '../src/views/admin.mjs';

const db = new DatabaseSync(':memory:');
initSchema(db);
const st = getAllSettings(db);
// 기본값: OFF · 기자 온조새
assert.equal(st.cursor_pet_enabled, '0');
assert.equal(st.cursor_pet_type, 'reporter');
assert.equal(Object.keys(CURSOR_PET_TYPES).length, 4);
assert.deepEqual(Object.keys(CURSOR_PET_TYPES), ['reporter', 'bowtie', 'headband', 'cat']);
// 알 수 없는 값은 기본값 reporter 로 폴백
assert.equal(cursorPetType({ cursor_pet_type: 'unknown' }), 'reporter');
assert.equal(cursorPetType({ cursor_pet_type: 'cat' }), 'cat');
assert.equal(cursorPetUrl({ cursor_pet_type: 'bowtie' }), '/assets/mascots/onjosae-bowtie.png');

// 자산 파일이 src/public/mascots/ 에 실제로 있다(/assets/mascots/... 로 서빙)
for (const p of Object.values(CURSOR_PET_TYPES)) {
  assert.ok(existsSync(new URL('../src/public/mascots/' + p.file, import.meta.url)), 'missing mascot ' + p.file);
}
assert.ok(existsSync(new URL('../src/public/cursor-pet.js', import.meta.url)));

const head = '<title>t</title>';
// 기본(OFF): 독자 화면에 캐릭터·스크립트가 없다
let html = renderDocument({ settings: st, categories: [], head, body: '<main id="main"></main>' });
assert.ok(!html.includes('cursor-pet') && !html.includes('id="cursorPet"') && !html.includes('cursor-pet.js'));

// ON: 선택한 캐릭터 이미지 + 스크립트가 들어간다
setSettings(db, { cursor_pet_enabled: '1', cursor_pet_type: 'cat' });
const on = getAllSettings(db);
html = renderDocument({ settings: on, categories: [], head, body: '<main id="main"></main>' });
assert.ok(html.includes('<img class="cursor-pet" id="cursorPet" src="/assets/mascots/mascot-cat.svg"'));
assert.ok(html.includes('aria-hidden="true"') && html.includes('width="30" height="30"'));
assert.ok(html.includes('<script src="/assets/cursor-pet.js?v=1" defer></script>'));
for (const id of ['reporter', 'bowtie', 'headband', 'cat']) {
  const h = renderDocument({ settings: { ...on, cursor_pet_type: id }, categories: [], head, body: '' });
  assert.ok(h.includes('/assets/mascots/' + CURSOR_PET_TYPES[id].file));
}

// 관리자 설정 화면: 고객사(admin) · 본사(hq) 모두 토글과 4종 이미지 선택(미리보기)이 보인다
const userAdmin = { role: 'admin', token: 't', displayName: 'admin', username: 'admin' };
const userHq = { role: 'hq', token: 't', displayName: 'hq', username: 'hq' };
for (const u of [userAdmin, userHq]) {
  const page = settingsPage({ settings: on, user: u, csrf: 't', storage: null, categories: [], query: new URLSearchParams() });
  assert.ok(page.includes('name="cursor_pet_enabled"') && page.includes('name="cursor_pet_type"'));
  for (const p of Object.values(CURSOR_PET_TYPES)) assert.ok(page.includes('/assets/mascots/' + p.file));
  assert.ok(page.includes('value="cat" checked'));
}

// 독자 CSS: pointer-events none · 데스크톱 포인터 전용 · reduced-motion 숨김 · 30px
const css = readFileSync(new URL('../src/public/style.css', import.meta.url), 'utf8');
assert.ok(css.includes('.cursor-pet {') && css.includes('pointer-events: none') && css.includes('width: 30px; height: 30px;'));
assert.ok(css.includes('@media (hover: hover) and (pointer: fine) { .cursor-pet:not([hidden]) { display: block; } }'));
assert.ok(css.includes('@media (prefers-reduced-motion: reduce) { .cursor-pet { display: none !important; } }'));
const js = readFileSync(new URL('../src/public/cursor-pet.js', import.meta.url), 'utf8');
assert.ok(js.includes("matchMedia('(hover: hover) and (pointer: fine)')") && js.includes("matchMedia('(prefers-reduced-motion: reduce)')"));
assert.ok(!js.includes('localStorage'));

// .to-top: 푸터에 은은하게 녹아드는 매트 다크 원(광택·강한 링 없음)
assert.ok(css.includes('.to-top {') && css.includes('background: rgba(3, 8, 22, .42);'));
assert.ok(!css.includes('radial-gradient(circle at 32% 24%, #35549f'));

// 푸터 위 흰 여백 — 마지막 섹션과 .site-footer 사이 충분한 여유(PC 68px · 모바일 48px)
assert.ok(css.includes('.site-footer { margin-top: 68px;'));
assert.ok(css.includes('.type-feed .site-footer { margin-top: 68px; }'));
assert.ok(css.includes('.type-feed .site-footer { margin-top: 48px; }'));
assert.ok(css.includes('  .site-footer { margin-top: 48px; }'));

// 영상판 배경 — 꽉 찬 불투명(#121826) 대신 alpha .72~.86 반투명 그라데이션
assert.ok(css.includes('linear-gradient(135deg, rgba(14, 38, 78, .86) 0%, rgba(30, 72, 128, .78) 52%, rgba(16, 78, 100, .80) 100%)'));
assert.ok(!css.includes('border-radius: 30px; background: #121826;'));
db.close();
console.log('PASS cursor pet defaults off, admin picks 4 mascots with preview, reader renders selected 30px pet only when enabled, desktop-pointer-only CSS, subtle to-top');
