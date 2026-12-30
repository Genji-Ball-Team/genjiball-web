// A room and the people in it: yours, where the game runs here, or someone else's.
import { MAX_PLAYERS } from "../sim/game.ts";
import { keptRules, type Rules } from "../sim/rules.ts";
import { Door, LOST } from "./door.ts";
import { Guest } from "./guest.ts";
import { Host } from "./host.ts";
import type { Match } from "./match.ts";
import { Peer, type Hint } from "./peer.ts";

declare const __BUILD__: string;
export const NAME = 20;
export interface Person { /** Their seat in the game. Not in one yet: -1. */ seat: number; name: string; wins: number; you: boolean; /** To remove them. */ id: number }
/** Over the line that always arrives. */
type Talk =
  | { kind: "hello"; build: string }
  | { kind: "old" }
  | { kind: "people"; people: { seat: number; name: string; wins: number }[]; you: number }
  | { kind: "start"; seat: number; seats: number; rules: Rules }
  | { kind: "stop" };
export interface Listener {
  /** Someone came or left, or the room is open. */
  changed: (news?: string) => void;
  /** There is a game to play. */
  started: (match: Match) => void;
  /** The host ended the game, not the room. */
  stopped: () => void;
  /** The room is gone, and why. */
  ended: (why: string) => void;
}
const OLD = "The host has another version of the game. Reload the page, both of you.";
const NOT_DIRECT = "Your browsers couldn't reach each other. Another network on either side usually helps, such as a phone's hotspot, or no VPN.";
/** Getting into a room takes a few seconds. */
const PATIENCE = 25_000;
/** Once connected they say hello at once, or they aren't playing. */
const HELLO = 5000;
const nameOf = (name: unknown) => String(name).slice(0, NAME);

export interface Party {
  readonly hosting: boolean;
  readonly code: string;
  readonly people: Person[];
  readonly match: Match | null;
  /** Nobody new can join: the server is out of reach. */
  readonly shut: boolean;
  /** Anyone with the link can come in. */
  readonly open: boolean;
  leave(): void;
}

export class Hosting implements Party {
  readonly hosting = true;
  code = "";
  match: Host | null = null;
  shut = false;
  open = true;
  private guests = new Map<number, { peer: Peer; name: string; seat: number; ready: boolean }>();
  private door: Door;

  constructor(private name: string, private on: Listener) {
    this.door = new Door(name, null, (notice) => {
      if (notice.kind === "room") {
        this.code = notice.code;
        on.changed();
      } else if (notice.kind === "joined") this.meet(notice.id, nameOf(notice.name));
      else if (notice.kind === "note") void this.guests.get(notice.from)?.peer.hear(notice.data as Hint);
      // someone who is connected no longer needs the server
      else if (notice.kind === "gone" && !this.guests.get(notice.id)?.peer.opened) this.guests.get(notice.id)?.peer.close();
    }, (why) => {
      // people who are here can go on without it
      this.shut = true;
      if (this.guests.size) return on.changed();
      this.leave();
      on.ended(why);
    });
  }
  get people(): Person[] {
    const { match } = this, winsOf = (seat: number) => match?.players[seat]?.wins ?? 0;
    return [
      { id: 0, seat: match ? 0 : -1, name: this.name, wins: winsOf(0), you: true },
      ...[...this.guests].filter(([, g]) => g.ready).map(([id, g]) => ({ id, seat: g.seat, name: g.name, wins: winsOf(g.seat), you: false })),
    ];
  }

