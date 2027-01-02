// v15.38: 온조 애드센스 표준 배치 규격 (ADSENSE STANDARD v1)
//  · 신규 고객사 언론사는 자기 계정의 게시자 ID(설정 adsense_client_id)와 이미 승인된 슬롯 ID만 넣으면
//    코드 수정 없이 같은 고수익·무방해 배치를 그대로 쓸 수 있다.
//  · 템플릿은 슬롯 ID를 새로 만들지 않는다 — 고객사가 AdSense 계정에서 발급받은 data-ad-slot 숫자만 받는다.
//  · 자동 광고·전면 광고·앵커 광고는 켜지 않는다(수동 단위만).
//  · 배치는 '읽기를 방해하지 않을 만큼만': 헤드라인 위 광고 금지 · 3문단 이하 단신 본문 중간 광고 금지 · 본문 중간 1칸.
//  · 기존 자산 보존: 🔒 수익광고 보호(ad-guard v14.87) · 보안 헤더 5종(security.mjs v15.14).
//
//  표준 슬롯 6종
//   ① home_mid_wide       홈 중단 와이드      PC 970×90 (컨테이너 ≥970 · 뷰포트 ≥1018) / 모바일 320×100~150
//   ② home_side           홈 우측 사이드      PC 300×250 또는 300×100 / 모바일 숨김(≤680)
//   ③ article_mid         기사 본문 중간      4문단 이상 기사 3문단 뒤 1칸 · PC 728×90~100 / 모바일 320×100~150 또는 300×250
//   ④ article_bottom      기사 본문 하단      PC 728×90~100 / 모바일 320×100~150
//   ⑤ list_bottom_mobile  목록·카테고리 모바일 하단  모바일 320×100 1칸 (PC 미노출)
//   ⑥ wing_pc             PC 좌우 날개(선택)  PC 160×600 또는 120×240 · 넓은 PC(1580px+)에서만 · ON/OFF 가능

export const ADSENSE_STANDARD_VERSION = 'v15.38';
export const ADSENSE_STANDARD_TAG = '[온조 표준]';

export const ADSENSE_STANDARD_RULES = {
  adAboveHeadline: false,          // 헤드라인 위 광고 금지 — top 슬롯은 헤드라인(히어로) 아래에만 렌더
  autoAds: false,                  // 자동 광고·전면·앵커 광고 금지 (수동 단위만)
  articleMid: { minParagraphs: 4, afterParagraph: 3, maxPerArticle: 1 }, // 짧은 단신(≤3문단) 미삽입
  articleMidDbBodyMutable: false,  // 본문 중간 광고는 렌더 사본에만 삽입 — DB 본문 불변
  adsenseDeleteGuard: true,        // 🔒 수익광고 보호(ad-guard v14.87) 삭제 잠금 유지
  securityHeaders: 5,              // 보안 헤더 5종 유지 — HSTS · X-Frame-Options · X-Content-Type-Options · Referrer-Policy · CSP
  createSlots: false,              // 템플릿이 새 AdSense 슬롯을 임의 생성하지 않음 — 고객사 승인 슬롯 ID만 사용
};

