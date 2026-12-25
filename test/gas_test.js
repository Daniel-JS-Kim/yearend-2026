// Apps Script 서버(Code.gs) 로직 시험: 구글 서비스를 흉내 낸 가짜 객체 위에서 돌린다
// 배포 전에 규칙(5장)이 목업 모드와 같게 동작하는지 확인하는 용도. 실제 속도 · 한도는 load_test.js 로 본다.
// 실행: node test/gas_test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const now = () => new Date().toTimeString().slice(0, 8);
let pass = 0, fail = 0;
// 결과와 기대값을 JSON 으로 비교 (반복 비교라 함수로 둠)
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  ok ? pass++ : fail++;
  console.log(`${ok ? '일치  ' : '불일치'} | ${name}`);
  if (!ok) console.log('   결과:', JSON.stringify(actual), '\n   기대:', JSON.stringify(expected));
}

// ── 1. 가짜 구글 서비스 ─────────────────────────────────────────
// 스프레드시트처럼 숫자 모양 문자열은 숫자로, 'true'/'false' 는 참/거짓으로 바꿔 저장한다
const coerce = v => {
  if (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))) return Number(v);
  if (v === 'true' || v === 'TRUE') return true;
  if (v === 'false' || v === 'FALSE') return false;
  return v;
};
function makeSheet() {
  const data = [];
  const lastRow = () => { let n = data.length; while (n > 0 && data[n - 1].every(c => c === '')) n--; return n; };
  return {
    data,
    getDataRange: () => ({ getValues: () => data.slice(0, Math.max(1, lastRow())).map(r => r.slice()) }),
    getRange: (row, col, nr, nc) => ({
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => {
        const r = data[row - 1 + i]; return r && r[col - 1 + j] !== undefined ? r[col - 1 + j] : '';
      })),
      setValues: vals => {
        for (let i = 0; i < nr; i++) {
          while (data.length < row + i) data.push([]);
          for (let j = 0; j < nc; j++) data[row - 1 + i][col - 1 + j] = coerce(vals[i][j]);
        }
      },
      clearContent: () => {
        for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (data[row - 1 + i]) data[row - 1 + i][col - 1 + j] = '';
      }
    }),
    appendRow: r => { const n = lastRow(); data.splice(n, 0, r.map(coerce)); },
    getLastRow: () => lastRow()
  };
}
const sheets = {};
const cache = {};
let props = { ADMIN_KEY: 'test-key', TEAM_COUNT: '8', FORTUNE_COUNT: '3', ANSWERS: '{"quiz":[2,2,1]}', CLOSE_AT: '' };
const ctx = {
  SpreadsheetApp: { getActiveSpreadsheet: () => ({
    getSheetByName: n => sheets[n] || null,
    insertSheet: n => (sheets[n] = makeSheet())
  }) },
  CacheService: { getScriptCache: () => ({
    get: k => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; },
    getAll: ks => Object.fromEntries(ks.filter(k => k in cache).map(k => [k, cache[k]])),
    removeAll: ks => ks.forEach(k => { delete cache[k]; })
  }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperties: () => Object.assign({}, props) }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ setMimeType() { return this; }, text: s }) },
  Logger: { log: m => console.log('  [Logger] ' + m) },
  Date, JSON, Math, Number, String, Object
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps_script/Code.gs'), 'utf8'), ctx);

// 웹 앱 호출 흉내
const post = body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).text);
const get = a => JSON.parse(ctx.doGet({ parameter: { a } }).text);
const admin = (a, body) => post(Object.assign({ a, key: 'test-key' }, body));
const sub = (device_id, team, program, step, value, extra) => post({ a: 'submit', device_id, team, program, step, value, extra });

// ── 2. 준비 ──────────────────────────────────────────────────
console.log(`[1] 준비 | ${now()}`);
ctx.setup();
check('기본 상태', [get('state').program, get('state').phase, get('state').rev], ['opening', 'ready', 0]);

