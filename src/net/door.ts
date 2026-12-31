// The line to the room's server (worker/room.ts), which only introduces people to each other.
const PING = 45_000, AGAIN = 1500, TRIES = 12;
/** Why the server closed it, in worker/room.ts. */
const WHY: Record<number, string> = {
  4001: "This room isn't there any more.",
  4002: "This room is full.",
  4003: "The host closed the room.",
  4004: "The host removed you from the room.",
  4007: "The host lets nobody new in.",
  4008: "Log in with Discord first.",
};
export const LOST = "No connection to the server. Try again in a moment.";
export type Notice =
  | { kind: "room"; code: string; key: string }
  | { kind: "wait" }
  | { kind: "joined"; id: number; name: string }
  | { kind: "note"; from: number; data: unknown }
  | { kind: "gone"; id: number };

export class Door {
  private ws!: WebSocket;
  private timer = 0;
  private shut = false;
  private room: { code: string; key: string } | null = null;
  private tries = 0;
  /** Said while the line was down. */
  private waiting: object[] = [];
  private closed = false;

  /** `code`: of the room to join. Without it a new one is opened. */
  constructor(private name: string, private code: string | null, private onNotice: (notice: Notice) => void, private onClose: (why: string) => void) {
    this.open();
  }
  private open() {
    const { room } = this, at = room?.code ?? this.code;
    const url = new URL(`api/rooms${at ? `/${at}` : ""}`, location.origin);
    url.protocol = url.protocol.replace("http", "ws");
    url.searchParams.set("name", this.name);
    if (room) url.searchParams.set("key", room.key);
    const ws = (this.ws = new WebSocket(url));
    ws.onmessage = ({ data }) => {
      if (data === "pong") return;
      const notice: Notice = JSON.parse(data);
      if (notice.kind === "room") {
        this.room = notice;
        this.tries = 0;
        if (this.closed) this.send({ closed: true });
        for (const note of this.waiting.splice(0)) this.send(note);
      }
      this.onNotice(notice);
    };
    ws.onclose = ({ code }) => {
      clearInterval(this.timer);
      if (this.shut) return;
      // a host comes back to the room by its key: without that nobody new could join
      if (this.room && !WHY[code] && this.tries++ < TRIES) return void setTimeout(() => this.shut || this.open(), AGAIN * this.tries);
      this.shut = true;
      this.onClose(WHY[code] ?? LOST);
    };
    clearInterval(this.timer);
    this.timer = window.setInterval(() => ws.readyState === WebSocket.OPEN && ws.send("ping"), PING);
  }
  private send(note: object) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(note));
    else if (this.room && !this.shut) this.waiting.push(note);
  }
  note(data: unknown, to?: number) {
    this.send({ to, data });
  }
  /** Whether anyone new may come in. */
  let(open: boolean) {
    this.closed = !open;
    if (this.ws.readyState === WebSocket.OPEN) this.send({ closed: !open });
  }
  remove(id: number) {
    this.send({ remove: id });
  }
  close() {
    this.shut = true;
    clearInterval(this.timer);
    this.ws.close(1000);
  }
}
