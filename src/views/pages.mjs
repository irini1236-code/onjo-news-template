// Reader pages: category list, search, article detail, report form, policy pages, 404.

import {
  esc, truncate, fmtDateTime, fmtDate, bodyToHtml, normalizeArticleBody, articleOgTitle, composeCaption, youtubeEmbed, parseAiSummary,
  articleYoutubeId, youtubeThumbUrl, josa, firstBodyImage, reporterLabel, cleanReporterName, bodyPlainText,
  expandPhotoMoreLinks, stripLegacyAttachmentMarks, stripPhotoMorePlainText, stripPhotoMoreLines,
} from '../util.mjs';
import {
  ICON, bannerSlot, categoryChip, typeBadge, thumbHtml, summaryOf, metaLine, cardGrid,
  rankList, reportCtaBox, donationCard, spliceMidBanner, pagination, shareButtons,
  renderDocument, renderHead, absUrl, siteUrlOf, videoIsWide, categoryHref, videoTemplateCard, logoHtml,
} from './layout.mjs';

function sideRail(settings, banners, rankingList, sideSections = []) {
  // v14.15: 서브면(목록·카테고리·검색·기사 상세) 우측 사이드바에는 side 광고 배너를 넣지 않는다(메인 홈에만 노출).
  return `<aside class="listing-side">
    <section class="side-box rank-box">
      <header class="side-box-head"><h3>많이 본 뉴스</h3></header>
      ${rankList(rankingList, { limit: 7 })}
    </section>
    ${reportCtaBox(settings)}
    ${sideCatSections(sideSections, settings)}
  </aside>`;
}

// v14.12 서브면(기사 상세·목록) 우측 사이드바 — ‘많이 본 뉴스 → 제보하기’ 아래 카테고리 섹션 4종.
// ① 사진 카드 3건 + 제목만 4건(총 7건) ② 2×2 카드(4건) ③ 목록형(4건) ④ 2열 포토 썸네일(4건).
// 고객사별 카테고리는 관리자 설정 side_cat_1~4(또는 상위 카테고리 자동)로 정해지고, 제목·링크는 DB 카테고리명을 그대로 쓴다.
function sideCatSections(sections, settings = null) {
  if (!Array.isArray(sections) || !sections.length) return '';
  const thumb = (a) => `<span class="sc-thumb">${thumbHtml(a)}</span>`;
  return sections.map((sec, idx) => {
    const raw = sec.items || [];
    if (!raw.length) return '';
    // v14.22: 사진(대표 사진 = 본문 첫 이미지 폴백 포함)이 있는 기사를 앞에 세운다 — 사진 없는 기사가 맨 위에 걸려 로고 자리표시가 뜨지 않게.
    const items = raw.filter((a) => a && a.image).concat(raw.filter((a) => a && !a.image));
    const head = `<header class="side-box-head"><h3>${esc(sec.name)}</h3><a class="side-more" href="${categoryHref(settings, sec.slug)}">더보기 ${ICON.chevron}</a></header>`;
    let body = '';
    // v14.73: 오피니언·칼럼·기자수첩 섹션은 2×2 포토 그리드 대신 깔끔한 세로 목록으로 —
    //   같은 필자 프로필 사진이 4번 반복되지 않게 맨 위 1건만 작은 둥근 프로필(60px · center 15%), 아래 3건은 제목만.
    const isOpSec = ['opinion', 'column', 'reporter-note', 'guest'].includes(String(sec.slug || ''))
      || /오피니언|칼럼|기자수첩|특별기고/.test(String(sec.name || '').replace(/\s+/g, ''));
    if (isOpSec) {
      const list = items.slice(0, 4);
      const lead = list[0];
      const rest = list.slice(1);
      body = `<ul class="sc-op-list">${lead ? `<li class="sc-op-lead"><a href="/article/${lead.id}">${lead.image ? `<span class="sc-op-thumb">${thumbHtml(lead)}</span>` : ''}<span class="sc-op-title">${esc(lead.title)}</span></a></li>` : ''}${rest.map((a) => `<li><a href="/article/${a.id}"><span class="sc-op-title">${esc(a.title)}</span></a></li>`).join('')}</ul>`;
    } else if (idx === 0) {
      // v14.22: 첫 위젯(현장n이슈 등)도 지역 보도자료처럼 ‘왼쪽 사진 + 오른쪽 제목’ 가로 목록 — 사진은 조금 더 크게(112×72).
      const list0 = items.slice(0, 5);
      body = `<ul class="sc-list sc-list-lg">${list0.map((a) => `<li${a.image ? '' : ' class="sc-li-noimg"'}><a href="/article/${a.id}">${a.image ? `<span class="sc-thumb-lg">${thumbHtml(a)}</span>` : ''}<span class="sc-row-title">${esc(a.title)}</span></a></li>`).join('')}</ul>`;
    } else if (idx === 1) {
      body = `<div class="sc-grid2">${items.slice(0, 4).map((a) => `<article class="sc-card"><a href="/article/${a.id}">${thumb(a)}<h4 class="sc-title">${esc(a.title)}</h4></a></article>`).join('')}</div>`;
    } else if (idx === 2) {
      body = `<ul class="sc-list">${items.slice(0, 4).map((a) => `<li${a.image ? '' : ' class="sc-li-noimg"'}><a href="/article/${a.id}">${a.image ? `<span class="sc-thumb-sm">${thumbHtml(a)}</span>` : ''}<span class="sc-row-title">${esc(a.title)}</span></a></li>`).join('')}</ul>`;
    } else {
      body = `<div class="sc-photo-grid">${items.slice(0, 4).map((a) => `<article class="sc-card"><a href="/article/${a.id}">${thumb(a)}<h4 class="sc-title">${esc(a.title)}</h4></a></article>`).join('')}</div>`;
    }
    return `<section class="side-box side-cat side-cat-${idx + 1}" data-side-section="${idx + 1}" data-cat="${esc(sec.slug)}">${head}${body}</section>`;
  }).join('');
}

