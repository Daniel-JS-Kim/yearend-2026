// 관리자 화면 진행 안내 (진행자가 화면만 보고 바로 진행할 수 있게)
// 지금 참석자 휴대폰에 보이는 것 · 읽을 멘트 · 응답 현황 · 다음에 누를 버튼을 만든다.
(function () {
  const LABEL = ['A', 'B', 'C', 'D'];
  const won = n => Number(n).toLocaleString('ko-KR') + '원';

  // ── 1. 참석자 휴대폰에 보이는 것 (단계별 기본값 + 게임별 덮어쓰기) ─────────
  const PHONE = {
    ready: '«곧 문제가 나와요» · 아직 누를 수 없어요',
    open: '답을 고르는 중 · 위쪽에 남은 시간',
    closed: '마감 · «결과 집계 중…»',
    result: '결과(팀별 순위 · 개인 TOP 5)를 보는 중'
  };
  const PHONE_BY_GAME = {
    lobby: { ready: '«잠시 후 시작합니다» 와 팀 · 이름' },
    end: { ready: '«함께해 주셔서 감사합니다»' },
    talk: { ready: '소속팀 이름 · 한마디 목록 · «누를 것은 없어요»' },
    vote: { ready: '후보 이름 버튼 · 아직 누를 수 없어요 (후보를 넣기 전에는 «곧 후보가 나와요»)', open: '후보 한 명을 고르고 «제출하기» (한 번 제출하면 바꿀 수 없음)', result: '득표 3위 안이 크게 보여요' },
    fortune: { ready: '«곧 운세 뽑기가 시작됩니다»', open: '«운세 뽑기» → AI 운세 카드', closed: '자기 운세 카드', result: '자기 운세 카드' },
    game_quiz: { ready: '«곧 문제가 나와요» (문제는 카운트다운 뒤에)', open: '문제 · 보기를 고르고 «제출하기» (한 번 제출하면 끝)', result: '정답(초록) · 내 답 O/X · 정답자 빠른 순 TOP 5 · 팀별 정답률' },
    game_zoom: { ready: '«곧 사진이 나옵니다» (사진은 아직 숨김)', open: '확대된 사진이 15초 동안 작아지는 중 · 보기를 고르고 «제출하기»', result: '원래 사진 · 정답 · 내 점수 · 팀 순위' },
    game_price: { ready: '«곧 문제가 나와요» (장바구니는 카운트다운 뒤에)', open: '장바구니 · 합계 입력 · «제출하기» (한 번 제출하면 끝)', result: '제품별 정가 · 합계 · 내 차이와 순위 · 가까운 순 TOP 5 · 팀별 평균 차이' },
    game_balance: { ready: '«곧 문제가 나와요» (질문은 카운트다운 뒤에)', open: '질문 · A · B 중 하나를 고르고 «제출하기» (익명 · 한 번 제출하면 끝)', result: '전체 A · B 비율 · 나와 같은 선택 % · 팀별 집계판 · 조별 일치율 순위' },
    game_ten: { ready: '방법 · 예시 화면', open: '«▶ 시작» → «⏱ 측정 중… 멈춤» 패드 (시간은 안 보여요) · 누르면 «기록했어요! 다 같이 공개»', closed: '«종료!» + 내 기록', result: '내 기록 · 팀별 평균 오차 순위' },
    game_reaction: { ready: '방법 · 예시 화면', open: '빨간 화면 → 파랑(함정, 누르면 실격) → 빨강 → 모두 같은 순간 초록 → 누르기 (기회 한 번)', closed: '«종료!» + 내 기록', result: '내 기록 · 팀별 평균 순위' },
    game_shake: { ready: '«📱 센서 허용하기» 버튼 → «✅ 준비 완료»', open: '다 같이 10초 동안 흔들기 · 남은 초 표시', closed: '«종료!» + 내 횟수', result: '내 횟수 · 팀별 평균 순위' }
  };

  // ── 2. 진행 멘트 (그대로 읽으면 되는 말) ──────────────────────────
  // c: { q(문제), answerText, step, total, top, balanceText, cd, sec, … } 를 받아 문장을 만든다
  const SAY = {
    lobby: { ready: c => `휴대폰 카메라로 테이블의 QR을 찍고, 이름과 소속팀, 올해 소감 한마디를 적어 주세요. 지금 ${c.connected}명 들어왔어요.` },
    end: { ready: () => '오늘 함께해 주셔서 감사합니다! 즐거운 연말 보내세요.' },
    vote: {
      ready: () => '오늘의 드레스코드는 귀여운 양말! 후보 중에 가장 멋진 한 명에게 투표해 볼게요. 한 번 제출하면 바꿀 수 없어요.',
      open: c => `한 명을 고르고 «제출하기» 를 눌러 주세요! ${c.sec}초 뒤 자동 마감이에요.`,
      closed: () => '투표를 마감했습니다. 결과를 공개할게요!',
      result: c => `드레스코드 투표 결과는… ${c.top || '화면을 확인해 주세요'}! 시상은 조금 뒤 시상 시간에 할게요.`
    },
    fortune: {
      ready: () => 'AI가 골라 주는 2027년 운세! 한 장씩 뽑아 볼게요.',
      open: c => c.step === 2 ? '긴급 미션! 휴대폰에 나온 카드의 주인, 내 짝꿍을 찾아 이름을 적어 주세요. 내 카드를 받은 사람도 나를 찾고 있어요!'
        : '«운세 뽑기» 를 눌러 나의 2027년 카드를 받아 보세요!',
      closed: c => c.step === 2 ? '미션 종료! 몇 명이나 짝꿍을 찾았을까요?' : '모두 뽑으셨죠?',
      result: c => c.step === 2 ? `${c.missionText} ${c.top ? '팀별로는 ' + c.top + '!' : ''}` : '좋은 운세 많이 받으셨나요?'
    },
    game_quiz: {
      ready: c => `${c.cat ? `«${c.cat}» 문제!` : `${c.step}번 문제!`} 카운트다운 뒤 문제가 나와요.`,
      open: c => `«${c.q}» ${c.sec}초 안에 고르고 «제출하기»! 정답을 빨리 낸 사람이 1등이에요.`,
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
      ready: c => `${c.step}번 장바구니! 카운트다운 뒤 제품이 나와요. 정가로 다 합치면 얼마일까요? 한 사람씩 모두 답해요.`,
      open: c => `정가 합계를 입력하고 «제출하기»! 한 번 제출하면 바꿀 수 없어요. ${c.sec}초 뒤 자동 마감.`,
      closed: () => '입력 마감! 제품별 정가를 하나씩 공개합니다.',
      result: c => `정가 합계는 ${c.answerText}! ${c.top ? '팀별로는 ' + c.top + '!' : ''}`
    },
    game_balance: {
      ready: c => c.step === 1
        ? '회사 생활 밸런스 게임! 정답은 없고, 둘 중 내가 더 좋은 쪽을 고르면 돼요. 익명이니까 솔직하게! 카운트다운 뒤 질문이 나와요.'
        : `${c.step}번 문제! 카운트다운 뒤 질문이 나와요.`,
      open: c => `${c.q} «${c.a}» vs «${c.b}»! ${c.pick || '더 좋은 쪽'}을 고르고 «제출하기»!`,
      closed: () => '마감! 결과를 볼까요?',
      result: c => c.balanceText || '결과 나왔습니다! 팀별로는 어떤가요?'
    },
    game_ten: {
      ready: () => '카운트다운이 끝나면 «시작» 버튼이 나와요. 각자 «시작» 을 누르고 마음속으로 10초를 센 뒤 «멈춤»! 시계는 안 보여요. 기회는 한 번!',
      open: () => '«시작» 누르고 10초라고 생각할 때 «멈춤»!',
      closed: () => '종료! 10초에 가장 가까운 팀은?',
      result: c => `${c.top ? '순위는 ' + c.top + '!' : ''} 최고 기록자는 휴대폰에 트로피가 떠요.`
    },
    game_reaction: {
      ready: () => '카운트다운이 끝나면 빨간 화면! 모두 같은 순간 초록으로 바뀌어요. 초록이 되는 순간 누르세요! 단, 중간에 파랑이 나오면 함정이에요. 누르면 실격! 기회는 한 번!',
      open: () => '초록을 기다리세요… 파랑에 속지 마세요!',
      closed: () => '종료! 가장 빠른 팀은?',
      result: c => `${c.top ? '순위는 ' + c.top + '!' : ''} 최고 기록자는 휴대폰에 트로피가 떠요.`
    },
    game_shake: {
      ready: () => '휴대폰을 꼭 쥐어 주세요! 먼저 «센서 허용하기» 를 눌러 주세요. 아이폰은 «허용» 을 눌러야 해요.',
      open: () => '다 같이 10초 동안 힘껏 흔들어 주세요!',
      closed: () => '종료! 가장 많이 흔든 팀은?',
      result: c => `${c.top ? '순위는 ' + c.top + '!' : ''}`
    }
  };

  // ── 3. 게임별 주의점 ─────────────────────────────────────────
  const TIP = {
    lobby: '모두 들어오면 위 초록 버튼으로 첫 프로그램을 시작하세요. 시작 전에 아래 «🔄 새로 시작» 으로 리허설 기록을 지워 두세요.',
    talk: '아래 «한마디 카드» 에서 발표하는 소속팀을 누르면 그 팀 카드만 돌아요(순번은 안 보여요). 부적절한 글은 «숨기기». 소회가 다 끝나면 다음 프로그램 버튼을 누르세요.',
    vote: '먼저 아래 칸에 후보 5~6명 이름을 넣고 «후보 저장». 투표 중에는 참석자가 답을 바꿀 수 없어요. 득표 3위 안은 시상의 «드레스코드 우수자» 칸에 채워져요(동점이면 직접 고르기).',
    fortune: '운세는 자동 마감이 없어요. 대부분 뽑았으면 «🚨 긴급 미션 시작». 운세를 뽑고 접속 중인 사람끼리 짝을 지어요.',
    game_quiz: '가운데 문제판에서 칸을 눌러 문제를 고른 뒤 «▶ 시작». 결과가 나오면 다시 문제판에서 다음 칸을 고르세요. 끝난 칸은 ✓ 로 흐려져요. 다 냈으면 «지금 마감» 으로 앞당겨도 돼요.',
    game_zoom: '사진이 15초 동안 작아져요. 응답 시간도 15초예요.',
    game_price: '사람마다 한 번만 낼 수 있어요. 결과 공개 때 제품별 정가가 나오니 하나씩 읽어 주세요.',
    game_balance: '문제마다 조별 일치율(팀원이 같은 쪽을 고른 비율)로 순위 · 점수를 줘요. 팀별로 갈린 곳을 짚어 주면 분위기가 살아나요.',
    game_ten: '각자 «시작» 을 눌러야 재기 시작해요. 응답 시간은 25초, 기록은 마감 때 다 같이 공개돼요.',
    game_reaction: '모든 휴대폰이 같은 순간 파랑(함정) → 초록이 돼요. 파랑에서 누른 사람은 실격(기록 없음). 기록은 마감 때 다 같이 공개돼요.',
    game_shake: '시작 전(문제 표시)에 «센서 허용하기» 를 누르게 해 주세요. 센서를 못 쓰는 휴대폰은 자동으로 집계에서 빠져요. 떨어뜨리지 않게 주의를 주세요.'
  };

  // 결과 순위를 «1위 팀 3, 2위 팀 1» 처럼
  function topText(result, tn) {
    if (!result) return '';
    if (result.top) return result.top.map(x => `${x.name || tn(x.team)}(${x.votes}표)`).join(', ');
    if (result.ranks && result.ranks.length) {
      return result.ranks.filter(r => r.rank <= 3).map(r => `${r.rank}위 ${tn(r.team)}`).join(', ');
    }
    return '';
  }

  // ── 4. 안내 만들기 ──────────────────────────────────────────
  // ctx: { config, games, names, stepsOf, phaseNames, closeLeft, resultLeft, canAdvance, advancing, luckyBack, serverNow, auto, openSecFor, teamName }
  window.buildGuide = function (state, agg, ctx) {
    const p = state.program, ph = state.phase;
    const order = ctx.config.programs;
    const idx = order.indexOf(p);
    const total = ctx.stepsOf(p);
    const nextProg = order[idx + 1];
    const tn = ctx.teamName || (t => `${t}팀`);
    const now = ctx.serverNow ? ctx.serverNow() : Date.now();
    const g = { phone: '', say: '', tip: TIP[p] || '', progress: null, next: null, where: '' };
    if (p === 'fortune' && state.step === 1) g.tip = `짝을 못 찾는 사람이 있으면 같이 찾아 주세요. ${ctx.config.missionSec || 60}초가 지나면 자동 마감, 이름을 맞게 적어 두고 확인을 못 누른 사람도 찾은 것으로 쳐요.`;
    const progNext = nextProg ? { label: `다음 프로그램: ${ctx.names[nextProg]} ▶`, kind: 'program', program: nextProg, enabled: true } : null;

    // 추첨: 순서표 밖. 끝나면 원래 순서로 돌아가는 버튼
    if (p === 'lucky') {
      const w = (state.payload && state.payload.winners) || [];
      const back = ctx.luckyBack;
      const drawn = !!(state.payload && state.payload.revealAt);
      g.where = drawn ? `🎁 추첨${state.payload.label ? ' ' + state.payload.label : ''} · ${w.length}명 (대상 ${(state.payload && state.payload.pool) || 0}명)` : `진행 순서 ${idx + 1}/${order.length} · 🎁 추첨 (아직 안 뽑음)`;
      g.phone = '이름이 돌다가 당첨자를 한 명씩 공개 · 당첨자 휴대폰엔 «🎉 당첨!»';
      g.say = '두구두구두구… 당첨자를 발표합니다!';
      g.tip = '다음 등수는 위 «🎁 추첨하기» 를 열어 누르세요(3등 → 2등 → 1등). 당첨자는 휴대폰의 «당첨!» 화면으로 확인하세요.';
      // 아직 안 뽑았으면 큰 버튼 = 추첨 창 열기. 뽑은 뒤엔 끼워 넣은 추첨이면 원래 순서로, 순서표의 추첨이면 다음 프로그램
      if (!drawn) {
        g.phone = '«곧 추첨을 시작해요» 대기 화면';
        g.say = '행운의 추첨 시간입니다! 휴대폰 화면을 켜 두세요. 당첨되면 휴대폰에 «당첨!» 이 떠요.';
        g.tip = '큰 버튼(또는 위 «🎁 추첨하기»)을 열고 «3등 3명» → «2등 2명» → «1등 1명» 순서로 눌러요. 이미 당첨된 사람은 다음 추첨에서 빠져요. 인원을 직접 넣어 뽑을 수도 있어요.';
      }
      g.next = ctx.advancing ? { label: '처리 중…', enabled: false }
        : !drawn ? { label: '🎁 추첨하기 열기 · 인원 고르고 뽑기', kind: 'luckyOpen', enabled: true }
        : back ? { label: `↩ 원래 순서로 돌아가기: ${ctx.names[back.program] || back.program}`, kind: 'back', enabled: true }
        : progNext;
      return g;
    }

    // 팀별 소회 · 다짐: 팀 이름만 보여 주고, 끝나면 다음 프로그램 (2026-12-24 순서 없앰)
    if (p === 'talk') {
      g.where = `진행 순서 ${idx + 1}/${order.length} · ${ctx.names[p] || p}`;
      g.phone = PHONE_BY_GAME.talk.ready;
      g.say = `${ctx.config.talkTitle || '팀별 소회 · 다짐'} 시간입니다! 팀장님들 한 분씩 올해 소회와 내년 다짐 부탁드려요.`;
      g.next = ctx.advancing ? { label: '처리 중…', enabled: false } : progNext;
      return g;
    }

    // 시상: 시상 하나씩. 받는 사람을 넣고 발표 → 다음 시상 (2026-12-24)
    if (p === 'award') {
      const list = ctx.config.awards || [];
      const a = list[state.step] || { name: '시상' };
      const shown = ph === 'result';
      const names = (state.payload && state.payload.names) || [];
      g.where = `진행 순서 ${idx + 1}/${order.length} · 시상 ${state.step + 1}/${list.length} · ${a.name}${shown ? ' · 발표함' : ' · 발표 전'}`;
      g.phone = shown ? '시상 이름 · 받는 사람이 크게 + 꽃가루' : '시상 이름 · «두구두구… 곧 발표합니다»';
      g.say = shown ? `«${a.name}», ${names.join(', ')}! 축하합니다!` : `다음 시상은 «${a.name}» 입니다. 과연 누구일까요?`;
      g.tip = '아래 칸에 받는 사람(또는 팀)을 넣고 큰 버튼 · 스페이스로 발표해요. 경품 이름은 화면에 나오지 않아요. ◀ ▶ 로 시상을 건너뛰거나 되돌아갈 수 있어요.';
      const more = list[state.step + 1];
      g.next = ctx.advancing ? { label: '처리 중…', enabled: false }
        : !shown ? { label: `🏆 발표 · ${a.name}`, kind: 'stage', enabled: true }
        : more ? { label: `다음 시상 (${state.step + 2}/${list.length}): ${more.name} ▶`, kind: 'stage', enabled: true }
        : progNext;
      return g;
    }

    // 지금 위치
    const stepText = total > 1 ? ` · ${p === 'fortune' ? (state.step === 0 ? '운세 뽑기' : '긴급 미션') : `문제 ${state.step + 1}/${total}`}` : '';
    const phaseText = (p === 'lobby' || p === 'end') ? '' : ` · ${ctx.phaseNames[ph]}`;
    const lobbyText = p === 'lobby' ? ' (QR로 입장 받는 중)' : (p === 'end' ? ' (행사 마무리)' : '');
    g.where = `진행 순서 ${idx + 1}/${order.length} · ${ctx.names[p] || p}${lobbyText}${stepText}${phaseText}`;

    // 참석자 화면
    g.phone = (PHONE_BY_GAME[p] && PHONE_BY_GAME[p][ph]) || PHONE[ph];
    if (p === 'fortune' && state.step === 1) {
      g.phone = { ready: '긴급 미션 준비', open: '짝꿍 카드 · 이름 입력 · «확인» (기회 세 번)', closed: '«미션 종료» · 결과 집계 중…', result: '«m명 중 n명 성공» · 내 결과 · 빨리 찾은 TOP 5 · 팀별 성공률' }[ph];
    }

    // 멘트에 넣을 값 («지금 접속 중» = 최근 15초 안에 조회한 기기)
    const byTeam = agg ? (agg.activeByTeam || {}) : {};
    const connected = Object.keys(byTeam).reduce((s, t) => s + byTeam[t], 0);
    const key = { game_quiz: 'quiz', game_zoom: 'zoom', game_price: 'price', game_balance: 'balance' }[p];
    const item = key ? (ctx.games[key] || [])[state.step] : null;
    const r = state.payload && state.payload.result;
    const ans = r && r.answer !== undefined ? r.answer : (agg ? agg.answer : undefined);
    let answerText = '';
    if (ans !== undefined && item) answerText = p === 'game_price' ? won(ans) : `${LABEL[ans]}. ${item.options[ans]}`;
    const sec = ctx.openSecFor ? ctx.openSecFor(p, state.step) : 0;
    const c = {
      connected, step: state.step + 1, total, answerText, sec,
      q: item ? (item.q || item.name || '') : '', cat: item && item.cat, a: item && item.a, b: item && item.b, pick: item && item.pick,
      top: topText(r, tn),
      missionText: r && typeof r.found === 'number' ? `${r.of}명 중 ${r.found}명이 짝꿍을 찾았어요!` : '미션 결과입니다!',
      // 밸런스 결과 멘트: «A 62% vs B 38%! 팀 1 · 팀 3은 B파네요»
      balanceText: (() => {
        const t = r && r.tally;
        if (!t || !(t.countA + t.countB)) return '';
        const pa = Math.round(t.countA / (t.countA + t.countB) * 100);
        const minor = pa >= 50 ? 'b' : 'a';
        const rebels = t.byTeam.filter(x => x[minor] > x[minor === 'a' ? 'b' : 'a']).map(x => tn(x.team));
        return `A ${pa}% vs B ${100 - pa}%!` + (rebels.length ? ` ${rebels.join(' · ')}은 ${minor.toUpperCase()}파네요.` : ' 모든 팀이 같은 쪽!');
      })()
    };
    const sayFn = SAY[p] && (SAY[p][ph] || SAY[p].ready);
    g.say = sayFn ? sayFn(c) : '';
    // 결과 발표 때 개인 1위도 불러 준다
    const p1 = r && r.people && r.people.top && r.people.top[0];
    if (ph === 'result' && p1) g.say += ` 개인 1위는 ${p1.nick || '(이름 없음)'} 님(${tn(p1.team)}), ${p1.record}${r.people.unit}!`;

    // 응답 현황 (응답 받는 중 · 마감 직후)
    if (agg && (ph === 'open' || ph === 'closed') && p !== 'lobby' && p !== 'end') {
      if (p === 'fortune' && state.step === 0) {
        g.progress = { label: `운세 뽑은 사람 ${agg.drawCount || 0} / 접속 ${connected}명`, n: agg.drawCount || 0, of: connected };
      } else if (p === 'fortune') {
        const m = Object.keys((state.payload && state.payload.pairs) || {}).length;
        const found = agg.responses.filter(x => x.correct).length;
        g.progress = { label: `짝꿍 찾음 ${found} / 미션 ${m}명`, n: found, of: m };
      } else {
        g.progress = { label: `응답 ${agg.responses.length} / 접속 ${connected}명`, n: agg.responses.length, of: connected };
      }
      g.progress.done = g.progress.of > 0 && g.progress.n >= g.progress.of;
    }

    // 다음에 누를 것
    const cd = ctx.config.countdownSec || 0;
    const autoSec = ctx.auto ? sec : 0;
    const startAt = state.payload && state.payload.startAt;
    const closeAt = state.payload && state.payload.closeAt;
    const resultAt = state.payload && state.payload.resultAt;
    if (ctx.advancing) g.next = { label: '처리 중…', enabled: false };
    else if (p === 'lobby') g.next = progNext && Object.assign({}, progNext, { label: `첫 프로그램 시작: ${ctx.names[nextProg]} ▶` });
    else if (p === 'end') g.next = null;
    // 운세: 뽑기를 연 뒤에는 긴급 미션으로. 카운트다운 중엔 잠그고, 그 뒤엔 뽑은 수를 보이며 2명 미만이면 잠근다
    else if (p === 'fortune' && state.step === 0 && ph === 'open' && startAt && startAt > now) {
      g.next = { label: `⏳ 카운트다운 중 · ${Math.ceil((startAt - now) / 1000)}초 뒤 휴대폰에서 뽑기 시작`, kind: 'mission', enabled: false };
    }
    // 긴급 미션 준비 상태인데 짝이 없을 때(◀ ▶ · 추첨에서 돌아옴)도 같은 버튼
    else if ((p === 'fortune' && state.step === 0 && ph !== 'ready') ||
             (p === 'fortune' && state.step === 1 && ph === 'ready' && !(state.payload && state.payload.pairs))) {
      const drawn = agg ? (agg.drawCount || 0) : 0;
      g.next = { label: `🚨 긴급 미션 시작 · 운세 뽑은 ${drawn}명 / 접속 ${connected}명`, kind: 'mission', enabled: drawn >= 2 };
    }
    // 드레스코드 투표: 후보를 2명 이상 넣어야 시작
    else if (p === 'vote' && ph === 'ready' && ((state.payload && state.payload.candidates) || []).length < 2) {
      g.next = { label: '▶ 시작 · 아래 칸에 후보를 2명 이상 넣고 «후보 저장» 부터', kind: 'stage', enabled: false };
    }
    else if (ph === 'ready') {
      g.next = { label: `▶ 시작 · ${cd ? `${cd}초 카운트다운 뒤 다 같이` : '바로'}${autoSec ? ` · ${autoSec}초 뒤 자동 마감` : ''}`, kind: 'stage', enabled: true };
    }
    else if (ph === 'open' && startAt && startAt > now) {
      g.next = { label: `⏳ 카운트다운 중 · ${Math.ceil((startAt - now) / 1000)}초 뒤 휴대폰에서 시작`, kind: 'stage', enabled: false };
      g.phone = `화면 가득 카운트다운 ${cd} … 1 → 시작! (문제는 아직 숨김)`;
    }
    else if (ph === 'open') {
      const left = ctx.closeLeft();
      if (closeAt) {
        const rest = Math.max(0, Math.ceil((closeAt - now) / 1000));
        g.next = { label: `■ 지금 마감 · ${ctx.auto ? `자동 마감까지 ${rest}초` : '자동 진행 꺼짐'}${g.progress && g.progress.done ? ' · 모두 응답했어요' : ''}`, kind: 'stage', enabled: true };
      } else {
        g.next = left > 0
          ? { label: `■ 응답 마감 (${Math.ceil(left / 1000)}초 뒤에 누를 수 있어요)`, kind: 'stage', enabled: false }
          : { label: g.progress && g.progress.done ? '■ 응답 마감 · 모두 응답했어요'
              : (g.progress && g.progress.of > g.progress.n ? `■ 응답 마감 (아직 ${g.progress.of - g.progress.n}명 응답 전)` : '■ 응답 마감'),
              kind: 'stage', enabled: true };
      }
    }
    else if (ph === 'closed') {
      const rl = ctx.resultLeft ? ctx.resultLeft() : 0;
      // 자동 공개가 2초 넘게 늦어지면 직접 누를 수 있게 켠다
      if (resultAt && ctx.auto && now > resultAt + 2000) g.next = { label: '★ 결과 공개 · 자동 공개가 늦어져 직접 눌러 주세요', kind: 'stage', enabled: true };
      else if (resultAt && ctx.auto) g.next = { label: rl > 0 ? `★ 결과 자동 공개까지 ${Math.ceil(rl / 1000)}초` : '★ 결과 공개 중…', kind: 'stage', enabled: false };
      else g.next = rl > 0
        ? { label: `★ 결과 공개 (${Math.ceil(rl / 1000)}초 뒤 · 늦게 온 답을 받는 중)`, kind: 'stage', enabled: false }
        : { label: '★ 결과 공개 · 휴대폰에 순위가 나와요', kind: 'stage', enabled: true };
    }
    else if (ph === 'result') {
      // 퀴즈는 문제판에서 진행자가 칸을 골라 다음 문제로 (2026-12-24). 큰 버튼은 다음 프로그램
      const more = state.step + 1 < total && ctx.canAdvance() && p !== 'fortune' && p !== 'game_quiz';
      g.next = more ? { label: `다음 문제 (${state.step + 2}/${total}) ▶ · ${cd ? `${cd}초 카운트다운 뒤 바로 시작` : '바로 시작'}`, kind: 'stage', enabled: true } : progNext;
    }
    return g;
  };
})();
