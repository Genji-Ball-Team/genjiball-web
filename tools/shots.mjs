// Looks at the running game in a headless browser: menu, play, spectating, pause, on a desktop and a phone. Also clicks through the settings.
// node tools/shots.mjs [name ...]   Pictures go to shots/. Needs the dev server (devdash start genjiball-web).
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const URL_ = process.env.URL ?? "http://127.0.0.1:4143/";
const only = process.argv.slice(2);
mkdirSync("shots", { recursive: true });
const browser = await chromium.launch({ channel: "chromium", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const wait = (page, ms) => page.waitForTimeout(ms);

/** Plays by itself: looks at a bot and deflects in time. */
const autoplay = () => {
  const { gb } = window;
  const take = gb.input.take.bind(gb.input);
  gb.input.take = () => {
    const w = take(), g = gb.game, you = g.you, other = g.others(you)[0];
    if (other) gb.input.lookAlong(((d) => d.map((v) => v / Math.hypot(...d)))(other.body.at.map((v, i) => v - you.body.at[i])));
    const near = g.ball && g.target === you && Math.hypot(...g.ball.at.map((v, i) => v - you.body.eye[i])) < g.ball.speed * 0.13 + 2;
    return { ...w, facing: gb.input.facing, deflect: !!near && window.good !== false };
  };
};
const scenes = {
  model: async (page, shot) => {
    await wait(page, 1200);
    await page.addStyleTag({ content: ".side { visibility: hidden }" });
    await page.evaluate(() => { const { gb } = window, { stage } = gb; stage.renderer.setAnimationLoop(null); stage.shift = 0; stage.fov = 40; stage.camera.position.set(0.6, 1.1, 12.2); stage.camera.lookAt(0.55, 0.85, 8); stage.render(); });
    await shot("model");
    await page.evaluate(() => { const { stage } = window.gb; stage.camera.position.set(-1.6, 1.5, 5.6); stage.camera.lookAt(0, 0.8, 9); stage.render(); });
    await shot("model-back");
    await page.evaluate(() => { const { stage, lineup } = window.gb, [me, bot] = lineup.all; me.motion.deflect = 0.35; bot.motion.dashing = true; bot.motion.grounded = false; bot.motion.chased = true; for (let i = 0; i < 12; i++) for (const o of [me, bot]) o.fighter.update(o.motion, 1, 0.016); stage.camera.position.set(1.4, 1.5, 12.4); stage.camera.lookAt(0.7, 0.8, 8.4); stage.render(); });
    await shot("model-swing");
  },
  menu: async (page, shot) => { await wait(page, 1500); await shot("menu"); await page.fill("#bots", "11"); await wait(page, 1200); await shot("menu-11"); await page.fill("#speed", "120"); await wait(page, 700); await shot("menu-lap"); },
  // the island from the same place as the reference screenshot, from the edge looking down, and from the water
  island: async (page, shot) => {
    const from = (at, to) => page.evaluate(([at, to]) => {
      const { stage } = window.gb;
      window.see ??= stage.render.bind(stage);
      document.querySelectorAll("#menu, #hud").forEach((e) => (e.style.visibility = "hidden"));
      stage.render = () => { stage.shift = stage.rise = 0; stage.fov = 103; stage.camera.position.set(...at); stage.camera.lookAt(...to); window.see(); };
    }, [at, to]);
    for (const [name, at, to] of [
      ["above", [33.1, 23.2, 16.8], [33.1 - 53.4, 23.2 - 75.7, 16.8 - 37.6]], ["edge", [16.5, 2.2, 6], [24, -1.5, -2]],
      ["water", [27, 1.2, 9], [0, 0, -4]], ["low", [44, -12, 34], [0, -11, 0]],
    ]) { await from(at, to); await wait(page, 400); await shot(name); }
  },
  // the ball coming at you and flying away, near and far, at two speeds
  ball: async (page, shot) => {
    await page.click("#play");
    await page.waitForFunction(() => window.gb.game);
    await page.evaluate(() => {
      const { show, stage, input } = window.gb, V = stage.camera.position.constructor, update = show.ball.update.bind(show.ball);
      window.gb.game.step = () => {};
      show.ball.update = () => {};
      input.lookAlong([0, 0.12, 1]);
      window.fly = (onYou, near, speed) => {
        const from = stage.camera.position.clone(), way = new V(0.35, 0.45, 1).normalize();
        update(null, way, false, stage.camera, 0, 1);
        const side = new V(near * 0.16, near * 0.12, near).add(from), ticks = Math.ceil(60 / speed / 0.016);
        for (let i = ticks; i >= 0; i--) {
          const bend = Math.sin(i / ticks * 1.6) * 5, at = side.clone().addScaledVector(way, (onYou ? 1 : -1) * i * 0.016 * speed);
          at.x += bend;
          update(at, way.clone().multiplyScalar(speed), onYou, stage.camera, i * 0.016, 0.016);
        }
      };
    });
    await wait(page, 300);
    for (const [name, ...how] of [["coming-far", true, 28, 60], ["coming-near", true, 8, 60], ["coming-fast", true, 18, 250], ["away", false, 30, 80]]) {
      await page.evaluate((h) => window.fly(...h), how); await wait(page, 80); await shot(`ball-${name}`);
    }
  },
  // aiming level, up, steeply up and down
  aim: async (page, shot) => {
    await page.click("#play");
    await page.waitForFunction(() => window.gb.game);
    await wait(page, 1500);
    await page.evaluate(() => { window.gb.game.step = () => {}; });
    for (const [name, y] of [["level", 0], ["up", 0.6], ["steep", 3], ["down", -0.7]]) {
      await page.evaluate((h) => window.gb.input.lookAlong(((d) => d.map((v) => v / Math.hypot(...d)))([0.3, h, 1])), y); await wait(page, 250); await shot(`aim-${name}`);
    }
  },
  // the middle's bubble from outside, close by and from inside, and without it
  bubble: async (page, shot) => {
    await page.click("#play");
    await page.waitForFunction(() => window.gb.game);
    await wait(page, 300);
    await page.evaluate(() => {
      const { game, input, show, stage } = window.gb;
      game.step = () => {};
      game.countdown = 4;
      window.stand = (x, z) => { game.you.body.at = [x, 0, z]; show.ticked(game, stage.camera.position); show.ticked(game, stage.camera.position); input.lookAlong([-x / Math.hypot(x, z), 0, -z / Math.hypot(x, z)]); };
    });
    for (const [name, x, z] of [["far", 9, 15], ["near", 2, 4.2], ["inside", -0.1, -3]]) { await page.evaluate((at) => window.stand(...at), [x, z]); await wait(page, 250); await shot(`bubble-${name}`); }
    await page.evaluate(() => { window.stand(9, 15); window.gb.picks.bubble && document.getElementById("bubble").click(); }); await wait(page, 250); await shot("bubble-off");
  },
  // every tab; the switch and a new key do what they say, and are still there after a reload
  settings: async (page, shot) => {
    const check = (ok, what) => { if (!ok) throw new Error(`settings: ${what}`); };
    const mouse = !(await page.evaluate(() => document.body.hasAttribute("data-touch")));
    const shown = () => page.evaluate(() => window.gb.picks.bubble && !!window.gb.stage.scene.children.find((o) => o.geometry?.parameters?.radius === 3.5 && o.visible));
    check(!(await shown()), "no bubble behind the menu");
    await page.click("#menu .open-settings");
    check(await shown(), "the bubble is on from the start");
    for (const tab of ["controls", "graphics", "sound", "game"]) { await page.click(`#tabs [value=${tab}]`); await wait(page, 200); await shot(`settings-${tab}`); }
    await page.click("#bubble"); check(!(await shown()), "the switch hides the bubble");
    if (mouse) {
      await page.click("#tabs [value=controls]");
      await page.click("#bindings .bind >> nth=0"); await wait(page, 100); await shot("settings-waiting");
      await page.keyboard.press("KeyQ");
      check((await page.textContent("#bindings .bind >> nth=0")) === "Q", "Q is shown");
      await page.click("#bindings .bind >> nth=1"); await page.mouse.down(); await page.mouse.up(); // left click, on the same button
      check((await page.textContent("#bindings .bind >> nth=1")) === "Left click", "left click is shown");
      await page.click("#bindings .bind >> nth=4"); await page.keyboard.press("Escape");
      check(await page.isVisible("#settings"), "Esc only stops waiting");
    }
    await page.reload(); await page.waitForSelector("body[data-ready]", { timeout: 20000 });
    check(!(await shown()), "the choice is kept");
    await page.click("#play"); await page.waitForFunction(() => window.gb.game); await wait(page, 300);
    check(!(await shown()), "nor in the game");
    if (mouse) {
      check((await page.textContent("#deflect kbd")) === "Q", "the HUD names Q");
      await page.keyboard.down("KeyE"); check(!(await page.evaluate(() => window.gb.input.take().deflect)), "E no longer deflects"); await page.keyboard.up("KeyE");
      await page.keyboard.down("KeyQ"); check(await page.evaluate(() => window.gb.input.take().deflect), "Q deflects"); await page.keyboard.up("KeyQ");
      await page.mouse.wheel(0, 100);
      await page.evaluate(() => document.exitPointerLock());
    } else await page.click("#touch-pause");
    await page.waitForFunction(() => document.body.dataset.screen === "paused");
    await page.click("#paused .open-settings"); await page.click("#tabs [value=game]"); await page.click("#bubble"); check(await shown(), "it's back"); await wait(page, 200); await shot("settings-paused");
    await page.keyboard.press("Escape"); check(await page.isVisible("#resume"), "Esc closes the settings");
  },
  speed: async (page) => {
    await page.fill("#bots", "11");
    await page.click("#play");
    await page.waitForFunction(() => window.gb.game);
    await wait(page, 3000);
    const ms = await page.evaluate(async () => {
      const { stage } = window.gb, gl = stage.renderer.getContext(), render = stage.render.bind(stage), all = [];
      stage.render = () => { const t = performance.now(); render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); all.push(performance.now() - t); };
      await new Promise((r) => setTimeout(r, 4000));
      all.sort((a, b) => a - b);
      return [all.length, all[all.length >> 1], all[Math.floor(all.length * 0.99)]].map((v) => +v.toFixed(1));
    });
    console.log(`11 bots: ${ms[0]} frames in 4 s, ${ms[1]} ms each (median), ${ms[2]} ms (99%), with the GPU's part`);
  },
  play: async (page, shot) => {
    await page.fill("#bots", "4");
    await page.click("#play");
    await page.waitForFunction(() => window.gb.game);
    await page.evaluate(autoplay);
    await wait(page, 2000); await shot("countdown");
    await page.keyboard.press("KeyR"); await wait(page, 400); await shot("first-person"); await page.keyboard.press("KeyR");
    await page.waitForFunction(() => window.gb.game.ball && window.gb.game.target !== window.gb.game.you); await wait(page, 60); await shot("ball");
    await page.waitForFunction(() => window.gb.game.ball && window.gb.game.target === window.gb.game.you, null, { polling: "raf" }); await shot("on-you");
    await page.waitForFunction(() => window.gb.game.you.deflects > 0 || !window.gb.game.you.alive, null, { polling: "raf" }); await shot("deflect");
    await wait(page, 90); await shot("after");
    await page.evaluate(() => { window.good = false; });
    await page.waitForFunction(() => !window.gb.game.you.alive, null, { polling: "raf", timeout: 60000 }); await wait(page, 250); await shot("out"); await wait(page, 1500); await shot("watching");
    await page.click("#skip", { force: true }).catch(() => {}); await page.keyboard.press("Space");
    await page.waitForFunction(() => window.gb.game.you.alive, null, { timeout: 20000 }); await wait(page, 900); await shot("next-round");
    await page.evaluate(() => document.exitPointerLock()); await wait(page, 500); await shot("paused");
    // and on: resume, pause again, back to the menu
    if (!(await page.isVisible("#resume"))) await page.click("#touch-pause");
    const screen = (name) => page.waitForFunction((n) => document.body.dataset.screen === n, name, { timeout: 6000 });
    await page.click("#resume"); await screen("play");
    await page.evaluate(() => document.exitPointerLock()); if (await page.isVisible("#touch-pause")) await page.click("#touch-pause"); await screen("paused");
    await page.click("#leave"); await screen("menu");
  },
};
const devices = { desk: { viewport: { width: 1440, height: 810 } }, phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, land: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };
let bad = 0;
await Promise.all(Object.entries(devices).flatMap(([device, options]) => Object.entries(scenes).map(async ([name, run]) => {
  if (only.length && !only.includes(name) && !only.includes(device) && !only.includes(`${device}-${name}`)) return;
  const page = await (await browser.newContext(options)).newPage();
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && (bad++, console.log(`${device} ${name}:`, m.text().slice(0, 600))));
  page.on("pageerror", (e) => (bad++, console.log(`${device} ${name}:`, e.stack)));
  try {
    await page.goto(URL_);
    await page.waitForSelector("body[data-ready]", { timeout: 20000 });
    await run(page, (what) => page.screenshot({ path: `shots/${device}-${what}.png` }));
  } catch (e) { bad++; console.log(`${device} ${name}: ${e.message.slice(0, 400)}`); }
})));
await browser.close();
console.log(bad ? `${bad} problems` : "fine");
