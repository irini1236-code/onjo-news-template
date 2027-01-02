// Auto-generated SEO endpoints: robots.txt, sitemap.xml, rss.xml, favicon.svg

import { esc, fmtRfc822, KST_OFFSET_MS, bodyPlainText } from '../util.mjs';
import { siteUrlOf, absUrl } from './layout.mjs';
import { visibleArticles, countVisible, sitemapArticles } from '../store.mjs';
import { listCategories } from '../db.mjs';

function xmlEsc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

export function robotsTxt(settings) {
  const siteUrl = siteUrlOf(settings);
  const lines = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /api/',
    // v15.25: 내부 검색 결과(/search) — 색인 대상이 아니고, 봇이 검색어·page 를 바꿔가며 FTS 를 반복 호출하는 부하의 진원지다.
    //   검색 페이지는 <meta name="robots" content="noindex,follow"> 로도 막혀 있다.
    //   ※ 기사(/article/), /sitemap*.xml, /rss.xml, /category/* 는 절대 막지 않는다(기존 기사 색인 무손상).
    'Disallow: /search',
    '',
    'User-agent: Googlebot-News',
    'Allow: /',
    'Disallow: /search',
    '',
  ];
  if (siteUrl) lines.push(`Sitemap: ${siteUrl}/sitemap.xml`, '');
  return lines.join('\n');
}

