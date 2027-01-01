// v14.20: D타입(트렌디 피드) 홈 전체를 독립 모듈 배열로 재구성한다 — 설정 `home_modules`(JSON).
//
//   예) [{"id":"hero","type":"hero","on":true,"opts":{"height":415,"count":4}},
//        {"id":"side_banner","type":"side_banner","on":true,"opts":{}},
//        {"id":"top_news","type":"top_news","on":true,"opts":{"count":8}},
//        {"id":"cat:field","type":"cat_feed","slug":"field","on":true,"opts":{"count":5}},
//        {"id":"video_theater","type":"video_theater","on":true,"opts":{"count":3,"height":260}}, ...]
//
//  · 모듈 종류(kind)
//      full — 본문 전체 폭(양옆 컨테이너 끝까지). 2단(오른쪽 배너) 밴드를 끝내고 아래 전체 폭으로 놓인다.
//      main — 왼쪽 본문 칼럼. 바로 앞에 side 모듈이 있으면 그 모듈과 나란히 2단 밴드를 이룬다.
//      side — 오른쪽 300px 사이드 칼럼(기관 배너 · 많이 본 뉴스+제보). 바로 뒤의 main 모듈들과 나란히 놓이고,
//             다음 full 모듈(영상 템플릿·포토 슬라이더 등) 위에서 끝난다. position:sticky 없이 일반 흐름이라
//             사이드 칼럼이 본문보다 길어도 다음 모듈이 자동으로 아래로 밀리고 겹치거나 잘리지 않는다.
//
//  · 관리자(/admin/settings → 홈 모듈 관리)에서 순서(▲/▼), 노출 ON/OFF, 개수·높이를 바꿔 저장한다.

export const HOME_MODULE_KINDS = { full: '전체 폭', main: '본문 칼럼', side: '오른쪽 사이드' };

