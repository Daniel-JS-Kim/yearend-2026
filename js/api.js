// 서버 호출 모듈 (설계 문서 5장, 8장)
// - 실제 모드: config.webAppUrl 서버 호출. 실시간 서버(cloudflare/)면 연결을 열어 두고 상태를 바로 받는다,
//   Apps Script 주소(config.webAppUrlBackup)로 바꾸면 예전처럼 3초마다 조회만 한다
// - 목업 모드(?mock=1): 같은 브라우저의 localStorage 를 서버 삼아 같은 규칙으로 흉내
(function () {
  const params = new URLSearchParams(location.search);
  const MOCK = params.get('mock') === '1';

  // ── 1. 기기 쪽 저장 공간 ─────────────────────────────────────
  // 목업 모드는 탭마다 다른 기기로 보이도록 sessionStorage 를 쓴다
  const deviceStore = MOCK ? sessionStorage : localStorage;
  const store = {
    get: k => JSON.parse(deviceStore.getItem(k) || 'null'),
    set: (k, v) => deviceStore.setItem(k, JSON.stringify(v)),
    del: k => deviceStore.removeItem(k),
    keys: () => Object.keys(deviceStore)
  };

  // 기기 번호: 목업에서 &dev=이름 이 있으면 그 이름
  function makeUUID() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  let deviceId = (MOCK && params.get('dev')) || store.get('device_id');
  if (!deviceId) deviceId = makeUUID();
  store.set('device_id', deviceId);

  // ── 2. 설정 · 데이터 불러오기 ────────────────────────────────
  const data = { config: null, games: null, answers: null };
  async function loadData() {
    const get = p => fetch(p, { cache: 'no-cache' }).then(r => r.json());
    data.config = await get('data/config.json');
    // 팀 목록 (2026-12-14): teams 가 있으면 팀 수는 그 길이
    // 2026-12-24: 게임 팀(teams)은 식당 테이블, 팀별 소회(talkTeams)는 소속팀(depts)이다. talkTeams 가 없으면 depts 를 쓴다(테이블 이름은 쓰지 않는다)
    const c = data.config;
    if (Array.isArray(c.teams) && c.teams.length) c.teamCount = c.teams.length;
    if (!Array.isArray(c.depts)) c.depts = [];
    if (!Array.isArray(c.talkTeams) || !c.talkTeams.length) c.talkTeams = c.depts.slice();
    data.games = await get('data/games.json');
    if (MOCK) {
      data.answers = await get('data/answers_mock.json');
      // 목업 서버의 운세 뽑기용 문구 번호 (실제 서버는 시트에 문구 수를 둔다)
      data.fortuneIds = (await get('data/fortunes.json')).map(f => f.id);
    }
    return data;
  }

  // ── 3. 목업 서버: localStorage 를 시트 대신 쓴다 ────────────────
  const M = {
    read: k => JSON.parse(localStorage.getItem('mock_' + k) || 'null'),
    write: (k, v) => localStorage.setItem('mock_' + k, JSON.stringify(v))
  };
  function mockDefaultState() {
    return { rev: 0, program: 'opening', step: 0, phase: 'ready', phaseAt: Date.now(), payload: {}, live: {}, epoch: 0, devEpoch: 0, cleared: {} };
  }
  function mockTotals() {
    const results = M.read('results') || {};
    const lists = Object.keys(results).map(k => results[k]);
    return Scoring.totals(data.config.teamCount, lists, M.read('adjustments') || []);
  }
  const mockServer = {
    state(b) {
      // 기기 번호가 오면 마지막 조회 시각을 남긴다 («지금 접속 중» 집계용)
      if (b && b.d) M.write('hb', Object.assign(M.read('hb') || {}, { [b.d]: Date.now() }));
      return Object.assign({}, M.read('state') || mockDefaultState(), { now: Date.now() });
    },
    join(b) {
      const devices = M.read('devices') || {};
      const prev = devices[b.device_id];
      // 이름 10자 · 한마디 40자 같은 정리 규칙, 소속팀은 0..목록 길이 (실제 서버와 같게)
      const clean = (v, max) => (typeof v === 'string' ? Array.from(v.replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/^[=+\-@]+/, '').trim()).slice(0, max).join('') : '');
      const dept = b.dept === undefined || b.dept === null ? 0 : Number(b.dept);
      if (!(dept === Math.floor(dept) && dept >= 0 && dept <= (data.config.depts || []).length)) return { ok: false, reason: 'invalid' };
      const birth = b.birth === undefined || b.birth === null ? 0 : Number(b.birth);
      if (birth !== 0 && !Scoring.validBirth(birth)) return { ok: false, reason: 'invalid' };
      const mbti = b.mbti || '';
      if (mbti !== '' && !Scoring.validMbti(mbti)) return { ok: false, reason: 'invalid' };
      const nick = clean(b.nick, 10);
      devices[b.device_id] = { team: b.team, nick, dept, word: clean(b.word, 40), birth, mbti, joined_at: prev ? prev.joined_at : Date.now(), last_join_at: Date.now() };
      M.write('devices', devices);
      return { ok: true };
    },
    submit(b) {
      const s = mockServer.state();
      const same = s.program === b.program && s.step === b.step;
      const lateOk = s.phase === 'closed' && Date.now() - s.phaseAt <= data.config.lateAcceptMs;
      if (!same || !(s.phase === 'open' || lateOk)) return { ok: false, reason: 'closed' };
      // 자동 마감 시각이 지나고 10초가 넘으면 거절 (실제 서버와 같게)
      if (s.payload && s.payload.closeAt && Date.now() > s.payload.closeAt + data.config.lateAcceptMs) return { ok: false, reason: 'closed' };
      // 드레스코드 투표: 후보가 있으면 후보 번호(1..후보 수)만 (실제 서버와 같게)
      if (b.program === 'vote' && s.payload && Array.isArray(s.payload.candidates) && !(b.value >= 1 && b.value <= s.payload.candidates.length)) return { ok: false, reason: 'invalid' };
      // 같은 기기 · 같은 문제는 마지막 것만 남긴다
      const resp = M.read('responses') || {};
      resp[`${b.program}|${b.step}|${b.device_id}`] = { ts: Date.now(), device_id: b.device_id, team: b.team, program: b.program, step: b.step, value: b.value, extra: b.extra || {} };
      M.write('responses', resp);
      return { ok: true };
    },
    admin_set(b) {
      const s = mockServer.state();
      // 관리자가 본 rev 와 다르면 거절 (실제 서버와 같게)
      if (b.rev !== undefined && Number(b.rev) !== s.rev) return { ok: false, reason: 'stale', state: s };
      const moved = s.program !== b.program || s.step !== b.step;
      const next = {
        rev: s.rev + 1, program: b.program, step: b.step, phase: b.phase,
        phaseAt: (moved || s.phase !== b.phase) ? Date.now() : s.phaseAt,
        payload: b.payload || {},
        live: (moved || b.clearLive) ? {} : (s.live || {}),
        devEpoch: s.devEpoch || 0,
        epoch: s.epoch || 0,
        cleared: Object.assign({}, s.cleared)
      };
      if (b.clearedKey) next.cleared[b.clearedKey] = Date.now();
      // 시작 · 자동 마감 · 결과 자동 공개 시각 (실제 서버 adminSetLocked 와 같게)
      const now = Date.now();
      const cd = Number(b.countdownMs || 0), openMs = Number(b.openMs || 0), waitMs = Number(b.resultWaitMs || 0);
      if (b.phase === 'open' && (s.phase !== 'open' || moved)) {
        const useCd = cd > 0 && cd <= 10000;
        const start = now + (useCd ? cd : 0);
        if (useCd) next.payload.startAt = start;
        if (openMs > 0 && openMs <= 600000) next.payload.closeAt = start + openMs;
      }
      if (b.phase === 'closed' && (s.phase !== 'closed' || moved) && waitMs > 0 && waitMs <= 15000) next.payload.resultAt = now + waitMs;
      // 결과 공개: 문제별 점수를 덮어쓰고(두 번 눌러도 한 번만 반영) 누적 점수를 붙인다
      if (b.phase === 'result' && next.payload.result) {
        if (next.payload.result.ranks) {
          const results = M.read('results') || {};
          results[`${b.program}|${b.step}`] = next.payload.result.ranks.map(r => ({ team: r.team, points: r.points }));
          M.write('results', results);
        }
        next.payload.result.totals = mockTotals();
      }
      M.write('state', next);
      M.write('log', (M.read('log') || []).concat([{ ts: Date.now(), action: 'admin_set', detail: `${b.program} ${b.step} ${b.phase}` }]));
      return next;
    },
    agg(b) {
      const devices = M.read('devices') || {};
      const devicesByTeam = {};
      Object.keys(devices).forEach(d => { const t = devices[d].team; devicesByTeam[t] = (devicesByTeam[t] || 0) + 1; });
      const hb = M.read('hb') || {};
      const activeByTeam = {};
      Object.keys(devices).forEach(d => { if (Date.now() - (hb[d] || 0) <= 15000) { const t = devices[d].team; activeByTeam[t] = (activeByTeam[t] || 0) + 1; } });
      const resp = M.read('responses') || {};
      const key = data.answers && { game_quiz: 'quiz', game_zoom: 'zoom', game_price: 'price' }[b.program];
      let answer = key ? (data.answers[key] || [])[b.step] : undefined;
      // 가격: 제품별 가격 배열이면 합계가 정답 (실제 서버와 같게)
      let answerItems;
      if (Array.isArray(answer)) { answerItems = answer.map(Number); answer = answerItems.reduce((s, x) => s + x, 0); }
      // 실제 서버와 같게: 등록된 기기만, 다시 하기로 지운 시각 이후 응답만
      const cur = mockServer.state();
      const clearedAt = (cur.cleared || {})[`${b.program}|${b.step}`] || 0;
      // 짝꿍 찾기 판정 (실제 서버와 같게)
      const pairs = (b.program === 'fortune' && Number(b.step) === 1 && cur.program === 'fortune' && cur.payload) ? cur.payload.pairs : null;
      const responses = Object.keys(resp).map(k => resp[k])
        .filter(r => r.program === b.program && r.step === b.step && devices[r.device_id] && r.ts >= clearedAt)
        .map(r => {
          const row = { device: r.device_id, team: r.team, nick: (devices[r.device_id] || {}).nick || '', ts: r.ts, value: r.value, extra: r.extra };
          if (answer !== undefined && b.program === 'game_price') row.error = Math.abs(r.value - answer);
          else if (answer !== undefined) row.correct = r.extra.choice === answer;
          if (pairs) {
            const k2 = Scoring.nameKey(r.extra && r.extra.name);
            row.correct = !!pairs[r.device_id] && k2 !== '' && k2 === Scoring.nameKey((devices[pairs[r.device_id].p] || {}).nick);
          }
          return row;
        });
      return { devicesByTeam, activeByTeam, responses, answer, answerItems, totals: mockTotals(), drawCount: Object.keys(M.read('draws') || {}).length,
        birthCount: Object.keys(devices).filter(d => devices[d].birth > 0).length };
    },
    // 명단 (실제 서버 roster 와 같게): 팀 · 이름 · 접속 중 · 뽑은 운세 번호
    roster() {
      const devices = M.read('devices') || {};
      const hb = M.read('hb') || {};
      const draws = M.read('draws') || {};
      return { ok: true, devices: Object.keys(devices).map(d => ({ device: d, team: devices[d].team, nick: devices[d].nick || '',
        active: Date.now() - (hb[d] || 0) <= 15000, fid: draws[d] ? draws[d].fortune_id : null,
        dept: devices[d].dept || 0, word: devices[d].word || '', birth: devices[d].birth || 0, mbti: devices[d].mbti || '' })) };
    },
    // 드레스코드 사진 (실제 서버 photos.js 와 같게)
    photo(b) {
      const s = mockServer.state();
      if (s.program !== 'dress' || s.phase === 'result') return { ok: false, reason: 'closed' };
      if (!((M.read('devices') || {})[b.device_id] || {}).nick) return { ok: false, reason: 'join' };
      M.write('photos', (M.read('photos') || []).filter(x => x.device !== b.device_id).concat([{ id: makeUUID(), device: b.device_id, data: b.data, ok: 1, at: Date.now() }]));
      return { ok: true };
    },
    photos() {
      const devices = M.read('devices') || {};
      return { ok: true, photos: (M.read('photos') || []).filter(x => devices[x.device])
        .map(x => ({ id: x.id, ok: x.ok, at: x.at, team: devices[x.device].team, nick: devices[x.device].nick })) };
    },
    photo_set(b) { M.write('photos', (M.read('photos') || []).map(x => (b.ids.includes(x.id) ? Object.assign(x, { ok: b.ok ? 1 : 0 }) : x))); return mockServer.photos(); },
    photo_del(b) { M.write('photos', (M.read('photos') || []).filter(x => !b.ids.includes(x.id))); return mockServer.photos(); },
    // 운세 뽑기: 같은 기기는 처음 문구, 아니면 아직 안 뽑힌 문구 중 하나(모두 뽑혔으면 전체에서)
    draw(b) {
      const draws = M.read('draws') || {};
      if (draws[b.device_id]) return { fortune_id: draws[b.device_id].fortune_id };
      const ids = (data.fortuneIds || []);
      const used = new Set(Object.keys(draws).map(d => draws[d].fortune_id));
      const unused = ids.filter(id => !used.has(id));
      const pool = unused.length ? unused : ids;
      const id = pool[Math.floor(Math.random() * pool.length)];
      draws[b.device_id] = { ts: Date.now(), fortune_id: id };
      M.write('draws', draws);
      return { fortune_id: id };
    },
    score(b) {
      M.write('adjustments', (M.read('adjustments') || []).concat([{ ts: Date.now(), team: b.team, delta: b.delta }]));
      return mockTotals();
    },
    redo(b) {
      const cur = mockServer.state();
      if (b.rev !== undefined && Number(b.rev) !== cur.rev) return { ok: false, reason: 'stale', state: cur };
      const resp = M.read('responses') || {};
      Object.keys(resp).forEach(k => { if (resp[k].program === b.program && resp[k].step === b.step) delete resp[k]; });
      M.write('responses', resp);
      const results = M.read('results') || {};
      delete results[`${b.program}|${b.step}`];
      M.write('results', results);
      return mockServer.admin_set({ program: b.program, step: b.step, phase: 'ready', payload: b.payload || {},
        clearLive: true, clearedKey: `${b.program}|${b.step}` });
    },
    reset(b) {
      if (b.scope === 'step') {
        const s = mockServer.state();
        return mockServer.redo({ program: s.program, step: s.step });
      }
      // 접속 기기 목록 비우기: devEpoch 를 올려 열려 있는 휴대폰이 다시 등록하게 한다
      if (b.scope === 'devices') {
        ['devices', 'photos'].forEach(k => localStorage.removeItem('mock_' + k));
        const st = mockServer.state();
        st.devEpoch = (st.devEpoch || 0) + 1;
        M.write('state', st);
        return { ok: true };
      }
      // 전체 리셋 (실제 서버와 같게): 참가자까지 지우고 epoch · devEpoch 를 올린다
      ['responses', 'results', 'adjustments', 'draws', 'log', 'devices', 'photos'].forEach(k => localStorage.removeItem('mock_' + k));
      const s = mockDefaultState();
      const old = mockServer.state();
      s.rev = old.rev + 1;
      s.devEpoch = (old.devEpoch || 0) + 1;
      s.epoch = (old.epoch || 0) + 1;
      M.write('state', s);
      return { ok: true };
    }
  };

  // ── 4. 호출: 목업이면 목업 서버, 아니면 Apps Script ────────────────
  // POST 는 text/plain 으로 보낸다 (application/json 은 사전 요청이 생겨 Apps Script 가 못 받음)
  function fetchWithTimeout(url, opts, ms) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    return fetch(url, Object.assign({ signal: ctl.signal }, opts)).then(r => { clearTimeout(t); return r.json(); },
      err => { clearTimeout(t); return Promise.reject(err); });
  }
  function call(action, body) {
    if (MOCK) return Promise.resolve(mockServer[action](body || {}));
    const url = data.config.webAppUrl;
    if (action === 'state') return fetchWithTimeout(`${url}?a=state${body && body.d ? '&d=' + encodeURIComponent(body.d) : ''}&t=${Date.now()}`, {}, 8000);
    return fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ a: action }, body))
    }, action === 'photo' ? 40000 : 12000).then(res => {
      // 서버가 잠금을 못 얻으면(busy) 네트워크 실패와 똑같이 다시 보내게 한다
      if (res && res.ok === false && res.reason === 'busy') return Promise.reject(new Error('busy'));
      return res;
    });
  }

  // ── 4-1. 실시간 연결 (2026-12-25): 상태가 바뀌는 순간 서버가 보내 준다 ──────
  // 5초마다 신호(ping)를 보내고 12초 동안 답이 없으면 끊고 다시 잇는다. 이어져 있지 않을 때는 화면이 예전처럼 조회한다
  const realtime = () => !MOCK && !/script\.google\.com/.test(data.config.webAppUrl);
  let live = null, liveSeen = 0, liveTimer = null, onLiveState = null;
  const liveOk = () => !!live && live.readyState === 1 && Date.now() - liveSeen < 12000;
  function openLive() {
    clearTimeout(liveTimer);
    if (live) { live.onclose = live.onmessage = null; live.close(); }
    const ws = live = new WebSocket(`${data.config.webAppUrl.replace(/^http/, 'ws')}?a=live&d=${encodeURIComponent(deviceId)}`);
    liveSeen = Date.now();
    ws.onmessage = e => { liveSeen = Date.now(); if (e.data !== 'pong') onLiveState(JSON.parse(e.data)); };
    ws.onclose = () => { live = null; liveTimer = setTimeout(openLive, 1000 + Math.random() * 2000); };
  }
  function startLive(onState) {
    if (!realtime()) return;
    onLiveState = onState;
    openLive();
    setInterval(() => {
      if (!live || document.visibilityState !== 'visible') return;
      if (Date.now() - liveSeen > 12000) openLive();
      else if (live.readyState === 1) live.send('ping');
    }, 5000);
    // 화면이 다시 켜지면: 그동안 끊겼을 수 있으니 새로 잇는다
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') openLive(); });
  }

  // 1·2·4초 간격으로 세 번까지 다시 부른다 (참가 등록 · 운세 뽑기 · 관리자 호출)
  function callRetry(action, body) {
    const delays = [1000, 2000, 4000];
    const attempt = n => call(action, body).catch(err => {
      if (n >= delays.length) return Promise.reject(err);
      return new Promise(r => setTimeout(r, delays[n])).then(() => attempt(n + 1));
    });
    return attempt(0);
  }

  // ── 5. 재전송 대기열 (8-2) ───────────────────────────────────
  // 같은 문제의 응답은 하나만 둔다. 서버가 ok 든 거절이든 답하면 지운다.
  // 네트워크 실패는 1·2·4초 뒤 다시 보내고, 그 뒤에는 flush() 가 불릴 때마다 다시 보낸다.
  const listeners = [];
  const queue = () => store.get('queue') || {};
  const notify = ev => listeners.forEach(fn => fn(ev, Object.keys(queue()).length));
  const sending = {};

  function sendOne(key, tries) {
    const item = queue()[key];
    if (!item || sending[key]) return;
    sending[key] = true;
    call('submit', item).then(res => {
      sending[key] = false;
      const q = queue();
      // 보내는 사이 새 응답으로 바뀌었으면 그대로 두고 다시 보낸다
      if (q[key] && q[key].qid !== item.qid) return sendOne(key, 0);
      delete q[key];
      store.set('queue', q);
      notify(res.ok ? { type: 'saved', item } : { type: 'rejected', item, reason: res.reason });
    }, () => {
      sending[key] = false;
      notify({ type: 'retrying', item });
      const delays = [1000, 2000, 4000];
      if (tries < delays.length) setTimeout(() => sendOne(key, tries + 1), delays[tries]);
    });
  }
  // flush 로 다시 보낼 때는 1·2·4초 단계를 다시 밟지 않는다(tries = 3)
  function flush() {
    Object.keys(queue()).forEach(k => sendOne(k, 3));
  }

  function submit(body) {
    const key = `${body.program}|${body.step}`;
    const q = queue();
    q[key] = Object.assign({}, body, { device_id: deviceId, qid: makeUUID() });
    store.set('queue', q);
    notify({ type: 'queued', item: q[key] });
    sendOne(key, 0);
  }
  window.addEventListener('online', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') flush(); });

  // ── 6. 밖으로 내보내는 것 ─────────────────────────────────────
  window.Api = {
    MOCK, deviceId, store, data, loadData,
    // 상태 조회 때 기기 번호를 함께 보내 «지금 접속 중» 으로 잡히게 한다
    realtime, startLive, liveOk,
    getState: () => call('state', { d: deviceId }),
    join: (team, nick, dept, word, birth, mbti) => callRetry('join', { device_id: deviceId, team, nick: nick || '', dept: dept || 0, word: word || '', birth: birth || 0, mbti: mbti || '' }).catch(() => null),
    submit, flush,
    pendingCount: () => Object.keys(queue()).length,
    onQueue: fn => listeners.push(fn),
    // 드레스코드 사진: 새 서버(또는 목업)에서만. 옛 Apps Script 로 되돌리면 이름만으로 진행한다
    photoOn: () => MOCK || realtime(),
    sendPhoto: (d, thumb) => callRetry('photo', { device_id: deviceId, data: d, thumb }).catch(() => ({ ok: false, reason: 'net' })),
    photoUrl: (id, small) => (MOCK ? ((M.read('photos') || []).find(x => x.id === id) || {}).data || '' : `${data.config.webAppUrl}?a=photo&id=${encodeURIComponent(id)}${small ? '&s=1' : ''}`),
    draw: () => callRetry('draw', { device_id: deviceId }),
    // 관리자 호출: 비밀번호가 틀리면 저장값을 지우고 로그인 화면으로
    admin: (action, body) => callRetry(action, Object.assign({ key: sessionStorage.getItem('admin_key') }, body)).then(res => {
      if (res && res.ok === false && res.reason === 'auth') {
        sessionStorage.removeItem('admin_key');
        location.reload();
        return new Promise(() => {});
      }
      return res;
    })
  };
})();