export function sitemapXml(tenant, settings, now) {
  const siteUrl = siteUrlOf(settings);
  const base = siteUrl || '';
  const { threshold, chunkSize } = sitemapLimits();
  const total = countVisible(tenant.db, now);
  // v13: 기사가 기준(기본 5,000건)을 초과하면 <sitemapindex> + /sitemap-1.xml, /sitemap-2.xml … (페이지당 40,000건)
  if (total > threshold) {
    const pages = Math.ceil(total / chunkSize);
    const lastmod = new Date(now).toISOString();
    const locs = [`${base}/sitemap-pages.xml`, ...Array.from({ length: pages }, (_, i) => `${base}/sitemap-${i + 1}.xml`)];
    const body = locs.map((loc) => `  <sitemap>\n    <loc>${xmlEsc(loc)}</loc>\n    <lastmod>${xmlEsc(lastmod)}</lastmod>\n  </sitemap>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>\n`;
  }
  return urlsetXml([
    ...staticSitemapUrls(tenant, settings, now),
    ...articleSitemapUrls(tenant, settings, now, { limit: 5000, offset: 0 }),
  ]);
}

/** v13: 분할 인덱스가 가리키는 정적 페이지(홈·카테고리·목록) 사이트맵 — /sitemap-pages.xml */
export function sitemapPagesXml(tenant, settings, now) {
  return urlsetXml(staticSitemapUrls(tenant, settings, now));
}

/** v13: 분할된 기사 사이트맵 한 페이지 — /sitemap-{n}.xml (1부터 시작, 페이지당 chunkSize 건). 범위 밖이면 null. */
// v14.81: 사이트맵 청크 XML 메모리 캐시(5분) — 크롤러가 같은 청크를 반복 요청해도 매번 다시 만들지 않는다.
const sitemapChunkCache = new Map();
const SITEMAP_CHUNK_TTL_MS = 5 * 60_000;
export function clearSitemapChunkCache() { sitemapChunkCache.clear(); }

export function sitemapChunkXml(tenant, settings, now, page) {
  const total = countVisible(tenant.db, now);
  const { chunkSize } = sitemapLimits();
  const pages = Math.ceil(total / chunkSize);
  if (!Number.isInteger(page) || page < 1 || page > pages) return null;
  const cacheKey = `${tenant && tenant.slug ? tenant.slug : ''}|${page}|${chunkSize}`;
  const hit = sitemapChunkCache.get(cacheKey);
  if (hit && Date.now() - hit.at < SITEMAP_CHUNK_TTL_MS) return hit.body;
  const urls = articleSitemapUrls(tenant, settings, now, { limit: chunkSize, offset: (page - 1) * chunkSize });
  const body = urlsetXml(urls);
  if (sitemapChunkCache.size > 64) sitemapChunkCache.clear();
  sitemapChunkCache.set(cacheKey, { at: Date.now(), body });
  return body;
}

/** Sitemap 분할 설정 — 환경변수로 조정 가능(테스트·운영 튜닝용). */
export function sitemapLimits() {
  const intEnv = (name, fallback) => {
    const n = parseInt(process.env[name] || '', 10);
    return Number.isFinite(n) && n >= 1 ? n : fallback;
  };
  return {
    threshold: intEnv('SITEMAP_SPLIT_THRESHOLD', 5000),
    chunkSize: intEnv('SITEMAP_CHUNK_SIZE', 40000),
  };
}

function staticSitemapUrls(tenant, settings, now) {
  const base = siteUrlOf(settings) || '';
  const iso = (t) => new Date(t || now).toISOString();
  const urls = [{ loc: `${base}/`, lastmod: iso(now), freq: 'hourly', prio: '1.0' }];
  const cats = listCategories(tenant.db);
  // v14.14: 영상 카테고리(video_category_slug)가 지정되면 그 카테고리(/category/{slug})가 온조 영상 템플릿 화면이고,
  //        /videos 는 그리로 301 되므로 /videos 는 넣지 않는다.
  const videoSlug = String((settings && settings.video_category_slug) || '').trim();
  const hasVideoCat = !!videoSlug && cats.some((c) => c.slug === videoSlug);
  for (const c of cats) {
    urls.push({ loc: `${base}/category/${encodeURIComponent(c.slug)}`, lastmod: iso(now), freq: 'daily', prio: '0.7' });
  }
  urls.push({ loc: `${base}/articles`, lastmod: iso(now), freq: 'hourly', prio: '0.8' });
  if (!hasVideoCat) urls.push({ loc: `${base}/videos`, lastmod: iso(now), freq: 'daily', prio: '0.6' });
  urls.push({ loc: `${base}/photos`, lastmod: iso(now), freq: 'daily', prio: '0.6' });
  return urls;
}

function articleSitemapUrls(tenant, settings, now, { limit, offset }) {
  const base = siteUrlOf(settings) || '';
  const lastModOf = (a) => new Date(a.updated_at || a.effective_at || a.created_at || now).toISOString();
  const articles = sitemapArticles(tenant.db, now, { limit, offset });
  return articles.map((a) => ({
    loc: `${base}/article/${a.id}`, lastmod: lastModOf(a), freq: 'weekly', prio: '0.8',
    image: a.image ? absUrl(settings, a.image) : '', title: a.title, category: a.category_name || '',
  }));
}

function urlsetXml(urls) {
  const items = urls.map((u) => {
    const parts = [
      '  <url>',
      `    <loc>${xmlEsc(u.loc)}</loc>`,
      `    <lastmod>${xmlEsc(u.lastmod)}</lastmod>`,
      `    <changefreq>${u.freq}</changefreq>`,
      `    <priority>${u.prio}</priority>`,
    ];
    if (u.image) {
      parts.push('    <image:image>', `      <image:loc>${xmlEsc(u.image)}</image:loc>`, ...(u.title ? [`      <image:title>${xmlEsc(u.title)}</image:title>`] : []), ...(u.category ? [`      <image:caption>${xmlEsc(u.category)}</image:caption>`] : []), '    </image:image>');
    }
    parts.push('  </url>');
    return parts.join('\n');
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${items}
</urlset>
`;
}

export function rssXml(tenant, settings, now) {
  const siteUrl = siteUrlOf(settings);
  const articles = visibleArticles(tenant.db, now, { limit: 30 });
  const lastBuild = articles.length ? fmtRfc822(articles[0].updated_at || articles[0].effective_at || now) : fmtRfc822(now);
  const items = articles.map((a) => {
    const link = absUrl(settings, `/article/${a.id}`);
    const desc = a.subtitle || bodyPlainText(a.body).slice(0, 300);
    const enc = a.image ? `<enclosure url="${xmlEsc(absUrl(settings, a.image))}" length="0" type="${/\.png(\?|$)/i.test(a.image) ? 'image/png' : (/\.gif(\?|$)/i.test(a.image) ? 'image/gif' : (/\.webp(\?|$)/i.test(a.image) ? 'image/webp' : 'image/jpeg'))}"/>` : '';
    return `    <item>
      <title>${xmlEsc(a.title)}</title>
      <link>${xmlEsc(link)}</link>
      <guid isPermaLink="true">${xmlEsc(link)}</guid>
      <pubDate>${fmtRfc822(a.effective_at || a.published_at || a.created_at)}</pubDate>
      ${a.category_name ? `<category>${xmlEsc(a.category_name)}</category>` : ''}
      ${a.reporter ? `<author>${xmlEsc(a.reporter)}</author>` : ''}
      <description>${xmlEsc(desc)}</description>
      ${enc}
    </item>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xmlEsc(settings.site_name || '뉴스')}</title>
    <link>${xmlEsc(siteUrl || '/')}</link>
    <atom:link href="${xmlEsc(absUrl(settings, '/rss.xml'))}" rel="self" type="application/rss+xml"/>
    <description>${xmlEsc(settings.tagline || `${settings.site_name} 최신 뉴스`)}</description>
    <language>ko</language>
    <lastBuildDate>${lastBuild}</lastBuildDate>
    <generator>news-template</generator>
${items}
  </channel>
</rss>
`;
}

export function faviconSvg(settings) {
  const color = settings.brand_color || '#1E3A8A';
  const ch = xmlEsc(Array.from(settings.site_name || 'N')[0] || 'N');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${xmlEsc(color)}"/><text x="32" y="44" font-family="'Noto Sans KR','Noto Sans CJK KR',sans-serif" font-size="36" font-weight="800" text-anchor="middle" fill="#ffffff">${ch}</text></svg>`;
}

export function kstDateStamp(now) {
  const d = new Date(Date.parse(now) + KST_OFFSET_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/* ---------------------------------- v15.36 /llms.txt ---------------------------------- */
// LLM·AI 검색 안내문(llms.txt). 모든 값은 사이트 설정·DB 에서 동적으로 만든다 — 특정 언론사명 하드코딩 없음.
//   · 최근 발행 기사는 공개(published)만 최대 10건 — 등록대기(draft)·엠바고·삭제 기사는 넣지 않는다.
//   · 카테고리는 공개 1차 섹션(>) + 그 하위 섹션을 DB 에서 그대로 나열한다.
export const LLMS_RECENT_MAX = 10;

function mdLine(v) {
  return String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function mdText(v) {
  return mdLine(v).replace(/[\[\]]/g, (c) => (c === '[' ? '(' : ')'));
}
function mdLink(label, url) {
  return `[${mdText(label)}](${url})`;
}
function llmsDate(v) {
  try {
    if (v && Number.isFinite(Date.parse(v))) return kstDateStamp(v);
  } catch { /* ignore */ }
  return '';
}

export function llmsTxt(tenant, settings, now) {
  const siteUrl = (siteUrlOf(settings) || String(process.env.SITE_URL || '').trim()).replace(/\/+$/, '');
  const link = (p) => (siteUrl ? `${siteUrl}${p}` : p);
  const siteName = mdLine(settings.site_name || '뉴스');
  const tagline = mdLine(settings.tagline || '');
  const description = mdLine(settings.site_description || '');
  const summary = tagline || description || `${siteName} 최신 뉴스`;
  const lines = [`# ${siteName}`, '', `> ${summary}`, ''];
  if (description && description !== summary) lines.push(description, '');
  const info = [];
  if (siteUrl) info.push(`- 정식 도메인: ${siteUrl}`);
  info.push('- 언어: 한국어 (ko)');
  lines.push(...info, '');

  const cats = listCategories(tenant.db);
  // 공개 1차 섹션만 — 이름에 '>' 가 든 비표시(팬텀) 루트 카테고리는 공개 메뉴와 같이 뺀다.
  const roots = cats.filter((c) => c.parent_id == null && !/[>＞]/.test(String(c.name || '')));
  if (roots.length) {
    lines.push('## 주요 섹션', '');
    lines.push(`- ${mdLink('홈', link('/'))}`);
    lines.push(`- ${mdLink('전체 기사', link('/articles'))}`);
    for (const c of roots) {
      lines.push(`- ${mdLink(c.name, link(`/category/${encodeURIComponent(c.slug)}`))}`);
      const children = cats.filter((x) => x.parent_id != null && Number(x.parent_id) === Number(c.id));
      for (const ch of children) lines.push(`  - ${mdLink(ch.name, link(`/category/${encodeURIComponent(ch.slug)}`))}`);
    }
    lines.push('');
  }

  // 공개(published) 기사만 — 엠바고(해제 전·후 모두)·등록대기·삭제 기사 제외. 최신순 최대 10건.
  const recent = sitemapArticles(tenant.db, now, { limit: 40 })
    .filter((a) => a.status === 'published')
    .slice(0, LLMS_RECENT_MAX);
  if (recent.length) {
    lines.push('## 최근 발행 기사', '');
    for (const a of recent) {
      const meta = [mdLine(a.category_name || ''), llmsDate(a.published_at || a.effective_at || a.created_at)].filter(Boolean).join(' · ');
      lines.push(`- ${mdLink(a.title, link(`/article/${Number(a.id)}`))}${meta ? ` — ${meta}` : ''}`);
    }
    lines.push('');
  }

  lines.push('## 피드 및 색인', '');
  lines.push(`- ${mdLink('RSS', link('/rss.xml'))}`);
  lines.push(`- ${mdLink('사이트맵', link('/sitemap.xml'))}`);
  lines.push(`- ${mdLink('전체 기사 목록', link('/articles'))}`);
  lines.push(`- ${mdLink('robots.txt', link('/robots.txt'))}`);
  lines.push('');
  return lines.join('\n');
}
