# 언론사 뉴스 홈페이지 템플릿 + 자동 개설 시스템 (News Template)

가볍고 어디에나(로컬·Railway·Docker·VPS) 바로 배포되는 **화이트라벨 인터넷신문 홈페이지 시스템**과
**원클릭 자동 개설(프로비저닝) 엔진**입니다. 외부 npm 패키지 없이 Node.js 내장 기능(`node:http` + `node:sqlite` +
`node:crypto`)만으로 동작합니다. (Node.js 22.5 이상, 24 권장)

- **완전 화이트라벨**: 특정 언론사명·브랜드가 독자 화면 코드에 하드코딩되어 있지 않습니다. 제호·로고·대표색·법적 정보·
  카테고리·레이아웃 타입은 모두 개설 설정(`provision.mjs`)과 관리자 CMS(`/admin`)에서 결정됩니다.
- **레이아웃 타입 4종** (관리자에서 클릭 한 번으로 전환):
  | 타입 | 키 | 이름 | 특징 | 추천 매체 |
  |---|---|---|---|---|
  | A | `classic` | **정통 종합형** | **3단 헤드라인(굿뉴스365식)** — ①1~3위 자동 슬라이드 캐러셀(사진 안 ‹ ›·오른쪽 아래 점 3개, 5.5초) ②밀려난 4~6위 카드 3장 ③관리자 지정 섹션(기본 정치) 최신 5~6건 목록 → top 배너(헤드라인 아래) → 최신 뉴스 → **영상(다크 틀)·포토(1장 쇼케이스, 사진 아래 제목·카테고리, 4.5초 자동 롤링)** → **본문 아래 전체 폭 3열 카테고리별 뉴스** → **지역 4칸 멀티 칼럼(세종·천안·아산·충남: 위 2개 사진+제목, 아래 3개 제목)** · 우측 [사이드 배너 최대 3개 스택·sticky · 랭킹 1~7 · 오피니언 · 제보] · 1200px 박스형 | 지역 종합 인터넷신문 |
  | B | `magazine` | **모던 와이드형** | **1440px 와이드 컨테이너 · 밝은 헤더(흰 제호 줄 + `--brand-tint` 메뉴 바·브랜드 하단 포인트 선) · OTN뉴스식 와이드 롤링 헤드라인(높이 490px: 왼쪽 큰 사진 + 오른쪽 탭 5개, 5초 자동 롤링 · 활성 탭은 언론사 대표색)` · 4열 카드 그리드 · 풀폭 영상·포토(1장 쇼케이스) 갤러리 · 2열 카테고리 블록 + 지역 4칸 멀티 칼럼(전체 폭) | 문화·지역매거진·전문지 |
  | C | `briefing` | **속보 브리핑형** | 상단 티커 · 헤드라인 리스트(톱+5) · **굿뉴스365식 기사형 목록(가로 2단: 왼쪽 200px 16:9 사진 + 굵은 제목 + 한 줄 요약, 카테고리 칩 없음, 10건)** · 우측 [광고 3개·오피니언/칼럼·인기 기사 TOP 7·제보] · 지역 4칸 멀티 칼럼 · 콤팩트 | 정치·행정·경제·정책 전문지 |
  | D | `feed` | **트렌디 피드형** | **3/4 메인 포스터 + 1/4 롤링 헤드라인** — 유틸바·티커 없이 로고·메뉴·유틸을 한 줄로 합친 슬림 헤더(72px · 스크롤 시 56px 한 줄 고정) · **아래 3단과 양옆 끝선을 맞춘 전체 폭 커버**(PC 왼쪽 3/4 포스터 854×430px — 사진 가득 + 하단 그라데이션 + 흰 제목·한 줄 요약·`기사 읽기 →` 칩, **오른쪽 1/4은 같은 높이의 사진+제목 카드 4장 롤링 목록** — 4.8초 자동 롤링·클릭 전환·hover 정지, 지금 큰 화면에 뜬 카드에 브랜드색 테두리·왼쪽 강조선·`▶ 노출중` 배지·진행 바 표시 · 모바일은 롤링 없이 포스터 한 장에 제목만) · **3단 비대칭 브리핑**(번호 브리프 3건 + 서브 스토리 2건 · 헤어라인만) · top 배너(넉넉한 여백 아래) · **2~3열·1열 혼합 최신 피드**(첫 카드 2열 큰 카드) · 카테고리별 큰 피드 카드 · 지역 4칸 둥근 카드 · **영상·쇼츠 가로 스와이프 스트립** · 포토 쇼케이스 · 하단 3칸 밴드(많이 본 뉴스·오피니언·제보하기) | 젊은 감성·MZ·1인 미디어·모던 매거진 |
- **온조 자동화 연동 REST API**(`/api/onjo/...`): 온조 데스크(기사 송고·정정·사진 교체), 온조 배너(배너 자동 등록),
  온조 컷(쇼츠/영상 MP4 업로드)과 API Key 인증으로 연동합니다.
- **실전 기능**: 최신 뉴스 티커(제목만), 최종편집 시각, 영상(쇼츠 9:16) 섹션·포토 섹션(각 `/videos`·`/photos` 전체보기, 카드 한 칸씩 ‹ › 화살표), 오피니언·칼럼 박스, 많이 본 뉴스 1~7위,
  SNS 공유(X·페이스북·카카오·네이버 블로그·밴드·스레드·링크 복사) · 기사 본문 위 **인쇄 버튼·글자 크기(가−/가+)** · 인쇄용 스타일시트(@media print), 기자 이메일, 독자 제보 폼(`/report` → 관리자 제보 관리),
  선택형 독자 후원 카드, 광고 배너 6개 슬롯(이미지·GIF·MP4), 법적 푸터, SEO(`/robots.txt`·`/sitemap.xml`·`/rss.xml`, OG/Twitter/Google News 메타, JSON-LD).
- **v14.84 (기사관리 넷프로 장점 흡수 · 출력대기 미리보기 — 3곳 공통)**: `admin.css?v=31` · `admin.js?v=21` (`style.css?v=69` · `app.js?v=22` 유지)
  - **출력대기·엠바고 기사 미리보기**(`GET /admin/articles/:id/preview`): 목록에서 출력대기(draft)·엠바고(embargo) 기사 제목을 클릭하면 실제 독자 기사 화면(`/article/:id`와 같은 레이아웃·사진·캡션·문단·사이드바)을 관리자 인증 상태에서 그대로 보여 준다. 화면 맨 위 고정 관리자 바 — `[출력대기 · 미리보기]` 배지 · `수정` · `바로 출력`(확인 후 기존 일괄 작업 엔드포인트로 `published` 전환 · 미래 엠바고는 잠금 안내) · `목록`. 미리보기는 `noindex,nofollow`(`X-Robots-Tag` · canonical·JSON-LD 없음 · `no-store`)이고 조회수를 올리지 않는다. 비로그인은 로그인으로, 일반독자·타인 기사(기자)는 403, 공개 `/article/:id`의 출력대기·미래 엠바고는 404 그대로.
  - **상·하단 쌍(雙) 일괄 작업 바**: 표 위·아래 양쪽에 같은 바(`#bulkForm` · `.bulk-form-bottom`, 선택 전 숨김)를 두어 아래쪽 기사를 체크한 뒤 위로 스크롤하지 않고 바로 누른다 — `전체선택` · `삭제`(빨강 danger) · `출력` · `출력대기` · `헤드라인 출력`/`헤드라인 제거`(기존 `is_top`) · `출력위치`(탑뉴스·속보·메인 포토·메인 영상·해제) · `섹션 변경`(1차/2차 연동 셀렉트 — 2차를 비우고 1차만 고르면 1차 섹션으로 이동) · `+ 새 기사 작성`.
  - **행 정보 보강(10열)**: `[☐] | 번호 | 섹션 칩·제목·출력위치 배지(헤드라인·탑뉴스·속보·포토·영상) | 출력 여부 | 기자명 | 입력·수정·발행 | 조회 | 관리(미리보기/보기·수정·출력·삭제)`. 좁은 데스크톱(1101~1360px)은 시각을 짧은 표기(MM.DD HH:mm)로, 모바일(≤680px)은 제목 2줄·메타 1줄·시각 한 줄·낮은 버튼의 고밀도 카드로 정리(시사픽 하늘색 테마 `v14.83` 유지 · 삭제 빨강 유지).
  - 단위 테스트 `test/v1484-articles-preview-bulkbar.test.mjs` 추가(3곳) · 기존 테스트의 캐시 버스터(`v=31`/`v=21`)·10열 헤더·일괄 버튼 라벨 단언 갱신.
