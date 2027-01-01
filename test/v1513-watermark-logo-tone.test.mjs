// v15.13: 사진 워터마크 로고 기본화 + 흰색/옅은 회색 로고 톤 + 하단 여백 상향
//   ① 기본값: watermark_type 'logo'(사이트 로고 자동 참조) · watermark_logo '__site_logo__' · watermark_logo_tone 'white' · enabled '0'(OFF 유지)
//   ② 로고가 아예 없는 사이트만 텍스트('© 제호')로 대체 · SVG 로고는 같은 이름 PNG 짝(logo.svg → logo.png)으로 합성
//   ③ 설정 화면: 로고 색상 선택(흰색/옅은 회색/원본 컬러) · 미리보기 실제 사이트 로고 + 필터 · 미리보기 여백 6.5% / 4.5%
//   ④ 실제 Pillow 합성: white(#FFFFFF) · gray(#D1D5DB) · original 픽셀 RGB 검증
//   ⑤ 하단 여백 상향: 위·아래 사진 높이의 6.5%(최소 28px) · 좌·우 사진 가로의 4.5%(최소 20px) — 기존 3.5% 보다 확실히 위로
//   ⑥ 설정 저장(POST /admin/settings): watermark_logo_tone 검증·유지
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, setSetting, listCategories, DEFAULT_SETTINGS } from '../src/db.mjs';
import { settingsPage, editorPage } from '../src/views/admin.mjs';
import * as adminRoutes from '../src/routes/admin.mjs';
import { saveMedia } from '../src/uploads.mjs';
import { watermarkFromSettings, hasWatermarkMarker, WATERMARK_LOGO_TONES, normalizeWatermarkLogoTone, WATERMARK_SITE_LOGO, prepareWatermarkLogo } from '../src/watermark.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const adminViews = read('src/views/admin.mjs');
const adminRoutesSrc = read('src/routes/admin.mjs');
const adminCss = read('src/public/admin.css');
const adminJs = read('src/public/admin.js');
const pySrc = read('src/webp_encode.py');
const now = '2027-01-01T21:30:00.000Z';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-wm-v1513-'));
const py = (args, input) => {
  const r = spawnSync('python3', args, { encoding: 'utf8', input, timeout: 30000 });
  if (r.status !== 0) throw new Error('python failed: ' + (r.stderr || r.stdout || ''));
  return r.stdout;
};

/* ---------------------------------- 0) 시험용 사진 · 로고 만들기 ---------------------------------- */
// 평평한 배경(800×600) — 합성 픽셀의 RGB 를 정확히 계산해 검증할 수 있다
const basePng = path.join(tmpRoot, 'base.png');
const tallPng = path.join(tmpRoot, 'tall.png');
const logoPng = path.join(tmpRoot, 'logo.png');
py(['-c', `
from PIL import Image, ImageDraw
import sys
Image.new('RGB', (800, 600), (40, 60, 80)).save(sys.argv[1])
Image.new('RGB', (800, 1000), (40, 60, 80)).save(sys.argv[2])
lg = Image.new('RGBA', (300, 120), (0, 0, 0, 0))
ImageDraw.Draw(lg).rectangle((1, 1, 298, 118), fill=(220, 38, 38, 255))
lg.save(sys.argv[3])
`, basePng, tallPng, logoPng]);
const baseBuf = fs.readFileSync(basePng);
const tallBuf = fs.readFileSync(tallPng);

const statsPy = `
import sys, json
import numpy as np
from PIL import Image
im = np.asarray(Image.open(sys.argv[1]).convert('RGB'), dtype=int)
h, w, _ = im.shape
bg = np.array([40, 60, 80])
d = np.abs(im - bg).sum(axis=2)
ys, xs = np.where(d > 12)
out = {'w': w, 'h': h, 'count': int(len(xs))}
if len(xs):
    x0, x1, y0, y1 = int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())
    out.update({'x0': x0, 'y0': y0, 'x1': x1, 'y1': y1,
                'left': x0, 'right': w - 1 - x1, 'top': y0, 'bottom': h - 1 - y1})
    sub = im[y0 + 6:y1 - 5, x0 + 6:x1 - 5].reshape(-1, 3)
    out['median'] = [int(v) for v in np.median(sub, axis=0)]
    out['center'] = [int(v) for v in im[(y0 + y1) // 2, (x0 + x1) // 2]]
print(json.dumps(out))
`;
const stats = (file) => JSON.parse(py(['-c', statsPy, file]).trim().split('\n').pop());

