// Per-tenant SQLite schema, settings, plans and shared queries.

export const PLANS = {
  '20GB': 20 * 1024 ** 3,
  '30GB': 30 * 1024 ** 3,
  '50GB': 50 * 1024 ** 3,
};

export function planLimitBytes(plan) {
  const key = String(plan || '').trim().toUpperCase();
  if (PLANS[key]) return PLANS[key];
  const m = /^(\d+(?:\.\d+)?)\s*(GB|TB|MB)$/i.exec(key);
  if (m) {
    const n = parseFloat(m[1]);
    const unit = m[2].toUpperCase();
    if (unit === 'TB') return n * 1024 ** 4;
    if (unit === 'GB') return n * 1024 ** 3;
    return n * 1024 ** 2;
  }
  return PLANS['30GB'];
}

export const SITE_TYPES = {
  classic: { code: 'A', name: '정통 종합형', en: 'Classic', desc: '3단 헤드라인 + 서브뉴스 + 우측 랭킹 + 전체 폭 3열 카테고리·지역 4칸 멀티 칼럼. 지역 종합 인터넷신문 표준.' },
  magazine: { code: 'B', name: '모던 와이드형', en: 'Magazine Wide', desc: '1440px 와이드 컨테이너 + 밝은 헤더 + 풀폭 롤링 헤드라인 + 4열 카드 그리드 + 영상·포토 갤러리. 문화·매거진·전문지.' },
  briefing: { code: 'C', name: '속보 브리핑형', en: 'Briefing', desc: '최상단 최신 뉴스 바 + 기사형 목록(왼쪽 큰 사진·오른쪽 요약) + 우측 오피니언·인기 기사. 정치·행정·경제·정책.' },
  feed: { code: 'D', name: '트렌디 피드형', en: 'Trendy Feed', desc: '해외 매거진형 에디토리얼 커버 — 로고·메뉴 1줄 슬림 헤더(티커·유틸바 없음) + 사진 위 글씨 없는 대형 타이포그래피 커버(카테고리 배지·제목·요약·기사 읽기) + 3단 비대칭 브리핑 + 2~3열 피드 + 영상·쇼츠 스트립 + 하단 3칸 밴드.' },
};

// 영상·포토 섹션 placement on the home page (types A·B·C·D all honour this).
export const VIDEO_SECTION_POSITIONS = {
  after_hero: { name: '헤드라인 바로 아래', desc: '톱기사·히어로 다음, 최신 뉴스·카테고리 위에 영상·포토 섹션을 배치' },
  after_latest: { name: '최신 뉴스 아래 (기본)', desc: '최신 뉴스 다음, 카테고리 섹션 위에 배치 (브리핑형 C는 기사 목록 아래)' },
  bottom: { name: '카테고리 아래 (맨 아래)', desc: '카테고리별 뉴스 섹션 다음, 메인 맨 아래에 배치' },
};

// ‘영상’ 섹션 폭 — 본문 칼럼 폭(기본) 또는 양옆 전체 폭(카테고리별 뉴스·지역 4칸처럼 100%)
export const VIDEO_SECTION_WIDTHS = {
  content: { name: '본문 폭 (기본)', desc: '왼쪽 본문 칼럼 안에 배치 — 오른쪽 사이드바 옆까지 차지' },
  full: { name: '양옆 전체 폭 (꽉 차게)', desc: '본문·사이드바 아래 전체 폭(100%)으로 시원하게 꽉 차게 배치' },
};

// v15.00: 영상판 표시 방식 — 'both'(롱폼 16:9 + 쇼츠 9:16 둘 다, 탭으로 구분 · 기본) | 'wide'(롱폼만) | 'shorts'(쇼츠만).
//   settings 테이블에 문자열 하나로 저장한다(스키마 변경 0). 홈 영상 섹션도 같은 비율만 노출한다.
export const VIDEO_PAGE_MODES = {
  both: { name: '롱폼 + 쇼츠 둘 다', desc: '영상판 위에 [전체] · [롱폼 (16:9)] · [쇼츠 (9:16)] 탭 — 전체에서는 비율별 섹션으로 나눠 보여 줍니다 (기본)' },
  wide: { name: '롱폼 (16:9)만', desc: '영상판에 가로(16:9) 롱폼 영상만 보여 줍니다 — 쇼츠는 숨김 · 탭 없음' },
  shorts: { name: '쇼츠 (9:16)만', desc: '영상판에 세로(9:16) 쇼츠 영상만 보여 줍니다 — 롱폼은 숨김 · 탭 없음' },
};
export function videoPageMode(settings) {
  const m = String((settings && settings.video_page_mode) || '').trim().toLowerCase();
  return Object.hasOwn(VIDEO_PAGE_MODES, m) ? m : 'both';
}

