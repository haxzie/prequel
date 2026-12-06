/**
 * What the panel's setup turns into when Record is pressed.
 *
 * Two things here are easy to get wrong and invisible until you watch the
 * output: the camera has to be requested by *label* rather than by the id the
 * panel shows, and every window of ours has to be excluded before capture
 * starts. Both are asserted against the request the recorder actually receives.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_PREFERENCES,
  type CaptureMode,
  type QuickViewCapture,
  type RecordingPreferences,
  type ScreenMode,
  type SelectionResult,
  type Target,
  type WorkspaceSection,
} from "../shared/contract.js";
import {
  findTrack,
  MANIFEST_FILE_NAME,
  MANIFEST_VERSION,
  parseManifest,
  trackStart,
} from "../shared/manifest.js";
import { CaptureFlow, matchCamera } from "./capture-flow.js";
import { createFakeRecorder } from "./recorder.fake.js";
import { setRecorder, type CaptureStillRequest, type StartRecordingRequest } from "./recorder.js";
import { RecordingSession } from "./session.js";

const SCRATCH = mkdtempSync(join(tmpdir(), "prequel-flow-"));
process.env["PREQUEL_RECORDINGS_DIR"] = SCRATCH;

afterAll(() => rmSync(SCRATCH, { recursive: true, force: true }));

/** Ids the fake windows report, so assertions can name them. */
const DOCK_WINDOW_ID = 101;
const CAMERA_WINDOW_ID = 202;
const TELEPROMPTER_WINDOW_ID = 303;

vi.mock("electron", () => ({
  screen: {
    getAllDisplays: () => [{ id: 1, label: "Built-in Retina Display" }],
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    getDisplayNearestPoint: () => ({
      id: 1,
      bounds: { x: 0, y: 0, width: 1512, height: 982 },
      scaleFactor: 2,
    }),
  },
  shell: {
    openPath: async () => "",
    showItemInFolder: () => undefined,
    openExternal: async (url: string) => void opened.push(url),
  },
  dialog: {
    showMessageBox: async (options: { message: string }) => {
      shown.push(options.message);
      // "Close". A test that opened System Settings would be a test that
      // changed the machine it ran on.
      return { response: 2 };
    },
  },
  app: { getPath: () => SCRATCH },
}));

vi.mock("./permissions.js", () => ({ relaunchApp: () => undefined }));

/** What the guard put in front of the user, and where it offered to send them. */
const shown: string[] = [];
const opened: string[] = [];

/** How many times the zoom was pinned back to 100%. */
const pinned = { count: 0 };

vi.mock("./windows/base.js", () => ({
  windowId: (window: { id: number }) => window.id,
  pinZoom: () => {
    pinned.count += 1;
  },
}));

function fakeWindow(id: number) {
  return { id, isDestroyed: () => false } as never;
}

interface DockCalls {
  shown: number;
  hidden: number;
  visible: boolean;
}

function makeFlow(
  preferences: Partial<RecordingPreferences> = {},
  /** What the picker resolves with: a chosen target, or null for cancelled. */
  picked: SelectionResult | null = null,
) {
  const dockCalls: DockCalls = { shown: 0, hidden: 0, visible: false };
  /** What the card was asked to show, and how often it was dismissed. */
  const quickView = {
    shown: [] as QuickViewCapture[],
    hidden: 0,
  };
  const workspace = {
    opened: [] as (string | undefined)[],
    sections: [] as WorkspaceSection[],
    /** Recordings the editor was brought back to after an addition. */
    resumed: [] as string[],
    /** How often the library was put away — Record Now's half of the gesture. */
    closed: 0,
  };
  /** How many times the panel opening has asked whether there is a new version. */
  const updateChecks = { count: 0 };
  /** How often the update window was asked to open. */
  const updates = { opened: 0 };
  const welcome = { closed: 0 };
  /** Escape: how often it was taken off the system, and given back. */
  const escape = { grabs: 0, releases: 0, press: null as (() => void) | null };
  /** The pause chord, counted the same way, plus which chord was taken. */
  const pause = {
    grabs: 0,
    releases: 0,
    chord: null as string | null,
    released: [] as string[],
    press: null as (() => void) | null,
  };
  let stored: RecordingPreferences = { ...DEFAULT_PREFERENCES, ...preferences };
  const selection = {
    opened: 0,
    cancelled: 0,
    isOpen: false,
    /** What the last picker was given to offer. */
    offered: [] as Target[],
    /** Whether the last picker was confirming a recording or a screenshot. */
    offers: ["photo", "video"] as readonly CaptureMode[],
    browserWindows: () => [],
    open: async (_mode: ScreenMode, offers: readonly CaptureMode[], targets: Target[] = []) => {
      selection.opened += 1;
      selection.offers = offers;
      selection.offered = targets;
      return picked;
    },
    cancel: () => {
      selection.cancelled += 1;
    },
  };
  const camera = {
    shown: false,
    restored: null as { x: number; y: number } | null,
    moved: null as ((p: { x: number; y: number }) => void) | null,
    prepare: () => fakeWindow(CAMERA_WINDOW_ID),
    // Likewise: the bubble as it is, never opened to be excluded.
    browserWindow: () => fakeWindow(CAMERA_WINDOW_ID),
    restore(position: { x: number; y: number } | null) {
      this.restored = position;
    },
    onMove(listener: (p: { x: number; y: number }) => void) {
      this.moved = listener;
    },
    show() {
      this.shown = true;
    },
    hide() {
      this.shown = false;
    },
  };

  const teleprompter = {
    /** What the flow last said the panel was doing, or null before it said. */
    synced: null as boolean | null,
    started: 0,
    stopped: 0,
    scripts: 0,
    prepare: () => fakeWindow(TELEPROMPTER_WINDOW_ID),
    sync(panelVisible: boolean) {
      this.synced = panelVisible;
    },
    recordingStarted() {
      this.started += 1;
    },
    recordingStopped() {
      this.stopped += 1;
    },
    openScript() {
      this.scripts += 1;
    },
  };

  const flow = new CaptureFlow({
    session: new RecordingSession(),
    teleprompter,
    dock: {
      prepare: () => fakeWindow(DOCK_WINDOW_ID),
      // The panel as it already is, which is what the shape scan reads: it
      // must not build one just to leave it out of a screenshot.
      browserWindow: () => fakeWindow(DOCK_WINDOW_ID),
      openMenu: () => Promise.resolve(null),
      setContentWidth: () => undefined,
      // The drop-ups are native menus popped over the panel, not windows, so
      // there is no third id to keep out of the recording.
      menu: { openKind: null, close: () => undefined },
      // Tracked rather than fixed: whether the devices should be held open is
      // derived from it, so a stub that never changes cannot show the bug.
      get isVisible() {
        return dockCalls.visible;
      },
      show: () => {
        dockCalls.shown += 1;
        dockCalls.visible = true;
      },
      hide: () => {
        dockCalls.hidden += 1;
        dockCalls.visible = false;
      },
      toggle: () => undefined,
      setView: () => undefined,
    } as never,
    camera: camera as never,
    selection: selection as never,
    preferences: {
      path: join(SCRATCH, "preferences.json"),
      get: () => stored,
      update: (patch: Partial<RecordingPreferences>) => (stored = { ...stored, ...patch }),
    } as never,
    onChange: () => undefined,
    workspace: {
      open: (dir?: string) => void workspace.opened.push(dir),
      openSection: (section: WorkspaceSection) => void workspace.sections.push(section),
      resumeEditing: (dir: string) => void workspace.resumed.push(dir),
      // No window in a test, which is the honest answer — `excludedIds` skips a
      // null the way it skips a destroyed one.
      browserWindow: () => null,
      close: () => void (workspace.closed += 1),
    },
    quickView: {
      show: (capture: QuickViewCapture) => void quickView.shown.push(capture),
      hide: () => (quickView.hidden += 1),
      // No window in a test, which `excludedIds` skips the way it skips a
      // destroyed one.
      browserWindow: () => null,
    },
    welcome: { close: () => (welcome.closed += 1) },
    updates: { open: () => (updates.opened += 1) },
    checkForUpdates: () => (updateChecks.count += 1),
    grabEscape: (onEscape) => {
      escape.grabs += 1;
      escape.press = onEscape;
    },
    releaseEscape: () => {
      escape.releases += 1;
      escape.press = null;
    },
    grabPause: (accelerator, onPause) => {
      pause.grabs += 1;
      pause.chord = accelerator;
      pause.press = onPause;
    },
    releasePause: (accelerator) => {
      pause.releases += 1;
      pause.released.push(accelerator);
      pause.press = null;
    },
  });

  return {
    flow,
    camera,
    teleprompter,
    selection,
    workspace,
    quickView,
    welcome,
    dockCalls,
    escape,
    pause,
    updateChecks,
    updates,
    preferences: () => stored,
  };
}

