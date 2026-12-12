// 반응 속도 (설계 문서 7-3)
// «준비» 뒤 1.5~4초 무작위로 기다렸다 초록색. 초록이 그려진 다음 프레임부터 pointerdown 까지 잰다.
// 초록 전에 누르면 «너무 빨랐습니다» 후 다시 (이 시도는 횟수에 안 셈).
// 제대로 잰 기회는 두 번이고, 잴 때마다 지금까지의 좋은 기록을 보낸다(서버는 마지막 것만 집계).
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};
  const TRIES = 2;
  let waitTimer = null;

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.game_reaction = {
    render(el, s, ctx) {
      clearTimeout(waitTimer);
      const key = `reaction_${s.step}`;
      const saved = ctx.Api.store.get(key) || { tries: [] }; // 잰 기록(ms) 목록
      const best = () => saved.tries.length ? Math.min.apply(null, saved.tries) : null;
      const title = '<p class="p-title">반응 속도</p>';
      const triesText = () => saved.tries.map((t, i) => `${i + 1}회: ${t}ms`).join(' · ');

      if (s.phase === 'result') {
        el.innerHTML = title + (best() !== null ? `<p class="p-sub">내 기록: <b>${best()}ms</b></p>` : '') +
          '<p class="p-sub">조 기록 = 평균(ms), 작을수록 좋음</p>' + ctx.resultTable(s.payload.result, 'ms');
        return;
      }
      if (s.phase !== 'open' || saved.tries.length >= TRIES) {
        // 방법 설명은 위쪽 «이렇게 해요» 카드(js/howto.js)가 맡는다
        let msg = s.phase === 'ready' ? '곧 시작합니다' : '마감되었습니다';
        if (saved.tries.length >= TRIES) msg = `내 기록: <b>${best()}ms</b><br>${triesText()}`;
        el.innerHTML = title + `<p class="p-sub">${msg}</p><div id="toast" class="hidden"></div>`;
        return;
      }

      // 응답 중: 패드 하나로 준비 → 대기 → 초록 → 기록
      el.innerHTML = title + `<p class="p-sub" id="info">기회 ${TRIES - saved.tries.length}번 남음 ${saved.tries.length ? '· ' + triesText() : ''}</p>
        <div class="pad" id="pad">준비</div><div id="toast" class="hidden"></div>`;
      const pad = el.querySelector('#pad');
      let mode = 'idle'; // idle → waiting → green
      let t0 = 0;

      pad.addEventListener('pointerdown', e => {
        const now = performance.now();
        e.preventDefault();
        if (mode === 'idle') {
          mode = 'waiting';
          pad.className = 'pad waiting';
          pad.textContent = '초록색이 되면 누르세요';
          waitTimer = setTimeout(() => {
            requestAnimationFrame(() => {
              pad.className = 'pad green';
              pad.textContent = '지금!';
              // 초록이 화면에 그려진 다음 프레임부터 잰다
              requestAnimationFrame(() => { t0 = performance.now(); mode = 'green'; });
            });
          }, 1500 + Math.random() * 2500);
          return;
        }
        if (mode === 'waiting') {
          clearTimeout(waitTimer);
          mode = 'idle';
          pad.className = 'pad early';
          pad.textContent = '너무 빨랐습니다! 다시 준비';
          return;
        }
        if (mode === 'green') {
          const ms = Math.round(now - t0);
          saved.tries.push(ms);
          ctx.Api.store.set(key, saved);
          ctx.submit(best(), { tries: saved.tries });
          if (saved.tries.length >= TRIES) {
            el.querySelector('#info').innerHTML = `내 기록: <b>${best()}ms</b> · ${triesText()}`;
            pad.className = 'pad';
            pad.textContent = `${ms}ms · 끝`;
            mode = 'done';
            return;
          }
          mode = 'idle';
          pad.className = 'pad';
          pad.textContent = `${ms}ms · 한 번 더 (준비)`;
          el.querySelector('#info').textContent = `기회 ${TRIES - saved.tries.length}번 남음 · ${triesText()}`;
        }
      });
    }
  };

  // ── 관리자 화면 ──────────────────────────────────────────
  window.AdminGames.game_reaction = {
    draw(s, agg) {
      const v = agg.responses.map(r => r.value).sort((a, b) => a - b);
      return `<div class="panel"><h2>반응 속도</h2><p class="now">${v.length}명 기록</p>` +
        (v.length ? `<p class="now-sub">지금 최고 ${Number(v[0]) || 0}ms</p>` : '') + '</div>';
    }
  };
})();
