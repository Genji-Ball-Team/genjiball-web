// Two or more headless browsers in one room: opens it, joins by the link, plays, and measures how the ball moves on each screen.
// With login: `npm run rooms -- --var DISCORD_CLIENT_SECRET:x --var SESSION_SECRET:test`, and SESSION_SECRET=test here.
// node tools/rooms.mjs [guests] [seconds]   Needs `npm run rooms` and the dev server (URL=). Pictures go to shots/.
import { createHmac } from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const URL_ = process.env.URL ?? "http://127.0.0.1:4143/", guests = +(process.argv[2] ?? 1), seconds = +(process.argv[3] ?? 15);
mkdirSync("shots", { recursive: true });
const browser = await chromium.launch({ channel: "chromium", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"] });
const errors = [], { SESSION_SECRET } = process.env;
/** The cookie of worker/login.ts. */
const session = (name) => {
  const user = Buffer.from(JSON.stringify({ id: name, name, until: Date.now() + 3_600_000 })).toString("base64url");
  return `${user}.${createHmac("sha256", SESSION_SECRET).update(user).digest("base64url")}`;
};
async function open(name, hash = "") {
  const context = await browser.newContext({ viewport: { width: 960, height: 600 } }), page = await context.newPage();
  if (SESSION_SECRET) await context.addCookies([{ name: "gb_play", value: session(name), url: URL_ }]);
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text()) && errors.push(`${name}: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`${name}: ${e.stack}`));
  await page.addInitScript((n) => localStorage.setItem("genjiball-web-name", n), name);
  await page.goto(URL_ + hash);
  await page.waitForFunction(() => document.body.dataset.ready === "");
  return page;
}
/** Plays by itself, and writes down the ball. */
const autoplay = () => {
  const { gb } = window;
  window.log = [];
  gb.input.take = () => {
    const g = gb.game, { you } = g, eye = [you.body.at[0], you.body.at[1] + 1.2, you.body.at[2]], next = g.players.find((p) => p.alive && p !== you);
    if (next) gb.input.lookAlong(((d) => d.map((v) => v / (Math.hypot(...d) || 1)))(next.body.at.map((v, i) => v - you.body.at[i])));
    const near = g.ball && g.target === you && Math.hypot(...g.ball.at.map((v, i) => v - eye[i])) < g.speed * 0.12 + 1.5;
    return { left: Math.sin(performance.now() / 700), forward: 0, facing: gb.input.facing, crouch: false, jump: false, hold: false, dash: false, power: false, deflect: !!near };
  };
  const step = gb.show.ticked.bind(gb.show);
  gb.show.ticked = (g, ear) => {
    step(g, ear);
    window.log.push({ ball: g.ball && [...g.ball.at], speed: g.speed, flight: g.target?.id, events: g.events.map((e) => [e.kind, e.player?.id]) });
  };
};
const host = await open("Host");
await host.click(".open-friends");
await host.screenshot({ path: "shots/friends.png" });
await host.click("#room-open");
await host.waitForFunction(() => window.gb.party?.code);
const code = await host.evaluate(() => window.gb.party.code), pages = [host];
console.log("room", code);
await host.evaluate(() => { document.querySelector("#bots").value = 2; document.querySelector("#bots").dispatchEvent(new Event("input")); });
for (let i = 1; i <= guests; i++) {
  const page = await open(`Guest ${i}`, `#room=${code}`);
  if (i === 1) await page.screenshot({ path: "shots/friends-join.png" });
  await page.click("#join gb-button");
  await page.waitForFunction(() => window.gb.party?.people.length, null, { timeout: 15000 });
  if (i === 1) await page.screenshot({ path: "shots/friends-wait.png" });
  if (await page.isVisible("#friends-out")) errors.push(`Guest ${i}: the form to join is still there`);
  pages.push(page);
}
await host.screenshot({ path: "shots/friends-host.png" });
await host.click("#friends .back");
await host.screenshot({ path: "shots/friends-menu.png" });
await host.click("#friends-now");
await host.click("#room-play");
for (const page of pages.slice(1)) {
  await page.waitForFunction(() => window.gb.game);
  await page.click("#resume");
}
for (const page of pages) await page.evaluate(autoplay);
await host.waitForTimeout(6500);
await Promise.all(pages.map((p, i) => p.screenshot({ path: `shots/room-${i}.png` })));
await host.waitForTimeout(seconds * 1000);
for (const [i, page] of pages.entries()) {
  const { log, you, fixes, net } = await page.evaluate(() => ({ log: window.log, you: window.gb.game.you.id, fixes: window.gb.game.fixes, net: { rounds: window.gb.game.rounds, alive: window.gb.game.players.filter((p) => p.alive).length } }));
  let worst = 0, jumps = 0, seen = 0;
  for (let t = 1; t < log.length; t++) {
    const a = log[t - 1].ball, b = log[t].ball;
    if (!a || !b) continue;
    seen++;
    const share = Math.hypot(...a.map((v, k) => v - b[k])) / (log[t].speed * 0.016);
    worst = Math.max(worst, share);
    if (share > 1.5) jumps++;
  }
  const count = (kind, mine) => log.reduce((n, l) => n + l.events.filter(([k, p]) => k === kind && (!mine || p === you)).length, 0);
  console.log(i ? `guest ${i}` : "host   ", { ticks: log.length, seen, worst: +worst.toFixed(2), jumps, deflects: count("deflect"), yours: count("deflect", true), outs: count("out"), fixes, ...net });
}
if (process.env.LEAVE !== "0") {
  await host.keyboard.press("Escape");
  await host.evaluate(() => document.exitPointerLock());
  await host.waitForTimeout(300);
  await host.screenshot({ path: "shots/room-paused.png" });
  await host.click("#leave");
  await pages[1]?.waitForFunction(() => !window.gb.game);
  await pages[1]?.screenshot({ path: "shots/friends-again.png" });
  await host.close();
  await pages[1]?.waitForFunction(() => !window.gb.party, null, { timeout: 20000 });
  await pages[1]?.screenshot({ path: "shots/friends-over.png" });
}
console.log(errors.length ? errors : "no errors");
await browser.close();
