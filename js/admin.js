// 관리자 화면 (설계 문서 6-2)
// 프로그램 · 문제 · 단계를 바꾸고, 2초마다 집계를 받아 보여 준다.
// 결과 공개 때 scoring.js 로 결과를 계산해 payload.result 로 보낸다.
window.AdminGames = window.AdminGames || {}; // 게임별 관리자 표시(js/games/*.js 가 등록)

(async function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ── 1. 로그인 ──────────────────────────────────────────────
  if (!sessionStorage.getItem('admin_key')) {
    $('login').classList.remove('hidden');
    if (Api.MOCK) $('login-hint').textContent = '목업 모드: 아무 값이나 넣으면 됩니다.';
    await new Promise(done => {
      const go = () => { if ($('key').value) { sessionStorage.setItem('admin_key', $('key').value); done(); } };
      $('login-btn').addEventListener('click', go);
      $('key').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    });
    $('login').classList.add('hidden');
  }
  $('app').classList.remove('hidden');

  // ── 2. 데이터 불러오기 ─────────────────────────────────────
  const { config, games } = await Api.loadData();
  const names = config.programNames;
  const PHASES = ['ready', 'open', 'closed', 'result'];
  const PHASE_NAMES = { ready: '문제 표시', open: '응답 열기', closed: '응답 마감', result: '결과 공개' };
  const GAME_KEY = { game_quiz: 'quiz', game_zoom: 'zoom', game_price: 'price', game_balance: 'balance' };
  // 문제(단계) 수: 운세는 뽑기 + 짝꿍 미션 두 단계, 팀별 소회는 팀 수만큼
  const stepsOf = p => {
    if (p === 'fortune') return 2;
    return GAME_KEY[p] ? Math.max(1, (games[GAME_KEY[p]] || []).length) : 1;
  };
  // 단계 버튼(문제 표시 · 응답 열기 …)이 없는 프로그램
  const NO_PHASE = ['lobby', 'end', 'lucky', 'talk'];
  const teamName = t => Scoring.teamName(config, t);
  // «팀 선택 대기 중» 번호: 팀 · 이름을 아직 안 정한 휴대폰이 이 번호로 등록된다. 집계에서 떼어 따로 센다
  const WAIT_TEAM = config.waitTeam > config.teamCount ? config.waitTeam : 0;
  function splitWaiting(a) {
    if (!a || !WAIT_TEAM) return a;
    a.waiting = (a.activeByTeam || {})[WAIT_TEAM] || 0;
    if (a.activeByTeam) delete a.activeByTeam[WAIT_TEAM];
    if (a.devicesByTeam) delete a.devicesByTeam[WAIT_TEAM];
    return a;
  }
  // 응답 시간(초): 운세 뽑기(문제 0)는 자동 마감 없음, 짝꿍 미션(문제 1)은 missionSec, 그 밖은 openSecBy 또는 openSec
  const openSecFor = (program, step) => {
    if (program === 'fortune') return step === 1 ? (config.missionSec || 120) : 0;
    const by = config.openSecBy || {};
    return program in by ? by[program] : (config.openSec || 0);
  };
  // 자동 진행 (자동 마감 · 결과 자동 공개). 발표 화면 새 창(?present=1)은 따라가기만 한다
  const PRESENT_WINDOW = new URLSearchParams(location.search).get('present') === '1';
  const autoOn = () => !PRESENT_WINDOW && localStorage.getItem('admin_auto') !== 'off';

  // 서버 시계: 상태 조회의 now 로 이 노트북 시계와의 차이를 잡는다
  let clockOffset = 0;
  const serverNow = () => Date.now() + clockOffset;
  async function getStateTimed() {
    const t0 = Date.now();
    const s = await Api.getState();
    if (s && typeof s.now === 'number') clockOffset = s.now - (t0 + Date.now()) / 2;
    return s;
  }

  let state = await getStateTimed();
  let agg = null;

  // 단계가 바뀐 것을 이 노트북이 본 시각 (결과 공개 잠금 계산용, 서버 시계와 어긋나지 않게)
  let seenKey = '';
  let phaseSeenAt = Date.now();
  function notePhase() {
    const k = `${state.program}|${state.step}|${state.phase}`;
    if (k !== seenKey) { seenKey = k; phaseSeenAt = Date.now(); }
  }
  notePhase();

  // 잠깐 띄우는 알림 (다른 관리자 화면에서 바뀐 상태를 불러왔을 때 등)
  let noticeTimer = null;
  function notice(text) {
    const el = $('g-notice');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => el.classList.add('hidden'), 6000);
  }

  // 서버가 «관리자가 본 rev 와 다르다(stale)» 고 하면 서버 상태로 맞추고 알린다
  function adoptIfStale(res) {
    if (res && res.ok === false && res.reason === 'stale') {
      state = res.state;
      notePhase();
      notice('상태가 먼저 바뀌어 있어 최신 상태로 맞췄어요. 화면을 확인하고 필요하면 다시 눌러 주세요.');
      agg = null;
      drawAll();
      refreshAgg();
      return true;
    }
    return false;
  }

  // ── 3. 상태 바꾸기 ──────────────────────────────────────────
  // rev 를 함께 보내, 그사이 다른 곳에서 바뀌었으면 서버가 거절하게 한다
  async function setState(program, step, phase, payload) {
    payload = Object.assign({}, payload || {});
    // 추첨을 순서표로(아직 안 뽑고) 들어가면 «원래 순서로 돌아가기» 대상이 없다 → 끝나면 다음 프로그램으로 (2026-12-24)
    if (program === 'lucky' && state.program !== 'lucky' && !payload.winners) localStorage.removeItem('lucky_back');
    // 문제 표시로 가거나 응답을 새로 열 때는 지난 시각을 지운다 (자동 진행을 끈 채 다시 열면 옛 closeAt 으로 바로 마감되던 것)
    if (phase === 'ready' || (phase === 'open' && (state.phase !== 'open' || state.program !== program || state.step !== step))) {
      delete payload.startAt;
      delete payload.closeAt;
      delete payload.resultAt;
    }
    // 반응 속도: 모든 휴대폰이 같은 순간 초록이 되도록 시작 뒤 3~5.5초 중 하나를 정한다
    // 2026-12-24: 초록 전에 파랑(속임수, 0.7초)을 한 번 띄운다. 시작 1초 뒤 ~ 초록 1.2초 전 사이 (fakeMs)
    if (program === 'game_reaction' && phase === 'open' && !payload.goMs) {
      payload.goMs = 3000 + Math.floor(Math.random() * 2500);
      payload.fakeMs = 1000 + Math.floor(Math.random() * (payload.goMs - 2200));
    }
    // 응답을 열 때: 카운트다운 · 자동 마감 시간, 마감할 때: 결과 자동 공개까지 기다릴 시간. 시각은 서버가 정한다
    const countdownMs = phase === 'open' ? (config.countdownSec || 0) * 1000 : 0;
    const openMs = phase === 'open' && autoOn() ? openSecFor(program, step) * 1000 : 0;
    const resultWaitMs = phase === 'closed' ? (config.resultWaitSec || 0) * 1000 : 0;
    const res = await Api.admin('admin_set', { program, step, phase, payload, rev: state.rev, countdownMs, openMs, resultWaitMs });
    if (adoptIfStale(res)) return;
    state = res;
    notePhase();
    agg = null;
    drawAll();
    refreshAgg();
  }

  // 결과 계산: 프로그램별 조 순위 + 개인 순위(별명 · TOP 5 · 내 순위)
  function computeResult(a) {
    const r = computeTeamResult(a);
    const kind = state.program === 'fortune' && state.step === 1 ? 'match' : state.program;
    const people = Scoring.personalRanks(kind, a.responses, 5);
    if (people && people.total) r.people = people;
    return r;
  }
  function computeTeamResult(a) {
    if (state.program === 'vote') return Scoring.scoreVote(a.responses);
    if (AdminGames[state.program] && AdminGames[state.program].computeResult) {
      return AdminGames[state.program].computeResult(state, a, { config, games });
    }
    if (Scoring.GAME_RULES[state.program]) return Scoring.scoreGame(state.program, a.responses, config.scoring);
    return {};
  }

  // 같은 문제 안에서 단계를 바꿀 때는 payload(예: 밸런스 게임 생존자)를 그대로 넘기고 결과만 뺀다
  function basePayload() {
    const p = Object.assign({}, state.payload);
    delete p.result;
    return p;
  }
  async function goPhase(phase) {
    if (phase === 'result') {
      // 결과는 방금 집계한 최신 응답으로 계산한다. 이 한 번만 응답을 시트로 옮겨 적고(save), 누적 점수는 읽지 않는다(light)
      const a = await Api.admin('agg', { program: state.program, step: state.step, save: true, light: true });
      return setState(state.program, state.step, 'result', Object.assign(basePayload(), { result: computeResult(a) }));
    }
    return setState(state.program, state.step, phase, basePayload());
  }
  // 다음 문제로 갈 때 게임이 넘길 값이 있으면 stepPayload 로 받는다
  // phase 를 주면 그 단계로 바로 (결과 뒤 «다음 문제» 는 안내 없이 바로 open · 카운트다운)
  function goStep(step, phase) {
    if (step < 0 || step >= stepsOf(state.program)) return;
    const mod = AdminGames[state.program];
    return setState(state.program, step, phase || 'ready', mod && mod.stepPayload ? mod.stepPayload(state, step) : {});
  }
  // 마감 잠금: 자동 마감 시각(closeAt)이 있으면 잠그지 않는다. 없으면 게임의 closeLockUntil (7-8)
  function closeLockLeft() {
    const mod = AdminGames[state.program];
    if (state.phase !== 'open' || (state.payload && state.payload.closeAt) || !mod || !mod.closeLockUntil) return 0;
    return Math.max(0, mod.closeLockUntil(state, { config, games }) - Date.now());
  }
  // 결과 공개 잠금: 결과 자동 공개 시각(resultAt)까지. 없으면 마감 뒤 6초 (휴대폰이 늦게 마감을 알아채고 자동 제출하므로)
  const RESULT_WAIT_MS = 6000;
  function resultLockLeft() {
    if (state.phase !== 'closed') return 0;
    if (state.payload && state.payload.resultAt) return Math.max(0, state.payload.resultAt - serverNow());
    return Math.max(0, phaseSeenAt + RESULT_WAIT_MS - Date.now());
  }
  // 이 단계로 가는 버튼이 지금 잠겼는지 (남은 ms)
  function lockLeftFor(phase) {
    if (phase === 'closed') return closeLockLeft();
    if (phase === 'result') return resultLockLeft();
    return 0;
  }

  // 스페이스: 단계 순서대로, result 다음에는 다음 문제 (마감 잠금 중이면 넘어가지 않음)
  // 서버 응답을 기다리는 동안(1~2초) 다시 눌러 두 단계가 넘어가지 않게 막는다
  let advancing = false;
  function nextStage() {
    if (advancing) return;
    // 카운트다운 중에는 넘어가지 않는다 (시작 전에 마감되지 않게)
    if (state.phase === 'open' && state.payload && state.payload.startAt > serverNow()) return;
    const ni = PHASES.indexOf(state.phase);
    if (ni < PHASES.length - 1 && lockLeftFor(PHASES[ni + 1]) > 0) return;
    if (state.program === 'lobby' || state.program === 'end' || state.program === 'lucky') return;
    // 팀별 소회: 넘길 단계 없음 (다음 프로그램 버튼으로)
    if (state.program === 'talk') return;
    // 운세: 문제 0 은 뽑기만 (마감 · 결과 없음), 다음은 긴급 미션
    if (state.program === 'fortune' && state.step === 0 && state.phase !== 'ready') return startMission();
    // 긴급 미션 준비 상태인데 짝이 없으면 (◀ ▶ · 추첨에서 돌아옴) 짝부터 짓는다
    if (state.program === 'fortune' && state.step === 1 && state.phase === 'ready' && !(state.payload && state.payload.pairs)) return startMission();
    // 게임이 끝났으면 다음 문제로 넘어가지 않는다
    const mod = AdminGames[state.program];
    if (state.phase === 'result' && mod && mod.canAdvance && !mod.canAdvance(state)) return;
    const i = PHASES.indexOf(state.phase);
    let p = null;
    if (i < PHASES.length - 1) p = goPhase(PHASES[i + 1]);
    else if (state.step + 1 < stepsOf(state.program)) p = goStep(state.step + 1, 'open');
    if (!p) return;
    advancing = true;
    drawGuide();
    Promise.resolve(p).finally(() => { advancing = false; drawGuide(); });
  }

  // 다음 프로그램으로: 지금 프로그램을 끝난 것으로 표시하고 넘어간다
  function goProgram(prog) {
    if (advancing) return;
    const prev = state.program;
    advancing = true;
    drawGuide();
    // ✓ 표시는 setState 가 성공해 프로그램이 바뀐 뒤에
    Promise.resolve(setState(prog, 0, 'ready'))
      .then(() => { if (state.program === prog && prev !== prog) { markDone(prev, true); drawLeft(); } })
      .finally(() => { advancing = false; drawGuide(); });
  }

  // 퀴즈 문제판: 결과까지 끝난 문제 번호 (이 노트북 브라우저에만 저장, 전체 초기화하면 비움, 발표 화면 새 창도 같이 읽음)
  const quizDone = () => {
    const saved = JSON.parse(localStorage.getItem('quiz_done') || 'null');
    return new Set(saved && saved.epoch === (state.epoch || 0) && Array.isArray(saved.list) ? saved.list : []);
  };
  function markQuizDone(i) {
    const d = quizDone();
    if (d.has(i)) return;
    d.add(i);
    localStorage.setItem('quiz_done', JSON.stringify({ epoch: state.epoch || 0, list: [...d] }));
  }

  // 끝난 프로그램 표시 (이 노트북 브라우저에만 저장)
  // 서버 초기화 번호(epoch)와 함께 저장해, 전체 초기화하면 ✓ 도 비워진다
  const doneSet = () => {
    const saved = JSON.parse(localStorage.getItem('admin_done') || 'null');
    return new Set(saved && saved.epoch === (state.epoch || 0) && Array.isArray(saved.list) ? saved.list : []);
  };
  // force: 순서표의 추첨을 마치고 다음 프로그램으로 넘어갈 때만 추첨도 ✓ (중간에 끼워 넣은 추첨은 표시 안 함)
  function markDone(prog, force) {
    if (prog === 'lobby' || prog === 'end' || prog === 'talk' || (prog === 'lucky' && !force)) return;
    const d = doneSet();
    d.add(prog);
    localStorage.setItem('admin_done', JSON.stringify({ epoch: state.epoch || 0, list: [...d] }));
  }

  // 진행 안내 카드: 지금 위치 · 휴대폰 화면 · 멘트 · 응답 현황 · 다음 버튼 · 팁 (js/guide.js)
  let guideNext = null;
  function drawGuide() {
    const mod = AdminGames[state.program];
    const g = buildGuide(state, agg, {
      config, games, names, stepsOf, advancing,
      // 지금 상태를 진행자 눈높이로
      phaseNames: { ready: '안내 중 (아직 답 못 함)', open: '응답 받는 중', closed: '마감됨', result: '결과 발표 중' },
      closeLeft: closeLockLeft,
      resultLeft: resultLockLeft,
      canAdvance: () => !(mod && mod.canAdvance && !mod.canAdvance(state)),
      luckyBack: luckyBack(),
      serverNow, auto: autoOn(), openSecFor, teamName
    });
    $('now').textContent = g.where;
    $('g-phone').textContent = g.phone;
    $('g-say').textContent = g.say ? `💬 ${g.say}` : '';
    $('g-tip').textContent = g.tip ? `💡 ${g.tip}` : '';
    $('g-progress').classList.toggle('hidden', !g.progress);
    if (g.progress) {
      $('g-progress-label').textContent = g.progress.label + (g.progress.done ? ' · 모두 응답했어요' : '');
      $('g-bar').style.width = (g.progress.of ? Math.min(100, g.progress.n / g.progress.of * 100) : 0) + '%';
      $('g-progress').classList.toggle('done', !!g.progress.done);
    }
    guideNext = g.next;
    const b = $('next-btn');
    b.classList.toggle('hidden', !g.next);
    if (g.next) {
      b.textContent = g.next.label;
      b.disabled = !g.next.enabled;
      b.classList.toggle('to-program', g.next.kind === 'program');
    }
  }
  $('next-btn').addEventListener('click', () => {
    if (!guideNext || !guideNext.enabled) return;
    if (guideNext.kind === 'back') return goBackFromLucky();
    if (guideNext.kind === 'luckyOpen') { $('lucky-panel').classList.remove('hidden'); $('lucky-info').textContent = `지금까지 당첨 ${luckyWon().length}명`; if (presenting) setPresent(false); return; }
    if (guideNext.kind === 'mission') return startMission();
    if (guideNext.kind === 'program') goProgram(guideNext.program);
    else nextStage();
  });

  // 단계 버튼: 이벤트는 한 번만 (위임). 잠긴 마감 버튼은 1초 길게 누르면 바로 마감
  let holdTimer = null;
  $('phase-bar').addEventListener('click', e => {
    const b = e.target.closest('[data-ph]');
    if (!b) return;
    if (lockLeftFor(b.dataset.ph) > 0) return;
    goPhase(b.dataset.ph);
  });
  $('phase-bar').addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-ph]');
    if (!b || lockLeftFor(b.dataset.ph) <= 0) return;
    const ph = b.dataset.ph;
    holdTimer = setTimeout(() => goPhase(ph), 1000);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev =>
    $('phase-bar').addEventListener(ev, () => clearTimeout(holdTimer)));

  function drawLockInfo() {
    const left = closeLockLeft();
    const rleft = resultLockLeft();
    $('lock-info').textContent = left > 0 ? `마감 버튼은 ${Math.ceil(left / 1000)}초 뒤에 켜집니다 (급하면 1초 길게 누르기)`
      : (rleft > 0 ? `결과 공개는 ${Math.ceil(rleft / 1000)}초 뒤에 켜집니다 — 늦게 온 답을 받는 중 (급하면 1초 길게 누르기)` : '');
    // 잠금이 풀리는 순간 버튼 모양도 바꾼다
    const cb = document.querySelector('[data-ph="closed"]');
    if (cb) cb.classList.toggle('locked', left > 0);
    const rb = document.querySelector('[data-ph="result"]');
    if (rb) rb.classList.toggle('locked', rleft > 0);
    drawGuide(); // 마감 남은 초 표시
    drawPresent(); // 카운트다운 숫자
  }
  setInterval(drawLockInfo, 500);

  // ── 4. 왼쪽: 프로그램 목록 · 문제 번호 ─────────────────────────
  function drawLeft() {
    if (state.phase === 'result') markDone(state.program);
    if (state.phase === 'result' && state.program === 'game_quiz') markQuizDone(state.step);
    const done = doneSet();
    $('prog-list').innerHTML = config.programs.map((p, i) => {
      const mark = p === state.program ? '▶' : (done.has(p) ? '✓' : `${i + 1}`);
      const isDone = done.has(p) && p !== state.program;
      return `<button data-p="${p}" class="${p === state.program ? 'on' : ''}${isDone ? ' done' : ''}"><span class="pmark">${mark}</span>${esc(names[p] || p)}</button>`;
    }).join('');
    $('prog-list').querySelectorAll('[data-p]').forEach(b =>
      b.addEventListener('click', () => setState(b.dataset.p, 0, 'ready')));
    const n = stepsOf(state.program);
    $('step-nav').classList.toggle('hidden', n <= 1);
    $('step-label').textContent = (state.program === 'fortune' ? (state.step === 0 ? '운세 뽑기' : '긴급 미션') : `문제 ${state.step + 1} / ${n}`);
  }
  $('step-prev').addEventListener('click', () => goStep(state.step - 1));
  $('step-next').addEventListener('click', () => goStep(state.step + 1));

  // ── 5. 가운데: 현재 상태 · 단계 버튼 · 집계 ────────────────────
  function drawCenter() {
    $('now-sub').textContent = `${PHASE_NAMES[state.phase]} · rev ${state.rev}` + (stepsOf(state.program) > 1 ? ` · 문제 ${state.step + 1}` : '');
    const showPhases = !NO_PHASE.includes(state.program);
    // 버튼 줄은 바뀔 때만 다시 그린다 (길게 누르는 중에 버튼이 바뀌지 않도록)
    const locked = closeLockLeft() > 0;
    const rlocked = resultLockLeft() > 0;
    const cls = p => [p === state.phase ? 'on' : '', (p === 'closed' && locked) || (p === 'result' && rlocked) ? 'locked' : ''].filter(Boolean).join(' ');
    const bar = showPhases ? PHASES.map(p =>
      `<button data-ph="${p}" class="${cls(p)}">${PHASE_NAMES[p]}</button>`).join('') : '';
    if ($('phase-bar').innerHTML !== bar) $('phase-bar').innerHTML = bar;
    drawLockInfo();
    $('redo').classList.toggle('hidden', !showPhases);

    const c = $('center');
    $('fresh-panel').classList.toggle('hidden', state.program !== 'lobby');
    if (state.program === 'lobby') return drawLobby(c);
    if (state.program === 'talk') return drawTalk(c);
    if (!agg) { c.innerHTML = '<p class="muted">집계 불러오는 중…</p>'; return; }

    // 게임별 관리자 표시가 있으면 그것을, 없으면 조별 응답 수
    let html = '';
    // 퀴즈: 맨 위에 문제판. 칸을 누르면 그 문제로 (응답 받는 중 · 마감 중에는 잠금)
    if (state.program === 'game_quiz') {
      const busy = state.phase === 'open' || state.phase === 'closed';
      html += `<div class="panel"><h2>🧩 문제판 · 칸을 눌러 다음 문제 고르기${busy ? ' (응답이 끝나면 누를 수 있어요)' : ''}</h2>` +
        QuizBoard.html(games.quiz, state.step, quizDone(), esc, { admin: true, disabled: busy }) + '</div>';
    }
    if (AdminGames[state.program] && AdminGames[state.program].draw) html += AdminGames[state.program].draw(state, agg, { config, games, esc });
    if (state.program !== 'lucky' && !(state.program === 'fortune' && state.step === 0)) html += drawResponseCounts();
    if (state.phase === 'result') html += drawResult(state.payload.result);
    c.innerHTML = html;
    c.querySelectorAll('[data-qs]').forEach(b => b.addEventListener('click', () => {
      if (advancing || b.disabled) return;
      setState('game_quiz', Number(b.dataset.qs), 'ready');
    }));
  }

  function drawResponseCounts() {
    const by = {};
    agg.responses.forEach(r => { by[r.team] = (by[r.team] || 0) + 1; });
    let html = `<div class="panel"><h2>응답 ${agg.responses.length}건 (팀별 응답 / 접속)</h2><div class="dev-grid">`;
    for (let t = 1; t <= config.teamCount; t++) html += `<div>${esc(teamName(t))}<b>${by[t] || 0}</b><span class="muted">/ 접속 ${(agg.activeByTeam || {})[t] || 0}</span></div>`;
    return html + '</div></div>';
  }

  function drawResult(result) {
    if (!result) return '';
    return drawTeamResult(result) + drawPeoplePanel(result.people);
  }
  // 개인 TOP 5 (진행자가 읽어 줄 수 있게 별명 · 조 · 기록)
  function drawPeoplePanel(p) {
    if (!p || !p.top || !p.top.length) return '';
    return `<div class="panel"><h2>개인 TOP 5 · ${esc(p.label)} (기록 ${p.total}명)</h2><table class="agg-table"><tr><th>순위</th><th>이름</th><th>팀</th><th>기록</th></tr>` +
      p.top.map(r => `<tr><td>${r.rank}</td><td>${esc(r.nick || '(이름 없음)')}</td><td>${esc(teamName(r.team))}</td><td>${esc(Scoring.fmt(r.record))}${esc(p.unit)}</td></tr>`).join('') + '</table></div>';
  }
  function drawTeamResult(result) {
    if (result.ranks) {
      if (!result.ranks.length && !(result.excluded || []).length) return '<div class="panel"><h2>결과</h2><p class="now-sub">참여한 팀이 없어 순위가 없습니다.</p></div>';
      // 점수 칸은 config.showScores 가 true 일 때만 (시상 방식이 정해지면 켬)
      const sc = config.showScores;
      let html = `<div class="panel"><h2>결과</h2><table class="agg-table"><tr><th>순위</th><th>팀</th><th>기록</th>${sc ? '<th>점수</th>' : ''}</tr>`;
      result.ranks.forEach(r => { html += `<tr><td>${r.rank}</td><td>${esc(teamName(r.team))}</td><td>${esc(Scoring.fmt(r.record))}</td>${sc ? `<td>+${r.points}</td>` : ''}</tr>`; });
      (result.excluded || []).forEach(t => { html += `<tr><td>-</td><td>${esc(teamName(t))}</td><td colspan="${sc ? 2 : 1}">응답 부족</td></tr>`; });
      if (result.best) html += `<tr><td colspan="${sc ? 4 : 3}">개인 최고: ${esc(result.best.device)}… (${esc(Scoring.fmt(result.best.record))})</td></tr>`;
      return html + '</table></div>';
    }
    if (result.votes) {
      return `<div class="panel"><h2>투표 결과</h2><table class="agg-table"><tr><th>순위</th><th>팀</th><th>득표</th></tr>` +
        result.votes.map(r => `<tr><td>${r.rank}</td><td>${esc(teamName(r.team))}</td><td>${r.votes}</td></tr>`).join('') + '</table></div>';
    }
    return '';
  }

  // 팀별 소회: 팀 이름 목록만 (2026-12-24, 순서 없음)
  function drawTalk(c) {
    c.innerHTML = `<div class="panel">${TalkView.view(state, config, esc, false)}</div>`;
  }

  // 로비: 참석자 접속 QR + 팀별 «지금 접속 중»
  function drawLobby(c) {
    const url = location.href.replace(/admin\.html.*$/, 'index.html') + (Api.MOCK ? '?mock=1' : '');
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    let html = `<div class="panel lobby"><div><div class="qr">${qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true })}</div><p class="url">${esc(url)}</p></div><div class="dev-grid">`;
    let total = 0;
    for (let t = 1; t <= config.teamCount; t++) {
      const n = agg ? ((agg.activeByTeam || {})[t] || 0) : 0;
      total += n;
      html += `<div>${esc(teamName(t))}<b>${n}</b></div>`;
    }
    const waiting = agg ? (agg.waiting || 0) : 0;
    if (WAIT_TEAM) html += `<div class="muted">팀 선택 대기 중<b>${waiting}</b></div>`;
    c.innerHTML = html + `</div></div><p class="now-sub">지금 접속 중 <b>${total}명</b>${WAIT_TEAM ? ` · 팀 선택 대기 중 <b>${waiting}명</b>` : ''}</p>`;
  }

  // ── 6. 오른쪽: 조별 점수표 ───────────────────────────────────
  function drawScores() {
    // 점수 집계를 끄면 오른쪽 칸을 통째로 숨긴다
    document.getElementById('app').classList.toggle('no-scores', !config.showScores);
    if (!config.showScores) return;
    const totals = agg ? agg.totals : {};
    let html = '';
    for (let t = 1; t <= config.teamCount; t++) {
      html += `<div class="score-row"><span class="t">${esc(teamName(t))}</span><span class="pts">${totals[t] || 0}</span>
        <div class="adj">${[-5, -1, 1, 5].map(d => `<button data-t="${t}" data-d="${d}">${d > 0 ? '+' : ''}${d}</button>`).join('')}</div></div>`;
    }
    $('scores').innerHTML = html;
    $('scores').querySelectorAll('[data-t]').forEach(b => b.addEventListener('click', async () => {
      await Api.admin('score', { team: Number(b.dataset.t), delta: Number(b.dataset.d) });
      refreshAgg();
    }));
  }

  function drawAll() { drawLeft(); drawCenter(); drawScores(); drawPresent(); }

  // ── 발표 화면 (js/present.js): 사람들이 같이 보는 큰 화면. P 키 · 버튼으로 켜고 끔 ──
  // 주소에 ?present=1 이면 처음부터 발표 화면 (모니터가 따로 있을 때 새 창으로 띄우는 용도)
  let presenting = new URLSearchParams(location.search).get('present') === '1';
  let presentQr = '';
  let lastPresentHtml = '';
  let lastFxProg = null;
  function setPresent(on) {
    presenting = on;
    document.body.classList.toggle('presenting', on);
    $('present').classList.toggle('hidden', !on);
    $('present-ctl').classList.toggle('hidden', !on);
    lastPresentHtml = '';
    drawPresent();
  }
  function drawPresent() {
    if (!presenting) return;
    if (!presentQr) {
      const url = location.href.replace(/admin\.html.*$/, 'index.html') + (Api.MOCK ? '?mock=1' : '');
      const qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      presentQr = qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
    }
    const byTeam = agg ? (agg.activeByTeam || {}) : {};
    const html = buildPresent(state, agg, {
      config, games, names, esc, stepsOf, howto: window.HowTo, qrSvg: presentQr, serverNow, teamName,
      doneSet: doneSet(), quizDone: quizDone(), byTeam, connected: Object.keys(byTeam).reduce((s, t) => s + byTeam[t], 0),
      waiting: WAIT_TEAM && agg ? (agg.waiting || 0) : null
    });
    if (html !== lastPresentHtml) { $('present').innerHTML = html; lastPresentHtml = html; fitPresent($('present')); }
    // 마무리로 넘어온 순간 꽃가루 한 번 (2026-12-24)
    if (state.program === 'end' && lastFxProg !== 'end' && window.LuckyView) LuckyView.confetti({ count: 320, ms: 6000 });
    lastFxProg = state.program;
    // 구석의 진행자용 «다음» 버튼: 진행 안내 카드의 큰 버튼과 같은 동작
    const b = $('present-next');
    // 발표 화면 새 창은 자동 진행이 꺼진 창이라 거기서 열면 closeAt 이 안 잡힌다. 그 창에서는 숨긴다
    b.classList.toggle('hidden', !guideNext || PRESENT_WINDOW);
    if (guideNext) { b.textContent = guideNext.label; b.disabled = !guideNext.enabled; }
  }
  // 창 크기가 바뀌면 결과 화면을 다시 맞춘다
  window.addEventListener('resize', () => { if (presenting) fitPresent($('present')); });
  // 추첨 중에는 별명이 돌아가도록 자주 다시 그린다
  let luckyFx = { key: '', shown: 0 };
  setInterval(() => {
    if (!presenting || state.program !== 'lucky') return;
    drawPresent();
    // 꽃가루: 첫 공개 때 크게, 그다음 한 명씩 나올 때마다 작게
    const pl = state.payload || {};
    const key = `${state.step}|${pl.revealAt}`;
    if (luckyFx.key !== key) luckyFx = { key, shown: 0 };
    const f = LuckyView.frame(pl, serverNow());
    if (!f.spinning && f.shown > luckyFx.shown) {
      LuckyView.confetti(luckyFx.shown === 0 ? { count: 260, ms: 5000 } : { count: 70, ms: 3000 });
      luckyFx.shown = f.shown;
    }
  }, 80);
  $('present-on').addEventListener('click', () => setPresent(true));
  $('present-off').addEventListener('click', () => setPresent(false));
  $('present-next').addEventListener('click', () => { if (!PRESENT_WINDOW) $('next-btn').click(); });
  // 새 창: 같은 탭에서 연 창은 로그인 정보(sessionStorage)를 이어받는다
  $('present-win').addEventListener('click', () => {
    window.open(location.pathname + (Api.MOCK ? '?mock=1&present=1' : '?present=1'), 'yearend-present', 'width=1280,height=760');
  });

  // ── 6-1. 추첨하기 (js/games/lucky.js) ───────────────────────────
  // 당첨자는 이 화면에서 뽑아(crypto 난수) 상태로 보낸다. 이미 당첨된 기기는 이 노트북에 기억 (전체 초기화하면 비움)
  function luckyBack() {
    try { return JSON.parse(localStorage.getItem('lucky_back') || 'null'); } catch (e) { return null; }
  }
  const luckyWon = () => {
    const s = JSON.parse(localStorage.getItem('lucky_won') || 'null');
    return s && s.epoch === (state.epoch || 0) ? s.list : [];
  };
  function goBackFromLucky() {
    const b = luckyBack() || { program: 'lobby', step: 0 };
    if (advancing) return;
    advancing = true;
    drawGuide();
    // 결과를 보던 중이었으면 결과로, 아니면 문제 표시로. payload 도 그대로 (소회 순서 · 퀴즈 결과 유지)
    Promise.resolve(setState(b.program, b.step, b.phase === 'result' ? 'result' : 'ready', b.payload || {})).finally(() => { advancing = false; drawGuide(); });
  }
  $('lucky-open').addEventListener('click', () => {
    $('lucky-panel').classList.toggle('hidden');
    $('lucky-info').textContent = `지금까지 당첨 ${luckyWon().length}명`;
  });
  $('lucky-go').addEventListener('click', async () => {
    const n = Math.max(1, Math.min(50, Math.floor(Number($('lucky-n').value) || 1)));
    $('lucky-go').disabled = true;
    try {
      const res = await Api.admin('roster', {});
      if (!res || !Array.isArray(res.devices)) { notice('명단을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요'); return; }
      const won = new Set(luckyWon());
      const onlyActive = $('lucky-active').checked, excl = $('lucky-excl').checked;
      const pool = res.devices.filter(d => d.team !== WAIT_TEAM && (!onlyActive || d.active) && (!excl || !won.has(d.device)));
      if (!pool.length) { notice('추첨할 사람이 없어요. 대상 조건(접속 중만 · 당첨자 빼기)을 확인하세요'); return; }
      // 공정한 섞기 (Fisher–Yates, crypto 난수)
      const rnd = k => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % k; };
      const arr = pool.slice();
      for (let i = arr.length - 1; i > 0; i--) { const j = rnd(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
      const winners = arr.slice(0, Math.min(n, arr.length)).map(d => ({ device: d.device, team: d.team, nick: d.nick }));
      const names = arr.slice(0, 40).map(d => `${d.nick || '(이름 없음)'} · ${teamName(d.team)}`);
      const back = state.program !== 'lucky' ? { program: state.program, step: state.step, phase: state.phase, payload: state.payload } : null;
      const spinMs = 6000;
      // 휴대폰이 상태를 받기까지 최대 3초 걸리므로 1.5초 여유를 두고 돌기 시작 (서버 시계 기준)
      const revealAt = serverNow() + 1500 + spinMs;
      await setState('lucky', state.program === 'lucky' ? state.step + 1 : 0, 'result',
        { winners, names, spinMs, revealAt, count: n, pool: pool.length });
      // 돌아갈 곳 · 당첨자 기록은 이 추첨이 실제로 반영됐을 때만 저장
      if (state.program === 'lucky' && state.payload && state.payload.revealAt === revealAt) {
        if (back) localStorage.setItem('lucky_back', JSON.stringify(back));
        localStorage.setItem('lucky_won', JSON.stringify({ epoch: state.epoch || 0, list: [...won, ...winners.map(w => w.device)] }));
      }
      $('lucky-panel').classList.add('hidden');
      if (winners.length < n) notice(`대상이 ${pool.length}명뿐이라 ${winners.length}명만 뽑았어요`);
    } finally { $('lucky-go').disabled = false; }
  });

  // ── 6-2. 운세 → 긴급 미션: 짝꿍 찾기 ─────────────────────────────
  // 운세를 뽑고 지금 접속 중인 사람끼리 짝을 지어(같은 팀은 되도록 피함) 문제 1 을 바로 연다
  async function startMission() {
    if (advancing) return;
    advancing = true;
    drawGuide();
    try {
      const res = await Api.admin('roster', {});
      if (!res || !Array.isArray(res.devices)) { notice('명단을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요'); return; }
      const people = res.devices.filter(d => d.team !== WAIT_TEAM && d.active && d.fid !== null && d.fid !== undefined);
      if (people.length < 2) { notice(`운세를 뽑고 접속 중인 사람이 ${people.length}명이라 짝을 지을 수 없어요`); return; }
      const pairs = Scoring.makePairs(people);
      // 미션을 다시 시작해도 휴대폰의 옛 답(match_1)과 서버의 옛 응답이 남지 않게, 새 시도 번호로 먼저 지운다
      const attempt = Date.now();
      const cleared = await Api.admin('redo', { program: 'fortune', step: 1, payload: { attempt }, rev: state.rev });
      if (adoptIfStale(cleared)) return;
      if (cleared && typeof cleared.rev === 'number') { state = cleared; notePhase(); }
      await setState('fortune', 1, 'open', { pairs, attempt });
      notice(`긴급 미션 시작! ${people.length}명에게 짝꿍을 지었어요 (운세를 안 뽑았거나 접속이 끊긴 ${res.devices.length - people.length}명은 빠짐)`);
    } finally { advancing = false; drawGuide(); }
  }

  // ── 6-3. 자동 진행: 자동 마감 시각이 지나면 마감, 결과 공개 시각이 되면 결과 공개 ─────
  // 같은 rev 로 두 번 보내지 않게 키로 막는다
  let autoKey = '';
  setInterval(() => {
    if (!autoOn() || advancing || !state.payload) return;
    const now = serverNow();
    let want = null;
    if (state.phase === 'open' && state.payload.closeAt && now >= state.payload.closeAt + 300) want = 'closed';
    else if (state.phase === 'closed' && state.payload.resultAt && now >= state.payload.resultAt) want = 'result';
    if (!want) return;
    const key = `${state.rev}|${want}`;
    if (autoKey === key) return;
    autoKey = key;
    advancing = true;
    drawGuide();
    // 실패하면 키를 비워 다음 주기에 다시 보낸다
    Promise.resolve(goPhase(want)).catch(() => { autoKey = ''; }).finally(() => { advancing = false; drawGuide(); });
  }, 500);
  $('auto-on').checked = autoOn();
  $('auto-on').disabled = PRESENT_WINDOW;
  $('auto-on').addEventListener('change', e => {
    localStorage.setItem('admin_auto', e.target.checked ? 'on' : 'off');
    drawGuide();
  });

  // ── 7. 도구 버튼 ────────────────────────────────────────────
  $('redo').addEventListener('click', async () => {
    // 다시 하기: 넘겨받은 값(생존자 등)과 시도 번호를 함께 보내 서버가 한 번에 처리한다
    const keep = basePayload();
    keep.attempt = (state.payload.attempt || 0) + 1; // 휴대폰이 이 문제의 예전 답을 지우는 신호
    // 지난 시각은 넘기지 않는다
    delete keep.startAt;
    delete keep.closeAt;
    delete keep.resultAt;
    const res = await Api.admin('redo', { program: state.program, step: state.step, payload: keep, rev: state.rev });
    if (adoptIfStale(res)) return;
    state = res;
    notePhase();
    agg = null;
    drawAll();
    refreshAgg();
  });
  // 전체 리셋 (2026-12-14): 응답 · 점수 · 운세 · 참가자까지 모두 지우고 대기 화면으로. 휴대폰은 팀 고르기부터 다시
  // 3초 안에 한 번 더 눌러야 실행 (브라우저 확인 창은 쓰지 않음). 대기 화면의 «새로 시작» 과 세부 조작의 «전체 초기화» 가 같은 동작
  // «새로 시작» 칸은 #center 밖에 둔다 (#center 는 2초마다 다시 그려져 «한 번 더 누르기» 상태가 풀리므로)
  function armReset(btn, label) {
    let t = null;
    btn.addEventListener('click', async () => {
      if (!btn.classList.contains('armed')) {
        btn.classList.add('armed');
        btn.textContent = '정말 처음부터? 3초 안에 한 번 더 누르기';
        t = setTimeout(() => { btn.classList.remove('armed'); btn.textContent = label; }, 3000);
        return;
      }
      clearTimeout(t);
      btn.classList.remove('armed');
      btn.textContent = label;
      await Api.admin('reset', { scope: 'all' });
      state = await getStateTimed();
      notePhase();
      agg = null;
      drawAll();
      refreshAgg();
      notice('전체 리셋했어요. 휴대폰은 팀 고르기부터 다시 시작해요');
    });
  }
  armReset($('reset-all'), '전체 초기화');
  armReset($('fresh-go'), '🔄 새로 시작');

  // ── 8. 키보드 ──────────────────────────────────────────────
  document.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || e.target.isContentEditable) return;
    if (e.key === 'p' || e.key === 'P' || e.key === 'ㅔ') { e.preventDefault(); setPresent(!presenting); return; }
    // 발표 화면 새 창은 P 키만 받는다
    if (PRESENT_WINDOW) return;
    // 스페이스: 큰 버튼이 단계 버튼이고 켜져 있을 때만 (카운트다운 중에는 잠겨 있다)
    if (e.code === 'Space') { e.preventDefault(); if (guideNext && guideNext.kind === 'stage' && guideNext.enabled) nextStage(); }
    if (e.key === 'ArrowRight') { e.preventDefault(); goStep(state.step + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); goStep(state.step - 1); }
  });

  // ── 9. 집계 2초 간격 조회 ────────────────────────────────────
  // 한 번에 하나만 (응답이 느리면 2초 주기 호출이 겹치지 않게). 도는 중에 또 불리면 끝난 뒤 한 번 더
  let refreshing = false, refreshAgain = false;
  async function refreshAgg() {
    if (refreshing) { refreshAgain = true; return; }
    refreshing = true;
    await refreshAggOnce().finally(() => { refreshing = false; });
    if (refreshAgain) { refreshAgain = false; refreshAgg(); }
  }
  let lastAggAt = 0;
  async function refreshAggOnce() {
    const key = `${state.program}|${state.step}`;
    // 발표 화면 새 창은 집계(agg)를 5초에 한 번만 부른다. 상태는 2초마다
    const skipAgg = PRESENT_WINDOW && agg && Date.now() - lastAggAt < 5000;
    const [a, s] = await Promise.all([
      skipAgg ? null : Api.admin('agg', { program: state.program, step: state.step }),
      getStateTimed().catch(() => null)
    ]);
    // 다른 관리자 화면에서 바뀌었으면 서버 상태를 따른다
    if (s && s.rev > state.rev) {
      const moved = s.program !== state.program || s.step !== state.step;
      state = s;
      notePhase();
      if (moved) { agg = null; drawAll(); refreshAgain = true; return; }
      drawLeft();
    }
    // 집계를 부른 뒤 문제가 바뀌었으면 그 집계는 버린다
    if (key !== `${state.program}|${state.step}`) return;
    if (!skipAgg) { agg = splitWaiting(a); lastAggAt = Date.now(); }
    drawCenter();
    drawScores();
    drawPresent();
  }
  drawAll();
  if (presenting) setPresent(true);
  refreshAgg();
  setInterval(refreshAgg, config.aggPollMs);
})();
