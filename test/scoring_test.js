// 점수 계산 시험: scoring.js 결과를 손 계산 값과 대조한다 (설계 문서 9장)
// 실행: node test/scoring_test.js
const S = require('../js/scoring.js');

const now = () => new Date().toTimeString().slice(0, 8);
let pass = 0, fail = 0;

// 결과와 손 계산 값을 JSON 으로 비교해 일치 여부를 출력 (반복 비교라 함수로 둠)
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  ok ? pass++ : fail++;
  console.log(`${ok ? '일치  ' : '불일치'} | ${name}`);
  if (!ok) console.log('   결과:', JSON.stringify(actual), '\n   기대:', JSON.stringify(expected));
}
// 순위표를 '조:기록:순위:점수' 문자열로 줄여 비교하기 쉽게
const brief = ranks => ranks.map(r => `${r.team}:${r.record}:${r.rank}:${r.points}`);

// ── 1. 반응 속도: 평균 ms, 작을수록 좋음, 공동 순위, 응답 부족 조 ─────────
// 손 계산: 3조 220 → 1위 10점 / 1조 250, 2조 250 → 공동 2위 7점 / 5조 310 → 4위 3점
//         6조 350 → 5위 1점 / 7조 500 → 6위 1점 / 4조 응답 1개 → 제외
const reaction = [
  { device: 'd101', team: 1, value: 200 }, { device: 'd102', team: 1, value: 300 },
  { device: 'd201', team: 2, value: 250 }, { device: 'd202', team: 2, value: 250 },
  { device: 'd301', team: 3, value: 180 }, { device: 'd302', team: 3, value: 220 }, { device: 'd303', team: 3, value: 260 },
  { device: 'd401', team: 4, value: 150 },
  { device: 'd501', team: 5, value: 300 }, { device: 'd502', team: 5, value: 320 },
  { device: 'd601', team: 6, value: 350 }, { device: 'd602', team: 6, value: 350 },
  { device: 'd701', team: 7, value: 500 }, { device: 'd702', team: 7, value: 500 }
];
const r1 = S.scoreGame('game_reaction', reaction);
console.log(`\n[1] 반응 속도 | 응답 ${reaction.length}개 | ${now()}`);
console.table(r1.ranks);
check('순위 · 점수', brief(r1.ranks), ['3:220:1:10', '1:250:2:7', '2:250:2:7', '5:310:4:3', '6:350:5:1', '7:500:6:1']);
check('제외 조', r1.excluded, [4]);
// 개인 최고는 응답 부족으로 빠진 4조(150ms)도 개인 기록이라 포함된다
check('개인 최고 기록', r1.best, { id: 'd401', ids: ['d401'], device: 'd401', record: 150 });
// 같은 최고 기록이 둘이면 ids 에 둘 다 들어간다
check('개인 최고 기록 동점', S.scoreGame('game_reaction', reaction.concat([{ device: 'x999', team: 4, value: 150 }])).best.ids, ['d401', 'x999']);

// ── 2. 10초 멈추기: 평균 오차, 부동소수점 반올림 ──────────────────────
// 손 계산: 1조 오차 0.05, 0.10 → 평균 0.075 → 0.08 / 2조 0.00, 0.08 → 0.04 / 3조 0.30, 0.30 → 0.30
const ten = [
  { device: 'e101', team: 1, value: 9.95 }, { device: 'e102', team: 1, value: 10.10 },
  { device: 'e201', team: 2, value: 10.00 }, { device: 'e202', team: 2, value: 9.92 },
  { device: 'e301', team: 3, value: 10.30 }, { device: 'e302', team: 3, value: 9.70 }
];
const r2 = S.scoreGame('game_ten', ten);
console.log(`\n[2] 10초 멈추기 | 응답 ${ten.length}개 | ${now()}`);
console.table(r2.ranks);
check('순위 · 점수', brief(r2.ranks), ['2:0.04:1:10', '1:0.08:2:7', '3:0.3:3:5']);
check('개인 최고 기록', r2.best, { id: 'e201', ids: ['e201'], device: 'e201', record: 0 });

