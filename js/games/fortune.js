// 운세 · 짝꿍 찾기 (설계 문서 7-2, 2026-12-14 두 단계로)
// 문제 0: 운세 뽑기. 서버 draw 가 아직 안 뽑힌 문구를 골라 준다(사람마다 다른 카드). 같은 기기는 늘 처음 문구. 자동 마감 없음.
//         서버 호출이 실패하면 기기에서 전체 문구 중 하나를 뽑는다(중복 허용).
// 문제 1: 긴급 미션. 관리자가 접속 중인 사람끼리 짝을 지어 payload.pairs[기기] = { p: 상대 기기, f: 상대 운세 번호, h: 상대 이름 해시 }.
//         짝꿍 카드(상대 운세)를 보고 그 주인을 찾아 이름을 적는다. nameHash 로 바로 확인, 오타 대비 세 번까지.
//         맞으면 시작부터 걸린 초(0.1초)와 이름을 제출. 마감까지 못 찾으면 이름 없이 제출(팀 성공률의 분모).
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};
  const TRIES = 3;

  let fortunes = null;
  const loadFortunes = () => fortunes
    ? Promise.resolve(fortunes)
    : fetch('data/fortunes.json', { cache: 'no-cache' }).then(r => r.json()).then(x => (fortunes = x));
  loadFortunes().catch(() => {}); // 미리 받아 둔다 (카운트다운 화면에서 짝꿍 카드를 바로 그리려고)

  // 타로 카드(js/tarot.js)로 보여 준다. 먼저 SVG 를 바로 그리고, PNG 로 바꿔 «저장» · 길게 눌러 저장이 되게 한다
  function showCard(el, f, ctx, myRender, animate) {
    const card = Tarot.front(f);
    el.innerHTML = `<p class="p-title">2027년 나의 운세</p>
      <div class="f-tarot${animate ? ' f-reveal' : ''}">${card.svg.replace('<svg ', '<svg class="f-svg" ')}</div>
      <div class="mission-note">🚨 곧 긴급 미션이 시작돼요. 이 카드를 잘 기억해 두세요!</div>
      <a class="f-save hidden" download="2027-운세카드.png">📥 카드 이미지 저장</a>
      <p class="p-sub f-save-tip hidden" style="text-align:center">저장이 안 되면 카드를 길게 눌러 «사진에 저장» 을 고르세요</p>`;
    Tarot.toPng(card, 2).then(png => {
      if (myRender !== ctx.renderSeq) return;
      const box = el.querySelector('.f-tarot');
      if (!box) return;
      box.innerHTML = `<img class="f-img" src="${png}" alt="${ctx.esc(f.title)} 운세 카드">`;
      const a = el.querySelector('.f-save');
      a.href = png;
      a.classList.remove('hidden');
      el.querySelector('.f-save-tip').classList.remove('hidden');
    }).catch(() => { /* PNG 변환이 안 되는 브라우저는 SVG 카드만 보임 */ });
  }

  // 짝꿍 카드: 작은 타로 그림 + «제목» + 상징 이름 + 행운의 색
  function partnerCard(f, esc) {
    if (!f) return '<div class="pair-card"><p class="p-sub">카드를 불러오는 중…</p></div>';
    const a = Tarot.ARCANA[f.arcana] || {};
    return `<div class="pair-card"><div class="pair-svg">${Tarot.front(f).svg}</div>
      <div class="pair-info"><p class="pair-title">«${esc(f.title)}»</p><p class="pair-arc">${esc(a.ko || '')}</p>
      <p class="pair-color"><i style="background:${esc(f.colorHex || '#ccc')}"></i>행운의 색 ${esc(f.color || '')}</p></div></div>`;
  }
  // 미션 안내 + 짝꿍 카드 (카운트다운 화면 · 응답 화면 공통)
  function missionHtml(s, ctx, list) {
    const pair = s.payload && s.payload.pairs && s.payload.pairs[ctx.device];
    if (!pair) return '<p class="mission-title">🚨 긴급 미션 · 짝꿍을 찾아라!</p><p class="p-sub">이번 미션에는 짝이 없어요 (운세를 늦게 뽑았거나 접속이 끊겼어요). 친구들을 응원해 주세요!</p>';
    const f = list && list.find(x => x.id === pair.f);
    const mineId = ctx.Api.store.get('fortune_id');
    const mine = list && list.find(x => x.id === mineId);
    // 홀수면 세 명이 A→B→C→A 로 묶인다. 내 짝꿍이 찾는 사람이 나일 때만 «짝꿍도 나를»
    const back = s.payload.pairs[pair.p];
    const who = back && back.p === ctx.device ? '짝꿍도 나를 찾고 있어요' : '세 명이 한 묶음이에요 · 다른 한 사람이 나를 찾고 있어요';
    return `<p class="mission-title">🚨 긴급 미션 · 나와 결이 잘 맞는 짝꿍을 찾아라!</p>
      <p class="p-sub">아래 카드를 뽑은 사람이 내 짝꿍이에요</p>${partnerCard(f, ctx.esc)}
      <p class="p-sub" style="text-align:center">${who} · 내 카드 ${mine ? `«${ctx.esc(mine.title)}»` : ''}</p>`;
  }

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.fortune = {
    // 카운트다운 화면에 넣을 것 (문제 1 만): 미션 안내 + 짝꿍 카드. 운세 목록이 아직이면 받은 뒤 채운다
    countdownInfo(s, ctx) {
      if (s.step !== 1) return '';
      if (fortunes) return missionHtml(s, ctx, fortunes);
      const seq = ctx.renderSeq;
      loadFortunes().then(list => {
        const box = document.querySelector('.cd-info');
        if (box && seq === ctx.renderSeq) box.innerHTML = missionHtml(s, ctx, list);
      }).catch(() => {});
      return missionHtml(s, ctx, null);
    },
    async render(el, s, ctx) {
      // 기다리는 사이 다른 화면으로 넘어갔으면 그리지 않는다 (ctx.renderSeq 는 모든 프로그램 공통 화면 번호)
      const myRender = ctx.renderSeq;
      // 운세 목록을 못 받으면 카운트다운 화면에 멈추지 않게 다시 불러오기 버튼을 보인다
      let list;
      try {
        list = await loadFortunes();
      } catch (e) {
        if (myRender !== ctx.renderSeq) return;
        el.innerHTML = '<p class="p-big">카드를 불러오지 못했어요</p><button class="primary submit-btn" id="f-reload">다시 불러오기</button>';
        el.querySelector('#f-reload').addEventListener('click', () => location.reload());
        return;
      }
      if (myRender !== ctx.renderSeq) return;
      if (s.step === 1) return renderMission(el, s, ctx, list, myRender);
      const saved = ctx.Api.store.get('fortune_id');
      const f = list.find(x => x.id === saved);

      // 이미 뽑았으면 언제 다시 들어와도 같은 카드
      if (f) {
        showCard(el, f, ctx, myRender, false);
        return;
      }
      if (s.phase !== 'open') {
        const msg = s.phase === 'ready' ? '곧 운세 뽑기가 시작됩니다' : '운세 뽑기가 끝났습니다';
        el.innerHTML = `<p class="p-title">운세 뽑기</p><p class="p-big">${msg}</p>`;
        return;
      }

      el.innerHTML = `<p class="p-title">운세 뽑기</p><p class="p-sub">2027년을 비춰 줄 타로 카드를 한 장 뽑아 보세요.</p>
        <div class="f-flip"><div class="f-back">${Tarot.back()}</div></div>
        <button class="primary" id="f-draw" style="width:100%;margin-top:20px">운세 뽑기</button>`;

      el.querySelector('#f-draw').addEventListener('click', async e => {
        e.target.disabled = true;
        e.target.textContent = '뽑는 중…';
        el.querySelector('.f-flip').classList.add('spin');
        // 서버 뽑기와 연출(1.5초)을 함께 기다린다
        const wait = new Promise(r => setTimeout(r, 1500));
        const localPick = () => list[Math.floor(Math.random() * list.length)].id;
        let id = await ctx.Api.draw().then(res => res && res.fortune_id, () => null);
        // 서버 실패 · 거절(마감 등) · 모르는 번호면 기기에서 뽑기 (중복 허용)
        if (!list.find(x => x.id === id)) id = localPick();
        await wait;
        ctx.Api.store.set('fortune_id', id);
        if (myRender !== ctx.renderSeq) return; // 그사이 다른 화면으로 넘어갔으면 카드만 기억하고 그리지 않음
        showCard(el, list.find(x => x.id === id), ctx, myRender, true);
      });
    }
  };

  // ── 긴급 미션 (문제 1) ───────────────────────────────────────
  function renderMission(el, s, ctx, list) {
    const key = 'match_1';
    const saved = ctx.Api.store.get(key) || { tries: 0 }; // { tries, done, found, sec, name }
    const pair = s.payload && s.payload.pairs && s.payload.pairs[ctx.device];
    const title = '<p class="p-title">🚨 긴급 미션 · 짝꿍 찾기</p>';
    const myResult = () => saved.found ? `<div class="best-banner">✅ ${saved.sec}초 만에 «${ctx.esc(saved.name)}» 님을 찾았어요!</div>`
      : (saved.done ? '<div class="toast bad">아쉽게도 짝꿍을 못 찾았어요</div>' : '');

    if (s.phase === 'result') {
      const r = s.payload.result || {};
      const head = typeof r.found === 'number' ? `<p class="p-big">${r.of}명 중 ${r.found}명 성공!</p>` : '';
      el.innerHTML = title + head + (pair ? (myResult() || '<p class="p-sub">답을 내지 않았어요</p>') : '') +
        ctx.resultTable(r, '%', { peopleFirst: true });
      return;
    }
    if (s.phase === 'ready') { el.innerHTML = title + '<p class="p-big">곧 미션이 시작돼요</p>'; return; }
    if (s.phase === 'closed') {
      el.innerHTML = title + '<p class="p-big">미션 종료!</p>' + (pair ? (myResult() || '<p class="p-sub" style="text-align:center">짝꿍을 못 찾았어요</p>') : '');
      return;
    }
    // 응답 중
    if (!pair) { el.innerHTML = missionHtml(s, ctx, list); return; }
    if (saved.done) { el.innerHTML = title + myResult() + '<p class="p-sub" style="text-align:center">결과는 미션이 끝나면 다 같이 공개해요</p>'; return; }

    const startAt = (s.payload && s.payload.startAt) || ctx.serverNow();
    const secNow = () => Math.round(Math.max(0, ctx.serverNow() - startAt) / 100) / 10;
    el.innerHTML = missionHtml(s, ctx, list) +
      `<div class="nick-row"><input id="pair-in" maxlength="20" autocomplete="off" placeholder="짝꿍 이름"></div>
       <button class="primary submit-btn" id="pair-ok" style="margin-top:10px">확인</button>
       <p class="p-sub" id="pair-msg" style="text-align:center">남은 기회 ${TRIES - saved.tries}번</p><div id="toast" class="hidden"></div>`;
    const input = el.querySelector('#pair-in');
    const msg = el.querySelector('#pair-msg');
    const finish = (found, name) => {
      saved.done = true;
      saved.found = found;
      saved.sec = secNow();
      saved.name = name;
      ctx.Api.store.set(key, saved);
      ctx.submit(saved.sec, { name: found ? name : '' });
      const strip = document.getElementById('phase-strip');
      if (strip) strip.textContent = '✅ 미션 완료 · 결과를 기다려 주세요';
      el.innerHTML = title + myResult() + '<p class="p-sub" style="text-align:center">결과는 미션이 끝나면 다 같이 공개해요</p><div id="toast" class="hidden"></div>';
    };
    el.querySelector('#pair-ok').addEventListener('click', () => {
      const name = Array.from(input.value.trim()).slice(0, 20).join('');
      if (!name || saved.done) return;
      if (Scoring.nameHash(name) === pair.h) return finish(true, name);
      saved.tries++;
      ctx.Api.store.set(key, saved);
      if (saved.tries >= TRIES) return finish(false, name);
      msg.innerHTML = `«${ctx.esc(name)}» 님은 짝꿍이 아니에요 · 남은 기회 <b>${TRIES - saved.tries}</b>번`;
      input.value = '';
      input.focus();
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') el.querySelector('#pair-ok').click(); });
    // 마감: 이름을 맞게 적어 두고 «확인» 을 못 눌렀으면 찾은 것으로, 아니면 이름 없이 제출 (팀 성공률의 분모)
    ctx.onClose(() => {
      if (saved.done) return;
      const name = Array.from(input.value.trim()).slice(0, 20).join('');
      if (name && Scoring.nameHash(name) === pair.h) return finish(true, name);
      finish(false, '');
    });
  }

  // ── 관리자 화면 ──────────────────────────────────────────
  window.AdminGames.fortune = {
    computeResult(s, agg, { config }) {
      if (s.step !== 1) return {};
      const found = agg.responses.filter(r => r.correct).length;
      const pairs = (s.payload && s.payload.pairs) || {};
      const of = Object.keys(pairs).length;
      // 짝은 있는데 응답이 없는 기기(화면이 꺼짐 등)도 못 찾은 것으로 팀 성공률에 넣는다 (pairs[기기].t = 내 팀)
      const answered = {};
      agg.responses.forEach(r => { answered[r.device] = true; });
      const missing = Object.keys(pairs).filter(d => !answered[d] && pairs[d].t !== undefined)
        .map(d => ({ device: d, team: pairs[d].t, value: null, correct: false, extra: {} }));
      return Object.assign(Scoring.scoreGame('match', agg.responses.concat(missing), config.scoring), { found, of });
    },
    draw(s, agg) {
      if (s.step !== 1) return `<div class="panel"><h2>운세 뽑기</h2><p class="now">${agg.drawCount || 0}대 뽑음</p><p class="now-sub">대부분 뽑았으면 «🚨 긴급 미션 시작»</p></div>`;
      const m = Object.keys((s.payload && s.payload.pairs) || {}).length;
      const found = agg.responses.filter(r => r.correct).length;
      return `<div class="panel"><h2>🚨 긴급 미션 · 짝꿍 찾기</h2><p class="now">짝꿍 찾음 ${found} / 미션 ${m}명</p>
        <p class="now-sub">못 찾고 끝낸 사람 ${agg.responses.length - found}명</p></div>`;
    }
  };
})();
