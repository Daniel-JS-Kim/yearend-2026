// 가격 맞히기 (설계 문서 7-7)
// 조별로 가격(원)을 입력한다. 같은 조의 아무나 입력할 수 있고 마지막 제출이 그 조의 답이다.
// «우리 조 제출값» 은 서버 상태의 live.price 로 받는다 (최대 3초 늦게 보일 수 있음).
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};
  const won = n => Number(n).toLocaleString('ko-KR') + '원';

  // 우리 조 제출값 칸만 고친다 (live 만 바뀌었을 때도 불림)
  function drawTeamValue(s, ctx) {
    const el = document.getElementById('team-val');
    if (!el) return;
    const v = s.live && s.live.price ? s.live.price[ctx.team] : undefined;
    el.innerHTML = v !== undefined ? `우리 조 제출값: <b>${won(v)}</b>` : '우리 조는 아직 제출하지 않았습니다';
  }

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.game_price = {
    onLive: drawTeamValue,
    render(el, s, ctx) {
      const q = ctx.games.price[s.step];
      const head = `<p class="p-sub">문제 ${s.step + 1} / ${ctx.games.price.length} · 얼마일까요?</p>
        <div class="price-box"><img src="${ctx.esc(q.img)}" alt=""></div>
        <p class="p-title" style="text-align:center">${ctx.esc(q.name)}</p>`;

      if (s.phase === 'result') {
        const r = s.payload.result || {};
        el.innerHTML = head + (r.answer !== undefined ? `<div class="best-banner">정답 ${won(r.answer)}</div>` : '') +
          '<p class="p-sub">조 기록 = 정답과의 차이, 작을수록 좋음</p>' + ctx.resultTable(r, '원 차이');
        return;
      }
      if (s.phase !== 'open') {
        const msg = s.phase === 'ready' ? '곧 입력을 받습니다' : '마감되었습니다';
        el.innerHTML = head + `<p><span class="phase-tag">${msg}</span></p><p class="p-sub" id="team-val"></p>`;
        drawTeamValue(s, ctx);
        return;
      }

      el.innerHTML = head + `<p class="p-sub">조에서 한 명이 대표로 입력해 주세요. 여럿이 입력하면 마지막 값이 남아요.</p>
        <div class="price-input"><input id="pv" inputmode="numeric" autocomplete="off" placeholder="가격 입력"><span>원</span></div>
        <button class="primary" id="psend" style="width:100%;margin-top:12px">우리 조 답 제출</button>
        <p class="p-sub" id="team-val" style="margin-top:12px"></p><div id="toast" class="hidden"></div>`;
      drawTeamValue(s, ctx);
      const input = el.querySelector('#pv');
      // 숫자만 남기고 세 자리마다 쉼표
      input.addEventListener('input', () => {
        const digits = input.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 9);
        input.value = digits ? Number(digits).toLocaleString('ko-KR') : '';
      });
      let lastSent = null;
      el.querySelector('#psend').addEventListener('click', () => {
        const v = Number(input.value.replace(/\D/g, ''));
        if (!v) return;
        lastSent = v;
        ctx.submit(v);
        document.getElementById('team-val').innerHTML = `우리 조 제출값: <b>${won(v)}</b> (반영 중)`;
      });
      // 입력만 하고 «제출» 을 안 누른 값은 마감 순간 자동 제출
      ctx.onClose(() => {
        const v = Number(input.value.replace(/\D/g, ''));
        if (v && v !== lastSent) ctx.submit(v);
      });
    }
  };

  // ── 관리자 화면 ──────────────────────────────────────────
  window.AdminGames.game_price = {
    computeResult(s, agg, { config }) {
      return Object.assign(Scoring.scoreGame('game_price', agg.responses, config.scoring), { answer: agg.answer });
    },
    draw(s, agg, { games, esc, config }) {
      const q = games.price[s.step];
      // 조마다 마지막 제출
      const last = {};
      agg.responses.forEach(r => { if (!last[r.team] || r.ts >= last[r.team].ts) last[r.team] = r; });
      let html = `<div class="panel"><h2>가격 맞히기 ${s.step + 1} · ${esc(q.name)}${agg.answer !== undefined ? ` · 정답 ${won(agg.answer)}` : ''}</h2><div class="dev-grid">`;
      for (let t = 1; t <= config.teamCount; t++) {
        html += `<div>${t}조<b style="font-size:20px">${last[t] ? won(last[t].value) : '-'}</b></div>`;
      }
      return html + '</div></div>';
    }
  };
})();
