/**
 * The global shortcuts, and the one that can be rebound.
 *
 * These were two `globalShortcut.register` calls at the end of `whenReady`,
 * which was fine while both accelerators were constants. A remappable one needs
 * an owner, because rebinding is not "register the new chord" — it is
 * unregister, try, and put the old one back if the try failed.
 *
 * **`register` returning `false` only means this process already holds the
 * chord.** Measured, because the note here used to claim it was macOS telling
 * us another app owned one: with a sibling process holding ⇧⌘P, a second
 * `register` of it still returns `true`, while a second `register` in the same
 * process returns `false`. Carbon hotkeys are not exclusive, so there is no
 * answer here to "is anything else using this" — and nothing can ask *who*
 * either. What a registration does do is take the chord off the focused app,
 * which is why everything below is held for as long as it means something and
 * no longer.
 *
 * It is not a signal the *system* owns one either: a symbolic hotkey like ⇧⌘5
 * registers perfectly and is then swallowed by the WindowServer on its way past.
 * Those are `system-hotkeys.ts`'s business, and `bind` goes through it first.
 */
import { globalShortcut } from "electron";

import { isBindable, normaliseAccelerator } from "../shared/accelerator.js";
import { TELEPROMPTER_SHORTCUTS } from "../shared/contract.js";
import { log } from "./log.js";
import { claimSystemHotkey, restoreSystemHotkey } from "./system-hotkeys.js";

type Handlers = {
  onToggle: () => void;
};

let handlers: Handlers | null = null;
let toggle: string | null = null;

/**
 * Registers the start/stop shortcut for the first time.
 *
 * Only that one. Start/stop is the shortcut an app that is not recording has a
 * reason to hold; everything else here is taken for exactly as long as it
 * means something — see [`bindPause`].
 *
 * A toggle that will not register is logged and left unbound rather than
 * substituted — a shortcut that silently became a different chord is worse than
 * one that is visibly missing, and the settings window shows the stored value
 * either way.
 */
export function applyShortcuts(accelerator: string, next: Handlers): void {
  handlers = next;

  const wanted = normaliseAccelerator(accelerator);
  if (wanted && bind(wanted)) return;
  log("warn", `could not register ${accelerator}; start/stop has no shortcut`);
}

/**
 * Rebinds the toggle, keeping the old chord live if the new one is refused.
 *
 * The order is load-bearing. Unregistering first is what lets someone rebind to
 * the chord they already have — registering over yourself fails otherwise — and
 * restoring on failure is what stops a rejected change leaving them with no
 * working shortcut at all, which is worse than the change they attempted.
 */
export function setToggleShortcut(accelerator: string): boolean {
  const wanted = normaliseAccelerator(accelerator);
  if (!wanted || !isBindable(wanted)) return false;

  const previous = toggle;
  if (previous) globalShortcut.unregister(previous);

  if (bind(wanted)) {
    log("info", `start/stop shortcut is now ${wanted}`);
    return true;
  }

  // Our own, in practice: see the note at the top on what `false` means. It is
  // not the "another app has this" check the message reads like.
  log("warn", `${wanted} could not be registered; keeping ${previous ?? "nothing"}`);
  if (previous) bind(previous);
  return false;
}

export interface TeleprompterKeys {
  onStep: (sentences: -1 | 1) => void;
  onPause: () => void;
  onTop: () => void;
}

/**
 * Binds the prompter's keys, for as long as the island shows.
 *
 * Global rather than window-level because the island is a non-activating
 * panel and never has the keyboard — anything it responds to has to be taken
 * from the app being recorded, which is why they are bound for exactly that
 * long and no longer. Each one that another app already owns is logged and
 * left unbound rather than substituted, as the toggle is.
 */
export function bindTeleprompterKeys(keys: TeleprompterKeys): void {
  const chords: [string, () => void][] = [
    [TELEPROMPTER_SHORTCUTS.previous, () => keys.onStep(-1)],
    [TELEPROMPTER_SHORTCUTS.next, () => keys.onStep(1)],
    [TELEPROMPTER_SHORTCUTS.pause, () => keys.onPause()],
    [TELEPROMPTER_SHORTCUTS.top, () => keys.onTop()],
  ];
  for (const [chord, handler] of chords) {
    if (!globalShortcut.register(chord, handler)) {
      log("warn", `could not register ${chord}; the prompter key is unbound`);
    }
  }
}

export function unbindTeleprompterKeys(): void {
  for (const chord of Object.values(TELEPROMPTER_SHORTCUTS)) globalShortcut.unregister(chord);
}

/**
 * Takes the pause chord for as long as a take is running.
 *
 * It used to be held from launch to quit, and that is a global shortcut taken
 * off every other app for the whole time Prequel sits in the menu bar. ⇧⌘P is
 * the command palette in VS Code, Cursor and Sublime Text, and a private window
 * in Firefox — so the key simply stopped working, in the editor, with nothing
 * anywhere to connect it to a recorder that was not recording. The person who
 * reported it had been through their keymap, their profiles, every extension
 * and their other background apps first.
 *
 * Pausing is meaningless with nothing to pause, so the chord is now bound the
 * way the prompter's keys and Escape are: for exactly as long as it does
 * something. `syncPause` in `capture-flow.ts` owns the when.
 *
 * Deferred through [`want`] like Escape, and for the same reason: stopping a
 * take with the start/stop shortcut releases this one, which would mean
 * unregistering from inside a hotkey callback macOS is still dispatching.
 */