const near = (got, want, tol, label) => {
  for (let i = 0; i < 3; i += 1) assert.ok(Math.abs(got[i] - want[i]) <= tol, `${label} RGB[${i}] ${got[i]} ≈ ${want[i]} (±${tol}) — got (${got.join(',')})`);
};

/* ---------------------------------- 1) 기본값 · 정적 확인 ---------------------------------- */
{
  assert.equal(DEFAULT_SETTINGS.watermark_enabled, '0', 'v15.13 도 전체 기본값은 OFF 유지');
  assert.equal(DEFAULT_SETTINGS.watermark_type, 'logo', '기본 종류 = 로고');
  assert.equal(DEFAULT_SETTINGS.watermark_logo, WATERMARK_SITE_LOGO, '기본 로고 = 사이트 로고 자동 참조(__site_logo__)');
  assert.equal(DEFAULT_SETTINGS.watermark_logo_tone, 'white', '기본 로고 색상 = 흰색');
  assert.equal(DEFAULT_SETTINGS.watermark_opacity, '35');
  assert.equal(DEFAULT_SETTINGS.watermark_position, 'br');
  assert.equal(DEFAULT_SETTINGS.watermark_size, 'md');
  assert.equal(Object.keys(WATERMARK_LOGO_TONES).join(','), 'white,gray,original', '로고 색상 3종');
  assert.equal(WATERMARK_LOGO_TONES.white.color, '#FFFFFF');
  assert.equal(WATERMARK_LOGO_TONES.gray.color, '#D1D5DB');
  assert.equal(normalizeWatermarkLogoTone('gray'), 'gray');
  assert.equal(normalizeWatermarkLogoTone('original'), 'original');
  assert.equal(normalizeWatermarkLogoTone('neon'), 'white', '모르는 색상 → 기본 흰색');
  assert.equal(normalizeWatermarkLogoTone(''), 'white');

  const db0 = new DatabaseSync(':memory:'); initSchema(db0);
  const s0 = getAllSettings(db0); db0.close();
  assert.equal(s0.watermark_enabled, '0', '새 사이트 기본 OFF');
  assert.equal(s0.watermark_type, 'logo');
  assert.equal(s0.watermark_logo_tone, 'white');

  // 사이트 로고가 있으면 __site_logo__ → 그 로고를 자동 참조
  const wmSite = watermarkFromSettings({ ...s0, site_name: '굿뉴스365', logo_url: '/assets/logo-goodnews365.svg' });
  assert.equal(wmSite.enabled, false, '기본은 꺼짐');
  assert.equal(wmSite.type, 'logo');
  assert.equal(wmSite.typeSetting, 'logo');
  assert.equal(wmSite.logo, '/assets/logo-goodnews365.svg', '사이트 로고 자동 참조');
  assert.equal(wmSite.tone, 'white', '기본 흰색');
  assert.equal(wmSite.logoMissing, false);

  // 로고 색상 지정
  assert.equal(watermarkFromSettings({ ...s0, logo_url: '/assets/a.svg', watermark_logo_tone: 'gray' }).tone, 'gray');
  assert.equal(watermarkFromSettings({ ...s0, logo_url: '/assets/a.svg', watermark_logo_tone: 'original' }).tone, 'original');
  assert.equal(watermarkFromSettings({ ...s0, logo_url: '/assets/a.svg', watermark_logo_tone: 'bogus' }).tone, 'white');

  // 직접 올린 로고가 있으면 그것을 쓴다
  const wmCustom = watermarkFromSettings({ ...s0, site_name: '굿뉴스365', logo_url: '/assets/logo-goodnews365.svg', watermark_logo: '/uploads/wm.png', watermark_logo_tone: 'original' });
  assert.equal(wmCustom.logo, '/uploads/wm.png');
  assert.equal(wmCustom.tone, 'original');

  // 로고가 아예 없는 사이트만 텍스트('© 제호')로 대체
  const wmNoLogo = watermarkFromSettings({ ...s0, site_name: '굿뉴스365', logo_url: '' });
  assert.equal(wmNoLogo.logoMissing, true, '로고 없음 표시');
  assert.equal(wmNoLogo.type, 'text', '텍스트로 자동 대체');
  assert.equal(wmNoLogo.typeSetting, 'logo', '설정값 자체는 로고 유지');
  assert.equal(wmNoLogo.text, '© 굿뉴스365');

  // 텍스트를 고르면 로고가 있어도 텍스트
  const wmText = watermarkFromSettings({ ...s0, site_name: '굿뉴스365', logo_url: '/assets/logo-goodnews365.svg', watermark_type: 'text' });
  assert.equal(wmText.type, 'text');
  assert.equal(wmText.typeSetting, 'text');

  // 정적 계약 — 설정 화면 · 저장 라우트 · 미리보기 CSS/JS · 합성 스크립트
  assert.ok(adminViews.includes('name="watermark_logo_tone" id="wmLogoTone"'), '로고 색상 선택칸');
  assert.ok(adminViews.includes('data-tone="${tone}"'), '미리보기 data-tone');
  assert.ok(adminViews.includes('wm-logo-preview-tone wm-tone-${tone}'), '로고 카드 색상 미리보기');
  for (const k of ['white', 'gray', 'original']) assert.ok(adminViews.includes(`name="watermark_logo_tone"`) && WATERMARK_LOGO_TONES[k], `톤 ${k}`);
  assert.ok(adminViews.includes("value=\"logo\" ${wm.typeSetting === 'logo' ? 'selected' : ''}"), '기본 선택 = 로고');
  assert.ok(adminRoutesSrc.includes("watermark_logo_tone: ['white', 'gray', 'original'].includes(String(f.watermark_logo_tone || ''))"), '설정 저장: watermark_logo_tone 검증');
  assert.ok(adminRoutesSrc.includes("['text', 'logo'].includes(String(cur.watermark_type || '')) ? String(cur.watermark_type) : 'logo'"), '설정 저장: watermark_type 기본 로고');
  assert.ok(adminCss.includes('.wm-preview-mark.is-br { bottom: 6.5%; right: 4.5%; }'), '미리보기 우하 여백 6.5% / 4.5%');
  assert.ok(adminCss.includes('.wm-preview-mark.is-bl { bottom: 6.5%; left: 4.5%; }'), '미리보기 좌하 여백 6.5% / 4.5%');
  assert.ok(adminCss.includes('.wm-preview-mark.is-tr { top: 6.5%; right: 4.5%; }'), '미리보기 우상 여백 6.5% / 4.5%');
  assert.ok(adminCss.includes('.wm-preview-mark.is-tl { top: 6.5%; left: 4.5%; }'), '미리보기 좌상 여백 6.5% / 4.5%');
  assert.ok(!adminCss.includes('.wm-preview-mark.is-br { bottom: 4%;'), '옛 4% 미리보기 여백 제거');
  assert.ok(adminJs.includes("white: 'brightness(0) invert(1)'"), '미리보기 흰색 필터');
  assert.ok(adminJs.includes("gray: 'grayscale(1) brightness(0) invert(0.82)'"), '미리보기 옅은 회색 필터');
  assert.ok(pySrc.includes('WM_MARGIN_Y_RATIO, WM_MARGIN_Y_MIN = 0.065, 28'), '합성 세로 여백 6.5% · 최소 28px');
  assert.ok(pySrc.includes('WM_MARGIN_X_RATIO, WM_MARGIN_X_MIN = 0.045, 20'), '합성 가로 여백 4.5% · 최소 20px');
  assert.ok(pySrc.includes('WM_TONE_RGB = {"white": (255, 255, 255), "gray": (209, 213, 219)}'), '톤 RGB #FFFFFF / #D1D5DB');
}

