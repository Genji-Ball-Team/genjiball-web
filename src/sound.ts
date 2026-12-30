// The sounds (public/sounds), and how loud, fast and from which side each is played.
const NAMES = ["hit", "swing", "dash", "bounce", "out", "tick", "go", "won", "lost", "hum"] as const;
type Name = (typeof NAMES)[number];
/** Picked by listening to a whole round: the hit is what counts, the rest stays under it. */
const LOUD: Record<Name, number> = { hit: 0.37, swing: 0.11, dash: 0.2, bounce: 0.19, out: 0.34, tick: 0.19, go: 0.21, won: 0.24, lost: 0.28, hum: 0.025 };
/** All of it, on top of that. */
const MASTER = 1.6;
/** Hits get higher with the ball's speed, up to here, and so does the hum. */
const FAST = 400, HIGHEST_HIT = 1.6, HUM = [0.8, 2.1];

/** Fetched right away, so the first one is there in time. */
const files = new Map(NAMES.map((name) => [name, fetch(`${import.meta.env.BASE_URL}sounds/${name}.flac`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)]));

export class Sound {
  private ctx?: AudioContext;
  private master!: GainNode;
  /** How loud all of it is for you. */
  private loud!: GainNode;
  private mixed!: AudioNode;
  private buffers = new Map<Name, AudioBuffer>();
  private hum?: { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode };
  private film?: MediaStreamAudioDestinationNode;
  on = true;
  /** 0 to 1. */
  volume = 1;
  /** Of the ball's hum. */
  hums = 1;

  /** Browsers only allow sound after a click. */
  start() {
    if (this.ctx) return void this.ctx.resume();
    const ctx = (this.ctx = new AudioContext({ latencyHint: "interactive" }));
    this.master = new GainNode(ctx, { gain: MASTER });
    this.loud = ctx.createGain();
    this.mixed = ctx.createDynamicsCompressor();
    this.master.connect(this.mixed).connect(this.loud).connect(ctx.destination);
    this.setOn(this.on);
    for (const [name, file] of files) void file.then(async (bytes) => {
      if (!bytes) return;
      this.buffers.set(name, await ctx.decodeAudioData(bytes));
      if (name === "hum") this.startHum(ctx);
    });
  }
  private startHum(ctx: AudioContext) {
    const source = new AudioBufferSourceNode(ctx, { buffer: this.buffers.get("hum")!, loop: true }), gain = new GainNode(ctx, { gain: 0 }), pan = new StereoPannerNode(ctx);
    source.connect(gain).connect(pan).connect(this.master);
    source.start();
    this.hum = { source, gain, pan };
  }
  setOn(on: boolean) {
    this.on = on;
    if (this.ctx) this.loud.gain.setTargetAtTime(on ? this.volume : 0, this.ctx.currentTime, 0.02);
  }
  /** The sound for a video, at full volume whatever is set here. */
  tap() {
    if (!this.ctx) return null;
    this.film ??= this.ctx.createMediaStreamDestination();
    this.mixed.connect(this.film);
    return this.film.stream;
  }
  /** The ball: louder when close, higher when fast. `side` is -1 (left) to 1. */
  ball(metres: number | null, speed = 0, side = 0) {
    if (!this.ctx || !this.hum) return;
    const t = this.ctx.currentTime, { source, gain, pan } = this.hum, [low, high] = HUM;
    gain.gain.setTargetAtTime(metres === null ? 0 : (LOUD.hum * 1.6 * this.hums) / (1 + (metres / 7) ** 1.4), t, 0.03);
    source.playbackRate.setTargetAtTime(low + (high - low) * Math.min(1, speed / FAST), t, 0.05);
    pan.pan.setTargetAtTime(side * 0.8, t, 0.03);
  }

  private play(name: Name, near = 1, rate = 1) {
    const buffer = this.buffers.get(name);
    if (!this.ctx || !buffer) return;
    const source = new AudioBufferSourceNode(this.ctx, { buffer, playbackRate: rate });
    source.connect(new GainNode(this.ctx, { gain: LOUD[name] * near })).connect(this.master);
    source.start();
  }
  swing() { this.play("swing"); }
  dash() { this.play("dash"); }
  hit(speed: number, near: number) { this.play("hit", near, 1 + (HIGHEST_HIT - 1) * Math.min(1, speed / FAST)); }
  bounce(near: number) { this.play("bounce", near); }
  out(near: number) { this.play("out", near); }
  /** `last`: the ball is there. */
  tick(last: boolean) { this.play(last ? "go" : "tick"); }
  won() { this.play("won"); }
  lost() { this.play("lost"); }
}