export const BANNER_POSITIONS = {
  top: { name: '헤드라인 아래 · 본문 상단', where: '메인은 헤드라인(히어로) 아래 · 기사·목록은 본문 맨 위 (권장 1200×150 · 가로 꽉 참)' },
  header: { name: '헤더 띠배너', where: '헤더 오른쪽 로고 옆 (권장 320×96 · 표시 최대 높이 48px)' },
  side: { name: '우측 사이드바 배너', where: '오른쪽 사이드바 상단 · 많이 본 뉴스 바로 위 (표시 300×80 · 권장 제작 600×160(2배 고해상도) · 모바일 ≤680px 숨김)' },
  strip: { name: '상단 2열 띠배너', where: '헤드라인·섹션 사이 가로 전체 폭, 2개면 2열 나란히 (권장 1120×160 · 표시 약 568×80)' },
  section: { name: '섹션 아래 띠배너 (2~3열)', where: '홈 섹션(현장n이슈 등) 바로 아래 2~3열 나란히 (권장 746×156 · 표시 3열 373×78 고정, 2열 568×78)' }, // v14.38
  main_mid: { name: '메인 중간 가로 광고', where: '홈 2단 밴드 왼쪽 본문 칼럼 맨 아래(기사 아래·제보 박스 왼쪽 옆, 표시 728×90 이내 · 권장 제작 728×90 · AdSense 수동 단위 지원)' }, // v14.44
  home_bottom: { name: '메인 하단 배너', where: '홈 맨 아래 · 신문사 소개(푸터) 위 (권장 728×90 · 970×90)' }, // v14.44
  article_mid: { name: '기사 본문 배너 (중간)', where: '4문단 이상 기사 본문 3문단 뒤 1칸 삽입 (권장 1200×180 · 가로 꽉 참 · PC/모바일 단위 별도 지정)' },
  article_bottom: { name: '기사 본문 배너 (하단)', where: '기사 본문 아래·관련기사 위 (권장 1200×180 · 가로 꽉 참)' },
  list_bottom: { name: '목록 하단 배너', where: '카테고리·전체기사·검색 목록 맨 아래 페이지 넘김 아래 (모바일 320×100 · PC는 PC 전용 배너만)' }, // v15.38
  popup: { name: '메인 팝업', where: '메인 첫 화면 레이어 팝업 (권장 480×600 · 500×500, 오늘 하루 안 보기 지원)' },
  wing_left: { name: '좌측 날개 배너', where: 'PC 넓은 화면 왼쪽 고정·스크롤 따라감 (권장 160×600)' },
  wing_right: { name: '우측 날개 배너', where: 'PC 넓은 화면 오른쪽 고정·스크롤 따라감 (권장 160×600)' },
};

export const CATEGORY_SLUG_HINTS = {
  '정치': 'politics', '경제': 'economy', '사회': 'society', '문화': 'culture', '오피니언': 'opinion', '지역': 'local',
  '스포츠': 'sports', '교육': 'education', '연예': 'entertainment', '생활': 'life', '국제': 'world', '기획': 'feature',
  '포토': 'photo', '포토뉴스': 'photo', '영상': 'video', '칼럼': 'column', '특집': 'special',
  '세종': 'sejong', '천안': 'cheonan', '아산': 'asan', '충남': 'chungnam',
};

// 상위 카테고리(2차 메뉴가 있는 카테고리) 아래 하위 메뉴가 펼쳐지는 방식.
export const SUBMENU_STYLES = {
  horizontal: { name: '가로 한 줄 펼침', desc: '상단 메뉴 아래 가로 한 줄 띠로 하위 메뉴를 나란히 펼칩니다 (예: 지역 ▸ 세종 · 천안 · 아산 · 충남)' },
  dropdown: { name: '세로 드롭다운', desc: '상단 메뉴 바로 아래에 세로 목록 드롭다운으로 펼칩니다' },
};

