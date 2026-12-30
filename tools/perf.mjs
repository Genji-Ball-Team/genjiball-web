// Measures what a frame costs, in a headless browser. Frames are driven by hand with a fixed clock and fixed random numbers,
// so two runs play the same rounds. node tools/perf.mjs [cpu] [slow] [gpu] [weak] [garbage] [live]   (all of them without a name)
//   cpu      our code per frame, by part, with the draw calls and triangles
//   slow     the same with the processor slowed 4 and 6 times: a stand-in for a weak one
//   gpu      the graphics part at three resolutions: what a pixel costs and what's fixed. Waits for the GPU after each frame
//   weak     the same without a GPU (SwiftShader): only good for comparing, no real device draws like this
//   levels   every level "auto" can pick: the GPU waited for, and without a GPU
//   garbage  memory asked for per frame, and by which functions
//   live     real time, real frames: how long they are apart, and the long ones
// Don't measure on a server others save to (it reloads): run Vite in a copy and pass URL=. LOOK= is low, medium,
// high (without it) or auto.
import { chromium } from "playwright-core";

const URL_ = process.env.URL ?? "http://127.0.0.1:4143/", LOOK = process.env.LOOK ?? "high";
const only = process.argv.slice(2), wants = (name) => !only.length || only.includes(name);
const DESK = { viewport: { width: 1440, height: 810 } }, SHARP = { ...DESK, deviceScaleFactor: 2 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true };
const metal = ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"], software = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

/** Before the page's own code: fixed random numbers, and frames we can take over. */
const prepare = (hold) => {
  let seed = 11;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const real = window.requestAnimationFrame.bind(window), perf = (window.perf = { held: hold, next: null, now: 60000, seed: (n) => (seed = n) });
  window.requestAnimationFrame = (run) => {
    if (!perf.held) return real((now) => (perf.held ? (perf.next = run) : run((perf.now = now))));
    perf.next = run;
    return 0;
  };
  /** One frame, `ms` after the last. */
  perf.frame = (ms = 1000 / 60) => {
    const run = perf.next;
    perf.next = null;
    run((perf.now += ms));
  };
};
/** Once in a game: plays by itself, and times the parts. */
const instrument = () => {
  const { gb, perf } = window, { stage, show, input } = gb, info = stage.renderer.info;
  const take = input.take.bind(input);
  input.take = () => {
    const w = take(), g = gb.game, you = g.you, near = g.ball && g.target === you && Math.hypot(...g.ball.at.map((v, i) => v - you.body.eye[i])) < g.ball.speed * 0.13 + 2;
    return { ...w, facing: input.facing, deflect: !!near, forward: Math.sin(perf.now / 900), left: Math.cos(perf.now / 700) };
  };
  perf.parts = { sim: 0, draw: 0, submit: 0 };
  const time = (object, key, part) => {
    const run = object[key].bind(object);
    object[key] = (...all) => {
      const t = performance.now(), back = run(...all);
      perf.parts[part] += performance.now() - t;
      return back;
    };
  };
  time(gb.game, "step", "sim");
  time(show, "draw", "draw");
  time(stage, "render", "submit");
  info.autoReset = false;
  const gl = stage.renderer.getContext(), pixel = new Uint8Array(4);
  perf.finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  const middle = (list, at) => list.sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * at))];
  perf.summary = (list) => ({ mid: middle(list, 0.5), high: middle(list, 0.99), most: middle(list, 1) });
  perf.run = (count, wait) => {
    const all = [], split = { sim: [], draw: [], submit: [] }, slowest = [];
    let calls = 0, triangles = 0;
    for (let i = 0; i < count; i++) {
      for (const key in perf.parts) perf.parts[key] = 0;
      info.reset();
      const programs = info.programs.length, t = performance.now();
      perf.frame();
      if (wait) perf.finish();
      const ms = performance.now() - t;
      all.push(ms);
      for (const key in split) split[key].push(perf.parts[key]);
      calls += info.render.calls;
      triangles += info.render.triangles;
      slowest.push({ i, ms: +ms.toFixed(1), ...Object.fromEntries(Object.entries(perf.parts).map(([k, v]) => [k, +v.toFixed(1)])), shaders: info.programs.length - programs, events: gb.game.events.map((e) => e.kind).join() });
    }
    slowest.sort((a, b) => b.ms - a.ms);
    return {
      all: perf.summary(all), ...Object.fromEntries(Object.entries(split).map(([k, v]) => [k, perf.summary(v)])),
      calls: Math.round(calls / count), triangles: Math.round(triangles / count), programs: info.programs.length, slowest: slowest.slice(0, 3),
    };
  };
};

