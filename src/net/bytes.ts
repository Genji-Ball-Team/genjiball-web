// Numbers to bytes and back.
import { clamp, type Vec } from "../sim/math.ts";

/** Positions in 1/256 m: 4 mm, up to 128 m away. */
const FINE = 256;

export class Writer {
  private view = new DataView(new ArrayBuffer(8192));
  length = 0;
  u8(v: number) { this.view.setUint8(this.length, v); this.length += 1; }
  i8(v: number) { this.view.setInt8(this.length, v); this.length += 1; }
  u16(v: number) { this.view.setUint16(this.length, v); this.length += 2; }
  i16(v: number) { this.view.setInt16(this.length, v); this.length += 2; }
  u32(v: number) { this.view.setUint32(this.length, v); this.length += 4; }
  f32(v: number) { this.view.setFloat32(this.length, v); this.length += 4; }
  vec(v: Vec) { this.f32(v[0]); this.f32(v[1]); this.f32(v[2]); }
  /** A position, to the nearest 4 mm. */
  near(v: Vec) { for (let i = 0; i < 3; i++) this.i16(clamp(Math.round(v[i] * FINE), -32768, 32767)); }
  /** Everything another one wrote. */
  add(other: Writer) {
    new Uint8Array(this.view.buffer).set(other.bytes(), this.length);
    this.length += other.length;
  }
  /** What's written so far. It changes with the next write: copy it to keep it. */
  bytes() { return new Uint8Array(this.view.buffer, 0, this.length); }
}

/** Reading past the end throws a RangeError, and so does a place that can't be: what comes in from someone else may be anything. */
export class Reader {
  private view: DataView;
  private at = 0;
  constructor(bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  private skip(by: number) { return (this.at += by) - by; }
  u8() { return this.view.getUint8(this.skip(1)); }
  i8() { return this.view.getInt8(this.skip(1)); }
  u16() { return this.view.getUint16(this.skip(2)); }
  i16() { return this.view.getInt16(this.skip(2)); }
  u32() { return this.view.getUint32(this.skip(4)); }
  f32() { return this.view.getFloat32(this.skip(4)); }
  /** A number there can be, not NaN or endless. */
  real() {
    const v = this.f32();
    if (!Number.isFinite(v)) throw new RangeError();
    return v;
  }
  vec(): Vec { return [this.real(), this.real(), this.real()]; }
  near(): Vec { return [this.i16() / FINE, this.i16() / FINE, this.i16() / FINE]; }
}
