// 참석자 화면 (설계 문서 6-1)
// 실시간 서버면 상태를 바로 받고(조회는 15초마다 확인용), 아니면 3초(±0.5초) 간격으로 조회한다. rev 가 바뀔 때만 화면을 다시 그린다.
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
  // 이름(실명, 2026-12-14 결정): 순위 · 짝꿍 찾기에 쓴다. 저장 키 · 서버 칸 이름은 nick 그대로
  let nick = Api.store.get('nick');
  // 소속팀(2026-12-24): config.depts 의 번호(1부터), 0 = 아직 안 고름. 팀별 소회 카드에 쓴다. 게임 팀(식당 테이블)과는 다르다
  // 2026-12-25: 소속팀 · 한마디는 팀별 소회(talk)를 순서에 넣었을 때만 받는다
  const useTalk = config.programs.includes('talk');
  const depts = useTalk ? (config.depts || []) : [];
  // 생년월일(숫자 YYYYMMDD, 0 = 안 적음): AI 궁합에만 쓰고 화면에는 띄우지 않는다
  let birth = Api.store.get('birth') || 0;
  let mbti = Api.store.get('mbti') || '';   // 'ENFP' 처럼 네 글자, 빈칸 = 안 적음
  // 응답이 없는 화면: 상단 띠 · 남은 시간 · 전체 화면 알림을 띄우지 않는다
  const STATIC = ['opening', 'dress', 'dinner', 'end', 'talk', 'award', 'award2'];
  let dept = Api.store.get('dept') || 0;
  // '26년 소감 한마디: 40자까지, 비워도 된다
  let word = Api.store.get('word') || '';
  const cleanWord = s => Array.from(String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/^[=+\-@]+/, '').trim()).slice(0, 40).join('');
  // 이름 화면을 마쳤는지: 이름이 있고, 소속팀 목록이 있으면 소속팀도 골랐어야 한다
  const profileDone = () => !!nick && (!depts.length || (dept >= 1 && dept <= depts.length));
  let nickEdit = false; // «팀 · 이름 바꾸기» 로 들어왔으면 팀을 고른 뒤 이름 화면을 한 번 더 보여 준다
  const teamName = t => Scoring.teamName(config, t);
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

  // ── 2. 상단 표시: 팀 · 이름 · 연결 상태 ─────────────────────────
  function drawHead() {
    $('team-label').textContent = team ? `${teamName(team)}${nick ? ' · ' + nick : ''}` : '';
    const pending = Api.pendingCount();
    const net = $('net');
    if (!netOk) { net.textContent = '연결 확인 중…'; net.className = 'p-net warn'; }
    else if (pending) { net.textContent = '다시 보내는 중'; net.className = 'p-net warn'; }
    else { net.textContent = Api.MOCK ? '목업 모드' : ''; net.className = 'p-net'; }
    // 응답 받는 중에는 «팀 · 이름 바꾸기» 를 숨긴다
    const v = viewOf(state);
    const answering = v && v.phase === 'open';
    $('change-team').classList.toggle('hidden', !team || answering);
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

  // ── 4. 팀 선택 화면 (팀 이름 버튼, 한 줄에 하나) ─────────────────────
  function drawTeamSelect() {
    // 팀이 8개를 넘으면 두 줄로 (13 테이블이 한 화면에 들어오게)
    let html = `<p class="p-title">어느 테이블인가요?</p><p class="p-sub">내가 앉은 테이블을 눌러 주세요.</p><div class="team-list${config.teamCount > 8 ? ' cols2' : ''}" id="team-select">`;
    for (let t = 1; t <= config.teamCount; t++) html += `<button data-team="${t}">${esc(teamName(t))}</button>`;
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
  $('change-team').addEventListener('click', () => {
    // 잘못 누르면 «팀 선택 대기 중» 으로 빠지므로 한 번 묻는다
    if (!confirm('팀 · 이름을 다시 고를까요?')) return;
    team = null; nickEdit = true; Api.store.del('team'); ensureJoined(); drawTeamSelect(); });

  // 생년월일 입력 → 숫자 YYYYMMDD. 빈칸이면 0, 없는 날짜면 null
  function readBirth(text) {
    const d = String(text || '').replace(/\D/g, '');
    if (!d) return 0;
    return d.length === 8 && Scoring.validBirth(Number(d)) ? Number(d) : null;
  }

  // ── 4-1. 이름 적기 (실명, 10자까지) + 소속팀 고르기 + '26년 소감 한마디 (2026-12-24) ─────────
  function drawNickSelect() {
    const deptHtml = depts.length ? `<p class="nick-label">소속팀 <b>(꼭 골라 주세요)</b></p>
      <select id="dept-in" class="dept-in"><option value="0">소속팀을 골라 주세요</option>` +
      depts.map((d, i) => `<option value="${i + 1}"${dept === i + 1 ? ' selected' : ''}>${esc(d)}</option>`).join('') + '</select>' : '';
    main.innerHTML = `<p class="p-title">이름을 적어 주세요</p>
      <p class="p-sub"><b>${esc(teamName(team))}</b> · 게임 순위에 이름이 보여요 (10자까지)</p>
      <div class="nick-row"><input id="nick-in" maxlength="20" autocomplete="name" placeholder="예: 홍길동" value="${esc(nick || '')}"></div>
      <p class="nick-label">생년월일 8자리 <span>(안 적으면 궁합에서 빠져요)</span></p>
      <div class="nick-row"><input id="birth-in" inputmode="numeric" maxlength="10" autocomplete="off" placeholder="예: 19900315" value="${birth || ''}"></div>
      <p class="p-sub" id="birth-msg" style="margin-top:6px">화면에 공개하지 않고, 행사가 끝나면 지워요.</p>
      <p class="nick-label">MBTI <span>(하나씩 골라요 · 몰라도 괜찮아요)</span></p>
      ${MbtiPick.html(mbti)}
      ${deptHtml}
      ${useTalk ? `<p class="nick-label">'26년 소감 한마디 <span>(안 적어도 돼요 · 40자까지)</span></p>
      <div class="nick-row"><input id="word-in" maxlength="80" autocomplete="off" placeholder="예: 올해도 다들 고생 많았어요!" value="${esc(word || '')}"></div>
      <p class="p-sub" style="margin-top:6px">한마디는 팀별 소회 시간에 이름과 함께 큰 화면에 보여요.</p>` : ''}
      <button class="primary submit-btn" id="nick-ok" style="margin-top:14px">이대로 시작</button>`;
    const input = $('nick-in');
    const wordIn = $('word-in');
    const deptIn = $('dept-in');
    const ok = $('nick-ok');
    const birthIn = $('birth-in');
    const sync = () => {
      const b = readBirth(birthIn.value);
      $('birth-msg').textContent = b === null ? '날짜를 확인해 주세요 (예: 19900315). 비워 두어도 돼요.' : '화면에 공개하지 않고, 행사가 끝나면 지워요.';
      ok.disabled = !cleanNick(input.value) || b === null || MbtiPick.value(main) === null || (!!deptIn && !Number(deptIn.value));
    };
    birthIn.addEventListener('input', sync);
    MbtiPick.bind(main, sync);
    input.addEventListener('input', () => {
      const v = Array.from(input.value).slice(0, 10).join('');
      if (v !== input.value) input.value = v;
      sync();
    });
    if (wordIn) wordIn.addEventListener('input', () => {
      const v = Array.from(wordIn.value).slice(0, 40).join('');
      if (v !== wordIn.value) wordIn.value = v;
    });
    if (deptIn) deptIn.addEventListener('change', sync);
    ok.addEventListener('click', () => {
      const v = cleanNick(input.value);
      if (!v || readBirth(birthIn.value) === null || (deptIn && !Number(deptIn.value))) return;
      nick = v;
      dept = deptIn ? Number(deptIn.value) : 0;
      word = wordIn ? cleanWord(wordIn.value) : '';
      birth = readBirth(birthIn.value);
      Api.store.set('birth', birth);
      mbti = MbtiPick.value(main) || '';
      Api.store.set('mbti', mbti);
      nickEdit = false;
      Api.store.set('nick', nick);
      Api.store.set('dept', dept);
      Api.store.set('word', word);
      ensureJoined();
      drawnRev = -1;
      render();
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); });
    sync();
    drawHead();
  }

  // ── 5. 게임 화면에 넘겨줄 도구 ───────────────────────────────
  const ctx = {
    get team() { return team; },
    get nick() { return nick; },
    get birth() { return birth; },
    get mbti() { return mbti; },
    readBirth,
    // 궁합 화면에서 늦게 적은 생년월일 저장 · 다시 등록
    setBirth(b, m) { birth = b; mbti = m || ''; Api.store.set('birth', b); Api.store.set('mbti', mbti); ensureJoined(); drawnRev = -1; render(); },
    teamName,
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
  // 2026-12-24: 모든 게임 개인 순위를 먼저(위), 팀 순위를 아래로 통일 (발표 화면의 개인 왼쪽 · 팀 오른쪽과 같은 순서)
  function drawResultTable(result, unit, optsIn) {
    const opts = Object.assign({}, optsIn, { peopleFirst: true });
    if (!result || !result.ranks) return '';
    // opts.fixed: 기록을 소수 몇째 자리로 맞춰 보일지 (10초 멈추기 2자리)
    const f = v => ((opts && opts.fixed !== undefined && typeof v === 'number') ? v.toFixed(opts.fixed) : Scoring.fmt(v));
    // 순위를 매길 조가 없을 때: 아무도 안 했거나, 응답이 2명 미만인 조뿐일 때
    if (!result.ranks.length && !(result.excluded || []).length) return ((opts && opts.peopleFirst) ? drawPeople(result.people, f) : '') + '<p class="p-big">참여한 팀이 없어요</p>';
    let html = (opts && opts.peopleFirst) ? drawPeople(result.people, f) : '';
    if (!result.ranks.length) html += '<p class="p-sub">2명 이상 참여한 팀이 없어 이번에는 순위가 없어요.</p>';
    // 개인 최고 기록이 이 기기면 크게 알린다 (best.id 는 전체 기기 번호. 옛 결과에는 앞 4자리 best.device 뿐)
    const bestMine = result.best && (result.best.ids ? result.best.ids.indexOf(String(Api.deviceId)) >= 0 : result.best.id ? result.best.id === String(Api.deviceId) : String(Api.deviceId).slice(0, 4) === result.best.device);
    if (bestMine) {
      html += `<div class="best-banner">🏆 최고 기록! ${esc(f(result.best.record))}${unit || ''}</div>`;
    }
    // 점수 칸 · 누적 점수는 config.showScores 가 true 일 때만 (시상 방식이 정해지면 켬)
    const sc = config.showScores;
    html += `<table class="rank-table"><tr><th>순위</th><th>팀</th><th>기록</th>${sc ? '<th>점수</th>' : ''}</tr>`;
    result.ranks.forEach(r => {
      html += `<tr class="${r.team === team ? 'mine' : ''}"><td>${r.rank}위</td><td>${esc(teamName(r.team))}</td><td>${esc(f(r.record))}${unit || ''}</td>${sc ? `<td>+${r.points}</td>` : ''}</tr>`;
    });
    (result.excluded || []).forEach(t => {
      html += `<tr class="${t === team ? 'mine' : ''}"><td>-</td><td>${esc(teamName(t))}</td><td colspan="${sc ? 2 : 1}">참여 인원 부족</td></tr>`;
    });
    html += '</table>';
    if (sc && result.totals) html += `<p class="p-sub" style="margin-top:16px">우리 팀 누적 점수: <b>${result.totals[team] || 0}점</b></p>`;
    if (!(opts && opts.peopleFirst)) html += drawPeople(result.people, f);
    return html;
  }
  // 개인 TOP 5 · 내 순위 (scoring.personalRanks 결과)
  function drawPeople(p, fmtIn) {
    const f = fmtIn || Scoring.fmt;
    if (!p || !p.top || !p.top.length) return '';
    const me = p.rankOf && p.rankOf[Api.deviceId];
    let html = `<div class="people-card"><p class="howto-title">🏅 개인 TOP 5 · ${esc(p.label)}</p><ol class="people">`;
    p.top.forEach(r => {
      html += `<li class="${r.device === Api.deviceId ? 'mine' : ''}"><span class="pr">${r.rank}위</span>
        <span class="pn">${esc(r.nick || '(이름 없음)')}</span><span class="pt">${esc(teamName(r.team))}</span>
        <span class="pv">${esc(f(r.record))}${esc(p.unit)}</span></li>`;
    });
    html += '</ol>';
    html += me ? `<p class="my-rank">내 순위 <b>${me.rank}위</b> / ${p.total}명 · ${esc(f(me.record))}${esc(p.unit)}</p>`
      : '<p class="my-rank muted">이번 게임 개인 순위에 기록이 없어요</p>';
    return html + '</div>';
  }

  function drawDefault(s) {
    if (s.program === 'lobby') {
      // 맨 앞 대기 화면: 오늘 참여하는 방법 + 순서 (처음 들어온 사람이 이것만 읽으면 되게)
      const order = config.programs.slice(config.programs.indexOf('lobby') + 1).filter(p => p !== 'end')
        .map(p => `<li>${esc(names[p] || p)}</li>`).join('');
      // 2026-12-24: 맨 위 축제 느낌 배너 + 채점 기준 카드
      main.innerHTML = `<div class="hero"><p class="hero-kicker">✨ ${esc(config.eventTitle || '연말 행사')} ✨</p>
          <p class="hero-title">잠시 후 시작합니다</p>
          <p class="hero-sub"><b>${esc(teamName(team))}</b> · <b>${esc(nick)}</b> 님, 환영해요!</p></div>
        <div class="lobby-card">
          <p class="howto-title">📱 이렇게 참여해요</p>
          <ol>
            <li><b>이 화면을 켜 둔 채로</b> 기다려 주세요. 진행자가 넘기면 화면이 저절로 바뀌어요 (새로고침 안 해도 돼요)</li>
            <li>10초 카운트다운 뒤 위쪽 띠가 <span class="mini-strip">🟢 지금 참여하세요!</span> 로 바뀌면 참여할 차례예요</li>
            <li>보기를 고른 뒤 꼭 <b>«제출하기»</b> 를 눌러 주세요. <b>기회는 한 번</b>, 제출하면 바꿀 수 없어요</li>
            <li>남은 시간이 다 되면 자동으로 마감되고, 고르기만 한 답도 자동으로 제출돼요</li>
            <li>휴대폰 화면이 꺼져도 괜찮아요. 다시 켜면 이어서 참여할 수 있어요</li>
            <li>팀이나 이름을 잘못 적었다면 맨 아래 <b>«팀 · 이름 바꾸기»</b></li>
          </ol>
        </div>
        <div class="lobby-card">
          <p class="howto-title">🗓 2부 순서</p>
          <ol class="lobby-order">${order}</ol>
          <p class="p-sub" style="margin:8px 0 0">게임마다 시작 전에 방법을 화면에 안내해 드려요.</p>
        </div>
        ${window.ScoreGuide ? ScoreGuide(config, esc) : ''}
        <p class="lobby-note">이름은 게임 순위와 궁합에, 생년월일 · MBTI는 궁합에만 쓰고 행사가 끝나면 모두 지워요.<br>화면이 멈춘 것 같으면 새로고침해 주세요.</p>`;
      // 대기 중에 게임 사진을 미리 받아 둔다 (6-1)
      (games.zoom || []).forEach(q => { if (q.img) new Image().src = q.img; });
      (games.price || []).forEach(q => (q.items || []).forEach(it => { if (it.img) new Image().src = it.img; }));
      return;
    }
    if (s.program === 'end') {
      main.innerHTML = `<div class="hero hero-end"><p class="hero-kicker">✨ ${esc(config.eventTitle || '연말 행사')} ✨</p>
          <p class="hero-emoji">🎉</p><p class="hero-title">함께해 주셔서<br>감사합니다</p>
          <p class="hero-sub">올 한 해 정말 수고 많으셨어요<br>2027년에도 잘 부탁드려요!</p></div>
        <p class="lobby-note">오늘 기록은 행사가 끝나면 모두 지워요.</p>`;
      // 처음 한 번만 꽃가루 (전체 초기화하면 다시)
      if (window.LuckyView && !Api.store.get('lucky_fx|end')) { Api.store.set('lucky_fx|end', 1); LuckyView.confetti({ count: 200, ms: 5000 }); }
      return;
    }
    main.innerHTML = `<p class="p-title">${esc(names[s.program] || s.program)}</p>
      <p><span class="phase-tag">${PHASE_TEXT[s.phase] || s.phase}</span></p>
      ${s.phase === 'result' ? drawResultTable(s.payload.result) : ''}
      <div id="toast" class="hidden"></div>`;
  }

  // ── 7. 화면 그리기 ──────────────────────────────────────────
  // 서버가 아직 open 이어도 자동 마감 시각(closeAt, 서버 시계)이 지났으면 마감으로 본다.
  // 그래서 모든 휴대폰이 같은 순간에 마감 화면이 된다 (진행자 화면이 곧 서버를 closed 로 바꾼다)
  function viewOf(s) {
    if (!s) return s;
    if (s.phase === 'open' && s.payload && s.payload.closeAt && serverNow() >= s.payload.closeAt) {
      return Object.assign({}, s, { phase: 'closed', localClosed: true });
    }
    return s;
  }
  let drawnLocalClosed = false;
  function render() {
    // 팀 고르기 · 이름 적기 화면이 이미 떠 있으면 다시 그리지 않는다 (3초 조회마다 적던 이름이 지워지지 않게)
    if (!team) { drawPhase(null); drawHowTo(null); drawTimer(null); if ($('team-select')) return drawHead(); return drawTeamSelect(); }
    if (!profileDone() || nickEdit) { drawPhase(null); drawHowTo(null); drawTimer(null); if ($('nick-in')) return drawHead(); return drawNickSelect(); }
    if (!state) { main.innerHTML = '<p class="p-big">불러오는 중…</p>'; drawHead(); return; }
    drawnRev = state.rev;
    closeFlush = null;
    renderSeq++;
    const v = viewOf(state);
    drawnLocalClosed = !!v.localClosed;
    scheduleClose(state);
    // 응답 시작 시각(startAt) 전이면 게임 대신 카운트다운을 보이고, 시각이 되면 다시 그린다
    if (countdownLeft(state) > 0) {
      startCountdown(state);
      drawPhase(v);
      drawHowTo(null);
      drawTimer(v);
      drawHead();
      return;
    }
    const mod = window.Games[v.program];
    if (mod) mod.render(main, v, ctx);
    else drawDefault(v);
    drawPhase(v);
    drawHowTo(v);
    drawTimer(v);
    drawHead();
  }

  // ── 7-a. 자동 마감: closeAt 이 되면 고르기만 한 답을 제출하고 마감 화면으로, 바로 조회 ──
  // 자동 제출은 여기 한 곳에서 (closeTimer · 250ms 타이머 · poll). next: 마감을 알게 된 상태
  // 서버(Code.gs submit)가 안 받을 때는 내지 않는다: 자동 마감 뒤 lateAcceptMs 가 지났거나, 이미 결과 공개거나, 마감된 지 lateAcceptMs 가 지났을 때
  // (화면이 꺼졌다 늦게 켜진 휴대폰에 서버가 안 받은 답이 «제출함» 으로 보이지 않게)
  function flushOnClose(next) {
    const fn = closeFlush;
    closeFlush = null;
    if (!fn || !next) return;
    const late = config.lateAcceptMs || 0;
    const closeAt = next.payload && next.payload.closeAt;
    if (closeAt && serverNow() > closeAt + late) return;
    if (next.phase === 'result') return;
    if (next.phase === 'closed' && serverNow() > next.phaseAt + late) return;
    fn();
  }
  let closeTimer = null, closeKey = '';
  function scheduleClose(s) {
    const at = s && s.phase === 'open' && s.payload && s.payload.closeAt;
    const key = at ? `${s.program}|${s.step}|${at}` : '';
    if (key === closeKey) return;
    closeKey = key;
    clearTimeout(closeTimer);
    if (!at) return;
    const left = at - serverNow();
    if (left <= 0) return; // 이미 지났으면 render 가 마감 화면으로 그린다
    closeTimer = setTimeout(() => {
      if (!state || `${state.program}|${state.step}|${state.payload && state.payload.closeAt}` !== key) return;
      // 시계 보정 뒤 타이머가 일찍 울렸으면 마감하지 않고 다시 예약만 한다
      if (serverNow() < at) { closeKey = ''; scheduleClose(state); return; }
      flushOnClose(state);
      drawnRev = -1;
      render();
      poll();
    }, left + 30);
  }

  // ── 7-b. 남은 시간 띠 (#timer): 응답 중 남은 초 + 줄어드는 막대, 마감 뒤 결과 공개까지 ──
  // 10초 멈추기는 시간이 보이면 게임이 안 되므로 숨긴다. 운세 뽑기(문제 0)는 마감 · 결과가 없어 뺀다
  function drawTimer(v) {
    const el = $('timer');
    const hide = () => { el.className = 'timer hidden'; el.innerHTML = ''; };
    if (!v || !v.payload || v.program === 'lobby' || v.program === 'lucky' || v.program === 'fortune' || STATIC.includes(v.program)) return hide();
    const p = v.payload;
    const now = serverNow();
    if (v.phase === 'open' && p.closeAt && !(p.startAt && now < p.startAt)) {
      if (v.program === 'game_ten') return hide();
      const total = p.closeAt - (p.startAt || v.phaseAt || p.closeAt);
      const left = Math.max(0, p.closeAt - now);
      const pct = total > 0 ? Math.min(100, left / total * 100) : 0;
      el.className = 'timer' + (left <= 5000 ? ' hurry' : '');
      el.innerHTML = `<span>⏱ 남은 시간 <b>${Math.ceil(left / 1000)}</b>초</span><div class="timer-bar"><div style="width:${pct}%"></div></div>`;
      return;
    }
    if (v.phase === 'closed') {
      // 2026-12-24: 초를 세면 실제 공개 시각(서버 처리 시간 포함)과 어긋나서 숫자 없이 «집계 중» 만
      el.className = 'timer wait';
      el.innerHTML = '<span>🏆 결과 집계 중<i class="dots"><b>.</b><b>.</b><b>.</b></i></span>';
      return;
    }
    hide();
  }
  setInterval(() => {
    if (!state || !team || !profileDone() || nickEdit) return;
    // 자동 마감 시각이 지났는데 아직 마감 화면을 안 그렸으면 (타이머가 밀린 경우) 지금 그린다
    const v = viewOf(state);
    if (v.localClosed && !drawnLocalClosed && countdownLeft(state) <= 0) {
      flushOnClose(state);
      drawnRev = -1;
      render();
      return;
    }
    drawTimer(v);
  }, 250);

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
    const plain = !s || STATIC.includes(s.program);
    const phase = plain ? '' : (s.program === 'lobby' ? 'ready' : s.phase);
    document.body.className = phase ? `ph-${phase}` : '';
    strip.classList.toggle('hidden', !phase);
    strip.textContent = phase ? (s && s.program === 'lucky' ? '🎁 추첨!' : (s && s.program === 'fortune' ? '🔮 AI 궁합' : STRIP[phase])) : '';
    strip.className = `phase-strip${phase ? ' strip-' + phase : ' hidden'}`;
    if (!s) return;

    // 단계가 바뀐 순간에만 알림 (같은 프로그램 · 문제에서 단계가 넘어갔거나, 새 프로그램이 바로 응답 단계로 시작)
    const now = { program: s.program, step: s.step, phase: s.phase };
    const changed = lastSeen && (lastSeen.program !== now.program || lastSeen.step !== now.step || lastSeen.phase !== now.phase);
    lastSeen = now;
    if (!changed || !FLASH[s.phase] || s.program === 'lobby' || s.program === 'lucky' || STATIC.includes(s.program)) return;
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
    // 문제 · 보기 · 사진은 넣지 않는다. 게임이 countdownInfo 를 주면 그것만 (짝꿍 미션 카드)
    const mod = window.Games[s.program];
    const info = mod && mod.countdownInfo ? mod.countdownInfo(s, ctx) : '';
    const qcat = s.program === 'game_quiz' && games.quiz[s.step] ? games.quiz[s.step].cat : '';
    const cdTitle = `${names[s.program] || ''}${qcat ? ` · ${qcat}` : (s.step > 0 ? ` · 문제 ${s.step + 1}` : '')}`;
    main.innerHTML = `<div class="countdown"><p class="cd-title">${esc(cdTitle)}</p>
      <p class="cd-num" id="cd-num"></p><p class="cd-sub">다 같이 시작해요! 화면을 보고 기다려 주세요</p>${info ? `<div class="cd-info">${info}</div>` : ''}</div>`;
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
    vote: 'ans_vote_', game_quiz: 'quiz_', game_zoom: 'zoom_', game_ten: 'ten_',  // ten_start_ 는 아래에서 같이 지움
    game_reaction: 'reaction_', game_shake: 'shake_', game_balance: 'balance_', game_price: 'price_'
  };
  const OUR_KEYS = /^(ans_vote_|quiz_|zoom_|ten_|reaction_|shake_|balance_|price_|match_|lucky_fx\||att\||fortune_id$|queue$|team$|nick$|dept$|word$|birth$|mbti$|joined$)/;
  function resetStoredAnswers(s) {
    const st = Api.store;
    const epoch = s.epoch || 0;
    const seenEpoch = st.get('epoch');
    // 전체 리셋(2026-12-14): 답 · 운세 · 대기열에 더해 팀 · 이름도 지우고 팀 고르기 첫 화면으로
    if (seenEpoch !== null && seenEpoch !== epoch) {
      st.keys().filter(k => OUR_KEYS.test(k)).forEach(k => st.del(k));
      team = null;
      nick = null;
      dept = 0;
      word = '';
      birth = 0;
      mbti = '';
      nickEdit = false;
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
      if (s.program === 'game_ten') st.del(`ten_start_${s.step}`);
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
  let polling = false, pollAgain = false, polls = 0;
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
    polls++;
    applyState(s);
    if (pollAgain) { pollAgain = false; timer = setTimeout(poll, 0); return; }
    // 실시간 연결 중: 처음 세 번은 1초 간격(서버 시계 맞추기), 그 뒤는 15초마다 확인만
    if (Api.liveOk()) { timer = setTimeout(poll, polls < 3 ? 1000 : 15000); return; }
    // 마감 뒤 결과를 기다리는 동안은 1.5초마다 (결과가 빨리 뜨게)
    const waiting = state && viewOf(state).phase === 'closed';
    timer = setTimeout(poll, waiting ? Math.min(1500, pollMs) : pollMs + (Math.random() * 2 - 1) * jitter);
  }
  // 받은 상태를 화면에 반영 (조회 · 실시간 공통)
  function applyState(s) {
    // 늦게 도착한 옛 상태(rev 가 더 작음)는 무시한다
    if (s && state && typeof s.rev === 'number' && s.rev < state.rev) s = null;
    if (s) {
      resetStoredAnswers(s);
      // 응답 받는 중 → 마감 · 결과: 화면을 바꾸기 전에 고르기만 한 답 · 입력값 · 진행 중 기록을 자동 제출
      // 같은 프로그램 · 문제 · 시도(attempt)일 때만. 다시 하기(ready)나 다른 문제로 가면 내지 않고 비운다
      if (closeFlush && state) {
        const att = x => (x.payload && x.payload.attempt) || 0;
        const sameQ = state.program === s.program && state.step === s.step && att(state) === att(s);
        if (!sameQ || s.phase === 'ready') closeFlush = null;
        else if (state.phase === 'open' && (s.phase === 'closed' || s.phase === 'result')) flushOnClose(s);
      }
      // 이미 자동 마감으로 마감 화면을 그렸으면, 서버가 closed 로 바뀐 것만으로는 다시 그리지 않는다
      if (state && drawnLocalClosed && s.phase === 'closed' && state.program === s.program && state.step === s.step &&
          JSON.stringify(s.payload) === JSON.stringify(Object.assign({}, state.payload, { resultAt: s.payload.resultAt }))) {
        state = s;
        drawnRev = s.rev;
      }
      const liveChanged = state && JSON.stringify(s.live) !== JSON.stringify(state.live);
      state = s;
      if (s.rev !== drawnRev) render();
      else if (liveChanged && window.Games[s.program] && window.Games[s.program].onLive) window.Games[s.program].onLive(s, ctx);
      Api.flush(); // 대기열에 남은 응답이 있으면 다시 보낸다
      ensureJoined(); // 참가 등록이 아직 안 됐으면 다시 (서버는 등록된 기기의 응답만 집계)
    }
    drawHead();
  }
  // 화면이 다시 켜지면 기다리지 않고 바로 조회
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') poll(); });

  // ── 9. 참가 등록: 성공할 때까지 조회마다 다시 시도 ──────────────────
  // joined 에 «조 번호|기기 목록 세대» 를 기억한다. 조를 바꾸거나 목록이 비워지면 다시 등록된다
  let joining = false;
  // 서버가 접속 기기 목록을 비우면(devEpoch 증가) 다시 등록한다
  // 팀 · 이름을 아직 다 정하지 않았으면(팀 · 이름 바꾸는 중 포함) «팀 선택 대기 중» 번호(config.waitTeam)로 등록한다.
  // 그래야 진행자 화면에서 예전 팀이나 아무 팀에도 잡히지 않고 대기 중으로 따로 세어진다
  const WAIT_TEAM = config.waitTeam > config.teamCount ? config.waitTeam : 0;
  let waitTimer = null;
  function ensureJoined(fromTimer) {
    const ready = team && profileDone() && !nickEdit;
    if (!ready && !WAIT_TEAM) return;
    // 대기 등록은 0~3초 사이로 흩는다 («새로 시작» 직후 모든 휴대폰이 한꺼번에 보내지 않게)
    if (!ready && !fromTimer) {
      if (!waitTimer) waitTimer = setTimeout(() => { waitTimer = null; ensureJoined(true); }, Math.random() * 3000);
      return;
    }
    const want = ready ? `${team}|${(state && state.devEpoch) || 0}|${nick}|${dept}|${word}|${birth}|${mbti}` : `wait|${(state && state.devEpoch) || 0}`;
    if (joining || Api.store.get('joined') === want) return;
    joining = true;
    Api.join(ready ? team : WAIT_TEAM, ready ? nick : '', ready ? dept : 0, ready ? word : '', ready ? birth : 0, ready ? mbti : '').then(res => {
      joining = false;
      if (res && res.ok) Api.store.set('joined', want);
    });
  }

  // ── 10. 시작 ───────────────────────────────────────────────
  Api.store.del('joined'); // 다시 접속하면 한 번 더 등록 (서버 목록이 초기화됐을 수 있음)
  ensureJoined();
  render();
  poll();
  Api.startLive(s => {
    netOk = true;
    if (clockOffset === null && typeof s.now === 'number') clockOffset = s.now - Date.now();
    applyState(s);
  });
})();