// 관리자 화면에 보여 줄 모듈 카탈로그(순서 고정). opts: { key, label, type: 'number'|'bool', min, max, step, def }
export const HOME_MODULE_CATALOG = [
  {
    type: 'hero', label: '커버 스토리 (헤드라인)', kind: 'full',
    desc: '3/4 메인 포스터 + 1/4 롤링 목록 — 헤드라인 지정(톱기사) 기사만',
    opts: [
      { key: 'height', label: '높이(px)', type: 'number', min: 300, max: 560, step: 5, def: 415 },
      { key: 'count', label: '롤링 카드 수', type: 'number', min: 2, max: 4, step: 1, def: 4 },
    ],
  },
  {
    type: 'strip_banner', label: '띠배너 (가로 광고)', kind: 'full',
    desc: '헤드라인 아래 가로 띠 광고 — 등록된 띠배너가 없으면 자동으로 숨김', opts: [],
  },
  {
    type: 'section_banner', label: '섹션 아래 띠배너(2~3열)', kind: 'full',
    desc: '‘섹션 아래 띠배너’ 위치의 배너를 개수에 따라 2열/3열로 나란히(높이 78px) — 배너가 없으면 자동으로 숨김', opts: [],
  },
  {
    type: 'side_banner', label: '오른쪽 기관 배너', kind: 'side',
    desc: '우측 300px 칼럼 — 바로 뒤의 본문 모듈들과 나란히(일반 흐름 · 잘림·겹침 없음)', opts: [],
  },
  {
    type: 'side_rank', label: '많이 본 뉴스 + 제보하기 (우측)', kind: 'side',
    desc: '오른쪽 배너 아래 — 많이 본 뉴스와 작은 제보 칸',
    opts: [
      { key: 'count', label: '기사 수', type: 'number', min: 3, max: 10, step: 1, def: 7 },
      { key: 'report', label: '제보 칸 표시', type: 'bool', def: true },
    ],
  },
  {
    type: 'top_news', label: '탑뉴스', kind: 'main',
    desc: '탑뉴스 카드 그리드 — 커버 스토리 다음 최신 기사(사진 있는 기사 우선)',
    opts: [
      { key: 'count', label: '카드 수', type: 'number', min: 4, max: 12, step: 4, def: 8 },
    ],
  },
  {
    type: 'top_banner', label: '상단 배너 (본문 폭)', kind: 'main',
    desc: "관리자 배너의 '상단(top)' 배너 — 없으면 자동으로 숨김", opts: [],
  },
  {
    type: 'cat_feed', label: '카테고리 피드', kind: 'main', perCategory: true,
    desc: '카테고리별 기사 피드(대표 카드 1 + 일반 카드) — 카테고리 이름·링크 자동 · 컴팩트를 켜면 우측 사이드바 2~3건 제목 상자',
    opts: [
      { key: 'count', label: '기사 수', type: 'number', min: 3, max: 8, step: 1, def: 5 },
      // v15.01: 우측 컴팩트 — 큰 카드 판 대신 오른쪽 사이드바(많이 본 뉴스 위 등)에 제목 위주 2~3건 상자로 보여 준다(기획·특집 등).
      { key: 'compact', label: '우측 컴팩트 상자 (사이드바 · 2~3건 제목만)', type: 'bool', def: false },
    ],
  },
  {
    type: 'region_grid', label: '4단 카테고리 / 지역 칼럼', kind: 'main',
    desc: '뉴스 4칸(정치·행정 | 교육 | 지역뉴스 | 오피니언) 또는 지역 4칸(시·군)',
    opts: [
      { key: 'count', label: '칸당 기사 수', type: 'number', min: 3, max: 5, step: 1, def: 5 },
    ],
  },
  {
    type: 'opinion_cols', label: '기자수첩 · 칼럼 2열', kind: 'main',
    desc: '오피니언 하위 2개 섹션(기자수첩·칼럼)을 2열로 — 해당 카테고리가 있을 때', opts: [],
  },
  {
    type: 'video_theater', label: '영상 템플릿 (굿뉴스TV)', kind: 'full',
    desc: '본문 전체 폭 검은 영상 판 — 영상 카드 크게, 상단 단추 ‘더보기’',
    opts: [
      { key: 'count', label: '영상 수', type: 'number', min: 3, max: 6, step: 1, def: 3 },
      { key: 'height', label: '썸네일 높이(px)', type: 'number', min: 200, max: 460, step: 10, def: 260 },
      { key: 'grid', label: '3열 그리드 (끄면 가로 스크롤 스트립)', type: 'bool', def: false },
    ],
  },
  // v15.04: 홈 영상판을 독립 모듈 2종으로 분리 — 롱폼(16:9)과 쇼츠(9:16 슬림). 순서 자유 교체 · 뺐다 끼웠다 자유.
  {
    type: 'video_wide', label: '롱폼 영상 (16:9)', kind: 'full',
    desc: '어두운 영상 판 — 16:9 롱폼 가로 카드 그리드(기본 3장 · 콤팩트 16:9) · 제목 수정 가능 · 쇼츠는 제외 · 영상이 없으면 자동 숨김',
    opts: [
      { key: 'title', label: '모듈 제목 (비우면 영상 카테고리 이름)', type: 'text', def: '', max: 24 },
      { key: 'count', label: '카드 수', type: 'number', min: 3, max: 6, step: 1, def: 3 },
    ],
  },
  {
    type: 'video_shorts', label: '쇼츠 (9:16 슬림)', kind: 'full',
    desc: '쇼츠 전용 슬림 줄 — 9:16 원길이보다 짧은 3:4 카드(기본 5장 가로 배열 · 모바일 2열) · 쇼츠 기사가 없으면 자동 숨김',
    opts: [
      { key: 'title', label: '모듈 제목', type: 'text', def: '쇼츠', max: 24 },
      { key: 'count', label: '쇼츠 수', type: 'number', min: 2, max: 8, step: 1, def: 5 },
    ],
  },
  {
    type: 'photo_showcase', label: '포토뉴스 슬라이더', kind: 'full',
    desc: '큰 사진 1장씩 넘기는 포토 쇼케이스 — 노출 위치 [✓] 포토 기사',
    opts: [
      { key: 'count', label: '사진 수', type: 'number', min: 3, max: 10, step: 1, def: 10 },
    ],
  },
  {
    type: 'bottom_widgets', label: '많이 본 뉴스 · 오피니언 · 제보 (하단 3칸)', kind: 'full',
    desc: '하단 3칸 밴드 — 우측 사이드에 많이 본 뉴스를 두지 않을 때',
    opts: [
      { key: 'count', label: '많이 본 뉴스 수', type: 'number', min: 3, max: 10, step: 1, def: 7 },
    ],
  },
];

