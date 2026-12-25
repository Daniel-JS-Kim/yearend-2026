// 반응 속도 (설계 문서 7-3)
// 2026-12-14: 진행자가 응답을 열 때 payload.goMs(2~4.5초)를 정한다. 카운트다운 끝(startAt) + goMs 에
// 모든 휴대폰이 동시에 빨강 → 초록. 초록이 그려진 다음 프레임부터 pointerdown 까지 잰다.
// 초록 전에 누르면 «너무 빨라요!» 만 띄우고 계속 기다린다(기회 안 줄어듦). 기회는 한 번, 저장 { ms }.
// 2026-12-24: 초록 전에 파랑(속임수)이 0.7초 뜬다(payload.fakeMs). 파랑일 때 누르면 실격 — 저장 { dq: true }, 기록을 보내지 않는다.
// 기록한 뒤엔 숨기고 «다 같이 공개», 마감(자동 마감 포함) 때 모두 같이 «종료!» + 내 기록.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};
  let goTimer = null, fakeTimer = null, fakeEndTimer = null;

  const FAKE_SHOW_MS = 700; // 파랑이 떠 있는 시간
  const DQ_TEXT = '🟦 실격! 파랑에서 눌렀어요';
  // 저장값 읽기: 새 형식 { ms }, 옛 형식 { tries: [...] } 도 읽는다
  const msOf = saved => {
    if (!saved) return null;
    if (typeof saved.ms === 'number') return saved.ms;
    if (Array.isArray(saved.tries) && saved.tries.length) return Math.min.apply(null, saved.tries);
    return null;
  };

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.game_reaction = {
    render(el, s, ctx) {
      clearTimeout(goTimer);
      clearTimeout(fakeTimer);
      clearTimeout(fakeEndTimer);
      const key = `reaction_${s.step}`;
      const dq = !!(ctx.Api.store.get(key) || {}).dq;
      const mine = msOf(ctx.Api.store.get(key));
      const title = `<p class="p-title">${ctx.esc(ctx.config.programNames.game_reaction)}</p>`;

      if (s.phase === 'result') {
        el.innerHTML = title + (mine !== null ? `<p class="p-sub">내 기록: <b>${mine}ms</b></p>` : (dq ? `<p class="p-sub"><b>${DQ_TEXT}</b></p>` : '')) +
          '<p class="p-sub">팀 기록 = 평균(ms), 작을수록 좋음</p>' + ctx.resultTable(s.payload.result, 'ms');
        return;
      }
      if (s.phase === 'ready') {
        el.innerHTML = title + (window.Demo ? Demo.html('game_reaction') : '') + '<p class="p-sub" style="text-align:center">곧 다 같이 시작합니다</p>';
        return;
      }
      if (s.phase === 'closed') {
        el.innerHTML = title + '<p class="p-big">종료!</p>' +
          (mine !== null ? `<p class="p-big" style="font-size:24px">내 기록 ${mine}ms</p>` : `<p class="p-sub" style="text-align:center">${dq ? DQ_TEXT : '기록이 없어요'}</p>`);
        return;
      }
      if (mine !== null) {
        el.innerHTML = title + '<div class="wait-card">⏳ 기록했어요!<br>모두 끝나면 다 같이 공개해요</div>';
        return;
      }
      if (dq) {
        el.innerHTML = title + `<div class="wait-card">${DQ_TEXT}<br>이번 판은 기록 없이 응원해 주세요</div>`;
        return;
      }

      // 응답 중: 빨간 패드로 기다리다가 goAt(서버 시각)에 모두 같이 초록
      el.innerHTML = title + '<p class="p-sub" id="info">초록색이 되는 순간 누르세요.</p>' +
        '<div class="pad waiting" id="pad">기다리세요…</div><div id="toast" class="hidden"></div>';
      const pad = el.querySelector('#pad');
      const info = el.querySelector('#info');
      const p = s.payload || {};
      const goAt = (p.startAt || ctx.serverNow()) + (p.goMs || 2500);
      let mode = 'waiting'; // waiting → (fake: 파랑) → waiting → green → done
      let t0 = 0;
      // 파랑 속임수: fakeMs 에 파랑, 0.7초 뒤 다시 빨강 (이미 지났으면 건너뜀)
      if (p.fakeMs) {
        const fakeAt = (p.startAt || ctx.serverNow()) + p.fakeMs;
        const wait = fakeAt - ctx.serverNow();
        if (wait + FAKE_SHOW_MS > 0) {
          fakeTimer = setTimeout(() => {
            if (!pad.isConnected || mode !== 'waiting') return;
            mode = 'fake';
            pad.className = 'pad blue';
            pad.textContent = '?!';
            fakeEndTimer = setTimeout(() => {
              if (!pad.isConnected || mode !== 'fake') return;
              mode = 'waiting';
              pad.className = 'pad waiting';
              pad.textContent = '기다리세요…';
            }, Math.min(FAKE_SHOW_MS, wait + FAKE_SHOW_MS));
          }, Math.max(0, wait));
        }
      }
      goTimer = setTimeout(() => {
        if (!pad.isConnected) return;
        requestAnimationFrame(() => {
          pad.className = 'pad green';
          pad.textContent = '지금!';
          // 초록이 화면에 그려진 다음 프레임부터 잰다
          requestAnimationFrame(() => { t0 = performance.now(); mode = 'green'; });
        });
      }, Math.max(0, goAt - ctx.serverNow()));

      pad.addEventListener('pointerdown', e => {
        const now = performance.now();
        e.preventDefault();
        if (mode === 'fake') {
          // 파랑에서 누름 → 실격. 기록은 보내지 않는다
          mode = 'done';
          clearTimeout(goTimer);
          ctx.Api.store.set(key, { dq: true });
          el.innerHTML = title + `<div class="wait-card">${DQ_TEXT}<br>이번 판은 기록 없이 응원해 주세요</div><div id="toast" class="hidden"></div>`;
          return;
        }
        if (mode === 'waiting') {
          info.innerHTML = '<b>너무 빨라요!</b> 초록이 될 때까지 기다려요';
          pad.classList.add('early');
          setTimeout(() => pad.classList.remove('early'), 400);
          return;
        }
        if (mode !== 'green') return;
        mode = 'done';
        const ms = Math.round(now - t0);
        ctx.Api.store.set(key, { ms });
        ctx.submit(ms, {});
        el.innerHTML = title + '<div class="wait-card">⏳ 기록했어요!<br>모두 끝나면 다 같이 공개해요</div><div id="toast" class="hidden"></div>';
      });
    }
  };

  // ── 관리자 화면 ──────────────────────────────────────────
  window.AdminGames.game_reaction = {
    draw(s, agg) {
      const v = agg.responses.map(r => r.value).sort((a, b) => a - b);
      const go = s.payload && s.payload.goMs ? ` · 초록은 시작 ${(s.payload.goMs / 1000).toFixed(1)}초 뒤` : '';
      return `<div class="panel"><h2>반응 속도${go}</h2><p class="now">${v.length}명 기록</p>` +
        (v.length ? `<p class="now-sub">지금 최고 ${Number(v[0]) || 0}ms</p>` : '') + '</div>';
    }
  };
})();
