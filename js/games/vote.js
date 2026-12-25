// 양말 투표 (2026-12-25 개인전): 드레스코드 순서에 사진을 올리고 확인받은 사람 모두가 후보(payload.candidates · pics). 참가자는 한 명을 고르고, 한 번 제출하면 바꿀 수 없다.
// 답(value)은 후보 번호(1부터). 결과는 득표 순, 점수표에는 더하지 않는다. 상위 3명은 시상 화면으로 넘긴다(관리자 화면).
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};

  // ── 참석자 화면 ───────────────────────────────────────────
  // payload.pics[i] = { id: 사진 번호, t: 테이블 } 이 있으면 사진 카드로 고른다. 내 사진은 고를 수 없다
  window.Games.vote = {
    render(el, s, ctx) {
      const key = `ans_vote_${s.step}`, esc = ctx.esc;
      const mine = ctx.Api.store.get(key); // 내가 고른 후보 번호
      const cands = (s.payload && s.payload.candidates) || [], pics = (s.payload && s.payload.pics) || [];
      const title = `<p class="p-title">${esc(ctx.config.voteTitle || '투표')}</p>`;

      // 결과 공개: 3위 안만
      if (s.phase === 'result') {
        el.innerHTML = StageView.podium(s, ctx.config, esc, false) + (mine && cands[mine - 1] ? `<p class="p-sub" style="margin-top:16px;text-align:center">내 선택: <b>${esc(cands[mine - 1])}</b></p>` : '');
        return;
      }
      if (!cands.length) { el.innerHTML = title + '<p class="p-big">곧 투표가 시작돼요</p>'; return; }

      // 문제 표시 · 응답 · 마감: 후보 카드 (응답 중일 때만 누를 수 있음)
      const open = s.phase === 'open';
      el.innerHTML = title + (open ? '' : `<p class="p-sub">${s.phase === 'ready' ? '곧 투표가 시작돼요' : '투표가 마감되었습니다'}</p>`) + `<div class="vote-grid${cands.length > 10 ? ' many' : ''}">` + cands.map((name, i) => {
        const f = pics[i], v = i + 1, own = f && f.t === ctx.team && name === ctx.nick;
        const inside = `${f ? `<img src="${esc(ctx.Api.photoUrl(f.id, true))}" alt="">` : ''}<span>${own ? '내 양말' : esc(name)}</span>`;
        return own ? `<div class="own">${inside}</div>` : `<button data-v="${v}" class="${!open && mine === v ? 'primary' : ''}" ${open ? '' : 'disabled'}>${inside}</button>`;
      }).join('') + '</div><div id="toast" class="hidden"></div>';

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
    draw(s, agg) {
      // 조작판도 모두가 보는 화면이라 누가 몇 표인지는 결과 공개 전에 보이지 않는다
      return `<div class="panel"><h2>투표</h2><p class="now-sub">${agg.responses.length}명 투표함</p></div>`;
    }
  };
})();
