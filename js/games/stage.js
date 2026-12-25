// 1부 화면 (2026-12-25): 오프닝 · 건배사 / 드레스코드 대결 / 식사
// 응답 없음. 식사 전에는 휴대폰을 쓰지 않으므로 발표 화면이 중심이고, 미리 들어온 휴대폰에는 같은 내용을 작게 보여 준다.
//   dress 문제 0: 테이블마다 1등 뽑기, 문제 1: 1등끼리 대결. payload.names = 테이블 1등 [{ t: 테이블 번호, n: 이름 }]
//   dress 문제 1 결과: payload.winners = 1 · 2 · 3위 이름
(function () {
  window.Games = window.Games || {};

  function view(s, config, esc, big) {
    const p = s.payload || {};
    const cls = `st${big ? ' big' : ''}`;
    if (s.program === 'opening') {
      return `<div class="${cls}"><p class="st-kicker">✨ ${esc(config.eventTitle || '연말 행사')} ✨</p>
        <p class="st-emoji">🥂</p><p class="st-title">${esc(config.openingTitle || '오프닝 · 건배사')}</p>
        <p class="st-sub">팀장님들의 건배사로 시작합니다</p></div>`;
    }
    if (s.program === 'dinner') {
      return `<div class="${cls}"><p class="st-kicker">잠시 쉬어 가요</p><p class="st-emoji">🍽️</p>
        <p class="st-title">맛있게 드세요!</p><p class="st-sub">식사 뒤 2부에서 휴대폰으로 함께해요</p></div>`;
    }
    // 드레스코드
    const names = Array.isArray(p.names) ? p.names : [];
    const winners = s.phase === 'result' && Array.isArray(p.winners) ? p.winners : [];
    let html = `<div class="${cls}"><p class="st-kicker">👟 드레스코드 · ${esc(config.dressTitle || '')}</p>`;
    if (winners.length) {
      html += '<p class="st-title">드레스코드 우수자</p><div class="aw-list n' + Math.min(winners.length, 3) + '">' +
        winners.map((n, i) => `<div class="aw-who"><small>${i + 1}위</small>${esc(n)}</div>`).join('') + '</div>';
      return html + '<p class="st-sub">축하합니다! 🎉</p></div>';
    }
    html += s.step === 0
      ? '<p class="st-title">우리 테이블 1등을 뽑아 주세요</p><p class="st-sub">테이블마다 한 명! 1등끼리 앞에서 대결해요</p>'
      : '<p class="st-title">테이블 1등, 앞으로!</p><p class="st-sub">가장 멋진 사람에게 큰 박수를 보내 주세요 👏</p>';
    if (names.length) {
      html += '<div class="st-names">' + names.map(x => `<div><span>${esc(Scoring.teamName(config, x.t))}</span><b>${esc(x.n)}</b></div>`).join('') + '</div>';
    }
    return html + '</div>';
  }
  window.StageView = { view };

  // ── 참석자 화면 ───────────────────────────────────────────
  const mod = { render(el, s, ctx) { el.innerHTML = view(s, ctx.config, ctx.esc, false); } };
  window.Games.opening = mod;
  window.Games.dress = mod;
  window.Games.dinner = mod;
})();
