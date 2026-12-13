// 밸런스 게임 (설계 문서 7-6)
// 2026-12-13 변경: 탈락 없이 문제마다 모두가 A · B 중 하나를 고르고(익명), 결과로 전체 비율과 조별 집계판을 보인다.
// 마감 전까지 바꿀 수 있고 마지막 선택이 남는다. 조 점수에는 더하지 않는다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};

  // 전체 비율 막대 + 조별 집계판 (휴대폰 · 진행자 · 발표 화면이 같이 씀)
  function tallyHtml(t, q, esc, opts) {
    if (!t) return '';
    const total = t.countA + t.countB;
    const pa = total ? Math.round((t.countA / total) * 100) : 0;
    const pb = total ? 100 - pa : 0;
    const big = opts && opts.big;
    let html = `<div class="bal-bar${big ? ' big' : ''}">
      <div class="bal-a" style="flex:${t.countA || (total ? 0 : 1)}"><b>A ${pa}%</b><span>${t.countA}명</span></div>
      <div class="bal-b" style="flex:${t.countB || (total ? 0 : 1)}"><b>B ${pb}%</b><span>${t.countB}명</span></div></div>
      <div class="bal-legend"><span><i class="dot-a"></i>A. ${esc(q.a)}</span><span><i class="dot-b"></i>B. ${esc(q.b)}</span></div>`;
    if (!total) return html + '<p class="p-sub" style="text-align:center">아직 고른 사람이 없어요</p>';
    html += `<div class="bal-teams${big ? ' big' : ''}">` + t.byTeam.map(row => {
      const n = row.a + row.b;
      const side = row.a === row.b ? '반반' : (row.a > row.b ? 'A파' : 'B파');
      const mine = opts && opts.team === row.team ? ' mine' : '';
      return `<div class="bal-team${mine}"><p><b>${row.team}조</b><em class="${side === 'A파' ? 'ta' : side === 'B파' ? 'tb' : ''}">${side}</em></p>
        <div class="bal-mini"><div class="bal-a" style="flex:${row.a}"></div><div class="bal-b" style="flex:${row.b}"></div></div>
        <p class="bal-n">A ${row.a} · B ${row.b}${n ? '' : ' (없음)'}</p></div>`;
    }).join('') + '</div>';
    return html;
  }
  window.BalanceView = { tallyHtml };

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.game_balance = {
    render(el, s, ctx) {
      const q = ctx.games.balance[s.step];
      const key = `balance_${s.step}`;
      const mine = ctx.Api.store.get(key); // 'a' | 'b'
      const head = `<p class="p-sub">밸런스 게임 ${s.step + 1} / ${ctx.games.balance.length} · 익명이에요, 솔직하게!</p>
        <p class="bal-ask">${ctx.esc(q.q || '둘 중 내가 더 좋은 쪽은?')}</p>
        <p class="bal-ask-sub">${ctx.esc(q.pick || '더 좋은 쪽')}을 골라 주세요 · 정답 없음 · 익명</p>`;
      const choiceHtml = (dis) => `<div class="bal-grid">
        <button data-v="a" class="${dis && mine === 'a' ? 'primary' : ''}" ${dis ? 'disabled' : ''}><small>A</small>${ctx.esc(q.a)}</button>
        <button data-v="b" class="${dis && mine === 'b' ? 'primary' : ''}" ${dis ? 'disabled' : ''}><small>B</small>${ctx.esc(q.b)}</button></div>`;

      if (s.phase === 'result') {
        const t = (s.payload.result || {}).tally;
        let html = head;
        if (t && mine) {
          const total = t.countA + t.countB;
          const same = mine === 'a' ? t.countA : t.countB;
          const pct = total ? Math.round((same / total) * 100) : 0;
          html += `<div class="best-banner" style="font-size:18px">나는 ${mine.toUpperCase()}! 나와 같은 선택 ${pct}% (${same}명)</div>`;
        }
        el.innerHTML = html + tallyHtml(t, q, ctx.esc, { team: ctx.team });
        return;
      }
      if (s.phase !== 'open') {
        const msg = s.phase === 'ready' ? '곧 선택을 받습니다' : '마감되었습니다 · 곧 결과를 보여 드려요';
        el.innerHTML = head + `<p><span class="phase-tag">${msg}</span></p>` + choiceHtml(true);
        return;
      }
      el.innerHTML = head + '<p class="p-sub">마감 전까지 바꿀 수 있어요.</p>' + choiceHtml(false) + '<div id="toast" class="hidden"></div>';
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
  window.AdminGames.game_balance = {
    computeResult(s, agg, { config }) {
      return { tally: Scoring.tallyBalance(agg.responses, config.teamCount) };
    },
    draw(s, agg, { games, esc, config }) {
      const q = games.balance[s.step];
      return `<div class="panel"><h2>밸런스 ${s.step + 1} · ${esc(q.q || '')} · 응답 ${agg.responses.length}명</h2>` +
        tallyHtml(Scoring.tallyBalance(agg.responses, config.teamCount), q, esc) + '</div>';
    }
  };
})();
