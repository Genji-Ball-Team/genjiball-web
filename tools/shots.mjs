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
    for (const tab of ["controls", "hud", "graphics", "sound", "game"]) { await page.click(`#settings .tabs [value=${tab}]`); await wait(page, 200); await shot(`settings-${tab}`); }
    await page.click("#bubble"); check(!(await shown()), "the switch hides the bubble");
    if (mouse) {
      await page.click("#settings .tabs [value=controls]");
      await page.click("#bindings .bind >> nth=0"); await wait(page, 100); await shot("settings-waiting");
      await page.keyboard.press("KeyQ");
      check((await page.textContent("#bindings .bind >> nth=0")) === "Q", "Q is shown");
      await page.click("#bindings .bind >> nth=1"); await page.mouse.down(); await page.mouse.up(); // left click, on the same button
      check((await page.textContent("#bindings .bind >> nth=1")) === "Left click", "left click is shown");
      check((await page.textContent("#bindings .robbed > span")) === "Dash", "Dash shows that it lost its key"); check(await page.evaluate(() => getComputedStyle(document.querySelector("#bindings .robbed")).color === getComputedStyle(document.getElementById("arrow")).stroke), "in orange"); await wait(page, 100); await shot("settings-robbed");
      await page.click("#bindings .bind >> nth=4"); await page.keyboard.press("Escape");
      check(await page.isVisible("#settings"), "Esc only stops waiting");
    }
    await page.reload(); await page.waitForSelector("body[data-ready]", { timeout: 8000 });
    check(!(await shown()), "the choice is kept");
    await page.click("#play"); await page.waitForFunction(() => window.gb.game); await wait(page, 300);
    check(!(await shown()), "nor in the game");
    await page.evaluate(() => window.gb.game.you.body.put([1, 0, 0])); await wait(page, 700);
    check(await page.evaluate(() => Math.hypot(window.gb.game.you.body.at[0], window.gb.game.you.body.at[2]) < 1.2), "nothing pushes where it was");
    if (mouse) {
      check((await page.textContent("#deflect kbd")) === "Q", "the HUD names Q");
      await page.keyboard.down("KeyE"); check(!(await page.evaluate(() => window.gb.input.take().deflect)), "E no longer deflects"); await page.keyboard.up("KeyE");
      await page.keyboard.down("KeyQ"); check(await page.evaluate(() => window.gb.input.take().deflect), "Q deflects"); await page.keyboard.up("KeyQ");
      await page.mouse.wheel(0, 100);
      await page.evaluate(() => document.exitPointerLock());
    } else await page.click("#touch-pause");
    await page.waitForFunction(() => document.body.dataset.screen === "paused");
    await page.click("#paused .open-settings"); await page.click("#settings .tabs [value=game]"); await page.click("#bubble"); check(await shown() && await page.evaluate(() => window.gb.game.rules.bubble === 3.5), "it's back, push and all"); await wait(page, 200); await shot("settings-paused");
    await page.keyboard.press("Escape"); check(await page.isVisible("#resume"), "Esc closes the settings");
  },
  // every tab and preset; what is picked is in the game, and still there after a reload
  rules: async (page, shot) => {
    const check = (ok, what) => { if (!ok) throw new Error(`rules: ${what}`); };
    const label = () => page.textContent("#rules-now"), rules = () => page.evaluate(() => window.gb.picks.rules);
    const drag = (id, value) => page.fill(id, String(value));
    check((await label()) === "Rules", "the menu says Rules");
    await page.click("#menu .open-rules");
    for (const tab of ["Ball", "Arena", "Players", "Rounds"]) { await page.click(`#rules .tabs [value=${tab}]`); await wait(page, 200); await shot(`rules-${tab}`); }
    for (const preset of ["Tournament+", "Rapid", "v1", "v7", "Experimental"]) { await page.selectOption("#preset", preset); check((await label()) === `Rules: ${preset}`, `the menu says ${preset}`); }
    await page.click("#rules .tabs [value=Ball]"); await wait(page, 200); await shot("rules-experimental");
    await page.evaluate(() => { document.querySelector("#rules [data-tab=Ball]").scrollTop = 1e4; }); await wait(page, 100); await shot("rules-experimental-end");
    await page.selectOption("#preset", "v7");
    await page.click("#rules .tabs [value=Arena]"); await drag("#rule-bubble", 6); await drag("#rule-radius", 18); await wait(page, 300); await shot("rules-custom");
    check((await label()) === "Rules: Custom" && (await page.inputValue("#preset")) === "Custom", "a change makes it custom");
    await page.click("#rules .tabs [value=Players]"); await page.click("#rules [value=blink]");
    await page.click("#rules .tabs [value=Rounds]"); await drag("#rule-countdown", 9);
    await page.click("#rules .back"); check(await page.isVisible("#play"), "Back goes to the menu"); await wait(page, 200); await shot("rules-menu");
    await page.reload(); await page.waitForSelector("body[data-ready]", { timeout: 8000 });
    const kept = await rules(); check(kept.bubble === 6 && kept.ability === "blink" && kept.pads && (await label()) === "Rules: Custom", "the rules are kept");
    await page.click("#play"); await page.waitForFunction(() => window.gb.game);
    check(await page.evaluate(() => { const r = window.gb.game.rules; return r.bubble === 6 && r.countdown === 9 && r.mobility === "sluggish"; }), "the game plays by them");
    await page.evaluate(() => { const { game, input } = window.gb; game.you.body.put([12.5, 0, 10]); input.lookAlong([-0.6, -0.1, -1]); }); await wait(page, 400); await shot("pads-waiting");
    await page.waitForFunction(() => window.gb.game.you.pads.wait === 0); await wait(page, 100); await shot("pads-ready");
    check(await page.isVisible("#power"), "the ability is on screen");
    await page.evaluate(() => { const { game, input } = window.gb; game.you.body.put([12, 0, 0]); const take = input.take.bind(input); input.take = () => ({ ...take(), jump: true, hold: true }); window.stopJump = () => (input.take = take); });
    await page.waitForFunction(() => window.gb.game.you.body.at[1] > 3, null, { timeout: 5000 }); await shot("pads-up"); await page.evaluate(() => window.stopJump());
    if (await page.evaluate(() => document.body.hasAttribute("data-touch"))) await page.click("#power"); else await page.keyboard.press("KeyQ", { delay: 80 });
    await page.waitForFunction(() => window.gb.game.power.wait > 0, null, { timeout: 3000 }); await wait(page, 100); await shot("ability-used");
  },
  // what went wrong before: broken storage, a lost graphics chip, leaving while the mouse is asked for, many games, short screens
  odd: async (page, shot) => {
    const check = (ok, what) => { if (!ok) throw new Error(`odd: ${what}`); };
    const touch = await page.evaluate(() => document.body.hasAttribute("data-touch"));
    const screen = (name) => page.waitForFunction((n) => document.body.dataset.screen === n, name, { timeout: 6000 });
    const pause = async () => { if (touch) await page.click("#touch-pause"); else await page.evaluate(() => document.exitPointerLock()); await screen("paused"); };
    const start = async () => { await page.click("#play"); await screen("play"); };
    await page.evaluate(() => { const old = JSON.parse(localStorage.getItem("genjiball-web") ?? "{}"); localStorage.setItem("genjiball-web", JSON.stringify({ ...old, level: 1.5, quality: "toString", resolution: 1e6, bots: 11 })); });
    await page.reload(); await page.waitForSelector("body[data-ready]", { timeout: 8000 });
    await start(); await wait(page, 400);
    check(!(await page.isVisible("#power")), "no box for an ability nobody has");
    await page.evaluate(() => { const { game } = window.gb; game.rounds = 12; game.you.wins = 3; }); await wait(page, 200); await shot("odd-score");
    if (touch) {
      // a thumb on the stick, and paused with another finger
      const still = await page.evaluate(() => {
        const c = document.getElementById("view"), p = (type, x, y) => c.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: "touch", clientX: x, clientY: y, bubbles: true }));
        p("pointerdown", 60, 300); p("pointermove", 60, 240);
        const before = window.gb.input.take().forward;
        document.getElementById("touch-pause").click(); p("pointermove", 60, 200);
        return [before, window.gb.input.take().forward];
      });
      check(still[0] > 0.9 && still[1] === 0, `the stick lets go on pause: ${still}`);
    } else {
      await pause();
      // Resume, refused at first, and Back to menu meanwhile
      await page.evaluate(() => { const c = document.getElementById("view"), real = c.requestPointerLock.bind(c); let no = 2; c.requestPointerLock = (o) => (no-- > 0 ? Promise.reject(new Error("no")) : real(o)); document.getElementById("resume").click(); document.getElementById("leave").click(); });
      await wait(page, 1500);
      check(await page.evaluate(() => document.body.dataset.screen === "menu" && !document.pointerLockElement), "leaving stops asking for the mouse");
      await page.evaluate(() => { window.real = HTMLCanvasElement.prototype.requestPointerLock; document.getElementById("view").requestPointerLock = () => Promise.reject(new Error("never")); });
      await page.click("#play"); await wait(page, 2300);
      check((await page.textContent("#menu .note")).length > 5, "a refusal is explained"); await shot("odd-refused");
      await page.evaluate(() => { document.getElementById("view").requestPointerLock = window.real; });
      await start(); await pause();
    }
    if (touch) await screen("paused");
    // the target ring goes away on the paused picture too
    await page.click("#paused .open-settings"); await page.click("#settings .tabs [value=game]"); await page.click("#aims"); check(!(await page.evaluate(() => window.gb.show.aimed.visible)), "no ring once it is off"); await page.click("#aims"); await page.keyboard.press("Escape");
    // many games
    const memory = () => page.evaluate(() => { const { memory, programs } = window.gb.stage.renderer.info; return [memory.textures, memory.geometries, programs.length]; });
    const all = [];
    for (let i = 0; i < 3; i++) { await page.click("#resume"); await screen("play"); await wait(page, 300); all.push(String(await memory())); await pause(); await page.click("#leave"); await screen("menu"); await start(); await wait(page, 300); await pause(); }
    check(all[1] === all[2], `games leave nothing behind: ${all.join(" / ")}`);
    // out: what is pressed then doesn't count in the next round
    await page.click("#resume"); await screen("play");
    const late = await page.evaluate(async () => {
      const { game, input } = window.gb; game.you.alive = false;
      input.held.add("KeyE"); input.fresh.add("KeyE"); input.jumps = 1; input.held.delete("KeyE");
      await new Promise((r) => setTimeout(r, 200)); game.you.alive = true;
      return [input.fresh.size, input.jumps];
    });
    check(String(late) === "0,0", `nothing left over: ${late}`);
    // the graphics chip goes away and comes back
    const before = await memory();
    await page.evaluate(() => { window.lose = window.gb.stage.renderer.getContext().getExtension("WEBGL_lose_context"); window.lose.loseContext(); });
    await screen("paused"); await page.evaluate(() => window.lose.restoreContext());
    await page.waitForFunction(() => !window.gb.stage.lost, null, { timeout: 8000 }); await wait(page, 300); await shot("odd-restored");
    await page.click("#resume"); await screen("play"); await wait(page, 500); await shot("odd-resumed");
    check((await memory())[2] === before[2], `every shader is back: ${before} / ${await memory()}`);
    await pause(); await page.click("#leave"); await screen("menu");
    for (const [w, h] of [[667, 375], [568, 320], [390, 500]]) {
      await page.setViewportSize({ width: w, height: h }); await wait(page, 300); await shot(`odd-${w}-menu`);
      check(await page.evaluate(() => ((document.querySelector("#menu").scrollTop = 0), document.querySelector("#menu h1").getBoundingClientRect().top >= 0)), `${w}: the menu starts on screen`);
      check(await page.evaluate(() => document.querySelector("#play").getBoundingClientRect().bottom <= innerHeight), `${w}: Play is on screen`);
      for (const name of ["rules", "settings"]) {
        await page.click(`#menu .open-${name}`); await wait(page, 150); await shot(`odd-${w}-${name}`);
        const seen = await page.evaluate((n) => [`#${n} h1`, `#${n} .tabs`, `#${n} .back`].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), name);
        check(seen.every(Boolean), `${w} ${name}: title, tabs and Back on screen: ${seen}`);
        await page.click(`#${name} .back`);
      }
    }
  },
  // a link carries the whole setup to someone else, and can be undone
  link: async (page, shot) => {
    const check = (ok, what) => { if (!ok) throw new Error(`link: ${what}`); };
    const picks = () => page.evaluate(() => { const { bots, speed, rules, bubble } = window.gb.picks; return JSON.stringify({ bots, speed, rules, bubble }); });
    const mine = await picks();
    await page.fill("#bots", "7"); await page.fill("#speed", "90");
    await page.click("#menu .open-rules"); await page.selectOption("#preset", "Rapid"); await page.click("#rules .tabs [value=Arena]"); await page.fill("#rule-bubble", "6");
    await page.evaluate(() => { document.addEventListener("copy", () => (window.copied = String(document.activeElement.value))); if (navigator.clipboard) navigator.clipboard.writeText = async (t) => { window.copied = t; }; });
    await page.click("#copy-link"); check((await page.textContent("#copy-link")) === "Copied", "it says so"); await shot("link-copied");
    const link = await page.evaluate(() => window.copied), sent = await picks();
    check(link.includes("motion=rapid") && link.includes("bubble=6"), `the link has the rules: ${link}`);
    await page.click("#rules .back");
    // someone else, with other rules and the bubble switched off
    const other = await (await browser.newContext({ viewport: page.viewportSize(), hasTouch: true })).newPage(), theirs = other.evaluate.bind(other);
    await other.goto(URL_); await other.waitForSelector("body[data-ready]"); await theirs(() => { localStorage.setItem("genjiball-web", JSON.stringify({ bots: 2, speed: 60, bubble: false })); });
    await other.goto("about:blank"); await other.goto(link); await other.waitForSelector("body[data-ready]"); await wait(other, 900);
    const got = () => theirs(() => { const { bots, speed, rules, bubble } = window.gb.picks; return JSON.stringify({ bots, speed, rules, bubble }); });
    check((await got()) === sent, `they get the same: ${await got()}`); check(!(await theirs(() => location.hash)), "the # is gone");
    await other.screenshot({ path: "shots/link-opened.png" });
    await other.click("#undo-link"); check(JSON.parse(await got()).bots === 2 && JSON.parse(await got()).bubble === false && !(await other.isVisible("#from-link")), "Undo brings theirs back");
    await theirs((to) => { location.hash = to.split("#")[1]; }, link); await wait(other, 200); check((await got()) === sent, "a link in a page that is open works too");
    await other.context().close(); check((await picks()) !== mine, "yours stay as you set them");
  },
  // every shape is on screen as picked, and kept
  crosshair: async (page, shot) => {
    const check = (ok, what) => { if (!ok) throw new Error(`crosshair: ${what}`); };
    await page.click("#menu .open-settings"); await page.click("#settings .tabs [value=hud]"); await wait(page, 150); await shot("crosshair-dot");
    for (const shape of ["circle", "cross"]) { await page.click(`#settings [data-tab=hud] [value=${shape}]`); await page.fill("#crosshair-size", "9"); await wait(page, 100); await shot(`crosshair-${shape}`); }
    await page.click('.colours [title="Cyan"]'); await page.fill("#crosshair-thickness", "3"); await wait(page, 100); await shot("crosshair-cyan");
    await page.reload(); await page.waitForSelector("body[data-ready]");
    await page.click("#play"); await page.waitForFunction(() => window.gb.game); await wait(page, 500);
    const now = await page.evaluate(() => { const r = document.querySelector("#aim svg").getBoundingClientRect(), h = document.getElementById("hud").getBoundingClientRect(); return [document.querySelectorAll("#aim g:last-child rect").length, Math.abs(r.x + r.width / 2 - innerWidth / 2), Math.abs(r.y + r.height / 2 - h.y - h.height / 2)]; });
    check(now[0] === 4 && now[1] < 1 && now[2] < 1, `the cross is in the middle: ${now}`); await shot("crosshair-play");
  },
  // drag, resize, hide, with keys, on another size of screen, and all of it back
  hud: async (page, shot) => {
    const check = (ok, what) => { if (!ok) throw new Error(`hud: ${what}`); };
    const touch = await page.evaluate(() => document.body.hasAttribute("data-touch"));
    const rect = (id) => page.evaluate((i) => { const r = document.getElementById(i).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, width: r.width, height: r.height }; }, id);
    const { width, height } = page.viewportSize(), near = (a, b, far = 3) => Math.abs(a - b) <= far;
    const drag = async (id, to, corner = false) => {
      const from = await rect(id), at = corner ? { x: from.x + from.width / 2 + 5, y: from.y + from.height / 2 + 5 } : from;
      await page.evaluate(([a, b]) => {
        const box = document.elementFromPoint(a.x, a.y), p = (type, { x, y }) => box.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: x, clientY: y }));
        const root = box?.closest(".box"); if (!root) throw new Error(`no box at ${a.x} ${a.y}`); root.setPointerCapture = () => {};
        p("pointerdown", a); p("pointermove", { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); p("pointermove", b); p("pointerup", b);
      }, [at, corner ? { x: at.x + to.x, y: at.y + to.y } : to]);
    };
    await page.click("#menu .open-settings"); await page.click("#settings .tabs [value=hud]"); await page.click("#edit-open"); await wait(page, 700); await shot("hud-edit");
    const boxes = await page.evaluate(() => [...document.querySelectorAll(".box")].map((b) => { const r = b.getBoundingClientRect(); return r.width > 10 && r.height > 10 && r.x > -5 && r.right < innerWidth + 5; }));
    check(boxes.length === (touch ? 8 : 5) && boxes.every(Boolean), `every part has a box on screen: ${boxes}`);
    await drag("score", { x: width * 0.3, y: height * 0.8 }); check(near((await rect("score")).x, width * 0.3), "the score went along");
    await drag("abilities", { x: width / 2 + 5, y: height * 0.86 }); check(near((await rect("abilities")).x, width / 2, 1), "it jumps to the middle");
    await drag("abilities", { x: 24, y: 20 }, true); check(near((await rect("abilities")).x, width / 2, 1) && (await rect("abilities")).width > 180, "the corner makes it larger, round its middle");
    await drag("ball-speed", { x: -500, y: -500 }); check((await rect("ball-speed")).x > 20, "nothing leaves the screen");
    await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight"); check((await rect("ball-speed")).x > 36, "the arrow keys move it");
    await page.evaluate(() => [...document.querySelectorAll(".box")].find((b) => b.ariaLabel.startsWith("Messages")).focus());
    await page.fill("#edit-size", "60"); await page.click("#edit-bar gb-field input"); await wait(page, 200); await shot("hud-edited");
    const set = await rect("abilities");
    await page.click("#edit-done"); check(await page.isVisible("#edit-open"), "Done goes back to the settings"); await page.keyboard.press("Escape"); check(await page.isVisible("#play"), "and on to the menu");
    await page.reload(); await page.waitForSelector("body[data-ready]"); await page.click("#play"); await page.waitForFunction(() => window.gb.game?.countdown < 4); await shot("hud-play");
    const now = await rect("abilities"); check(near(now.x, set.x, 1) && near(now.y, set.y, 1) && near(now.width, set.width, 1), "it's still there in the game");
    check(!(await page.evaluate(() => document.getElementById("message").checkVisibility())), "what's hidden is hidden");
    check(!(await page.evaluate(() => document.getElementById("frames").textContent)), "no frame rate that nobody asked for");
    if (touch) await page.click("#touch-pause"); else await page.evaluate(() => document.exitPointerLock());
    await page.waitForFunction(() => document.body.dataset.screen === "paused");
    await page.click("#paused .open-settings"); await page.click("#settings .tabs [value=hud]"); await page.click("#edit-open"); await wait(page, 200); await shot("hud-paused");
    if (!touch) { await page.setViewportSize({ width: 1000, height: 600 }); await wait(page, 200); const r = await rect("abilities"); check(near(r.x, 500, 1) && r.y < 600, "it fits a smaller window"); await page.setViewportSize({ width, height }); }
    await page.click("#edit-reset"); await page.keyboard.press("Escape"); check(await page.isVisible("#edit-open"), "Esc only closes the editor");
    await page.keyboard.press("Escape"); await page.click("#resume"); await page.waitForFunction(() => document.body.dataset.screen === "play"); await wait(page, 300);
    check((await rect("abilities")).x > width / 2 && (await page.evaluate(() => document.querySelectorAll("#alive i").length)) === 4, "all of it is back"); await shot("hud-reset");
  },
  // the last seconds from three sides, shorter, as a video, and on with the game as it was
  replay: async (page, shot, device) => {
    const check = (ok, what) => { if (!ok) throw new Error(`replay: ${what}`); };
    const touch = await page.evaluate(() => document.body.hasAttribute("data-touch")), on = (name) => page.waitForFunction((n) => document.body.dataset.screen === n, name, { timeout: 6000 });
    await page.evaluate(() => { window.gb.picks.rules.countdown = 1; });
    await page.fill("#bots", "4"); await page.fill("#speed", "120"); await page.click("#play"); await page.waitForFunction(() => window.gb.game); await page.evaluate(autoplay);
    await page.waitForFunction(() => window.gb.tape.count > 420 && window.gb.game.ball, null, { timeout: 20000 });
    const state = () => page.evaluate(() => { const { game, show } = window.gb; return JSON.stringify([game.players.map((p) => [p.alive, ...p.body.at]), game.ball?.at, show.shown.size, [...show.shown.values()].map((s) => s.fighter.group.parent !== null)]); });
    if (touch) { await page.click("#touch-pause"); await on("paused"); await wait(page, 100); await shot("replay-paused"); }
    else await page.evaluate(() => { const { gb } = window; gb.input.onPress("replay"); });
    if (touch) await page.click("#open-replay");
    await on("replay"); const before = await state().then((s) => JSON.parse(s).slice(0, 2)); await wait(page, 1500); await shot("replay-you");
    for (const view of ["ball", "arena"]) { await page.click(`#replay-view [value=${view}]`); await wait(page, 900); await shot(`replay-${view}`); }
    await page.evaluate(() => { const to = document.getElementById("replay-from"); to.value = String(+to.max - 160); to.dispatchEvent(new Event("input")); });
    const long = parseFloat(await page.textContent("#replay-long")); check(Math.abs(long - 2.56) < 0.1, `it's as long as picked: ${long}`);
    const now = () => page.evaluate(() => document.getElementById("replay-line").style.getPropertyValue("--now")), stands = async () => { const at = await now(); await wait(page, 300); return at === (await now()); };
    if (touch) await page.click("#replay-pause"); else await page.keyboard.press("Space");
    check(await stands(), "it stands still"); await shot("replay-stands"); await page.click("#replay-pause"); check(!(await stands()), "and goes on");
    await page.click("#replay-view [value=ball]");
    const [file] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), (async () => { await page.click("#replay-save"); await wait(page, 700); await shot("replay-saving"); })()]);
    await file.saveAs(`shots/${device}-replay${file.suggestedFilename().slice(file.suggestedFilename().lastIndexOf("."))}`); check(/^Genji Ball .*\.(mp4|webm)$/.test(file.suggestedFilename()), file.suggestedFilename());
    check((await page.textContent("#replay-save")) === "Save video", "it can be saved again");
    await page.click("#replay-save"); await wait(page, 200); await page.click("#replay-save"); check((await page.textContent("#replay-save")) === "Save video", "saving can be stopped");
    await page.keyboard.press("Escape"); await on("paused"); await wait(page, 200); await shot("replay-back");
    const after = JSON.parse(await state()); check(JSON.stringify(after.slice(0, 2)) === JSON.stringify(before) && after[2] === 5 && after[3].every(Boolean), `the game is as it was: ${JSON.stringify(after)}`);
    const memory = () => page.evaluate(() => { const { memory, programs } = window.gb.stage.renderer.info; return [memory.textures, memory.geometries, programs.length].join(); });
    const first = await memory(); for (let i = 0; i < 2; i++) { await page.click("#open-replay"); await on("replay"); await wait(page, 300); await page.click("#replay-back"); await on("paused"); } await wait(page, 100);
    check((await memory()) === first, `replays leave nothing behind: ${first} / ${await memory()}`);
    await page.click("#resume"); await on("play"); await wait(page, 600); check((await page.evaluate(() => window.gb.game.tick)) > 0, "on it goes"); await shot("replay-resumed");
    // out: the button next to "Next round"
    await page.evaluate(() => { window.good = false; }); await page.waitForFunction(() => !window.gb.game.you.alive, null, { timeout: 25000 }); await wait(page, 700); await shot("replay-out");
    if (touch) { await page.click("#again"); await on("replay"); await page.evaluate(() => { const f = document.getElementById("replay-from"); f.value = String(+f.max - 110); f.dispatchEvent(new Event("input")); }); await wait(page, 2100); await shot("replay-was-out"); }
  },
  // pads half over the edge, and ones that only work in the air
  pads: async (page, shot) => {
    for (const [name, distance, range] of [["edge", 21, 6], ["air", 12, 1]]) {
      await page.evaluate(([d, r]) => Object.assign(window.gb.picks.rules, { pads: true, padDistance: d, padRange: r, countdown: 20 }), [distance, range]);
      await page.click("#play"); await page.waitForFunction(() => window.gb.game);
      await page.evaluate((d) => { const { game, input } = window.gb; game.you.body.put([d - 9, 0, 6]); input.lookAlong([0.8, -0.35, -0.6]); }, distance);
      await wait(page, 2600); await shot(`pads-${name}`);
      if (await page.isVisible("#touch-pause")) await page.click("#touch-pause"); else await page.evaluate(() => document.exitPointerLock());
      await page.click("#leave");
    }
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
    if (await page.evaluate(() => document.body.hasAttribute("data-touch"))) {
      const hint = () => page.isVisible("#look");
      if (!(await hint())) throw new Error("nothing says how to look around");
      await page.evaluate(() => { const c = document.getElementById("view"), p = (type, x) => c.dispatchEvent(new PointerEvent(type, { pointerId: 5, pointerType: "touch", clientX: x, clientY: 200, bubbles: true })), right = innerWidth - 20; p("pointerdown", right); p("pointermove", right - 100); p("pointerup", right - 100); });
      await wait(page, 200);
      if ((await hint()) || !(await page.evaluate(() => JSON.parse(localStorage.getItem("genjiball-web")).looked))) throw new Error("the hint stays after looking around");
    }
    await page.evaluate(autoplay);
    await wait(page, 2000); await shot("countdown");
    await page.keyboard.press("KeyR"); await wait(page, 400); await shot("first-person"); await page.keyboard.press("KeyR");
    await page.waitForFunction(() => window.gb.game.ball && window.gb.game.target !== window.gb.game.you, null, { timeout: 30000 }); await wait(page, 60); await shot("ball");
    await page.waitForFunction(() => window.gb.game.ball && window.gb.game.target === window.gb.game.you, null, { polling: "raf", timeout: 30000 }); await shot("on-you");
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
  page.setDefaultTimeout(8000);
  if (options.hasTouch) page.click = (what, how) => page.tap(what, how); // a click is a mouse, and brings its controls
  // the last one is Three.js clearing up after a lost graphics chip
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && !m.text().includes("object does not belong to this context") && (bad++, console.log(`${device} ${name}:`, m.text().slice(0, 600))));
  page.on("pageerror", (e) => (bad++, console.log(`${device} ${name}:`, e.stack)));
  try {
    await page.goto(URL_);
    await page.waitForSelector("body[data-ready]", { timeout: 8000 });
    await run(page, (what) => page.screenshot({ path: `shots/${device}-${what}.png` }), device);
  } catch (e) { bad++; console.log(`${device} ${name}: ${e.message.slice(0, 400)}`); }
})));
await browser.close();
console.log(bad ? `${bad} problems` : "fine");
