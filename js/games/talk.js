// 팀별 소회 · 다짐 (2026-12-14)
// 응답 없음. 2026-12-24 부터 단계(팀 순번) 없이 팀 이름 목록만.
// 팀 목록은 config.talkTeams (없으면 config.teams). 휴대폰 · 발표 화면이 같은 그림을 쓴다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};

  // 2026-12-24: 순서 · 순번 없이 팀 이름만 쭉 보여 준다 (Daniel 요청)
  function view(s, config, esc, big) {
    const teams = config.talkTeams || [];
    return `<div class="talk${big ? ' big' : ''}"><p class="talk-title">🎤 ${esc(config.talkTitle || '팀별 소회 · 다짐')}</p>` +
      `<ul class="talk-list${big ? ' big' : ''}">` + teams.map(t => `<li>${esc(t)}</li>`).join('') + '</ul></div>';
  }
  window.TalkView = { view };

  window.Games.talk = {
    render(el, s, ctx) {
      el.innerHTML = view(s, ctx.config, ctx.esc, false) +
        '<p class="p-sub" style="text-align:center">누를 것은 없어요. 팀장님 말씀을 들어 주세요.</p>';
    }
  };
})();