- **v14.83 (시사픽 관리자 CMS 전체 하늘색 테마 통일 — 3곳 공통)**: `admin.css?v=30` · `admin.js?v=20` (`style.css?v=69` · `app.js?v=22` 유지)
  - **관리자 CMS 전체 테마(선택 설정 `login_bg_color`)**: v14.82 의 로그인 전용 테마 색을 관리자 CMS 전체로 확장했다. `adminThemePalette()` 가 그 색에서 관리자 테마 팔레트(`--brand*`·`--adm-page-bg`)를 만들어 상단 바(그라데이션)·사이드바(활성 탭)·기본 버튼(`+ 새 기사 작성`)·강조 카드(`노출 중`)·탭·링크·포커스 테두리·페이지 배경까지 한 색 계열로 통일한다. **값이 비어 있으면 기존 대표색(brand_color) 팔레트와 완전히 동일** → 굿뉴스365·기본 템플릿은 변화 없다.
  - **대비 보정**: 버튼·링크 글자는 흰 글씨 대비 4.5:1 이상이 될 때까지 검정 쪽으로 어둡게(`themeInkWeight`), 상단 바 그라데이션은 깊은 남청과 섞어 흰 글씨 4.6:1 이상. 삭제(danger)·경고(`is-alert`)·새 제보 배지 빨강은 그대로 둔다.
  - **시사픽 기본값**: `login_bg_color` 가 비어 있으면 로고 하늘색(`accent_color` #00ADEF)을 관리자 CMS·로그인 전체 기본 테마로 쓴다(예: 버튼 `#007DAC`·hover `#00688F`, 강조 카드 그라데이션, 상단 바 `#005E8D`→`#007AAF`, 페이지 바탕 `#F2FBFE`). 설정에 색을 넣으면 그 색이 우선.
  - 관리자 설정 라벨을 ‘관리자 로그인 화면 배경색’ → ‘관리자 CMS 테마 색’으로 바꿨다.
  - 단위 테스트 `test/v1483-admin-theme.test.mjs` 추가(3곳) · 기존 테스트의 `admin.css?v=29`→`v=30` 단언 갱신.
- **v14.82 (구글 검색 노출 — 사이트링크 '10'·홈/섹션 설명글·스니펫 공통 SEO 수리 · 3곳 공통)**: `admin.css?v=29` · `admin.js?v=20` (`style.css?v=69` · `app.js?v=22` 유지)
  - **홈 `<meta name="description">`·`og:description`**: 새 설정 `site_description`(사이트 소개문, 관리자 > 설정)을 쓰고, 비우면 태그라인 → `${제호} 최신 뉴스` 순으로 떨어뜨린다. 이전에는 태그라인 한 줄뿐이라 구글이 첫 기사 문장을 홈 스니펫으로 끌어다 썼다.
  - **섹션·목록 설명문**: `sectionMetaDescription`(섹션명 + 하위 메뉴/상위 코너를 엮은 60~90자 고유 문장) · `listMetaDescription`(전체 기사·포토·영상 목록). 섹션 제목도 `${섹션명} 뉴스` → `${섹션명}` 으로 정리해 '뉴스 뉴스' 중복을 없앴다.
  - **noindex,follow**: 빈 섹션(기사 0건) · 범위 밖 페이지(숫자 페이지네이션 `?page=999` 등) · 배너 공고·안내 페이지(`/banner/:id`). 사이트맵에는 원래 홈·섹션·`/articles`·`/photos`만 담기고 배너·검색·페이지네이션은 빠져 있다.
  - **data-nosnippet**: `<footer class="site-footer">` 전체와 광고 슬롯(`.ad-slot`·날개 배너·메인 팝업)에 부여해 등록번호·주소·배너 라벨이 스니펫에 긁히지 않게 했다.
  - **배너 이미지 alt**: `alt=""` + `aria-hidden="true"`(장식용) · 링크의 접근성 이름만 `aria-label`(광고주명). `"하단뉴스 상단 배너"` 같은 내부 위치·운영 라벨이 alt 로 노출되지 않는다.
  - **로그인 화면 테마(선택)**: 새 설정 `login_bg_color` 가 있으면 관리자 로그인·회원가입 화면만 그 색의 은은한 하늘빛 그라데이션 + 진한 하늘색 버튼(대비 4.6:1)·링킬으로 바뀐다(비우면 기존 대표색 그대로). 시사픽은 자체 코드에서 `accent_color`(#00ADEF — 로고 하늘색)를 기본값으로 쓰도록 오버라이드한다.
  - 단위 테스트 `test/v1482-seo-snippet.test.mjs` 추가(3곳) · 기존 테스트의 `admin.css?v=28`→`v=29` · `admin.js?v=19`→`v=20` 단언을 갱신.
- **v14.81 (12-31 P0 대응: 검색·사이트맵·홈 캐시 — 동기 SQLite 가 이벤트 루프를 얼리던 문제 차단, 공통)**: 프런트 변경 없음 (`style.css?v=69` 유지)
  - **원인(12-31 23:00~23:14 굿뉴스365 먹통)**: 컨테이너 재시작 직후 cold DB(2.4GB·28만 건)에서 3글자 미만 검색어의 `body LIKE '%…%'` 전수 스캔(동기 `node:sqlite`)이 이벤트 루프를 167초 정지시켰다. 홈 렌더 1.5초(cold 5~9초)·사이트맵 40,000건 `SELECT a.*`(21MB·메모리 +1GB)·잦은 재배포(하루 20회)·`healthcheckPath` 미설정이 겹쳤다.
  - **수정**: ① 짧은 검색어 LIKE 폴백은 `SHORT_SEARCH_WINDOW = 5000`(최근 5,000건 id 윈도우) 안에서만 제목·부제·본문·기자명을 찾는다(3글자 이상은 기존 FTS5 trigram 그대로) ② 사이트맵은 본문을 읽지 않는 `sitemapArticles()` + 청크 XML 5분 메모리 캐시 ③ 홈 캐시: 테넌트 폴더에 `home-snapshot-{d|m}.html` 디스크 스냅샷(재시작 직후 첫 렌더 전 1회만 서빙) · 부팅 워밍업(`reader.warmHome()` — listen 직후 데스크톱·모바일 홈 HTML 을 프로세스 안에서 미리 렌더) · listen 직후 기본 테넌트 선오픈 ④ 검색 결과 HTML 5분 캐시 ⑤ 1초 이상 느린 요청 `[slow]` 로그.
  - 단위 테스트 `test/v1481-slow-search-guard.test.mjs` 추가(3곳).
- **v14.80 (후착 사진 `photo_only` 교체도 WebP 자동 압축 통일 — 3곳 공통)**: 프런트 변경 없음 (`style.css?v=69` · `app.js?v=22` · `admin.css?v=28` · `admin.js?v=19` 유지)
  - **원인**: `PATCH /api/onjo/articles/:id` 의 사진 전용 CAS(`photo_only`) 경로만 `saveMedia(..., preserveJpeg:true)` 로 호출해 JPEG(800×1000 이내)를 WebP 재압축 없이 원본 그대로 보관하고 있었다(2026-12-31 하나은행 후착 사진 `.jpg` 113,944B 사례). 일반 업로드(`POST /api/onjo/articles` · 일반 `PATCH` · 관리자 사진 교체·자르기·사진방·배너·공지·로고)는 모두 `saveMedia` → `compressToWebp`(quality 85, 기사 사진 최대 800×1000 · 그 외 최대 가로 1200px)를 거쳐 `.webp` 로 저장되고 있었다.
  - **수정** (`src/uploads.mjs` · `src/routes/api.mjs`): `saveMedia` 의 `preserveJpeg` 우회 옵션을 제거해 모든 JPG·PNG·WebP 업로드가 WebP 로 변환되게 하고(GIF·MP4 는 기존처럼 원본 유지), `patchPhotoOnly` 도 `saveMedia(..., articlePhoto:true)` 로 저장하도록 통일했다. 업로드 입력 검증(JPEG · 800×1000 이내 · Pillow 디코드)은 그대로다.
  - **영수증·CAS**: 응답/GET 영수증의 `image_sha256` 은 저장된 WebP 해시, `image_input_sha256` 은 업로드한 JPEG 원본 해시다. `photo_revision` · `expected_image_sha256` CAS · `image_state`(`present-confirmed`/`empty-confirmed`) · 409 `article_changed` · 보호 필드 무변경 · 비공개(등록대기·엠바고) 보관은 그대로 동작한다. 이전 사진은 삭제하지 않는다.
  - 이미 출판된 기존 `.jpg` 사진과 DB 는 소급 수정하지 않는다(새 업로드·교체부터 적용).
  - 단위 테스트 `test/v1480-photo-webp.test.mjs` 추가(3곳) · `test/protected-photo-cas.test.mjs` 의 photo_only `.jpg` 단언을 `.webp` 로 갱신.
- **v14.79 (관리자 로그인 화면 한 화면 맞춤 — 스크롤 0 · 3곳 공통)**: `admin.css?v=28` (`style.css?v=69` · `app.js?v=22` · `admin.js?v=19` 유지)
  - **로그인 화면 스크롤 0** (`src/public/admin.css`): `body.adm-login-body` 에 `margin: 0` 이 빠져 있어 1280×720·1366×768·390×844 어디서나 기본 body 여백 8px(위·아래 16px)만큼 스크롤이 생기던 것을 수정했다. `min-height: 100vh` → `100vh`+`100dvh`, 상하 패딩 `24px` → `18px 24px`.
  - **컴팩트 여백**: 카드 `36/34/26` → `28/30/20px`, 헤드 `margin-bottom 24` → `16px`, 로고 `54` → `46px`, 기관명 `22` → `21px`, 필드 간격 `14` → `11px`, 하단 링크 `18` → `14px`, 카피 `18` → `12px`. 짧은 화면(`@media (max-height: 560px)`)에서는 카드·입력칸·버튼까지 더 줄여 로그인 버튼과 하단 링크가 한 화면에 다 보인다.
  - **비밀번호 눈 토글 점검**: `/admin/login`·`/signup`·`/admin/settings` 비밀번호 변경(현재·새·확인)·본사 마스터 키 — 서버 렌더 `input[type=password]` 7곳 모두 `pwWrap()`(눈 버튼)으로 감싸져 있고, 서버가 감싸지 않은 칸은 `admin.js` 가 자동으로 `.pw-wrap`+눈 버튼을 붙인다(빠진 칸 없음 — 변경 없음).
  - 단위 테스트 `test/v1479-login-one-screen.test.mjs` 추가(3곳) · 기존 테스트의 `admin.css?v=27` 단언을 `v=28` 로 갱신.
- **v14.78 (웹 원본 3건 일괄 수리 — 미래 엠바고 가드 · 따옴표 속성 경계 · PATCH image_alt — 3곳 공통)**: `style.css?v=69` · `app.js?v=22` · `admin.css?v=27` · `admin.js?v=19` 유지 (프런트 변경 없음)
  - **온조 API 미래 엠바고 가드 (R23)** (`src/routes/api.mjs`): `POST /api/onjo/articles` · `PATCH /api/onjo/articles/:id` 에서 `status=published`(별칭 `출력됨` 등 포함)인데 `embargo_at` 이 아직 오지 않았거나 기존 레코드의 미래 `embargo_at` 이 해제 전이면 **`409 embargo_not_over`** 로 거부한다(미디어 저장·공개 승격 전에 먼저 검사). 요청에서 `embargo_at` 을 비워 보내도 기존 엠바고 해제 시각을 앞당겨 우회하지 못하며, 해제 시각이 지난(과거) `embargo_at` 이나 이미 풀린 엠바고는 정상 통과한다. `status=embargo` 예약·`draft` 저장·엠바고 기사의 제목·본문 수정은 그대로 허용.
  - **`normalizeQuotes` HTML 속성 따옴표 깨짐 수정 (v14.74 회귀)** (`src/util.mjs`): HTML 태그 정규식(`/<[^>]+>/`)을 **따옴표 인식 태그 스캐너**로 교체 — 속성값(따옴표 안)의 `>` 에서 태그를 끊지 않는다. `<img src="x" alt="A > “B”">본문 “인용” ‘강조’` → `<img src="x" alt="A > “B”">본문 "인용" '강조'` (태그·속성 구조 100% 보존, 태그 바깥 텍스트만 직선따옴표로 정규화).
  - **온조 API 일반 PATCH `image_alt` 갱신 (R57)** (`src/routes/api.mjs`): PATCH 허용 필드에 `image_alt` 를 추가해 트림·직선따옴표 정규화 후 저장하고 응답 `updated` 에 `image_alt` 를 포함한다. 사진이 바뀌면 기존처럼 `image_alt` 를 비우되, 같은 요청에 `image_alt` 가 함께 오면 그 값을 유지한다. 신년사·송년사·인사말 원문 보존 기사도 본문만 원문 유지이고 `image_alt`·캡션은 직선 통일.
  - 단위 테스트 `test/v1478-web-api-guards.test.mjs` 추가(3곳) · `test/v1474-straight-quotes.test.mjs` 에 속성값 `>` 경계 케이스 추가 · `article-list-and-reporter-norm` 의 api.mjs 무변경 단언을 관리자 전용 helper·문구 기준으로 갱신.
- **v14.77 (기사관리 상태 표시 출력됨·출력대기·엠바고 통일 · PC에서도 출력 버튼 — 3곳 공통)**: `admin.css?v=27` · `admin.js?v=19` (`style.css?v=69` · `app.js?v=22` 유지)
  - **상태 라벨 통일(화면 표시만 — DB enum `published` / `draft` / `embargo` 와 API 는 그대로)**: `articleStatusView` (`src/db.mjs`) → `published` **`출력됨`**, `draft` **`출력대기`**, `embargo` **`엠바고`**(예약 전 warn·해제 후 ok 색). 기사관리 상태 탭은 **`전체` / `출력됨` / `출력대기` / `엠바고 예약`**, 대시보드 통계 카드는 `노출 중(출력됨 N · 엠바고 해제 N)`·**`출력대기`**·`엠바고 예약`, 최근 기사 배지·편집창 ‘현재 상태’ 배지·상태 라디오(`출력됨`/`출력대기`/`엠바고 예약`)·관련기사 메타·기자 안내문까지 같은 용어로 맞췄다.
  - **필터·버튼**: `전체` 탭은 출력됨·출력대기·엠바고 기사를 모두 표시하고 행마다 `data-status` 와 배지(`출력됨`/`출력대기`/`엠바고`)로 구분한다. `출력대기` 탭(`?status=draft`)은 draft 기사만 보여 주며, 행 바로가기 **`수정` · `출력` · `삭제`** 와 체크박스 일괄 **`선택 출력`**(`status:published`) · **`선택 출력대기`**(`status:draft`)가 동작한다. PC 한 줄 표에서 숨겨져 있던 행 상태 버튼(`.art-act-status`)을 보이게 해(데스크톱 숨김 규칙 제거) PC·모바일 모두에서 같은 버튼이 보인다.
  - **문구**: 저장 플래시 `기사가 출력되었습니다.` / `기사가 출력대기로 저장되었습니다.`, 일괄 `선택한 기사 N건을 출력했습니다.` / `…출력대기로 전환했습니다.`, 확인창 `이 기사를 출력하시겠습니까? 바로 공개됩니다.` · `…출력대기로 내리시겠습니까?`. 온조 API 상태 별칭에 `출력됨`·`출력대기` 추가(기존 `즉시출력`·`등록대기` 별칭 유지).
  - 단위 테스트 `test/v1477-status-labels.test.mjs` 추가(3곳) · 기존 테스트의 라벨·캐시 버스터 단언 갱신.
- **v14.76 (홈 레이어 팝업이 PWA 설치 안내보다 위 — 3곳 공통)**: `style.css?v=69` · `app.js?v=22` 유지
  - **팝업 z-index** (`src/public/style.css`): `.home-popup` 의 `z-index: 90` → **`9300`** — iOS 방문자에게 1.6초 뒤 자동으로 뜨는 ‘홈 화면에 앱으로 추가’ 안내(`.pwa-guide`, 9100)와 하단 설치 바(9000)보다 홈 레이어 팝업이 위에 떠서, 모바일에서도 연하장을 먼저 보고 ‘오늘 하루 보지 않기’·‘닫기(×)’를 누를 수 있다. 팝업을 닫으면 설치 안내는 그대로 뒤에 남는다.
  - `test/v1475-popup-soft.test.mjs` 에 z-index 단언 추가 · 캐시 버스터 단언 `style.css?v=69` 갱신.
- **v14.75 (홈 레이어 팝업 카드 부드럽게 — 3곳 공통)**: `style.css?v=68` · `app.js?v=22` 유지
  - **팝업 카드 디자인** (`src/public/style.css`): 각지던 카드 모서리를 **24px 둥근 모서리**(모바일 20px · `overflow: hidden`)로 다듬고, 연하장 이미지는 **10px 여백 안에 16px 라운드**로 부드럽게 감쌌다. 딱딱한 테두리(`border-top`)를 없애고 **부드럽고 깊은 2겹 그림자** + 딤 배경 `backdrop-filter: blur(3px)`(미지원 브라우저는 반투명 배경만) + **은은한 페이드/스케일 인**(`home-popup-card-in` · `prefers-reduced-motion` 이면 끔)을 적용.
  - **하단 버튼**: `오늘 하루 보지 않기`·`닫기(×)`를 **알약형(`border-radius: 999px`)**으로 — 오늘 하루 보지 않기는 연한 회색 알약, 닫기는 흰 바탕 + 1px 은은한 테두리.
  - 홈(`/`)에만 뜨는 것 · `오늘 하루 보지 않기`(localStorage) · `닫기(×)` · `2027-01-05 23:59 KST` 종료는 기존 팝업 기능 그대로.
  - 단위 테스트 `test/v1475-popup-soft.test.mjs` 추가(3곳) · 캐시 버스터 단언 `style.css?v=68` 갱신.
- **v14.74 (직선따옴표 공통 정규화 — 3곳 공통)**: 굽은따옴표 `‘ ’ “ ”` → 직선따옴표 `' "` (연합뉴스 방식) · `style.css?v=67` · `app.js?v=22` 유지
  - **공용 헬퍼** (`src/util.mjs`): `normalizeQuotes(str)` — `‘`·`’`→`'`, `“`·`”`→`"`. HTML 태그(`<img …>`, `<a …>`) 안쪽 속성·URL 은 건드리지 않고 태그 바깥 글자만 바꾼다(문자열이 아니면 그대로 돌려준다). `isGreetingPreservedArticle(title, bodyLayout)` — 제목에 `신년사`·`송년사`·`인사말`이 있거나 `body_layout='greeting_box'`면 원문 보존 기사로 판별.
  - **AI 기사 작성·다시 다듬기** (`src/ai.mjs`): `buildArticlePrompt` 온조 기본지침에 “따옴표는 직선(곧은) 따옴표만 쓴다 — 작은따옴표 ' ', 큰따옴표 " " (연합뉴스 방식). 굽은따옴표(‘ ’ “ ”)는 쓰지 않는다” 규칙 추가. `normalizeDraft` 가 `title`·`subtitle`·`body`·`image_caption` 의 굽은따옴표를 직선으로 정규화(다시 다듬기 `rewrite` 부제 포함).
  - **온조 API** (`src/routes/api.mjs`): `POST /api/onjo/articles` · `PATCH /api/onjo/articles/:id` 저장 직전 `title`·`subtitle`·`body`·`image_caption`·`image_alt` 정규화(자동 텍스트 교체 `expected_revision` · 사진 전용 교체 `photo_only` 포함).
  - **관리자 저장** (`src/routes/admin.mjs`): 새 기사 작성·수정 저장 시 `title`·`subtitle`·`body`·`image_caption`·기존 `image_alt` 정규화.
  - **예외(신년사·송년사 원문 보존)**: 제목에 `신년사`·`송년사`·`인사말`이 있거나 `body_layout='greeting_box'`인 원문 보존 기사는 **본문(body)의 굽은따옴표를 바꾸지 않고 원문 그대로** 둔다(제목·부제·캡션/alt 는 직선 통일). 기존에 보관 중인 과거 이관 기사 DB 는 일괄 수정하지 않으며, 앞으로 들어오거나 저장되는 기사·AI 출력부터 적용한다.
  - 단위 테스트 `test/v1474-straight-quotes.test.mjs` 추가(3곳).
- **v14.73 (홈 탑뉴스 지역 분산·주요뉴스 우선 엔진 · 서브면 사이드바 칼럼 목록 · 서브면 좌·우 하단 균형)**: `style.css?v=67` · `app.js?v=22` · `admin.css?v=26` · `admin.js?v=18`
  - **홈 탑뉴스 지역 분산·주요뉴스 우선 엔진** (`src/views/home.mjs` · `src/routes/reader.mjs`): `topNewsRegionKey` · `diversifyTopNews(candidates, limit, { maxPerRegion })` — 탑뉴스 후보(우선순위 = 편집국이 직접 체크한 주요뉴스 → 최신 발행순)에서 **같은 지역 버킷은 `maxPerRegion`(`TOP_NEWS_MAX_PER_REGION = 1`)건까지만 먼저** 고르고, 자리가 남으면 버킷마다 2건, 그래도 남으면 지역 제한 없이 최신순으로 채워 **빈 칸이 생기지 않는다**(안전 폴백). 지역 키는 ① `region_secondary`(없으면 `region_primary`) ② 지역 보도자료(`local`) 하위 카테고리(천안시·세종시·아산시…) ③ 둘 다 없으면 미지정 버킷 `''`(정치·사회 등도 한 버킷으로 묶여 1칸씩만). **편집국 지정 `탑뉴스`(is_top_news)는 맨 앞 + 지역 제한 예외**. 타입 D `pickFeedEditorial` 의 탑뉴스 자동 채움·헤드라인 자동 채움(지정 헤드라인이 모자랄 때·폴백)과 magazine `최신 뉴스`(8칸), `reader.mjs` 의 `is_top` 지정이 없을 때의 자동 폴백 헤드라인(최신 48건 후보에서 분산)에 공통 적용. **`/articles`·`/category/*` 목록은 기존 순수 최신순 그대로**.
  - **서브면 사이드바 칼럼(오피니언) 섹션 정돈** (`src/views/pages.mjs` · `src/public/style.css`): 오피니언·칼럼·기자수첩·특별기고 카테고리 섹션(`side_cat_*`)은 2×2 큰 사진 카드(`sc-photo-grid`) 대신 세로 목록(`.sc-op-list`)으로 — **맨 위 1건만 작은 둥근 프로필(60×60 · `border-radius: 14px` · `object-position: center 15%`) + 제목**, 아래 3건은 제목만. 같은 필자 프로필 사진이 4번 반복되던 문제 해소(포토뉴스 등 다른 섹션의 `sc-photo-grid` 는 그대로).
  - **서브면 좌·우 하단 균형** (`src/routes/reader.mjs` · `src/views/admin.mjs` · `src/routes/admin.mjs`): 목록 기본 페이지당 기사 수를 15건 → **12건**으로 줄이고 `listPageSize(settings)` 가 설정 `list_page_size`(5~30 · 비어 있으면 12)를 읽는다. 관리자 설정 ‘기사 표시 옵션’에 **목록 페이지당 기사 수** 입력칸(`list_page_size`)을 추가해, 사이트의 사이드바 높이(배너·모듈 증감)에 맞춰 코드 수정 없이 조절해 좌우 하단 끝선을 맞춘다(기본 12건은 PC 1280px 실측 기준 — 굿뉴스365 11건 · 시사픽 9건이 가장 근접). 페이지네이션·기사 누락 없음(서버 페이지당 건수 그대로).
  - 단위 테스트 `test/v1473-topnews-diversify.test.mjs` 추가(3곳) · 캐시 버스터 단언 `style.css?v=67` 갱신.
- **v14.72 (배너 PC/모바일 선택 단추 · 오피니언 1차+2차 조회 · PC 푸터 하단 컴팩트)**: `style.css?v=66` · `app.js?v=22` · `admin.css?v=26` · `admin.js?v=18`
  - **배너 등록·수정판 `노출 기기` 선택 단추** (`src/views/admin.mjs` · `src/routes/admin.mjs` · `src/public/admin.css`): 배너 정보 카드에 **전체 (PC + 모바일)**(`all`) / **PC만 표시**(`pc`) / **모바일만 표시**(`mobile`) 3개 라디오 단추(`.dev-pick-field`·`.dev-pick-opt`). 이전에는 AdSense 수동 단위에만 `device` 가 쓰이고 이미지·GIF·MP4 배너는 `device='all'` 로 강제되던 것을 풀어 이미지 배너도 고른 값을 저장한다. `/admin/banners` 목록 제목 옆에 작은 기기 뱃지(`전체`/`PC`/`모바일`, `.banner-dev-badge`).
  - **배너 기기 렌더** (`src/views/layout.mjs` · `src/views/home.mjs` · `src/public/style.css`): 모든 배너 항목(`.ad-item`·`.wing-banner`·`.home-popup-card`)에 `ad-dev-pc`/`ad-dev-mobile` 클래스와 `data-device="all|pc|mobile"` 를 붙이고, `@media (max-width: 680px)` 에서 PC 전용 배너를, `@media (min-width: 681px)` 에서 모바일 전용 배너를 `display:none !important` 로 숨긴다. 서버 쪽 `deviceAllows`(휴대폰 UA) 필터도 그대로 동작하며 홈 레이어 팝업 배너도 포함한다. `deviceAllows`·`bannerDeviceOf` 공개.
  - **홈 오피니언·/category/opinion 1차+2차 조회**: `visibleArticles`·`listVisibleArticles`·`countVisible` 은 `category_id IN (...) OR secondary_category_id IN (...)` 로 조회하고, 홈 오피니언 박스와 `/category/opinion` 은 `categoryScopeIds(opinionCat)`(오피니언 + 칼럼 + 기자수첩)로 최신순으로 읽는다. classic 타입 '최신 뉴스'는 2차 카테고리가 오피니언인 기사도 중복 제외하고, 시사픽 홈 히어로 섹션도 2차 카테고리를 포함한다.
  - **PC 푸터 하단 컴팩트** (`src/public/style.css`): COPYRIGHT 줄을 위 ‘열린보도원칙’ 바로 아래(20px)에 붙이고, 오른쪽(앱 설치·맨 위로·POWERED BY 온조)은 두 줄로 압축(앱 설치 + ▲ 한 줄 · POWERED BY 아래 한 줄). 왼쪽 열은 행 높이를 꽉 채워(`align-items: stretch`) 심의서약 배지를 `margin-top: auto` 로 맨 아래에 둬 배지 하단선 = POWERED BY 하단선을 유지한다. `.footer-bottom-row` margin-top 20px.
  - **목록 발췌·첫 사진 회귀 수정** (`src/views/pages.mjs` · `src/store.mjs`, 지니 12:02 리뷰): `listExcerpt` 가 `substr(body,1,900)` 로 잘린 끝의 미완성 태그(`<[^>]*$`)와 `data:image…` 조각을 발췌에서 지운다. 목록 조회(`listVisibleArticles`·`listSearchVisible`)는 `body_img_tag`(본문 첫 `<img` 앞 1200자)를 함께 읽어 대표 사진이 비어 있는 기사도 900자 뒤 첫 사진을 썸네일로 쓴다(`fillListImages` → `firstBodyImage`). 원문 body·DB 값은 그대로.
  - 단위 테스트 `test/v1472-banner-device-and-opinion-secondary.test.mjs` 추가(3곳, 잘린 img 태그·900자 뒤 첫 사진 회귀 포함) · 캐시 버스터 단언 `style.css?v=66` · `admin.css?v=26` 갱신.
- **v14.71 (서브면 목록 사진 옆 본문 요약 2~4줄 · 카테고리 머리말 건수 줄 제거 · 오피니언 프로필 카드 · 홈 오피니언 최신순 · 푸터 하단 기준선)**: `style.css?v=65` · `app.js?v=22` · `admin.css?v=25` · `admin.js?v=18`
  - **서브면 목록 카드 본문 요약** (`src/views/pages.mjs` · `src/public/style.css`): 전체기사·카테고리·지역 보도자료·검색 목록(`listCards`)에서 사진 옆에 본문 앞부분 발췌를 보여 준다. `listExcerpt`가 DB `body`의 HTML 태그·엔티티를 정리하고 `[굿뉴스365]`·`[시사픽]` 제호 말머리와 사진 캡션을 떼어낸 뒤 앞 360자만 발췌한다. 부제가 있으면 부제 1줄 + 본문 3줄(`.lc-excerpt.is-with-sub`), 없으면 본문 4줄(`-webkit-line-clamp: 4`). `.list-card { align-items: stretch }` · `.lc-body` flex column · `.lc-meta { margin-top: auto }`로 메타 줄을 사진 하단선에 맞춘다. 부제와 본문 첫 문장이 같으면 두 번 쓰지 않는다. 모바일 ≤680px은 요약 2줄·사진 16:9 유지.
  - **가벼운 목록 조회** (`src/store.mjs` · `src/routes/reader.mjs`): `listVisibleArticles` · `listSearchVisible` — 카드에 필요한 컬럼만 고르고 `substr(a.body, 1, 900)`만 읽는다(28만 건 아카이브에서도 안전). 홈·관리자·API는 기존 `visibleArticles` 그대로.
  - **머리말 건수 줄 제거** (`src/views/pages.mjs` · `src/public/style.css`): 카테고리(`/category/*`)·전체기사(`/articles`) 머리말의 `총 N건의 기사` 줄을 없애 제목 바로 아래 칩 바가 오게 정리(`.listing-page .page-head .cat-chips { margin-top: 12px }`). 제목·칩 바 겹침 0.
  - **오피니언·특별기고·칼럼 프로필 카드** (`src/views/pages.mjs` · `src/public/style.css`): 오피니언 계열 목록(`is-opinion-list`)은 썸네일을 `96×96`(모바일 `76×76`) 둥근 사각(`border-radius: 14px`, `object-fit: cover; object-position: center 15%`) 프로필로. 기자수첩은 제외.
  - **홈 오피니언 박스 최신순** (`src/routes/reader.mjs`): D타입에서 `opinion_cols`(기자수첩·칼럼 2열) 모듈이 실제로 켜져 렌더될 때만 오피니언 자체 기사로 제한하고, 꺼져 있으면 `categoryScopeIds(opinionCat)`로 하위 카테고리까지 최신 발행순으로 뽑는다.
  - **magazine 좁은 화면 목록 보정** (`src/public/style.css`): ≤1120px에서 `.type-magazine .listing-layout` 1단(본문 칸 0px 무너짐·가로 넘침 방지).
  - **PC 푸터 하단 기준선** (`src/public/style.css`): `.footer-bottom-row { align-items: flex-end }` + 심의서약 배지 `margin-top: 16px` + `powered-by` transform 해제로 왼쪽(COPYRIGHT·배지)과 오른쪽(POWERED BY 온조)의 하단선을 일직선으로.
  - 단위 테스트 `test/v1471-list-excerpt.test.mjs` 추가(3곳) · 캐시 버스터 단언 `style.css?v=65` 갱신.
- **v14.70 (3곳 공통 지역 보도자료 칩 한 줄 · 홈 오피니언 증명사진 80×80 축소 · 관련기사 셔틀 높이 통일 · 시사픽 공개 에셋 동기화)**: `style.css?v=64` · `app.js?v=22` · `admin.css?v=25` · `admin.js?v=18`
  - **지역 보도자료 서브 탭 1줄 정렬** (`src/views/pages.mjs` · `src/public/style.css`): 칩이 많은(8개 이상) 하위 메뉴 바는 첫 칩 문구를 **`전체`**(`aria-label`에 전체 이름 유지)로 짧게 줄이고, 칩 간격 4px·좌우 패딩 5px 9px·글자 13px로 정돈해 PC(1280~1440px)에서 19개 칩이 2줄로 꺾이지 않고 **한 줄**에 들어간다. 더 좁은 화면·모바일은 `flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none` **가로 스와이프**로 유지(2줄 꺾임 없음). URL·`aria-label`·`.is-active`는 그대로.
  - **홈 '오피니언' 박스 증명사진 축소** (`src/views/home.mjs` · `src/public/style.css`): D타입 4단 지역 칸의 `오피니언`(증명사진이 대표 사진인 칼럼 — `is-opinion` 표시, `data-region="opinion"`)과 기자수첩·칼럼 2열 블록(`.feed-op-lead`)은 **박스 틀 없이 그대로 두고** 첫 기사 사진만 16:10 확대 대신 **80×80px 둥근 사각**(모바일 72×72 · `object-fit: cover; object-position: center 20%`)으로 줄여 제목 왼쪽에 나란히 배치한다.
  - **관련기사 셔틀 좌·우 박스 높이 통일 · 줄 균일화** (`src/public/admin.css` · `src/public/admin.js` · `src/views/admin.mjs`): `.rel-shuttle { align-items: stretch }`로 후보(360px 고정 스크롤)와 선택 박스가 항상 같은 높이로 나란히 맞고, 오른쪽 목록은 남는 높이를 채운다. 후보·선택 항목은 `flex: none` · padding 4px 8px · 최소 높이(후보 44px, 선택 72px) 통일 + 제목 2줄 클램프 — 잘린 제목은 툴팁(title)에 전체 제목 + 메타(ID·날짜·카테고리)로 확인.
  - **시사픽 공개 에셋 템플릿 동기화** (`sisapick-onjo/src/public/app.js` · `style.css`): 누락됐던 기사 사진 확대 라이트박스(`.art-zoom-btn` · `.art-lightbox` · `.art-lb-*`) CSS·JS와 모바일 영상 스와이프 JS를 3곳 공통으로 맞추고 `app.js?v=22` · `style.css?v=64`로 갱신.
  - 단위 테스트 `test/v1470-polish.test.mjs` 추가(3곳) · `related-shuttle` · `mobile-swipe-carousel` · `caption-gray-box` · `menu-dropdown` · `mobile-home-overflow` · `ai-draft` · `subtitle-migration` · `article-datetime-picker` · `admin-standard` 캐시 버스터 단언 갱신
- **v14.69 (3곳 공통 기사관리 한 줄 표 · 시간 3종 고정 · 기자명 '기자' 자동 · 미래 엠바고 출력 차단 가드 · 관련기사 간결·최신순)**: `admin.css?v=24` · `admin.js?v=17`
  - **기사관리 한 줄 표** (`/admin/articles` — `src/views/admin.mjs` · `src/public/admin.css`): 데스크톱 헤더·각 행을 정확히 6열 · 1기사 = 1줄로 정형화 — `[☐ 전체선택]` | `제목`(+제목 옆 간결한 관리 버튼 보기·수정·삭제, 번호·카테고리·기자·조회는 제목 툴툴팁/모바일 메타) | `출력 여부` | `입력시간` | `수정시간` | `발행시간`. 맨 앞 네모 체크박스로 전체선택·개별 선택(기존 일괄 작업 바 `#bulkForm` 연동). 시간은 한국시간 `YYYY-MM-DD HH:mm`, 좁은 화면은 `MM.DD HH:mm` 짧은 표기 — 등록대기·희망 엠바고의 발행시간은 `-`, 엠바고는 `엠바고 12.31 15:00`으로 구분. 좁은 화면(≤1100px)은 카드형 — 제목 2줄 → 상태 → 입력시간/수정시간/발행시간 3칸 라벨 박스 → 수정·출력/등록대기·보기·삭제 버튼.
  - **시간 3종 규칙** (`src/routes/admin.mjs`): `created_at`(입력시간)은 최초 등록 시각 **고정**(수정 저장·상태 전환에도 안 바뀜), `updated_at`(수정시간)은 수정 저장 때마다 자동 갱신, `published_at`(발행시간)은 최초 출력(또는 직접 지정한 입력·출력 일시) 시각 **고정** — 이미 출력된 기사를 제목·본문만 수정 저장해도 1초도 안 바뀜.
  - **기자명 자동** (`normalizeReporterName` — `src/util.mjs` · `src/routes/admin.mjs` · `src/views/admin.mjs` · `src/public/admin.js`): 이름만 입력하면(`송경화`) 저장 시 **`송경화 기자`**로 자동 정규화(이미 `기자`·`특파원`·`칼럼니스트`·`객원기자`·`통신원`·`편집국`·`취재팀`·`편집부`·`사진부`·`논설위원`·`데스크`·`본부`·`팀`·`부`·`실`·`국` 등으로 끝나면 그대로). placeholder `예: 이름만 입력 ('기자' 자동)` · 드롭다운에서 기자 계정을 고르면 이름에 `기자` 자동 표시 + 이메일 자동 입력 · 저장된 이름과 계정 이름을 정규화해 비교하므로 선택 상태 유지.
  - **미래 엠바고 안전 가드** (`src/routes/admin.mjs`, 지니 이슈 #5 지적): `embargo_at`이 아직 오지 않은 기사(엠바고 예약 · 희망 엠바고가 적힌 초안)를 단건 저장·일괄 전환·대시보드 바로가기로 `published`로 바꾸려 하면 차단 — 상태 유지 · 비공개 사진 승격 없음 · `"엠바고 해제 시각 전에는 출력할 수 없습니다. 해제 시각을 지우거나 엠바고 해제 후 출력하세요."` 안내. 해제 시각이 지난 엠바고는 그대로 허용, 해제 시각 칸을 명시적으로 비워 저장하면 취소로 보고 허용, 일괄은 미래 엠바고 기사만 빼고 나머지만 출력. 관리자·기자 모두 `draft` 저장 시 입력한 희망 `embargo_at`을 일관되게 보존(비우면 `null`). 관리자 편집 화면의 등록대기 초안은 엠바고 칸 기본값을 비워 둔다(원치 않는 희망 시각이 끼지 않게).
  - **관련기사 셔틀 간결화 + 최신순** (`src/store.mjs` · `src/views/admin.mjs` · `src/public/admin.js` · `src/public/admin.css`): 후보·선택 카드는 **체크박스 + 기사 제목만**(긴 제목만 자연 줄바꿈 — ID 뱃지·메타 줄·키워드 뱃지·본문 핵심어 줄은 제거하고 툴툴팁만). 오른쪽 ↑/↓/빼기는 컴팩트 버튼. 추천 결과는 `published_at DESC, id DESC` **최신순**(지명·상투어 제외 + 문서 빈도 상한 필터 유지).
  - 단위 테스트 `test/article-list-and-reporter-norm.test.mjs` 추가(3곳) · `related-shuttle` · `article-datetime-picker` · `published-at-first-input` · `mobile-admin-ui` · `admin-ui` 단언 갱신
- **v14.68 (3곳 공통 관련기사 접힘/펼침 + 좌우 셔틀 박스 + 본문 내용 자동 추천)**: `admin.css?v=23` · `admin.js?v=16`
  - **접힘/펼침**: 평상시 한 줄 요약(`관련기사 · N건`)만 보이고, 클릭하면 쫙 펼쳐진다(`<details class="related-panel" id="relatedCard">`). 펼치는 순간 아직 추천 전이면 자동으로 후보를 불러온다.
  - **좌우 셔틀 박스** (`src/views/admin.mjs` · `src/public/admin.css` · `src/public/admin.js`): 왼쪽 ‘추천·검색 후보’(키워드 검색창 + `검색` + `추천 다시` + 체크박스·제목·발행일·카테고리·겹친 핵심어 뱃지) ↔ 가운데 `추가 →` / `← 삭제` ↔ 오른쪽 ‘선택된 관련기사’(체크박스·↑/↓ 순서·빼기). **오른쪽으로 옮긴 기사만 hidden `related_ids`(쉼표 구분)로 저장**되고, 기존 수동 `related_ids` 구조·미지정 시 공개 박스 숨김은 그대로다. 모바일(≤680px)은 위(후보) / 가운데(`↓ 추가`·`↑ 삭제`) / 아래(선택) 세로 스택.
  - **자동 추천 API** (`POST /admin/api/articles/related-suggest` — `src/routes/admin.mjs` · `src/store.mjs`, JSON + `X-CSRF-Token`): 지명(세종·세종시·충남·아산·천안 등)·기관명·보도자료 상투어(밝혔다·말했다·사업·추진·지원 등)와 서술어 어미를 빼고 **제목(6)·태그(5)·부제(3)·본문(1) 가중 핵심어**를 뽑아 문서 빈도 상한(발행 기사의 1.5%, 최소 30)으로 흔한 말을 걸러낸 뒤 **`articles_fts` FTS5 `bm25()`** 로 발행(published) 기사만 랭킹(핵심어 2개 이상 겹침 우선 → bm25 → 최신순, 최대 15·최대 20건). 현재 기사·이미 선택한 기사 제외, FTS5 미지원/2글자 핵심어만 있으면 LIKE 폴백. 같은 기사·핵심어 반복 요청은 20초 캐시(즉시 응답). 응답 `{ ok, keywords, items[{ id, title, published_at, category_name, parent_category_name, matched[], rank }] }`.
  - 단위 테스트 `test/related-shuttle.test.mjs`(3곳) — `세종시, 아인하우스 기능보강사업 완료` 예시에서 `아인하우스`·`기능보강사업`·`복권기금` 겹친 기사가 상위(세종시 일반 기사 제외), 지명 불용어 제외, 권한/CSRF, 수동 `related_ids` 저장 호환, 마크업·CSS·모바일 스택.
- **v14.67 (3곳 공통 기사 작성·수정 화면 입력·출력 일시 · 엠바고 해제 시각 직접 설정)**: `admin.css?v=22` · `admin.js?v=15`
  - **발행 설정 카드에 시간 칸 2개** (`src/views/admin.mjs`): **입력·출력 일시** `<input type="datetime-local" name="published_at_input">`(한국시간, 선택 — 비우면 자동) + hidden `published_at_orig`. **엠바고 해제 시각** `<input type="datetime-local" name="embargo_at">` 유지(관리자: ‘엠바고 예약’ 선택 시 표시 · 기자: ‘희망 엠바고 해제 시각’으로 항상 표시). 기존 기사 수정 화면을 열면 DB의 `published_at`·`embargo_at` 이 한국시간 `YYYY-MM-DDTHH:mm` 으로 채워진다. 안내·작은 설명은 칸 안에, 모바일에서도 1열로 깨지지 않는다.
  - **KST ↔ UTC 헬퍼** (`src/util.mjs`): `kstInputToIso(datetime-local 값)` → UTC ISO(+09:00 고정, 빈 값·형식 오류·2/31·24:00 같은 없는 날짜는 null) · `isoToKstInput(iso)` → KST `YYYY-MM-DDTHH:mm`(초 이하 버림).
  - **저장 규칙** (`src/routes/admin.mjs` `articleSave` · `articlesBulk`):
    - `published_at_input` 이 `published_at_orig` 와 **다를 때만** 반영 → 안 건드리면 기존 `published_at` 이 초 단위까지 그대로. 형식 오류는 저장하지 않고 오류 안내. 미래·과거 시각 모두 허용.
    - 비워 두면 **v14.66 자동 규칙** 그대로: 신규는 `now` · `draft → published` 는 `created_at`(최초 입력 시각) · 이미 출력된 기사는 기존 `published_at` 유지 · 엠바고 예약은 `embargo_at` 이 곧 출력 시각.
    - 초안(`draft`)에 직접 지정해 둔 ‘희망 입력·출력 일시’(`published_at`)가 있으면 나중에 관리자가 출력할 때(단건·일괄) 그 시각을 존중한다. 없으면 v14.66 대로 `created_at` 폴백. 일괄 ‘등록대기’는 기존 `published_at` 을 비운다.
    - **기자(`reporter`) 권한 유지(v14.55)**: 즉시출력·엠바고 상태 전환은 여전히 불가(저장은 항상 `draft`). 다만 초안에는 희망 `embargo_at`·`published_at` 을 적어 저장할 수 있고, 초안은 공개되지 않는다.
    - 엠바고 예약 저장 시 `published_at = embargo_at`. 관리자가 초안을 그대로 다시 저장해도 희망 엠바고 시각은 보존되며, ‘엠바고 예약’ 을 고르면 그 시각이 채워진다(초안에 저장된 희망 엠바고 시각은 관리자 화면에 안내).
  - 단위테스트 `test/article-datetime-picker.test.mjs` 추가.
- **v14.66 (3곳 공통 타사 이관 부제 무손실 헬퍼 · `og:title` 상한 · 관리자 편집창 부제 실시간 카운터)**: `admin.css?v=21` · `admin.js?v=15`
  - **타사 이관 부제 무손실 정규화 헬퍼** `normalizeMigratedSubtitle(input)` (`src/util.mjs`): 타사 홈페이지·CMS에서 옮겨 온 부제·제목을 '원 기사 그대로' 보존하기 위한 공통 정규화. `\r\n`·`\r` → `\n` · `<br>`/`<br/>`/`<br />`(속성 포함)·`</p><p>` → `\n` · 허용된 HTML 서식 태그(`p`·`span`·`strong`·`b`·`em`·`i`·`u`·`font`·`a` 등)만 제거하고 **`<스무살 입사했습니다>`·`<고마>`·`<국가정보자원관리원 본원>` 같은 일반 텍스트 꺾쇠(`<>`)는 100% 보존** · `&nbsp;`·`&lt;`·`&gt;`·`&amp;` 등 엔티티만 글자로 복원 · 줄 안 연속 공백만 한 칸으로 줄이고 각 줄 trim — **개행은 절대 평탄화하지 않음**. 이관 스크립트가 부제를 DB에 넣기 직전에 적용: `import { normalizeMigratedSubtitle } from './src/util.mjs'`. 온조 API `onjoSubtitleValid`(온조 external 전용)와는 별개로, 이관 데이터를 강제 변형·차단하지 않는다.
  - **`og:title` 길이 상한** `articleOgTitle(title, subtitle, { max: 110, subMax: 40 })` (`src/util.mjs` · `src/views/pages.mjs`): 공유용 `og:title`(·`twitter:title`)은 `제목 - 부제 첫 줄(최대 40자)` · 전체 최대 110자로 자른다. 상세 화면 부제 원문(`<p class="art-sub">`)은 절대 자르지 않는다.
  - **관리자 편집창 부제 안내·카운터** (`src/views/admin.mjs` · `src/public/admin.js` · `src/public/admin.css`): 부제 `<textarea name="subtitle" rows="2" maxlength="300">`는 그대로 유지. 라벨 옆 `신규 권장: 최대 2줄 · 줄당 40자` + 실시간 카운터 `M줄/2 · 최장 N자/40` — 2줄 초과 또는 줄당 40자 초과 시 **주황 경고색(`#c2410c`)만** 표시하고 저장은 막지 않는다(긴 이관 부제 편집 방해 금지).
  - 단위테스트 `test/subtitle-migration.test.mjs` 추가.
  - **등록대기 → 즉시출력 시 '최초 입력 시각'으로 출력** (`src/routes/admin.mjs` — 단건 `articleSave` · 일괄 `status:published`): `draft` 기사를 출력하면 `published_at` 을 저장 시각(`now`)이 아니라 `created_at`(최초 입력 시각)으로 기록한다. 이미 출력된 기사의 `published_at` 은 유지, 엠바고 기사는 `embargo_at` 규칙 유지, `created_at` 이 비었을 때만 `now` 폴백.
  - 단위테스트 `test/published-at-first-input.test.mjs` 추가.
- **v14.51 (3곳 공통 공개 홈 메모리 캐시 — TTL 60초 · 쓰기 시 즉시 무효화 · `X-Home-Cache` 헤더)**: 신규 `src/home-cache.mjs`
  - **대상**: 공개 홈 `GET/HEAD /` HTML만. 쿼리스트링이 없거나 안전 파라미터(`utm_*`·`fbclid`·`gclid`·`_ga` 등)만 있을 때. 캐시 키는 `tenant.slug|PC·모바일`(수동 AdSense 배너 기기 분기).
  - **제외(바이패스)**: 관리자 세션 쿠키(`ns_sid`)·미리보기/드래프트 쿠키, `?preview=`·`?draft=`·`?page=`·임의 쿼리스트링, GET/HEAD 외 메서드 → 이 경우 `X-Home-Cache: BYPASS`(캐시 읽지도 쓰지도 않음).
  - **응답 헤더**: `Cache-Control: no-cache` 유지 + 디버그용 `X-Home-Cache: HIT | MISS | BYPASS`. 엔트리 상한 32개·4MB LRU, TTL 은 `HOME_CACHE_TTL_MS`(≤10분) 또는 `setHomeCacheTtl(ms)`로 주입.
  - **즉시 무효화** `clearHomeCache(tenantSlug?)`: 온조 API 기사 등록·수정·삭제·후착 사진 CAS(`photo_only`), 관리자 기사 저장·삭제·일괄(삭제/이동/상태), 배너 등록·수정·삭제·게재 ON/OFF, 카테고리 저장·삭제, 설정 저장·레이아웃 타입 전환·홈 모듈 저장. 조회수 증가(`UPDATE articles SET views = views + 1`)는 무효화하지 않음. `attachHomeCacheInvalidation(db, slug)`(tenant DB `prepare` 래퍼)가 `articles`·`banners`·`settings`·`categories` 쓰기를 자동 감지해 한 번 더 비운다.
  - 단위테스트 `test/home-cache.test.mjs`(MISS→HIT 동일 HTML · 모바일 키 분리 · 관리자/미리보기 바이패스 · 기사 등록/수정/사진/삭제 · 배너 등록/관리자 저장/토글/삭제 무효화 · 조회수 비무효화 · TTL 만료).
- **v14.50 (온조 후착 사진 연동 — 사진 전용 CAS · 빈 사진 확인 영수증 · `image_alt`)**: DB `articles.image_alt` · `image_sha256` · `image_input_sha256` · `image_empty_confirmed`(기본 0) 자동 `ALTER TABLE`
  - **사진 전용 CAS 패치** `PATCH /api/onjo/articles/:id` (`photo_only: true` + `expected_photo_revision` · `expected_external_id` · `expected_image_url` · `expected_image_sha256` · 선택 `expected_image_state: 'empty-confirmed'`): 글값(제목·본문·정렬 등)은 바꾸지 않고 대표 사진·캡션·출처·alt·해시만 교체. 업로드 전후 각각 영수증(`photo_revision` — 기사 값 전체 + 사진 필드, 조회수 제외)을 대조해 기자 수동 수정·동시 수정이면 409 `article_changed`. JPEG(800×1000 이내, Pillow 디코드 검증)는 일반 업로드와 같은 WebP(quality 85, 800×1000 이내)로 압축 보관한다(v14.80 이전에는 `preserveJpeg:true` 로 원본 그대로 보관), 이전 사진은 삭제하지 않는다.
  - **빈 사진 확인 영수증** (`image_state`: `empty-confirmed` / `present-confirmed` / `unknown`): 사진 없이 갓 생성된 온조 기사(`POST`, 미디어 입력 없음·본문 `<img>` 없음·`news`·영상 없음)만 `image_empty_confirmed=1`로 인증하고, 그 영수증으로만 첫 사진을 CAS 교체할 수 있다. 기존 빈 기사·본문 이미지 폴백·관리자/텍스트 수정·동시 수정은 인증하지 않는다. `GET` 응답에도 `photo_revision`·`image_state`·`image_sha256`·`image_input_sha256`·`image_alt`·`photo_origin_onjo` 포함.
  - **관리자 저장·일괄작업·텍스트 패치**: 사진이 바뀌면 `image_alt`/해시를 비우고 `image_empty_confirmed=0`, 사진 그대로면 기존 alt·해시 유지. 공개 렌더 `<img alt>`·OG `imageAlt`는 `image_alt || image_caption || 제목`.
  - `GET /api/health`에 `article_photo_patch: 'photo-v1'`, `article_photo_empty: 'empty-v1'` 추가 · 단위테스트 `test/protected-photo-cas.test.mjs`.
- **v14.49 (푸터 하단 컴팩트 — COPYRIGHT·인터넷신문윤리위원회 배지 줄을 열린보도원칙 바로 아래로)**: `style.css?v=58`
  - `.footer-bottom-row` `align-items: flex-start; margin-top: 12px` · `.footer-bottom-left`(COPYRIGHT + 배지) 칸을 새로 두어 열린보도원칙(`.fl-open`) 줄과 COPYRIGHT 줄 사이를 약 18~20px로 축소(기존 70~120px). 오른쪽 앱 설치 · 맨 위로 · POWERED BY 온조 묶음(`.footer-end`)은 위끝 정렬 그대로, 모바일은 세로 배치 유지.
- **v14.48 (본문 공백 정리 · 세로 대표 이미지 float · 부제–기자 줄 간격 · ✂ 자르기 이미지 프록시)**: `style.css?v=57` · `admin.css?v=18` · `admin.js?v=13`
  - **본문 공백 정규화** `normalizeArticleBody` (`src/util.mjs`): 관리자 저장·온조 API(POST/PATCH)·공개 렌더 시 맨 앞 `[제호]` 말머리 뒤 공백(스페이스·전각공백·`\u00a0`)을 정확히 1칸으로, 한 줄 안의 2칸 이상 연속 공백도 1칸으로 정리(줄바꿈·문단 빈 줄 유지).
  - **양쪽 정렬 가독성**: `.art-body`에서 `word-break: keep-all` 제거(긴 단어 앞 간격이 벌어지지 않게) · 편집 textarea 미리보기도 `word-break: normal`·`text-align-last: left`.
  - **세로형 대표 이미지 float**: `.art-figure:has(> .art-zoom-wrap.is-portrait)`를 `float: left; max-width: min(420px, 50%); margin: 4px 24px 16px 0`으로 띄워 본문이 그림 오른쪽으로 감싸 흐름 · ≤720px에서는 `float: none; width: 100%`(기존처럼 위아래 배치).
  - **부제–기자 줄 간격**: `.art-sub` `margin-bottom` 16px → 27px.
  - **✂ 자르기 이미지 프록시** `GET /admin/image-proxy?url=…` (관리자 세션 전용): 외부·R2 이미지를 same-origin으로 받아 Canvas 크롭 가능 · http/https만 · 사설/루프백/링크로컬/`.internal` 차단(DNS 포함) · 리다이렉트 재검사 · `image/*`만 · 최대 15MB · `Cache-Control: private, max-age=60`. 자르기 모달 라벨 한 줄 고정(`.crop-row-label`).
- **v14.47 (3곳 공통 기사 본문 양쪽 정렬 기본 + 기자 선택 버튼 · ✂ 대표 이미지 자르기)**: `style.css?v=56` · `admin.css?v=17` · `admin.js?v=12` (굿뉴스365 `style.css?v=56`·`admin.css?v=17`·`admin.js?v=11` / 시사픽 `style.css?v=50`·`admin.css?v=17`·`admin.js?v=11`)
  - **기본 공통사항 — 기사 본문 양쪽(좌우) 정렬**: `.art-body` 기본 `text-align: justify; text-align-last: left; word-break: keep-all; overflow-wrap: break-word;` · 사진·캡션 틀(`.art-body figure, .art-body figcaption`)은 왼쪽 정렬 유지. 기존 기사는 `body_align` 값이 없어도 기본 양쪽 정렬로 출력된다.
  - **기자 선택 버튼**: 기사 작성·수정 화면 본문 칸 위(`📷 사진방에서 고르기` 옆)에 **`양쪽 정렬`(기본) / `왼쪽 정렬`** 선택 → 본문 textarea 미리보기 정렬이 즉시 바뀐다. DB `articles.body_align`(`justify` 기본 | `left`) 자동 `ALTER TABLE`, 공개 기사 `left`면 `.art-body.align-left { text-align: left }`.
  - **온조 API `/api/onjo/articles`**: 선택 필드 `body_align`(`justify` 기본 · `left` · 생략 시 justify · 그 밖의 값 400 `invalid_body_align`) 추가. `PATCH`도 동일. `GET /api/health`에 `article_body_aligns: ['justify','left']`.
  - **✂ 대표 이미지 자르기**: `대표 이미지` 미리보기 아래 **`✂ 자르기`** 버튼 → 모달에서 위·아래·왼쪽·오른쪽 %(범위 슬라이더+숫자, 0~45%)와 프리셋(`위·아래 15%`, `좌우 15%`, `정사각형(가운데)`, `초기화`)으로 실시간 미리보기. `자르기 적용` → Canvas로 잘라 JPEG(quality 0.9)로 `POST /admin/image-crop` 업로드(R2/WebP 파이프라인) → 대표 이미지 미리보기·`또는 이미지 URL` 칸 즉시 갱신(저장 시 반영). 외부 이미지가 CORS로 막히면 안내 문구.
  - 단위테스트 `test/body-align.test.mjs`, `test/image-crop.test.mjs` · E2E `test/body-align-e2e.py`, `test/image-crop-e2e.py` 추가.
- **v14.46 (메인 `main_mid` 구글 광고를 2단 밴드 왼쪽 본문 칼럼 맨 아래로 이동 · 좌우 칼럼 바닥선 일치 · 우측 사이드바 배너 규격 표시 300×80)**: `style.css?v=55` (시사픽 `style.css?v=49`)
  - **`main_mid` 자리 이동**: D타입(피드) 홈에서 `main_mid` 를 `.home-band` 바깥 전체 폭 모듈이 아니라 **마지막 2단 밴드의 왼쪽 본문 칼럼(`.home-band-main`) 맨 아래**(현장n이슈 기사 아래 · ‘제보를 기다립니다’ 왼쪽 옆)에 렌더. 밴드가 없는 레이아웃에서만 `section_banner` 직전(그것도 없으면 끝) 폴백. `home_bottom` 은 맨 아래 그대로.
  - **좌우 칼럼 바닥선 일치**: `.home-band { align-items: stretch }` · `.home-band-main > [data-home-module="main_mid"] { margin-top: auto }`(기사와 간격은 `.home-band-main` gap 40px 이상) · `.home-band-side > .home-module:has(.report-cta) { flex: 1 1 auto; display: flex; flex-direction: column; gap: 28px }` + `.report-cta { flex: 1 1 auto; align-content: center }` — ‘많이 본 뉴스’와 ‘제보를 기다립니다’ 사이 28px, 제보 박스가 늘어나며 내용은 상하 가운데 정렬, 왼쪽 광고 바닥과 정확히 일치. `.home-band-main .home-mid-ad` 는 가운데 정렬·아래 여백 0.
  - **관리자 안내 문구**: `src/db.mjs`·`src/views/admin.mjs` 의 우측 사이드바 배너(`side`) 규격을 **표시 300×80 · 권장 제작 600×160(2배 고해상도)** 으로 갱신, `main_mid` 안내도 새 자리(2단 밴드 왼쪽 칼럼 맨 아래 728×90급)로 수정. 단위테스트 `test/home-mid-ad.test.mjs` 추가.
- **v14.45 (PWA 앱 아이콘 고급 브랜드 개편 — 둥근 스쿼클 + maskable)**: `pwa/icon-512.png` · `pwa/icon-192.png` · `pwa/icon-maskable-512.png` · `pwa/apple-touch-icon.png` 교체 · 아이콘 URL `?v=2`
  - 온조 기본 앱 아이콘을 깊은 네이비 그라데이션(`#0A1733` → `#1A3165`)의 둥근 스쿼클(투명 바탕, 모서리 반지름 22%)로 새로 렌더 — 주황 펜촉 플레이 심볼, 상단 유광, 입체 그림자. `maskable`은 꽉 찬 사각형에 심볼을 중앙 66% 안전 영역 안에 배치.
  - `/manifest.webmanifest` 아이콘 주소 · 서비스워커 PRECACHE · `<link rel="apple-touch-icon">`에 `?v=2`를 붙여 기존 설치 기기의 서비스워커 캐시에도 새 아이콘이 바로 반영된다.
- **v14.44 (수동 Google AdSense 배너 — 배너 관리에서 광고 단위 등록·배치)**: `style.css?v=54` · `admin.css?v=16` (시사픽 `style.css?v=48`)
  - **DB `banners` 새 컬럼**: `ad_type`(`image` 기본 | `adsense`) · `ad_slot`(data-ad-slot) · `ad_width` · `ad_height` · `ad_format`(빈 값 고정 크기 | `auto` 반응형) · `device`(`all` | `pc` | `mobile`) — 기존 DB에도 자동 `ALTER TABLE`.
  - **관리자 `/admin/banners`**: 배너 등록/수정 화면에 **배너 종류(이미지·GIF·영상 / Google AdSense 수동 광고 단위)** 선택과 AdSense 카드(광고 단위 번호·형식·가로/세로 px·노출 기기) 추가. 목록에 `AdSense 수동 단위 · 720×90 · PC 전용 · slot …` 표시.
  - **독자 화면**: `bannerSlot`·`renderWingBanners`가 `ad_type='adsense'` 를 만나면 `<ins class="adsbygoogle" style="display:inline-block;width:Wpx;height:Hpx" data-ad-client data-ad-slot>` + `(adsbygoogle = window.adsbygoogle || []).push({})` 를 안전하게 렌더. 게시자 ID(⚙ 설정 `adsense_client_id`)와 슬롯이 있어야 그리고 `<head>`의 `adsbygoogle.js?client=…` 로더를 사용한다(자동 광고는 켜지 않음). `device` 는 요청 기기(휴대폰 UA)로 거르고 CSS(`.ad-dev-pc`/`.ad-dev-mobile`)로도 한 번 더 가린다.
  - **새 배너 자리**: `main_mid`(메인 중간 가로 광고 970×90급 — 피드 D형 `section_banner` 모듈 위) · `home_bottom`(메인 하단 728×90급). API `POST /api/onjo/banners` 도 `ad_type=adsense`·`ad_slot`·`ad_width`·`ad_height`·`ad_format`·`device` 를 받는다.
- **v14.43 (3곳 공통 📷 온조 사진방(미디어 보관함) — 사진 등록·검색 · 기사 작성 연동 · 온조 데스크 API)**: `admin.css?v=15` · `admin.js?v=11`
  - **DB `media_library`**: `id` · `title`(사진 이름/기관명) · `category`(기관 전경 | 기관 로고 | 언론사 로고 | 현장·행사 | 기타) · `keywords`(예: `충남도청, 홍성, 내포`) · `url`(R2 공개 URL 또는 `/uploads/...`) · `r2_key` · `width` · `height` · `size` · `storage` · `created_at` — 기존 DB에도 자동 생성(`CREATE TABLE IF NOT EXISTS`).
  - **관리자 `/admin/media` (‘📷 사진방’)**: 사이드바 표준 메뉴에 `📷 사진방` 추가(표준 관리자 메뉴 9개). 사진 여러 장(최대 20장 · 80MB) 한 번에 업로드(기존 R2/WebP 파이프라인 · `saveMedia`가 `r2Key` 반환), 제목·분류·검색 키워드 입력, 분류 필터 칩 + 키워드 검색, 카드형 썸네일 그리드, URL 복사, 수정(제목·분류·키워드), 삭제(기본은 DB만 — ‘원본 파일도 삭제’를 체크하면 R2 객체/로컬 uploads 파일도 정리).
  - **기사 작성·수정 화면 연동**: `대표 이미지` 옆과 `본문` 에디터 상단에 **`📷 사진방에서 고르기`** 버튼 → 모달에서 분류·검색어로 찾고 클릭 한 번으로 **대표 이미지로 넣기**(미리보기·빈 캡션/출처 자동 채움) 또는 **본문에 사진+캡션 삽입**(`<img src="…">` + `설명 / 사진=기관명` 한 줄).
  - **온조 데스크 API `/api/media-library`** (`X-API-Key` 또는 관리자 세션): `GET /api/media-library?category=&q=&limit=&offset=` — 기본 정렬(priority)이 **기관 전경 → 기관 로고 → 언론사 로고 → 현장·행사 → 기타**, 같으면 최신순(`order=recent` 최신순). `q`는 제목·키워드·분류 부분 일치(여러 단어는 모두 포함). 응답 `items[]`에 `url`·`title`·`category`·`keywords`·`width`·`height`·`credit`·`caption`·`snippet`. `POST /api/media-library` — `{ title, category, keywords, image(base64/data URL) }` JSON 또는 `multipart file` → 201 등록(`image_url`로 기존 URL만 등록 가능).
- **v14.42 (본사 매체 AI 한도 무제한 — 이번 달 N건 사용 · 본사 무제한)**: `admin.css?v=14` · `admin.js` 갱신
  - 환경변수 `ONJO_AI_UNLIMITED=1` 또는 설정 `ai_monthly_limit`이 `0`·음수·`unlimited`면 월 한도(기본 300건) 없이 AI 기사 작성을 사용한다. 사용 건수는 이번 달 사용량에 계속 기록된다.
  - 대시보드 한도 카드·새 기사 AI 패널에 **`이번 달 N건 사용 · 본사 무제한`**으로 표시하고 차단(429)·라이선스 게이트 없이 작성한다. 일반 구독사는 기존대로 월 300건 한도 유지.
- **v14.41 (배너 위치별 권장 제작 크기 · 실제 표시 크기 안내 갱신)**: `admin.css?v=13`
  - `/admin/banners` 안내 카드 · 배너 등록/수정 화면의 위치 선택지 · 권장 규격 안내문에 **레티나 2× 기준 제작 크기**와 **실제 표시 크기**를 함께 표시 — 헤더 띠배너 `320×96`(표시 높이 48px), 상단 2열 띠배너 `1120×160`(표시 약 568×80), 섹션 아래 띠배너 `746×156`(3열 표시 373×78 고정), 우측 사이드바 `600×150~180`(표시 폭 300px·높이 자동), 기사 본문 배너 `1200×180`(가로 꽉 참).
  - 안내표에 **‘실제 표시 크기’** 열을 추가하고 위치명을 구독자 용어로 정리(헤더 띠배너 · 상단 2열 띠배너 · 우측 사이드바 배너 · 기사 본문 배너(중간/하단)). 미니 배치도에 섹션 아래 띠배너(`section`) 슬롯을 추가(굿뉴스365·템플릿 10개 자리, 시사픽 9개 자리).
- **v14.40 (3곳 공통 PWA — 스마트폰 홈 화면에 앱처럼 설치)**: `pwa.css?v=1` · `pwa.js?v=1`
  - **동적 매니페스트 `/manifest.webmanifest`**: 사이트 설정(제호·주조색·태그라인)으로 자동 생성 — `name`·`short_name`·`start_url: /?source=pwa`·`display: standalone`·`background_color: #ffffff`·`theme_color: 브랜드색`, 바로가기(최신뉴스·영상·기사제보).
  - **경량 서비스 워커 `/sw.js`**: Network-First — 뉴스 화면은 항상 최신 기사로 열고, 오프라인·통신 불안 시 안내 화면(다시 시도)으로 폴백. 정적 자산(`/assets/*`, `/pwa-icon/*`, 매니페스트)만 캐시하며 **`/admin/*`·`/api/*`·`/captcha/*` 는 절대 캐시하지 않고 그대로 네트워크로 통과**.
  - **앱 아이콘 `/pwa-icon/*.png`**: 언론사 심벌 기반 192×192 · 512×512 · maskable 512×512 · apple-touch-icon 180×180.
  - **설치 버튼**: `<head>`에 manifest·theme-color·apple-touch-icon을 넣고, `beforeinstallprompt`가 잡히면 하단 `📱 앱 설치` 바(닫으면 14일 숨김)를 띄운다. iOS Safari는 `공유 → 홈 화면에 추가` 1줄 안내, 푸터에는 상시 `📱 앱 설치` 진입점.
- **v14.39 (섹션 아래 띠배너 3열 가로·세로 통일 · 온조 4컷 롤링 GIF)**: `style.css?v=53` · `app.js?v=20`
  - `.ad-strip.ad-section img` 를 `width:100%; height:78px; object-fit:contain` 로 — 1440에서 칸 폭 373px×78px을 세 배너 모두 꽉 채운다(찌그러짐 없음). 배너 3종은 746×156(2x 373×78) GIF로 통일: 호서·도란은 원본 애니메이션 프레임을 4.78:1 캔버스로 확장(호서 한지 질감·도란 흰 바탕+테두리), 온조는 로고·`onjo.kr →` 고정 + 중앙 4컷 롤링(24프레임·8초).
- **v14.38 (섹션 아래 띠배너 높이 78px·2~3열 자동 · 모바일 우측 사이드바 배너 숨김)**: `style.css?v=52` · `app.js?v=20`
  - **섹션 아래 띠배너(`section`) 높이 통일**: `.ad-strip.ad-section .ad-item`·`.ad-link`·`img` 높이 **78px**(75~80px 범위) 고정, 원본 비율 그대로 `object-fit:contain` 가운데 배치 — 568px 2열 박스에서도 찌그러짐·흐림 없이 선명하게 표시.
  - **등록 개수에 따라 2열/3열 자동**: `bannerSlot()`이 `strip`/`section` 배너가 2개면 `is-2col`, 3개 이상이면 `is-3col`(`repeat(3, minmax(0,1fr))`)을 붙인다. ≤920px에서는 1열.
  - **모바일(≤680px) 우측 사이드바 광고 배너 숨김**: `.ad-side`·`.feed-side-ads`를 `display:none` — 많이 본 뉴스·오피니언·제보 등 콘텐츠는 그대로 유지.
- **v14.36~37 (D타입 대문 중앙 로고 90→100px(≤1120 88 · ≤680 68) · 흰 바 146→156px · 포토 판 1040px·중복 포토 배지 제거 · 영상 시어터 좌우 넘기기 · 공식 온조 푸터 로고 · 윤리위 배지 설정 · 섹션 아래 2열 띠배너)**: `style.css?v=51` · `app.js?v=20`
  - **포토 판 확대·중복 배지 제거**: `.photo-section .photo-showcase` 최대 폭 840→**1040px**(16:9 유지). 포토 슬라이드 안에 좌우로 중복으로 붙던 `.ps-tag`(`포토`)를 없애 기사 유형 배지 한 개만 남김.
  - **영상 시어터 넘기기 단추를 플레이어 양옆으로**: `.vt-theater-stage` 안에 `‹ 이전`·`다음 ›` 단추를 좌·우 세로 가운데 배치(스크롤 불필요), `1 / N` 카운터는 정보 바 오른쪽에 작게. 모바일은 40px 아이콘.
  - **푸터 제작사 크레딧 — 공식 온조 로고**: `POWERED BY` + `/assets/onjo-calli-basic-white.svg` 공식 로고 전체를 단일 `https://onjo.kr` 링크로. 높이 21px(모바일 19px).
  - **인터넷신문윤리위원회 자율심의 배지(관리자 설정 `footer_inc_badge`)**: 기본 OFF. `/admin/settings`에서 켜면 푸터 맨 아래에 작은 배지(높이 32px · 폭 약 146px, `https://inc.or.kr/main/` 새 창)가 표시됨. 배지 자산 `/assets/inc-badge.gif`.
  - **섹션 아래 2열 띠배너**: 배너 노출 위치 `section`(섹션 아래 2열 띠배너) + 홈 모듈 `section_banner` 추가. 해당 위치 배너가 있으면 홈 모듈 순서의 그 자리에 좌우 2열로 나란히 표시.
  - **GIF 업로드 원본 유지 확인**: `saveMedia`는 GIF를 정적 WebP로 바꾸지 않고 원본 애니메이션 그대로 저장(배너·이미지 업로드 공통).
- **v14.35 (D타입 중앙 로고 90px 확대 기준 · 최종편집 시계 자간·국기 간격 확대 — 굿뉴스365 공통)**: `style.css?v=49`
  - **D타입 중앙 로고 그림 높이 기준 확대**: `.feed-brand-center .brand-feed .logo-img` 78→**90px**(≤1120 70→80 · ≤680 56→62) · `max-width` 320/290/220px. 흰 바 `min-height:146px`·패딩 22/28px·z-index 레이어 유지(메뉴줄과 겹치지 않음). (굿뉴스365는 같은 릴리스에서 `logo-goodnews365.svg` viewBox 여백도 0.5%로 타이트하게 조정.)
  - **최종편집 시계 가독성**: `.feed-edited` 자간 `-0.01em`→**`0.035em`** · 유틸바 왼쪽 국기(`.lang-switch`)와 시계 사이 `gap` 30→**38px**(≤680 8→10px).
- **v14.34 (기사 관리 일괄 작업·필터 보강 · 로그인 시 독자 화면 상단 관리자·기사수정·로그아웃 · 수정 화면 상단 기사 저장)**: `style.css?v=48` · `admin.css?v=12` · `admin.js?v=8`
  - **기사 관리 일괄 작업**: `/admin/articles` 각 행 선택 체크박스 + 헤더 `전체선택` — 선택하면 일괄 작업 바가 나타나 `즉시출력` / `등록대기` 상태 일괄 전환, 카테고리(섹션) 선택 후 일괄 이동(미분류 포함), `선택 기사 일괄 삭제`(건수 포함 확인 대화상자). `POST /admin/articles/bulk` — 로그인 세션 + CSRF + 동일 출처 검증, 실패 시 아무것도 바꾸지 않음.
  - **필터 보강**: `등록일` 시작일~종료일 기간 검색(KST 하루 경계), `기사 유형` 빠른 필터 칩(`전체 / 일반 / 포토 / 동영상`), `카테고리` 드롭다운 — 상태 탭·검색어와 함께 조합 검색되며 링크·페이지 이동에서도 조건이 유지된다.
  - **독자 화면 상단 관리자 단추**: 관리자 로그인 세션(`ns_sid`)이 살아 있으면 상단 유틸 바의 `로그인` 자리에 파란 `관리자`(→ `/admin`) · `로그아웃`이 표시되고, 기사 상세(`/article/:id`)에서는 `관리자` 바로 옆에 빨간 `기사수정`(→ `/admin/articles/:id/edit`)이 함께 표시된다. 비로그인 독자에게는 기존처럼 `로그인`만 표시된다.
  - **한곳에서 로그아웃하면 양쪽 다 로그아웃**: 독자 화면·관리자 화면의 `로그아웃` 이 같은 서버 세션을 파기하고 쿠키를 `Max-Age=0` + `Expires=1970`으로 완전 삭제한다. 독자 화면 로그아웃은 홈(`/`)으로, 관리자 화면 로그아웃은 `/admin/login`으로 돌아가며 이후 `/admin` 접근은 로그인으로 이동한다.
  - **기사 수정/새 작성 화면 상단 `기사 저장`**: 관리자 상단 우측 `사이트 보기` 옆에 `기사 저장` 단추(`form="editorForm"`) — 스크롤 없이 바로 저장하며 하단 고정 저장 단추도 유지된다.
- **v14.33 (AI 기사 작성 월 한도·✨ AI 기사 자동 작성 · 비밀번호 눈 버튼 · 기사 상세 기자/인쇄 공통 · 관리자 숫자 쉼표)**: `style.css?v=47` · `admin.css?v=11` · `admin.js?v=7`
  - **구독사 대시보드 AI 월 한도 카드**: `/admin` 맨 위에 `이번 달 사용 / 월 한도(기본 300건) / 잔여 건수` 상태 카드(`#aiQuotaCard`) + 진행 바. 한도·사용량은 서버(`src/ai.mjs`)에서만 계산 — 테넌트 DB `ai_usage_logs` 월별 카운트(설정 `ai_monthly_limit`, 기본 300건), `onjo.kr` 라이선스 연동(`ONJO_LICENSE_URL`·`ONJO_LICENSE_KEY`·`ONJO_LICENSE_SITE_ID`)이 설정되면 서버 간 통신으로 사용량·한도를 동기화(실패 시 상용 AI 작성 중지). AI API 키·라이선스 키는 HTML·클라이언트 JS에 절대 내려가지 않는다.
  - **새 기사 작성 ✨ AI 기사 자동 작성 패널**: `/admin/articles/new` 제목 위에 접을 수 있는 카드 — 원문 입력란, 기사 유형 칩 5종(`스트레이트 보도자료` · `동정([동정] 이름 직함)` · `신년사·송년사` · `인터뷰·대담` · `기획·해설`), `✨ AI 기사 작성` 버튼. `POST /api/admin/ai-draft`(로그인 세션 + CSRF 필수, 교차 출처 차단)가 서버 환경변수 **`OPENAI_API_KEY` 우선 → `GEMINI_API_KEY` 폴백**으로 온조 기본지침(제목 공백 포함 최대 27자 · 부제 1줄 최대 40자 · AI 핵심 한 줄 요약 · 기사체 본문 · 원문 팩트 엄수 · 임의 추정·날조 금지)에 맞춰 제목·부제·AI 요약·본문·**태그(3~5개)·사진 설명(캡션)·사진 출처(기관명)** 를 JSON으로 돌려주고 폼을 자동으로 채운다. 월 한도 초과는 429, API 키 미설정은 503(0건 차감), AI 실패는 502(0건 차감), **성공한 1건만** +1 기록.
  - **비밀번호 입력칸 눈 버튼**: `/admin/login` 비밀번호·`/admin/settings` 관리자 비밀번호 변경 3칸(현재·새·확인) 등 모든 `type="password"` 입력칸 오른쪽에 `👁`(SVG) 버튼(`data-pw-toggle`, `aria-label`·`aria-pressed`) — 클릭하면 `text ↔ password` 전환. 로그인 화면에도 `admin.js` 로드.
  - **기사 상세 공통(기자 표시·인쇄 단추)**: 공통 헬퍼 `reporterLabel()` — 기자 이름 앞 `/` 제거 + 뒤에 `기자` 자동 붙임(이미 `기자`로 끝나거나 `편집국`·`취재팀`·`특별취재팀`·`기자단` 등 부서/팀명은 중복으로 붙이지 않음). 메타 바이라인·`○○○ 기자의 전체기사 보기`·JSON-LD author 공통 적용.
  - **최신뉴스 티커 정렬·확대**: `● 최신뉴스` 라벨(26px 알약)·롤링 제목(line-height 26px + 잉크 중심 −1.25px 보정)·SNS 원형 단추를 40px 티커 바 가운데 정렬선에 일치시키고 SNS 단추 30→**34px**(아이콘 15→17px · 유튜브 17→19px).
  - **관리자 숫자 세 자리 쉼표·본사 전용 카드**: 대시보드·기사 관리·카테고리·의견·조회수·AI 한도/사용량 등 모든 수량 숫자에 `toLocaleString('ko-KR')`(예: `280,522`). 기사 번호(ID)·페이지 번호는 쉼표 없음. `.td-num` 한 줄 고정(`white-space: nowrap` · `min-width: 48px`)으로 6자리 번호가 두 줄로 깨지지 않게. 대시보드의 `적용 중인 레이아웃`·`온조 자동화 API` 카드는 `role==='hq'`(본사) 전용 — 고객사(`admin`) 대시보드에서는 숨김.
  - **테스트**: `test/ai-draft.test.mjs`(월 한도·초과 429·미인증 401·CSRF/교차출처 403·키 비노출·캡션/출처·라이선스 동기화), `test/article-byline.test.mjs`(reporterLabel·share-actions), `test/admin-ui.test.mjs`(숫자 쉼표·hq 카드), `test/ticker-align.test.mjs`.
- **v14.32 (관리자 3곳 표준화 — 8개 메뉴·표준 설정·상단 비밀번호 변경·사이드바 로고/로그아웃·배너 순서·후원 카드 하단·콤팩트 기사 편집 · 헤드라인 is_top 복구 · 헤더 로고 레이어 위로)**: `style.css?v=46` · `admin.css?v=10`
  - **관리자 메뉴·설정 표준화**: role=admin 고객사 관리자도 `대시보드·기사 관리·새 기사 작성·배너 관리·카테고리·제보 관리·네티즌 의견·설정` 8개 메뉴와 표준 설정 화면(기본 정보·로고 위치·마우스 캐릭터·관리자 비밀번호 변경)을 그대로 본다. 레이아웃 타입(타입 카드)과 홈 모듈 배치는 온조 본사(hq) 전용으로 계속 잠근다. `언론사 설정` → `설정`(톱니바퀴 SVG 아이콘), `관리자 비밀번호 변경` 카드는 설정 화면 맨 위로.
  - **사이드바**: [시]/[굿] 글자 네모 대신 실제 파비콘/심볼 로고 이미지, `레이아웃 ○○○형` 표시 박스 제거, `로그아웃` 버튼을 관리자 상단 바 오른쪽으로 이동.
  - **배너 관리**: /admin/banners 는 배너 목록 먼저·위치/규격 안내는 맨 아래, 배너 등록/수정 화면은 등록 폼이 맨 위.
  - **기사 상세 후원 카드**: 관련기사 바로 아래에서 네티즌 의견(댓글) 아래로 내리고 위 여백 44px(모바일 28px).
  - **새 기사 작성·기사 수정 콤팩트 동선**: 오른쪽 위 → ① 대표 이미지 ② 발행 설정 → 기사 유형 → 노출 위치(짧은 칩, 긴 설명 제거) / 왼쪽 태그 아래 → 카테고리·기자명·기자 이메일 가로 한 줄. 1440×900 한 화면에 들어와 스크롤 없이 `기사 저장`.
  - **헤드라인 복구**: `store.headlineStories()` 가 `is_top=1` 지정 기사만 발행순(published_at DESC, id DESC)으로 반환(지정 기사가 없을 때만 최신 기사 폴백). 최신 뉴스·탑뉴스는 전체 기사 최신순 유지.
  - **대문 헤더 로고 레이어**: `.feed-top`/`.feed-brand-center`/`.brand-feed`/`logo-img` 를 `position: relative; z-index: 6~7; overflow: visible` 로 메뉴줄(`.nav-feed`, z-index 2) 위에 올려 로고가 메뉴줄·유틸바에 가리지 않게 함.
- **v14.30 (영상판 다크 차콜 입체 그라데이션 · 영상판 제목 22px·서브면 제목 확대 · 포토 슬라이더 840px · 최신 발행순 통일 · 영상판 ‹ › 넘기기)**: `style.css?v=45` · `app.js?v=19` · `cursor-pet.js?v=1`
  - **영상판 배경 통일·제목 축소**: 메인 영상판·서브면 시어터 배경을 어둡게 가라앉힌 딥 네이비 + 쿨 차콜 그레이 입체 그라데이션(위쪽 은은한 빛 + 아래 어두운 그림자, `radial-gradient(...) , linear-gradient(135deg, rgba(10,18,34,.95) 0%, rgba(36,48,70,.90) 48%, rgba(16,22,34,.96) 100%)`)으로 통일. 메인 영상판 제목(굿뉴스TV·영상·쇼츠) 38→22px로 축소, 오른쪽 `더보기`와 상하 정가운데 유지. 서브면 시어터 상단 제목 `clamp(28px, 2.8vw, 34px)`로 확대(모바일 26px).
  - **포토 슬라이더 축소**: `.photo-section .photo-showcase { max-width: 840px; margin: 0 auto }` — 16:9 유지, 높이 약 472px로 낮춰 노트북 한 화면에 제목·사진·캡션이 함께 들어온다.
  - **모든 목록 최신 발행순 통일**: `store.headlineStories()`가 is_top 지정 없이 최신 공개 기사부터 반환하도록 변경(예전에 체크한 구 기사가 헤드라인·탑뉴스 맨 앞에 오던 문제 해결). `pickFeedEditorial` 후보 풀도 발행·엠바고 해제 시각 DESC·id DESC로 정렬하고 사진 있는 기사를 먼저 채운다.
  - **영상판 넘기기 단추**: 메인 영상판 3열 그리드에 최신 영상 최대 15건을 3개씩 페이지 전환하는 헤더 `‹` / `›` 단추(`data-video-board`, 3개씩 부드럽게 슬라이드), 서브면 시어터 스크린 아래 `‹ 이전` / `다음 ›` 단추와 `1 / N` 표시 — 같은 페이지에서 iframe·제목·메타를 즉시 교체하고 재생 중 카드에 브랜드색 테두리(`.is-playing`) 표시(끝에서 처음으로 순환).

- **v14.29 (D타입 중앙 로고 수직 교정 · 최신뉴스 티커 SNS 단추 확대)**: `style.css?v=44` · `cursor-pet.js?v=1`
  - **D타입 중앙 로고 바**: 높이 146px·로고 78px 유지, 로고 우상단 상승 ‘ㄱ’ 화살표 때문에 글자가 아래로 내려앉아 보이지 않게 상하 패딩 `28/22→22/28px`로 로고를 6px 위로 띄워 시각적 정중앙·메뉴줄과 여유 확보(태블릿 16/22 · 모바일 12/16).
  - **최신뉴스 티커(`.ticker-feed`)**: 바 높이 36→40px · 배지·제목 24→26px · 오른쪽 SNS 원형 단추 24→30px(아이콘 11→15px · 유튜브 13→17px), 간격 8px, 모두 상하 정가운데.
- **v14.28 (2차 드롭다운 반투명 슬림 글래스 · B타입 컨테이너 1320px 정중앙 · 영상 썸네일 hqdefault 자동)**: `style.css?v=43` · `cursor-pet.js?v=1`
  - **상단 메뉴 드롭다운(`.submenu-dropdown`)**: 꽉 찬 흰 상자 → 은은한 반투명 연회색 글래스 `rgba(246,248,251,.88)` + `backdrop-filter: blur(10px) saturate(1.1)` + 얇은 `1px solid rgba(15,23,42,.08)` 테두리(위쪽 3px 브랜드 강조선 유지). 컨테이너 패딩 `8→4px 6px` · 항목 패딩 `9px 12px→6px 14px` · `line-height 1.35` · 간격 2→1px로 슬림하게 — 아래 헤드라인 사진이 비치며 덜 가림. 호버/포커스 배경 `rgba(15,23,42,.06)` + 브랜드 글색.
  - **B타입(모던 와이드) 컨테이너**: `.type-magazine`의 topbar·마스트·메뉴·티커·홈·목록·기사·푸터 컨테이너를 `max-width: 1320px` 정중앙 대칭(1440 화면 기준 좌우 여백 60px)으로 통일.
  - **영상 썸네일 hqdefault**: `youtubeThumbUrl`을 `maxresdefault` → `hqdefault`로 변경(HD 아닌 영상은 maxresdefault가 404와 120×90 회색 그림으로 응답해 `onerror` 없이 빈 회색 칸이 되던 문제 해결). 대표 사진·본문 첫 이미지가 모두 없는 영상 기사는 `thumbHtml`도 `video_url`·본문 유튜브 iframe/URL에서 ID를 뽑아 `https://i.ytimg.com/vi/{ID}/hqdefault.jpg`로 채운다.
- **v14.27 (마우스 따라다니는 온조 친구 캐릭터 · 고객사 설정 ON/OFF·이미지 선택 · 맨 위로 버튼 은은한 매트 다크 · 푸터 위 흰 여백 확대 · 영상판 반투명 그라데이션)**: `style.css?v=42` · `cursor-pet.js?v=1`
  - **고객사 설정(`/admin/settings`)**: `마우스 따라다니는 캐릭터 사용` ON/OFF(기본 OFF) + 캐릭터 이미지 4종 선택(미리보기) — 기자 온조새(`onjosae-reporter.png`, 주황 베레모+PRESS 기자증) · 나비넥타이 온조새 · 머리띠 온조새 · 까만 고양이(`mascot-cat.svg`). 설정 키 `cursor_pet_enabled`·`cursor_pet_type`(settings 테이블, 기존 설정과 호환). 고객사(role=admin)·본사(hq) 모두 저장 가능.
  - **독자 화면**: ON인 사이트만 `renderDocument`가 30px 캐릭터(`#cursorPet`, `aria-hidden`, `pointer-events:none`) + `/assets/cursor-pet.js`를 포함 — 데스크톱 포인터 `(hover:hover) and (pointer:fine)`에서만 보이고 모바일·터치·`prefers-reduced-motion: reduce`에서는 자동 숨김. onjo-web(onjo.kr) `mascot.js`와 같은 easing 추적·기울기·좌우 반전·둥둥 떠다니는 동작.
  - **자산**: `src/public/mascots/`(→ `/assets/mascots/`)에 onjo-web 4종 복사.
  - **맨 위로(`^`) 버튼**: 푸터 배경에 ‘있는 듯 없는 듯’ 녹아드는 44px 매트 다크 원(`rgba(3,8,22,.42)`) · 1px `rgba(255,255,255,.08)` 테두리 · 흰 광택·두꺼운 링·강한 그림자 제거 · 호버 시에만 은은히 밝아지며 `translateY(-2px)`.
  - **푸터 위 흰 여백**: `.site-footer` `margin-top` PC 44→68px(A·B·D·C 공통) · 모바일 32→48px — 마지막 섹션(포토 등)과 다크 푸터 사이에 흰 바탕 숨 쉴 공간 확보.
  - **영상판 반투명 그라데이션**: `.home-feed .video-theater`·`.feed-media.video-section`·`.video-section` 배경을 꽉 찬 `#121826` 대신 맑은 딥 네이비 블루 반투명 그라데이션(`rgba(14,38,78,.86)` → `rgba(30,72,128,.78)` → `rgba(16,78,100,.80)`)으로 — 무겁지 않은 반투명 감성, 제목·‘더보기’ 가독성 유지.
- **v14.22 (푸터 여백·맨 위로 버튼·POWERED BY ONJO 축소/상향 · 4단 카테고리 박스 규격화·사진 있는 기사 대표 우선 · 칼럼 대표 사진 왼쪽 200px · 사이드바 현장n이슈 가로 목록 · 후원 카드 슬림 · 고정 제목 바 확대 · D타입 로고 바 확대 · 헤드라인 롤링 부제 · 많이 본 뉴스 한 줄 · 영상판 그라데이션, E2E 집계 후 갱신)**: `style.css?v=37` · `app.js?v=18`
  - **푸터**: 맨 아래 바닥 여백 PC 16→40px·모바일 14→34px · `POWERED BY ONJO` 아담하게(로고 15px · POWERED BY 8.5px · ONJO 11.5px) + 위로 6px · 그 바로 위 오른쪽에 **맨 위로(^) 버튼**(누르면 맨 위로 부드럽게).
  - **4단 카테고리 박스(.feed-local-grid·.region-grid)**: 네 칸 카드 높이·썸네일 16/10·`object-position: center 20%`·제목 시작 위치 통일. **사진 없는 기사는 대표 자리에서 내리고 사진(대표 사진 또는 본문 첫 이미지) 있는 기사를 대표로** 올림(`leadWithPhoto`).
  - **기사 상세**: 칼럼·기자수첩·기고·동정·신년사·송년사 대표 사진을 **왼쪽 정렬 200px**로 통일 · 스크롤 고정 제목 바 확대(PC 58px·로고 38px·제목 19px / 모바일 50px·로고 31px·제목 16px).
  - **사이드바**: 첫 위젯(현장n이슈형)을 `[왼쪽 사진 112×72 + 오른쪽 제목]` 가로 목록으로 · 사진 있는 기사 우선 · 많이 본 뉴스 제목 한 줄 말줄임.
  - **후원 카드**: 기본 카드 슬림(패딩 11/15 · 토스 버튼 31px · 안내 줄 기본 숨김, 토스 동작은 기존 그대로) · `donation.js` 추가.
  - **홈/헤더**: 헤드라인 오른쪽 롤링 목록에 부제(없으면 본문 요약) · D타입 중앙 로고 바 확대(위아래 28/22px · 로고 96px) · 판 사이 간격 44px · 티커↔헤드라인 24px · 포토 섹션 16:9 · 영상판 그라데이션·높이 확대.
- **v14.21 (온조데일리 홈 전체 모듈화 · 굿뉴스TV 영상 풀폭 · 본사 전용 홈 모듈 관리 · 헤더/푸터/기사 개편, E2E 749항목 검증)**:
  - **홈 전체 독립 모듈화(`home_modules` JSON · `src/home-modules.mjs`)**: D타입 홈을 독립 모듈 배열로 재구성 — `hero`(헤드라인) · `strip_banner`(띠배너) · `side_banner`(오른쪽 기관 배너) · `side_rank`(많이 본 뉴스+제보) · `top_news`(탑뉴스) · `top_banner` · `cat_feed`(카테고리 피드: 현장n이슈·기획·특집·포토·굿라이프 등) · `region_grid`(4단 카테고리) · `video_theater`(영상 템플릿 풀폭 — 3열 그리드/가로 스트립 선택 · 개수·썸네일 높이) · `photo_showcase`(포토 슬라이더) · `bottom_widgets`(하단 3칸). 모듈 사이 간격 40px 균일, 순서를 바꿔도 레이아웃 유지.
  - **2단 밴드(일반 흐름)**: 오른쪽 사이드 모듈은 바로 뒤의 본문 칼럼 모듈들과 `<section class="home-band">`(본문 1fr + 300px 사이드) 좌우 2단을 이루고 다음 전체 폭 모듈(영상·포토) 위에서 끝난다. sticky 완전 제거 → 사이드가 길면 밴드가 커져 아래 모듈이 자연스럽게 밀려 내려 감(겹침·잘림 0). 제보칸은 사이드용 컴팩트형.
  - **굿뉴스TV 영상 템플릿 풀폭**: 2단 그리드 밖 본문 전체 폭(헤드라인과 같은 1152px), 카드 3개(높이 260px·그리드 옵션 시), 우상단 `더보기 >`(기존 ‘전체보기’에서 변경). 포토 슬라이더 헤더도 `더보기 >`.
  - **본사 전용 홈 모듈 관리(`/admin/layout`) — 고객사 잠금**: 홈 섹션(모듈) 순서·노출 배치는 **온조 본사(운영자)만** 바꾼다(셋업비 사업 원칙). 본사 마스터 키(`ONJO_HQ_KEY` 환경변수 또는 설정 `hq_key_hash`) 입력 후 잠금 해제(쿠키 `onjo_hq`, 12시간). 모듈 ▲/▼ 순서 이동 · 노출 ON/OFF · 개수/높이/그리드 옵션 → `home_modules` 저장. 일반 고객사 `/admin/settings` 에서는 홈 모듈 편집 UI가 보이지 않으며 설정 저장으로도 `home_modules` 를 바꿀 수 없다.
  - **헤드라인/탑뉴스 기준**: 헤드라인(커버 스토리)은 신문사가 기사 편집에서 `[✓ 헤드라인]`(is_top) 체크한 기사만 최신 발행순, 체크 기사가 없을 때만 최신 기사 폴백(타입 A·B·C 6순위 부족분은 지역 보도자료 외 주요 기사로 보충). 탑뉴스 8칸은 최신 기사 최신순 자동 채움.
  - **D타입 헤더 규격**: 맨 위 연한 회색 유틸리티 바(`#f8fafc` + `1px solid #e2e8f0` — 왼쪽 국기 7개·최종편집 시계, 오른쪽 검색·제보·광고문의·로그인, 상단 패딩 8px) + 그 아래 중앙 로고 바(상하 패딩 24px/14px → 로고 바 ~122px, 로고가 메뉴 줄 쪽으로 안정감 있게). **헤더 로고 위치 설정 `header_logo_pos`(center|left|right)** 를 관리자 매체 설정에서 고객사가 선택. 메뉴 줄 아래 3px 테두리는 메뉴 배경색 계열에 따라 온조 네이비(`#10214B`, 빨강·주황 계열) / 온조 오렌지(`#F97316`, 파랑·기타 계열) 자동(`--nav-accent`). 최종편집 시계는 라벨과 시각 분리(분이 바뀔 때만 갱신 — 깜빡임 제거).
  - **푸터 개편**: 상단 로고 옆(SNS 원형 단추 왼쪽)에 매체 안내 링크 줄(매체소개·찾아오시는 길·이용약관·개인정보처리방침·청소년보호정책·고충처리인·윤리강령·저작권보호정책·이메일무단수집거부·기사제보) 이동, 하단 중복 줄 제거(법적 표기·열린보도원칙·저작권+`POWERED BY ONJO`). 로고 약 22% 확대(흰 로고 44px), 슬로건 바짝, `POWERED BY ONJO` 조금 작게·위로.
  - **기사 상세 개편**: 모든 기사 사진(대표·본문)에 우하단 검정 반투명 대각선 삼각형 + 흰 돋보기 버튼 → 클릭 시 라이트박스(원본 · 뷰포트 90% 이내 · ×/배경/ESC 닫기 · ‹›/←→ 이동 · 여러 장 카운트). 사진 확대 금지(`width:auto; max-width:100%`) · 세로/정사각 사진은 `max-width:420px` 왼쪽 정렬 · `max-height:560px`. 스크롤 시 메뉴 줄 바로 아래 고정 제목 바(왼쪽 언론사 로고 → /, 오른쪽 기사 제목). 정책 페이지 주소 제거(주소는 /about·/location·푸터만), 상단 시행일 제거. 조사 헬퍼 `josa()`(굿뉴스365가/는/를 · 시사픽이/은/을).
  - **파비콘 설정 `favicon_url`**: 사이트별 커스텀 파비콘(`/assets/*.svg|png|ico`)을 생성형 `/favicon.svg` 대신 서빙. 홈 `<title>` 은 슬로건 없이 매체명만.
  - **API 카테고리 `상위 > 하위` 매핑**: `지역보도자료 > 충남도` 같은 값이 오면 새 1차 카테고리를 만들지 않고 기존 상위의 하위로 매핑.
  - **E2E**: `reset-demo → E2E_PART=1a (518) → 1b (116) → 2 (115)` = **749항목 0 FAIL**. 신규: v14.20/21 모듈 잠금·순서 이동·ON/OFF·옵션 저장 반영, 풀폭 영상·더보기, 2단 밴드 sticky 없음·겹침 0, 헤더 유틸리티 바·중앙 로고 규격. `style.css?v=32 · app.js?v=15`.
- **v14.19 (홈페이지 모든 자료 최신순 통일 · 굿뉴스TV 최신 영상 · 본문 첫 이미지 대표 사진 자동 · 번역 TH·RU 수정 · 헤더 로고·헤드라인 확대, E2E 743항목 검증)**: `style.css?v=31` · `app.js?v=14`
  - **모든 목록 최신 발행순(`published_at DESC, id DESC`) 통일**: 노출 위치 [✓] 영상·포토 기사 고정(`main_rank`) 제거, `headlineStories`·`breakingItems`(최신뉴스 티커)의 `is_top`·`is_breaking` 우선 정렬 제거, `pickFeedEditorial`의 톱기사(탑뉴스) 우선 선택 제거 — 정렬 기준은 최신 발행순 하나뿐이다(조회수 기준 ‘많이 본 뉴스’만 예외).
  - **굿뉴스TV 최신 영상순**: 영상 범위를 *영상 카테고리(굿뉴스TV 등) ∪ 동영상뉴스(`article_type='video'`) ∪ `video_url`(유튜브·mp4) 보유 ∪ [✓] 영상*으로 넓혀 메인 굿뉴스TV 섹션과 `/category/video`·`/videos` 영상 템플릿(대표 플레이어 = 최신 재생 영상 1건 + 카드 그리드)이 주제 카테고리(현장n이슈·정치 등)에 올라온 새 영상까지 최신 발행순으로 보여 준다. 포토 스코프도 *포토뉴스 ∪ [✓] 포토* 최신순.
  - **본문 첫 이미지 = 대표 사진 자동 폴백**: 대표 사진(`image`)이 비어 있으면 본문 HTML 첫 유효 `<img src>`를 대표 사진으로 사용(읽기 쿼리 `firstBodyImage` 폴백 — 목록·헤드라인·OG 이미지). 관리자 작성·수정(`admin.mjs`)과 온조 API 송고·수정(`POST/PATCH /api/onjo/articles`)도 `image`가 비어 있으면 본문 첫 이미지를 자동 저장한다.
  - **구글 번역 TH·RU 누락 수정**: 위젯 `includedLanguages`가 `en,ja,zh-CN,vi,es`로 태국어·러시아어가 빠져 있던 것을 국기 7개 언어 `en,zh-CN,vi,th,ja,ru`로 교체.
  - **최신뉴스 티커 오른쪽 SNS 아이콘 3종**: 유튜브 알약 버튼을 푸터와 같은 동그란 원형 아이콘 3종(X · Facebook · YouTube · 24px · 등록된 채널만 · 새 창)으로 교체(모바일 390 숨김).
  - **D타입 헤더·헤드라인 크기 조정**: 중앙 로고 바 96→106px(로고 그림 74→84px · 심벌 64 · 제호 44), 포스터 헤드라인 376→415px(롤링 카드 ~98px × 4). 헤드라인 하단 어두운 그라데이션 높이 60→36%·alpha 낮춤(0.80/0.36, 제목 그림자 유지). 노트북 1366×768 첫 화면에 띠배너까지 유지.
  - **캐러셀·사이드바 sticky 안정화**: 히어로 캐러셀은 마우스를 벗어나면 간격을 새로 채워 다음 슬라이드로 넘어가고(hover 해제 시 타이머 재시작), 오른쪽 사이드바는 `ResizeObserver`로 내용 높이 변화 시 하단 고정 모드(`data-sticky-mode`)를 다시 계산한다.
  - **E2E**: `reset-demo → E2E_PART=1a (518) → 1b (116) → 2 (109)` = **743항목 0 FAIL**. 신규: v14.19 번역 includedLanguages 6개 언어, 영상 범위 최신순(주제 카테고리 동영상뉴스 포함)/오래된 영상 뒤로, 홈 헤드라인·티커·/articles 첫 기사 = 최신 발행 기사, 본문 첫 이미지 자동 대표 사진 저장·OG, 티커 SNS 아이콘 3종.
- **v14.18 (노트북 한 화면 컴팩트 — D타입 첫 화면 세로 미세 조정, E2E 731항목 검증)**:
  - **1단 중앙 로고 바 116→96px**: 로고 이미지 높이 88→74px(≤1120 66px · 심벌 68→58px · 제호 46→40px), 위아래 여백 11px씩 균형, 왼쪽 `국기 7개 ↔ 최종편집` 사이 `gap` 10→7px.
  - **메뉴 줄 45→39px**(내부 36px + 아래 강조선 3px · 스크롤 고정 39px) · **최신뉴스 티커 43→34px**(내부 33px · 배지·제목 줄 22px · 오른쪽 유튜브 단추 23px).
  - **헤드라인 3/4 포스터 + 1/4 롤링 목록 460→376px**: 히어로 위 여백 36→24px · 칸 사이 14→12px · 오른쪽 목록 카드 간격 8px(4장 각 88px · 사진 86×72 · 제목 12.5px 3줄) · 포스터 글씨 아래 여백 24→20px·요약 위 12→10px · 띠배너 위 여백 20→16px · 2단 레이아웃 위 18→16px.
  - 결과: 노트북 뷰포트(1366×768·1280×720)에서 헤더~헤드라인~띠배너 상단까지 스크롤 없이 한 화면(첫 화면 높이 650px). `style.css?v=30`. E2E 518+116+97=731항목 0 FAIL(높이 기준: 바 94~100px · 메뉴 36~44px · 티커 32~36px · 포스터 365~395px · 카드 82~95px · 중앙 헤더 심벌 58px·제호 40px·국기↔최종편집 6~8px).
- **v14.17 (헤더 미세 조정 · 공식 SNS 연동, E2E 731항목 검증)**:
  - **1단 중앙 로고 헤더 정돈(`header_logo_center='1'`)**: 1단 흰 바 높이 **116px(112~120)** · 위쪽 `padding-top` 16px로 로고 위 여유 확보(≤1120px 104px 바). PC 왼쪽은 **위쪽 국기 7개 → 아래쪽 `최종편집: YYYY-MM-DD HH:mm`**(둘 사이 `gap` 10px) 순서로 바꿨고, 모바일(≤680px)은 기존 3줄(국기·유틸 → 로고 → 최종편집) 배치 유지. 로고 내부 `바른 시각 곧은 소리` 슬로건은 `365` 위로 2.5 SVG 단위 살짝 올려 여백을 자연스럽게 유지(`굿`~`ㄱ` 가로 정렬 그대로).
  - **공식 SNS 연동(관리자 설정 `sns_youtube_url` · `sns_facebook_url` · `sns_x_url`)**: ① **푸터(`.footer-top`) 원형 아이콘 3종**(X · Facebook · YouTube · 36px · 새 창 · 주소가 등록된 채널만 표시) ② D타입 **최신뉴스 티커 오른쪽 끝 ‘유튜브’ 단추**(빨간 유튜브 아이콘 + 라벨 · `sns_youtube_url` 새 창 · ≤680px 숨김) ③ 우측 상단 유틸에 **`광고문의`**(→ `/location#contact`) 추가 — **`검색 · 제보 · 광고문의 · 로그인`** 한 줄(A·B·C 상단 유틸 바에도 광고문의 추가).
  - **관리자 설정 추가**: 공식 유튜브·페이스북·X 주소 3칸. `/location` 연락처 섹션에 `#contact` 앵커. `style.css?v=29`.
  - **E2E**: `E2E_PART=1a`(518) + `1b`(116) + `2`(97) = **731항목 0 FAIL** (reset-demo → 1a → 1b → 2). 신규 검사: 국기 위·최종편집 아래 순서와 8~10px 간격·바 높이 112~120px, 우측 유틸 검색·제보·광고문의·로그인, 푸터 SNS 원형 아이콘 3종(등록 채널만 · 새 창), 최신뉴스 티커 유튜브 단추(PC 오른쪽 끝 · 모바일 숨김).
- **v14.16 (매체 안내 개편 · 큰 중앙 로고 · 실시간 최종편집 · 국기 7개, E2E 725항목 검증)**:
  - **1단 대문 로고 크게(`header_logo_center='1'`)**: D타입 명함식 중앙 로고의 1단 흰 바 높이 100~116px(기본 108) · 로고 이미지 높이 88px(가로 약 216px, ≤1120 76px, ≤680 52px · 심벌 68/58/40px · 제호 46/40/29px) · 모바일은 `국기 7개 + 유틸` 한 줄 → 로고 정중앙 → `최종편집` 한 줄. `logo_has_tagline='1'`이면 슬로건이 로고 안에 들어간 사이트로 보고 상단 `.feed-tagline-top`을 따로 그리지 않는다.
  - **`최종편집: YYYY-MM-DD HH:mm` (KST 실시간 시계)**: D타입 왼쪽 영역(국기 위)과 A·B·C 상단 유틸 바에 표시. 서버가 현재 KST 시각으로 첫 렌더하고 `app.js`가 1초마다 `Asia/Seoul` 기준으로 갱신한다(`[data-kst-now]`).
  - **매체 안내 2단 개편**: `/about`·`/location`(신설)·`/terms`·`/privacy`·`/youth`·`/ombudsman`·`/ethics`·`/copyright`·`/email-policy` 9종이 왼쪽 220px 세로 탭 메뉴(현재 페이지 활성 · `aria-current`) + 오른쪽 본문 2단(≤820px는 상단 가로 스크롤 탭). `/about`은 ①슬로건 + 핵심 가치 3카드(설정 `about_values`, 한 줄에 `제목|설명`) ②발행인 사진(`publisher_photo_url`, 왼쪽) + 창간 인사말(`about_text`) ③등록 정보 2열 그리드(`dl.about-info` — 주소·추가 주소는 전체 폭 행) ④취재·편집 원칙·고충·정정보도 창구. `/location`은 본사·추가 주소(`address_branch`·`address_branch_label`) 카드 2장 + 대표전화·팩스(`fax`)·이메일·제보 이메일(`email_alt`) + 네이버·구글 지도 링크(`map_url` 추가). 푸터 법적 링크 10종(찾아오시는 길 추가).
  - **상단 국기 버튼 7종**: KO·EN·ZH(`zh-CN`)·VI·TH(`th`)·JA·RU — 한국 체류 외국인 핵심 7개 언어(스페인어 제외). 간격을 좁혀(gap 0 · 버튼 좌우 3px) 한 줄에 오밀조밀하게 붙고, 좁은 화면(≤900px)에서는 2글자 코드를 숨긴다.
  - **관리자 설정 추가**: 추가 주소 · 추가 주소 이름 · 팩스 · 제보 이메일 · 발행인 사진 URL · 지도 링크 · 핵심 가치 3가지 · 중앙 로고(`header_logo_center`) · 로고 슬로건 포함(`logo_has_tagline`).
  - **E2E**: `E2E_PART=1a`(API·SEO·v13·provision·독자·관리자 518) + `1b`(타입 전환·설정 116) + `2`(설정 꼬리·번역·산출물 91) = **725항목 0 FAIL**. 긴 1부는 `reset-demo → 1a → 1b → 2` 순서로 나눠 실행(미지정 시 한 번에).
- **v14.14 (영상 카테고리 ↔ 온조 영상 템플릿 · 노출 위치 포토/영상 · 동영상뉴스 iframe 입력, E2E 691 검증)**:
  - **영상 카테고리 `video_category_slug`**: 관리자 설정에서 영상 카테고리(예: 굿뉴스TV='video')를 지정하면 그 카테고리 화면 `/category/{slug}` 이 **온조 영상 템플릿**(대표 플레이어 1건 + 16:9 영상 카드 그리드 12건, 페이지네이션)으로 렌더링된다. 범위는 그 카테고리 기사만(다른 카테고리의 유튜브 iframe 일반 기사는 섞지 않음)에 노출 위치 [✓] 영상 기사를 더한다. `/videos` 는 그 카테고리 화면으로 301. 카테고리 미지정이면 기존처럼 `/videos` 가 `article_type='video'` 기사만 영상 템플릿으로 보여 준다.
  - **유튜브 ID·썸네일 추출**: `article.video_url` 또는 본문 HTML의 유튜브 `<iframe>`/`youtu.be` 주소에서 유튜브 ID를 뽑아 `i.ytimg.com/vi/{id}/maxresdefault.jpg`(실패 시 hqdefault)를 카드 썸네일로 쓰고, 기사 상세에는 `.video-embed` iframe 으로 자동 재생한다. 본문에 섞인 iframe 원문 태그는 본문 글자로 내보내지 않는다.
  - **메인 영상 템플릿 섹션(검은 배경)**: 그대로 유지하되 `video_category_slug` 를 지정하면 제목이 고객사 영상 카테고리명(굿뉴스TV 등)으로, 전체보기가 그 카테고리 화면(`/category/{slug}`)으로 바뀐다. 노출 위치 [✓] 영상 기사가 맨 앞에 오고(유튜브 썸네일 카드), 일반 카테고리 피드·목록에서는 그 카테고리를 빼 중복되지 않는다. 설정 `home_video_section`('0' 숨김) 추가.
  - **관리자 기사 유형 라디오(일반뉴스/포토뉴스/동영상뉴스)**: 동영상뉴스 선택 시에만 `<iframe>` HTML 전체 또는 유튜브 URL 입력 칸이 열린다(서버가 주소·유튜브 ID만 추출, HTML 태그는 미저장). **노출 위치 ‘포토’·‘영상’ 체크박스 분리**(`is_main_photo`·`is_main_video`) — 포토 섹션·`/photos` 와 영상 섹션·영상 템플릿에서 각각 우선 노출. `style.css?v=26` · `admin.js?v=5`.
- **v14 (12차 — D타입 `feed` 트렌디 스크롤 피드형 추가, E2E 650+ 검증)**:
  - **타입 D `feed` (트렌디 피드형 · v14.1 해외 매거진형 재설계)**: 기존 A·B·C와 같은 데이터·기사·배너·관리자 시스템을 그대로 쓰면서 사이드바 없이 시원한 여백으로 읽는 레이아웃. **v14.1에서 첫 화면(헤더·헤드라인)을 해외 매거진형으로 전면 재설계** — 상단 유틸바·티커를 없애고 로고·메뉴·유틸(국기 6·검색·제보·로그인)을 한 줄로 합친 슬림 헤더(72px, 스크롤 시 56px 메뉴 한 줄 고정, 모바일은 90px), 사진 위에 흰 글씨를 덮지 않는 **에디토리얼 커버**(v14.6: 아래 3단과 양옆 끝선을 맞춘 전체 폭 **3/4 메인 포스터 + 1/4 롤링 목록** — PC 왼쪽 3/4(854×430px)에 헤드라인 후보 4건의 포스터가 겹쳐 있고 4.8초마다 자동 롤링·작은 카드 클릭 시 즉시 전환, 오른쪽 1/4(285×430px)에 같은 4건이 사진+제목 카드로 세로로 꽉 차며 지금 큰 화면에 뜬 카드에 브랜드색 테두리·왼쪽 강조선·배경 하이라이트·`▶ 노출중` 배지·하단 진행 바 표시, 포스터 하단에는 제목만 — PC는 한 줄 요약·`기사 읽기 →` 칩 포함, 모바일은 포스터 한 장에 제목만), 그 아래 **3단 비대칭 브리핑**(v14.5: 번호 브리프 3건은 제목만(카테고리 라벨 없음) · 항목 간격 오밀조밀 + 둥근 사진 서브 스토리 2건, 상자 없이 헤어라인만) → top 배너(브리핑 아래 56px 여백) → 최신 피드(2~3열, 첫 카드 2열 큰 카드, 모바일 1열 세로 카드) → 카테고리별 큰 피드 카드 → 영상·쇼츠 가로 스와이프 스트립 → 포토 쇼케이스 → 하단 3칸 밴드(많이 본 뉴스·오피니언·제보하기).
  - **관리자 전환 카드 4종**: A 정통 종합형 · B 모던 와이드형 · C 속보 브리핑형 · D 트렌디 피드형(미니 배치도 포함) — 클릭 한 번으로 즉시 전환. `provision.mjs --type D|feed` 지원.
  - **v14.2 D 하단 여백 정리**: 하단 `제보를 기다립니다` 카드(`.feed-bottom`)와 신문사 소개 푸터(`.site-footer`) 사이가 `home` padding-bottom(76px) + `footer` margin-top(64px) = 140px로 과하게 벌어지던 것을 D타입(`body[data-type="feed"]`) 한정으로 `padding-bottom:0` · `footer margin-top:36px`(모바일 28px)로 줄였다(A·B·C 타입 간격은 그대로). `style.css?v=18`.
  - **v14.3 D 헤드라인 통자·사진 축소**: PC `.feed-hero`의 좌우 2단 분할(왼쪽 제목 529px + 오른쪽 사진 571×420px)을 없애고, 카테고리 배지·COVER STORY → 제목 → 2줄 요약 → 슬림 와이드 16:7 둥근 사진(800×350px) → `기사 읽기 →` 버튼이 위에서 아래로 흐르는 **1단 통자 구조**로 바꿨다. 기사 사진 표준 최대 폭 800px를 넘겨 확대·흐려지지 않도록 통자 칼럼(헤드라인 텍스트·사진·버튼)을 `max-width:800px` 가운데 정렬로 묶고, 사진 높이는 최고 360px로 절제했다. 모바일 커버 사진도 4:3(높이 268px)에서 **16:9(높이 201px)** 슬림 비율로 낮췄다. `style.css?v=19`.
  - **v14.4 D 포스터형 커버(사진 상단·글씨 사진 안 하단)**: 헤드라인을 **통자 포스터 박스**(`.fh-box` · PC 800×430px · 모바일 358×300px · 라운드 24px/20px · `overflow:hidden`)로 바꿔 사진이 박스 전체를 채우고, 카테고리 배지·COVER STORY → 흰색 굵은 제목(PC 32px 900 · 2줄 clamp, 모바일 22px · 3줄 clamp) → 짧은 요약(PC 1줄, 모바일은 사진 가림을 줄이려 생략)을 **사진 안 아래쪽 35~40%에만** 올렸다. 하단 60%에만 `linear-gradient(to top, rgba(10,18,36,0.88) 0%, rgba(10,18,36,0.45) 55%, rgba(10,18,36,0) 100%)` 그라데이션을 깔고 `text-shadow`로 대비를 보강해 사진 위·중간(얼굴·건물 상단)은 가리지 않는다. 우측 하단에 작은 `기사 읽기 →` 칩(PC · 흰 칩 + 브랜드 글자), 박스 어디를 눌러도 기사로 가고(사진 링크 + 클릭 통과하는 글씨 레이어 + 제목 링크), 카테고리 배지만 카테고리로 간다. `max-width:800px` 중앙 통자 유지(800px 초과 확대 없음). `style.css?v=20`. (E2E 647/647)
  - **v14.5 D `THE BRIEF 주요 뉴스` 간격·카테고리 정리**: 번호 브리프 목록(`.fb-briefs` · `.fb-item`)에서 제목 아래에 붙던 카테고리 라벨(`경제`·`사회`·`문화` 등 `.fb-cat`)을 HTML(`home.mjs` feedBriefs)·CSS(`style.css`)에서 없애 제목만 남겼다(서브 스토리 `.fb-story-cat`는 그대로, A·B·C 타입 영향 없음). 브리프 간격은 오밀조밀하게 — 커버 박스 아래 구분선 여백 `margin-top` 46→**32px**(모바일 34→24px), 헤어라인 아래 `.fb-briefs` 패딩 26→**16px**(모바일 20→12px), 제목(`.fb-head`)에서 목록(`.fb-list`)까지 14→**8px**, 항목 위아래 패딩 14→**11px**(첫 항목 4→0 · 모바일 10px), 번호 `.fb-num` 줄높이 1.25→**1.42**·`align-items:start`로 01·02·03 번호와 제목 첫 줄 줄상자 위상을 맞췄다. 모바일 서브 스토리 카드(`.fb-story`) 위 패딩 22→**18px**(≤820 24→16px)로 마지막 제목에서 서브 카드 사진까지 28px(이전 약 60px). `style.css?v=21`. (E2E 649/649)
  - **v14.6 D 커버 `3/4 메인 포스터 + 1/4 실시간 롤링 목록`**: PC 첫 화면 `.feed-hero`를 아래 3단(`.feed-briefs`)과 **좌우 끝선·폭이 정확히 같은 전체 폭**(1440 기준 1152px = briefs 1152px)으로 맞췄다(v14.4의 `max-width:800px` 중앙 통자 제거). 왼쪽 **3/4 `854×430px` 포스터**(`.fh-main` · 4.8초마다 자동 롤링, 4장 중 활성 1장만 표시)에는 사진 전체 + 하단 그라데이션 + **흰 굵은 제목(32px 900 · 2줄 clamp) + 한 줄 요약 + 우측 하단 `기사 읽기 →` 칩**만 올리고 **`COVER STORY` 라벨·카테고리 배지는 제거**했다. 오른쪽 **1/4 `285×430px` 롤링 목록**(`.fh-roll` · 헤드라인 후보 4건 — 1번 포함 — 사진 100×80 + 제목 3줄 카드 4장이 패널 높이를 4등분해 세로로 꼭 참)에서는 **지금 큰 화면에 뜬 기사 카드에만** 브랜드색 2px 테두리 · 왼쪽 6px 강조선 · `brand-tint` 배경 · `▶ 노출중` 배지(브랜드 배경·흰 글씨) · 하단 3px 진행 바(4.8s linear)가 켜진다. 작은 카드를 클릭하면 즉시 그 기사로 큰 화면이 바뀌고(제목·사진·요약·링크 연동), 커버에 마우스를 올리거나 키보드 포커스가 들어가면 타이머·진행 바가 함께 멈추고 벗어나면 남은 시간만큼 이어서 돈다. 모바일·태블릿(≤820px)은 1/4 패널을 숨기고 포스터 한 장만 단독으로(자동 롤링 없음 · 358×300px · **제목만** 3줄 clamp · 요약·칩 숨김). 첫 화면 에디토리얼은 `pickFeedEditorial()`로 롤링 헤드라인 4건(사진 있는 뉴스 우선) + 서브 스토리 2건 + 번호 브리프 3건(뉴스 우선) = **9건**을 중복 없이 뽑고 `reader.mjs`와 공유해 최신 피드·카테고리와 겹치지 않는다. `style.css?v=22`. (E2E 659/659)
  - **v14.9 구글 번역 상단 바 가림 수정**: 신형 구글 번역 위젯이 `body > div.skiptranslate > iframe.VIpgJd-ZVi9od-ORHb-OEVmcd`(fixed 39px · z-index 10000001)로 주입하는 상단 바와 구형 `.goog-te-banner-frame`·툴팁(`#goog-gt-tt`)을 모두 `display:none`·높이 0으로 숨기고, 구글 스크립트가 `body` 인라인 style에 강제하는 `top:40px`를 `top:0 !important`로 무력화했다. 상단 국기 버튼 `한국어(KO)`로 돌아가면 `googtrans` 쿠키를 지우고 리로드해 한국어 원문으로 원복된다. `style.css?v=23`.
  - **v14.10 D타입 개편 + 규격화**: ① `THE BRIEF 주요 뉴스 01·02·03` 3단 브리핑을 없애고 헤드라인 바로 아래 **`TOP NEWS 탑뉴스` 4열 카드 그리드**(사진 16:10 · 카테고리 · 제목 2줄 · 짧은 리드 2줄, 톱기사 중 헤드라인에 없는 기사 → 최신 주요 기사 순, 커버 4건과 중복 없음)로 교체. ② 거대한 `LATEST 최신 뉴스` 카드 그리드를 없애고 헤더 바로 아래 **한 줄 `최신뉴스` 롤링 티커**(한 줄씩 위로 슬라이드·페이드 · 3.6초 · hover/포커스 정지 · 클릭 시 기사 이동 · PC·모바일 모두 nowrap·ellipsis 1줄) 배치. ③ 가로 1줄 서브메뉴를 굿뉴스365처럼 **헤더 바로 아래 전체 폭 흰색 1줄 띠**(둥근 상자/알약 제거 · nowrap · 좁은 화면은 띠 안쪽 가로 스크롤)로 변경. ④ 전체기사·카테고리·검색·미디어 목록 카드를 **제목 → 요약 2줄(사진 캡션·`[굿뉴스365]` 말머리 제거) → `카테고리 | 등록일시`** 순으로 정리. ⑤ 노출 위치 용어 규격화 — `주요 뉴스`/`주요기사` → **`탑뉴스`**, 관리자 노출 위치는 `헤드라인`·`속보`로 표기(카테고리 섹션 라벨은 고객사 DB 카테고리명 동적). `style.css?v=23` · `app.js?v=11`.
- **v13 (11차 — 굿뉴스365 무중단 이전 2단계 준비: R2 이미지 스토리지 · 옛 주소 301 · FTS5 검색 · 분할 sitemap · AdSense, 617 E2E 검증)**:
  - **Cloudflare R2(S3 호환) 이미지 스토리지(선택)**: `R2_ENDPOINT` · `R2_BUCKET` · `R2_ACCESS_KEY_ID` · `R2_SECRET_ACCESS_KEY` · `R2_PUBLIC_BASE_URL` 이 모두 설정되면 관리자·API 의 기사 작성/편집·배너·로고 이미지 업로드를 기존처럼 WebP(q85·최대 1200px)로 압축한 뒤 `uploads/YYYY/MM/<이름>.webp` 키로 R2 버킷에 PUT(AWS SigV4 · region `auto` · path-style `{endpoint}/{bucket}/{key}` · `Content-Type: image/webp` · `Cache-Control: public, max-age=31536000, immutable`)하고 `image` 필드에 `R2_PUBLIC_BASE_URL/...` 절대 URL을 저장한다. 환경변수가 없으면 기존처럼 로컬 `uploads/YYYYMM/` 에 저장해 기존 데모·테스트와 호환된다. MP4 영상은 항상 로컬 저장, R2 업로드 실패 시에는 로컬 저장으로 폴백한다. R2 객체는 자동 삭제하지 않는다(이전된 공유 이미지 보호).
  - **굿뉴스365 옛 주소 호환(301/302)**: `/bbs/board.php?bo_table=news&wr_id=N` · `/news/N` · `/N` → 301 `/article/N`; `/news/articleView.html?idxno=M` → `articles.legacy_idxno` 컬럼(부분 인덱스 · API `legacy_idxno`/`wr_4` 로 입력·PATCH 가능) 조회 후 301 `/article/{id}`, 없으면 302 `/articles`; `/bbs/board.php?bo_table=news&me_id|me_code=…` → g5_menu 코드표대로 301 `/category/{slug}`(게시판에 없는 카테고리 코드는 302 `/articles`); `/bbs/board.php?…&page=N` · `/bbs/all.php` · `/bbs/page.php` → 301 `/articles`; `/bbs/search.php?stx=…` → 301 `/search?q=…`; `/bbs/rss.php` → `/rss.xml`, `/bbs/sitemap.php` · `/sitemap.php` → `/sitemap.xml`; 옛 이미지·첨부 경로(`/data/file/pedian/…`, `/news/photo/…`, `/data/file/news/…`, `/data/editor/…`)는 `LEGACY_MEDIA_BASE_URL` 이 있을 때 같은 경로의 `.webp`(GIF·PDF·HWP 등 첨부는 확장자 유지)로 301, `thumb-…`/`/thumb/` 자동 썸네일과 다른 게시판(`bo_table≠news`)은 404.
  - **FTS5 전문검색(trigram)**: `articles_fts` 가상 테이블(external content `articles`) + 자동 동기화 트리거(INSERT/UPDATE/DELETE) 3종. 3글자 이상 검색어는 `articles_fts MATCH`(FTS 색인에서 먼저 rowid를 훑고 기사를 PK로 붙이는 JOIN — 28만 건 실측 10~70ms), 3글자 미만 검색어·다중 단어 중 짧은 토큰·FTS5 미지원 환경은 기존 `LIKE` 로 자동 폴백한다. 기존 DB 는 첫 기동 때 한 번 `rebuild` 로 색인하고, 테넌트 DB 는 SQLite 캐시 64MB 로 연다.
  - **분할 sitemap**: 기사가 `SITEMAP_SPLIT_THRESHOLD`(기본 5,000건)을 초과하면 `/sitemap.xml` 이 `<sitemapindex>` 를 반환하고 `/sitemap-pages.xml`(홈·카테고리·목록) + `/sitemap-1.xml` · `/sitemap-2.xml` … (페이지당 `SITEMAP_CHUNK_SIZE` 기본 40,000건, 범위 밖 404)로 나눠 서빙한다. 이하이면 기존 단일 `<urlset>` 그대로.
  - **Google AdSense**: 관리자 언론사 설정에 `adsense_client_id`(게시자 ID — 숫자만 넣어도 `ca-pub-…` 로 정규화) · `adsense_txt`(ads.txt 내용) 추가. `adsense_txt` 가 있으면 `/ads.txt` 를 `text/plain` 으로 출력(비우면 404), `adsense_client_id` 가 있으면 모든 독자 페이지 `<head>` 에 `adsbygoogle.js?client=…` 스크립트(+ `google-adsense-account` meta)를 삽입한다.
- **v12 (10차 — 네이버 버튼 ‘blog’ 글자 · 스레드 공유 버튼 · 카톡 모바일 공유 시트, 545 E2E 검증)**:
  - **네이버 공유 버튼**: `N` 글리프 대신 시사픽처럼 **초록 원(#03C75A) 안에 흰색 `blog` 글자**(`.sh-nv-mark` · 13.5px 800 · 38px 원 안에 잘림 없음)로 바꿨다. `aria-label="네이버 블로그 공유"`, `title="네이버 블로그에 공유"`.
  - **스레드 공유 버튼 추가**: 페이스북→X→카카오→네이버 블로그→밴드 다음에 **검정 원(#000000) + 흰색 Threads 공식 심볼 SVG**(`.sh-threads`, 38×38 · `aria-label="스레드 공유"`)를 추가하고 `https://www.threads.net/intent/post?text=제목 URL`로 연결한다. 모바일 390px에서 원형 버튼 7종이 한 줄에 나란히(≤340px 화면에서는 36px로 살짝 축소), `인쇄`는 아래 줄 유지.
  - **카카오톡 버튼 모바일 동작**: `[data-share-kakao]` 클릭 시 `navigator.share`를 지원하면 `navigator.share({ title, url })`로 폰 기본 공유 시트(카카오톡 등)를 연다. 사용자가 취소(`AbortError`)하면 토스트 없이 조용히 끝나고, 미지원(PC)이나 다른 오류 시에는 기존처럼 링크 복사 안내 토스트로 폴백한다.
- **v11 (9차 — 밴드 버튼 BAND 로고 · 네이버 공유 공식 주소, 538 E2E 검증)**:
  - **밴드 공유 버튼**: `B` 한 글자 초록 원 대신 시사픽처럼 **짙은 회색 원(#5C5A65) + 흰 테두리 `BAND` 글자**(38px 원형 유지, 글자 잘림 없음)로 바꿔 밴드 버튼임을 바로 알아보게 했다.
  - **SNS 공유 주소 점검**: 네이버 공유 링크 `share.naver.com/webhare`(404)를 네이버 공식 `https://share.naver.com/web/shareView?url=…&title=…`로 바로잡았고, 밴드 공유 `route` 파라미터에 기사 전체 URL 대신 사이트 도메인(`host`)을 넣도록 고쳤다.
- **v10 (8차 — 사진 없는 기사 썸네일=언론사 로고 카드 · 동그란 링크 복사 버튼, 535 E2E 검증)**:
  - **사진 없는 기사 썸네일**: 목록·카드의 썸네일 자리에서 카테고리 첫 글자(`지`·`오` 등) 회색 박스 대신 **해당 언론사 로고 카드**를 보여준다. `logo_url`이 있으면 그 로고 이미지를, 없으면 `logo_mark_url`(기본 공식 온조 펜촉 심벌 `/assets/onjo-logo.svg`) + 제호(`site_name`)를 흰/연한 바탕 카드 가운데에 균형 있게 표시한다(`.thumb-ph.thumb-brand`, `container-type: inline-size`로 카드 폭에 맞춰 크기 조절 · 작은 지정 섹션 썸네일은 심벌만 · 카드 호버 시 로고는 확대하지 않음). 전체기사 `/articles`·카테고리·검색·홈(타입 A·B·C 모든 카드)의 썸네일 자리에 적용하고, **기사 상세 본문에는 로고를 넣지 않는다**.
  - **링크 복사 버튼**: 기사 상세 하단 SNS 공유 줄의 알약형 `링크 복사` 버튼을 SNS와 같은 38px 동그란 원형 아이콘 버튼(흰 바탕 · 1px 회색 테두리 · 파랑/검정 연결 고리 아이콘)으로 바꾸고 SNS 원형 버튼 5종과 한 줄에 나란히 배치했다. `인쇄` 버튼은 그 아래 줄에 깔끔히 유지. 링크 복사 클릭 동작·토스트는 그대로.
- **v9 (7차 — 헤드라인 제목만 · 카테고리 칩 제거 · 시사픽식 피드, 524 E2E 검증)**:
  - **헤드라인은 제목만**: 타입 A 캐러셀(`.hc-copy`)·지정 섹션 목록(`.rail-meta`), 타입 B 롤링(`.roll-tags`·`.roll-sum`)·오른쪽 탭(`.roll-cat`), 타입 C 1면 리드의 카테고리 칩·요약·부제·기자명을 모두 덜어내고 흰 제목만 남겼다.
  - **타입 C 리드 헤드라인**: 텍스트 왼쪽 + 290px 사진 구조에서 시사픽 모바일처럼 **16:9 사진 위 하단 그라데이션 오버레이에 흰색 굵은 제목(최대 2줄)**을 얹은 가로 꽉 찬 카드로 바꿨다. 그 아래 헤드라인 리스트 5개도 카테고리 라벨 없이 제목만 표시한다.
  - **피드 카드 단순화(PC·모바일)**: 최신 뉴스 카드(타입 A·B `.card-grid`)·타입 C 기사형 목록(`.bf-item`)·전체기사/카테고리/검색 목록(`.list-card`)에서 제목 위 둥근 카테고리 칩을 뺐다. 오른쪽은 **굵은 제목(최대 2줄) + 한 줄 요약(PC 2줄·모바일 1줄 말줄임)**만 두고, 왼쪽 사진의 `포토`/`쇼츠`/`영상` 배지는 유지한다(목록 카드의 기자명 메타줄은 유지).
- **v8 (6차 — 메인 화면 기자명·포토팀·영상팀 표시 제거, 514 E2E 검증)**:
  - **메인 화면(홈 `/`, 타입 A·B·C, PC·모바일)에서 기자명·팀명 표시를 모두 뺐다**: 타입 A 캐러셀·카테고리 리드, 타입 B 롤링 헤드라인·카테고리 리드, 타입 C 1면 리드·기사형 목록, 포토 쇼케이스의 `.meta`·`.roll-meta`·`.ps-reporter`에서 `김도윤 기자`·`온조데일리 포토팀`·`온조데일리 영상팀` 같은 기자·팀 표기를 출력하지 않는다. 메타줄이 비면 빈 태그도 남기지 않는다.
  - **유지**: 기사 상세 페이지의 상단 바이라인(`김도윤 기자 입력 …`)과 하단 `{기자명}의 전체기사 보기`, 관리자 CMS의 기자명 입력·자동완성, 카테고리·전체기사·검색 목록 카드의 기자명 메타줄은 그대로 둔다. 오피니언·칼럼 박스의 필진 표기(`논설위원`·`필진`)도 칼럼 작성자 표기라 유지한다.
- **v7 (5차 — 공개 카드 날짜·시간 제거 · 제호 앞 펜촉 로고, 508 E2E 검증)**:
  - **공개 카드·목록에서 날짜·시간 제거**: 홈(A·B·C)·전체기사 `/articles`·카테고리·검색·영상 `/videos`·포토 `/photos`·관련기사 등 모든 공개 목록/피드 카드에서 `MM.DD HH:mm` 날짜·시간과 그 앞 구분점 `·`을 없앴다. 카드 메타줄에는 기자명만 남는다(`김도윤 기자`, `온조데일리 포토팀`, `온조데일리 영상팀`). 카테고리별 목록·헤드라인 리스트·지정 섹션 목록·쇼츠/영상/포토 카드에서는 카테고리만 표시한다.
  - **공식 발행 일시는 유지**: 기사 상세 상단 바이라인 `입력 YYYY.MM.DD HH:mm`, 댓글 시각, 공고·안내 페이지, 관리자 CMS의 입력·수정·배너·제보 시각, 상단 유틸 바(발행일·최종편집), RSS·sitemap·JSON-LD 메타는 그대로 둔다.
  - **제호 앞 공식 온조 펜촉 로고**: 언론사 로고(`logo_url`)가 없는 기본 제호 및 데모 `온조데일리` 헤더(A·B·C, PC·모바일 모두)에서 제호 글자 바로 앞에 공식 온조 펜촉 심벌(`/assets/onjo-logo.svg`)이 나란히 표시된다. 밝은 헤더에서는 흰 배지·그림자를 덜어낸 심벌만, 어두운 푸터에서는 흰 바탕 배지로 받쳐 선명하게 보인다. 관리자가 `logo_mark_url`로 심벌을 따로 지정하면 그 심벌을 쓴다.
- **v6 마무리(4차 — 해외 언론사 스타일, 491 E2E 검증)**:
  - **회색 둥근 상자 → 흰 바탕 + 1px 상단 헤어라인**: `.side-box`·`.cat-block`·`.region-col`·`.hero-rail`·`.brief-cat`의 `--bg-soft` 회색 배경과 16px 둥근 모서리를 덜어내고 흰 바탕 위 1px 헤어라인과 작은 대문자 섹션 키커(`LATEST`·`VIDEO`·`PHOTO`·`SECTIONS`·`REGION`·`MOST READ`·`OPINION`)로 정리(BBC·가디언·CNN식 에디토리얼 톤). 카드 모서리 6px 절제, 광고·쇼츠·포토 틀의 불필요한 그림자 제거.
  - **상단 헤더 슬림화 + 스크롤 시 메뉴 바 상단 고정(sticky)**: topbar 30px·제호 줄 여백 최적화로 4줄 높이를 A 190px · B 194px · C 184px로 줄이고, 스크롤을 내리면 `.nav-classic`·`.nav-mag`·`.nav-brief`가 상단에 56~60px로 고정된다(`.site-header.is-nav-pinned` + `.nav-pin-spacer`, app.js). 모바일에서도 동일하게 동작.
  - **1등 대표 기사 제목 강화 + 16:9 통일**: `.hero-main-title` 34px · `.roll-title` 40px · `.brief-lead-title` 32px (`line-height: 1.26`, `text-wrap: balance`). 기사 카드 썸네일(최신 뉴스·카테고리·지역·목록·타입 C 기사형 목록)과 포토 쇼케이스(16:9) 비율을 통일.
  - **1면 헤드라인 중복 기사 자동 제외**: 타입 A 3단 히어로(캐러셀·4~6위·지정 섹션)·타입 B 롤링·타입 C 리드+헤드라인 목록에 이미 노출된 기사 ID를 바로 아래 최신 뉴스·카테고리별 뉴스·지역 칸에서 제외한다(기사가 모자라 빈 칸이 생길 때만 부족분을 덜 눈에 띄는 기사부터 fallback).
  - 날짜 표기는 기존 날짜/시각 형식 그대로이며 상대시간(`12분 전`) 표기는 쓰지 않는다. v5 기능(네티즌 의견·WebP·POWERED BY ONJO·지역 4칸·푸터 크레딧 `온조 | AI 통합 솔루션`) 모두 유지.
- **v5 고도화(3차)** (475+ E2E 검증):
  - **타입 B 밝은 헤더**: 짙은 남색(`#0B1220`)을 없애고 흰 제호 줄 + 브랜드 톤(`--brand-tint`) 메뉴 바 + 브랜드 하단 포인트 선 + 밝은 티커로 정리(공식 온조 심벌은 흰 칩 위에서 선명).
  - **타입 C 기사형 목록**: 시간·점 타임라인을 없애고 굿뉴스365식 `[왼쪽 200px 16:10 사진 + 제목 + 3~4줄 요약 + 기자·날짜]` 기사형 리스트(10건)로 교체, 오른쪽 사이드바와 가로 2단 유지.
  - **포토 1장 쇼케이스**: 두 장 나란히 대신 한 칸에 큰 사진 1장(가로 100% · 높이 440px · 16:9) + 사진 아래 제목·날짜 + `‹ ›` 화살표 · `N / 6` 카운터 · 4.5초 자동 롤링(호버·포커스·터치 시 정지).
  - **지역 4칸 멀티 칼럼**: 하위 카테고리가 있는 상위 카테고리(데모 `지역` ▸ 세종·천안·아산·충남)를 전체 폭 4칸(태블릿 2칸·모바일 1칸)으로 배치. 각 칸에 위 2건은 `[작은 사진 + 제목]`, 아래 3건은 `• 제목` 리스트.
  - **카테고리별 뉴스 전체 폭 3열**: `.home-shell` 밖 본문 아래 3열 그리드(타입 B는 2열 유지) — 타입별로 설정 `video_section_width`(`content` 본문 폭 / `full` 양옆 전체 폭)로 영상 섹션 폭 선택.
  - **사이드바 광고 다중 + sticky**: `side` 배너를 최대 3개까지 세로 스택으로 노출하고, 화면보다 길면 하단 고정(sticky) 모드로 스크롤 내려도 오른쪽 여백이 비지 않음.
  - **배너 ‘공고 · 안내 원문 보기’ 페이지**: `banners.notice_body`·`notice_image` 컬럼 마이그레이션 + 관리자 배너 등록/수정에서 공고문·원문 포스터 업로드. `link_url`이 빈 공고 배너는 내부 `/banner/:id` 페이지(제목·포스터·본문·뒤로가기)로 연결. `광고` 딱지는 카드 오른쪽 위(8px)로 이동해 제목 글자를 가리지 않음.
  - **업로드 WebP 자동 압축**: `saveUpload`(관리자·API 공통)가 JPG·PNG·WebP를 선명도 유지 고화질 WebP(`quality 85`, 최대 가로 1200px, 확대 금지)로 변환 — sharp 없이 `python3` + Pillow(`src/webp_encode.py`) 사용, GIF·MP4는 원본 유지, 변환 실패 시 원본 보관.
  - **기사 상세 하단 재구성(굿뉴스365식)**: 본문 → 오른쪽 정렬 `{기자명}의 전체기사 보기` → 컬러 원형 SNS 5종(FB·X·카카오·네이버·밴드) + 링크 복사·인쇄 → **가로선** → 기사별 `Copyright © {연도} {제호}. All rights reserved. 무단 전재 및 재배포 금지` → **관련기사**(실제 태그·키워드가 겹치는 기사만 최대 4건, 없으면 미출력 · 브랜드 컬러 헤더 바 + `↳ 제목` 리스트) → **독자 응원 카드** → **네티즌 의견**(선택형).
  - **네티즌 의견(댓글) 선택형 ON/OFF**: `article_comments_enabled`(기본 ON) · `article_comments` 테이블 · `POST /api/articles/:id/comments` · `GET /api/captcha`(스팸방지 숫자/영문 4자리 SVG + HMAC 서명 토큰, 10분 만료·1회용) · `GET /captcha/:token.svg` · 관리자 `/admin/comments` 삭제 · 차분한 흰 탭 톤(1px `#E5E7EB`, radius 14px, 등록 버튼은 `var(--brand)`).
  - **브랜드 컬러 일괄 통일**: 대표 색(`primary_color` → `--brand` 계열 변수)이 메뉴 줄·섹션 사선 장식·관련기사 헤더·댓글 버튼·페이징·뱃지·포커스 테두리에 일괄 적용.
  - **푸터 제작사 크레딧**: 우측 하단 `POWERED BY` + 온조 로고 + `ONJO` (`https://onjo.kr` 새 창).
- **v3 고도화(2차)**:
  - **헤드라인 최상단**: `top` 배너를 헤드라인 아래(본문 상단)로 내려 첫 화면에 3단 헤드라인이 바로 노출. 관리자 배너 안내표·미니 배치도도 실제 위치(`헤드라인 아래 · 본문 상단`)와 일치.
  - **2차 하위 메뉴**: `categories.parent_id` 추가 — 관리자 카테고리에서 1차 메뉴 아래 하위 메뉴 추가/수정/삭제/정렬(예: 지역 ▸ 세종·천안·아산·충남). 상단 메뉴에서 마우스 올림·클릭 시 펼침 — 관리자 설정 `submenu_style`로 **가로 한 줄 펼침** / **세로 드롭다운** 선택. 상위 카테고리 페이지는 하위 기사까지 모아 보여주고, 카테고리 페이지에 하위 칩 내비 표시.
  - **전체 기사 `/articles`**: 상단 메뉴 `전체` → 전체기사 목록(최신 발행순 · 페이지네이션 · 사이드바 랭킹). 로고 클릭은 홈(`/`).
  - **최신 뉴스 마퀴 티커**: 제목 8개가 왼쪽으로 끊김 없이 부드럽게 흘러가고, 호버 시 일시 정지, 제목 클릭 시 기사 상세로 이동.
  - **헤드라인 톱기사 자동 밀려나기**: 새 기사에 `헤드라인 톱기사`만 체크하면 기존 톱기사가 최신순으로 2~6위(캐러셀 → 가운데 카드)로 자동 배치. 타입 A 우측 섹션은 `hero_right_category_slug`로 선택.
  - **상단 국기 다국어 번역**: `enable_translate` ON/OFF — ON이면 상단 유틸 바에 한국·EN·JA·ZH·VI·ES 국기 버튼, 클릭 시 무료 Google Translate 웹사이트 위젯(`googtrans` 쿠키 + `element.js` 비동기 로드, AI 원가 0원)으로 전환. 스크립트가 차단되어도 오류 없이 동작.

---

## 1. 벤치마킹 (실제 한국 언론사·솔루션 사이트)

제작 전에 실제 국내 인터넷신문과 언론사 솔루션 업체(엔디소프트·넷프로)의 화면을 직접 둘러보고 기능 요소를 반영했습니다.

| 벤치마킹 대상 | 확인한 내용 | 반영한 요소 |
|---|---|---|
| **세종포스트** (`sjpost.co.kr`) | 상단 주요뉴스 한 줄 티커 + `UPDATED` 시각 + 로그인/회원가입, 중앙 제호, 카테고리 바, 대형 헤드라인 + 어두운 배경의 헤드라인 리스트 패널, 다단 배너 | 상단 유틸 바(발행일·최종편집), 실시간 속보 티커, 중앙/좌측 제호 마스트헤드, 톱기사 + 헤드라인 리스트 패널, 사이드 다단 배너 |
| **디트뉴스24** (`dtnews24.com`) | 어두운 네비게이션, 톱기사 + 서브 4건 그리드, 인기 키워드, **디트TV(영상) 섹션**, **인기기사 1~10위 랭킹**, **칼럼 박스**, 카테고리별 2열 섹션 | 1~10위 랭킹, 오피니언/칼럼 박스, 영상(쇼츠) 카드 섹션, 서브 기사 그리드, 카테고리별 섹션 |
| **중도일보** (`joongdo.co.kr`) | 최상단 **최종편집 시각**(최종편집 2026.12.27 02:24) + SNS 아이콘, **실시간 뉴스 티커 바(상대 시각·일시정지)**, 이미지+헤드라인+요약 히어로, 해시태그 칩, 우측 배너 | 최종편집 시각, 자동 순환하는 상대 시각(‘N분 전’) 속보 티커, 히어로의 제목+부제+기자·시각, 섹션 사이 띠배너 |
| **넷프로 데모** (`text01.netpro.co.kr`, `news.netpro.co.kr` 홈페이지 유형) | 최종편집/로그인, 로고+검색, 파란 네비, 실시간 뉴스 한 줄, 헤드라인 그리드, 많이 본/최신 탭, 우측 배너, 박스형/매거진형/와이드형 등 **유형별 템플릿 분류** | 레이아웃 타입 3종(A 정통 종합형·B 모던 와이드형·C 속보 브리핑형) 분류와 유형별 홈 구성 |
| **엔디소프트 디자인샘플** (`ndsoft.co.kr/sample`) | A/B/C/E 계열 모델 번호별 디자인 포트폴리오, 임대형(ASP) 서비스 구조, 반응형·모바일웹·포털 등록 지원 | 임대형 다중 인스턴스(테넌트) 구조, 개설 시 유형·색·용량(20/30/50GB) 선택 |
| **더스쿠프** (`thescoop.co.kr`) | 중앙 로고+태그라인, 컬러 바, 오버레이 타이틀이 얹힌 와이드 히어로, 카드형 섹션 | 타입 B의 와이드 히어로 오버레이 카피·‘기사 보기’ 버튼·카드 그리드 |

시각 디자인은 위 사이트의 기능 구성을 참고하되, 2010년대 빽빽한 테두리 위주 스타일을 흉내 내지 않고
**Noto Sans KR(400·500·700) 중심의 단정한 신문사 타이포그래피 · 헤드라인 700·자간 -0.03em · 사진 모서리 6px · 넉넉한 여백 · 미세한 그림자 · 부드러운 호버 줌 ·
9:16 세로 쇼츠 카드 · 모바일 앱 같은 가로 스크롤 카테고리 바**의 2026년형 프리미엄 미디어 UI로 구현했습니다.

---

## 2. 아키텍처

```
work/onjo-news-template/
├── server.mjs                # HTTP 서버: Host 헤더 → 테넌트 라우팅, 정적/업로드/Range 서빙
├── provision.mjs             # 원클릭 자동 개설 CLI (DB·업로드폴더·카테고리·관리자·API키·샘플기사·레지스트리)
├── docker-entrypoint.sh      # 컨테이너 첫 부팅: 빈 데이터 볼륨 자동 개설(+데모 시드) 후 서버 기동
├── src/
│   ├── db.mjs                # 테넌트 SQLite 스키마, 기본 설정, 플랜/배너 위치/레이아웃 타입 정의
│   ├── tenant.mjs            # data/tenants.json 레지스트리 + 테넌트 DB 핸들(멀티테넌트)
│   ├── http.mjs              # 쿠키·본문 파서(JSON/urlencoded/multipart)·응답 헬퍼
│   ├── auth.mjs              # scrypt 비밀번호 해시, 세션 쿠키(ns_sid), CSRF 토큰, API 키
│   ├── uploads.mjs           # 업로드(매직바이트 검증, JPG/PNG/GIF/WebP/MP4), 저장 용량 집계
│   ├── store.mjs             # 기사·배너·제보 조회 쿼리(노출 규칙·엠바고 자동 노출)
│   ├── routes/
│   │   ├── reader.mjs        # 독자 라우트(홈·카테고리·검색·기사·제보·정책·robots/sitemap/rss)
│   │   ├── admin.mjs         # 관리자 CMS 라우트(로그인·기사·배너·카테고리·제보·설정)
│   │   └── api.mjs           # 온조 연동 REST API
│   ├── views/
│   │   ├── layout.mjs        # <head> SEO/OG/JSON-LD, 타입별 헤더·티커·푸터, 공용 컴포넌트
│   │   ├── home.mjs          # 메인 렌더러 4종(classic / magazine / briefing / feed)
│   │   ├── pages.mjs         # 카테고리·검색·기사 상세·제보·정책·404
│   │   ├── seo.mjs           # robots.txt, sitemap.xml, rss.xml, favicon.svg
│   │   └── admin.mjs         # 관리자 CMS 화면
│   └── public/               # style.css(독자) · admin.css(관리자) · app.js · admin.js
├── examples/
│   ├── onjodaily.json      # 시연용 개설 설정(온조데일리 · #1E3A8A · 30GB · Type A)
│   └── demo-assets/          # 시연용 이미지·영상·배너
├── test/
│   ├── reset-demo.sh         # 시연 테넌트 재개설 + API 송고 시드
│   ├── seed-demo.mjs         # 보도자료 5건 + 포토/쇼츠/영상/칼럼/엠바고 + 배너 4건 (온조 API로 송고)
│   ├── e2e.py                # Playwright(PC 1440×900 / 모바일 390×844) + API 종합 검증
│   └── run-e2e.sh            # 서버 기동 → e2e.py → 서버 종료
├── data/                     # 런타임 데이터 (git 제외 · 테넌트별 DB·업로드·레지스트리)
│   ├── tenants.json          # 도메인 → 테넌트 레지스트리
│   └── tenants/<slug>/       # site.db · uploads/ · tenant.json · instance.json · env
├── Dockerfile · docker-compose.yml · .dockerignore
└── README.md
```

### 테넌트(인스턴스) 격리
- 언론사 1곳 = `data/tenants/<slug>/` 폴더 1개: `site.db`(SQLite) + `uploads/`(이미지·영상) + `tenant.json`(메타) +
  `instance.json`/`env`(개설 직후 1회 발급된 관리자 계정·API 키, 0600).
- 하나의 서버 프로세스가 여러 테넌트를 **Host 헤더(도메인)** 로 라우팅합니다(`data/tenants.json`의 `domain` 매칭,
  일치하지 않으면 `TENANT` 환경변수 → 기본 테넌트). 레지스트리 변경은 재시작 없이 반영됩니다.
- 도메인별 TLS·리버스 프록시는 Cloudflare/Nginx/Railway 도메인 설정에 맡기고, 앱은 `X-Forwarded-Proto`로 Secure 쿠키를 판단합니다.

### 기사 상태와 노출 규칙
| 상태 | 저장값 | 독자 노출 |
|---|---|---|
| 즉시출력 | `published` | 즉시 노출 (`published_at`) |
| 엠바고 예약 | `embargo` + `embargo_at` | `embargo_at <= now` 가 되는 순간 자동 노출 (별도 크론 불필요, 조회 조건으로 처리) |
| 등록대기 | `draft` | 비노출 (관리자만 확인) |

정렬·표시 시각은 `COALESCE(CASE WHEN status='embargo' THEN embargo_at ELSE published_at END, published_at, created_at)` 기준입니다.

---

## 3. 빠른 시작 (로컬)

요구사항: Node.js 22.5+ (권장 24). `npm install` 불필요(외부 의존성 0).

```bash
cd work/onjo-news-template

# 1) 시연 언론사 개설 (온조데일리 · #1E3A8A · 30GB · Type A)
node provision.mjs --config examples/onjodaily.json
#    또는 한 줄로:
node provision.mjs --name "온조데일리" --domain "onjodaily.kr" --type A --color "#1E3A8A" --plan "30GB" \
  --tagline "세종의 오늘을 가장 먼저 기록하는 지역 언론" --admin-password "OnjoDaily!2026" --default

# 2) 서버 기동 (기본 테넌트로 라우팅)
PORT=3000 node server.mjs
#    → http://localhost:3000/  ·  http://localhost:3000/admin  ·  http://localhost:3000/api/health
```

시연 데이터(보도자료 5건·포토 2건·쇼츠/영상 4건·칼럼 2건·엠바고 1건·배너 4건)를 온조 API로 다시 채우려면:

```bash
bash test/reset-demo.sh     # 재개설(--reset) + 시드 + 타임스탬프 정리
bash test/run-e2e.sh        # 전체 검증(API·PC/모바일 Playwright·관리자 CMS·스크린샷)
```

> 참고: `node:sqlite`는 Node 24에서 실험 기능 경고를 출력하므로 `node --disable-warning=ExperimentalWarning server.mjs` 또는
> `npm start` 스크립트를 사용하세요.

---

## 4. 자동 개설기 (`provision.mjs`)

```bash
node provision.mjs --name "제호" --domain "example.kr" [옵션...]
node provision.mjs --config examples/onjodaily.json
node provision.mjs --help
```

| 옵션 | 설명 |
|---|---|
| `--name`, `--domain` | **(필수)** 제호, 대표 도메인 |
| `--type A\|B\|C` | 레이아웃 타입 — **A 정통 종합형(classic) · B 모던 와이드형(magazine) · C 속보 브리핑형(briefing)** (한글명·영문키도 허용) |
| `--color #RRGGBB` | 대표 색상 (기본 `#1E3A8A`) — 네비·버튼·배지·헤더·배경 틴트를 자동 파생 |
| `--plan 20GB\|30GB\|50GB` | 요금 플랜(저장 용량) (기본 `30GB`) |
| `--tagline`, `--name-en`, `--logo`, `--site-url` | 한 줄 소개, 영문 제호, 로고 파일/URL, 사이트 URL(기본 `https://도메인`) |
| `--categories "정치,경제,사회,문화,오피니언,지역"` | 초기 카테고리 (기본값 동일; 한글 이름은 `politics` 등 영문 슬러그로 자동 매핑) |
| `--slug` | 내부 인스턴스 슬러그 (기본: 도메인 앞부분) |
| `--admin-id`, `--admin-password`, `--admin-name` | 관리자 계정 (비밀번호 미지정 시 12자리 자동 생성·1회 출력) |
| `--reg-number --reg-date --publisher --editor --youth-protector --address --phone --email --business-number` | 법적 푸터 표기 정보 |
| `--ombudsman "<성명 (연락처)>"` · `--about-text "<소개문>"` | 고충처리인(JSON `legal.ombudsman`) · 신문사(매체) 소개문(JSON `legal.aboutText`, 비우면 자동 기본 문구) |
| `--donation-bank --donation-account --donation-holder --donation-note` (`--no-donation`) | 독자 후원 카드 (계좌를 넣으면 자동 ON) |
| `--sample-articles <n>` | 샘플 초기 기사 n건(0~4) 자동 생성 (선택) |
| `--force` / `--reset` | 기존 인스턴스 설정 갱신 / 데이터 삭제 후 새로 개설 |
| `--default` | 기본 테넌트로 지정 |
| `--json` | 자동화용 JSON 출력 |

개설 결과(사람용 요약 또는 `--json`):

- 테넌트 폴더 `data/tenants/<slug>/` 생성: `site.db`, `uploads/`, `tenant.json`, `instance.json`(0600), `env`(0600)
- `data/tenants.json` 레지스트리 등록
- 출력 항목: 슬러그·도메인·타입·색·플랜·경로·관리자 계정·**API 키**·사이트/관리자/API URL·기동 명령(`TENANT=<slug> PORT=3000 node server.mjs`)

---

## 5. 관리자 CMS (`/admin`)

- **로그인**: `POST /admin/login` → scrypt 해시 검증 → `HttpOnly · SameSite=Lax` 세션 쿠키(`ns_sid`, 7일).
  모든 관리자 POST는 세션 토큰 기반 CSRF 토큰(`_csrf`)과 동일 출처(Origin/Referer) 검사를 거칩니다.
- **대시보드** `/admin`: 전체/노출/등록대기/엠바고 예약/활성 배너/새 제보 통계, 최근 기사, 저장 용량(플랜 대비 사용량·업로드/DB 크기), 적용 타입, 온조 API 요약, 빠른 작업.
- **기사 관리** `/admin/articles`: 상태 탭(전체·즉시출력·등록대기·엠바고 예약), 검색, 페이지네이션, 보기/수정/삭제.
- **기사 작성/수정** `/admin/articles/new`, `/admin/articles/:id/edit`:
  본문(제목·부제·✨AI 요약·본문) + **오른쪽 사이드바** [발행 설정(즉시출력 → 등록대기 → 엠바고 예약, 엠바고 해제 시각은 선택 박스 바로 아래·새 기사 기본값은 한국시간 오늘 날짜와 다음 정각) · 분류·기자(기자명은 사용자+기존 기사 기자명 자동완성, 새 기사는 로그인 사용자·설정 이메일 자동 입력) · **대표 이미지 · 미디어**(업로드/URL·캡션·사진 출처·기사 유형(일반/포토뉴스/영상)·유튜브/쇼츠 URL·영상 비율, 영상 파일 업로드 없음) · 노출 옵션(톱기사·속보·`[제호]` 말머리)], 톱기사 단일 지정.
- **기사 목록** `/admin/articles`: 상태 탭·검색 외에 영상(`/videos`)·포토(`/photos`) 전체 목록 페이지가 홈 섹션의 ‘전체보기’ 링크로 연결됩니다.
- **배너 관리** `/admin/banners`: 위치 10종(헤드라인 아래 · 헤더 띠배너 · 우측 사이드바 배너 · 상단 2열 띠배너 · 섹션 아래 띠배너 · 기사 본문 배너(중간·하단) · 메인 팝업 · 좌·우 날개 배너) — 위치별 권장 제작 크기(레티나 2×)와 실제 표시 크기를 안내 카드·선택지·안내문에 표시,
  이미지·GIF·MP4 업로드(또는 URL), 링크, 게재 시작/종료(한국시간), ON/OFF 토글, 정렬 순서. 여러 장이면 슬롯에 순서대로 노출됩니다.
  배너 관리·등록/수정 화면에 **「배너 위치·권장 사이즈 안내」** 접이식 카드(미니 배치도 + 위치별 PC·모바일 권장 크기 + API 키)가 표시됩니다.
  - 섹션 사이 띠배너(`strip`)는 1개면 가운데 1열, 2개 이상이면 PC 2열 나란히(모바일 1열) 자동 배치됩니다.
  - 메인 팝업(`popup`)은 메인 첫 화면 레이어 팝업(최대 2개 나란히, `오늘 하루 보지 않기`·`닫기` 버튼, localStorage로 당일 숨김).
  - 좌·우 날개 배너(`wing_left`·`wing_right`, 160×600)는 넓은 PC 화면(1580px 이상, 와이드형 1800px 이상)에서만 본문 양옆 고정 표시되고 좁은 화면·모바일에서는 자동 숨김됩니다.
- **카테고리** `/admin/categories`: 추가·이름/슬러그/순서 수정·삭제(기사는 ‘미분류’로 유지).
- **제보 관리** `/admin/reports`: `/report` 폼으로 접수된 제보 확인, 처리 완료/다시 열기/삭제, 새 제보 배지.
- **언론사 설정** `/admin/settings`:
  - **홈페이지 레이아웃 타입**: 타입 A 정통 종합형 · 타입 B 모던 와이드형 · 타입 C 속보 브리핑형 카드 — **클릭 한 번으로 즉시 전환**(데이터 유지).
  - **홈 섹션 배치(영상·포토 섹션 위치)**: `video_section_position` — `after_hero`(헤드라인 바로 아래) · `after_latest`(최신 뉴스 아래, 기본) · `bottom`(카테고리 아래 맨 아래). 타입 A·B·C 메인 모두에 적용됩니다(영상 → 포토 순서).
  - **✨ AI 핵심 한 줄 요약 노출 (ON/OFF)**(`show_ai_summary`): ON이고 기사에 `ai_summary`가 있으면 기사 상세 **본문 맨 위**에 `✨ AI 핵심 한 줄 요약` 박스(45~60자 내외 한 줄)가 표시됩니다. 2~3줄을 넣으면 점 불릿 줄로 깔끔하게 표시됩니다.
  - 언론사 기본 정보(제호·영문 제호·태그라인·도메인·사이트 URL·로고 업로드/URL·대표 색상 프리셋 8종+직접 입력)
  - 법적 표기 정보(등록번호·등록일·사업자등록번호·발행인·편집인·청소년보호책임자·주소·전화·이메일·기본 공유 이미지·**고충처리인**·**신문사(매체) 소개**)
  - 포털 검색 등록(네이버 서치어드바이저·구글 서치콘솔 소유확인 코드 → meta 태그 자동 출력, robots/sitemap/rss 링크)
  - 기사 표시 옵션(`[제호]` 말머리), 독자 후원 카드(ON/OFF·은행·계좌·예금주·문구)
  - 요금 플랜(20/30/50GB)과 저장 용량 사용률, 온조 API 키(복사·재발급), 관리자 비밀번호 변경

---

## 6. 온조 연동 REST API (`/api/onjo/...`)

- **인증**: 헤더 `X-API-Key: <API 키>` 또는 `Authorization: Bearer <API 키>` (`/api/health`는 공개).
- **요청 형식**: `application/json` 또는 `multipart/form-data`. 이미지·영상은 **base64**(`*_base64`, data URL 허용) 또는 **multipart 파일**(`image`, `video`) 또는 **URL**로 보낼 수 있습니다.
- 모든 응답은 JSON이며 실패 시 `{ "ok": false, "error": "<코드>", "message": "설명" }` 형식입니다.

### `GET /api/health` (공개)
```json
{ "ok": true, "status": "ok", "service": "news-template", "version": "1.0.0",
  "tenant": { "slug": "onjodaily", "name": "온조데일리", "domain": "onjodaily.kr", "site_type": "classic" },
  "time": "2026-12-26T17:07:17.201Z" }
```

### `POST /api/onjo/articles` — 기사 자동 송고
| 필드 | 필수 | 설명 |
|---|---|---|
| `title` | ✔ | 제목 (`headline`/`subject` 별칭) |
| `body` | ✔ | 본문 평문. **빈 줄로 문단 구분** (`content`/`text` 별칭) |
| `subtitle` | | 부제·요약 |
| `ai_summary` | | ✨ AI 핵심 한 줄 요약(45~60자 내외). 2~3줄 요약이면 줄바꿈 문자열 또는 배열(`["줄1","줄2"]`)·JSON 배열도 허용 — 줄별 불릿으로 표시. 기사 상세 본문 맨 위에 요약 박스로 표시(설정 `show_ai_summary=1`일 때) |
| `category` | | 카테고리 슬러그(`politics`) 또는 이름(`정치`). 없으면 자동 생성(`category_create:false`로 끔) |
| `reporter`, `reporter_email` | | 기자명·이메일 (`author`, `author_email` 별칭) |
| `status` | | `published`(즉시출력, 기본) · `embargo`(엠바고 예약) · `draft`(등록대기). 한글(`즉시출력`/`엠바고`/`등록대기`)도 허용 |
| `embargo_at` | embargo 시 ✔ | `"2026-12-28 09:00"`(한국시간) 또는 ISO 8601 |
| `published_at` | | 과거 기사 백필용 발행 시각(한국시간) |
| `image_base64` / `image_url` / multipart `image` | | 대표 이미지 (JPG·PNG·GIF·WebP, 매직바이트 검증, 20MB) |
| `image_caption`, `image_credit` | | 캡션·사진 출처. 캡션에 `설명 / 사진=기관명`을 통째로 보내도 자동 분리 |
| `article_type` | | `news`(기본)·`photo`(포토뉴스)·`video`(영상) |
| `video_base64` / `video_url` / multipart `video` | | MP4 영상(온조 컷 결과물, 28MB). `video_url`은 YouTube/Shorts URL도 가능 |
| `video_orientation` | | `shorts`(9:16) · `wide`(16:9). 생략 시 URL에 shorts 포함이면 자동 |
| `is_top`, `is_breaking` | | 톱기사(단일 유지)·속보(티커/타임라인 우선) |
| `body_prefix` | | 본문 첫 문단에 `[제호]` 말머리 자동 표시 여부(기본: 언론사 설정값) |
| `external_id` | | **멱등 키** — 같은 값으로 다시 송고하면 중복 생성하지 않고 기존 기사를 `200`으로 반환 |

응답 `201`: `{ "ok": true, "id": 15, "status": "published", "url": "https://onjodaily.kr/article/15", "article": { ... } }`
(중복 송고 시 `200` + `"duplicated": true`)

```bash
curl -X POST https://onjodaily.kr/api/onjo/articles \
  -H "X-API-Key: $API_KEY" -H "Content-Type: application/json" \
  -d '{"external_id":"mail-20261227-001","title":"세종시, 겨울철 제설 대책 가동","subtitle":"제설 차량 42대 투입",
       "body":"첫 문단입니다.\n\n둘째 문단입니다.","category":"society","reporter":"김도윤 기자",
       "status":"published","is_breaking":true,
       "image_base64":"data:image/jpeg;base64,...","image_caption":"제설 작업 구간","image_credit":"세종시"}'
```

### `PATCH /api/onjo/articles/:id` — 후착 사진·정정·상태 변경
보낸 필드만 갱신합니다. 새 이미지(`image_base64`/multipart)를 보내면 기존 업로드 파일을 교체·삭제하고,
`status`를 바꾸면 `published_at`/`embargo_at`을 규칙대로 재계산합니다. `remove_image: true`로 대표 이미지를 지울 수 있습니다.
```bash
curl -X PATCH https://onjodaily.kr/api/onjo/articles/15 -H "X-API-Key: $API_KEY" -H "Content-Type: application/json" \
  -d '{"title":"세종시, 겨울철 제설 대책 가동(정정)","image_base64":"data:image/jpeg;base64,...","image_caption":"정정된 설명","image_credit":"세종시"}'
```

### `POST /api/onjo/banners` — 온조 배너 자동 등록
| 필드 | 설명 |
|---|---|
| `position` | `top`(상단) · `header`(헤더 우측) · `side`(사이드바) · `strip`(섹션 띠) · `article_mid`(본문 중간) · `article_bottom`(기사 하단) · `popup`(메인 팝업) · `wing_left`(좌측 날개) · `wing_right`(우측 날개) — 한글 별칭 허용 |
| `title` | 관리용 이름·대체 텍스트 |
| `image_base64` / `image_url` / multipart `image` | PNG·JPG·GIF·WebP·**MP4**(20MB). 확장/시그니처로 `image`/`gif`/`video` 자동 판별 |
| `link_url` | 클릭 이동 URL (`https://...` 또는 `/경로`) |
| `starts_at`, `ends_at` | 게재 기간(한국시간, 선택) |
| `active`, `sort` | 게재 ON/OFF, 정렬 순서 |

```bash
curl -X POST https://onjodaily.kr/api/onjo/banners \
  -H "X-API-Key: $API_KEY" -H "Content-Type: application/json" \
  -d '{"position":"top","title":"겨울빛 축제","link_url":"https://example.com","image_base64":"data:image/gif;base64,..."}'
```

### 보조 엔드포인트
- `GET /api/onjo/articles?status=embargo&limit=20&page=1` — 기사 목록(관리·진단용)
- `GET /api/onjo/articles/:id` — 단건 조회
- `GET /api/onjo/banners` — 배너 목록

오류 코드: `401 unauthorized` · `400 missing_title/missing_body/missing_embargo_at/invalid_status/invalid_image/invalid_video/invalid_position/...` · `404 not_found` · `413`(본문 초과).

---

## 7. 독자 화면 구성

### 공통
- **상단 유틸 바**: 오늘 날짜(발행일), **최종편집 시각**(노출 기사의 최신 수정 시각), 검색·제보·로그인
- **마스트헤드**: 로고 이미지 또는 제호 텍스트(첫 글자 엠블럼), 태그라인, 검색창, 헤더 배너 슬롯
- **카테고리 네비게이션**: 전체 + 설정 카테고리 (모바일 390px에서는 **가로 스크롤 카테고리 바**)
- **실시간 속보 티커**: 최신/속보 기사를 4.5초마다 자동 순환(‘N분 전’ 상대 시각, JS 비활성 시에도 첫 기사 표시)
- **모바일 앱형 UX**: 터치 타깃 38~44px, 카드형 가로 리스트(클래식·브리핑), 가로 스와이프 미디어 스트립

### 타입별 메인
- **A 정통 종합형**(1200px): **헤드라인** [균형형 톱기사 사진(16:9) + 카테고리·제목·리드문·입력 시각 | 우측 서브 4건(광고 없음, 칼럼 높이에 맞춰 균형 배치)] → **주요 뉴스 가로 5건**(번호 리스트) → 띠배너 → [최신 뉴스 카드 그리드 / **영상**(다크 배경 틀) → **포토** (각 ‹ › 화살표) / 카테고리별 2열 섹션] (영상·포토 위치는 설정에 따라 순서 변경) + 우측 [**사이드 배너(많이 본 뉴스 바로 위)** · 많이 본 뉴스 1~7(날짜 메타 없음) · 오피니언·칼럼 · 제보 CTA(슬림)]. 기본 순서는 **헤드라인 → 주요 뉴스 → 최신 뉴스 → 영상 → 포토 → 섹션별 기사 박스**. 1440×900 첫 화면에 톱사진·카테고리·제목·리드문·메타가 모두 보입니다.
- **B 모던 와이드형**(1440px): 풀폭 히어로(높이 400~440px · 제목 54px · 오버레이 카피·기사 보기) → 상단 배너 → 최신 뉴스 **4열 카드 그리드** → **풀폭 영상(다크)·포토 갤러리**(카드 한 칸씩 ‹ › 화살표) → 띠배너 → 카테고리 블록(2칸 리드 + 카드) → 다크 밴드 [많이 본 뉴스 2열 1~7 · 사이드 배너/오피니언/제보]. 섹션 순서는 `video_section_position`으로 변경. 1440×900 첫 화면에 히어로·띠배너·최신 뉴스 시작이 함께 보입니다.
- **C 속보 브리핑형**(1200px): **최상단 최신 뉴스 바** → 유틸바·마스트헤드·네비 → [헤드라인(톱+텍스트 리스트 5) · **기사형 목록(가로 2열: 왼쪽 200px 16:10 사진 + 제목 + 3~4줄 요약 + 기자·날짜, 10건)** · 띠배너 · 영상·포토] + 우측 [**사이드 배너 3개** · 오피니언·칼럼 · 인기 기사 TOP 7 · 제보 CTA] · 지역 4칸 멀티 칼럼. 영상·포토 위치는 설정 `video_section_position`으로 `after_hero` / `after_latest`(기본) / `bottom`, 폭은 `video_section_width`로 `content` / `full`.
- **공통 v5**: 영상·포토 위치·폭 설정은 타입 A·B에도 모두 적용됩니다. (`after_latest` 기본 · `video_section_width=full`이면 `.home-shell` 밖 전체 폭)

### 기사 상세 `/article/:id`
카테고리 칩·유형 배지(포토/영상/쇼츠) · 제목(H1) · 부제 · 기자명·**입력 시각**(수정 시각은 DB·관리자 내부에만 보관·표시) ·
**본문 위 툴바** [컬러 원형 SNS 5종(페이스북·X·카카오·네이버·밴드) + 링크 복사 · 글자 크기(가−/가+) · **인쇄** 버튼(프린터 아이콘+라벨, `window.print()` → `@media print`로 제목·기자명·입력 시각·대표 사진·본문·저작권만 출력)] ·
영상 임베드(YouTube 자동 변환 / MP4, 쇼츠 9:16) · 대표 이미지 + 캡션(`설명 / 사진=기관명`) · **✨ AI 핵심 한 줄 요약 박스**(설정 `show_ai_summary` ON + 기사 `ai_summary` 있을 때 본문 맨 위·1줄 슬림 바, 여러 줄이면 불릿 줄) · 본문 문단(첫 문단 `[제호]` 말머리) ·
**본문 중간 광고**(2문단 뒤) · 하단 순서: ①오른쪽 정렬 **`{기자명}의 전체기사 보기`**(`/search?q=기자명`) ②**컬러 원형 SNS 5종 + 링크 복사·인쇄 줄** (①·②는 아래 가로선 `border-bottom` 안쪽) ③얇은 선 아래 기사별 **`Copyright © {연도} {제호}. All rights reserved. 무단 전재 및 재배포 금지`** ④**관련기사**(같은 태그·핵심 키워드가 실제로 겹치는 기사만 최대 4건 — 없으면 섹션 미출력 · 브랜드 컬러 헤더 바 + `↳ 제목` 리스트) ⑤**독자 응원(후원) 카드** ⑥**네티즌 의견**(설정 `article_comments_enabled`가 ON일 때만: 제목+`총 N개` 뱃지, 작성자명·스팸방지 SVG 그림 문자+새로고침·300자 입력창(`0/300자` 카운터) · 차분한 흰 탭 디자인 · 등록 버튼은 `var(--brand)` · 관리자 로그인 시 각 의견에 `삭제` 버튼) · **기사 하단 광고** ·
우측 [사이드 배너 · 많이 본 뉴스 · 제보 CTA]

### 그 밖의 페이지
`/category/:slug`(목록·페이지네이션) · `/videos`(영상 전체 목록) · `/photos`(포토 전체 목록) · `/search?q=`(제목·부제·본문·기자명 검색) · **`/banner/:id`(공고·안내 원문 보기 — 공고문·원문 포스터·뒤로가기)** · `/report`(기자 제보 폼 → 접수번호 발급, 개인정보 동의, 허니팟 스팸 차단) ·
`/privacy` 이용약관/개인정보처리방침/청소년보호정책(`/terms`, `/youth`) · `/about` 매체소개(등록 정보 포함) · `/ombudsman` 고충처리인 안내 · `/ethics` 언론윤리강령·편집규약 · `/copyright` 저작권보호정책 · `/email-policy` 이메일무단수집거부 · 404 · 법적 푸터(제호·등록번호·등록일·사업자등록번호·발행인·편집인·청소년보호책임자·고충처리인·주소·전화·이메일·저작권, 표준 링크 9종: 매체소개·이용약관·개인정보처리방침·청소년보호정책·고충처리인·윤리강령·저작권보호정책·이메일무단수집거부·기사제보) + 우측 하단 **`POWERED BY ONJO`** 제작사 크레딧(`https://onjo.kr`).

### SEO · 포털 자동 지원
- `/robots.txt` (관리자·API 차단, Googlebot-News 허용, Sitemap), `/sitemap.xml`(홈·카테고리·기사·이미지), `/rss.xml`(최신 30건, enclosure), `/favicon.svg`(브랜드 색·제호 첫 글자)
- 모든 페이지: title·description·canonical·OG(`og:site_name/type/title/description/url/image`)·Twitter Card·RSS 링크·theme-color
- 기사: `article:published_time` · `article:modified_time` · `article:section` · `article:author` + **JSON-LD NewsArticle**(Google News 친화)
- 홈: JSON-LD WebSite + NewsMediaOrganization, 소유확인 meta(`naver-site-verification`·`google-site-verification`)는 관리자 입력 시 자동 출력

---

## 8. 배포 (Docker · Railway · VPS)

```bash
# 이미지 빌드 & 실행
docker build -t onjo-news-template .
docker run -d --name news -p 3000:3000 -v news_data:/app/data onjo-news-template

# 실행 중인 컨테이너/볼륨 안에 새 언론사 개설 (데이터 볼륨 공유)
docker run --rm -v news_data:/app/data onjo-news-template \
  node --disable-warning=ExperimentalWarning provision.mjs \
  --name "○○일보" --domain "example.kr" --type B --color "#0F6B3F" --plan "50GB" --default
```

- `docker-compose.yml`: `docker compose up -d --build` → 3000 포트, `news_data` 볼륨, 자동 재시작.
- **Railway**: GitHub 저장소 연결(Root Directory를 이 폴더로) 또는 `railway up` → Dockerfile 자동 감지, 볼륨을 `/app/data`에 마운트,
  환경변수 `PORT`(자동)·`DATA_DIR=/app/data`·`TENANT=onjodaily`(선택). 개설은 Railway 셸 또는 로컬에서
  `DATA_DIR`를 공유 볼륨 경로로 지정해 실행합니다.
  - **볼륨이 없으면 컨테이너 재배포 시 데이터가 사라지므로 반드시 `/app/data`에 영구 볼륨을 붙이세요.**
  - 볼륨이 비어 있는 첫 부팅에는 `docker-entrypoint.sh`가 `examples/onjodaily.json`으로 **온조데일리**를 자동 개설하고,
    `test/seed-demo.mjs`로 데모 기사·배너를 시드한 뒤 서버를 띄웁니다 → GitHub 연결만으로 바로 데모 사이트가 열립니다.
    (시드: 보도자료 5건 + 포토 2건 + 쇼츠 3건 + 와이드 영상 1건 + 칼럼 2건 + 엠바고 1건 = 기사 14건, 배너 4건)
    개설 직후 관리자 비밀번호·API 키는 `data/tenants/onjodaily/instance.json`에 저장되며, 관리자 설정(`/admin/settings`)에서도
    API 키 확인·재발급이 가능합니다. `ONJO_API_KEY` 환경변수를 주면 그 키로 개설됩니다.

### 컨테이너 첫 부팅 자동 개설 · 데모 시드 (`docker-entrypoint.sh`)
`Dockerfile`의 기본 `CMD`는 `sh ./docker-entrypoint.sh`이며 아래 순서로 동작합니다.
1. `DATA_DIR/tenants.json`이 없고 `AUTO_PROVISION=1`(기본)이면 `provision.mjs --config examples/onjodaily.json --default` 실행
   (`SITE_URL` 또는 Railway가 주는 `RAILWAY_PUBLIC_DOMAIN`이 있으면 `--site-url`로 반영)
2. 테넌트 기사가 0건이고 `AUTO_SEED_DEMO=1`(기본)이면 서버를 잠깐 127.0.0.1에 띄워 `test/seed-demo.mjs`로 데모 송고 후
   타임스탬프 정리·`show_ai_summary=1` 적용
3. `exec node server.mjs`로 본 서버 기동 (컨테이너 중지 신호가 Node로 바로 전달)

```bash
# 빈 볼륨으로 첫 기동되는 컨테이너 (Railway와 같은 동작)
docker run -d -p 3000:3000 -e TENANT=onjodaily -e SITE_URL=https://demo.example.kr \
  -v news_data:/app/data onjo-news-template
# → /  (온조데일리 데모)   /admin (관리자 CMS)   /api/health

# 자동 개설·시드를 끄고 직접 개설하고 싶을 때
docker run -d -p 3000:3000 -e AUTO_PROVISION=0 -e AUTO_SEED_DEMO=0 -v news_data:/app/data onjo-news-template
```
- **VPS**: Node 24 설치 후 `PORT=3000 node server.mjs`를 systemd/pm2로 상시 실행, Nginx 리버스 프록시(`X-Forwarded-Proto https`) + 도메인별 프록시.
- **백업**: `data/tenants/<slug>/site.db*`(WAL 포함)와 `uploads/`를 함께 복사. `sqlite3 site.db ".backup backup.db"` 권장.
- 헬스체크: `GET /api/health` (Docker HEALTHCHECK 내장).

### 환경변수
| 변수 | 기본 | 설명 |
|---|---|---|
| `PORT` / `HOST` | `3000` / `0.0.0.0` | 서버 포트·바인딩 (Railway는 `PORT`를 자동 주입) |
| `DATA_DIR` | `<repo>/data` (이미지에서는 `/app/data`) | 테넌트 데이터 루트 |
| `TENANT` | 레지스트리 기본 | Host가 어떤 테넌트와도 일치하지 않을 때 사용할 슬러그 (Railway 도메인처럼 등록 도메인과 다르면 `onjodaily`) |
| `AUTO_PROVISION` | `1` | `1`이면 `DATA_DIR`이 비었을 때(`tenants.json` 없음) 데모 테넌트를 자동 개설 · `0`이면 자동 개설 안 함 |
| `AUTO_SEED_DEMO` | `1` | `1`이면 기사가 0건인 테넌트에 데모 기사·배너를 자동 시드 · `0`이면 시드 안 함 |
| `SITE_URL` | `https://$RAILWAY_PUBLIC_DOMAIN` 또는 설정값 | 자동 개설 시 사이트 URL(OG·sitemap·RSS 절대주소) |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | `admin` / `OnjoDaily!2026` | 자동 개설 시 관리자 계정 덮어쓰기 |
| `ONJO_API_KEY` | 자동 생성 | 자동 개설 시 온조 API 키 고정(`X-API-Key`) |
| `R2_ENDPOINT` / `R2_BUCKET` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_PUBLIC_BASE_URL` | (없음) | 모두 설정하면 업로드 이미지를 WebP 로 압축해 Cloudflare R2(S3 호환) `uploads/YYYY/MM/…` 키에 올리고 절대 URL(`R2_PUBLIC_BASE_URL/…`)을 저장 · 없으면 로컬 `uploads/` |
| `LEGACY_MEDIA_BASE_URL` | (없음) | 굿뉴스365 옛 이미지·첨부 경로(`/data/file/pedian/…` 등)를 같은 경로의 `.webp` 로 301 시킬 공개 도메인(예: `https://media.onjo.kr/goodnews365`) |
| `SITEMAP_SPLIT_THRESHOLD` / `SITEMAP_CHUNK_SIZE` | `5000` / `40000` | 기사가 임계를 넘으면 `/sitemap.xml` 을 `<sitemapindex>` 로 분할(페이지당 건수) |


---

## 9. 보안 메모

- 비밀번호: `scrypt`(랜덤 salt 16B, 64B 해시), 타이밍 세이프 비교. 초기 비밀번호는 개설 시 1회 출력·`instance.json`(0600)에만 저장.
- 세션: 랜덤 32B 토큰 → DB 세션(7일), `HttpOnly·SameSite=Lax·Secure(https)`. 로그아웃 시 세션 삭제.
- CSRF: 관리자 폼마다 세션 토큰을 `_csrf`로 포함해 검증 + Origin/Referer 동일 출처 검사.
- API: `X-API-Key`/Bearer 타이밍 세이프 비교. 키 재발급 시 기존 키 즉시 무효.
- 업로드: 매직바이트로 JPG/PNG/GIF/WebP/MP4만 허용(SVG 등 스크립트성 파일 거부), 랜덤 파일명, 경로 순회 차단, 크기 제한(이미지 20MB·영상 28MB).
- 출력 이스케이프: 모든 사용자·DB 값 `esc()` 처리, 본문은 평문→문단 변환(HTML 주입 불가), 관리자 JSON-LD는 `<` 이스케이프.
- 보안 헤더: `X-Content-Type-Options: nosniff`, 업로드 `Cache-Control`, 관리자 페이지 `noindex`.
- 제한: 로그인 시도 횟수 제한·2단계 인증·비밀번호 재설정 메일은 포함하지 않았습니다(운영 환경에서는 리버스 프록시 레이트리밋 권장).

---

## 10. 검증

`bash test/run-e2e.sh` — 서버를 3100 포트에 띄우고 `test/e2e.py`를 실행한 뒤 종료합니다. (Playwright Chromium + Python 필요)

- **API**: health·Host 라우팅·401·필수값 검증·external_id 멱등성·기사 생성/수정(사진 교체·정정)·엠바고 예약(404 → 시각 도래 자동 200 → 등록대기 404)·배너 등록(6개 위치)
- **SEO**: robots.txt · sitemap.xml(예약 기사 미포함) · rss.xml(KST pubDate·enclosure) · favicon
- **리더 PC 1440×900**: 메인(타입 A) 구조 요소 전수(헤드라인 → 주요 뉴스 → 최신 뉴스 → 포토·영상 → 섹션별 흐름, 균형 사진 크기·첫 화면 노출, Noto Sans KR·700 굵기·사진 모서리 6px, 헤더 배너 광고 뱃지 비겹침), 기사 상세(말머리·캡션·공유 4종+인쇄·글자 크기 가±·인쇄 미리보기·입력 시각만 표시(수정 시각 미노출)·후원 카드·중간/하단 배너·관련기사·메타/JSON-LD), 쇼츠/와이드 영상, 검색(결과/없음), 카테고리, 제보 폼(접수·유효성), 이미지 로드·오버플로·JS 오류 검사
- **리더 모바일 390×844**: 오버플로 0, 가로 스크롤 카테고리 바, 이미지 로드, 기사 상세
- **관리자 CMS**: 로그인(실패/성공), 대시보드, 기사 목록/탭/검색, **기사 작성(이미지 업로드)→즉시출력→수정→삭제**, 배너 ON/OFF·등록·삭제, 카테고리 추가·수정·삭제, 제보 확인·처리 완료, 설정 저장(소유확인 meta·후원 카드 ON/OFF·플랜 30↔50GB), **타입 A→B→C→A 클릭 전환과 타입별 구조 검증**, 비밀번호 변경/원복, API 키 재발급(구 키 401/새 키 200)
- 스크린샷: `downloads/onjo_news_demo_*.png` (타입 A/B/C/D PC, 기사, 관리자 대시보드/편집기/설정/배너/제보, 모바일 메인/기사, B·C 모바일 등) + **첫 화면 1440×900** `downloads/onjo_news_top_A.png` · `onjo_news_top_B.png` · `onjo_news_top_C.png` + `onjo_news_ai_summary.png` + **v5 전체 페이지** `downloads/onjo_v5_home_A_1440.png` · `onjo_v5_home_B_1440.png` · `onjo_v5_home_C_1440.png`
- **v5 추가 검증(총 473항목)**: v5 카테고리 3열·지역 4칸(칸마다 사진 2 + 제목 3) · 포토 1장 쇼케이스(440px·호버 정지·4.5초 자동 롤링·‹ ›) · 사이드광고 3개+sticky · 공고 배너 `/banner/:id`(notice_body·poster·광고 뱃지 우측 상단) · 관리자 WebP 자동 압축(1800×1200 노이즈 JPG → 1200×800 webp 및 용량 감소) · B 밝은 헤더 · C 기사형 목록 · 영상 폭 full/content · 기사 하단 순서·관련기사 조건부·SNS 컬러 원형 버튼 · 네티즌 의견 ON/OFF·캡차 오답/재사용 차단·UI 등록·관리자 삭제 · 푸터 POWERED BY ONJO.

- **v14.1/v14 추가 검증(D타입 해외 매거진형 · v14.6 기준 전체 659항목)**: 설정 화면 레이아웃 카드 4종 + 미니 배치도 · A→B→C→D→A 클릭 전환 · D 헤더(유틸바·티커 0 · 로고·메뉴·유틸 한 줄 68~80px · 국기 6·검색·제보·로그인 우측 · 공식 펜촉 심벌) · D 에디토리얼 커버(v14.6: PC 1440에서 아래 3단 `.feed-briefs`와 좌우 끝선·폭 정확히 일치(1152=1152) · 3:1 2열 그리드(왼쪽 854×430px ≈ 74% · 오른쪽 285×430px ≈ 25% · 간격 14px) · 메인·패널·활성 포스터 높이 430px 동일 · 4장 중 활성 1장만 · 사진이 포스터 전체를 채움 · 하단 그라데이션 위에 제목만(COVER STORY·카테고리 배지 0 · 흰 900 32px 2줄 clamp · 한 줄 요약 · 우측 하단 `기사 읽기 →` 칩 · 사진 위·옆·요약·제목·칩 모두 기사 링크) · 1/4 롤링 목록(사진 100×80 + 제목 3줄 카드 4장이 패널 높이를 4등분해 꼭대기부터 바닥까지 채움 · 4개 기사 모두 헤드라인 4건과 일치) · 활성 카드 표시(지금 큰 화면에 뜬 카드에만 브랜드색 2px 테두리 rgb(30,58,138) · 왼쪽 6px 강조선 · 배경 하이라이트 · `▶ 노출중` 배지 · 하단 3px 진행 바 4.8s linear, 나머지 카드는 회색 테두리·흰 배경·배지 숨김) · 롤링 동작(hover 일시 정지 · 3번째 카드 클릭 즉시 전환(제목·사진·링크 연동 · 페이지 이동 없음) · 복귀 시 재개 · 4.8초 자동 롤링 3번→4번 · 목록 위 4.7초 정지 · 해제 후 4번→1번 순환)) · 3단 비대칭 브리핑(번호 01·02·03 제목만·카테고리 라벨 0 + 서브 스토리 2건 · 헤어라인만 · 상자 0 · 롤링 4건+브리핑 5건=에디토리얼 9건 서로 중복 0) · top 배너 여백 40px+ · 최신 피드(3열·첫 카드 2열·8장·에디토리얼 9건과 중복 0) · 카테고리 3열 피드 · 지역 4칸 · 영상·쇼츠 가로 스와이프 스트립 · 포토 6장 · 하단 3칸 밴드 · D 기사 상세/쇼츠/카테고리/검색/영상/포토/제보 · PC 1440·모바일 390 가로 넘침 0 · 모바일(≤820)은 1/4 롤링 패널 숨김(display none)·자동 롤링 없음(data-rolling=false)·활성 1장만 block, 커버 포스터 358×300px에 제목만(카테고리 배지·COVER STORY 0 · 흰 900 22px 3줄 clamp · 요약·칩 숨김) · 1열 피드 · sticky 헤더(PC·모바일 56~60px, 모바일은 메뉴 한 줄만 남김) · 날짜·기자명 없음 · 화이트라벨/보안 문자열 0 · `provision.mjs --type D|feed`(D·feed·트렌디 피드형) 및 잘못된 타입 거부. 실행이 긴 환경에서는 `E2E_PART=1`(앞부분 601항목)과 `E2E_PART=2`(뒷부분 58항목)로 나눠 이어서 실행할 수 있다(미지정 시 전체 한 번에). **v14.2에서 D 하단 여백(`제보를 기다립니다` 카드–푸터) PC 36px·모바일 28px, v14.3에서 D 헤드라인 1단 통자, v14.4에서 포스터형 커버(사진 상단·글씨 사진 안 하단 그라데이션·`기사 읽기` 칩), v14.5에서 브리프 카테고리 라벨 0·간격 축소(PC 구분선 여백 32px·헤어라인 아래 16px·항목 패딩 11px·한 줄 제목 사이 27px, 모바일 24px·12px·10px·25px, 마지막 제목→서브 카드 사진 28px, 번호·제목 위상 0px), v14.6에서 3/4 메인 포스터+1/4 롤링 목록·활성 카드 표시·포스터 하단 제목만·모바일 단독 포스터 확인(전체 659항목: PART 1 601 + PART 2 58, 0 FAIL)**. 스크린샷 `downloads/onjo_daily_typeD_pc.png`(1440 전체) · `downloads/onjo_daily_typeD_mobile.png`(390 전체) · `downloads/onjo_news_top_D.png`(1440×900 첫 화면).
- **v13 추가 검증(전체 617항목)**: 별도 임시 테넌트(`DATA_DIR`)+모의 S3 서버로 R2 WebP 변환·SigV4 서명 PUT(`uploads/YYYY/MM/…webp`·`image/webp`·`immutable`)·공개 URL GET·로컬 uploads 무사본·편집 시 새 객체 PUT, `LEGACY_MEDIA_BASE_URL` 301(jpg/png/jpeg→webp, gif·pdf 유지, thumb 404), 분할 sitemap(임계 5·2건씩: 5건 단일 urlset → 6건 sitemapindex `sitemap-pages`+`sitemap-1~3`, 범위 밖 404), FTS5 INSERT/UPDATE 트리거 동기화 검색, `legacy_idxno` PATCH→`/news/articleView.html?idxno=` 301/302, 280,000건 합성 DB에서 FTS5 검색 10~70ms(웜) 실측. 메인 데모: 옛 주소 301 15종·302 4종·404 5종, FTS5 색인 결과=LIKE 결과, AdSense 설정 저장→`/ads.txt` 200·헤드 스크립트→비움 404.

시연 결과 요약은 이 저장소의 작업 보고(핸드오프 보고)에 남겼습니다.

---

## 11. 알려진 제한 · 다음 단계

- 기사 본문은 평문(문단)만 지원합니다. HTML 에디터·이미지 다중 삽입은 범위 외입니다(대표 이미지 1장 + 캡션 구조).
- 업로드 이미지는 `python3` + Pillow가 있는 환경에서 WebP(q85, 최대 1200px)로 자동 압축됩니다. Pillow가 없거나 변환에 실패하면 원본 파일을 그대로 보관합니다.
- 로그인 레이트리밋, 관리자 2명 이상 권한 분리(에디터/관리자), 유료 구독/결제 연동은 미포함입니다. (네티즌 의견은 `article_comments_enabled`로 ON/OFF하며 스팸방지 그림문자+관리자 삭제만 제공 — 회원·대댓글·신고 기능은 없음)
- 메일 알림(새 제보·새 기사)은 미포함 — 필요하면 SMTP/웹훅을 `reports` INSERT 지점에 붙이면 됩니다.
- 검색은 3글자 이상 검색어가 FTS5(trigram) 색인을 타고(28만 건 웜 10~70ms), 1~2글자 검색어는 LIKE 폴백이라 28만 건 규모에서는 느리다(수 초). FTS5 trigram 토크나이저는 SQLite 3.34+ 필요(미지원 빌드에서는 LIKE 폴백). R2 이미지 교체 시 이전 객체는 자동 삭제하지 않는다.
- `node:sqlite`는 실험 기능이므로 Node 24 LTS 고정 사용을 권장합니다. 캡차 토큰은 단일 프로세스 메모리에 보관되므로 멀티 인스턴스 배포에서는 공유 저장소(REDIS·DB)로 옮겨야 합니다.

## Onjo rental administration boundary
Existing and newly provisioned `admin` accounts remain tenant/customer administrators, not headquarters administrators. Only a separate `hq` role can alter layout, categories, module visibility, plan or API keys. To create that role, securely provide `ONJO_HQ_ADMIN_PASSWORD` (minimum 14 characters) in the private running tenant environment and execute `node create-hq.mjs <tenant-slug> <unique-hq-username>`. The command never upgrades an existing customer login, never prints the password, and has no over-the-network route. Remove the temporary environment variable after use. Do not deploy until a separate HQ login has been privately provisioned and verified.
Article API: select an existing `category_slug`, unique category name, or `category` hierarchical parent > child name. Unknown or ambiguous mapping gives 400 `unknown_category`; no root creation. API never changes headline assignment. `image_layout` supports `left_200` and `left_420`.

### Existing tenant one-time HQ bootstrap
Set the three private Railway variables `ONJO_HQ_BOOTSTRAP_TENANT` (the exact existing registry slug), `ONJO_HQ_BOOTSTRAP_USERNAME` (a new distinct identity), and `ONJO_HQ_BOOTSTRAP_PASSWORD` (14+ characters). At startup the registered tenant is opened and a separate HQ account created only if there is no HQ account/completion marker. An existing customer identity is never elevated, even with matching name. Omitted/invalid variables leave the database untouched. Verify HQ and customer login separately, then remove the temporary variables. No plaintext password is printed or stored in the repository.
Historical accidental root category names containing > remain in the database and retain direct category URLs, but are excluded from public menu, footer, side section and home section construction. Known PC News umbrella paths resolve only to existing canonical news category slugs; regional paths resolve only to actual children under the existing local category. No new categories are created.

Secondary category: `category_secondary` / `secondary_category` / `secondary_category_slug` accepts an existing category only; empty or NONE is no secondary. Articles are listed in either mapped category (and its parent scope) without duplicate counts. Onjo API returns `secondary_category` and advertises support in health. Existing records preserve their original primary category and start with NULL secondary. Guarded text-only PATCH does not modify either category.

### Formal commercial AI usage (onjo.kr)
Configure the rental service's private Railway Variables with
ONJO_LICENSE_URL=https://onjo.kr, ONJO_LICENSE_KEY, ONJO_LICENSE_SITE_ID,
ONJO_LICENSE_HOST, ONJO_LICENSE_MACHINE_ID, and ONJO_LICENSE_TENANT_SLUG
(the rental tenant slug, or an already-selected TENANT matching it).
The host/machine binding must be authorized in the commercial license registry.
Do not reuse a preview token. The dashboard queries the formal ledger server-side
every 10 seconds. Before AI generation reserve one unit; on failure release it,
on success settle it exactly once. Stored drafts are reused when settlement is
retried. The one-line summary does not consume another unit. Configured licensed
or Railway production sites fail closed if the formal quota service is unavailable;
ONJO_AI_LOCAL_DEMO=1 is for an explicitly noncommercial demo only.