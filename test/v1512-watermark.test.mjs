// v15.12: 사진 워터마크 — 전체 설정(/admin/settings) + 기사별 체크박스 + 실제 Pillow 합성 픽셀 검증
//   ① 기본값: 사이트 전체 OFF · 텍스트 ‘© 제호’ · 투명도 35% · 우하(br) · 보통(md 18%)
//   ② 설정 화면: 워터마크 카드(켬/끔 · 종류 · 텍스트/로고 · 투명도 슬라이더 10~80 · 9칸 위치 · 크기 · 미리보기)
//   ③ 기사 편집 화면: ‘이 기사에 워터마크 적용’ 체크박스(apply_watermark) — 기본값은 사이트 전체 설정을 따라감
//   ④ 실제 합성: 텍스트/로고 · 9칸 위치 · 투명도 차이 · 크기 비율 · 기본 OFF · 이중 합성 방지(마커)
//   ⑤ 기사별 선택(저장 라우트): 전체 OFF + 기사 체크 → 합성 / 전체 ON + 기사 해제 → 미합성 / 필드 없음 → 전체 기본값
//   ⑥ API(/api/onjo/articles): watermark 선택 플래그(boolean · 생략 시 사이트 기본값)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, setSetting, listCategories, DEFAULT_SETTINGS } from '../src/db.mjs';
import * as store from '../src/store.mjs';
import { settingsPage, editorPage } from '../src/views/admin.mjs';
import * as adminRoutes from '../src/routes/admin.mjs';
import { saveMedia } from '../src/uploads.mjs';
import { watermarkFromSettings, hasWatermarkMarker, WATERMARK_POSITIONS, WATERMARK_SIZES, WATERMARK_OPACITY } from '../src/watermark.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const adminViews = read('src/views/admin.mjs');
const adminRoutesSrc = read('src/routes/admin.mjs');
const apiRoutesSrc = read('src/routes/api.mjs');
const now = '2027-01-01T11:00:00.000Z';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-wm-v1512-'));
const py = (args, input) => {
  const r = spawnSync('python3', args, { encoding: 'utf8', input, timeout: 30000 });
  if (r.status !== 0) throw new Error('python failed: ' + (r.stderr || r.stdout || ''));
  return r.stdout;
};

/* ---------------------------------- 0) 시험용 사진·로고 만들기 ---------------------------------- */
const baseJpgPath = path.join(tmpRoot, 'base.jpg');
const logoPngPath = path.join(tmpRoot, 'watermark-logo.png');
py(['-c', `
from PIL import Image, ImageDraw
import sys
w,h=800,600
im=Image.new('RGB',(w,h))
px=im.load()
for y in range(h):
    for x in range(w):
        px[x,y]=(40+x*120//w, 70+y*110//h, 110+(x+y)*60//(w+h))
im.save(sys.argv[1], quality=92)
lg=Image.new('RGBA',(300,120),(0,0,0,0))
d=ImageDraw.Draw(lg)
d.rounded_rectangle((4,14,296,106), radius=18, fill=(220,38,38,255))
d.rectangle((30,44,270,76), fill=(255,255,255,255))
lg.save(sys.argv[2])
`, baseJpgPath, logoPngPath]);
const baseJpg = fs.readFileSync(baseJpgPath);

function diffStats(fileA, fileB) {
  const out = py(['-c', `
import sys,json
import numpy as np
from PIL import Image
a=np.asarray(Image.open(sys.argv[1]).convert('RGB'),dtype=int)
b=np.asarray(Image.open(sys.argv[2]).convert('RGB'),dtype=int)
d=np.abs(a-b).sum(axis=2)
ys,xs=np.where(d>12)
h,w=d.shape
if len(xs)==0:
    print(json.dumps({'count':0,'maxdiff':0,'maxchan':0}))
else:
    print(json.dumps({'count':int(len(xs)),'maxdiff':int(d.max()),'maxchan':int(np.abs(a-b).max()),'x0':int(xs.min()),'y0':int(ys.min()),'x1':int(xs.max()),'y1':int(ys.max()),'cx':float(xs.mean()/w),'cy':float(ys.mean()/h),'w':w,'h':h}))
`, fileA, fileB]);
  return JSON.parse(out.trim().split('\n').pop());
}