// ── 3. 객관식 퀴즈: 정답률, 공동 1위 다음은 3위 ─────────────────────
// 손 계산: 2조 2/2 100, 3조 2/2 100 → 공동 1위 / 1조 2/3 66.7 → 3위 5점 / 5조 0/2 → 4위 3점 / 4조 1개 → 제외
const quiz = [
  { device: 'q101', team: 1, correct: true }, { device: 'q102', team: 1, correct: true }, { device: 'q103', team: 1, correct: false },
  { device: 'q201', team: 2, correct: true }, { device: 'q202', team: 2, correct: true },
  { device: 'q301', team: 3, correct: true }, { device: 'q302', team: 3, correct: true },
  { device: 'q401', team: 4, correct: true },
  { device: 'q501', team: 5, correct: false }, { device: 'q502', team: 5, correct: false }
];
const r3 = S.scoreGame('game_quiz', quiz);
console.log(`\n[3] 객관식 퀴즈 | 응답 ${quiz.length}개 | ${now()}`);
console.table(r3.ranks);
check('순위 · 점수', brief(r3.ranks), ['2:100:1:10', '3:100:1:10', '1:66.7:3:5', '5:0:4:3']);
check('제외 조', r3.excluded, [4]);
check('퀴즈는 개인 최고 없음', r3.best, null);

// ── 4. 확대 사진 퀴즈: 개인 점수 = 정답이면 max(0, 100 − 초×5) ─────────
// 손 계산: 1조 (4초 정답 80, 오답 0) → 40 / 2조 (2.5초 정답 87.5, 30초 정답 0) → 43.75 → 43.8
const zoom = [
  { device: 'z101', team: 1, value: 4, correct: true }, { device: 'z102', team: 1, value: 3, correct: false },
  { device: 'z201', team: 2, value: 2.5, correct: true }, { device: 'z202', team: 2, value: 30, correct: true }
];
const r4 = S.scoreGame('game_zoom', zoom);
console.log(`\n[4] 확대 사진 | 응답 ${zoom.length}개 | ${now()}`);
console.table(r4.ranks);
check('순위 · 점수', brief(r4.ranks), ['2:43.8:1:10', '1:40:2:7']);
check('개인 최고 기록', r4.best, { id: 'z201', ids: ['z201'], device: 'z201', record: 87.5 });

// ── 5. 휴대폰 흔들기: 센서 없는 기기는 집계 제외 ─────────────────────
// 손 계산: 1조 30, 40 → 35 / 3조 35, 35 → 35 (공동 1위) / 2조 유효 1개 → 제외
const shake = [
  { device: 's101', team: 1, value: 30 }, { device: 's102', team: 1, value: 40 }, { device: 's103', team: 1, value: 0, extra: { unsupported: true } },
  { device: 's201', team: 2, value: 50 }, { device: 's202', team: 2, value: 0, extra: { unsupported: true } },
  { device: 's301', team: 3, value: 35 }, { device: 's302', team: 3, value: 35 }
];
const r5 = S.scoreGame('game_shake', shake);
console.log(`\n[5] 흔들기 | 응답 ${shake.length}개 | ${now()}`);
console.table(r5.ranks);
check('순위 · 점수', brief(r5.ranks), ['1:35:1:10', '3:35:1:10']);
check('제외 조', r5.excluded, [2]);

// ── 6. 가격 맞히기: 사람마다 답하고 조는 평균 오차 (2026-12-12) ──────────
// 손 계산: 1조 (500+100)/2 = 300 / 2조 (100+300)/2 = 200 → 1위 / 3조 1명 → 제외
const price = [
  { device: 'p101', team: 1, ts: 10, error: 500 }, { device: 'p102', team: 1, ts: 20, error: 100 },
  { device: 'p201', team: 2, ts: 15, error: 100 }, { device: 'p202', team: 2, ts: 16, error: 300 },
  { device: 'p301', team: 3, ts: 12, error: 2000 }
];
const r6 = S.scoreGame('game_price', price);
console.log(`\n[6] 가격 맞히기 | 응답 ${price.length}개 | ${now()}`);
console.table(r6.ranks);
check('순위 · 점수', brief(r6.ranks), ['2:200:1:10', '1:300:2:7']);
check('1명뿐인 조 제외', r6.excluded, [3]);