let requests: StartRecordingRequest[] = [];
let shots: CaptureStillRequest[] = [];

beforeEach(() => {
  requests = [];
  shots = [];
  const fake = createFakeRecorder();
  setRecorder({
    ...fake,
    startRecording: async (request) => {
      requests.push(request);
      return fake.startRecording(request);
    },
    captureStill: async (request) => {
      shots.push(request);
      return fake.captureStill(request);
    },
  });
});

afterEach(() => setRecorder(null));

describe("a screen stream that delivers nothing", () => {
  /**
   * The failure this exists for, in the shape it arrived in.
   *
   * ScreenCaptureKit started, reported no error, and sent no frames. Nothing
   * downstream noticed: the dock counted up, the camera wrote 349 MB, and the
   * only complaint came at the stop, from a writer refusing to finish a file it
   * had never been given a frame for. The user recorded four minutes of nothing
   * and was told at the end, by an empty library.
   */
  it("stops the recording and says why", async () => {
    vi.useFakeTimers();
    shown.length = 0;

    let stops = 0;
    const fake = createFakeRecorder();
    setRecorder({
      ...fake,
      // The stream is alive and empty, which is what a stale Screen Recording
      // permission looks like from in here.
      screenFramesSoFar: () => 0,
      stopRecording: async () => {
        stops += 1;
        return fake.stopRecording();
      },
    });

    const { flow } = makeFlow();
    await flow.record();

    // Nothing yet: a first frame is allowed to be slow, and a recording called
    // broken at 400ms would be called broken on every cold display.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(stops).toBe(0);

    await vi.advanceTimersByTimeAsync(1_000);

    expect(stops).toBe(1);
    expect(shown).toHaveLength(1);
    // Named, rather than "something went wrong". The user can act on this one.
    expect(shown[0]).toContain("screen");

    vi.useRealTimers();
  });

  it("leaves a recording that is delivering frames alone", async () => {
    vi.useFakeTimers();
    shown.length = 0;

    let stops = 0;
    const fake = createFakeRecorder();
    setRecorder({
      ...fake,
      stopRecording: async () => {
        stops += 1;
        return fake.stopRecording();
      },
    });

    const { flow } = makeFlow();
    await flow.record();

    await vi.advanceTimersByTimeAsync(10_000);

    expect(stops).toBe(0);
    expect(shown).toHaveLength(0);

    vi.useRealTimers();
  });
});