/* ---------------------------------- 1) 기본값 · 정적 확인 ---------------------------------- */
{
  assert.equal(DEFAULT_SETTINGS.watermark_enabled, '0', '전체 기본값은 OFF');
  assert.equal(DEFAULT_SETTINGS.watermark_type, 'logo', 'v15.13: 기본 종류는 로고(사이트 로고 자동 참조)');
  assert.equal(DEFAULT_SETTINGS.watermark_logo, '__site_logo__', 'v15.13: 기본 로고 = 사이트 로고');
  assert.equal(DEFAULT_SETTINGS.watermark_logo_tone, 'white', 'v15.13: 기본 로고 색상 = 흰색');
  assert.equal(DEFAULT_SETTINGS.watermark_text, '');
  assert.equal(DEFAULT_SETTINGS.watermark_opacity, '35');
  assert.equal(DEFAULT_SETTINGS.watermark_position, 'br');
  assert.equal(DEFAULT_SETTINGS.watermark_size, 'md');
  const db0 = new DatabaseSync(':memory:'); initSchema(db0);
  const s0 = getAllSettings(db0);
  assert.equal(s0.watermark_enabled, '0', '새 사이트 기본 OFF');
  const wm0 = watermarkFromSettings({ ...s0, site_name: '굿뉴스365' });
  assert.equal(wm0.enabled, false);
  assert.equal(wm0.type, 'text');
  assert.equal(wm0.text, '© 굿뉴스365', '텍스트 기본값 = © 제호');
  assert.equal(wm0.opacity, 35);
  assert.equal(wm0.position, 'br');
  assert.equal(wm0.size, 'md');
  assert.equal(Object.keys(WATERMARK_POSITIONS).join(','), 'tl,tc,tr,ml,mc,mr,bl,bc,br', '9칸 위치');
  assert.equal(WATERMARK_SIZES.sm.ratio, 0.12);
  assert.equal(WATERMARK_SIZES.md.ratio, 0.18);
  assert.equal(WATERMARK_SIZES.lg.ratio, 0.26);
  assert.equal(WATERMARK_OPACITY.min, 10); assert.equal(WATERMARK_OPACITY.max, 80);
  assert.equal(watermarkFromSettings({ ...s0, site_name: '시사픽', watermark_text: '© 시사픽 전용' }).text, '© 시사픽 전용');
  assert.equal(watermarkFromSettings({ ...s0, watermark_opacity: '5' }).opacity, 10, '투명도 최소 10% 보정');
  assert.equal(watermarkFromSettings({ ...s0, watermark_opacity: '99' }).opacity, 80, '투명도 최대 80% 보정');
  db0.close();
  for (const s of ['watermark_enabled', 'watermark_type', 'watermark_text', 'watermark_logo', 'watermark_opacity', 'watermark_position', 'watermark_size']) {
    assert.ok(adminViews.includes(`name="${s}"`), `설정 화면에 ${s} 입력칸`);
  }
  assert.ok(adminViews.includes('id="watermark"'), '워터마크 설정 카드');
  assert.ok(adminViews.includes('id="wmPreview"'), '실시간 미리보기 박스');
  assert.ok(adminViews.includes('id="wmOpacity"') && adminViews.includes('min="${WATERMARK_OPACITY.min}"') && adminViews.includes('max="${WATERMARK_OPACITY.max}"'), '투명도 슬라이더 10~80');
  assert.equal((adminViews.match(/name="watermark_position"/g) || []).length >= 1, true, '9칸 위치 라디오');
  assert.ok(adminViews.includes("pos === k ? 'checked'"), '선택된 위치 체크');
  assert.ok(adminRoutesSrc.includes('watermark_enabled: f.watermark_enabled === \'1\' ? \'1\' : \'0\''), '설정 저장: watermark_enabled');
  assert.ok(adminRoutesSrc.includes('watermark_type: [\'text\', \'logo\'].includes'), '설정 저장: watermark_type 검증');
  assert.ok(adminRoutesSrc.includes('watermark_opacity: String('), '설정 저장: watermark_opacity');
  assert.ok(adminRoutesSrc.includes("body.files && body.files.watermark_logo"), '설정 저장: 워터마크 로고 업로드');
  assert.ok(apiRoutesSrc.includes("hasField(f, ['watermark', 'apply_watermark'])") && apiRoutesSrc.includes('watermark: apiWmConfig'), 'API watermark 플래그 지원');
}