// ── 7. 우수 조 투표: 상위 2개조, 공동이면 함께 ──────────────────────
// 손 계산 A: 5조 3표, 3조 2표, 1조 1표 → 상위 5조, 3조
// 손 계산 B: 2조 2표, 3조 2표, 4조 1표 → 공동 1위 둘, 4조는 3위라 빠짐
const vA = S.scoreVote([3, 3, 5, 5, 5, 1].map(v => ({ value: v })));
const vB = S.scoreVote([2, 2, 3, 3, 4].map(v => ({ value: v })));
console.log(`\n[7] 우수 조 투표 | ${now()}`);
console.table(vA.votes);
check('상위 2개조 (A)', vA.top.map(r => r.team), [5, 3]);
check('공동 1위 (B)', vB.top.map(r => r.team), [2, 3]);

// ── 8. 밸런스 게임 ──────────────────────────────────────────────
const devs = n => Array.from({ length: n }, (_, i) => 'b' + String(i + 1).padStart(2, '0'));
const pick = (list, v) => list.map(d => ({ device: d, value: v }));
console.log(`\n[8] 밸런스 게임 | ${now()}`);

// 8-1. 첫 문제 a 3명, b 7명 → 소수 a 3명 생존, 3대 이하라 종료
const d10 = devs(10);
const b1 = S.scoreBalance(null, pick(d10.slice(0, 3), 'a').concat(pick(d10.slice(3), 'b')), false);
check('첫 문제 소수 생존 · 종료', [b1.countA, b1.countB, b1.survivors.length, b1.finished], [3, 7, 3, true]);

// 8-2. 직전 생존 4명(b01~b04) 중 b01·b02 a, b03 b, b04 무응답, 참가 대상 아닌 b09 b
//      → a 2, b 1 → b03만 생존(b04 무응답 탈락, b09 무시)
const prev4 = devs(4);
const b2 = S.scoreBalance(prev4, [
  { device: 'b01', value: 'a' }, { device: 'b02', value: 'a' }, { device: 'b03', value: 'b' }, { device: 'b09', value: 'b' }
], false);
check('무응답 탈락 · 대상 외 무시', [b2.countA, b2.countB, b2.survivors], [2, 1, ['b03']]);

// 8-3. 2 대 2 동수 → 모두 생존 / 8-4. 전원 a → 모두 생존
const b3 = S.scoreBalance(prev4, pick(prev4.slice(0, 2), 'a').concat(pick(prev4.slice(2), 'b')), false);
const b4 = S.scoreBalance(prev4, pick(prev4, 'a'), false);
check('동수면 모두 생존', b3.survivors, prev4);
check('한쪽 0명이면 모두 생존', b4.survivors, prev4);

// 8-5. 아무도 안 고름 → 문제 무효, 직전 생존자 유지
const b5 = S.scoreBalance(['b01', 'b02', 'b05', 'b06', 'b07'], [], false);
check('생존자 0명이면 무효', [b5.voided, b5.survivors.length], [true, 5]);

// 8-6. 마지막 문제면 생존자가 많아도 종료
const b6 = S.scoreBalance(d10, pick(d10, 'a'), true);
check('마지막 문제 종료', [b6.survivors.length, b6.finished], [10, true]);

// ── 9. 확인 번호: 4자리, 같은 기기는 늘 같은 번호 ─────────────────────
// 60대 가상 UUID 로 겹침 수를 본다 (겹치면 관리자 화면이 표시하는 규칙)
const crypto = require('crypto');
const ids = Array.from({ length: 60 }, () => crypto.randomUUID());
const codes = ids.map(S.confirmCode);
const dup = codes.length - new Set(codes).size;
console.log(`\n[9] 확인 번호 | 예: ${ids[0].slice(0, 8)}… → ${codes[0]} | 60대 중 겹침 ${dup}건 | ${now()}`);
check('4자리 · 재계산 동일', [codes.every(c => /^\d{4}$/.test(c)), S.confirmCode(ids[0]) === codes[0]], [true, true]);

