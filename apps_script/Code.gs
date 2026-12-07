// 연말 행사 응답 서버 (설계 문서 5장)
// 스프레드시트에 붙인 Apps Script 프로젝트에 이 파일 내용을 그대로 붙여 넣는다.
// 처음 한 번 setup() 을 실행해 시트를 만들고, 스크립트 속성을 넣은 뒤 웹 앱으로 배포한다.
//
// 스크립트 속성
//   ADMIN_KEY      관리자 비밀번호
//   CLOSE_AT       응답 수신 마감 시각 (예: 2026-12-19T23:59:00+09:00). 비우면 마감 없음
//   ANSWERS        정답 JSON (예: {"quiz":[2,0,1],"zoom":[],"price":[]})
//   TEAM_COUNT     조 수 (기본 8)
//   FORTUNE_COUNT  운세 문구 수 (fortunes.json 의 id 가 1..N 이어야 함)

// ── 1. 설정 ─────────────────────────────────────────────────
var SHEETS = {
  state: ['rev', 'program', 'step', 'phase', 'phaseAt', 'payload', 'live', 'updated_at'],
  devices: ['device_id', 'team', 'joined_at', 'last_join_at'],
  responses: ['ts', 'device_id', 'team', 'program', 'step', 'value', 'extra'],
  results: ['key', 'program', 'step', 'team_points', 'updated_at'],
  adjustments: ['ts', 'team', 'delta'],
  fortune_draws: ['ts', 'device_id', 'fortune_id'],
  log: ['ts', 'action', 'detail']
};
var PROGRAMS = ['lobby', 'vote', 'fortune', 'game_reaction', 'game_ten', 'game_shake', 'game_balance', 'game_price', 'game_quiz', 'game_zoom', 'end'];
var PHASES = ['ready', 'open', 'closed', 'result'];
var CACHE_SEC = 21600;   // CacheService 최대 보관 시간 (기본 600초라 꼭 지정)
var LOCK_MS = 2000;      // 잠금 대기 최대 (길면 동시 실행 수를 잡아먹음)
var LATE_MS = 10000;     // 마감 뒤 늦은 응답 허용
var PROPS_CACHE_SEC = 60; // 스크립트 속성을 캐시에 두는 시간 (속성 읽기 한도 절약)

// ── 2. 시트 만들기 (처음 한 번 직접 실행) ───────────────────────────
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]);
  });
  CacheService.getScriptCache().remove('state');
  Logger.log('시트 준비 완료: ' + Object.keys(SHEETS).join(', '));
}

// ── 3. 공통 도구 ─────────────────────────────────────────────
function sheet(name) { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name); }
function rows(name) { return sheet(name).getDataRange().getValues().slice(1); }
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function props() {
  var cache = CacheService.getScriptCache();
  var c = cache.get('props');
  if (c) return JSON.parse(c);
  var p = PropertiesService.getScriptProperties().getProperties();
  cache.put('props', JSON.stringify(p), PROPS_CACHE_SEC);
  return p;
}
function teamCount() { return Number(props().TEAM_COUNT || 8); }
function closedForGood() {
  var at = props().CLOSE_AT;
  return at ? Date.now() > new Date(at).getTime() : false;
}

// 잠금: 2초 안에 못 얻으면 busy 를 돌려주고, 휴대폰이 다시 보낸다
function withLock(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_MS)) return { ok: false, reason: 'busy' };
  try { return fn(); } finally { lock.releaseLock(); }
}

// 입력 확인: 시트에 수식이 들어가거나 엉뚱한 값이 쌓이지 않게
function validDevice(d) { return typeof d === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(d); }
function validTeam(t) { return t === Math.floor(t) && t >= 1 && t <= teamCount(); }

// ── 4. 진행 상태: 캐시에서 읽고, 없으면 시트에서 ─────────────────────
function defaultState() { return { rev: 0, program: 'lobby', step: 0, phase: 'ready', phaseAt: Date.now(), payload: {}, live: {} }; }
function readState() {
  var cache = CacheService.getScriptCache();
  var c = cache.get('state');
  if (c) return JSON.parse(c);
  var v = sheet('state').getDataRange().getValues();
  var s = defaultState();
  if (v.length >= 2 && v[1][0] !== '') {
    var r = v[1];
    s = { rev: Number(r[0]), program: String(r[1]), step: Number(r[2]), phase: String(r[3]), phaseAt: Number(r[4]),
          payload: JSON.parse(r[5] || '{}'), live: JSON.parse(r[6] || '{}') };
  }
  cache.put('state', JSON.stringify(s), CACHE_SEC);
  return s;
}
function writeState(s) {
  sheet('state').getRange(2, 1, 1, 8).setValues([[s.rev, s.program, s.step, s.phase, s.phaseAt,
    JSON.stringify(s.payload), JSON.stringify(s.live), new Date()]]);
  CacheService.getScriptCache().put('state', JSON.stringify(s), CACHE_SEC);
}

