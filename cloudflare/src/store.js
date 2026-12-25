// Code.gs 가 쓰는 구글 서비스(시트 · 캐시 · 속성 · 잠금)를 메모리 + SQLite 로 대신한다
// 읽기는 메모리에서, 쓰기는 메모리와 SQLite 에 같이. 서버가 잠들었다 깨어나면 SQLite 에서 되살린다
export function makeStore(sql, env) {
  sql.exec('CREATE TABLE IF NOT EXISTS cells (sheet TEXT, row INTEGER, json TEXT, PRIMARY KEY (sheet, row))');
  sql.exec('CREATE TABLE IF NOT EXISTS answers (k TEXT PRIMARY KEY, v TEXT)');

  // ── 1. 시트 ────────────────────────────────────────────────
  const data = {};   // 시트 이름 → 줄 배열
  for (const r of sql.exec('SELECT sheet, row, json FROM cells ORDER BY sheet, row')) (data[r.sheet] = data[r.sheet] || [])[r.row] = JSON.parse(r.json);
  const blank = r => !r || r.every(c => c === '' || c === undefined || c === null);
  function save(name, i) {
    if (blank(data[name][i])) sql.exec('DELETE FROM cells WHERE sheet = ? AND row = ?', name, i);
    else sql.exec('INSERT OR REPLACE INTO cells VALUES (?, ?, ?)', name, i, JSON.stringify(data[name][i]));
  }
  function sheetOf(name) {
    if (!data[name]) return null;
    const d = data[name];
    const last = () => { while (d.length && blank(d[d.length - 1])) d.pop(); return d.length; };
    return {
      getLastRow: last,
      getDataRange: () => ({ getValues: () => { last(); return Array.from(d, r => (r || []).slice()); } }),
      appendRow: r => { d[last()] = r.slice(); save(name, d.length - 1); },
      getRange: (row, col, nr, nc) => ({
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => {
          const r = d[row - 1 + i]; return r && r[col - 1 + j] !== undefined ? r[col - 1 + j] : '';
        })),
        setValues: v => { for (let i = 0; i < nr; i++) {
          const at = row - 1 + i;
          while (d.length <= at) d.push([]);
          for (let j = 0; j < nc; j++) d[at][col - 1 + j] = v[i][j];
          save(name, at);
        } },
        clearContent: () => { for (let i = 0; i < nr; i++) {
          const at = row - 1 + i;
          if (!d[at]) continue;
          for (let j = 0; j < nc; j++) d[at][col - 1 + j] = '';
          save(name, at);
        } }
      })
    };
  }
  const book = { getSheetByName: sheetOf, insertSheet: n => { data[n] = []; return sheetOf(n); } };

  // ── 2. 캐시: 응답('r|…')은 시트로 옮기기 전까지 여기에만 있으므로 SQLite 에도 남긴다. 나머지는 메모리만 ──
  const mem = new Map();
  for (const r of sql.exec('SELECT k, v FROM answers')) mem.set(r.k, r.v);
  const cache = {
    get: k => (mem.has(k) ? mem.get(k) : null),
    put: (k, v) => { mem.set(k, v); if (k.startsWith('r|')) sql.exec('INSERT OR REPLACE INTO answers VALUES (?, ?)', k, v); },
    remove: k => { mem.delete(k); if (k.startsWith('r|')) sql.exec('DELETE FROM answers WHERE k = ?', k); },
    getAll: ks => { const o = {}; ks.forEach(k => { if (mem.has(k)) o[k] = mem.get(k); }); return o; },
    removeAll: ks => ks.forEach(k => cache.remove(k))
  };
  // 전체 초기화 때: 캐시에 남은 응답과 접속 기록도 지운다
  function clearAnswers() {
    sql.exec('DELETE FROM answers');
    for (const k of [...mem.keys()]) if (/^(r|hb)\|/.test(k)) mem.delete(k);
  }

  // ── 3. 속성 · 잠금(한 번에 하나씩만 처리하므로 늘 성공) · 출력 ──────────
  const props = {};
  ['ADMIN_KEY', 'ANSWERS', 'TEAM_COUNT', 'DEPT_COUNT', 'FORTUNE_COUNT', 'CLOSE_AT'].forEach(k => { if (env[k]) props[k] = env[k]; });
  return {
    cache, clearAnswers,
    services: [
      { getActiveSpreadsheet: () => book },
      { getScriptCache: () => cache },
      { getScriptProperties: () => ({ getProperties: () => props }) },
      { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
      { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
      { log() {} }
    ]
  };
}
