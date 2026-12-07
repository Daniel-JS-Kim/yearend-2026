// 확대 사진 퀴즈 (설계 문서 7-9)
// 사진이 8배 확대에서 15초 동안 1배로 작아진다. 소요 시간은 사진이 화면에 뜬 때부터 고른 때까지 기기에서 잰다.
// 개인 점수 = 정답이면 max(0, 100 − 초 × 5). 한 번 고르면 바꿀 수 없다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};
  const LABEL = ['A', 'B', 'C', 'D'];
  const ZOOM_MS = 15000, START_SCALE = 8;

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.game_zoom = {
    render(el, s, ctx) {
      const q = ctx.games.zoom[s.step];
      const key = `zoom_${s.step}`;
      const saved = ctx.Api.store.get(key) || {}; // { start, choice, sec }
      const origin = `${q.focus[0] * 100}% ${q.focus[1] * 100}%`;
      const head = `<p class="p-sub">문제 ${s.step + 1} / ${ctx.games.zoom.length} · 무엇일까요?</p>`;
      const optHtml = (dis, mark) => '<div class="opt-list">' + q.options.map((o, i) =>
        `<button data-i="${i}" class="${mark(i)}" ${dis ? 'disabled' : ''}>${LABEL[i]}. ${ctx.esc(o)}</button>`).join('') + '</div>';
      const photo = scale => `<div class="zoom-box"><img id="zimg" src="${ctx.esc(q.img)}" alt="" style="transform-origin:${origin};transform:scale(${scale})"></div>`;

      // 결과: 원래 크기 사진 · 정답 · 내 점수 · 조 순위
      if (s.phase === 'result') {
        const r = s.payload.result || {};
        const mark = i => (i === r.answer ? 'opt-correct' : (i === saved.choice ? 'opt-wrong' : ''));
        let mine = '<p class="p-sub">응답하지 않았습니다</p>';
        if (saved.choice !== undefined) {
          const pts = saved.choice === r.answer ? Math.max(0, 100 - saved.sec * 5) : 0;
          mine = saved.choice === r.answer
            ? `<div class="best-banner">⭕ 정답! ${saved.sec.toFixed(2)}초 · ${Scoring.round(pts, 1)}점</div>`
            : '<div class="toast bad">❌ 오답 · 0점</div>';
        }
        el.innerHTML = head + photo(1) + optHtml(true, mark) + mine + ctx.resultTable(r, '점');
        return;
      }
      // 문제 표시 단계에는 사진을 보여 주지 않는다 (응답을 열 때 확대 시작)
      if (s.phase === 'ready') {
        el.innerHTML = head + '<p class="p-big">곧 사진이 나옵니다</p><p class="p-sub">크게 확대된 사진이 점점 작아집니다. 빨리 맞힐수록 점수가 높아요.</p>';
        return;
      }
      if (s.phase === 'closed') {
        el.innerHTML = head + photo(1) + '<p><span class="phase-tag">마감되었습니다</span></p>' + optHtml(true, i => (i === saved.choice ? 'primary' : ''));
        return;
      }

      // 응답 중: 사진이 뜬 순간부터 잰다. 새로고침해도 처음 뜬 시각을 이어 쓴다
      el.innerHTML = head + photo(START_SCALE) + optHtml(saved.choice !== undefined, i => (i === saved.choice ? 'primary' : '')) + '<div id="toast" class="hidden"></div>';
      const img = el.querySelector('#zimg');
      const startZoom = () => {
        if (!saved.start) { saved.start = Date.now(); ctx.Api.store.set(key, saved); }
        const elapsed = Math.min(ZOOM_MS, Date.now() - saved.start);
        const now = START_SCALE - (START_SCALE - 1) * (elapsed / ZOOM_MS);
        img.style.transition = 'none';
        img.style.transform = `scale(${now})`;
        // 다음 프레임에 남은 시간 동안 1배까지 줄인다
        requestAnimationFrame(() => requestAnimationFrame(() => {
          img.style.transition = `transform ${ZOOM_MS - elapsed}ms linear`;
          img.style.transform = 'scale(1)';
        }));
      };
      if (img.complete && img.naturalWidth) startZoom();
      else img.addEventListener('load', startZoom, { once: true });

      el.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => {
        if (saved.choice !== undefined || !saved.start) return;
        saved.choice = Number(b.dataset.i);
        saved.sec = Math.round((Date.now() - saved.start) / 10) / 100;
        ctx.Api.store.set(key, saved);
        el.querySelectorAll('[data-i]').forEach(x => { x.disabled = true; });
        b.classList.add('primary');
        ctx.submit(saved.sec, { choice: saved.choice });
      }));
    }
  };

  // ── 관리자 화면 ──────────────────────────────────────────
  window.AdminGames.game_zoom = {
    // 마감 버튼 잠금: 응답 연 뒤 확대 15초 + 5초
    closeLockUntil(s) { return s.phaseAt + ZOOM_MS + 5000; },
    computeResult(s, agg, { config }) {
      return Object.assign(Scoring.scoreGame('game_zoom', agg.responses, config.scoring), { answer: agg.answer });
    },
    draw(s, agg, { games, esc }) {
      const q = games.zoom[s.step];
      const cnt = [0, 0, 0, 0];
      agg.responses.forEach(r => { cnt[r.extra.choice] = (cnt[r.extra.choice] || 0) + 1; });
      return `<div class="panel"><h2>확대 사진 ${s.step + 1}</h2><div style="display:flex;gap:16px;align-items:flex-start">
        <img src="${esc(q.img)}" alt="" style="width:120px;height:120px;border-radius:8px;object-fit:cover">
        <table class="agg-table">` + q.options.map((o, i) =>
          `<tr><td>${LABEL[i]}. ${esc(o)}${i === agg.answer ? ' ✅' : ''}</td><td style="text-align:right">${cnt[i]}명</td></tr>`).join('') +
        '</table></div></div>';
    }
  };
})();
