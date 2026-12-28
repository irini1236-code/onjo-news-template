// v13: 굿뉴스365(gnuboard 5 · 구 CMS) 옛 주소 호환 — 301/302 리다이렉트.
//
// | 옛 주소                                            | 처리                                   |
// |----------------------------------------------------|----------------------------------------|
// | /bbs/board.php?bo_table=news&wr_id=N               | 301 → /article/N                       |
// | /news/N · /N                                       | 301 → /article/N                       |
// | /news/articleView.html?idxno=M                     | articles.legacy_idxno 조회 → 301 /article/{id} · 없으면 302 /articles |
// | /bbs/board.php?bo_table=news&me_id|me_code=…       | 301 → /category/{slug} · 모르는 코드는 302 /articles |
// | /bbs/board.php?bo_table=news&page=N                | 301 → /articles?page=N                 |
// | /bbs/all.php · /bbs/page.php                       | 301 → /articles (?page=N)              |
// | /bbs/search.php?…&stx=…                            | 301 → /search?q=…                      |
// | /bbs/rss.php · /bbs/sitemap.php · /sitemap.php     | 301 → /rss.xml · /sitemap.xml          |
// | /data/file/pedian/… · /news/photo/… · /data/file/news/… · /data/editor/… | LEGACY_MEDIA_BASE_URL 이 있으면 같은 경로의 .webp 로 301 |

import { redirect } from './http.mjs';

// g5_menu me_code / me_id → 온조 카테고리 slug (1단계 점검 mig_section_map.json)
export const LEGACY_SECTION_SLUGS = {
  // 1차 메뉴
  '10': 'news', '20': 'local', '30': 'field', '40': 'special', '50': 'photo', '60': 'video', '70': 'opinion', '80': 'goodlife',
  // 2차 메뉴 (기사 wr_d_code 와 같은 코드)
  '1010': 'politics', '1020': 'economy', '1030': 'society', '1040': 'education', '1060': 'interview',
  // v14.8: 7010(오피니언 · 독자기고)은 오피니언 카테고리로 보낸다(기존 'reader-column' 은 존재하지 않는 slug 라 302 /articles 로 빠졌다).
  '7010': 'opinion', '7020': 'reporter-note', '7030': 'column',
  '2010': 'sejong', '2020': 'chungnam', '2030': 'cheonan', '2040': 'asan', '2050': 'seosan', '2060': 'dangjin',
  '2070': 'nonsan', '2080': 'boryeong', '2090': 'gongju', '20a0': 'gyeryong', '20b0': 'hongseong', '20c0': 'buyeo',
  '20d0': 'yesan', '20e0': 'seocheon', '20f0': 'taean', '20g0': 'cheongyang', '20h0': 'geumsan', '20j0': 'daejeon',
};

const MEDIA_PREFIXES = ['/data/file/pedian/', '/news/photo/', '/data/file/news/', '/data/editor/'];

function legacyMediaBase() {
  return String(process.env.LEGACY_MEDIA_BASE_URL || '').trim().replace(/\/+$/, '');
}

function pageOf(query) {
  const n = parseInt(query.get('page') || '1', 10);
  return Number.isFinite(n) && n > 1 ? n : 0;
}

function categoryExists(db, slug) {
  try { return !!db.prepare('SELECT 1 AS x FROM categories WHERE slug = ? LIMIT 1').get(slug); } catch { return false; }
}

/**
 * Handle legacy GoodNews365 URLs. Returns true when a redirect (or 404 for excluded thumbnails)
 * has been sent so the caller stops routing.
 */
