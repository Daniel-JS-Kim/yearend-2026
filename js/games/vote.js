// 우수 팀 투표 (설계 문서 7-1)
// 보기는 우리 팀을 뺀 팀 이름. 한 번 제출하면 바꿀 수 없다(2026-12-14). 점수표에는 더하지 않는다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.vote = {
    render(el, s, ctx) {
      const key = `ans_vote_${s.step}`;
      const mine = ctx.Api.store.get(key);

      // 결과 공개: 상위 2개조 크게 + 전체 득표
      if (s.phase === 'result') {
        const r = s.payload.result || { votes: [], top: [] };
        const tn = t => ctx.esc(ctx.teamName(t));
        const top = r.top.map(x => `<div class="vote-top"><span>${x.rank}위</span><b>${tn(x.team)}</b><span>${x.votes}표</span></div>`).join('');
        const rows = r.votes.map(x => `<tr class="${x.team === ctx.team ? 'mine' : ''}"><td>${x.rank}위</td><td>${tn(x.team)}</td><td>${x.votes}표</td></tr>`).join('');
        el.innerHTML = `<p class="p-title">우수 팀 투표 결과</p>${top || '<p class="p-sub">투표가 없습니다</p>'}
          <table class="rank-table"><tr><th>순위</th><th>팀</th><th>득표</th></tr>${rows}</table>`;
        return;
      }

      // 문제 표시 · 응답 · 마감: 팀 이름 버튼 (응답 중일 때만 누를 수 있음)
      const open = s.phase === 'open';
      const msg = { ready: '곧 투표가 시작됩니다', open: '가장 멋졌던 팀을 골라 주세요. 한 번 제출하면 바꿀 수 없어요.', closed: '투표가 마감되었습니다' }[s.phase];
      let html = `<p class="p-title">우수 팀 투표</p><p class="p-sub">${msg}</p><div class="team-list">`;
      for (let t = 1; t <= ctx.config.teamCount; t++) {
        if (t === ctx.team) continue;
        html += `<button data-v="${t}" class="${!open && mine === t ? 'primary' : ''}" ${open ? '' : 'disabled'}>${ctx.esc(ctx.teamName(t))}</button>`;
      }
      html += '</div>';
      if (mine && !open) html += `<p class="p-sub" style="margin-top:16px">내 선택: <b>${ctx.esc(ctx.teamName(mine))}</b></p>`;
      el.innerHTML = html + '<div id="toast" class="hidden"></div>';

      // 팀을 고른 뒤 «제출하기» 로 보낸다. 기회는 한 번
      if (open) ctx.choiceForm(el, {
        buttons: el.querySelectorAll('[data-v]'),
        submitted: mine === null ? undefined : mine,
        allowChange: false,
        label: v => ctx.teamName(Number(v)),
        onSubmit: v => { ctx.Api.store.set(key, Number(v)); ctx.submit(Number(v)); }
      });
    }
  };

  // ── 관리자 화면: 실시간 득표 ─────────────────────────────────
  window.AdminGames.vote = {
    draw(s, agg, { config, esc }) {
      const votes = {};
      agg.responses.forEach(r => { votes[r.value] = (votes[r.value] || 0) + 1; });
      let html = '<div class="panel"><h2>실시간 득표</h2><div class="dev-grid">';
      for (let t = 1; t <= config.teamCount; t++) html += `<div>${esc(Scoring.teamName(config, t))}<b>${votes[t] || 0}</b><span class="muted">표</span></div>`;
      return html + '</div></div>';
    }
  };
})();