// 조별 누적 점수 = results 의 점수 합 + 수동 조정 합
function totals() {
  var sum = {};
  for (var t = 1; t <= teamCount(); t++) sum[t] = 0;
  rows('results').forEach(function (r) {
    JSON.parse(r[3] || '[]').forEach(function (x) { if (sum[x.team] !== undefined) sum[x.team] += Number(x.points); });
  });
  rows('adjustments').forEach(function (r) { if (sum[r[1]] !== undefined) sum[r[1]] += Number(r[2]); });
  return sum;
}

// 시트에서 조건에 맞는 줄을 지운다 (머리줄은 남김)
function removeRows(name, keep) {
  var sh = sheet(name);
  var v = sh.getDataRange().getValues();
  var head = v[0];
  var rest = v.slice(1).filter(keep);
  if (v.length > 1) sh.getRange(2, 1, v.length - 1, head.length).clearContent();
  if (rest.length) sh.getRange(2, 1, rest.length, head.length).setValues(rest);
}

// ── 5. 참석자 호출 ───────────────────────────────────────────
function join(b) {
  if (closedForGood()) return { ok: false, reason: 'closed' };
  if (!validDevice(b.device_id) || !validTeam(b.team)) return { ok: false, reason: 'invalid' };
  return withLock(function () {
    var sh = sheet('devices');
    var v = sh.getDataRange().getValues();
    for (var i = 1; i < v.length; i++) {
      if (v[i][0] === b.device_id) {
        sh.getRange(i + 1, 2, 1, 3).setValues([[b.team, v[i][2], Date.now()]]);
        return { ok: true };
      }
    }
    sh.appendRow([b.device_id, b.team, Date.now(), Date.now()]);
    return { ok: true };
  });
}

function submit(b) {
  if (closedForGood()) return { ok: false, reason: 'closed' };
  if (!validDevice(b.device_id) || !validTeam(b.team)) return { ok: false, reason: 'invalid' };
  // 상태 확인은 잠금 없이 캐시에서
  var s = readState();
  var same = s.program === b.program && s.step === b.step;
  var lateOk = s.phase === 'closed' && Date.now() - s.phaseAt <= LATE_MS;
  if (!same || !(s.phase === 'open' || lateOk)) return { ok: false, reason: 'closed' };
  var value = JSON.stringify(b.value === undefined ? null : b.value);
  var extra = JSON.stringify(b.extra || {});
  if (value.length > 200 || extra.length > 500) return { ok: false, reason: 'invalid' };

  return withLock(function () {
    // 값은 JSON 문자열로 저장: 숫자 · 문자 구분이 유지되고, = 로 시작하지 않아 수식으로 읽히지 않는다
    sheet('responses').appendRow([Date.now(), b.device_id, b.team, b.program, b.step, value, extra]);
    // 가격 맞히기는 조별 제출값을 live 로 알린다 (rev 그대로)
    if (b.program === 'game_price') {
      var st = readState();
      st.live = st.live || {};
      st.live.price = st.live.price || {};
      st.live.price[b.team] = b.value;
      writeState(st);
    }
    return { ok: true };
  });
}

function draw(b) {
  if (closedForGood()) return { ok: false, reason: 'closed' };
  if (!validDevice(b.device_id)) return { ok: false, reason: 'invalid' };
  return withLock(function () {
    var v = rows('fortune_draws');
    for (var i = 0; i < v.length; i++) if (v[i][1] === b.device_id) return { fortune_id: Number(v[i][2]) };
    var n = Number(props().FORTUNE_COUNT || 0);
    var used = {};
    v.forEach(function (r) { used[r[2]] = true; });
    var pool = [];
    for (var id = 1; id <= n; id++) if (!used[id]) pool.push(id);
    if (!pool.length) for (var j = 1; j <= n; j++) pool.push(j); // 모두 뽑혔으면 전체에서
    var pick = pool[Math.floor(Math.random() * pool.length)];
    sheet('fortune_draws').appendRow([Date.now(), b.device_id, pick]);
    return { fortune_id: pick };
  });
}