// ── 10. 누적 점수: 문제별 점수 합 + 수동 조정 ─────────────────────────
// 손 계산(8개조): 1조 7+5-1 = 11 / 2조 7+10 = 17 / 3조 10+10+5 = 25 / 4조 0 / 5조 3+3 = 6
//                6조 1 / 7조 1 / 8조 0
const tot = S.totals(8, [r1.ranks, r3.ranks], [{ team: 3, delta: 5 }, { team: 1, delta: -1 }]);
console.log(`\n[10] 누적 점수 | ${now()}`);
console.table(tot);
check('누적 점수', tot, { 1: 11, 2: 17, 3: 25, 4: 0, 5: 6, 6: 1, 7: 1, 8: 0 });

// ── 11. 개인 순위 (별명 · TOP 5 · 내 순위) ─────────────────────────────
// 손 계산(반응 속도): 180(가) 1위, 200(나) · 200(다) 공동 2위, 250(라) 4위, 300(마) 5위, 310(바) 6위 → TOP5 는 5명
const pr = S.personalRanks('game_reaction', [
  { device: 'a', team: 1, nick: '가', value: 180 }, { device: 'b', team: 2, nick: '나', value: 200 },
  { device: 'c', team: 3, nick: '다', value: 200 }, { device: 'd', team: 1, nick: '라', value: 250 },
  { device: 'e', team: 2, nick: '마', value: 300 }, { device: 'f', team: 3, nick: '바', value: 310 }
]);
console.log(`\n[11] 개인 순위 | ${now()}`);
check('반응 속도 TOP5 · 공동 2위', pr.top.map(r => `${r.rank}${r.nick}`), ['1가', '2나', '2다', '4라', '5마']);
check('내 순위 · 전체 수', [pr.rankOf.f.rank, pr.total], [6, 6]);
// 퀴즈: 정답자만, 빨리 낸 순 (ms → 초)
const pq = S.personalRanks('game_quiz', [
  { device: 'a', team: 1, nick: '가', correct: true, extra: { ms: 2100 } },
  { device: 'b', team: 1, nick: '나', correct: false, extra: { ms: 900 } },
  { device: 'c', team: 2, nick: '다', correct: true, extra: { ms: 1500 } }
]);
check('퀴즈: 오답 제외 · 빠른 순', [pq.top.map(r => r.nick), pq.rankOf.b], [['다', '가'], undefined]);
// 10초: 오차 작은 순 / 흔들기: 센서 없는 기기 제외, 많은 순 / 가격: 개인 순위 없음
check('10초 오차 순', S.personalRanks('game_ten', [{ device: 'a', value: 9.5 }, { device: 'b', value: 10.04 }]).top.map(r => r.record), [0.04, 0.5]);
check('흔들기: 센서 없음 제외', S.personalRanks('game_shake', [{ device: 'a', value: 30 }, { device: 'b', value: 0, extra: { unsupported: true } }]).total, 1);
const pp = S.personalRanks('game_price', [
  { device: 'a', team: 1, nick: '가', error: 3000 }, { device: 'b', team: 2, nick: '나', error: 500 },
  { device: 'c', team: 2, nick: '다', error: 500 }, { device: 'd', team: 3, nick: '라' }
], 5);
check('가격 개인 순위: 오차 작은 순 · 공동 순위 · 정답 없는 응답 제외', pp.top.map(r => `${r.rank}:${r.nick}:${r.record}`), ['1:나:500', '1:다:500', '3:가:3000']);

// ── 결과 요약 ──────────────────────────────────────────────────
// 밸런스 집계 (2026-12-13, 탈락 없음): 손 계산 전체 A 3 · B 2, 1조 A2 B0, 2조 A1 B1, 3조 B1, 이상한 값 · 없는 조는 무시
const tb = S.tallyBalance([
  { team: 1, value: 'a' }, { team: 1, value: 'a' }, { team: 2, value: 'a' }, { team: 2, value: 'b' },
  { team: 3, value: 'b' }, { team: 3, value: 'c' }, { team: 9, value: 'a' }
], 3);
check('밸런스 집계: 전체 · 조별', [tb.countA, tb.countB, tb.byTeam.map(r => `${r.team}:${r.a}/${r.b}`).join(' ')], [4, 2, '1:2/0 2:1/1 3:0/1']);

