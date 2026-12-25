// 실시간 서버 시험: 등록 → 열기 → 제출 → 집계 → 초기화가 규칙대로인지, 바뀐 상태가 모두에게 얼마 만에 도착하는지
// 실행: ADMIN_KEY=비밀번호 node cloudflare/test_live.mjs <서버주소> [기기 수=50] [바꾸는 횟수=10]
// 끝에 전체 초기화를 하므로 행사 중에는 돌리지 말 것
const [, , URL_, N = 50, ROUNDS = 10] = process.argv;
const KEY = process.env.ADMIN_KEY;
const n = Number(N), ts = () => new Date().toTimeString().slice(0, 8), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0;
const check = (name, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) bad++; console.log(`${ok ? '일치  ' : '불일치'} | ${name}${ok ? '' : ` | 결과 ${JSON.stringify(a)} 기대 ${JSON.stringify(b)}`}`); };
const post = b => fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(b) }).then(r => r.json());
const admin = (a, b) => post({ a, key: KEY, ...b });
const q = (arr, p) => arr.slice().sort((a, b) => a - b)[Math.min(arr.length - 1, Math.floor(arr.length * p))];

// ── 1. 초기화 · 연결 · 등록 ─────────────────────────────────────
check('비밀번호 확인', [(await post({ a: 'agg', key: 'wrong-key' })).reason, (await admin('reset', { scope: 'all' })).ok], ['auth', true]);
const phones = Array.from({ length: n }, (_, i) => ({ d: `load-${i}`, got: new Map() }));
await Promise.all(phones.map(p => new Promise((ok, no) => {
  p.ws = new WebSocket(`${URL_.replace(/^http/, 'ws')}?a=live&d=${p.d}`);
  p.ws.onmessage = e => { if (e.data === 'pong') { p.pong = true; return; } const s = JSON.parse(e.data); if (!p.got.has(s.rev)) p.got.set(s.rev, performance.now()); ok(); };
  p.ws.onerror = no;
})));
const joins = await Promise.all(phones.map((p, i) => post({ a: 'join', device_id: p.d, team: i % 13 + 1, nick: `시험${i}`, birth: 19900101 + i % 28, mbti: 'ENFP' })));
check('동시 등록', joins.filter(r => r.ok).length, n);
const ros = await admin('roster');
check('명단 · 접속 중 · MBTI', [ros.devices.length, ros.devices.filter(d => d.active).length, ros.devices.every(d => d.mbti === 'ENFP')], [n, n, true]);
console.log(`연결 · 등록 완료 | ${n}대 | ${ts()}`);

// ── 2. 상태 바꾸기: 진행자가 누른 순간부터 도착까지 ──────────────────
const push = [], press = [];
for (let k = 0; k < Number(ROUNDS); k++) {
  const t = performance.now();
  const s = await admin('admin_set', { program: 'game_reaction', step: 0, phase: k % 2 ? 'open' : 'ready', payload: {} });
  press.push(performance.now() - t);
  await sleep(400);
  phones.forEach(p => push.push(p.got.has(s.rev) ? p.got.get(s.rev) - t : Infinity));
}
check('모두 도착', push.filter(x => x === Infinity).length, 0);
console.log(`진행자 버튼 응답 | 중앙값 ${Math.round(q(press, .5))}ms, 최대 ${Math.round(Math.max(...press))}ms | ${ts()}`);
console.log(`누른 순간 → 휴대폰 도착 | 중앙값 ${Math.round(q(push, .5))}ms, 95% ${Math.round(q(push, .95))}ms, 최대 ${Math.round(Math.max(...push))}ms | ${ts()}`);

// ── 3. 동시 제출 · 집계 · 다시 하기 · 초기화 ──────────────────────
await admin('admin_set', { program: 'game_reaction', step: 0, phase: 'open', payload: {} });
const sub = await Promise.all(phones.map((p, i) => { const t = performance.now(); return post({ a: 'submit', device_id: p.d, team: i % 13 + 1, program: 'game_reaction', step: 0, value: 200 + i, extra: {} }).then(r => ({ ok: r.ok, ms: performance.now() - t })); }));
check('동시 제출', sub.filter(r => r.ok).length, n);
console.log(`제출 응답 | 중앙값 ${Math.round(q(sub.map(x => x.ms), .5))}ms, 최대 ${Math.round(Math.max(...sub.map(x => x.ms)))}ms | ${ts()}`);
const sum = r => r.map(x => x.value).sort((a, b) => a - b).reduce((a, b) => a + b, 0), want = Array.from({ length: n }, (_, i) => 200 + i).reduce((a, b) => a + b, 0);
const a1 = await admin('agg', { program: 'game_reaction', step: 0 }), a2 = await admin('agg', { program: 'game_reaction', step: 0, save: true }), a3 = await admin('agg', { program: 'game_reaction', step: 0 });
check('집계: 저장 전 · 저장 · 저장 뒤 같음', [a1, a2, a3].map(a => [a.responses.length, sum(a.responses)]), Array(3).fill([n, want]));
phones[0].ws.send('ping'); await sleep(500);
check('신호 답', phones[0].pong, true);
const old = await admin('admin_set', { program: 'lobby', step: 0, phase: 'ready', payload: {}, rev: 1 });
check('옛 rev 거절', old.reason, 'stale');
await admin('redo', { program: 'game_reaction', step: 0 });
check('다시 하기: 응답 비움', (await admin('agg', { program: 'game_reaction', step: 0 })).responses.length, 0);
if (process.env.KEEP !== '1') {
  await admin('reset', { scope: 'all' });
  check('전체 초기화: 명단 비움', (await admin('roster')).devices.length, 0);
}
phones.forEach(p => p.ws.close());
console.log(`결과 | 불일치 ${bad}건 | ${ts()}`);
process.exit(bad ? 1 : 0);