// ── 6. 관리자 호출 ───────────────────────────────────────────
function adminSet(b) {
  if (PROGRAMS.indexOf(b.program) < 0 || PHASES.indexOf(b.phase) < 0) return { ok: false, reason: 'invalid' };
  return withLock(function () {
    var s = readState();
    var moved = s.program !== b.program || s.step !== b.step;
    var next = {
      rev: s.rev + 1, program: b.program, step: Number(b.step), phase: b.phase,
      phaseAt: (moved || s.phase !== b.phase) ? Date.now() : s.phaseAt,
      payload: b.payload || {},
      live: moved ? {} : (s.live || {})
    };
    // 결과 공개: 문제별 점수를 덮어쓰고(두 번 눌러도 한 번만 반영) 누적 점수를 붙인다
    if (b.phase === 'result' && next.payload.result) {
      if (next.payload.result.ranks) {
        var key = b.program + '|' + b.step;
        var points = next.payload.result.ranks.map(function (r) { return { team: r.team, points: r.points }; });
        removeRows('results', function (r) { return r[0] !== key; });
        sheet('results').appendRow([key, b.program, b.step, JSON.stringify(points), new Date()]);
      }
      next.payload.result.totals = totals();
    }
    writeState(next);
    sheet('log').appendRow([new Date(), 'admin_set', b.program + ' ' + b.step + ' ' + b.phase]);
    return next;
  });
}

function agg(b) {
  var devicesByTeam = {};
  rows('devices').forEach(function (r) { devicesByTeam[r[1]] = (devicesByTeam[r[1]] || 0) + 1; });

  var answers = JSON.parse(props().ANSWERS || '{}');
  var key = { game_quiz: 'quiz', game_zoom: 'zoom', game_price: 'price' }[b.program];
  var answer = key && answers[key] ? answers[key][b.step] : undefined;

  // 기기별 마지막 응답만
  var last = {};
  rows('responses').forEach(function (r) {
    if (r[3] !== b.program || Number(r[4]) !== Number(b.step)) return;
    if (!last[r[1]] || Number(r[0]) >= last[r[1]].ts) {
      last[r[1]] = { device: r[1], team: Number(r[2]), ts: Number(r[0]), value: JSON.parse(r[5]), extra: JSON.parse(r[6] || '{}') };
    }
  });
  var responses = Object.keys(last).map(function (d) {
    var row = last[d];
    if (answer !== undefined && b.program === 'game_price') row.error = Math.abs(row.value - answer);
    else if (answer !== undefined) row.correct = row.extra.choice === answer;
    return row;
  });
  return { devicesByTeam: devicesByTeam, responses: responses, answer: answer, totals: totals(), drawCount: rows('fortune_draws').length };
}

function score(b) {
  if (!validTeam(Number(b.team)) || [-5, -1, 1, 5].indexOf(Number(b.delta)) < 0) return { ok: false, reason: 'invalid' };
  return withLock(function () {
    sheet('adjustments').appendRow([Date.now(), Number(b.team), Number(b.delta)]);
    return totals();
  });
}

function redo(b) {
  var r = withLock(function () {
    removeRows('responses', function (r) { return !(r[3] === b.program && Number(r[4]) === Number(b.step)); });
    removeRows('results', function (r) { return r[0] !== b.program + '|' + b.step; });
    return { ok: true };
  });
  if (r.ok === false) return r;
  return adminSet({ program: b.program, step: Number(b.step), phase: 'ready', payload: {} });
}

function reset(b) {
  if (b.scope === 'step') {
    var s = readState();
    return redo({ program: s.program, step: s.step });
  }
  // 전체 초기화: 접속 기기 목록은 남긴다 (참석자 휴대폰은 조를 기억하고 있으므로)
  return withLock(function () {
    ['responses', 'results', 'adjustments', 'fortune_draws', 'log'].forEach(function (name) {
      removeRows(name, function () { return false; });
    });
    var s = defaultState();
    s.rev = readState().rev + 1;
    writeState(s);
    return { ok: true };
  });
}

// ── 7. 웹 앱 입구 ────────────────────────────────────────────
function doGet(e) {
  var a = e && e.parameter ? e.parameter.a : '';
  if (a === 'state') return out(readState());
  return out({ ok: false, reason: 'unknown' });
}

function doPost(e) {
  var b = JSON.parse(e.postData.contents);
  if (b.a === 'join') return out(join(b));
  if (b.a === 'submit') return out(submit(b));
  if (b.a === 'draw') return out(draw(b));

  // 여기부터 관리자만
  if (!props().ADMIN_KEY || b.key !== props().ADMIN_KEY) return out({ ok: false, reason: 'auth' });
  if (b.a === 'admin_set') return out(adminSet(b));
  if (b.a === 'agg') return out(agg(b));
  if (b.a === 'score') return out(score(b));
  if (b.a === 'redo') return out(redo(b));
  if (b.a === 'reset') return out(reset(b));
  return out({ ok: false, reason: 'unknown' });
}
