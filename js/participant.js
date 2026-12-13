// 참석자 화면 (설계 문서 6-1)
// 상태를 3초(±0.5초) 간격으로 조회하고, rev 가 바뀔 때만 화면을 다시 그린다.
// 게임별 화면은 js/games/*.js 가 window.Games[program] 에 등록한다. 없으면 기본 화면을 그린다.
window.Games = window.Games || {};

(async function () {
  const $ = id => document.getElementById(id);
  const main = $('main');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ── 1. 데이터 불러오기 ─────────────────────────────────────
  const { config, games } = await Api.loadData();
  const names = config.programNames;
  const params = new URLSearchParams(location.search);
  const pollMs = params.get('fast') === '1' ? 500 : config.pollMs;
  const jitter = params.get('fast') === '1' ? 0 : config.pollJitterMs;

  let team = Api.store.get('team');
  // 별명: 순위 화면에 다른 사람에게 보인다. 자동으로 하나 붙여 주고 바꿀 수 있게 (실명 말고)
  let nick = Api.store.get('nick');
  let nickEdit = false; // «조 · 별명 바꾸기» 로 들어왔으면 조를 고른 뒤 별명 화면을 한 번 더 보여 준다
  const NICK_A = ['춤추는', '졸린', '배고픈', '신나는', '용감한', '수줍은', '반짝이는', '느긋한', '재빠른', '행복한', '씩씩한', '엉뚱한', '다정한', '말랑한', '똑똑한', '해맑은', '노래하는', '뒹구는'];
  const NICK_B = ['펭귄', '수달', '고양이', '강아지', '판다', '다람쥐', '토끼', '햄스터', '코알라', '부엉이', '돌고래', '여우', '사슴', '오리', '고래', '알파카', '양', '호랑이'];
  const pickOne = a => a[Math.floor(Math.random() * a.length)];
  const randomNick = () => `${pickOne(NICK_A)} ${pickOne(NICK_B)}`;
  const cleanNick = s => Array.from(String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/^[=+\-@]+/, '').trim()).slice(0, 10).join('');
  // 테이블 안내지의 조별 QR(?team=N)로 들어오면 그 조를 자동 선택 (처음 한 번). 주소에서는 지워 둔다
  const urlTeam = Number(params.get('team'));
  if (urlTeam >= 1 && urlTeam <= config.teamCount) {
    if (!team) { team = urlTeam; Api.store.set('team', team); }
    params.delete('team');
    history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : ''));
  }
  // 응답 받는 중 → 마감으로 바뀌는 순간 부를 함수 (지금 화면의 게임이 등록). 화면을 새로 그릴 때마다 비운다
  let closeFlush = null;
  let renderSeq = 0; // 화면을 새로 그릴 때마다 1 증가 (모든 프로그램 공통)
  let state = null;       // 마지막으로 받은 상태
  let drawnRev = -1;      // 마지막으로 그린 rev
  let netOk = true;

  // ── 2. 상단 표시: 조 번호 · 연결 상태 ─────────────────────────
  function drawHead() {
    $('team-label').textContent = team ? `${team}조${nick ? ' · ' + nick : ''}` : '';
    const pending = Api.pendingCount();
    const net = $('net');
    if (!netOk) { net.textContent = '연결 확인 중…'; net.className = 'p-net warn'; }
    else if (pending) { net.textContent = '다시 보내는 중'; net.className = 'p-net warn'; }
    else { net.textContent = Api.MOCK ? '목업 모드' : ''; net.className = 'p-net'; }
    // 투표가 열려 있는 동안은 조 바꾸기를 숨긴다
    const voteOpen = state && state.program === 'vote' && state.phase === 'open';
    $('change-team').classList.toggle('hidden', !team || voteOpen);
  }

  // ── 3. 제출 결과 알림 ───────────────────────────────────────
  // 화면 안에 id="toast" 칸이 있으면 거기에 표시한다
  function toast(text, kind) {
    const el = $('toast');
    if (!el) return;
    el.textContent = text;
    el.className = 'toast' + (kind ? ' ' + kind : '');
  }
  Api.onQueue(ev => {
    if (ev.type === 'queued') toast('제출했습니다');
    if (ev.type === 'retrying') toast('다시 보내는 중…', 'warn');
    if (ev.type === 'saved') toast('제출했습니다 ✓');
    if (ev.type === 'rejected') toast('마감 뒤에 도착해 반영되지 않았습니다', 'bad');
    drawHead();
  });

  // ── 4. 조 선택 화면 ─────────────────────────────────────────
  function drawTeamSelect() {
    let html = `<p class="p-title">몇 조인가요?</p><p class="p-sub">앉은 테이블의 조 번호를 눌러 주세요.</p><div class="team-grid">`;
    for (let t = 1; t <= config.teamCount; t++) html += `<button data-team="${t}">${t}조</button>`;
    main.innerHTML = html + '</div>';
    main.querySelectorAll('[data-team]').forEach(b => b.addEventListener('click', () => {
      team = Number(b.dataset.team);
      Api.store.set('team', team);
      ensureJoined();
      drawnRev = -1;
      render();
    }));
    drawHead();
  }
  $('change-team').addEventListener('click', () => { team = null; nickEdit = true; Api.store.del('team'); drawTeamSelect(); });

  // ── 4-1. 별명 정하기 (자동 별명이 채워져 있고, 🎲 로 다시 뽑거나 고칠 수 있음) ──
  function drawNickSelect() {
    const start = nick || randomNick();
    main.innerHTML = `<p class="p-title">별명을 정해 주세요</p>
      <p class="p-sub">게임 순위에 별명이 다른 사람에게 보여요. <b>실명 말고</b> 재미있는 별명으로! (10자까지)</p>
      <div class="nick-row"><input id="nick-in" maxlength="20" autocomplete="off" value="${esc(start)}">
      <button id="nick-dice" aria-label="다른 별명">🎲</button></div>
      <button class="primary submit-btn" id="nick-ok" style="margin-top:14px">이 별명으로 시작</button>`;
    const input = $('nick-in');
    const ok = $('nick-ok');
    const sync = () => { ok.disabled = !cleanNick(input.value); };
    input.addEventListener('input', () => {
      const v = Array.from(input.value).slice(0, 10).join('');
      if (v !== input.value) input.value = v;
      sync();
    });
    $('nick-dice').addEventListener('click', () => { input.value = randomNick(); sync(); });
    ok.addEventListener('click', () => {
      const v = cleanNick(input.value);
      if (!v) return;
      nick = v;
      nickEdit = false;
      Api.store.set('nick', nick);
      ensureJoined();
      drawnRev = -1;
      render();
    });
    sync();
    drawHead();
  }

  // ── 5. 게임 화면에 넘겨줄 도구 ───────────────────────────────
  const ctx = {
    get team() { return team; },
    device: Api.deviceId, config, games, esc, toast, Api,
    resultTable: (result, unit, opts) => drawResultTable(result, unit, opts),
    serverNow: () => serverNow(),
    onClose: fn => { closeFlush = fn; },
    // 지금 화면 번호. 기다리는(await) 동안 이 값이 바뀌었으면 다른 화면으로 넘어간 것이라 그리면 안 됨
    get renderSeq() { return renderSeq; },
    choiceForm: (el, opts) => choiceForm(el, opts),
    submit(value, extra) {
      Api.submit({ team, program: state.program, step: state.step, value, extra: extra || {}, rev: state.rev });
    }
  };

  // ── 5-1. 고르기 → 제출 (보기를 누르면 «선택» 만 되고, «제출하기» 를 눌러야 보낸다) ──
  // opts: { buttons: 보기 버튼들(data-v), submitted: 이미 제출한 값, allowChange: 제출 뒤 바꿀 수 있는지,
  //         label: 값 → 보여 줄 이름, onSubmit: 값 → 보내기 }
  // 돌려주는 것: { lock(text) } — 시간 끝 등으로 더 못 고르게 할 때
  function choiceForm(el, opts) {
    const btns = Array.from(opts.buttons);
    let submitted = opts.submitted;
    let pending = submitted;
    let locked = false;
    let held = false; // 잠시 막기 (사진이 아직 안 떴을 때 등)
    const wrap = document.createElement('div');
    wrap.innerHTML = '<p class="choice-hint" id="choice-hint"></p><button class="primary submit-btn" id="choice-send" disabled>제출하기</button>';
    el.appendChild(wrap);
    const hint = wrap.querySelector('#choice-hint');
    const send = wrap.querySelector('#choice-send');
    const same = (a, b) => a !== undefined && b !== undefined && String(a) === String(b);
    const val = b => (b.dataset.v !== undefined ? b.dataset.v : b.dataset.i);
    const toastEl = el.querySelector('#toast');
    if (toastEl) el.appendChild(toastEl);
    const label = v => (opts.label ? opts.label(v) : v);

    function draw() {
      btns.forEach(b => {
        b.classList.toggle('primary', same(val(b), submitted));
        b.classList.toggle('picked', same(val(b), pending) && !same(pending, submitted));
        b.disabled = locked || held || (submitted !== undefined && !opts.allowChange);
      });
      if (locked) { send.disabled = true; return; }
      if (held) { send.disabled = true; hint.textContent = held; return; }
      if (submitted !== undefined && same(pending, submitted)) {
        send.disabled = true;
        send.textContent = '제출 완료 ✓';
        hint.textContent = opts.allowChange ? `제출함: ${label(submitted)} · 마감 전까지 다른 걸 골라 다시 제출할 수 있어요` : `제출함: ${label(submitted)}`;
        return;
      }
      send.disabled = pending === undefined;
      send.textContent = submitted === undefined ? '제출하기' : '다시 제출하기';
      hint.textContent = pending === undefined ? '보기를 고른 뒤 «제출하기» 를 눌러 주세요' : `선택: ${label(pending)} · «${send.textContent}» 를 눌러야 반영돼요`;
    }
    btns.forEach(b => b.addEventListener('click', () => {
      if (locked || held || (submitted !== undefined && !opts.allowChange)) return;
      pending = val(b);
      draw();
    }));
    send.addEventListener('click', () => {
      if (locked || held || pending === undefined || same(pending, submitted)) return;
      submitted = pending;
      opts.onSubmit(submitted);
      draw();
    });
    draw();
    const api = {
      // 고르기만 하고 아직 제출 안 한 답이 있으면 지금 제출 (시간 끝 · 마감 등). 제출했으면 true
      flush() {
        if (pending === undefined || same(pending, submitted)) return false;
        submitted = pending;
        opts.onSubmit(submitted);
        draw();
        return true;
      },
      // 잠시 막기: hold('안내 문구') 로 막고, hold(false) 로 풀기
      hold(text) {
        held = text || false;
        draw();
      },
      lock(text) {
        locked = true;
        btns.forEach(b => { b.disabled = true; });
        draw();
        if (text) hint.textContent = text;
      },
      get pending() { return pending; },
      get submitted() { return submitted; }
    };
    // 진행자가 마감하는 순간 고르기만 한 답을 자동 제출 (서버는 마감 뒤 10초까지 받는다)
    closeFlush = () => api.flush();
    return api;
  }

  // ── 6. 기본 화면 (게임 모듈이 없을 때) ─────────────────────────
  const PHASE_TEXT = { ready: '곧 시작합니다', open: '응답을 받고 있습니다', closed: '마감되었습니다', result: '결과 발표' };
  // unit: 기록 뒤에 붙일 단위 (예: 'ms', '초', '%')
  // opts.peopleFirst: 개인 순위를 조별 순위보다 먼저 (퀴즈)
  function drawResultTable(result, unit, opts) {
    if (!result || !result.ranks) return '';
    // 순위를 매길 조가 없을 때: 아무도 안 했거나, 응답이 2명 미만인 조뿐일 때
    if (!result.ranks.length && !(result.excluded || []).length) return ((opts && opts.peopleFirst) ? drawPeople(result.people) : '') + '<p class="p-big">참여한 조가 없어요</p>';
    let html = (opts && opts.peopleFirst) ? drawPeople(result.people) : '';
    if (!result.ranks.length) html += '<p class="p-sub">2명 이상 참여한 조가 없어 이번에는 순위가 없어요.</p>';
    // 개인 최고 기록이 이 기기면 크게 알린다 (best.device 는 기기 번호 앞 4자리)
    if (result.best && String(Api.deviceId).slice(0, 4) === result.best.device) {
      html += `<div class="best-banner">🏆 최고 기록! ${esc(Scoring.fmt(result.best.record))}${unit || ''}</div>`;
    }
    // 점수 칸 · 누적 점수는 config.showScores 가 true 일 때만 (시상 방식이 정해지면 켬)
    const sc = config.showScores;
    html += `<table class="rank-table"><tr><th>순위</th><th>조</th><th>기록</th>${sc ? '<th>점수</th>' : ''}</tr>`;
    result.ranks.forEach(r => {
      html += `<tr class="${r.team === team ? 'mine' : ''}"><td>${r.rank}위</td><td>${r.team}조</td><td>${esc(Scoring.fmt(r.record))}${unit || ''}</td>${sc ? `<td>+${r.points}</td>` : ''}</tr>`;
    });
    (result.excluded || []).forEach(t => {
      html += `<tr class="${t === team ? 'mine' : ''}"><td>-</td><td>${t}조</td><td colspan="${sc ? 2 : 1}">참여 인원 부족</td></tr>`;
    });
    html += '</table>';
    if (sc && result.totals) html += `<p class="p-sub" style="margin-top:16px">우리 조 누적 점수: <b>${result.totals[team] || 0}점</b></p>`;
    if (!(opts && opts.peopleFirst)) html += drawPeople(result.people);
    return html;
  }
  // 개인 TOP 5 · 내 순위 (scoring.personalRanks 결과)
  function drawPeople(p) {
    if (!p || !p.top || !p.top.length) return '';
    const me = p.rankOf && p.rankOf[Api.deviceId];
    let html = `<div class="people-card"><p class="howto-title">🏅 개인 TOP 5 · ${esc(p.label)}</p><ol class="people">`;
    p.top.forEach(r => {
      html += `<li class="${r.device === Api.deviceId ? 'mine' : ''}"><span class="pr">${r.rank}위</span>
        <span class="pn">${esc(r.nick || '(별명 없음)')}</span><span class="pt">${r.team}조</span>
        <span class="pv">${esc(Scoring.fmt(r.record))}${esc(p.unit)}</span></li>`;
    });
    html += '</ol>';
    html += me ? `<p class="my-rank">내 순위 <b>${me.rank}위</b> / ${p.total}명 · ${esc(Scoring.fmt(me.record))}${esc(p.unit)}</p>`
      : '<p class="my-rank muted">이번 게임 개인 순위에 기록이 없어요</p>';
    return html + '</div>';
  }

  function drawDefault(s) {
    if (s.program === 'lobby') {
      // 맨 앞 대기 화면: 오늘 참여하는 방법 + 순서 (처음 들어온 사람이 이것만 읽으면 되게)
      const order = config.programs.filter(p => p !== 'lobby' && p !== 'end')
        .map(p => `<li>${esc(names[p] || p)}</li>`).join('');
      main.innerHTML = `<p class="p-big" style="margin-top:28px">잠시 후 시작합니다</p>
        <p class="p-sub" style="text-align:center"><b>${team}조</b> · <b>${esc(nick)}</b> 으로 참여 중이에요</p>
        <div class="lobby-card">
          <p class="howto-title">📱 이렇게 참여해요</p>
          <ol>
            <li><b>이 화면을 켜 둔 채로</b> 기다려 주세요. 진행자가 넘기면 화면이 저절로 바뀌어요 (새로고침 안 해도 돼요)</li>
            <li>위쪽 띠가 <span class="mini-strip">🟢 지금 참여하세요!</span> 로 바뀌면 참여할 차례예요</li>
            <li>보기를 고른 뒤 꼭 <b>«제출하기»</b> 를 눌러 주세요</li>
            <li>휴대폰 화면이 꺼져도 괜찮아요. 다시 켜면 이어서 참여할 수 있어요</li>
            <li>조를 잘못 골랐다면 맨 아래 <b>«조 바꾸기»</b></li>
          </ol>
        </div>
        <div class="lobby-card">
          <p class="howto-title">🗓 오늘의 순서</p>
          <ol class="lobby-order">${order}</ol>
          <p class="p-sub" style="margin:8px 0 0">게임마다 시작 전에 방법을 화면에 안내해 드려요.</p>
        </div>
        <p class="lobby-note">이름 · 연락처는 받지 않아요. 행사가 끝나면 기록은 모두 지워요.<br>화면이 멈춘 것 같으면 새로고침해 주세요.</p>`;
      // 대기 중에 게임 사진을 미리 받아 둔다 (6-1)
      (games.zoom || []).forEach(q => { if (q.img) new Image().src = q.img; });
      (games.price || []).forEach(q => (q.items || []).forEach(it => { if (it.img) new Image().src = it.img; }));
      return;
    }
    if (s.program === 'end') {
      main.innerHTML = `<p class="p-big">함께해 주셔서 감사합니다</p>`;
      return;
    }
    main.innerHTML = `<p class="p-title">${esc(names[s.program] || s.program)}</p>
      <p><span class="phase-tag">${PHASE_TEXT[s.phase] || s.phase}</span></p>
      ${s.phase === 'result' ? drawResultTable(s.payload.result) : ''}
      <div id="toast" class="hidden"></div>`;
  }

  // ── 7. 화면 그리기 ──────────────────────────────────────────
  function render() {
    if (!team) { drawPhase(null); drawHowTo(null); return drawTeamSelect(); }
    if (!nick || nickEdit) { drawPhase(null); drawHowTo(null); return drawNickSelect(); }
    if (!state) { main.innerHTML = '<p class="p-big">불러오는 중…</p>'; drawHead(); return; }
    drawnRev = state.rev;
    closeFlush = null;
    renderSeq++;
    // 응답 시작 시각(startAt) 전이면 게임 대신 카운트다운을 보이고, 시각이 되면 다시 그린다
    if (countdownLeft(state) > 0) {
      startCountdown(state);
      drawPhase(state);
      drawHowTo(state);
      drawHead();
      return;
    }
    const mod = window.Games[state.program];
    if (mod) mod.render(main, state, ctx);
    else drawDefault(state);
    drawPhase(state);
    drawHowTo(state);
    drawHead();
  }

  // ── 7-0. «이렇게 해요» 안내 (js/howto.js): 대기(문제 표시) 땐 카드, 응답 중엔 한 줄 ──
  function drawHowTo(s) {
    const box = $('howto');
    const h = s && window.HowTo && window.HowTo[s.program];
    const pick = v => (typeof v === 'function' ? v(games) : v);
    if (!h || !team) { box.className = 'howto hidden'; box.innerHTML = ''; return; }
    if (s.phase === 'ready' && h.steps) {
      box.className = 'howto howto-card';
      box.innerHTML = '<p class="howto-title">📖 이렇게 해요</p><ol>' + pick(h.steps).map(t => `<li>${t}</li>`).join('') + '</ol>';
    } else if (s.phase === 'open' && h.tip) {
      box.className = 'howto howto-tip';
      box.innerHTML = '💡 ' + pick(h.tip);
    } else {
      box.className = 'howto hidden';
      box.innerHTML = '';
    }
  }

  // ── 7-1. 단계 표시: 배경색 · 상단 띠 · 넘어가는 순간 전체 화면 알림 ──────────
  const STRIP = {
    ready: '⏳ 잠시만요, 곧 시작해요',
    open: '🟢 지금 참여하세요!',
    closed: '⏹ 마감되었습니다',
    result: '🏆 결과 발표!'
  };
  const FLASH = {
    open: { big: '시작!', vibrate: [150, 80, 150] },
    closed: { big: '마감!', vibrate: [120] },
    result: { big: '결과 발표!', vibrate: [80, 60, 80, 60, 200] }
  };
  let lastSeen = null; // 마지막으로 본 { program, step, phase } (처음 접속 · 새로고침 때는 알림 없음)
  let flashTimer = null;
  function drawPhase(s) {
    const strip = $('phase-strip');
    const plain = !s || s.program === 'end';
    const phase = plain ? '' : (s.program === 'lobby' ? 'ready' : s.phase);
    document.body.className = phase ? `ph-${phase}` : '';
    strip.classList.toggle('hidden', !phase);
    strip.textContent = phase ? (s && s.program === 'lucky' ? '🎁 추첨!' : STRIP[phase]) : '';
    strip.className = `phase-strip${phase ? ' strip-' + phase : ' hidden'}`;
    if (!s) return;

    // 단계가 바뀐 순간에만 알림 (같은 프로그램 · 문제에서 단계가 넘어갔거나, 새 프로그램이 바로 응답 단계로 시작)
    const now = { program: s.program, step: s.step, phase: s.phase };
    const changed = lastSeen && (lastSeen.program !== now.program || lastSeen.step !== now.step || lastSeen.phase !== now.phase);
    lastSeen = now;
    if (!changed || !FLASH[s.phase] || s.program === 'lobby' || s.program === 'end' || s.program === 'lucky') return;
    // 카운트다운이 있으면 «시작!» 은 카운트다운이 끝날 때 띄운다
    if (s.phase === 'open' && countdownLeft(s) > 0) return;
    showFlash(s.phase, s.program);
  }
  function showFlash(phase, program) {
    const f = FLASH[phase];
    $('flash-big').textContent = f.big;
    $('flash-sub').textContent = names[program] || '';
    const el = $('flash');
    el.className = `flash flash-${phase}`;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { el.className = 'flash hidden'; }, 1300);
    // 진동: 안드로이드만 (아이폰 사파리는 지원하지 않음)
    if (navigator.vibrate) navigator.vibrate(f.vibrate);
  }

  // ── 7-1-1. 다 같이 카운트다운 (서버가 정한 시작 시각까지) ─────────────────
  let clockOffset = null; // 서버 시계 - 이 휴대폰 시계 (ms)
  const serverNow = () => Date.now() + (clockOffset || 0);
  function countdownLeft(s) {
    const at = s && s.phase === 'open' && s.payload && s.payload.startAt;
    return at ? at - serverNow() : 0;
  }
  let cdTimer = null, cdKey = '';
  function startCountdown(s) {
    const key = `${s.program}|${s.step}|${s.payload.startAt}`;
    if (cdKey === key && cdTimer) return; // 이미 세는 중
    cdKey = key;
    clearInterval(cdTimer);
    main.innerHTML = `<div class="countdown"><p class="cd-title">${esc(names[s.program] || '')}</p>
      <p class="cd-num" id="cd-num"></p><p class="cd-sub">다 같이 시작해요! 화면을 보고 기다려 주세요</p></div>`;
    const tick = () => {
      const left = countdownLeft(state);
      const numEl = document.getElementById('cd-num');
      // 다른 화면으로 넘어갔거나(마감 등) 시작 시각이 지나면 멈추고 게임 화면을 그린다
      if (!numEl || !state || `${state.program}|${state.step}|${state.payload && state.payload.startAt}` !== cdKey || state.phase !== 'open') {
        clearInterval(cdTimer); cdTimer = null; return;
      }
      if (left <= 0) {
        clearInterval(cdTimer); cdTimer = null;
        showFlash('open', state.program);
        drawnRev = -1;
        render();
        return;
      }
      const n = Math.ceil(left / 1000);
      if (numEl.textContent !== String(n)) {
        numEl.textContent = n;
        numEl.classList.remove('pop'); void numEl.offsetWidth; numEl.classList.add('pop');
        if (navigator.vibrate) navigator.vibrate(40);
      }
    };
    tick();
    cdTimer = setInterval(tick, 100);
  }
  // 알림은 눌러도 바로 닫힌다
  $('flash').addEventListener('pointerdown', () => { $('flash').className = 'flash hidden'; });

  // ── 7-2. 휴대폰에 저장한 답 지우기 ──────────────────────────────
  // 전체 초기화(epoch 증가): 이 행사 관련 저장값을 모두 지운다 (운세 카드 · 답 · 보내지 못한 응답)
  // 이 문제 다시 하기(payload.attempt 증가): 그 문제의 저장된 답만 지운다
  // github.io 는 다른 페이지와 저장 공간을 같이 쓰므로 우리 키 이름만 골라 지운다
  const ANSWER_KEY = {
    vote: 'ans_vote_', game_quiz: 'quiz_', game_zoom: 'zoom_', game_ten: 'ten_',
    game_reaction: 'reaction_', game_shake: 'shake_', game_balance: 'balance_', game_price: 'price_'
  };
  const OUR_KEYS = /^(ans_vote_|quiz_|zoom_|ten_|reaction_|shake_|balance_|price_|lucky_fx\||att\||fortune_id$|queue$)/;
  function resetStoredAnswers(s) {
    const st = Api.store;
    const epoch = s.epoch || 0;
    const seenEpoch = st.get('epoch');
    if (seenEpoch !== null && seenEpoch !== epoch) {
      st.keys().filter(k => OUR_KEYS.test(k)).forEach(k => st.del(k));
      drawnRev = -1; // 화면도 새로 그린다
    }
    if (seenEpoch !== epoch) st.set('epoch', epoch);

    const prefix = ANSWER_KEY[s.program];
    if (!prefix) return;
    const attKey = `att|${s.program}|${s.step}`;
    const attempt = (s.payload && s.payload.attempt) || 0;
    const seenAtt = st.get(attKey) || 0;
    if (attempt > seenAtt) {
      st.del(prefix + s.step);
      const q = st.get('queue') || {};
      delete q[`${s.program}|${s.step}`];
      st.set('queue', q);
      drawnRev = -1;
    }
    if (attempt !== seenAtt) st.set(attKey, attempt);
  }

  // ── 8. 상태 조회 반복 ───────────────────────────────────────
  let timer = null;
  // 한 번에 하나만 조회한다. 조회 중에 화면이 다시 켜지는 등으로 또 불리면 끝난 뒤 바로 한 번 더
  let polling = false, pollAgain = false;
  async function poll() {
    clearTimeout(timer);
    if (polling) { pollAgain = true; return; }
    polling = true;
    const t0 = Date.now();
    let s = await Api.getState().then(x => { netOk = true; return x; }, () => { netOk = false; return null; });
    // 서버 시각(now)으로 이 휴대폰 시계와의 차이를 보정한다 (요청 왕복의 가운데를 서버 시각으로 봄)
    if (s && typeof s.now === 'number') {
      const off = s.now - (t0 + Date.now()) / 2;
      clockOffset = clockOffset === null ? off : clockOffset * 0.7 + off * 0.3;
    }
    polling = false;
    // 늦게 도착한 옛 상태(rev 가 더 작음)는 무시한다
    if (s && state && typeof s.rev === 'number' && s.rev < state.rev) s = null;
    if (s) {
      resetStoredAnswers(s);
      // 응답 받는 중 → 마감: 화면을 바꾸기 전에 고르기만 한 답 · 입력값 · 진행 중 기록을 자동 제출
      if (closeFlush && state && state.phase === 'open' && s.phase !== 'open' && state.program === s.program && state.step === s.step) {
        closeFlush();
        closeFlush = null;
      }
      const liveChanged = state && JSON.stringify(s.live) !== JSON.stringify(state.live);
      state = s;
      if (s.rev !== drawnRev) render();
      else if (liveChanged && window.Games[s.program] && window.Games[s.program].onLive) window.Games[s.program].onLive(s, ctx);
      Api.flush(); // 대기열에 남은 응답이 있으면 다시 보낸다
      ensureJoined(); // 참가 등록이 아직 안 됐으면 다시 (서버는 등록된 기기의 응답만 집계)
    }
    drawHead();
    if (pollAgain) { pollAgain = false; timer = setTimeout(poll, 0); return; }
    timer = setTimeout(poll, pollMs + (Math.random() * 2 - 1) * jitter);
  }
  // 화면이 다시 켜지면 기다리지 않고 바로 조회
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') poll(); });

  // ── 9. 참가 등록: 성공할 때까지 조회마다 다시 시도 ──────────────────
  // joined 에 «조 번호|기기 목록 세대» 를 기억한다. 조를 바꾸거나 목록이 비워지면 다시 등록된다
  let joining = false;
  // 서버가 접속 기기 목록을 비우면(devEpoch 증가) 다시 등록한다
  function ensureJoined() {
    const want = `${team}|${(state && state.devEpoch) || 0}|${nick}`;
    if (!team || !nick || nickEdit || joining || Api.store.get('joined') === want) return;
    joining = true;
    Api.join(team, nick).then(res => {
      joining = false;
      if (res && res.ok) Api.store.set('joined', want);
    });
  }

  // ── 10. 시작 ───────────────────────────────────────────────
  Api.store.del('joined'); // 다시 접속하면 한 번 더 등록 (서버 목록이 초기화됐을 수 있음)
  ensureJoined();
  render();
  poll();
})();
