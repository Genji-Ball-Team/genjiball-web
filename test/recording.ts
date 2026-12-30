import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
/** Reads a recording made in Overwatch (test/recordings, gzipped JSON). */
export const recording = <T>(file: string): T => JSON.parse(gunzipSync(readFileSync(new URL(`./recordings/${file}`, import.meta.url))).toString()) as T;
