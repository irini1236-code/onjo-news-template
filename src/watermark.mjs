// v15.12: 사진 워터마크 — 사이트 전체 기본 설정(/admin/settings) + 기사별 선택 체크박스.
//
//  · 합성은 사진을 처음 업로드해 WebP로 저장할 때 딱 한 번만 한다(렌더 시 매번 합성하지 않음 → 속도 영향 0,
//    이미 올라간 기존 사진은 100% 손대지 않는다).
//  · 합성된 WebP 에는 XMP 마커(onjo-watermark:v1)를 넣어, 같은 사진이 다시 저장·복사돼도 두 번 합성되지 않는다.
//  · 설정 키(settings 테이블):
//      watermark_enabled   '0'(기본 OFF) | '1'
//      watermark_type      'text'(기본) | 'logo'
//      watermark_text      비우면 '© 제호' 자동
//      watermark_logo      로고 이미지 URL · '__site_logo__' = 사이트 로고 재사용
//      watermark_opacity   10 ~ 80 (%) · 기본 35
//      watermark_position  9칸 그리드 tl/tc/tr/ml/mc/mr/bl/bc/br · 기본 br(오른쪽 아래)
//      watermark_size      sm(12%) | md(18% · 기본) | lg(26%) — 사진 가로 폭 대비 워터마크 폭 비율

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(SRC_DIR, 'public');

export const WATERMARK_MARKER = 'onjo-watermark:v1';
export const WATERMARK_SITE_LOGO = '__site_logo__';

export const WATERMARK_DEFAULTS = {
  watermark_enabled: '0',
  watermark_type: 'text',
  watermark_text: '',
  watermark_logo: '',
  watermark_opacity: '35',
  watermark_position: 'br',
  watermark_size: 'md',
};

export const WATERMARK_POSITIONS = {
  tl: '왼쪽 위', tc: '가운데 위', tr: '오른쪽 위',
  ml: '왼쪽 가운데', mc: '가운데', mr: '오른쪽 가운데',
  bl: '왼쪽 아래', bc: '가운데 아래', br: '오른쪽 아래',
};

export const WATERMARK_SIZES = {
  sm: { ratio: 0.12, label: '작게', pct: 12 },
  md: { ratio: 0.18, label: '보통', pct: 18 },
  lg: { ratio: 0.26, label: '크게', pct: 26 },
};

export const WATERMARK_OPACITY = { min: 10, max: 80, def: 35 };

/** 슬라이더·입력값을 10~80 정수로 정규화한다. */
export function clampWatermarkOpacity(v) {
  const n = parseInt(String(v ?? '').trim(), 10);
  if (!Number.isFinite(n)) return WATERMARK_OPACITY.def;
  return Math.max(WATERMARK_OPACITY.min, Math.min(WATERMARK_OPACITY.max, n));
}

/** 설정에서 유효한 위치 키를 돌려준다(모르는 값이면 기본 'br'). */
export function normalizeWatermarkPosition(v) {
  const s = String(v ?? '').trim().toLowerCase();
  return Object.hasOwn(WATERMARK_POSITIONS, s) ? s : 'br';
}

/** 설정에서 유효한 크기 키를 돌려준다(모르는 값이면 기본 'md'). */
export function normalizeWatermarkSize(v) {
  const s = String(v ?? '').trim().toLowerCase();
  return Object.hasOwn(WATERMARK_SIZES, s) ? s : 'md';
}

/**
 * settings(전체 설정 객체) → 실제 합성에 쓰는 정규화된 워터마크 설정.
 *  · enabled: 전체 기본값(기사별 체크박스의 기본 상태)
 *  · text: 입력값이 비어 있으면 '© 제호'
 *  · logo: '__site_logo__' 면 현재 사이트 로고(logo_url)로 바꿔 준다.
 */
export function watermarkFromSettings(settings) {
  const s = settings || {};
  const siteName = String(s.site_name || '').trim();
  const enabled = String(s.watermark_enabled ?? '0') === '1';
  const type = String(s.watermark_type || 'text').trim().toLowerCase() === 'logo' ? 'logo' : 'text';
  const customText = String(s.watermark_text ?? '').trim();
  const text = customText || (siteName ? `© ${siteName}` : '©');
  let logo = String(s.watermark_logo ?? '').trim();
  if (logo === WATERMARK_SITE_LOGO) logo = String(s.logo_url ?? '').trim();
  return {
    enabled,
    type,
    text,
    logo,
    opacity: clampWatermarkOpacity(s.watermark_opacity),
    position: normalizeWatermarkPosition(s.watermark_position),
    size: normalizeWatermarkSize(s.watermark_size),
  };
}

