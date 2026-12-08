// 부하 시험 (설계 문서 9장): 가상 참석자가 3초(±0.5초) 간격으로 상태를 조회하고,
// 도중에 한 문제에 모두가 5초 안에 제출한다. 재전송은 휴대폰과 같은 1·2·4초.
//
// 실행: ADMIN_KEY=관리자비밀번호 node test/load_test.js <웹앱주소> [기기 수=60] [분=5] [제출 시점(초)=60]
// 예:   ADMIN_KEY=xxxx node test/load_test.js https://script.google.com/macros/s/…/exec 60 5 60
// 시험 중 진행 상태를 반응 속도 게임으로 바꾸고, 끝나면 시험 응답을 지우고 대기 화면으로 돌린다.
// 행사 중에는 돌리지 말 것.

const ts = () => new Date().toTimeString().slice(0, 8);

// ── 1. 설정 ────────────────────────────────────────────────
const URL_ = process.argv[2];
const DEVICES = Number(process.argv[3] || 60);
const MINUTES = Number(process.argv[4] || 5);
const BURST_AT = Number(process.argv[5] || 60) * 1000;
// 관리자 비밀번호: 환경변수 ADMIN_KEY, 없으면 저장소 맨 위 .admin_key 파일(깃에 올라가지 않음)
const keyFile = require('path').join(__dirname, '..', '.admin_key');
const KEY = process.env.ADMIN_KEY || (require('fs').existsSync(keyFile) ? require('fs').readFileSync(keyFile, 'utf8').trim() : '');
const POLL_MS = 3000, JITTER_MS = 500, BURST_SPREAD_MS = 5000, TIMEOUT_MS = 15000;
const PROGRAM = 'game_reaction', STEP = 0;
if (!URL_ || !KEY) {
  console.log('사용법: ADMIN_KEY=비밀번호 node test/load_test.js <웹앱주소> [기기 수] [분] [제출 시점(초)]');
  process.exit(1);
}
console.log(`설정 | 기기 ${DEVICES}대, ${MINUTES}분, ${BURST_AT / 1000}초에 일제 제출 | ${ts()}`);