describe("starting a recording", () => {
  it("resolves the panel's camera label to an AVFoundation device id", async () => {
    // Chromium salts `deviceId` per origin, so it is meaningless natively — and
    // its label carries a USB-id suffix the native name does not have.
    const { flow } = makeFlow({
      cameraId: "a-salted-chromium-hash",
      cameraLabel: "FaceTime HD Camera (05ac:8514)",
    });

    await flow.record();

    expect(requests).toHaveLength(1);
    expect(requests[0]!.camera).toBe("fake-camera-0");
  });

  it("records no camera when the camera is switched off", async () => {
    // The label survives in preferences so the next switch-on remembers the
    // device — but a null id means off, and nothing should be recorded.
    const { flow } = makeFlow({ cameraId: null, cameraLabel: "MacBook Pro Camera" });

    await flow.record();

    expect(requests[0]!.camera).toBeUndefined();
  });

  it("excludes the panel and the camera bubble from the capture", async () => {
    // `setContentProtection` does not work against ScreenCaptureKit, so these
    // ids are the only thing keeping our own UI out of the recording.
    const { flow } = makeFlow({ cameraId: "some-id", cameraLabel: "MacBook Pro Camera" });

    await flow.record();

    expect(requests[0]!.excludedWindowIds).toEqual(
      expect.arrayContaining([DOCK_WINDOW_ID, CAMERA_WINDOW_ID]),
    );
  });

  it("excludes the teleprompter even when it is switched off", async () => {
    // The filter is fixed for the life of the stream, and the island can be
    // switched on mid-take. Off is the default, so this is the common case.
    const { flow } = makeFlow({ teleprompter: false });

    await flow.record();

    expect(requests[0]!.excludedWindowIds).toContain(TELEPROMPTER_WINDOW_ID);
  });

  it("tells the prompter a take has begun, so its script window can get out of the frame", async () => {
    const { flow, teleprompter } = makeFlow();

    await flow.record();
    expect(teleprompter.started).toBe(1);

    await flow.stop();
    expect(teleprompter.stopped).toBe(1);
  });

  it("leaves the camera bubble off until there is somebody to preview to", () => {
    // The flow is built at launch, and a launch that never opens the panel is
    // ordinary: opened at login, or stopped at the welcome flow for a missing
    // permission. The bubble cannot open the device with the panel closed —
    // that is what keeps the camera light off — so putting it on screen left a
    // black circle over everything with no panel to dismiss it from.
    const { flow, camera, dockCalls } = makeFlow({
      cameraId: "some-id",
      cameraLabel: "MacBook Pro Camera",
    });

    expect(dockCalls.visible).toBe(false);
    expect(camera.shown).toBe(false);

    // And it arrives with the panel, which is the whole of what it previews for.
    flow.open();
    expect(camera.shown).toBe(true);
  });

  it("prepares the camera window even when the bubble is hidden", async () => {
    // A window created after capture starts cannot be excluded, and the user
    // can switch the camera on mid-recording.
    const { flow } = makeFlow({ cameraId: null, cameraLabel: null });

    await flow.record();

    expect(requests[0]!.excludedWindowIds).toContain(CAMERA_WINDOW_ID);
  });

  it("stamps a wall-clock start for the manifest", async () => {
    const { flow } = makeFlow();

    await flow.record();

    expect(requests[0]!.startedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});

describe("stopping a recording", () => {
  it("shows the finished recording in the quick view", async () => {
    // The take is on disk and nothing else in the app would ever show it. The
    // card rather than the editor: most captures are sent somewhere rather
    // than edited, and Open in Studio on the card is the way to the editor.
    const { flow, workspace, quickView } = makeFlow();

    await flow.record();
    await flow.stop();

    // The directory the recorder actually wrote to, rather than a path built a
    // second time from the same rule — which would agree even if it drifted.
    expect(quickView.shown.map((capture) => capture.dir)).toEqual([requests[0]!.outputPath]);
    expect(quickView.shown[0]!.still).toBe(false);
    // And no window opened over the screen that was just recorded.
    expect(workspace.opened).toEqual([]);
  });

  it("shows no card for a take added to a recording", async () => {
    // An extend ends in the editor the addition was started from — the card
    // would be a picture of a recording the user is already looking at, and
    // its Add Clip would start a third take into the same project.
    const { flow, workspace, quickView } = makeFlow();

    await flow.record();
    await flow.stop();
    const dir = quickView.shown[0]!.dir;
    quickView.shown.length = 0;

    await flow.extendRecording(dir);
    await flow.record();
    await flow.stop();

    expect(quickView.shown).toEqual([]);
    expect(workspace.resumed).toEqual([dir]);
  });

  it("dismisses the card from the last capture before starting another", async () => {
    // The card is a window over the screen about to be recorded, and it is a
    // picture of the previous take. Excluded from the capture as well, for the
    // frame it is still on its way off screen for.
    const { flow, quickView } = makeFlow();

    await flow.record();
    await flow.stop();
    expect(quickView.shown).toHaveLength(1);

    const before = quickView.hidden;
    await flow.record();

    expect(quickView.hidden).toBeGreaterThan(before);
  });

  it("opens the editor when there is no quick view to show it in", async () => {
    // The fallback, which every build without a card wired takes: a capture
    // that finished with nothing on screen to say so would be a take nobody
    // could find.
    const { flow, workspace } = makeFlow();
    (flow as unknown as { deps: { quickView?: unknown } }).deps.quickView = undefined;

    await flow.record();
    await flow.stop();

    expect(workspace.opened).toEqual([requests[0]!.outputPath]);
  });

  it("leaves behind a session the editor can actually open", async () => {
    // The seam between the two halves of this feature: the recorder writes the
    // manifest and the editor parses it. A shape either side does not agree on
    // would only show up as an editor that refuses to open a real recording.
    const { flow, quickView } = makeFlow({
      cameraId: "some-id",
      cameraLabel: "FaceTime HD Camera",
    });

    await flow.record();
    await flow.stop();

    const manifest = parseManifest(
      readFileSync(join(quickView.shown[0]!.dir, MANIFEST_FILE_NAME), "utf8"),
    );

    expect(manifest.version).toBe(MANIFEST_VERSION);
    expect(manifest.tracks.map((track) => track.kind)).toContain("screen");

    // The screen anchors the clock; the camera opens late and the offset has to
    // survive into the manifest, or nothing can resync the two.
    expect(trackStart(findTrack(manifest, "screen")!)).toBe(0);
    expect(trackStart(findTrack(manifest, "camera")!)).toBeGreaterThan(0);
  });

  it("shows nothing when there was nothing recording", async () => {
    // A stop that recorded nothing leaves no result, and a card pointed at a
    // directory with no manifest in it would only fail when it was used.
    const { flow, workspace, quickView } = makeFlow();

    await flow.stop();

    expect(workspace.opened).toEqual([]);
    expect(quickView.shown).toEqual([]);
  });

  it("still resets the panel when showing the capture throws", async () => {
    // The recording is already safe on disk; a failure to put it on screen
    // must not surface as a failed stop.
    const { flow } = makeFlow();
    (flow as unknown as { deps: { quickView: { show: () => void } } }).deps.quickView.show = () => {
      throw new Error("no manifest");
    };

    await flow.record();

    await expect(flow.stop()).resolves.toBeUndefined();
    expect(flow.state().session.status).toBe("idle");
  });
});

describe("editor windows", () => {
  it("gets the recorder's floating UI out of the way", () => {
    // The panel and the bubble exist to set up a recording; the user is now
    // editing one. A picker left up would cover the editor entirely.
    const { flow, camera, selection, dockCalls } = makeFlow({ cameraId: "some-id" });

    flow.workspaceOpened();

    expect(dockCalls.hidden).toBe(1);
    expect(camera.shown).toBe(false);
    expect(selection.cancelled).toBe(1);
  });

  it("brings the panel back without reopening a picker", () => {
    // Closing the editor should return the user to the panel, not drop a
    // full-screen overlay over the screen they were just looking at.
    const { flow, selection, dockCalls } = makeFlow();

    flow.workspaceClosed(true);

    expect(dockCalls.shown).toBe(1);
    expect(selection.opened).toBe(0);
  });

  it("names the pane every time the library is opened", () => {
    // Including the grid, which used to be the one row that asked for no pane
    // at all — so Open Recordings after Open Screenshots opened the
    // screenshots grid, the window having kept the last pane it was closed on.
    const { flow, workspace } = makeFlow();

    flow.openProjects("screenshots");
    flow.openProjects();

    expect(workspace.sections).toEqual(["screenshots", "projects"]);
  });
});

describe("the camera bubble", () => {
  it("is put back where the user left it", () => {
    const { camera } = makeFlow({ cameraPosition: { x: 900, y: 400 } });
    expect(camera.restored).toEqual({ x: 900, y: 400 });
  });

  it("remembers a new position when it is dragged", () => {
    const { flow, camera } = makeFlow();
    camera.moved?.({ x: 120, y: 640 });
    expect(flow.state().preferences.cameraPosition).toEqual({ x: 120, y: 640 });
  });

  it("follows the chosen device", () => {
    const { flow, camera } = makeFlow({ cameraId: null });
    // With the panel up, which is where the device is chosen from — and the
    // only state in which the bubble can open one. See the test above.
    flow.open();
    expect(camera.shown).toBe(false);

    flow.updatePreferences({ cameraId: "some-id", cameraLabel: "MacBook Pro Camera" });
    expect(camera.shown).toBe(true);

    flow.updatePreferences({ cameraId: null, cameraLabel: null });
    expect(camera.shown).toBe(false);
  });
});

describe("the teleprompter island", () => {
  it("is synced with the panel: shown with it, hidden with it", () => {
    const { flow, teleprompter } = makeFlow();
    expect(teleprompter.synced).toBeNull();

    flow.showDock();
    expect(teleprompter.synced).toBe(true);

    flow.close();
    expect(teleprompter.synced).toBe(false);
  });

  it("is re-synced when a preference changes, with the panel's real state", () => {
    // The island decides for itself whether it should show; the flow only
    // has to say whether the panel is up, and say so truthfully.
    const { flow, teleprompter } = makeFlow();

    flow.updatePreferences({ teleprompter: true });
    expect(teleprompter.synced).toBe(false);

    flow.showDock();
    flow.updatePreferences({ teleprompterSize: "large" });
    expect(teleprompter.synced).toBe(true);
  });
});

describe("matchCamera", () => {
  const CAMERAS = [
    { id: "native-0", name: "FaceTime HD Camera" },
    { id: "native-1", name: "Logitech StreamCam" },
  ];

  it("strips the USB ids Chromium appends to a label", () => {
    // The bug this exists for: the two strings never compare equal, so a
    // straight lookup finds nothing and the camera is silently not recorded.
    expect(matchCamera("FaceTime HD Camera (05ac:8514)", CAMERAS)?.id).toBe("native-0");
    expect(matchCamera("Logitech StreamCam (046d:0893)", CAMERAS)?.id).toBe("native-1");
  });

  it("matches a label that carries no suffix at all", () => {
    expect(matchCamera("FaceTime HD Camera", CAMERAS)?.id).toBe("native-0");
  });

  it("does not mistake one camera for another", () => {
    expect(matchCamera("Some Other Camera (1234:5678)", CAMERAS)).toBeUndefined();
  });

  it("does not treat a shorter native name as a match for a different device", () => {
    // "Logitech" must not swallow "Logitech StreamCam" the wrong way round:
    // the label extends the native name, never the reverse.
    expect(matchCamera("Logitech", CAMERAS)).toBeUndefined();
  });

  it("finds nothing when there are no cameras", () => {
    expect(matchCamera("FaceTime HD Camera (05ac:8514)", [])).toBeUndefined();
  });
});

describe("the zoom is pinned before anything is measured", () => {
  it("pins it before a picker opens", async () => {
    // The picker draws in CSS pixels that are meant to *be* screen points, so a
    // zoom left on one of our own windows decides which pixels get recorded.
    // Chromium persists that zoom in the profile, which is how one stray pinch
    // outlived four reinstalls.
    const { flow } = makeFlow({ mode: "area" }, null);
    pinned.count = 0;

    await flow.chooseMode("area");

    expect(pinned.count).toBeGreaterThan(0);
  });

  it("pins it for a take that never went through a picker", async () => {
    // The command line and the shortcut both reach `record` directly, so it
    // cannot inherit the picker's.
    const { flow } = makeFlow({ mode: "area" }, null);
    pinned.count = 0;

    await flow.record();

    expect(pinned.count).toBeGreaterThan(0);
  });
});

describe("choosing a source", () => {
  const TARGET = {
    kind: "Display" as const,
    id: 1,
    title: "Display",
    appName: "",
    appPath: "",
    bounds: { x: 0, y: 0, width: 100, height: 100 },
    scaleFactor: 2,
  };

  it("opens the picker for the remembered mode as soon as the panel opens", async () => {
    // Launching the app is only ever a prelude to choosing something.
    const { flow, selection } = makeFlow(
      { mode: "window" },
      {
        target: TARGET,
        crop: null,
        label: "A window",
      },
    );

    flow.open();
    await vi.waitFor(() => expect(selection.opened).toBe(1));

    expect(flow.state().activeMode).toBe("window");
    expect(flow.state().selection?.label).toBe("A window");
  });

  it("clears the active mode when the picker is cancelled", async () => {
    // Escape means nothing was chosen, so nothing should look chosen — the next
    // attempt has to be asked for.
    const { flow } = makeFlow({ mode: "area" }, null);

    await flow.chooseMode("area");

    expect(flow.state().activeMode).toBeNull();
    expect(flow.state().selection).toBeNull();
  });

  it("keeps the mode active once a source is chosen", async () => {
    const { flow } = makeFlow(
      { mode: "screen" },
      {
        target: TARGET,
        crop: null,
        label: "Entire screen",
      },
    );

    await flow.chooseMode("screen");

    expect(flow.state().activeMode).toBe("screen");
    expect(flow.state().selection?.label).toBe("Entire screen");
  });

  it("still remembers the mode for next time after a cancel", async () => {
    // The highlight goes; the preference does not, or reopening the app would
    // have nothing to go straight to.
    const { flow, preferences } = makeFlow({ mode: "screen" }, null);

    await flow.chooseMode("window");

    expect(flow.state().activeMode).toBeNull();
    expect(preferences().mode).toBe("window");
  });

  it("cancels the picker when the panel is dismissed", async () => {
    // An overlay covering the screen with no panel to drive it is a trap.
    const { flow, selection } = makeFlow();

    flow.close();

    expect(selection.cancelled).toBe(1);
  });

  describe("holding the camera and microphone", () => {
    // Hiding a window does not unmount its renderer, so the bubble goes on
    // holding the camera — and the menu-bar light stays on — until something
    // tells it not to. This flag is that something.

    it("lets the devices go when the panel is dismissed", () => {
      const { flow } = makeFlow();

      flow.showDock();
      expect(flow.state().devicesLive).toBe(true);

      flow.close();
      expect(flow.state().devicesLive).toBe(false);
    });

    it("lets them go when an editor takes over", () => {
      const { flow } = makeFlow();
      flow.showDock();

      flow.workspaceOpened();

      expect(flow.state().devicesLive).toBe(false);
    });

    it("takes them back when the editor closes", () => {
      const { flow } = makeFlow();
      flow.workspaceOpened();

      flow.workspaceClosed(true);

      expect(flow.state().devicesLive).toBe(true);
    });
  });
});

describe("the welcome flow", () => {
  it("remembers it was finished, closes the window, and shows the panel", () => {
    const { flow, welcome, dockCalls, preferences } = makeFlow({ welcomed: false });

    flow.finishWelcome();

    expect(preferences().welcomed).toBe(true);
    expect(welcome.closed).toBe(1);
    expect(dockCalls.shown).toBe(1);
  });

  it("records it as finished even when a permission was refused", () => {
    // The flag answers "has this been seen", nothing more. Whether the app can
    // actually record is asked of macOS on every launch, and the window opens
    // again on its own for as long as the answer is no — so writing this only
    // on success would mean two records of the same thing, and one of them
    // eventually wrong.
    const { flow, preferences } = makeFlow({ welcomed: false });

    flow.finishWelcome();

    expect(preferences().welcomed).toBe(true);
  });
});

/**
 * Asking for a new version when the panel opens.
 *
 * The throttle lives in `main/update.ts`; what is asserted here is the other
 * half — *when* the flow asks at all. Both failure modes are invisible: asking
 * on every call makes a request per press of a button that is pressed a lot,
 * and asking on none of them makes an instance that has been running for a
 * fortnight never hear about a release.
 */
describe("the update check behind the panel", () => {
  it("asks when the panel goes up", () => {
    const { flow, updateChecks } = makeFlow();

    flow.showDock();

    expect(updateChecks.count).toBe(1);
  });

  it("does not ask again for a panel that is already up", () => {
    // `showDock` is also how the panel is brought back to the front, and it is
    // called on every return from an editor.
    const { flow, updateChecks } = makeFlow();

    flow.showDock();
    flow.showDock();
    flow.showDock();

    expect(updateChecks.count).toBe(1);
  });

  it("asks again after the panel has been dismissed and reopened", () => {
    const { flow, updateChecks } = makeFlow();

    flow.showDock();
    flow.close();
    flow.showDock();

    expect(updateChecks.count).toBe(2);
  });

  it("closes the picker on the way to the update window", () => {
    // The overlays sit at `screen-saver` level, so the window would open
    // underneath one: unreachable, over a panel still claiming a source.
    const { flow, selection, updates } = makeFlow();

    flow.openUpdate();

    expect(selection.cancelled).toBe(1);
    expect(updates.opened).toBe(1);
  });

  it("stays quiet while a recording is running", async () => {
    // The panel comes back mid-take — a start that failed, an editor closing —
    // and somebody who is recording is the last person with a use for this.
    const { flow, updateChecks } = makeFlow();

    await flow.record();
    updateChecks.count = 0;

    flow.showDock();

    expect(updateChecks.count).toBe(0);
  });
});

describe("adding a recording to a project", () => {
  /**
   * Runs a take of a known length.
   *
   * The fake recorder measures duration off the wall clock, and a start and stop
   * in the same tick is a take of zero nanoseconds — which the merge refuses,
   * correctly: a seam with no footage on the other side of it is not an addition.
   */
  async function recordFor(flow: CaptureFlow, ms = 3000): Promise<void> {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      await flow.record();
      vi.setSystemTime(Date.now() + ms);
      await flow.stop();
    } finally {
      vi.useRealTimers();
    }
  }

  /** A finished recording, and the flow that made it. */
  async function recorded() {
    const made = makeFlow();
    await recordFor(made.flow);

    const dir = made.quickView.shown[0]!.dir;
    // Cleared so the extend's own effects are the only ones asserted on.
    made.quickView.shown.length = 0;
    made.workspace.opened.length = 0;
    requests.length = 0;

    return { ...made, dir };
  }

  it("records into a subdirectory of the recording rather than a fresh one", async () => {
    const { flow, dir } = await recorded();

    await flow.extendRecording(dir);
    await flow.record();

    // Inside the recording being extended, in a numbered subdirectory, which is
    // what lets the take be captured exactly as a whole recording is — fixed
    // names, its own manifest — one level down. The number itself is whichever
    // was free; asserting a particular one would only pin `newTakePath`.
    expect(dirname(requests[0]!.outputPath)).toBe(dir);
    expect(basename(requests[0]!.outputPath)).toMatch(/^\d+$/);
  });

  it("keeps the editor window out of the footage", async () => {
    // The window stays open during an extend rather than hiding, so it has to be
    // excluded — otherwise the editor is in the recording of itself.
    const { flow, dir } = await recorded();
    // Shaped for the `windowId` mock above, which reads the id off the window.
    const window = { id: 4242, isDestroyed: () => false };
    (
      flow as unknown as { deps: { workspace: { browserWindow: () => unknown } } }
    ).deps.workspace.browserWindow = () => window;

    await flow.extendRecording(dir);
    await flow.record();

    expect(requests[0]!.excludedWindowIds).toContain(4242);
  });

  it("does not offer the editor window as something to record", async () => {
    // It is the front-most ordinary window while the picker is up — the button
    // that opened the picker is in it — and the picker takes the first window
    // under the cursor. Offered, it covers the window being added to and the
    // press reads as ignored.
    const { flow, selection, dir } = await recorded();
    // The id the fake recorder lists for the VS Code window, so the editor is
    // something the picker would otherwise have shown.
    const window = { id: 1001, isDestroyed: () => false };
    (
      flow as unknown as { deps: { workspace: { browserWindow: () => unknown } } }
    ).deps.workspace.browserWindow = () => window;

    await flow.extendRecording(dir);
    await vi.waitFor(() => expect(selection.opened).toBe(1));

    expect(selection.offered.map((target) => target.id)).not.toContain(1001);
    // Everything else still is: this removes one window, not Prequel.
    expect(selection.offered.map((target) => target.id)).toContain(1002);
  });

  it("offers it again once the addition is over", async () => {
    // Recording Prequel's own window is a real thing to want. It is only
    // withheld while that window is the one in the way.
    const { flow, selection, dir } = await recorded();
    const window = { id: 1001, isDestroyed: () => false };
    (
      flow as unknown as { deps: { workspace: { browserWindow: () => unknown } } }
    ).deps.workspace.browserWindow = () => window;

    await flow.extendRecording(dir);
    flow.close();
    await flow.chooseMode("window");

    expect(selection.offered.map((target) => target.id)).toContain(1001);
  });

  it("merges the take and returns to the editor rather than opening one on it", async () => {
    const { flow, workspace, dir } = await recorded();

    await flow.extendRecording(dir);
    await recordFor(flow);

    // Never `open`, which would land on the take's own directory and show the
    // addition as a recording in its own right.
    expect(workspace.opened).toEqual([]);
    expect(workspace.resumed).toEqual([dir]);

    const manifest = parseManifest(readFileSync(join(dir, MANIFEST_FILE_NAME), "utf8"));
    expect(manifest.takes).toHaveLength(2);

    // The addition's file is named through its own take directory, and the take
    // table says where that take sits on the clock.
    const take = manifest.takes[1]!;
    expect(manifest.tracks[0]!.segments.map((segment) => segment.file_name)).toEqual([
      "screen.mp4",
      `${take.dir!}/screen.mp4`,
    ]);
    expect(take.start).toBe(manifest.tracks[0]!.segments[0]!.end);
  });

  it("discards only the addition, leaving the recording as it was", async () => {
    const { flow, workspace, dir } = await recorded();
    const before = readFileSync(join(dir, MANIFEST_FILE_NAME), "utf8");

    await flow.extendRecording(dir);
    await flow.record();
    const takeDir = requests[0]!.outputPath;
    await flow.discard();

    // Byte-identical: the base recording has had nothing written to it, because
    // the merge is the first write and it never ran.
    expect(readFileSync(join(dir, MANIFEST_FILE_NAME), "utf8")).toBe(before);
    expect(existsSync(takeDir)).toBe(false);
    // And back where they came from — somebody who discarded an addition is
    // still in the middle of editing the recording they were adding it to.
    expect(workspace.resumed).toEqual([dir]);
  });

  it("returns to the editor when the panel is dismissed before anything is recorded", async () => {
    const { flow, workspace, dir } = await recorded();

    await flow.extendRecording(dir);
    flow.close();

    expect(workspace.resumed).toEqual([dir]);
    // And it is clear, so the next Add Recording is not refused.
    expect(flow.state().extending).toBeNull();
  });

  it("refuses a second addition while one is in flight", async () => {
    // Two extends would merge two takes onto one seam.
    const { flow, workspace, dir } = await recorded();

    await flow.extendRecording(dir);
    await flow.extendRecording(dir);
    await recordFor(flow);

    expect(requests).toHaveLength(1);
    expect(workspace.resumed).toEqual([dir]);
  });

  it("says nothing of an addition when there is none", async () => {
    // This is what makes the panel's copy and its dismiss read differently and
    // what puts a clip count where the capture switch is, so it must be null
    // for an ordinary take.
    const { flow } = makeFlow();
    expect(flow.state().extending).toBeNull();
  });

  it("counts the clips the recording already has, for the panel to show", async () => {
    // What is on disk, not what this take will make it: the addition can be
    // discarded, and a badge that counted ahead would have been wrong for as
    // long as the panel was up.
    const { flow, dir } = await recorded();

    await flow.extendRecording(dir);

    expect(flow.state().extending).toEqual({ takes: 1 });
  });

  it("puts the panel back on video, so an addition cannot be a screenshot", async () => {
    // A still is a session of its own and `shoot` knows nothing about an
    // extend: a panel left on Photo by the last capture would take a shot,
    // open a card on it, and leave the addition in flight for the next stop to
    // merge something unrelated into this recording.
    const { flow, preferences, dir } = await recorded();

    flow.setCaptureMode("photo");
    await flow.extendRecording(dir);

    expect(preferences().captureMode).toBe("video");
  });
});

/**
 * The way in from the command line.
 *
 * `recordTarget` is the only path to `record` that does not go through a
 * picker — there is nobody at the screen to click a window — and `stop`'s
 * `open` is what keeps an editor window from appearing over the demo an agent
 * is in the middle of. Both are asserted against the request the recorder
 * actually receives, like everything else here.
 */
describe("recording a target chosen from outside the app", () => {
  const WINDOW: Target = {
    kind: "Window",
    id: 4221,
    title: "Prequel — the cinematic screen recorder",
    appName: "Safari",
    appPath: "/Applications/Safari.app",
    bounds: { x: 20, y: 40, width: 1200, height: 800 },
    scaleFactor: 2,
  };

  it("captures the target it was handed, with no picker opened", async () => {
    const { flow, selection } = makeFlow();

    await flow.recordTarget({ mode: "window", target: WINDOW, crop: null, label: "Safari" });

    expect(selection.opened).toBe(0);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ targetKind: "Window", targetId: 4221 });
  });

  it("carries a crop through for an area", async () => {
    const { flow } = makeFlow();
    const crop = { x: 10, y: 20, width: 640, height: 480 };

    await flow.recordTarget({ mode: "area", target: WINDOW, crop, label: "Area" });

    expect(requests[0]?.crop).toEqual(crop);
  });

  it("records at the panel's rate unless one was asked for", async () => {
    // 60 is `RecordingSession.start`'s fallback and the rate the panel has
    // always recorded at. The command line overriding it must not become a
    // second default that only agents get.
    const { flow } = makeFlow();
    await flow.recordTarget({ mode: "window", target: WINDOW, crop: null, label: "" });
    expect(requests[0]?.fps).toBe(60);
    // Stopped before the next one: the recorder is a process-wide singleton,
    // so a second take started over the first is refused by the addon rather
    // than by anything here.
    await flow.stop({ open: false });

    const second = makeFlow();
    await second.flow.recordTarget(
      { mode: "window", target: WINDOW, crop: null, label: "" },
      { fps: 30 },
    );
    expect(requests[1]?.fps).toBe(30);
  });

  it("records the Mac's audio unless a take says not to", async () => {
    // There is no setting for this any more, and that is the point. The one
    // that existed gated capture: with it off no `system.m4a` was written, so
    // the editor's System audio section had no track to show and never
    // appeared — a take recorded without it could not be given it back, and
    // that switch was the only one most people ever found. Muting belongs to
    // the editor, which does it per take and reversibly.
    const { flow } = makeFlow();
    await flow.recordTarget({ mode: "window", target: WINDOW, crop: null, label: "" });
    expect(requests[0]?.systemAudio).toBe(true);
    await flow.stop({ open: false });

    // `prequel record --no-system-audio`, which travels with the take rather
    // than being remembered.
    const second = makeFlow();
    await second.flow.recordTarget(
      { mode: "window", target: WINDOW, crop: null, label: "" },
      { systemAudio: false },
    );
    expect(requests[1]?.systemAudio).toBe(false);
  });

  it("tells the panel what is being captured", async () => {
    // The panel may well be on screen while an agent records. Left unset it
    // would describe the last thing a person picked.
    const { flow } = makeFlow();
    await flow.recordTarget({ mode: "area", target: WINDOW, crop: null, label: "Area" });
    expect(flow.state().activeMode).toBe("area");
  });

  it("refuses while a take is already running", async () => {
    // Rejected rather than ignored: a command that returns successfully having
    // recorded nothing is indistinguishable from one that worked.
    const { flow } = makeFlow();
    await flow.recordTarget({ mode: "window", target: WINDOW, crop: null, label: "" });

    await expect(
      flow.recordTarget({ mode: "window", target: WINDOW, crop: null, label: "" }),
    ).rejects.toThrow(/BUSY/);
    expect(requests).toHaveLength(1);
  });

  it("keeps the panel and the bubble off the screen when asked", async () => {
    // A take nobody is standing over. The pill and the camera bubble are
    // Prequel's own furniture over the screen being captured, and they are
    // excluded from the video — so the only person they could reach is the one
    // who did not ask for them.
    const { flow, dockCalls, camera } = makeFlow({ cameraId: "cam-1", cameraLabel: "FaceTime" });
    const shownBefore = dockCalls.shown;

    await flow.recordTarget(
      { mode: "window", target: WINDOW, crop: null, label: "" },
      { quiet: true },
    );

    expect(dockCalls.shown).toBe(shownBefore);
    expect(dockCalls.visible).toBe(false);
    expect(camera.shown).toBe(false);
  });

  it("shows the panel for an ordinary take", async () => {
    // The default, and the button's behaviour: a person who pressed Record has
    // to be able to see the take running and stop it from where they are.
    const { flow, dockCalls } = makeFlow();

    await flow.recordTarget({ mode: "window", target: WINDOW, crop: null, label: "" });

    expect(dockCalls.visible).toBe(true);
  });

  it("puts the panel back for the take after a quiet one", async () => {
    // The flag belongs to the take, not to the flow. Left set, every recording
    // after an agent's would be invisible to the person making it.
    const { flow, dockCalls } = makeFlow();

    await flow.recordTarget(
      { mode: "window", target: WINDOW, crop: null, label: "" },
      { quiet: true },
    );
    await flow.stop({ open: false });
    await flow.recordTarget({ mode: "window", target: WINDOW, crop: null, label: "" });

    expect(dockCalls.visible).toBe(true);
  });

  it("opens no editor when the stop asked for none", async () => {
    const { flow, workspace } = makeFlow();
    await flow.recordTarget({ mode: "window", target: WINDOW, crop: null, label: "" });
    await flow.stop({ open: false });

    expect(workspace.opened).toEqual([]);
  });

  it("still shows the capture for a stop that did not say", async () => {
    // The default is the button's behaviour, which must not change because the
    // command line wanted something else.
    const { flow, quickView } = makeFlow();
    await flow.recordTarget({ mode: "window", target: WINDOW, crop: null, label: "" });
    await flow.stop();

    expect(quickView.shown).toHaveLength(1);
  });
});

