/**
 * The chords held only while they mean something, and when they are let go.
 *
 * Escape is released by the very thing it triggers.
 *
 * The press cancels the picker, cancelling the picker closes the panel, and the
 * panel closing gives the key back — so `unregister` ran on the stack of the
 * callback Electron was still dispatching. On macOS that unhooks the Carbon
 * handler from inside its own `NotifyKeyPressed`, and the browser process goes
 * down with it: two users, twice, with a stack entirely inside HIToolbox.
 */
import { beforeEach, describe as suite, expect, it, vi } from "vitest";

import { DEFAULT_PREFERENCES } from "../shared/contract.js";

/** Every call `globalShortcut` saw, in order. */
const calls: string[] = [];
/** What is registered, and to what. */
const bound = new Map<string, () => void>();

vi.mock("electron", () => ({
  globalShortcut: {
    register: (accelerator: string, handler: () => void) => {
      calls.push(`register ${accelerator}`);
      if (bound.has(accelerator)) return false;
      bound.set(accelerator, handler);
      return true;
    },
    unregister: (accelerator: string) => {
      calls.push(`unregister ${accelerator}`);
      bound.delete(accelerator);
    },
    unregisterAll: () => {
      calls.push("unregisterAll");
      bound.clear();
    },
    isRegistered: (accelerator: string) => bound.has(accelerator),
  },
}));

vi.mock("./log.js", () => ({ log: () => undefined }));
vi.mock("./system-hotkeys.js", () => ({
  claimSystemHotkey: () => true,
  restoreSystemHotkey: () => undefined,
}));

const { applyShortcuts, bindEscape, bindPause, unbindEscape, unbindPause, teardownShortcuts } =
  await import("./shortcuts.js");

/** Lets everything queued for the next tick run. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(async () => {
  teardownShortcuts();
  await settle();
  calls.length = 0;
  bound.clear();
});

suite("Escape, while the picker is up", () => {
  it("is never given back on the key handler's own stack", async () => {
    // The shape of the crash, as close as this can get without Electron: the
    // handler asks for the key to be released, and nothing may touch the
    // registration until it has returned.
    bindEscape(() => unbindEscape());
    await settle();

    const press = bound.get("Escape");
    expect(press).toBeDefined();

    calls.length = 0;
    press!();
    expect(calls).toEqual([]);

    await settle();
    expect(calls).toEqual(["unregister Escape"]);
    expect(bound.has("Escape")).toBe(false);
  });

  it("ends up bound to the last thing asked for", async () => {
    // The panel syncs Escape on every change it emits, so several asks land in
    // one turn. What matters is where it ends up, and that it is registered
    // once rather than once per ask.
    const first = vi.fn();
    const second = vi.fn();

    bindEscape(first);
    unbindEscape();
    bindEscape(second);
    await settle();

    expect(calls.filter((call) => call.startsWith("register"))).toHaveLength(1);
    bound.get("Escape")!();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });

  it("is rebound to a new picker's handler rather than the old one's", async () => {
    // `register` over an accelerator we already hold fails, which is why this
    // takes it off first — without that the second picker's Escape cancelled
    // the first picker, which is gone.
    const first = vi.fn();
    const second = vi.fn();

    bindEscape(first);
    await settle();
    bindEscape(second);
    await settle();

    bound.get("Escape")!();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });

  it("is not put back on by a request that was still on its way at quit", async () => {
    bindEscape(() => undefined);
    teardownShortcuts();
    await settle();

    expect(bound.has("Escape")).toBe(false);
  });
});

/**
 * ⇧⌘P was held from launch to quit.
 *
 * Which is the command palette in VS Code, Cursor and Sublime Text and a
 * private window in Firefox — taken off all of them for as long as Prequel sat
 * in the menu bar, with nothing to connect a dead key in an editor to a
 * recorder that was not recording. The person who reported it had been through
 * their keymap, their profiles, every extension and their other background apps
 * before they found it in our source.
 */
suite("the pause chord", () => {
  it("is not held when nothing is recording", async () => {
    applyShortcuts("Shift+Cmd+5", { onToggle: () => undefined });
    await settle();

    // The whole bug: launching the app must not cost anybody this chord,
    // whichever one it is by then.
    expect(bound.has(DEFAULT_PREFERENCES.pauseShortcut)).toBe(false);
  });

  it("is held for the length of a take and given back after it", async () => {
    const onPause = vi.fn();

    bindPause("Shift+Cmd+P", onPause);
    await settle();
    expect(bound.has("Shift+Cmd+P")).toBe(true);

    bound.get("Shift+Cmd+P")!();
    expect(onPause).toHaveBeenCalledOnce();

    unbindPause("Shift+Cmd+P");
    await settle();
    expect(bound.has("Shift+Cmd+P")).toBe(false);
  });

  it("is never given back on the key handler's own stack", async () => {
    // Stopping a take with the start/stop shortcut releases this one, so the
    // release would otherwise run inside a hotkey callback macOS is still
    // dispatching — the crash `wantEscape` was written for, on a second chord.
    bindPause("Shift+Cmd+P", () => unbindPause("Shift+Cmd+P"));
    await settle();

    calls.length = 0;
    bound.get("Shift+Cmd+P")!();
    expect(calls).toEqual([]);

    await settle();
    expect(calls).toEqual(["unregister Shift+Cmd+P"]);
  });

  it("does not disturb Escape, which is deferred through the same queue", async () => {
    const onEscape = vi.fn();
    const onPause = vi.fn();

    bindEscape(onEscape);
    bindPause("Shift+Cmd+P", onPause);
    await settle();

    expect(bound.has("Escape")).toBe(true);
    expect(bound.has("Shift+Cmd+P")).toBe(true);

    // One of them going away leaves the other exactly as it was.
    unbindPause("Shift+Cmd+P");
    await settle();

    expect(bound.has("Escape")).toBe(true);
    bound.get("Escape")!();
    expect(onEscape).toHaveBeenCalledOnce();
  });
});

/**
 * Rebinding the pause chord during a take.
 *
 * `syncPause` holds which chord it took and hands that back, rather than
 * whatever the preference says by then — otherwise a rebind mid-recording
 * releases the new chord, which was never registered, and leaves the old one
 * held until quit. Which is the bug this whole area is about, with an extra
 * step.
 */
suite("rebinding the pause chord", () => {
  it("gives back the chord that was taken, not the one now stored", async () => {
    bindPause("Shift+Cmd+P", () => undefined);
    await settle();

    unbindPause("Shift+Cmd+P");
    bindPause("Ctrl+Alt+P", () => undefined);
    await settle();

    expect(bound.has("Shift+Cmd+P")).toBe(false);
    expect(bound.has("Ctrl+Alt+P")).toBe(true);
  });
});
