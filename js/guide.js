// 관리자 화면 진행 안내 (진행자가 화면만 보고 바로 진행할 수 있게)
// 지금 참석자 휴대폰에 보이는 것 · 읽을 멘트 · 응답 현황 · 다음에 누를 버튼을 만든다.
(function () {
  const LABEL = ['A', 'B', 'C', 'D'];
  const won = n => Number(n).toLocaleString('ko-KR') + '원';

  // ── 1. 참석자 휴대폰에 보이는 것 (단계별 기본값 + 게임별 덮어쓰기) ─────────
  const PHONE = {
    ready: '설명을 보는 중 · 아직 누를 수 없어요',
    open: '답을 고르는 중',
    closed: '마감 · 더 이상 답할 수 없어요',
    result: '결과(조별 순위)를 보는 중'
  };
  const PHONE_BY_GAME = {
    lobby: { ready: '«잠시 후 시작합니다» 와 조 번호' },
    end: { ready: '«함께해 주셔서 감사합니다»' },
    vote: { ready: '조 번호 버튼이 보이지만 아직 누를 수 없어요', open: '조를 고르고 «제출하기» (마감 전까지 다시 제출 가능)', result: '득표 1 · 2위 조가 크게 보여요' },
    fortune: { ready: '«곧 운세 뽑기가 시작됩니다»', open: '«운세 뽑기» 버튼 → 타로 카드 뒷면이 돌고 앞면(100종)이 나와요 · «카드 이미지 저장»', closed: '뽑은 사람은 카드, 못 뽑은 사람은 «끝났습니다»', result: '자기 운세 카드' },
    game_quiz: { ready: '문제와 보기가 보이지만 아직 누를 수 없어요', open: '보기를 고르고 «제출하기» (시간 제한 없음 · 빨리 낼수록 높은 순위 · 제출하면 변경 불가)', result: '정답(초록) · 내 답 O/X · 정답자 중 내 순위 · 정답자 빠른 순 TOP 5 · 조별 정답률' },
    game_zoom: { ready: '«곧 사진이 나옵니다» (사진은 아직 숨김)', open: '확대된 사진이 15초 동안 작아지는 중 · 보기를 고르고 «제출하기»', result: '원래 사진 · 정답 · 내 점수 · 조 순위' },
    game_price: { ready: '장바구니 제품들 (입력 칸은 아직 없음)', open: '합계 입력 칸 · 내 답 (마감 전까지 다시 낼 수 있음)', result: '제품별 정가 · 합계 · 내 차이와 순위 · 가까운 순 TOP 5 · 조별 평균 차이' },
    game_balance: { ready: 'A · B 두 보기 (아직 누를 수 없음)', open: 'A · B 중 하나를 고르고 «제출하기» (익명 · 마감 전까지 다시 제출 가능)', result: '전체 A · B 비율 · 나와 같은 선택 % · 조별 집계판(우리 조 강조)' },
    game_ten: { ready: '방법 설명', open: '«시작» → «측정 중… 멈춤» (시계는 안 보여요)', result: '내 기록 · 조별 평균 오차 순위' },
    game_reaction: { ready: '방법 설명', open: '«준비» → 빨간 화면 → 초록 되면 누르기 (기회 2번)', result: '내 기록 · 조별 평균 순위' },
    game_shake: { ready: '«센서 켜기» 를 미리 누를 수 있어요', open: '«센서 켜기» → «시작» → 3·2·1 → 10초 흔들기', result: '내 횟수 · 조별 평균 순위' }
  };

  // ── 2. 진행 멘트 (그대로 읽으면 되는 말) ──────────────────────────
  // c: { q(문제), answerText, step, total, top, balanceText } 를 받아 문장을 만든다
  const SAY = {
    lobby: { ready: c => `휴대폰 카메라로 QR을 찍고, 앉은 조 번호를 눌러 주세요. 지금 ${c.connected}명 들어왔어요.` },
    end: { ready: () => '오늘 함께해 주셔서 감사합니다! 즐거운 연말 보내세요.' },
    vote: {
      ready: () => '올해 가장 멋졌던 조에 투표해 볼게요. 자기 조는 고를 수 없어요.',
      open: () => '조를 고르고 «제출하기» 를 눌러 주세요! 마감 전까지는 바꿔서 다시 제출할 수 있어요.',
      closed: () => '투표를 마감했습니다. 결과를 공개할게요!',
      result: c => `우수 조는… ${c.top || '화면을 확인해 주세요'}! 축하합니다!`
    },
    fortune: {
      ready: () => '2027년 운세를 한 장씩 뽑아 볼게요.',
      open: () => '«운세 뽑기» 를 눌러 카드를 뽑아 주세요. 옆 사람과 비교해 보세요!',
      closed: () => '모두 뽑으셨죠? 운세 카드는 다시 들어와도 그대로 있어요.',
      result: () => '좋은 운세 많이 받으셨나요? 다음 순서로 넘어갈게요.'
    },
    game_quiz: {
      ready: c => `${c.step}번 문제! «${c.q}»`,
      open: () => '답을 고르고 «제출하기»! 정답을 빨리 낸 사람이 1등이에요.',
      closed: () => '마감! 정답과 가장 빨리 맞힌 분을 공개합니다.',
      result: c => `정답은 ${c.answerText}! ${c.top ? '이번 문제 순위는 ' + c.top + '!' : ''}`
    },
    game_zoom: {
      ready: c => `확대 사진 ${c.step}번! 크게 확대된 사진이 점점 작아져요. 빨리 맞힐수록 점수가 높아요.`,
      open: () => '무엇일까요? 고르고 «제출하기»! 빨리 제출할수록 높은 점수!',
      closed: () => '시간 끝! 정답을 볼까요?',
      result: c => `정답은 ${c.answerText}! ${c.top ? '순위는 ' + c.top + '!' : ''}`
    },
    game_price: {
      ready: c => `${c.q}! 화면의 제품들, 정가로 다 합치면 얼마일까요? 이번엔 한 사람씩 모두 답해요.`,
      open: () => '정가 합계를 입력하고 «제출하기»! 마감 전까지 다시 낼 수 있어요.',
      closed: () => '입력 마감! 제품별 정가를 하나씩 공개합니다.',
      result: c => `정가 합계는 ${c.answerText}! ${c.top ? '조별로는 ' + c.top + '!' : ''}`
    },
    game_balance: {
      ready: c => c.step === 1
        ? '회사 생활 밸런스 게임! 정답은 없고, 둘 중 내가 더 좋은 쪽을 고르면 돼요. 익명이니까 솔직하게! 1번 문제 갑니다.'
        : `${c.step}번 문제! ${c.q}`,
      open: c => `${c.q} «${c.a}» vs «${c.b}»! ${c.pick || '더 좋은 쪽'}을 고르고 «제출하기»!`,
      closed: () => '마감! 결과를 볼까요?',
      result: c => c.balanceText || '결과 나왔습니다! 조별로는 어떤가요?'
    },
    game_ten: {
      ready: () => '«시작» 을 누르고 마음속으로 10초를 센 다음 «멈춤»! 시계는 안 보여요. 기회는 한 번!',
      open: () => '지금 해 보세요!',
      closed: () => '마감! 10초에 가장 가까운 조는?',
      result: c => `${c.top ? '순위는 ' + c.top + '!' : ''} 최고 기록자는 휴대폰에 트로피가 떠요.`
    },
    game_reaction: {
      ready: () => '«준비» 를 누르면 빨간 화면이 나와요. 초록색으로 바뀌는 순간 누르세요! 너무 빨리 누르면 다시!',
      open: () => '지금 해 보세요! 기회는 두 번, 좋은 기록이 남아요.',
      closed: () => '마감! 가장 빠른 조는?',
      result: c => `${c.top ? '순위는 ' + c.top + '!' : ''} 최고 기록자는 휴대폰에 트로피가 떠요.`
    },
    game_shake: {
      ready: () => '휴대폰을 꼭 쥐어 주세요! 먼저 «센서 켜기» 를 눌러 주세요. 아이폰은 «허용» 을 눌러야 해요.',
      open: () => '«시작» 을 누르면 3·2·1 뒤 10초 동안 셉니다. 힘껏 흔들어 주세요!',
      closed: () => '마감! 가장 많이 흔든 조는?',
      result: c => `${c.top ? '순위는 ' + c.top + '!' : ''}`
    }
  };

  // ── 3. 게임별 주의점 ─────────────────────────────────────────
  const TIP = {
    lobby: '모두 들어오면 위 초록 버튼으로 첫 프로그램을 시작하세요. 늦게 온 사람도 QR로 언제든 들어올 수 있어요.',
    vote: '투표가 열려 있는 동안은 참석자가 조를 바꿀 수 없어요.',
    fortune: '운세는 순위 · 점수가 없어요. 대부분 뽑았으면 마감 → 다음 프로그램으로 가면 됩니다.',
    game_quiz: '제한 시간이 없어요. 응답 막대가 거의 차면 마감하세요 (마감 버튼은 시작 3초 뒤에 켜져요). 마감 순간 고르기만 한 답은 자동 제출돼요.',
    game_zoom: '마감 버튼은 응답 연 뒤 20초 뒤에 켜져요.',
    game_price: '사람마다 답하고 마지막 제출이 그 사람 답이에요. 응답 막대가 거의 차면 마감하세요. 결과 공개 때 제품별 정가가 나오니 하나씩 읽어 주세요.',
    game_balance: '탈락 없이 문제마다 결과(전체 비율 · 조별 집계판)를 보여 줘요. 조별로 갈린 곳을 짚어 주면 분위기가 살아나요.',
    game_ten: '기회는 한 번이에요. 측정 중에 마감하면 그 사람은 기록이 없어요. 응답 막대가 거의 찼을 때 마감하세요.',
    game_reaction: '초록 전에 누르면 기회가 줄지 않고 다시 할 수 있어요. 응답 막대가 거의 찼을 때 마감하세요.',
    game_shake: '센서를 못 쓰는 휴대폰(카톡 안 브라우저 일부 등)은 자동으로 집계에서 빠져요. 흔들다 떨어뜨리지 않게 주의를 주세요.'
  };

  // 결과 순위를 «3조(10점), 1조(7점)» 처럼
  function topText(result) {
    if (!result) return '';
    if (result.top) return result.top.map(x => `${x.team}조(${x.votes}표)`).join(', ');
    if (result.ranks && result.ranks.length) {
      return result.ranks.filter(r => r.rank <= 3).map(r => `${r.rank}위 ${r.team}조`).join(', ');
    }
    return '';
  }

  // ── 4. 안내 만들기 ──────────────────────────────────────────
  // ctx: { config, games, names, stepsOf, phaseNames, closeLeft, canAdvance, advancing }
  window.buildGuide = function (state, agg, ctx) {
    const p = state.program, ph = state.phase;
    const order = ctx.config.programs;
    const idx = order.indexOf(p);
    const total = ctx.stepsOf(p);
    const nextProg = order[idx + 1];
    const g = { phone: '', say: '', tip: TIP[p] || '', progress: null, next: null, where: '' };

    // 추첨: 순서표 밖. 끝나면 원래 순서로 돌아가는 버튼
    if (p === 'lucky') {
      const w = (state.payload && state.payload.winners) || [];
      const back = ctx.luckyBack;
      g.where = `🎁 추첨 · ${w.length}명 (대상 ${(state.payload && state.payload.pool) || 0}명)`;
      g.phone = '별명이 돌다가 당첨자를 한 명씩 공개 · 당첨자 휴대폰엔 «🎉 당첨!»';
      g.say = '두구두구두구… 당첨자를 발표합니다!';
      g.tip = '다시 뽑으려면 위 «🎁 추첨하기» 를 한 번 더. 당첨자는 휴대폰의 «당첨!» 화면으로 확인하세요.';
      g.next = ctx.advancing ? { label: '처리 중…', enabled: false }
        : { label: `↩ 원래 순서로 돌아가기${back ? ': ' + (ctx.names[back.program] || back.program) : ''}`, kind: 'back', enabled: true };
      return g;
    }

    // 지금 위치
    const stepText = total > 1 ? ` · 문제 ${state.step + 1}/${total}` : '';
    const phaseText = (p === 'lobby' || p === 'end') ? '' : ` · ${ctx.phaseNames[ph]}`;
    // 예: «진행 순서 4/11 · 객관식 퀴즈 · 문제 2/10 · 응답 받는 중», 대기 때는 «진행 순서 1/11 · 대기 (QR로 입장 받는 중)»
    const lobbyText = p === 'lobby' ? ' (QR로 입장 받는 중)' : (p === 'end' ? ' (행사 마무리)' : '');
    g.where = `진행 순서 ${idx + 1}/${order.length} · ${ctx.names[p] || p}${lobbyText}${stepText}${phaseText}`;

    // 참석자 화면
    g.phone = (PHONE_BY_GAME[p] && PHONE_BY_GAME[p][ph]) || PHONE[ph];

    // 멘트에 넣을 값
    // «지금 접속 중» (최근 15초 안에 조회한 기기) 기준
    const byTeam = agg ? (agg.activeByTeam || {}) : {};
    const connected = Object.keys(byTeam).reduce((s, t) => s + byTeam[t], 0);
    const key = { game_quiz: 'quiz', game_zoom: 'zoom', game_price: 'price', game_balance: 'balance' }[p];
    const item = key ? (ctx.games[key] || [])[state.step] : null;
    const r = state.payload && state.payload.result;
    const ans = r && r.answer !== undefined ? r.answer : (agg ? agg.answer : undefined);
    let answerText = '';
    if (ans !== undefined && item) answerText = p === 'game_price' ? won(ans) : `${LABEL[ans]}. ${item.options[ans]}`;
    const c = {
      connected, step: state.step + 1, total, answerText,
      q: item ? (item.q || item.name || '') : '', a: item && item.a, b: item && item.b, pick: item && item.pick,
      top: topText(r),
      // 밸런스 결과 멘트: «A 62% vs B 38%! 1조 · 3조는 B파네요»
      balanceText: (() => {
        const t = r && r.tally;
        if (!t || !(t.countA + t.countB)) return '';
        const pa = Math.round(t.countA / (t.countA + t.countB) * 100);
        const minor = pa >= 50 ? 'b' : 'a';
        const rebels = t.byTeam.filter(x => x[minor] > x[minor === 'a' ? 'b' : 'a']).map(x => x.team + '조');
        return `A ${pa}% vs B ${100 - pa}%!` + (rebels.length ? ` ${rebels.join(' · ')}는 ${minor.toUpperCase()}파네요.` : ' 모든 조가 같은 쪽!');
      })()
    };
    const sayFn = SAY[p] && (SAY[p][ph] || SAY[p].ready);
    g.say = sayFn ? sayFn(c) : '';
    // 결과 발표 때 개인 1위도 불러 준다
    const p1 = r && r.people && r.people.top && r.people.top[0];
    if (ph === 'result' && p1) g.say += ` 개인 1위는 «${p1.nick || '별명 없음'}»(${p1.team}조), ${p1.record}${r.people.unit}!`;

    // 응답 현황 (응답 받는 중 · 마감 직후)
    if (agg && (ph === 'open' || ph === 'closed') && p !== 'lobby' && p !== 'end') {
      if (p === 'fortune') {
        g.progress = { label: `운세 뽑은 사람 ${agg.drawCount || 0} / 접속 ${connected}명`, n: agg.drawCount || 0, of: connected };
      } else {
        const of = connected;
        g.progress = { label: `응답 ${agg.responses.length} / 접속 ${of}명`, n: agg.responses.length, of };
      }
      g.progress.done = g.progress.of > 0 && g.progress.n >= g.progress.of;
    }

    // 다음에 누를 것
    const progNext = nextProg ? { label: `다음 프로그램: ${ctx.names[nextProg]} ▶`, kind: 'program', program: nextProg, enabled: true } : null;
    if (ctx.advancing) g.next = { label: '처리 중…', enabled: false };
    else if (p === 'lobby') g.next = progNext && Object.assign({}, progNext, { label: `첫 프로그램 시작: ${ctx.names[nextProg]} ▶` });
    else if (p === 'end') g.next = null;
    else if (ph === 'ready') g.next = { label: ctx.config.countdownSec ? `▶ 시작 — ${ctx.config.countdownSec}초 카운트다운 뒤 다 같이 시작해요` : '▶ 시작 — 휴대폰에서 답을 받기 시작해요', kind: 'stage', enabled: true };
    else if (ph === 'open' && state.payload && state.payload.startAt && state.payload.startAt > Date.now()) {
      // 카운트다운 중 (서버 시각 기준이라 노트북 시계와 조금 다를 수 있음)
      g.next = { label: `⏳ 카운트다운 중 — ${Math.ceil((state.payload.startAt - Date.now()) / 1000)}초 뒤 휴대폰에서 시작`, kind: 'stage', enabled: false };
      g.phone = '화면 가득 카운트다운 5 · 4 · 3 · 2 · 1 → 시작!';
    }
    else if (ph === 'open') {
      const left = ctx.closeLeft();
      g.next = left > 0
        ? { label: `■ 응답 마감 (${Math.ceil(left / 1000)}초 뒤에 누를 수 있어요)`, kind: 'stage', enabled: false }
        : { label: g.progress && g.progress.done ? '■ 응답 마감 — 모두 응답했어요'
            : (g.progress && g.progress.of > g.progress.n ? `■ 응답 마감 (아직 ${g.progress.of - g.progress.n}명 응답 전)` : '■ 응답 마감'),
            kind: 'stage', enabled: true };
    }
    else if (ph === 'closed') {
      const rl = ctx.resultLeft ? ctx.resultLeft() : 0;
      g.next = rl > 0
        ? { label: `★ 결과 공개 (${Math.ceil(rl / 1000)}초 뒤 — 늦게 온 답을 받는 중)`, kind: 'stage', enabled: false }
        : { label: '★ 결과 공개 — 휴대폰에 순위가 나와요', kind: 'stage', enabled: true };
    }
    else if (ph === 'result') {
      const more = state.step + 1 < total && ctx.canAdvance();
      g.next = more ? { label: `다음 문제 (${state.step + 2}/${total}) ▶`, kind: 'stage', enabled: true } : progNext;
    }
    return g;
  };
})();