/** A picker that was confirmed on a whole display. */
const CONFIRMED: SelectionResult = {
  target: {
    kind: "Display",
    id: 1,
    title: "Display 200×200",
    appName: "",
    appPath: "",
    bounds: { x: 0, y: 0, width: 100, height: 100 },
    scaleFactor: 2,
  },
  crop: null,
  label: "Entire screen",
};

/**
 * Recording and taking a screenshot are one flow with a switch on it.
 *
 * The switch is the panel's state and not the button's, which is the whole
 * point of these: every entry — the picker's card, the renderer's Record call,
 * the global chord — asks the panel what capturing means rather than carrying
 * its own answer. A second answer anywhere is a panel showing a camera icon
 * that records a take.
 */
describe("recording or a screenshot", () => {
  it("shoots rather than records when the picker confirms", async () => {
    const { flow, quickView } = makeFlow({ captureMode: "photo" }, { ...CONFIRMED, start: true });

    await flow.chooseMode("screen");

    expect(shots).toHaveLength(1);
    // And nothing was recorded. This is the failure the whole switch exists to
    // avoid: a confirm that starts a take from a panel set up for a still.
    expect(requests).toHaveLength(0);
    // The shot is on disk and nothing else in the app would ever show it, and
    // the card knows it is a still: no Add Clip, and Copy straight away.
    expect(quickView.shown).toHaveLength(1);
    expect(quickView.shown[0]!.still).toBe(true);
  });

  it("records when the last capture was a recording", async () => {
    const { flow } = makeFlow({ captureMode: "video" }, { ...CONFIRMED, start: true });

    await flow.chooseMode("screen");

    expect(requests).toHaveLength(1);
    expect(shots).toHaveLength(0);
  });

  it("offers both to a picker opened from the panel", async () => {
    // The question the panel's switch used to ask is asked on the card now, so
    // the picker has to carry both answers — see `SelectionSetup.offers`.
    const { flow, selection } = makeFlow({ captureMode: "photo" });

    await flow.chooseMode("window");

    expect(selection.offers).toEqual(["photo", "video"]);
  });

  it("shoots where the card asked for a shot, whatever the panel last did", async () => {
    // The press is the answer now. A preference left on video by the last take
    // used to decide this, which would record where a screenshot was asked for.
    const { flow, quickView } = makeFlow(
      { captureMode: "video" },
      { ...CONFIRMED, start: true, capture: "photo" },
    );

    await flow.chooseMode("screen");

    expect(shots).toHaveLength(1);
    expect(requests).toHaveLength(0);
    expect(quickView.shown[0]!.still).toBe(true);
  });

  it("records where the card asked for a recording, whatever the panel last did", async () => {
    const { flow, preferences } = makeFlow(
      { captureMode: "photo" },
      { ...CONFIRMED, start: true, capture: "video" },
    );

    await flow.chooseMode("screen");

    expect(requests).toHaveLength(1);
    expect(shots).toHaveLength(0);
    // And remembered, which is what brings the camera and the microphone back
    // to a panel that a screenshot had taken them off.
    expect(preferences().captureMode).toBe("video");
  });

  it("keeps our own windows out of the shot", async () => {
    // The panel is on screen over the very display being captured, and
    // exclusion by window id is the only mechanism that works — see
    // `RecordOptions::excluded_windows`.
    const { flow } = makeFlow(
      { captureMode: "photo", cameraId: "cam-1" },
      { ...CONFIRMED, start: true },
    );

    await flow.chooseMode("screen");

    expect(shots[0]!.excludedWindowIds).toContain(DOCK_WINDOW_ID);
    expect(shots[0]!.excludedWindowIds).toContain(CAMERA_WINDOW_ID);
  });

  it("leaves the arrow out of the picture", async () => {
    // The opposite default from a recording: a recording is of something
    // happening and the arrow is what is doing it, where a still is of
    // something on screen and a parked arrow is in the way of it.
    const { flow } = makeFlow({ captureMode: "photo" }, { ...CONFIRMED, start: true });

    await flow.chooseMode("screen");

    expect(shots[0]!.showCursor).toBe(false);
  });

  it("keeps the bubble up until the shot itself, and forgets no camera", async () => {
    // The bubble used to come off the moment the panel was switched to Photo.
    // There is no switch: nothing knows a still is coming until the card is
    // pressed, so the preview stays up while the picker is — and `shoot` is
    // what takes it away, one frame before it fires.
    const { flow, camera, preferences } = makeFlow(
      { cameraId: "cam-1", cameraLabel: "FaceTime" },
      { ...CONFIRMED, start: true, capture: "photo" },
    );
    flow.open();
    expect(camera.shown).toBe(true);

    await flow.chooseMode("screen");

    expect(shots).toHaveLength(1);
    expect(camera.shown).toBe(false);
    // The choice itself is untouched: the next recording finds it as it was.
    expect(preferences().cameraId).toBe("cam-1");
  });

  it("leaves an overlay that is up alone", () => {
    // Nothing reaches this with a picker on screen any more — the card is what
    // asks, and it has closed by the time the answer is written. A reopen here
    // would throw away the selection that was just confirmed.
    const { flow, selection } = makeFlow();
    selection.isOpen = true;

    flow.setCaptureMode("photo");

    expect(selection.opened).toBe(0);
  });
});