async function open(browser, device, bots, hold = false) {
  const page = await (await browser.newContext(device)).newPage();
  page.on("pageerror", (e) => console.log("error:", e.stack.slice(0, 300)));
  await page.addInitScript(prepare, hold);
  await page.goto(URL_);
  await page.waitForSelector("body[data-ready]", { timeout: 40000 });
  await page.evaluate(([bots, look]) => {
    document.querySelector(`#quality [value=${look}]`)?.click();
    const input = document.getElementById("bots");
    input.value = bots;
    input.dispatchEvent(new Event("input"));
  }, [bots, LOOK]);
  // the same round, however many random numbers were used up to here
  await page.evaluate(() => window.perf.seed(5));
  await page.click("#play");
  await page.waitForFunction(() => window.gb.game, null, { polling: 100, timeout: 20000 });
  return page;
}
/** In a game, past the countdown (played without drawing it), frames in our hands. */
async function ready(browser, device, bots, warm = 20) {
  const page = await open(browser, device, bots, true);
  await page.evaluate(instrument);
  await page.waitForFunction(() => window.perf.next, null, { polling: 20 });
  await page.evaluate((n) => {
    const { stage } = window.gb, { render } = stage;
    stage.render = () => {};
    for (let i = 0; i < 400; i++) window.perf.frame();
    stage.render = render;
    window.perf.run(n);
  }, warm);
  return page;
}
const f = (v, digits = 2) => v.toFixed(digits).padStart(6);
const launch = (args, headless = true) => chromium.launch({ channel: "chromium", headless, args: [...args, "--enable-precise-memory-info"] });

if (wants("cpu") || wants("slow")) {
  const browser = await launch(metal);
  console.log("\nCPU per frame in ms, middle / 99% (all of our code; sim, draw code, submit)");
  for (const [name, device] of [["desk", DESK], ["phone", PHONE]]) for (const bots of [1, 3, 11]) {
    const page = await ready(browser, device, bots);
    const client = await page.context().newCDPSession(page);
    for (const rate of [wants("cpu") && 1, wants("slow") && 4, wants("slow") && 6].filter(Boolean)) {
      if (rate > 1 && bots === 1) continue;
      await client.send("Emulation.setCPUThrottlingRate", { rate });
      const r = await page.evaluate((n) => window.perf.run(n), rate > 1 ? 240 : 600);
      const parts = ["all", "sim", "draw", "submit"].map((k) => `${k} ${f(r[k].mid)} /${f(r[k].high)}`).join("  ");
      console.log(`${name.padEnd(6)}${String(bots).padStart(2)} bots ${rate}x  ${parts}  ${r.calls} calls  ${(r.triangles / 1000).toFixed(0)}k triangles  ${r.programs} programs`);
      if (bots === 11 && rate === 1) for (const s of r.slowest) console.log("        slowest", JSON.stringify(s));
    }
    await page.context().close();
  }
  await browser.close();
}

if (wants("gpu") || wants("weak")) for (const [name, args, bots, count] of [["gpu", metal, 11, 200], ["weak", software, 3, 6]]) {
  if (!wants(name)) continue;
  const browser = await launch(args);
  console.log(`\n${name === "gpu" ? "Whole frame with the GPU waited for" : "Software drawing"}, ${bots} bots, ms`);
  for (const [device, options] of name === "gpu" ? [["desk", DESK], ["desk x2", SHARP], ["phone", PHONE]] : [["desk", DESK], ["phone", PHONE]]) {
    const page = await ready(browser, options, bots, name === "gpu" ? 20 : 2);
    const r = await page.evaluate((n) => {
      const { renderer } = window.gb.stage, gl = renderer.getContext();
      const chip = gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL);
      return { ...window.perf.run(n, true), w: renderer.domElement.width, h: renderer.domElement.height, chip };
    }, count);
    console.log(`${device.padEnd(8)}${r.w}x${r.h}  ${f(r.all.mid)} /${f(r.all.high)}   ${r.calls} calls   ${r.chip.slice(0, 60)}`);
    await page.context().close();
  }
  await browser.close();
}