// ── 3. 참가 등록 ──────────────────────────────────────────────
console.log(`\n[2] 참가 등록 | ${now()}`);
['tabA', 'tabB'].forEach(d => post({ a: 'join', device_id: d, team: 1 }));
post({ a: 'join', device_id: 'tabC', team: 3 });
post({ a: 'join', device_id: 'tabC', team: 3 }); // 다시 접속해도 한 줄
let g = admin('agg', { program: 'lobby', step: 0 });
check('조별 접속 기기 수', g.devicesByTeam, { 1: 2, 3: 1 });
// 지금 접속 중: 상태 조회에 기기 번호(d)가 오면 마지막 조회 시각을 남김
check('조회 전에는 접속 중 0', g.activeByTeam, {});
ctx.doGet({ parameter: { a: 'state', d: 'tabA' } });
ctx.doGet({ parameter: { a: 'state', d: 'tabC' } });
ctx.doGet({ parameter: { a: 'state', d: 'ghost' } }); // 등록 안 한 기기는 세지 않음
cache['hb|tabB'] = String(Date.now() - 20000);       // 20초 전에 마지막으로 본 기기는 세지 않음
check('최근 15초 안 조회한 등록 기기만 접속 중', admin('agg', { program: 'lobby', step: 0 }).activeByTeam, { 1: 1, 3: 1 });
check('잘못된 기기 번호는 기록 안 함', (ctx.doGet({ parameter: { a: 'state', d: '=x' } }), 'hb|=x' in cache), false);
check('잘못된 기기 번호 거절', post({ a: 'join', device_id: '=HYPERLINK("x")', team: 1 }).reason, 'invalid');
check('없는 조 거절', post({ a: 'join', device_id: 'tabZ', team: 9 }).reason, 'invalid');

// ── 4. 퀴즈 한 문제: 열기 → 응답 → 마감(늦은 응답) → 결과 ──────────────
console.log(`\n[3] 퀴즈 흐름 | ${now()}`);
check('ready 중 제출 거절', (admin('admin_set', { program: 'game_quiz', step: 0, phase: 'ready' }), sub('tabA', 1, 'game_quiz', 0, 2, { choice: 2 }).reason), 'closed');
admin('admin_set', { program: 'game_quiz', step: 0, phase: 'open' });
sub('tabA', 1, 'game_quiz', 0, 2, { choice: 2 });
sub('tabB', 1, 'game_quiz', 0, 0, { choice: 0 });
sub('tabC', 3, 'game_quiz', 0, 2, { choice: 2 });
check('다른 문제 번호 제출 거절', sub('tabA', 1, 'game_quiz', 1, 2, { choice: 2 }).reason, 'closed');
admin('admin_set', { program: 'game_quiz', step: 0, phase: 'closed' });
check('마감 직후 늦은 응답 받음', sub('tabB', 1, 'game_quiz', 0, 2, { choice: 2 }).ok, true);
sub('ghost', 2, 'game_quiz', 0, 2, { choice: 2 }); // 참가 등록 안 한 기기 (마감 직후라 받아는 줌)
admin('agg', { program: 'game_quiz', step: 0 });
check('2초 집계(save 없음)는 시트에 안 씀', sheets.responses.data.slice(1).filter(r => r[3] === 'game_quiz' && r.some(c => c !== '')).length, 0);
g = admin('agg', { program: 'game_quiz', step: 0, save: true });
check('기기별 마지막 응답 · 정답 판정', g.responses.map(r => `${r.device}:${r.value}:${r.correct}`).sort(), ['tabA:2:true', 'tabB:2:true', 'tabC:2:true']);
check('정답 번호', g.answer, 2);
check('집계 때 시트로 옮겨 적음(기기당 한 줄)', sheets.responses.data.slice(1).filter(r => r[3] === 'game_quiz' && r.some(c => c !== '')).length, 3);
admin('agg', { program: 'game_quiz', step: 0, save: true });
check('다시 집계해도 시트 줄 늘지 않음', sheets.responses.data.slice(1).filter(r => r[3] === 'game_quiz').length, 3);
Object.keys(cache).filter(k => k.startsWith('r|')).forEach(k => delete cache[k]); // 캐시가 통째로 지워진 경우
g = admin('agg', { program: 'game_quiz', step: 0 });
check('캐시 지워져도 시트 백업으로 집계', g.responses.map(r => `${r.device}:${r.value}`).sort(), ['tabA:2', 'tabB:2', 'tabC:2']);
// 관리자 화면이 scoring.js 로 계산해 보내는 결과를 흉내
const result = { ranks: [{ team: 1, rank: 1, record: 100, points: 10 }], excluded: [3] };
let st = admin('admin_set', { program: 'game_quiz', step: 0, phase: 'result', payload: { result } });
check('결과 공개 누적 점수', st.payload.result.totals[1], 10);
st = admin('admin_set', { program: 'game_quiz', step: 0, phase: 'result', payload: { result } });
check('결과 공개 두 번 눌러도 10점', st.payload.result.totals[1], 10);
check('결과 공개 뒤 제출 거절', sub('tabA', 1, 'game_quiz', 0, 1, { choice: 1 }).reason, 'closed');
check('참석자 상태 조회에 결과', get('state').payload.result.ranks[0].team, 1);

