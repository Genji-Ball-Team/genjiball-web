// What the game needs a server for: finding each other. The game itself goes straight from browser to browser (src/net), so this only
// introduces them (room.ts), and knows who you are if you logged in with Discord (login.ts). The page's files don't come through here.
import { login, logout, callback, whoIs, type LoginEnv } from "./login.ts";
import type { Room } from "./room.ts";
export { Room } from "./room.ts";

export interface Env extends LoginEnv {
  ROOMS: DurableObjectNamespace<Room>;
  /** Per address, a minute. */
  LIMIT: RateLimit;
}
/** No vowels, so a code never spells a word, and nothing that looks like something else. */
const LETTERS = "BCDFGHJKLMNPQRSTVWXZ", CODE = 5;
const NAME = 20;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(CODE)), (n) => LETTERS[n % LETTERS.length]).join("");
const tidy = (name: string) => [...name.normalize("NFC").replace(/[\p{C}\p{Z}\s]+/gu, " ").trim()].slice(0, NAME).join("") || "Player";

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url), { pathname } = url;
    const { success } = await env.LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") ?? "" });
    if (!success) return json({ error: "too_many" }, 429);
    // only this page may do something for you
    const ours = request.headers.get("Origin") === url.origin;

    if (pathname === "/api/me" && request.method === "GET") return json({ user: await whoIs(request, env), discord: !!env.DISCORD_CLIENT_SECRET });
    if (pathname === "/api/auth/login" && request.method === "GET") return login(url, env);
    if (pathname === "/api/auth/callback" && request.method === "GET") return callback(request, url, env);
    if (pathname === "/api/auth/logout" && request.method === "POST") return ours ? logout(url) : json({ error: "origin" }, 403);

    const [, code] = pathname.match(/^\/api\/rooms(?:\/([A-Z]{5}))?$/) ?? [null, null];
    if (code === null) return json({ error: "not_found" }, 404);
    if (request.headers.get("Upgrade") !== "websocket") return json({ error: "websocket" }, 426);
    if (!ours) return json({ error: "origin" }, 403);
    const user = await whoIs(request, env), name = tidy(user?.name ?? url.searchParams.get("name") ?? "");
    const enter = (to: string, as: Record<string, string>) => {
      const headers = new Headers({ Upgrade: "websocket" });
      return env.ROOMS.getByName(to).fetch(`https://room/?${new URLSearchParams({ code: to, name, ...as })}`, { headers });
    };
    if (code) {
      const key = url.searchParams.get("key");
      return enter(code, key ? { key } : {});
    }
    for (let i = 0; i < 5; i++) {
      const made = await enter(newCode(), { make: "1" });
      if (made.status !== 409) return made;
    }
    return json({ error: "busy" }, 503);
  },
} satisfies ExportedHandler<Env>;