describe("the pause chord", () => {
  it("is held for the length of a take and no longer", async () => {
    const { flow, pause } = makeFlow();

    // The bug as reported: Prequel in the menu bar, nothing recording, and
    // the pause chord gone from every other app on the machine.
    flow.showDock();
    expect(pause.grabs).toBe(0);

    await flow.record();
    expect(pause.grabs).toBe(1);

    // A pause does not give it back — resuming is the other half of what the
    // chord does, and letting go here would make the key work exactly once.
    pause.press?.();
    await new Promise((resolve) => setImmediate(resolve));
    expect(pause.releases).toBe(0);

    await flow.stop();
    expect(pause.releases).toBe(1);
    expect(pause.released).toEqual([DEFAULT_PREFERENCES.pauseShortcut]);
  });

  it("is the chord that is stored, and swaps when that changes mid-take", async () => {
    const { flow, pause } = makeFlow();

    await flow.record();
    expect(pause.chord).toBe(DEFAULT_PREFERENCES.pauseShortcut);

    // Rebinding while a take runs: `updatePreferences` ends in the same emit
    // every other change does, so the registration follows with nothing else
    // to arrange — and the chord given back is the one that was taken.
    flow.updatePreferences({ pauseShortcut: "Ctrl+Alt+P" });

    expect(pause.released).toEqual([DEFAULT_PREFERENCES.pauseShortcut]);
    expect(pause.chord).toBe("Ctrl+Alt+P");
    expect(pause.grabs).toBe(2);
  });
});

