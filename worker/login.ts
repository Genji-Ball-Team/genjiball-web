// Login with Discord. Nothing is stored here: who you are is in a signed cookie, by your Discord user id. The cards site knows its
// players by the same id, so their accounts there can be found by it later. This page doesn't show or use that yet.
export interface LoginEnv {
  /** Secrets. Without them there is no login and rooms are open to everyone, as on the dev server. */
  DISCORD_CLIENT_SECRET?: string;
  SESSION_SECRET?: string;
  DISCORD_CLIENT_ID: string;
}
export interface User { /** Discord's user id. */ id: string; name: string }

const SESSION = "gb_play", STATE = "gb_play_state", DAYS = 30, TIMEOUT = 5000;
const text = new TextEncoder();

const base64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const bytesOf = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const keyOf = (secret: string) => crypto.subtle.importKey("raw", text.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
const cookie = (request: Request, name: string) => request.headers.get("Cookie")?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
const setCookie = (url: URL, name: string, value: string, seconds: number, path = "/") =>
  `${name}=${value}; Path=${path}; Max-Age=${seconds}; HttpOnly; SameSite=Lax${url.protocol === "https:" ? "; Secure" : ""}`;
const go = (to: string, ...cookies: string[]) => {
  const headers = new Headers({ Location: to, "Cache-Control": "no-store" });
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(null, { status: 302, headers });
};
const redirect = (url: URL) => `${url.origin}/api/auth/callback`;
/** Back to the room they came for, or the menu. */
const backTo = (room: string) => (/^[A-Z]{5}$/.test(room) ? `/#room=${room}` : "/#friends");

/** Whether logging in works here. If it does, rooms are only for people who did. */
export const hasLogin = (env: LoginEnv) => !!(env.DISCORD_CLIENT_SECRET && env.SESSION_SECRET);

export async function whoIs(request: Request, env: LoginEnv): Promise<User | null> {
  const [body, mark] = cookie(request, SESSION)?.split(".") ?? [];
  if (!body || !mark || !env.SESSION_SECRET) return null;
  try {
    if (!(await crypto.subtle.verify("HMAC", await keyOf(env.SESSION_SECRET), bytesOf(mark), text.encode(body)))) return null;
    const { id, name, until } = JSON.parse(new TextDecoder().decode(bytesOf(body)));
    return until > Date.now() ? { id, name } : null;
  } catch {
    return null;
  }
}

export function login(url: URL, env: LoginEnv) {
  if (!env.DISCORD_CLIENT_SECRET || !env.SESSION_SECRET) return go("/#friends");
  const state = base64(crypto.getRandomValues(new Uint8Array(16))), room = url.searchParams.get("room") ?? "";
  const to = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, response_type: "code", scope: "identify", redirect_uri: redirect(url), state, prompt: "none" });
  return go(`https://discord.com/oauth2/authorize?${to}`, setCookie(url, STATE, `${state}.${/^[A-Z]{5}$/.test(room) ? room : ""}`, 600, "/api/auth"));
}

export async function callback(request: Request, url: URL, env: LoginEnv) {
  const [state, room = ""] = cookie(request, STATE)?.split(".") ?? [], code = url.searchParams.get("code"), done = setCookie(url, STATE, "", 0, "/api/auth");
  if (!state || state !== url.searchParams.get("state") || !code || !env.DISCORD_CLIENT_SECRET || !env.SESSION_SECRET) return go(backTo(room), done);
  try {
    const body = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: "authorization_code", code, redirect_uri: redirect(url) });
    const token = await fetch("https://discord.com/api/v10/oauth2/token", { method: "POST", body, signal: AbortSignal.timeout(TIMEOUT) });
    if (!token.ok) throw new Error(`Discord token ${token.status}`);
    const { access_token } = await token.json<{ access_token: string }>();
    const me = await fetch("https://discord.com/api/v10/users/@me", { headers: { Authorization: `Bearer ${access_token}` }, signal: AbortSignal.timeout(TIMEOUT) });
    if (!me.ok) throw new Error(`Discord user ${me.status}`);
    const { id, global_name, username } = await me.json<{ id: string; global_name: string | null; username: string }>();
    const user = base64(text.encode(JSON.stringify({ id, name: global_name || username, until: Date.now() + DAYS * 86_400_000 })));
    const mark = base64(await crypto.subtle.sign("HMAC", await keyOf(env.SESSION_SECRET), text.encode(user)));
    return go(backTo(room), done, setCookie(url, SESSION, `${user}.${mark}`, DAYS * 86_400));
  } catch (error) {
    console.error(String(error));
    return go(backTo(room), done);
  }
}
export const logout = (url: URL) => new Response(null, { status: 204, headers: { "Set-Cookie": setCookie(url, SESSION, "", 0) } });
