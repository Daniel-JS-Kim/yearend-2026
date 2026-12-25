// 드레스코드 사진 (2026-12-25): 휴대폰에서 줄여 보낸 JPEG 를 한 사람에 한 장 저장한다
//   POST {a:'photo', device_id, data}            참석자: 올리기 (드레스코드 순서일 때만, 다시 올리면 바뀜)
//   POST {a:'photos', key}                       진행자: 목록 (사진 내용 없이 번호 · 이름 · 확인 여부)
//   POST {a:'photo_set', key, ids, ok}           진행자: 큰 화면에 보이기(1) · 숨기기(0)
//   POST {a:'photo_del', key, ids}               진행자: 지우기
//   data 와 함께 thumb(작은 사진)를 받아 투표 화면에 쓴다. GET 에 s=1 을 붙이면 작은 사진
//   GET  ?a=photo&id=번호                         사진. 번호는 추측할 수 없는 난수
// 올리면 바로 큰 화면에 나온다(ok = 1). 진행자가 숨기면 0 (2026-12-25)
// 사진은 저장소가 아니라 이 서버에만 있고, 전체 초기화하면 지워진다
const JSON_NO = reason => ({ ok: false, reason });
export function makePhotos(sql, env, roster) {
  sql.exec('CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, device TEXT UNIQUE, data BLOB, ok INTEGER, at INTEGER)');
  sql.exec('CREATE TABLE IF NOT EXISTS thumbs (id TEXT PRIMARY KEY, data BLOB)');
  const tidy = () => sql.exec('DELETE FROM thumbs WHERE id NOT IN (SELECT id FROM photos)');
  // JPEG 데이터 주소 → 바이트 (아니면 null)
  function jpeg(text) {
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(typeof text === 'string' ? text : '');
    if (!m || m[1].length % 4) return null;
    const bytes = Uint8Array.from(atob(m[1]), c => c.charCodeAt(0));
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? bytes : null;
  }
  const idsOf = b => (Array.isArray(b.ids) ? b.ids.map(String).slice(0, 300) : []);

  function save(b, state) {
    if (env.CLOSE_AT && Date.now() > Date.parse(env.CLOSE_AT)) return JSON_NO('closed');
    if (state.program !== 'dress' || state.phase === 'result') return JSON_NO('closed');
    const bytes = jpeg(b.data), small = jpeg(b.thumb);
    if (!bytes || (b.thumb !== undefined && !small)) return JSON_NO('invalid');
    const device = String(b.device_id);
    if (!roster().some(d => d.device === device && d.nick)) return JSON_NO('join');
    const id = crypto.randomUUID();
    sql.exec('DELETE FROM photos WHERE device = ?', device);
    sql.exec('INSERT INTO photos VALUES (?, ?, ?, 1, ?)', id, device, bytes.buffer, Date.now());
    if (small) sql.exec('INSERT INTO thumbs VALUES (?, ?)', id, small.buffer);
    tidy();
    return { ok: true };
  }
  function admin(b) {
    if (!env.ADMIN_KEY || b.key !== env.ADMIN_KEY) return JSON_NO('auth');
    if (b.a === 'photo_set') idsOf(b).forEach(id => sql.exec('UPDATE photos SET ok = ? WHERE id = ?', b.ok ? 1 : 0, id));
    else if (b.a === 'photo_del') { idsOf(b).forEach(id => sql.exec('DELETE FROM photos WHERE id = ?', id)); tidy(); }
    else if (b.a !== 'photos') return JSON_NO('unknown');
    const who = new Map(roster().map(d => [d.device, d]));
    const list = [...sql.exec('SELECT id, device, ok, at FROM photos ORDER BY at')].filter(r => who.has(r.device))
      .map(r => ({ id: r.id, ok: r.ok, at: r.at, team: who.get(r.device).team, nick: who.get(r.device).nick }));
    return { ok: true, photos: list };
  }
  function image(id, small) {
    const r = (small ? [...sql.exec('SELECT data FROM thumbs WHERE id = ?', String(id || ''))][0] : null) || [...sql.exec('SELECT data FROM photos WHERE id = ?', String(id || ''))][0];
    if (!r) return new Response(null, { status: 404 });
    return new Response(r.data, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' } });
  }
  return { save, admin, image, clear: () => { sql.exec('DELETE FROM photos'); tidy(); } };
}
