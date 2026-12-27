// Reader-facing route handlers.

import { nowIso, fmtDateTime, fmtLongDate } from '../util.mjs';
import { getAllSettings, listCategories } from '../db.mjs';
import * as store from '../store.mjs';
import { renderHomePage } from '../views/home.mjs';
import {
  renderCategoryPage, renderSearchPage, renderMediaListPage, renderArticlePage, renderReportPage, renderPolicyPage, renderNotFoundPage,
} from '../views/pages.mjs';
import { robotsTxt, sitemapXml, rssXml, faviconSvg } from '../views/seo.mjs';
import { sendHtml, sendText, redirect, parseRequest, clientIp } from '../http.mjs';

export function baseCtx(tenant) {
  const db = tenant.db;
  const settings = getAllSettings(db);
  const now = nowIso();
  const categories = listCategories(db);
  const banners = store.activeBanners(db, now);
  const lastEd = store.lastEdited(db, now);
  const ticker = store.breakingItems(db, now, 6);
  return { tenant, db, settings, now, categories, banners, lastEd, ticker };
}

function docProps(ctx) {
  return {
    settings: ctx.settings, categories: ctx.categories, tickerItems: ctx.ticker,
    banners: ctx.banners, lastEdited: ctx.lastEd,
  };
}

export function notFound(ctx, res, message = '') {
  const html = renderNotFoundPage({ ...docProps(ctx), message });
  sendHtml(res, 404, html);
}

export function home(ctx, res) {
  const { db, now } = ctx;
  const all = store.visibleArticles(db, now, { limit: 80 });
  const top = all.find((a) => a.is_top) || all[0] || null;
  const rest = all.filter((a) => !top || a.id !== top.id);
  const opinionCat = ctx.categories.find((c) => c.slug === 'opinion' || c.name.includes('오피니언') || c.name.includes('칼럼'));
  const sections = ctx.categories
    .filter((c) => !(opinionCat && c.id === opinionCat.id))
    .map((c) => ({ cat: c, articles: all.filter((a) => a.category_id === c.id) }))
    .filter((s) => s.articles.length);
  const data = {
    settings: ctx.settings,
    all, top, rest,
    rankingList: store.ranking(db, now, 7),
    breaking: ctx.ticker,
    sections,
    photos: all.filter((a) => a.article_type === 'photo').slice(0, 10),
    videos: all.filter((a) => a.article_type === 'video').slice(0, 10),
    opinions: opinionCat ? all.filter((a) => a.category_id === opinionCat.id).slice(0, 5) : [],
  };
  const html = renderHomePage({ ...docProps(ctx), activeSlug: '', data });
  sendHtml(res, 200, html);
}

export function category(ctx, res, slug, query) {
  const cat = store.categoryBySlug(ctx.db, slug);
  if (!cat) return notFound(ctx, res, '요청하신 카테고리를 찾을 수 없습니다.');
  const page = Math.max(1, parseInt(query.get('page') || '1', 10) || 1);
  const pageSize = 12;
  const total = store.countVisible(ctx.db, ctx.now, { categoryId: cat.id });
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const articles = store.visibleArticles(ctx.db, ctx.now, { categoryId: cat.id, limit: pageSize, offset: (page - 1) * pageSize });
  const html = renderCategoryPage({
    ...docProps(ctx), activeSlug: cat.slug, category: cat, articles, total, page, totalPages,
    rankingList: store.ranking(ctx.db, ctx.now, 7),
  });
  sendHtml(res, 200, html);
}

// 영상(/videos) · 포토(/photos) 전체 목록 — 홈의 ‘영상’·‘포토’ 섹션 전체보기 링크.
export function mediaList(ctx, res, type, query) {
  const page = Math.max(1, parseInt(query.get('page') || '1', 10) || 1);
  const pageSize = 12;
  const total = store.countVisible(ctx.db, ctx.now, { articleType: type });
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const articles = store.visibleArticles(ctx.db, ctx.now, { articleType: type, limit: pageSize, offset: (page - 1) * pageSize });
  const html = renderMediaListPage({
    ...docProps(ctx), type, articles, total, page, totalPages,
    rankingList: store.ranking(ctx.db, ctx.now, 7),
  });
  sendHtml(res, 200, html);
}

