# 온조 애드센스 표준 배치 규격 (ADSENSE STANDARD v1 · v15.38)

> 신규 고객사 언론사는 **자기 계정의 게시자 ID(`pub-id`)와 이미 승인된 슬롯 ID만** 넣으면
> 코드 수정 없이 같은 고수익·무방해 배치를 그대로 쓸 수 있습니다.
> 템플릿은 슬롯을 새로 만들지 않으며, 자동 광고·전면 광고·앵커 광고를 켜지 않습니다(수동 단위만).

## 1. 표준 슬롯 6종

| # | 표준 키 | 자리 (템플릿 position) | PC | 모바일 | 노출 규칙 |
|---|---|---|---|---|---|
| 1 | `home_mid_wide` | 홈 중단 와이드 (`home_bottom`, 전체 폭) | **970×90** | **320×100** (또는 320×150) | PC 970×90은 컨테이너 폭 ≥970px(뷰포트 ≥1018px)에서만 노출 — 좁은 PC·태블릿 자동 숨김 |
| 2 | `home_side` | 홈 우측 사이드바 (`side`) | **300×250** (또는 300×100) | 표시 안 함 | PC 전용 · 680px 이하 숨김 · 사이드바 폭 안에 `max-width:100%; overflow:hidden`으로 가둠 |
| 3 | `article_mid` | 기사 본문 중간 (`article_mid`) | **728×90~100** | **320×100~150** 또는 300×250 | **4문단 이상 기사만, 3번째 문단 뒤 1칸** — 3문단 이하 단신은 미삽입 · DB 본문 불변(렌더 사본에만 삽입) |
| 4 | `article_bottom` | 기사 본문 하단 (`article_bottom`) | **728×90~100** | **320×100~150** | 본문 아래·관련기사 위 1칸 |
| 5 | `list_bottom_mobile` | 목록·카테고리 모바일 하단 (`list_bottom`) | 표시 안 함 | **320×100** | 카테고리·전체기사·검색·영상 목록 맨 아래(page 넘김 아래) 1칸 · PC에는 PC 전용 배너만 |
| 6 | `wing_pc` | PC 좌우 날개 (`wing_left`/`wing_right`, 선택) | **160×600** (또는 120×240) | 표시 안 함 | 넓은 PC(1580px+ · 매거진 1800px+)에서만 · 선택 ON/OFF |

- 모든 슬롯은 `data-ad-format="auto"`·`data-full-width-responsive`를 쓰지 않고 **고정 크기**(v15.15 공식 방식: 모바일은 인라인 `<style>` 미디어쿼리 고정 크기)로만 그립니다.
- 970×90 같은 **큰 PC 리더보드(폭 > 728px)** 는 `광고폭 + 48px`(좌우 24px 여백) 뷰포트부터만 `display`를 켭니다 → **모든 폭에서 가로 넘침 0px**.
- 광고 코드는 `src/views/layout.mjs`의 `adsenseUnitHtml()` 한 곳을 거쳐 렌더됩니다.

## 2. 공통 표준 규칙 (반드시 지킬 것)

1. **헤드라인 위 광고 금지** — `top` 슬롯은 헤드라인(히어로) **아래**에만 렌더한다(`ADSENSE_STANDARD_RULES.adAboveHeadline=false`).
2. **짧은 단신(3문단 이하) 본문 중간 광고 미삽입** — `spliceMidBanner()`가 본문 `</p>` 개수 < 4 이면 아무것도 넣지 않는다. 4문단 이상이면 3번째 문단 뒤에 **딱 1칸**.
3. **DB 본문 불변** — 본문 중간 광고는 서버 렌더 사본에만 끼워 넣는다(`a.body` 무변경).
4. **읽기 방해 최소화** — 자동 광고·전면·앵커 광고 금지, 본문 중간은 1칸만, 강제 크롭(광고 잘라내기) 금지.
5. **🔒 수익광고 보호 유지** — `src/ad-guard.mjs`(v14.87): `ad_type='adsense'` 배너는 실수 삭제 방지(관리자 삭제 버튼 잠금 + 서버 409 `adsense_protected`). 게재 ON/OFF·수정 저장은 허용.
6. **보안 헤더 5종 유지** — `src/security.mjs`(v15.14): HSTS · X-Frame-Options · X-Content-Type-Options · Referrer-Policy · CSP(`frame-ancestors 'self'; object-src 'none'; base-uri 'self'`).
7. **새 슬롯 임의 생성 금지** — 고객사 계정에 이미 존재·승인된 `data-ad-slot` 숫자만 사용한다(`ADSENSE_STANDARD_RULES.createSlots=false`).