export const DEFAULT_SETTINGS = {
  site_name: '',
  site_name_en: '',
  tagline: '',
  // v14.82: 검색 노출용 사이트 소개문(홈 meta description·og:description) — 비우면 태그라인을 쓴다.
  site_description: '',
  // v14.82: 관리자 로그인·회원가입 화면 배경·버튼 테마 색(선택) — 비우면 대표색(brand_color) 그대로.
  // v14.83: 같은 값이 관리자 CMS 전체 테마(상단 바·버튼·강조 카드·탭·링크·포커스) 색으로도 쓰인다.
  login_bg_color: '',
  domain: '',
  site_url: '',
  logo_url: '',
  logo_light_url: '',
  logo_has_tagline: '',
  copyright_year: '',
  open_reporting: '',
  footer_inc_badge: '', // v14.36: 푸터 맨 아래 인터넷신문윤리위원회 자율심의 배지(1=표시 · 기본 숨김)
  header_logo_center: '',
  header_logo_pos: '',
  favicon_url: '',
  brand_color: '#1E3A8A',
  accent_color: '#F97316',
  site_type: 'classic',
  reg_number: '',
  reg_date: '',
  publisher: '',
  editor: '',
  youth_protector: '',
  ombudsman: '',
  about_text: '',
  about_values: '',
  publisher_photo_url: '',
  address: '',
  address_branch: '',
  address_branch_label: '',
  phone: '',
  fax: '',
  email: '',
  email_alt: '',
  map_url: '',
  sns_x_url: '',
  sns_facebook_url: '',
  sns_youtube_url: '',
  business_number: '',
  site_verification_naver: '',
  site_verification_google: '',
  og_image: '',
  use_name_prefix: '1',
  show_ai_summary: '0',
  // v14.89: 신규 기사 초기 조회수 — 새 기사를 저장할 때 views 시작값(관리자 화면에만 보임 · 기본 0).
  initial_views: '0',
  // v14.89: 홈 ‘탑뉴스’ 자동 선정에서 뺄 지역 — 쉼표 구분 슬러그·지역명(예: seosan,taean,boryeong · 서산,태안). 비어 있으면 제외 없음.
  top_news_exclude_regions: '',
  article_comments_enabled: '1',
  default_status: 'published',
  video_section_position: 'after_latest',
  video_section_width: 'content',
  // v14.14: 영상 카테고리 slug(예: 굿뉴스TV → 'video') — 그 카테고리 메뉴·목록은 /videos 온조 영상 템플릿으로 연결된다.
  video_category_slug: '',
  // v14.14: 메인 화면 별도 ‘영상’ 섹션 — '' 자동(영상 카테고리를 지정하면 숨김) · '1' 표시 · '0' 숨김
  home_video_section: '',
  // v15.00: 영상판 표시 방식 — 'both' 롱폼(16:9)+쇼츠(9:16) 탭으로 구분(기본) · 'wide' 롱폼만 · 'shorts' 쇼츠만
  video_page_mode: 'both',
  submenu_style: 'horizontal',
  nav_hidden_slugs: '',
  nav_all_label: '전체',
  enable_translate: '1',
  ranking_days: '15',
  // v14.12 서브면 우측 사이드바 카테고리 섹션 4개(카테고리 slug). 비우면 상위 카테고리 순으로 자동.
  side_cat_1: '',
  side_cat_2: '',
  side_cat_3: '',
  side_cat_4: '',
  hero_right_category_slug: 'politics',
  donation_enabled: '1',
  donation_bank: '',
  donation_account: '',
  donation_holder: '',
  donation_note: '',
  plan: '30GB',
  api_key: '',
  adsense_client_id: '',
  adsense_txt: '',
  // v14.20: D타입 홈 모듈 배열(JSON) — 비어 있으면 기본 모듈 순서 사용
  home_modules: '',
  // v14.25: 마우스 커서를 따라다니는 캐릭터(온조 친구) — 고객사가 /admin/settings 에서 켜고 이미지를 고른다
  cursor_pet_enabled: '0',
  cursor_pet_type: 'reporter',
  // v14.33: AI 기사 작성 월 한도(건) — 비어 있으면 기본 300건. 서버(ai.mjs)에서만 읽는다.
  ai_monthly_limit: '300',
  // v14.85: 포털 제휴 — ZUM 검색제휴 XML 피드(/bbs/zum.php, 기본 꺼짐) · 전송 섹션 코드(기본 '01' 정치)
  zum_feed_enabled: '0',
  zum_feed_section: '01',
  // v14.85: 뉴스랭키 전송 스위치(환경변수 NEWSRANKEY_KEY 가 있어야 실제 전송 · 기본 켬)
  rankey_enabled: '1',
  // v14.86: IndexNow 실시간 색인 알림 — 기본 켬 · 키는 비어 있으면 32자리 16진수 자동 발급(환경변수 INDEXNOW_KEY 우선)
  indexnow_enabled: '1',
  indexnow_key: '',
  // v15.12: 사진 워터마크 — 전체 기본 설정(기본 OFF) · 기사별 체크박스의 기본값
  // v15.13: 기본 종류는 로고(__site_logo__ = 사이트 로고 자동 참조) · 로고 색상 흰색(white) · 하단 여백 6.5% 상향
  watermark_enabled: '0',
  watermark_type: 'logo',
  watermark_text: '',
  watermark_logo: '__site_logo__',
  watermark_logo_tone: 'white',
  watermark_opacity: '35',
  watermark_position: 'br',
  watermark_size: 'md',
  // v14.99: 🔴 LIVE 생중계 — 홈 맨 위 16:9 생중계 창 + 자동 OFF 안전장치(기본 OFF · 타이머 기본 2시간)
  live_enabled: '0',
  live_url: '',
  live_title: '',
  live_started_at: '',
  live_auto_off_hours: '2',
  live_channel_id: '',
};

// v14.25: 마우스 커서를 따라다니는 온조 친구(캐릭터) — work/onjo-web(onjo.kr) mascots 와 동일한 4종.
// 파일은 src/public/mascots/ 에 있어 /assets/mascots/<file> 로 서빙된다.
export const CURSOR_PET_TYPES = {
  reporter: { file: 'onjosae-reporter.png', label: '기자 온조새', desc: '주황 베레모 + PRESS 기자증' },
  bowtie: { file: 'onjosae-bowtie.png', label: '나비넥타이 온조새', desc: '나비넥타이 차림' },
  headband: { file: 'onjosae-headband.png', label: '머리띠 온조새', desc: '머리띠 차림' },
  cat: { file: 'mascot-cat.svg', label: '까만 고양이', desc: '까만 고양이' },
};

export function cursorPetType(settings) {
  const t = String((settings && settings.cursor_pet_type) || '');
  return Object.hasOwn(CURSOR_PET_TYPES, t) ? t : 'reporter';
}