export const ADSENSE_STANDARD_SLOTS = [
  {
    key: 'home_mid_wide', name: '홈 중단 와이드', position: 'home_bottom',
    devices: {
      pc: { width: 970, height: 90, altSizes: [] },
      mobile: { width: 320, height: 100, altSizes: [[320, 150]] },
    },
    where: '홈 전체 폭(템플릿 home_bottom) — PC 970×90은 컨테이너 폭 970px 이상(뷰포트 1018px+)에서만 노출, 좁은 PC는 자동 숨김',
  },
  {
    key: 'home_side', name: '홈 우측 사이드', position: 'side',
    devices: { pc: { width: 300, height: 250, altSizes: [[300, 100]] } },
    where: '홈 우측 사이드바 상단 — PC 전용(모바일 680px 이하 숨김) · 사이드바 폭 안에 깔끔히 가둠',
  },
  {
    key: 'article_mid', name: '기사 본문 중간', position: 'article_mid',
    devices: {
      pc: { width: 728, height: 90, altSizes: [[728, 100]] },
      mobile: { width: 320, height: 100, altSizes: [[320, 150], [300, 250]] },
    },
    where: '4문단 이상 기사 본문 3문단 뒤 1칸만 (3문단 이하 단신은 넣지 않음) — DB 본문 불변, 렌더 시점 삽입',
  },
  {
    key: 'article_bottom', name: '기사 본문 하단', position: 'article_bottom',
    devices: {
      pc: { width: 728, height: 90, altSizes: [[728, 100]] },
      mobile: { width: 320, height: 100, altSizes: [[320, 150]] },
    },
    where: '기사 본문 아래 · 관련기사 위 1칸',
  },
  {
    key: 'list_bottom_mobile', name: '목록·카테고리 모바일 하단', position: 'list_bottom',
    devices: { mobile: { width: 320, height: 100, altSizes: [] } },
    where: '카테고리·전체기사·검색 목록 맨 아래(page 넘김 아래) 모바일 1칸 — PC에는 PC 전용 배너만',
  },
  {
    key: 'wing_pc', name: 'PC 좌우 날개 (선택)', position: 'wing_left', optional: true,
    devices: { pc: { width: 160, height: 600, altSizes: [[120, 240]] } },
    where: 'PC 넓은 화면(1580px+ · 매거진은 1800px+) 좌·우 고정 — 선택, ON/OFF 가능 · 모바일 숨김',
  },
];

const SLOT_RE = /^\d{6,20}$/;
const clampPx = (v, fallback) => {
  const n = Math.max(0, Math.min(2000, parseInt(String(v ?? '').replace(/[^0-9]/g, ''), 10) || 0));
  return n || fallback;
};

function slotOf(v) {
  return String(v ?? '').replace(/[^0-9]/g, '').slice(0, 20);
}

function deviceSize(spec, device, override = {}) {
  const base = spec.devices[device];
  if (!base) return null;
  const w = clampPx(override[`${device}_width`], base.width);
  const h = clampPx(override[`${device}_height`], base.height);
  return { width: w, height: h };
}

/**
 * 표준 슬롯 설정(JSON) → banners 테이블에 넣을 배너 스펙 배열.
 * config 예:
 * {
 *   home_mid_wide: { pc: '9563914538', mobile: '3266914169' },
 *   home_side: { pc: '5204857961' },
 *   article_mid: { pc: '6587532873', mobile: '3266914169' },
 *   article_bottom: { pc: '8228808252', mobile: '1974867426' },
 *   list_bottom_mobile: { mobile: '1974867426' },
 *   wing_pc: { left: '8102338250' }            // 선택
 * }
 * 각 기기 값에 pc_width/pc_height/mobile_width/mobile_height 로 표준 크기 범위 안에서 조정 가능.
 * 슬롯 ID 자리에 문자열 하나만 주면 그 슬롯의 기본 기기(PC 우선, 모바일 전용 슬롯은 모바일)로 배치한다.
 */
