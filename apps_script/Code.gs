// 연말 행사 응답 서버 (설계 문서 5장)
// 스프레드시트에 붙인 Apps Script 프로젝트에 이 파일 내용을 그대로 붙여 넣는다.
// 처음 한 번 setup() 을 실행해 시트를 만들고, 스크립트 속성을 넣은 뒤 웹 앱으로 배포한다.
//
// 스크립트 속성
//   ADMIN_KEY      관리자 비밀번호
//   CLOSE_AT       응답 수신 마감 시각 (예: 2026-12-19T23:59:00+09:00). 비우면 마감 없음
//   ANSWERS        정답 JSON (예: {"quiz":[2,0,1],"zoom":[],"price":[[15000,22000,4000]]})
//                  price 는 문제마다 숫자(정답 하나) 또는 제품별 가격 배열(합계가 정답, 결과 때 제품별 가격 공개)
//   TEAM_COUNT     팀 수 (없으면 30까지 받음. 화면의 팀 목록은 data/config.json 의 teams)
//   FORTUNE_COUNT  운세 문구 수 (fortunes.json 의 id 가 1..N 이어야 함)
//   DEPT_COUNT     소속팀 수 (없으면 6. 화면의 소속팀 목록은 data/config.json 의 depts)
//
// 2026-12-24 (v12): 참가 등록에 소속팀(dept) · 한마디(word), 시상(award) 프로그램, 투표 후보 번호 확인

// 2026-12-25 (v13): 참가 등록에 생년월일(birth, 숫자 YYYYMMDD · 0 = 안 적음), 1부 화면(opening · dress · dinner)과 레크레이션 시상(award2), 초기화하면 오프닝부터
// 2026-12-25 (v14): 참가 등록에 MBTI(mbti, 빈칸 = 안 적음)