export function cursorPetUrl(settings) {
  return `/assets/mascots/${CURSOR_PET_TYPES[cursorPetType(settings)].file}`;
}

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);
-- v15.12: 기사별 사진 워터마크 체크 상태(apply)와 마지막 합성 기록(applied · applied_image)
CREATE TABLE IF NOT EXISTS article_watermarks (
  article_id INTEGER PRIMARY KEY,
  apply INTEGER NOT NULL DEFAULT 0,
  applied INTEGER NOT NULL DEFAULT 0,
  applied_image TEXT NOT NULL DEFAULT '',
  applied_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  parent_id INTEGER DEFAULT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  external_id TEXT,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  ai_summary TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  related_ids TEXT NOT NULL DEFAULT '',
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  secondary_category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  region_primary TEXT NOT NULL DEFAULT '',
  region_secondary TEXT NOT NULL DEFAULT '',
  reporter TEXT NOT NULL DEFAULT '',
  reporter_email TEXT NOT NULL DEFAULT '',
  author_user_id INTEGER DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'published',
  embargo_at TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  image TEXT NOT NULL DEFAULT '',
  image_caption TEXT NOT NULL DEFAULT '',
  image_credit TEXT NOT NULL DEFAULT '',
  image_alt TEXT NOT NULL DEFAULT '',
  image_sha256 TEXT NOT NULL DEFAULT '',
  image_input_sha256 TEXT NOT NULL DEFAULT '',
  image_empty_confirmed INTEGER NOT NULL DEFAULT 0,
  image_layout TEXT NOT NULL DEFAULT '',
  image_align TEXT NOT NULL DEFAULT '',
  image_width INTEGER NOT NULL DEFAULT 0,
  body_layout TEXT NOT NULL DEFAULT '',
  body_align TEXT NOT NULL DEFAULT 'justify',
  is_top INTEGER NOT NULL DEFAULT 0,
  is_breaking INTEGER NOT NULL DEFAULT 0,
  is_main_photo INTEGER NOT NULL DEFAULT 0,
  is_main_video INTEGER NOT NULL DEFAULT 0,
  is_top_news INTEGER NOT NULL DEFAULT 0,
  body_prefix INTEGER NOT NULL DEFAULT 1,
  article_type TEXT NOT NULL DEFAULT 'news',
  video_url TEXT NOT NULL DEFAULT '',
  video_orientation TEXT NOT NULL DEFAULT '',
  views INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'admin',
  legacy_idxno INTEGER DEFAULT NULL
);
CREATE INDEX IF NOT EXISTS idx_articles_status ON articles(status, published_at);
CREATE INDEX IF NOT EXISTS idx_articles_category ON articles(category_id);
CREATE INDEX IF NOT EXISTS idx_articles_external ON articles(external_id);
-- v15.14: 영상·포토 전용 서랍(media_drawer) — 28만 건 본문 테이블을 매번 훑지 않도록
--   '영상/포토 범위'와 비율(롱폼·쇼츠)을 기사 저장 시점에 1회만 판별해 여기에 적어 둔다.
--   기존 articles 레코드 값은 읽기만 하며 수정·삭제하지 않는다(트리거가 복사만 함).
CREATE TABLE IF NOT EXISTS media_drawer (
  article_id INTEGER PRIMARY KEY,
  is_video INTEGER NOT NULL DEFAULT 0,
  is_photo INTEGER NOT NULL DEFAULT 0,
  shape TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  embargo_at TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT '',
  category_id INTEGER,
  secondary_category_id INTEGER,
  sort_time TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS media_drawer_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);
${mediaDrawerTriggersSql()}
CREATE TABLE IF NOT EXISTS banners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL DEFAULT '',
  position TEXT NOT NULL DEFAULT 'top',
  media_type TEXT NOT NULL DEFAULT 'image',
  image TEXT NOT NULL DEFAULT '',
  link_url TEXT NOT NULL DEFAULT '',
  notice_body TEXT NOT NULL DEFAULT '',
  notice_image TEXT NOT NULL DEFAULT '',
  ad_type TEXT NOT NULL DEFAULT 'image',
  ad_slot TEXT NOT NULL DEFAULT '',
  ad_width INTEGER NOT NULL DEFAULT 0,
  ad_height INTEGER NOT NULL DEFAULT 0,
  ad_format TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT 'all',
  starts_at TEXT,
  ends_at TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  email TEXT,
  role TEXT NOT NULL DEFAULT 'admin',
  permissions TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL,
  ip TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS article_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article_id INTEGER NOT NULL,
  author_name TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  user_id INTEGER DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'visible',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_article_comments_article ON article_comments(article_id, status, id);
CREATE TABLE IF NOT EXISTS ai_usage_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  month TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'article',
  provider TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  user_id INTEGER,
  username TEXT NOT NULL DEFAULT '',
  input_chars INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_month ON ai_usage_logs(month, kind);