## 3. 신규 고객사 적용 방법 (코드 수정 0)

1. 관리자 ⚙ 설정에 게시자 ID를 넣는다: `adsense_client_id = ca-pub-…` (또는 설정 화면의 Google AdSense 칸).
2. 고객사 AdSense 계정에서 승인받은 슬롯 ID를 아래 JSON 형태로 넣는다.

```json
{
  "slots": {
    "home_mid_wide":      { "pc": "970_슬롯ID", "mobile": "320_슬롯ID" },
    "home_side":          { "pc": "300x250_슬롯ID" },
    "article_mid":        { "pc": "728_슬롯ID", "mobile": "320_슬롯ID" },
    "article_bottom":     { "pc": "728_슬롯ID", "mobile": "320_슬롯ID" },
    "list_bottom_mobile": { "mobile": "320_슬롯ID" },
    "wing_pc":            { "left": "160x600_슬롯ID", "right": "160x600_슬롯ID" }
  }
}
```

- API(온조 키): `POST /api/onjo/adsense-standard` — 본문 `application/json` 위 JSON.
  - `GET /api/onjo/adsense-standard` → 표준 6종 규격 + 이 사이트에 적용된 `[온조 표준]` 배너 현황.
  - 멱등(같은 설정 재실행 → `unchanged`), 기존 일반 배너는 건드리지 않음, 삭제 없음.
- 또는 코드에서: `import { syncStandardAdsenseBanners } from './src/adsense-standard.mjs'; syncStandardAdsenseBanners(db, slots);`
- 크기 조정이 필요하면 각 기기 객체에 `pc_width`/`pc_height`/`mobile_width`/`mobile_height`(px)를 함께 넣는다(표준 범위 안).
- 이후 세부 조정은 관리자 `/admin/banners`에서 `[온조 표준] …` 배너를 수정하면 된다(삭제는 🔒 잠김).

## 4. 라이브 적용 현황 (계정 `pub-8545285715317791` — 기존 승인 슬롯만)

### 굿뉴스365 (`goodnews365.net`)

| 표준 슬롯 | 자리 | PC 슬롯 | 모바일 슬롯 |
|---|---|---|---|
| home_mid_wide | home_bottom | 970×90 `9563914538` | 320×150 `3266914169` |
| home_side | side | 300×100 `5204857961` | — |
| home_mid (기존) | main_mid (2단 밴드 본문 칼럼) | 728×90 `8228808252` | 320×100 `1974867426` |
| article_mid | article_mid | 728×100 `6587532873` | 320×150 `3266914169` |
| article_bottom | article_bottom | 728×90 `8228808252` | 320×100 `1974867426` |
| list_bottom_mobile | list_bottom | — | 320×100 `1974867426` |
| wing_pc | wing_left | 120×240 `8102338250` | — |

### 시사픽 (`sisapick.com`)

| 표준 슬롯 | 자리 | PC 슬롯 | 모바일 슬롯 |
|---|---|---|---|
| home_mid_wide | main_mid · home_bottom (각 1칸) | 720×90 `6052416060` | 320×100 `9401826102` |
| home_side | side | 300×100 `3219561135` | — |
| article_mid | article_mid | 720×90 `3219561135` | 320×100 `9401826102` |
| article_bottom | article_bottom | 720×90 `3219561135` | 320×100 `9401826102` |
| list_bottom_mobile | list_bottom | — | 320×100 `9401826102` |
| wing_pc | wing_left | 160×600 `8471887811` | — |

## 5. 검증 체크리스트 (배포 후 라이브)

- [ ] PC UA / 모바일 UA 각각 홈·목록·긴 기사(4문단+)·짧은 기사(3문단 이하)에서 실제 노출 슬롯 ID 확인
- [ ] 헤드라인 위 광고 0개 · 짧은 기사 `article_mid` 0개 · 긴 기사 `article_mid` 정확히 1개(3문단 뒤)
- [ ] 모바일 가로 스크롤(넘침) 0px (360·390·412px) · 970×90은 1018px 미만에서 숨김(PC 1024px에서 넘침 0)
- [ ] 보안 헤더 5종 유지 · 콘솔 에러 0 · 🔒 수익광고 보호(삭제 잠금) 동작 유지
- [ ] 단위 테스트: `node --test test/*.test.mjs` (v1538 표준·배치 테스트 포함) 전부 PASS
