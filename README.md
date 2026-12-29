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
- **배너 관리** `/admin/banners`: 위치 9종(상단 리더보드 · 헤더 우측 · 사이드바 · 섹션 사이 띠배너 · 본문 중간 · 기사 하단 · 메인 팝업 · 좌·우 날개 배너),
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
