// 팀별 소회 · 다짐 (2026-12-14)
// 응답 없음. step = 지금 말하는 팀 순번, payload.order = 무작위로 섞은 순서(관리자 화면이 정함).
// 팀 목록은 config.talkTeams (없으면 config.teams). 휴대폰 · 발표 화면이 같은 그림을 쓴다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};

  // 순서 목록: 지금 팀은 talk-now 로 강조, 지난 팀은 talk-done 으로 흐리게
  function listHtml(teams, step, esc, big) {
    return `<ol class="talk-list${big ? ' big' : ''}">` + teams.map((t, i) =>
      `<li class="${i === step ? 'talk-now' : (i < step ? 'talk-done' : '')}">${i === step ? '🎤 ' : (i < step ? '✓ ' : '')}${esc(t)}</li>`).join('') + '</ol>';
  }
  function view(s, config, esc, big) {
    const teams = Scoring.talkOrder(config.talkTeams || [], s.payload && s.payload.order);
    const cur = teams[s.step] || '';
    return `<div class="talk${big ? ' big' : ''}"><p class="talk-title">${esc(config.talkTitle || '팀별 소회 · 다짐')}</p>
      <p class="talk-label">🎤 지금 팀</p><p class="talk-cur">${esc(cur)}</p>
      <p class="talk-sub">${s.step + 1} / ${teams.length}</p>${listHtml(teams, s.step, esc, big)}</div>`;
  }
  window.TalkView = { view };

  window.Games.talk = {
    render(el, s, ctx) {
      el.innerHTML = view(s, ctx.config, ctx.esc, false) +
        '<p class="p-sub" style="text-align:center">누를 것은 없어요. 팀장님 말씀을 들어 주세요.</p>';
    }
  };
})();
