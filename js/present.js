// 발표 화면 (사람들이 진행자 노트북 · 모니터로 같이 보는 화면)
// 관리자 화면의 상태 · 집계를 받아 큰 글씨로 그린다. 정답은 결과 공개 전에는 절대 보이지 않는다.
// 진행 멘트 · 팁 · 세부 조작은 넣지 않는다.
// 2026-12-14: 문제 표시 단계에는 문제를 숨기고(카운트다운 뒤 공개), 응답 중엔 큰 남은 시간, 자동 마감 시각이 지나면 마감으로 보인다.
(function () {
  const LABEL = ['A', 'B', 'C', 'D'];
  // 순서 번호: «1부-1번». 1부 · 2부 경계는 config.part2From (2026-12-25)
  window.progNo = function (config, p) {
    const i = config.programs.indexOf(p), cut = config.programs.indexOf(config.part2From);
    return i < 0 ? '' : (cut > 0 && i >= cut ? `2부-${i - cut + 1}번` : `1부-${i + 1}번`);
  };
  const won = n => Number(n).toLocaleString('ko-KR') + '원';

  // ctx: { config, games, names, esc, qrSvg, quizDone, inserted, connected, byTeam, stepsOf, howto, serverNow, teamName }
  window.buildPresent = function (state, agg, ctx) {
    const { config, games, names, esc } = ctx;
    const rawTn = t => (ctx.teamName ? ctx.teamName(t) : `${t}팀`);
    const tn = t => esc(rawTn(t));
    const p = state.program;
    const now = ctx.serverNow ? ctx.serverNow() : Date.now();
    const pl = state.payload || {};
    // 자동 마감 시각이 지났으면 마감으로 본다 (휴대폰과 같은 순간)
    const ph = state.phase === 'open' && pl.closeAt && now >= pl.closeAt ? 'closed' : state.phase;
    // 1부(식사까지) · 2부(QR 입장부터) 경계 (2026-12-25)
    const cut = config.programs.indexOf(config.part2From);
    const inPart1 = cut > 0 && config.programs.indexOf(p) >= 0 && config.programs.indexOf(p) < cut;
    const STATIC = ['lobby', 'end', 'talk', 'award', 'award2', 'opening', 'dress', 'dinner', 'fortune'];
    const total = ctx.stepsOf(p);
    const key = { game_quiz: 'quiz', game_zoom: 'zoom', game_price: 'price', game_balance: 'balance' }[p];
    const item = key ? (games[key] || [])[state.step] : null;
    const r = pl.result;
    const cdLeft = ph === 'open' && pl.startAt ? pl.startAt - now : 0;

    // ── 위쪽 띠: 지금 위치 · 접속 수 ──
    const phaseText = { ready: '곧 시작', open: cdLeft > 0 ? '카운트다운' : '참여하세요!', closed: '마감', result: '결과 발표' }[ph];
    let top = `<div class="pr-top"><div class="pr-where"><span class="pr-prog">${esc(names[p] || p)}</span>`;
    if (item) top += `<span class="pr-step">${esc(item.cat || `문제 ${state.step + 1}`)}</span>`;
    else if (total > 1 && !STATIC.includes(p)) top += `<span class="pr-step">문제 ${state.step + 1}</span>`;
    if (!STATIC.includes(p) && p !== 'lucky') top += `<span class="pr-phase pr-ph-${ph}">${phaseText}</span>`;
    top += `</div>${inPart1 ? '' : `<div class="pr-count">📱 지금 접속 <b>${ctx.connected}</b>명</div>`}</div>`;

    // ── 오른쪽: 오늘의 순서 ──
    // 2026-12-25: 전체 순서는 보이지 않는다. 지금 + 다음 두 개만, 이름으로. 미리 알리고 싶지 않은 것만 config.programCodes 의 다른 말로
    const code = x => esc((config.programCodes || {})[x] || names[x] || x);
    const at = ctx.inserted ? -1 : config.programs.indexOf(p);
    const side = at < 0 ? '' : '<div class="pr-side"><ol>' + config.programs.slice(at, at + 3).map((x, i) =>
      `<li class="${i ? '' : 'now'}"><small>${progNo(config, x)}</small>${i ? code(x) : esc(names[x] || x)}</li>`).join('') + '</ol></div>';

    // ── 가운데 ──
    let main = '';
    const howto = () => {
      const h = ctx.howto && ctx.howto[p];
      if (!h || !h.steps) return '';
      const steps = typeof h.steps === 'function' ? h.steps(games) : h.steps;
      return '<ol class="pr-howto">' + steps.map(s => `<li>${s}</li>`).join('') + '</ol>';
    };
    const progress = () => {
      if (!agg) return '';
      const n = agg.responses.length, of = ctx.connected, label = '응답';
      const pct = of ? Math.min(100, n / of * 100) : 0;
      return `<div class="pr-progress"><div class="pr-bar"><div style="width:${pct}%"></div></div><p>${label} <b>${n}</b> / ${of}명</p></div>`;
    };
    // 문제 내용 (응답 중 · 결과 때만. 정답 표시는 결과 공개 때만)
    const question = (showAnswer) => {
      if (p === 'game_quiz' && item) {
        const ans = showAnswer && r ? r.answer : undefined;
        return `<p class="pr-q">${esc(item.q)}</p>${item.hint ? `<p class="pr-hint">${esc(item.hint)}</p>` : ''}<div class="pr-opts">` + item.options.map((o, i) =>
          `<div class="${i === ans ? 'correct' : ''}"><b>${LABEL[i]}</b> ${esc(o)}${i === ans ? ' ✅' : ''}</div>`).join('') + '</div>';
      }
      if (p === 'game_price' && item) {
        // 장바구니 제품들, 결과 때 제품별 정가와 합계
        return `<p class="pr-q">이 장바구니의 정가 합계는?</p><div class="pr-basket">${PriceBasket.basket(item, esc, showAnswer && r ? r.answerItems : null)}</div>` +
          (showAnswer && r && r.answer !== undefined ? `<p class="pr-answer">정가 합계 ${won(r.answer)}</p>` : '');
      }
      if (p === 'game_balance' && item) {
        return `<p class="pr-q">${esc(item.q || '둘 중 내가 더 좋은 쪽은?')} <span class="pr-hint" style="display:inline">${esc(item.pick || '더 좋은 쪽')}을 골라 주세요 · 정답 없음 · 익명</span></p>` + (showAnswer ? '' :
          `<div class="pr-vs"><div><b>A</b>${esc(item.a)}</div><span>VS</span><div><b>B</b>${esc(item.b)}</div></div>`);
      }
      if (p === 'game_zoom' && item && showAnswer) {
        const ans = r ? r.answer : undefined;
        return `<div class="pr-price"><img src="${esc(item.img)}" alt="">` +
          (ans !== undefined ? `<p class="pr-answer">정답 ${LABEL[ans]}. ${esc(item.options[ans])}</p>` : '') + '</div>' +
          (item.credit ? `<p class="zoom-credit">${esc(item.credit)}</p>` : '');
      }
      return '';
    };
    const demo = () => (window.Demo ? Demo.html(p, { big: true }) : '');

    if (p === 'lucky') {
      const f = LuckyView.frame(pl, now);
      const w = pl.winners || [];
      // 순서표로 들어와 아직 안 뽑았으면 대기 화면 (2026-12-24)
      if (!pl.revealAt) main = '<div class="pr-lucky"><p class="pr-title">🎁 잠깐! 깜짝 행운권</p><p class="pr-big">순서에 없던 선물이 도착했어요!</p><p class="lk-keep big">📱 휴대폰 화면을 켜 두세요. 화면이 꺼진 휴대폰은 추첨에서 빠져요</p><p class="pr-sub">당첨되면 휴대폰에 «🎉 당첨!» 이 떠요</p></div>';
      // 구슬이 내려오는 동안(마지막 당첨 뒤 2.5초까지)은 경주 화면, 그 뒤 당첨자 명단
      else if (now < pl.startAt + (pl.finish || [0])[(pl.finish || [0]).length - 1] + 2500) main = '<canvas id="race" class="race"></canvas>';
      else main = `<div class="pr-lucky">${pl.label ? `<p class="lk-tier big">${esc(pl.label)}</p>` : ''}<p class="pr-title">🎉 당첨을 축하합니다!</p><ol class="lk-list big${w.length > 4 ? ' many' : ''}">` +
          w.slice(0, f.shown).map((x, i) => `<li><b>${i + 1}</b>${LuckyView.label(x, esc, ctx.teamName)}</li>`).join('') + '</ol></div>';
    } else if (p === 'talk') {
      main = TalkView.view(state, config, esc, true, now);
    } else if (p === 'opening' || p === 'dress' || p === 'dinner') {
      main = StageView.view(state, config, esc, true, { photos: ctx.photos, zoom: ctx.photoZoom, qrSvg: ctx.qrSvg, now });
    } else if (p === 'fortune' && !(ph === 'open' && cdLeft > 0)) {
      main = CoupleView.present(state, config, esc, rawTn, agg ? (agg.birthCount || 0) : 0);
    } else if (p === 'award' || p === 'award2') {
      main = AwardView.view(state, config, esc, true);
    } else if (p === 'lobby') {
      main = `<div class="pr-lobby"><div class="pr-qr">${ctx.qrSvg}</div><div>
        <p class="pr-event">${esc(config.eventTitle || '연말 행사')}</p>
        <p class="pr-big">휴대폰 카메라로<br>QR을 찍어 참여하세요</p>
        <p class="pr-sub">테이블의 QR을 찍으면 테이블이 자동으로 골라져요 · 이름 · 생년월일 · MBTI를 적으면 끝!</p>
        <div class="pr-teams${config.teamCount > 11 ? ' many' : ''}">` + Array.from({ length: config.teamCount }, (_, i) =>
          `<div><span>${tn(i + 1)}</span><b>${ctx.byTeam[i + 1] || 0}</b></div>`).join('') +
          (ctx.waiting !== null && ctx.waiting !== undefined ? `<div class="pr-wait"><span>팀 선택 대기 중</span><b>${ctx.waiting}</b></div>` : '') + `</div></div></div>`;
    } else if (p === 'end') {
      main = `<div class="pr-end"><p class="pr-kicker">✨ ${esc(config.eventTitle || '연말 행사')} ✨</p>
        <p class="hero-emoji pr-end-emoji">🎉</p><p class="pr-end-title">함께해 주셔서<br>감사합니다</p>
        <p class="pr-end-sub">올 한 해 정말 수고 많으셨어요 · 2027년에도 잘 부탁드려요!</p></div>`;
    } else if (p === 'vote' && ph === 'ready') {
      main = StageView.wall(ctx.photos || [], `<p class="st-title">${esc(config.voteTitle || '투표')}</p><div class="pr-qr">${ctx.qrSvg}</div><p class="st-sub">곧 휴대폰으로 투표해요</p><p class="sk-count">후보 ${(ctx.photos || []).length}명</p>`, config, esc, { zoom: ctx.photoZoom, now });
    } else if (p === 'vote' && ph === 'open' && cdLeft <= 0) {
      const secs = pl.closeAt ? Math.max(0, Math.ceil((pl.closeAt - now) / 1000)) : null;
      main = StageView.wall((pl.pics || []).map((f, i) => ({ id: f.id, team: f.t, nick: pl.candidates[i] })), `<p class="st-title">${esc(config.voteTitle || '투표')}</p>${secs === null ? '' : `<p class="vt-clock">${secs}<small>초</small></p>`}
        <p class="st-sub">휴대폰에서 하나만 골라 주세요</p><p class="sk-count">투표 ${agg ? agg.responses.length : 0} / ${ctx.connected}명</p>`, config, esc, { zoom: ctx.photoZoom, now });
    } else if (p === 'vote' && ph === 'result') {
      main = StageView.podium(state, config, esc, true);
    } else if (ph === 'ready' && ['game_quiz', 'game_zoom', 'game_price'].includes(p)) {
      // 퀴즈 문제판: 고른 칸이 반짝, 끝난 칸은 흐리게. 문제 내용은 카운트다운 뒤에
      main = `<p class="pr-title">🧩 문제판</p>${QuizBoard.html(games[key], state.step, ctx.quizDone || new Set(), esc, { big: true, admin: true })}` +
        `<p class="pr-sub" style="text-align:center">이번 문제: <b>${esc((item && item.cat) || '')}</b> · 다른 칸을 누르면 문제가 바뀌어요</p>`;
    } else if (ph === 'ready' && p === 'game_balance') {
      // 밸런스: 뒤집힌 카드에 주제 단어만. 질문은 카운트다운 뒤에
      main = `${QuizBoard.cards(games.balance, state.step, ctx.quizDone || new Set(), esc, { big: true, admin: true })}` +
        '<p class="pr-sub" style="text-align:center">카드를 고르면 질문이 열려요</p>';
    } else if (ph === 'ready') {
      // 문제는 숨기고 방법 · 예시 화면만 (카운트다운 뒤 다 같이 공개)
      main = `${demo()}<div class="pr-card"><p class="pr-card-title">📖 이렇게 해요</p>${howto()}</div>`;
    } else if (ph === 'open' && cdLeft > 0) {
      main = `<div class="pr-countdown"><p>${item && item.cat ? esc(item.cat) : '준비!'}</p><b>${Math.ceil(cdLeft / 1000)}</b><p>다 같이 시작해요!</p></div>`;
    } else if (ph === 'open') {
      // 응답 중: «지금 참여하세요!» 옆에 큰 남은 시간 (10초 멈추기는 시간을 숨김)
      const left = pl.closeAt ? Math.max(0, Math.ceil((pl.closeAt - now) / 1000)) : null;
      const clock = p === 'game_ten' ? '<span class="pr-clock ten">▶ 시작 누르고 마음속으로 10초!</span>'
        : (left !== null ? `<span class="pr-clock${left <= 5 ? ' hurry' : ''}">⏱ ${left}초</span>` : '');
      const q = question(false);
      const h = ctx.howto && ctx.howto[p];
      const tip = h && h.tip ? (typeof h.tip === 'function' ? h.tip(games) : h.tip) : '';
      main = `<p class="pr-hero pr-go"><span>🟢 지금 참여하세요!</span>${clock}</p>${q || (tip ? `<p class="pr-big" style="text-align:center">💡 ${tip}</p>` : '')}${progress()}`;
    } else if (ph === 'closed') {
      main = `<p class="pr-hero">⏹ ${['game_ten', 'game_reaction', 'game_shake'].includes(p) ? '종료!' : '마감!'}</p>${progress()}` +
        '<p class="pr-sub" style="text-align:center">🏆 결과 집계 중<i class="dots"><b>.</b><b>.</b><b>.</b></i></p>';
    } else if (ph === 'result') {
      main = `<div class="pr-result">${question(true)}` + resultHtml(r, p, esc, item, tn, rawTn) + '</div>';
    }

    // 시작(대기) · 마무리 화면은 축제 배경 (2026-12-24)
    return `<div class="pr-wrap${['lobby', 'end', 'award', 'award2', 'opening', 'dress', 'vote', 'dinner', 'fortune', 'lucky'].includes(p) ? ' pr-festive' : ''}">${top}<div class="pr-body"><div class="pr-main">${main}</div>${side}</div></div>`;
  };

  // 화면이 가운데 칸 높이를 넘으면 넘치지 않을 때까지 통째로 줄인다 (발표 화면은 스크롤이 없어 넘친 줄은 안 보인다)
  window.fitPresent = function (root) {
    const main = root.querySelector('.pr-main');
    if (!main || main.querySelector('#race')) return;
    // 결과 화면은 그 상자만, 나머지는 가운데 칸 전체를 줄인다
    const box = main.querySelector('.pr-result') || main;
    box.style.zoom = '';
    let z = 1;
    for (let i = 0; i < 5; i++) {
      if (main.scrollHeight <= main.clientHeight + 1 || z < 0.5) break;
      z = z * (main.clientHeight / main.scrollHeight) * 0.99;
      box.style.zoom = z;
    }
  };

  // 결과: 투표 1·2위 / 팀별 순위 / 개인 TOP 5 / 밸런스 집계판
  // 팀별 순위 기록 단위 (휴대폰 결과 표와 같게)
  const UNIT = { game_quiz: '%', game_zoom: '점', game_price: '원 차이', game_ten: '초 차이', game_reaction: 'ms', game_shake: '회', match: '%', game_balance: '% 일치' };
  function resultHtml(r, p, esc, item, tn, rawTn) {
    if (!r) return '<p class="pr-sub">결과를 계산하는 중…</p>';
    const f = v => (p === 'game_ten' && typeof v === 'number' ? v.toFixed(2) : Scoring.fmt(v));
    let html = '';
    if (r.votes) {
      html += '<div class="pr-podium">' + (r.top || []).map(x => `<div><span>${x.rank}위</span><b>${x.name ? esc(x.name) : tn(x.team)}</b><span>${x.votes}표</span></div>`).join('') + '</div>';
      if (!r.top || !r.top.length) html += '<p class="pr-sub">투표가 없습니다</p>';
    }
    if (r.tally && p === 'game_balance' && item) {
      html += BalanceView.tallyHtml(r.tally, item, esc, { big: true, teamName: rawTn });
      // 마음이 가장 잘 맞은 테이블만 한 줄로 (공동이면 앞의 6팀까지)
      const best = (r.ranks || []).filter(x => x.rank === 1);
      if (best.length) html += `<p class="bal-best">🤝 마음이 가장 잘 맞은 테이블 <b>${best.slice(0, 6).map(x => tn(x.team)).join(' · ')}${best.length > 6 ? ` 외 ${best.length - 6}팀` : ''}</b> ${esc(f(best[0].record))}% 일치</p>`;
      return html;
    }
    const cols = [];
    if (r.ranks && (r.ranks.length || (r.excluded || []).length)) {
      cols.push(`<div class="pr-card"><p class="pr-card-title">${p === 'match' ? '팀별 성공률' : '팀별 순위'}</p><table class="pr-table">` +
        r.ranks.map(x => `<tr><td>${x.rank}위</td><td>${tn(x.team)}</td><td>${esc(f(x.record))}${UNIT[p] || ''}</td></tr>`).join('') +
        (r.excluded || []).map(t => `<tr class="muted"><td>-</td><td>${tn(t)}</td><td>참여 인원 부족</td></tr>`).join('') + '</table></div>');
    }
    if (r.people && r.people.top && r.people.top.length) {
      cols.push(`<div class="pr-card"><p class="pr-card-title">🏅 개인 TOP 5 · ${esc(r.people.label)}</p><table class="pr-table">` +
        r.people.top.map(x => `<tr><td>${x.rank}위</td><td>${esc(x.nick || '(이름 없음)')}</td><td>${tn(x.team)}</td><td>${esc(f(x.record))}${esc(r.people.unit)}</td></tr>`).join('') + '</table></div>');
    }
    cols.reverse();  // 2026-12-24: 모든 게임 개인 순위 왼쪽 · 팀 순위 오른쪽으로 통일
    if (cols.length) html += `<div class="pr-cols">${cols.join('')}</div>`;
    if (!html) html = '<p class="pr-big" style="text-align:center">참여한 팀이 없어요</p>';
    return html;
  }
})();
