// 구슬 추첨 (2026-12-25): 위에서 사람 이름이 적힌 구슬이 장애물에 부딪히며 떨어지고, 먼저 내려온 순서대로 당첨된다.
// 누가 당첨인지는 먼저 공정하게 섞어 정하고(admin.js, crypto 난수), 같은 seed 로 구슬을 한 번 미리 굴려 본 뒤
// «k번째로 도착하는 구슬» 에 «k번째로 뽑힌 사람» 이름을 붙인다. 그래서 화면과 결과가 언제나 같다.
(function () {
  const W = 1000, H = 3700, DT = 1 / 120, MAX_SEC = 70;
  // 씨앗이 같으면 늘 같은 난수 (mulberry32)
  function rng(a) {
    return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  // ── 1. 코스: 못(원), 기울어진 판(선), 도는 막대 ─────────────────────
  const pegs = [], bars = [], spins = [];
  const peg = (x, y, r, b) => pegs.push({ x, y, r, b: b || 0.55 });
  const bar = (x1, y1, x2, y2) => bars.push({ x1, y1, x2, y2 });
  const spin = (x, y, l, w) => spins.push({ x, y, l, w });
  for (let k = 0; k < 6; k++) for (let x = k % 2 ? 60 : 115; x < W; x += 110) peg(x, 520 + k * 95, 11);
  bar(0, 1130, 360, 1290); bar(W, 1130, 640, 1290);
  spin(500, 1440, 130, 2.6); spin(190, 1560, 120, -2.2); spin(810, 1560, 120, 2.2);
  bar(0, 1760, 700, 1900); bar(W, 2010, 300, 2150); bar(0, 2260, 700, 2400);
  [[200, 2620], [500, 2560], [800, 2620], [350, 2790], [650, 2790], [120, 2880], [880, 2880]].forEach(p => peg(p[0], p[1], 46, 1.15));
  spin(290, 3040, 130, 3); spin(710, 3040, 130, -3);
  for (let k = 0; k < 2; k++) for (let x = k % 2 ? 75 : 150; x < W; x += 150) peg(x, 3230 + k * 95, 12);
  bar(0, 3400, 330, 3520); bar(W, 3400, 670, 3520);

  // ── 2. 움직임 계산 ─────────────────────────────────────────────
  function make(seed, n) {
    const rand = rng(seed), r = n <= 16 ? 27 : n <= 40 ? 22 : n <= 80 ? 18 : 14;
    const cols = Math.floor((W - 60) / (r * 2.5)), balls = [];
    // 출발 자리도 섞는다
    const slot = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [slot[i], slot[j]] = [slot[j], slot[i]]; }
    const inRow = Math.min(cols, Math.max(8, Math.ceil(n / Math.ceil(n / cols))));
    for (let i = 0; i < n; i++) {
      const c = slot[i] % inRow, row = Math.floor(slot[i] / inRow);
      balls.push({ i, x: W / 2 + (c - (inRow - 1) / 2) * r * 2.5 + (rand() - .5) * 6, y: 400 - row * r * 2.4, vx: (rand() - .5) * 120, vy: 0, best: 0, calm: 0, done: 0 });
    }
    const w = { t: 0, r, balls, order: [], times: [] };
    // 구슬이 (px, py) 의 r2 짜리 원에 닿으면 튕긴다. (sx, sy) = 닿은 면의 속도
    function hit(b, px, py, r2, e, sx, sy) {
      const dx = b.x - px, dy = b.y - py, d2 = dx * dx + dy * dy, m = r + r2;
      if (d2 >= m * m) return;
      const d = Math.sqrt(d2) || 1, nx = d2 ? dx / d : 0, ny = d2 ? dy / d : -1;
      b.x = px + nx * m; b.y = py + ny * m;
      const v = (b.vx - sx) * nx + (b.vy - sy) * ny;
      if (v < 0) { b.vx -= (1 + e) * v * nx; b.vy -= (1 + e) * v * ny; }
    }
    function seg(b, x1, y1, x2, y2, half, s) {
      const ax = x2 - x1, ay = y2 - y1, u = Math.max(0, Math.min(1, ((b.x - x1) * ax + (b.y - y1) * ay) / (ax * ax + ay * ay)));
      const px = x1 + ax * u, py = y1 + ay * u;
      hit(b, px, py, half, 0.35, s ? -(py - s.y) * s.w : 0, s ? (px - s.x) * s.w : 0);
    }
    w.step = () => {
      w.t += DT;
      for (const b of balls) {
        if (b.done) { b.vy += 900 * DT; b.y += b.vy * DT; continue; }
        b.vy += 820 * DT;
        b.vx *= 0.9985; b.vy *= 0.9975;
        b.x += b.vx * DT; b.y += b.vy * DT;
        if (b.x < r) { b.x = r; b.vx = Math.abs(b.vx) * .6; }
        if (b.x > W - r) { b.x = W - r; b.vx = -Math.abs(b.vx) * .6; }
        for (const p of pegs) if (Math.abs(p.y - b.y) < p.r + r) hit(b, p.x, p.y, p.r, p.b, 0, 0);
        for (const q of bars) if (b.y > q.y1 - 40 && b.y < q.y2 + 40) seg(b, q.x1, q.y1, q.x2, q.y2, 7);
        for (const s of spins) if (Math.abs(s.y - b.y) < s.l + r) {
          const c = Math.cos(s.w * w.t) * s.l, d = Math.sin(s.w * w.t) * s.l;
          seg(b, s.x - c, s.y - d, s.x + c, s.y + d, 9, s);
        }
        // 한곳에 걸려 있으면 톡 쳐 준다
        if (b.y > b.best + 12) { b.best = b.y; b.calm = 0; } else if ((b.calm += DT) > 1.4) { b.calm = 0; b.best = b.y; b.vx = (rand() - .5) * 700; b.vy = -150 - rand() * 250; }
        if (b.y > H) { b.done = 1; w.order.push(b.i); w.times.push(w.t * 1000); }
      }
      // 구슬끼리
      for (let i = 0; i < n; i++) {
        const a = balls[i];
        if (a.done) continue;
        for (let j = i + 1; j < n; j++) {
          const b = balls[j], dy = b.y - a.y;
          if (dy > 2 * r || dy < -2 * r || b.done) continue;
          const dx = b.x - a.x, d2 = dx * dx + dy * dy;
          if (d2 >= 4 * r * r || !d2) continue;
          const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, over = (2 * r - d) / 2;
          a.x -= nx * over; a.y -= ny * over; b.x += nx * over; b.y += ny * over;
          const v = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (v < 0) { const k = .75 * v; a.vx += k * nx; a.vy += k * ny; b.vx -= k * nx; b.vy -= k * ny; }
        }
      }
    };
    return w;
  }
  // 미리 굴려 보기: 앞에서 need 개가 도착하는 시각(ms)과 구슬 순서
  function plan(seed, n, need) {
    const w = make(seed, n);
    while (w.order.length < need && w.t < MAX_SEC) w.step();
    const left = w.balls.filter(b => !b.done).sort((a, b) => b.y - a.y).map(b => b.i);
    const times = w.times.slice(0, need).map(Math.round);
    while (times.length < need) times.push(Math.round(MAX_SEC * 1000 + times.length * 300));
    return { order: w.order.concat(left), times };
  }

  // ── 3. 그리기 (발표 화면의 canvas) ───────────────────────────────
  const COLOR = ['#ffd36b', '#ff8a65', '#7cc8b0', '#8fb4ff', '#f5a3c7', '#c3a6ff', '#a8e06c', '#ffffff'];
  // p: 추첨 payload, now: 서버 시계, tn: 팀 번호 → 이름
  function mount(cv, p, now, tn) {
    if (cv.dataset.on) return;
    cv.dataset.on = '1';
    const n = p.names.length, need = p.winners.length, who = {};
    plan(p.seed, n, need).order.forEach((ball, k) => { who[ball] = k; }); // 구슬 → 뽑힌 순서
    let w = make(p.seed, n), cam = 0;
    const g = cv.getContext('2d');
    (function draw() {
      if (!cv.isConnected) return;
      requestAnimationFrame(draw);
      const box = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = cv.clientWidth, ch = cv.clientHeight;
      if (!box.width || !ch) return;
      if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) { cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); }
      const t = Math.max(0, now() - p.startAt) / 1000;
      // 밀렸으면(새로고침 · 다른 탭) 지금 시각까지 한꺼번에 따라잡는다
      let guard = 0;
      while (w.t < t && w.t < MAX_SEC + 5 && guard++ < 12000) w.step();
      const side = Math.max(210, cw * .3), s = (cw - side) / W, vh = ch / s;
      const live = w.balls.filter(b => !b.done).sort((a, b) => b.y - a.y);
      const lead = w.order.length >= need || !live.length ? H : live[0].y;
      const goal = Math.max(0, Math.min(H + 90 - vh, lead - vh * .55));
      cam = t < .1 ? goal : cam + (goal - cam) * .08;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, cw, ch);
      g.save(); g.beginPath(); g.rect(0, 0, W * s, ch); g.clip();
      g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(0, 0, W * s, ch);
      g.scale(s, s); g.translate(0, -cam);
      const seen = (y, m) => y > cam - m && y < cam + vh + m;
      g.lineCap = 'round';
      pegs.forEach(q => { if (seen(q.y, 60)) { g.fillStyle = q.r > 20 ? '#ff8a65' : '#dfe5ff'; g.beginPath(); g.arc(q.x, q.y, q.r, 0, 7); g.fill(); } });
      g.strokeStyle = '#dfe5ff'; g.lineWidth = 14;
      bars.forEach(q => { if (seen(q.y1, 260)) { g.beginPath(); g.moveTo(q.x1, q.y1); g.lineTo(q.x2, q.y2); g.stroke(); } });
      g.strokeStyle = '#ffd76a'; g.lineWidth = 18;
      spins.forEach(q => { if (!seen(q.y, 160)) return; const c = Math.cos(q.w * w.t) * q.l, d = Math.sin(q.w * w.t) * q.l; g.beginPath(); g.moveTo(q.x - c, q.y - d); g.lineTo(q.x + c, q.y + d); g.stroke(); });
      // 결승선
      for (let i = 0; i < 40; i++) { g.fillStyle = i % 2 ? '#fff' : '#1b2559'; g.fillRect(i * 25, H - 12, 25, 12); g.fillStyle = i % 2 ? '#1b2559' : '#fff'; g.fillRect(i * 25, H, 25, 12); }
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const f = Math.max(w.r * .82, 13 / s);
      w.balls.forEach(b => {
        if (!seen(b.y, 40)) return;
        g.fillStyle = COLOR[b.i % COLOR.length]; g.beginPath(); g.arc(b.x, b.y, w.r, 0, 7); g.fill();
        g.font = `800 ${f}px sans-serif`; g.lineWidth = f * .28; g.strokeStyle = 'rgba(255,255,255,.92)'; g.fillStyle = '#14141c';
        const name = p.names[who[b.i]] || '?';
        g.strokeText(name, b.x, b.y); g.fillText(name, b.x, b.y);
      });
      g.restore();
      // 오른쪽: 등수
      const x = W * s + 18, title = Math.min(34, side * .12);
      g.textAlign = 'left'; g.textBaseline = 'top'; g.fillStyle = '#ffd76a'; g.font = `900 ${title}px sans-serif`;
      g.fillText(`${p.label ? p.label + ' · ' : ''}${need}명`, x, 6);
      const rows = Math.min(need, 12), rh = Math.min((ch - title - 24) / rows, 64), done = p.winners.filter((_, k) => t * 1000 >= p.finish[k]).length;
      const from = Math.max(0, done - rows);
      for (let k = from; k < Math.min(need, from + rows); k++) {
        const y = title + 20 + (k - from) * rh, m = p.winners[k], ok = k < done;
        g.fillStyle = ok ? '#fff' : 'rgba(255,255,255,.12)'; g.beginPath(); g.roundRect(x, y, side - 24, rh - 8, 10); g.fill();
        g.textBaseline = 'middle'; g.fillStyle = ok ? '#14141c' : '#dfe5ff'; g.font = `800 ${Math.min(24, rh * .42)}px sans-serif`;
        g.fillText(ok ? `${k + 1}. ${m.nick || '(이름 없음)'} · ${tn(m.team)}` : `${k + 1}.`, x + 12, y + (rh - 8) / 2, side - 48);
      }
    })();
  }
  window.LuckyRace = { plan, mount };
  if (typeof module !== 'undefined') module.exports = { plan };
})();