describe("Escape, while the panel is up", () => {
  it("is held for as long as the panel is, and no longer", () => {
    const { flow, escape } = makeFlow();

    // Nothing on screen, nothing taken: Escape held with no panel up is Escape
    // taken off every other app with nothing to explain it.
    expect(escape.grabs).toBe(0);

    flow.showDock();
    expect(escape.grabs).toBe(1);

    flow.close();
    expect(escape.releases).toBe(1);
  });

  it("cancels the picker first", async () => {
    const { flow, selection, escape, dockCalls } = makeFlow();
    flow.showDock();
    selection.isOpen = true;

    escape.press?.();

    expect(selection.cancelled).toBe(1);
    // The panel stays. One press, one step back.
    expect(dockCalls.visible).toBe(true);
  });

  it("then unchooses the source, leaving the panel up", async () => {
    const { flow, escape, dockCalls } = makeFlow(
      {},
      {
        target: { kind: "Display", id: 1, title: "Built-in" } as never,
        crop: null,
        label: "Built-in",
      },
    );
    flow.showDock();
    await flow.chooseMode("screen");
    expect(flow.state().selection).not.toBeNull();

    escape.press?.();

    // Unchosen rather than dismissed: a camera, a microphone and a mode are all
    // still set up, and only the target has been taken back.
    expect(flow.state().selection).toBeNull();
    expect(flow.state().activeMode).toBeNull();
    expect(dockCalls.visible).toBe(true);
  });

  it("and then dismisses the panel", async () => {
    const { flow, escape, dockCalls } = makeFlow();
    flow.showDock();

    escape.press?.();

    expect(dockCalls.visible).toBe(false);
  });
});