// 마감 10초가 지나면 거절: 마감 시각을 11초 전으로 돌려 확인
admin('admin_set', { program: 'game_quiz', step: 1, phase: 'open' });
admin('admin_set', { program: 'game_quiz', step: 1, phase: 'closed' });
const s1 = JSON.parse(cache.state); s1.phaseAt -= 11000; cache.state = JSON.stringify(s1);
check('마감 10초 뒤 응답 거절', sub('tabA', 1, 'game_quiz', 1, 2, { choice: 2 }).reason, 'closed');

// ── 5. 점수 조정 · 다시 하기 · 캐시 비었을 때 ─────────────────────────
console.log(`\n[4] 점수 조정 · 다시 하기 | ${now()}`);
check('점수 +5', admin('score', { team: 1, delta: 5 })[1], 15);
check('정해진 값 외 조정 거절', admin('score', { team: 1, delta: 100 }).reason, 'invalid');
st = admin('redo', { program: 'game_quiz', step: 0 });
check('다시 하기 → ready', [st.program, st.step, st.phase], ['game_quiz', 0, 'ready']);
g = admin('agg', { program: 'game_quiz', step: 0 });
check('다시 하기 → 응답 · 점수 지움(조정 5점은 남음)', [g.responses.length, g.totals[1]], [0, 5]);
const revBefore = get('state').rev;
delete cache.state; // 캐시가 사라져도 시트에서 복구
check('캐시 비면 시트에서 복구', [get('state').rev, get('state').program], [revBefore, 'game_quiz']);

// ── 6. 가격 맞히기: 사람마다 답함, 정답은 제품별 가격 배열의 합계 ───────────────
console.log(`\n[5] 가격 맞히기 | ${now()}`);
props.ANSWERS = '{"quiz":[2,2,1],"price":[[15000,22000,4000],9900]}';
delete cache.props;
admin('admin_set', { program: 'game_price', step: 0, phase: 'open' });
const revPrice = get('state').rev;
sub('tabA', 1, 'game_price', 0, 40000, {});
sub('tabB', 1, 'game_price', 0, 45000, {});
check('제출해도 live · rev 안 바뀜 (잠금 없음)', [JSON.stringify(get('state').live), get('state').rev], ['{}', revPrice]);
let gp = admin('agg', { program: 'game_price', step: 0 });
check('배열 정답 → 합계 · 제품별 가격', [gp.answer, gp.answerItems], [41000, [15000, 22000, 4000]]);
check('사람마다 오차', gp.responses.map(r => `${r.device}:${r.error}`).sort(), ['tabA:1000', 'tabB:4000']);
gp = admin('agg', { program: 'game_price', step: 1 });
check('숫자 정답은 그대로 · 제품별 없음', [gp.answer, gp.answerItems], [9900, undefined]);
admin('admin_set', { program: 'game_price', step: 1, phase: 'ready' });
check('문제 바뀌면 live 비움', get('state').live, {});

