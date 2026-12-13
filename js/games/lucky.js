// 추첨하기 (2026-12-13)
// 관리자 화면에서 인원 수 · 대상을 골라 «추첨 시작» 을 누르면, 관리자 화면이 당첨자를 뽑아 상태(payload)로 보낸다.
//   payload: { winners: [{ device, team, nick }], names: [별명 · 조 문자열], spinMs, revealAt, count, pool }
// 휴대폰 · 발표 화면은 revealAt 전까지 별명을 빠르게 → 점점 느리게 돌리다가, 그 뒤 당첨자를 한 명씩 공개한다.
// 당첨자 휴대폰에는 큰 «당첨!» 화면이 떠서 별명이 겹쳐도 그 화면으로 확인할 수 있다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};
  const GAP_MS = 900; // 당첨자를 한 명씩 공개하는 간격

  // 지금 보여 줄 상태: { spinning, name, shown(공개된 당첨자 수), done }
  function frame(p, now) {
    const spin = p.spinMs || 6000;
    const t = now - (p.revealAt - spin);
    const names = p.names && p.names.length ? p.names : ['?'];
    const winners = p.winners || [];
    if (t < spin) {
      // 초당 14번 → 2번으로 점점 느려짐: 위치 = v0·t − (v0 − v1)·t² / (2·spin)
      const s = Math.max(0, t) / 1000, S = spin / 1000, v0 = 14, v1 = 2;
      const pos = Math.floor(v0 * s - (v0 - v1) * s * s / (2 * S));
      return { spinning: true, name: names[pos % names.length], shown: 0, done: false };
    }
    const shown = Math.min(winners.length, 1 + Math.floor((now - p.revealAt) / GAP_MS));
    return { spinning: false, name: '', shown, done: shown >= winners.length };
  }
  const label = (w, esc) => `${esc(w.nick || '(별명 없음)')} <span>${w.team}조</span>`;
  window.LuckyView = { frame, label };

  // ── 참석자 화면 ───────────────────────────────────────────
  let timer = null;
  window.Games.lucky = {
    render(el, s, ctx) {
      clearInterval(timer);
      const p = s.payload || {};
      const winners = p.winners || [];
      const mine = winners.find(w => w.device === ctx.device);
      const draw = () => {
        if (!el.isConnected || !el.querySelector('.lk')) { clearInterval(timer); return; }
        const f = frame(p, ctx.serverNow());
        const box = el.querySelector('.lk');
        if (f.spinning) {
          box.innerHTML = `<p class="lk-title">🎁 추첨 중…</p><div class="lk-slot">${ctx.esc(f.name)}</div>
            <p class="p-sub" style="text-align:center">${winners.length}명을 뽑아요 · 대상 ${p.pool || 0}명</p>`;
          return;
        }
        const list = winners.slice(0, f.shown).map((w, i) =>
          `<li class="${w.device === ctx.device ? 'me' : ''}"><b>${i + 1}</b>${label(w, ctx.esc)}</li>`).join('');
        let top = '<p class="lk-title">두근두근…</p>';
        if (mine && winners.indexOf(mine) < f.shown) {
          top = `<div class="lk-win">🎉 당첨! 🎉<p>${ctx.esc(mine.nick || '')} · ${mine.team}조</p><small>진행자에게 이 화면을 보여 주세요</small></div>`;
        } else if (f.done) {
          top = '<p class="lk-title">아쉽지만 다음 기회에! 🙏</p>';
        }
        box.innerHTML = top + `<ol class="lk-list">${list}</ol>`;
        if (f.done) clearInterval(timer);
      };
      el.innerHTML = '<div class="lk"></div>';
      draw();
      timer = setInterval(draw, 60);
    }
  };

  // ── 관리자 화면 ──────────────────────────────────────────
  window.AdminGames.lucky = {
    draw(s, agg, { esc }) {
      const p = s.payload || {};
      const w = p.winners || [];
      return `<div class="panel"><h2>🎁 추첨 결과 · ${w.length}명 (대상 ${p.pool || 0}명)</h2><ol class="lk-list lk-admin">` +
        w.map((x, i) => `<li><b>${i + 1}</b>${label(x, esc)}</li>`).join('') +
        '</ol><p class="muted">당첨자 휴대폰에는 «🎉 당첨!» 화면이 떠요. 별명이 겹치면 그 화면으로 확인하세요.</p></div>';
    }
  };
})();
