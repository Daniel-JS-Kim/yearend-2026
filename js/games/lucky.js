// 추첨하기 (2026-12-13)
// 관리자 화면에서 인원 수 · 대상을 골라 «추첨 시작» 을 누르면, 관리자 화면이 당첨자를 뽑아 상태(payload)로 보낸다.
//   payload: { winners: [{ device, team, nick }], names: [이름 · 팀 문자열], spinMs, revealAt, count, pool, label(등수 이름, 2026-12-24) }
// 휴대폰 · 발표 화면은 revealAt 전까지 별명을 빠르게 → 점점 느리게 돌리다가, 그 뒤 당첨자를 한 명씩 공개한다.
// 당첨자 휴대폰에는 큰 «당첨!» 화면이 떠서 이름이 겹쳐도 그 화면으로 확인할 수 있다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};
  const GAP_MS = 900; // 당첨자를 한 명씩 공개하는 간격
  // 접속 중인 사람만 뽑으므로(최근 15초 안에 화면이 켜져 있던 휴대폰) 추첨 전 · 추첨 사이에 알려 준다
  const KEEP = '📱 휴대폰 화면을 켜 두세요. 화면이 꺼진 휴대폰은 추첨에서 빠져요';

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
  // 당첨자 표시: 이름 + 팀 이름 (tn: 팀 번호 → 이름)
  const label = (w, esc, tn) => `${esc(w.nick || '(이름 없음)')} <span>${esc(tn ? tn(w.team) : w.team + '팀')}</span>`;

  // 꽃가루: 화면 전체 위에 캔버스를 잠깐 띄워 종이 조각을 뿌린다 (외부 라이브러리 없음, 클릭은 그대로 통과)
  // 위쪽 양옆에서 터져 나와 떨어진다. 움직임 줄이기 설정이면 뿌리지 않는다
  function confetti(opts) {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const o = Object.assign({ count: 180, ms: 4200 }, opts);
    const cv = document.createElement('canvas');
    cv.className = 'confetti';
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = innerWidth, H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    document.body.appendChild(cv);
    const g = cv.getContext('2d');
    g.scale(dpr, dpr);
    const COLORS = ['#ffd36b', '#ff8a65', '#e4572f', '#2f6fe4', '#7cc8b0', '#c23a4e', '#9b8ac4', '#ffffff'];
    const parts = Array.from({ length: o.count }, (_, i) => {
      const left = i % 2 === 0;
      return {
        x: left ? W * 0.1 : W * 0.9, y: H * 0.35,
        vx: (left ? 1 : -1) * (2 + Math.random() * 7), vy: -(6 + Math.random() * 9),
        w: 6 + Math.random() * 6, h: 8 + Math.random() * 8, r: Math.random() * 6.28, vr: (Math.random() - .5) * .3,
        c: COLORS[i % COLORS.length], tilt: Math.random() * 6.28
      };
    });
    const t0 = performance.now();
    (function step(t) {
      const age = t - t0;
      g.clearRect(0, 0, W, H);
      g.globalAlpha = age > o.ms - 800 ? Math.max(0, (o.ms - age) / 800) : 1;
      parts.forEach(p => {
        p.vy += 0.22; p.vx *= 0.985; p.vy = Math.min(p.vy, 5.5);
        p.x += p.vx + Math.sin(p.tilt += 0.08) * 0.8; p.y += p.vy; p.r += p.vr;
        g.save(); g.translate(p.x, p.y); g.rotate(p.r);
        g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.tilt)) + 1);
        g.restore();
      });
      if (age < o.ms) requestAnimationFrame(step); else cv.remove();
    })(t0);
  }
  window.LuckyView = { frame, label, confetti };

  // ── 참석자 화면 ───────────────────────────────────────────
  let timer = null;
  window.Games.lucky = {
    render(el, s, ctx) {
      clearInterval(timer);
      const p = s.payload || {};
      const winners = p.winners || [];
      // 2026-12-24: 순서표의 «추첨» 으로 들어와 아직 안 뽑았으면 대기 화면
      if (!p.revealAt) {
        el.innerHTML = `<div class="lk"><p class="lk-title">🎁 행운의 추첨</p><p class="p-big">곧 추첨을 시작해요</p>
          <p class="lk-keep">${KEEP}</p>
          <p class="p-sub" style="text-align:center">당첨되면 이 화면에 «🎉 당첨!» 이 떠요</p></div>`;
        return;
      }
      const mine = winners.find(w => w.device === ctx.device);
      // 등수 추첨이면 «3등» 처럼 등수를 크게 (경품 이름은 쓰지 않는다)
      const tier = p.label ? `<p class="lk-tier">${ctx.esc(p.label)}</p>` : '';
      // 내용이 바뀔 때만 다시 그린다 (매번 그리면 나타나기 효과가 계속 처음부터 재생돼 깜빡임)
      let last = '';
      const put = (box, html) => { if (html !== last) { box.innerHTML = html; last = html; } };
      const draw = () => {
        if (!el.isConnected || !el.querySelector('.lk')) { clearInterval(timer); return; }
        const f = frame(p, ctx.serverNow());
        const box = el.querySelector('.lk');
        if (f.spinning) {
          put(box, `${tier}<p class="lk-title">🎁 추첨 중…</p><div class="lk-slot">${ctx.esc(f.name)}</div>
            <p class="p-sub" style="text-align:center">${winners.length}명을 뽑아요 · 대상 ${p.pool || 0}명</p>`);
          return;
        }
        const list = winners.slice(0, f.shown).map((w, i) =>
          `<li class="${w.device === ctx.device ? 'me' : ''}"><b>${i + 1}</b>${label(w, ctx.esc, ctx.teamName)}</li>`).join('');
        let top = '<p class="lk-title">두근두근…</p>';
        if (mine && winners.indexOf(mine) < f.shown) {
          // 이 추첨에서 한 번만 (다시 그려도 또 뿌리지 않게 기기에 기억)
          const key = `lucky_fx|${s.step}|${p.revealAt}`;
          if (!ctx.Api.store.get(key)) { ctx.Api.store.set(key, 1); confetti({ count: 220, ms: 5000 }); }
          top = `<div class="lk-win">🎉 ${p.label ? ctx.esc(p.label) + ' ' : ''}당첨! 🎉<p>${ctx.esc(mine.nick || '')} · ${ctx.esc(ctx.teamName(mine.team))}</p><small>진행자에게 이 화면을 보여 주세요</small></div>`;
        } else if (f.done) {
          top = '<p class="lk-title">아쉽지만 다음 기회에! 🙏</p>';
        }
        // 다 공개한 뒤에는 다음 추첨(2등 · 1등 …)을 위해 한 줄 안내를 남긴다
        put(box, tier + top + `<ol class="lk-list">${list}</ol>` + (f.done ? `<p class="lk-keep small">${KEEP}</p>` : ''));
        if (f.done) clearInterval(timer);
      };
      el.innerHTML = '<div class="lk"></div>';
      draw();
      timer = setInterval(draw, 60);
    }
  };

  // ── 관리자 화면 ──────────────────────────────────────────
  window.AdminGames.lucky = {
    draw(s, agg, { esc, config }) {
      const p = s.payload || {};
      const w = p.winners || [];
      if (!p.revealAt) return '<div class="panel"><h2>🎁 추첨</h2><p class="now">아직 안 뽑았어요</p><p class="now-sub">위 «🎁 추첨하기» (또는 큰 버튼)로 인원 · 대상을 고르고 뽑으세요</p></div>';
      return `<div class="panel"><h2>🎁 추첨 결과${p.label ? ' · ' + esc(p.label) : ''} · ${w.length}명 (대상 ${p.pool || 0}명)</h2><ol class="lk-list lk-admin">` +
        w.map((x, i) => `<li><b>${i + 1}</b>${label(x, esc, t => Scoring.teamName(config, t))}</li>`).join('') +
        '</ol><p class="muted">당첨자 휴대폰에는 «🎉 당첨!» 화면이 떠요. 이름이 겹치면 그 화면으로 확인하세요.</p></div>';
    }
  };
})();
