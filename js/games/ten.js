// 10초 멈추기 (설계 문서 7-4)
// 2026-12-14: 카운트다운 끝(startAt, 서버 시계)에 모든 휴대폰이 동시에 재기 시작한다. 숫자는 보이지 않고 «⏱ 측정 중… 멈춤» 패드 하나.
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
      const title = '<p class="p-title">10초 멈추기</p>';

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

      // 응답 중: 카운트다운이 끝난 시각부터 이미 재고 있다 (늦게 화면을 받은 휴대폰도 같은 출발선)
      const startAt = s.payload && s.payload.startAt;
      const t0 = performance.now() - Math.max(0, startAt ? ctx.serverNow() - startAt : 0);
      el.innerHTML = title + '<p class="p-sub">마음속으로 10초를 세고 누르세요. 기회는 한 번!</p>' +
        '<div class="pad running" id="pad">⏱ 측정 중…<br>멈춤</div><div id="toast" class="hidden"></div>';
      const pad = el.querySelector('#pad');
      let done = false;
      pad.addEventListener('pointerdown', e => {
        e.preventDefault();
        if (done) return;
        done = true;
        const sec = Math.round((performance.now() - t0) / 10) / 100;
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