/* ---------------------------------- 2) 설정 화면 마크업 · 미리보기 ---------------------------------- */
{
  const db = new DatabaseSync(':memory:'); initSchema(db);
  const settings = getAllSettings(db);
  const cats = listCategories(db);
  const user = { id: 1, username: 'admin', display_name: '관리자', role: 'admin', token: 'csrf-wm-tone-1234567890' };
  const q = new URLSearchParams();
  const gn = { ...settings, site_name: '굿뉴스365', logo_url: '/assets/logo-goodnews365.svg' };

  const sp = settingsPage({ settings: gn, user, csrf: user.token, query: q, categories: cats });
  assert.ok(sp.includes('id="wmStateBadge">기본 OFF<'), '기본 OFF 유지');
  assert.ok(sp.includes('<option value="logo" selected>로고 이미지 — 사이트 로고 자동 (기본)</option>'), '종류 기본 로고');
  assert.ok(sp.includes('<option value="white" selected>흰색 (기본) · #FFFFFF</option>'), '색상 기본 흰색');
  assert.ok(sp.includes('<option value="gray" >옅은 회색 · #D1D5DB</option>'), '옅은 회색 선택지');
  assert.ok(sp.includes('<option value="original" >원본 컬러</option>'), '원본 컬러 선택지');
  assert.ok(sp.includes('id="wmLogoSite" checked>'), '기본: 사이트 로고 재사용 체크');
  assert.ok(sp.includes('id="wmLogoRow">'), '기본: 로고 줄 보임');
  assert.ok(sp.includes('id="wmTextRow" hidden>'), '기본: 텍스트 내용 줄 숨김');
  assert.ok(sp.includes('data-type="logo" data-tone="white"'), '미리보기 기본 로고·흰색');
  assert.ok(sp.includes('data-logo="/assets/logo-goodnews365.svg"'), '미리보기 실제 사이트 로고');
  assert.ok(sp.includes('<img class="wm-preview-logo" id="wmPreviewLogo" src="/assets/logo-goodnews365.svg" alt="">'), '미리보기 로고 이미지 = 실제 사이트 로고');
  assert.ok(sp.includes('wm-logo-preview-tone wm-tone-white'), '로고 카드 흰색 미리보기');
  assert.ok(sp.includes('워터마크 로고: 사이트 로고 자동'), '미리보기 안내');

  const spGray = settingsPage({ settings: { ...gn, watermark_logo_tone: 'gray', watermark_position: 'bl' }, user, csrf: user.token, query: q, categories: cats });
  assert.ok(spGray.includes('<option value="gray" selected>옅은 회색 · #D1D5DB</option>'), '저장된 옅은 회색 선택');
  assert.ok(spGray.includes('data-tone="gray"'), '미리보기 data-tone gray');
  assert.ok(spGray.includes('is-bl'), '저장된 위치 bl');
  assert.ok(spGray.includes('wm-logo-preview-tone wm-tone-gray'), '로고 카드 회색 미리보기');

  const spText = settingsPage({ settings: { ...gn, watermark_type: 'text' }, user, csrf: user.token, query: q, categories: cats });
  assert.ok(spText.includes('<option value="text" selected>텍스트 — ‘© 제호’ 등 글자</option>'), '텍스트 선택');
  assert.ok(spText.includes('id="wmTextRow">'), '텍스트 내용 줄 보임');
  assert.ok(spText.includes('id="wmLogoRow" hidden>'), '로고 줄 숨김');
  assert.ok(spText.includes('data-type="text"'), '미리보기 텍스트');

  // 로고 없는 사이트 → 안내문이 ‘텍스트로 대체’를 알린다
  const spNoLogo = settingsPage({ settings: { ...settings, site_name: '굿뉴스365' }, user, csrf: user.token, query: q, categories: cats });
  assert.ok(spNoLogo.includes('로고 이미지가 없어 텍스트 워터마크로 대체됩니다.'), '로고 없음 안내');
  assert.ok(spNoLogo.includes('<option value="logo" selected>'), '설정 선택은 여전히 로고');

  // 기사 편집 요약 — 로고 흰색 / 로고 없음 텍스트 대체
  const edLogo = editorPage({ settings: gn, user, csrf: user.token, article: null, categories: cats, isNew: true, query: q, reporterOptions: [] });
  assert.ok(edLogo.includes('로고 이미지 (흰색 · 기본)'), '편집 요약: 로고 흰색');
  const edNo = editorPage({ settings: { ...settings, site_name: '굿뉴스365' }, user, csrf: user.token, article: null, categories: cats, isNew: true, query: q, reporterOptions: [] });
  assert.ok(edNo.includes('© 굿뉴스365') && edNo.includes('로고가 없어 텍스트로 대체'), '편집 요약: 로고 없으면 텍스트 대체 안내');
  const edGray = editorPage({ settings: { ...gn, watermark_logo_tone: 'original' }, user, csrf: user.token, article: null, categories: cats, isNew: true, query: q, reporterOptions: [] });
  assert.ok(edGray.includes('로고 이미지 (원본 컬러)'), '편집 요약: 원본 컬러');
  db.close();
}