if (wants("levels")) for (const [name, args, count, devices] of [["GPU", metal, 90, [["desk x2", SHARP], ["desk", DESK], ["phone", PHONE]]], ["software", software, 3, [["desk", DESK], ["phone", PHONE]]]]) {
  const browser = await launch(args);
  console.log(`\nEvery level, ${name}, 11 bots, ms`);
  for (const [device, options] of devices) {
    const page = await ready(browser, options, 11, 1);
    const all = await page.evaluate(async (n) => {
      const { LEVELS } = await import("/src/view/quality.ts"), { gb, perf } = window, draw = () => { const t = performance.now(); gb.stage.render(); perf.finish(); return performance.now() - t; };
      document.querySelector("#quality [value=auto]").click();
      return LEVELS.map((_, level) => {
        gb.auto.level = level;
        // straight to the stage: during a round the game itself only changes the resolution
        gb.stage.set(gb.auto.look);
        gb.show.effects.soft = !gb.auto.look.shadows;
        for (let i = 0; i < 1 + n / 10; i++) perf.frame();
        const { width, height } = gb.stage.renderer.domElement, { mid } = perf.summary(Array.from({ length: n }, draw));
        return `${level}: ${width}x${height} ${mid.toFixed(1)}`;
      });
    }, count);
    console.log(`${device.padEnd(8)}${all.join("   ")}`);
    await page.context().close();
  }
  await browser.close();
}

if (wants("garbage")) {
  const browser = await launch(metal);
  console.log("\nMemory asked for per frame");
  for (const bots of [3, 11]) {
    const page = await ready(browser, DESK, bots), client = await page.context().newCDPSession(page), FRAMES = 600;
    await client.send("HeapProfiler.enable");
    await client.send("HeapProfiler.startSampling", { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    await page.evaluate((n) => { for (let i = 0; i < n; i++) window.perf.frame(); }, FRAMES);
    const { profile } = await client.send("HeapProfiler.stopSampling"), by = new Map();
    let total = 0;
    const walk = (node) => {
      const { functionName, url, lineNumber } = node.callFrame, key = `${functionName || "?"} ${url.split("/").pop().split("?")[0]}:${lineNumber + 1}`;
      total += node.selfSize;
      by.set(key, (by.get(key) ?? 0) + node.selfSize);
      node.children.forEach(walk);
    };
    walk(profile.head);
    console.log(`${bots} bots: ${(total / FRAMES / 1024).toFixed(1)} KB a frame, ${(total / FRAMES * 60 / 2 ** 20).toFixed(1)} MB a second at 60 frames`);
    for (const [key, size] of [...by].sort((a, b) => b[1] - a[1]).slice(0, bots === 11 ? 24 : 0)) console.log(`   ${(size / FRAMES / 1024).toFixed(2).padStart(6)} KB  ${key}`);
    await page.context().close();
  }
  await browser.close();
}

if (wants("live")) {
  const browser = await launch(metal);
  console.log("\nReal time, 11 bots: the time between frames, ms");
  for (const rate of [1, 4]) {
    const page = await open(browser, DESK, 11), client = await page.context().newCDPSession(page);
    await page.evaluate(instrument);
    await client.send("Emulation.setCPUThrottlingRate", { rate });
    const r = await page.evaluate(async () => {
      const gaps = [], worst = [], { info } = window.gb.stage.renderer;
      let last = performance.now(), shaders = info.programs.length;
      const start = last, seconds = 8;
      await new Promise((done) => {
        const step = () => {
          const now = performance.now(), gap = now - last;
          gaps.push(gap);
          if (gap > 25) worst.push(`${gap.toFixed(0)} ms at ${((now - start) / 1000).toFixed(1)} s${info.programs.length !== shaders ? ` (${info.programs.length - shaders} new shaders)` : ""}`);
          shaders = info.programs.length;
          last = now;
          now - start < seconds * 1000 ? requestAnimationFrame(step) : done();
        };
        requestAnimationFrame(step);
      });
      return { ...window.perf.summary(gaps), count: gaps.length, worst, level: window.gb.auto?.on ? `level ${window.gb.auto.level}, ${window.gb.auto.steps} steps down` : undefined };
    });
    console.log(`${rate}x slower: ${r.count} frames in 8 s, ${f(r.mid)} middle, ${f(r.high)} 99%, ${f(r.most)} longest${r.level === undefined ? "" : `, ${r.level}`}. Over 25 ms: ${r.worst.join("; ") || "none"}`);
    await page.context().close();
  }
  await browser.close();
}