CREATE TABLE IF NOT EXISTS media_library (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '기타',
  keywords TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  r2_key TEXT NOT NULL DEFAULT '',
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  size INTEGER NOT NULL DEFAULT 0,
  storage TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_library_category ON media_library(category);
CREATE TABLE IF NOT EXISTS private_media (
  name TEXT PRIMARY KEY,
  article_id INTEGER,
  created_at TEXT NOT NULL,
  promoted_at TEXT,
  promoted_url TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_private_media_article ON private_media(article_id);
-- v14.85: 뉴스랭키 전송 기록 — 중복 전송 방지·실패 추적(인증키·본문은 저장하지 않음)
CREATE TABLE IF NOT EXISTS rankey_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article_id INTEGER NOT NULL,
  act TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL DEFAULT '',
  updated_at_marker TEXT NOT NULL DEFAULT '',
  ok INTEGER NOT NULL DEFAULT 0,
  http_status INTEGER NOT NULL DEFAULT 0,
  response TEXT NOT NULL DEFAULT '',
  sent_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rankey_log_article ON rankey_log(article_id, id);
-- v14.86: IndexNow 통보 기록 — 공개 통보한 기사만 삭제 통보 대상으로 삼고 과거 기사 백필을 막는다
CREATE TABLE IF NOT EXISTS indexnow_log (
  article_id INTEGER PRIMARY KEY,
  visible INTEGER NOT NULL DEFAULT 0,
  act TEXT NOT NULL DEFAULT '',
  ok INTEGER NOT NULL DEFAULT 0,
  http_status INTEGER NOT NULL DEFAULT 0,
  response TEXT NOT NULL DEFAULT '',
  sent_at TEXT NOT NULL DEFAULT ''
);
`;

// Columns added after the first release — applied to existing tenant DBs on open.
const ARTICLE_MIGRATIONS = [
  ['image_alt', "TEXT NOT NULL DEFAULT ''"],
  ['image_sha256', "TEXT NOT NULL DEFAULT ''"],
  ['image_input_sha256', "TEXT NOT NULL DEFAULT ''"],
  ['image_empty_confirmed', 'INTEGER NOT NULL DEFAULT 0'],
  ['secondary_category_id','INTEGER REFERENCES categories(id) ON DELETE SET NULL'],
  ['ai_summary', "TEXT NOT NULL DEFAULT ''"],
  ['tags', "TEXT NOT NULL DEFAULT ''"],
  ['image_layout', "TEXT NOT NULL DEFAULT ''"],
  // v14.52: 대표 이미지 배치(왼쪽/가운데/오른쪽) · 크기 프리셋(px, 0=자동, 100=전체)
  ['image_align', "TEXT NOT NULL DEFAULT ''"],
  ['image_width', 'INTEGER NOT NULL DEFAULT 0'],
  ['body_layout', "TEXT NOT NULL DEFAULT ''"],
  // v14.47: 기사 본문 정렬 — 'justify'(양쪽 정렬·기본) | 'left'(왼쪽 정렬). 기존 기사는 기본값 justify
  ['body_align', "TEXT NOT NULL DEFAULT 'justify'"],
  // v13: 굿뉴스365 구 CMS 기사번호(/news/articleView.html?idxno=N) → 기사 id 매핑 (없으면 NULL)
  ['legacy_idxno', 'INTEGER DEFAULT NULL'],
  // v14.14: 메인 화면 ‘포토’·‘영상’ 섹션 전용 노출 플래그
  ['is_main_photo', 'INTEGER NOT NULL DEFAULT 0'],
  ['is_main_video', 'INTEGER NOT NULL DEFAULT 0'],
  // v14.52: 노출 위치 — 탑뉴스 카드(is_top_news) · 수동 관련기사(related_ids: 쉼표 구분 기사 id 순서)
  ['is_top_news', 'INTEGER NOT NULL DEFAULT 0'],
  ['related_ids', "TEXT NOT NULL DEFAULT ''"],
  // v14.55: 기사 작성자 계정 — 기자(reporter)의 본인 기사 판별·편집 권한에 사용(기존 기사는 NULL → reporter/reporter_email 호환 판별)
  ['author_user_id', 'INTEGER DEFAULT NULL'],
  // v14.61: 3곳 공통 — 기사 편집창 ‘지역 / 하위분류’ 표준 지역 분류(17개 시·도 → 시·군·구). 1·2차 카테고리와 별개.
  //   기존 기사는 빈 문자열 유지(비파괴). 저장값은 regions.mjs 의 시·도·시군구 이름.
  ['region_primary', "TEXT NOT NULL DEFAULT ''"],
  ['region_secondary', "TEXT NOT NULL DEFAULT ''"],
];
const CATEGORY_MIGRATIONS = [
  ['parent_id', 'INTEGER DEFAULT NULL'],
];
const BANNER_MIGRATIONS = [
  ['notice_body', "TEXT NOT NULL DEFAULT ''"],
  ['notice_image', "TEXT NOT NULL DEFAULT ''"],
  // v14.44: 수동 Google AdSense 단위 배너 — ad_type 'image'(기본·GIF·MP4) | 'adsense'
  ['ad_type', "TEXT NOT NULL DEFAULT 'image'"],
  ['ad_slot', "TEXT NOT NULL DEFAULT ''"],
  ['ad_width', 'INTEGER NOT NULL DEFAULT 0'],
  ['ad_height', 'INTEGER NOT NULL DEFAULT 0'],
  ['ad_format', "TEXT NOT NULL DEFAULT ''"],
  ['device', "TEXT NOT NULL DEFAULT 'all'"],
];
// v14.54: users.email — 기자 계정 이메일 자동 입력용. NULL 허용·UNIQUE 없음(같은 공용 메일을 여러 계정이 쓴다).
const USERS_MIGRATIONS = [
  ['email', 'TEXT'],
  // v14.55: 기자별 추가 권한(JSON) — {"edit_published":false,"manage_banners":false}. 기존 행은 '{}' 유지(비파괴)
  ['permissions', "TEXT NOT NULL DEFAULT '{}'"],
];
// v14.55: 독자 댓글 작성자 계정 — 로그인한 회원이 쓴 댓글만 본인 삭제 허용(기존 비로그인 댓글은 NULL 유지)
const COMMENT_MIGRATIONS = [
  ['user_id', 'INTEGER DEFAULT NULL'],
];

export function initSchema(db) {
  db.exec(SCHEMA_SQL);
  const have = new Set(db.prepare('PRAGMA table_info(articles)').all().map((c) => c.name));
  for (const [col, def] of ARTICLE_MIGRATIONS) {
    if (!have.has(col)) db.exec(`ALTER TABLE articles ADD COLUMN ${col} ${def}`);
  }
  // 기존 DB 호환: categories.parent_id 컬럼이 없으면 안전하게 추가한다.
  const catCols = new Set(db.prepare('PRAGMA table_info(categories)').all().map((c) => c.name));
  for (const [col, def] of CATEGORY_MIGRATIONS) {
    if (!catCols.has(col)) db.exec(`ALTER TABLE categories ADD COLUMN ${col} ${def}`);
  }
  // 기존 DB 호환: banners.notice_body · notice_image (공고·포스터 원문 보기) 컬럼을 안전하게 추가한다.
  const banCols = new Set(db.prepare('PRAGMA table_info(banners)').all().map((c) => c.name));
  for (const [col, def] of BANNER_MIGRATIONS) {
    if (!banCols.has(col)) db.exec(`ALTER TABLE banners ADD COLUMN ${col} ${def}`);
  }
  // v14.54: 기존 DB 호환 — users.email 컬럼이 없으면 nullable로 추가한다(기존 행 값은 NULL 유지).
  const userCols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
  for (const [col, def] of USERS_MIGRATIONS) {
    if (!userCols.has(col)) db.exec(`ALTER TABLE users ADD COLUMN ${col} ${def}`);
  }
  const commentCols = new Set(db.prepare('PRAGMA table_info(article_comments)').all().map((c) => c.name));
  for (const [col, def] of COMMENT_MIGRATIONS) {
    if (!commentCols.has(col)) db.exec(`ALTER TABLE article_comments ADD COLUMN ${col} ${def}`);
  }
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_articles_author_user ON articles(author_user_id)'); } catch { /* ignore */ }
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_article_comments_user ON article_comments(user_id)'); } catch { /* ignore */ }
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_categories_parent ON categories(parent_id)'); } catch { /* ignore */ }
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_articles_legacy_idxno ON articles(legacy_idxno) WHERE legacy_idxno IS NOT NULL'); } catch { /* ignore */ }
  // v14.14: 메인 ‘포토’·‘영상’ 노출 위치 체크 기사 — 부분 인덱스(체크된 소수 행만 색인)
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_articles_main_photo ON articles(is_main_photo) WHERE is_main_photo = 1'); } catch { /* ignore */ }
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_articles_main_video ON articles(is_main_video) WHERE is_main_video = 1'); } catch { /* ignore */ }
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_articles_top_news ON articles(is_top_news) WHERE is_top_news = 1'); } catch { /* ignore */ }
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_articles_breaking ON articles(is_breaking) WHERE is_breaking = 1'); } catch { /* ignore */ }
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_articles_top ON articles(is_top) WHERE is_top = 1'); } catch { /* ignore */ }
  db.exec('CREATE INDEX IF NOT EXISTS idx_articles_secondary_category ON articles(secondary_category_id)');
  // v14.85: ZUM 제휴 피드(range)·뉴스랭키 조회용 날짜 인덱스 — 28만 건 본문 전수 스캔 방지
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_articles_created_at ON articles(created_at)'); } catch { /* ignore */ }
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_articles_updated_at ON articles(updated_at)'); } catch { /* ignore */ }
  initFts(db);
}

/**
 * v15.14: 영상·포토 전용 서랍(media_drawer) SQL 조각 — 트리거·백필이 같은 식을 쓴다.
 *   · 서랍 대상 = 영상 범위(article_type='video' · is_main_video=1 · video_url 있음) ∪ 포토 범위(article_type='photo' · is_main_photo=1).
 *   · shape = 'shorts' | 'wide' — store.mjs 의 VIDEO_SHORTS_SQL(명시적 쇼츠 신호)과 같은 규칙.
 *   · sort_time = EFFECTIVE_TIME_SQL 과 같은 식(엠바고면 embargo_at, 아니면 published_at → created_at).
 *   · is_video/is_photo 는 각 범위 해당 여부 — 한 기사가 둘 다 해당될 수 있다.
 */
export function mediaDrawerShortsExpr(p = 'a') {
  return `(LOWER(TRIM(COALESCE(${p}.video_orientation,''))) IN ('shorts','9:16','9/16','vertical') OR (NOT (LOWER(TRIM(COALESCE(${p}.video_orientation,''))) IN ('wide','16:9','16/9','horizontal')) AND (LOWER(COALESCE(${p}.video_url,'')) LIKE '%/shorts/%' OR LOWER(COALESCE(${p}.video_url,'')) LIKE '%youtube.com/shorts%' OR LOWER(COALESCE(${p}.video_url,'')) LIKE '%#shorts%' OR LOWER(COALESCE(${p}.title,'')) LIKE '%#shorts%' OR LOWER(COALESCE(${p}.title,'')) LIKE '%#쇼츠%')))`;
}

export function mediaDrawerScopeExpr(p = 'a') {
  return `(${p}.article_type = 'video' OR ${p}.is_main_video = 1 OR TRIM(COALESCE(${p}.video_url,'')) <> '' OR ${p}.article_type = 'photo' OR ${p}.is_main_photo = 1)`;
}

/** INSERT OR REPLACE INTO media_drawer ... SELECT — prefix 는 별칭(a · new), source 는 FROM 절('articles a' 등). */
export function mediaDrawerCopySql(prefix = 'a', source = 'articles a', whereSql = '') {
  const p = prefix;
  return `INSERT OR REPLACE INTO media_drawer (article_id, is_video, is_photo, shape, status, embargo_at, published_at, created_at, category_id, secondary_category_id, sort_time)
    SELECT ${p}.id,
      CASE WHEN ${p}.article_type = 'video' OR ${p}.is_main_video = 1 OR TRIM(COALESCE(${p}.video_url,'')) <> '' THEN 1 ELSE 0 END,
      CASE WHEN ${p}.article_type = 'photo' OR ${p}.is_main_photo = 1 THEN 1 ELSE 0 END,
      CASE WHEN ${mediaDrawerShortsExpr(p)} THEN 'shorts' ELSE 'wide' END,
      ${p}.status, ${p}.embargo_at, ${p}.published_at, ${p}.created_at, ${p}.category_id, ${p}.secondary_category_id,
      COALESCE(CASE WHEN ${p}.status = 'embargo' THEN ${p}.embargo_at ELSE ${p}.published_at END, ${p}.published_at, ${p}.created_at)
    FROM ${source}${whereSql ? ` WHERE ${whereSql}` : ''}`;
}

function mediaDrawerTriggersSql() {
  return `
-- v15.14: 기사 저장·수정·삭제 시 영상·포토 서랍을 자동으로 맞춘다.
--   · UPDATE 트리거는 영상·포토 판별에 쓰는 컬럼이 실제로 바뀔 때만 돈다(조회수 views 증가에는 안 돈다).
CREATE TRIGGER IF NOT EXISTS articles_media_drawer_ai AFTER INSERT ON articles BEGIN
  ${mediaDrawerCopySql('new', 'articles', `id = new.id AND ${mediaDrawerScopeExpr('new')}`)};
END;
CREATE TRIGGER IF NOT EXISTS articles_media_drawer_au AFTER UPDATE OF status, embargo_at, published_at, created_at, category_id, secondary_category_id, article_type, video_url, video_orientation, title, is_main_video, is_main_photo ON articles BEGIN
  DELETE FROM media_drawer WHERE article_id = old.id;
  ${mediaDrawerCopySql('new', 'articles', `id = new.id AND ${mediaDrawerScopeExpr('new')}`)};
END;
CREATE TRIGGER IF NOT EXISTS articles_media_drawer_ad AFTER DELETE ON articles BEGIN
  DELETE FROM media_drawer WHERE article_id = old.id;
END;`;
}

/**
 * v13: FTS5 전문검색(trigram) 가상 테이블 + 자동 동기화 트리거.
 *  · articles_fts 는 articles 를 external content 로 참조(content='articles', content_rowid='id').
 *  · trigram 토크나이저는 3글자 이상 검색어를 색인으로 즉시 찾는다(한국어 부분 문자열 검색 지원).
 *  · 3글자 미만 검색어나 FTS5 미지원 환경은 store.mjs 가 LIKE 로 폴백한다.
 *  · 기존 DB 를 처음 열 때(가상 테이블이 없을 때)는 기존 기사를 한 번에 색인한다(rebuild).
 */
function initFts(db) {
  let hadFts = false;
  try {
    hadFts = !!db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'articles_fts'").get();
    if (!hadFts) {
      db.exec(`CREATE VIRTUAL TABLE articles_fts USING fts5(title, subtitle, body, reporter, content='articles', content_rowid='id', tokenize='trigram')`);
    }
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS articles_fts_ai AFTER INSERT ON articles BEGIN
        INSERT INTO articles_fts(rowid, title, subtitle, body, reporter) VALUES (new.id, new.title, new.subtitle, new.body, new.reporter);
      END;
      CREATE TRIGGER IF NOT EXISTS articles_fts_ad AFTER DELETE ON articles BEGIN
        INSERT INTO articles_fts(articles_fts, rowid, title, subtitle, body, reporter) VALUES ('delete', old.id, old.title, old.subtitle, old.body, old.reporter);
      END;
      CREATE TRIGGER IF NOT EXISTS articles_fts_au AFTER UPDATE OF title, subtitle, body, reporter ON articles BEGIN
        INSERT INTO articles_fts(articles_fts, rowid, title, subtitle, body, reporter) VALUES ('delete', old.id, old.title, old.subtitle, old.body, old.reporter);
        INSERT INTO articles_fts(rowid, title, subtitle, body, reporter) VALUES (new.id, new.title, new.subtitle, new.body, new.reporter);
      END;
    `);
    if (!hadFts) {
      const n = Number(db.prepare('SELECT COUNT(*) AS n FROM articles').get().n || 0);
      if (n > 0) db.exec("INSERT INTO articles_fts(articles_fts) VALUES('rebuild')");
    }
  } catch (err) {
    // FTS5 가 없는 SQLite 빌드라면 조용히 넘어간다 — 검색은 LIKE 로 계속 동작한다.
    console.warn('[db] FTS5 unavailable, falling back to LIKE search:', err && err.message ? err.message : err);
  }
}

