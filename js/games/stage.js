// 1부 화면 (2026-12-25): 오프닝 · 건배사 / 드레스코드 대결 / 식사
// 응답 없음. 식사 전에는 휴대폰을 쓰지 않으므로 발표 화면이 중심이고, 미리 들어온 휴대폰에는 같은 내용을 작게 보여 준다.
//   dress 문제 0: 모두 휴대폰으로 사진 올리기 + 테이블마다 1등 뽑기, 문제 1: 1등끼리 대결
//   payload.names = 테이블 1등 [{ t: 테이블 번호, n: 이름, p: 사진 번호 }]
//   dress 문제 1 결과: payload.winners = 1 · 2 · 3위 이름, payload.winPics = 사진 번호
//   사진은 진행자가 확인한 것만 큰 화면에 나온다. 발표 화면은 여덟 장씩 7초마다 넘어간다 (extra: { photos, qrSvg, now, zoom })
(function () {
  window.Games = window.Games || {};

  const PAGE = 8, PAGE_MS = 7000;
  const pic = (id, esc) => (id ? `<img src="${esc(Api.photoUrl(id))}" alt="" onerror="this.remove()">` : '');
  // 발표 화면: 왼쪽 QR, 오른쪽 사진들. 사진을 누르면 크게
  function gallery(s, config, esc, x) {
    const all = x.photos, z = all.find(f => f.id === x.zoom);
    if (z) return `<div class="sk-zoom" data-unzoom><img src="${esc(Api.photoUrl(z.id))}" alt=""><p>${esc(Scoring.teamName(config, z.team))} · <b>${esc(z.nick)}</b></p></div>`;
    const pages = Math.max(1, Math.ceil(all.length / PAGE)), at = Math.floor(x.now / PAGE_MS) % pages;
    const first = new Set(((s.payload || {}).names || []).map(n => `${n.t}|${n.n}`));
    return `<div class="sk"><div class="sk-left"><p class="st-title">양말을 자랑해 주세요!</p><div class="pr-qr">${x.qrSvg}</div>
        <p class="st-sub">QR 찍고 양말 사진 한 장<br>테이블마다 1등도 뽑아 주세요</p><p class="sk-count">🧦 ${all.length}켤레</p></div>
      <div class="sk-grid">${all.length ? all.slice(at * PAGE, at * PAGE + PAGE).map(f => `<button class="sk-card" data-photo="${esc(f.id)}"><img src="${esc(Api.photoUrl(f.id))}" alt="">
        <span>${first.has(`${f.team}|${f.nick}`) ? '👑 ' : ''}${esc(Scoring.teamName(config, f.team))} · ${esc(f.nick)}</span></button>`).join('')
        : '<p class="sk-empty">첫 번째 양말을 기다리고 있어요</p>'}</div></div>`;
  }
  function view(s, config, esc, big, extra) {
    const p = s.payload || {};
    const cls = `st${big ? ' big' : ''}`;
    if (s.program === 'opening') {
      return `<div class="${cls}"><p class="st-kicker">✨ 함께해 주셔서 반갑습니다 ✨</p>
        <p class="st-emoji">🥂</p><p class="st-title">${esc(config.eventTitle || '연말 행사')}</p>
        <p class="st-sub">팀장님들의 건배사로 시작합니다</p></div>`;
    }
    if (s.program === 'dinner') {
      return `<div class="${cls}"><p class="st-kicker">잠시 쉬어 가요</p><p class="st-emoji">🍽️</p>
        <p class="st-title">맛있게 드세요!</p><p class="st-sub">식사 뒤 2부에서 휴대폰으로 함께해요</p></div>`;
    }
    // 드레스코드
    const names = Array.isArray(p.names) ? p.names : [];
    const winners = s.phase === 'result' && Array.isArray(p.winners) ? p.winners : [];
    const shown = winners.length ? (p.winPics || []) : names.map(x => x.p);
    let html = `<div class="${cls}${shown.some(Boolean) ? ' pics' : ''}"><p class="st-kicker">👟 드레스코드 · ${esc(config.dressTitle || '')}</p>`;
    if (winners.length) {
      html += '<p class="st-title">드레스코드 우수자</p><div class="aw-list n' + Math.min(winners.length, 3) + '">' +
        winners.map((n, i) => `<div class="aw-who"><small>${i + 1}위</small>${pic((p.winPics || [])[i], esc)}${esc(n)}</div>`).join('') + '</div>';
      return html + '<p class="st-sub">축하합니다! 🎉</p></div>';
    }
    if (s.step === 0 && big && extra && extra.photos) return gallery(s, config, esc, extra);
    html += s.step === 0
      ? '<p class="st-title">우리 테이블 1등을 뽑아 주세요</p><p class="st-sub">테이블마다 한 명! 1등끼리 앞에서 대결해요</p>'
      : '<p class="st-title">테이블 1등, 앞으로!</p><p class="st-sub">가장 멋진 사람에게 큰 박수를 보내 주세요 👏</p>';
    if (names.length) {
      html += `<div class="st-names${names.length > 10 ? ' many' : (names.length > 5 ? ' mid' : '')}">` + names.map(x => `<div${x.p ? ' class="has-pic"' : ''}>${pic(x.p, esc)}<span>${esc(Scoring.teamName(config, x.t))}</span><b>${esc(x.n)}</b></div>`).join('') + '</div>';
    }
    return html + '</div>';
  }
  window.StageView = { view };

  // ── 참석자 화면 ───────────────────────────────────────────
  // 사진 줄이기: 긴 쪽 1000px JPEG. 새로 그린 그림이라 촬영 위치 같은 정보는 남지 않는다
  function shrink(file) {
    return new Promise((ok, no) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onerror = () => { URL.revokeObjectURL(url); no(new Error('image')); };
      img.onload = () => {
        const k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        ok(c.toDataURL('image/jpeg', 0.8));
      };
      img.src = url;
    });
  }
  let mine = '', busy = false, msg = '';   // 내가 올린 사진(미리보기) · 보내는 중 · 안내 한 줄
  function uploader(el, ctx) {
    const box = el.querySelector('#sk-up');
    if (!box) return;
    const sent = ctx.Api.store.get('sock');
    box.innerHTML = `${mine && (sent || busy) ? `<img src="${mine}" alt="">` : ''}
      <p class="sk-msg">${msg || (sent ? '✅ 올렸어요! 진행자가 확인하면 큰 화면에 나와요' : '내 양말 사진을 찍어 올려 주세요. 큰 화면에 이름과 함께 나와요')}</p>
      <label class="sk-pick${busy ? ' off' : ''}">${busy ? '보내는 중…' : (sent ? '다른 사진으로 바꾸기' : '📷 양말 사진 올리기')}<input type="file" accept="image/*"${busy ? ' disabled' : ''}></label>
      <p class="p-sub">양말만 나오게 찍어 주세요. 행사가 끝나면 지워요.</p>`;
    box.querySelector('input').addEventListener('change', async e => {
      const f = e.target.files[0];
      if (!f || busy) return;
      busy = true; msg = '사진을 준비하는 중…';
      const redraw = () => { const now = document.getElementById('sk-up'); if (now) uploader(now.parentElement, ctx); };
      redraw();
      const data = await shrink(f).catch(() => '');
      if (!data) { busy = false; msg = '이 사진은 열 수 없어요. 다른 사진을 골라 주세요'; redraw(); return; }
      mine = data; msg = ''; redraw();
      const r = await ctx.Api.sendPhoto(data);
      busy = false;
      if (r && r.ok) ctx.Api.store.set('sock', 1);
      msg = r && r.ok ? '' : ({ closed: '사진 받기가 끝났어요', join: '입장 처리가 아직이에요. 잠시 뒤 다시 올려 주세요' }[r && r.reason] || '보내지 못했어요. 다시 올려 주세요');
      redraw();
    });
  }
  const mod = {
    render(el, s, ctx) {
      const up = s.program === 'dress' && s.step === 0 && s.phase === 'ready' && ctx.Api.photoOn();
      el.innerHTML = view(s, ctx.config, ctx.esc, false) + (up ? '<div class="sk-up" id="sk-up"></div>' : '');
      if (up) uploader(el, ctx);
    }
  };
  window.Games.opening = mod;
  window.Games.dress = mod;
  window.Games.dinner = mod;
})();
