// v14.85: 포털 제휴 — ZUM 검색제휴 XML 피드(/bbs/zum.php) + 뉴스랭키 기사 전송(HTTP POST).
//
// 굿뉴스365 옛 넷프로(그누보드5) 구현을 그대로 옮겼다.
//  · ZUM: ZUM 이 https://www.goodnews365.net/bbs/zum.php 를 주기적으로 호출(pull)해 간다.
//    옛 bbs/zum.php 와 같은 XML 스키마·필드·CDATA·헤더를 반환한다.
//      <?xml version='1.0' encoding='UTF-8' ?>
//      <zum><channel><name><![CDATA[ 제호 ]]></name><url>사이트주소</url></channel>
//        <news><newsId>ID</newsId><status>I|U</status><report_date>…</report_date>
//          [<modify_date>…</modify_date>]<code>01</code>
//          <title><![CDATA[ 제목 ]]></title><content><![CDATA[ 본문 ]]></content>
//          <image><![CDATA[ 사진 ]]></image><url><![CDATA[ 기사주소 ]]></url></news>…</zum>
//    파라미터: page(기본 1) · limit(기본 100) · range(분 — 그 시각 이전 날짜(KST) 이후 작성·수정 기사만)
//    설정: zum_feed_enabled=1 이어야 응답(아니면 404). ZUM 전송 섹션 zum_feed_section(기본 '01' 정치).
//  · 뉴스랭키: 옛 news.extend.php 의 rankey_post() 와 같은 HTTP POST(push).
//      POST http://newsrankey.com/api/index.php
//      auth_code(인증키) · act(new|update|delete) · org_id(기사 id) · channel · org_url · datetime(YYYYMMDDHHMMSS KST)
//      · title · content(태그 제거 본문) · writer_name · writer_email · img_url(<img> 태그) · img_desc
//    인증키는 서버 환경변수 NEWSRANKEY_KEY 로만 받는다(DB·설정 화면·로그에 저장/출력하지 않음).
//    기사가 실제로 공개된 뒤에만 전송하고(등록대기·미래 엠바고는 보류), rankey_log 로 중복 전송을 막는다
//    (처음 보내는 기사 new · 이후 수정 update · 내리거나 삭제하면 delete · 기존 28만 기사 일괄 전송 없음).

import { send, sendText } from './http.mjs';
import { firstBodyImage, nowIso } from './util.mjs';
import { getAllSettings } from './db.mjs';
import { siteUrlOf, absUrl } from './views/layout.mjs';
// v14.86: IndexNow 실시간 색인 알림 — v14.85 저장·수정·삭제·일괄작업 훅(notifyArticleChanged)에 함께 연결
import { notifyIndexNow } from './indexnow.mjs';

/** 옛 넷프로 config.php 의 $zum_code 와 같은 순서·코드. */
export const ZUM_SECTIONS = {
  '01': '정치', '02': '사회(전국)', '03': '경제', '04': '국제', '05': '스포츠',
  '06': '연예', '07': '문화', '08': 'IT.과학', '09': '사설.칼럼', '00': '종합',
};

/** 옛 넷프로 config.php 의 $rankey_channel (관리 화면 안내용). */
export const RANKEY_CHANNELS = {
  politics: '정치', sports: '스포츠', economy: '경제', life: '생활.문화', society: '사회',
  it: 'IT.과학', industry: '산업', world: '세계', entertainment: '연예', opinion: '오피니언',
  video: '동영상', etc: '기타',
};

export const RANKEY_DEFAULT_ENDPOINT = 'http://newsrankey.com/api/index.php';

const KST_OFFSET_MS = 9 * 3600 * 1000;
const pad2 = (n) => String(n).padStart(2, '0');

/** ISO(UTC) → 옛 넷프로 DB 표기와 같은 KST 'YYYY-MM-DD HH:MM:SS'. */
export function kstStamp(iso) {
  const t = Date.parse(iso == null ? '' : iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t + KST_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}

/** ISO(UTC) → KST 날짜 'YYYY-MM-DD'. */
function kstDate(iso) {
  const s = kstStamp(iso);
  return s ? s.slice(0, 10) : '';
}

/** CDATA 안에 들어갈 수 없는 ']]>' 를 안전하게 분리한다. */
function cdata(value) {
  return String(value == null ? '' : value).replace(/]]>/g, ']]]]><![CDATA[>');
}