export function bindPause(accelerator: string, onPause: () => void): void {
  want(accelerator, onPause, "pausing a take needs the panel's button");
}

/**
 * Takes the chord back by name rather than from memory here.
 *
 * `syncPause` already holds which one it took, and a second copy of that in
 * this module is a second thing to get wrong when somebody rebinds mid-take:
 * the chord let go has to be the chord taken, not whatever the preference says
 * now.
 */
export function unbindPause(accelerator: string): void {
  want(accelerator, null, "");
}

/** Escape, while a source picker is on screen. */
const ESCAPE = "Escape";

/**
 * Takes Escape off the system for as long as the picker is up.
 *
 * The overlays listen for Escape themselves, but only one window can have the
 * keyboard: the panel above them is a non-activating panel, a native drop-up
 * popped from it takes the key window away, and the script window is focusable
 * and often open — so which surface hears the key depends on what was last
 * clicked, and each one that could hear it instead has needed a handler of its
 * own (see `ScriptWindow.onEscape`). Bound globally for exactly as long as an
 * overlay is on screen, the way the prompter's keys are, so that Escape cancels
 * from wherever it is pressed. One that will not register is logged and left,
 * which leaves the overlays' own handling as it was.
 */
export function bindEscape(onEscape: () => void): void {
  want(ESCAPE, onEscape, "the picker cancels only while it has the keyboard");
}

export function unbindEscape(): void {
  want(ESCAPE, null, "");
}

/**
 * What each held-while-it-matters chord should be bound to, and whether a
 * change is already on its way.
 *
 * **Nothing here touches `globalShortcut` on the key handler's own stack**, and
 * that is the whole reason this is not two one-line functions. Each of these
 * chords is released by the very thing it triggers. Escape cancels the picker,
 * the picker closing takes the panel with it, and `syncEscape` gives the key
 * back; the start/stop chord ends a take, and `syncPause` gives the pause chord
 * back. Either way `unregister` would run inside the callback Electron was in
 * the middle of dispatching, and on macOS that unhooks the Carbon handler from
 * inside its own `NotifyKeyPressed` — the browser process goes down with it.
 *
 * So the last thing asked for is remembered and applied a tick later, off that
 * stack. Several asks for one chord in the same turn collapse to the last,
 * which is also what the panel wants: it syncs both on every change it emits.
 */
const wanted = new Map<string, { handler: (() => void) | null; missed: string }>();
let queued = false;

function want(accelerator: string, handler: (() => void) | null, missed: string): void {
  wanted.set(accelerator, { handler, missed });
  if (queued) return;
  queued = true;
  setImmediate(apply);
}

function apply(): void {
  queued = false;
  // Drained before anything is registered, so a handler that asks again lands
  // in the next flush rather than in the one it is running inside.
  const pending = [...wanted];
  wanted.clear();

  for (const [accelerator, { handler, missed }] of pending) {
    // Always off first. Registering over an accelerator we already hold fails —
    // the same rule `setToggleShortcut` is built around — and the callback is
    // what changes between one picker and the next.
    if (globalShortcut.isRegistered(accelerator)) globalShortcut.unregister(accelerator);
    if (!handler) continue;

    if (!globalShortcut.register(accelerator, handler)) {
      log("warn", `could not register ${accelerator}; ${missed}`);
    }
  }
}

export function teardownShortcuts(): void {
  // Before the sweep, or a request still on its way back would put one of
  // these on again a tick into the quit and leave a chord held by a process
  // that is going away. See `want`.
  wanted.clear();
  globalShortcut.unregisterAll();
  // An app that is not running has no business holding ⇧⌘5. Giving it back on
  // quit is also what keeps "Prequel was deleted and the screenshot toolbar
  // never came back" from being the lasting state — only a crash can leave it
  // held, and the next launch repairs that.
  restoreSystemHotkey();
  handlers = null;
  toggle = null;
}

/** The chord the toggle is actually bound to, or null if nothing took. */
export function boundToggle(): string | null {
  return toggle;
}

function bind(accelerator: string): boolean {
  // macOS first. A handful of chords — ⇧⌘5 among them, which is the default —
  // are dispatched by the WindowServer before any application's hotkey table is
  // read, so registering one while it is still switched on succeeds and then
  // never fires. Claiming it is what makes the registration mean anything, and
  // this call also hands back whatever was claimed for the previous chord.
  claimSystemHotkey(accelerator);

  // Reading `handlers` at fire time rather than capturing it means a rebind
  // does not leave a closure pointing at a flow from a previous registration.
  const ok = globalShortcut.register(accelerator, () => handlers?.onToggle());
  if (ok) toggle = accelerator;
  // Nothing bound means nothing held. Leaving the system's shortcut switched
  // off after a registration that failed takes ⇧⌘5 off the user and gives them
  // nothing for it.
  else restoreSystemHotkey();
  return ok;
}