// ── 7. 운세 뽑기 ──────────────────────────────────────────────
console.log(`\n[6] 운세 뽑기 | ${now()}`);
const ids = ['d1', 'd2', 'd3'].map(d => post({ a: 'draw', device_id: d }).fortune_id);
check('문구 3개가 겹치지 않음', ids.slice().sort(), [1, 2, 3]);
check('같은 기기는 처음 문구', post({ a: 'draw', device_id: 'd2' }).fortune_id, ids[1]);
check('모두 뽑힌 뒤에도 뽑힘', [1, 2, 3].includes(post({ a: 'draw', device_id: 'd4' }).fortune_id), true);
check('뽑은 기기 수', admin('agg', { program: 'fortune', step: 0 }).drawCount, 4);

// ── 7-1. 점검 때 고친 것 (2026-12-08) ─────────────────────────────
console.log(`\n[6-1] 다시 하기 · 값 확인 · rev 확인 | ${now()}`);
// 가격: 다시 하기 하면 응답을 지우고, payload(생존자 · attempt) 는 한 번에 넘긴다
admin('admin_set', { program: 'game_price', step: 2, phase: 'open' });
sub('tabA', 1, 'game_price', 2, 5000, {});
st = admin('redo', { program: 'game_price', step: 2, payload: { attempt: 1, survivors: ['x'] } });
check('다시 하기: live 비움 · payload 유지 · ready', [JSON.stringify(st.live), st.payload.attempt, st.payload.survivors[0], st.phase], ['{}', 1, 'x', 'ready']);
// 다시 하기 전에 쓰였지만 캐시에 남은 응답(지우기에서 빠진 기기)은 집계에서 버림
const clearedAt = JSON.parse(cache.state).cleared['game_price|2'];
check('지운 시각 기록', typeof clearedAt, 'number');
admin('admin_set', { program: 'game_price', step: 2, phase: 'open' });
cache['r|0|game_price|2|tabB'] = JSON.stringify({ ts: clearedAt - 1000, device_id: 'tabB', team: 1, program: 'game_price', step: 2, value: 7000, extra: {} });
sub('tabC', 3, 'game_price', 2, 8000, {});
g = admin('agg', { program: 'game_price', step: 2, save: true });
check('지운 시각 이전 응답은 버리고 이후 것만', g.responses.map(r => r.device).sort(), ['tabC']);
check('시트에도 되살아나지 않음', sheets.responses.data.slice(1).filter(r => r[3] === 'game_price' && Number(r[4]) === 2).map(r => r[1]), ['tabC']);
// 관리자가 본 rev 가 서버와 다르면 거절하고 서버 상태를 돌려줌 (관리자 탭 두 개 · 옛 화면)
const curRev = get('state').rev;
const stale = admin('admin_set', { program: 'vote', step: 0, phase: 'open', rev: curRev - 1 });
check('옛 rev 로 바꾸기 거절', [stale.ok, stale.reason, stale.state.rev], [false, 'stale', curRev]);
check('맞는 rev 면 바뀜', admin('admin_set', { program: 'vote', step: 0, phase: 'open', rev: curRev }).rev, curRev + 1);
check('옛 rev 로 다시 하기 거절', admin('redo', { program: 'vote', step: 0, rev: curRev - 5 }).reason, 'stale');
// 게임별 값 확인: 조작된 값은 거절
check('투표: 조 번호만', [sub('tabA', 1, 'vote', 0, 3, {}).ok, sub('tabA', 1, 'vote', 0, '<img>', {}).reason], [true, 'invalid']);
admin('admin_set', { program: 'game_reaction', step: 0, phase: 'open' });
check('반응 속도: 숫자만', [sub('tabA', 1, 'game_reaction', 0, 231, {}).ok, sub('tabA', 1, 'game_reaction', 0, '<img src=x onerror=alert(1)>', {}).reason], [true, 'invalid']);
admin('admin_set', { program: 'game_balance', step: 0, phase: 'open' });
check('밸런스: a · b 만', [sub('tabA', 1, 'game_balance', 0, 'a', {}).ok, sub('tabA', 1, 'game_balance', 0, 'c', {}).reason], [true, 'invalid']);
admin('admin_set', { program: 'game_quiz', step: 3, phase: 'open' });
check('퀴즈: 보기 번호 필요', [sub('tabA', 1, 'game_quiz', 3, 1, { choice: 1 }).ok, sub('tabA', 1, 'game_quiz', 3, 1, {}).reason], [true, 'invalid']);

