// 순위 · 점수 계산 (설계 문서 7장)
// 관리자 화면(브라우저)과 Node 시험 스크립트가 같은 파일을 쓴다.
(function (root) {

  // ── 기본 설정 (config.json 의 scoring 으로 덮어씀) ─────────────
  const DEFAULT_RULES = {
    rankPoints: [10, 7, 5, 3], // 1~4위 점수
    otherPoints: 1,            // 5위 이하
    excludedPoints: 0,         // 응답 부족으로 빠진 조
    minResponses: 2            // 평균을 낼 최소 응답 수
  };

  // 게임별 기록 방식: 무엇을 평균 내는지, 큰 값이 좋은지, 반올림 자리수
  const GAME_RULES = {
    game_reaction: { higherBetter: false, decimals: 0 },  // 평균 ms
    game_ten:      { higherBetter: false, decimals: 2 },  // 평균 오차(초)
    game_shake:    { higherBetter: true,  decimals: 1 },  // 평균 횟수
    game_quiz:     { higherBetter: true,  decimals: 1 },  // 정답률(%)
    game_zoom:     { higherBetter: true,  decimals: 1 },  // 평균 개인 점수
    game_price:    { higherBetter: false, decimals: 0 },  // 평균 오차(원), 사람마다 답함
    match:         { higherBetter: true,  decimals: 1 }   // 짝꿍 찾기: 찾은 비율(%)
  };

  // 반올림: 화면에 보이는 자리수로 맞춘 뒤 비교한다 (7-0)
  // 소수 표기 문자열로 자리를 옮겨 부동소수점 오차(0.075*100 = 7.4999…)를 피한다
  function round(x, decimals) {
    return Number(Math.round(Number(x + 'e' + decimals)) + 'e-' + decimals);
  }

  // 개인 기록 하나 → 조 평균에 들어갈 값
  // 응답 형식: { device, team, value, extra, correct, error }
  function personalRecord(program, r) {
    if (program === 'game_reaction') return r.value;                    // ms
    if (program === 'game_ten') return round(Math.abs(r.value - 10), 2); // 오차(초), 기록이 0.01초 단위
    if (program === 'game_shake') return (r.extra && r.extra.unsupported) ? null : r.value;
    if (program === 'game_quiz') return r.correct ? 100 : 0;            // 평균 내면 정답률(%)
    if (program === 'game_zoom') return r.correct ? Math.max(0, 100 - r.value * 5) : 0; // value = 소요 초
    if (program === 'game_price') return typeof r.error === 'number' ? r.error : null;  // 정답과의 차이(원)
    if (program === 'match') return r.correct ? 100 : 0;                // 평균 내면 찾은 비율(%)
    return null;
  }

  // 조별 기록 → 순위 · 점수 (같은 기록은 같은 순위, 다음 순위는 건너뜀: 1·1·3)
  function rankTeams(records, higherBetter, rules) {
    const list = Object.keys(records).map(t => ({ team: Number(t), record: records[t] }));
    list.sort((a, b) => higherBetter ? b.record - a.record : a.record - b.record);
    list.forEach((row, i) => {
      // 앞 조와 기록이 같으면 같은 순위, 아니면 (앞에 있는 조 수 + 1)위
      row.rank = (i > 0 && row.record === list[i - 1].record) ? list[i - 1].rank : i + 1;
      row.points = row.rank <= rules.rankPoints.length ? rules.rankPoints[row.rank - 1] : rules.otherPoints;
    });
    return list;
  }

  // 미니게임 한 문제의 결과 → payload.result (4-3)
  function scoreGame(program, responses, rulesIn) {
    const rules = Object.assign({}, DEFAULT_RULES, rulesIn || {});
    const g = GAME_RULES[program];

    // 개인 기록 → 조 평균 (가격 맞히기도 2026-12-12 부터 사람마다 답하고 조는 평균 오차)
    const byTeam = {};
    let best = null;
    responses.forEach(r => {
      const rec = personalRecord(program, r);
      if (rec === null || rec === undefined) return;
      (byTeam[r.team] = byTeam[r.team] || []).push(rec);
      // 개인 최고 기록 (퀴즈 · 짝꿍 찾기는 맞음/틀림뿐이라 표시하지 않음)
      if (program !== 'game_quiz' && program !== 'match') {
        const rr = round(rec, g.decimals);
        const better = !best || (g.higherBetter ? rr > best.record : rr < best.record);
        // id: 전체 기기 번호 (휴대폰이 자기 기록인지 비교), device: 앞 4자리 (진행자 표시용)
        // ids: 같은 최고 기록을 낸 기기 모두 (동점이면 모두에게 «최고 기록» 을 알린다)
        if (better) best = { id: String(r.device), ids: [String(r.device)], device: String(r.device).slice(0, 4), record: rr };
        else if (rr === best.record) best.ids.push(String(r.device));
      }
    });

    const records = {};
    const excluded = [];
    Object.keys(byTeam).forEach(t => {
      const arr = byTeam[t];
      if (arr.length < rules.minResponses) { excluded.push(Number(t)); return; }
      records[t] = round(arr.reduce((s, x) => s + x, 0) / arr.length, g.decimals);
    });
    excluded.sort((a, b) => a - b);
    return { ranks: rankTeams(records, g.higherBetter, rules), excluded: excluded, best: best };
  }

  // 우수 조 투표: 조별 득표 수와 상위 2개조(공동이면 함께) (7-1)
  function scoreVote(responses) {
    const counts = {};
    responses.forEach(r => { counts[r.value] = (counts[r.value] || 0) + 1; });
    const list = Object.keys(counts).map(t => ({ team: Number(t), votes: counts[t] }));
    list.sort((a, b) => b.votes - a.votes || a.team - b.team);
    list.forEach((row, i) => {
      row.rank = (i > 0 && row.votes === list[i - 1].votes) ? list[i - 1].rank : i + 1;
    });
    return { votes: list, top: list.filter(row => row.rank <= 2) };
  }

  // 후보 투표 (2026-12-24 드레스코드): 후보마다 득표 수 · 순위. 표가 없는 후보도 0표로 넣는다
  // value = 후보 번호(1부터). top = 표를 받은 3위 안 (공동이면 함께)
  function scoreCandidates(responses, candidates) {
    const list = (candidates || []).map((name, i) => ({ idx: i + 1, name: name, votes: 0 }));
    responses.forEach(r => { const row = list[Number(r.value) - 1]; if (row) row.votes++; });
    list.sort((a, b) => b.votes - a.votes || a.idx - b.idx);
    list.forEach((row, i) => {
      row.rank = (i > 0 && row.votes === list[i - 1].votes) ? list[i - 1].rank : i + 1;
    });
    return { votes: list, top: list.filter(row => row.rank <= 3 && row.votes > 0) };
  }
  // 시상으로 넘길 n명: 득표 순으로 확실한 사람(sure)과, 마지막 자리를 두고 동점인 사람(tied, 진행자가 고른다)
  function pickTop(votes, n) {
    const got = (votes || []).filter(v => v.votes > 0);
    if (got.length <= n) return { sure: got.map(v => v.name), tied: [] };
    const cut = got[n - 1].votes;
    if (got[n].votes !== cut) return { sure: got.slice(0, n).map(v => v.name), tied: [] };
    return { sure: got.filter(v => v.votes > cut).map(v => v.name), tied: got.filter(v => v.votes === cut).map(v => v.name) };
  }
  // 누적 점수 → 팀 순위 (점수 높은 순, 같으면 같은 순위). 시상의 레크레이션 1 · 2 · 3위
  function rankTotals(totalsByTeam, teamCount) {
    const list = [];
    for (let t = 1; t <= teamCount; t++) list.push({ team: t, points: Number((totalsByTeam || {})[t] || 0) });
    list.sort((a, b) => b.points - a.points || a.team - b.team);
    list.forEach((row, i) => {
      row.rank = (i > 0 && row.points === list[i - 1].points) ? list[i - 1].rank : i + 1;
    });
    return list;
  }

  // 밸런스 게임 한 문제 판정 (7-6)
  // prevSurvivors: 직전 생존 기기 목록. 첫 문제(step 0)면 null → 응답한 기기 전체가 참가 대상
  function scoreBalance(prevSurvivors, responses, isLastStep) {
    const choice = {};
    responses.forEach(r => { choice[r.device] = r.value; });
    const eligible = prevSurvivors ? prevSurvivors : Object.keys(choice);

    // 생존 대상 중 고른 기기만 센다 (고르지 않은 기기는 탈락)
    const a = eligible.filter(d => choice[d] === 'a');
    const b = eligible.filter(d => choice[d] === 'b');
    let survivors;
    if (a.length === b.length || a.length === 0 || b.length === 0) survivors = a.concat(b);
    else survivors = a.length < b.length ? a : b;

    // 생존자 0명이면 이 문제는 없던 것으로
    const voided = survivors.length === 0;
    if (voided) survivors = eligible.slice();

    return {
      countA: a.length, countB: b.length, voided: voided,
      survivors: survivors.sort(),
      finished: survivors.length <= 3 || !!isLastStep
    };
  }

  // 밸런스 게임 확인 번호: 기기 번호 → 4자리 숫자 (FNV-1a 해시)
  function confirmCode(deviceId) {
    let h = 0x811c9dc5;
    const s = String(deviceId);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return String(h % 10000).padStart(4, '0');
  }

  // 조별 누적 점수 = results 의 점수 합 + 수동 조정 합 (4-1)
  // teamPointsList: [{team, points}, ...] 를 문제마다 모은 배열, adjustments: [{team, delta}]
  function totals(teamCount, teamPointsList, adjustments) {
    const sum = {};
    for (let t = 1; t <= teamCount; t++) sum[t] = 0;
    teamPointsList.forEach(list => list.forEach(row => { sum[row.team] += row.points; }));
    (adjustments || []).forEach(a => { sum[a.team] += a.delta; });
    return sum;
  }

  // 개인 순위 (게임별 결과 화면의 «개인 TOP 5 · 내 순위»)
  // 응답 형식: { device, team, nick, value, extra, correct }
  // 돌려주는 것: { label, unit, top: [{rank, nick, team, record}], rankOf: {device: {rank, record}}, total } 또는 null
  const PERSONAL = {
    game_reaction: { label: '반응 속도', unit: 'ms', higherBetter: false, decimals: 0, rec: r => r.value },
    game_ten:      { label: '10초에 가까운 순', unit: '초 차이', higherBetter: false, decimals: 2, rec: r => Math.abs(r.value - 10) },
    game_shake:    { label: '많이 흔든 순', unit: '회', higherBetter: true, decimals: 0,
                     rec: r => (r.extra && r.extra.unsupported) ? null : r.value },
    game_zoom:     { label: '개인 점수', unit: '점', higherBetter: true, decimals: 1,
                     rec: r => (r.correct ? Math.max(0, 100 - r.value * 5) : 0) },
    // 가격: 정답(정가 합계)과의 차이가 작은 순
    game_price:    { label: '정답에 가까운 순', unit: '원 차이', higherBetter: false, decimals: 0,
                     rec: r => typeof r.error === 'number' ? r.error : null },
    // 퀴즈: 정답자만, 문제가 뜬 뒤 제출까지 빨리 한 순
    game_quiz:     { label: '정답자 빠른 순', unit: '초', higherBetter: false, decimals: 2,
                     rec: r => (r.correct && r.extra && typeof r.extra.ms === 'number') ? r.extra.ms / 1000 : null },
    // 짝꿍 찾기: 찾은 사람만, 걸린 초가 작은 순
    match:         { label: '짝꿍을 빨리 찾은 순', unit: '초', higherBetter: false, decimals: 1,
                     rec: r => (r.correct && typeof r.value === 'number') ? r.value : null }
  };
  function personalRanks(program, responses, topN) {
    const rule = PERSONAL[program];
    if (!rule) return null;
    const list = [];
    responses.forEach(r => {
      const rec = rule.rec(r);
      if (rec === null || rec === undefined || !isFinite(rec)) return;
      list.push({ device: String(r.device), nick: r.nick || '', team: r.team, record: round(rec, rule.decimals) });
    });
    list.sort((a, b) => rule.higherBetter ? b.record - a.record : a.record - b.record);
    // 같은 기록은 같은 순위, 다음 순위는 건너뜀 (1·1·3)
    list.forEach((row, i) => { row.rank = (i > 0 && row.record === list[i - 1].record) ? list[i - 1].rank : i + 1; });
    const rankOf = {};
    list.forEach(row => { rankOf[row.device] = { rank: row.rank, record: row.record }; });
    return {
      label: rule.label, unit: rule.unit, total: list.length, rankOf,
      top: list.filter(row => row.rank <= (topN || 5)).slice(0, 8).map(row => ({ rank: row.rank, nick: row.nick, team: row.team, record: row.record, device: row.device }))
    };
  }

  // 밸런스 게임 집계 (2026-12-13, 탈락 없음): 전체 A · B 수와 조별 A · B 수
  function tallyBalance(responses, teamCount) {
    const byTeam = [];
    for (let t = 1; t <= (teamCount || 8); t++) byTeam.push({ team: t, a: 0, b: 0 });
    let countA = 0, countB = 0;
    responses.forEach(r => {
      if (r.value !== 'a' && r.value !== 'b') return;
      if (r.value === 'a') countA++; else countB++;
      const row = byTeam[Number(r.team) - 1];
      if (row) row[r.value]++;
    });
    return { countA, countB, byTeam };
  }

  // 밸런스 게임 조별 일치율 (2026-12-24): 팀원 중 많은 쪽(A 또는 B)을 고른 비율(%). 높을수록 좋음
  // 응답이 minResponses 명 미만인 팀은 순위에서 빠진다. 돌려주는 것: { ranks, excluded } (scoreGame 과 같은 모양)
  function scoreBalanceTeams(responses, rulesIn) {
    const rules = Object.assign({}, DEFAULT_RULES, rulesIn || {});
    const cnt = {};
    responses.forEach(r => {
      if (r.value !== 'a' && r.value !== 'b') return;
      const c = (cnt[r.team] = cnt[r.team] || { a: 0, b: 0 });
      c[r.value]++;
    });
    const records = {};
    const excluded = [];
    Object.keys(cnt).forEach(t => {
      const n = cnt[t].a + cnt[t].b;
      if (n < rules.minResponses) { excluded.push(Number(t)); return; }
      records[t] = round(Math.max(cnt[t].a, cnt[t].b) / n * 100, 1);
    });
    excluded.sort((a, b) => a - b);
    return { ranks: rankTeams(records, true, rules), excluded };
  }

  // 기록 표시: 1,000 이상은 세 자리마다 쉼표 (가격 차이 · 반응 ms)
  function fmt(v) {
    return (typeof v === 'number' && Math.abs(v) >= 1000) ? v.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) : v;
  }

  // ── 2026-12-14 추가 ───────────────────────────────────────────
  // 팀 이름: config.teams 의 t번째, 없으면 «t팀»
  function teamName(config, t) {
    return (config && Array.isArray(config.teams) && config.teams[t - 1]) || `${t}팀`;
  }

  // 0..n-1 을 섞은 순서 (Fisher–Yates). rand 를 고정하면 시험에서 결과가 정해진다
  function shuffledIndexes(n, rand) {
    const r = rand || Math.random;
    const a = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  // 팀별 소회 순서: order 가 0..n-1 순열이면 그 순서대로, 아니면 teams 그대로
  function talkOrder(teams, order) {
    const n = teams.length;
    const ok = Array.isArray(order) && order.length === n &&
      new Set(order).size === n && order.every(i => Number.isInteger(i) && i >= 0 && i < n);
    return ok ? order.map(i => teams[i]) : teams.slice();
  }

  // 이름 비교 키: 띄어쓰기를 모두 빼고 소문자 (서버 Code.gs 의 nameKey 와 같게)
  function nameKey(s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); }
  // 이름 해시: nameKey 의 FNV-1a 32비트를 16진 8자리로 (휴대폰이 짝꿍 이름을 바로 확인, 이름 자체는 내려보내지 않음)
  function nameHash(s) {
    const k = nameKey(s);
    let h = 0x811c9dc5;
    for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  }

  // 짝꿍 짓기: people = [{ device, team, nick, fid }]
  // 섞은 순서로 둘씩 서로 짝, 홀수면 마지막 세 명이 A→B→C→A. 같은 팀을 찾게 되는 연결(방향 있음) 수가
  // 가장 적은 섞음을 tries 번 안에서 고른다(0이면 바로 멈춤). 돌려주는 것: { 기기: { p: 상대 기기, f: 상대 운세 번호, h: 상대 이름 해시, t: 내 팀 } }
  function makePairs(people, rand, tries) {
    const n = people.length;
    if (n < 2) return {};
    const links = order => {
      const L = [];
      const m = n % 2 === 1 ? n - 3 : n;
      for (let i = 0; i < m; i += 2) { L.push([order[i], order[i + 1]]); L.push([order[i + 1], order[i]]); }
      if (n % 2 === 1) {
        const [a, b, c] = order.slice(n - 3);
        L.push([a, b], [b, c], [c, a]);
      }
      return L;
    };
    let best = null, bestSame = Infinity;
    for (let t = 0; t < (tries || 300); t++) {
      const L = links(shuffledIndexes(n, rand));
      const same = L.filter(([x, y]) => people[x].team === people[y].team).length;
      if (same < bestSame) { best = L; bestSame = same; }
      if (same === 0) break;
    }
    const out = {};
    best.forEach(([x, y]) => {
      const q = people[y];
      out[people[x].device] = { p: q.device, f: q.fid === undefined ? null : q.fid, h: nameHash(q.nick), t: people[x].team };
    });
    return out;
  }

  // ── 2026-12-25: 생년월일 궁합 (재미용) ─────────────────────────────
  // 생년월일은 숫자 YYYYMMDD (0 = 안 적음). 띠는 양력 연도로 센다
  const ANIMALS = ['쥐', '소', '호랑이', '토끼', '용', '뱀', '말', '양', '원숭이', '닭', '개', '돼지'];
  const SIGNS = [[120, '물병자리', 2], [219, '물고기자리', 3], [321, '양자리', 0], [420, '황소자리', 1], [521, '쌍둥이자리', 2], [622, '게자리', 3],
    [723, '사자자리', 0], [823, '처녀자리', 1], [923, '천칭자리', 2], [1023, '전갈자리', 3], [1123, '사수자리', 0], [1222, '염소자리', 1]]; // [시작 월일, 이름, 원소(불 0 · 흙 1 · 공기 2 · 물 3)]
  function validBirth(n) {
    if (!Number.isInteger(n)) return false;
    const y = Math.floor(n / 10000), m = Math.floor(n / 100) % 100, d = n % 100;
    if (y < 1930 || y > 2012 || m < 1 || m > 12 || d < 1) return false;
    return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  function birthInfo(n) {
    const md = n % 10000;
    let sign = SIGNS[SIGNS.length - 1];
    SIGNS.forEach(s => { if (md >= s[0]) sign = s; });
    const animal = (((Math.floor(n / 10000) - 4) % 12) + 12) % 12;
    return { animal, animalName: ANIMALS[animal], sign: sign[1], element: sign[2] };
  }
  const validMbti = m => typeof m === 'string' && /^[EI][NS][FT][PJ]$/.test(m);
  // 두 사람 궁합 점수(60~99)와 이유: 띠(최대 16) + 별자리(10) + MBTI(14) + 두 생일로 정해지는 덤(0~4)
  // MBTI 는 안 적은 사람이 있으면 가운데 점수 7. 이유에는 띠 · 별자리 · MBTI 이름을 넣지 않는다 (큰 화면에서 드러나지 않게)
  // x, y = { birth, mbti }
  function compat(p1, p2) {
    const x = birthInfo(p1.birth), y = birthInfo(p2.birth);
    const gap = Math.abs(x.animal - y.animal);
    let score = 55, why;
    if ((x.animal + y.animal) % 12 === 1) { score += 16; why = '띠가 서로를 채워 주는 단짝'; }
    else if (gap === 4 || gap === 8) { score += 14; why = '띠가 척척 맞는 한 팀'; }
    else if (gap === 0) { score += 10; why = '띠가 같아 말 안 해도 통하는 사이'; }
    else if (gap === 6) { score += 2; why = '정반대라 더 끌리는 사이'; }
    else { score += 6; why = '알수록 편안해지는 사이'; }
    if (x.element === y.element) { score += 10; why += ' · 닮은 별자리 기운'; }
    else if (x.element % 2 === y.element % 2) { score += 8; why += ' · 서로를 키우는 별자리'; }
    else { score += 3; why += ' · 서로 다른 별자리'; }
    if (validMbti(p1.mbti) && validMbti(p2.mbti)) {
      const a = p1.mbti, b = p2.mbti;
      // 보는 눈(N/S)이 같으면 가장 크게, 에너지(E/I)는 달라야, 판단(F/T) · 생활(P/J)은 같아야 좋다고 본다
      const m = (a[1] === b[1] ? 6 : 0) + (a[0] !== b[0] ? 3 : 0) + (a[2] === b[2] ? 3 : 0) + (a[3] === b[3] ? 2 : 0);
      score += m;
      why += m >= 11 ? ' · MBTI도 찰떡' : (m >= 6 ? ' · MBTI도 잘 맞아요' : ' · MBTI는 달라서 새로워요');
    } else score += 7;
    const seed = nameHash(`${Math.min(p1.birth, p2.birth)}|${Math.max(p1.birth, p2.birth)}`);
    return { score: score + parseInt(seed, 16) % 5, why };
  }
  // people = [{ device, team, nick, birth, mbti }]
  // match: 기기마다 가장 잘 맞는 사람 { n, t, s, w }, couples: 겹치지 않는 상위 topN 쌍 (점수 높은 순)
  // 이름과 생년월일이 모두 같으면 같은 사람(휴대폰 두 대)으로 보고 짝짓지 않는다
  function coupleMatch(people, topN) {
    const list = (people || []).filter(p => validBirth(p.birth));
    const pairs = [];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.birth === b.birth && nameKey(a.nick) === nameKey(b.nick)) continue;
      const c = compat(a, b);
      pairs.push({ a, b, s: c.score, w: c.why, tie: nameHash([a.device, b.device].sort().join('|')) });
    }
    // 동점은 기기 번호 해시로 정한다 (여러 번 계산해도 같은 결과)
    pairs.sort((x, y) => y.s - x.s || (x.tie < y.tie ? -1 : 1));
    const match = {}, couples = [], used = new Set();
    pairs.forEach(p => {
      if (!match[p.a.device]) match[p.a.device] = { n: p.b.nick, t: p.b.team, s: p.s, w: p.w };
      if (!match[p.b.device]) match[p.b.device] = { n: p.a.nick, t: p.a.team, s: p.s, w: p.w };
      if (couples.length < (topN || 3) && !used.has(p.a.device) && !used.has(p.b.device)) {
        used.add(p.a.device); used.add(p.b.device);
        couples.push({ rank: couples.length + 1, a: { n: p.a.nick, t: p.a.team }, b: { n: p.b.nick, t: p.b.team }, s: p.s, w: p.w });
      }
    });
    return { match, couples, count: list.length };
  }

  // 지금 응답 단계가 어디쯤인지 (서버 시각 now 기준): 'countdown' | 'open' | 'closed' | 'none'
  function flowStage(state, now) {
    if (!state || state.phase !== 'open') return state && state.phase === 'closed' ? 'closed' : 'none';
    const p = state.payload || {};
    if (p.startAt && now < p.startAt) return 'countdown';
    if (p.closeAt && now >= p.closeAt) return 'closed';
    return 'open';
  }

  const api = { fmt, DEFAULT_RULES, GAME_RULES, round, rankTeams, scoreGame, scoreVote, scoreCandidates, pickTop, rankTotals, scoreBalance, scoreBalanceTeams, tallyBalance, confirmCode, totals, personalRanks,
                teamName, shuffledIndexes, talkOrder, nameKey, nameHash, makePairs, flowStage,
                validBirth, validMbti, birthInfo, compat, coupleMatch };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Scoring = api;
})(this);
