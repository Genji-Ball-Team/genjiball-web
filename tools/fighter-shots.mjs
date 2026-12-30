// Pictures of the fighter in the real scene, for working on the model and its movement.
// node tools/fighter-shots.mjs [name ...]   Pictures go to shots/fighter/. Needs the dev server (devdash start genjiball-web).
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const only = process.argv.slice(2);
mkdirSync("shots/fighter", { recursive: true });
const browser = await chromium.launch({ channel: "chromium", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });

/** In the page: stops the game's own loop and puts fighters where a picture wants them. */
const studio = () => {
  const { stage, lineup } = window.gb, { scene, camera, renderer } = stage, all = lineup.all, V = camera.position.constructor;
  renderer.setAnimationLoop(null);
  document.querySelectorAll("#menu, #hud").forEach((e) => (e.style.visibility = "hidden"));
  lineup.ball.update(null, new V(), false, camera, 0, 1);
  let time = 1;
  const still = { grounded: true, crouching: false, dashing: false, down: false, deflect: -1, chased: false };
  window.studio = {
    /** Fighter i with this motion, after `seconds` of it. `walk` moves it along its velocity, `each` changes the motion on the way. */
    pose(i, { at = [0, 0, 9], facing = [0, 0, 1], velocity = [0, 0, 0], seconds = 1, walk = false, each, ...rest } = {}) {
      const { fighter, motion: m } = all[i], v = new V(...velocity), steps = Math.max(1, Math.round(seconds * 60));
      fighter.group.visible = true;
      Object.assign(m, still, rest);
      m.velocity.copy(v);
      m.facing.set(...facing).normalize();
      for (let n = 0; n < steps; n++) {
        m.at.set(...at);
        if (walk) m.at.addScaledVector(v, (n - steps + 1) / 60);
        each?.(m, n / 60, fighter);
        fighter.update(m, (time += 1 / 60), 1 / 60);
      }
      return fighter;
    },
    only(...shown) { all.forEach(({ fighter }, i) => (fighter.group.visible = shown.includes(i))); },
    see(from, to, fov = 22) {
      stage.shift = stage.rise = 0;
      stage.fov = fov;
      camera.position.set(...from);
      camera.lookAt(...to);
      stage.render();
    },
    /** The game's own third person view of someone at `at` looking along `facing`. */
    play(at, facing) {
      const f = new V(...facing).normalize();
      stage.shift = stage.rise = 0;
      stage.fov = 103;
      camera.position.set(at[0], at[1] + 2.15, at[2]).addScaledVector(f, -3.7);
      camera.lookAt(camera.position.clone().add(f));
      stage.render();
    },
    all, scene,
  };
};
/** One picture from several, side by side. */
const strip = async (page, name, views, size = { width: 480, height: 640 }) => {
  await page.setViewportSize(size);
  await page.waitForTimeout(150);
  const pictures = [];
  for (const view of views) {
    await page.evaluate(view);
    pictures.push((await page.screenshot()).toString("base64"));
  }
  const sheet = await page.context().newPage();
  await sheet.setViewportSize({ width: size.width * views.length, height: size.height });
  await sheet.setContent(`<body style="margin:0;display:flex">${pictures.map((p) => `<img src="data:image/png;base64,${p}" width="${size.width}">`).join("")}`);
  await sheet.screenshot({ path: `shots/fighter/${name}.png` });
  await sheet.close();
};
const wide = { width: 1440, height: 810 };
const scenes = {
  turn: (page) => strip(page, "turn", [
    () => { studio.only(0); studio.pose(0); studio.see([0, 1.1, 13.2], [0, 0.78, 9]); }, () => studio.see([2.9, 1.3, 12], [0, 0.78, 9]),
    () => studio.see([4.2, 1.1, 9], [0, 0.78, 9]), () => studio.see([-2.3, 2, 5.6], [0, 0.78, 9]),
  ]),
  bot: (page) => strip(page, "bot", [
    () => { studio.only(1); studio.pose(1); studio.see([0, 1.1, 13.2], [0, 0.78, 9]); }, () => studio.see([-2.9, 1.3, 12], [0, 0.78, 9]),
    () => studio.see([0, 1.8, 5], [0, 0.78, 9]), () => { studio.pose(1, { chased: true }); studio.see([1.2, 1.2, 12.8], [0, 0.78, 9]); },
  ]),
  run: (page) => strip(page, "run", [0.62, 0.7, 0.78, 0.86, 0.94].map((s) => `studio.only(0); studio.pose(0, { velocity: [0, 0, 11.4], walk: true, seconds: ${s} }); studio.see([${s > 0.9 ? "-2.4, 1.6, 5.6" : "4.4, 1, 9.6"}], [0, 0.72, 9])`), { width: 400, height: 520 }),
  poses: (page) => strip(page, "poses", [
    `studio.only(0); studio.pose(0, { grounded: false, velocity: [0, 6, 6] }); studio.see([3.4, 1.1, 11.4], [0, 0.85, 9])`,
    `studio.pose(0, { dashing: true, grounded: false, velocity: [0, 0, 50], seconds: 0.35 }); studio.see([3.6, 1.1, 10.6], [0, 0.7, 9])`,
    `studio.pose(0, { crouching: true }); studio.see([2.4, 1.1, 12], [0, 0.6, 9])`,
    `studio.pose(0, { down: true }); studio.see([2.4, 1.1, 12], [0, 0.6, 9])`,
    `studio.pose(0, { at: [0, -0.4, 20.6] }); studio.see([3, 0.8, 23.4], [0, 0.45, 20.6])`,
  ], { width: 400, height: 520 }),
  strafe: (page) => strip(page, "strafe", ["[11.4, 0, 0]", "[-11.4, 0, 0]", "[0, 0, -10]", "[5, 0, 0]"].map((v) =>
    `studio.only(0); studio.pose(0, { velocity: ${v}, walk: true, crouching: ${v.startsWith("[5")}, seconds: 0.73 }); studio.see([-1.4, 1.6, 4.9], [0, 0.72, 9])`), { width: 400, height: 520 }),
  swing: (page) => strip(page, "swing", [0.06, 0.16, 0.26, 0.42, 0.8, 1.5].map((d) =>
    `studio.only(0); studio.pose(0); studio.pose(0, { seconds: ${d * 0.32}, each: (m, t) => (m.deflect = t / 0.32 > 1 ? -1 : t / 0.32) }); studio.see([1.2, 1.4, 13], [0, 0.85, 9], 27)`), { width: 360, height: 480 }),
  swingback: (page) => strip(page, "swing-back", [0.06, 0.16, 0.26, 0.42, 0.8, 1.5].map((d) =>
    `studio.only(0); studio.pose(0); studio.pose(0, { seconds: ${d * 0.32}, each: (m, t) => (m.deflect = t / 0.32 > 1 ? -1 : t / 0.32) }); studio.see([0, 2.15, 5.3], [0, 1, 9], 30)`), { width: 360, height: 480 }),
  sword: async (page) => {
    await page.setViewportSize(wide);
    await page.evaluate(() => { studio.only(0); studio.pose(0); const p = studio.all[0].fighter.model.bones.sword.getWorldPosition(new window.gb.stage.camera.position.constructor()); studio.see([p.x - 1, p.y + 0.35, p.z + 0.75], [p.x - 0.1, p.y - 0.12, p.z - 0.2], 45); });
    await page.screenshot({ path: "shots/fighter/sword.png" });
    await page.evaluate(() => { const p = studio.all[0].fighter.model.bones.sword.getWorldPosition(new window.gb.stage.camera.position.constructor()); studio.see([p.x - 0.42, p.y + 0.16, p.z + 0.3], [p.x, p.y, p.z], 40); });
    await page.screenshot({ path: "shots/fighter/grip.png" });
    await page.evaluate(() => { studio.see([0.35, 1.25, 10.1], [0, 1.2, 9], 40); });
    await page.screenshot({ path: "shots/fighter/head.png" });
    for (const [name, from] of [["front", [-0.5, 1.15, 11]], ["back", [0.25, 1.7, 6.9]]]) {
      await page.evaluate((from) => studio.see(from, [0, 0.98, 9], 38), from);
      await page.screenshot({ path: `shots/fighter/close-${name}.png` });
    }
  },
  first: (page) => strip(page, "first", [-1, 0.12, 0.3].map((d) =>
    `studio.only(0, 1); studio.pose(1, { at: [0.5, 0, 0] }); { const { fighter } = studio.all[0]; fighter.firstPerson = true; studio.pose(0, { facing: [0, 0, -1], seconds: ${d < 0 ? 1 : 0.32 * d}, each: (m, t) => (m.deflect = ${d} < 0 ? -1 : t / 0.32) }); studio.see([0, 1.2, 9], [0, 1.2, 0], 103); fighter.firstPerson = false; }`).concat(`{ const { fighter } = studio.all[0]; fighter.firstPerson = true; studio.pose(0, { facing: [0, -0.7, -1], seconds: 0.1, each: (m, t) => (m.deflect = t / 0.32) }); studio.see([0, 1.2, 9], [0, 0.5, 8], 103); fighter.firstPerson = false; }`), { width: 960, height: 540 }),
  field: async (page) => {
    await page.setViewportSize(wide);
    for (const [name, run] of [["field", [0, 0, 0]], ["field-run", [0, 0, -11.4]]]) {
      await page.evaluate((velocity) => {
        const at = [0, 0, 15];
        studio.only(0, 1, 2, 3, 4);
        studio.pose(0, { at, facing: [0.06, 0, -1], velocity, walk: true, seconds: 0.7 });
        for (const [i, p, v] of [[1, [2.6, 0, 10], [0, 0, 0]], [2, [-5, 0, 0], [8, 0, 4]], [3, [4.5, 0, -14], [0, 0, 0]], [4, [-1, 0, -15], [-9, 0, 3]]])
          studio.pose(i, { at: p, facing: [-p[0], 0, 15 - p[2]], velocity: v, walk: true, seconds: 0.7, chased: i === 2 });
        studio.play(at, [0.06, -0.06, -1]);
      }, run);
      await page.screenshot({ path: `shots/fighter/${name}.png` });
    }
  },
  fall: (page) => strip(page, "fall", [0.05, 0.2, 0.4, 0.7, 1.05, 1.3].map((s) => `studio.only(1); { const { fighter } = studio.pose(1) && studio.all[1]; fighter.fall(fighter.group.position.clone().set(1.5, 0, -3.5)); studio.pose(1, { seconds: ${s} }); studio.see([1.6, 1.3, 13.4], [0, 0.7, 9], 30); fighter.rise(); }`), { width: 360, height: 480 }),
};
let bad = 0;
await Promise.all(Object.entries(scenes).map(async ([name, run]) => {
  if (only.length && !only.includes(name)) return;
  const page = await (await browser.newContext({ viewport: wide })).newPage();
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && (bad++, console.log(`${name}:`, m.text().slice(0, 900))));
  page.on("pageerror", (e) => (bad++, console.log(`${name}:`, e.stack)));
  try {
    await page.goto(process.env.URL ?? "http://127.0.0.1:4143/");
    await page.waitForSelector("body[data-ready]", { timeout: 20000 });
    await page.waitForTimeout(600);
    await page.evaluate(studio);
    await run(page);
  } catch (e) { bad++; console.log(`${name}: ${e.message.slice(0, 600)}`); }
}));
await browser.close();
console.log(bad ? `${bad} problems` : "fine");
