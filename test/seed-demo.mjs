#!/usr/bin/env node
// Demo content seeder — registers sample press articles, photo/video/opinion content and
// banners through the Onjo REST API (/api/onjo/...) exactly like 온조 데스크·온조 배너 would.
//
//   node test/seed-demo.mjs --instance data/tenants/onjodaily/instance.json \
//        --assets examples/demo-assets --base http://localhost:3100

import fs from 'node:fs';
import path from 'node:path';

function arg(name, def = '') {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

const ROOT = path.resolve(import.meta.dirname, '..');
const instancePath = path.resolve(process.cwd(), arg('instance', path.join(ROOT, 'data/tenants/onjodaily/instance.json')));
const assetsDir = path.resolve(process.cwd(), arg('assets', path.join(ROOT, 'examples/demo-assets')));
const base = arg('base', 'http://127.0.0.1:3100').replace(/\/+$/, '');
const instance = JSON.parse(fs.readFileSync(instancePath, 'utf8'));
const API_KEY = instance.apiKey;

function dataUrl(file) {
  const buf = fs.readFileSync(path.join(assetsDir, file));
  const ext = path.extname(file).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : (ext === '.gif' ? 'image/gif' : (ext === '.mp4' ? 'video/mp4' : 'image/jpeg'));
  return `data:${mime};base64,${buf.toString('base64')}`;
}

async function api(method, urlPath, body) {
  const res = await fetch(`${base}${urlPath}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-API-Key': API_KEY },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 300) }; }
  if (!res.ok) throw new Error(`${method} ${urlPath} → ${res.status} ${text.slice(0, 400)}`);
  return json;
}

function hoursFromNow(h) {
  const d = new Date(Date.now() + h * 3600 * 1000 + 9 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** KST timestamp `minAgo` minutes before now, as "YYYY-MM-DD HH:mm" (Asia/Seoul). */
function kstFromNow(minAgo) {
  const d = new Date(Date.now() - minAgo * 60000 + 9 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
const PRESS_MIN_AGO = [12, 28, 45, 62, 80];
const EXTRA_MIN_AGO = [105, 130, 170, 210, 250, 300, 360, 420];

const PRESS = [
  {
    ext: 'demo-press-01',
    title: '세종시의회, 내년도 예산안 1조 2천억 원 편성…복지·교통 집중',
    subtitle: '행정수도 완성 사업·광역교통 확충에 재정 투입…예결위 심사 돌입',
    category: 'politics', reporter: '김도윤 기자', reporter_email: 'doyun@onjodaily.kr',
    is_top: true,
    ai_summary: '세종시의회가 내년도 예산안 1조 2천억 원을 편성해 복지·교통·행정수도에 집중한다.',
    image: 'a1_council.jpg', image_caption: '세종시의회 청사 전경', image_credit: '세종시의회',
    body: [
      '세종시의회는 26일 내년도 세종시 예산안을 1조 2천억 원 규모로 편성해 예산결산특별위원회 심사에 들어갔다고 밝혔다.',
      '이번 예산안은 생활밀착형 복지와 대중교통 확충, 행정수도 완성 사업에 중점을 뒀다. 돌봄·교육 분야 예산은 올해보다 8.5% 늘었고, 광역버스 노선 확충과 환승센터 조성, 자전거 도로 정비 사업비도 새로 반영됐다.',
      '시의회는 예산 심사 과정에서 불요불급한 사업을 걸러내고, 시민 체감도가 높은 사업에 재원을 집중하겠다는 방침이다. 또 상임위원회별로 사업의 타당성과 집행률을 꼼꼼히 따져 묻겠다고 예고했다.',
      '예결위는 내달 10일까지 예산안을 심사한 뒤 본회의에서 최종 의결할 예정이다. 시의회 관계자는 “시민의 세금이 꼭 필요한 곳에 쓰이도록 꼼꼼히 살피겠다”고 말했다.',
    ].join('\n\n'),
  },
  {
    ext: 'demo-press-02',
    title: '행복청, 신도시 6-3생활권 공공주택 3천 호 공급 본격화',
    subtitle: '2027년 첫 착공 목표…신혼부부·청년 특별공급 비중 확대',
    category: 'politics', reporter: '이서연 기자', reporter_email: 'seoyeon@onjodaily.kr',
    is_top: true,
    is_breaking: true,
    ai_summary: '행복청이 신도시 6-3생활권에 신혼부부·청년 중심 공공주택 3천 호를 본격 공급한다.',
    image: 'a2_housing.jpg', image_caption: '행복청이 공공주택 공급을 본격화한다', image_credit: '행복청',
    body: [
      '행정중심복합도시건설청은 26일 신도시 6-3생활권에 공공주택 3천 호를 공급하는 사업을 본격 추진한다고 밝혔다.',
      '이번 사업은 청년과 신혼부부, 고령자를 위한 맞춤형 주택을 중심으로 구성된다. 전체 공급 물량의 40% 이상을 신혼부부·청년 특별공급으로 배정하고, 생활권 안에 초등학교와 공원, 상가를 함께 조성해 정주 여건을 높인다는 계획이다.',
      '행복청은 내년 상반기 중 설계 공모를 마치고 2027년 첫 착공을 목표로 사업을 이어갈 방침이다. 생활권별 주민 설명회도 열어 의견을 수렴한다.',
      '행복청 관계자는 “일자리와 주거가 가까운 생활권을 만들겠다”며 “공급 일정과 신청 자격은 확정되는 대로 홈페이지를 통해 안내하겠다”고 말했다.',
    ].join('\n\n'),
  },
  {
    ext: 'demo-press-03',
    title: '세종시 소상공인 특례보증 678억 원 지원…최대 5천만 원',
    subtitle: '고금리·경기 침체 이중고 겪는 소상공인에 금융 숨통…상반기 접수 시작',
    category: 'economy', reporter: '박지훈 기자', reporter_email: 'jihoon@onjodaily.kr',
    is_top: true,
    ai_summary: '세종시가 소상공인 특례보증을 678억 원으로 확대해 업체당 최대 5천만 원을 지원한다.',
    image: 'a3_market.jpg', image_caption: '지역 상권 거리', image_credit: '세종시',
    body: [
      '세종시는 26일 지역 소상공인의 자금난 해소를 위해 내년도 특례보증 규모를 678억 원으로 확대한다고 밝혔다.',
      '특례보증은 신용도가 낮거나 담보가 부족한 소상공인이 은행 대출을 받을 수 있도록 시가 보증을 서주는 제도다. 업체당 최대 5천만 원까지 지원하며, 대출 금리와 보증료 일부도 시가 부담한다.',
      '지원 대상은 세종시에 사업장을 둔 소상공인과 자영업자다. 내년 상반기부터 온라인 신청 창구를 열고, 현장 방문이 어려운 고령 상인을 위한 전담 창구도 함께 운영한다.',
      '시 관계자는 “매출 감소와 인건비 상승으로 어려움을 겪는 소상공인이 많다”며 “신청 절차를 간소화해 실제 자금이 빠르게 공급되도록 하겠다”고 말했다.',
    ].join('\n\n'),
  },
  {
    ext: 'demo-press-04',
    title: '세종시, 겨울철 도로 제설 대책 가동…제설 차량 42대 투입',
    subtitle: '취약 구간 24시간 모니터링…강설 시 단계별 대응 체계 운영',
    category: 'society', reporter: '김도윤 기자', reporter_email: 'doyun@onjodaily.kr',
    is_top: true,
    image: 'a4_snow.jpg', image_caption: '제설 작업이 이뤄지는 도로 구간', image_credit: '세종시',
    body: [
      '세종시는 26일 겨울철 안전한 도로 환경 조성을 위해 제설 대책을 본격 가동한다고 밝혔다.',
      '시는 제설 차량 42대와 제설 인력 180여 명을 투입해 주요 간선도로와 교량, 고갯길 등 취약 구간을 집중 관리한다. 강설량과 도로 상황에 따라 3단계로 나눠 대응 체계를 운영하고, 도로 열선과 제설 자재도 미리 비치했다.',
      '시민 불편을 줄이기 위해 도로 상황을 실시간으로 확인할 수 있는 안내 창구도 운영한다. 눈이 많이 내릴 경우 대중교통 우선 소통 구간을 지정해 버스 운행을 지원한다.',
      '시 관계자는 “빙판길 사고가 나지 않도록 제설 작업에 만전을 기하겠다”며 “야간과 새벽 시간대 취약 구간 점검을 강화하겠다”고 말했다.',
    ].join('\n\n'),
  },
  {
    ext: 'demo-press-05',
    title: '세종호수공원 겨울빛 축제 내년 1월 개막…미디어아트 선보여',
    subtitle: '9일부터 2월 1일까지 24일간…빛 조형·야간 산책 프로그램 운영',
    category: 'culture', reporter: '이서연 기자', reporter_email: 'seoyeon@onjodaily.kr',
    image: 'a5_park.jpg', image_caption: '세종호수공원 산책로', image_credit: '세종시',
    body: [
      '세종호수공원 일원에서 내년 1월 9일부터 2월 1일까지 24일간 ‘겨울빛 축제’가 열린다.',
      '축제는 호수 수변과 산책로를 따라 빛 조형물과 미디어아트를 설치하는 방식으로 진행된다. 방문객은 저녁 6시부터 밤 10시까지 야간 산책 코스를 걸으며 빛과 음악이 어우러진 연출을 감상할 수 있다.',
      '행사장에는 지역 예술가와 시민이 함께 참여한 참여형 작품도 전시된다. 주말에는 어린이를 위한 체험 프로그램과 소규모 공연이 마련된다.',
      '주최 측은 안전한 관람을 위해 구역별 동선을 나누고, 혼잡한 시간대에는 입장 인원을 조절할 방침이다. 관람료는 무료다.',
    ].join('\n\n'),
  },
];

const EXTRA = [
  {
    ext: 'demo-photo-01', title: '[포토] 밤이 깊은 도심, 불빛으로 물든 빌딩숲', subtitle: '늦은 밤까지 불이 꺼지지 않는 도심의 풍경',
    category: 'local', article_type: 'photo', reporter: '온조데일리 포토팀',
    image: 'p1_night.jpg', image_caption: '밤이 깊은 도심의 빌딩 불빛', image_credit: '온조데일리',
    body: '깊은 밤에도 도심의 빌딩에는 불빛이 하나둘 남아 있었다.\n\n퇴근길 시민들과 늦은 시간까지 불을 밝힌 사무실 창문이 어우러져 도시의 또 다른 얼굴을 만들었다.',
  },
  {
    ext: 'demo-photo-02', title: '[포토] 저녁노을 물든 도심 스카이라인', subtitle: '붉게 물든 하늘 아래 펼쳐진 도시의 윤곽',
    category: 'local', article_type: 'photo', reporter: '온조데일리 포토팀',
    image: 'p2_skyline.jpg', image_caption: '저녁노을이 내려앉은 도심 스카이라인', image_credit: '온조데일리',
    body: '해 질 녘 도심의 하늘이 붉게 물들었다.\n\n높고 낮은 건물 사이로 마지막 햇빛이 스며들며 하루의 끝을 알렸다.',
  },
  {
    ext: 'demo-shorts-01', title: '[쇼츠] 30초로 보는 세종호수공원 겨울빛 축제 미리보기', subtitle: '1월 9일 개막…미리 만난 빛 조형과 야간 산책 코스',
    category: 'culture', article_type: 'video', video_orientation: 'shorts', reporter: '온조데일리 영상팀',
    image: 's1_festival.jpg', image_caption: '겨울빛 축제가 열리는 호수공원 일원', image_credit: '세종시', video: 'short_festival.mp4',
    body: '내년 1월 9일 개막하는 세종호수공원 겨울빛 축제를 미리 영상으로 담았다.\n\n축제는 2월 1일까지 이어지며, 저녁 6시부터 밤 10시까지 관람할 수 있다.',
  },
  {
    ext: 'demo-shorts-02', title: '[쇼츠] 눈 덮인 산과 도시, 겨울 풍경 한눈에', subtitle: '하얗게 물든 겨울 풍경을 짧게 담았습니다',
    category: 'society', article_type: 'video', video_orientation: 'shorts', reporter: '온조데일리 영상팀',
    image: 's2_winter.jpg', image_caption: '눈 덮인 겨울 산세', image_credit: '온조데일리', video: 'short_winter.mp4',
    body: '한파가 이어지며 곳곳이 하얗게 물들었다.\n\n짧은 영상으로 겨울 풍경을 전한다.',
  },
  {
    ext: 'demo-shorts-03', title: '[쇼츠] 소상공인 특례보증, 신청 전 3가지 체크포인트', subtitle: '대상·한도·금리, 신청 전에 이것만 확인하세요',
    category: 'economy', article_type: 'video', video_orientation: 'shorts', reporter: '온조데일리 영상팀',
    image: 's3_tip.jpg', image_caption: '특례보증 신청 안내', image_credit: '세종시', video: 'short_tip.mp4',
    body: '세종시가 내년 소상공인 특례보증 규모를 678억 원으로 확대했다.\n\n신청 전 확인해야 할 대상과 한도, 금리 기준을 영상으로 정리했다.',
  },
  {
    ext: 'demo-video-01', title: '[영상] 세종시의회 예산 심의 현장을 가다', subtitle: '1조 2천억 원 예산안, 어디에 쓰이나',
    category: 'politics', article_type: 'video', video_orientation: 'wide', reporter: '온조데일리 영상팀',
    image: 'v_wide.jpg', image_caption: '세종시의회 청사 내부', image_credit: '온조데일리', video: 'wide_council.mp4',
    body: '세종시의회가 내년도 예산안 심사에 들어갔다.\n\n현장의 분위기와 주요 쟁점을 영상으로 담았다.',
  },
  {
    ext: 'demo-opinion-01', title: '[칼럼] 행정수도의 다음 단계는 ‘사람의 도시’다', subtitle: '기반 시설을 넘어 정주 여건과 공동체를 돌봐야',
    category: 'opinion', reporter: '김도윤 논설위원', reporter_email: 'doyun@onjodaily.kr',
    body: [
      '행정수도 세종이 출범한 지 어느덧 14년이 흘렀다. 처음에는 기관 이전과 도시 기반 시설에 관심이 쏠렸다면, 이제는 이곳에서 살아가는 사람들의 이야기가 더 중요해졌다.',
      '인구가 늘고 아이들이 자라면서 학교와 돌봄, 문화 시설에 대한 요구도 커졌다. 도시의 완성도는 결국 얼마나 살기 좋은 곳인가로 판가름 난다.',
      '정책의 우선순위도 바뀌어야 한다. 대규모 공사만큼이나 생활 속 작은 불편을 해결하는 일에 예산과 관심을 쏟아야 한다. 버스 한 번 더 다니고, 산책로 하나 더 정비하는 일이 시민에게는 더 크게 와닿는다.',
      '행정수도의 다음 단계는 ‘사람의 도시’다. 시설의 양적 성장을 넘어, 사람이 머물고 싶은 도시를 만드는 데 지혜를 모아야 할 때다.',
    ].join('\n\n'),
  },
  {
    ext: 'demo-opinion-02', title: '[기고] 지역 언론의 위기는 곧 지역 민주주의의 위기', subtitle: '지역을 제대로 들여다보는 보도가 왜 필요한가',
    category: 'opinion', reporter: '이서연 필진', reporter_email: 'seoyeon@onjodaily.kr',
    body: [
      '지역 언론을 둘러싼 환경은 갈수록 어려워지고 있다. 광고는 줄고, 독자는 온라인으로 옮겨갔지만 그 흐름을 받아들일 준비가 충분하지 못했다.',
      '그러나 지역 언론이 해야 할 일은 분명하다. 시의회가 예산을 어떻게 쓰는지, 기관이 내놓은 정책이 현장에서 어떻게 작동하는지 꾸준히 들여다보는 것이다.',
      '지역의 문제는 전국적인 뉴스가 되기 전에는 잘 보이지 않는다. 그 공백을 메우는 것이 지역 언론의 몫이다. 누군가는 지역의 크고 작은 일을 기록해야 한다.',
      '독자의 제보와 지지가 그 출발점이다. 지역 언론이 살아야 지역의 민주주의도 건강하게 유지된다.',
    ].join('\n\n'),
  },
];

const EMBARGO = {
  ext: 'demo-embargo-01',
  title: '세종시, 내년 상반기 청년 주거지원 대책 발표 예정',
  subtitle: '청년 1인 가구 대상 월세 보조·보증금 지원 확대…내달 5일 발표회',
  category: 'local', reporter: '김도윤 기자', reporter_email: 'doyun@onjodaily.kr',
  status: 'embargo', embargo_at: hoursFromNow(2),
  body: [
    '세종시가 내년 상반기 청년 주거지원 대책을 발표할 예정이다.',
    '이번 대책에는 청년 1인 가구를 위한 월세 보조와 보증금 지원 확대 방안이 담길 것으로 알려졌다.',
    '시는 내달 5일 청년 주거지원 설명회를 열고 세부 내용을 공개할 계획이다.',
  ].join('\n\n'),
};

// 타입 A 3단 헤드라인 오른쪽 ‘정치’ 섹션 최신 목록용 기사 5건 (발행 시각 118~270분 전).
const POLITICS = [
  {
    ext: 'demo-pol-01', title: '세종시의회, 상임위별 내년도 주요 업무계획 보고 청취', subtitle: '예산안 심사 앞두고 부서별 현안 점검…정책 대안 제시',
    reporter: '김도윤 기자', reporter_email: 'doyun@onjodaily.kr',
    image: 'pol1_session.jpg', image_caption: '세종시의회 본회의장 내부', image_credit: '세종시의회',
    body: ['세종시의회는 26일 상임위원회별로 내년도 주요 업무계획 보고를 받았다.', '각 상임위는 예산안 심사를 앞두고 부서별 핵심 사업의 추진 상황과 문제점을 점검하고 정책 대안을 주문했다.', '시의회는 다음 달 예산결산특별위원회 심사를 거쳐 내년도 사업 계획을 최종 확정할 예정이다.'].join('\n\n'),
  },
  {
    ext: 'demo-pol-02', title: '행복청, 국회에 세종 행정수도 완성 로드맵 보고', subtitle: '5개 중앙행정기관 이전 협의 진전…내년 상반기 구체화',
    reporter: '이서연 기자', reporter_email: 'seoyeon@onjodaily.kr',
    image: 'pol2_roadmap.jpg', image_caption: '행정수도 세종의 도심 전경', image_credit: '행복청',
    body: ['행정중심복합도시건설청은 26일 국회 관련 상임위원회에 세종 행정수도 완성 로드맵을 보고했다.', '보고안에는 국회 세종의사당과 5개 중앙행정기관의 단계적 이전 방안, 정주 여건 보완 대책이 담겼다.', '행복청은 내년 상반기까지 관계 기관 협의를 마무리하고 세부 실행 계획을 마련할 계획이다.'].join('\n\n'),
  },
  {
    ext: 'demo-pol-03', title: '충남도의회, 내년도 예산안 심의 본격 착수', subtitle: '3조 원 규모 예산안…복지·교통·재난안전 분야 집중',
    reporter: '박지훈 기자', reporter_email: 'jihoon@onjodaily.kr',
    image: 'pol3_budget.jpg', image_caption: '충남도의회 청사 전경', image_credit: '충남도의회',
    body: ['충남도의회는 26일 내년도 충남도 예산안에 대한 예산결산위원회 심사에 들어갔다.', '도의회는 복지와 대중교통, 재난안전 분야의 사업 타당성과 집행률을 집중적으로 따져 묻겠다는 방침이다.', '예산안은 다음 달 본회의 의결을 거쳐 확정된다.'].join('\n\n'),
  },
  {
    ext: 'demo-pol-04', title: '세종시장, 시민과의 대화서 청년 주거·돌봄 대책 약속', subtitle: '상반기 청년 주거지원 대책 발표 예고…현장 의견 수렴',
    reporter: '김도윤 기자', reporter_email: 'doyun@onjodaily.kr',
    image: 'pol4_talk.jpg', image_caption: '시민과의 대화가 열린 거리 풍경', image_credit: '세종시',
    body: ['세종시장은 26일 시청 대강당에서 열린 시민과의 대화에서 청년 주거와 돌봄 대책을 약속했다.', '시는 내년 상반기 청년 1인 가구를 위한 주거지원 대책을 발표하고, 돌봄 공백 해소를 위한 거점 시설도 확대하기로 했다.', '시는 이날 나온 시민 의견을 정책에 반영해 구체적인 실행 계획을 내놓겠다고 밝혔다.'].join('\n\n'),
  },
  {
    ext: 'demo-pol-05', title: '국회 세종의사당 건립, 내년 설계 공모 본격화', subtitle: '국회사무처, 2027년 착공 목표…지역 상생 방안도 병행',
    reporter: '이서연 기자', reporter_email: 'seoyeon@onjodaily.kr',
    image: 'pol5_assembly.jpg', image_caption: '국회 세종의사당 건립 예정지 주변 전경', image_credit: '국회사무처',
    body: ['국회 세종의사당 건립 사업이 내년 설계 공모를 시작으로 본격화된다.', '국회사무처는 2027년 착공을 목표로 설계 공모 일정을 확정하고, 건립 과정에서 지역 업체와 인재가 참여할 수 있는 방안도 함께 마련하기로 했다.', '전문가들은 세종의사당이 완공되면 행정수도의 기능이 한층 강화될 것으로 내다봤다.'].join('\n\n'),
  },
];

// `지역` 2차 하위 메뉴(세종·천안·아산·충남) 기사 4건.
const LOCAL_SUB = [
  {
    ext: 'demo-local-sejong', category: 'sejong', title: '세종시, 한글문화도시 조성사업 내년 본격 추진', subtitle: '한글 특화 거리·문화공간 조성…시민 참여 프로그램 확대',
    image: 'a5_park.jpg', image_caption: '세종호수공원 주변 시민 산책로', image_credit: '세종시',
    body: ['세종시는 내년부터 한글문화도시 조성사업을 본격 추진한다고 밝혔다.', '시는 한글을 주제로 한 특화 거리와 문화공간을 조성하고 시민이 참여하는 글쓰기·전시 프로그램을 확대할 계획이다.', '시 관계자는 “한글이 세종의 대표 문화 자산으로 자리 잡도록 하겠다”고 말했다.'].join('\n\n'),
  },
  {
    ext: 'demo-local-cheonan', category: 'cheonan', title: '천안시, 독립기념관 겨울 문화예술 프로그램 운영', subtitle: '겨울방학 가족 대상 전시·체험 프로그램 풍성',
    image: 'p2_skyline.jpg', image_caption: '저녁노을이 내려앉은 천안 도심 전경', image_credit: '온조데일리',
    body: ['천안시는 독립기념관과 함께 겨울방학 기간 가족 대상 문화예술 프로그램을 운영한다.', '전시 해설과 역사 체험, 작은 음악회 등을 준비해 아이와 부모가 함께 즐길 수 있는 행사로 구성했다.', '프로그램 참여는 홈페이지에서 사전 신청하면 된다.'].join('\n\n'),
  },
  {
    ext: 'demo-local-asan', category: 'asan', title: '아산시, 외암민속마을 겨울 전통체험 한마당 개최', subtitle: '연날리기·전통놀이·장 담그기 체험…주말마다 운영',
    image: 'a3_market.jpg', image_caption: '전통시장 한복판의 활기찬 풍경', image_credit: '온조데일리',
    body: ['아산시는 외암민속마을에서 겨울 전통체험 한마당을 개최한다.', '연날리기와 전통놀이, 장 담그기 체험 등 가족 단위 방문객이 참여할 수 있는 프로그램이 주말마다 운영된다.', '시는 방문객 편의를 위해 셔틀버스와 임시 주차장도 운영한다.'].join('\n\n'),
  },
  {
    ext: 'demo-local-chungnam', category: 'chungnam', title: '충남도, 내년 농촌마을 가꾸기 공모사업 추진', subtitle: '마을 단위 경관·공동체 사업 지원…다음 달 신청 접수',
    image: 'a4_snow.jpg', image_caption: '눈 내린 농촌마을 풍경', image_credit: '충남도',
    body: ['충남도는 내년 농촌마을 가꾸기 공모사업을 추진한다고 밝혔다.', '마을 단위로 경관 개선과 공동체 활성화 사업을 제안하면 심사를 거쳐 사업비를 지원한다.', '신청은 다음 달부터 도 홈페이지에서 받는다.'].join('\n\n'),
  },
];
const BANNERS = [
  { position: 'top', title: '세종시 소상공인 특별금융 지원사업 신청 안내', image: 'banner_top.png', link_url: '/category/economy', sort: 0 },
  { position: 'side', title: '세종호수공원 겨울빛 축제 2027.1.9~2.1', image: 'banner_side.png', link_url: '/category/culture', sort: 0 },
  { position: 'strip', title: '2027년 공공주택 3천 호 공급 설명회', image: 'banner_strip.png', link_url: '/category/politics', sort: 0 },
  { position: 'article_bottom', title: '독자 제보 안내 — 온조데일리 제보하기', image: 'banner_bottom.png', link_url: '/report', sort: 0 },
];

async function main() {
  const health = await fetch(`${base}/api/health`).then((r) => r.json());
  console.log('health:', JSON.stringify(health.tenant || health));

  const created = { press: [], extra: [], banners: [] };

  for (let i = 0; i < PRESS.length; i++) {
    const a = PRESS[i];
    const payload = {
      external_id: a.ext, title: a.title, subtitle: a.subtitle, body: a.body,
      category: a.category, reporter: a.reporter, reporter_email: a.reporter_email,
      status: 'published', is_top: !!a.is_top, is_breaking: !!a.is_breaking,
      published_at: kstFromNow(PRESS_MIN_AGO[i] || 90 + i * 20),
      image_base64: dataUrl(a.image), image_caption: a.image_caption, image_credit: a.image_credit,
    };
    if (a.ai_summary) payload.ai_summary = a.ai_summary;
    const r = await api('POST', '/api/onjo/articles', payload);
    created.press.push({ id: r.id, title: a.title, status: r.status, url: r.url });
    console.log(`press  #${r.id} ${a.title.slice(0, 32)}… (${r.status})`);
  }

  for (let i = 0; i < EXTRA.length; i++) {
    const a = EXTRA[i];
    const payload = {
      external_id: a.ext, title: a.title, subtitle: a.subtitle, body: a.body, category: a.category,
      reporter: a.reporter || '', reporter_email: a.reporter_email || '',
      status: 'published', article_type: a.article_type || 'news',
      is_top: false, is_breaking: false,
      published_at: kstFromNow(EXTRA_MIN_AGO[i] || 400 + i * 20),
    };
    if (a.video_orientation) payload.video_orientation = a.video_orientation;
    if (a.image) { payload.image_base64 = dataUrl(a.image); payload.image_caption = a.image_caption; payload.image_credit = a.image_credit; }
    if (a.video) payload.video_base64 = dataUrl(a.video);
    const r = await api('POST', '/api/onjo/articles', payload);
    created.extra.push({ id: r.id, title: a.title, type: a.article_type || 'news', url: r.url });
    console.log(`extra  #${r.id} ${a.title.slice(0, 34)}… (${a.article_type || 'news'})`);
  }

  const er = await api('POST', '/api/onjo/articles', {
    external_id: EMBARGO.ext, title: EMBARGO.title, subtitle: EMBARGO.subtitle, body: EMBARGO.body,
    category: EMBARGO.category, reporter: EMBARGO.reporter, reporter_email: EMBARGO.reporter_email,
    status: 'embargo', embargo_at: EMBARGO.embargo_at,
  });
  created.embargo = { id: er.id, title: EMBARGO.title, embargo_at: EMBARGO.embargo_at, url: er.url };
  console.log(`embargo #${er.id} ${EMBARGO.title} (공개 예약 ${EMBARGO.embargo_at} KST)`);

  // 타입 A 3단 헤드라인 — 오른쪽 ‘정치’ 섹션 최신 목록용 기사 5건 (embargo 다음 id 유지)
  const POL_MIN_AGO = [118, 142, 188, 232, 270];
  for (let i = 0; i < POLITICS.length; i++) {
    const a = POLITICS[i];
    const r = await api('POST', '/api/onjo/articles', {
      external_id: a.ext, title: a.title, subtitle: a.subtitle, body: a.body, category: 'politics',
      reporter: a.reporter, reporter_email: a.reporter_email, status: 'published', is_top: false, is_breaking: false,
      published_at: kstFromNow(POL_MIN_AGO[i]),
      image_base64: dataUrl(a.image), image_caption: a.image_caption, image_credit: a.image_credit,
    });
    created.extra.push({ id: r.id, title: a.title, type: 'news', url: r.url });
    console.log(`pol    #${r.id} ${a.title.slice(0, 34)}… (politics)`);
  }

  // 2차 하위 메뉴(지역 ▸ 세종·천안·아산·충남) 기사 4건
  const LOCAL_MIN_AGO = [455, 470, 490, 515];
  for (let i = 0; i < LOCAL_SUB.length; i++) {
    const a = LOCAL_SUB[i];
    const payload = {
      external_id: a.ext, title: a.title, subtitle: a.subtitle, body: a.body, category: a.category,
      reporter: '김도윤 기자', reporter_email: 'doyun@onjodaily.kr', status: 'published', is_top: false, is_breaking: false,
      published_at: kstFromNow(LOCAL_MIN_AGO[i]),
      image_base64: dataUrl(a.image), image_caption: a.image_caption, image_credit: a.image_credit,
    };
    const r = await api('POST', '/api/onjo/articles', payload);
    created.extra.push({ id: r.id, title: a.title, type: 'news', url: r.url, category: a.category });
    console.log(`local  #${r.id} ${a.title.slice(0, 34)}… (${a.category})`);
  }

  for (const b of BANNERS) {
    const r = await api('POST', '/api/onjo/banners', {
      position: b.position, title: b.title, image_base64: dataUrl(b.image), link_url: b.link_url, active: true, sort: b.sort,
    });
    created.banners.push({ id: r.id, position: r.position, media_type: r.media_type, image: r.image, title: b.title });
    console.log(`banner #${r.id} [${r.position}] ${b.title}`);
  }

  console.log('\nSEED_RESULT ' + JSON.stringify(created));
}

main().catch((e) => { console.error('SEED FAILED:', e.message); process.exit(1); });
