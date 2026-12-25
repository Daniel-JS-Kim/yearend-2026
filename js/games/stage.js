// 1부 화면 (2026-12-25): 오프닝 / 양말 자랑(사진 올리기) / 식사 + 양말 투표(js/games/vote.js)의 발표 화면
// 응답 없음. 식사 전에는 휴대폰을 쓰지 않으므로 발표 화면이 중심이고, 미리 들어온 휴대폰에는 같은 내용을 작게 보여 준다.
//   dress: 모두 휴대폰으로 사진 올리기 → vote: 사진을 올린 사람 모두가 후보인 개인전 투표
//   제출하면 바로 큰 화면에 나온다(진행자가 숨길 수 있다). 발표 화면은 여덟 장씩 7초마다 넘어간다 (extra: { photos, qrSvg, now, zoom })
(function () {
  window.Games = window.Games || {};

  const PAGE = 8, PAGE_MS = 7000;
  const card = (f, config, esc) => `<button class="sk-card" data-photo="${esc(f.id)}"><img src="${esc(Api.photoUrl(f.id))}" alt=""><span>${esc(Scoring.teamName(config, f.team))} · ${esc(f.nick)}</span></button>`;
  // 발표 화면: 왼쪽 안내(left), 오른쪽 사진들. 사진을 누르면 크게. list: [{ id, team, nick }]
  function wall(list, left, config, esc, x) {
    const z = list.find(f => f.id === x.zoom);
    if (z) return `<div class="sk-zoom" data-unzoom><img src="${esc(Api.photoUrl(z.id))}" alt=""><p>${esc(Scoring.teamName(config, z.team))} · <b>${esc(z.nick)}</b></p></div>`;
    const pages = Math.max(1, Math.ceil(list.length / PAGE)), at = Math.floor(x.now / PAGE_MS) % pages;
    return `<div class="sk"><div class="sk-left">${left}</div><div class="sk-grid">${list.length
      ? list.slice(at * PAGE, at * PAGE + PAGE).map(f => card(f, config, esc)).join('') : '<p class="sk-empty">첫 번째 양말을 기다리고 있어요</p>'}</div></div>`;
  }
  // 투표 결과 1 · 2 · 3위 (공동이면 함께). 너무 많으면 뒤 순위부터 통째로 뺀다
  function podium(s, config, esc, big) {
    const p = s.payload || {}, pics = p.pics || [];
    let top = (p.result && p.result.top) || [];
    while (top.length > 5 && top[top.length - 1].rank > 1) top = top.filter(r => r.rank < top[top.length - 1].rank);
    if (!top.length) return `<div class="st${big ? ' big' : ''}"><p class="st-title">투표가 없어요</p></div>`;
    return `<div class="st pics${big ? ' big' : ''}"><p class="st-title">🏆 양말 왕</p><div class="aw-list n${Math.min(top.length, 3)}${top.length > 3 ? ' tight' : ''}">` + top.map(r => {
      const f = pics[r.idx - 1];
      return `<div class="aw-who"><small>${r.rank}위 · ${r.votes}표</small>${f ? `<img src="${esc(Api.photoUrl(f.id, !big))}" alt="" onerror="this.remove()">` : ''}${esc(r.name)}</div>`;
    }).join('') + '</div><p class="st-sub">축하합니다! 🎉</p></div>';
  }
  function view(s, config, esc, big, extra) {
    const p = s.payload || {};
    const cls = `st${big ? ' big' : ''}`;
    if (s.program === 'opening') {
      return `<div class="${cls}"><p class="st-kicker">✨ 함께해 주셔서 반갑습니다 ✨</p>
        <p class="st-emoji">🎉</p><p class="st-title">${esc(config.eventTitle || '연말 행사')}</p></div>`;
    }
    if (s.program === 'dinner') {
      // 1부를 마치면 메인 화면을 다시 띄워 두고 식사한다
      return `<div class="${cls}"><p class="st-kicker">✨ 2부에서 다시 만나요 ✨</p>
        <p class="st-emoji">🎉</p><p class="st-title">${esc(config.eventTitle || '연말 행사')}</p><p class="st-sub">🍽️ 맛있게 드세요!</p></div>`;
    }
    // 양말 자랑: 사진 올리기
    if (big && extra && extra.photos) {
      return wall(extra.photos, `<p class="st-title">양말을 자랑해 주세요!</p><div class="pr-qr">${extra.qrSvg}</div>
        <p class="st-sub">QR 찍고 양말 사진 한 장<br>다 모이면 투표로 1등을 뽑아요</p><p class="sk-count">🧦 ${extra.photos.length}켤레</p>`, config, esc, extra);
    }
    return `<div class="${cls}"><p class="st-title">🧦 양말을 자랑해 주세요!</p><p class="st-sub">다 모이면 투표로 1등을 뽑아요</p></div>`;
  }
  window.StageView = { view, wall, podium };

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
        // 투표 화면에 쓸 작은 사진 (긴 쪽 360px): 모든 휴대폰이 한꺼번에 받으므로 가볍게
        const t = document.createElement('canvas'), q = Math.min(1, 360 / Math.max(c.width, c.height));
        t.width = Math.max(1, Math.round(c.width * q));
        t.height = Math.max(1, Math.round(c.height * q));
        t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
        URL.revokeObjectURL(url);
        ok({ data: c.toDataURL('image/jpeg', 0.8), thumb: t.toDataURL('image/jpeg', 0.7) });
      };
      img.src = url;
    });
  }
  let mine = '', next = null, busy = false, msg = '';   // 올린 사진 · 골라 두고 아직 안 낸 사진 { data, thumb } · 보내는 중 · 안내 한 줄
  function uploader(el, ctx) {
    const box = el.querySelector('#sk-up');
    if (!box) return;
    const sent = ctx.Api.store.get('sock'), show = next ? next.data : (sent ? mine : '');
    const redraw = () => { const now = document.getElementById('sk-up'); if (now) uploader(now.parentElement, ctx); };
    box.innerHTML = `${show ? `<img src="${show}" alt="">` : ''}
      <p class="sk-msg">${msg || (next ? '이 사진으로 낼까요?' : (sent ? '✅ 제출했어요! 큰 화면을 보세요' : '큰 화면에 이름과 함께 나와요'))}</p>
      ${next ? `<button class="primary sk-send" id="sk-send"${busy ? ' disabled' : ''}>${busy ? '보내는 중…' : '제출하기'}</button>` : ''}
      <label class="sk-pick${busy ? ' off' : ''}${next || sent ? ' sub' : ''}">${next || sent ? '다른 사진 고르기' : '📷 양말 사진 찍기 · 고르기'}<input type="file" accept="image/*"${busy ? ' disabled' : ''}></label>
      <p class="p-sub">양말만 나오게! 행사가 끝나면 지워요</p>`;
    box.querySelector('input').addEventListener('change', async e => {
      const f = e.target.files[0];
      if (!f || busy) return;
      msg = '사진을 준비하는 중…'; redraw();
      next = await shrink(f).catch(() => null);
      msg = next ? '' : '이 사진은 열 수 없어요. 다른 사진을 골라 주세요';
      redraw();
    });
    const send = box.querySelector('#sk-send');
    if (send) send.addEventListener('click', async () => {
      if (busy || !next) return;
      const one = next;
      busy = true; msg = ''; redraw();
      const r = await ctx.Api.sendPhoto(one.data, one.thumb);
      busy = false;
      if (r && r.ok) { ctx.Api.store.set('sock', 1); mine = one.data; next = null; }
      else msg = { closed: '사진 받기가 끝났어요', join: '입장 처리가 아직이에요. 잠시 뒤 다시 눌러 주세요' }[r && r.reason] || '보내지 못했어요. 다시 눌러 주세요';
      redraw();
    });
  }
  const mod = {
    render(el, s, ctx) {
      const up = s.program === 'dress' && ctx.Api.photoOn();
      el.innerHTML = view(s, ctx.config, ctx.esc, false) + (up ? '<div class="sk-up" id="sk-up"></div>' : '');
      if (up) uploader(el, ctx);
    }
  };
  window.Games.opening = mod;
  window.Games.dress = mod;
  window.Games.dinner = mod;
})();
