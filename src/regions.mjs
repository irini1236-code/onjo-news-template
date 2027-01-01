// v14.61: 3곳 공통 — 기사 편집창 ‘지역 / 하위분류’ 표준 지역 분류.
//   지역 = 대한민국 17개 광역지자체(시·도), 하위분류 = 그 시·도에 속한 기초지자체(시·군·구).
//   기존 1·2차 카테고리(categories·category_id·secondary_category_id)와는 완전히 별개인 독립 분류로,
//   기사 테이블의 전용 TEXT 컬럼(articles.region_primary / articles.region_secondary)에 이름을 그대로 저장한다.
//   → 카테고리 트리·기존 기사·기존 secondary_category_id 값을 절대 건드리지 않는다.

export const REGIONS = [
  { name: '서울', children: ['종로구', '중구', '용산구', '성동구', '광진구', '동대문구', '중랑구', '성북구', '강북구', '도봉구', '노원구', '은평구', '서대문구', '마포구', '양천구', '강서구', '구로구', '금천구', '영등포구', '동작구', '관악구', '서초구', '강남구', '송파구', '강동구'] },
  { name: '부산', children: ['중구', '서구', '동구', '영도구', '부산진구', '동래구', '남구', '북구', '해운대구', '사하구', '금정구', '강서구', '연제구', '수영구', '사상구', '기장군'] },
  { name: '대구', children: ['중구', '동구', '서구', '남구', '북구', '수성구', '달서구', '달성군', '군위군'] },
  { name: '인천', children: ['중구', '동구', '미추홀구', '연수구', '남동구', '부평구', '계양구', '서구', '강화군', '옹진군'] },
  { name: '광주', children: ['동구', '서구', '남구', '북구', '광산구'] },
  { name: '대전', children: ['동구', '중구', '서구', '유성구', '대덕구'] },
  { name: '울산', children: ['중구', '남구', '동구', '북구', '울주군'] },
  { name: '세종', children: ['세종시'] },
  { name: '경기', children: ['수원시', '성남시', '의정부시', '안양시', '부천시', '광명시', '평택시', '동두천시', '안산시', '고양시', '과천시', '구리시', '남양주시', '오산시', '시흥시', '군포시', '의왕시', '하남시', '용인시', '파주시', '이천시', '안성시', '김포시', '화성시', '광주시', '양주시', '포천시', '여주시', '연천군', '가평군', '양평군'] },
  { name: '강원', children: ['춘천시', '원주시', '강릉시', '동해시', '태백시', '속초시', '삼척시', '홍천군', '횡성군', '영월군', '평창군', '정선군', '철원군', '화천군', '양구군', '인제군', '고성군', '양양군'] },
  { name: '충북', children: ['청주시', '충주시', '제천시', '보은군', '옥천군', '영동군', '증평군', '진천군', '괴산군', '음성군', '단양군'] },
  { name: '충남', children: ['천안시', '공주시', '보령시', '아산시', '서산시', '논산시', '계룡시', '당진시', '금산군', '부여군', '서천군', '청양군', '홍성군', '예산군', '태안군'] },
  { name: '전북', children: ['전주시', '군산시', '익산시', '정읍시', '남원시', '김제시', '완주군', '진안군', '무주군', '장수군', '임실군', '순창군', '고창군', '부안군'] },
  { name: '전남', children: ['목포시', '여수시', '순천시', '나주시', '광양시', '담양군', '곡성군', '구례군', '고흥군', '보성군', '화순군', '장흥군', '강진군', '해남군', '영암군', '무안군', '함평군', '영광군', '장성군', '완도군', '진도군', '신안군'] },
  { name: '경북', children: ['포항시', '경주시', '김천시', '안동시', '구미시', '영주시', '영천시', '상주시', '문경시', '경산시', '의성군', '청송군', '영양군', '영덕군', '청도군', '고령군', '성주군', '칠곡군', '예천군', '봉화군', '울진군', '울릉군'] },
  { name: '경남', children: ['창원시', '진주시', '통영시', '사천시', '김해시', '밀양시', '거제시', '양산시', '의령군', '함안군', '창녕군', '고성군', '남해군', '하동군', '산청군', '함양군', '거창군', '합천군'] },
  { name: '제주', children: ['제주시', '서귀포시'] },
];

export const REGION_NAMES = REGIONS.map((r) => r.name);

/** 이름으로 광역지자체(시·도) 하나를 찾는다. 없으면 null. */
export function findRegion(name) {
  const key = String(name ?? '').trim();
  return REGIONS.find((r) => r.name === key) || null;
}

/** 선택한 시·도의 기초지자체(시·군·구) 이름 목록. 없으면 빈 배열. */
export function regionChildren(name) {
  const region = findRegion(name);
  return region ? region.children.slice() : [];
}

/** 저장 전 검증 — 시·도가 있으면 실제 시·도여야 하고, 하위분류가 있으면 그 시·도의 시·군·구여야 한다. */
export function validateRegion(primary, secondary) {
  const p = String(primary ?? '').trim();
  const s = String(secondary ?? '').trim();
  if (!p) {
    if (s) return { ok: false, error: '지역을 먼저 선택해 주세요.' };
    return { ok: true, regionPrimary: '', regionSecondary: '' };
  }
  const region = findRegion(p);
  if (!region) return { ok: false, error: '지역 분류를 확인해 주세요.' };
  if (s && !region.children.includes(s)) return { ok: false, error: '지역 하위분류를 확인해 주세요.' };
  return { ok: true, regionPrimary: region.name, regionSecondary: s };
}

