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
    game_price:    { higherBetter: false, decimals: 0 }   // 평균 오차(원), 사람마다 답함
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
      // 개인 최고 기록 (퀴즈는 정답/오답뿐이라 표시하지 않음)
      if (program !== 'game_quiz') {
        const better = !best || (g.higherBetter ? rec > best.record : rec < best.record);
        if (better) best = { device: String(r.device).slice(0, 4), record: round(rec, g.decimals) };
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
                     rec: r => (r.correct && r.extra && typeof r.extra.ms === 'number') ? r.extra.ms / 1000 : null }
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

  // 기록 표시: 1,000 이상은 세 자리마다 쉼표 (가격 차이 · 반응 ms)
  function fmt(v) {
    return (typeof v === 'number' && Math.abs(v) >= 1000) ? v.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) : v;
  }

  const api = { fmt, DEFAULT_RULES, GAME_RULES, round, rankTeams, scoreGame, scoreVote, scoreBalance, tallyBalance, confirmCode, totals, personalRanks };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Scoring = api;
})(this);
