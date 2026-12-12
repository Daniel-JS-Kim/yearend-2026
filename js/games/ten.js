// 10초 멈추기 (설계 문서 7-4)
// «시작» 뒤 숫자 없이 «측정 중» 만 보이고, 10초라고 생각할 때 «멈춤». 기회는 한 번.
// 기록은 0.01초 단위로 보내고, 오차 계산은 scoring.js 가 한다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};

  const recText = sec => `${sec.toFixed(2)}초 (오차 ${Math.abs(sec - 10).toFixed(2)}초)`;

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.game_ten = {
    render(el, s, ctx) {
      const key = `ten_${s.step}`;
      const saved = ctx.Api.store.get(key); // 내 기록(초)
      const title = '<p class="p-title">10초 멈추기</p>';

      if (s.phase === 'result') {
        el.innerHTML = title + (saved !== null ? `<p class="p-sub">내 기록: <b>${recText(saved)}</b></p>` : '') +
          '<p class="p-sub">조 기록 = 평균 오차(초), 작을수록 좋음</p>' + ctx.resultTable(s.payload.result, '초');
        return;
      }
      if (saved !== null) {
        el.innerHTML = title + `<p class="p-big">${recText(saved)}</p><div id="toast" class="hidden"></div>`;
        return;
      }
      if (s.phase !== 'open') {
        // 방법 설명은 위쪽 «이렇게 해요» 카드(js/howto.js)가 맡는다
        const msg = s.phase === 'ready' ? '곧 시작합니다' : '마감되었습니다';
        el.innerHTML = title + `<p class="p-sub">${msg}</p>`;
        return;
      }

      el.innerHTML = title + '<p class="p-sub">기회는 한 번입니다.</p><div class="pad" id="pad">시작</div><div id="toast" class="hidden"></div>';
      const pad = el.querySelector('#pad');
      let t0 = null;
      pad.addEventListener('pointerdown', e => {
        e.preventDefault();
        if (t0 === null) {
          t0 = performance.now();
          pad.textContent = '측정 중… 멈춤';
          pad.classList.add('running');
          return;
        }
        const sec = Math.round((performance.now() - t0) / 10) / 100;
        ctx.Api.store.set(key, sec);
        el.innerHTML = title + `<p class="p-big">${recText(sec)}</p><div id="toast" class="hidden"></div>`;
        ctx.submit(sec);
      });
    }
  };

  // ── 관리자 화면 ──────────────────────────────────────────
  window.AdminGames.game_ten = {
    draw(s, agg) {
      const errs = agg.responses.map(r => Math.abs(r.value - 10)).sort((a, b) => a - b);
      return `<div class="panel"><h2>10초 멈추기</h2><p class="now">${errs.length}명 기록</p>` +
        (errs.length ? `<p class="now-sub">지금 최소 오차 ${errs[0].toFixed(2)}초</p>` : '') + '</div>';
    }
  };
})();