function xmlText(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** 기사 본문(평문 + 가끔 섞인 <img>/HTML) → 제휴사에 보낼 태그 없는 텍스트. */
export function htmlToText(html) {
  return String(html == null ? '' : html)
    .replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<img\b[^>]*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#0*39;/gi, "'").replace(/&amp;/gi, '&')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function zumSectionOf(settings) {
  const code = String((settings && settings.zum_feed_section) || '').trim();
  return Object.prototype.hasOwnProperty.call(ZUM_SECTIONS, code) ? code : '01';
}

/* ---------------------------------- v14.89: ZUM 섹션 코드 자동 매핑 ---------------------------------- */
// 옛 넷프로는 모든 기사에 관리자 기본값($zum_code) 하나만 찍어 보냈다.
// v14.89부터는 기사의 섹션(2차 → 1차 이름·슬러그)을 보고 ZUM 코드를 기사마다 자동으로 고른다.
//   · 규칙은 위에서부터 먼저 맞는 것을 쓴다(사설·칼럼 → IT·과학 → 스포츠 → 문화 → 연예 → 국제 → 경제 → 사회 → 정치 → 종합).
//     ‘문화·연예’처럼 둘을 합친 섹션은 문화(07)로 간다.
//   · 괄호·가운뎃점·공백을 뺀 이름으로 부분 일치(예: ‘정치·행정’ → 정치), 영어 슬러그는 단어 경계로 일치(politics → 정치).
//   · 지역(세종시·충남도·천안시…), 지역 보도자료처럼 매핑할 ZUM 섹션이 없는 기사는 설정된 기본값 zum_feed_section 으로 보낸다.
export const ZUM_SECTION_RULES = [
  { code: '09', ko: ['사설', '칼럼', '오피니언', '기자수첩', '특별기고', '기고', '논설', '만평', '시론', '시평', '논단', '데스크', '인터뷰'], en: ['opinion', 'column', 'editorial', 'interview', 'reporter-note', 'reporternote', 'guest', 'desk'] },
  { code: '08', ko: ['과학', '테크', '기술', '디지털', '인공지능', '로봇', '반도체', '바이오', '정보통신', '전자', '소프트웨어', '게임'], en: ['it', 'tech', 'science', 'digital', 'ai', 'software', 'game', 'mobile'] },
  { code: '05', ko: ['스포츠', '축구', '야구', '농구', '배구', '골프', '올림픽', '체육', '마라톤', '씨름', '테니스'], en: ['sports', 'sport', 'football', 'baseball', 'golf'] },
  { code: '07', ko: ['문화', '예술', '공연', '전시', '미술', '음악', '문학', '도서', '책', '축제', '여행', '기행', '픽기행', '굿라이프', '패션', '음식', '맛집', '라이프'], en: ['culture', 'life', 'goodlife', 'trip', 'travel', 'art', 'food'] },
  { code: '06', ko: ['연예', '가요', '아이돌', '드라마', '영화', '셀럽', '스타'], en: ['entertainment', 'celebrity', 'kpop'] },
  { code: '04', ko: ['국제', '세계', '해외', '글로벌', '외교', '통일', '북한', '미국', '중국', '일본', '유럽'], en: ['world', 'global', 'international', 'foreign'] },
  { code: '03', ko: ['경제', '산업', '기업', '금융', '증권', '주식', '부동산', '유통', '소비', '창업', '일자리', '재계', '무역', '수출', '물가'], en: ['economy', 'business', 'finance', 'market', 'industry'] },
  { code: '02', ko: ['사회', '사건', '사고', '법조', '법원', '검찰', '경찰', '소방', '재난', '안전', '복지', '보건', '의료', '환경', '노동', '인권', '교육', '학교', '대학', '입시', '종교', '날씨'], en: ['society', 'education', 'social', 'crime', 'health', 'environment'] },
  { code: '01', ko: ['정치', '국회', '정당', '정부', '행정', '대통령', '청와대', '선거', '의회', '의정', '자치', '여당', '야당'], en: ['politics', 'government', 'assembly'] },
  { code: '00', ko: ['종합', '기획', '특집', '이슈', '현장', '포토', '사진', '영상'], en: ['general', 'special', 'issue', 'field', 'photo', 'video', 'tv'] },
];

function latinTokenMatch(text, kw) {
  const escaped = String(kw).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(?:^|[^a-z0-9])' + escaped + '(?:[^a-z0-9]|$)').test(text);
}

/**
 * 기사 섹션(2차 이름·슬러그, 1차 이름·슬러그) → ZUM 코드. 규칙에 없으면 ''(매핑 없음).
 * @param {{categoryName?:string, categorySlug?:string, parentName?:string, parentSlug?:string}} info
 */
export function zumCodeForCategory(info = {}) {
  const names = [info.categoryName, info.parentName].map((s) => String(s == null ? '' : s).trim()).filter(Boolean);
  const slugs = [info.categorySlug, info.parentSlug].map((s) => String(s == null ? '' : s).trim().toLowerCase()).filter(Boolean);
  // v14.89: 한글은 괄호·가운뎃점·공백으로 나눈 낱말 단위로만 맞춘다(부분 문자열 금지) —
  //   ‘대전시’가 ‘전시’(문화)로 잘못 잡히는 오탐을 막기 위함. 낱말이 키워드와 같거나 키워드로 시작하면 일치(예: 정치·행정 → 정치, 교육청 → 교육).
  const nameTokens = names.map((s) => s.toLowerCase().split(/[\s·.,\-_/()[\]{}'"~!?]+/).filter(Boolean));
  const lowers = [...names.map((s) => s.toLowerCase()), ...slugs];
  for (const rule of ZUM_SECTION_RULES) {
    for (const kw of rule.ko || []) {
      if (nameTokens.some((toks) => toks.some((t) => t === kw || (kw.length >= 2 && t.startsWith(kw))))) return rule.code;
    }
    for (const kw of rule.en || []) if (lowers.some((l) => latinTokenMatch(l, kw))) return rule.code;
  }
  return '';
}

/** 기사 1건의 ZUM 코드 — 섹션에 맞는 코드가 있으면 그것, 없으면 설정 기본값(zum_feed_section). */
export function zumSectionForArticle(article, settings) {
  const mapped = zumCodeForCategory({
    categoryName: article && article.category_name,
    categorySlug: article && article.category_slug,
    parentName: article && article.parent_category_name,
    parentSlug: article && article.parent_category_slug,
  });
  return mapped || zumSectionOf(settings);
}

function positiveInt(raw, fallback, max) {
  const n = parseInt(String(raw == null ? '' : raw).trim(), 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return max && n > max ? max : n;
}

/**
 * ZUM 제휴 XML 본문을 만든다(순수 함수 — 테스트용).
 * @param {object} db 테넌트 SQLite (DatabaseSync)
 * @param {object} settings getAllSettings(db)
 * @param {{page?:any, limit?:any, range?:any, nowMs?:number}} opts
 */
export function buildZumXml(db, settings, opts = {}) {
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const nowIsoStr = new Date(nowMs).toISOString();
  const page = positiveInt(opts.page, 1);
  const limit = positiveInt(opts.limit, 100, 1000);
  const offset = (page - 1) * limit;
  const fallbackCode = zumSectionOf(settings);
  const siteUrl = siteUrlOf(settings || {});

  // 12-31 장애처럼 28만 건 본문 테이블을 전수 스캔하면 이벤트 루프가 멈춘다.
  // 상태·날짜 인덱스(idx_articles_status(status, published_at) · created_at · updated_at)를 타는
  // 가벼운 조회 몇 개로 나눠 가져온 뒤 JS에서 합쳐 정렬한다.
  //   · 공개 기사(published) : status·published_at 인덱스 스캔으로 최신순 상위만 읽음(본문 포함)
  //   · 해제된 엠바고        : status='embargo' 부분(소수)만 스캔
  //   · range(분)           : 옛 zum.php 처럼 created_at(등록) 또는 updated_at(수정) 이 그 날짜(KST) 이후인 기사만
  const rangeRaw = parseInt(String(opts.range == null ? '' : opts.range).trim(), 10);
  const hasRange = Number.isFinite(rangeRaw) && rangeRaw > 0;
  let cutIso = '';
  if (hasRange) {
    const cutDate = kstDate(new Date(nowMs - rangeRaw * 60 * 1000).toISOString());
    cutIso = new Date(`${cutDate}T00:00:00+09:00`).toISOString();
  }

  // v14.89: 섹션 자동 매핑을 위해 기사 카테고리(2차 이름·슬러그, 1차 이름·슬러그)를 함께 읽는다.
  const COLS = 'a.id, a.title, a.body, a.image, a.image_alt, a.image_caption, a.published_at, a.created_at, a.updated_at, a.category_id, c.name AS category_name, c.slug AS category_slug, p.name AS parent_category_name, p.slug AS parent_category_slug';
  const JOINS = ' LEFT JOIN categories c ON c.id = a.category_id LEFT JOIN categories p ON p.id = c.parent_id';
  const byId = new Map();
  const addRows = (rows) => { for (const r of rows) byId.set(Number(r.id), r); };
  const need = Math.min(offset + limit, 20000); // 지나치게 깊은 페이지 요청은 상한

  if (!hasRange) {
    addRows(db.prepare(`SELECT ${COLS} FROM articles a${JOINS}
      WHERE a.status = 'published' AND a.published_at IS NOT NULL
      ORDER BY a.published_at DESC, a.id DESC LIMIT ?`).all(need));
    // published_at 없는 예외 기사(주로 오래된 이관분)도 놓치지 않게 created_at 순으로 보충
    addRows(db.prepare(`SELECT ${COLS} FROM articles a${JOINS}
      WHERE a.status = 'published' AND a.published_at IS NULL
      ORDER BY a.created_at DESC, a.id DESC LIMIT ?`).all(need));
  } else {
    // created_at 인덱스 — 그 날짜(KST) 이후 등록된 기사
    addRows(db.prepare(`SELECT ${COLS} FROM articles a INDEXED BY idx_articles_created_at${JOINS}
      WHERE a.status = 'published' AND a.created_at >= ?
      ORDER BY a.published_at DESC, a.id DESC LIMIT ?`).all(cutIso, need));
    // updated_at 인덱스 — 그 날짜 이후 수정된 기사(이미 읽은 기사는 합칠 때 중복 제거)
    addRows(db.prepare(`SELECT ${COLS} FROM articles a INDEXED BY idx_articles_updated_at${JOINS}
      WHERE a.status = 'published' AND a.updated_at >= ?
      ORDER BY a.published_at DESC, a.id DESC LIMIT ?`).all(cutIso, need));
  }
  // 해제 시각이 지난 엠바고 — status='embargo' 부분만
  {
    let sql = `SELECT ${COLS} FROM articles a${JOINS}
      WHERE a.status = 'embargo' AND a.embargo_at IS NOT NULL AND a.embargo_at <= ?`;
    const p = [nowIsoStr];
    if (hasRange) { sql += ' AND (a.created_at >= ? OR a.updated_at >= ?)'; p.push(cutIso, cutIso); }
    sql += ' ORDER BY a.published_at DESC, a.id DESC LIMIT ?';
    p.push(need);
    addRows(db.prepare(sql).all(...p));
  }

  const timeOf = (r) => {
    const t = Date.parse(r.published_at || r.created_at || '');
    return Number.isFinite(t) ? t : 0;
  };
  const rows = [...byId.values()].sort((x, y) => {
    const d = timeOf(y) - timeOf(x);
    return d !== 0 ? d : Number(y.id) - Number(x.id);
  }).slice(offset, offset + limit);

  const name = String((settings && settings.site_name) || '').trim();
  const fallbackImage = absUrl(settings || {}, (settings && settings.og_image) || '/pwa-icon/512.png');
  let xml = "<?xml version='1.0' encoding='UTF-8' ?>\n";
  xml += '<zum>\n<channel>\n';
  xml += `<name><![CDATA[ ${cdata(name)} ]]></name>\n`;
  xml += `<url>${xmlText(siteUrl)}</url>\n`;
  xml += '</channel>\n';

  for (const a of rows) {
    const report = kstStamp(a.created_at || a.published_at); // 옛 report_date = wr_datetime(등록 시각)
    const createdMs = Date.parse(a.created_at || '');
    const updatedMs = Date.parse(a.updated_at || '');
    const modified = Number.isFinite(createdMs) && Number.isFinite(updatedMs) && updatedMs > createdMs;
    const image = absUrl(settings || {}, a.image || firstBodyImage(a.body) || '') || fallbackImage;
    const url = absUrl(settings || {}, `/article/${a.id}`);
    xml += '<news>\n';
    xml += `<newsId>${a.id}</newsId>\n`;
    xml += `<status>${modified ? 'U' : 'I'}</status>\n`;
    xml += `<report_date>${report}</report_date>\n`;
    if (modified) xml += `<modify_date>${kstStamp(a.updated_at)}</modify_date>\n`;
    xml += `<code>${zumSectionForArticle(a, settings) || fallbackCode}</code>\n`;
    xml += `<title><![CDATA[ ${cdata(a.title)} ]]></title>\n`;
    xml += `<content><![CDATA[ ${cdata(htmlToText(a.body))} ]]></content>\n`;
    xml += `<image><![CDATA[ ${cdata(image)} ]]></image>\n`;
    xml += `<url><![CDATA[ ${cdata(url)} ]]></url>\n`;
    xml += '</news>\n';
  }
  xml += '</zum>\n';
  return xml;
}

/** ZUM 피드 사용 여부 — 관리자 설정 zum_feed_enabled=1 또는 환경변수 ZUM_FEED_ENABLED=1. */
export function zumFeedEnabled(settings, env = process.env) {
  return String((settings && settings.zum_feed_enabled) || '') === '1' || String(env.ZUM_FEED_ENABLED || '') === '1';
}

/** GET /bbs/zum.php — 옛 넷프로와 같은 헤더·본문으로 응답한다(꺼져 있으면 404). */
export function zumFeed(ctx, res, query) {
  const settings = ctx.settings || {};
  if (!zumFeedEnabled(settings)) return sendText(res, 404, 'Not found');
  const xml = buildZumXml(ctx.db, settings, {
    page: query && query.get ? query.get('page') : '',
    limit: query && query.get ? query.get('limit') : '',
    range: query && query.get ? query.get('range') : '',
    nowMs: Date.now(),
  });
  send(res, 200, xml, {
    'Content-Type': 'text/xml;charset=utf-8',
    'Cache-Control': 'no-cache, must-revalidate',
    'Pragma': 'no-cache',
  });
  return undefined;
}

/* ---------------------------------- 뉴스랭키 ---------------------------------- */

/** 뉴스랭키 인증키(환경변수 전용). 값은 절대 로그·화면·DB에 남기지 않는다. */
export function rankeyKey(env = process.env) {
  return String(env.NEWSRANKEY_KEY || '').trim();
}

export function rankeyConfigured(env = process.env) {
  return !!rankeyKey(env);
}

export function rankeyEndpoint(env = process.env) {
  const v = String(env.NEWSRANKEY_ENDPOINT || '').trim();
  return v || RANKEY_DEFAULT_ENDPOINT;
}

// 옛 rankey_post(): wr_code 가 30·40·50·60·80 이면 그 값, 아니면 wr_d_code 로 채널을 정했다.
// 새 온조 카테고리 slug 로 같은 규칙을 옮긴다.
const RANKEY_TOP_CHANNEL = { field: 'society', special: 'project', photo: 'photo', video: 'video', goodlife: 'life' };
const RANKEY_LEAF_CHANNEL = {
  politics: 'politics', economy: 'economy', society: 'society', education: 'education', interview: 'person',
  sejong: 'chungcheong', chungnam: 'chungcheong', asan: 'chungcheong',
  opinion: 'contribution', 'reporter-note': 'reporternote', column: 'column',
};

/** 기사 카테고리(1차/2차 slug) → 뉴스랭키 channel(옛 rankey_post 매핑과 동일). 없으면 ''. */
export function rankeyChannelFor({ categorySlug = '', parentSlug = '', secondarySlug = '', secondaryParentSlug = '' } = {}) {
  const slug = String(categorySlug || '');
  const parent = String(parentSlug || '');
  if (RANKEY_TOP_CHANNEL[slug]) return RANKEY_TOP_CHANNEL[slug];
  if (RANKEY_TOP_CHANNEL[parent]) return RANKEY_TOP_CHANNEL[parent];
  if (RANKEY_LEAF_CHANNEL[slug]) return RANKEY_LEAF_CHANNEL[slug];
  const sec = String(secondarySlug || '');
  const secParent = String(secondaryParentSlug || '');
  if (RANKEY_TOP_CHANNEL[sec]) return RANKEY_TOP_CHANNEL[sec];
  if (RANKEY_LEAF_CHANNEL[sec]) return RANKEY_LEAF_CHANNEL[sec];
  if (RANKEY_LEAF_CHANNEL[secParent]) return RANKEY_LEAF_CHANNEL[secParent];
  return '';
}

/**
 * 옛 rankey_post() 가 보낸 POST 필드를 같은 이름·같은 뜻으로 만든다.
 * delete 는 옛 구현과 같이 auth_code·act·org_id 만 보낸다.
 */
export function buildRankeyPayload({ article, settings = {}, act = 'new', channel = '', authCode = '' } = {}) {
  const payload = { auth_code: String(authCode || ''), act, org_id: String(article && article.id != null ? article.id : '') };
  if (act === 'delete') return payload;
  const image = absUrl(settings, (article && (article.image || firstBodyImage(article.body))) || '');
  const alt = String((article && (article.image_alt || article.image_caption || article.title)) || '');
  const stamp = kstStamp((article && (article.published_at || article.created_at)) || '').replace(/[-: ]/g, '');
  payload.channel = channel;
  payload.org_url = absUrl(settings, `/article/${article.id}`);
  payload.datetime = stamp;
  payload.title = String((article && article.title) || '');
  payload.content = htmlToText(article && article.body);
  payload.writer_name = String((article && article.reporter) || '');
  payload.writer_email = String((article && article.reporter_email) || '');
  payload.img_url = image ? `<img src="${image}" alt="${alt}" title="${alt}">` : '';
  payload.img_desc = String((article && (article.image_caption || article.image_alt)) || '');
  return payload;
}

function loadRankeyArticle(db, id) {
  try {
    return db.prepare(`SELECT a.*, c.slug AS category_slug, c.parent_id AS category_parent_id,
        cp.slug AS parent_category_slug, sc.slug AS secondary_category_slug, scp.slug AS secondary_parent_category_slug
      FROM articles a
      LEFT JOIN categories c ON c.id = a.category_id
      LEFT JOIN categories cp ON cp.id = c.parent_id
      LEFT JOIN categories sc ON sc.id = a.secondary_category_id
      LEFT JOIN categories scp ON scp.id = sc.parent_id
      WHERE a.id = ?`).get(id) || null;
  } catch {
    return db.prepare('SELECT * FROM articles WHERE id = ?').get(id) || null;
  }
}

function lastRankeyLog(db, id) {
  try {
    return db.prepare('SELECT * FROM rankey_log WHERE article_id = ? AND ok = 1 ORDER BY id DESC LIMIT 1').get(id) || null;
  } catch {
    return null;
  }
}

function isPubliclyVisible(a, nowMs) {
  if (!a) return false;
  if (a.status === 'published') return true;
  if (a.status === 'embargo' && a.embargo_at && Number.isFinite(Date.parse(String(a.embargo_at))) && Date.parse(String(a.embargo_at)) <= nowMs) return true;
  return false;
}

function logRankey(db, entry) {
  try {
    db.prepare(`INSERT INTO rankey_log (article_id, act, channel, updated_at_marker, ok, http_status, response, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
      Number(entry.article_id) || 0, String(entry.act || ''), String(entry.channel || ''), String(entry.updated_at_marker || ''),
      entry.ok ? 1 : 0, Number(entry.http_status) || 0, String(entry.response || '').slice(0, 500), nowIso(),
    );
  } catch (e) {
    console.warn('[rankey] log failed:', e && e.message ? e.message : e);
  }
}

/**
 * 기사 1건을 뉴스랭키로 보낸다(환경변수 NEWSRANKEY_KEY 가 없으면 아무것도 하지 않음).
 *  · 공개(published 또는 해제 시각이 지난 embargo) → 처음이면 new, 이전 전송 뒤 바뀌었으면 update
 *  · 비공개로 내려갔거나 삭제됨 → 이전에 보낸 적이 있으면 delete
 *  · 같은 상태로 다시 호출되면 중복 전송하지 않는다(rankey_log).
 * 인증키·요청 본문은 로그에 남기지 않는다.
 */
export async function rankeySyncArticle(ctx, articleId, opts = {}) {
  const env = opts.env || process.env;
  const key = rankeyKey(env);
  if (!key) return { skipped: 'no_key' };
  const db = ctx.db;
  const settings = ctx.settings || {};
  if (String(settings.rankey_enabled || '1') === '0') return { skipped: 'disabled' };
  const id = Number(articleId) || 0;
  if (!id) return { skipped: 'no_id' };
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const article = loadRankeyArticle(db, id);
  const last = lastRankeyLog(db, id);
  const visible = isPubliclyVisible(article, nowMs);

  let act = '';
  if (!visible) {
    if (last && last.act !== 'delete') act = 'delete';
    else return { skipped: 'not_public' };
  } else if (!last || last.act === 'delete') {
    act = 'new';
  } else if (String(last.updated_at_marker || '') === String(article.updated_at || '')) {
    return { skipped: 'unchanged' };
  } else {
    act = 'update';
  }

  const channel = act === 'delete' ? String((last && last.channel) || '') : rankeyChannelFor({
    categorySlug: article.category_slug || '', parentSlug: article.parent_category_slug || '',
    secondarySlug: article.secondary_category_slug || '', secondaryParentSlug: article.secondary_parent_category_slug || '',
  });
  const payload = buildRankeyPayload({
    article: article || { id }, settings, act, channel, authCode: key,
  });

  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  let httpStatus = 0;
  let ok = false;
  let responseText = '';
  try {
    if (typeof fetchImpl !== 'function') throw new Error('fetch unavailable');
    const res = await fetchImpl(rankeyEndpoint(env), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
      body: new URLSearchParams(payload).toString(),
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined,
    });
    httpStatus = Number(res && res.status) || 0;
    ok = !!res && res.ok;
    try { responseText = String(await res.text()); } catch { responseText = ''; }
  } catch (e) {
    responseText = String((e && e.message) || e || 'fetch_error');
  }
  logRankey(db, {
    article_id: id, act, channel, updated_at_marker: article && article.updated_at ? article.updated_at : '',
    ok, http_status: httpStatus, response: responseText,
  });
  console.log(`[rankey] #${id} act=${act} channel=${channel || '-'} ok=${ok} status=${httpStatus}`);
  return { sent: true, act, ok, httpStatus };
}

/** 기사 저장·수정·삭제 응답을 막지 않도록 다음 틱에 뉴스랭키·IndexNow 로 보낸다. */
export function notifyArticleChanged(ctx, articleId) {
  try {
    Promise.resolve().then(() => rankeySyncArticle(ctx, articleId)).catch((e) => {
      console.warn('[rankey] notify failed:', e && e.message ? e.message : e);
    });
  } catch { /* ignore */ }
  // v14.86: IndexNow 실시간 색인 알림(공개 기사 저장·수정·내림·삭제만 · 응답은 막지 않음)
  notifyIndexNow(ctx, articleId);
}

/**
 * 해제 시각이 지난 엠바고 기사 중 아직 뉴스랭키로 보내지 않은 것을 보낸다(자동 공개분).
 * 서버의 30초 미디어 스윕과 함께 호출된다.
 */
export async function rankeySweepDue(tenant, opts = {}) {
  try {
    const env = opts.env || process.env;
    if (!rankeyKey(env)) return 0;
    if (!tenant || !tenant.db) return 0;
    const db = tenant.db;
    const nowIsoStr = new Date(Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()).toISOString();
    const rows = db.prepare(`SELECT a.id FROM articles a
      WHERE a.status = 'embargo' AND a.embargo_at IS NOT NULL AND a.embargo_at <= ?
        AND NOT EXISTS (SELECT 1 FROM rankey_log l WHERE l.article_id = a.id AND l.ok = 1)
      ORDER BY a.embargo_at ASC LIMIT 20`).all(nowIsoStr);
    const settings = opts.settings || getAllSettings(db);
    let n = 0;
    for (const r of rows) {
      const out = await rankeySyncArticle({ db, settings, tenant }, Number(r.id), opts);
      if (out && out.sent) n += 1;
    }
    return n;
  } catch (e) {
    console.warn('[rankey] sweep failed:', e && e.message ? e.message : e);
    return 0;
  }
}