/* ---------------------------------- 2) 설정 화면 · 기사 편집 체크박스 마크업 ---------------------------------- */
{
  const db = new DatabaseSync(':memory:'); initSchema(db);
  const settings = getAllSettings(db);
  const cats = listCategories(db);
  const user = { id: 1, username: 'admin', display_name: '관리자', role: 'admin', token: 'csrf-wm-1234567890' };
  const q = new URLSearchParams();

  // 설정 화면 — 기본 OFF · 위치 9칸 · 크기 3종 · 미리보기
  const sp = settingsPage({ settings: { ...settings, site_name: '굿뉴스365' }, user, csrf: user.token, query: q, categories: cats });
  assert.ok(sp.includes('<section class="adm-card" id="watermark">'), '설정 카드');
  assert.ok(sp.includes('id="wmStateBadge">기본 OFF<'), '기본 OFF 배지');
  assert.ok(sp.includes('name="watermark_enabled" value="1" id="wmEnabled" >'), '워터마크 기본 켜기 체크박스(기본 미체크)');
  assert.ok(sp.includes('<input type="range" name="watermark_opacity" id="wmOpacity" min="10" max="80" step="1" value="35">'), '투명도 슬라이더 기본 35');
  for (const [k, label] of Object.entries(WATERMARK_POSITIONS)) {
    assert.ok(sp.includes(`name="watermark_position" value="${k}" ${k === 'br' ? 'checked' : ''}`), `위치 라디오 ${k}`);
    assert.ok(sp.includes(`>${label}</span>`), `위치 이름 ${label}`);
  }
  assert.ok(sp.includes('<option value="sm" >작게 (12%)</option>'), '크기 작게 12%');
  assert.ok(sp.includes('<option value="md" selected>보통 (18% · 기본)</option>'), '크기 보통 18% 기본');
  assert.ok(sp.includes('<option value="lg" >크게 (26%)</option>'), '크기 크게 26%');
  assert.ok(sp.includes('data-text="© 굿뉴스365"'), '미리보기 기본 텍스트');

  // 전체 ON 이면 카드 배지·체크 상태 반영
  const spOn = settingsPage({ settings: { ...settings, site_name: '굿뉴스365', watermark_enabled: '1', watermark_position: 'mc', watermark_opacity: '60', watermark_size: 'lg' }, user, csrf: user.token, query: q, categories: cats });
  assert.ok(spOn.includes('id="wmStateBadge">기본 ON<'));
  assert.ok(spOn.includes('name="watermark_enabled" value="1" id="wmEnabled" checked>'));
  assert.ok(spOn.includes('name="watermark_position" value="mc" checked>'), '저장된 위치 mc 선택');
  assert.ok(spOn.includes('value="60">') && spOn.includes('<output id="wmOpacityOut" for="wmOpacity">60</output>'), '저장된 투명도 60');
  assert.ok(spOn.includes('<option value="lg" selected>크게 (26%)</option>'), '저장된 크기 lg');

  // 기사 편집 — 새 기사(전체 OFF) → 체크박스 기본 미체크 · 라벨 정확
  const edOff = editorPage({ settings, user, csrf: user.token, article: null, categories: cats, isNew: true, query: q, reporterOptions: [] });
  assert.ok(edOff.includes('name="apply_watermark" value="0"') && edOff.includes('name="apply_watermark" value="1" id="applyWatermark" >'), '체크박스 + 해제용 hidden 0');
  assert.ok(edOff.includes('이 기사에 워터마크 적용'), '라벨: 이 기사에 워터마크 적용');
  assert.ok(!edOff.includes('id="applyWatermark" checked'), '전체 OFF → 기본 미체크');

  // 전체 ON → 기본 체크 · 단 기사별 저장값(해제)이 있으면 그 값 우선
  const settingsOn = { ...settings, site_name: '굿뉴스365', watermark_enabled: '1' };
  const edOn = editorPage({ settings: settingsOn, user, csrf: user.token, article: null, categories: cats, isNew: true, query: q, reporterOptions: [] });
  assert.ok(edOn.includes('id="applyWatermark" checked'), '전체 ON → 기본 체크');
  assert.ok(edOn.includes('사이트 기본 ON'));
  const edSavedOff = editorPage({ settings: settingsOn, user, csrf: user.token, article: null, categories: cats, isNew: true, query: q, reporterOptions: [], watermarkApply: false });
  assert.ok(!edSavedOff.includes('id="applyWatermark" checked'), '기사별 해제 저장값 → 미체크');
  const edSavedOn = editorPage({ settings, user, csrf: user.token, article: null, categories: cats, isNew: true, query: q, reporterOptions: [], watermarkApply: true });
  assert.ok(edSavedOn.includes('id="applyWatermark" checked'), '전체 OFF 여도 기사별 체크 ON → 체크 표시');
  db.close();
}

