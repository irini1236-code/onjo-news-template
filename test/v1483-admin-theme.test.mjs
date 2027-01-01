// v14.83: 시사픽 관리자 CMS 전체 하늘색 테마 통일 — 3곳 공통
//  · 템플릿: 선택 설정 login_bg_color 를 관리자 CMS 전체(상단 바·사이드바·버튼·강조 카드·탭·링크·포커스) 테마로 확장.
//    값이 비어 있으면 기존 대표색(brand_color) 팔레트 그대로 → 굿뉴스365·기본 템플릿 100% 무변경.
//  · 시사픽 오버라이드: login_bg_color 가 비어 있으면 로고 하늘색(accent_color #00ADEF)을 관리자 CMS 전체 기본 테마로 사용.
//  · 삭제(danger)·경고 색은 빨강 유지.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adminPaletteStyle, adminThemePalette, adminThemeColor, loginPage, dashboardPage } from '../src/views/admin.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const adminViews = read('src/views/admin.mjs');
const adminCss = read('src/public/admin.css');
const dbSrc = read('src/db.mjs');

/* ---------------------------------- ⓪ 소스 가드 ---------------------------------- */
assert.ok(adminViews.includes('export function adminThemeColor('), 'adminThemeColor');
assert.ok(adminViews.includes('export function adminThemePalette('), 'adminThemePalette');
assert.ok(adminViews.includes('style="${adminPaletteStyle(settings)}"'), 'admin shell uses adminPaletteStyle (whole CMS theme)');
assert.ok(adminViews.includes('/assets/admin.css?v=36') && adminViews.includes('/assets/admin.js?v=24'), 'cache busters bumped (admin.css v30)');
assert.ok(adminViews.includes('id="loginColorPicker"') && adminViews.includes('name="login_bg_color"'), 'settings form keeps theme color field');
assert.ok(adminCss.includes('var(--adm-page-bg, var(--bg))'), 'body background follows admin theme page tone');
assert.ok(adminCss.includes('linear-gradient(180deg, var(--brand-night) 0%, var(--brand-deep) 100%)'), 'header/side bar uses themed brand night/deep gradient');
assert.ok(adminCss.includes('.btn-adm-primary { background: var(--brand); color: #fff;'), 'primary button follows theme');
assert.ok(adminCss.includes('.stat-card.is-brand { background: linear-gradient(135deg, var(--brand) 0%, var(--brand-dark) 100%);'), 'emphasis stat card follows theme');
assert.ok(adminCss.includes('.adm-tab.is-active { background: var(--brand); color: #fff; }'), 'active tab follows theme');
assert.ok(adminCss.includes('.adm-link { font-size: 13px; font-weight: 600; color: var(--brand);'), 'links follow theme');
assert.ok(adminCss.includes(':focus-visible { outline: 3px solid var(--brand-mid);'), 'focus ring follows theme');
// 위험·경고는 빨강 유지
assert.ok(adminCss.includes('.btn-adm-danger { background: #fff; border-color: #fecaca; color: #b91c1c; }'), 'danger button stays red');
assert.ok(adminCss.includes('.btn-adm-danger:hover { background: #fef2f2; }'), 'danger hover stays red');
assert.ok(adminCss.includes('.stat-card.is-alert { background: #fef2f2; border-color: #fecaca; }'), 'alert card stays red');
assert.ok(adminCss.includes('.adm-badge { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; background: #ef4444;'), 'report badge stays red');
assert.ok(dbSrc.includes("login_bg_color: ''"), 'DEFAULT_SETTINGS keeps login_bg_color empty');

const relLum = (hex) => {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const A = relLum(a), B = relLum(b); return (Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05); };

const hasAccentFallback = adminViews.includes('settings.login_bg_color || settings.accent_color');

