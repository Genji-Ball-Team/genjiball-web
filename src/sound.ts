// Every sound is made here, from noise and tones.
export class Sound {
  private ctx?: AudioContext;
  private master!: GainNode;
  /** How loud all of it is for you. */
  private loud!: GainNode;
  private mixed!: AudioNode;
  private hum!: { tone: OscillatorNode; gain: GainNode; pan: StereoPannerNode; filter: BiquadFilterNode };
  private noise!: AudioBuffer;
  on = true;
  /** 0 to 1. */
  volume = 1;
  /** Of the ball's hum. */
  hums = 1;

  /** Browsers only allow sound after a click. */
  start() {
    if (this.ctx) return void this.ctx.resume();
    const ctx = (this.ctx = new AudioContext());
    this.master = new GainNode(ctx, { gain: 0.7 });
    this.loud = ctx.createGain();
    this.mixed = ctx.createDynamicsCompressor();
    this.master.connect(this.mixed).connect(this.loud).connect(ctx.destination);
    this.setOn(this.on);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const tone = new OscillatorNode(ctx, { type: "sawtooth", frequency: 70 });
    const filter = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 300, Q: 4 });
    const gain = new GainNode(ctx, { gain: 0 }), pan = new StereoPannerNode(ctx);
    tone.connect(filter).connect(gain).connect(pan).connect(this.master);
    tone.start();
    this.hum = { tone, gain, pan, filter };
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
  private film?: MediaStreamAudioDestinationNode;
  /** The ball: louder when close, higher when fast. `side` is -1 (left) to 1. */
  ball(metres: number | null, speed = 0, side = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, { tone, gain, pan, filter } = this.hum;
    gain.gain.setTargetAtTime(metres === null ? 0 : (0.34 * this.hums) / (1 + (metres / 5) ** 1.6), t, 0.03);
    tone.frequency.setTargetAtTime(62 + speed * 0.55, t, 0.05);
    filter.frequency.setTargetAtTime(260 + speed * 7, t, 0.05);
    pan.pan.setTargetAtTime(side * 0.8, t, 0.03);
  }

  private tone(from: number, to: number, seconds: number, volume: number, type: OscillatorType = "sine", delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay, o = new OscillatorNode(this.ctx, { type, frequency: from }), g = new GainNode(this.ctx, { gain: 0 });
    o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + seconds);
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + seconds);
  }
  private hiss(from: number, to: number, seconds: number, volume: number, q = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, s = new AudioBufferSourceNode(this.ctx, { buffer: this.noise });
    const f = new BiquadFilterNode(this.ctx, { type: "bandpass", frequency: from, Q: q }), g = new GainNode(this.ctx, { gain: volume });
    f.frequency.exponentialRampToValueAtTime(to, t + seconds);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 0.4, seconds);
  }

  swing() { this.hiss(900, 3200, 0.16, 0.22, 1.4); }
  dash() { this.hiss(500, 2600, 0.3, 0.4, 0.9); this.tone(190, 60, 0.22, 0.14); }
  hit(speed: number, near: number) {
    const high = 1 + Math.min(speed, 400) / 420;
    for (const [k, v] of [[1, 0.3], [2.76, 0.16], [5.4, 0.08]]) this.tone(620 * high * k, 600 * high * k, 0.42, v * near, "sine");
    this.hiss(5200, 1800, 0.09, 0.5 * near, 0.7);
    this.tone(170, 55, 0.16, 0.5 * near);
  }
  bounce(near: number) { this.tone(130, 60, 0.12, 0.35 * near); }
  out(near: number) { this.tone(140, 28, 0.6, 0.8 * near); this.hiss(1800, 120, 0.55, 0.7 * near, 0.5); }
  tick(last: boolean) { this.tone(last ? 880 : 540, last ? 880 : 540, last ? 0.3 : 0.12, 0.13, "triangle"); }
  won() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.42, 0.16, "triangle", i * 0.09)); }
  lost() { [392, 311].forEach((f, i) => this.tone(f, f * 0.98, 0.42, 0.14, "triangle", i * 0.16)); }
}
