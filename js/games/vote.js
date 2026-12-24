// 드레스코드 투표 (2026-12-24, 그 전에는 «우수 팀 투표»)
// 진행자가 행사 때 후보 이름을 넣는다(payload.candidates). 참가자는 한 명을 고르고, 한 번 제출하면 바꿀 수 없다.
// 답(value)은 후보 번호(1부터). 결과는 득표 순, 점수표에는 더하지 않는다. 상위 3명은 시상 화면으로 넘긴다(관리자 화면).
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.vote = {
    render(el, s, ctx) {
      const key = `ans_vote_${s.step}`;
      const mine = ctx.Api.store.get(key); // 내가 고른 후보 번호
      const cands = (s.payload && s.payload.candidates) || [];
      const title = `<p class="p-title">${ctx.esc(ctx.config.voteTitle || '드레스코드 투표')}</p>`;

      // 결과 공개: 3위 안은 크게 + 전체 득표
      if (s.phase === 'result') {
        const r = s.payload.result || { votes: [], top: [] };
        const top = (r.top || []).map(x => `<div class="vote-top"><span>${x.rank}위</span><b>${ctx.esc(x.name)}</b><span>${x.votes}표</span></div>`).join('');
        const rows = (r.votes || []).map(x => `<tr class="${x.idx === mine ? 'mine' : ''}"><td>${x.rank}위</td><td>${ctx.esc(x.name)}</td><td>${x.votes}표</td></tr>`).join('');
        el.innerHTML = `${title}${top || '<p class="p-sub">투표가 없습니다</p>'}
          <table class="rank-table"><tr><th>순위</th><th>후보</th><th>득표</th></tr>${rows}</table>`;
        return;
      }

      // 후보가 아직 없으면 기다린다
      if (!cands.length) {
        el.innerHTML = title + '<p class="p-big">곧 후보가 나와요</p>';
        return;
      }

      // 문제 표시 · 응답 · 마감: 후보 이름 버튼 (응답 중일 때만 누를 수 있음)
      const open = s.phase === 'open';
      const msg = { ready: '곧 투표가 시작됩니다', open: '가장 멋진 한 명을 골라 주세요. 한 번 제출하면 바꿀 수 없어요.', closed: '투표가 마감되었습니다' }[s.phase];
      let html = `${title}<p class="p-sub">${msg}</p><div class="team-list">`;
      cands.forEach((name, i) => {
        const v = i + 1;
        html += `<button data-v="${v}" class="${!open && mine === v ? 'primary' : ''}" ${open ? '' : 'disabled'}>${ctx.esc(name)}</button>`;
      });
      html += '</div>';
      if (mine && !open && cands[mine - 1]) html += `<p class="p-sub" style="margin-top:16px">내 선택: <b>${ctx.esc(cands[mine - 1])}</b></p>`;
      el.innerHTML = html + '<div id="toast" class="hidden"></div>';

      // 후보를 고른 뒤 «제출하기» 로 보낸다. 기회는 한 번
      if (open) ctx.choiceForm(el, {
        buttons: el.querySelectorAll('[data-v]'),
        submitted: mine === null ? undefined : mine,
        allowChange: false,
        label: v => cands[Number(v) - 1] || '',
        onSubmit: v => { ctx.Api.store.set(key, Number(v)); ctx.submit(Number(v)); }
      });
    }
  };

  // ── 관리자 화면: 실시간 득표 ─────────────────────────────────
  window.AdminGames.vote = {
    draw(s, agg, { esc }) {
      const cands = (s.payload && s.payload.candidates) || [];
      if (!cands.length) return '<div class="panel"><h2>드레스코드 투표</h2><p class="now-sub">위 칸에 후보 이름을 넣고 «후보 저장» 을 눌러 주세요.</p></div>';
      const votes = {};
      agg.responses.forEach(r => { votes[r.value] = (votes[r.value] || 0) + 1; });
      let html = '<div class="panel"><h2>실시간 득표</h2><div class="dev-grid">';
      cands.forEach((name, i) => { html += `<div>${esc(name)}<b>${votes[i + 1] || 0}</b><span class="muted">표</span></div>`; });
      return html + '</div></div>';
    }
  };
})();
