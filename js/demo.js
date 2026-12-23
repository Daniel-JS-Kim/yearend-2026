// 예시 화면 (2026-12-14): 10초 멈추기 · 반응 속도 · 흔들기가 어떻게 진행되는지 장면 네 개를 2초씩 돌려 보여 준다 (8초 한 바퀴)
// CSS 애니메이션만 쓴다. 움직임 줄이기 설정이면 첫 장면만 (css/style.css 의 .demo).
// 휴대폰 문제 표시 화면과 발표 화면(big)에 넣는다.
(function () {
  const SCENES = {
    game_ten: [
      { bg: 'go', text: '▶ 시작<br><small>내가 누르는 순간부터</small>' },
      { bg: 'dark', text: '⏱ 측정 중…<br><small>숫자는 안 보여요</small>' },
      { bg: 'blue', text: '👆 멈춤!<br><small>10초라고 생각할 때</small>' },
      { bg: 'gold', text: '9.87초<br><small>다 같이 끝나면 공개</small>' }
    ],
    game_reaction: [
      { bg: 'red', text: '기다리세요…<br><small>빨간 화면</small>' },
      { bg: 'blue', text: '?!<br><small>파랑은 함정! 누르면 실격</small>' },
      { bg: 'green', text: '지금!<br><small>초록이 되는 순간 터치</small>' },
      { bg: 'gold', text: '0.28초<br><small>모두 같은 순간 초록</small>' }
    ],
    game_shake: [
      { bg: 'gray', text: '📱 센서 허용<br><small>아이폰은 «허용»</small>' },
      { bg: 'green', text: '✅ 준비 완료<br><small>기다려 주세요</small>' },
      { bg: 'orange', text: '<span class="demo-shake">📱</span><br>흔드세요! 12회' },
      { bg: 'gold', text: '끝! 31회<br><small>10초 동안 다 같이</small>' }
    ]
  };
  window.Demo = {
    html(program, opts) {
      const sc = SCENES[program];
      if (!sc) return '';
      const big = opts && opts.big;
      return `<div class="demo${big ? ' big' : ''}"><p class="demo-label">예시 화면</p><div class="demo-stage">` +
        sc.map((x, i) => `<div class="demo-scene demo-${x.bg}" style="animation-delay:${i * 2}s"><p>${x.text}</p></div>`).join('') +
        '</div></div>';
    }
  };
})();