// ── 2026-12-14: 팀 이름 · 소회 순서 · 이름 해시 · 짝꿍 · 짝꿍 찾기 순위 · 진행 단계 ─────────
console.log(`\n[14] 팀 · 소회 순서 · 짝꿍 | ${now()}`);
check('팀 이름: 목록에서 · 없으면 «n팀»', [S.teamName({ teams: ['가팀', '나팀'] }, 2), S.teamName({ teams: ['가팀'] }, 3), S.teamName({}, 4)], ['나팀', '3팀', '4팀']);
const T4 = ['A', 'B', 'C', 'D'];
check('소회 순서: 순열이면 그 순서', S.talkOrder(T4, [2, 0, 3, 1]), ['C', 'A', 'D', 'B']);
check('소회 순서: order 없으면 그대로', S.talkOrder(T4, undefined), T4);
check('소회 순서: 길이 다르면 그대로', S.talkOrder(T4, [0, 1, 2]), T4);
check('소회 순서: 중복 번호면 그대로', S.talkOrder(T4, [0, 0, 1, 2]), T4);
const sh = S.shuffledIndexes(8);
check('섞기 결과는 0..n-1 순열', sh.slice().sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7]);
check('rand 고정(0)이면 [1,2,3,0]', S.shuffledIndexes(4, () => 0), [1, 2, 3, 0]);
check('이름 해시: 띄어쓰기 · 대소문자 무시', [S.nameHash('홍 길동') === S.nameHash('홍길동'), S.nameHash('Kim Jae') === S.nameHash('kimjae'), S.nameHash('홍길동') === S.nameHash('홍길순')], [true, true, false]);
check('이름 해시: 16진 8자리', /^[0-9a-f]{8}$/.test(S.nameHash('누구')), true);

const people = n => Array.from({ length: n }, (_, i) => ({ device: 'p' + i, team: (i % 5) + 1, nick: '사람' + i, fid: i + 1 }));
const sameLinks = (P, pairs) => P.filter(x => { const q = P.find(y => y.device === pairs[x.device].p); return q.team === x.team; }).length;
const p10 = people(10), m10 = S.makePairs(p10);
check('10명: 모두 서로 짝', p10.every(x => m10[m10[x.device].p].p === x.device && m10[x.device].p !== x.device), true);
check('10명: 같은 팀 짝 0', sameLinks(p10, m10), 0);
check('짝 정보: 상대 운세 번호 · 이름 해시', (() => { const q = p10.find(y => y.device === m10.p0.p); return [m10.p0.f === q.fid, m10.p0.h === S.nameHash(q.nick)]; })(), [true, true]);
check('짝 정보에 내 팀', p10.every(x => m10[x.device].t === x.team), true);
const p7 = people(7), m7 = S.makePairs(p7);
const mutual = p7.filter(x => m7[m7[x.device].p].p === x.device).length;
const inCycle = p7.filter(x => m7[m7[m7[x.device].p].p].p === x.device && m7[m7[x.device].p].p !== x.device).length;
check('7명: 4명 서로 짝 + 3명 순환', [Object.keys(m7).length, mutual, inCycle], [7, 4, 3]);
const m3 = S.makePairs(people(3));
check('3명: 순환 A→B→C→A', ['p0', 'p1', 'p2'].every(d => m3[m3[m3[d].p].p].p === d && m3[d].p !== d), true);
const m2 = S.makePairs(people(2));
check('2명: 서로 짝', [m2.p0.p, m2.p1.p], ['p1', 'p0']);
check('1명 · 0명: 짝 없음', [S.makePairs(people(1)), S.makePairs([])], [{}, {}]);
// 한 팀이 절반을 넘으면(6명 중 4명이 1팀) 같은 팀 연결이 생길 수밖에 없다: 최소는 1팀끼리 한 쌍(2개)
const skew = [1, 1, 1, 1, 2, 3].map((t, i) => ({ device: 's' + i, team: t, nick: 'x' + i, fid: null }));
check('한 팀이 절반 넘을 때 같은 팀 연결 최소(2)', sameLinks(skew, S.makePairs(skew)), 2);