export function getAllSettings(db) {
  const out = { ...DEFAULT_SETTINGS };
  const rows = db.prepare('SELECT key, value FROM settings').all();
  for (const row of rows) {
    if (row.value !== null && row.value !== undefined) out[row.key] = row.value;
  }
  return out;
}

export function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value == null ? '' : String(value));
}

export function setSettings(db, obj) {
  for (const [k, v] of Object.entries(obj)) setSetting(db, k, v);
}

/**
 * v14.89: 신규 기사 초기 조회수 — 설정 initial_views(0 이상 정수 · 기본 0).
 *  · 새 기사를 INSERT 할 때 views 시작값으로 쓴다(관리자 기사 작성·온조 API 송고가 같은 값을 쓴다).
 *  · 이미 올라간 기사의 조회수는 건드리지 않는다. 독자 화면에는 조회수를 표시하지 않는다(관리자 화면 전용).
 */
export function initialViews(settings) {
  const n = parseInt(String((settings && settings.initial_views) ?? '0').trim(), 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 100000000) : 0;
}

/** Effective publish time (KST ISO) for ordering/display. */
export const EFFECTIVE_TIME_SQL = "COALESCE(CASE WHEN a.status = 'embargo' THEN a.embargo_at ELSE a.published_at END, a.published_at, a.created_at)";

