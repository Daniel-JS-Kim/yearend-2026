// 운세 타로 카드 그리기 (설계 문서 7-2)
// 운세 한 장(fortunes.json 의 한 항목)을 SVG 카드로 그리고, 휴대폰에 저장할 수 있게 PNG 로 바꾼다.
// 그림은 모두 코드로 그린 도형이라 외부 이미지 · 글꼴을 쓰지 않는다 (SVG 를 이미지로 그리면 웹 글꼴을 못 불러옴).
(function () {
  const W = 600;
  const GOLD = '#e3c372', GOLD_DIM = '#b8974f', CREAM = '#f6ecd6', INK = '#1a1222';
  const SANS = '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
  const SERIF = 'Georgia, "Times New Roman", "AppleMyungjo", "Nanum Myeongjo", serif';

  // 상징 10종: 영문 이름 · 우리말 이름 · 배경색(위 → 아래)
  const ARCANA = {
    sun:    { en: 'THE SUN', ko: '태양', bg: ['#5a3414', '#1c1020'] },
    moon:   { en: 'THE MOON', ko: '달', bg: ['#22325f', '#0d1226'] },
    star:   { en: 'THE STAR', ko: '별', bg: ['#2d2760', '#0f0c24'] },
    wheel:  { en: 'WHEEL OF FORTUNE', ko: '운명의 수레바퀴', bg: ['#46254a', '#140c1a'] },
    sheep:  { en: 'THE RED SHEEP', ko: '정미년 붉은 양', bg: ['#6a2233', '#1e0b12'] },
    key:    { en: 'THE KEY', ko: '열쇠', bg: ['#1f4541', '#0b1a19'] },
    crown:  { en: 'THE CROWN', ko: '왕관', bg: ['#4b2f60', '#170f22'] },
    lamp:   { en: 'THE LANTERN', ko: '등불', bg: ['#4a3517', '#161008'] },
    clover: { en: 'THE CLOVER', ko: '네잎클로버', bg: ['#1f4a31', '#0b1a11'] },
    world:  { en: 'THE WORLD', ko: '세계', bg: ['#1f3d5e', '#0a1424'] }
  };

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function roman(n) {
    const t = [[100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    let s = '';
    t.forEach(([v, r]) => { while (n >= v) { s += r; n -= v; } });
    return s;
  }
  // 작은 4각 별 (반짝임)
  const spark = (x, y, r, fill) => `<path d="M${x} ${y - r} L${x + r * 0.28} ${y - r * 0.28} L${x + r} ${y} L${x + r * 0.28} ${y + r * 0.28} L${x} ${y + r} L${x - r * 0.28} ${y + r * 0.28} L${x - r} ${y} L${x - r * 0.28} ${y - r * 0.28} Z" fill="${fill || GOLD}"/>`;
  // n각 별
  function starPoly(n, ro, ri, rot) {
    const pts = [];
    for (let i = 0; i < n * 2; i++) {
      const r = i % 2 ? ri : ro, a = (Math.PI * i) / n + (rot || -Math.PI / 2);
      pts.push(`${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`);
    }
    return pts.join(' ');
  }

  // ── 상징 그림 (가운데 0,0 기준, 반지름 약 130 안) ─────────────────
  const MOTIF = {
    sun() {
      let rays = '';
      for (let i = 0; i < 16; i++) {
        const a = (Math.PI * 2 * i) / 16, l = i % 2 ? 100 : 128, w = 0.09;
        const p = (r, d) => `${(r * Math.cos(a + d)).toFixed(1)},${(r * Math.sin(a + d)).toFixed(1)}`;
        rays += `<polygon points="${p(70, -w)} ${p(l, 0)} ${p(70, w)}" fill="${GOLD}"/>`;
      }
      return `<circle r="138" fill="none" stroke="${GOLD_DIM}" stroke-width="1.5" stroke-dasharray="3 7"/>${rays}
        <circle r="66" fill="url(#gsun)" stroke="${GOLD}" stroke-width="3"/>
        <path d="M-24 -10 q6 -8 12 0 M12 -10 q6 -8 12 0" stroke="${INK}" stroke-width="4" fill="none" stroke-linecap="round"/>
        <path d="M-22 16 q22 20 44 0" stroke="${INK}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
    },
    moon() {
      return `<circle r="132" fill="none" stroke="${GOLD_DIM}" stroke-width="1.5"/>
        <path d="M30 -96 A100 100 0 1 0 30 96 A78 78 0 1 1 30 -96 Z" fill="url(#gmoon)" stroke="${GOLD}" stroke-width="3"/>
        ${spark(70, -50, 16)}${spark(95, 20, 10)}${spark(55, 70, 12)}${spark(-110, -80, 8, CREAM)}${spark(110, -110, 7, CREAM)}`;
    },
    star() {
      return `<circle r="134" fill="none" stroke="${GOLD_DIM}" stroke-width="1.5" stroke-dasharray="2 6"/>
        <polygon points="${starPoly(8, 118, 46)}" fill="url(#gsun)" stroke="${GOLD}" stroke-width="3"/>
        <polygon points="${starPoly(8, 60, 26, -Math.PI / 2 + Math.PI / 8)}" fill="${CREAM}" opacity=".85"/>
        ${spark(-112, -96, 12)}${spark(108, -100, 9)}${spark(-104, 104, 9)}${spark(116, 92, 12)}`;
    },
    wheel() {
      let spokes = '', knobs = '', sym = '';
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8, c = Math.cos(a), s = Math.sin(a);
        spokes += `<line x1="${(26 * c).toFixed(1)}" y1="${(26 * s).toFixed(1)}" x2="${(104 * c).toFixed(1)}" y2="${(104 * s).toFixed(1)}" stroke="${GOLD}" stroke-width="5"/>`;
        knobs += `<circle cx="${(122 * c).toFixed(1)}" cy="${(122 * s).toFixed(1)}" r="9" fill="${GOLD}"/>`;
        const b = a + Math.PI / 8;
        sym += spark(+(84 * Math.cos(b)).toFixed(1), +(84 * Math.sin(b)).toFixed(1), 7, CREAM);
      }
      return `<circle r="122" fill="none" stroke="${GOLD}" stroke-width="7"/><circle r="104" fill="none" stroke="${GOLD_DIM}" stroke-width="2"/>
        ${spokes}${knobs}${sym}<circle r="28" fill="url(#gsun)" stroke="${GOLD}" stroke-width="3"/>`;
    },
    sheep() {
      // 정미년(붉은 양): 포근한 양털 + 붉은 목도리
      const wool = [[-30, -20, 42], [20, -30, 44], [62, -6, 38], [52, 40, 40], [4, 46, 42], [-42, 30, 38], [-8, 8, 46]]
        .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${CREAM}" stroke="${GOLD}" stroke-width="2.5"/>`).join('');
      return `<circle r="134" fill="none" stroke="${GOLD_DIM}" stroke-width="1.5"/>
        <rect x="-30" y="66" width="14" height="44" rx="6" fill="${INK}"/><rect x="36" y="66" width="14" height="44" rx="6" fill="${INK}"/>
        ${wool}
        <ellipse cx="-84" cy="-26" rx="15" ry="9" fill="#3b2626" transform="rotate(-30 -84 -26)"/>
        <ellipse cx="-80" cy="-6" rx="32" ry="38" fill="#3b2626" stroke="${GOLD}" stroke-width="2.5"/>
        <circle cx="-92" cy="-12" r="4.5" fill="${CREAM}"/><circle cx="-70" cy="-12" r="4.5" fill="${CREAM}"/>
        <path d="M-86 12 q6 6 12 0" stroke="${CREAM}" stroke-width="3" fill="none" stroke-linecap="round"/>
        <path d="M-58 22 q-22 22 -46 4 l-6 12 q30 22 60 -2 z" fill="#c23a4e" stroke="${GOLD}" stroke-width="2"/>
        <path d="M-60 30 l10 34 l12 -6 l-8 -30 z" fill="#c23a4e" stroke="${GOLD}" stroke-width="2"/>
        ${spark(96, -96, 12)}${spark(-120, 70, 8)}`;
    },
    key() {
      return `<circle r="134" fill="none" stroke="${GOLD_DIM}" stroke-width="1.5" stroke-dasharray="3 7"/>
        <g transform="rotate(-35)">
          <circle cy="-62" r="46" fill="none" stroke="${GOLD}" stroke-width="12"/>
          <circle cy="-62" r="20" fill="none" stroke="${GOLD}" stroke-width="4"/>
          <polygon points="${starPoly(4, 14, 5)}" transform="translate(0 -62)" fill="${CREAM}"/>
          <rect x="-8" y="-16" width="16" height="132" rx="6" fill="${GOLD}"/>
          <rect x="6" y="84" width="34" height="12" rx="3" fill="${GOLD}"/><rect x="6" y="104" width="24" height="12" rx="3" fill="${GOLD}"/>
          <rect x="-16" y="-14" width="32" height="10" rx="4" fill="${GOLD_DIM}"/>
        </g>${spark(92, -86, 11)}${spark(-96, 88, 9)}`;
    },
    crown() {
      return `<circle r="134" fill="none" stroke="${GOLD_DIM}" stroke-width="1.5"/>
        <path d="M-104 50 L-116 -50 L-58 0 L0 -84 L58 0 L116 -50 L104 50 Z" fill="url(#gsun)" stroke="${GOLD}" stroke-width="4" stroke-linejoin="round"/>
        <rect x="-108" y="50" width="216" height="30" rx="6" fill="${GOLD}"/>
        <circle cx="-116" cy="-56" r="10" fill="${CREAM}"/><circle cx="0" cy="-92" r="12" fill="${CREAM}"/><circle cx="116" cy="-56" r="10" fill="${CREAM}"/>
        <circle cx="-56" cy="65" r="8" fill="#c23a4e"/><circle cx="0" cy="65" r="9" fill="#3b7bd1"/><circle cx="56" cy="65" r="8" fill="#2e8b6e"/>
        <polygon points="${starPoly(4, 18, 6)}" transform="translate(0 10)" fill="${CREAM}"/>`;
    },
    lamp() {
      return `<circle r="134" fill="url(#gglow)"/><circle r="134" fill="none" stroke="${GOLD_DIM}" stroke-width="1.5"/>
        <path d="M-26 -112 a26 26 0 0 1 52 0" fill="none" stroke="${GOLD}" stroke-width="6"/>
        <polygon points="-48,-70 48,-70 30,-98 -30,-98" fill="${GOLD}"/>
        <rect x="-44" y="-70" width="88" height="128" rx="10" fill="rgba(255,214,120,.28)" stroke="${GOLD}" stroke-width="5"/>
        <line x1="0" y1="-70" x2="0" y2="58" stroke="${GOLD}" stroke-width="3"/>
        <path d="M0 -26 q22 26 0 50 q-22 -24 0 -50 z" fill="#ffd36b"/><path d="M0 -4 q9 12 0 24 q-9 -12 0 -24 z" fill="#fff4cf"/>
        <polygon points="-56,58 56,58 40,84 -40,84" fill="${GOLD}"/>
        ${spark(96, -80, 10, CREAM)}${spark(-100, -40, 8, CREAM)}${spark(88, 90, 8, CREAM)}`;
    },
    clover() {
      const leaf = 'M0 0 C -12 -30, -64 -36, -50 -76 C -40 -100, -6 -96, 0 -72 C 6 -96, 40 -100, 50 -76 C 64 -36, 12 -30, 0 0 Z';
      const leaves = [0, 90, 180, 270].map(r => `<path d="${leaf}" transform="rotate(${r + 45})" fill="#4f9e6c" stroke="${GOLD}" stroke-width="3"/>`).join('');
      return `<circle r="134" fill="none" stroke="${GOLD_DIM}" stroke-width="1.5" stroke-dasharray="2 6"/>
        <path d="M6 10 q30 60 10 116" stroke="${GOLD}" stroke-width="7" fill="none" stroke-linecap="round"/>${leaves}
        <circle r="10" fill="${GOLD}"/>${spark(-110, -100, 11)}${spark(112, 70, 9)}`;
    },
    world() {
      let leaves = '';
      for (let i = 0; i < 22; i++) {
        const side = i < 11 ? -1 : 1, k = i % 11, a = (Math.PI / 2) + side * (0.35 + k * 0.23);
        const x = 116 * Math.cos(a), y = 116 * Math.sin(a), rot = (a * 180) / Math.PI + (side > 0 ? 60 : -60);
        leaves += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="20" ry="8" transform="rotate(${rot.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="#4f9e6c" stroke="${GOLD}" stroke-width="1.5"/>`;
      }
      return `${leaves}<circle r="62" fill="url(#gmoon)" stroke="${GOLD}" stroke-width="3"/>
        <ellipse rx="28" ry="62" fill="none" stroke="${GOLD}" stroke-width="2"/><line x1="-62" x2="62" stroke="${GOLD}" stroke-width="2"/>
        <path d="M-56 -26 h112 M-56 26 h112" stroke="${GOLD}" stroke-width="2"/>
        <path d="M-12 -132 l12 -14 l12 14" fill="none" stroke="${GOLD}" stroke-width="3"/>${spark(0, -150, 9)}`;
    }
  };

  // 글자 폭을 재서 줄 바꿈 (SVG 는 자동 줄 바꿈이 없음)
  let measureCtx = null;
  function wrap(text, font, maxW) {
    measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
    measureCtx.font = font;
    const lines = [];
    let cur = '';
    // 띄어쓰기 단위로 먼저 끊고, 한 단어가 너무 길면 글자 단위로
    String(text).split(' ').forEach(word => {
      const tryLine = cur ? cur + ' ' + word : word;
      if (measureCtx.measureText(tryLine).width <= maxW) { cur = tryLine; return; }
      if (cur) lines.push(cur);
      cur = '';
      for (const ch of word) {
        if (measureCtx.measureText(cur + ch).width > maxW && cur) { lines.push(cur); cur = ''; }
        cur += ch;
      }
    });
    if (cur) lines.push(cur);
    return lines;
  }

  const DEFS = `<linearGradient id="gsun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe7a3"/><stop offset="1" stop-color="#d9a441"/></linearGradient>
    <linearGradient id="gmoon" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff6dc"/><stop offset="1" stop-color="#cfb27a"/></linearGradient>
    <radialGradient id="gglow"><stop offset="0" stop-color="rgba(255,210,110,.45)"/><stop offset="1" stop-color="rgba(255,210,110,0)"/></radialGradient>`;

  // 테두리 · 모서리 장식
  function frame(h) {
    const c = (x, y) => `<polygon points="${starPoly(4, 12, 4)}" transform="translate(${x} ${y})" fill="${GOLD}"/>`;
    return `<rect x="16" y="16" width="${W - 32}" height="${h - 32}" rx="26" fill="none" stroke="${GOLD}" stroke-width="3"/>
      <rect x="30" y="30" width="${W - 60}" height="${h - 60}" rx="18" fill="none" stroke="${GOLD_DIM}" stroke-width="1.2"/>
      ${c(30, 30)}${c(W - 30, 30)}${c(30, h - 30)}${c(W - 30, h - 30)}`;
  }
  // 배경의 흩어진 작은 별 (운세 번호로 자리를 정해 늘 같게)
  function dust(seed, h) {
    let s = seed * 9301 + 49297, out = '';
    const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    for (let i = 0; i < 26; i++) out += `<circle cx="${(50 + rnd() * (W - 100)).toFixed(0)}" cy="${(50 + rnd() * (h - 100)).toFixed(0)}" r="${(0.8 + rnd() * 1.8).toFixed(1)}" fill="${CREAM}" opacity="${(0.25 + rnd() * 0.45).toFixed(2)}"/>`;
    return out;
  }

  // ── 앞면: 운세 한 장 → { svg, w, h } ─────────────────────────────
  function front(f) {
    const a = ARCANA[f.arcana] || ARCANA.star;
    const parts = [];
    let y = 0;
    const txt = (x, yy, size, fill, s, extra) => `<text x="${x}" y="${yy}" font-size="${size}" fill="${fill}" ${extra || ''}>${esc(s)}</text>`;

    // 번호 · 상징 그림 · 이름
    parts.push(txt(W / 2, 88, 30, GOLD, roman(f.id), `text-anchor="middle" font-family='${SERIF}' letter-spacing="6"`));
    parts.push(`<g transform="translate(${W / 2} 262)">${MOTIF[f.arcana] ? MOTIF[f.arcana]() : MOTIF.star()}</g>`);
    parts.push(`<path d="M120 432 h360 l-14 22 l14 22 h-360 l14 -22 z" fill="rgba(0,0,0,.28)" stroke="${GOLD}" stroke-width="2"/>`);
    parts.push(txt(W / 2, 462, 22, GOLD, a.en, `text-anchor="middle" font-family='${SERIF}' letter-spacing="4"`));
    parts.push(txt(W / 2, 506, 20, GOLD_DIM, a.ko, `text-anchor="middle" font-family='${SANS}'`));

    // 제목 · 등급
    y = 560;
    const titleFont = `800 38px ${SANS}`;
    wrap(f.title, titleFont, W - 120).forEach(line => {
      parts.push(txt(W / 2, y, 38, CREAM, line, `text-anchor="middle" font-family='${SANS}' font-weight="800"`));
      y += 48;
    });
    parts.push(txt(W / 2, y + 2, 26, GOLD, `✦ ${f.grade || '길'} ✦`, `text-anchor="middle" font-family='${SANS}' font-weight="700" letter-spacing="2"`));
    y += 30;
    parts.push(`<line x1="90" x2="${W - 90}" y1="${y}" y2="${y}" stroke="${GOLD_DIM}" stroke-width="1.2"/>`);
    y += 46;

    // 항목: 일 · 관계 · 건강 · 금전
    const bodyFont = `400 25px ${SANS}`;
    [['일', f.work], ['관계', f.relation], ['건강', f.health], ['금전', f.money]].forEach(([label, text]) => {
      if (!text) return;
      parts.push(txt(70, y, 21, GOLD, label, `font-family='${SANS}' font-weight="700"`));
      wrap(text, bodyFont, W - 210).forEach((line, i) => {
        parts.push(txt(150, y + i * 34, 25, CREAM, line, `font-family='${SANS}'`));
      });
      y += Math.max(1, wrap(text, bodyFont, W - 210).length) * 34 + 14;
    });

    // 행운: 아이템 · 색 · 숫자
    y += 6;
    parts.push(`<rect x="56" y="${y - 30}" width="${W - 112}" height="${f.colorHex ? 128 : 92}" rx="14" fill="rgba(0,0,0,.25)" stroke="${GOLD_DIM}" stroke-width="1.2"/>`);
    parts.push(txt(80, y + 2, 20, GOLD, '행운 아이템', `font-family='${SANS}' font-weight="700"`));
    parts.push(txt(220, y + 2, 23, CREAM, f.lucky, `font-family='${SANS}'`));
    if (f.colorHex) {
      parts.push(txt(80, y + 40, 20, GOLD, '행운의 색', `font-family='${SANS}' font-weight="700"`));
      parts.push(`<circle cx="232" cy="${y + 33}" r="11" fill="${esc(f.colorHex)}" stroke="${CREAM}" stroke-width="2"/>`);
      parts.push(txt(252, y + 40, 23, CREAM, f.color, `font-family='${SANS}'`));
      parts.push(txt(80, y + 78, 20, GOLD, '행운의 숫자', `font-family='${SANS}' font-weight="700"`));
      parts.push(txt(220, y + 79, 26, CREAM, String(f.number), `font-family='${SERIF}' font-weight="700"`));
      y += 128;
    } else {
      y += 92;
    }

    // 한마디
    y += 30;
    wrap(`“${f.word || ''}”`, `italic 400 24px ${SANS}`, W - 140).forEach(line => {
      if (line === '“”') return;
      parts.push(txt(W / 2, y, 24, GOLD, line, `text-anchor="middle" font-family='${SANS}' font-style="italic"`));
      y += 34;
    });
    parts.push(txt(W / 2, y + 14, 16, GOLD_DIM, '2027 · 정미년 운세', `text-anchor="middle" font-family='${SANS}' letter-spacing="3"`));
    const h = y + 66;

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}" viewBox="0 0 ${W} ${h}">
      <defs>${DEFS}<linearGradient id="gbg${f.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a.bg[0]}"/><stop offset="1" stop-color="${a.bg[1]}"/></linearGradient></defs>
      <rect width="${W}" height="${h}" rx="34" fill="url(#gbg${f.id})"/>${dust(f.id, h)}${frame(h)}${parts.join('')}</svg>`;
    return { svg, w: W, h };
  }

  // ── 뒷면 (뽑기 전 카드) ───────────────────────────────────────
  function back() {
    const h = 1000;
    let rays = '';
    for (let i = 0; i < 24; i++) {
      const ang = (Math.PI * 2 * i) / 24;
      rays += `<line x1="${(70 * Math.cos(ang)).toFixed(1)}" y1="${(70 * Math.sin(ang)).toFixed(1)}" x2="${(150 * Math.cos(ang)).toFixed(1)}" y2="${(150 * Math.sin(ang)).toFixed(1)}" stroke="${GOLD_DIM}" stroke-width="2"/>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${h}" width="100%" height="100%">
      <defs>${DEFS}<linearGradient id="gbk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a2160"/><stop offset="1" stop-color="#0e0b22"/></linearGradient>
      <pattern id="pdia" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M20 4 L36 20 L20 36 L4 20 Z" fill="none" stroke="rgba(227,195,114,.18)" stroke-width="1.2"/></pattern></defs>
      <rect width="${W}" height="${h}" rx="34" fill="url(#gbk)"/><rect x="30" y="30" width="${W - 60}" height="${h - 60}" rx="18" fill="url(#pdia)"/>${frame(h)}
      <g transform="translate(${W / 2} ${h / 2})">
        <circle r="190" fill="none" stroke="${GOLD}" stroke-width="3"/><circle r="168" fill="none" stroke="${GOLD_DIM}" stroke-width="1.2" stroke-dasharray="3 7"/>
        ${rays}<polygon points="${starPoly(8, 70, 30)}" fill="url(#gsun)" stroke="${GOLD}" stroke-width="3"/>
        <path d="M-150 -250 A26 26 0 1 0 -150 -198 A20 20 0 1 1 -150 -250 Z" fill="${GOLD}"/>${spark(150, -224, 18)}
        ${spark(-150, 224, 14)}${spark(150, 224, 14)}
      </g>
      <text x="${W / 2}" y="${h - 96}" text-anchor="middle" font-size="34" fill="${GOLD}" font-family='${SERIF}' letter-spacing="10">2027</text>
    </svg>`;
  }

  // SVG → PNG(data URL). 화면 표시와 «저장» 에 같은 그림을 쓴다 (길게 눌러 저장도 됨)
  function toPng(card, scale) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const k = scale || 2;
        const c = document.createElement('canvas');
        c.width = card.w * k; c.height = card.h * k;
        const g = c.getContext('2d');
        g.scale(k, k);
        g.drawImage(img, 0, 0, card.w, card.h);
        try { resolve(c.toDataURL('image/png')); } catch (e) { reject(e); }
      };
      img.onerror = reject;
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(card.svg);
    });
  }

  window.Tarot = { front, back, toPng, ARCANA };
})();