/* ---------------------------------- 3) 실제 Pillow 합성 — 톤 RGB · 여백 상향 ---------------------------------- */
const tenantDir = fs.mkdtempSync(path.join(tmpRoot, 'tenant-'));
const tenant = { slug: 't1', uploadsDir: tenantDir };
fs.copyFileSync(logoPng, path.join(tenantDir, 'logo.png'));
const fileOf = (url) => path.join(tenantDir, String(url).replace(/^\/uploads\//, ''));
const baseSettings = { site_name: '굿뉴스365', logo_url: '/uploads/logo.png', watermark_enabled: '1', watermark_type: 'logo', watermark_opacity: '80', watermark_position: 'br', watermark_size: 'md' };

{
  // 기준: 워터마크 없는 사진 (배경 그대로)
  const plain = await saveMedia(tenant, baseBuf, { articlePhoto: true });
  assert.ok(!plain.watermark);
  const plainSt = stats(fileOf(plain.url));
  assert.equal(plainSt.count, 0, '기준 사진은 평평한 배경');

  // ① 흰색(기본) — #FFFFFF · 80% 투명도 · 오른쪽 아래 · 800×600
  //    기대 색 = 배경 20% + 흰색 80% = (212, 216, 220)
  const sWhite = await saveMedia(tenant, baseBuf, { articlePhoto: true, watermark: watermarkFromSettings(baseSettings) });
  assert.equal(sWhite.watermark, true, '흰색 로고 합성');
  assert.equal(hasWatermarkMarker(fs.readFileSync(fileOf(sWhite.url))), true, '마커 기록');
  const stW = stats(fileOf(sWhite.url));
  near(stW.median, [212, 216, 220], 12, '흰색 로고');
  // 여백 상향 검증: 800×600 → 위·아래 max(28, round(600*0.065)=39)px, 좌·우 max(20, round(800*0.045)=36)px
  assert.ok(Math.abs(stW.bottom - 39) <= 3, `하단 여백 6.5% (39px) 근처 — 실제 ${stW.bottom}px`);
  assert.ok(Math.abs(stW.right - 36) <= 3, `우측 여백 4.5% (36px) 근처 — 실제 ${stW.right}px`);
  // 옛 기준(3.5% = 21px)보다 확실히 위로 올라갔다
  assert.ok(stW.bottom >= 21 + 12, `옛 하단 3.5%(21px)보다 ${stW.bottom - 21}px 위로`);
  // 크기 18% = 144px 폭
  const wW = stW.x1 - stW.x0 + 1;
  assert.ok(Math.abs(wW - 800 * 0.18) <= 800 * 0.18 * 0.12, `로고 폭 18% 근처 (${wW}px)`);

  // ② 옅은 회색 — #D1D5DB (209,213,219) · 80% → (175, 182, 191)
  const sGray = await saveMedia(tenant, baseBuf, { articlePhoto: true, watermark: watermarkFromSettings({ ...baseSettings, watermark_logo_tone: 'gray' }) });
  assert.equal(sGray.watermark, true, '옅은 회색 로고 합성');
  const stG = stats(fileOf(sGray.url));
  near(stG.median, [175, 182, 191], 12, '옅은 회색 로고');
  assert.ok(stW.median[0] - stG.median[0] > 25, `흰색(${stW.median[0]}) 이 옅은 회색(${stG.median[0]}) 보다 밝다`);
  assert.ok(Math.abs(stG.bottom - 39) <= 3, `옅은 회색도 같은 하단 여백 (${stG.bottom}px)`);

  // ③ 원본 컬러 — 로고 원래 빨강 (220,38,38) · 80% → (184, 42, 46)
  const sOrig = await saveMedia(tenant, baseBuf, { articlePhoto: true, watermark: watermarkFromSettings({ ...baseSettings, watermark_logo_tone: 'original' }) });
  assert.equal(sOrig.watermark, true, '원본 컬러 로고 합성');
  const stO = stats(fileOf(sOrig.url));
  near(stO.median, [184, 42, 46], 12, '원본 컬러 로고');
  assert.ok(stO.median[1] < stG.median[1] - 50, `원본 빨강은 회색보다 G 채널이 훨씬 낮다 (${stO.median[1]} vs ${stG.median[1]})`);

  // ④ 톤을 넘기지 않은 예전 호출(하위 호환) → 기본 흰색
  const legacyOut = path.join(tmpRoot, 'legacy.webp');
  const legacy = spawnSync('python3', [fileURLToPath(new URL('../src/webp_encode.py', import.meta.url)), basePng, legacyOut, '85', '800', '1000', 'logo', '', path.join(tenantDir, 'logo.png'), '80', 'br', 'md'], { encoding: 'utf8' });
  assert.equal(legacy.status, 0, legacy.stderr || 'legacy encode');
  near(stats(legacyOut).median, [212, 216, 220], 12, '톤 생략 → 흰색 기본');

  // ⑤ 800×1000 세로 기사 사진 — 위·아래 max(28, round(1000*0.065)=65)px
  const sTall = await saveMedia(tenant, tallBuf, { articlePhoto: true, watermark: watermarkFromSettings(baseSettings) });
  assert.equal(sTall.watermark, true);
  const stT = stats(fileOf(sTall.url));
  assert.ok(Math.abs(stT.bottom - 65) <= 3, `800×1000 하단 여백 6.5% (65px) 근처 — 실제 ${stT.bottom}px`);
  assert.ok(Math.abs(stT.right - 36) <= 3, `800×1000 우측 여백 (${stT.right}px)`);

  // ⑥ 위쪽·왼쪽 위치도 새 여백 적용 — 왼쪽 위(tl) → top 39 / left 36
  const sTl = await saveMedia(tenant, baseBuf, { articlePhoto: true, watermark: watermarkFromSettings({ ...baseSettings, watermark_position: 'tl' }) });
  const stTl = stats(fileOf(sTl.url));
  assert.ok(Math.abs(stTl.top - 39) <= 3, `위쪽 여백 6.5% (39px) — 실제 ${stTl.top}px`);
  assert.ok(Math.abs(stTl.left - 36) <= 3, `왼쪽 여백 4.5% (36px) — 실제 ${stTl.left}px`);
  // 아래쪽(bc)·위쪽(tc) 가운데 정렬 유지
  const sBc = await saveMedia(tenant, baseBuf, { articlePhoto: true, watermark: watermarkFromSettings({ ...baseSettings, watermark_position: 'bc' }) });
  const stBc = stats(fileOf(sBc.url));
  assert.ok(Math.abs(stBc.bottom - 39) <= 3, `가운데 아래도 하단 여백 39px (${stBc.bottom}px)`);
  const cx = (stBc.x0 + stBc.x1) / 2;
  assert.ok(Math.abs(cx - 399.5) <= 6, `가운데 아래는 가로 가운데 (${cx})`);

  // ⑦ 기본값(로고 · 흰색)으로 설정만 맞추면 그대로 합성된다 — __site_logo__ 자동 참조
  const siteAuto = watermarkFromSettings({ site_name: '굿뉴스365', watermark_enabled: '1', logo_url: '/uploads/logo.png' });
  assert.equal(siteAuto.type, 'logo'); assert.equal(siteAuto.logo, '/uploads/logo.png'); assert.equal(siteAuto.tone, 'white');
  const sAuto = await saveMedia(tenant, baseBuf, { articlePhoto: true, watermark: siteAuto });
  const stA = stats(fileOf(sAuto.url));
  // 기본 투명도 35% → 배경 65% + 흰색 35% = (115, 128, 141)
  near(stA.median, [115, 128, 141], 12, '사이트 로고 자동(흰색 · 기본 투명도 35%)');
  assert.ok(Math.abs(stA.bottom - 39) <= 3, '사이트 로고 자동도 하단 여백 39px');
}

/* ---------------------------------- 4) SVG 사이트 로고 → PNG 짝 · 로고 없으면 텍스트 대체 ---------------------------------- */
{
  // SVG 로고 + 같은 이름 PNG 짝 → PNG 로 합성
  fs.writeFileSync(path.join(tenantDir, 'site-logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#123456"/></svg>');
  fs.copyFileSync(logoPng, path.join(tenantDir, 'site-logo.png'));
  const cfgSvg = watermarkFromSettings({ ...baseSettings, logo_url: '/uploads/site-logo.svg' });
  assert.equal(cfgSvg.logo, '/uploads/site-logo.svg');
  const prep = await prepareWatermarkLogo(tenant, cfgSvg);
  assert.equal(prep.config.type, 'logo');
  assert.ok(prep.config.logoPath.endsWith('site-logo.png'), `SVG 로고는 같은 이름 PNG 짝 사용 (${prep.config.logoPath})`);
  const sSvg = await saveMedia(tenant, baseBuf, { articlePhoto: true, watermark: cfgSvg });
  assert.equal(sSvg.watermark, true, 'SVG 로고도 PNG 짝으로 합성');
  near(stats(fileOf(sSvg.url)).median, [212, 216, 220], 12, 'SVG 사이트 로고 → 흰색');

  // SVG 짝 PNG 가 없으면 → 텍스트로 대체 합성
  fs.writeFileSync(path.join(tenantDir, 'only.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>');
  const cfgOnlySvg = watermarkFromSettings({ ...baseSettings, logo_url: '/uploads/only.svg' });
  const prepOnly = await prepareWatermarkLogo(tenant, cfgOnlySvg);
  assert.equal(prepOnly.config.type, 'text', 'SVG 짝 PNG 없음 → 텍스트 대체');
  assert.equal(prepOnly.config.logoPath, '-');
  const sOnly = await saveMedia(tenant, baseBuf, { articlePhoto: true, watermark: cfgOnlySvg });
  assert.equal(sOnly.watermark, true, '텍스트 대체도 합성');

  // 없는 로고 파일 → 텍스트 대체 합성
  const cfgMissing = watermarkFromSettings({ ...baseSettings, logo_url: '/uploads/nope.png' });
  const prepMissing = await prepareWatermarkLogo(tenant, cfgMissing);
  assert.equal(prepMissing.config.type, 'text', '없는 파일 → 텍스트 대체');
  const sMissing = await saveMedia(tenant, baseBuf, { articlePhoto: true, watermark: cfgMissing });
  assert.equal(sMissing.watermark, true, '없는 로고 파일도 텍스트로 합성');
  // 텍스트 대체 결과는 사각형 로고와 다른 모양(글자) — 중심 무게중심이 여백 안쪽에 그려진다
  const stMissing = stats(fileOf(sMissing.url));
  assert.ok(stMissing.count > 50, '텍스트 대체 픽셀 있음');
  assert.ok(Math.abs(stMissing.bottom - 39) <= 6, `텍스트 대체도 하단 여백 6.5% (${stMissing.bottom}px)`);
}

/* ---------------------------------- 5) 설정 저장 — watermark_logo_tone ---------------------------------- */
{
  const db = new DatabaseSync(':memory:'); initSchema(db);
  setSetting(db, 'site_name', '굿뉴스365');
  const adminUser = { id: 1, username: 'admin', display_name: '관리자', displayName: '관리자', role: 'admin', token: 'csrf-token-v1513-1234567890' };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const origin = req.headers.host ? `http://${req.headers.host}` : '';
    req.headers.origin = origin;
    const ctx = { req, res, db, settings: getAllSettings(db), categories: listCategories(db), tenant, now, query: u.searchParams, user: adminUser, method: req.method };
    try {
      if (u.pathname === '/admin/settings' && req.method === 'POST') return await adminRoutes.settingsPost(ctx);
      res.writeHead(404); res.end('nf');
    } catch (e) { res.writeHead(500); res.end(String((e && e.stack) || e)); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const postSettings = async (fields) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
    const r = await fetch(base + '/admin/settings', { method: 'POST', body: fd, redirect: 'manual' });
    return r.status;
  };
  try {
    // 기본값 확인 — 저장 전
    let s = getAllSettings(db);
    assert.equal(s.watermark_type, 'logo'); assert.equal(s.watermark_logo_tone, 'white'); assert.equal(s.watermark_enabled, '0');

    // 흰색 → 옅은 회색으로 저장
    let st = await postSettings({ _csrf: adminUser.token, site_name: '굿뉴스365', watermark_enabled: '', watermark_type: 'logo', watermark_logo_tone: 'gray', watermark_logo_site: '1', watermark_opacity: '35', watermark_position: 'br', watermark_size: 'md' });
    assert.equal(st, 302);
    s = getAllSettings(db);
    assert.equal(s.watermark_logo_tone, 'gray', '옅은 회색 저장');
    assert.equal(s.watermark_type, 'logo');
    assert.equal(s.watermark_logo, '__site_logo__');
    assert.equal(s.watermark_enabled, '0', '라이브 기본 OFF 유지');

    // 잘못된 색상 → 기존 값 유지
    st = await postSettings({ _csrf: adminUser.token, site_name: '굿뉴스365', watermark_logo_tone: 'neon' });
    assert.equal(st, 302);
    assert.equal(getAllSettings(db).watermark_logo_tone, 'gray', '잘못된 색상 → 기존 gray 유지');

    // 항목 생략(예전 폼) → 기존 값 유지
    st = await postSettings({ _csrf: adminUser.token, site_name: '굿뉴스365' });
    assert.equal(st, 302);
    s = getAllSettings(db);
    assert.equal(s.watermark_logo_tone, 'gray');
    assert.equal(s.watermark_type, 'logo');
    assert.equal(s.watermark_logo, '__site_logo__');

    // 원본 컬러 저장
    st = await postSettings({ _csrf: adminUser.token, site_name: '굿뉴스365', watermark_logo_tone: 'original' });
    assert.equal(st, 302);
    assert.equal(getAllSettings(db).watermark_logo_tone, 'original','원본 컬러 저장');
  } finally {
    await new Promise((r) => server.close(r));
    db.close();
  }
}

fs.rmSync(tmpRoot, { recursive: true, force: true });
console.log('v15.13 watermark logo tone tests passed');
