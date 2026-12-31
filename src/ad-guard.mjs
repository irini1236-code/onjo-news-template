// v14.87: 구글 애드센스(AdSense) 수익광고 배너 삭제 보호 잠금
//  · 배너 제목·코드(embed_code / html / script)·메모 등에 adsense · adsbygoogle · ca-pub- (대소문자 무시)
//    중 하나라도 들어 있거나, 배너 종류가 AdSense 수동 단위(ad_type='adsense')이면 '수익광고 보호 대상'이다.
//  · 보호 대상은 삭제가 잠긴다 — 관리자 화면 삭제 버튼 disabled(🔒 수익광고 보호 배지) + 서버 409 adsense_protected.
//  · 게재 ON/OFF(미사용 / 사용 전환)와 수정 저장은 그대로 허용한다(필요할 땐 안전하게 끌 수 있게).

export const ADSENSE_PROTECTED_CODE = 'adsense_protected';
export const ADSENSE_LOCK_BADGE = '🔒 수익광고 보호';
export const ADSENSE_DELETE_LOCK_TITLE = "구글 애드센스 수익 광고는 실수 방지를 위해 삭제가 잠겨 있습니다. 일시 중단은 '미사용'으로 전환하세요.";
export const ADSENSE_DELETE_BLOCK_MESSAGE = "구글 애드센스 수익 광고는 실수로 지워지지 않도록 삭제가 잠겨 있습니다. 일시 중단하려면 '미사용'으로 전환하세요. (수정은 그대로 가능합니다.)";

// 대소문자 무시 — 소문자로 비교한다.
const PROTECT_TOKENS = ['adsense', 'adsbygoogle', 'ca-pub-', 'googlesyndication', '애드센스'];
// 제목 · 코드 · 메모 등 사람이 쓰는 글자 필드. (링크 URL·이미지 경로처럼 우연히 단어가 들어갈 수 있는 값은 보지 않는다)
const PROTECT_FIELDS = ['title', 'embed_code', 'code', 'html', 'script', 'memo', 'note', 'description', 'subtitle', 'ad_code', 'ad_unit'];

/**
 * 구글 애드센스 수익광고 보호 대상인지 판별한다.
 * @param {object|null|undefined} banner banners 테이블 행(또는 같은 모양 객체)
 * @returns {boolean}
 */
export function isProtectedAdBanner(banner) {
  if (!banner || typeof banner !== 'object') return false;
  if (String(banner.ad_type || '').trim().toLowerCase() === 'adsense') return true;
  for (const key of PROTECT_FIELDS) {
    const v = banner[key];
    if (v == null) continue;
    const s = String(v).toLowerCase();
    if (!s) continue;
    for (const t of PROTECT_TOKENS) {
      if (s.includes(t)) return true;
    }
  }
  return false;
}

/** 서버가 409 로 돌려주는 표준 본문 — error/code 모두 adsense_protected */
export function adsenseProtectedPayload(message = ADSENSE_DELETE_BLOCK_MESSAGE) {
  return { ok: false, error: ADSENSE_PROTECTED_CODE, code: ADSENSE_PROTECTED_CODE, message };
}
