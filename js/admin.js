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
  const stepsOf = p => GAME_KEY[p] ? Math.max(1, (games[GAME_KEY[p]] || []).length) : 1;

  let state = await Api.getState();
  let agg = null;

  // ── 3. 상태 바꾸기 ──────────────────────────────────────────
  async function setState(program, step, phase, payload) {
    state = await Api.admin('admin_set', { program, step, phase, payload: payload || {} });
    agg = null;
    drawAll();
    refreshAgg();
  }

  // 결과 계산: 프로그램별로 scoring.js 를 부른다
  function computeResult(a) {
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
      // 결과는 방금 집계한 최신 응답으로 계산한다
      const a = await Api.admin('agg', { program: state.program, step: state.step });
      return setState(state.program, state.step, 'result', Object.assign(basePayload(), { result: computeResult(a) }));
    }
    return setState(state.program, state.step, phase, basePayload());
  }
  // 다음 문제로 갈 때 게임이 넘길 값이 있으면 stepPayload 로 받는다 (밸런스 게임 생존자)
  function goStep(step) {
    if (step < 0 || step >= stepsOf(state.program)) return;
    const mod = AdminGames[state.program];
    return setState(state.program, step, 'ready', mod && mod.stepPayload ? mod.stepPayload(state, step) : {});
  }
  // 마감 잠금: 게임이 closeLockUntil 을 주면 응답 중에 그 시각까지 마감 버튼을 잠근다 (7-8)
  function closeLockLeft() {
    const mod = AdminGames[state.program];
    if (state.phase !== 'open' || !mod || !mod.closeLockUntil) return 0;
    return Math.max(0, mod.closeLockUntil(state, { config, games }) - Date.now());
  }

  // 스페이스: 단계 순서대로, result 다음에는 다음 문제 (마감 잠금 중이면 넘어가지 않음)
  // 서버 응답을 기다리는 동안(1~2초) 다시 눌러 두 단계가 넘어가지 않게 막는다
  let advancing = false;
  function nextStage() {
    if (advancing || closeLockLeft() > 0) return;
    if (state.program === 'lobby' || state.program === 'end') return;
    // 게임이 끝났으면(밸런스 게임 종료) 다음 문제로 넘어가지 않는다
    const mod = AdminGames[state.program];
    if (state.phase === 'result' && mod && mod.canAdvance && !mod.canAdvance(state)) return;
    const i = PHASES.indexOf(state.phase);
    let p = null;
    if (i < PHASES.length - 1) p = goPhase(PHASES[i + 1]);
    else if (state.step + 1 < stepsOf(state.program)) p = goStep(state.step + 1);
    if (!p) return;
    advancing = true;
    drawNextBtn();
    Promise.resolve(p).finally(() => { advancing = false; drawNextBtn(); });
  }

  // 큰 «다음 단계» 버튼: 지금 눌러야 할 것을 글자로 보여 준다
  function nextLabel() {
    if (state.program === 'end') return null;
    if (state.program === 'lobby') return { text: '왼쪽 목록에서 첫 프로그램을 고르세요', ok: false };
    if (advancing) return { text: '처리 중…', ok: false };
    const mod = AdminGames[state.program];
    const n = stepsOf(state.program);
    if (state.phase === 'ready') return { text: n > 1 ? `▶ 시작 (문제 ${state.step + 1}/${n} 응답 받기)` : '▶ 시작 (응답 받기)', ok: true };
    if (state.phase === 'open') {
      const left = closeLockLeft();
      return left > 0 ? { text: `■ 응답 마감 (${Math.ceil(left / 1000)}초 뒤 가능)`, ok: false } : { text: '■ 응답 마감', ok: true };
    }
    if (state.phase === 'closed') return { text: '결과 공개', ok: true };
    if (mod && mod.canAdvance && !mod.canAdvance(state)) return { text: '게임 끝 · 왼쪽에서 다음 프로그램을 고르세요', ok: false };
    if (state.step + 1 < n) return { text: `다음 문제 (${state.step + 2}/${n}) ▶`, ok: true };
    return { text: '끝 · 왼쪽에서 다음 프로그램을 고르세요', ok: false };
  }
  function drawNextBtn() {
    const b = $('next-btn');
    const l = nextLabel();
    b.classList.toggle('hidden', !l);
    if (!l) return;
    b.textContent = l.text;
    b.disabled = !l.ok;
  }
  $('next-btn').addEventListener('click', () => nextStage());

  // 단계 버튼: 이벤트는 한 번만 (위임). 잠긴 마감 버튼은 1초 길게 누르면 바로 마감
  let holdTimer = null;
  $('phase-bar').addEventListener('click', e => {
    const b = e.target.closest('[data-ph]');
    if (!b) return;
    if (b.dataset.ph === 'closed' && closeLockLeft() > 0) return;
    goPhase(b.dataset.ph);
  });
  $('phase-bar').addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-ph="closed"]');
    if (!b || closeLockLeft() <= 0) return;
    holdTimer = setTimeout(() => goPhase('closed'), 1000);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev =>
    $('phase-bar').addEventListener(ev, () => clearTimeout(holdTimer)));

  function drawLockInfo() {
    const left = closeLockLeft();
    $('lock-info').textContent = left > 0 ? `마감 버튼은 ${Math.ceil(left / 1000)}초 뒤에 켜집니다 (급하면 1초 길게 누르기)` : '';
    // 잠금이 풀리는 순간 버튼 모양도 바꾼다
    const cb = document.querySelector('[data-ph="closed"]');
    if (cb) cb.classList.toggle('locked', left > 0);
    drawNextBtn(); // 마감 남은 초 표시
  }
  setInterval(drawLockInfo, 500);

  // ── 4. 왼쪽: 프로그램 목록 · 문제 번호 ─────────────────────────
  function drawLeft() {
    $('prog-list').innerHTML = config.programs.map(p =>
      `<button data-p="${p}" class="${p === state.program ? 'on' : ''}">${esc(names[p] || p)}</button>`).join('');
    $('prog-list').querySelectorAll('[data-p]').forEach(b =>
      b.addEventListener('click', () => setState(b.dataset.p, 0, 'ready')));
    const n = stepsOf(state.program);
    $('step-nav').classList.toggle('hidden', n <= 1);
    $('step-label').textContent = `문제 ${state.step + 1} / ${n}`;
  }
  $('step-prev').addEventListener('click', () => goStep(state.step - 1));
  $('step-next').addEventListener('click', () => goStep(state.step + 1));

  // ── 5. 가운데: 현재 상태 · 단계 버튼 · 집계 ────────────────────
  function drawCenter() {
    $('now').textContent = names[state.program] || state.program;
    $('now-sub').textContent = `${PHASE_NAMES[state.phase]} · rev ${state.rev}` + (stepsOf(state.program) > 1 ? ` · 문제 ${state.step + 1}` : '');
    const showPhases = state.program !== 'lobby' && state.program !== 'end';
    // 버튼 줄은 바뀔 때만 다시 그린다 (길게 누르는 중에 버튼이 바뀌지 않도록)
    const locked = closeLockLeft() > 0;
    const cls = p => [p === state.phase ? 'on' : '', p === 'closed' && locked ? 'locked' : ''].filter(Boolean).join(' ');
    const bar = showPhases ? PHASES.map(p =>
      `<button data-ph="${p}" class="${cls(p)}">${PHASE_NAMES[p]}</button>`).join('') : '';
    if ($('phase-bar').innerHTML !== bar) $('phase-bar').innerHTML = bar;
    drawLockInfo();
    $('redo').classList.toggle('hidden', !showPhases);

    const c = $('center');
    if (state.program === 'lobby') return drawLobby(c);
    if (!agg) { c.innerHTML = '<p class="muted">집계 불러오는 중…</p>'; return; }

    // 게임별 관리자 표시가 있으면 그것을, 없으면 조별 응답 수
    let html = '';
    if (AdminGames[state.program] && AdminGames[state.program].draw) html = AdminGames[state.program].draw(state, agg, { config, games, esc });
    html += drawResponseCounts();
    if (state.phase === 'result') html += drawResult(state.payload.result);
    c.innerHTML = html;
  }

  function drawResponseCounts() {
    const by = {};
    agg.responses.forEach(r => { by[r.team] = (by[r.team] || 0) + 1; });
    let html = `<div class="panel"><h2>응답 ${agg.responses.length}건 (조별 응답 / 접속)</h2><div class="dev-grid">`;
    for (let t = 1; t <= config.teamCount; t++) html += `<div>${t}조<b>${by[t] || 0}</b><span class="muted">/ ${agg.devicesByTeam[t] || 0}</span></div>`;
    return html + '</div></div>';
  }

  function drawResult(result) {
    if (!result) return '';
    if (result.ranks) {
      let html = '<div class="panel"><h2>결과</h2><table class="agg-table"><tr><th>순위</th><th>조</th><th>기록</th><th>점수</th></tr>';
      result.ranks.forEach(r => { html += `<tr><td>${r.rank}</td><td>${r.team}조</td><td>${esc(r.record)}</td><td>+${r.points}</td></tr>`; });
      (result.excluded || []).forEach(t => { html += `<tr><td>-</td><td>${t}조</td><td colspan="2">응답 부족</td></tr>`; });
      if (result.best) html += `<tr><td colspan="4">개인 최고: ${esc(result.best.device)}… (${esc(result.best.record)})</td></tr>`;
      return html + '</table></div>';
    }
    if (result.votes) {
      return `<div class="panel"><h2>투표 결과</h2><table class="agg-table"><tr><th>순위</th><th>조</th><th>득표</th></tr>` +
        result.votes.map(r => `<tr><td>${r.rank}</td><td>${r.team}조</td><td>${r.votes}</td></tr>`).join('') + '</table></div>';
    }
    return '';
  }

  // 로비: 참석자 접속 QR + 조별 접속 기기 수
  function drawLobby(c) {
    const url = location.href.replace(/admin\.html.*$/, 'index.html') + (Api.MOCK ? '?mock=1' : '');
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    let html = `<div class="panel lobby"><div><div class="qr">${qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true })}</div><p class="url">${esc(url)}</p></div><div class="dev-grid">`;
    let total = 0;
    for (let t = 1; t <= config.teamCount; t++) {
      const n = agg ? (agg.devicesByTeam[t] || 0) : 0;
      total += n;
      html += `<div>${t}조<b>${n}</b></div>`;
    }
    c.innerHTML = html + `</div></div><p class="now-sub">접속 기기 합계 ${total}대</p>`;
  }

  // ── 6. 오른쪽: 조별 점수표 ───────────────────────────────────
  function drawScores() {
    const totals = agg ? agg.totals : {};
    let html = '';
    for (let t = 1; t <= config.teamCount; t++) {
      html += `<div class="score-row"><span class="t">${t}조</span><span class="pts">${totals[t] || 0}</span>
        <div class="adj">${[-5, -1, 1, 5].map(d => `<button data-t="${t}" data-d="${d}">${d > 0 ? '+' : ''}${d}</button>`).join('')}</div></div>`;
    }
    $('scores').innerHTML = html;
    $('scores').querySelectorAll('[data-t]').forEach(b => b.addEventListener('click', async () => {
      await Api.admin('score', { team: Number(b.dataset.t), delta: Number(b.dataset.d) });
      refreshAgg();
    }));
  }

  function drawAll() { drawLeft(); drawCenter(); drawScores(); }

  // ── 7. 도구 버튼 ────────────────────────────────────────────
  $('redo').addEventListener('click', async () => {
    // 다시 하기: 서버가 payload 를 비우므로, 넘겨받은 값(생존자 등)이 있으면 다시 넣는다
    const keep = basePayload();
    state = await Api.admin('redo', { program: state.program, step: state.step });
    if (Object.keys(keep).length) state = await Api.admin('admin_set', { program: state.program, step: state.step, phase: 'ready', payload: keep });
    drawAll();
    refreshAgg();
  });
  // 전체 초기화는 3초 안에 한 번 더 눌러야 실행 (브라우저 확인 창은 쓰지 않음)
  let armTimer = null;
  $('reset-all').addEventListener('click', async () => {
    const b = $('reset-all');
    if (!b.classList.contains('armed')) {
      b.classList.add('armed');
      b.textContent = '정말 초기화? 한 번 더 누르기';
      armTimer = setTimeout(() => { b.classList.remove('armed'); b.textContent = '전체 초기화'; }, 3000);
      return;
    }
    clearTimeout(armTimer);
    b.classList.remove('armed');
    b.textContent = '전체 초기화';
    await Api.admin('reset', { scope: 'all' });
    state = await Api.getState();
    drawAll();
    refreshAgg();
  });

  // ── 8. 키보드 ──────────────────────────────────────────────
  document.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || e.target.isContentEditable) return;
    if (e.code === 'Space') { e.preventDefault(); nextStage(); }
    if (e.key === 'ArrowRight') { e.preventDefault(); goStep(state.step + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); goStep(state.step - 1); }
  });

  // ── 9. 집계 2초 간격 조회 ────────────────────────────────────
  async function refreshAgg() {
    agg = await Api.admin('agg', { program: state.program, step: state.step });
    drawCenter();
    drawScores();
  }
  drawAll();
  refreshAgg();
  setInterval(refreshAgg, config.aggPollMs);
})();
