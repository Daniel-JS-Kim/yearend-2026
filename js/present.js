// 발표 화면 (사람들이 진행자 노트북 · 모니터로 같이 보는 화면)
// 관리자 화면의 상태 · 집계를 받아 큰 글씨로 그린다. 정답은 결과 공개 전에는 절대 보이지 않는다.
// 진행 멘트 · 팁 · 세부 조작은 넣지 않는다.
(function () {
  const LABEL = ['A', 'B', 'C', 'D'];
  const won = n => Number(n).toLocaleString('ko-KR') + '원';

  // ctx: { config, games, names, esc, qrUrl, doneSet, connected, byTeam, stepsOf, howto }
  window.buildPresent = function (state, agg, ctx) {
    const { config, games, names, esc } = ctx;
    const p = state.program, ph = state.phase;
    const order = config.programs.filter(x => x !== 'lobby' && x !== 'end');
    const total = ctx.stepsOf(p);
    const key = { game_quiz: 'quiz', game_zoom: 'zoom', game_price: 'price', game_balance: 'balance' }[p];
    const item = key ? (games[key] || [])[state.step] : null;
    const r = state.payload && state.payload.result;
    const startAt = state.payload && state.payload.startAt;
    const cdLeft = ph === 'open' && startAt ? startAt - Date.now() : 0;

    // ── 위쪽 띠: 지금 위치 · 접속 수 ──
    const phaseText = { ready: '곧 시작', open: cdLeft > 0 ? '카운트다운' : '참여하세요!', closed: '마감', result: '결과 발표' }[ph];
    let top = `<div class="pr-top"><div class="pr-where"><span class="pr-prog">${esc(names[p] || p)}</span>`;
    if (total > 1) top += `<span class="pr-step">문제 ${state.step + 1} / ${total}</span>`;
    if (p !== 'lobby' && p !== 'end') top += `<span class="pr-phase pr-ph-${ph}">${phaseText}</span>`;
    top += `</div><div class="pr-count">📱 지금 접속 <b>${ctx.connected}</b>명</div></div>`;

    // ── 오른쪽: 오늘의 순서 ──
    let side = '<div class="pr-side"><p class="pr-side-title">오늘의 순서</p><ol>';
    order.forEach(x => {
      const cls = x === p ? 'now' : (ctx.doneSet.has(x) ? 'done' : '');
      side += `<li class="${cls}">${x === p ? '▶ ' : (ctx.doneSet.has(x) ? '✓ ' : '')}${esc(names[x] || x)}</li>`;
    });
    side += '</ol></div>';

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
      let n = agg.responses.length, of = ctx.connected, label = '응답';
      if (p === 'fortune') { n = agg.drawCount || 0; label = '운세 뽑음'; }
      if (p === 'game_balance' && state.step > 0 && state.payload.survivors) of = state.payload.survivors.length;
      const pct = of ? Math.min(100, n / of * 100) : 0;
      return `<div class="pr-progress"><div class="pr-bar"><div style="width:${pct}%"></div></div><p>${label} <b>${n}</b> / ${of}명</p></div>`;
    };
    // 문제 내용 (정답 표시는 결과 공개 때만)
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
        return `<div class="pr-vs"><div><b>A</b>${esc(item.a)}</div><span>VS</span><div><b>B</b>${esc(item.b)}</div></div>`;
      }
      if (p === 'game_zoom' && item && showAnswer) {
        const ans = r ? r.answer : undefined;
        return `<div class="pr-price"><img src="${esc(item.img)}" alt="">` +
          (ans !== undefined ? `<p class="pr-answer">정답 ${LABEL[ans]}. ${esc(item.options[ans])}</p>` : '') + '</div>' +
          (item.credit ? `<p class="zoom-credit">${esc(item.credit)}</p>` : '');
      }
      return '';
    };

    if (p === 'lobby') {
      main = `<div class="pr-lobby"><div class="pr-qr">${ctx.qrSvg}</div><div>
        <p class="pr-big">휴대폰 카메라로<br>QR을 찍어 참여하세요</p>
        <p class="pr-sub">조 번호를 고르고 별명을 정하면 끝!</p>
        <div class="pr-teams">` + Array.from({ length: config.teamCount }, (_, i) =>
          `<div><span>${i + 1}조</span><b>${ctx.byTeam[i + 1] || 0}</b></div>`).join('') + `</div></div></div>`;
    } else if (p === 'end') {
      main = '<p class="pr-hero">함께해 주셔서 감사합니다 🎉</p>';
    } else if (ph === 'ready') {
      main = `<p class="pr-title">${esc(names[p] || p)}</p>${question(false)}<div class="pr-card"><p class="pr-card-title">📖 이렇게 해요</p>${howto()}</div>`;
    } else if (ph === 'open' && cdLeft > 0) {
      main = `<div class="pr-countdown"><p>${esc(names[p] || p)}</p><b>${Math.ceil(cdLeft / 1000)}</b><p>다 같이 시작해요!</p></div>`;
    } else if (ph === 'open') {
      // 띄울 문제가 없는 게임(투표 · 운세 · 10초 등)은 핵심 안내 한 줄을 크게
      const q = question(false);
      const h = ctx.howto && ctx.howto[p];
      const tip = h && h.tip ? (typeof h.tip === 'function' ? h.tip(games) : h.tip) : '';
      main = `<p class="pr-hero pr-go">🟢 지금 참여하세요!</p>${q || (tip ? `<p class="pr-big" style="text-align:center">💡 ${tip}</p>` : '')}${progress()}`;
    } else if (ph === 'closed') {
      main = `<p class="pr-hero">⏹ 마감!</p>${progress()}<p class="pr-sub" style="text-align:center">곧 결과를 발표합니다</p>`;
    } else if (ph === 'result') {
      main = `<div class="pr-result"><p class="pr-title">🏆 ${esc(names[p] || p)} 결과</p>${question(true)}` + resultHtml(r, p, esc) + '</div>';
    }

    return `<div class="pr-wrap">${top}<div class="pr-body"><div class="pr-main">${main}</div>${side}</div></div>`;
  };

  // 결과: 투표 1·2위 / 조별 순위 / 개인 TOP 5 / 밸런스 생존
  function resultHtml(r, p, esc) {
    if (!r) return '<p class="pr-sub">결과를 계산하는 중…</p>';
    let html = '';
    if (r.votes) {
      html += '<div class="pr-podium">' + (r.top || []).map(x => `<div><span>${x.rank}위</span><b>${x.team}조</b><span>${x.votes}표</span></div>`).join('') + '</div>';
      if (!r.top || !r.top.length) html += '<p class="pr-sub">투표가 없습니다</p>';
    }
    if (r.survivors) {
      html += `<p class="pr-big" style="text-align:center">A ${r.countA || 0}명 · B ${r.countB || 0}명 → 생존 ${r.survivors.length}명${r.finished ? ' · 게임 종료!' : ''}</p>`;
      if (r.finished) html += '<div class="pr-codes">' + r.survivors.map(d => `<b>${Scoring.confirmCode(d)}</b>`).join('') + '</div><p class="pr-sub" style="text-align:center">생존자는 휴대폰의 확인 번호를 보여 주세요</p>';
    }
    const cols = [];
    if (r.ranks && (r.ranks.length || (r.excluded || []).length)) {
      cols.push('<div class="pr-card"><p class="pr-card-title">조별 순위</p><table class="pr-table">' +
        r.ranks.map(x => `<tr><td>${x.rank}위</td><td>${x.team}조</td><td>${esc(Scoring.fmt(x.record))}</td></tr>`).join('') +
        (r.excluded || []).map(t => `<tr class="muted"><td>-</td><td>${t}조</td><td>참여 인원 부족</td></tr>`).join('') + '</table></div>');
    }
    if (r.people && r.people.top && r.people.top.length) {
      cols.push(`<div class="pr-card"><p class="pr-card-title">🏅 개인 TOP 5 · ${esc(r.people.label)}</p><table class="pr-table">` +
        r.people.top.map(x => `<tr><td>${x.rank}위</td><td>${esc(x.nick || '(별명 없음)')}</td><td>${x.team}조</td><td>${esc(Scoring.fmt(x.record))}${esc(r.people.unit)}</td></tr>`).join('') + '</table></div>');
    }
    if (p === 'game_quiz' || p === 'game_price') cols.reverse();  // 퀴즈 · 가격은 개인 순위가 먼저
    if (cols.length) html += `<div class="pr-cols">${cols.join('')}</div>`;
    return html;
  }
})();
