// What makes it feel like an app on a phone: an icon on the home screen, a screen that stays on, a buzz, and the back button.
const $ = (id: string) => document.getElementById(id)!;
interface Offer extends Event { prompt(): Promise<unknown> }

const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const android = /Android/.test(navigator.userAgent);
/** Opened from the home screen. */
const installed = ["fullscreen", "standalone"].some((mode) => matchMedia(`(display-mode: ${mode})`).matches) || (navigator as { standalone?: boolean }).standalone === true;

/** The button for it on the menu. Android can ask by itself, on an iPhone you have to do it by hand. */
export function offerIcon() {
  const button = $("install"), how = $("install-how");
  let offer: Offer | null = null;
  button.hidden = installed;
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    offer = e as Offer;
  });
  addEventListener("appinstalled", () => (button.hidden = how.hidden = true));
  button.addEventListener("click", () => {
    if (offer) {
      void offer.prompt();
      offer = null; // it only works once
      return;
    }
    how.textContent = apple ? "Open Share, tap View More and pick Add to Home Screen." : "Open your browser's menu and pick Add to Home screen.";
    how.hidden = false;
  });
}

/** Solo also works without internet. Not while developing: it would keep old files. */
export function keepOffline() {
  if (import.meta.env.PROD) void navigator.serviceWorker?.register("./sw.js").catch(() => {});
}

let lock: WakeLockSentinel | null = null, wanted = false;
/** With fingers you may not touch the screen for a while: it shouldn't go dark. */
export async function stayOn(on: boolean) {
  wanted = on;
  if (!on) {
    void lock?.release();
    lock = null;
    return;
  }
  if (lock && !lock.released) return;
  try {
    const got = await navigator.wakeLock?.request("screen");
    if (!wanted) void got?.release();
    else lock = got ?? null;
  } catch { /* low battery, or it can't */ }
}

export const canBuzz = android && "vibrate" in navigator;
export const buzz = (ms: number) => void (canBuzz && navigator.vibrate(ms));

/** Android's back button pauses instead of closing the game. On an iPhone a swipe from the edge is back, and that's where the stick is. */
export function catchBack(pause: () => void) {
  addEventListener("popstate", pause);
}
export function playing() {
  if (android && !history.state?.playing) history.pushState({ playing: true }, "");
}

/** Phones have a menu of their own to send things with. */
export const canShare = matchMedia("(pointer: coarse)").matches && !!navigator.share;
export async function share(url: string) {
  try {
    await navigator.share({ title: "Genji Ball", url });
  } catch { /* they closed it again */ }
}