// 짝꿍 찾기 결과: 팀 성공률 · 개인 순위(찾은 사람만, 빠른 순)
const mr = [
  { device: 'a', team: 1, nick: '가', value: 20.5, correct: true }, { device: 'b', team: 1, nick: '나', value: 0, correct: false },
  { device: 'c', team: 2, nick: '다', value: 12.1, correct: true }, { device: 'd', team: 2, nick: '라', value: 30, correct: true }
];
check('짝꿍 찾기 팀 순위: 찾은 비율', brief(S.scoreGame('match', mr).ranks), ['2:100:1:10', '1:50:2:7']);
check('짝꿍 찾기 개인 순위: 찾은 사람만 빠른 순', S.personalRanks('match', mr).top.map(r => `${r.rank}:${r.nick}:${r.record}`), ['1:다:12.1', '2:가:20.5', '3:라:30']);
check('짝꿍 찾기: 개인 최고 기록 표시 없음', S.scoreGame('match', mr).best, null);

check('진행 단계', [
  S.flowStage({ phase: 'ready', payload: {} }, 0),
  S.flowStage({ phase: 'open', payload: { startAt: 100, closeAt: 200 } }, 50),
  S.flowStage({ phase: 'open', payload: { startAt: 100, closeAt: 200 } }, 150),
  S.flowStage({ phase: 'open', payload: { startAt: 100, closeAt: 200 } }, 200),
  S.flowStage({ phase: 'open', payload: {} }, 999),
  S.flowStage({ phase: 'closed', payload: {} }, 0)
], ['none', 'countdown', 'open', 'closed', 'open', 'closed']);

// ── 2026-12-24: 밸런스 게임 조별 일치율 ─────────────────────────
console.log(`\n[15] 밸런스 조별 일치율 | ${now()}`);
const bal = S.scoreBalanceTeams([
  { team: 1, value: 'a' }, { team: 1, value: 'a' }, { team: 1, value: 'a' }, { team: 1, value: 'b' }, // 3/4 = 75%
  { team: 2, value: 'b' }, { team: 2, value: 'b' },                                                 // 2/2 = 100%
  { team: 3, value: 'a' }, { team: 3, value: 'b' },                                                 // 1/2 = 50%
  { team: 4, value: 'a' }                                                                           // 1명 → 빠짐
]);
check('일치율 순위 · 점수', bal.ranks.map(r => [r.team, r.record, r.rank, r.points]), [[2, 100, 1, 10], [1, 75, 2, 7], [3, 50, 3, 5]]);
check('응답 1명 팀은 빠짐', bal.excluded, [4]);
check('일치율 3명 중 2명 = 66.7%', S.scoreBalanceTeams([{ team: 1, value: 'a' }, { team: 1, value: 'a' }, { team: 1, value: 'b' }]).ranks[0].record, 66.7);

// ── 2026-12-24: 드레스코드 투표(후보) · 시상으로 넘기기 · 누적 점수 순위 ─────────
console.log(`\n[16] 후보 투표 · 시상 | ${now()}`);
const cv = S.scoreCandidates([{ value: 2 }, { value: 2 }, { value: 2 }, { value: 1 }, { value: 1 }, { value: 4 }, { value: 9 }], ['가', '나', '다', '라']);
check('후보 득표 순 · 0표 후보 포함 · 없는 번호는 버림', cv.votes.map(v => `${v.name}:${v.votes}:${v.rank}`), ['나:3:1', '가:2:2', '라:1:3', '다:0:4']);
check('표를 받은 3위 안', cv.top.map(v => v.name), ['나', '가', '라']);
check('시상 3명: 동점 없으면 그대로', S.pickTop(cv.votes, 3), { sure: ['나', '가', '라'], tied: [] });
const tie = S.scoreCandidates([{ value: 1 }, { value: 1 }, { value: 2 }, { value: 3 }, { value: 4 }], ['가', '나', '다', '라', '마']);
check('시상 3명: 마지막 자리 동점이면 확실한 사람만 · 나머지는 진행자가 고름', S.pickTop(tie.votes, 3), { sure: ['가'], tied: ['나', '다', '라'] });
check('시상 3명: 표 받은 사람이 3명보다 적으면 있는 만큼', S.pickTop(S.scoreCandidates([{ value: 2 }], ['가', '나']).votes, 3), { sure: ['나'], tied: [] });
check('누적 점수 순위 · 공동 순위', S.rankTotals({ 1: 10, 2: 25, 3: 10, 4: 0 }, 4).map(r => `${r.team}:${r.points}:${r.rank}`), ['2:25:1', '1:10:2', '3:10:2', '4:0:4']);