// ── 7-2. 다 같이 카운트다운 (2026-12-12) ───────────────────────────
console.log(`\n[6-2] 카운트다운 | ${now()}`);
admin('admin_set', { program: 'game_ten', step: 0, phase: 'ready' });
const tOpen = Date.now();
st = admin('admin_set', { program: 'game_ten', step: 0, phase: 'open', countdownMs: 5000 });
check('응답 열 때 시작 시각 = 서버 시각 + 5초', Math.abs(st.payload.startAt - (tOpen + 5000)) < 200, true);
check('상태 조회에 서버 시각(now)', typeof get('state').now, 'number');
st = admin('admin_set', { program: 'game_ten', step: 0, phase: 'closed', payload: st.payload });
check('마감 때는 시작 시각을 새로 정하지 않음', Math.abs(st.payload.startAt - (tOpen + 5000)) < 200, true);
check('카운트다운 15초 같은 큰 값은 무시', admin('admin_set', { program: 'game_reaction', step: 0, phase: 'open', countdownMs: 15000 }).payload.startAt, undefined);

// ── 7-3. 별명 (2026-12-12) ──────────────────────────────────────
console.log(`\n[6-3] 별명 | ${now()}`);
post({ a: 'join', device_id: 'tabA', team: 1, nick: '  반짝이는 알파카  ' });
post({ a: 'join', device_id: 'tabB', team: 1, nick: '=HYPERLINK("x")아주아주긴별명입니다' });
post({ a: 'join', device_id: 'tabC', team: 3 });
const nickRows = Object.fromEntries(sheets.devices.data.slice(1).filter(r => r[0]).map(r => [r[0], r[4]]));
check('별명 저장: 앞뒤 공백 제거', nickRows.tabA, '반짝이는 알파카');
check('별명: = 로 시작하면 떼고 10자까지', nickRows.tabB, 'HYPERLINK(');
check('별명 없으면 빈칸', nickRows.tabC, '');
admin('admin_set', { program: 'game_ten', step: 0, phase: 'ready' });
admin('admin_set', { program: 'game_ten', step: 0, phase: 'open' });
sub('tabA', 1, 'game_ten', 0, 9.9, {});
check('집계 응답에 별명이 붙음', admin('agg', { program: 'game_ten', step: 0 }).responses.find(r => r.device === 'tabA').nick, '반짝이는 알파카');

