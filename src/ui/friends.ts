// Playing with friends: open a room or join one, and who is in it. The rooms themselves are in net/party.ts.
import "@genji-ball-team/ui/field.js";
import type { GbButton } from "@genji-ball-team/ui/button.js";
import { LOST } from "../net/door.ts";
import { NAME, type Party } from "../net/party.ts";
import { canShare, share } from "../phone.ts";
import { copy } from "./link.ts";
import { Panel } from "./panel.ts";
import { make } from "./parts.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const KEY = "genjiball-web-name", CODE = /^[BCDFGHJKLMNPQRSTVWXZ]{5}$/;

export class Friends {
  readonly panel: Panel;
  private name = $<HTMLInputElement>("my-name");
  private code = $<HTMLInputElement>("room-code");
  private lists = document.querySelectorAll<HTMLElement>(".people");
  private lets = document.querySelectorAll<HTMLInputElement>(".room-lets");
  private user: string | null = null;
  /** Whether you have to log in for this. Not known yet: null. */
  private login: boolean | null = null;
  private party: Party | null = null;

  /** `open` and `join` get into a room, `leave` out of it, `remove` puts someone else out, `let` lets new people in or not. */
  constructor(private on: { open: (name: string) => void; join: (name: string, code: string) => void; leave: () => void; remove: (id: number) => void; let: (open: boolean) => void; turned: () => void }) {
    try {
      this.name.value = localStorage.getItem(KEY) ?? "";
    } catch { /* private window */ }
    this.panel = new Panel("friends", () => {
      if (document.body.dataset.panel === "friends" && !this.party) void this.ask();
      on.turned();
    });
    this.code.addEventListener("input", () => (this.code.value = this.code.value.toUpperCase().replace(/[^A-Z]/g, "")));
    $("room-open").addEventListener("click", () => this.named((name) => on.open(name)));
    $("join").addEventListener("submit", (e) => {
      e.preventDefault();
      const code = this.code.value;
      if (!CODE.test(code)) return this.say("A room code has five letters.");
      this.named((name) => on.join(name, code));
    });
    for (const button of document.querySelectorAll<HTMLElement>(".leave-room")) button.addEventListener("click", () => on.leave());
    for (const box of this.lets) box.addEventListener("change", () => on.let(box.checked));
    for (const button of document.querySelectorAll<HTMLElement>(".copy-room")) {
      if (canShare) button.textContent = "Send link";
      const text = button.textContent;
      let back = 0;
      button.addEventListener("click", async () => {
        const to = this.link;
        if (canShare) return share(to);
        if (!(await copy(to))) return void prompt("Copy this link", to);
        button.textContent = "Copied";
        clearTimeout(back);
        back = window.setTimeout(() => (button.textContent = text), 1600);
      });
    }
    $("discord").addEventListener("click", () => location.assign(`api/auth/login${CODE.test(this.code.value) ? `?room=${this.code.value}` : ""}`));
    $("log-out").addEventListener("click", async () => {
      await fetch("api/auth/logout", { method: "POST" }).catch(() => {});
      this.user = null;
      this.show(this.party);
    });
    this.show(null);
  }
  private get link() { return `${location.href.split("#")[0]}#room=${this.party?.code}`; }

  /** Came by a link to a room, or back from logging in. True when it was one. */
  arrive(hash: string) {
    const code = new URLSearchParams(hash.replace(/^#/, "")).get("room")?.toUpperCase();
    if (!(code && CODE.test(code)) && hash !== "#friends") return false;
    if (this.party) return true;
    this.code.value = code ?? "";
    $("friends-out").classList.toggle("invited", !!code);
    $("room-open").setAttribute("variant", code ? "secondary" : "primary");
    $("join").querySelector("gb-button")!.setAttribute("variant", code ? "primary" : "secondary");
    this.panel.open(document.querySelector<HTMLElement>("#menu .open-friends")!);
    return true;
  }
  private async ask() {
    const known = this.login !== null;
    try {
      const { user, discord } = await (await fetch("api/me")).json();
      this.user = user?.name ?? null;
      this.login = !!discord;
      if (!known) this.say("");
    } catch {
      if (!known) this.say(LOST);
    }
    this.show(this.party);
    if (!known && document.activeElement === document.body) this.panel.root.querySelector<HTMLElement>("#friends-out > gb-button:not([hidden])")?.focus();
  }
  /** With Discord it's your name there. */
  private named(go: (name: string) => void) {
    const name = this.user ?? this.name.value.replace(/\s+/g, " ").trim().slice(0, NAME);
    if (!name) {
      this.say("Pick a name first.");
      return this.name.focus();
    }
    try {
      if (!this.user) localStorage.setItem(KEY, name);
    } catch { /* private window */ }
    this.say("");
    go(name);
  }
  say(text: string) {
    $("friends-note").textContent = text;
  }

  show(party: Party | null) {
    this.party = party;
    const inside = !!party?.code, { people = [], hosting = false, code = "" } = party ?? {};
    for (const e of document.querySelectorAll<HTMLElement>(".copy-room")) e.hidden = !inside || party!.shut || !party!.open;
    for (const box of this.lets) {
      box.checked = !!party?.open;
      box.disabled = !inside || party!.shut;
    }
    $("friends-out").hidden = !!party;
    $("friends-in").hidden = !party;
    $("logged").hidden = !this.user;
    $("logged").querySelector("b")!.textContent = this.user;
    const may = !!this.user || this.login === false;
    for (const e of document.querySelectorAll<HTMLElement>("#friends-out > .to-play")) e.hidden = !may;
    for (const e of document.querySelectorAll<HTMLElement>("#friends-out > .to-login")) e.hidden = may || !this.login;
    this.name.closest<HTMLElement>("gb-field")!.hidden = !may || !!this.user;
    for (const e of document.querySelectorAll(".room-name")) e.textContent = code;
    const host = people[0]?.name;
    $("room-state").textContent = !inside || !people.length ? (hosting ? "Opening a room…" : "Connecting…") : party!.shut ? "The server is out of reach, so nobody new can join." : hosting ? (people.length > 1 || !party!.open ? "" : "Send your friends the link.") : party!.match ? "" : `Waiting for ${host} to start.`;
    for (const list of this.lists) list.replaceChildren(...people.map((p) => {
      const row = make("li", { className: p.you ? "you" : "" });
      row.append(make("span", { textContent: p.name }), make("output", { textContent: p.wins ? `${p.wins} won` : "" }));
      if (hosting && !p.you) {
        const remove = make("button", { type: "button", textContent: "Remove" });
        remove.setAttribute("aria-label", `Remove ${p.name}`);
        remove.addEventListener("click", () => this.on.remove(p.id));
        row.append(remove);
      }
      return row;
    }));
    $("friends-now").textContent = party ? `Room ${code}${people.length > 1 ? `, ${people.length} here` : ""}` : "Play with friends";
    ($("play") as GbButton).toggleAttribute("disabled", !!party && !hosting);
    document.body.toggleAttribute("data-hosting", hosting);
  }
}
