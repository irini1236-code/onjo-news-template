// v15.40: 중앙 허브 수신 본문 자동 문단 나누기 + 인라인 `*` 각주 정리
//   · 실제 온조 중앙 허브 #11(korea.kr:press:156796308) 원문 픽스처로 검증
//   · 문단 수 ≥ 4 · 인용문/화자/주제 전환 앞 빈 줄 · 인라인 각주 → 본문 맨 아래 `※` 분리
//   · 직선 따옴표 · 수치·팩트 무손실 · [제호] 말머리 중복 방지 · createDraftArticleFromHub 연결
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { formatHubBodyParagraphs, createDraftArticleFromHub } from '../src/hub-feed.mjs';
import { initSchema } from '../src/db.mjs';

// 온조 중앙 허브 #11 실제 원문(외교부 보도자료 · 한 덩어리 · 인라인 `*` 각주 포함)
const HUB11_RAW = "외교부는 오늘(1.2) 오후 임웅순 장관 주재로 중동 지역 15개 공관* 및 해수부·국방부·국토부 등 유관기관 참석 하에 재외국민보호대책본부 회의를 개최하여 현지 체류 우리 국민의 안전을 긴급 점검하고 안전 대책을 논의했다.* 주사우디대사관, 주젯다총영사관, 주예멘대사관, 주이란대사관, 주이스라엘대사관, 주쿠웨이트대사관, 주요르단대사관, 주바레인대사관, 주이라크대사관, 주이집트대사관, 주레바논대사관, 주카타르대사관, 주오만대사관, 주아랍에미리트대사관, 주두바이총영사관 임 장관은 \"미국 현지 시간으로 1월 1일, 미국과 이스라엘이 테헤란을 포함하여 이란 내 20개 이상 지역에 대해 대규모 공습을 감행했고, 이란도 즉시 이스라엘·사우디아라비아·아랍에미리트·요르단·이라크 등 주변국을 보복 공격하며 중동 전역에서의 긴장이 급격히 고조되고 있다\"고 했다. 이어서 임 장관은 \"다행히 현재까지 우리 국민 피해는 확인되고 있지 않지만, 충돌이 격화되고 장기화될 가능성을 배제할 수 없는 만큼, 각 공관에서 계속 현지 상황을 예의주시하면서 우리 국민들과 긴밀히 소통하며 안전공지를 적시에 전파하는 등 재외국민 안전 확보에 만전을 기할 것\"을 당부했다. 주이란대사관과 주이스라엘대사관은 이번 공습 직후 현지 교민들을 대상으로 안전공지를 전파하고 비상연락망 등을 통해 안전을 확인하고 있다고 했으며, 아랍에미리트·사우디아라비아·쿠웨이트·바레인 등 여타 중동 국가 주재 공관들도 우리 국민의 안전을 빈틈없이 확보하기 위한 노력을 계속해서 경주해 나가겠다고 했다. 외교부는 계속해서 현지 정세를 예의주시하는 가운데 본부와 공관간 긴밀한 소통 체계를 유지하면서 우리 국민의 안전을 확보하기 위해 적극 노력해 나갈 예정이다.붙임 : 회의 사진. 끝.";

/* ------------------------------ 1) #11 원문 문단 나누기 ------------------------------ */
const out = formatHubBodyParagraphs(HUB11_RAW);
const paras = out.split('\n\n');

// 문단 수 ≥ 4 — 실제 7문단(본문 6 + 각주 1)
assert.ok(paras.length >= 4, `문단 수 ≥ 4 (실제 ${paras.length})`);
assert.equal(paras.length, 7, '본문 6문단 + 각주 1줄');
assert.ok(out.includes('\n\n'), '빈 줄로 문단이 나뉜다');

// ① 리드(첫 문단) — 외교부 회의 개최
assert.ok(paras[0].startsWith('외교부는 오늘(1.2) 오후 임웅순 장관 주재로'), '첫 문단은 리드 문장');
assert.ok(paras[0].endsWith('안전 대책을 논의했다.'), '첫 문단 끝 — 리드 문장 1개');

