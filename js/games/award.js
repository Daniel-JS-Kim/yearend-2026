// 시상 (2026-12-24)
// 응답 없음. step = 시상 번호(config.awards 의 순서). 시상 이름만 저장소에 두고, 받는 사람은 행사 때 진행자가 넣는다.
//   문제 표시(ready): 시상 이름만 보이고 «곧 발표»
//   결과(result): payload.names = 받는 사람(또는 팀) 이름 → 발표 화면 · 모든 휴대폰에 크게 + 꽃가루
// 경품 이름은 보여 주지 않는다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};

  // 1부 시상은 config.awards, 2부 레크레이션 시상은 config.awards2 (2026-12-25)
  const listOf = (config, program) => (program === 'award2' ? config.awards2 : config.awards) || [];
  function view(s, config, esc, big) {
    const list = listOf(config, s.program);
    const a = list[s.step] || { name: '시상' };
    const names = (s.phase === 'result' && s.payload && Array.isArray(s.payload.names)) ? s.payload.names : [];
    let html = `<div class="aw${big ? ' big' : ''}"><p class="aw-kicker">🏆 시상${list.length > 1 ? ` ${s.step + 1} / ${list.length}` : ''}</p>` +
      `<p class="aw-name">${esc(a.name)}</p>`;
    if (names.length) {
      html += `<div class="aw-list n${Math.min(names.length, 4)}">` + names.map(n => `<div class="aw-who">${esc(n)}</div>`).join('') + '</div>' +
        '<p class="aw-cheer">축하합니다! 🎉</p>';
    } else {
      html += '<p class="aw-wait">두구두구… 곧 발표합니다</p>';
    }
    return html + '</div>';
  }
  window.AwardView = { view, listOf };

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.award = {
    render(el, s, ctx) {
      el.innerHTML = view(s, ctx.config, ctx.esc, false);
      // 발표되는 순간 한 번만 꽃가루 (새로고침해도 또 뿌리지 않게 기기에 기억)
      if (s.phase === 'result' && s.payload && (s.payload.names || []).length && window.LuckyView) {
        const key = `lucky_fx|${s.program}|${s.step}|${s.rev}`;
        if (!ctx.Api.store.get(key)) { ctx.Api.store.set(key, 1); LuckyView.confetti({ count: 200, ms: 5000 }); }
      }
    }
  };
  window.Games.award2 = window.Games.award;
})();
