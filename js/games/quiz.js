// 객관식 퀴즈 (설계 문서 7-8)
// 제한 시간 없음. 진행자가 마감할 때까지 받고, 정답자를 빨리 제출한 순으로 보여 준다.
// 걸린 시간은 다 같이 시작한 시각(startAt, 서버 시계)부터 «제출하기» 까지. 한 번 제출하면 바꿀 수 없다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};
  const LABEL = ['A', 'B', 'C', 'D'];

  // ── 문제판 (2026-12-24): 순서대로 진행하지 않고, 카테고리별 칸에서 진행자가 문제를 골라 연다 ──
  // 카테고리는 games.json 의 quiz[].cat. 같은 카테고리끼리 한 줄(열)로 모은다
  function cats(list) {
    const out = [];
    list.forEach((q, i) => {
      const name = q.cat || '문제';
      let g = out.find(x => x.name === name);
      if (!g) { g = { name, items: [] }; out.push(g); }
      g.items.push(i);
    });
    return out;
  }
  // cur: 지금 고른 문제 번호, done: 결과까지 끝난 문제 번호 Set, opts: { admin: 칸을 버튼으로, big: 발표 화면, disabled }
  function boardHtml(list, cur, done, esc, opts) {
    opts = opts || {};
    return `<div class="qb${opts.big ? ' big' : ''}">` + cats(list).map(c => `<div class="qb-col"><p class="qb-cat">${esc(c.name)}</p>` +
      c.items.map((i, k) => {
        const cls = ['qb-cell', i === cur ? 'now' : '', done.has(i) ? 'done' : ''].filter(Boolean).join(' ');
        const label = done.has(i) ? `✓ ${k + 1}` : `${k + 1}`;
        return opts.admin ? `<button class="${cls}" data-qs="${i}"${opts.disabled ? ' disabled' : ''}>${label}</button>` : `<div class="${cls}">${label}</div>`;
      }).join('') + '</div>').join('') + '</div>';
  }
  // 밸런스 게임 (2026-12-25): 문제마다 카드 한 장, 앞면에는 주제 단어(cat)만 크게
  function cardsHtml(list, cur, done, esc, opts) {
    opts = opts || {};
    return `<div class="qc${opts.big ? ' big' : ''}">` + list.map((q, i) => {
      const cls = ['qb-cell', i === cur ? 'now' : '', done.has(i) ? 'done' : ''].filter(Boolean).join(' ');
      return `<button class="${cls}" data-qs="${i}"${opts.disabled ? ' disabled' : ''}>${esc(q.cat || i + 1)}</button>`;
    }).join('') + '</div>';
  }
  window.QuizBoard = { cats, html: boardHtml, cards: cardsHtml, cat: (list, i) => (list[i] && list[i].cat) || '' };

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.game_quiz = {
    render(el, s, ctx) {
      const q = ctx.games.quiz[s.step];
      const key = `quiz_${s.step}`;
      const saved = ctx.Api.store.get(key) || {};  // { start, choice }
      const head = `<p class="p-sub">${ctx.esc(q.cat || `문제 ${s.step + 1}`)}</p><p class="p-title">${ctx.esc(q.q)}</p>` +
        (q.hint ? `<p class="q-hint">${ctx.esc(q.hint)}</p>` : '');
      const optHtml = (dis, mark) => '<div class="opt-list">' + q.options.map((o, i) =>
        `<button data-i="${i}" class="${mark(i)}" ${dis ? 'disabled' : ''}>${LABEL[i]}. ${ctx.esc(o)}</button>`).join('') + '</div>';

      // 결과: 정답 · 내 답 O/X · 조 순위
      if (s.phase === 'result') {
        const r = s.payload.result || {};
        const ans = r.answer;
        const mark = i => (i === ans ? 'opt-correct' : (i === saved.choice ? 'opt-wrong' : ''));
        let ox = '<p class="p-sub">응답하지 않았습니다</p>';
        if (saved.choice !== undefined) {
          const me = r.people && r.people.rankOf && r.people.rankOf[ctx.device];
          ox = saved.choice === ans
            ? `<div class="best-banner">⭕ 정답!${me ? ` ${ctx.esc(me.record)}초 · 정답자 중 ${me.rank}위 / ${r.people.total}명` : ''}</div>`
            : '<div class="toast bad">❌ 오답</div>';
        }
        // 정답자 빠른 순을 먼저, 팀별 정답률은 그 아래
        el.innerHTML = head + optHtml(true, mark) + ox + ctx.resultTable(r, '%', { peopleFirst: true });
        return;
      }
      // 문제 표시 단계: 내용은 숨긴다 (카운트다운 뒤 다 같이 공개, 2026-12-14)
      if (s.phase === 'ready') {
        el.innerHTML = `<p class="p-sub" style="text-align:center">${ctx.esc(q.cat || '')}</p><p class="p-big">곧 문제가 나와요</p>`;
        return;
      }
      // 마감
      if (s.phase !== 'open') {
        el.innerHTML = head + '<p><span class="phase-tag">마감되었습니다</span></p>' + optHtml(true, i => (i === saved.choice ? 'primary' : ''));
        return;
      }

      // 응답 중: 처음 본 시각을 기기에 저장 (카운트다운 시각이 없을 때만 씀. 새로고침해도 다시 시작되지 않게)
      if (!saved.start) { saved.start = Date.now(); ctx.Api.store.set(key, saved); }
      const startAt = s.payload && s.payload.startAt;
      const elapsed = () => Math.max(0, startAt ? ctx.serverNow() - startAt : Date.now() - saved.start);
      el.innerHTML = head + '<p class="p-sub" id="left">⚡ 정답을 빨리 낼수록 순위가 높아요</p>' +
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
          ctx.submit(saved.choice, { choice: saved.choice, ms: Math.round(elapsed()) });
          const left = el.querySelector('#left');
          if (left) left.textContent = '제출 완료! 결과 발표 때 순위를 알려 드려요';
        }
      });
      if (form.submitted !== undefined) el.querySelector('#left').textContent = '제출 완료! 결과 발표 때 순위를 알려 드려요';
      // 마감 순간 고르기만 한 답은 공통 처리(choiceForm)가 자동 제출한다
    }
  };

  // ── 관리자 화면 ──────────────────────────────────────────
  window.AdminGames.game_quiz = {
    // 마감 버튼 잠금: 시작 뒤 3초 (제한 시간이 없어서 진행자가 응답 막대를 보고 마감)
    closeLockUntil(s) {
      // 카운트다운이 있으면 시작 시각(startAt)부터 센다
      return ((s.payload && s.payload.startAt) || s.phaseAt) + 3000;
    },
    computeResult(s, agg, { config }) {
      return Object.assign(Scoring.scoreGame('game_quiz', agg.responses, config.scoring), { answer: agg.answer });
    },
    draw(s, agg, { games, esc }) {
      const q = games.quiz[s.step];
      const cnt = [0, 0, 0, 0];
      agg.responses.forEach(r => { cnt[r.extra.choice] = (cnt[r.extra.choice] || 0) + 1; });
      return `<div class="panel"><h2>${esc(q.cat || '')} · 문제 ${s.step + 1}</h2><p style="font-size:22px;font-weight:700;margin:0 0 8px">${esc(q.q)}</p>` +
        (q.hint ? `<p class="q-hint">${esc(q.hint)}</p>` : '') +
        '<table class="agg-table">' + q.options.map((o, i) =>
          `<tr><td>${LABEL[i]}. ${esc(o)}${i === agg.answer ? ' ✅' : ''}</td><td style="text-align:right">${cnt[i]}명</td></tr>`).join('') +
        '</table></div>';
    }
  };
})();