// ── 8. 권한 · 마감 시각 · 전체 초기화 ───────────────────────────────
console.log(`\n[7] 권한 · 마감 · 초기화 | ${now()}`);
check('비밀번호 틀리면 거절', post({ a: 'agg', key: 'wrong', program: 'x', step: 0 }).reason, 'auth');
check('비밀번호 없으면 거절', post({ a: 'reset', scope: 'all' }).reason, 'auth');
admin('reset', { scope: 'all' });
g = admin('agg', { program: 'game_quiz', step: 0 });
check('전체 리셋: 점수 0 · 뽑기 0 · 참가자까지 지움', [g.totals[1], g.drawCount, JSON.stringify(g.devicesByTeam)], [0, 0, '{}']);
check('전체 리셋: 오프닝으로', get('state').program, 'opening');
check('전체 리셋: epoch · devEpoch 둘 다 증가', [JSON.parse(cache.state).epoch, JSON.parse(cache.state).devEpoch], [1, 1]);
['tabA', 'tabB'].forEach(d => post({ a: 'join', device_id: d, team: 1 }));
post({ a: 'join', device_id: 'tabC', team: 3 });
admin('admin_set', { program: 'game_quiz', step: 0, phase: 'open' });
cache['r|0|game_quiz|0|tabA'] = JSON.stringify({ ts: 1, device_id: 'tabA', team: 1, program: 'game_quiz', step: 0, value: 1, extra: { choice: 1 } }); // 초기화 전 캐시 응답이 남은 경우
check('초기화 전 캐시 응답은 무시', admin('agg', { program: 'game_quiz', step: 0 }).responses.length, 0);
['load-001', 'load-002'].forEach(d => post({ a: 'join', device_id: d, team: 2 }));
admin('reset', { scope: 'load' });
check('부하 시험 기기만 지움', admin('agg', { program: 'lobby', step: 0 }).devicesByTeam, { 1: 2, 3: 1 });
admin('reset', { scope: 'devices' });
check('접속 기기 목록 비우기', admin('agg', { program: 'lobby', step: 0 }).devicesByTeam, {});
check('비우면 devEpoch 증가', get('state').devEpoch, 2);
admin('admin_set', { program: 'vote', step: 0, phase: 'ready' });
check('상태를 바꿔도 devEpoch 유지', get('state').devEpoch, 2);
admin('reset', { scope: 'all' });
check('전체 리셋하면 devEpoch 증가', get('state').devEpoch, 3);
delete cache.state;
check('캐시 비어도 시트에서 devEpoch 복구', get('state').devEpoch, 3);

// ── 자동 진행 (2026-12-14): 시작 · 자동 마감 · 결과 자동 공개 시각 ──────────────
console.log(`\n[8] 자동 진행 | ${now()}`);
['tabA', 'tabB'].forEach(d => post({ a: 'join', device_id: d, team: 1 }));
post({ a: 'join', device_id: 'tabC', team: 3 });
admin('admin_set', { program: 'game_quiz', step: 0, phase: 'ready' });
let t0 = Date.now();
st = admin('admin_set', { program: 'game_quiz', step: 0, phase: 'open', countdownMs: 10000, openMs: 15000 });
check('10초 카운트다운 허용 · closeAt = startAt + 15초', [Math.abs(st.payload.startAt - (t0 + 10000)) < 200, st.payload.closeAt - st.payload.startAt], [true, 15000]);
const keepPl = Object.assign({}, st.payload);
st = admin('admin_set', { program: 'game_quiz', step: 0, phase: 'open', payload: keepPl, countdownMs: 10000, openMs: 15000 });
check('이미 열려 있으면 다시 안 정함', [st.payload.startAt, st.payload.closeAt], [keepPl.startAt, keepPl.closeAt]);
admin('admin_set', { program: 'game_quiz', step: 1, phase: 'ready' });
t0 = Date.now();
st = admin('admin_set', { program: 'game_quiz', step: 1, phase: 'open', openMs: 15000 });
check('카운트다운 없으면 지금부터 15초', [st.payload.startAt, Math.abs(st.payload.closeAt - (t0 + 15000)) < 200], [undefined, true]);
let cs = JSON.parse(cache.state); cs.payload.closeAt = Date.now() - 11000; cache.state = JSON.stringify(cs);
check('closeAt + 10초 뒤 제출 거절', sub('tabA', 1, 'game_quiz', 1, 2, { choice: 2 }).reason, 'closed');
cs = JSON.parse(cache.state); cs.payload.closeAt = Date.now() - 5000; cache.state = JSON.stringify(cs);
check('closeAt 직후(10초 안)는 받음', sub('tabA', 1, 'game_quiz', 1, 2, { choice: 2 }).ok, true);
t0 = Date.now();
st = admin('admin_set', { program: 'game_quiz', step: 1, phase: 'closed', payload: cs.payload, resultWaitMs: 3000 });
check('resultAt = 마감 + 3초', Math.abs(st.payload.resultAt - (t0 + 3000)) < 200, true);
admin('admin_set', { program: 'game_quiz', step: 2, phase: 'open' });
check('결과 대기 20초 같은 큰 값은 무시', admin('admin_set', { program: 'game_quiz', step: 2, phase: 'closed', resultWaitMs: 20000 }).payload.resultAt, undefined);
admin('admin_set', { program: 'fortune', step: 0, phase: 'open' });
st = admin('admin_set', { program: 'fortune', step: 1, phase: 'open', countdownMs: 10000, openMs: 120000 });
check('open → 다음 문제 open 에서도 시각을 정함', [typeof st.payload.startAt, st.payload.closeAt - st.payload.startAt], ['number', 120000]);
check('talk 프로그램 허용', admin('admin_set', { program: 'talk', step: 2, phase: 'ready', payload: { order: [1, 0, 2] } }).payload.order, [1, 0, 2]);

