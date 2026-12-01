/**
 * Every window Prequel opens is pinned at 100% zoom.
 *
 * Not a preference. Chromium persists a page zoom per origin and every window
 * here loads the same `file://` URL, so one ctrl-scroll over any surface
 * rescales all of them — it is written into the profile, survives the quit, and
 * comes back on the next launch with nothing on screen to say so.
 *
 * On the picker that is a correctness bug rather than a cosmetic one: its
 * overlays draw in CSS pixels that are meant to *be* screen points, so a zoom
 * of 0.91 drew every window highlight, screen outline and found shape nine per
 * cent small, and an area drag cropped a region that was not the one on screen.
 * This pins the fix, because the fix is four lines that look removable.
 */
import { beforeEach, describe as suite, expect, it, vi } from "vitest";

/** One fake `webContents`, recording what was done to it. */
function fakeContents() {
  const handlers = new Map<string, () => void>();
  return {
    handlers,
    zoomLevel: null as number | null,
    visualLimits: null as [number, number] | null,
    setZoomLevel(level: number) {
      this.zoomLevel = level;
    },
    setVisualZoomLevelLimits(min: number, max: number) {
      this.visualLimits = [min, max];
      return Promise.resolve();
    },
    on(event: string, handler: () => void) {
      handlers.set(event, handler);
    },
    setWindowOpenHandler: () => undefined,
    /** Fires an event the way Electron would. */
    emit(event: string) {
      handlers.get(event)?.();
    },
  };
}

const windows: ReturnType<typeof fakeWindow>[] = [];

function fakeWindow() {
  return {
    webContents: fakeContents(),
    setVisibleOnAllWorkspaces: () => undefined,
    destroyed: false,
    isDestroyed(): boolean {
      return this.destroyed;
    },
  };
}

vi.mock("electron", () => {
  class FakeBrowserWindow {
    constructor() {
      const window = fakeWindow();
      windows.push(window);
      return window as never;
    }
    /** Every window still open, the way `pinZoom` asks for them. */
    static getAllWindows() {
      return windows;
    }
  }
  return {
    app: { isPackaged: true },
    shell: { openExternal: () => Promise.resolve() },
    BrowserWindow: FakeBrowserWindow,
  };
});

const { createPanel, createWindow, live, pinZoom, retire } = await import("./base.js");

beforeEach(() => {
  windows.length = 0;
});

suite("pinZoom", () => {
  it("puts every open window back, whatever set them", () => {
    // The gap `lockZoom` leaves: a window that is already open and stays open.
    // The dock is built once and lives for the session, so a gesture on it
    // holds until the app restarts — which is why this runs before a picker
    // and before a take rather than only at construction.
    createPanel();
    createWindow();
    for (const window of windows) window.webContents.setZoomLevel(-0.5);

    pinZoom();

    expect(windows.map((w) => w.webContents.zoomLevel)).toEqual([0, 0]);
  });

  it("steps over a window that has been destroyed", () => {
    createPanel();
    windows[0]!.destroyed = true;

    // A closed overlay is still in the list for a tick after it goes, and
    // touching its `webContents` throws.
    expect(() => pinZoom()).not.toThrow();
  });
});

suite("every window is pinned at 100% zoom", () => {
  for (const [name, make] of [
    ["createPanel", () => createPanel()],
    ["createWindow", () => createWindow()],
  ] as const) {
    it(`${name} starts at zoom 0 and refuses the pinch`, () => {
      make();
      const contents = windows[0]?.webContents;

      expect(contents?.zoomLevel).toBe(0);
      // Both ends at 1, which is what turns the gesture off rather than
      // bounding it — the trackpad is the other way a zoom gets set.
      expect(contents?.visualLimits).toEqual([1, 1]);
    });

    it(`${name} puts the zoom back after a load`, () => {
      make();
      const contents = windows[0]?.webContents;

      // The persisted level is applied per navigation, so pinning it once at
      // construction is not enough — a reload brings the old zoom back with it.
      contents?.setZoomLevel(-0.5);
      contents?.emit("did-finish-load");

      expect(contents?.zoomLevel).toBe(0);
    });

    it(`${name} puts the zoom back when the user changes it`, () => {
      make();
      const contents = windows[0]?.webContents;

      contents?.setZoomLevel(-0.5);
      contents?.emit("zoom-changed");

      expect(contents?.zoomLevel).toBe(0);
    });
  }
});