export function search(ctx, res, query) {
  const q = String(query.get('q') || '').trim().slice(0, 80);
  const page = Math.max(1, parseInt(query.get('page') || '1', 10) || 1);
  const pageSize = 12;
  let articles = []; let total = 0; let totalPages = 1;
  if (q) {
    total = store.countSearch(ctx.db, q, ctx.now);
    totalPages = Math.max(1, Math.ceil(total / pageSize));
    articles = store.searchVisible(ctx.db, q, ctx.now, { limit: pageSize, offset: (page - 1) * pageSize });
  }
  const html = renderSearchPage({
    ...docProps(ctx), activeSlug: '', q, articles, total, page, totalPages,
    rankingList: store.ranking(ctx.db, ctx.now, 7),
  });
  sendHtml(res, 200, html);
}

export function article(ctx, res, id) {
  const a = store.getVisibleArticle(ctx.db, Number(id), ctx.now);
  if (!a) {
    const exists = store.getArticle(ctx.db, Number(id));
    return notFound(ctx, res, exists ? '아직 공개되지 않았거나 공개 예약 시각 전인 기사입니다.' : '요청하신 기사를 찾을 수 없습니다.');
  }
  try { ctx.db.prepare('UPDATE articles SET views = views + 1 WHERE id = ?').run(a.id); } catch { /* ignore */ }
  a.views = Number(a.views || 0) + 1;
  const related = store.relatedArticles(ctx.db, a, ctx.now, 3);
  const html = renderArticlePage({
    ...docProps(ctx), activeSlug: a.category_slug || '', article: a, related,
    rankingList: store.ranking(ctx.db, ctx.now, 7),
  });
  sendHtml(res, 200, html);
}

export async function reportGet(ctx, res, query) {
  const done = query.get('done') ? String(query.get('done')).replace(/[^0-9]/g, '') : null;
  const html = renderReportPage({ ...docProps(ctx), activeSlug: '', done: done || null });
  sendHtml(res, 200, html);
}

export async function reportPost(ctx, res) {
  let body = { fields: {} };
  try { body = await parseRequest(ctx.req, 200 * 1024); } catch { body = { fields: {} }; }
  const f = body.fields || {};
  const values = {
    name: String(f.name || '').trim().slice(0, 40),
    contact: String(f.contact || '').trim().slice(0, 60),
    email: String(f.email || '').trim().slice(0, 80),
    title: String(f.title || '').trim().slice(0, 100),
    body: String(f.body || '').trim().slice(0, 5000),
  };
  const fail = (error) => {
    const html = renderReportPage({ ...docProps(ctx), activeSlug: '', error, values });
    sendHtml(res, 400, html);
  };
  if (String(f.website || '').trim() !== '') return redirect(res, '/report?done=0'); // honeypot
  if (!values.contact) return fail('연락처를 입력해 주세요.');
  if (!values.body || values.body.length < 5) return fail('제보 내용을 5자 이상 입력해 주세요.');
  if (String(f.consent || '') !== '1') return fail('개인정보 수집·이용 동의에 체크해 주세요.');
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) return fail('이메일 형식이 올바르지 않습니다.');
  const info = ctx.db.prepare(`INSERT INTO reports (name, contact, email, title, body, status, created_at, ip) VALUES (?, ?, ?, ?, ?, 'new', ?, ?)`)
    .run(values.name, values.contact, values.email, values.title, values.body, nowIso(), clientIp(ctx.req).slice(0, 60));
  return redirect(res, `/report?done=${info.lastInsertRowid}`);
}

export function policy(ctx, res, kind) {
  const html = renderPolicyPage({ ...docProps(ctx), activeSlug: '', kind });
  sendHtml(res, 200, html);
}

export function robots(ctx, res) {
  sendText(res, 200, robotsTxt(ctx.settings), 'text/plain; charset=utf-8', { 'Cache-Control': 'public, max-age=3600' });
}

export function sitemap(ctx, res) {
  sendText(res, 200, sitemapXml(ctx.tenant, ctx.settings, ctx.now), 'application/xml; charset=utf-8', { 'Cache-Control': 'public, max-age=600' });
}

export function rss(ctx, res) {
  sendText(res, 200, rssXml(ctx.tenant, ctx.settings, ctx.now), 'application/rss+xml; charset=utf-8', { 'Cache-Control': 'public, max-age=600' });
}

export function favicon(ctx, res) {
  send(res, 200, faviconSvg(ctx.settings), { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
}

import { send } from '../http.mjs';
