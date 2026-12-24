// 팀별 소회 · 다짐 (2026-12-14)
// 응답 없음. 2026-12-24 부터 단계(팀 순번) 없이 소속팀 이름 목록만.
// 소속팀 목록은 config.talkTeams (= config.depts). 게임 팀(식당 테이블)과는 다르다. 휴대폰 · 발표 화면이 같은 그림을 쓴다.
// 2026-12-24: 접속할 때 받은 «'26년 소감 한마디» 를 이름과 함께 카드로 보여 준다.
//   payload: { words: [{ n: 이름, d: 소속팀 번호(1부터), w: 한마디 }], dept: 지금 발표하는 소속팀 번호(0 = 전체) }
//   발표 화면은 카드 몇 장씩 천천히 바뀌며 돌고, 휴대폰은 목록으로 보인다. 순서 · 순번은 보여 주지 않는다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};
  const PAGE = 6;        // 발표 화면에 한 번에 보일 카드 수
  const PAGE_MS = 8000;  // 카드가 바뀌는 간격

  function view(s, config, esc, big, now) {
    const teams = config.talkTeams || [];
    const p = (s && s.payload) || {};
    const sel = Number(p.dept) || 0;
    const all = Array.isArray(p.words) ? p.words : [];
    const words = all.filter(x => !sel || x.d === sel);
    const card = x => `<div class="tw-card"><p class="tw-word">${esc(x.w)}</p><p class="tw-name">${esc(x.n)}<span>${esc(teams[x.d - 1] || '')}</span></p></div>`;

    let html = `<div class="talk${big ? ' big' : ''}"><p class="talk-title">🎤 ${esc(config.talkTitle || '팀별 소회 · 다짐')}</p>`;
    // 소속팀 이름 줄: 지금 발표하는 팀만 강조 (순번은 없다)
    html += `<ul class="talk-list${big ? ' big' : ''}${words.length || sel ? ' slim' : ''}">` +
      teams.map((t, i) => `<li class="${sel === i + 1 ? 'talk-now' : ''}">${esc(t)}</li>`).join('') + '</ul>';
    if (!words.length) {
      if (sel) html += `<p class="tw-empty">${esc(teams[sel - 1] || '')} · 한마디를 기다리는 중이에요</p>`;
      return html + '</div>';
    }
    if (big) {
      // 발표 화면: 몇 장씩, 시간이 지나면 다음 장으로 (서버 시각 기준이라 창이 여러 개여도 같은 장)
      const pages = Math.ceil(words.length / PAGE);
      const page = Math.floor((now || Date.now()) / PAGE_MS) % pages;
      html += `<div class="tw-grid big" data-page="${page}">` + words.slice(page * PAGE, page * PAGE + PAGE).map(card).join('') + '</div>';
      if (pages > 1) html += `<p class="tw-dots">${Array.from({ length: pages }, (_, i) => `<i class="${i === page ? 'on' : ''}"></i>`).join('')}</p>`;
    } else {
      html += `<p class="tw-head">💬 '26년 소감 한마디${sel ? ` · ${esc(teams[sel - 1] || '')}` : ''} (${words.length})</p><div class="tw-grid">` + words.map(card).join('') + '</div>';
    }
    return html + '</div>';
  }
  window.TalkView = { view };

  window.Games.talk = {
    render(el, s, ctx) {
      el.innerHTML = view(s, ctx.config, ctx.esc, false) +
        '<p class="p-sub" style="text-align:center">누를 것은 없어요. 팀장님 말씀을 들어 주세요.</p>';
    }
  };
})();