export function standardBannerSpecs(config = {}) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('slots 설정은 JSON 객체여야 합니다.');
  const specs = [];
  let order = 0;
  for (const spec of ADSENSE_STANDARD_SLOTS) {
    const raw = config[spec.key];
    if (raw == null || raw === '') continue;
    const val = typeof raw === 'string' || typeof raw === 'number' ? { [spec.devices.pc ? 'pc' : 'mobile']: String(raw) } : raw;
    if (!val || typeof val !== 'object') throw new Error(`${spec.key}: 슬롯 설정이 올바르지 않습니다.`);
    const entries = [];
    if (spec.key === 'wing_pc') {
      if (val.left) entries.push({ device: 'pc', slot: val.left, side: 'left', position: 'wing_left' });
      if (val.right) entries.push({ device: 'pc', slot: val.right, side: 'right', position: 'wing_right' });
      if (val.pc && !val.left && !val.right) entries.push({ device: 'pc', slot: val.pc, side: 'left', position: 'wing_left' });
    } else {
      if (val.pc) entries.push({ device: 'pc', slot: val.pc, position: spec.position });
      if (val.mobile) entries.push({ device: 'mobile', slot: val.mobile, position: spec.position });
    }
    for (const e of entries) {
      const slot = slotOf(e.slot);
      if (!SLOT_RE.test(slot)) throw new Error(`${spec.key}.${e.side || e.device}: AdSense 슬롯 ID(숫자 6~20자리)가 아닙니다.`);
      const size = deviceSize(spec, e.device, val);
      if (!size) throw new Error(`${spec.key}: ${e.device} 표준 크기가 없습니다.`);
      order += 1;
      const devLabel = e.side === 'left' ? '좌측' : e.side === 'right' ? '우측' : e.device === 'pc' ? 'PC' : '모바일';
      specs.push({
        key: spec.key, side: e.side || '',
        title: `${ADSENSE_STANDARD_TAG} ${spec.key} · ${devLabel} ${size.width}×${size.height}`,
        position: e.position, ad_type: 'adsense', ad_slot: slot,
        ad_width: size.width, ad_height: size.height, ad_format: '',
        device: e.device, media_type: 'image', image: '', link_url: '',
        active: val.active === false ? 0 : 1, sort: order,
      });
    }
  }
  return specs;
}

/**
 * 표준 배치를 banners 테이블에 자동 반영한다(멱등).
 *  · 제목이 `[온조 표준] …` 인 표준 배너만 만들거나 고친다 — 고객사가 따로 올린 일반 배너는 건드리지 않는다.
 *  · 지우지 않는다(삭제 없음). 같은 설정으로 다시 돌리면 그대로(unchanged).
 */
export function syncStandardAdsenseBanners(db, config = {}, opts = {}) {
  const specs = standardBannerSpecs(config);
  const dryRun = !!opts.dryRun;
  const now = opts.now || new Date().toISOString();
  const result = { ok: true, version: ADSENSE_STANDARD_VERSION, count: specs.length, created: [], updated: [], unchanged: [], specs };
  if (dryRun) return result;
  const find = db.prepare('SELECT * FROM banners WHERE title = ?');
  const ins = db.prepare('INSERT INTO banners (title, position, media_type, image, link_url, notice_body, notice_image, ad_type, ad_slot, ad_width, ad_height, ad_format, device, starts_at, ends_at, active, sort, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const upd = db.prepare('UPDATE banners SET position=?, media_type=?, ad_type=?, ad_slot=?, ad_width=?, ad_height=?, ad_format=?, device=?, starts_at=?, ends_at=?, active=?, sort=? WHERE id=?');
  for (const s of specs) {
    const ex = find.get(s.title);
    if (!ex) {
      const info = ins.run(s.title, s.position, s.media_type, s.image, s.link_url, '', '', s.ad_type, s.ad_slot, s.ad_width, s.ad_height, s.ad_format, s.device, null, null, s.active, s.sort, now);
      result.created.push({ id: Number(info.lastInsertRowid), ...s });
      continue;
    }
    const same = ex.position === s.position && ex.ad_type === s.ad_type && String(ex.ad_slot) === s.ad_slot
      && Number(ex.ad_width) === s.ad_width && Number(ex.ad_height) === s.ad_height
      && String(ex.ad_format || '') === s.ad_format && (ex.device || 'all') === s.device
      && Number(ex.active) === s.active && Number(ex.sort) === s.sort;
    if (same) { result.unchanged.push({ id: ex.id, ...s }); continue; }
    upd.run(s.position, s.media_type, s.ad_type, s.ad_slot, s.ad_width, s.ad_height, s.ad_format, s.device, null, null, s.active, s.sort, ex.id);
    result.updated.push({ id: ex.id, ...s });
  }
  return result;
}