  private meet(id: number, name: string) {
    if (this.guests.has(id) || this.guests.size >= MAX_PLAYERS - 1) return;
    const peer = new Peer((hint) => this.door.note(hint, id), true), guest = { peer, name, seat: -1, ready: false };
    this.guests.set(id, guest);
    peer.onOpen = () => setTimeout(() => guest.ready || peer.close(), HELLO);
    peer.onTalk = (message) => {
      const talk = message as Talk;
      if (talk?.kind !== "hello" || guest.ready) return;
      if (talk.build !== __BUILD__) return peer.tell({ kind: "old" } satisfies Talk);
      guest.ready = true;
      if (this.match) this.seat(id);
      this.tellPeople();
      this.on.changed(`${name} joined`);
    };
    peer.onTick = (bytes) => this.match?.receive(guest.seat, bytes);
    peer.onClose = () => {
      this.guests.delete(id);
      if (guest.ready) {
        this.match?.leave(guest.seat);
        this.tellPeople();
        this.on.changed(`${name} left`);
      }
      if (!this.shut || this.guests.size) return;
      this.leave();
      this.on.ended(LOST);
    };
  }
  private seat(id: number) {
    const guest = this.guests.get(id)!, { match } = this, player = match?.join((bytes) => guest.peer.tick(bytes));
    if (!match || !player) return;
    guest.seat = player.id;
    guest.peer.tell({ kind: "start", seat: player.id, seats: MAX_PLAYERS, rules: match.rules } satisfies Talk);
  }
  /** Who is here, and what they won. */
  tellPeople() {
    const people = this.people.map(({ seat, name, wins }) => ({ seat, name, wins }));
    let you = 0;
    for (const [, g] of [...this.guests].filter(([, g]) => g.ready)) g.peer.tell({ kind: "people", people, you: ++you } satisfies Talk);
  }
  /** Everyone who is here is in it. */
  start(bots: number, speed: number, rules: Rules) {
    this.match = new Host(bots, speed, { rules });
    for (const [id, g] of this.guests) if (g.ready) this.seat(id);
    this.tellPeople();
    return this.match;
  }
  stop() {
    this.match = null;
    for (const g of this.guests.values()) {
      g.seat = -1;
      g.peer.tell({ kind: "stop" } satisfies Talk);
    }
    this.tellPeople();
  }
  /** Lets new people in, or not. */
  let(open: boolean) {
    this.open = open;
    this.door.let(open);
    this.on.changed();
  }
  /** They have the code, so nobody new gets in until you say so. */
  remove(id: number) {
    this.let(false);
    this.door.remove(id);
    // the server tells them why first
    const peer = this.guests.get(id)?.peer;
    setTimeout(() => peer?.close(), 300);
  }
  leave() {
    this.match = null;
    this.door.close();
    const guests = [...this.guests.values()];
    this.guests.clear();
    for (const { peer } of guests) {
      peer.onClose = () => {};
      peer.close();
    }
  }
}

export class Visiting implements Party {
  readonly hosting = false;
  match: Guest | null = null;
  people: Person[] = [];
  readonly shut = false;
  readonly open = true;
  private door: Door;
  private peer: Peer | null = null;
  private over = false;
  private late = window.setTimeout(() => this.end(NOT_DIRECT), PATIENCE);

  constructor(name: string, readonly code: string, private on: Listener) {
    this.door = new Door(name, code, (notice) => {
      if (notice.kind === "note") void (this.peer ??= this.meet()).hear(notice.data as Hint);
    }, (why) => {
      if (!this.peer?.opened || why !== LOST) this.end(why);
    });
  }
  private meet() {
    const peer = new Peer((hint) => this.door.note(hint), false);
    peer.onOpen = () => peer.tell({ kind: "hello", build: __BUILD__ } satisfies Talk);
    peer.onClose = (opened) => this.end(opened ? "The host left." : NOT_DIRECT);
    peer.onTick = (bytes) => {
      try {
        this.match?.receive(bytes);
      } catch { /* cut short */ }
    };
    peer.onTalk = (message) => {
      const talk = message as Talk;
      if (talk?.kind === "old") this.end(OLD);
      else if (talk?.kind === "people" && Array.isArray(talk.people)) {
        clearTimeout(this.late);
        this.people = talk.people.slice(0, MAX_PLAYERS).map(({ seat, name, wins }, i) => ({ id: i, seat: Number(seat), name: nameOf(name), wins: Number(wins), you: i === talk.you }));
        this.on.changed();
      } else if (talk?.kind === "start" && talk.seats === MAX_PLAYERS && talk.seat > 0 && talk.seat < MAX_PLAYERS) {
        this.match = new Guest(talk.seat, talk.seats, keptRules(talk.rules), (bytes) => peer.tick(bytes));
        this.on.started(this.match);
      } else if (talk?.kind === "stop") {
        this.match = null;
        this.on.stopped();
      }
    };
    return peer;
  }
  private end(why: string) {
    if (this.over) return;
    this.leave();
    this.on.ended(why);
  }
  leave() {
    this.over = true;
    clearTimeout(this.late);
    this.match = null;
    this.door.close();
    this.peer?.close();
  }
}