// v14.10 목록 카드 요약 — 굿뉴스365처럼 깔끔한 본문 요약만. 사진 캡션(… / 사진=○○)과
// 사이트 말머리([굿뉴스365]·[시사픽] 등)는 떼어내고, 부제가 있으면 부제를 우선한다.
function listSummary(a, settings, max = 130) {
  const raw = String((a && (a.subtitle || a.body)) || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  const names = Array.from(new Set(['굿뉴스365', '시사픽', '온조데일리', (settings && settings.site_name) || ''].filter(Boolean)))
    .map((n) => String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  let text = raw;
  let cut = false;
  if (names.length) {
    const m = new RegExp('\\[(?:' + names.join('|') + ')\\]').exec(text.slice(0, 260));
    if (m) { text = text.slice(m.index + m[0].length).trim(); cut = true; }
  }
  if (!cut) text = text.replace(/^.{0,120}?사진\s*=\s*[^\s\]]+\s*/, '').trim();
  if (!text) text = raw;
  return truncate(text, max);
}

// v14.10 목록 카드 메타줄 — 굿뉴스365처럼 요약 아래에 `카테고리 | 등록일시`.
function listMeta(a) {
  const cat = a.category_name ? `<span class="lc-cat">${esc(a.category_name)}</span>` : '';
  const iso = a.effective_at || a.published_at || a.created_at || '';
  const date = iso ? fmtDateTime(iso) : '';
  if (!cat && !date) return '';
  return `<div class="lc-meta">${cat}${cat && date ? '<span class="lc-sep" aria-hidden="true">|</span>' : ''}${date ? `<time class="lc-date" datetime="${esc(iso)}">${esc(date)}</time>` : ''}</div>`;
}

// v14.71: 서브면 기사 목록(전체기사·카테고리·지역 보도자료·검색) 카드 — 사진 옆 본문 앞부분 요약.
//  · 본문(DB body)에서 HTML 태그를 걷어내고 [굿뉴스365]·[시사픽] 같은 제호 말머리와 사진 캡션을 떼어낸 뒤
//    연속 공백을 한 칸으로 정리해 앞 360자만 발췌한다.
//  · 부제가 있으면 부제 1줄 + 본문 3줄, 부제가 없으면 본문 4줄(발췌 280~360자)로 사진 높이를 채운다.
//  · 본문이 비면 부제만, 부제와 본문 첫 문장이 같으면 두 번 쓰지 않는다.
function listExcerpt(a, settings, max = 360) {
  let text = String((a && a.body) || '');
  // v14.72: substr(body,1,900) 로 본문이 잘려 끝에 미완성 태그(<img src="data:image… 처럼 '>' 없이 끝남)가 남으면 통째로 버린다
  //        — 발췌에 &lt;img·data:image 같은 태그 조각이 새지 않게(지니 12:02 리뷰 회귀).
  text = text.replace(/<[^>]*$/, ' ');
  // v15.07: '※ 사진 더보기: …' 줄(사진 URL 목록 전용)은 발췌 전에 통째로 지운다
  text = stripPhotoMoreLines(text);
  text = text.replace(/<(?:img|br|hr)\b[^>]*>/gi, ' ').replace(/<\/(?:p|div|li|tr|h[1-6]|figure|figcaption|blockquote)\s*>/gi, ' ').replace(/<[^>]+>/g, '');
  text = text.replace(/&nbsp;/gi, ' ').replace(/&quot;/gi, '"').replace(/&#0*39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&');
  text = text.replace(/\s+/g, ' ').trim();
  // v14.72: 그래도 남는 data:image… 조각·미완성 태그 토막은 발췌에서 지운다
  text = text.replace(/data:image\/[a-z0-9.+-]*[;,]?[a-z0-9=+\/]*/gi, ' ').replace(/<\/?[a-z][^>]*$/i, ' ').replace(/\s+/g, ' ').trim();
  // v15.07: 발췌 끝에 걸린 '※ 사진 더보기: URL…'·옛 괄호 파일명 잔여물 정리
  text = stripPhotoMorePlainText(text);
  if (!text) return '';
  const names = Array.from(new Set(['굿뉴스365', '시사픽', '온조데일리', (settings && settings.site_name) || ''].filter(Boolean)))
    .map((n) => String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (names.length) text = text.replace(new RegExp('^\\s*\\[(?:' + names.join('|') + ')\\]\\s*'), '');
  text = text.replace(/^.{0,60}?사진\s*=\s*[^\s\]]+\s*/, '').trim();
  if (!text) return '';
  return truncate(text, max);
}

function listCards(articles, settings) {
  return `<ul class="list-cards">${articles.map((a) => {
    const sub = String((a && a.subtitle) || '').replace(/\s+/g, ' ').trim();
    const subText = sub ? truncate(sub, 130) : '';
    const excerpt = listExcerpt(a, settings);
    const sameAsSub = excerpt && excerpt.replace(/[\s…]+$/, '') === subText.replace(/[\s…]+$/, '');
    const ex = excerpt && !sameAsSub ? excerpt : '';
    return `
    <li class="list-card">
      <a class="lc-thumb" href="/article/${a.id}" aria-label="${esc(truncate(a.title, 40))}">${thumbHtml(a)}${typeBadge(a)}</a>
      <div class="lc-body">
        <h3 class="lc-title"><a href="/article/${a.id}">${esc(a.title)}</a></h3>
        ${sub ? `<p class="lc-sum">${esc(subText)}</p>` : ''}
        ${ex ? `<p class="lc-excerpt${sub ? ' is-with-sub' : ''}">${esc(ex)}</p>` : ''}
        ${listMeta(a)}
      </div>
    </li>`;
  }).join('')}</ul>`;
}

function listingFrame({ settings, categories, banners, rankingList, tickerItems, lastEdited, head, bodyClass, inner, activeSlug = '', viewer = null }) {
  const headHtml = renderHead({ settings, ...head });
  const body = `${inner}`;
  return renderDocument({ settings, categories, activeSlug, tickerItems, banners, lastEdited, head: headHtml, body, bodyClass, viewer });
}

/* ---------------------------------- v14.82: 목록·섹션 검색 노출 설명문 ---------------------------------- */
// 구글이 섹션 페이지의 짧은 설명 대신 푸터 법적 표기(제호·등록번호·주소)를 스니펫에 붙이던 문제를 막는다.
//  · 섹션(카테고리)마다 그 이름·하위 메뉴를 엮은 60~90자 고유 문장을 만든다(푸터는 data-nosnippet 으로 차단).
//  · 하위 메뉴가 있는 상위 섹션은 하위 메뉴 이름을, 하위 섹션은 상위 코너 이름을 넣는다.
function sectionMetaDescription({ settings, category, parent = null, children = [] }) {
  const name = String((settings && settings.site_name) || '').trim() || '뉴스';
  const cat = String((category && category.name) || '').replace(/\s+/g, ' ').trim();
  const kids = (children || []).map((c) => String((c && c.name) || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const parentName = String((parent && parent.name) || '').replace(/\s+/g, ' ').trim();
  if (kids.length) {
    const list = kids.slice(0, 6).join(', ');
    return `${name} ${cat} 섹션의 최신 기사 모음입니다. ${list}${kids.length > 6 ? ' 등' : ''} 주요 소식을 한곳에서 빠르고 정확하게 확인하세요.`;
  }
  if (parentName) {
    return `${name} ${cat} 섹션의 최신 기사 목록입니다. ${parentName} 코너의 ${cat} 관련 소식과 현장 취재 기사를 한곳에서 확인하세요.`;
  }
  return `${name} ${cat} 섹션의 최신 기사 목록입니다. ${cat} 코너의 주요 소식과 현장 취재 기사를 빠르고 정확하게 전해드립니다.`;
}

/** 전체 기사·포토·영상 목록의 고유 설명문 — 최상위 섹션 이름을 엮는다. */
function listMetaDescription({ settings, categories = [], kind = 'all' }) {
  const name = String((settings && settings.site_name) || '').trim() || '뉴스';
  const tops = (categories || []).filter((c) => c && c.parent_id == null).map((c) => String(c.name || '').trim()).filter(Boolean);
  const topList = tops.slice(0, 5).join(', ');
  if (kind === 'all') {
    return topList
      ? `${name} 전체 기사 목록입니다. ${topList} 등 ${name}의 모든 기사를 최신 발행순으로 빠르게 확인하세요.`
      : `${name} 전체 기사 목록입니다. ${name}가 발행한 모든 기사를 최신 발행순으로 빠르게 확인하세요.`;
  }
  if (kind === 'photo') return `${name} 포토 뉴스 모음입니다. 사진으로 전하는 포토 최신 기사와 현장 포착을 한곳에서 빠르게 확인하세요.`;
  return `${name} 영상 뉴스 모음입니다. 영상으로 전하는 최신 영상 기사와 현장 영상을 한곳에서 빠르게 확인하세요.`;
}

/* ---------------------------------- category ---------------------------------- */

// v15.25: 깊은 목록 페이지(51쪽 이상)는 색인에서 제외한다(noindex,follow).
//   기사는 sitemap.xml + 1~50쪽 목록으로 이미 모두 연결돼 있어 기존 기사 색인에는 영향이 없다.
//   (홈 · /article/* · /sitemap*.xml · /rss.xml · 1~50쪽 목록은 그대로 index,follow)
export const LIST_NOINDEX_PAGE = 50;

export function renderCategoryPage(p) {
  const { settings, categories, category, children = [], parent = null, siblings = [], articles, total, page, totalPages, rankingList, sideSections = [], banners, tickerItems, lastEdited , viewer = null } = p;
  const canonicalPath = `/category/${encodeURIComponent(category.slug)}${page > 1 ? `?page=${page}` : ''}`;
  // 2차 하위 메뉴가 있는 상위 카테고리는 하위 카테고리 칩을, 하위 카테고리는 같은 상위 메뉴의 칩을 보여준다.
  // v14.70: 지역 보도자료처럼 칩이 많은(8개 이상) 하위 메뉴 바는 첫 칩 문구를 '전체'로 짧게 줄여 PC(1280~1440)에서 2줄로 꺾이지 않고 한 줄에 들어가게 한다.
  //        칩이 적은 바('뉴스 전체'·'오피니언 전체' 등)는 매체명이 드러나게 그대로 둔다. URL·aria-label·활성 상태(.is-active)는 그대로 유지.
  const chipAll = (name, n) => (n >= 8 ? '전체' : `${name} 전체`);
  const chipAria = (name, n) => (n >= 8 ? ` aria-label="${esc(name)} 전체"` : '');
  let subChips = '';
  if (children.length) {
    const nAll = children.length + 1;
    subChips = `<nav class="cat-chips" aria-label="하위 카테고리"><a class="cat-chip is-active" href="/category/${encodeURIComponent(category.slug)}"${chipAria(category.name, nAll)}>${esc(chipAll(category.name, nAll))}</a>${children.map((k) => `<a class="cat-chip" href="/category/${encodeURIComponent(k.slug)}">${esc(k.name)}</a>`).join('')}</nav>`;
  } else if (parent) {
    const nAll = siblings.length + 1;
    subChips = `<nav class="cat-chips" aria-label="${esc(parent.name)} 하위 메뉴"><a class="cat-chip" href="/category/${encodeURIComponent(parent.slug)}"${chipAria(parent.name, nAll)}>${esc(chipAll(parent.name, nAll))}</a>${siblings.map((k) => `<a class="cat-chip${k.slug === category.slug ? ' is-active' : ''}" href="/category/${encodeURIComponent(k.slug)}">${esc(k.name)}</a>`).join('')}</nav>`;
  }
  // v14.71 추가 요청: 오피니언·특별기고·칼럼 목록 카드의 인물 사진은 큰 가로 박스 대신 96×96 둥근 사각 프로필로.
  //  · 기자수첩(현장 가로 사진이 많은 곳)은 프로필 규칙에서 뺀다.
  const catLabel = (c) => String((c && c.name) || '').replace(/\s+/g, '');
  const isNoteCol = (c) => !!c && (String(c.slug || '') === 'reporter-note' || catLabel(c) === '기자수첩');
  const isOpinionCol = (c) => !!c && (['opinion', 'guest', 'column'].includes(String(c.slug || ''))
    || ['오피니언', '특별기고', '칼럼', '오피니언전체'].includes(catLabel(c)));
  const opinionProfile = !isNoteCol(category) && !isNoteCol(parent) && (isOpinionCol(category) || isOpinionCol(parent));
  // v15.11: 오피니언 계열(오피니언·특별기고·칼럼·기자수첩) 목록은 서브면 사진 박스 확대 대상에서 제외 — 인물 사진은 지금 크기·비율 그대로 둔다.
  const opinionSeries = opinionProfile || isNoteCol(category) || isNoteCol(parent) || isOpinionCol(category) || isOpinionCol(parent);
  const inner = `<main id="main" class="listing-page${opinionProfile ? ' is-opinion-list' : ''}"${opinionSeries ? ' data-opinion-series="1"' : ''}>
    <div class="container">
      ${bannerSlot('top', banners, 'ad-top')}
      <header class="page-head">
        <h1>${esc(category.name)}</h1>
        ${subChips}
      </header>
      <div class="listing-layout">
        <div class="listing-main">
          ${articles.length ? listCards(articles, settings) : `<div class="empty-box"><h3>아직 ${esc(category.name)} 섹션에 등록된 기사가 없습니다.</h3><p>곧 새로운 소식을 전해드리겠습니다.</p></div>`}
          ${pagination({ basePath: `/category/${encodeURIComponent(category.slug)}`, query: {}, page, totalPages })}
        </div>
        ${sideRail(settings, banners, rankingList, sideSections)}
      </div>
      ${bannerSlot('list_bottom', banners, 'ad-bottom')}
    </div>
  </main>`;
  return listingFrame({
    settings, categories, banners, rankingList, tickerItems, lastEdited, activeSlug: p.activeSlug || category.slug,
    head: {
      // v14.82: 섹션 이름을 그대로 제목으로(‘뉴스 뉴스’처럼 ‘뉴스’가 두 번 붙지 않게).
      title: `${category.name}`,
      description: sectionMetaDescription({ settings, category, parent, children }),
      canonicalPath,
      og: { type: 'website' },
      // 빈 섹션·범위 밖 페이지(숫자 페이지네이션)는 색인하지 않는다.
      noindex: Number(total) === 0 || page > totalPages || Number(page) > LIST_NOINDEX_PAGE,
    },
    bodyClass: 'page-category',
    inner,
    viewer,
  });
}

/* ---------------------------------- all articles (/articles) ---------------------------------- */
export function renderAllArticlesPage(p) {
  const { settings, categories, articles, total, page, totalPages, rankingList, sideSections = [], banners, tickerItems, lastEdited , viewer = null } = p;
  const canonicalPath = `/articles${page > 1 ? `?page=${page}` : ''}`;
  const inner = `<main id="main" class="listing-page all-articles-page">
    <div class="container">
      <header class="page-head">
        <h1>전체 기사</h1>
      </header>
      <div class="listing-layout">
        <div class="listing-main">
          ${articles.length ? listCards(articles, settings) : `<div class="empty-box"><h3>아직 등록된 기사가 없습니다.</h3><p>곧 새로운 소식을 전해드리겠습니다.</p></div>`}
          ${pagination({ basePath: '/articles', query: {}, page, totalPages })}
        </div>
        ${sideRail(settings, banners, rankingList, sideSections)}
      </div>
      ${bannerSlot('list_bottom', banners, 'ad-bottom')}
    </div>
  </main>`;
  return listingFrame({
    settings, categories, banners, rankingList, tickerItems, lastEdited, activeSlug: 'articles',
    head: {
      title: '전체 기사',
      description: listMetaDescription({ settings, categories, kind: 'all' }),
      canonicalPath,
      og: { type: 'website' },
      noindex: Number(total) === 0 || page > totalPages || Number(page) > LIST_NOINDEX_PAGE,
    },
    bodyClass: 'page-articles',
    inner,
    viewer,
  });
}

/* ---------------------------------- media list (영상 / 포토) ---------------------------------- */
export function renderMediaListPage(p) {
  const { settings, categories, type, articles, total, page, totalPages, rankingList, sideSections = [], banners, tickerItems, lastEdited , viewer = null } = p;
  const isVideo = type === 'video';
  const label = isVideo ? '영상' : '포토';
  const basePath = isVideo ? '/videos' : '/photos';
  const canonicalPath = `${basePath}${page > 1 ? `?page=${page}` : ''}`;
  const inner = `<main id="main" class="listing-page media-list-page">
    <div class="container">
      ${bannerSlot('top', banners, 'ad-top')}
      <header class="page-head">
        <h1>${label}</h1>
        <p class="page-desc">총 <strong>${total}</strong>건의 ${label} 기사</p>
      </header>
      <div class="listing-layout">
        <div class="listing-main">
          ${articles.length ? listCards(articles, settings) : `<div class="empty-box"><h3>아직 ${label} 섹션에 등록된 기사가 없습니다.</h3><p>곧 새로운 소식을 전해드리겠습니다.</p></div>`}
          ${pagination({ basePath, query: {}, page, totalPages })}
        </div>
        ${sideRail(settings, banners, rankingList, sideSections)}
      </div>
      ${bannerSlot('list_bottom', banners, 'ad-bottom')}
    </div>
  </main>`;
  return listingFrame({
    settings, categories, banners, rankingList, tickerItems, lastEdited, activeSlug: '',
    head: {
      title: `${label} 뉴스`,
      description: listMetaDescription({ settings, categories, kind: type }),
      canonicalPath,
      og: { type: 'website' },
      noindex: Number(total) === 0 || page > totalPages || Number(page) > LIST_NOINDEX_PAGE,
    },
    bodyClass: `page-media page-media-${type}`,
    inner,
    viewer,
  });
}

/* ---------------------------------- video template (온조 영상 템플릿) ---------------------------------- */
// v14.14: 영상 뉴스 전용 페이지(/videos · /category/{videoSlug}).
//  · 영상 카테고리(video_category_slug, 예: 굿뉴스TV) 기사 — 또는 article_type='video' 기사 — 를
//    대표 플레이어 1건 + 16:9 영상 카드 그리드로 모아 보여 준다.
//  · 카드 썸네일·재생 아이콘은 article.video_url 또는 본문 HTML의 유튜브 <iframe>/youtu.be 주소에서
//    유튜브 ID를 추출해 i.ytimg.com 썸네일(maxresdefault → hqdefault 폴백)로 보여 준다.
//  · 카드 마크업은 layout.mjs 의 videoTemplateCard (홈 굿뉴스TV 섹션과 공용).
// v14.15: 홈 레이아웃 타입별 분기 —
//  · B(모던 와이드 magazine) · D(트렌디 피드 feed): 영화관 시어터 통판. 우측 사이드바를 빼고 1단 전체 폭으로,
//    대표 영상은 뷰포트 양옆 끝까지 차는 16:9 와이드 스크린(vt-theater-screen) + 바로 아래 제목·요약·메타·기사에서 보기 바,
//    카드 목록은 전체 폭 4열 그리드(페이지당 12건).
//  · A(정통 종합 classic) · C(속보 브리핑 briefing): 기존 정돈된 2열 대표 플레이어 + 3열 카드 + 우측 사이드바.
function videoTheaterMode(settings) {
  const t = (settings && settings.site_type) || 'classic';
  return t === 'magazine' || t === 'feed';
}

// A·C 타입 — 콤팩트 대표 플레이어(왼쪽 16:9 플레이어 + 오른쪽 제목·요약) + 우측 사이드바.
function videoTemplateFeature(a, settings) {
  const yt = articleYoutubeId(a);
  const embed = videoEmbed(settings, a) || (a.image ? `<div class="vt-feature-poster"><img src="${esc(a.image)}" alt="${esc(a.image_alt || a.image_caption || a.title)}"></div>` : '');
  const sum = listSummary(a, settings, 140);
  return `<section class="vt-feature" data-video-feature data-article-id="${Number(a.id) || 0}"${yt ? ` data-youtube-id="${esc(yt)}"` : ''}>
      <div class="vt-feature-player">${embed}</div>
      <div class="vt-feature-body">
        <h2 class="vt-feature-title"><a href="/article/${a.id}">${esc(a.title)}</a></h2>
        ${sum ? `<p class="vt-feature-sum">${esc(sum)}</p>` : ''}
        ${listMeta(a)}
        <a class="vt-feature-more" href="/article/${a.id}">기사에서 보기 ${ICON.chevron}</a>
      </div>
    </section>`;
}

// B·D 타입 — 영화관 스크린처럼 양옆 끝까지 차는 통판 시어터 밴드(어두운 극장 배경 + 16:9 대형 스크린 + 정보 바).
// v14.15 사용자 지시: 스크린 아래 자잘한 설명(요약)과 ‘기사에서 보기’ 버튼은 빼고, 제목(클릭 → 기사)과 날짜·카테고리만 간단히.
// v14.30: 큰 시어터 스크린에 ‹ 이전 / 다음 › 영상 넘기기 단추 추가 — app.js가 iframe·제목·메타를 즉시 전환하고 재생 중 카드(.is-playing)를 표시한다.
function videoTheaterFeature(a, settings, pageHeadHtml = '', navCount = 1) {
  const yt = articleYoutubeId(a);
  const embed = videoEmbed(settings, a) || (a.image ? `<div class="vt-theater-poster"><img src="${esc(a.image)}" alt="${esc(a.image_alt || a.image_caption || a.title)}"></div>` : '');
  return `<section class="vt-theater" data-video-feature data-article-id="${Number(a.id) || 0}"${yt ? ` data-youtube-id="${esc(yt)}"` : ''}>
      <div class="vt-theater-head"><div class="container wide">${pageHeadHtml}</div></div>
      <div class="vt-theater-stage">
        <div class="vt-theater-screen" data-vt-screen>${embed}</div>
        <div class="vt-theater-nav vt-theater-nav-side" data-vt-nav>
          <button type="button" class="vt-nav-btn vt-nav-side-btn vt-nav-prev" data-vt-prev aria-label="이전 영상"><span class="vt-nav-ico" aria-hidden="true">‹</span><span class="vt-nav-lbl">이전</span></button>
          <button type="button" class="vt-nav-btn vt-nav-side-btn vt-nav-next" data-vt-next aria-label="다음 영상"><span class="vt-nav-lbl">다음</span><span class="vt-nav-ico" aria-hidden="true">›</span></button>
        </div>
      </div>
      <div class="vt-theater-bar">
        <div class="container wide vt-theater-info">
          <div class="vt-theater-copy">
            <h2 class="vt-theater-title" data-vt-title><a href="/article/${a.id}">${esc(a.title)}</a></h2>
            <div class="vt-theater-meta" data-vt-meta>${listMeta(a)}</div>
          </div>
          <span class="vt-nav-count vt-nav-count-bar" data-vt-count aria-live="polite">1 / ${Number(navCount) || 1}</span>
        </div>
      </div>
    </section>`;
}

// v15.00: 영상판 롱폼(16:9) / 쇼츠(9:16) 분리 — 상단 탭([전체] · [롱폼 (16:9)] · [쇼츠 (9:16)] + 건수 배지).
//  · settings.video_page_mode === 'both'(기본) 일 때만 탭이 보이고 ?type=all|wide|shorts 로 거른다.
//  · 'wide'/'shorts' 모드에서는 탭 없이 그 비율 기사만 보여 준다(표시 방식은 reader 가 정해서 tab 으로 넘긴다).
function videoTabsHtml({ mode, tab, counts, basePath }) {
  if (mode !== 'both') return '';
  const n = (v) => Number(v) || 0;
  const items = [
    { key: 'all', label: '전체', count: n(counts.all), href: basePath },
    { key: 'wide', label: '롱폼 (16:9)', count: n(counts.wide), href: `${basePath}?type=wide` },
    { key: 'shorts', label: '쇼츠 (9:16)', count: n(counts.shorts), href: `${basePath}?type=shorts` },
  ];
  return `<nav class="vt-tabs" data-video-tabs aria-label="영상 구분">${items.map((t) => `<a class="vt-tab${tab === t.key ? ' is-active' : ''}" href="${esc(t.href)}" data-vt-tab="${t.key}"${tab === t.key ? ' aria-current="page"' : ''}>${esc(t.label)} <span class="vt-tab-count">${t.count}</span></a>`).join('')}</nav>`;
}

// 전체 탭 — 롱폼·쇼츠를 비율별 섹션으로 나눠 보여 줄 때의 섹션 머리글(제목 + 건수 + ?type= 전체보기 링크)
// v15.24: 전체 탭 하단의 페이지 번호(1 2 3 … 163)가 롱폼 탭(?type=wide&page=N)으로 이어져 2→1 하면 쇼츠가 사라지던 혼란 제거 —
//   섹션 머리글 오른쪽의 '롱폼 전체 보기 ›' · '쇼츠 전체 보기 ›' 단추로 각 탭의 전체 목록으로 안내한다.
function videoSectionHead({ key, title, count, href, moreLabel = '전체보기' }) {
  return `<header class="vt-sec-head" data-vt-section-head="${esc(key)}">
        <h2 class="vt-sec-title">${esc(title)}</h2>
        <span class="vt-sec-count">${Number(count) || 0}건</span>
        <a class="vt-sec-more" href="${esc(href)}">${esc(moreLabel)} ${ICON.chevron}</a>
      </header>`;
}

export function renderVideoListPage(p) {
  const { settings, categories, category = null, wideFeatured = null, wideArticles = [], shortsArticles = [],
    counts: rawCounts = null, total = 0, page = 1, totalPages = 1, wideTotalPages = null, shortsTotalPages = null, mode = 'both', tab = 'all',
    rankingList, sideSections = [], banners, tickerItems, lastEdited, viewer = null } = p;
  const label = category ? category.name : '영상';
  // 영상 카테고리(굿뉴스TV 등) 화면은 /category/{slug}, 카테고리 미지정이면 /videos 가 자기 주소다.
  const basePath = category ? `/category/${encodeURIComponent(category.slug)}` : '/videos';
  const counts = {
    all: Number(rawCounts && rawCounts.all) || 0,
    wide: Number(rawCounts && rawCounts.wide) || 0,
    shorts: Number(rawCounts && rawCounts.shorts) || 0,
  };
  if (!rawCounts) counts.all = Number(total) || 0;
  const isAll = tab === 'all';
  const showWide = tab === 'wide' || (isAll && counts.wide > 0);
  // v15.08: 전체 탭도 페이지 넘김 — 쇼츠 섹션은 첫 쪽(1페이지)에만 보이고, 2쪽부터는 롱폼 그리드만 이어진다.
  const showShorts = tab === 'shorts' || (isAll && page === 1 && counts.shorts > 0);
  const theater = videoTheaterMode(settings);
  // v15.24: 전체 탭은 페이지 넘김을 쓰지 않는다(롱폼·쇼츠 섹션 머리글의 '전체 보기 ›' 단추로 이동).
  //   롱폼·쇼츠 탭의 페이지 넘김은 각 탭의 ?type= 을 그대로 유지한다.
  const pagQuery = (mode === 'both' && (tab === 'wide' || tab === 'shorts')) ? { type: tab } : {};
  const qs = new URLSearchParams();
  if (mode === 'both' && tab !== 'all') qs.set('type', tab);
  if (page > 1) qs.set('page', String(page));
  const canonicalPath = `${basePath}${qs.toString() ? `?${qs.toString()}` : ''}`;
  const shownTotal = isAll ? counts.all : (tab === 'wide' ? counts.wide : counts.shorts);
  const descLabel = tab === 'wide' ? '롱폼 영상' : tab === 'shorts' ? '쇼츠 영상' : '영상 뉴스';
  const tabsHtml = videoTabsHtml({ mode, tab, counts, basePath });
  const pageHead = `<header class="page-head">
        <h1>${esc(label)}</h1>
        <p class="page-desc">총 <strong>${Number(shownTotal) || 0}</strong>건의 ${descLabel}</p>
      </header>${tabsHtml ? `\n      ${tabsHtml}` : ''}`;
  const emptyBox = `<div class="empty-box"><h3>아직 ${esc(label)}에 등록된 ${tab === 'wide' ? '롱폼 ' : tab === 'shorts' ? '쇼츠 ' : ''}영상이 없습니다.</h3><p>곧 새로운 소식을 전해드리겠습니다.</p></div>`;
  const emptyAll = isAll && !showWide && !showShorts;
  // v14.15: 시어터(B·D)에서는 카드도 제목 + 카테고리·날짜만(요약 줄 없음) 시원하게.
  // v15.00: 롱폼 카드는 16:9 가로(vt-card · data-video-card), 쇼츠 카드는 9:16 세로(vt-card-shorts · data-shorts-card)로 따로 그린다.
  const wideGrid = (gridCls = '', withSummary = true) => (wideArticles.length
    ? `<div class="vt-grid${gridCls ? ' ' + gridCls : ''}" data-vt-grid="wide">${wideArticles.map((a) => videoTemplateCard(a, { metaHtml: listMeta(a), summary: listSummary(a, settings, 90), showSummary: withSummary, shape: 'wide' })).join('')}</div>`
    : '');
  const shortsGrid = () => (shortsArticles.length
    ? `<div class="vt-grid vt-grid-shorts" data-vt-grid="shorts">${shortsArticles.map((a) => videoTemplateCard(a, { metaHtml: listMeta(a), shape: 'shorts' })).join('')}</div>`
    : '');
  const wideHead = videoSectionHead({ key: 'wide', title: '롱폼 (16:9)', count: counts.wide, href: `${basePath}?type=wide`, moreLabel: '롱폼 전체 보기' });
  const shortsHead = videoSectionHead({ key: 'shorts', title: '쇼츠 (9:16)', count: counts.shorts, href: `${basePath}?type=shorts`, moreLabel: '쇼츠 전체 보기' });
  const pager = pagination({ basePath, query: pagQuery, page, totalPages });
  // v15.26: 전체 탭 — 롱폼·쇼츠 섹션 각각의 독립 페이지 넘김.
  //   롱폼 그리드 바로 아래 1 2 3 … (→ ?type=wide&page=N) · 쇼츠 그리드 바로 아래 1 2 3 … (→ ?type=shorts&page=N).
  //   각 비율의 페이지 수가 2 이상일 때만 붙이고(한 쪽뿐이면 감춤), 섹션 머리글의 '롱폼/쇼츠 전체 보기 ›' 단추는 그대로 둔다.
  const widePagerTotal = Number(wideTotalPages) || (isAll ? totalPages : 1);
  const shortsPagerTotal = Number(shortsTotalPages) || Math.max(1, Math.ceil(counts.shorts / 12));
  const widePager = (isAll && widePagerTotal > 1)
    ? `<div class="vt-sec-pager" data-vt-pager="wide">${pagination({ basePath, query: { type: 'wide' }, page, totalPages: widePagerTotal })}</div>`
    : '';
  const shortsPager = (isAll && shortsPagerTotal > 1)
    ? `<div class="vt-sec-pager" data-vt-pager="shorts">${pagination({ basePath, query: { type: 'shorts' }, page: 1, totalPages: shortsPagerTotal })}</div>`
    : '';
  // 목록 본문 — 전체 탭이면 비율별 섹션(롱폼 → 쇼츠)으로 나눠 보여 주고, wide/shorts 탭이면 그 비율 기사만 + 페이지 넘김.
  // v15.26: 전체 탭은 섹션마다 제자리 페이지 넘김(widePager · shortsPager)을 쓰고, wide/shorts 탭은 기존 pager 그대로.
  const listBody = (theaterGridClass, withSummary) => (isAll
    ? `${showWide ? `${wideHead}
          ${wideGrid(theaterGridClass, withSummary)}${widePager}` : ''}
          ${showShorts ? `${shortsHead}
          ${shortsGrid()}${shortsPager}` : ''}
          ${emptyAll ? emptyBox : ''}`.trim()
    : tab === 'wide'
      ? `${wideGrid(theaterGridClass, withSummary)}${(wideArticles.length || wideFeatured) ? '' : emptyBox}${pager}`
      : `${shortsGrid()}${shortsArticles.length ? '' : emptyBox}${pager}`);
  const wideFeature = (showWide && wideFeatured) ? wideFeatured : null;
  const mainClass = `listing-page media-list-page video-list-page video-template-page${theater ? ' video-theater-page' : ''}`;
  const inner = theater
    // v14.15 B·D 타입 — 영화관 시어터 통판: 사이드바 없이 1단 전체 폭. 대표 스크린·그리드 모두 뷰포트 양옆 끝까지.
    // v15.00: 대표 시어터 스크린은 롱폼(16:9)만 쓴다 — 쇼츠 탭에서는 시어터 없이 세로 카드 그리드만.
    ? `<main id="main" class="${mainClass}">
    <div class="container wide vt-top">
      ${bannerSlot('top', banners, 'ad-top')}
    </div>
    ${wideFeature ? videoTheaterFeature(wideFeature, settings, pageHead, 1 + wideArticles.length) : `<div class="container wide vt-head-plain">${pageHead}</div>`}
    <div class="container wide vt-theater-body">
      ${listBody('vt-grid-theater', false)}
      ${bannerSlot('list_bottom', banners, 'ad-bottom')}
    </div>
  </main>`
    // v14.14 A·C 타입 — 기존 정돈된 영상 템플릿(콤팩트 대표 플레이어 + 3열 카드 + 우측 사이드바).
    : `<main id="main" class="${mainClass}">
    <div class="container">
      ${bannerSlot('top', banners, 'ad-top')}
      ${pageHead}
      ${wideFeature ? videoTemplateFeature(wideFeature, settings) : ''}
      <div class="listing-layout">
        <div class="listing-main">
          ${listBody('', true)}
        </div>
        ${sideRail(settings, banners, rankingList, sideSections)}
      </div>
      ${bannerSlot('list_bottom', banners, 'ad-bottom')}
    </div>
  </main>`;
  return listingFrame({
    settings, categories, banners, rankingList, tickerItems, lastEdited, activeSlug: category ? category.slug : '',
    head: {
      title: category ? `${category.name}` : '영상 뉴스',
      description: category
        ? sectionMetaDescription({ settings, category, parent: null, children: [] })
        : listMetaDescription({ settings, categories, kind: 'video' }),
      canonicalPath,
      og: { type: 'website' },
      noindex: Number(shownTotal) === 0 || page > totalPages || Number(page) > LIST_NOINDEX_PAGE,
    },
    bodyClass: `page-media page-media-video video-template${category ? ' has-video-category' : ''}${theater ? ' video-theater' : ''} video-mode-${mode} video-tab-${tab}`,
    inner,
    viewer,
  });
}

/* ---------------------------------- search ---------------------------------- */

export function renderSearchPage(p) {
  const { settings, categories, q, articles, total, page, totalPages, rankingList, sideSections = [], banners, tickerItems, lastEdited , viewer = null, pageLimitNotice = false, pageLimit = 0 } = p;
  const canonicalPath = q ? `/search?q=${encodeURIComponent(q)}` : '/search';
  // v15.25: 깊은 검색 페이지(page > 20) — 깔끔한 안내만 보여 준다(200 · noindex · 짧은 캐시). 1~20쪽 실제 사용자 검색은 기존 그대로.
  const inner = `<main id="main" class="listing-page search-page">
    <div class="container">
      ${bannerSlot('top', banners, 'ad-top')}
      <header class="page-head search-head">
        <h1>${q ? `‘${esc(q)}’ 검색 결과` : '기사 검색'}</h1>
        <form class="search-big" action="/search" method="get" role="search">
          <input type="search" name="q" value="${esc(q)}" placeholder="검색어를 입력하세요" aria-label="기사 검색" autofocus>
          <button type="submit" class="btn btn-brand">${ICON.search} 검색</button>
        </form>
        ${q && !pageLimitNotice ? `<p class="page-desc">총 <strong>${total}</strong>건의 기사가 검색되었습니다.</p>` : ''}
      </header>
      ${q ? (pageLimitNotice
        ? `<div class="empty-box"><h3>검색 결과는 ${Number(pageLimit) || 20}쪽까지만 볼 수 있습니다.</h3><p>검색어를 더 구체적으로 입력하시면 원하는 기사를 더 빠르게 찾을 수 있습니다.</p></div>`
        : `<div class="listing-layout">
        <div class="listing-main">
          ${articles.length ? listCards(articles, settings) : `<div class="empty-box"><h3>‘${esc(q)}’에 대한 검색 결과가 없습니다.</h3><p>다른 검색어로 다시 찾아보거나 <a href="/">메인으로</a> 이동해 주세요.</p></div>`}
          ${pagination({ basePath: '/search', query: { q }, page, totalPages })}
        </div>
        ${sideRail(settings, banners, rankingList, sideSections)}
      </div>
      ${bannerSlot('list_bottom', banners, 'ad-bottom')}`) : `<div class="empty-box"><h3>찾으시는 기사의 키워드를 입력해 주세요.</h3><p>제목·부제·본문·기자명을 기준으로 검색합니다.</p></div>`}
    </div>
  </main>`;
  return listingFrame({
    settings, categories, banners, rankingList, tickerItems, lastEdited,
    head: { title: q ? `'${q}' 검색 결과` : '기사 검색', description: q ? `${q} 검색 결과` : '기사 검색', canonicalPath, og: { type: 'website' }, noindex: true },
    bodyClass: 'page-search',
    inner,
    viewer,
  });
}

/* ---------------------------------- article ---------------------------------- */

function videoEmbed(settings, a) {
  const url = String(a.video_url || '');
  const ytId = articleYoutubeId(a);
  const safeUrl=/^https:\/\/[^\s<>"']+$/i.test(url)||/^\/uploads\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:mp4|webm)$/i.test(url);
  const isFile = safeUrl && /\.(mp4|webm|ogg)(\?|$)/i.test(url);
  if (!url && !ytId) return '';
  const shorts = a.video_orientation === 'shorts' || (!a.video_orientation && /\/shorts\//i.test(url));
  const cls = `video-embed${shorts ? ' is-shorts' : ''}`;
  const yt = ytId ? `https://www.youtube.com/embed/${ytId}` : (isFile ? '' : youtubeEmbed(url));
  if (yt) {
    return `<div class="${cls}"><iframe src="${esc(yt)}" title="${esc(a.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen loading="lazy"></iframe></div>`;
  }
  if (isFile) {
    // Relative /uploads/... paths stay relative so the page works on any host/port (local, staging, prod).
    return `<div class="${cls}"><video controls playsinline preload="metadata" src="${esc(url)}"></video></div>`;
  }
  if (!url || !safeUrl) return '';
  return `<div class="video-link-card"><a class="btn btn-brand" href="${esc(url)}" target="_blank" rel="noopener">${ICON.play} 영상 보기</a></div>`;
}

/* ---------------------------------- 네티즌 의견 (article comments) ---------------------------------- */

function commentItemHtml(c, { isAdmin = false, csrf = '', back = '', viewer = null } = {}) {
  const initial = esc(Array.from(String(c.author_name || 'ㅇ').trim() || 'ㅇ')[0]);
  // v14.55: 삭제 단추 — 관리자·본사는 모든 의견, 로그인 회원은 본인이 쓴 의견(user_id 일치)만
  const own = !!(viewer && c.user_id && Number(c.user_id) === Number(viewer.id));
  const canDelete = !!(csrf && (isAdmin || own));
  return `<li class="comment-item" data-comment-id="${Number(c.id) || 0}">
      <div class="cm-item-head">
        <span class="cm-avatar" aria-hidden="true">${initial}</span>
        <div class="cm-item-meta"><strong class="cm-author">${esc(c.author_name)}</strong>${own ? '<span class="cm-mine">내 의견</span>' : ''}<time datetime="${esc(c.created_at || '')}">${esc(fmtDateTime(c.created_at))}</time></div>
        ${canDelete ? `<form method="post" action="/comments/${Number(c.id) || 0}/delete" class="cm-del-form" data-confirm="이 의견을 삭제하시겠습니까?"><input type="hidden" name="_csrf" value="${esc(csrf)}"><input type="hidden" name="back" value="${esc(back)}"><button type="submit" class="cm-del-btn">삭제</button></form>` : ''}
      </div>
      <p class="cm-text">${esc(c.content).replace(/\n/g, '<br>')}</p>
    </li>`;
}

const CAPTCHA_REFRESH_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.3"></path><path d="M20 4v7h-7"></path></svg>';

/**
 * v5 ‘네티즌 의견’ 섹션 — 설정 article_comments_enabled !== '0'일 때 독자 응원 카드 아래에 표시.
 * 헤더(💬 네티즌 의견 + 총 N개 뱃지) · 연한 배경 작성 카드 · 둥근 textarea(0/300자) · 댓글 카드 목록.
 */
function renderCommentsSection({ article, comments = [], captcha, isAdmin = false, csrf = '', viewer = null }) {
  if (!captcha) return '';
  const back = `/article/${article.id}`;
  const items = comments.map((c) => commentItemHtml(c, { isAdmin, csrf, back, viewer })).join('\n      ');
  const member = !!(viewer && viewer.id);
  const memberName = member ? String(viewer.displayName || viewer.username || '회원') : '';
  return `<section class="comments-section" id="comments" data-comments data-article-id="${article.id}"${member ? ` data-member="1" data-viewer-name="${esc(memberName)}" data-csrf="${esc(viewer.token || '')}"` : ''}>
        <header class="comments-head">
          <h2 class="comments-title">네티즌 의견 <span class="comments-count" data-comment-count>총 <b>${comments.length}</b>개</span></h2>
        </header>
        ${member ? `<form class="comment-form" data-comment-form data-member-form novalidate>
          <div class="cm-form-row cm-member-row">
            <span class="cm-member-as"><strong>${esc(memberName)}</strong>님으로 의견 작성 <small>· 내 의견은 직접 삭제할 수 있습니다</small></span>
          </div>
          <input type="hidden" name="author_name" value="${esc(memberName)}">
          <input type="hidden" name="captcha_token" data-captcha-token value="${esc(captcha.token)}">
          <div class="cm-textarea-wrap">
            <textarea name="content" data-comment-content maxlength="300" rows="4" required placeholder="사이트 관리 규정에 어긋나는 의견글은 예고 없이 삭제될 수 있습니다."></textarea>
            <span class="cm-counter" data-comment-counter>0/300자</span>
          </div>
          <div class="cm-actions">
            <span class="cm-alert" data-comment-alert role="alert" hidden></span>
            <button type="submit" class="cm-submit">의견 등록</button>
          </div>
        </form>` : `<form class="comment-form" data-comment-form novalidate>
          <div class="cm-form-row">
            <label class="cm-field cm-name"><span class="cm-label">작성자명</span><input type="text" name="author_name" maxlength="20" minlength="2" required autocomplete="off" placeholder="이름 (2~20자)"></label>
            <div class="cm-field cm-captcha">
              <label class="cm-label" for="cmCaptchaAnswer">스팸방지 문자</label>
              <div class="captcha-row">
                <img class="captcha-img" data-captcha-img src="${esc(captcha.svgUrl)}" width="120" height="44" alt="스팸방지 그림 문자">
                <button type="button" class="captcha-refresh" data-captcha-refresh aria-label="스팸방지 문자 새로고침" title="다른 문자 보기">${CAPTCHA_REFRESH_ICON}</button>
                <input id="cmCaptchaAnswer" type="text" name="captcha_answer" data-captcha-answer maxlength="8" required autocomplete="off" placeholder="그림 문자 입력" aria-label="스팸방지 그림 문자 입력">
              </div>
            </div>
          </div>
          <input type="hidden" name="captcha_token" data-captcha-token value="${esc(captcha.token)}">
          <div class="cm-textarea-wrap">
            <textarea name="content" data-comment-content maxlength="300" rows="4" required placeholder="사이트 관리 규정에 어긋나는 의견글은 예고 없이 삭제될 수 있습니다."></textarea>
            <span class="cm-counter" data-comment-counter>0/300자</span>
          </div>
          <div class="cm-actions">
            <span class="cm-alert" data-comment-alert role="alert" hidden></span>
            <button type="submit" class="cm-submit">의견 등록</button>
          </div>
          <p class="cm-login-hint"><a href="/admin/login">로그인</a>하거나 <a href="/signup">회원가입</a> 후 의견을 남기면 본인 의견을 직접 삭제할 수 있습니다.</p>
        </form>`}
        <ul class="comment-list" data-comment-list>${items}</ul>
        <p class="cm-empty" data-comment-empty${comments.length ? ' hidden' : ''}>아직 등록된 의견이 없습니다. 첫 번째 의견을 남겨주세요.</p>
      </section>`;
}

// v14.22: 오피니언·칼럼·기자수첩·특별기고·기고 카테고리이거나 제목에 [칼럼]·[기자수첩]·[기고]·[동정]·[신년사]·[송년사]가 붙은 기사는
//        기사 상단 대표 사진을 왼쪽 정렬 200px(본문이 오른쪽으로 흐르는 방식)로 통일한다.
function isColumn200Article(a) {
  if (!a) return false;
  if (/\[(칼럼|기자수첩|기고|특별기고|동정|신년사|송년사)\]/.test(String(a.title || ''))) return true;
  const names = [a.category_name, a.parent_category_name, a.secondary_category_name].filter(Boolean).map((v) => String(v));
  if (names.some((n) => /(오피니언|칼럼|기자수첩|특별기고|기고)/.test(n))) return true;
  const slugs = [a.category_slug, a.parent_category_slug, a.secondary_category_slug].filter(Boolean).map((v) => String(v));
  return slugs.some((s) => /^(opinion|column|columns|reporter-note|reporter_note|contribution|contribution-|special-contribution|special_contribution)/.test(s));
}

// v14.84: 관리자 미리보기 바 — 출력대기(draft)·엠바고(embargo) 기사를 ‘독자에게 출력됐을 때 보이는 화면’ 그대로 미리 볼 때
//         화면 맨 위에 고정으로 얹는 슬림 관리자 바([출력대기 · 미리보기] 배지 · 수정 · 바로 출력 · 목록).
//         · 바로 출력은 기존 일괄 작업(/admin/articles/bulk · status:published)을 1건에 그대로 쓴다(관리자·본사 전용 가드 그대로).
//         · 미래 엠바고(해제 시각 전)는 서버 가드와 같은 규칙으로 바로 출력을 잠근다.
//         · 외부 독자는 이 화면에 닿을 수 없다(관리자 세션 전용 경로 · noindex,nofollow · 공개 /article/:id 는 404 그대로).
function previewAdminBarHtml({ article: a, preview }) {
  const pv = preview || {};
  const canQuick = pv.canPublish && pv.statusKey !== 'published';
  const quick = canQuick
    ? (pv.embargoBlocked
      ? `<span class="pv-btn pv-pub is-disabled" aria-disabled="true" title="엠바고 해제 시각 전에는 출력할 수 없습니다">바로 출력</span>`
      : `<form method="post" action="/admin/articles/bulk" class="pv-pub-form" onsubmit="return confirm('이 기사를 바로 출력하시겠습니까? 바로 공개됩니다.');"><input type="hidden" name="_csrf" value="${esc(pv.csrf || '')}"><input type="hidden" name="ids" value="${Number(a.id)}"><input type="hidden" name="back" value="${esc(pv.backUrl || '/admin/articles')}"><button type="submit" name="action" value="status:published" class="pv-btn pv-pub">바로 출력</button></form>`)
    : '';
  const note = pv.statusKey === 'published'
    ? '이미 출력된 기사입니다 · 실제 독자 화면과 같습니다'
    : (pv.statusKey === 'embargo'
      ? `공개 전(엠바고 예약${a.embargo_at ? ' · 해제 ' + fmtDateTime(a.embargo_at) : ''}) · 독자 화면에는 아직 보이지 않습니다`
      : '공개 전(출력대기) · 독자 화면에는 아직 보이지 않습니다');
  return `<div class="pv-bar is-${esc(pv.statusKey || 'draft')}" role="region" aria-label="미리보기 관리자 바">
  <style>
    body.is-preview { padding-top: 46px; }
    .pv-bar { position: fixed; top: 0; left: 0; right: 0; z-index: 9999; display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-height: 46px; padding: 6px 14px; background: linear-gradient(180deg, var(--brand-night, #0B142E) 0%, var(--brand-deep, #101E48) 100%); color: #fff; font-family: 'Noto Sans KR', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; font-size: 13px; line-height: 1.2; box-shadow: 0 6px 18px -10px rgba(0, 0, 0, .55); }
    .pv-badge { flex: none; display: inline-flex; align-items: center; padding: 4px 10px; border-radius: 999px; background: #f59e0b; color: #111827; font-size: 12px; font-weight: 800; white-space: nowrap; }
    .pv-bar.is-embargo .pv-badge { background: #fb923c; }
    .pv-bar.is-published .pv-badge { background: #34d399; color: #052e16; }
    .pv-note { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: rgba(255, 255, 255, .8); font-size: 12px; }
    .pv-spacer { flex: 1 1 auto; }
    .pv-btn { flex: none; display: inline-flex; align-items: center; justify-content: center; height: 32px; padding: 0 12px; border: 1px solid rgba(255, 255, 255, .35); border-radius: 9px; background: rgba(255, 255, 255, .1); color: #fff; font-family: inherit; font-size: 12.5px; font-weight: 700; line-height: 1; text-decoration: none; cursor: pointer; white-space: nowrap; }
    .pv-btn:hover { background: rgba(255, 255, 255, .2); }
    .pv-btn.pv-edit { background: #fff; border-color: #fff; color: var(--brand-dark, #101E48); }
    .pv-btn.pv-pub { background: #f97316; border-color: #f97316; color: #fff; }
    .pv-btn.pv-pub.is-disabled { opacity: .5; cursor: not-allowed; }
    .pv-pub-form { margin: 0; display: inline-flex; }
    @media (max-width: 640px) { body.is-preview { padding-top: 50px; } .pv-bar { gap: 6px; padding: 6px 10px; } .pv-note { display: none; } .pv-btn { height: 30px; padding: 0 10px; font-size: 12px; } }
  </style>
  <span class="pv-badge">${esc(pv.statusLabel || '미리보기')} · 미리보기</span>
  <span class="pv-note">${esc(note)}</span>
  <span class="pv-spacer"></span>
  <a class="pv-btn pv-edit" href="/admin/articles/${Number(a.id)}/edit">수정</a>
  ${quick}
  <a class="pv-btn pv-list" href="${esc(pv.backUrl || '/admin/articles')}">목록</a>
</div>`;
}

export function renderArticlePage(p) {
  const pv = p && p.preview ? p.preview : null; // v14.84: 관리자 미리보기(출력대기·엠바고) 바
  const { settings, categories, article: a, related, rankingList, sideSections = [], banners, tickerItems, lastEdited, comments = null, captcha = null, viewerIsAdmin = false, viewerCsrf = '' , viewer = null } = p;
  const siteUrl = siteUrlOf(settings);
  const canonicalPath = `/article/${a.id}`;
  const abs = absUrl(settings, canonicalPath);
  const publishedTime = a.effective_at || a.published_at || a.created_at;
  const greetingBox=a.body_layout==='greeting_box';
  // v14.47/14.52: 기사 본문 정렬 4종 — 기본 양쪽(justify) · 왼쪽(left) · 가운데(center) · 오른쪽(right)
  const alignRaw=String(a.body_align||'').trim().toLowerCase();
  const bodyAlignCls=alignRaw==='left'?' align-left':alignRaw==='center'?' align-center':alignRaw==='right'?' align-right':'';
  const alignLeft=bodyAlignCls!=='';
  // v14.52: 대표 이미지 배치(왼쪽/가운데/오른쪽) · 크기 프리셋(160~600px · 전체 100%)
  const imgAlignRaw=String(a.image_align||'').trim().toLowerCase();
  const imgAlign=['left','center','right'].includes(imgAlignRaw)?imgAlignRaw:'';
  const imgWidthRaw=Number(a.image_width||0);
  const imgWidth=[160,200,320,450,550,600,100].includes(imgWidthRaw)?imgWidthRaw:0;
  const imgPreset=!!(imgAlign||imgWidth);
  const imgPresetCls=`${imgAlign?` art-img-${imgAlign}`:''}${imgWidth===100?' art-img-full':imgWidth?' art-img-fixed':''}`;
  const imgPresetStyle=imgWidth&&imgWidth!==100?` style="width:${imgWidth}px"`:'';
  const usePrefix = !greetingBox && (a.body_prefix==null?settings.use_name_prefix!=='0':Number(a.body_prefix)===1);
  // v14.14: 본문에 섞인 <iframe> 태그(옛 굿뉴스365 영상 기사)는 본문 글자로 내보내지 않는다 —
  //        유튜브 영상은 위의 videoEmbed(articleYoutubeId)가 안전한 임베드로 재생한다.
  const videoHtml = videoEmbed(settings,a);
  let rawBody = greetingBox ? String(a.body || '') : String(a.body || '').replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '').replace(/<iframe\b[^>]*\/?>/gi, '').trim();
  // v14.48: 본문 앞 [제호] 말머리 뒤 공백을 정확히 1칸으로, 줄 안의 연속 공백도 1칸으로(저장 안 된 옛 기사도 렌더 시 정리)
  rawBody = normalizeArticleBody(rawBody).trim();
  // v15.07: 본문 첫머리 옛 첨부 괄호 파일명 잔여물([80-20230420092804.jpg]) 제거 — 렌더 사본만
  rawBody = stripLegacyAttachmentMarks(rawBody).trim();
  const representativeImage=a.image||firstBodyImage(rawBody);
  // Keep stored article untouched; render the representative photo once, after the text if video exists.
  // v14.98: 대표 사진과 같은 사진이 본문 인라인 figure 로 들어 있으면 figure 통째로 숨긴다(중복 방지)
  if((videoHtml||isColumn200Article(a)||imgPreset)&&representativeImage&&!greetingBox)rawBody=rawBody.replace(/<figure\b[^>]*>[\s\S]*?<\/figure>|<img\b[^>]*>/gi,tag=>firstBodyImage(tag)===representativeImage?'':tag).trim();
  // v15.07: 본문 끝 '※ 사진 더보기: https://media.onjo.kr/…webp …' 생 URL 자동 사진 복원 (렌더 사본만 · DB 원문 불변 · 대표사진·중복 URL 제외)
  rawBody = expandPhotoMoreLinks(rawBody, { alt: a.title, representativeImage });
  const canonicalPrefix=`[${String(settings.site_name||'').trim()}]`;
  // A stored canonical prefix and an auto-added prefix use the same inline presentation.
  // Only the render copy is changed; original text and all later paragraph boundaries stay intact.
  let prefixHtml = '';
  const hasStoredPrefix = !greetingBox && canonicalPrefix !== '[]' && rawBody.startsWith(canonicalPrefix);
  if (hasStoredPrefix) {
    const remaining = rawBody.slice(canonicalPrefix.length).trimStart();
    if (remaining) { rawBody = remaining; prefixHtml = esc(canonicalPrefix); }
  } else if (usePrefix && canonicalPrefix !== '[]') {
    prefixHtml = esc(canonicalPrefix);
  }
  const bodyHtml = bodyToHtml(rawBody, prefixHtml);
  const midBanner = greetingBox?bodyHtml:spliceMidBanner(bodyHtml, bannerSlot('article_mid', banners, 'ad-mid'));
  const caption = composeCaption(a.image_caption, a.image_credit);
  // v14.22: 칼럼·기자수첩·기고·동정·신년사·송년사 기사 대표 사진은 왼쪽 200px 정렬로 통일
  const col200 = isColumn200Article(a);
  const imageLayout = ['left_200','left_420'].includes(a.image_layout) ? a.image_layout : (col200 ? 'left_200' : '');
  const portraitLeft = representativeImage && !!imageLayout;
  const imgInsideBody = portraitLeft || imgPreset;
  const picture = representativeImage && (videoHtml||col200||imgPreset||firstBodyImage(rawBody)!==representativeImage) ? `<figure class="art-figure${portraitLeft ? (imageLayout==='left_200'?' art-portrait':' art-poster') : ''}${imgPreset ? ` art-custom${imgPresetCls}` : ''}"${imgPreset ? imgPresetStyle : ''}>
            <img src="${esc(representativeImage)}" alt="${esc(a.image_alt || a.image_caption || a.title)}" ${portraitLeft ? (imageLayout==='left_200'?'width="200"':'width="420"') : ''} fetchpriority="high" decoding="async">
            ${caption ? `<figcaption>${esc(caption)}</figcaption>` : ''}
          </figure>` : '';
  // ✨ AI 핵심 한 줄 요약 — shown at the top of the body when enabled in admin settings and present on the article.
  // (2~3 lines are still rendered as neat bullet rows if a longer summary was entered.)
  const aiLines = settings.show_ai_summary === '1' ? parseAiSummary(a.ai_summary, 3) : [];
  const aiSummaryHtml = aiLines.length ? `<aside class="ai-summary${aiLines.length === 1 ? ' is-single' : ''}" aria-label="AI 핵심 한 줄 요약">
            <div class="ai-summary-head">
              <span class="ai-summary-icon" aria-hidden="true">✨</span>
              <strong class="ai-summary-title">AI 핵심 한 줄 요약</strong>
              <span class="ai-summary-note">한 줄로 읽는 오늘의 핵심</span>
            </div>
            <ul class="ai-summary-list">${aiLines.map((line) => `
              <li><span class="ai-summary-dot" aria-hidden="true"></span><span>${esc(line)}</span></li>`).join('')}
            </ul>
          </aside>
          ` : '';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: truncate(a.title, 110),
    description: truncate(a.subtitle || bodyPlainText(rawBody), 200),
    ...((a.image||firstBodyImage(rawBody)) ? { image: [absUrl(settings, a.image||firstBodyImage(rawBody))] } : {}),
    datePublished: new Date(publishedTime).toISOString(),
    dateModified: new Date(a.updated_at || publishedTime).toISOString(),
    articleSection: a.category_name || '',
    ...(a.reporter ? { author: { '@type': 'Person', name: reporterLabel(a.reporter) } } : { author: { '@type': 'Organization', name: settings.site_name } }),
    publisher: {
      '@type': 'NewsMediaOrganization',
      name: settings.site_name,
      ...(settings.logo_url ? { logo: { '@type': 'ImageObject', url: absUrl(settings, settings.logo_url) } } : {}),
    },
    mainEntityOfPage: { '@type': 'WebPage', '@id': abs },
    inLanguage: 'ko',
    ...(a.views != null ? {} : {}),
  };

  const head = renderHead({
    settings,
    title: pv ? `[미리보기] ${a.title}` : a.title,
    description: a.subtitle || truncate(bodyPlainText(rawBody), 160),
    canonicalPath,
    og: {
      type: 'article',
      // v14.66: og:title 상한 — 부제 첫 줄 최대 40자 · 전체 최대 110자(긴 이관 부제로 수백 자가 되지 않게). 상세 화면 <p class="art-sub"> 부제 원문은 그대로.
      title: articleOgTitle(a.title, a.subtitle),
      image: a.image || firstBodyImage(rawBody) || settings.og_image || '',
      imageAlt: a.image_alt || a.image_caption || a.title,
      publishedTime: new Date(publishedTime).toISOString(),
      modifiedTime: new Date(a.updated_at || publishedTime).toISOString(),
      section: a.category_name || '',
      author: reporterLabel(a.reporter) || settings.site_name,
    },
    jsonLd: pv ? [] : [jsonLd],
    ...(pv ? { noindex: true, nofollow: true, noCanonical: true } : {}),
  });
  // v5: 기사 하단 순서 — ①본문 아래 구분선 안쪽 오른쪽 기자 전체기사 링크 ②구분선 아래 컬러 원형 SNS 공유·인쇄 줄
  //     ③얇은 구분선 + 기사별 카피라이트 ④관련기사(관리자가 직접 붙인 related_ids 가 있을 때만 · 없으면 숨김) [v14.52] ⑤네티즌 의견 ⑥독자 응원(후원) 카드(v14.32: 의견 아래로 내림)
  const copyrightYear = new Date(Date.now() + 9 * 3600 * 1000).getUTCFullYear();
  const copyrightText = `Copyright © ${copyrightYear} ${settings.site_name || ''}. All rights reserved. 무단 전재 및 재배포 금지`;
  // v14.33: 기자 이름은 공통 헬퍼(reporterLabel)로 — 앞쪽 '/' 제거 + '기자' 자동 붙임(부서·팀명 제외)
  const reporterName = reporterLabel(a.reporter || '');
  const reporterLink = a.reporter && reporterName
    ? `<div class="art-byline-end"><a class="reporter-all" href="/search?q=${encodeURIComponent(cleanReporterName(a.reporter))}">${esc(reporterName)}의 전체기사 보기${ICON.chevron}</a></div>`
    : '';
  const relatedHtml = related && related.length ? `<section class="related-section" aria-label="관련기사">
            <header class="related-head"><h2>관련기사</h2></header>
            <ul class="related-list">${related.map((r) => `<li class="related-li"><a href="/article/${r.id}"><span class="rel-arrow" aria-hidden="true">↳</span><span class="rel-title">${esc(r.title)}</span></a></li>`).join('')}</ul>
          </section>` : '';

  // v14.20: 기사 상세 스크롤 고정 제목 바 — 본문을 내려 기사 제목이 화면 위로 벗어나면 메뉴 줄 바로 아래에 펼쳐진다.
  //         왼쪽 언론사 로고(누르면 메인 /) + 현재 기사 제목 (표시·위치 계산은 app.js).
  const stickyBar = `<div class="art-sticky-bar" data-art-sticky aria-hidden="true">
      <div class="container art-sticky-in">
        <a class="art-sticky-logo" href="/" aria-label="${esc(settings.site_name || '메인')} 메인으로">${logoHtml(settings)}</a>
        <span class="art-sticky-sep" aria-hidden="true"></span>
        <span class="art-sticky-title">${esc(a.title)}</span>
      </div>
    </div>`;
  const body = `${pv ? previewAdminBarHtml({ article: a, preview: pv }) : ''}<main id="main" class="article-page">
    ${stickyBar}
    <div class="container">
      ${bannerSlot('top', banners, 'ad-top')}
      <div class="article-layout">
        <article class="article article-main" itemscope itemtype="https://schema.org/NewsArticle">
          <nav class="breadcrumb" aria-label="위치">
            <a href="/">홈</a>${a.parent_category_slug ? `<span>${ICON.chevron}</span><a href="${categoryHref(settings, a.parent_category_slug)}">${esc(a.parent_category_name)}</a>` : ''}${a.category_name ? `<span>${ICON.chevron}</span><a href="${categoryHref(settings, a.category_slug)}">${esc(a.category_name)}</a>` : ''}
          </nav>
          <header class="art-head">
            <div class="art-tags">${categoryChip(a, { cls: 'chip-lg', settings })}${typeBadge(a)}</div>
            <h1 class="art-title" itemprop="headline">${esc(a.title)}</h1>
            ${a.subtitle ? `<p class="art-sub" itemprop="description">${esc(a.subtitle).replace(/\r?\n/g,'<br>')}</p>` : ''}
            <div class="art-meta">
              ${a.reporter && reporterName ? `<span class="art-reporter"><strong>${esc(reporterName)}</strong></span>` : ''}
              <span class="art-times"><span>입력 ${esc(fmtDateTime(publishedTime))}</span></span>
            </div>
          </header>
          <div class="art-tools">
            <div class="art-toolbar">
              <div class="art-share">${shareButtons({ url: abs || canonicalPath, title: a.title, includePrint: false })}</div>
              <div class="art-utils">
                <div class="art-fontsize" role="group" aria-label="본문 글자 크기">
                  <button class="art-util art-fs" type="button" data-font-dec aria-label="글자 크기 줄이기" title="글자 크기 줄이기">가<span aria-hidden="true">−</span></button>
                  <button class="art-util art-fs" type="button" data-font-inc aria-label="글자 크기 키우기" title="글자 크기 키우기">가<span aria-hidden="true">+</span></button>
                </div>
                <button class="art-util art-print" type="button" data-print aria-label="기사 인쇄">${ICON.print}<span>인쇄</span></button>
              </div>
            </div>
          </div>
          ${videoHtml}
          ${videoHtml || imgInsideBody ? '' : picture}
          ${aiSummaryHtml}<div class="art-body${greetingBox?' art-greeting':''}${bodyAlignCls}" itemprop="articleBody">
            ${!videoHtml && imgInsideBody ? picture : ''}${midBanner || '<p class="empty-body">본문이 비어 있습니다.</p>'}
          </div>
          ${videoHtml&&picture?`<div class="art-post-video-photo">${picture}</div>`:''}
          <div class="art-ending">
            ${reporterLink}
            <div class="art-share-row">${shareButtons({ url: abs || canonicalPath, title: a.title, cls: 'share-bottom' })}</div>
          </div>
          <p class="copyright-line">${esc(copyrightText)}</p>
          ${relatedHtml}
          ${comments ? renderCommentsSection({ article: a, comments, captcha, isAdmin: viewerIsAdmin, csrf: viewerCsrf, viewer }) : ''}
          ${donationCard(settings)}
          ${bannerSlot('article_bottom', banners, 'ad-bottom')}
        </article>
        <aside class="article-side">
          <section class="side-box rank-box">
            <header class="side-box-head"><h3>많이 본 뉴스</h3></header>
            ${rankList(rankingList, { limit: 7 })}
          </section>
          ${reportCtaBox(settings)}
          ${sideCatSections(sideSections)}
        </aside>
      </div>
    </div>
  </main>`;

  return renderDocument({
    settings, categories, activeSlug: a.category_slug || '', tickerItems, banners, lastEdited, head, body, bodyClass: pv ? 'page-article is-preview' : 'page-article', viewer, articleId: a.id,
  });
}

/* ---------------------------------- report form ---------------------------------- */

export function renderReportPage({ settings, categories, banners, tickerItems, lastEdited, viewer = null, done = null, error = '', values = {} }) {
  const v = { name: '', contact: '', email: '', title: '', body: '', ...values };
  const inner = `<main id="main" class="report-page">
    <div class="container">
      ${bannerSlot('top', banners, 'ad-top')}
      <header class="page-head">
        <h1>기사 제보</h1>
        <p class="page-desc">${esc(settings.site_name)} 취재진에게 소중한 제보를 보내주세요. 제보자의 신원과 내용은 철저히 보호됩니다.</p>
      </header>
      <div class="report-layout">
        <div class="report-main">
          ${done ? `<section class="report-done">
            <span class="done-icon">✓</span>
            <h2>제보가 접수되었습니다</h2>
            <p>접수번호 <strong>#${done}</strong>. 남겨주신 연락처로 취재진이 확인 후 연락드리겠습니다. 감사합니다.</p>
            <div class="done-actions"><a class="btn btn-brand" href="/">메인으로</a><a class="btn btn-outline" href="/report">새 제보 작성</a></div>
          </section>` : `<form class="report-form" method="post" action="/report" novalidate>
            ${error ? `<div class="alert alert-err">${esc(error)}</div>` : ''}
            <div class="form-row two">
              <label class="field"><span>이름 <em>(선택)</em></span><input type="text" name="name" value="${esc(v.name)}" maxlength="40" placeholder="익명 가능"></label>
              <label class="field"><span>연락처 <em>(필수)</em></span><input type="text" name="contact" value="${esc(v.contact)}" maxlength="60" required placeholder="전화번호 또는 이메일"></label>
            </div>
            <label class="field"><span>이메일 <em>(선택)</em></span><input type="email" name="email" value="${esc(v.email)}" maxlength="80" placeholder="답변 받으실 이메일"></label>
            <label class="field"><span>제보 제목 <em>(선택)</em></span><input type="text" name="title" value="${esc(v.title)}" maxlength="100" placeholder="한 줄로 요약해 주세요"></label>
            <label class="field"><span>제보 내용 <em>(필수)</em></span><textarea name="body" rows="10" required maxlength="5000" placeholder="언제, 어디서, 어떤 일이 있었는지 구체적으로 적어주세요.">${esc(v.body)}</textarea></label>
            <label class="field hp-field" aria-hidden="true"><span>웹사이트</span><input type="text" name="website" tabindex="-1" autocomplete="off"></label>
            <label class="check-field"><input type="checkbox" name="consent" value="1" required><span>개인정보 수집·이용에 동의합니다. (수집 항목: 이름, 연락처, 이메일 / 목적: 제보 확인 및 취재 연락 / 보유 기간: 처리 완료 후 3개월)</span></label>
            <div class="form-actions"><button type="submit" class="btn btn-brand btn-lg">${ICON.pen} 제보 보내기</button></div>
          </form>`}
        </div>
        <aside class="report-side">
          <section class="side-box">
            <header class="side-box-head"><h3>제보 안내</h3></header>
            <ul class="guide-list">
              <li><strong>사실 확인</strong>제보 내용은 취재를 통해 사실 관계를 확인한 뒤 기사화합니다.</li>
              <li><strong>신원 보호</strong>제보자의 신원은 동의 없이 외부에 공개하지 않습니다.</li>
              <li><strong>긴급 제보</strong>${settings.phone ? `전화 <a href="tel:${esc(settings.phone.replace(/[^0-9+]/g, ''))}">${esc(settings.phone)}</a>` : '전화 제보도 받고 있습니다.'}</li>
              <li><strong>이메일 제보</strong>${settings.email ? `<a href="mailto:${esc(settings.email)}">${esc(settings.email)}</a>` : '이메일로도 제보하실 수 있습니다.'}</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  </main>`;
  const head = renderHead({
    settings, title: '기사 제보', description: `${settings.site_name} 기사 제보 안내`,
    canonicalPath: '/report', og: { type: 'website' },
  });
  return renderDocument({ settings, categories, activeSlug: '', tickerItems, banners, lastEdited, head, body: inner, bodyClass: 'page-report', viewer });
}

/* ---------------------------------- policy pages ---------------------------------- */

// v14.16: 매체 안내(소개·법적 안내) 공통 왼쪽 세로 탭 메뉴 — /about · /location · 약관·정책 9종을 한 묶음으로 오간다.
export const POLICY_NAV = [
  { kind: 'about', href: '/about', label: '매체소개' },
  { kind: 'location', href: '/location', label: '찾아오시는 길' },
  { kind: 'terms', href: '/terms', label: '이용약관' },
  { kind: 'privacy', href: '/privacy', label: '개인정보처리방침' },
  { kind: 'youth', href: '/youth', label: '청소년보호정책' },
  { kind: 'ombudsman', href: '/ombudsman', label: '고충처리인' },
  { kind: 'ethics', href: '/ethics', label: '윤리강령' },
  { kind: 'copyright', href: '/copyright', label: '저작권보호정책' },
  { kind: 'email-policy', href: '/email-policy', label: '이메일무단수집거부' },
];

function policyNavHtml(activeKind) {
  return `<nav class="policy-nav" aria-label="매체 안내">${POLICY_NAV.map((p) => `<a class="policy-nav-item${p.kind === activeKind ? ' is-active' : ''}" href="${p.href}"${p.kind === activeKind ? ' aria-current="page"' : ''}>${esc(p.label)}</a>`).join('')}</nav>`;
}

function policyShell({ title, descHtml = '', activeKind = '', bodyHtml = '', extraClass = '' }) {
  return `<main id="main" class="policy-page${extraClass ? ' ' + extraClass : ''}">
    <div class="container">
      <header class="page-head">
        <h1>${esc(title)}</h1>
        ${descHtml ? `<p class="page-desc">${descHtml}</p>` : ''}
      </header>
      <div class="policy-layout">
        <aside class="policy-side">${policyNavHtml(activeKind)}</aside>
        <div class="policy-body">${bodyHtml}</div>
      </div>
    </div>
  </main>`;
}

function koreanParticle(word, withBatchim, withoutBatchim) {
  const s = String(word || '').trim();
  if (!s) return '';
  return josa(s, `${withBatchim}/${withoutBatchim}`);
}

/** Auto-generated media introduction used when the manager leaves `about_text` empty. */
export function defaultAboutText(settings) {
  const name = settings.site_name || '본 매체';
  const addr = String(settings.address || '').trim();
  const region = addr ? addr.split(/[\s,]+/)[0] : '';
  const place = region ? koreanParticle(region, '을', '를') : '지역을';
  const lines = [];
  const nameIs = koreanParticle(name, '은', '는');
  lines.push(`${nameIs} ${place} 무대로 지역의 오늘을 가장 가까이에서 기록하는 인터넷신문입니다. 시민의 일상에서 시작되는 작은 소식부터 행정·의회·경제·문화·교육 현장의 주요 현안까지, 취재진이 직접 발로 뛰며 정확하고 신속하게 전합니다.`);
  if (settings.tagline) lines.push(`‘${settings.tagline}’이라는 한 줄 소개처럼, ${nameIs} 사실에 근거한 보도와 공정한 시각으로 독자 여러분과 함께하겠습니다.`);
  lines.push(`어떤 권력이나 이해관계에도 휘둘리지 않는 독립적인 보도를 원칙으로 하며, 오류가 확인되면 지체 없이 바로잡습니다. 독자의 제보와 의견은 언제나 열려 있습니다.${settings.publisher ? ` ${nameIs} ${settings.publisher} 발행인이 이끄는 지역 언론입니다.` : ''}`);
  return lines.join('\n');
}

function contactLinkHtml(value) {
  const c = String(value || '').trim();
  if (!c) return '';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)) return `<a href="mailto:${esc(c)}">${esc(c)}</a>`;
  if (/^[0-9+\-()\s]{7,}$/.test(c)) return `<a href="tel:${esc(c.replace(/[^0-9+]/g, ''))}">${esc(c)}</a>`;
  return esc(c);
}

function ombudsmanInfo(settings) {
  const raw = String(settings.ombudsman || '').trim();
  let name = ''; let contact = ''; let note = '';
  if (raw) {
    const m = /^(.*?)\s*[<(（]\s*([^)>）]+?)\s*[)>）]\s*$/.exec(raw);
    if (m && m[1].trim()) { name = m[1].trim(); contact = m[2].trim(); } else { name = raw; }
  }
  if (!name && settings.editor) { name = settings.editor; note = '편집인 겸임'; }
  if (!contact) contact = settings.email || '';
  return { name, contact, note };
}

/** v14.16 /about 핵심 가치 3가지 — 설정 `about_values`(한 줄에 `제목|설명`) 또는 기본값. */
function aboutValuesOf(settings) {
  const raw = String(settings.about_values || '').trim();
  const out = [];
  if (raw) {
    for (const line of raw.split(/\n+/)) {
      const s = line.trim();
      if (!s) continue;
      const m = /^([^|｜:：]+)[|｜:：]\s*(.+)$/.exec(s);
      if (m && m[1].trim()) out.push({ title: m[1].trim(), desc: m[2].trim() });
      else out.push({ title: s, desc: '' });
      if (out.length >= 3) break;
    }
  }
  if (out.length) return out;
  return [
    { title: '정확한 보도', desc: '충분한 취재와 사실 확인을 거쳐 정확하게 전합니다.' },
    { title: '공정한 시각', desc: '사실과 의견을 구분하고 당사자의 목소리를 함께 담습니다.' },
    { title: '지역과 함께', desc: '지역의 현장을 직접 취재해 가장 가까이에서 기록합니다.' },
  ];
}

/** v14.16 /about 본문 — ①슬로건+핵심 가치 3카드 ②발행인 사진+창간 인사말 ③등록 정보 2열 그리드 ④취재·편집 원칙·고충 창구 */
function aboutBodyHtml(settings) {
  const name = settings.site_name || '본 매체';
  const rawAbout = String(settings.about_text || '').trim();
  const aboutText = rawAbout || defaultAboutText(settings);
  const aboutParas = aboutText.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const om = ombudsmanInfo(settings);
  const telHref = settings.phone ? `tel:${esc(settings.phone.replace(/[^0-9+]/g, ''))}` : '';
  const mailHref = settings.email ? `mailto:${esc(settings.email)}` : '';
  const altHref = settings.email_alt ? `mailto:${esc(settings.email_alt)}` : '';
  const row = (k, v) => (String(v || '').trim() ? [k, esc(String(v).trim())] : null);
  const linkRow = (k, href, label) => (href ? [k, `<a href="${href}">${esc(label)}</a>`] : null);
  const shortRows = [
    row('제호', name),
    row('영문 제호', settings.site_name_en),
    row('등록번호', settings.reg_number),
    row('등록일', settings.reg_date),
    row('발행인', settings.publisher),
    row('편집인', settings.editor),
    row('청소년보호책임자', settings.youth_protector),
    row('고충처리인', settings.ombudsman || om.name),
    row('사업자등록번호', settings.business_number),
    linkRow('전화', telHref, settings.phone),
    row('팩스', settings.fax),
    linkRow('이메일', mailHref, settings.email),
    linkRow('제보·취재 이메일', altHref, settings.email_alt),
    row('도메인', settings.domain),
  ].filter(Boolean);
  const wideRows = [
    row('주소', settings.address),
    row(String(settings.address_branch_label || '').trim() || '본부', settings.address_branch),
  ].filter(Boolean);
  const infoHtml = (shortRows.length || wideRows.length)
    ? `<dl class="about-info">${shortRows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}${wideRows.map(([k, v]) => `<div class="ai-wide"><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>`
    : '<p>등록 정보는 관리자 설정에서 입력할 수 있습니다.</p>';
  const values = aboutValuesOf(settings);
  const tagline = String(settings.tagline || '').trim();
  const photo = String(settings.publisher_photo_url || '').trim();
  return `
    <section class="about-hero">
      ${tagline ? `<p class="about-slogan">${esc(tagline)}</p>` : ''}
      <div class="about-values">
        ${values.map((v, i) => `<article class="about-value"><span class="about-value-num">0${i + 1}</span><h3>${esc(v.title)}</h3><p>${esc(v.desc)}</p></article>`).join('')}
      </div>
    </section>
    <section class="about-intro">
      <h2>신문사 소개</h2>
      <div class="about-greeting${photo ? ' has-photo' : ''}">
        ${photo ? `<figure class="about-publisher"><img src="${esc(photo)}" alt="${esc(settings.publisher || name)} 발행인" loading="lazy"></figure>` : ''}
        <div class="about-greeting-body">${aboutParas.map((t) => `<p>${esc(t)}</p>`).join('')}${settings.publisher ? `<p class="about-sign">${esc(name)} ${esc(settings.publisher)} 발행인</p>` : ''}</div>
      </div>
    </section>
    <section class="about-reg">
      <h2>등록 정보</h2>
      ${infoHtml}
    </section>
    <section class="about-principles">
      <h2>취재·편집 원칙 및 고충·정정보도 창구</h2>
      <p>${esc(josa(name, '은/는'))} 사실 확인과 공정성, 편집의 독립성을 원칙으로 지역의 현안을 취재·보도합니다. 보도에 오류가 확인되면 지체 없이 바로잡으며, 독자와 기사로 인한 피해에 대한 고충 및 정정·반론 청구는 고충처리인을 통해 처리합니다.</p>
      <div class="policy-cta"><a class="btn btn-outline btn-sm" href="/ethics">언론윤리강령</a><a class="btn btn-outline btn-sm" href="/ombudsman">고충처리인 안내</a><a class="btn btn-brand btn-sm" href="/report">기사 제보</a></div>
    </section>`;
}

/** v14.16 /location 찾아오시는 길 — 본사·본부 주소 카드, 전화·팩스·이메일, 지도 링크. */
function locationBodyHtml(settings) {
  const name = settings.site_name || '본 매체';
  const addr = String(settings.address || '').trim();
  const branch = String(settings.address_branch || '').trim();
  const branchLabel = String(settings.address_branch_label || '').trim() || '본부';
  const mapUrl = /^https?:\/\//i.test(String(settings.map_url || '').trim()) ? String(settings.map_url).trim() : '';
  const telHref = settings.phone ? `tel:${esc(settings.phone.replace(/[^0-9+]/g, ''))}` : '';
  const mailHref = settings.email ? `mailto:${esc(settings.email)}` : '';
  const altHref = settings.email_alt ? `mailto:${esc(settings.email_alt)}` : '';
  const mapLinks = (query) => `<div class="loc-map-links">
        <a class="btn btn-outline btn-sm" href="https://map.search.naver.com/search.naver?query=${encodeURIComponent(query)}" target="_blank" rel="noopener noreferrer">네이버 지도</a>
        <a class="btn btn-outline btn-sm" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}" target="_blank" rel="noopener noreferrer">구글 지도</a>
        ${mapUrl ? `<a class="btn btn-brand btn-sm" href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer">지도 링크</a>` : ''}
      </div>`;
  const cards = [];
  if (addr) cards.push(`<article class="loc-card" data-loc="hq">
        <span class="loc-badge">본사</span>
        <h2>${esc(name)} 본사</h2>
        <p class="loc-addr">${esc(addr)}</p>
        ${mapLinks(addr)}
      </article>`);
  if (branch) cards.push(`<article class="loc-card" data-loc="branch">
        <span class="loc-badge">${esc(branchLabel)}</span>
        <h2>${esc(name)} ${esc(branchLabel)}</h2>
        <p class="loc-addr">${esc(branch)}</p>
        ${mapLinks(branch)}
      </article>`);
  const info = [
    telHref ? `<div><dt>대표전화</dt><dd><a href="${telHref}">${esc(settings.phone)}</a></dd></div>` : '',
    String(settings.fax || '').trim() ? `<div><dt>팩스</dt><dd>${esc(settings.fax)}</dd></div>` : '',
    mailHref ? `<div><dt>이메일</dt><dd><a href="${mailHref}">${esc(settings.email)}</a></dd></div>` : '',
    altHref ? `<div><dt>제보·취재 이메일</dt><dd><a href="${altHref}">${esc(settings.email_alt)}</a></dd></div>` : '',
  ].filter(Boolean);
  return `
    <section class="loc-section">
      ${cards.length ? `<div class="loc-cards">${cards.join('')}</div>` : '<p>주소 정보는 관리자 설정에서 입력할 수 있습니다.</p>'}
    </section>
    ${info.length ? `<section class="loc-contact" id="contact"><h2>연락처</h2><dl class="loc-info">${info.join('')}</dl></section>` : ''}
    <section class="loc-note">
      <div class="policy-cta"><a class="btn btn-brand btn-sm" href="/report">기사 제보</a><a class="btn btn-outline btn-sm" href="/about">매체소개</a></div>
    </section>`;
}

export function renderPolicyPage({ settings, categories, banners, tickerItems, lastEdited, viewer = null, kind }) {
  const name = settings.site_name || '본 매체';
  // v14.20: 약관·정책 페이지에는 주소를 넣지 않는다(주소는 매체소개 /about · 찾아오시는 길 /location · 푸터에만).
  const contact = [settings.email ? `이메일 ${settings.email}` : '', settings.phone ? `전화 ${settings.phone}` : ''].filter(Boolean).join(', ') || '문의처는 관리자 설정에 등록되어 있습니다.';
  const telHref = settings.phone ? `tel:${esc(settings.phone.replace(/[^0-9+]/g, ''))}` : '';
  const mailHref = settings.email ? `mailto:${esc(settings.email)}` : '';
  let title = ''; let kicker = ''; let paras = []; let canonicalPath = ''; let description = ''; let jsonLd = []; let shellOpts = {}; let bodyHtml = '';
  if (kind === 'about') {
    title = '매체소개'; kicker = 'ABOUT US'; canonicalPath = '/about';
    const rawAbout = String(settings.about_text || '').trim();
    const aboutText = rawAbout || defaultAboutText(settings);
    const aboutParas = aboutText.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    bodyHtml = aboutBodyHtml(settings);
    description = aboutParas.join(' ');
    shellOpts = { descHtml: '', activeKind: 'about', extraClass: 'page-about' };
    jsonLd = [{
      '@context': 'https://schema.org',
      '@type': 'NewsMediaOrganization',
      name,
      ...(siteUrlOf(settings) ? { url: siteUrlOf(settings) } : {}),
      ...(settings.logo_url ? { logo: { '@type': 'ImageObject', url: absUrl(settings, settings.logo_url) } } : {}),
      ...(settings.address ? { address: settings.address } : {}),
      ...(settings.phone ? { telephone: settings.phone } : {}),
      ...(settings.email ? { email: settings.email } : {}),
      publishingPrinciples: absUrl(settings, '/ethics') || '/ethics',
      ethicsPolicy: absUrl(settings, '/ethics') || '/ethics',
      diversityPolicy: absUrl(settings, '/ethics') || '/ethics',
      correctionsPolicy: absUrl(settings, '/ombudsman') || '/ombudsman',
      actionableFeedbackPolicy: absUrl(settings, '/ombudsman') || '/ombudsman',
    }];
  } else if (kind === 'location') {
    title = '찾아오시는 길'; kicker = 'LOCATION'; canonicalPath = '/location';
    bodyHtml = locationBodyHtml(settings);
    shellOpts = { descHtml: settings.address ? esc(settings.address) : '', activeKind: 'location' };
    description = `${name} 찾아오시는 길 — 본사 주소, 대표전화, 이메일, 지도 안내`;
  } else if (kind === 'ombudsman') {
    title = '고충처리인 안내'; kicker = 'OMBUDSMAN'; canonicalPath = '/ombudsman';
    const om = ombudsmanInfo(settings);
    const omContact = contactLinkHtml(om.contact);
    const phoneLink = telHref ? `<a href="${telHref}">${esc(settings.phone)}</a>` : '';
    const mailLink = mailHref ? `<a href="${mailHref}">${esc(settings.email)}</a>` : '';
    const ways = [omContact, phoneLink, '<a href="/report">기사 제보·고충 접수 폼</a>'].filter(Boolean).join(' · ');
    const who = om.name ? `${esc(om.name)}${om.note ? ` <small class="omb-note">(${esc(om.note)})</small>` : ''}` : esc(name);
    paras = [
      ['', `<p>${esc(josa(name, '은/는'))} 독자의 고충과 기사로 인한 피해를 신속·공정하게 처리하기 위해 고충처리인을 운영합니다.</p>`],
      ['고충처리인', `<div class="omb-card"><span class="omb-kicker">고충처리인</span><strong class="omb-name">${who}</strong>${ways ? `<p class="omb-contact">${ways}</p>` : ''}</div>`],
      ['고충처리인의 역할', `<ul class="policy-list"><li>독자·이용자의 고충 접수 및 처리</li><li>기사로 인한 권리 침해 상담과 구제 절차 안내</li><li>정정보도·반론보도·추후보도 청구의 접수와 처리</li><li>편집국에 대한 개선 요청 및 언론 윤리 준수 점검</li></ul>`],
      ['정정 · 반론 · 추후보도 청구 절차', `<ol class="policy-steps"><li><strong>접수</strong> 고충처리인에게 전화·이메일·기사 제보 폼으로 청구 내용과 관련 기사를 알려주세요.</li><li><strong>사실 확인</strong> 접수된 내용의 사실관계와 보도 경위를 취재진이 확인합니다.</li><li><strong>처리</strong> 정정·반론·추후보도 요건에 해당하면 관련 법령과 편집규약에 따라 기사를 수정하거나 반론을 게재합니다.</li><li><strong>결과 통지</strong> 처리 결과를 청구인에게 지체 없이 알려드립니다.</li></ol>`],
      ['언론 피해 구제', `<p>기사로 인해 명예나 권익이 침해되었다고 판단되면 「언론중재 및 피해구제 등에 관한 법률」에 따라 해당 언론사에 정정보도·반론보도·추후보도를 청구할 수 있으며, 언론중재위원회에 중재를 신청하거나 법원에 소를 제기할 수 있습니다. 고충처리인은 구제 절차 안내와 접수를 돕습니다.</p>`],
      ['문의 · 접수', `<p>${ways || '관리자 설정에 등록된 연락처로 문의해 주세요.'}</p><div class="policy-cta"><a class="btn btn-brand btn-sm" href="/report">기사 제보·고충 접수하기</a>${mailLink ? `<a class="btn btn-outline btn-sm" href="${mailHref}">이메일 보내기</a>` : ''}</div>`],
    ];
    description = `${name} 고충처리인 안내 — 고충처리인 연락처, 정정·반론보도 청구 및 언론 피해 구제 절차`;
  } else if (kind === 'ethics') {
    title = '언론윤리강령 · 편집규약'; kicker = 'ETHICS & EDITORIAL CHARTER'; canonicalPath = '/ethics';
    paras = [
      ['', `<p>${esc(josa(name, '은/는'))} 헌법이 보장하는 언론의 자유와 사회적 책임을 함께 받아들이며, 공정하고 정확한 보도를 통해 지역 공동체와 공공의 이익에 기여하기 위해 다음과 같은 언론윤리강령과 편집규약을 지킵니다.</p>`],
      ['제1조 (정론직필의 원칙)', `<p>공공의 이익을 위해 진실을 추구하고, 권력과 이해관계로부터 독립하여 사실에 근거한 보도를 합니다.</p>`],
      ['제2조 (사실 확인과 공정성)', `<p>기사는 충분한 취재와 사실 확인을 거쳐 작성하며, 당사자에게 의견을 들을 기회를 제공합니다. 사실과 의견을 명확히 구분합니다.</p>`],
      ['제3조 (편집의 독립성)', `<p>광고주, 후원자, 정치적·경제적 이해관계는 취재와 편집에 영향을 미치지 않습니다. 기사 작성과 광고·협찬은 명확히 분리합니다.</p>`],
      ['제4조 (오보 정정과 반론권)', `<p>보도에 오류가 있음이 확인되면 지체 없이 정정하고, 기사로 인한 피해에 대해서는 정정보도·반론보도·추후보도 절차를 성실히 이행합니다.</p>`],
      ['제5조 (인권과 사생활 보호)', `<p>취재와 보도 과정에서 인격권과 사생활, 초상권을 존중하며, 약자와 사건 피해자의 신분이 드러나지 않도록 주의합니다.</p>`],
      ['제6조 (청소년 보호)', `<p>청소년에게 유해한 정보를 유통하지 않으며, 청소년 관련 보도에서 인권을 존중합니다.</p>`],
      ['제7조 (제보자 보호와 취재 윤리)', `<p>제보자의 신원은 동의 없이 공개하지 않으며, 취재 대상에게 불이익을 줄 수 있는 방법을 쓰지 않습니다. 금품·향응을 받지 않습니다.</p>`],
      ['제8조 (오류 정정 절차)', `<p>오류 정정 요청은 고충처리인을 통해 접수하며, 편집규약에 따라 처리 결과를 통지합니다.</p>`],
      ['부칙', `<p>이 강령과 규약은 ${esc(name)}의 모든 취재·편집·발행 업무에 적용되며, 모든 임직원이 이를 준수합니다. · <a href="/ombudsman">고충처리인 안내</a> · <a href="/copyright">저작권보호정책</a></p>`],
    ];
    description = `${name} 언론윤리강령 및 편집규약 — 정론직필, 편집의 독립성, 오보 정정, 제보자 보호 원칙`;
  } else if (kind === 'copyright') {
    title = '저작권보호정책'; kicker = 'COPYRIGHT POLICY'; canonicalPath = '/copyright';
    const copyContact = [mailHref ? `<a href="${mailHref}">${esc(settings.email)}</a>` : '', telHref ? `<a href="${telHref}">${esc(settings.phone)}</a>` : ''].filter(Boolean).join(' 또는 ') || '관리자 설정에 등록된 문의처';
    paras = [
      ['', `<p>${esc(josa(name, '은/는'))} 모든 콘텐츠의 저작권을 존중하고 보호하기 위해 다음과 같이 저작권보호정책을 운영합니다.</p>`],
      ['제1조 (저작권의 귀속)', `<p>${esc(name)} 홈페이지에 게재된 기사, 사진, 영상, 카드뉴스, 그래픽, 제호·로고 등 모든 콘텐츠의 저작권은 ${esc(name)} 또는 해당 원저작자에게 있습니다.</p>`],
      ['제2조 (무단 전재·재배포 금지)', `<p>이용자는 콘텐츠를 회사의 사전 승낙 없이 복제, 전재, 배포, 방송, 수정, 변형하거나 상업적으로 이용할 수 없습니다. 출처를 밝히더라도 무단 전재는 허용되지 않습니다.</p>`],
      ['제3조 (AI 크롤링·학습·재배포 금지)', `<p>검색엔진 및 뉴스 수집 서비스의 정상적인 색인을 제외하고, 자동화된 수단(크롤러, 스크래퍼 등)으로 콘텐츠를 대량 수집하거나 인공지능(AI) 학습·생성·재배포에 이용하는 행위를 금지합니다.</p>`],
      ['제4조 (인용과 링크)', `<p>보도 목적의 정당한 인용은 「저작권법」이 정한 범위에서 출처(${esc(name)})와 기사 제목, 링크를 명시하는 경우에 한해 허용됩니다.</p>`],
      ['제5조 (이용 허락 문의)', `<p>콘텐츠의 전재·인용·제휴 문의: ${copyContact}</p>`],
      ['제6조 (위반 시 조치)', `<p>저작권을 침해하는 행위가 확인되면 「저작권법」 등 관련 법령에 따른 손해배상 청구, 게시 중단 요청 등 법적 조치를 취할 수 있습니다.</p>`],
    ];
    description = `${name} 저작권보호정책 — 저작권 귀속, 무단 전재·AI 크롤링 금지, 이용 허락 안내`;
  } else if (kind === 'email-policy') {
    title = '이메일무단수집거부'; kicker = 'EMAIL POLICY'; canonicalPath = '/email-policy';
    const mailContact = mailHref ? `<a href="${mailHref}">${esc(settings.email)}</a>` : '관리자 설정에 등록된 문의처';
    paras = [
      ['', `<p>${esc(name)} 홈페이지에 게시된 이메일 주소가 전자우편 수집 프로그램이나 그 밖의 기술적 장치를 이용하여 무단으로 수집되는 것을 거부하며, 이를 위반할 경우 「정보통신망 이용촉진 및 정보보호 등에 관한 법률」에 따라 처벌을 받게 됩니다.</p>`],
      ['근거 법령', `<p>「정보통신망 이용촉진 및 정보보호 등에 관한 법률」 제50조의2(전자우편주소의 무단 수집행위 등 금지)에 따라 전자우편주소의 수집을 거부하는 의사가 명시된 인터넷 홈페이지에서 자동으로 전자우편주소를 수집하는 프로그램 그 밖의 기술적 장치를 이용하여 전자우편주소를 수집하는 행위는 금지됩니다. 이를 위반한 자는 같은 법 제71조에 따라 1년 이하의 징역 또는 1천만 원 이하의 벌금에 처해질 수 있습니다.</p>`],
      ['금지 행위', `<ul class="policy-list"><li>홈페이지에 게시된 이메일 주소를 자동 수집 프로그램·크롤러 등 기술적 장치로 수집하는 행위</li><li>수집한 이메일 주소를 영리 목적의 광고성 정보 전송 등에 이용하는 행위</li><li>이메일 주소를 제3자에게 판매·제공하는 행위</li></ul>`],
      ['안내', `<p>${esc(name)}의 이메일 주소는 기사 제보, 보도 문의, 독자 민원 등 정당한 소통을 위한 목적으로만 공개되어 있습니다. 이메일 관련 문의: ${mailContact}</p>`],
    ];
    description = `${name} 이메일무단수집거부 — 정보통신망법 제50조의2에 따른 이메일 주소 무단 수집 금지 안내`;
  } else if (kind === 'privacy') {
    title = '개인정보처리방침'; kicker = 'PRIVACY POLICY'; canonicalPath = '/privacy';
    paras = [
      ['', `<p>${esc(name)}(이하 “회사”)는 「개인정보 보호법」 등 관련 법령을 준수하며, 이용자의 개인정보를 안전하게 보호하기 위해 다음과 같이 개인정보처리방침을 수립·공개합니다.</p>`],
      ['제1조 (수집하는 개인정보 항목 및 방법)', `<p>회사는 기사 제보, 문의 응대, 구독 등 서비스 제공 과정에서 이름, 연락처, 이메일 주소 등 이용자가 직접 입력한 정보를 수집합니다.</p>`],
      ['제2조 (개인정보의 수집·이용 목적)', `<p>수집한 정보는 제보 내용 확인 및 취재 연락, 민원 처리, 서비스 품질 개선 목적으로만 이용합니다.</p>`],
      ['제3조 (개인정보의 보유 및 파기)', `<p>개인정보는 수집·이용 목적이 달성되면 지체 없이 파기합니다. 다만, 관련 법령에 따라 보존이 필요한 정보는 해당 기간 동안 보관합니다. 기사 제보 정보는 처리 완료 후 3개월간 보관 후 파기합니다.</p>`],
      ['제4조 (개인정보의 제3자 제공)', `<p>회사는 이용자의 동의가 있거나 법령에 특별한 규정이 있는 경우를 제외하고는 개인정보를 제3자에게 제공하지 않습니다.</p>`],
      ['제5조 (이용자의 권리)', `<p>이용자는 언제든지 자신의 개인정보에 대한 열람·정정·삭제를 요청할 수 있으며, 회사는 지체 없이 조치합니다.</p>`],
      ['제6조 (개인정보 보호책임자 및 문의)', `<p>개인정보 관련 문의: ${esc(contact)}</p>`],
    ];
  } else if (kind === 'terms') {
    title = '이용약관'; kicker = 'TERMS OF SERVICE'; canonicalPath = '/terms';
    paras = [
      ['', `<p>본 약관은 ${esc(josa(name, '이/가'))} 제공하는 인터넷신문 서비스의 이용 조건과 절차, 이용자와 회사의 권리·의무를 규정합니다.</p>`],
      ['제1조 (목적)', `<p>이 약관은 회사가 운영하는 웹사이트에서 제공하는 뉴스 콘텐츠 및 관련 서비스의 이용에 관한 사항을 정하는 것을 목적으로 합니다.</p>`],
      ['제2조 (콘텐츠의 저작권)', `<p>회사가 제작·게재한 기사, 사진, 영상 등의 콘텐츠에 대한 저작권은 회사 또는 원저작자에게 있습니다. 이를 무단 전재·복제·배포·변형하는 행위는 저작권법 등 관련 법령에 의해 금지됩니다. 자세한 내용은 <a href="/copyright">저작권보호정책</a>을 참고하세요.</p>`],
      ['제3조 (이용자의 의무)', `<p>이용자는 서비스를 이용하면서 타인의 권리를 침해하거나 법령에 위반되는 행위를 하여서는 안 됩니다.</p>`],
      ['제4조 (책임의 한계)', `<p>회사는 천재지변, 시스템 장애 등 불가항력으로 인한 서비스 중단에 대해 책임을 지지 않으며, 기사 내용의 정정은 「언론중재 및 피해구제 등에 관한 법률」 등 관련 절차에 따릅니다.</p>`],
      ['제5조 (문의)', `<p>서비스 이용 관련 문의: ${esc(contact)}</p>`],
    ];
  } else {
    title = '청소년보호정책'; kicker = 'YOUTH POLICY'; canonicalPath = '/youth';
    const yp = settings.youth_protector || settings.editor || '';
    paras = [
      ['', `<p>${esc(josa(name, '은/는'))} 청소년이 건전한 인격체로 성장할 수 있도록 유해 정보로부터 청소년을 보호하기 위하여 다음과 같이 청소년보호정책을 수립·시행합니다.</p>`],
      ['제1조 (청소년보호책임자)', `<p>회사는 청소년 보호 업무를 총괄하는 청소년보호책임자를 지정하고 있습니다.${yp ? ` 청소년보호책임자: ${esc(yp)}` : ''}</p>`],
      ['제2조 (유해 정보의 관리)', `<p>회사는 청소년에게 유해한 정보가 게재되지 않도록 콘텐츠를 관리하며, 청소년 유해 매체물에 대해서는 관련 표시 기준을 준수합니다.</p>`],
      ['제3조 (청소년 보호를 위한 교육 및 상담)', `<p>회사는 임직원을 대상으로 청소년 보호 관련 교육을 실시하고, 청소년 피해 발생 시 신속하게 대응합니다.</p>`],
      ['제4조 (문의 및 신고)', `<p>청소년 보호 관련 문의 및 신고: ${esc(contact)}</p>`],
    ];
  }
  const inner = policyShell({
    title,
    // v14.20: 정책 페이지 제목 아래 ‘시행일: …’ 표기 제거
    descHtml: shellOpts.descHtml !== undefined ? shellOpts.descHtml : '',
    activeKind: shellOpts.activeKind || kind,
    extraClass: shellOpts.extraClass || '',
    bodyHtml: bodyHtml || paras.map(([h, body]) => `<section>${h ? `<h2>${esc(h)}</h2>` : ''}${body}</section>`).join(''),
  });
  const head = renderHead({
    settings, title, description: description || `${settings.site_name} ${title}`, canonicalPath,
    og: { type: 'website' }, ...(jsonLd.length ? { jsonLd } : {}),
  });
  return renderDocument({ settings, categories, activeSlug: '', tickerItems, banners, lastEdited, head, body: inner, bodyClass: kind === 'about' ? 'page-policy page-about' : 'page-policy', viewer });
}

/* ---------------------------------- banner notice (공고·안내 원문 보기) ---------------------------------- */

/**
 * v5: 배너를 눌렀을 때 열리는 ‘공고 · 안내 원문 보기’ 페이지.
 * 배너 이미지·제목·게재 기간과 함께 공고문 내용(notice_body)·원문 포스터 이미지(notice_image)를 깔끔하게 보여 준다.
 */
export function renderBannerNoticePage({ settings, categories, banners, tickerItems, lastEdited, viewer = null, banner: b }) {
  const noticeBody = String(b.notice_body || '').replace(/\r\n/g, '\n').trim();
  const bodyHtml = noticeBody
    ? noticeBody.split(/\n\s*\n/).map((p) => `<p>${esc(p.trim()).replace(/\n/g, '<br>')}</p>`).join('\n')
    : '';
  const posterSrc = String(b.notice_image || '').trim() || (b.media_type !== 'video' ? String(b.image || '') : '');
  const posterAlt = b.notice_image ? `${b.title} 원문 포스터` : `${b.title} 안내 이미지`;
  const startText = b.starts_at ? fmtDate(b.starts_at) : '';
  const endText = b.ends_at ? fmtDate(b.ends_at) : '';
  const periodText = (startText || endText) ? `${startText || '즉시'} ~ ${endText || '기한 없음'}` : '';
  const linkUrl = String(b.link_url || '').trim();
  const hasLink = /^https?:\/\//i.test(linkUrl);
  const inner = `<main id="main" class="notice-page">
    <div class="container">
      <nav class="breadcrumb" aria-label="위치"><a href="/">홈</a><span>›</span><span>공고 · 안내</span></nav>
      <article class="notice-article">
        <header class="notice-head">
          <span class="page-kicker">공고 · 안내 원문</span>
          <h1 class="notice-title">${esc(b.title || '공고 · 안내')}</h1>
          <p class="notice-meta">${periodText ? `<span><b>게재 기간</b> ${esc(periodText)}</span>` : ''}${b.created_at ? `<span><b>등록</b> ${esc(fmtDateTime(b.created_at))}</span>` : ''}<span class="notice-tag">광고 · 안내</span></p>
        </header>
        ${posterSrc ? `<figure class="notice-poster"><img src="${esc(posterSrc)}" alt="${esc(posterAlt)}">${b.notice_image ? '<figcaption>공고 원문 포스터</figcaption>' : ''}</figure>` : ''}
        ${bodyHtml ? `<div class="notice-body">${bodyHtml}</div>` : ''}
        ${!posterSrc && !bodyHtml ? '<p class="empty-note">등록된 공고 내용이 없습니다.</p>' : ''}
        ${hasLink ? `<p class="notice-link"><a class="btn btn-brand" href="${esc(linkUrl)}" target="_blank" rel="noopener sponsored">관련 페이지 바로가기 ${ICON.arrow}</a></p>` : ''}
        <p class="notice-back"><a class="btn btn-outline" href="/">메인으로 돌아가기</a></p>
      </article>
    </div>
  </main>`;
  const head = renderHead({
    settings,
    title: `${b.title || '공고 · 안내'} — 공고·안내 원문`,
    description: noticeBody ? truncate(noticeBody.replace(/\s+/g, ' '), 160) : (b.title || '공고 · 안내'),
    canonicalPath: `/banner/${Number(b.id) || 0}`,
    og: { type: 'article', image: posterSrc || '', imageAlt: posterAlt },
    // v14.82: 배너 공고·안내 페이지는 광고성 안내라 검색 색인 대상이 아니다(사이트맵에도 없음).
    noindex: true,
  });
  return renderDocument({ settings, categories, activeSlug: '', tickerItems, banners, lastEdited, head, body: inner, bodyClass: 'page-notice', viewer });
}

/* ---------------------------------- 404 ---------------------------------- */

export function renderNotFoundPage({ settings, categories, banners, tickerItems, lastEdited, viewer = null, message = '' }) {
  const inner = `<main id="main" class="notfound-page">
    <div class="container">
      <div class="notfound-box">
        <span class="nf-code">404</span>
        <h1>${esc(message || '요청하신 페이지를 찾을 수 없습니다.')}</h1>
        <p>주소가 정확한지 확인하시거나, 아래 버튼으로 메인으로 이동해 주세요.</p>
        <div class="nf-actions"><a class="btn btn-brand" href="/">메인으로</a><a class="btn btn-outline" href="/search">기사 검색</a></div>
      </div>
    </div>
  </main>`;
  const head = renderHead({ settings, title: '페이지를 찾을 수 없습니다', canonicalPath: '/', og: { type: 'website' }, noindex: true });
  return renderDocument({ settings, categories, activeSlug: '', tickerItems, banners, lastEdited, head, body: inner, bodyClass: 'page-404', viewer });
}

/* ---------------------------------- error ---------------------------------- */

export function renderErrorPage(title, message) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;font-family:'Noto Sans KR','Noto Sans CJK KR',sans-serif;background:#0f172a;color:#e2e8f0;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px}main{max-width:560px;text-align:center}h1{font-size:24px;margin:0 0 12px}p{color:#94a3b8;line-height:1.7;margin:0}code{background:#1e293b;padding:2px 8px;border-radius:6px;color:#93c5fd}</style></head>
<body><main><h1>${esc(title)}</h1><p>${message}</p></main></body></html>`;
}
