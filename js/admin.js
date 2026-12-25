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
  ['present', 'bar'].forEach(id => $(id).classList.remove('hidden'));

  // ── 2. 데이터 불러오기 ─────────────────────────────────────
  const { config, games } = await Api.loadData();
  const names = config.programNames;
  const PHASES = ['ready', 'open', 'closed', 'result'];
  const PHASE_NAMES = { ready: '문제 표시', open: '응답 열기', closed: '응답 마감', result: '결과 공개' };
  const GAME_KEY = { game_quiz: 'quiz', game_zoom: 'zoom', game_price: 'price', game_balance: 'balance' };
  // 문제(단계) 수
  const stepsOf = p => {
    if (p === 'dress') return 2;
    if (p === 'award' || p === 'award2') return Math.max(1, AwardView.listOf(config, p).length);
    return GAME_KEY[p] ? Math.max(1, (games[GAME_KEY[p]] || []).length) : 1;
  };
  // 모두가 보는 화면에 다음 순서를 띄울 때 쓰는 진행자 암호 (2026-12-25). 뜻은 조작판 순서 목록에 같이 적는다
  const codeOf = p => (config.programCodes || {})[p] || names[p] || p;
  // 단계 버튼(문제 표시 · 응답 열기 …)이 없는 프로그램
  const NO_PHASE = ['lobby', 'end', 'lucky', 'talk', 'award', 'award2', 'opening', 'dress', 'dinner', 'fortune'];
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
  // 응답 시간(초): openSecBy 또는 openSec (0 = 자동 마감 없음)
  const openSecFor = (program, step) => {
    const by = config.openSecBy || {};
    return program in by ? by[program] : (config.openSec || 0);
  };
  // 자동 진행 (자동 마감 · 결과 자동 공개)
  const autoOn = () => localStorage.getItem('admin_auto') !== 'off';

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
  let photos = null, photoZoom = '';   // 드레스코드 사진 목록 · 크게 보는 사진
  let agg = null;

  // 이 노트북 브라우저에만 두는 값 (서버 초기화 번호 epoch 와 함께 저장해, 전체 초기화하면 비워진다)
  const epochStore = k => ({
    get: () => { const s = JSON.parse(localStorage.getItem(k) || 'null'); return s && s.epoch === (state.epoch || 0) ? s.v : null; },
    set: v => localStorage.setItem(k, JSON.stringify({ epoch: state.epoch || 0, v }))
  });
  const voteCands = epochStore('vote_cands');     // 드레스코드 투표 후보 이름
  const voteResult = epochStore('vote_result');   // 투표 결과(득표 순) → 시상의 드레스코드 우수자
  const awardDrafts = epochStore('award_draft');  // 시상마다 넣어 둔 받는 사람 { 시상 번호: [이름] }
  const dressStore = epochStore('dress_data');    // 드레스코드: 테이블 1등 · 대결 1~3위
  const coupleStore = epochStore('couple_top');   // AI 궁합 환상의 짝꿍 { couples, boss } (공개 전에는 서버로 보내지 않는다)
  const bossStore = epochStore('boss_pick');      // 담당님으로 고른 사람의 기기 번호
  const talkHidden = epochStore('talk_hidden');   // 숨긴 한마디(기기 번호)
  const tiersDone = epochStore('lucky_tiers');    // 이미 뽑은 등수 추첨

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
    // 드레스코드 투표: 순서표로 다시 들어와도 넣어 둔 후보가 남게 한다
    if (program === 'vote' && !payload.candidates && (voteCands.get() || []).length) payload.candidates = voteCands.get();
    // 문제 표시로 가거나 응답을 새로 열 때는 지난 시각을 지운다 (자동 진행을 끈 채 다시 열면 옛 closeAt 으로 바로 마감되던 것)
    if (phase === 'ready' || (phase === 'open' && (state.phase !== 'open' || state.program !== program || state.step !== step))) {
      delete payload.startAt;
      delete payload.closeAt;
      delete payload.resultAt;
    }
    // 반응 속도: 모든 휴대폰이 같은 순간 초록이 되도록 시작 뒤 3~5초 중 하나를 정한다
    // 2026-12-24: 초록 전에 파랑(속임수, 0.7초)을 한 번 띄운다. 시작 1초 뒤 ~ 초록 1.2초 전 사이 (fakeMs)
    if (program === 'game_reaction' && phase === 'open' && !payload.goMs) {
      payload.goMs = 3000 + Math.floor(Math.random() * 2000); // 7초 마감이라 초록 뒤 2초는 남게
      payload.fakeMs = 1000 + Math.floor(Math.random() * (payload.goMs - 2200));
    }
    // 응답을 열 때: 카운트다운 · 자동 마감 시간, 마감할 때: 결과 자동 공개까지 기다릴 시간. 시각은 서버가 정한다
    // 행운권을 뽑고 AI 궁합으로 돌아올 때는 카운트다운을 다시 하지 않는다
    const countdownMs = phase === 'open' && state.program !== 'lucky' ? (config.countdownSec || 0) * 1000 : 0;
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
    const people = Scoring.personalRanks(state.program, a.responses, 5);
    if (people && people.total) r.people = people;
    return r;
  }
  function computeTeamResult(a) {
    if (state.program === 'vote') return Scoring.scoreCandidates(a.responses, (state.payload || {}).candidates || []);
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
      const result = computeResult(a);
      // 드레스코드 투표 결과는 시상 화면에서 쓰게 이 노트북에 남긴다
      if (state.program === 'vote' && result.votes) voteResult.set(result.votes);
      return setState(state.program, state.step, 'result', Object.assign(basePayload(), { result }));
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
    if (['lobby', 'end', 'lucky', 'opening', 'dinner'].includes(state.program)) return;
    // 팀별 소회: 넘길 단계 없음 (다음 프로그램 버튼으로)
    if (state.program === 'talk') return;
    // 시상: 발표 → 다음 시상
    if (state.program === 'award' || state.program === 'award2') return awardNext();
    // 게임이 끝났으면 다음 문제로 넘어가지 않는다
    const mod = AdminGames[state.program];
    if (state.phase === 'result' && mod && mod.canAdvance && !mod.canAdvance(state)) return;
    const i = PHASES.indexOf(state.phase);
    let p = null;
    if (state.program === 'fortune') p = fortuneNext();
    else if (state.program === 'dress') p = dressNext();
    else if (i < PHASES.length - 1) p = goPhase(PHASES[i + 1]);
    else if (BOARD[state.program]) p = nextQuiz() >= 0 ? goStep(nextQuiz(), 'open') : null;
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
    // 순서표의 행운권은 끼워 넣은 것이 아니라 끝나면 다음 순서로 간다 (돌아갈 곳을 지운다)
    if (prog === 'lucky') localStorage.removeItem('lucky_back');
    advancing = true;
    drawGuide();
    // ✓ 표시는 setState 가 성공해 프로그램이 바뀐 뒤에
    Promise.resolve(setState(prog, 0, 'ready'))
      .then(() => { if (state.program === prog && prev !== prog) { markDone(prev, true); drawLeft(); } })
      .finally(() => { advancing = false; drawGuide(); });
  }

  // 퀴즈 문제판: 결과까지 끝난 문제 번호 (이 노트북 브라우저에만 저장, 전체 초기화하면 비움, 발표 화면 새 창도 같이 읽음)
  // 2026-12-25: 밸런스 게임도 같은 방식 (BOARD: 문제판이 있는 게임 → 저장 이름)
  const BOARD = { game_quiz: 'quiz_done', game_balance: 'balance_done' };
  const quizDone = () => {
    const saved = JSON.parse(localStorage.getItem(BOARD[state.program]) || 'null');
    return new Set(saved && saved.epoch === (state.epoch || 0) && Array.isArray(saved.list) ? saved.list : []);
  };
  // 아직 안 낸 다음 문제 번호 (지금 문제 뒤부터 한 바퀴). 다 냈으면 -1
  function nextQuiz() {
    if (!BOARD[state.program]) return -1;
    const d = quizDone(), n = stepsOf(state.program);
    for (let k = 1; k < n; k++) { const i = (state.step + k) % n; if (!d.has(i)) return i; }
    return -1;
  }
  function markQuizDone(i) {
    const d = quizDone();
    if (d.has(i)) return;
    d.add(i);
    localStorage.setItem(BOARD[state.program], JSON.stringify({ epoch: state.epoch || 0, list: [...d] }));
  }

  // 끝난 프로그램 표시 (이 노트북 브라우저에만 저장)
  // 서버 초기화 번호(epoch)와 함께 저장해, 전체 초기화하면 ✓ 도 비워진다
  const doneSet = () => {
    const saved = JSON.parse(localStorage.getItem('admin_done') || 'null');
    return new Set(saved && saved.epoch === (state.epoch || 0) && Array.isArray(saved.list) ? saved.list : []);
  };
  // force: 순서표의 추첨을 마치고 다음 프로그램으로 넘어갈 때만 추첨도 ✓ (중간에 끼워 넣은 추첨은 표시 안 함)
  function markDone(prog, force) {
    if (prog === 'end' || prog === 'talk' || prog === 'lucky' || (NO_PHASE.includes(prog) && !force)) return;
    const d = doneSet();
    d.add(prog);
    localStorage.setItem('admin_done', JSON.stringify({ epoch: state.epoch || 0, list: [...d] }));
  }

  // 진행 안내 카드: 지금 위치 · 휴대폰 화면 · 멘트 · 응답 현황 · 다음 버튼 · 팁 (js/guide.js)
  let guideNext = null;
  function drawGuide() {
    const mod = AdminGames[state.program];
    const g = buildGuide(state, agg, {
      config, games, names, stepsOf, advancing, codeOf,
      // 지금 상태를 진행자 눈높이로
      phaseNames: { ready: '안내 중 (아직 답 못 함)', open: '응답 받는 중', closed: '마감됨', result: '결과 발표 중' },
      closeLeft: closeLockLeft,
      resultLeft: resultLockLeft,
      canAdvance: () => !(mod && mod.canAdvance && !mod.canAdvance(state)),
      luckyBack: luckyBack(), nextQuiz: nextQuiz(),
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
      // 막대에는 짧게, 자세한 말은 마우스를 올리면
      b.textContent = g.next.label.split(' · ')[0];
      b.title = g.next.label;
      b.disabled = !g.next.enabled;
      b.classList.toggle('to-program', g.next.kind === 'program');
    }
    drawBar(g);
  }
  $('next-btn').addEventListener('click', () => {
    if (!guideNext || !guideNext.enabled) return;
    if (guideNext.kind === 'back') return goBackFromLucky();
    if (guideNext.kind === 'luckyOpen') return openDrawer(true);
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
    if (state.phase === 'result' && BOARD[state.program]) markQuizDone(state.step);
    const done = doneSet();
    $('prog-list').innerHTML = config.programs.map((p, i) => {
      const mark = p === state.program ? '▶' : (done.has(p) ? '✓' : `${i + 1}`);
      const isDone = done.has(p) && p !== state.program;
      return `<button data-p="${p}" class="${p === state.program ? 'on' : ''}${isDone ? ' done' : ''}"><span class="pmark">${mark}</span>${esc(names[p] || p)}${codeOf(p) === names[p] ? '' : `<small class="pcode">${esc(codeOf(p))}</small>`}</button>`;
    }).join('');
    $('prog-list').querySelectorAll('[data-p]').forEach(b =>
      b.addEventListener('click', () => { goProgram(b.dataset.p); openDrawer(false); }));
    const n = stepsOf(state.program);
    $('step-nav').classList.toggle('hidden', n <= 1);
    $('step-label').textContent = `${state.program === 'dress' ? '단계' : (state.program.indexOf('award') === 0 ? '시상' : '문제')} ${state.step + 1} / ${n}`;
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
    if (state.program === 'lobby') return drawLobby(c);
    if (state.program === 'talk') return drawTalk(c);
    if (['opening', 'dress', 'dinner', 'fortune'].includes(state.program)) { c.innerHTML = ''; return; }
    if (state.program === 'award' || state.program === 'award2') { c.innerHTML = drawTotalsPanel(); return; }
    if (!agg) { c.innerHTML = '<p class="muted">집계 불러오는 중…</p>'; return; }

    // 게임별 관리자 표시가 있으면 그것을, 없으면 조별 응답 수
    let html = '';
    // 퀴즈: 맨 위에 문제판. 칸을 누르면 그 문제로 (응답 받는 중 · 마감 중에는 잠금)
    if (BOARD[state.program]) {
      const busy = state.phase === 'open' || state.phase === 'closed';
      html += `<div class="panel"><h2>🧩 문제판 · 칸을 눌러 다음 문제 고르기${busy ? ' (응답이 끝나면 누를 수 있어요)' : ''}</h2>` +
        (state.program === 'game_balance' ? QuizBoard.cards(games.balance, state.step, quizDone(), esc, { disabled: busy })
          : QuizBoard.html(games.quiz, state.step, quizDone(), esc, { admin: true, disabled: busy })) + '</div>';
    }
    // 조작판도 모두가 보는 화면에 뜨므로, 정답 · 보기별 응답 수는 결과를 공개한 뒤에만
    if (AdminGames[state.program] && AdminGames[state.program].draw && (state.phase === 'result' || state.program === 'lucky')) html += AdminGames[state.program].draw(state, agg, { config, games, esc });
    if (state.program !== 'lucky') html += drawResponseCounts();
    if (state.phase === 'result') html += drawResult(state.payload.result);
    c.innerHTML = html;
    c.querySelectorAll('[data-qs]').forEach(b => b.addEventListener('click', () => {
      if (advancing || b.disabled) return;
      setState(state.program, Number(b.dataset.qs), 'ready');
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
      return `<div class="panel"><h2>투표 결과 · 3위 안은 시상 «드레스코드 우수자» 칸에 채워져요</h2><table class="agg-table"><tr><th>순위</th><th>후보</th><th>득표</th></tr>` +
        result.votes.map(r => `<tr><td>${r.rank}</td><td>${esc(r.name || teamName(r.team))}</td><td>${r.votes}</td></tr>`).join('') + '</table></div>';
    }
    return '';
  }

  // 팀별 소회: 휴대폰에 보이는 그림 그대로 (소속팀 이름 + 한마디 목록). 조작은 위 «한마디 카드» 칸에서
  function drawTalk(c) {
    c.innerHTML = `<div class="panel"><h2>📱 휴대폰에 보이는 화면</h2>${TalkView.view(state, config, esc, false)}</div>`;
  }

  // 시상: 누적 점수 순위 (레크레이션 1 · 2 · 3위 테이블을 넣을 때 보라고)
  function drawTotalsPanel() {
    if (!agg || !agg.totals) return '<p class="muted">집계 불러오는 중…</p>';
    const rt = Scoring.rankTotals(agg.totals, config.teamCount);
    return '<div class="panel secret"><h2>레크레이션 누적 점수 순위</h2><table class="agg-table"><tr><th>순위</th><th>팀</th><th>점수</th></tr>' +
      rt.map(r => `<tr><td>${r.rank}</td><td>${esc(teamName(r.team))}</td><td>${r.points}</td></tr>`).join('') + '</table></div>';
  }

  // ── 5-1. 입력 칸: 투표 후보 · 시상 받는 사람 · 한마디 카드 (2026-12-24) ─────────────
  // #center 는 2초마다 다시 그려져 적던 글이 지워지므로 그 밖(#setup-panel)에 두고, 내용이 바뀔 때만 다시 그린다
  let setupKey = null;
  function drawSetup() {
    const el = $('setup-panel');
    let key = '', build = null;
    if (state.program === 'vote' && state.phase === 'ready') {
      key = 'vote|' + JSON.stringify(state.payload.candidates || []);
      build = buildVoteSetup;
    } else if (state.program === 'fortune' && state.phase === 'ready') {
      key = `fortune|${state.rev}`;
      build = buildBossSetup;
    } else if (state.program === 'dress') {
      key = `dress|${state.epoch}`;
      build = buildDressSetup;
    } else if (state.program === 'award' || state.program === 'award2') {
      const a = AwardView.listOf(config, state.program)[state.step] || {};
      const help = a.from === 'vote' ? JSON.stringify(voteResult.get() || []) : (a.from === 'rank' ? JSON.stringify(agg && agg.totals ? agg.totals : null) : '');
      key = [state.program, state.step, state.phase, JSON.stringify(state.payload.names || []), help].join('|');
      build = buildAwardSetup;
    } else if (state.program === 'talk') {
      key = ['talk', state.rev, talkVer].join('|');
      build = buildTalkSetup;
      // 처음 들어오면 한마디를 한 번 불러온다
      if (!Array.isArray(state.payload.words) && talkAutoRev !== state.rev) { talkAutoRev = state.rev; pushTalk(0, true); }
    }
    el.classList.toggle('hidden', !build);
    if (!build) { setupKey = null; el.innerHTML = ''; return; }
    if (key === setupKey) return;
    setupKey = key;
    build(el);
  }
  // 입력 글 정리: 앞뒤 공백 · 제어문자를 빼고 20자까지
  const cleanName = s => Array.from(String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim()).slice(0, 24).join('');

  // 드레스코드 투표: 후보 5~6명 이름 넣기
  function buildVoteSetup(el) {
    const cur = state.payload.candidates || voteCands.get() || [];
    el.innerHTML = '<h2>👟 드레스코드 투표 후보 넣기 (5~6명)</h2><div class="in-grid">' +
      Array.from({ length: 6 }, (_, i) => `<input class="cand-in" maxlength="20" placeholder="후보 ${i + 1}" value="${esc(cur[i] || '')}">`).join('') + '</div>' +
      '<button class="primary" id="cand-save">후보 저장 · 휴대폰에 후보가 보여요</button>' +
      `<p class="muted">${cur.length >= 2 ? `지금 후보 ${cur.length}명. 저장한 뒤 위 «▶ 시작» 으로 투표를 엽니다.` : '후보를 2명 이상 넣고 저장해야 «▶ 시작» 이 켜져요.'} 이름은 저장소가 아니라 서버 상태에만 남아요.</p>`;
    $('cand-save').addEventListener('click', async () => {
      const list = [...el.querySelectorAll('.cand-in')].map(i => cleanName(i.value)).filter(Boolean);
      if (list.length < 2) { notice('후보를 2명 이상 넣어 주세요'); return; }
      voteCands.set(list);
      await setState('vote', 0, 'ready', { candidates: list });
    });
  }

  // 시상: 받는 사람(또는 팀) 넣기. 드레스코드 우수자는 투표 결과에서, 레크레이션은 누적 점수에서 채운다
  function awardDraft(step) {
    const by = awardDrafts.get() || {};
    const k = `${state.program}|${step}`;
    return Array.isArray(by[k]) ? by[k] : null;
  }
  function saveAwardDraft(step, list) {
    const by = awardDrafts.get() || {};
    by[`${state.program}|${step}`] = list;
    awardDrafts.set(by);
  }
  function buildAwardSetup(el) {
    const list = AwardView.listOf(config, state.program);
    const a = list[state.step] || { name: '시상', count: 1 };
    const shown = state.phase === 'result';
    // 도움 줄: 투표 결과 · 누적 점수 순위에서 누르면 빈칸에 들어간다
    let chips = [], note = '', auto = null;
    if (a.from === 'vote') {
      const votes = voteResult.get();
      if (!votes) note = '드레스코드 투표 결과가 아직 없어요. 투표를 먼저 하거나 직접 적어 주세요.';
      else {
        const pick = Scoring.pickTop(votes, a.count || 3);
        auto = pick.sure;
        chips = votes.filter(v => v.votes > 0).map(v => ({ name: v.name, text: `${v.rank}위 ${v.name} ${v.votes}표` }));
        if (pick.tied.length) note = `동점: ${pick.tied.join(', ')} 중에서 ${(a.count || 3) - pick.sure.length}명을 골라 눌러 주세요.`;
      }
    }
    if (a.from === 'dress') {
      auto = dressData().winners.filter(Boolean);
      if (!auto.length) note = '드레스코드 대결 결과가 아직 없어요. 직접 적어도 돼요.';
    }
    if (a.from === 'rank') {
      if (!agg || !agg.totals) note = '누적 점수를 불러오는 중…';
      else {
        const rt = Scoring.rankTotals(agg.totals, config.teamCount);
        const any = rt.some(r => r.points > 0);
        // 그 순위의 팀. 위쪽이 공동 순위라 그 순위가 비면(예: 공동 2위 두 팀 → 3위 없음) 점수 순서로 그 자리의 팀을 넣고 알려 준다
        const same = rt.filter(r => r.rank === a.rank && r.points > 0);
        const at = rt[a.rank - 1];
        if (any) auto = same.length ? same.map(r => teamName(r.team)) : (at && at.points > 0 ? [teamName(at.team)] : []);
        chips = any ? rt.filter(r => r.rank <= 5 && r.points > 0).map(r => ({ name: teamName(r.team), text: `${r.rank}위 ${teamName(r.team)} ${r.points}점` })) : [];
        note = !any ? '아직 누적 점수가 없어요. 직접 적어 주세요.'
          : same.length > 1 ? `공동 ${a.rank}위가 ${same.length}팀이에요. 그대로 같이 발표하거나 칸을 고쳐 주세요.`
          : !same.length ? `위 순위에 동점이 있어 ${a.rank}위가 따로 없어요. 점수 순서로 ${a.rank}번째 팀을 넣었으니 아래 순위를 보고 정해 주세요.` : '';
      }
    }
    // 처음 열 때만 자동으로 채운다 (그 뒤로는 진행자가 적은 것을 그대로 둔다)
    let draft = awardDraft(state.step);
    if (!draft && shown && (state.payload.names || []).length) draft = state.payload.names.slice();
    if (!draft && auto && auto.length) { draft = auto.slice(); saveAwardDraft(state.step, draft); }
    draft = draft || [];
    const n = Math.max(a.count || 1, draft.length);
    el.innerHTML = `<h2>🏆 시상 ${state.step + 1} / ${list.length} · ${esc(a.name)} (${a.count || 1}${esc(a.unit || '명')})</h2><div class="in-grid">` +
      Array.from({ length: n }, (_, i) => `<input class="aw-in secret" maxlength="24" placeholder="받는 ${a.from === 'rank' ? '팀' : '사람(팀)'} ${i + 1}" value="${esc(draft[i] || '')}">`).join('') + '</div>' +
      (chips.length ? `<p class="chip-row secret">${chips.map(c => `<button data-fill="${esc(c.name)}">${esc(c.text)}</button>`).join('')}</p>` : '') +
      (note ? `<p class="muted${/동점:/.test(note) ? ' secret' : ''}">${esc(note)}</p>` : '') +
      `<p class="tools"><button id="aw-add">＋ 칸 추가</button><button id="aw-clear">칸 비우기</button>${shown ? '<button id="aw-again">✏️ 고친 이름으로 다시 띄우기</button>' : ''}</p>` +
      `<p class="muted">${shown ? '발표했어요. 이름을 고쳤으면 «다시 띄우기».' : '이름을 넣고 아래 막대의 «🏆 발표»(스페이스)로 발표해요.'} 경품 이름은 화면에 나오지 않아요. 이름은 서버 상태에만 남아요.</p>`;
    const read = () => [...el.querySelectorAll('.aw-in')].map(i => cleanName(i.value));
    const rebuild = () => { setupKey = null; drawSetup(); };
    el.querySelectorAll('.aw-in').forEach(i => i.addEventListener('input', () => saveAwardDraft(state.step, read())));
    el.querySelectorAll('[data-fill]').forEach(b => b.addEventListener('click', () => {
      const cur = read();
      if (cur.indexOf(b.dataset.fill) >= 0) return;
      const at = cur.indexOf('');
      if (at >= 0) cur[at] = b.dataset.fill; else cur.push(b.dataset.fill);
      saveAwardDraft(state.step, cur);
      rebuild();
    }));
    $('aw-add').addEventListener('click', () => { saveAwardDraft(state.step, read().concat([''])); rebuild(); });
    $('aw-clear').addEventListener('click', () => { saveAwardDraft(state.step, Array.from({ length: a.count || 1 }, () => '')); rebuild(); });
    if (shown) $('aw-again').addEventListener('click', () => {
      const names = read().filter(Boolean);
      if (!names.length) { notice('받는 사람(또는 팀)을 먼저 넣어 주세요'); return; }
      setState(state.program, state.step, 'result', { names });
    });
  }
  // 큰 버튼 · 스페이스: 아직 발표 전이면 발표, 발표했으면 다음 시상
  function awardNext() {
    let p = null;
    if (state.phase !== 'result') {
      const names = (awardDraft(state.step) || []).map(cleanName).filter(Boolean);
      if (!names.length) { notice('받는 사람(또는 팀)을 조작판에 먼저 넣어 주세요'); openDrawer(true); return; }
      p = setState(state.program, state.step, 'result', { names });
    } else if (state.step + 1 < stepsOf(state.program)) {
      p = setState(state.program, state.step + 1, 'ready', {});
    }
    if (!p) return;
    advancing = true;
    drawGuide();
    Promise.resolve(p).finally(() => { advancing = false; drawGuide(); });
  }

  // 팀별 소회: 한마디 카드. 소속팀을 누르면 그 팀 카드만, «전체» 면 섞어서. 부적절한 글은 한 줄씩 숨긴다
  let talkRoster = null;   // 한마디를 적은 사람들 [{ device, nick, dept, word }] (섞은 순서)
  let talkVer = 0;         // 명단 · 숨김이 바뀔 때마다 1 증가 (칸을 다시 그리는 신호)
  let talkAutoRev = -1;
  let talkBusy = false;
  async function pushTalk(sel, reload) {
    if (talkBusy || state.program !== 'talk') return;
    talkBusy = true;
    try {
      if (reload || !talkRoster) {
        const res = await Api.admin('roster', {});
        if (!res || !Array.isArray(res.devices)) { notice('한마디를 불러오지 못했어요. «새로 불러오기» 를 다시 눌러 주세요'); return; }
        const people = res.devices.filter(d => d.team !== WAIT_TEAM && d.word);
        talkRoster = Scoring.shuffledIndexes(people.length).map(i => people[i]);
      }
      const hidden = new Set(talkHidden.get() || []);
      const words = talkRoster.filter(d => !hidden.has(d.device)).map(d => ({ n: d.nick, d: d.dept, w: d.word }));
      talkVer++;
      if (state.program !== 'talk') return;
      await setState('talk', 0, 'ready', Object.assign({}, state.payload, { words, dept: sel }));
    } finally { talkBusy = false; }
  }
  function buildTalkSetup(el) {
    const teams = config.talkTeams || [];
    const sel = Number(state.payload.dept) || 0;
    const hidden = new Set(talkHidden.get() || []);
    const people = talkRoster || [];
    const count = d => people.filter(x => !hidden.has(x.device) && (!d || x.dept === d)).length;
    let html = '<h2>💬 한마디 카드 · 발표하는 소속팀을 누르면 그 팀 카드만 돌아요</h2><p class="chip-row">' +
      `<button data-dept="0" class="${sel === 0 ? 'on' : ''}">전체 섞어서 (${count(0)})</button>` +
      teams.map((t, i) => `<button data-dept="${i + 1}" class="${sel === i + 1 ? 'on' : ''}">${esc(t)} (${count(i + 1)})</button>`).join('') + '</p>' +
      '<p class="tools"><button id="talk-reload">🔄 한마디 새로 불러오기 (늦게 들어온 사람 반영)</button></p>';
    if (!talkRoster) html += '<p class="muted">한마디를 불러오는 중…</p>';
    else if (!people.length) html += '<p class="muted">아직 한마디를 적은 사람이 없어요.</p>';
    else html += '<table class="agg-table tw-admin"><tr><th>이름</th><th>소속팀</th><th>한마디</th><th></th></tr>' +
      people.map(x => `<tr class="${hidden.has(x.device) ? 'tw-hidden' : ''}"><td>${esc(x.nick)}</td><td>${esc(teams[x.dept - 1] || '')}</td><td>${esc(x.word)}</td>` +
        `<td><button data-hide="${esc(x.device)}">${hidden.has(x.device) ? '보이기' : '숨기기'}</button></td></tr>`).join('') + '</table>';
    el.innerHTML = html;
    el.querySelectorAll('[data-dept]').forEach(b => b.addEventListener('click', () => pushTalk(Number(b.dataset.dept), false)));
    $('talk-reload').addEventListener('click', () => pushTalk(sel, true));
    el.querySelectorAll('[data-hide]').forEach(b => b.addEventListener('click', () => {
      const h = new Set(talkHidden.get() || []);
      if (h.has(b.dataset.hide)) h.delete(b.dataset.hide); else h.add(b.dataset.hide);
      talkHidden.set([...h]);
      pushTalk(sel, false);
    }));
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

  function drawAll() { drawLeft(); drawCenter(); drawSetup(); drawScores(); drawPresent(); }

  // ── 조작판 · 아래 막대 (2026-12-25: 진행자 화면을 발표 화면 하나로 통일) ──────────
  // 발표 화면은 늘 떠 있고, 조작은 아래 막대에서. 이름 입력 · 추첨 · 순서 이동은 조작판(☰, M 키)을 열어서 한다
  function openDrawer(on) {
    $('app').classList.toggle('hidden', !on);
    if (!on) $('g-notice').classList.add('hidden');
    if (on) { $('lucky-panel').classList.toggle('hidden', state.program !== 'lucky'); $('lucky-info').textContent = `지금까지 당첨 ${luckyWon().length}명`; drawTiers(); drawLuckyCount(); }
  }
  $('drawer-btn').addEventListener('click', () => openDrawer($('app').classList.contains('hidden')));
  $('input-btn').addEventListener('click', () => openDrawer($('app').classList.contains('hidden')));
  $('drawer-close').addEventListener('click', () => openDrawer(false));
  // 받는 사람 이름 · 누적 순위는 모두가 보는 화면이라 평소에 가려 둔다
  $('secret-btn').addEventListener('click', () => {
    const shown = $('app').classList.toggle('show-secret');
    $('secret-btn').textContent = shown ? '🙈 이름 가리기' : '👁 이름 보기';
  });
  // 🎁 로 끼워 넣은 행운권에서는 앞 · 뒤 순서가 없다 (원래 순서로 돌아가기만)
  const progAt = d => { if (state.program === 'lucky' && luckyBack()) return null; const i = config.programs.indexOf(state.program); return i < 0 ? null : config.programs[i + d] || null; };
  $('prev-prog').addEventListener('click', () => { const p = state.program === 'fortune' && state.phase !== 'ready' ? 'fortune' : progAt(-1); if (p) goProgram(p); });
  $('skip-btn').addEventListener('click', () => { const p = progAt(1); if (p) goProgram(p); });
  $('board-btn').addEventListener('click', () => { if (!advancing && nextQuiz() >= 0) setState(state.program, nextQuiz(), 'ready'); });
  function drawBar(g) {
    // 응답 받는 중 · 집계 중에는 실수로 넘어가지 않게 순서 버튼을 잠근다
    const busy = advancing || (state.program !== 'fortune' && (state.phase === 'open' || state.phase === 'closed'));
    const next = progAt(1);
    $('bar-where').textContent = g.progress ? g.progress.label : g.where.replace(/^진행 순서 \S+ · /, '');
    $('skip-btn').classList.toggle('hidden', !next || !g.next || g.next.kind === 'program');
    $('skip-btn').textContent = next ? `다음: ${codeOf(next)} ⏭` : '';
    $('skip-btn').disabled = busy;
    $('prev-prog').disabled = busy || !progAt(-1);
    $('board-btn').classList.toggle('hidden', !(state.phase === 'result' && nextQuiz() >= 0));
    $('input-btn').classList.toggle('hidden', !(['dress', 'award', 'award2', 'vote', 'talk'].includes(state.program) || (state.program === 'fortune' && state.phase === 'ready')));
    $('lucky-open').disabled = busy;
  }

  // ── 발표 화면 (js/present.js): 사람들이 같이 보는 큰 화면 ──
  let presentQr = '';
  let lastPresentHtml = '';
  let lastFxProg = null;
  function drawPresent() {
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
      photos: Api.photoOn() ? (photos || []).filter(f => f.ok) : null, photoZoom, inserted: state.program === 'lucky' && !!luckyBack(), quizDone: quizDone(), byTeam, connected: Object.keys(byTeam).reduce((s, t) => s + byTeam[t], 0),
      waiting: WAIT_TEAM && agg ? (agg.waiting || 0) : null
    });
    if (html !== lastPresentHtml) { $('present').innerHTML = html; lastPresentHtml = html; fitPresent($('present')); }
    // 마무리로 넘어온 순간, 시상을 발표하는 순간 꽃가루 한 번 (2026-12-24)
    const fxKey = (state.program.indexOf('award') === 0 || state.program === 'dress' || (state.program === 'fortune' && (state.payload.boss || (state.payload.couples || []).some(c => c.rank === 1)))) && state.phase === 'result' ? `award|${state.step}|${state.rev}` : state.program;
    if (fxKey !== lastFxProg && window.LuckyView) {
      if (state.program === 'end') LuckyView.confetti({ count: 320, ms: 6000 });
      if (fxKey.indexOf('award|') === 0) LuckyView.confetti({ count: 260, ms: 5000 });
    }
    lastFxProg = fxKey;
  }
  // 창 크기가 바뀌면 결과 화면을 다시 맞춘다
  window.addEventListener('resize', () => fitPresent($('present')));
  // 추첨 중에는 별명이 돌아가도록 자주 다시 그린다
  let luckyFx = { key: '', shown: 0 };
  setInterval(() => {
    if (state.program !== 'lucky') return;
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
  // 문제판(퀴즈 · 밸런스): 발표 화면의 칸을 바로 눌러 문제를 고른다
  $('present').addEventListener('click', e => {
    // 드레스코드 사진: 누르면 크게, 한 번 더 누르면 돌아가기
    const f = e.target.closest('[data-photo]');
    if (f || e.target.closest('[data-unzoom]')) { photoZoom = f ? f.dataset.photo : ''; drawPresent(); return; }
    const b = e.target.closest('[data-qs]');
    if (!b || advancing || !BOARD[state.program] || state.phase !== 'ready') return;
    setState(state.program, Number(b.dataset.qs), 'ready');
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
    Promise.resolve(setState(b.program, b.step, b.phase === 'result' || (b.program === 'fortune' && b.phase === 'open') ? b.phase : 'ready', b.payload || {})).finally(() => { advancing = false; drawGuide(); });
  }
  // 깜짝 행운권: 처음 누르면 화면에 «잠깐! 깜짝 행운권» 을 띄우고 조작판의 추첨 칸을 연다
  $('lucky-open').addEventListener('click', async () => {
    if (advancing) return;
    if (state.phase === 'open' || state.phase === 'closed') {
      // AI 궁합의 open 은 자동 마감이 없어 바로 끼워 넣어도 된다
      if (state.program !== 'fortune') { notice('지금 문제가 끝난 뒤에 눌러 주세요'); return; }
    }
    if (state.program !== 'lucky') {
      const back = { program: state.program, step: state.step, phase: state.phase, payload: state.payload };
      await setState('lucky', 0, 'ready', {});
      if (state.program !== 'lucky') return;
      localStorage.setItem('lucky_back', JSON.stringify(back));
    }
    openDrawer(true);
  });
  // 추첨 창의 «지금 접속 중 n명 / 등록 m명»: 2초마다 새로 읽는 집계 값 (팀 선택 대기 중은 뺀 값)
  function drawLuckyCount() {
    const sum = o => Object.keys(o || {}).reduce((s, t) => s + (Number(o[t]) || 0), 0);
    $('lucky-count').innerHTML = agg
      ? `📱 지금 접속 중 <b>${sum(agg.activeByTeam)}</b>명 / 등록 <b>${sum(agg.devicesByTeam)}</b>명 <span>· 화면이 꺼진 휴대폰은 추첨에서 빠져요. 두 숫자가 비슷해질 때까지 기다렸다 뽑으세요</span>`
      : '접속 수를 불러오는 중…';
  }
  // 등수 추첨 (2026-12-24): config.luckyTiers 의 «3등 3명» … 버튼. 화면에는 등수만 크게 (경품 이름은 쓰지 않는다)
  function drawTiers() {
    const done = new Set(tiersDone.get() || []);
    $('lucky-tiers').innerHTML = (config.luckyTiers || []).map((t, i) =>
      `<button data-tier="${i}" class="${done.has(t.label) ? 'done' : ''}">${done.has(t.label) ? '✓ ' : ''}${esc(t.label)} ${t.count}명 뽑기</button>`).join('');
  }
  $('lucky-tiers').addEventListener('click', e => {
    const b = e.target.closest('[data-tier]');
    if (!b || b.disabled) return;
    const t = config.luckyTiers[Number(b.dataset.tier)];
    runLucky(t.count, t.label);
  });
  $('lucky-go').addEventListener('click', () => {
    runLucky(Math.max(1, Math.min(50, Math.floor(Number($('lucky-n').value) || 1))), '');
  });
  // n: 뽑을 인원, label: 등수 이름(직접 입력 추첨이면 빈칸)
  async function runLucky(n, label) {
    const btns = [$('lucky-go'), ...$('lucky-tiers').querySelectorAll('button')];
    if ($('lucky-go').disabled) return;
    btns.forEach(b => { b.disabled = true; });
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
        { winners, names, spinMs, revealAt, count: n, pool: pool.length, label: label || '' });
      // 돌아갈 곳 · 당첨자 기록은 이 추첨이 실제로 반영됐을 때만 저장
      if (state.program === 'lucky' && state.payload && state.payload.revealAt === revealAt) {
        if (back) localStorage.setItem('lucky_back', JSON.stringify(back));
        openDrawer(false);
        localStorage.setItem('lucky_won', JSON.stringify({ epoch: state.epoch || 0, list: [...won, ...winners.map(w => w.device)] }));
        if (label) tiersDone.set([...(tiersDone.get() || []), label]);
      }
      if (winners.length < n) notice(`대상이 ${pool.length}명뿐이라 ${winners.length}명만 뽑았어요`);
    } finally { btns.forEach(b => { b.disabled = false; }); drawTiers(); }
  }

  // ── 6-2. AI 궁합 (2026-12-25) ─────────────────────────────
  // 시작: 명단의 생년월일로 궁합을 계산해 휴대폰에 보낸다. 그다음 누를 때마다 환상의 짝꿍을 3위 → 2위 → 1위, 마지막으로 담당님의 짝꿍을 공개
  // 담당님의 기기 번호: 조작판에서 고른 사람이 먼저, 없으면 이름이 config.bossHash 와 맞는 사람 ('none' = 일부러 뺌)
  // 저장소가 공개라 실명 대신 해시를 둔다. 같은 이름으로 여러 번 들어왔으면 생년월일을 적은 마지막 기기
  function bossIdOf(people) {
    const pick = bossStore.get();
    if (pick === 'none') return null;
    if (pick && people.some(d => d.device === pick)) return pick;
    const same = people.filter(d => d.nick && Scoring.nameHash('boss|' + d.nick) === config.bossHash);
    const man = same.filter(d => d.birth).pop() || same.pop();
    return man ? man.device : pick;
  }
  async function fortuneNext() {
    if (state.phase === 'ready') {
      const res = await Api.admin('roster', {});
      if (!res || !Array.isArray(res.devices)) { notice('명단을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요'); return; }
      const people = res.devices.filter(d => d.team !== WAIT_TEAM);
      const m = Scoring.coupleMatch(people, 3);
      if (!m.couples.length) { notice(`생년월일을 적은 사람이 ${m.count}명이라 궁합을 볼 수 없어요`); return; }
      const bossId = bossIdOf(people);
      const bossMan = people.find(d => d.device === bossId), bm = m.match[bossId];
      const boss = bossMan && bm ? { a: { n: bossMan.nick, t: bossMan.team }, b: { n: bm.n, t: bm.t }, s: bm.s, w: bm.w } : null;
      if (bossId && !boss) { notice('담당님이 생년월일을 안 적었거나 다시 입장했어요. 조작판에서 확인해 주세요 («고르지 않음» 으로 두면 담당님 순서만 빠져요)'); openDrawer(true); return; }
      coupleStore.set({ couples: m.couples, boss });
      return setState('fortune', 0, 'open', { match: m.match, total: m.couples.length + (boss ? 1 : 0), hasBoss: !!boss });
    }
    const saved = coupleStore.get() || {}, all = saved.couples || [];
    const n = ((state.payload || {}).couples || []).length + 1;
    if (n > all.length) return saved.boss && !state.payload.boss ? setState('fortune', 0, 'result', Object.assign(basePayload(), { boss: saved.boss })) : undefined;
    return setState('fortune', 0, 'result', Object.assign(basePayload(), { couples: all.slice(all.length - n) }));
  }

  // 담당님 고르기: 입장한 사람 명단에서 (생년월일을 적었는지만 보여 준다)
  let bossList = null, bossBusy = false;
  async function loadBossList() {
    if (bossBusy) return;
    bossBusy = true;
    const res = await Api.admin('roster', {}).finally(() => { bossBusy = false; });
    bossList = res && Array.isArray(res.devices) ? res.devices.filter(d => d.team !== WAIT_TEAM && d.nick).sort((a, b) => a.nick.localeCompare(b.nick, 'ko')) : [];
    setupKey = null;
    drawSetup();
  }
  function buildBossSetup(el) {
    const cur = bossIdOf(bossList || []);
    el.innerHTML = `<h2>💫 담당님 고르기 · 마지막에 «담당님의 짝꿍» 을 발표해요</h2>
      <select id="boss-in" class="dept-in"><option value="none">고르지 않음</option>${(bossList || []).map(d =>
        `<option value="${esc(d.device)}"${d.device === cur ? ' selected' : ''}>${esc(d.nick)} · ${esc(teamName(d.team))}${d.birth ? '' : ' (생년월일 없음)'}</option>`).join('')}</select>
      <p class="tools"><button id="boss-reload">🔄 명단 새로 불러오기</button></p>`;
    $('boss-in').addEventListener('change', e => bossStore.set(e.target.value));
    $('boss-reload').addEventListener('click', loadBossList);
    if (!bossList) loadBossList();
  }

  // ── 6-2-1. 드레스코드 대결 (2026-12-25) ─────────────────────────
  // dressStore: { names: { 테이블 번호: 이름 }, winners: [1위, 2위, 3위] }
  const dressData = () => Object.assign({ names: {}, winners: [] }, dressStore.get());
  const dressNames = () => { const n = dressData().names; return Object.keys(n).filter(t => n[t]).map(t => ({ t: Number(t), n: n[t], p: picOf(n[t], Number(t)) })); };
  // 이름으로 확인한 사진 찾기 (테이블을 알면 테이블도 같이 맞춘다)
  const picOf = (name, t) => { const f = (photos || []).find(x => x.ok && x.nick === name && (!t || x.team === t)); return f ? f.id : ''; };
  // 휴대폰에서 올라온 사진: 드레스코드 순서일 때만 2초마다 목록을 받는다
  const photoAuto = () => localStorage.getItem('photo_auto') === 'on';
  let photoBusy = false;
  function gotPhotos(r) {
    if (!r || !Array.isArray(r.photos)) return;
    const before = JSON.stringify(photos);
    photos = r.photos;
    if (before !== JSON.stringify(photos)) { drawPhotoList(); drawPresent(); }
  }
  async function loadPhotos() {
    if (state.program !== 'dress' || !Api.photoOn() || photoBusy) return;
    photoBusy = true;
    try {
      gotPhotos(await Api.admin('photos', {}));
      const wait = photoAuto() ? (photos || []).filter(f => !f.ok).map(f => f.id) : [];
      if (wait.length) gotPhotos(await Api.admin('photo_set', { ids: wait, ok: 1 }));
    } catch (e) { /* 다음 주기에 다시 */ } finally { photoBusy = false; }
  }
  setInterval(loadPhotos, 2000);
  function drawPhotoList() {
    const el = $('photo-list');
    if (!el) return;
    const list = photos || [], wait = list.filter(f => !f.ok);
    el.innerHTML = `<h2>🧦 사진 ${list.length}장 · 확인 기다리는 사진 ${wait.length}장</h2>
      <p class="muted">이 화면은 모두가 봐요. 사진 확인은 휴대폰으로 <b>photos.html</b> 을 열어서 하는 게 좋아요.</p>
      <p class="tools"><button id="ph-all"${wait.length ? '' : ' disabled'}>기다리는 사진 모두 보이기</button></p>
      <label class="auto-row"><input type="checkbox" id="ph-auto"${photoAuto() ? ' checked' : ''}> 확인 없이 바로 보이기</label>` +
      list.map(f => `<div class="ph-row"><span>${f.ok ? '✅' : '⏳'} ${esc(teamName(f.team))} · ${esc(f.nick)}</span><button data-first="${f.team}|${esc(f.nick)}">👑 1등</button><button data-ok="${esc(f.id)}|${f.ok ? 0 : 1}">${f.ok ? '숨기기' : '보이기'}</button></div>`).join('');
    $('ph-all').addEventListener('click', async () => gotPhotos(await Api.admin('photo_set', { ids: wait.map(f => f.id), ok: 1 })));
    $('ph-auto').addEventListener('change', e => { localStorage.setItem('photo_auto', e.target.checked ? 'on' : 'off'); loadPhotos(); });
    el.querySelectorAll('[data-ok]').forEach(b => b.addEventListener('click', async () => { const [id, ok] = b.dataset.ok.split('|'); gotPhotos(await Api.admin('photo_set', { ids: [id], ok: Number(ok) })); }));
    // 테이블 1등 칸에 넣고 바로 화면에 👑
    el.querySelectorAll('[data-first]').forEach(b => b.addEventListener('click', () => {
      const i = b.dataset.first.indexOf('|'), t = b.dataset.first.slice(0, i), d = dressData();
      d.names[t] = b.dataset.first.slice(i + 1);
      dressStore.set(d);
      setupKey = null; drawSetup();
      setState('dress', state.step, state.phase, Object.assign({}, state.payload, { names: dressNames() }));
    }));
  }
  function dressNext() {
    if (state.step === 0) return setState('dress', 1, 'ready', { names: dressNames() });
    const winners = dressData().winners.map(cleanName).filter(Boolean);
    if (!winners.length) { notice('조작판에서 1위 이름을 먼저 넣어 주세요'); openDrawer(true); return; }
    const at = dressNames();
    return setState('dress', 1, 'result', { names: at, winners, winPics: winners.map(w => (at.find(x => x.n === w) || {}).p || picOf(w)) });
  }
  function buildDressSetup(el) {
    const d = dressData();
    el.innerHTML = '<h2>👟 테이블 1등</h2><div class="in-grid">' +
      config.teams.map((t, i) => `<input class="dr-in" data-t="${i + 1}" maxlength="20" placeholder="${esc(t)}" value="${esc(d.names[i + 1] || '')}">`).join('') +
      '</div><button class="primary" id="dr-show" style="width:100%">화면에 올리기</button>' +
      '<h2 style="margin-top:16px">🏆 대결 결과 (발표 전까지 가려져요)</h2><div class="in-grid">' +
      [0, 1, 2].map(i => `<input class="dr-win secret" maxlength="20" placeholder="${i + 1}위" value="${esc(d.winners[i] || '')}">`).join('') + '</div>' +
      `<p class="chip-row">${dressNames().map(x => `<button data-win="${esc(x.n)}">${esc(x.n)}</button>`).join('')}</p>` +
      '<p class="tools"><button id="dr-clear">1 · 2 · 3위 비우기</button></p>' + (Api.photoOn() ? '<div id="photo-list"></div>' : '');
    drawPhotoList();
    const read = () => {
      const names = {};
      el.querySelectorAll('.dr-in').forEach(i => { const v = cleanName(i.value); if (v) names[i.dataset.t] = v; });
      return { names, winners: [...el.querySelectorAll('.dr-win')].map(i => cleanName(i.value)) };
    };
    const rebuild = () => { setupKey = null; drawSetup(); };
    el.querySelectorAll('input').forEach(i => i.addEventListener('input', () => dressStore.set(read())));
    $('dr-show').addEventListener('click', () => { dressStore.set(read()); rebuild(); setState('dress', state.step, state.phase, Object.assign({}, state.payload, { names: dressNames() })); });
    $('dr-clear').addEventListener('click', () => { dressStore.set({ names: read().names, winners: [] }); rebuild(); });
    el.querySelectorAll('[data-win]').forEach(b => b.addEventListener('click', () => {
      const cur = read(), at = cur.winners.indexOf('');
      if (cur.winners.includes(b.dataset.win) || at < 0) return;
      cur.winners[at] = b.dataset.win;
      dressStore.set(cur);
      rebuild();
    }));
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
  // 3초 안에 한 번 더 눌러야 실행 (브라우저 확인 창은 쓰지 않음).
  // 버튼은 #center 밖에 둔다 (#center 는 2초마다 다시 그려져 «한 번 더 누르기» 상태가 풀리므로)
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
      photos = null; photoZoom = '';
      localStorage.removeItem('lucky_back');
      state = await getStateTimed();
      notePhase();
      agg = null;
      drawAll();
      refreshAgg();
      notice('전체 리셋했어요. 휴대폰은 팀 고르기부터 다시 시작해요');
    });
  }
  armReset($('reset-all'), '전체 초기화');

  // ── 8. 키보드 ──────────────────────────────────────────────
  document.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || e.target.isContentEditable) return;
    if (e.key === 'm' || e.key === 'M' || e.key === 'ㅡ') { e.preventDefault(); openDrawer($('app').classList.contains('hidden')); return; }
    if (e.key === 'Escape') { openDrawer(false); return; }
    // 스페이스: 아래 막대의 큰 버튼과 같다 (꺼져 있으면 아무 일도 없음). 누르고 있어도 한 번만
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) $('next-btn').click(); }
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
  async function refreshAggOnce() {
    const key = `${state.program}|${state.step}`;
    const [a, s] = await Promise.all([
      Api.admin('agg', { program: state.program, step: state.step }),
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
    agg = splitWaiting(a);
    drawCenter();
    drawSetup();
    drawLuckyCount();
    drawScores();
    drawPresent();
  }
  drawAll();
  refreshAgg();
  setInterval(refreshAgg, Api.realtime() ? 1000 : config.aggPollMs);
})();
