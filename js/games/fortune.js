// 운세 뽑기 (설계 문서 7-2)
// 서버 draw 가 아직 안 뽑힌 문구를 골라 준다. 같은 기기는 늘 처음 문구.
// 서버 호출이 실패하면 기기에서 전체 문구 중 하나를 뽑는다(중복 허용).
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};

  let fortunes = null;
  const loadFortunes = () => fortunes
    ? Promise.resolve(fortunes)
    : fetch('data/fortunes.json', { cache: 'no-cache' }).then(r => r.json()).then(x => (fortunes = x));

  function cardHtml(f, esc) {
    return `<div class="f-card">
      <p class="f-title">${esc(f.title)}</p>
      <dl>
        <dt>일</dt><dd>${esc(f.work)}</dd>
        <dt>관계</dt><dd>${esc(f.relation)}</dd>
        <dt>건강</dt><dd>${esc(f.health)}</dd>
        <dt>행운 아이템</dt><dd>${esc(f.lucky)}</dd>
      </dl></div>`;
  }

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.fortune = {
    async render(el, s, ctx) {
      // 기다리는 사이 다른 화면으로 넘어갔으면 그리지 않는다 (ctx.renderSeq 는 모든 프로그램 공통 화면 번호)
      const myRender = ctx.renderSeq;
      const list = await loadFortunes();
      if (myRender !== ctx.renderSeq) return;
      const saved = ctx.Api.store.get('fortune_id');
      const f = list.find(x => x.id === saved);

      // 이미 뽑았으면 언제 다시 들어와도 같은 카드
      if (f) {
        el.innerHTML = `<p class="p-title">2027년 나의 운세</p>${cardHtml(f, ctx.esc)}`;
        return;
      }
      if (s.phase !== 'open') {
        const msg = s.phase === 'ready' ? '곧 운세 뽑기가 시작됩니다' : '운세 뽑기가 끝났습니다';
        el.innerHTML = `<p class="p-title">운세 뽑기</p><p class="p-big">${msg}</p>`;
        return;
      }

      el.innerHTML = `<p class="p-title">운세 뽑기</p><p class="p-sub">카드를 한 장 뽑아 보세요.</p>
        <div class="f-flip"><div class="f-back">?</div></div>
        <button class="primary" id="f-draw" style="width:100%;margin-top:20px">운세 뽑기</button>`;

      el.querySelector('#f-draw').addEventListener('click', async e => {
        e.target.disabled = true;
        e.target.textContent = '뽑는 중…';
        el.querySelector('.f-flip').classList.add('spin');
        // 서버 뽑기와 연출(1.5초)을 함께 기다린다
        const wait = new Promise(r => setTimeout(r, 1500));
        const localPick = () => list[Math.floor(Math.random() * list.length)].id;
        let id = await ctx.Api.draw().then(res => res && res.fortune_id, () => null);
        // 서버 실패 · 거절(마감 등) · 모르는 번호면 기기에서 뽑기 (중복 허용)
        if (!list.find(x => x.id === id)) id = localPick();
        await wait;
        ctx.Api.store.set('fortune_id', id);
        if (myRender !== ctx.renderSeq) return; // 그사이 다른 화면으로 넘어갔으면 카드만 기억하고 그리지 않음
        const card = list.find(x => x.id === id);
        el.innerHTML = `<p class="p-title">2027년 나의 운세</p>${cardHtml(card, ctx.esc)}`;
      });
    }
  };

  // ── 관리자 화면: 뽑은 기기 수만 ────────────────────────────────
  window.AdminGames.fortune = {
    draw(s, agg) {
      return `<div class="panel"><h2>운세 뽑기</h2><p class="now">${agg.drawCount || 0}대 뽑음</p></div>`;
    }
  };
})();
