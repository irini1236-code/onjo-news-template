// Auto-generated SEO endpoints: robots.txt, sitemap.xml, rss.xml, favicon.svg

import { esc, fmtRfc822, KST_OFFSET_MS } from '../util.mjs';
import { siteUrlOf, absUrl } from './layout.mjs';
import { visibleArticles } from '../store.mjs';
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
    '',
    'User-agent: Googlebot-News',
    'Allow: /',
    '',
  ];
  if (siteUrl) lines.push(`Sitemap: ${siteUrl}/sitemap.xml`, '');
  return lines.join('\n');
}

export function sitemapXml(tenant, settings, now) {
  const siteUrl = siteUrlOf(settings);
  const base = siteUrl || '';
  const urls = [];
  const lastModOf = (a) => new Date(a.updated_at || a.effective_at || a.created_at || now).toISOString();
  urls.push({ loc: `${base}/`, lastmod: new Date(now).toISOString(), freq: 'hourly', prio: '1.0' });
  const cats = listCategories(tenant.db);
  for (const c of cats) {
    urls.push({ loc: `${base}/category/${encodeURIComponent(c.slug)}`, lastmod: new Date(now).toISOString(), freq: 'daily', prio: '0.7' });
  }
  urls.push({ loc: `${base}/articles`, lastmod: new Date(now).toISOString(), freq: 'hourly', prio: '0.8' });
  urls.push({ loc: `${base}/videos`, lastmod: new Date(now).toISOString(), freq: 'daily', prio: '0.6' });
  urls.push({ loc: `${base}/photos`, lastmod: new Date(now).toISOString(), freq: 'daily', prio: '0.6' });
  const articles = visibleArticles(tenant.db, now, { limit: 5000 });
  for (const a of articles) {
    urls.push({ loc: `${base}/article/${a.id}`, lastmod: lastModOf(a), freq: 'weekly', prio: '0.8', image: a.image ? absUrl(settings, a.image) : '', title: a.title, category: a.category_name || '' });
  }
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
    const desc = a.subtitle || String(a.body || '').replace(/\s+/g, ' ').slice(0, 300);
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
