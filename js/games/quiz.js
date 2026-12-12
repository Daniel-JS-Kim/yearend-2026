// 객관식 퀴즈 (설계 문서 7-8)
// 제한 시간은 그 휴대폰에 응답 화면이 처음 뜬 때부터 기기에서 잰다. 시간이 지나면 버튼을 잠근다.
// 한 번 고르면 바꿀 수 없다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};
  const LABEL = ['A', 'B', 'C', 'D'];
  let timer = null;

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.game_quiz = {
    render(el, s, ctx) {
      clearInterval(timer);
      const q = ctx.games.quiz[s.step];
      const key = `quiz_${s.step}`;
      const saved = ctx.Api.store.get(key) || {};  // { start, choice }
      const head = `<p class="p-sub">문제 ${s.step + 1} / ${ctx.games.quiz.length}</p><p class="p-title">${ctx.esc(q.q)}</p>`;
      const optHtml = (dis, mark) => '<div class="opt-list">' + q.options.map((o, i) =>
        `<button data-i="${i}" class="${mark(i)}" ${dis ? 'disabled' : ''}>${LABEL[i]}. ${ctx.esc(o)}</button>`).join('') + '</div>';

      // 결과: 정답 · 내 답 O/X · 조 순위
      if (s.phase === 'result') {
        const r = s.payload.result || {};
        const ans = r.answer;
        const mark = i => (i === ans ? 'opt-correct' : (i === saved.choice ? 'opt-wrong' : ''));
        let ox = '<p class="p-sub">응답하지 않았습니다</p>';
        if (saved.choice !== undefined) ox = saved.choice === ans ? '<div class="best-banner">⭕ 정답!</div>' : '<div class="toast bad">❌ 오답</div>';
        el.innerHTML = head + optHtml(true, mark) + ox + ctx.resultTable(r, '%');
        return;
      }
      // 문제만 보기 · 마감
      if (s.phase !== 'open') {
        const msg = s.phase === 'ready' ? '곧 응답을 받습니다' : '마감되었습니다';
        el.innerHTML = head + `<p><span class="phase-tag">${msg}</span></p>` + optHtml(true, i => (i === saved.choice ? 'primary' : ''));
        return;
      }

      // 응답 중: 처음 본 시각을 기기에 저장 (새로고침해도 시간이 다시 시작되지 않게)
      if (!saved.start) { saved.start = Date.now(); ctx.Api.store.set(key, saved); }
      const limit = (q.limitSec || 20) * 1000;
      el.innerHTML = head + '<div class="timebar"><div id="tb"></div></div><p class="p-sub" id="left"></p>' +
        optHtml(false, () => '') + '<div id="toast" class="hidden"></div>';

      // 보기를 고른 뒤 «제출하기» 로 보낸다. 한 번 제출하면 바꿀 수 없다
      const form = ctx.choiceForm(el, {
        buttons: el.querySelectorAll('[data-i]'),
        submitted: saved.choice,
        allowChange: false,
        label: v => `${LABEL[v]}. ${q.options[v]}`,
        onSubmit: v => {
          saved.choice = Number(v);
          ctx.Api.store.set(key, saved);
          ctx.submit(saved.choice, { choice: saved.choice, ms: Date.now() - saved.start });
        }
      });
      const tick = () => {
        // 다른 화면으로 넘어갔으면 멈춘다
        if (!el.querySelector('#tb')) { clearInterval(timer); return; }
        const left = Math.max(0, limit - (Date.now() - saved.start));
        el.querySelector('#tb').style.width = (left / limit * 100) + '%';
        if (form.submitted !== undefined) { el.querySelector('#left').textContent = '제출 완료'; return; }
        if (left <= 0) {
          clearInterval(timer);
          el.querySelector('#left').textContent = '시간이 끝났습니다';
          // 고르기만 하고 제출 안 한 답은 시간이 끝나는 순간 자동으로 제출한다
          const auto = form.flush();
          return form.lock(auto ? `시간이 끝나 고른 답(${LABEL[form.submitted]})을 자동으로 제출했어요` : (form.submitted !== undefined ? '' : '시간 안에 답을 고르지 않았어요'));
        }
        el.querySelector('#left').textContent = `남은 시간 ${Math.ceil(left / 1000)}초`;
      };
      tick();
      timer = setInterval(tick, 200);
    }
  };

  // ── 관리자 화면 ──────────────────────────────────────────
  window.AdminGames.game_quiz = {
    // 마감 버튼 잠금: 응답 연 뒤 제한 시간 + 5초
    closeLockUntil(s, { games }) {
      const q = games.quiz[s.step];
      // 카운트다운이 있으면 시작 시각(startAt)부터 센다
      return ((s.payload && s.payload.startAt) || s.phaseAt) + ((q && q.limitSec) || 20) * 1000 + 5000;
    },
    computeResult(s, agg, { config }) {
      return Object.assign(Scoring.scoreGame('game_quiz', agg.responses, config.scoring), { answer: agg.answer });
    },
    draw(s, agg, { games, esc }) {
      const q = games.quiz[s.step];
      const cnt = [0, 0, 0, 0];
      agg.responses.forEach(r => { cnt[r.extra.choice] = (cnt[r.extra.choice] || 0) + 1; });
      return `<div class="panel"><h2>문제 ${s.step + 1}</h2><p style="font-size:22px;font-weight:700;margin:0 0 8px">${esc(q.q)}</p>` +
        '<table class="agg-table">' + q.options.map((o, i) =>
          `<tr><td>${LABEL[i]}. ${esc(o)}${i === agg.answer ? ' ✅' : ''}</td><td style="text-align:right">${cnt[i]}명</td></tr>`).join('') +
        '</table></div>';
    }
  };
})();
