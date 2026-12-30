// Films the canvas while a replay plays, with its sound, the ball's speed and the logo on it.
import { C } from "../view/theme.ts";

/** mp4 first: it plays everywhere. Not every browser can make it. */
const KINDS = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
const RATE = 60, SHORT_SIDE = 1080, LONG_SIDE = 1920;
/** Chrome makes about twice as many of this picture. 15 seconds should stay below 10 MB, to post them anywhere. */
const BITS = { videoBitsPerSecond: 2_100_000, audioBitsPerSecond: 128_000 };
const logo = new Image();

export class Video {
  static get kind() { return globalThis.MediaRecorder && "captureStream" in HTMLCanvasElement.prototype ? KINDS.find((k) => MediaRecorder.isTypeSupported(k)) : undefined; }
  private canvas = document.createElement("canvas");
  private g = this.canvas.getContext("2d", { alpha: false })!;
  private recorder: MediaRecorder;
  private parts: Blob[] = [];
  private stream: MediaStream;

  constructor(private from: HTMLCanvasElement, sound: MediaStream | null) {
    logo.src ||= "./favicon.svg";
    const { width, height } = from, share = Math.min(SHORT_SIDE / Math.min(width, height), LONG_SIDE / Math.max(width, height));
    // encoders want even numbers
    this.canvas.width = Math.round((width * share) / 2) * 2;
    this.canvas.height = Math.round((height * share) / 2) * 2;
    this.stream = this.canvas.captureStream(RATE);
    for (const track of sound?.getAudioTracks() ?? []) this.stream.addTrack(track.clone());
    this.recorder = new MediaRecorder(this.stream, { mimeType: Video.kind, ...BITS });
    this.recorder.addEventListener("dataavailable", (e) => e.data.size && this.parts.push(e.data));
  }
  start() { this.recorder.start(); }
  /** Right after the canvas was drawn: later it may be empty. */
  frame(speed: string, yours: boolean) {
    const { g, canvas: { width, height } } = this, unit = Math.min(width, height) / 100;
    g.drawImage(this.from, 0, 0, width, height);
    g.font = `800 ${unit * 8}px Saira`;
    g.fontStretch = "condensed";
    g.textAlign = "center";
    g.textBaseline = "top";
    g.fillStyle = yours ? C.down : C.fg;
    g.fillText(speed, width / 2, unit * 4);
    if (logo.complete && logo.naturalWidth) g.drawImage(logo, width - unit * 9.5, height - unit * 9.5, unit * 5.5, unit * 5.5);
  }
  /** Nothing is drawn while the page is hidden. */
  hold(on: boolean) {
    if (this.recorder.state !== "inactive") on ? this.recorder.pause() : this.recorder.resume();
  }
  stop(): Promise<File> {
    const type = this.recorder.mimeType.split(";")[0] || "video/mp4";
    return new Promise((done) => {
      this.recorder.addEventListener("stop", () => {
        for (const track of this.stream.getTracks()) track.stop();
        const now = new Date(), two = (n: number) => String(n).padStart(2, "0");
        const when = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`;
        done(new File(this.parts, `Genji Ball ${when}.${type.endsWith("mp4") ? "mp4" : "webm"}`, { type }));
      });
      this.recorder.stop();
    });
  }
}