// ── 1. 설정 ─────────────────────────────────────────────────
var SHEETS = {
  state: ['rev', 'program', 'step', 'phase', 'phaseAt', 'payload', 'live', 'updated_at', 'epoch', 'devEpoch', 'cleared'],
  devices: ['device_id', 'team', 'joined_at', 'last_join_at', 'nick', 'dept', 'word', 'birth', 'mbti'],
  responses: ['ts', 'device_id', 'team', 'program', 'step', 'value', 'extra'],
  results: ['key', 'program', 'step', 'team_points', 'updated_at'],
  adjustments: ['ts', 'team', 'delta'],
  fortune_draws: ['ts', 'device_id', 'fortune_id'],
  log: ['ts', 'action', 'detail']
};
// lucky: 추첨 (2026-12-13, 순서표 밖에서 언제든 끼워 넣음. 당첨자는 관리자 화면이 뽑아 payload 로 넘긴다)
// talk: 팀별 소회 · 다짐 (2026-12-14, 응답 없음. step = 지금 말하는 팀 순번, payload.order = 섞은 순서)
// award: 시상 (2026-12-24, 응답 없음. step = 시상 번호, 결과 단계의 payload.names = 받는 사람)
// opening · dress · dinner: 1부 화면, award2: 2부 레크레이션 시상 (2026-12-25, 모두 응답 없음)
var PROGRAMS = ['opening', 'dress', 'dinner', 'award2', 'lobby', 'talk', 'vote', 'award', 'fortune', 'game_reaction', 'game_ten', 'game_shake', 'game_balance', 'game_price', 'game_quiz', 'game_zoom', 'end', 'lucky'];
var PHASES = ['ready', 'open', 'closed', 'result'];
var CACHE_SEC = 21600;   // CacheService 최대 보관 시간 (기본 600초라 꼭 지정)
var LOCK_MS = 2000;      // 잠금 대기 최대 (길면 동시 실행 수를 잡아먹음)
var LATE_MS = 10000;     // 마감 뒤 늦은 응답 허용
var PROPS_CACHE_SEC = 60; // 스크립트 속성을 캐시에 두는 시간 (속성 읽기 한도 절약)
var ACTIVE_MS = 15000;    // 이 시간 안에 상태를 조회한 기기를 «지금 접속 중» 으로 센다
var HB_CACHE_SEC = 120;   // 마지막 조회 시각을 캐시에 두는 시간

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
function teamCount() { return Number(props().TEAM_COUNT || 30); }
function deptCount() { return Number(props().DEPT_COUNT || 6); }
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
function isNum(x) { return typeof x === 'number' && isFinite(x); }
// 이름(칸 이름은 nick 그대로): 앞뒤 공백 · 줄바꿈 · 제어문자를 빼고 10자까지. 시트가 수식으로 읽지 않게 = + - @ 로 시작하면 뗀다
function cleanText(n, max) {
  if (typeof n !== 'string') return '';
  var s = n.replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/^[=+\-@]+/, '').trim();
  return Array.from(s).slice(0, max).join('');
}
function cleanNick(n) { return cleanText(n, 10); }
// 한마디('26년 소감): 이름과 같은 정리 규칙, 40자까지
function cleanWord(n) { return cleanText(n, 40); }
// 소속팀 번호: 0 = 아직 안 고름, 1..DEPT_COUNT. 범위 밖은 거절
function validDept(d) { return d === Math.floor(d) && d >= 0 && d <= deptCount(); }
// 생년월일: 0(안 적음) 또는 실제로 있는 날짜 YYYYMMDD (js/scoring.js 의 validBirth 와 같게)
function validBirth(n) {
  if (n === 0) return true;
  if (n !== Math.floor(n)) return false;
  var y = Math.floor(n / 10000), m = Math.floor(n / 100) % 100, d = n % 100;
  if (y < 1930 || y > 2012 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}
function validValue(program, v, extra) {
  extra = extra || {};
  if (program === 'vote') return v === Math.floor(v) && v >= 1 && v <= 300;   // 후보 번호 (2026-12-25: 사진을 올린 사람 모두가 후보)
  if (program === 'game_balance') return v === 'a' || v === 'b';
  if (program === 'game_quiz') return isNum(v) && [0, 1, 2, 3].indexOf(extra.choice) >= 0;
  if (program === 'game_zoom') return isNum(v) && v >= 0 && v < 3600 && [0, 1, 2, 3].indexOf(extra.choice) >= 0;
  if (program === 'game_price') return isNum(v) && v > 0 && v < 1e9;
  if (program === 'game_reaction') return isNum(v) && v >= 0 && v < 60000;
  if (program === 'game_ten') return isNum(v) && v >= 0 && v < 3600;
  if (program === 'game_shake') return isNum(v) && v >= 0 && v < 10000;
  // 짝꿍 찾기(운세 문제 1): 걸린 초 + 적은 이름
  if (program === 'fortune') return isNum(v) && v >= 0 && v <= 3600 && typeof extra.name === 'string' && extra.name.length <= 20;
  return false;
}
// 이름 비교: 띄어쓰기를 모두 빼고 소문자로 (짝꿍 찾기 판정, js/scoring.js 의 nameKey 와 같게)
function nameKey(s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); }

// 응답 캐시 키: 문제 + 기기마다 한 칸이라 서로 겹치지 않아 잠금이 필요 없다
// epoch 는 전체 초기화 때 1씩 늘려, 그 전 캐시 응답을 한꺼번에 무시한다
function respKey(epoch, program, step, device) { return ['r', epoch, program, step, device].join('|'); }
function cacheGetAll(keys) {
  var cache = CacheService.getScriptCache();
  var outAll = {};
  for (var i = 0; i < keys.length; i += 100) {
    var part = cache.getAll(keys.slice(i, i + 100));
    Object.keys(part).forEach(function (k) { outAll[k] = part[k]; });
  }
  return outAll;
}
function cacheRemoveAll(keys) {
  var cache = CacheService.getScriptCache();
  for (var i = 0; i < keys.length; i += 100) cache.removeAll(keys.slice(i, i + 100));
}
function deviceIds() { return rows('devices').map(function (r) { return String(r[0]); }); }