export const HOME_MODULE_BY_TYPE = Object.fromEntries(HOME_MODULE_CATALOG.map((d) => [d.type, d]));

function clampInt(v, min, max, def) {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/** 모듈 opts 정규화 — 카탈로그 기본값과 범위에 맞춘다. */
export function normalizeModuleOpts(type, rawOpts = {}) {
  const def = HOME_MODULE_BY_TYPE[type];
  const out = {};
  if (!def) return out;
  for (const o of def.opts) {
    if (o.type === 'bool') out[o.key] = rawOpts && rawOpts[o.key] !== undefined ? !!rawOpts[o.key] : !!o.def;
    else if (o.type === 'text') {
      const v = rawOpts && rawOpts[o.key] !== undefined && rawOpts[o.key] !== null ? rawOpts[o.key] : o.def;
      out[o.key] = String(v).replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, o.max || 30);
    } else out[o.key] = clampInt(rawOpts && rawOpts[o.key] !== undefined ? rawOpts[o.key] : o.def, o.min, o.max, o.def);
  }
  return out;
}

/** 배열을 저장용으로 정규화한다. 잘못된 항목은 버리고, 중복 id 는 처음 것만 남긴다. */
export function normalizeHomeModules(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const type = String(raw.type || '').trim();
    const def = HOME_MODULE_BY_TYPE[type];
    if (!def) continue;
    let slug = '';
    if (type === 'cat_feed') {
      slug = String(raw.slug || (String(raw.id || '').startsWith('cat:') ? String(raw.id).slice(4) : '')).trim().slice(0, 60);
      if (!slug) continue;
    }
    const id = type === 'cat_feed' ? `cat:${slug}` : (String(raw.id || '').trim().slice(0, 60) || type);
    if (seen.has(id)) continue;
    seen.add(id);
    const item = { id, type, on: raw.on !== false && raw.on !== 0 && raw.on !== '0' };
    if (slug) item.slug = slug;
    item.opts = normalizeModuleOpts(type, raw.opts || {});
    out.push(item);
  }
  return out;
}

/** 설정 문자열(JSON) → 정규화된 모듈 배열. 비었거나 깨졌으면 null. */
export function parseHomeModules(raw) {
  let v = raw;
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s) return null;
    try { v = JSON.parse(s); } catch { return null; }
  }
  const norm = normalizeHomeModules(v);
  return norm && norm.length ? norm : null;
}

export function stringifyHomeModules(list) {
  const norm = normalizeHomeModules(list);
  return norm && norm.length ? JSON.stringify(norm) : '';
}

/* ---------------------------------- defaults ---------------------------------- */

function isOpinionCat(c) {
  const n = String((c && c.name) || '');
  const s = String((c && c.slug) || '');
  return s === 'opinion' || n.includes('오피니언');
}

/**
 * 설정 `home_modules` 가 비어 있을 때(또는 첫 실행) 사이트 카테고리·기존 설정에서 기본 모듈 순서를 만든다.
 * 기존 D타입 기본 배치(커버 → 띠배너 → [오른쪽 배너 | 탑뉴스 → 카테고리 → 4단 칼럼] → 영상 → 포토 → 하단 위젯)를 재현한다.
 */