/* ---------------------------------- v14.91: 지역 → 지역 카테고리 자동 연동 ---------------------------------- */
//  · 기사에 ‘지역 / 하위분류’가 저장·일괄변경되면, 같은 이름의 지역 카테고리(예: 지역 보도자료 › 세종시)가
//    있을 때 그 카테고리 id 를 기존 2차 카테고리 칸(articles.secondary_category_id)에 자동으로 맞춰 준다.
//    → 목록 조회(category_id OR secondary_category_id, idx_articles_secondary_category 인덱스)가 그대로라
//      28만 건에서도 추가 스캔·성능 저하가 전혀 없다(새 쿼리·컬럼 인덱스 불필요).
//  · 지역과 무관한 기존 2차 카테고리 값(이슈픽·오피니언 하위 등)은 절대 덮어쓰지 않는다.

const REGION_CHILD_NAMES = REGIONS.flatMap((r) => r.children);
const REGION_NAME_SET = new Set([...REGION_NAMES, ...REGION_CHILD_NAMES]);

/** 표준 지역 이름(17개 시·도 또는 그 하위 시·군·구)인지. */
export function isRegionName(name) {
  return REGION_NAME_SET.has(String(name ?? '').trim());
}

/** 카테고리 이름이 지역 이름에 대응하는지 — 정확 일치(세종시=세종시) + 시·도 공식 명칭만 허용(대전→대전시, 충남→충남도). */
export function regionNameMatchesCategory(regionName, categoryName) {
  const r = String(regionName ?? '').trim();
  const c = String(categoryName ?? '').trim();
  if (!r || !c) return false;
  if (r === c) return isRegionName(r);
  if (!REGION_NAMES.includes(r)) return false; // ‘천안’→‘천안시’ 같은 임의 추측 금지
  return c === r + '시' || c === r + '도';
}

/** 카테고리 이름이 지역 카테고리(지역 이름 또는 시·도 공식 명칭)인지. */
export function isRegionCategoryName(name) {
  const c = String(name ?? '').trim();
  if (!c) return false;
  if (isRegionName(c)) return true;
  return REGION_NAMES.some((r) => c === r + '시' || c === r + '도');
}

/**
 * 지역 값(하위분류 우선 → 시·도)과 정확히 맞는 지역 카테고리 id 를 찾는다. 없으면 null.
 * 같은 이름의 카테고리가 여럿이면 ‘지역’ 상위(local 등) 아래의 자식 → 먼저 만든 순.
 */
export function findRegionCategoryId(categories, primary, secondary) {
  const list = Array.isArray(categories) ? categories : [];
  if (!list.length) return null;
  const byId = new Map(list.map((c) => [Number(c.id), c]));
  const tries = [String(secondary ?? '').trim(), String(primary ?? '').trim()].filter(Boolean);
  const rank = (c) => {
    const p = c.parent_id != null ? byId.get(Number(c.parent_id)) : null;
    if (p && /지역|local/i.test(String(p.slug || '') + ' ' + String(p.name || ''))) return 0;
    return c.parent_id != null ? 1 : 2;
  };
  for (const regionName of tries) {
    const hits = list.filter((c) => c && regionNameMatchesCategory(regionName, c.name));
    if (!hits.length) continue;
    hits.sort((a, b) => rank(a) - rank(b) || (Number(a.sort) || 0) - (Number(b.sort) || 0) || Number(a.id) - Number(b.id));
    return Number(hits[0].id);
  }
  return null;
}

/** 카테고리 id 가 지역 카테고리인지. */
export function isRegionCategory(categories, id) {
  if (id == null || id === '') return false;
  const c = (Array.isArray(categories) ? categories : []).find((x) => x && Number(x.id) === Number(id));
  return !!c && isRegionCategoryName(c.name);
}

/**
 * 기사 저장 시 secondary_category_id 로 쓸 값.
 *  · 지역과 맞는 지역 카테고리가 있으면 → 비어 있거나 ‘지역 카테고리’였던 값만 교체(지역 변경 따라 이동).
 *  · 일반 2차 카테고리가 이미 들어 있으면 그대로 보존.
 *  · 맞는 지역 카테고리가 없으면: 이전 지역 값으로 자동 동기화됐던 값이 지역 변경으로 더 이상 맞지 않을 때만 비운다.
 */
export function resolveRegionSecondaryCategory(categories, { regionPrimary = '', regionSecondary = '', currentSecondaryId = null, prevRegionPrimary = '', prevRegionSecondary = '' } = {}) {
  const cur = currentSecondaryId == null || currentSecondaryId === '' ? null : Number(currentSecondaryId);
  const target = findRegionCategoryId(categories, regionPrimary, regionSecondary);
  if (target != null) {
    if (cur == null || cur === target || isRegionCategory(categories, cur)) return target;
    return cur;
  }
  const changed = String(prevRegionPrimary || '') !== String(regionPrimary || '') || String(prevRegionSecondary || '') !== String(regionSecondary || '');
  if (cur != null && changed && isRegionCategory(categories, cur)) {
    const prevTarget = findRegionCategoryId(categories, prevRegionPrimary, prevRegionSecondary);
    if (prevTarget != null && Number(prevTarget) === cur) return null;
  }
  return cur;
}