// ── 4. 진행 상태: 캐시에서 읽고, 없으면 시트에서 ─────────────────────
// devEpoch: 접속 기기 목록을 비울 때 1 증가. 휴대폰은 이 값이 바뀌면 참가 등록을 다시 한다
// cleared: «다시 하기» 로 문제 응답을 지운 시각 { 'program|step': ms }. 그 전에 쓰인 캐시 응답은 집계에서 버린다
function defaultState() { return { rev: 0, program: 'opening', step: 0, phase: 'ready', phaseAt: Date.now(), payload: {}, live: {}, epoch: 0, devEpoch: 0, cleared: {} }; }
function readState() {
  var cache = CacheService.getScriptCache();
  var c = cache.get('state');
  if (c) return JSON.parse(c);
  var v = sheet('state').getDataRange().getValues();
  var s = defaultState();
  if (v.length >= 2 && v[1][0] !== '') {
    var r = v[1];
    s = { rev: Number(r[0]), program: String(r[1]), step: Number(r[2]), phase: String(r[3]), phaseAt: Number(r[4]),
          payload: JSON.parse(r[5] || '{}'), live: JSON.parse(r[6] || '{}'), epoch: Number(r[8] || 0), devEpoch: Number(r[9] || 0),
          cleared: JSON.parse(r[10] || '{}') };
  }
  cache.put('state', JSON.stringify(s), CACHE_SEC);
  return s;
}
function writeState(s) {
  sheet('state').getRange(2, 1, 1, 11).setValues([[s.rev, s.program, s.step, s.phase, s.phaseAt,
    JSON.stringify(s.payload), JSON.stringify(s.live), new Date(), s.epoch || 0, s.devEpoch || 0, JSON.stringify(s.cleared || {})]]);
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
  // 소속팀 · 한마디 (2026-12-24). 옛 화면처럼 안 보내면 0 · 빈칸
  var dept = b.dept === undefined || b.dept === null ? 0 : Number(b.dept);
  if (!validDept(dept)) return { ok: false, reason: 'invalid' };
  var birth = b.birth === undefined || b.birth === null ? 0 : Number(b.birth);
  if (!validBirth(birth)) return { ok: false, reason: 'invalid' };
  var mbti = b.mbti === undefined || b.mbti === null ? '' : b.mbti;
  if (mbti !== '' && !(typeof mbti === 'string' && /^[EI][NS][FT][PJ]$/.test(mbti))) return { ok: false, reason: 'invalid' };
  return withLock(function () {
    var sh = sheet('devices');
    var v = sh.getDataRange().getValues();
    var nick = cleanNick(b.nick);
    var word = cleanWord(b.word);
    for (var i = 1; i < v.length; i++) {
      if (v[i][0] === b.device_id) {
        sh.getRange(i + 1, 2, 1, 8).setValues([[b.team, v[i][2], Date.now(), nick, dept, word, birth, mbti]]);
        return { ok: true };
      }
    }
    sh.appendRow([b.device_id, b.team, Date.now(), Date.now(), nick, dept, word, birth, mbti]);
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
  // 자동 마감 시각(closeAt)이 지나고 10초가 넘으면, 진행자가 아직 마감 전이어도 거절
  if (s.payload && s.payload.closeAt && Date.now() > s.payload.closeAt + LATE_MS) return { ok: false, reason: 'closed' };
  if (!validValue(b.program, b.value, b.extra)) return { ok: false, reason: 'invalid' };
  // 드레스코드 투표: 진행자가 넣은 후보(payload.candidates)가 있으면 후보 번호(1..후보 수)만 받는다
  if (b.program === 'vote' && s.payload && Object.prototype.toString.call(s.payload.candidates) === '[object Array]' &&
      b.value > s.payload.candidates.length) return { ok: false, reason: 'invalid' };
  var rec = { ts: Date.now(), device_id: b.device_id, team: b.team, program: b.program, step: b.step,
              value: b.value === undefined ? null : b.value, extra: b.extra || {} };
  var json = JSON.stringify(rec);
  if (json.length > 1000) return { ok: false, reason: 'invalid' };

  // 잠금 없이 캐시에 기기별 한 칸 (같은 기기가 다시 보내면 덮어써 마지막 것만 남는다)
  // 시트로 옮겨 적는 일은 관리자 집계(agg)가 한다
  CacheService.getScriptCache().put(respKey(s.epoch || 0, b.program, b.step, b.device_id), json, CACHE_SEC);
  // 가격 맞히기도 이제 사람마다 답한다 (2026-12-12). 조별 제출값(live) 을 쓰지 않아 잠금이 필요 없다
  return { ok: true };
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
  return withLock(function () { return adminSetLocked(b); });
}
// 잠금 안에서 부른다. b.rev 가 오면 서버 rev 와 같을 때만 바꾼다
function adminSetLocked(b) {
    var s = readState();
    if (b.rev !== undefined && Number(b.rev) !== s.rev) return { ok: false, reason: 'stale', state: s };
    var moved = s.program !== b.program || s.step !== b.step;
    var next = {
      rev: s.rev + 1, program: b.program, step: Number(b.step), phase: b.phase,
      phaseAt: (moved || s.phase !== b.phase) ? Date.now() : s.phaseAt,
      payload: b.payload || {},
      live: (moved || b.clearLive) ? {} : (s.live || {}),
      epoch: s.epoch || 0,
      devEpoch: s.devEpoch || 0,
      cleared: s.cleared || {}
    };
    if (b.clearedKey) next.cleared[b.clearedKey] = Date.now();
    // 시각은 모두 서버 시계로 정한다 (2026-12-14 자동 진행)
    //  응답을 여는 순간: 시작(startAt = 지금 + 카운트다운) · 자동 마감(closeAt = 시작 + 응답 시간)
    //  마감하는 순간: 결과 자동 공개(resultAt = 지금 + 대기)
    //  «|| moved» : 운세 문제0 open → 문제1 open 처럼 open 에서 open 으로 넘어갈 때도 새로 정한다
    var nowMs = Date.now();
    var cd = Number(b.countdownMs || 0), openMs = Number(b.openMs || 0), waitMs = Number(b.resultWaitMs || 0);
    if (b.phase === 'open' && (s.phase !== 'open' || moved)) {
      var useCd = cd > 0 && cd <= 10000;
      var start = nowMs + (useCd ? cd : 0);
      if (useCd) next.payload.startAt = start;
      if (openMs > 0 && openMs <= 600000) next.payload.closeAt = start + openMs;
    }
    if (b.phase === 'closed' && (s.phase !== 'closed' || moved) && waitMs > 0 && waitMs <= 15000) next.payload.resultAt = nowMs + waitMs;
    // 결과 공개: 문제별 점수를 덮어쓰고(두 번 눌러도 한 번만 반영) 누적 점수를 붙인다
    if (b.phase === 'result' && next.payload.result) {
      if (next.payload.result.ranks) {
        var key = b.program + '|' + b.step;
        var points = next.payload.result.ranks.map(function (r) { return { team: r.team, points: r.points }; });
        // 2026-12-24 속도: 시트 전체를 지우고 다시 쓰지 않고, 같은 키 줄만 그 자리에서 고친다 (없으면 한 줄 추가)
        var rsh = sheet('results');
        var nRes = rsh.getLastRow() - 1;
        var keys = nRes > 0 ? rsh.getRange(2, 1, nRes, 1).getValues() : [];
        var at = -1;
        for (var ki = 0; ki < keys.length; ki++) if (keys[ki][0] === key) { at = ki; break; }
        var line = [key, b.program, b.step, JSON.stringify(points), new Date()];
        if (at >= 0) rsh.getRange(at + 2, 1, 1, 5).setValues([line]);
        else rsh.appendRow(line);
      }
      next.payload.result.totals = totals();
    }
    writeState(next);
    sheet('log').appendRow([new Date(), 'admin_set', b.program + ' ' + b.step + ' ' + b.phase]);
    return next;
}

// 명단: 등록된 기기 · 팀 · 이름 · 지금 접속 중 여부 · 뽑은 운세 번호(fid) · 소속팀 · 한마디 (관리자만, 추첨 · 짝꿍 짓기 · 팀별 소회 카드)
function roster() {
  var devRows = rows('devices');
  var hb = cacheGetAll(devRows.map(function (r) { return 'hb|' + r[0]; }));
  var fidOf = {};
  rows('fortune_draws').forEach(function (r) { if (r[1] !== '' && !(String(r[1]) in fidOf)) fidOf[String(r[1])] = Number(r[2]); });
  var nowMs = Date.now();
  return {
    ok: true,
    devices: devRows.map(function (r) {
      var d = String(r[0]);
      return { device: d, team: Number(r[1]), nick: String(r[4] || ''), active: nowMs - Number(hb['hb|' + r[0]] || 0) <= ACTIVE_MS,
               fid: d in fidOf ? fidOf[d] : null, dept: Number(r[5] || 0), word: String(r[6] === undefined ? '' : r[6]), birth: Number(r[7] || 0), mbti: String(r[8] || '') };
    })
  };
}

function agg(b) {
  var devicesByTeam = {};
  var devRows = rows('devices');
  var nickOf = {};
  devRows.forEach(function (r) { nickOf[String(r[0])] = String(r[4] || ''); });
  devRows.forEach(function (r) { devicesByTeam[r[1]] = (devicesByTeam[r[1]] || 0) + 1; });

  // 등록된 기기 중 최근 ACTIVE_MS 안에 조회한 기기 = 지금 접속 중
  var activeByTeam = {};
  var hb = cacheGetAll(devRows.map(function (r) { return 'hb|' + r[0]; }));
  var nowMs = Date.now();
  devRows.forEach(function (r) {
    var t = Number(hb['hb|' + r[0]] || 0);
    if (nowMs - t <= ACTIVE_MS) activeByTeam[r[1]] = (activeByTeam[r[1]] || 0) + 1;
  });

  var answers = JSON.parse(props().ANSWERS || '{}');
  var key = { game_quiz: 'quiz', game_zoom: 'zoom', game_price: 'price' }[b.program];
  var answer = key && answers[key] ? answers[key][b.step] : undefined;
  // 가격: 제품별 가격 배열이면 합계가 정답, 배열은 결과 공개 때 제품별 가격으로 보인다
  var answerItems;
  if (Object.prototype.toString.call(answer) === '[object Array]') {
    answerItems = answer.map(Number);
    answer = answerItems.reduce(function (s, x) { return s + x; }, 0);
  }

  // 2026-12-24 속도: 2초마다 부르는 집계는 읽기만 한다 (잠금 · 시트 쓰기 없음 → 결과 공개 · 참가 등록과 잠금 다툼이 없다)
  // 결과 공개 직전 집계(b.save)만 잠금을 잡고 캐시 응답을 시트로 옮겨 적는다.
  // 잠금 안에서 읽어야 다시 하기 · 전체 초기화가 응답을 지우는 사이에 옛 캐시를 시트에 되살리지 않는다
  var lock = b.save ? LockService.getScriptLock() : null;
  var locked = lock ? lock.tryLock(LOCK_MS) : false;
  var fromCache = {};
  var fromSheet = {};
  try {
    // 1) 캐시에서 등록 기기 전체의 응답을 한 번에 읽는다. 지운 시각 이전 기록은 버린다
    var st = readState();
    var epoch = st.epoch || 0;
    var clearedAt = (st.cleared || {})[b.program + '|' + Number(b.step)] || 0;
    var cached = cacheGetAll(devRows.map(function (r) { return String(r[0]); }).map(function (d) { return respKey(epoch, b.program, b.step, d); }));
    Object.keys(cached).forEach(function (k) {
      var r = JSON.parse(cached[k]);
      if (r.ts >= clearedAt) fromCache[r.device_id] = r;
    });

    // 2) 시트에 있는 응답(기기별 마지막)을 읽고, 캐시에만 있는 새 응답을 시트로 옮겨 적는다
    rows('responses').forEach(function (r) {
      if (r[3] !== b.program || Number(r[4]) !== Number(b.step)) return;
      var rec = { ts: Number(r[0]), device_id: String(r[1]), team: Number(r[2]), value: JSON.parse(r[5]), extra: JSON.parse(r[6] || '{}') };
      if (!fromSheet[rec.device_id] || rec.ts >= fromSheet[rec.device_id].ts) fromSheet[rec.device_id] = rec;
    });
    if (locked) {
      var newRows = Object.keys(fromCache).map(function (d) { return fromCache[d]; })
        .filter(function (r) { return !fromSheet[r.device_id] || r.ts > fromSheet[r.device_id].ts; })
        // 값은 JSON 문자열로 저장: 숫자 · 문자 구분이 유지되고, = 로 시작하지 않아 수식으로 읽히지 않는다
        .map(function (r) { return [r.ts, r.device_id, r.team, r.program, r.step, JSON.stringify(r.value), JSON.stringify(r.extra)]; });
      if (newRows.length) {
        var sh = sheet('responses');
        sh.getRange(sh.getLastRow() + 1, 1, newRows.length, 7).setValues(newRows);
      }
    }
  } finally { if (locked) lock.releaseLock(); }

  // 3) 기기별로 캐시 · 시트 중 더 늦은 것 (캐시가 지워져도 시트 것이 남는다)
  var last = {};
  [fromSheet, fromCache].forEach(function (src) {
    Object.keys(src).forEach(function (d) {
      var r = src[d];
      if (!last[d] || r.ts >= last[d].ts) last[d] = { device: d, team: Number(r.team), ts: r.ts, value: r.value, extra: r.extra || {} };
    });
  });
  // 짝꿍 찾기(운세 문제 1): 상태의 pairs[기기].p = 상대 기기. 적은 이름이 상대 이름과 같으면 정답
  var cur = readState();
  var pairs = (b.program === 'fortune' && Number(b.step) === 1 && cur.program === 'fortune' && cur.payload) ? cur.payload.pairs : null;
  var responses = Object.keys(last).map(function (d) {
    var row = last[d];
    row.nick = nickOf[d] || ''; // 개인 순위 표시용 이름
    if (answer !== undefined && b.program === 'game_price') row.error = Math.abs(row.value - answer);
    else if (answer !== undefined) row.correct = row.extra.choice === answer;
    if (pairs) {
      var key2 = nameKey(row.extra.name);
      row.correct = !!pairs[d] && key2 !== '' && key2 === nameKey(nickOf[pairs[d].p]);
    }
    return row;
  });
  // 운세 뽑은 수는 운세 때만, 누적 점수는 light(결과 공개 직전 집계)가 아닐 때만 읽는다 (시트 읽기 줄이기)
  return { devicesByTeam: devicesByTeam, activeByTeam: activeByTeam, responses: responses, answer: answer, answerItems: answerItems,
           totals: b.light ? {} : totals(), drawCount: b.program === 'fortune' ? rows('fortune_draws').length : 0,
           birthCount: devRows.filter(function (r) { return Number(r[7] || 0) > 0; }).length };
}

function score(b) {
  if (!validTeam(Number(b.team)) || [-5, -1, 1, 5].indexOf(Number(b.delta)) < 0) return { ok: false, reason: 'invalid' };
  return withLock(function () {
    sheet('adjustments').appendRow([Date.now(), Number(b.team), Number(b.delta)]);
    return totals();
  });
}

function redo(b) {
  if (PROGRAMS.indexOf(b.program) < 0) return { ok: false, reason: 'invalid' };
  return withLock(function () {
    var s = readState();
    if (b.rev !== undefined && Number(b.rev) !== s.rev) return { ok: false, reason: 'stale', state: s };
    removeRows('responses', function (r) { return !(r[3] === b.program && Number(r[4]) === Number(b.step)); });
    removeRows('results', function (r) { return r[0] !== b.program + '|' + b.step; });
    cacheRemoveAll(deviceIds().map(function (d) { return respKey(s.epoch || 0, b.program, Number(b.step), d); }));
    // 지운 시각을 남겨, 그 전에 쓰였지만 아직 남은 캐시 응답(등록 늦은 기기 등)도 집계에서 버린다
    return adminSetLocked({ program: b.program, step: Number(b.step), phase: 'ready', payload: b.payload || {},
                            clearLive: true, clearedKey: b.program + '|' + Number(b.step) });
  });
}

function reset(b) {
  if (b.scope === 'step') {
    var s = readState();
    return redo({ program: s.program, step: s.step });
  }
  // 접속 기기 목록 비우기 (시험 기기 정리용). devEpoch 를 올려 열려 있는 휴대폰이 다시 등록하게 한다
  if (b.scope === 'devices') {
    return withLock(function () {
      removeRows('devices', function () { return false; });
      var s = readState();
      s.devEpoch = (s.devEpoch || 0) + 1;
      writeState(s);
      return { ok: true };
    });
  }
  // 부하 시험 기기(load-로 시작)만 접속 기기 목록에서 지운다
  if (b.scope === 'load') {
    return withLock(function () {
      removeRows('devices', function (r) { return String(r[0]).indexOf('load-') !== 0; });
      return { ok: true };
    });
  }
  // 전체 리셋 (2026-12-14): 응답 · 점수 · 운세 · 기록에 더해 참가자(devices)까지 지운다
  // epoch 를 올려 캐시에 남은 예전 응답을 무시하고 휴대폰이 팀 · 이름까지 지우게, devEpoch 도 올린다
  return withLock(function () {
    ['responses', 'results', 'adjustments', 'fortune_draws', 'log', 'devices'].forEach(function (name) {
      removeRows(name, function () { return false; });
    });
    var old = readState();
    var s = defaultState();
    s.rev = old.rev + 1;
    s.epoch = (old.epoch || 0) + 1;
    s.devEpoch = (old.devEpoch || 0) + 1;
    writeState(s);
    return { ok: true };
  });
}

// ── 7. 웹 앱 입구 ────────────────────────────────────────────
function doGet(e) {
  var a = e && e.parameter ? e.parameter.a : '';
  if (a === 'state') {
    // 기기 번호가 오면 마지막 조회 시각을 캐시에 남긴다 (잠금 · 시트 쓰기 없음). «지금 접속 중» 집계용
    var d = e.parameter.d;
    if (validDevice(d)) CacheService.getScriptCache().put('hb|' + d, String(Date.now()), HB_CACHE_SEC);
    // 서버 시각(now)을 함께 보내 휴대폰이 자기 시계와의 차이를 보정한다 (카운트다운을 맞추기 위해)
    var st = readState();
    st.now = Date.now();
    return out(st);
  }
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
  if (b.a === 'roster') return out(roster());
  if (b.a === 'score') return out(score(b));
  if (b.a === 'redo') return out(redo(b));
  if (b.a === 'reset') return out(reset(b));
  return out({ ok: false, reason: 'unknown' });
}