export function defaultHomeModules({ settings = {}, categories = [] } = {}) {
  const s = settings || {};
  const cats = (categories || []).slice().sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0) || Number(a.id) - Number(b.id));
  const roots = cats.filter((c) => c.parent_id == null);
  const kidsOf = (id) => cats.filter((c) => c.parent_id != null && Number(c.parent_id) === Number(id));
  const opinionCat = cats.find((c) => isOpinionCat(c) && c.parent_id == null) || cats.find(isOpinionCat) || null;
  const videoSlug = String(s.video_category_slug || '').trim();
  const sideRank = String(s.feed_side_rank || '').trim() === '1';
  const opinionColsOn = opinionCat ? (kidsOf(opinionCat.id).length > 0 && String(s.feed_opinion_cols ?? '1') !== '0') : false;

  const mods = [];
  mods.push({ id: 'hero', type: 'hero', on: true, opts: normalizeModuleOpts('hero', { height: 415, count: 4 }) });
  mods.push({ id: 'strip_banner', type: 'strip_banner', on: true, opts: {} });
  mods.push({ id: 'side_banner', type: 'side_banner', on: true, opts: {} });
  if (sideRank) mods.push({ id: 'side_rank', type: 'side_rank', on: true, opts: normalizeModuleOpts('side_rank', { count: 7, report: true }) });
  mods.push({ id: 'top_news', type: 'top_news', on: true, opts: normalizeModuleOpts('top_news', { count: 8 }) });
  mods.push({ id: 'top_banner', type: 'top_banner', on: true, opts: {} });

  // 카테고리 피드 모듈 — 잎(하위 카테고리 없는) 1차 카테고리마다 하나(오피니언·영상 카테고리·하위 있는 상위 카테고리는 제외).
  for (const c of roots) {
    if (opinionCat && Number(c.id) === Number(opinionCat.id)) continue;
    if (kidsOf(c.id).length) continue;
    if (videoSlug && c.slug === videoSlug) continue;
    mods.push({ id: `cat:${c.slug}`, type: 'cat_feed', slug: c.slug, on: true, opts: normalizeModuleOpts('cat_feed', { count: 5 }) });
  }
  mods.push({ id: 'four_col_cats', type: 'region_grid', on: true, opts: normalizeModuleOpts('region_grid', { count: 5 }) });
  if (opinionColsOn) mods.push({ id: 'opinion_cols', type: 'opinion_cols', on: true, opts: {} });
  mods.push({ id: 'video_theater', type: 'video_theater', on: String(s.home_video_section ?? '') !== '0', opts: normalizeModuleOpts('video_theater', { count: 3, height: 260, grid: String(s.video_section_layout || '').trim() === 'grid3' }) });
  mods.push({ id: 'photo_showcase', type: 'photo_showcase', on: true, opts: normalizeModuleOpts('photo_showcase', { count: 10 }) });
  if (!sideRank) mods.push({ id: 'bottom_widgets', type: 'bottom_widgets', on: true, opts: normalizeModuleOpts('bottom_widgets', { count: 7 }) });
  return normalizeHomeModules(mods) || [];
}

/** 설정 → 실제 사용할 모듈 배열(저장된 값 우선, 없으면 기본값). */
export function resolveHomeModules(settings, categories) {
  const saved = parseHomeModules(settings && settings.home_modules);
  const mods = saved || defaultHomeModules({ settings, categories });
  // v14.22: 포토뉴스(cat:photo 카테고리 피드)와 맨 아래 ‘포토’(photo_showcase 슬라이더)가 같은 기사로 겹치지 않게 —
  //        사진 슬라이더가 켜져 있으면 포토 카테고리 피드 모듈은 끈다(맨 아래 포토 하나만).
  const hasPhotoShow = (mods || []).some((m) => m && m.type === 'photo_showcase' && m.on !== false && m.on !== 0 && m.on !== '0');
  if (!hasPhotoShow) return mods;
  return (mods || []).map((m) => (m && m.type === 'cat_feed' && String(m.slug || '') === 'photo' && m.on !== false && m.on !== 0 && m.on !== '0' ? { ...m, on: false } : m));
}

/* ---------------------------------- helpers ---------------------------------- */

export function moduleOpts(modules, type) {
  const m = (modules || []).find((x) => x.type === type);
  return m ? (m.opts || {}) : null;
}

/** 커버·탑뉴스 개수 옵션(editorial 선정에 사용). */
export function editorialCounts(modules) {
  const hero = moduleOpts(modules, 'hero');
  const top = moduleOpts(modules, 'top_news');
  return {
    heroCount: hero ? Math.max(2, Math.min(4, Number(hero.count) || 4)) : 4,
    topCount: top ? Math.max(4, Math.min(12, Number(top.count) || 8)) : 8,
  };
}

/** 관리자 모듈 목록에 보여 줄 표시 이름(카테고리 피드는 카테고리 이름). */
export function moduleLabel(mod, categories = []) {
  const def = HOME_MODULE_BY_TYPE[mod.type];
  if (!def) return mod.id || mod.type;
  if (mod.type === 'cat_feed') {
    const c = (categories || []).find((x) => x.slug === mod.slug);
    return c ? `${c.name} (카테고리 피드)` : `${mod.slug || '?'} (카테고리 피드)`;
  }
  return def.label;
}