// ── 짝꿍 찾기 (2026-12-14): 명단의 운세 번호 · 이름 판정 ─────────────────
console.log(`\n[9] 짝꿍 찾기 | ${now()}`);
post({ a: 'join', device_id: 'tabA', team: 1, nick: '홍길동' });
post({ a: 'join', device_id: 'tabB', team: 1, nick: '김철수' });
post({ a: 'join', device_id: 'tabC', team: 3, nick: '이영희' });
const fidA = post({ a: 'draw', device_id: 'tabA' }).fortune_id;
const rost = admin('roster', {}).devices;
check('명단에 뽑은 운세 번호(fid), 안 뽑았으면 null', [rost.find(d => d.device === 'tabA').fid, rost.find(d => d.device === 'tabB').fid], [fidA, null]);
admin('admin_set', { program: 'fortune', step: 1, phase: 'open', payload: { pairs: { tabA: { p: 'tabB' }, tabB: { p: 'tabA' }, tabC: { p: 'tabA' } } } });
sub('tabA', 1, 'fortune', 1, 12.3, { name: '김 철수' });
sub('tabB', 1, 'fortune', 1, 8, { name: '아무개' });
check('짝꿍: 이름 없으면 거절', sub('tabC', 3, 'fortune', 1, 5, {}).reason, 'invalid');
check('짝꿍: 이름 21자 이상 거절', sub('tabC', 3, 'fortune', 1, 5, { name: '가'.repeat(21) }).reason, 'invalid');
const gm = admin('agg', { program: 'fortune', step: 1 });
check('짝꿍 판정: 띄어쓰기 달라도 정답 · 다른 사람은 오답', gm.responses.map(r => `${r.device}:${r.correct}`).sort(), ['tabA:true', 'tabB:false']);

// ── 추첨 (2026-12-13): 명단 · lucky 프로그램 허용 ─────────────────
console.log(`\n[추첨] | ${now()}`);
post({ a: 'join', device_id: 'rost1', team: 2, nick: '명단' });
const ro = admin('roster', {});
check('명단: 등록 기기 · 별명 · 접속 여부', [ro.ok, Array.isArray(ro.devices), ro.devices.length > 0, typeof ro.devices[0].active], [true, true, true, 'boolean']);
check('명단은 관리자만', post({ a: 'roster' }).reason, 'auth');
const lk = admin('admin_set', { program: 'lucky', step: 0, phase: 'result', payload: { winners: [{ device: 'd1', team: 1, nick: '가' }], revealAt: 1 } });
check('lucky 프로그램 허용 · 당첨자 그대로', [lk.program, lk.payload.winners[0].nick], ['lucky', '가']);

