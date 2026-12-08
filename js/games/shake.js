// 휴대폰 흔들기 (설계 문서 7-5)
// iOS 는 버튼 터치 안에서 DeviceMotionEvent.requestPermission() 을 불러야 센서가 켜진다.
// 3·2·1 뒤 10초 동안: |가속도(중력 포함)| − 9.81 이 기준(config.shakeThreshold, 시작값 15)을 넘고
// 직전 카운트에서 120ms 이상 지났으면 1회. 센서를 못 쓰면 참여 불가(집계 제외), 화면 연타로 대신하지 않는다.
(function () {
  window.Games = window.Games || {};
  window.AdminGames = window.AdminGames || {};
  const DURATION = 10000, GAP_MS = 120, G = 9.81;

  // 센서 이벤트는 한 곳에서 받는다. lastMotion 으로 센서가 살아 있는지 본다
  let lastMotion = 0;
  let onMotion = null;
  let sensor = 'unknown'; // unknown | granted | none
  window.addEventListener('devicemotion', e => {
    lastMotion = performance.now();
    if (onMotion) onMotion(e);
  });

  // 센서 켜기: iOS 는 허용 창, 그 뒤 1초 안에 이벤트가 오는지 확인
  async function enableSensor() {
    if (typeof DeviceMotionEvent === 'undefined') return 'none';
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      // 허용 창을 띄운다. 거부하거나 띄우지 못하면(앱 안 브라우저 등) 참여 불가로 본다
      const res = await DeviceMotionEvent.requestPermission().catch(() => 'denied');
      if (res !== 'granted') return 'none';
    }
    const t = performance.now();
    await new Promise(r => setTimeout(r, 1000));
    return lastMotion > t ? 'granted' : 'none';
  }

  // ── 참석자 화면 ───────────────────────────────────────────
  window.Games.game_shake = {
    render(el, s, ctx) {
      onMotion = null;
      // 기다리는 사이 다른 화면으로 넘어갔으면 아무것도 안 한다 (ctx.renderSeq 는 모든 프로그램 공통 화면 번호)
      const myRender = ctx.renderSeq;
      const key = `shake_${s.step}`;
      const saved = ctx.Api.store.get(key); // { count } | { unsupported: true }
      const threshold = ctx.config.shakeThreshold || 15;
      const title = '<p class="p-title">휴대폰 흔들기</p>';
      const notice = '<div class="toast warn">📱 휴대폰을 꼭 쥐고 흔들어 주세요. 손에서 놓치지 않게!</div>';
      const unsupportedMsg = '<p class="p-big">이 휴대폰은 참여할 수 없습니다</p><p class="p-sub">센서를 켤 수 없어 이번 게임에서 빠집니다.</p>';

      if (s.phase === 'result') {
        const me = saved ? (saved.unsupported ? '참여 불가' : `${saved.count}회`) : '';
        el.innerHTML = title + (me ? `<p class="p-sub">내 기록: <b>${me}</b></p>` : '') +
          '<p class="p-sub">조 기록 = 평균 횟수, 클수록 좋음</p>' + ctx.resultTable(s.payload.result, '회');
        return;
      }
      if (saved) {
        el.innerHTML = title + (saved.unsupported ? unsupportedMsg : `<p class="p-big">${saved.count}회!</p>`) + '<div id="toast" class="hidden"></div>';
        return;
      }
      if (s.phase === 'closed') { el.innerHTML = title + '<p class="p-sub">마감되었습니다</p>'; return; }

      // 문제 표시 · 응답 중: 센서를 먼저 켜 둔다 (문제 표시 단계에서 미리 켜도 됨)
      const ready = s.phase === 'ready';
      el.innerHTML = title + notice +
        `<p class="p-sub">${ready ? '시작 전에 센서를 켜 두세요.' : '센서를 켠 뒤 «시작» 을 누르면 3·2·1 뒤 10초 동안 셉니다.'}</p>
        <div class="pad" id="pad">${sensor === 'granted' ? (ready ? '센서 준비 완료 ✓' : '시작') : '센서 켜기'}</div><div id="toast" class="hidden"></div>`;
      const pad = el.querySelector('#pad');
      let mode = sensor === 'granted' ? (ready ? 'wait' : 'idle') : 'needSensor';

      // 센서를 못 쓰는 기기: 응답 중이면 참여 불가로 기록해 보낸다 (집계 제외용)
      const markUnsupported = () => {
        ctx.Api.store.set(key, { unsupported: true });
        el.innerHTML = title + unsupportedMsg + '<div id="toast" class="hidden"></div>';
        ctx.submit(0, { unsupported: true });
      };

      pad.addEventListener('click', async () => {
        if (mode === 'needSensor') {
          mode = 'checking';
          pad.textContent = '센서 확인 중…';
          sensor = await enableSensor();
          if (sensor !== 'granted') {
            if (s.phase === 'open') return markUnsupported();
            pad.textContent = '센서를 켤 수 없습니다';
            return;
          }
          mode = ready ? 'wait' : 'idle';
          pad.textContent = ready ? '센서 준비 완료 ✓' : '시작';
          return;
        }
        if (mode !== 'idle') return;

        // 3 · 2 · 1
        mode = 'counting';
        pad.className = 'pad running';
        for (const n of [3, 2, 1]) { pad.textContent = n; await new Promise(r => setTimeout(r, 1000)); }
        if (myRender !== ctx.renderSeq) return;

        // 10초 동안 세기
        let count = 0, last = 0, cut = false;
        const t0 = performance.now();
        // 세는 도중 진행자가 마감하면 그때까지 센 횟수를 제출
        ctx.onClose(() => {
          cut = true;
          onMotion = null;
          ctx.Api.store.set(key, { count, partial: true });
          ctx.submit(count, { partial: true });
        });
        pad.className = 'pad green';
        pad.innerHTML = '흔드세요!<br><span id="cnt">0</span>회';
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
        await new Promise(r => setTimeout(r, DURATION));
        if (cut || myRender !== ctx.renderSeq) return; // 마감으로 이미 제출했거나 다른 화면으로 넘어감
        onMotion = null;
        ctx.onClose(null); // 다 셌으면 마감 때 따로 보낼 것 없음
        const motionSeen = lastMotion > t0;
        // 10초 동안 이벤트가 한 번도 없었으면 센서가 멈춘 것: 참여 불가로 처리
        if (!motionSeen) return markUnsupported();
        ctx.Api.store.set(key, { count });
        el.innerHTML = title + `<p class="p-big">${count}회!</p><div id="toast" class="hidden"></div>`;
        ctx.submit(count);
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
