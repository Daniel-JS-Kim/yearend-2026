// 밸런스 게임 (설계 문서 7-6)
// 2026-12-13 변경: 탈락 없이 문제마다 모두가 A · B 중 하나를 고르고(익명), 결과로 전체 비율과 팀별 집계판을 보인다.
// 2026-12-14: 한 번 제출하면 바꿀 수 없다.
// 2026-12-24: 조별 일치율(팀원 중 많은 쪽을 고른 비율)로 순위 · 점수를 준다 (문제마다).
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};

  // 전체 비율 파이 그래프 + 팀별 집계판 (휴대폰 · 진행자 · 발표 화면이 같이 씀). opts.teamName: 팀 번호 → 이름
  function tallyHtml(t, q, esc, opts) {
    if (!t) return '';
    const total = t.countA + t.countB;
    const pa = total ? Math.round((t.countA / total) * 100) : 0;
    const pb = total ? 100 - pa : 0;
    const big = opts && opts.big;
    // 파이: 12시부터 시계 방향으로 B(오른쪽) → A(왼쪽)
    let html = `<div class="bal-pie-row${big ? ' big' : ''}">
      <div class="bal-side a"><b>A ${pa}%</b><span>${t.countA}명</span><p>${esc(q.a)}</p></div>
      <div class="bal-pie" style="background:${total ? `conic-gradient(#e4572f 0 ${pb}%, #2f6fe4 ${pb}% 100%)` : '#d9d9de'}"></div>
      <div class="bal-side b"><b>B ${pb}%</b><span>${t.countB}명</span><p>${esc(q.b)}</p></div></div>`;
    if (!total) return html + '<p class="p-sub" style="text-align:center">아직 고른 사람이 없어요</p>';
    // 큰 화면은 그래프만 크게 (테이블별 집계는 휴대폰 · 조작판에서)
    if (big) return html;
    html += `<div class="bal-teams${big ? ' big' : ''}">` + t.byTeam.map(row => {
      const n = row.a + row.b;
      const side = !n ? '응답 없음' : (row.a === row.b ? '반반' : (row.a > row.b ? 'A파' : 'B파'));
      const mine = opts && opts.team === row.team ? ' mine' : '';
      const name = opts && opts.teamName ? opts.teamName(row.team) : `${row.team}팀`;
      return `<div class="bal-team${mine}"><p><b>${esc(name)}</b><em class="${side === 'A파' ? 'ta' : side === 'B파' ? 'tb' : ''}">${side}</em></p>
        <div class="bal-mini"><div class="bal-a" style="flex:${row.a}"></div><div class="bal-b" style="flex:${row.b}"></div></div>
        ${n ? `<p class="bal-n">A ${row.a} · B ${row.b}</p>` : ''}</div>`;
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
      const head = `<p class="p-sub">밸런스 게임 · ${ctx.esc(q.cat || '')}</p>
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
        el.innerHTML = html + tallyHtml(t, q, ctx.esc, { team: ctx.team, teamName: ctx.teamName }) +
          '<p class="p-sub" style="margin-top:14px">팀 기록 = 조별 일치율(팀원이 같은 쪽을 고른 비율), 높을수록 좋음</p>' +
          ctx.resultTable(s.payload.result, '% 일치');
        return;
      }
      // 문제 표시 단계: 질문은 숨긴다 (카운트다운 뒤 다 같이 공개)
      if (s.phase === 'ready') {
        el.innerHTML = `<p class="bal-word">${ctx.esc(q.cat || '')}</p><p class="p-sub" style="text-align:center">곧 질문이 나와요</p>`;
        return;
      }
      if (s.phase !== 'open') {
        el.innerHTML = head + '<p><span class="phase-tag">마감되었습니다 · 곧 결과를 보여 드려요</span></p>' + choiceHtml(true);
        return;
      }
      el.innerHTML = head + '<p class="p-sub">한 번 제출하면 바꿀 수 없어요.</p>' + choiceHtml(false) + '<div id="toast" class="hidden"></div>';
      // A · B 를 고른 뒤 «제출하기» 로 보낸다. 기회는 한 번
      ctx.choiceForm(el, {
        buttons: el.querySelectorAll('[data-v]'),
        submitted: mine === null ? undefined : mine,
        allowChange: false,
        label: v => (v === 'a' ? `A. ${q.a}` : `B. ${q.b}`),
        onSubmit: v => { ctx.Api.store.set(key, v); ctx.submit(v); }
      });
    }
  };

  // ── 관리자 화면 ──────────────────────────────────────────
  window.AdminGames.game_balance = {
    computeResult(s, agg, { config }) {
      return Object.assign({ tally: Scoring.tallyBalance(agg.responses, config.teamCount) },
        Scoring.scoreBalanceTeams(agg.responses, config.scoring));
    },
    draw(s, agg, { games, esc, config }) {
      const q = games.balance[s.step];
      return `<div class="panel"><h2>밸런스 ${s.step + 1} · ${esc(q.q || '')} · 응답 ${agg.responses.length}명</h2>` +
        tallyHtml(Scoring.tallyBalance(agg.responses, config.teamCount), q, esc, { teamName: t => Scoring.teamName(config, t) }) + '</div>';
    }
  };
})();
