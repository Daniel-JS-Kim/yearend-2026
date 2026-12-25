// 휴대폰 흔들기 (설계 문서 7-5)
// 2026-12-14: 문제 표시 단계에 «📱 센서 허용하기»(iOS 는 이 터치 안에서 DeviceMotionEvent.requestPermission()).
// 셈 구간은 모든 휴대폰이 같은 [startAt, startAt + 7초] (서버 시계). 끝나면 제출하고 «끝! n회».
// 미리 허용 안 한 사람은 «센서 허용하고 참여하기» 로 남은 시간만 참여. 센서 이벤트가 한 번도 없으면 참여 불가로 제출.
// 마감 때 세는 중이면 그때까지 센 횟수를 제출한다.
// 1회 = |가속도(중력 포함)| − 9.81 이 기준(config.shakeThreshold, 시작값 15)을 넘고 직전 카운트에서 120ms 이상 지났을 때.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};
  const DURATION = 7000, GAP_MS = 120, G = 9.81;

  // 센서 이벤트는 한 곳에서 받는다. lastMotion 으로 센서가 살아 있는지 본다
  let lastMotion = 0;
  let onMotion = null;
  let sensor = 'unknown'; // unknown | granted | none
  let tick = null;
  window.addEventListener('devicemotion', e => {
    lastMotion = performance.now();
    if (onMotion) onMotion(e);
  });

  // 센서 켜기: iOS 는 허용 창, 그 뒤 첫 이벤트가 오면 바로 (최대 1초 기다림)
  async function enableSensor() {
    if (typeof DeviceMotionEvent === 'undefined') return 'none';
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      // 허용 창을 띄운다. 거부하거나 띄우지 못하면(앱 안 브라우저 등) 참여 불가로 본다
      const res = await DeviceMotionEvent.requestPermission().catch(() => 'denied');
      if (res !== 'granted') return 'none';
    }
    const t = performance.now();
    await new Promise(r => {
      const done = () => { window.removeEventListener('devicemotion', done); clearTimeout(limit); r(); };
      const limit = setTimeout(done, 1000);
      window.addEventListener('devicemotion', done);
    });
    return lastMotion > t ? 'granted' : 'none';
  }

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.game_shake = {
    render(el, s, ctx) {
      onMotion = null;
      clearInterval(tick);
      const myRender = ctx.renderSeq;
      const key = `shake_${s.step}`;
      const saved = ctx.Api.store.get(key); // { count } | { unsupported: true }
      const threshold = ctx.config.shakeThreshold || 15;
      const title = `<p class="p-title">${ctx.esc(ctx.config.programNames.game_shake)}</p>`;
      const notice = '<div class="toast warn">📱 휴대폰을 꼭 쥐고 흔들어 주세요. 손에서 놓치지 않게!</div>';
      const unsupportedMsg = '<p class="p-big">이 휴대폰은 참여할 수 없습니다</p><p class="p-sub">센서를 켤 수 없어 이번 게임에서 빠집니다.</p>';
      const mineText = () => saved ? (saved.unsupported ? '참여 불가' : `${saved.count}회`) : '';

      if (s.phase === 'result') {
        el.innerHTML = title + (saved ? `<p class="p-sub">내 기록: <b>${mineText()}</b></p>` : '') +
          '<p class="p-sub">팀 기록 = 평균 횟수, 클수록 좋음</p>' + ctx.resultTable(s.payload.result, '회');
        return;
      }
      if (s.phase === 'closed') {
        el.innerHTML = title + '<p class="p-big">종료!</p>' +
          (saved ? `<p class="p-big" style="font-size:24px">내 기록 ${mineText()}</p>` : '<p class="p-sub" style="text-align:center">기록이 없어요</p>');
        return;
      }
      if (saved) {
        el.innerHTML = title + (saved.unsupported ? unsupportedMsg : `<p class="p-big">끝! ${saved.count}회</p><p class="p-sub" style="text-align:center">결과는 다 같이 공개해요</p>`) + '<div id="toast" class="hidden"></div>';
        return;
      }

      // 문제 표시 단계: 센서를 미리 허용해 둔다 (예시 화면은 그 아래)
      if (s.phase === 'ready') {
        const drawReady = () => {
          if (sensor === 'granted') {
            el.innerHTML = title + notice + '<div class="wait-card">✅ 준비 완료! 기다려 주세요</div>' + (window.Demo ? Demo.html('game_shake') : '');
            return;
          }
          el.innerHTML = title + notice +
            `<button class="primary submit-btn" id="sensor-btn">📱 센서 허용하기</button>
             <p class="p-sub" style="text-align:center">${sensor === 'none' ? '센서를 켤 수 없어요. 다른 브라우저(사파리 · 크롬)로 열어 보세요.' : '아이폰은 «허용» 을 눌러 주세요'}</p>` +
            (window.Demo ? Demo.html('game_shake') : '');
          el.querySelector('#sensor-btn').addEventListener('click', async e => {
            e.target.disabled = true;
            e.target.textContent = '센서 확인 중…';
            sensor = await enableSensor();
            if (myRender === ctx.renderSeq) drawReady();
          });
        };
        drawReady();
        return;
      }

      // 응답 중: 셈 구간은 모두 같은 [startAt, startAt + 7초]
      const startAt = (s.payload && s.payload.startAt) || ctx.serverNow();
      const endAt = startAt + DURATION;
      const markUnsupported = () => {
        ctx.Api.store.set(key, { unsupported: true });
        el.innerHTML = title + unsupportedMsg + '<div id="toast" class="hidden"></div>';
        ctx.submit(0, { unsupported: true });
      };

      const startCounting = () => {
        let count = 0, last = 0, sent = false;
        const t0 = performance.now();
        el.innerHTML = title + `<div class="pad green" id="pad">흔드세요!<br><span id="cnt">0</span>회</div>
          <p class="p-sub" style="text-align:center" id="left"></p><div id="toast" class="hidden"></div>`;
        const send = partial => {
          if (sent) return;
          // 셈 구간과 자동 마감이 같은 순간이라, 끝까지 센 것은 마감이 먼저 와도 다 센 것으로 본다
          if (partial && endAt - ctx.serverNow() < 500) partial = false;
          sent = true;
          onMotion = null;
          clearInterval(tick);
          if (!partial && !(lastMotion > t0)) return markUnsupported(); // 센서 이벤트가 한 번도 없었음
          ctx.Api.store.set(key, partial ? { count, partial: true } : { count });
          ctx.submit(count, partial ? { partial: true } : {});
          if (!partial && myRender === ctx.renderSeq) {
            el.innerHTML = title + `<p class="p-big">끝! ${count}회</p><p class="p-sub" style="text-align:center">결과는 다 같이 공개해요</p><div id="toast" class="hidden"></div>`;
          }
        };
        // 세는 도중 마감되면 그때까지 센 횟수를 제출
        ctx.onClose(() => send(true));
        onMotion = e => {
          const a = e.accelerationIncludingGravity;
          if (!a || a.x === null || a.x === undefined) return;
          const m = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z) - G;
          const now = performance.now();
          if (m > threshold && now - last >= GAP_MS) {
            count++;
            last = now;
            const c = document.getElementById('cnt');
            if (c) c.textContent = count;
          }
        };
        const update = () => {
          if (myRender !== ctx.renderSeq) { onMotion = null; clearInterval(tick); return; }
          const left = endAt - ctx.serverNow();
          if (left <= 0) return send(false);
          const l = document.getElementById('left');
          if (l) l.textContent = `남은 시간 ${Math.ceil(left / 1000)}초`;
        };
        update();
        tick = setInterval(update, 200);
      };

      if (endAt - ctx.serverNow() <= 0) {
        el.innerHTML = title + '<p class="p-sub" style="text-align:center">흔들기 시간이 끝났어요</p>';
        return;
      }
      if (sensor === 'granted') return startCounting();
      // 미리 허용하지 않은 사람: 지금 허용하고 남은 시간만 참여
      el.innerHTML = title + notice + '<button class="primary submit-btn" id="sensor-btn">📱 센서 허용하고 참여하기</button><div id="toast" class="hidden"></div>';
      el.querySelector('#sensor-btn').addEventListener('click', async e => {
        e.target.disabled = true;
        e.target.textContent = '센서 확인 중…';
        sensor = await enableSensor();
        if (myRender !== ctx.renderSeq) return;
        if (sensor !== 'granted') return markUnsupported();
        if (endAt - ctx.serverNow() <= 0) { el.innerHTML = title + '<p class="p-sub" style="text-align:center">흔들기 시간이 끝났어요</p>'; return; }
        startCounting();
      });
    }
  };

  // ── 관리자 화면 ──────────────────────────────────────────
  window.AdminGames.game_shake = {
    draw(s, agg, { config }) {
      const ok = agg.responses.filter(r => !(r.extra && r.extra.unsupported));
      const no = agg.responses.length - ok.length;
      const best = ok.length ? Math.max(...ok.map(r => r.value)) : 0;
      return `<div class="panel"><h2>휴대폰 흔들기 (기준 ${config.shakeThreshold || 15}m/s²)</h2><p class="now">${ok.length}명 기록</p>
        <p class="now-sub">참여 불가 ${no}대${ok.length ? ` · 지금 최고 ${best}회` : ''}</p></div>`;
    }
  };
})();
