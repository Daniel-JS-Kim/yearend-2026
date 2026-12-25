// 연말 행사 실시간 서버 (Cloudflare Worker + Durable Object, 2026-12-25)
// 주소와 요청 모양은 Apps Script 와 같다: GET ?a=state, POST {a:…}
// 더해진 것: GET ?a=live 로 연결(WebSocket)해 두면 상태가 바뀌는 순간 서버가 바로 보내 준다
import { DurableObject } from 'cloudflare:workers';
import { makeRules } from './rules.js';
import { makeStore } from './store.js';
import { makePhotos } from './photos.js';

const HEADERS = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' };
const WRONG_MAX = 20, WRONG_MS = 600000;   // 비밀번호: 한 곳에서 10분에 20번까지 틀릴 수 있다

export default {
  fetch(request, env) {
    // 모두가 한 방(event)을 쓴다. 처음 만들어질 때 한국과 가까운 곳에 두도록 부탁한다
    return env.ROOM.get(env.ROOM.idFromName('event'), { locationHint: 'apac-ne' }).fetch(request);
  }
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.store = makeStore(ctx.storage.sql, env);
    this.rules = makeRules(...this.store.services);
    if (!this.store.services[0].getActiveSpreadsheet().getSheetByName('state')) this.rules.setup();
    this.photos = makePhotos(ctx.storage.sql, env, () => JSON.parse(this.rules.doPost({ postData: { contents: JSON.stringify({ a: 'roster', key: env.ADMIN_KEY }) } }).text).devices);
    this.wrong = new Map();   // 접속한 곳 → { n: 틀린 수, at: 처음 틀린 시각, ok: 맞힌 적 있음 }
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  stateText() { return JSON.stringify(Object.assign({}, this.rules.readState(), { now: Date.now() })); }

  // 연결된 휴대폰의 마지막 신호(ping) 시각을 «지금 접속 중» 기록으로 옮긴다
  markActive() {
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() || {};
      if (!a.d) continue;
      const ping = this.ctx.getWebSocketAutoResponseTimestamp(ws);
      const at = Math.max(a.at, ping ? ping.getTime() : 0);
      if (at > Number(this.store.cache.get('hb|' + a.d) || 0)) this.store.cache.put('hb|' + a.d, String(at));
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const parameter = Object.fromEntries(url.searchParams);

    // ── 1. 실시간 연결 ───────────────────────────────────────
    if (parameter.a === 'live') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('{"ok":false,"reason":"websocket"}', { status: 426, headers: HEADERS });
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ d: /^[A-Za-z0-9-]{1,64}$/.test(parameter.d || '') ? parameter.d : '', at: Date.now() });
      server.send(this.stateText());
      return new Response(null, { status: 101, webSocket: client });
    }
    if (request.method === 'GET' && parameter.a === 'photo') return this.photos.image(parameter.id, parameter.s === '1');
    if (request.method === 'GET') return new Response(this.rules.doGet({ parameter }).text, { headers: HEADERS });
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: HEADERS });

    // ── 2. 요청 처리 (규칙은 Code.gs 그대로) ─────────────────────
    const text = await request.text();
    let b = null;
    try { b = JSON.parse(text); } catch (e) { /* 아래에서 거절 */ }
    if (!b || typeof b !== 'object' || text.length > (b.a === 'photo' ? 900000 : 200000)) return new Response('{"ok":false,"reason":"invalid"}', { headers: HEADERS });
    if (b.a === 'photo') return new Response(JSON.stringify(this.photos.save(b, this.rules.readState())), { headers: HEADERS });
    const from = request.headers.get('CF-Connecting-IP') || '';
    const isAdmin = !['join', 'submit', 'draw'].includes(b.a);
    if (isAdmin && this.blocked(from)) return new Response('{"ok":false,"reason":"auth"}', { headers: HEADERS });
    if (b.a === 'roster' || b.a === 'agg') this.markActive();
    const before = JSON.stringify(this.rules.readState());
    const answer = /^photo/.test(b.a) ? JSON.stringify(this.photos.admin(b)) : this.rules.doPost({ postData: { contents: text } }).text;
    if (isAdmin) this.countWrong(from, answer);
    if (b.a === 'reset' && b.scope !== 'step' && b.scope !== 'devices' && b.scope !== 'load' && answer === '{"ok":true}') this.store.clearAnswers();

    // 참가자를 지울 때는 사진도 같이 지운다
    if (b.a === 'reset' && b.scope !== 'step' && b.scope !== 'load' && JSON.parse(answer).ok) this.photos.clear();

    // ── 3. 상태가 바뀌었으면 모두에게 바로 보낸다 ──────────────────
    if (JSON.stringify(this.rules.readState()) !== before) {
      const s = this.stateText();
      for (const ws of this.ctx.getWebSockets()) { try { ws.send(s); } catch (e) { /* 이미 끊긴 연결 */ } }
    }
    return new Response(answer, { headers: HEADERS });
  }

  blocked(from) {
    const w = this.wrong.get(from);
    return !!w && !w.ok && w.n >= WRONG_MAX && Date.now() - w.at < WRONG_MS;
  }
  countWrong(from, answer) {
    if (answer !== '{"ok":false,"reason":"auth"}') { this.wrong.set(from, { n: 0, at: Date.now(), ok: true }); return; }
    const w = this.wrong.get(from);
    if (!w || Date.now() - w.at >= WRONG_MS) this.wrong.set(from, { n: 1, at: Date.now(), ok: !!(w && w.ok) });
    else w.n++;
  }

  webSocketMessage() { /* 휴대폰은 ping 만 보내고, 그 답은 자동으로 나간다 */ }
  webSocketClose(ws) { try { ws.close(); } catch (e) { /* 이미 닫힘 */ } }
}