/* ---------------------------------- ① 비어 있으면 기존 팔레트 100% 그대로 ---------------------------------- */
if (!hasAccentFallback) {
  const plain = adminPaletteStyle({ brand_color: '#1E3A8A', accent_color: '#F97316' });
  assert.equal(plain, '--brand:#1E3A8A;--brand-dark:#193174;--brand-deep:#101E48;--brand-night:#0B142E;--brand-tint:#EFF1F7;--brand-soft:#DDE1ED;--brand-mid:#9AA6CA;--on-brand:#FFFFFF;--brand-accent:#6D4B5A;--accent:#F97316;', 'empty theme → exactly the old brand palette (no extra var)');
  assert.equal(adminThemePalette({ brand_color: '#1E3A8A', accent_color: '#F97316' }), null, 'no theme palette when login_bg_color empty');
  assert.ok(!plain.includes('--adm-page-bg'), 'no page tone var when theme empty');
  assert.equal(adminThemeColor({ brand_color: '#1E3A8A', login_bg_color: '' }), '', 'adminThemeColor empty');
  // 굿뉴스365(네이비) 로그인 화면도 그대로 — 예전과 byte 단위 동일한 style 속성
  const gnLogin = loginPage({ settings: { site_name: '굿뉴스365', brand_color: '#1E3A8A', accent_color: '#F97316', site_type: 'classic', logo_url: '' } });
  assert.ok(gnLogin.includes('style="--brand:#1E3A8A;--brand-dark:#193174;--brand-deep:#101E48;--brand-night:#0B142E;--brand-tint:#EFF1F7;--brand-soft:#DDE1ED;--brand-mid:#9AA6CA;--on-brand:#FFFFFF;--brand-accent:#6D4B5A;--accent:#F97316;"'), 'GN login style byte-identical to before');
  assert.ok(!gnLogin.includes('--adm-page-bg') && !gnLogin.includes('--login-bg-1'), 'GN login gets no theme vars');
}

/* ---------------------------------- ② 하늘색(#00ADEF) 테마 팔레트 ---------------------------------- */
const sky = adminThemePalette({ brand_color: '#E81828', accent_color: '#00ADEF', login_bg_color: '#00ADEF' });
assert.ok(sky, 'theme palette derived from login_bg_color');
assert.equal(sky.brand, '#007DAC', 'primary = readable deep sky blue (logo sky #00ADEF darkened 28%)');
assert.equal(sky.dark, '#00688F', 'hover/dark = deeper sky');
assert.equal(sky.deep, '#007AAF', 'header gradient bottom near #007dc5');
assert.equal(sky.night, '#005E8D', 'header gradient top near #005f99');
assert.equal(sky.pageBg, '#F2FBFE', 'soft sky page tone');
const skyCss = adminPaletteStyle({ brand_color: '#E81828', accent_color: '#00ADEF', login_bg_color: '#00ADEF' });
assert.ok(skyCss.includes('--brand:#007DAC;--brand-dark:#00688F;--brand-deep:#007AAF;--brand-night:#005E8D;'), 'admin CMS vars carry the sky theme');
assert.ok(skyCss.includes('--adm-page-bg:#F2FBFE;'), 'page tone var emitted');
assert.equal((skyCss.match(/--brand:/g) || []).length, 1, 'single --brand declaration');
assert.ok(skyCss.includes('--accent:#00ADEF'), 'site accent stays logo sky for AI card accent bar');

// 흰 글씨 대비 — 버튼·링크 4.5:1+, 상단 바 그라데이션 4.6:1+
assert.ok(contrast(sky.brand, '#FFFFFF') >= 4.5, `white on primary button ${contrast(sky.brand, '#FFFFFF').toFixed(2)}:1 ≥ 4.5`);
assert.ok(contrast(sky.dark, '#FFFFFF') >= 4.5, `white on hover/dark ${contrast(sky.dark, '#FFFFFF').toFixed(2)}:1 ≥ 4.5`);
assert.ok(contrast(sky.deep, '#FFFFFF') >= 4.6, `white on header gradient bottom ${contrast(sky.deep, '#FFFFFF').toFixed(2)}:1 ≥ 4.6`);
assert.ok(contrast(sky.night, '#FFFFFF') >= 4.6, `white on header gradient top ${contrast(sky.night, '#FFFFFF').toFixed(2)}:1 ≥ 4.6`);
assert.ok(contrast(sky.dark, sky.tint) >= 4.5, 'dark text on sky tint ≥ 4.5');