export function handleLegacyRedirect(ctx) {
  const { req, res, db, url, query, method } = ctx;
  if (method !== 'GET' && method !== 'HEAD') return false;
  const p = ctx.path; // decoded pathname, trailing slash stripped
  const rawPath = url.pathname || p;

  /* ---------------------------- /bbs/* (gnuboard) ---------------------------- */
  if (p === '/bbs/board.php') {
    const bo = String(query.get('bo_table') || '').trim().toLowerCase();
    if (bo && bo !== 'news') return false; // 이전하지 않은 게시판(공지·포토·자료실·제보 등) → 404
    const wrRaw = String(query.get('wr_id') || '').trim();
    if (/^\d+$/.test(wrRaw)) {
      const id = Number(wrRaw);
      if (id > 0) { redirect(res, `/article/${id}`, 301); return true; }
    }
    const code = String(query.get('me_code') || query.get('me_id') || '').trim().toLowerCase();
    if (code) {
      const slug = LEGACY_SECTION_SLUGS[code];
      if (slug && categoryExists(db, slug)) { redirect(res, `/category/${encodeURIComponent(slug)}`, 301); return true; }
      redirect(res, '/articles', 302); return true;
    }
    const page = pageOf(query);
    redirect(res, page ? `/articles?page=${page}` : '/articles', 301);
    return true;
  }
  if (p === '/bbs/all.php' || p === '/bbs/page.php') {
    const page = pageOf(query);
    redirect(res, page ? `/articles?page=${page}` : '/articles', 301);
    return true;
  }
  if (p === '/bbs/search.php') {
    const stx = String(query.get('stx') || '').trim();
    const page = pageOf(query);
    if (stx) {
      const sp = new URLSearchParams({ q: stx });
      if (page) sp.set('page', String(page));
      redirect(res, `/search?${sp.toString()}`, 301);
      return true;
    }
    redirect(res, page ? `/search?page=${page}` : '/search', 301);
    return true;
  }
  if (p === '/bbs/rss.php' || p === '/rss.php') { redirect(res, '/rss.xml', 301); return true; }
  if (p === '/bbs/sitemap.php' || p === '/sitemap.php') { redirect(res, '/sitemap.xml', 301); return true; }

  /* -------------------- /news/articleView.html?idxno=M (구 CMS) -------------------- */
  if (p === '/news/articleView.html') {
    const raw = String(query.get('idxno') || '').trim();
    const idx = /^\d+$/.test(raw) ? Number(raw) : 0;
    if (idx > 0) {
      let row = null;
      try { row = db.prepare('SELECT id FROM articles WHERE legacy_idxno = ? ORDER BY id ASC LIMIT 1').get(idx); } catch { row = null; }
      if (row) { redirect(res, `/article/${row.id}`, 301); return true; }
    }
    redirect(res, '/articles', 302);
    return true;
  }

  /* ---------------------------- /news/N · /N ---------------------------- */
  let m = /^\/news\/(\d+)$/.exec(p);
  if (m) { redirect(res, `/article/${Number(m[1])}`, 301); return true; }
  m = /^\/(\d+)$/.exec(p);
  if (m) { redirect(res, `/article/${Number(m[1])}`, 301); return true; }

  /* ------------------- 옛 이미지·첨부 경로 → LEGACY_MEDIA_BASE_URL ------------------- */
  if (MEDIA_PREFIXES.some((pre) => p.startsWith(pre))) {
    const base = legacyMediaBase();
    if (!base) return false;
    if (p.includes('..') || p.includes('/thumb/')) return false; // 이전에서 제외하는 썸네일·비정상 경로 → 404
    const last = p.slice(p.lastIndexOf('/') + 1);
    if (!last || last.startsWith('thumb-')) return false; // gnuboard 자동 썸네일 → 404 (이전 안 함)
    let target = rawPath;
    // 이미지(jpg/jpeg/png/webp)는 WebP 로 이전 — GIF(애니메이션 유지)와 pdf·hwp 등 첨부는 확장자 그대로
    if (/\.(jpe?g|png|webp)$/i.test(target)) target = target.replace(/\.(jpe?g|png|webp)$/i, '.webp');
    redirect(res, `${base}${target}`, 301);
    return true;
  }

  return false;
}