/**
 * A destroyed window is not a missing one, and `?.` cannot tell them apart.
 *
 * `TypeError: Object has been destroyed` was the most-reported crash in the
 * app — five users, arriving since September — and it came from one getter
 * that asked a window it still held a reference to whether it was visible.
 * Every method on a destroyed `BrowserWindow` throws, so the guard has to be
 * `isDestroyed()` and cannot be `?.`.
 */
suite("live", () => {
  it("hands back a window that is still there", () => {
    const window = { isDestroyed: () => false };

    expect(live(window as never)).toBe(window);
  });

  it("hands back nothing for one Electron has destroyed", () => {
    // The case `?.` misses: the reference is non-null, and every call on it
    // throws. A quit is what leaves one of these behind.
    const window = {
      isDestroyed: () => true,
      isVisible: () => {
        throw new TypeError("Object has been destroyed");
      },
    };

    expect(live(window as never)).toBeNull();
    // And the point of it: the caller's `?.` now short-circuits instead of
    // reaching a getter that throws in main, where nothing catches it.
    expect(() => live(window as never)?.isVisible()).not.toThrow();
  });

  it("hands back nothing for one that was never opened", () => {
    expect(live(null)).toBeNull();
  });
});

/**
 * A window torn down from inside the event that asked is torn down under AppKit.
 *
 * `destroy()` frees the `NSWindow` there and then, while AppKit still holds it
 * — its KVO observers, the autorelease pool, the accessibility nodes macOS
 * builds over our views — and the heap corruption that follows surfaces
 * somewhere else entirely: `-[NativeWidgetMacNSWindow dealloc]` under a pool
 * pop, or an accessibility query reading freed node data. That is a recording
 * that ends with the app gone and a file with no `moov` atom, so this pins the
 * order: off screen now, freed after.
 */
suite("retire", () => {
  /** A window that records what was done to it, in order. */
  function closable() {
    const done: string[] = [];
    return {
      done,
      destroyed: false,
      isDestroyed(): boolean {
        return this.destroyed;
      },
      hide() {
        done.push("hide");
      },
      close() {
        done.push("close");
      },
    };
  }

  it("hides inside the event and closes after it", async () => {
    const window = closable();

    retire(window as never);

    // Off screen on the same frame it always was: `hide()` only orders the
    // window out, which is safe while AppKit is mid-dispatch.
    expect(window.done).toEqual(["hide"]);

    await new Promise((resolve) => setImmediate(resolve));

    // And freed from the message loop, with AppKit unwound.
    expect(window.done).toEqual(["hide", "close"]);
  });

  it("never destroys", async () => {
    const window = { ...closable(), destroy: vi.fn() };

    retire(window as never);
    await new Promise((resolve) => setImmediate(resolve));

    // The call this exists to replace. A `destroy()` added back here is the
    // crash coming back with it.
    expect(window.destroy).not.toHaveBeenCalled();
  });

  it("steps over a window Electron destroyed while it waited", async () => {
    const window = closable();

    retire(window as never);
    window.destroyed = true;
    await new Promise((resolve) => setImmediate(resolve));

    // The gap this opens: the window is alive when it is hidden and gone by
    // the time the close runs. Every method on it would throw.
    expect(window.done).toEqual(["hide"]);
  });

  it("takes a window that was never opened", () => {
    expect(() => retire(null)).not.toThrow();
  });
});