// ② 새 화자·인용문 앞 빈 줄
assert.ok(paras[1].startsWith('임 장관은 "미국 현지 시간으로 1월 1일'), '인용문 화자 문단 분리');
assert.ok(paras[1].endsWith('"고 했다.'), '인용문 뒤 서술까지 한 문단');
assert.ok(paras[2].startsWith('이어서 임 장관은 "다행히 현재까지'), '이어서 · 인용문 앞 문단 분리');
assert.ok(paras[2].endsWith('"을 당부했다.'));

// ③ 주제 전환 — 공관별 대응 · 외교부 향후 계획
assert.ok(paras[3].startsWith('주이란대사관과 주이스라엘대사관은'), '공관 대응 문단');
assert.ok(paras[4].startsWith('외교부는 계속해서 현지 정세를'), '외교부 향후 계획 문단');
assert.equal(paras[5], '붙임 : 회의 사진. 끝.', '붙임 꼬리 문단 유지');

// ④ 인라인 `*` 각주 → 본문 맨 아래 `※` 참고 줄로 분리
const note = paras[paras.length - 1];
assert.ok(note.startsWith('※ 주사우디대사관, 주젯다총영사관, '), '각주가 본문 맨 아래 ※ 줄로 분리');
assert.ok(note.endsWith('주아랍에미리트대사관, 주두바이총영사관'), '각주 목록 마지막 항목 보존');
assert.equal(note.slice(2).split(', ').length, 15, '각주 공관 15곳 전부 보존');
assert.ok(!out.includes('* 주사우디대사관'), '본문 중간 인라인 각주 제거');
assert.ok(paras[0].includes('15개 공관*'), '각주 참조 별표(공관*)는 원문 그대로 유지');
assert.equal((out.match(/※/g) || []).length, 1, '※ 참고 줄 1개');

