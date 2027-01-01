// v14.79: 관리자 로그인 화면 한 화면 맞춤(스크롤 0) — 3곳 공통 (admin.css v28)
//   ① body.adm-login-body 기본 margin 8px 제거(모든 화면에서 위·아래 16px 스크롤 원인) + 100dvh + 컴팩트 여백
//   ② 짧은 화면(max-height 560px) 압축 규칙
//   ③ 비밀번호 칸 눈 토글 빠진 곳 없음 — 서버 렌더 전부 pwWrap, 나머지는 admin.js 자동 보강
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loginPage, signupPage } from '../src/views/admin.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const adminCss = read('src/public/admin.css');
const adminViews = read('src/views/admin.mjs');
const adminJs = read('src/public/admin.js');

/* ---------------------------------- 0) 캐시 버스터 ---------------------------------- */
assert.ok(adminViews.includes('/assets/admin.css?v=38'), 'admin.css?v=38');
assert.ok(!adminViews.includes('/assets/admin.css?v=27'), 'old admin.css v27 removed');

/* ---------------------------------- 1) 로그인 화면 스크롤 0 ---------------------------------- */
assert.ok(
  adminCss.includes('body.adm-login-body { display: flex; align-items: center; justify-content: center; min-height: 100vh; min-height: 100dvh; margin: 0; padding: 18px 24px;'),
  'login body: margin 0 + dvh + compact padding'
);
assert.ok(adminCss.includes('.adm-login-card { padding: 28px 30px 20px;'), 'compact card padding');
assert.ok(adminCss.includes('.adm-login-head { display: flex; flex-direction: column; align-items: center; gap: 5px; margin-bottom: 16px;'), 'compact head');
assert.ok(adminCss.includes('.adm-login-logo { max-height: 46px;'), 'compact logo');
assert.ok(adminCss.includes('.adm-login-name { font-size: 21px;'), 'compact name');
assert.ok(adminCss.includes('.adm-login-form .adm-field { margin-bottom: 11px; }'), 'compact field gap');
assert.ok(adminCss.includes('.adm-login-foot { margin-top: 14px;'), 'compact foot');
assert.ok(adminCss.includes('.adm-login-copy { margin-top: 12px;'), 'compact copy');
assert.ok(adminCss.includes('@media (max-height: 560px)'), 'short viewport compaction rule');

/* ---------------------------------- 2) 비밀번호 눈 토글 점검 ---------------------------------- */
const settings = { site_name: '테스트일보', site_type: 'classic' };
const loginHtml = loginPage({ settings });
const signupHtml = signupPage({ settings, values: {} });
assert.ok(loginHtml.includes('class="pw-wrap"') && loginHtml.includes('data-pw-toggle'), 'login eye button present');
assert.ok(signupHtml.includes('class="pw-wrap"') && signupHtml.includes('data-pw-toggle'), 'signup eye button present');
// 관리자 화면의 모든 input[type=password] 가 pwWrap(...) 으로 감싸져 있는지
const pwInputs = adminViews.match(/<input type="password"/g) || [];
const wrapped = adminViews.match(/pwWrap\('<input type="password"/g) || [];
assert.ok(pwInputs.length >= 6, 'password inputs exist');
assert.equal(pwInputs.length, wrapped.length, 'every admin password input wrapped in pwWrap');
// 서버가 감싸지 않은 칸은 admin.js 가 자동으로 눈 버튼을 붙인다
assert.ok(adminJs.includes("document.querySelectorAll('input[type=\"password\"]')") && adminJs.includes("btn.className = 'pw-eye';"), 'admin.js auto-enhance password inputs');

console.log('PASS v1479-login-one-screen');