/* ---------------------------------- 3) 실제 Pillow 합성 픽셀 검증 ---------------------------------- */
const tenantDir = fs.mkdtempSync(path.join(tmpRoot, 'tenant-'));
const tenant = { slug: 't1', uploadsDir: tenantDir };
fs.copyFileSync(logoPngPath, path.join(tenantDir, 'watermark-logo.png'));
const fileOf = (url) => path.join(tenantDir, String(url).replace(/^\/uploads\//, ''));
const baseSettings = { site_name: '굿뉴스365', watermark_enabled: '1', watermark_type: 'text', watermark_text: '', watermark_logo: '/uploads/watermark-logo.png', watermark_opacity: '35', watermark_position: 'br', watermark_size: 'md' };

let plainUrl = '';
{
  // ① 기본 OFF(워터마크 옵션 없음) → 마커 없음 · 픽셀 변화 없음
  const plain = await saveMedia(tenant, baseJpg, { articlePhoto: true });
  assert.ok(!plain.watermark, '기본은 워터마크 없음');
  plainUrl = plain.url;
  assert.equal(hasWatermarkMarker(fs.readFileSync(fileOf(plain.url))), false, '기본 OFF → 마커 없음');

  // ② 텍스트 · 우하(br) · 35% · 보통(18%)
  const wmText = watermarkFromSettings(baseSettings);
  const sText = await saveMedia(tenant, baseJpg, { articlePhoto: true, watermark: wmText });
  assert.equal(sText.watermark, true, '텍스트 워터마크 합성');
  const textBuf = fs.readFileSync(fileOf(sText.url));
  assert.equal(hasWatermarkMarker(textBuf), true, '워터마크 마커 기록');
  const textFile = fileOf(sText.url);
  const st = diffStats(fileOf(plainUrl), textFile);
  assert.ok(st.count > 300, '텍스트 픽셀 변화 있음');
  assert.ok(st.cx > 0.75 && st.cy > 0.85, `우하(br) 위치 — 중심 (${st.cx.toFixed(2)}, ${st.cy.toFixed(2)})`);
  const tw = st.x1 - st.x0 + 1;
  assert.ok(Math.abs(tw - 800 * 0.18) <= 0.18 * 800 * 0.15, `보통 크기 = 가로 폭 18% 근처 (${tw}px)`);

  // ③ 9칸 위치 — 각 위치의 픽셀 변화 중심이 해당 칸에 있다
  for (const pos of Object.keys(WATERMARK_POSITIONS)) {
    const s = await saveMedia(tenant, baseJpg, { articlePhoto: true, watermark: watermarkFromSettings({ ...baseSettings, watermark_position: pos }) });
    assert.equal(s.watermark, true, `위치 ${pos} 합성`);
    const d = diffStats(fileOf(plainUrl), fileOf(s.url));
    const col = pos[1], row = pos[0];
    if (col === 'l') assert.ok(d.cx < 0.35, `${pos}: 왼쪽 (cx=${d.cx.toFixed(2)})`);
    if (col === 'c') assert.ok(d.cx > 0.40 && d.cx < 0.60, `${pos}: 가운데 (cx=${d.cx.toFixed(2)})`);
    if (col === 'r') assert.ok(d.cx > 0.65, `${pos}: 오른쪽 (cx=${d.cx.toFixed(2)})`);
    if (row === 't') assert.ok(d.cy < 0.35, `${pos}: 위 (cy=${d.cy.toFixed(2)})`);
    if (row === 'm') assert.ok(d.cy > 0.40 && d.cy < 0.60, `${pos}: 가운데 (cy=${d.cy.toFixed(2)})`);
    if (row === 'b') assert.ok(d.cy > 0.65, `${pos}: 아래 (cy=${d.cy.toFixed(2)})`);
  }

  // ④ 투명도 — 10% 보다 80% 가 픽셀 차이가 크다
  const s10 = await saveMedia(tenant, baseJpg, { articlePhoto: true, watermark: watermarkFromSettings({ ...baseSettings, watermark_opacity: '10' }) });
  const s80 = await saveMedia(tenant, baseJpg, { articlePhoto: true, watermark: watermarkFromSettings({ ...baseSettings, watermark_opacity: '80' }) });
  const d10 = diffStats(fileOf(plainUrl), fileOf(s10.url));
  const d80 = diffStats(fileOf(plainUrl), fileOf(s80.url));
  assert.ok(d10.maxchan > 0 && d80.maxchan > d10.maxchan * 2, `투명도 80%(${d80.maxchan}) 가 10%(${d10.maxchan}) 보다 진하다`);

  // ⑤ 크기 — lg(26%) 가 sm(12%) 보다 글자 폭이 넓다
  const sSm = await saveMedia(tenant, baseJpg, { articlePhoto: true, watermark: watermarkFromSettings({ ...baseSettings, watermark_size: 'sm' }) });
  const sLg = await saveMedia(tenant, baseJpg, { articlePhoto: true, watermark: watermarkFromSettings({ ...baseSettings, watermark_size: 'lg' }) });
  const dSm = diffStats(fileOf(plainUrl), fileOf(sSm.url));
  const dLg = diffStats(fileOf(plainUrl), fileOf(sLg.url));
  assert.ok((dLg.x1 - dLg.x0) > (dSm.x1 - dSm.x0) * 1.7, `크게(26%) 폭 ${dLg.x1 - dLg.x0} > 작게(12%) 폭 ${dSm.x1 - dSm.x0}`);

  // ⑥ 로고 · 가운데(mc) · 25% · 크게(26%)
  const wmLogo = watermarkFromSettings({ ...baseSettings, watermark_type: 'logo', watermark_position: 'mc', watermark_opacity: '25', watermark_size: 'lg' });
  const sLogo = await saveMedia(tenant, baseJpg, { articlePhoto: true, watermark: wmLogo });
  assert.equal(sLogo.watermark, true, '로고 워터마크 합성');
  assert.equal(hasWatermarkMarker(fs.readFileSync(fileOf(sLogo.url))), true);
  const dLogo = diffStats(fileOf(plainUrl), fileOf(sLogo.url));
  assert.ok(dLogo.cx > 0.42 && dLogo.cx < 0.58 && dLogo.cy > 0.42 && dLogo.cy < 0.58, `로고 가운데(mc) — (${dLogo.cx.toFixed(2)}, ${dLogo.cy.toFixed(2)})`);
  const lw = dLogo.x1 - dLogo.x0 + 1;
  assert.ok(Math.abs(lw - 800 * 0.26) <= 0.26 * 800 * 0.18, `로고 크게 = 가로 폭 26% 근처 (${lw}px)`);

  // v15.13: 로고 이미지가 아예 없는 사이트는 텍스트('© 굿뉴스365') 워터마크로 대체된다
  const sNoLogo = await saveMedia(tenant, baseJpg, { articlePhoto: true, watermark: watermarkFromSettings({ ...baseSettings, watermark_type: 'logo', watermark_logo: '' }) });
  assert.equal(sNoLogo.watermark, true, '로고가 없으면 텍스트로 대체 합성');
  assert.equal(hasWatermarkMarker(fs.readFileSync(fileOf(sNoLogo.url))), true, '텍스트 대체도 마커 기록');

  // ⑦ 이중 합성 방지 — 이미 합성된 사진을 다시 저장해도 두 번 그리지 않는다(마커 유지)
  const again = await saveMedia(tenant, textBuf, { articlePhoto: true, watermark: wmText });
  assert.ok(!again.watermark, '이미 합성된 사진은 다시 합성하지 않음');
  const againBuf = fs.readFileSync(fileOf(again.url));
  assert.equal(hasWatermarkMarker(againBuf), true, '재저장 후에도 마커 유지');
  const dAgain = diffStats(textFile, fileOf(again.url));
  assert.ok(dAgain.maxchan <= 12, `재저장(단일 합성 유지) 픽셀 차이 미세 (${dAgain.maxchan})`);
  // 다시 합성됐다면 글자 픽셀(흰색 알파 35%)이 한 번 더 밝아져 차이가 훨씬 커진다
  const rewatermarked = await saveMedia(tenant, textBuf, { articlePhoto: true, watermark: { ...wmText, text: wmText.text } });
  assert.ok(!rewatermarked.watermark, '마커가 있으면 몇 번을 다시 올려도 합성하지 않음');
}

/* ---------------------------------- 4) 기사별 선택 — 저장 라우트(HTTP) ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const mkCat = (slug, name, sort) => Number(db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)').run(slug, name, sort, null, now).lastInsertRowid);
const cField = mkCat('field', '현장n이슈', 1);
const cNews = mkCat('news', '뉴스', 2);
const adminUser = { id: 1, username: 'admin', display_name: '관리자', displayName: '관리자', role: 'admin', token: 'csrf-token-v1512-1234567890' };
setSetting(db, 'site_name', '굿뉴스365');

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const origin = req.headers.host ? `http://${req.headers.host}` : '';
  req.headers.origin = origin;
  const ctx = { req, res, db, settings: getAllSettings(db), categories: listCategories(db), tenant, now, query: u.searchParams, user: adminUser, method: req.method };
  try {
    if (u.pathname === '/admin/articles/save' && req.method === 'POST') return await adminRoutes.articleSave(ctx);
    if (u.pathname === '/admin/settings' && req.method === 'POST') return await adminRoutes.settingsPost(ctx);
    if (u.pathname === '/admin/api/body-image' && req.method === 'POST') return await adminRoutes.bodyImageUpload(ctx);
    res.writeHead(404); res.end('nf');
  } catch (e) { res.writeHead(500); res.end(String((e && e.stack) || e)); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const blob = new Blob([baseJpg], { type: 'image/jpeg' });

try {
  const saveArticle = async (fields, withImage) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
    if (withImage) fd.append('image', blob, 'photo.jpg');
    const r = await fetch(base + '/admin/articles/save', { method: 'POST', body: fd, redirect: 'manual' });
    return r.status;
  };
  const lastArticle = () => db.prepare('SELECT * FROM articles ORDER BY id DESC LIMIT 1').get();
  const wmRow = (id) => db.prepare('SELECT * FROM article_watermarks WHERE article_id = ?').get(id);

  // ① 전체 OFF + 기사별 체크 ON → 사진에 워터마크 합성
  let st = await saveArticle({ _csrf: adminUser.token, title: '워터마크 켠 기사', body: '본문입니다.', status: 'published', category_primary: String(cField), apply_watermark: '1' }, true);
  assert.equal(st, 302);
  let art = lastArticle();
  assert.ok(art.image && art.image.endsWith('.webp'), 'WebP 저장');
  assert.equal(hasWatermarkMarker(fs.readFileSync(fileOf(art.image))), true, '기사별 체크 ON → 워터마크 합성');
  let wr = wmRow(art.id);
  assert.ok(wr, 'article_watermarks 기록');
  assert.equal(wr.apply, 1); assert.equal(wr.applied, 1); assert.equal(wr.applied_image, art.image);

  // ② 전체 OFF + 기사별 체크 OFF → 워터마크 없음
  st = await saveArticle({ _csrf: adminUser.token, title: '워터마크 끈 기사', body: '본문입니다.', status: 'published', category_primary: String(cField), apply_watermark: '0' }, true);
  assert.equal(st, 302);
  art = lastArticle();
  assert.equal(hasWatermarkMarker(fs.readFileSync(fileOf(art.image))), false, '기사별 체크 OFF → 워터마크 없음');
  wr = wmRow(art.id);
  assert.equal(wr.apply, 0); assert.equal(wr.applied, 0);

  // ③ 전체 ON — 필드 없음 → 사이트 기본값 따라 합성 · 기사별 0 이면 해제
  setSetting(db, 'watermark_enabled', '1');
  st = await saveArticle({ _csrf: adminUser.token, title: '전체 설정 따라간 기사', body: '본문입니다.', status: 'published', category_primary: String(cField) }, true);
  assert.equal(st, 302);
  art = lastArticle();
  assert.equal(hasWatermarkMarker(fs.readFileSync(fileOf(art.image))), true, '필드 없음 → 전체 기본값 ON → 합성');
  wr = wmRow(art.id);
  assert.equal(wr.apply, 1); assert.equal(wr.applied, 1);

  st = await saveArticle({ _csrf: adminUser.token, title: '전체 ON 인데 기사별 해제', body: '본문입니다.', status: 'published', category_primary: String(cField), apply_watermark: '0' }, true);
  assert.equal(st, 302);
  art = lastArticle();
  assert.equal(hasWatermarkMarker(fs.readFileSync(fileOf(art.image))), false, '전체 ON 이어도 기사별 해제 → 미합성');
  wr = wmRow(art.id);
  assert.equal(wr.apply, 0); assert.equal(wr.applied, 0);

  // ④ 기존 기사 수정 — 체크 상태 유지·변경 (사진 새로 올리지 않으면 기존 사진 그대로)
  st = await saveArticle({ _csrf: adminUser.token, id: art.id, title: '전체 ON 인데 기사별 해제', body: '본문입니다.', status: 'published', category_primary: String(cField), apply_watermark: '1' });
  assert.equal(st, 302);
  art = lastArticle();
  assert.equal(wmRow(art.id).apply, 1, '체크 변경 저장');
  assert.equal(hasWatermarkMarker(fs.readFileSync(fileOf(art.image))), false, '사진을 새로 올리지 않으면 기존 사진은 그대로(무손상)');

  // ⑤ 본문 사진 업로드(AJAX) — 기사별 체크 상태에 따라 합성
  const bodyUpload = async (apply) => {
    const fd = new FormData();
    fd.append('_csrf', adminUser.token);
    fd.append('apply_watermark', apply ? '1' : '0');
    fd.append('files', blob, 'inline.jpg');
    const r = await fetch(base + '/admin/api/body-image', { method: 'POST', body: fd });
    return { status: r.status, j: await r.json() };
  };
  const bOn = await bodyUpload(true);
  assert.equal(bOn.status, 200); assert.equal(bOn.j.ok, true);
  assert.equal(bOn.j.items[0].watermark, true, '본문 사진 체크 ON → 합성');
  assert.equal(hasWatermarkMarker(fs.readFileSync(fileOf(bOn.j.items[0].url))), true);
  const bOff = await bodyUpload(false);
  assert.equal(bOff.j.items[0].watermark, false, '본문 사진 체크 OFF → 미합성');
  assert.equal(hasWatermarkMarker(fs.readFileSync(fileOf(bOff.j.items[0].url))), false);

  // ⑥ 전체 설정 저장(POST /admin/settings) — 워터마크 설정 검증·저장
  setSetting(db, 'watermark_enabled', '0');
  const postSettings = async (fields) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
    const r = await fetch(base + '/admin/settings', { method: 'POST', body: fd, redirect: 'manual' });
    return r.status;
  };
  st = await postSettings({ _csrf: adminUser.token, site_name: '굿뉴스365', watermark_enabled: '1', watermark_type: 'logo', watermark_text: '© 굿뉴스365 전용', watermark_opacity: '93', watermark_position: 'mc', watermark_size: 'lg', watermark_logo_site: '1' });
  assert.equal(st, 302);
  let s = getAllSettings(db);
  assert.equal(s.watermark_enabled, '1'); assert.equal(s.watermark_type, 'logo'); assert.equal(s.watermark_text, '© 굿뉴스365 전용');
  assert.equal(s.watermark_opacity, '80', '투명도 93 → 80 으로 보정');
  assert.equal(s.watermark_position, 'mc'); assert.equal(s.watermark_size, 'lg');
  assert.equal(s.watermark_logo, '__site_logo__', '사이트 로고 재사용');
  // 잘못된 위치·크기·투명도는 기존 값 유지/보정, 끄기 반영
  st = await postSettings({ _csrf: adminUser.token, site_name: '굿뉴스365', watermark_enabled: '', watermark_type: 'nope', watermark_opacity: '3', watermark_position: 'zz', watermark_size: 'xx' });
  assert.equal(st, 302);
  s = getAllSettings(db);
  assert.equal(s.watermark_enabled, '0', '체크 해제 → OFF');
  assert.equal(s.watermark_type, 'logo', '잘못된 종류 → 기존 값 유지');
  assert.equal(s.watermark_opacity, '10', '투명도 3 → 최소 10 보정');
  assert.equal(s.watermark_position, 'mc', '잘못된 위치 → 기존 값 유지');
  assert.equal(s.watermark_size, 'lg', '잘못된 크기 → 기존 값 유지');
  // 필드를 아예 안 보내는 예전 폼 → 기존 워터마크 설정 보존
  st = await postSettings({ _csrf: adminUser.token, site_name: '굿뉴스365' });
  assert.equal(st, 302);
  s = getAllSettings(db);
  assert.equal(s.watermark_type, 'logo'); assert.equal(s.watermark_opacity, '10'); assert.equal(s.watermark_position, 'mc');
  assert.equal(s.watermark_enabled, '0');
} finally {
  await new Promise((r) => server.close(r));
}

/* ---------------------------------- 5) API watermark 플래그 (POST /api/onjo/articles) ---------------------------------- */
{
  const apiTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-wm-api-'));
  const slug = 'goodnews365';
  const tdir = path.join(apiTmp, 'tenants', slug);
  fs.mkdirSync(tdir, { recursive: true });
  const apiDb = new DatabaseSync(path.join(tdir, 'site.db'));
  initSchema(apiDb);
  apiDb.prepare("INSERT INTO settings(key,value) VALUES ('api_key','fixture-wm-key') ON CONFLICT(key) DO UPDATE SET value=excluded.value").run();
  apiDb.prepare("INSERT INTO settings(key,value) VALUES ('site_name','굿뉴스365') ON CONFLICT(key) DO UPDATE SET value=excluded.value").run();
  apiDb.close();
  fs.writeFileSync(path.join(apiTmp, 'tenants.json'), JSON.stringify({ default: slug, tenants: [{ slug, domain: 'fixture.test' }] }));
  const serverUrl = new URL('../server.mjs', import.meta.url).href;
  const tenantUrl = new URL('../src/tenant.mjs', import.meta.url).href;
  const script = `
import fs from 'node:fs'; import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const { createNewsServer } = await import(${JSON.stringify(serverUrl)});
const { closeAllTenants } = await import(${JSON.stringify(tenantUrl)});
const img64 = fs.readFileSync(process.env.WM_TEST_IMG).toString('base64');
const tdir = path.join(process.env.DATA_DIR, 'tenants', 'goodnews365');
const srv = createNewsServer();
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + srv.address().port;
const post = async (payload) => { const r = await fetch(base + '/api/onjo/articles', { method: 'POST', headers: { 'x-api-key': 'fixture-wm-key', 'content-type': 'application/json' }, body: JSON.stringify(payload) }); return { status: r.status, j: await r.json() }; };
const hasMarker = (url) => fs.readFileSync(path.join(tdir, 'uploads', String(url).replace(/^\\/uploads\\//, ''))).includes('onjo-watermark:v1');
const baseArticle = { external_id: 'onjo-' + 'c'.repeat(64), title: 'API 워터마크 시험 기사', body: '본문입니다.', reporter: '테스트 기자', status: 'published', image_base64: img64, image_alt: '시험 사진' };
const out = {};
try {
  let r = await post(baseArticle); out.offDefault = { status: r.status, marker: r.status === 201 ? hasMarker(r.j.article.image) : null };
  r = await post({ ...baseArticle, external_id: 'onjo-' + 'd'.repeat(64), watermark: true }); out.onTrue = { status: r.status, marker: r.status === 201 ? hasMarker(r.j.article.image) : null, id: r.j.id || null };
  const db = new DatabaseSync(path.join(tdir, 'site.db'));
  const row = out.onTrue.id ? db.prepare('SELECT * FROM article_watermarks WHERE article_id = ?').get(out.onTrue.id) : null;
  out.row = row ? { apply: row.apply, applied: row.applied } : null;
  db.prepare("INSERT INTO settings(key,value) VALUES ('watermark_enabled','1') ON CONFLICT(key) DO UPDATE SET value=excluded.value").run();
  db.close();
  r = await post({ ...baseArticle, external_id: 'onjo-' + 'e'.repeat(64), watermark: false }); out.globalOnFalse = { status: r.status, marker: r.status === 201 ? hasMarker(r.j.article.image) : null };
  r = await post({ ...baseArticle, external_id: 'onjo-' + 'f'.repeat(64) }); out.globalOnDefault = { status: r.status, marker: r.status === 201 ? hasMarker(r.j.article.image) : null };
  console.log('WM_API_RESULT ' + JSON.stringify(out));
} finally { await new Promise((r) => srv.close(r)); try { await closeAllTenants(); } catch {} }
`;
  const scriptPath = path.join(tmpRoot, 'api-check.mjs');
  fs.writeFileSync(scriptPath, script);
  const res = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', scriptPath], { encoding: 'utf8', env: { ...process.env, DATA_DIR: apiTmp, TENANT: slug, WM_TEST_IMG: baseJpgPath }, timeout: 60000 });
  if (res.status !== 0) throw new Error('API child failed: ' + res.stderr + res.stdout);
  const line = String(res.stdout).split('\n').find((l) => l.startsWith('WM_API_RESULT '));
  assert.ok(line, 'API child result line');
  const out = JSON.parse(line.slice('WM_API_RESULT '.length));
  assert.equal(out.offDefault.status, 201, 'API 기본 OFF status');
  assert.equal(out.offDefault.marker, false, 'API 기본 OFF → 미합성');
  assert.equal(out.onTrue.status, 201, 'API watermark:true status');
  assert.equal(out.onTrue.marker, true, 'API watermark:true → 합성');
  assert.deepEqual(out.row, { apply: 1, applied: 1 }, 'API 송고분도 기사별 워터마크 기록');
  assert.equal(out.globalOnFalse.status, 201, 'API watermark:false status');
  assert.equal(out.globalOnFalse.marker, false, '전체 ON 이어도 watermark:false → 미합성');
  assert.equal(out.globalOnDefault.status, 201, 'API 생략 status');
  assert.equal(out.globalOnDefault.marker, true, '생략 시 사이트 기본값 ON → 합성');
  fs.rmSync(apiTmp, { recursive: true, force: true });
}

/* ---------------------------------- 마무리 ---------------------------------- */
fs.rmSync(tmpRoot, { recursive: true, force: true });
console.log('v15.12 watermark tests passed');