/** Articles visible to readers right now: published, or embargo whose time has come. */
export const VISIBLE_SQL = "(a.status = 'published' OR (a.status = 'embargo' AND a.embargo_at IS NOT NULL AND a.embargo_at <= ?))";

export function listCategories(db) {
  return db.prepare('SELECT * FROM categories ORDER BY sort ASC, id ASC').all();
}

/** 1차(최상위) 카테고리만 — parent_id가 비어 있는 카테고리. */
export function isPhantomRoot(c) {
  return !!c && c.parent_id==null && /[>＞]/.test(String(c.name||''));
}
export function publicRootCategories(categories) {
  return (categories||[]).filter(c=>c.parent_id==null&&!isPhantomRoot(c));
}
export function topCategories(categories) {
  return (categories || []).filter((c) => c.parent_id == null);
}

/** 특정 상위 카테고리의 2차 하위 카테고리(정렬순). */
export function childCategories(categories, parentId) {
  return (categories || []).filter((c) => c.parent_id != null && Number(c.parent_id) === Number(parentId));
}

/** 1차 카테고리 + children[] 트리. */
export function categoryTree(categories) {
  return topCategories(categories).map((c) => ({ ...c, children: childCategories(categories, c.id) }));
}

/** 카테고리 자신 + (상위 카테고리라면) 하위 카테고리 id 목록 — 목록·기사 묶음 조회 범위. */
export function categoryScopeIds(categories, cat) {
  const ids = [Number(cat.id)];
  if (cat.parent_id == null) {
    for (const c of (categories || [])) {
      if (c.parent_id != null && Number(c.parent_id) === Number(cat.id)) ids.push(Number(c.id));
    }
  }
  return ids;
}

export function articleStatusView(article, nowMs = Date.now()) {
  // v14.77: 화면 표시 라벨 통일 — 상태 값(DB enum published·draft·embargo)은 그대로 두고 표시만 바꾼다.
  //   published → 출력됨 · draft → 출력대기 · embargo → 엠바고 (해제 전은 warn 색, 해제 후는 ok 색)
  if (article.status === 'published') return { key: 'published', label: '출력됨', cls: 'ok' };
  if (article.status === 'draft') return { key: 'draft', label: '출력대기', cls: 'muted' };
  if (article.status === 'embargo') {
    const due = article.embargo_at && Date.parse(article.embargo_at) <= nowMs;
    return due
      ? { key: 'embargo', label: '엠바고', cls: 'ok' }
      : { key: 'embargo', label: '엠바고', cls: 'warn' };
  }
  return { key: article.status || 'unknown', label: article.status || '', cls: 'muted' };
}

export function effectiveTime(article) {
  return (article.status === 'embargo' ? article.embargo_at : article.published_at) || article.published_at || article.created_at;
}