// 호출 하나: 걸린 시간과 결과를 남긴다 (네트워크 실패는 ok:false 로 기록)
async function timed(kind, fn) {
  const t = Date.now();
  const res = await fn().then(r => r.json()).then(j => ({ net: true, body: j }), e => ({ net: false, err: String(e.name || e) }));
  return { kind, ms: Date.now() - t, ...res };
}
// 참석자 화면처럼 기기 번호(d)를 함께 보낸다 («지금 접속 중» 기록이 조회마다 생김)
const getState = id => timed('state', () => fetch(`${URL_}?a=state${id ? '&d=' + id : ''}&t=${Date.now()}`, { signal: AbortSignal.timeout(TIMEOUT_MS) }));
const post = body => timed(body.a, () => fetch(URL_, {
  method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
  body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS)
}));
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  // ── 2. 사전 확인 · 시험 문제 열기 ────────────────────────────
  const first = await getState();
  console.log(`사전 조회 | ${first.net ? '성공' : '실패 ' + first.err} | ${first.ms}ms | ${ts()}`);
  if (!first.net) process.exit(1);
  const opened = await post({ a: 'admin_set', key: KEY, program: PROGRAM, step: STEP, phase: 'open', payload: {} });
  if (!opened.net || opened.body.ok === false) { console.log('시험 문제 열기 실패:', opened.body || opened.err); process.exit(1); }
  console.log(`시험 문제 열기 | rev ${opened.body.rev} | ${ts()}`);

  // ── 3. 조회 부하 + 일제 제출 ─────────────────────────────────
  const polls = [];
  const submits = []; // 기기별 { attempts, ok, busy, ms }
  const joins = [];   // 기기별 { attempts, ok }
  const end = Date.now() + MINUTES * 60000;
  const start = Date.now();

  async function deviceLoop(i) {
    const id = 'load-' + String(i).padStart(3, '0');
    // 참가 등록: 처음 20초 안에 흩어서, 실패하면 1·2·4·8초 뒤 다시 (응답은 등록된 기기만 집계됨)
    await sleep(Math.random() * 20000);
    const j = { id, attempts: 0, ok: false };
    for (const d of [0, 1000, 2000, 4000, 8000]) {
      await sleep(d);
      j.attempts++;
      const r = await post({ a: 'join', device_id: id, team: (i % 8) + 1 });
      if (r.net && r.body.ok) { j.ok = true; break; }
    }
    joins.push(j);
    let submitted = false;
    while (Date.now() < end) {
      polls.push(await getState(id));
      // 참석자 화면과 같이: 참가 등록이 안 됐으면 조회할 때마다 다시 시도
      if (!j.ok) {
        j.attempts++;
        const r = await post({ a: 'join', device_id: id, team: (i % 8) + 1 });
        if (r.net && r.body.ok) { j.ok = true; j.lateAt = Math.round((Date.now() - start) / 1000); }
      }
      // 제출 시점이 지나면 0~5초 사이 한 번 제출 (조회와 따로 진행)
      if (!submitted && Date.now() - start >= BURST_AT) {
        submitted = true;
        (async () => {
          await sleep(Math.random() * BURST_SPREAD_MS);
          const rec = { id, attempts: 0, busy: 0, ok: false, ms: [] };
          const delays = [0, 1000, 2000, 4000];
          for (const d of delays) {
            await sleep(d);
            rec.attempts++;
            const r = await post({ a: 'submit', device_id: id, team: (i % 8) + 1, program: PROGRAM, step: STEP, value: 200 + i, extra: {} });
            rec.ms.push(r.ms);
            if (r.net && r.body.ok) { rec.ok = true; break; }
            if (r.net && r.body.reason === 'busy') rec.busy++;
            else if (r.net) { rec.reason = r.body.reason; break; } // 거절은 다시 보내지 않음
          }
          submits.push(rec);
        })();
      }
      await sleep(POLL_MS + (Math.random() * 2 - 1) * JITTER_MS);
    }
  }
  // 진행 표시 (30초마다)
  const progress = setInterval(() => {
    const failed = polls.filter(p => !p.net).length;
    console.log(`  진행 ${Math.round((Date.now() - start) / 1000)}초 | 조회 ${polls.length}건, 실패 ${failed}건 | 제출 완료 ${submits.length}/${DEVICES} | ${ts()}`);
  }, 30000);
  await Promise.all(Array.from({ length: DEVICES }, (_, i) => deviceLoop(i)));
  while (submits.length < DEVICES && BURST_AT < MINUTES * 60000) await sleep(500); // 남은 제출 기다림
  clearInterval(progress);

  // ── 4. 결과 정리 ──────────────────────────────────────────
  const pct = (a, b) => (b ? (a / b * 100).toFixed(2) : '0.00') + '%';
  const q = (arr, p) => { const s = arr.slice().sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };
  const joinRetry = joins.filter(j => j.ok && j.attempts > 1).length;
  const joinLost = joins.filter(j => !j.ok).length;
  const lateJoins = joins.filter(j => j.lateAt).map(j => j.lateAt);
  console.log(`\n[참가 등록] ${joins.length}대 | 재시도 뒤 성공 ${joinRetry}(그중 조회 중 재시도로 성공 ${lateJoins.length}, 늦어도 시작 ${lateJoins.length ? Math.max(...lateJoins) : 0}초), 최종 실패 ${joinLost} | 최대 시도 ${Math.max(...joins.map(j => j.attempts))}회 | ${ts()}`);
  const pollMs = polls.filter(p => p.net).map(p => p.ms);
  const pollFail = polls.filter(p => !p.net).length;
  console.log(`[조회] ${polls.length}건 | 실패 ${pollFail}건 (${pct(pollFail, polls.length)}) | 응답시간 중앙값 ${q(pollMs, 0.5)}ms, 95% ${q(pollMs, 0.95)}ms, 최대 ${Math.max(0, ...pollMs)}ms | ${ts()}`);

  const firstOk = submits.filter(s => s.ok && s.attempts === 1).length;
  const retryOk = submits.filter(s => s.ok && s.attempts > 1).length;
  const lost = submits.filter(s => !s.ok);
  const subMs = submits.flatMap(s => s.ms);
  const busyTotal = submits.reduce((a, s) => a + s.busy, 0);
  console.log(`[제출] ${submits.length}대 | 첫 시도 성공 ${firstOk}, 재전송 후 성공 ${retryOk}, 최종 실패 ${lost.length} | busy 응답 ${busyTotal}회 | 응답시간 중앙값 ${q(subMs, 0.5)}ms, 95% ${q(subMs, 0.95)}ms | ${ts()}`);
  if (lost.length) console.log('  최종 실패 예:', lost.slice(0, 5).map(s => `${s.id}(${s.reason || 'busy/네트워크'})`).join(', '));

  // ── 5. 저장 확인: 서버 집계에 시험 기기 응답이 모두 있는지 ──────────────
  const agg = await post({ a: 'agg', key: KEY, program: PROGRAM, step: STEP });
  const saved = agg.net ? agg.body.responses.filter(r => String(r.device).startsWith('load-')).length : -1;
  const activeNow = agg.net ? Object.values(agg.body.activeByTeam || {}).reduce((a, b) => a + b, 0) : -1;
  console.log(`[저장 확인] 서버 집계의 시험 응답 ${saved}건 / 기기 ${DEVICES}대 (${saved === DEVICES ? '전부 저장' : '⚠ 누락 있음'}) | ${ts()}`);
  console.log(`[접속 중 집계] 시험 끝난 직후 «지금 접속 중» ${activeNow}명 (기대: 시험 기기 ${DEVICES}대가 15초 안에 조회했으면 ${DEVICES}) | ${ts()}`);

  // ── 6. 판정 · 정리 ──────────────────────────────────────────
  const passPoll = pollFail / Math.max(1, polls.length) < 0.01;
  console.log(`\n판정 | 조회 실패율 1% 미만: ${passPoll ? '통과' : '미달'} | 모든 응답 저장: ${saved === DEVICES ? '통과' : '미달'} | ${ts()}`);
  await post({ a: 'redo', key: KEY, program: PROGRAM, step: STEP });
  await post({ a: 'reset', key: KEY, scope: 'load' });
  await post({ a: 'admin_set', key: KEY, program: 'lobby', step: 0, phase: 'ready', payload: {} });
  console.log(`정리 | 시험 응답 · 시험 기기 삭제, 대기 화면으로 복귀 | ${ts()}`);
})();
