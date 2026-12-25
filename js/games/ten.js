// 10초 멈추기 (설계 문서 7-4)
// 2026-12-24: 카운트다운이 끝나면 «시작» 패드가 나오고, 각자 «시작» 을 누른 순간부터 잰다(자동으로 시작하지 않음).
//             숫자는 보이지 않고 «⏱ 측정 중… 멈춤» 으로 바뀐다. 새로고침해도 이어지게 시작 시각을 기기에 저장.
// 한 번 눌러 기록(0.01초). 기록한 뒤엔 숨기고 «다 같이 공개», 마감(자동 마감 포함) 때 모두 같이 «종료!» + 내 기록.
// 오차 계산은 scoring.js 가 한다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};

  const recText = sec => `${sec.toFixed(2)}초 (오차 ${Math.abs(sec - 10).toFixed(2)}초)`;

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.game_ten = {
    render(el, s, ctx) {
      const key = `ten_${s.step}`;
      const saved = ctx.Api.store.get(key); // 내 기록(초)
      const title = `<p class="p-title">${ctx.esc(ctx.config.programNames.game_ten)}</p>`;

      if (s.phase === 'result') {
        el.innerHTML = title + (saved !== null ? `<p class="p-sub">내 기록: <b>${recText(saved)}</b></p>` : '') +
          '<p class="p-sub">팀 기록 = 평균 오차(초), 작을수록 좋음</p>' + ctx.resultTable(s.payload.result, '초 차이', { fixed: 2 });
        return;
      }
      if (s.phase === 'ready') {
        el.innerHTML = title + (window.Demo ? Demo.html('game_ten') : '') + '<p class="p-sub" style="text-align:center">곧 다 같이 시작합니다</p>';
        return;
      }
      // 마감 (자동 마감 포함): 모두 같이 종료 + 내 기록
      if (s.phase === 'closed') {
        el.innerHTML = title + '<p class="p-big">종료!</p>' +
          (saved !== null ? `<p class="p-big" style="font-size:24px">내 기록 ${recText(saved)}</p>` : '<p class="p-sub" style="text-align:center">기록이 없어요</p>');
        return;
      }
      if (saved !== null) {
        el.innerHTML = title + '<div class="wait-card">⏳ 기록했어요!<br>모두 끝나면 다 같이 공개해요</div>';
        return;
      }

      // 응답 중: «시작» 을 누르면 재기 시작, 한 번 더 누르면 멈춤
      const startKey = `ten_start_${s.step}`;
      let t0 = ctx.Api.store.get(startKey); // 시작한 시각(Date.now). 없으면 아직 시작 전
      const info = t => `<p class="p-sub" id="ten-info">${t}</p>`;
      el.innerHTML = title + (t0 ? info('마음속으로 10초를 세고 누르세요. 기회는 한 번!') : info('준비되면 «시작» 을 누르세요. 누르는 순간부터 재요')) +
        `<div class="pad ${t0 ? 'running' : 'ready'}" id="pad">${t0 ? '⏱ 측정 중…<br>멈춤' : '▶ 시작'}</div><div id="toast" class="hidden"></div>`;
      const pad = el.querySelector('#pad');
      let done = false;
      pad.addEventListener('pointerdown', e => {
        e.preventDefault();
        if (done) return;
        if (!t0) {
          t0 = Date.now();
          ctx.Api.store.set(startKey, t0);
          pad.className = 'pad running';
          pad.innerHTML = '⏱ 측정 중…<br>멈춤';
          el.querySelector('#ten-info').textContent = '마음속으로 10초를 세고 누르세요. 기회는 한 번!';
          return;
        }
        done = true;
        const sec = Math.round((Date.now() - t0) / 10) / 100;
        ctx.Api.store.set(key, sec);
        ctx.submit(sec);
        el.innerHTML = title + '<div class="wait-card">⏳ 기록했어요!<br>모두 끝나면 다 같이 공개해요</div><div id="toast" class="hidden"></div>';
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