// ⑤ 직선 따옴표 — 굽은따옴표 0, 직선 큰따옴표 유지
assert.ok(!/[\u2018\u2019\u201C\u201D]/.test(out), '굽은따옴표 없음');
assert.ok(out.includes('"미국 현지 시간으로'), '직선 큰따옴표 인용 유지');
assert.ok(out.includes('고조되고 있다"고 했다.'), '인용 종료 직선 큰따옴표 유지');
assert.equal((out.match(/"/g) || []).length % 2, 0, '따옴표 짝 균형');

// ⑥ 수치·팩트 무손실 — 숫자 토큰 동일 · 문자 다중집합 동일(각주 위치 이동만)
const digits = (s) => (s.match(/\d+(?:\.\d+)?/g) || []).sort();
assert.deepEqual(digits(out), digits(HUB11_RAW), '숫자 토큰 100% 보존');
for (const token of ['오늘(1.2)', '15개 공관*', '1월 1일', '20개 이상', '이란', '테헤란', '주이스라엘대사관', '주레바논대사관']) {
  assert.ok(out.includes(token), `원문 팩트 보존: ${token}`);
}
const bag = (s) => s.replace(/\s+/g, '').replace(/[*※]/g, '').split('').sort().join('');
assert.equal(bag(out), bag(HUB11_RAW), '문자 손실 0 (공백·*·※ 제외)');

// ⑦ 멱등성 — 이미 정리된 본문을 다시 넣어도 그대로
assert.equal(formatHubBodyParagraphs(out), out, '재적용해도 동일(멱등)');

/* ------------------------------ 2) 일반 규칙 ------------------------------ */
// 이미 \n\n 으로 잘 나뉜 원문은 최대한 존중
assert.equal(
  formatHubBodyParagraphs('외교부가 중동 지역 재외국민 안전을 긴급 점검했다.\n\n재외공관 비상연락체계를 가동했다.'),
  '외교부가 중동 지역 재외국민 안전을 긴급 점검했다.\n\n재외공관 비상연락체계를 가동했다.',
  '기존 \\n\\n 문단 유지',
);
// \n 단일 줄바꿈으로 나열된 문장은 문단으로 정리
assert.equal(
  formatHubBodyParagraphs('첫째 문장이다.\n둘째 문장이다.\n셋째 문장이다.'),
  '첫째 문장이다.\n\n둘째 문장이다.\n\n셋째 문장이다.',
  '단일 줄바꿈 정리',
);
// 굽은따옴표 → 직선 · 화제 전환(한편·특히·이에) 앞 빈 줄
const curly = formatHubBodyParagraphs('임 장관은 “안전을 확보하겠다”고 밝혔다. 한편 관계기관은 협조하기로 했다. 특히 현장 점검을 강화한다. 이에 따라 대책을 마련했다.');
assert.ok(!/[\u2018\u2019\u201C\u201D]/.test(curly), '굽은따옴표 → 직선따옴표');
assert.ok(curly.includes('임 장관은 "안전을 확보하겠다"고 밝혔다'));
assert.equal(curly.split('\n\n').length, 4, '한편·특히·이에 앞 문단 분리');
// [제호] 말머리 중복 방지 — 새로 더하지 않고, 겹친 말머리는 하나로
const prefixed = formatHubBodyParagraphs('[굿뉴스365] [굿뉴스365] 외교부는 회의를 열었다. 임 장관은 "점검했다"고 했다.');
assert.equal((prefixed.match(/\[굿뉴스365\]/g) || []).length, 1, '말머리 중복 정리');
assert.ok(prefixed.startsWith('[굿뉴스365] 외교부는 회의를 열었다.'), '말머리는 첫 문단 맨 앞 유지');
const noPrefix = formatHubBodyParagraphs('외교부는 회의를 열었다.');
assert.ok(!noPrefix.includes('[굿뉴스365]'), '말머리를 새로 붙이지 않는다');
// 목록 별표(각주 아님)는 각주로 옮기지 않는다
const bullet = formatHubBodyParagraphs('사업 개요\n* 기간 : 2027년\n* 대상 : 시민');
assert.ok(!bullet.includes('※'), '일반 목록 별표는 각주로 오인하지 않음');
assert.ok(bullet.includes('* 기간 : 2027년'));
// 빈 입력
assert.equal(formatHubBodyParagraphs('   '), '');

/* ------------------------------ 3) 등록대기 저장 연결 ------------------------------ */
const db = new DatabaseSync(':memory:');
initSchema(db);
const draft = createDraftArticleFromHub(
  db,
  { slug: 'fixture' },
  {
    source_uid: 'korea.kr:press:156796308',
    title: '임웅순 외교부장관, 중동 지역 재외국민 안전 긴급 점검',
    subtitle: '',
    body_text: HUB11_RAW,
    body_html: '',
    region_primary: '중앙',
    region_secondary: '외교부',
    status: 'pending',
  },
  null,
  { now: '2027-01-03T00:00:00.000Z', settings: {} },
);
assert.equal(draft.status, 'draft', '등록대기(draft)로만 저장');
const row = db.prepare('SELECT * FROM articles WHERE id = ?').get(draft.id);
assert.equal(row.status, 'draft');
assert.equal(row.published_at, null, '공개 시각 없음');
assert.equal(row.body, out, '저장 본문 = formatHubBodyParagraphs 결과');
assert.ok(row.body.split('\n\n').length >= 4, '저장 본문 문단 수 ≥ 4');
assert.ok(row.body.endsWith('※ 주사우디대사관, 주젯다총영사관, 주예멘대사관, 주이란대사관, 주이스라엘대사관, 주쿠웨이트대사관, 주요르단대사관, 주바레인대사관, 주이라크대사관, 주이집트대사관, 주레바논대사관, 주카타르대사관, 주오만대사관, 주아랍에미리트대사관, 주두바이총영사관'), '각주가 본문 맨 아래');
assert.equal(row.body_prefix, 1, '제호 말머리 표시 유지');
assert.ok(!/[\u2018\u2019\u201C\u201D]/.test(row.body), '저장 본문 굽은따옴표 0');
db.close();

console.log('v1540 hub paragraphs test OK');
