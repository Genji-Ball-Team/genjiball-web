// The direct connection between two browsers (WebRTC), with two lines in it: `ticks` is for the game, where only the newest counts and
// nothing is sent twice, `talk` for the few things that have to arrive.
const SERVERS: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];
/** Connecting takes a second or two. After this it won't work any more. */
const PATIENCE = 20_000;
/** A line that broke may come back by itself. */
const BROKEN = 7000;
/** With this much still waiting to go out, a tick's message is left out. */
const FULL = 32_000;
/** The longest thing that's ever said, and messages a second: a game sends 63. Over that they aren't read, and far over it's no game. */
const LONG = 8000, MANY = 250, FLOOD = 2500;

/** What two browsers have to tell each other to connect. */
export type Hint = { sdp: RTCSessionDescriptionInit } | { ice: RTCIceCandidateInit };

export class Peer {
  onTick: (bytes: Uint8Array) => void = () => {};
  onTalk: (message: unknown) => void = () => {};
  onOpen: () => void = () => {};
  /** It's over, or never worked. */
  onClose: (opened: boolean) => void = () => {};
  opened = false;
  private pc = new RTCPeerConnection({ iceServers: SERVERS });
  private ticks = this.pc.createDataChannel("ticks", { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
  private talk = this.pc.createDataChannel("talk", { negotiated: true, id: 1 });
  private early: RTCIceCandidateInit[] = [];
  private closed = false;
  private second = 0;
  private count = 0;
  private timer = window.setTimeout(() => this.close(), PATIENCE);

  constructor(private hint: (hint: Hint) => void, calls: boolean) {
    const { pc, ticks, talk } = this;
    ticks.binaryType = "arraybuffer";
    ticks.onmessage = ({ data }) => data instanceof ArrayBuffer && this.counted() <= MANY && this.onTick(new Uint8Array(data));
    talk.onmessage = ({ data }) => {
      if (this.counted() > MANY || typeof data !== "string" || data.length > LONG) return;
      let message: unknown;
      try {
        message = JSON.parse(data);
      } catch {
        return;
      }
      this.onTalk(message);
    };
    ticks.onclose = talk.onclose = () => this.close();
    const open = () => {
      if (this.opened || ticks.readyState !== "open" || talk.readyState !== "open") return;
      clearTimeout(this.timer);
      this.opened = true;
      this.onOpen();
    };
    ticks.onopen = talk.onopen = open;
    pc.onicecandidate = ({ candidate }) => candidate && hint({ ice: candidate.toJSON() });
    pc.onconnectionstatechange = () => {
      const { connectionState: now } = pc;
      if (now === "failed" || now === "closed") return this.close();
      if (!this.opened) return;
      clearTimeout(this.timer);
      if (now === "disconnected") this.timer = window.setTimeout(() => this.close(), BROKEN);
    };
    if (calls) void this.say(() => pc.setLocalDescription());
  }
  /** Messages so far this second. */
  private counted() {
    const now = performance.now();
    if (now - this.second > 1000) [this.second, this.count] = [now, 0];
    if (++this.count > FLOOD) this.close();
    return this.count;
  }
  private async say(set: () => Promise<void>) {
    try {
      await set();
      this.hint({ sdp: this.pc.localDescription!.toJSON() });
    } catch {
      this.close();
    }
  }
  /** Something the other one said about how to reach them. */
  async hear(hint: Hint) {
    const { pc } = this;
    try {
      if ("ice" in hint) {
        if (pc.remoteDescription) await pc.addIceCandidate(hint.ice);
        else this.early.push(hint.ice);
      } else if ("sdp" in hint) {
        await pc.setRemoteDescription(hint.sdp);
        for (const ice of this.early.splice(0)) await pc.addIceCandidate(ice);
        if (hint.sdp.type === "offer") await this.say(() => pc.setLocalDescription());
      }
    } catch { /* one that makes no sense: another may still work */ }
  }

  tick(bytes: Uint8Array<ArrayBuffer>) {
    if (this.opened && this.ticks.readyState === "open" && this.ticks.bufferedAmount < FULL) this.ticks.send(bytes);
  }
  tell(message: object) {
    if (this.talk.readyState === "open") this.talk.send(JSON.stringify(message));
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    this.pc.close();
    this.onClose(this.opened);
  }
}
