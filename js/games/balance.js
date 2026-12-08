// 밸런스 게임 (설계 문서 7-6)
// 고른 사람이 적은 쪽이 생존. 첫 문제에 응답한 기기만 참가하고, 탈락한 기기는 구경만 한다.
// 생존 기기 목록은 관리자 화면이 결과 때 payload.result.survivors 로, 다음 문제부터는 payload.survivors 로 넘긴다.
// 생존 3대 이하 또는 마지막 문제면 끝. 생존 기기에는 4자리 확인 번호를 보인다. 조 점수에는 더하지 않는다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.game_balance = {
    render(el, s, ctx) {
      const q = ctx.games.balance[s.step];
      const key = `balance_${s.step}`;
      const mine = ctx.Api.store.get(key); // 'a' | 'b'
      const me = ctx.device;
      // 이번 문제의 참가 여부: 첫 문제는 누구나, 그 뒤로는 넘겨받은 생존자 목록에 있어야 함
      const alive = s.step === 0 || (s.payload.survivors || []).indexOf(me) >= 0;
      const head = `<p class="p-sub">밸런스 게임 ${s.step + 1} / ${ctx.games.balance.length} · 적게 고른 쪽이 살아남아요</p>`;
      const choiceHtml = (dis) => `<div class="bal-grid">
        <button data-v="a" class="${dis && mine === 'a' ? 'primary' : ''}" ${dis ? 'disabled' : ''}><small>A</small>${ctx.esc(q.a)}</button>
        <button data-v="b" class="${dis && mine === 'b' ? 'primary' : ''}" ${dis ? 'disabled' : ''}><small>B</small>${ctx.esc(q.b)}</button></div>`;

      // 결과
      if (s.phase === 'result') {
        const r = s.payload.result || {};
        const survived = (r.survivors || []).indexOf(me) >= 0;
        let html = head + `<p class="p-title">A ${r.countA || 0}명 · B ${r.countB || 0}명</p>`;
        if (r.voided) html += '<p class="p-sub">아무도 고르지 않아 이 문제는 무효입니다. 생존자는 그대로예요.</p>';
        if (!alive) html += '<div class="toast">구경 중입니다</div>';
        else if (survived && r.finished) html += `<div class="best-banner">🎉 생존! 진행자에게 화면을 보여 주세요<br><span class="code">${Scoring.confirmCode(me)}</span></div>`;
        else if (survived) html += `<div class="best-banner">생존! 다음 문제로 (남은 ${r.survivors.length}명)</div>`;
        else html += '<div class="toast bad">탈락 · 다음 문제는 구경만 할 수 있어요</div>';
        if (r.finished && alive && !survived) html += `<p class="p-sub">최종 생존 ${r.survivors.length}명</p>`;
        el.innerHTML = html;
        return;
      }
      // 탈락 · 첫 문제에 참여하지 않은 기기
      if (!alive) {
        el.innerHTML = head + `<p class="p-title">${ctx.esc(q.a)} vs ${ctx.esc(q.b)}</p><div class="toast">탈락 · 구경 중입니다</div>`;
        return;
      }
      if (s.phase !== 'open') {
        const msg = s.phase === 'ready' ? '곧 선택을 받습니다' : '마감되었습니다';
        el.innerHTML = head + `<p><span class="phase-tag">${msg}</span></p>` + choiceHtml(true) +
          (s.phase === 'closed' && !mine ? '<p class="p-sub">고르지 않아 탈락할 수 있어요</p>' : '');
        return;
      }
      el.innerHTML = head + '<p class="p-sub">마감 전까지 바꿀 수 있어요. 제출하지 않으면 탈락!</p>' + choiceHtml(false) + '<div id="toast" class="hidden"></div>';
      // A · B 를 고른 뒤 «제출하기» 로 보낸다. 마감 전까지 다시 골라 제출할 수 있다
      ctx.choiceForm(el, {
        buttons: el.querySelectorAll('[data-v]'),
        submitted: mine === null ? undefined : mine,
        allowChange: true,
        label: v => (v === 'a' ? `A. ${q.a}` : `B. ${q.b}`),
        onSubmit: v => { ctx.Api.store.set(key, v); ctx.submit(v); }
      });
    }
  };

  // ── 관리자 화면 ──────────────────────────────────────────
  // 결과 공개 때 판정한 생존자 목록
  const resultOf = s => (s.payload && s.payload.result) || null;

  window.AdminGames.game_balance = {
    computeResult(s, agg, { games }) {
      const prev = s.step === 0 ? null : (s.payload.survivors || []);
      const responses = agg.responses.map(r => ({ device: r.device, value: r.value }));
      return Scoring.scoreBalance(prev, responses, s.step + 1 >= games.balance.length);
    },
    // 다음 문제로 생존자 목록을 넘긴다
    stepPayload(s) {
      const r = resultOf(s);
      return { survivors: r ? r.survivors : (s.payload.survivors || []) };
    },
    // 끝났으면 다음 문제로 넘어가지 않는다
    canAdvance(s) { const r = resultOf(s); return !(r && r.finished); },
    draw(s, agg, { games, esc }) {
      const q = games.balance[s.step];
      const eligible = s.step === 0 ? null : (s.payload.survivors || []);
      const inGame = agg.responses.filter(r => !eligible || eligible.indexOf(r.device) >= 0);
      const a = inGame.filter(r => r.value === 'a').length;
      const b = inGame.filter(r => r.value === 'b').length;
      let html = `<div class="panel"><h2>밸런스 ${s.step + 1} · 참가 ${eligible ? eligible.length + '명' : '첫 문제(응답한 기기 전원)'}</h2>
        <table class="agg-table"><tr><td>A. ${esc(q.a)}</td><td style="text-align:right">${a}명</td></tr>
        <tr><td>B. ${esc(q.b)}</td><td style="text-align:right">${b}명</td></tr></table>`;
      const r = resultOf(s);
      if (r && s.phase === 'result') {
        html += `<p class="now-sub">${r.voided ? '무효(아무도 안 고름) · ' : ''}생존 ${r.survivors.length}명${r.finished ? ' · <b>게임 종료</b>' : ''}</p>`;
        if (r.finished) {
          // 확인 번호: 참석자 화면과 같은 함수. 겹치는 번호는 표시
          const codes = r.survivors.map(d => Scoring.confirmCode(d));
          html += '<div class="dev-grid">' + codes.map(c =>
            `<div><b>${c}</b>${codes.filter(x => x === c).length > 1 ? '<span class="muted">번호 겹침</span>' : ''}</div>`).join('') + '</div>';
        }
      }
      return html + '</div>';
    }
  };
})();