// ── 2026-12-24 (v12): 소속팀 · 한마디, 시상, 투표 후보 ─────────────────
console.log(`\n[v12] 소속팀 · 한마디 · 시상 · 투표 후보 | ${now()}`);
check('소속팀 · 한마디와 함께 등록', post({ a: 'join', device_id: 'w1', team: 2, nick: '한마디', dept: 3, word: '  =올해도\n수고했어요  ' }).ok, true);
const w1 = admin('roster', {}).devices.find(d => d.device === 'w1');
check('한마디 정리(앞뒤 공백 · 줄바꿈 · 맨 앞 = 제거) · 소속팀 번호', [w1.dept, w1.word], [3, '올해도수고했어요']);
post({ a: 'join', device_id: 'w1', team: 2, nick: '한마디', dept: 6, word: '가'.repeat(50) });
const w1b = admin('roster', {}).devices.filter(d => d.device === 'w1');
check('다시 등록하면 한 줄 · 한마디 40자까지 · 소속팀 바뀜', [w1b.length, w1b[0].dept, Array.from(w1b[0].word).length], [1, 6, 40]);
check('소속팀 범위 밖 거절', [post({ a: 'join', device_id: 'w2', team: 2, dept: 7 }).reason, post({ a: 'join', device_id: 'w2', team: 2, dept: -1 }).reason, post({ a: 'join', device_id: 'w2', team: 2, dept: 1.5 }).reason, post({ a: 'join', device_id: 'w2', team: 2, dept: 'x' }).reason], ['invalid', 'invalid', 'invalid', 'invalid']);
post({ a: 'join', device_id: 'w3', team: 2, nick: '옛화면' });
const w3 = admin('roster', {}).devices.find(d => d.device === 'w3');
check('소속팀 · 한마디 없이 등록(옛 화면)하면 0 · 빈칸', [w3.dept, w3.word], [0, '']);
const aw = admin('admin_set', { program: 'award', step: 2, phase: 'result', payload: { names: ['가', '나'] } });
check('award 프로그램 허용 · 받는 사람 그대로', [aw.program, aw.step, aw.payload.names], ['award', 2, ['가', '나']]);
admin('admin_set', { program: 'vote', step: 0, phase: 'open', payload: { candidates: ['가', '나', '다'] } });
check('투표: 후보 번호 안이면 받고 밖이면 거절', [sub('w1', 2, 'vote', 0, 3).ok, sub('w3', 2, 'vote', 0, 4).reason, sub('w3', 2, 'vote', 0, 0).reason], [true, 'invalid', 'invalid']);
check('투표 집계: 후보 번호 그대로', admin('agg', { program: 'vote', step: 0 }).responses.map(r => r.value), [3]);

props.CLOSE_AT = '2000-01-01T00:00:00+09:00';
delete cache.props;
check('CLOSE_AT 지나면 참가 거절', post({ a: 'join', device_id: 'tabA', team: 1 }).reason, 'closed');
check('CLOSE_AT 지나면 뽑기 거절', post({ a: 'draw', device_id: 'new' }).reason, 'closed');

// ── 결과 요약 ──────────────────────────────────────────────────
// ── 2026-12-25 (v13): 생년월일 · 새 프로그램 ─────────────────────────
props.CLOSE_AT = '';
delete cache.props;
admin('reset', { scope: 'all' });
const J = o => post(Object.assign({ a: 'join', team: 1, nick: '가' }, o));
check('생년월일 등록 · 안 보내면 0', [J({ device_id: 'b1', birth: 19900315 }).ok, J({ device_id: 'b2' }).ok], [true, true]);
check('없는 날짜는 거절', [J({ device_id: 'b3', birth: 19990229 }).reason, J({ device_id: 'b3', birth: '=1' }).reason], ['invalid', 'invalid']);
check('명단에 생년월일 · 집계에는 인원수만', [admin('roster', {}).devices.map(d => d.birth), admin('agg', { program: 'fortune', step: 0 }).birthCount], [[19900315, 0], 1]);
check('다시 등록하면 고쳐짐', [J({ device_id: 'b2', birth: 20000229 }).ok, admin('roster', {}).devices.map(d => d.birth)], [true, [19900315, 20000229]]);
check('MBTI: 맞는 값만 · 안 보내면 빈칸', [J({ device_id: 'b1', birth: 19900315, mbti: 'ENFP' }).ok, J({ device_id: 'b1', mbti: 'XXXX' }).reason, admin('roster', {}).devices.map(d => d.mbti)], [true, 'invalid', ['ENFP', '']]);
check('새 프로그램으로 이동', ['opening', 'dress', 'dinner', 'award2'].map(p => admin('admin_set', { program: p, step: 0, phase: 'ready', payload: {} }).program), ['opening', 'dress', 'dinner', 'award2']);

console.log(`\n결과 | 일치 ${pass}건, 불일치 ${fail}건 | ${now()}`);