// ── 2026-12-25: 생년월일 궁합 ─────────────────────────
console.log(`\n[17] AI 궁합 | ${now()}`);
check('날짜 확인: 실제로 있는 날만', [19900315, 20000229, 19990229, 19901301, 19290101, 20130101, 0].map(S.validBirth), [true, true, false, false, false, false, false]);
check('띠 · 별자리', [19900315, 20001225, 19850119, 19840120].map(b => { const i = S.birthInfo(b); return i.animalName + ' ' + i.sign; }), ['말 물고기자리', '용 염소자리', '소 염소자리', '쥐 물병자리']);
const folks = Array.from({ length: 50 }, (_, i) => ({ device: 'd' + i, team: i % 13 + 1, nick: '사람' + i, birth: (1970 + i % 30) * 10000 + (i % 12 + 1) * 100 + (i % 28 + 1), mbti: i % 5 ? 'EI'[i % 2] + 'NS'[(i >> 1) % 2] + 'FT'[(i >> 2) % 2] + 'PJ'[(i >> 3) % 2] : '' }));
const cm = S.coupleMatch(folks, 3);
check('모두에게 짝이 하나씩', Object.keys(cm.match).length, 50);
check('점수는 60~99', Object.values(cm.match).every(m => m.s >= 60 && m.s <= 99), true);
check('베스트 커플 3쌍 · 사람이 겹치지 않음', new Set(cm.couples.flatMap(c => [c.a.n, c.b.n])).size, 6);
check('1위 커플은 서로가 가장 잘 맞는 사람', [cm.match[folks.find(f => f.nick === cm.couples[0].a.n).device].n, cm.match[folks.find(f => f.nick === cm.couples[0].b.n).device].n], [cm.couples[0].b.n, cm.couples[0].a.n]);
check('순서를 바꿔 계산해도 같은 결과', S.coupleMatch(folks.slice().reverse(), 3).couples.map(c => [c.a.n, c.b.n].sort().join()), cm.couples.map(c => [c.a.n, c.b.n].sort().join()));
check('안 적은 사람 · 같은 사람의 두 번째 휴대폰은 빠짐', S.coupleMatch([{ device: 'a', nick: '가', birth: 19900315 }, { device: 'b', nick: '가', birth: 19900315 }, { device: 'c', nick: '나', birth: 0 }], 3).couples, []);
check('이유에 띠 이름을 드러내지 않음', Object.values(cm.match).some(m => /[쥐소용뱀말양닭개]띠|자리는|[EI][NS][FT][PJ]/.test(m.w)), false);
check('MBTI 확인', ['ENFP', 'ISTJ', 'ENPF', 'enfp', '', undefined].map(S.validMbti), [true, true, false, false, false, false]);
const mb = (a, b) => S.compat({ birth: 19900315, mbti: a }, { birth: 19920723, mbti: b }).score;
check('MBTI: 잘 맞으면 14점 차이 · 한쪽이 없으면 가운데', [mb('ENFP', 'INFP') - mb('ENFP', 'ESTJ'), mb('ENFP', '') - mb('ENFP', 'ESTJ')], [14, 7]);

console.log(`\n결과 | 일치 ${pass}건, 불일치 ${fail}건 | ${now()}`);
