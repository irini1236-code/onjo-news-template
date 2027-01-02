// v15.33: 온조 기사방(중앙 허브) 3축 분류 — 고객사 ‘기사 자동 수신 설정’ 매핑용 상수(허브와 같은 이름)
//   · 기관 유형 5종 — '상·중·하' 표현 금지
//   · 분야 보조 태그 9종
//   · 지역 19개(중앙 + 18개 시·도, 전남광주 포함) — 허브의 기사 지역 분류와 1:1

export const HUB_ORG_TYPES = ['정부·지자체', '의회', '교육', '공공·산하기관', '기업·민간'];
export const HUB_ORG_TYPE_SET = new Set(HUB_ORG_TYPES);

export const HUB_TOPIC_TAGS = ['정치', '사회', '경제', '부동산', 'IT·과학', '교육', '문화·관광', '스포츠', '복지'];
export const HUB_TOPIC_TAG_SET = new Set(HUB_TOPIC_TAGS);

export const HUB_REGIONS = [
  '중앙',
  '서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종',
  '경기', '강원', '충북', '충남', '전북', '전남', '전남광주', '경북', '경남', '제주',
];
export const HUB_REGION_SET = new Set(HUB_REGIONS);

function str(v) {
  return v === undefined || v === null ? '' : String(v).trim();
}

export function normalizeHubOrgTypes(list) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : [list]) {
    const v = str(raw);
    if (HUB_ORG_TYPE_SET.has(v) && !out.includes(v)) out.push(v);
  }
  return out;
}

export function normalizeHubTopicTags(list) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : [list]) {
    const v = str(raw);
    if (HUB_TOPIC_TAG_SET.has(v) && !out.includes(v)) out.push(v);
  }
  return out;
}

export function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  const s = str(raw);
  if (!s) return [];
  try {
    const parsed = JSON.parse(s);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** 규칙 한 줄 요약 — 목록·미리보기(dry-run)에 그대로 보여 준다. */
export function describeSubscriptionRule(rule = {}, { categoryName = '', reporterName = '' } = {}) {
  const region = str(rule.region_primary);
  const secondary = str(rule.region_secondary);
  const orgTypes = normalizeHubOrgTypes(parseJsonArray(rule.org_types));
  const topics = normalizeHubTopicTags(parseJsonArray(rule.topic_tags));
  const left = [
    region ? (secondary ? `${region} · ${secondary}` : region) : (secondary ? secondary : '전 지역'),
    orgTypes.length ? orgTypes.join(' · ') : '전체 기관 유형',
    topics.length ? topics.join(' · ') : '전체 분야',
    Number(rule.include_subsidiary) === 0 ? '산하기관 제외' : '산하기관 포함',
  ];
  const right = [categoryName || '카테고리 미지정', reporterName || '담당 기자 미지정'];
  return left.join(' / ') + ' → ' + right.join(' · ');
}
