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
        return `<p class="pr-q">${esc(item.q || '둘 중 내가 더 좋은 쪽은?')} <span class="pr-hint" style="display:inline">${esc(item.pick || '더 좋은 쪽')}을 골라 주세요 · 정답 없음 · 익명</span></p>` +
          `<div class="pr-vs"><div><b>A</b>${esc(item.a)}</div><span>VS</span><div><b>B</b>${esc(item.b)}</div></div>`;
      }
      if (p === 'game_zoom' && item && showAnswer) {
        const ans = r ? r.answer : undefined;
        return `<div class="pr-price"><img src="${esc(item.img)}" alt="">` +
          (ans !== undefined ? `<p class="pr-answer">정답 ${LABEL[ans]}. ${esc(item.options[ans])}</p>` : '') + '</div>' +
          (item.credit ? `<p class="zoom-credit">${esc(item.credit)}</p>` : '');
      }
      return '';
    };

    if (p === 'lucky') {
      const pl = state.payload || {};
      const f = LuckyView.frame(pl, Date.now());
      const w = pl.winners || [];
      main = f.spinning
        ? `<div class="pr-lucky"><p class="pr-title">🎁 추첨 중…</p><div class="lk-slot big">${esc(f.name)}</div><p class="pr-sub">${w.length}명을 뽑아요 · 대상 ${pl.pool || 0}명</p></div>`
        : `<div class="pr-lucky"><p class="pr-title">🎉 당첨을 축하합니다!</p><ol class="lk-list big">` +
          w.slice(0, f.shown).map((x, i) => `<li><b>${i + 1}</b>${LuckyView.label(x, esc)}</li>`).join('') + '</ol></div>';
    } else if (p === 'lobby') {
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
      main = `<div class="pr-result"><p class="pr-title">🏆 ${esc(names[p] || p)} 결과</p>${question(true)}` + resultHtml(r, p, esc, item) + '</div>';
    }

    return `<div class="pr-wrap">${top}<div class="pr-body"><div class="pr-main">${main}</div>${side}</div></div>`;
  };

  // 결과: 투표 1·2위 / 조별 순위 / 개인 TOP 5 / 밸런스 집계판
  // 조별 순위 기록 단위 (휴대폰 결과 표와 같게)
  const UNIT = { game_quiz: '%', game_zoom: '점', game_price: '원 차이', game_ten: '초 차이', game_reaction: 'ms', game_shake: '회' };
  function resultHtml(r, p, esc, item) {
    if (!r) return '<p class="pr-sub">결과를 계산하는 중…</p>';
    let html = '';
    if (r.votes) {
      html += '<div class="pr-podium">' + (r.top || []).map(x => `<div><span>${x.rank}위</span><b>${x.team}조</b><span>${x.votes}표</span></div>`).join('') + '</div>';
      if (!r.top || !r.top.length) html += '<p class="pr-sub">투표가 없습니다</p>';
    }
    if (r.tally && p === 'game_balance' && item) {
      html += BalanceView.tallyHtml(r.tally, item, esc, { big: true });
    }
    const cols = [];
    if (r.ranks && (r.ranks.length || (r.excluded || []).length)) {
      cols.push('<div class="pr-card"><p class="pr-card-title">조별 순위</p><table class="pr-table">' +
        r.ranks.map(x => `<tr><td>${x.rank}위</td><td>${x.team}조</td><td>${esc(Scoring.fmt(x.record))}${UNIT[p] || ''}</td></tr>`).join('') +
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
