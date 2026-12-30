// One room. It only passes notes between the host and each guest until their browsers have found each other. It sleeps in between
// (hibernating WebSockets), so an open room costs nothing.
import { DurableObject } from "cloudflare:workers";
import type { Env } from "./index.ts";

/** Guests at once, characters in a note, and notes each may send: connecting takes about ten, for the host that times eleven. */
const GUESTS = 11, LONG = 16_000, NOTES = 100;
/** The host may be gone this long before the room is. */
const PATIENCE = 60_000;
/** Why a connection was closed. */
export const CLOSED = { noRoom: 4001, full: 4002, over: 4003, removed: 4004, tooMuch: 4005, replaced: 4006 };

interface Seat { id: number; name: string; notes: number }
/** The host is number 0. */
const HOST = 0;

export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  private seat = (ws: WebSocket) => ws.deserializeAttachment() as Seat;
  private get all() { return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN); }
  private get host() { return this.all.find((ws) => this.seat(ws).id === HOST); }
  private find = (id: number) => this.all.find((ws) => this.seat(ws).id === id);
  private tell(ws: WebSocket | undefined, note: object) {
    try {
      ws?.send(JSON.stringify(note));
    } catch { /* it's closing */ }
  }

  override async fetch(request: Request) {
    const params = new URL(request.url).searchParams, name = params.get("name")!, key = params.get("key"), { storage } = this.ctx;
    const known = await storage.get<string>("key");
    if (params.has("make")) {
      if (known) return new Response(null, { status: 409 });
      const made = crypto.randomUUID();
      await storage.put("key", made);
      await storage.deleteAlarm();
      return this.enter({ id: HOST, name, notes: 0 }, { kind: "room", code: params.get("code"), key: made });
    }
    if (!known) return refuse(CLOSED.noRoom);
    if (key) {
      if (key !== known) return refuse(CLOSED.noRoom);
      this.host?.close(CLOSED.replaced);
      await storage.deleteAlarm();
      const response = this.enter({ id: HOST, name, notes: 0 }, { kind: "room", code: params.get("code"), key }), { host } = this;
      // whoever came while the host was away
      for (const ws of this.all) if (ws !== host) this.tell(host, { kind: "joined", id: this.seat(ws).id, name: this.seat(ws).name });
      return response;
    }
    const { host } = this;
    if (!host) return refuse(CLOSED.noRoom);
    const ids = this.all.map((ws) => this.seat(ws).id);
    if (ids.length > GUESTS) return refuse(CLOSED.full);
    const id = crypto.getRandomValues(new Uint32Array(1))[0] || 1, response = this.enter({ id, name, notes: 0 }, { kind: "wait" });
    this.tell(host, { kind: "joined", id, name });
    return response;
  }
  private enter(seat: Seat, first: object) {
    const { 0: theirs, 1: ours } = new WebSocketPair();
    this.ctx.acceptWebSocket(ours);
    ours.serializeAttachment(seat);
    this.tell(ours, first);
    return new Response(null, { status: 101, webSocket: theirs });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const seat = this.seat(ws);
    if (typeof message !== "string" || message.length > LONG || ++seat.notes > NOTES * (seat.id === HOST ? GUESTS * 4 : 1)) return ws.close(CLOSED.tooMuch);
    ws.serializeAttachment(seat);
    let note: { to?: unknown; data?: unknown; remove?: unknown };
    try {
      note = JSON.parse(message);
    } catch {
      return;
    }
    if (seat.id !== HOST) return this.tell(this.host, { kind: "note", from: seat.id, data: note.data });
    if (typeof note.remove === "number" && note.remove !== HOST) this.find(note.remove)?.close(CLOSED.removed);
    else if (typeof note.to === "number" && note.to !== HOST) this.tell(this.find(note.to), { kind: "note", from: HOST, data: note.data });
  }
  override async webSocketClose(ws: WebSocket, code: number) {
    const { id } = this.seat(ws);
    if (id !== HOST) return this.tell(this.host, { kind: "gone", id });
    if (code === CLOSED.replaced || this.host) return;
    // on purpose: it's over now. Otherwise they may come back.
    if (code === 1000) await this.end();
    else await this.ctx.storage.setAlarm(Date.now() + PATIENCE);
  }
  override async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws, 1006);
  }
  override async alarm() {
    if (!this.host) await this.end();
  }
  private async end() {
    for (const ws of this.all) ws.close(CLOSED.over);
    await this.ctx.storage.deleteAll();
  }
}

/** A browser can't read why an upgrade failed, but it can read why a socket was closed. */
function refuse(code: number) {
  const { 0: theirs, 1: ours } = new WebSocketPair();
  ours.accept();
  ours.close(code);
  return new Response(null, { status: 101, webSocket: theirs });
}
