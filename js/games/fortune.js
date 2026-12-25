// AI 궁합 (2026-12-25, 운세 카드 뽑기 · 짝꿍 찾기를 대신함)
// 입장할 때 받은 생년월일 · MBTI 로 진행자 화면이 궁합을 계산해(Scoring.coupleMatch) 상태로 보낸다. 생년월일 · MBTI 자체는 보내지 않는다.
//   문제 표시(ready): 생년월일을 안 적은 사람은 여기서 적을 수 있다
//   열기(open): payload.match[기기] = { n: 이름, t: 테이블, s: 점수, w: 이유 } → 휴대폰에 내 운세 + 가장 잘 맞는 사람
//   결과(result): payload.couples = 지금까지 공개한 환상의 짝꿍 (3위 → 2위 → 1위 순서로 하나씩)
//                payload.boss = 마지막으로 공개하는 담당님의 짝꿍 { a, b, s, w }, payload.total = 전체 공개 횟수
(function () {
  window.Games = window.Games || {};

  let fortunes = null;
  const loadFortunes = () => fortunes
    ? Promise.resolve(fortunes)
    : fetch('data/fortunes.json', { cache: 'no-cache' }).then(r => r.json()).then(x => (fortunes = x));
  loadFortunes().catch(() => {}); // 미리 받아 둔다

  // MBTI 고르기: E/I · N/S · F/T · P/J 를 하나씩. 다시 누르면 취소. value: 네 글자, 하나도 안 고르면 '', 덜 고르면 null
  const PAIRS = [['E', '외향', 'I', '내향'], ['N', '직관', 'S', '감각'], ['F', '감정', 'T', '사고'], ['P', '인식', 'J', '판단']];
  window.MbtiPick = {
    html: v => `<div class="mbti">` + PAIRS.map((p, i) => `<div class="mbti-row">${[0, 2].map(k =>
      `<button type="button" data-m="${p[k]}" class="${(v || '')[i] === p[k] ? 'on' : ''}"><b>${p[k]}</b>${p[k + 1]}</button>`).join('')}</div>`).join('') + '</div><p class="p-sub" id="mbti-msg"></p>',
    value(root) {
      const t = Array.from(root.querySelectorAll('.mbti-row')).map(r => { const b = r.querySelector('.on'); return b ? b.dataset.m : ''; }).join('');
      return t.length === 4 ? t : (t ? null : '');
    },
    bind(root, onChange) {
      root.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => {
        const was = b.classList.contains('on');
        b.parentElement.querySelectorAll('button').forEach(x => x.classList.remove('on'));
        if (!was) b.classList.add('on');
        const v = MbtiPick.value(root);
        root.querySelector('#mbti-msg').textContent = v === null ? '네 줄을 모두 골라 주세요. 빼려면 고른 것을 한 번 더 눌러요.' : (v ? `${v} ✓` : '');
        onChange();
      }));
    }
  };

  const heart = s => `<span class="cp-score">💘 ${s}%</span>`;

  // 환상의 짝꿍 (발표 화면 · 휴대폰 공통). 1위가 맨 위
  function couplesHtml(p, esc, tn, big) {
    const list = (p.couples || []).slice().sort((a, b) => a.rank - b.rank);
    return `<div class="cp-list${big ? ' big' : ''}">` + list.map(c =>
      `<div class="cp-card${c.rank === 1 ? ' first' : ''}"><p class="cp-rank">${c.rank === 1 ? '👑 환상의 짝꿍' : `${c.rank}위`}</p>
        <p class="cp-names"><b>${esc(c.a.n)}</b><i>♥</i><b>${esc(c.b.n)}</b></p>
        <p class="cp-why">${esc(tn(c.a.t))} · ${esc(tn(c.b.t))} ${heart(c.s)}</p><p class="cp-why">${esc(c.w)}</p></div>`).join('') + '</div>';
  }

  // 담당님의 짝꿍 (마지막 공개)
  function bossHtml(b, config, esc, tn, big) {
    return `<div class="cp-list${big ? ' big' : ''}"><div class="cp-card first"><p class="cp-rank">💫 ${esc(config.bossLabel || '담당님')}과 가장 잘 맞는 사람</p>
      <p class="cp-names"><b>${esc(b.a.n)}</b><i>♥</i><b>${esc(b.b.n)}</b></p><p class="cp-why">${esc(tn(b.b.t))} ${heart(b.s)}</p><p class="cp-why">${esc(b.w)}</p></div></div>`;
  }

  // 발표 화면
  function present(s, config, esc, tn, birthCount) {
    const p = s.payload || {};
    if (s.phase === 'ready') {
      return `<div class="st big"><p class="st-emoji">🔮</p><p class="st-title">AI 궁합</p>
        <p class="st-sub">2027년 내 운세, 그리고 나와 가장 잘 맞는 사람은?</p>
        <p class="st-sub">휴대폰에 생년월일과 MBTI를 적어 주세요 · 지금 <b>${birthCount}</b>명</p></div>`;
    }
    if (s.phase === 'result' && p.boss) return bossHtml(p.boss, config, esc, tn, true);
    if (s.phase === 'result' && (p.couples || []).length) return couplesHtml(p, esc, tn, true);
    return `<div class="st big"><p class="st-emoji">💘</p><p class="st-title">휴대폰을 확인하세요!</p>
      <p class="st-sub">나와 가장 잘 맞는 사람을 찾아 인사해 보세요</p><p class="st-sub">잠시 뒤 오늘의 환상의 짝꿍을 발표합니다</p></div>`;
  }
  window.CoupleView = { present };

  // ── 참석자 화면 ───────────────────────────────────────────
  function birthForm(el, ctx, late) {
    el.innerHTML = `<p class="p-title">🔮 AI 궁합</p><p class="p-sub">${late ? '지금 적으면 내 운세를 볼 수 있어요.' : '생년월일을 적으면 나와 가장 잘 맞는 사람을 찾아 드려요.'}</p>
      <div class="nick-row"><input id="fb-in" inputmode="numeric" maxlength="10" autocomplete="off" placeholder="예: 19900315"></div>
      <p class="p-sub" id="fb-msg" style="margin-top:6px">화면에 공개하지 않고, 행사가 끝나면 지워요.</p>
      <p class="nick-label">MBTI <span>(몰라도 괜찮아요)</span></p>${MbtiPick.html(ctx.mbti)}
      <button class="primary submit-btn" id="fb-ok" disabled>저장</button>`;
    const input = el.querySelector('#fb-in'), ok = el.querySelector('#fb-ok');
    const sync = () => { ok.disabled = !ctx.readBirth(input.value) || MbtiPick.value(el) === null; };
    input.addEventListener('input', sync);
    MbtiPick.bind(el, sync);
    ok.addEventListener('click', () => ctx.setBirth(ctx.readBirth(input.value), MbtiPick.value(el)));
  }

  window.Games.fortune = {
    async render(el, s, ctx) {
      const myRender = ctx.renderSeq;
      const p = s.payload || {};
      const top = (p.boss ? bossHtml(p.boss, ctx.config, ctx.esc, ctx.teamName, false) : '') + ((p.couples || []).length ? `<p class="howto-title">💘 오늘의 환상의 짝꿍</p>${couplesHtml(p, ctx.esc, ctx.teamName, false)}` : '');
      if (!ctx.birth) {
        birthForm(el, ctx, s.phase !== 'ready');
        if (top) el.insertAdjacentHTML('beforeend', `<div style="margin-top:20px">${top}</div>`);
        return;
      }
      if (s.phase === 'ready') {
        el.innerHTML = '<p class="p-title">🔮 AI 궁합</p><p class="p-big">곧 AI가 궁합을 봐 드려요</p><p class="p-sub" style="text-align:center">생년월일을 받았어요 ✓</p>';
        return;
      }
      const list = await loadFortunes();
      if (myRender !== ctx.renderSeq) return; // 기다리는 사이 다른 화면으로 넘어감
      // 같은 생년월일 · 이름이면 언제 봐도 같은 운세
      const f = list[parseInt(Scoring.nameHash(`${ctx.birth}|${ctx.nick}`), 16) % list.length];
      const info = Scoring.birthInfo(ctx.birth);
      const m = (p.match || {})[ctx.device];
      const esc = ctx.esc;
      el.innerHTML = top + (m ? `<div class="cp-mine"><p>나와 가장 잘 맞는 사람</p><b>${esc(m.n)}</b><p>${esc(ctx.teamName(m.t))} ${heart(m.s)}</p><p>${esc(m.w)}</p></div>`
        : '<p class="p-sub" style="text-align:center">생년월일을 늦게 적어 이번 궁합에는 빠졌어요</p>') +
        `<div class="f-card"><p class="p-sub">${esc(info.animalName)}띠 · ${esc(info.sign)}${ctx.mbti ? ` · ${esc(ctx.mbti)}` : ''} · 2027년 나의 운세</p><p class="f-title">${esc(f.title)}</p>
          <dl><dt>일</dt><dd>${esc(f.work)}</dd><dt>관계</dt><dd>${esc(f.relation)}</dd><dt>건강</dt><dd>${esc(f.health)}</dd><dt>돈</dt><dd>${esc(f.money)}</dd>
          <dt>행운</dt><dd>${esc(f.lucky)} · ${esc(f.color)}</dd></dl><p class="p-sub" style="margin:12px 0 0">“${esc(f.word)}”</p></div>
        <p class="p-sub" style="text-align:center;margin-top:10px">재미로 보는 궁합이에요 😊</p>`;
    }
  };
})();
