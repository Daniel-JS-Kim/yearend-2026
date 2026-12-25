// 사진 확인 페이지 (2026-12-25): 도우미가 휴대폰으로 드레스코드 사진을 보고 큰 화면에 보일 것을 고른다
(async function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ── 1. 로그인 ──────────────────────────────────────────────
  if (!sessionStorage.getItem('admin_key')) {
    $('login').classList.remove('hidden');
    await new Promise(done => {
      const go = () => { if ($('key').value) { sessionStorage.setItem('admin_key', $('key').value); done(); } };
      $('login-btn').addEventListener('click', go);
      $('key').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    });
    $('login').classList.add('hidden');
  }
  $('ck').classList.remove('hidden');
  const { config } = await Api.loadData();

  // ── 2. 목록 그리기: 확인 기다리는 사진 먼저 ─────────────────────────
  let list = [], drawn = '';
  function draw(r) {
    if (!r || !Array.isArray(r.photos)) return;
    list = r.photos.slice().sort((a, b) => a.ok - b.ok || b.at - a.at);
    const wait = list.filter(f => !f.ok).length;
    $('ck-title').textContent = list.length ? `기다리는 사진 ${wait}장 / 전체 ${list.length}장` : '아직 올라온 사진이 없어요';
    $('ck-all').disabled = !wait;
    const html = list.map(f => `<div class="ck-card${f.ok ? ' ok' : ''}"><img src="${esc(Api.photoUrl(f.id))}" alt=""><p>${esc(Scoring.teamName(config, f.team))} · ${esc(f.nick)}</p>
      <div><button data-id="${esc(f.id)}" data-do="${f.ok ? 'hide' : 'show'}" class="${f.ok ? '' : 'primary'}">${f.ok ? '숨기기' : '보이기'}</button><button data-id="${esc(f.id)}" data-do="del">지우기</button></div></div>`).join('');
    if (html !== drawn) { $('ck-grid').innerHTML = html; drawn = html; }
  }
  const load = () => Api.admin('photos', {}).then(draw, () => {});
  $('ck-all').addEventListener('click', () => Api.admin('photo_set', { ids: list.filter(f => !f.ok).map(f => f.id), ok: 1 }).then(draw));
  // 지우기는 두 번 눌러야 한다
  $('ck-grid').addEventListener('click', e => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    const ids = [b.dataset.id];
    if (b.dataset.do === 'del') {
      if (!b.classList.contains('danger')) { b.classList.add('danger'); b.textContent = '정말 지우기'; return; }
      Api.admin('photo_del', { ids }).then(draw);
    } else Api.admin('photo_set', { ids, ok: b.dataset.do === 'show' ? 1 : 0 }).then(draw);
  });
  load();
  setInterval(load, 3000);
})();