// 아주 밝은 테마 색을 골라도 흰 글씨가 읽히도록 충분히 어둡게 보정
const lightTheme = adminThemePalette({ login_bg_color: '#FFD400' });
assert.ok(contrast(lightTheme.brand, '#FFFFFF') >= 4.5, 'bright theme colors are darkened until white text passes 4.5:1');

/* ---------------------------------- ③ 대시보드 HTML 에 실제 적용 ---------------------------------- */
const baseSettings = { site_name: '시사픽', site_type: 'magazine', brand_color: '#E81828', accent_color: '#00ADEF', login_bg_color: '#00ADEF', plan: '50GB', api_key: 'k'.repeat(24) };
const user = { username: 'admin', displayName: '관리자', role: 'hq', permissions: '' };
const stats = { total: 50042, visible: 50034, published: 50030, embargoReleased: 4, draft: 5, embargo: 3, bannersOn: 2, banners: 2, reportsNew: 0 };
const html = dashboardPage({ settings: baseSettings, user, csrf: 'x'.repeat(12), stats, storage: null, recent: [], query: null, aiQuota: null });
assert.ok(html.includes('<html lang="ko" style="--brand:#007DAC;--brand-dark:#00688F;--brand-deep:#007AAF;--brand-night:#005E8D;'), 'dashboard shell carries sky theme');
assert.ok(html.includes('--adm-page-bg:#F2FBFE;'), 'dashboard page tone var');
assert.ok(html.includes('/assets/admin.css?v=36'), 'dashboard bumps css v30');
assert.ok(html.includes('class="stat-card is-brand"'), '노출 중 emphasis card present');
assert.ok(html.includes('＋ 새 기사 작성'), 'primary new-article button present');
const login = loginPage({ settings: baseSettings });
assert.ok(login.includes('--brand:#007DAC') && login.includes('--login-bg-1:#F0FAFE'), 'login screen follows the same sky theme');

/* ---------------------------------- ④ 시사픽 기본값 vs 기본 템플릿 ---------------------------------- */
if (hasAccentFallback) {
  // 시사픽: login_bg_color 가 비어 있어도 accent_color(#00ADEF 로고 하늘색)가 관리자 CMS 전체 기본 테마
  const s = { brand_color: '#E81828', accent_color: '#00ADEF' };
  assert.equal(adminThemeColor(s), '#00ADEF', 'sisapick fallback theme color = accent_color');
  const css = adminPaletteStyle(s);
  assert.ok(css.includes('--brand:#007DAC;--brand-dark:#00688F;--brand-deep:#007AAF;--brand-night:#005E8D;') && css.includes('--adm-page-bg:#F2FBFE;'), 'sisapick admin CMS sky by default');
  assert.ok(!css.includes('--brand:#E81828'), 'red brand not used inside admin CMS');
  // 설정에 색을 넣으면 그 색이 우선
  const own = adminPaletteStyle({ ...s, login_bg_color: '#1F7FB8' });
  assert.ok(!own.includes('--brand:#007DAC') && own.includes('--brand:#'), 'explicit login_bg_color overrides accent fallback');
} else {
  // 기본 템플릿(GN 등): login_bg_color 없으면 대표색 그대로, 있으면 관리자 CMS 전체가 그 색으로
  const gn = { brand_color: '#1E3A8A', accent_color: '#F97316' };
  assert.ok(adminPaletteStyle(gn).startsWith('--brand:#1E3A8A;'), 'default template keeps brand navy');
  const themed = adminPaletteStyle({ ...gn, login_bg_color: '#00ADEF' });
  assert.ok(themed.includes('--brand:#007DAC;--brand-dark:#00688F;--brand-deep:#007AAF;--brand-night:#005E8D;') && themed.includes('--adm-page-bg:#F2FBFE;'), 'setting login_bg_color themes the whole admin CMS');
}

console.log('PASS v1483-admin-theme');