/** 버퍼 안에 워터마크 XMP 마커가 있는지(이미 합성된 사진인지) 확인한다. */
export function hasWatermarkMarker(buf) {
  if (!buf || !buf.length) return false;
  try { return Buffer.from(buf).includes(WATERMARK_MARKER); } catch { return false; }
}

/**
 * 로고 워터마크용 이미지 파일을 로컬 경로로 준비한다(임시 파일이면 cleanup 에서 삭제).
 *  · 로컬 /uploads/... → 테넌트 uploads 폴더에서 찾는다.
 *  · /assets/... → src/public 에서 찾는다.
 *  · http(s)://... → 내려받아 임시 파일로 쓴다(최대 5MB · 12초).
 * 준비에 실패하면 config:null 을 돌려준다(사진 업로드는 그대로 진행, 워터마크만 생략).
 */
export async function prepareWatermarkLogo(tenant, config) {
  const noop = () => {};
  if (!config || (config.type !== 'text' && config.type !== 'logo')) return { config: null, cleanup: noop };
  if (config.type === 'text') return { config: { ...config, logoPath: '-' }, cleanup: noop };
  const logo = String(config.logo || '').trim();
  if (!logo) return { config: null, cleanup: noop };
  let tmpDir = '';
  const cleanup = () => { if (tmpDir) { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ } } };
  try {
    if (logo.startsWith('/uploads/') && tenant && tenant.uploadsDir) {
      const root = path.resolve(tenant.uploadsDir);
      const abs = path.resolve(root, logo.replace(/^\/uploads\//, '').split(/[?#]/)[0]);
      if (abs.startsWith(root + path.sep) && fs.existsSync(abs)) {
        return { config: { ...config, logoPath: abs }, cleanup: noop };
      }
    }
    if (logo.startsWith('/assets/')) {
      const root = path.resolve(PUBLIC_DIR);
      const abs = path.resolve(root, logo.replace(/^\/assets\//, '').split(/[?#]/)[0]);
      if (abs.startsWith(root + path.sep) && fs.existsSync(abs)) {
        return { config: { ...config, logoPath: abs }, cleanup: noop };
      }
    }
    if (/^https?:\/\//i.test(logo)) {
      const r = await fetch(logo, { headers: { 'User-Agent': 'onjo-cms-watermark' }, signal: AbortSignal.timeout(12000) });
      if (!r.ok) return { config: null, cleanup };
      const ct = String(r.headers.get('content-type') || '').toLowerCase();
      if (ct && !ct.startsWith('image/')) return { config: null, cleanup };
      const len = Number(r.headers.get('content-length') || 0);
      if (len && len > 5 * 1024 * 1024) return { config: null, cleanup };
      const buf = Buffer.from(await r.arrayBuffer());
      if (!buf.length || buf.length > 5 * 1024 * 1024) return { config: null, cleanup };
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-wm-'));
      const file = path.join(tmpDir, 'logo.bin');
      fs.writeFileSync(file, buf);
      return { config: { ...config, logoPath: file }, cleanup };
    }
    return { config: null, cleanup };
  } catch {
    cleanup();
    return { config: null, cleanup: noop };
  }
}

/* ------------------------- 기사별 체크 상태·합성 기록 (article_watermarks) ------------------------- */

export function getArticleWatermark(db, articleId) {
  const id = Number(articleId) || 0;
  if (!db || !id) return null;
  try { return db.prepare('SELECT * FROM article_watermarks WHERE article_id = ?').get(id) || null; } catch { return null; }
}

/** 기사별 워터마크 체크 상태(apply)와 마지막 합성 기록(applied · applied_image)을 저장한다. */
export function saveArticleWatermark(db, articleId, { apply, applied = 0, appliedImage = '', at = '' } = {}) {
  const id = Number(articleId) || 0;
  if (!db || !id) return;
  try {
    db.prepare(`INSERT INTO article_watermarks (article_id, apply, applied, applied_image, applied_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(article_id) DO UPDATE SET apply = excluded.apply, applied = excluded.applied, applied_image = excluded.applied_image, applied_at = excluded.applied_at`)
      .run(id, apply ? 1 : 0, applied ? 1 : 0, String(appliedImage || ''), String(at || ''));
  } catch { /* ignore */ }
}

export function deleteArticleWatermark(db, articleId) {
  const id = Number(articleId) || 0;
  if (!db || !id) return;
  try { db.prepare('DELETE FROM article_watermarks WHERE article_id = ?').run(id); } catch { /* ignore */ }
}
