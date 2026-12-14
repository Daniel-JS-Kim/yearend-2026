// 가격 맞히기 (설계 문서 7-7)
// 장바구니에 담긴 제품들의 정가 합계를 사람마다 맞힌다 (2026-12-12 부터 조 대표 입력 대신 전원 참여).
// 한 번 제출하면 끝(2026-12-14). 정답과의 차이가 작은 순으로 개인 순위, 팀은 평균 차이.
// 정답(제품별 정가)은 서버에만 있고, 결과 공개 때 payload.result.answer · answerItems 로 내려온다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};
  const won = n => Number(n).toLocaleString('ko-KR') + '원';

  // 장바구니 제품 목록. prices 가 있으면 제품마다 정가를 같이 보인다 (결과 공개 때)
  function basket(q, esc, prices) {
    return '<div class="basket">' + (q.items || []).map((it, i) =>
      `<div class="basket-item">${it.img ? `<img src="${esc(it.img)}" alt="">` : '<div class="basket-ph">🛍️</div>'}
        <p class="basket-brand">${esc(it.brand || '')}</p><p class="basket-name">${esc(it.name)}</p>
        ${prices && prices[i] !== undefined ? `<p class="basket-price">${won(prices[i])}</p>` : ''}</div>`).join('') + '</div>';
  }
  window.PriceBasket = { basket, won };

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.game_price = {
    render(el, s, ctx) {
      const q = ctx.games.price[s.step];
      const key = `price_${s.step}`;
      const saved = ctx.Api.store.get(key) || {};  // { value } 내가 마지막으로 낸 답
      const head = (prices) => `<p class="p-sub">문제 ${s.step + 1} / ${ctx.games.price.length} · ${ctx.esc(q.name || '')}</p>
        <p class="p-title">이 장바구니의 <b>정가 합계</b>는?</p>` + basket(q, ctx.esc, prices);

      if (s.phase === 'result') {
        const r = s.payload.result || {};
        let mine = '<p class="p-sub" style="text-align:center">답을 내지 않았어요</p>';
        if (saved.value) {
          const me = r.people && r.people.rankOf && r.people.rankOf[ctx.device];
          mine = `<div class="best-banner">내 답 ${won(saved.value)}` +
            (r.answer !== undefined ? ` · ${Math.abs(saved.value - r.answer) === 0 ? '딱 맞혔어요! 🎯' : won(Math.abs(saved.value - r.answer)) + ' 차이'}` : '') +
            (me ? `<br>${me.rank}위 / ${r.people.total}명` : '') + '</div>';
        }
        el.innerHTML = head(r.answerItems) +
          (r.answer !== undefined ? `<div class="price-total">정가 합계 <b>${won(r.answer)}</b></div>` : '') +
          mine + '<p class="p-sub">팀 기록 = 팀원 답의 평균 차이, 작을수록 좋음</p>' + ctx.resultTable(r, '원 차이', { peopleFirst: true });
        return;
      }
      // 문제 표시 단계: 장바구니는 숨긴다 (카운트다운 뒤 다 같이 공개)
      if (s.phase === 'ready') {
        el.innerHTML = `<p class="p-sub">문제 ${s.step + 1} / ${ctx.games.price.length}</p><p class="p-big">곧 문제가 나와요</p>`;
        return;
      }
      if (s.phase !== 'open') {
        el.innerHTML = head() + '<p><span class="phase-tag">마감되었습니다</span></p>' +
          (saved.value ? `<p class="p-sub">내 답: <b>${won(saved.value)}</b></p>` : '');
        return;
      }

      el.innerHTML = head() + `<p class="p-sub">한 사람씩 답해요. <b>한 번 제출하면 바꿀 수 없어요.</b></p>
        <div class="price-input"><input id="pv" inputmode="numeric" autocomplete="off" placeholder="합계 입력"><span>원</span></div>
        <button class="primary" id="psend" style="width:100%;margin-top:12px">제출하기</button>
        <p class="p-sub" id="my-val" style="margin-top:12px"></p><div id="toast" class="hidden"></div>`;
      const input = el.querySelector('#pv');
      const btn = el.querySelector('#psend');
      const myVal = el.querySelector('#my-val');
      // 제출하면 입력 칸 · 버튼을 잠근다 (기회는 한 번)
      const lock = () => {
        input.disabled = true; btn.disabled = true; btn.textContent = '제출 완료 ✓';
        myVal.innerHTML = `내 답: <b>${won(saved.value)}</b> · 결과 발표 때 순위를 알려 드려요`;
      };
      if (saved.value) lock(); else myVal.textContent = '아직 제출하지 않았어요';
      // 숫자만 남기고 세 자리마다 쉼표
      input.addEventListener('input', () => {
        const digits = input.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 9);
        input.value = digits ? Number(digits).toLocaleString('ko-KR') : '';
      });
      const send = v => {
        saved.value = v;
        ctx.Api.store.set(key, saved);
        ctx.submit(v);
        lock();
      };
      btn.addEventListener('click', () => {
        const v = Number(input.value.replace(/\D/g, ''));
        if (!v || saved.value) return;
        send(v);
      });
      input.addEventListener('keydown', e => { if (e.key === 'Enter') btn.click(); });
      // 입력만 하고 «제출하기» 를 안 누른 값은 마감 순간 자동 제출 (아직 안 냈을 때만)
      ctx.onClose(() => {
        const v = Number(input.value.replace(/\D/g, ''));
        if (v && !saved.value) send(v);
      });
    }
  };

  // ── 관리자 화면 ──────────────────────────────────────────
  window.AdminGames.game_price = {
    computeResult(s, agg, { config }) {
      return Object.assign(Scoring.scoreGame('game_price', agg.responses, config.scoring),
        { answer: agg.answer, answerItems: agg.answerItems });
    },
    draw(s, agg, { games, esc, config }) {
      const q = games.price[s.step];
      // 진행자만 보는 화면: 제품별 정가 · 합계 · 지금까지 가장 가까운 사람
      let html = `<div class="panel"><h2>가격 맞히기 ${s.step + 1} · ${esc(q.name || '')}${agg.answer !== undefined ? ` · 정답 ${won(agg.answer)}` : ''}</h2>` +
        basket(q, esc, agg.answerItems);
      const vals = agg.responses.map(r => r.value).filter(v => typeof v === 'number');
      if (vals.length) {
        const avg = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
        html += `<p style="margin:10px 0 0">제출 <b>${vals.length}명</b> · 평균 답 ${won(avg)}</p>`;
      }
      const near = agg.responses.filter(r => typeof r.error === 'number').sort((a, b) => a.error - b.error).slice(0, 3);
      if (near.length) {
        html += '<p style="margin:4px 0 0">지금 가장 가까운: ' + near.map(r => `${esc(r.nick || '?')}(${esc(Scoring.teamName(config, r.team))}) ${won(r.value)}`).join(' · ') + '</p>';
      }
      return html + '</div>';
    }
  };
})();
