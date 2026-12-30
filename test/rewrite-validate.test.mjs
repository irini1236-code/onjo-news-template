// v14.59: validateRewrite — 보도자료 머릿말 연락처·문서번호 숫자는 제거 허용, 핵심 수치·인용·단서·새 숫자는 엄격 차단
import assert from 'node:assert/strict';
import { validateRewrite } from '../src/ai.mjs';

const SOURCE = [
  '충남신용보증재단 감사실',
  '[2026]',
  '담당자 및',
  '문의처',
  '(일) 041-530-3846',
  '(휴) 010-2700-2430',
  '충남신용보증재단, 현장 중심 경영으로 충청남도 적극행정 우수기관 선정',
  '',
  '충남신용보증재단(이사장 홍길동)은 "현장 중심 경영"으로 2026년 12월 충청남도 적극행정 우수기관에 선정됐다고 30일 밝혔다.',
  '재단은 올해 120억원 규모의 보증을 지원해 3명의 직원이 표창을 받았다.',
  '다만 최종 결과는 아직 확인되지 않았다.',
].join('\n');

const CLEAN_BODY = [
  '충남신용보증재단(이사장 홍길동)은 "현장 중심 경영"으로 2026년 12월 충청남도 적극행정 우수기관에 선정됐다고 30일 밝혔다.',
  '재단은 올해 120억원 규모의 보증을 지원해 3명의 직원이 표창을 받았다.',
  '다만 최종 결과는 아직 확인되지 않았다.',
].join('\n');

const clean = { title: '충남신용보증재단, 적극행정 우수기관 선정', subtitle: '', body: CLEAN_BODY };

// 1) 실제 #261224 머릿말([2026] 단독 줄 + 담당자 및/문의처 + (일)/(휴) 전화번호) 제거 → 통과
assert.equal(validateRewrite(SOURCE, clean), true);

// 2) (직통)·(내선)·(사무실)·(팩스) 등 한국 보도자료 전화 표기 줄 제거 → 통과
const SOURCE2 = SOURCE.replace('(일) 041-530-3846', '(직통) 041-530-3900\n(내선) 302\n(사무실) 041-530-3846\n(팩스) 041-530-3847');
assert.equal(validateRewrite(SOURCE2, clean), true);

// 3) 본문 핵심 수치(120억, 3명) 제거 → 불통과
assert.equal(validateRewrite(SOURCE, { ...clean, body: CLEAN_BODY.replace('120억원 규모의 ', '').replace('3명', '여러') }), false);

// 4) 원문에 없는 새 숫자(999) 생성 → 불통과
assert.equal(validateRewrite(SOURCE, { ...clean, body: CLEAN_BODY.replace('재단은 올해', '재단은 999억원 규모로 올해') }), false);
assert.equal(validateRewrite(SOURCE, { ...clean, title: '충남신용보증재단 999' }), false);

// 5) 인용문 누락 → 불통과
assert.equal(validateRewrite(SOURCE, { ...clean, body: CLEAN_BODY.replace('"현장 중심 경영"으로', '현장 중심으로') }), false);

// 6) 유보·단서 표현 누락 → 불통과
assert.equal(validateRewrite(SOURCE, { ...clean, body: CLEAN_BODY.replace('\n다만 최종 결과는 아직 확인되지 않았다.', '') }), false);

// 7) <img>/<iframe>/<script> 삽입 → 불통과
assert.equal(validateRewrite(SOURCE, { ...clean, body: CLEAN_BODY + ' <img src="/x.jpg">' }), false);
assert.equal(validateRewrite(SOURCE, { ...clean, body: CLEAN_BODY + ' <script>alert(1)</script>' }), false);

// 8) 라벨 키워드가 있어도 서술형 본문 문장이면 느슨하게 풀지 않는다 — 문의 안내 문장(450억원) 삭제 → 불통과
const SOURCE3 = SOURCE + '\n이번 사업은 450억원 규모로 문의는 재단 기획실로 하면 된다.';
assert.equal(validateRewrite(SOURCE3, clean), false);

// 9) 문서번호 라벨 행·대괄호 날짜 태그 제거 → 통과
const SOURCE4 = SOURCE.replace('[2026]', '[2026-12-30]\n문서번호: 2026-1234');
assert.equal(validateRewrite(SOURCE4, clean), true);

// 10) 일반 본문 수치(2026년 12월) 삭제 → 불통과
assert.equal(validateRewrite(SOURCE, { ...clean, body: CLEAN_BODY.replace('2026년 12월 ', '') }), false);

console.log('PASS rewrite-validate');
