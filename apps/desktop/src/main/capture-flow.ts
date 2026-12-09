/**
 * The setup-then-record flow behind the bottom panel.
 *
 * Sequencing matters in a way that is easy to get wrong: every window of ours
 * that will be on screen during the recording must exist *before* capture
 * starts, because its `CGWindowID` is what keeps it out of the frame. A window
 * created afterwards will be recorded.
 */
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { dialog, screen, shell, type BrowserWindow } from "electron";

import type {
  CaptureMode,
  DockMenu,
  DockMenuPick,
  DockState,
  DockView,
  PendingSelection,
  QuickViewCapture,
  RecordingPreferences,
  ScreenMode,
  Target,
  WorkspaceSection,
} from "../shared/contract.js";
import { withoutDeviceIds } from "../shared/contract.js";
import { iconsFor } from "./app-icons.js";
import { track } from "./analytics.js";
import { log } from "./log.js";
import type { Preferences } from "./preferences.js";
import type { NativeCamera } from "./recorder.js";
import { getRecorder } from "./recorder.js";
import { reportError } from "./errors.js";
import { relaunchApp } from "./permissions.js";
import type { Manifest } from "../shared/manifest.js";
import { MANIFEST_FILE_NAME, parseManifest } from "../shared/manifest.js";
import { deleteRecording, newTakePath } from "./session.js";
import { takeScreenshot } from "./screenshot.js";
import { mergeTake } from "./session-merge.js";
import type { RecordingSession } from "./session.js";
import { pinZoom, windowId } from "./windows/base.js";
import type { CameraWindow } from "./windows/camera.js";
import type { DockWindow } from "./windows/dock.js";
import { screenTargetFor, SelectionOverlay } from "./windows/selection.js";

/**
 * How often the window picker re-reads what is on screen.
 *
 * The list it opens with is a snapshot, and it is stale as soon as anything
 * moves — a window brought forward keeps its old place in the stack until the
 * picker is reopened. Listing costs ~20 ms, so this is comfortably cheap
 * enough to run while the overlay is up, and slow enough not to churn.
 */
const WINDOW_REFRESH_MS = 700;

/**
 * How often the area picker looks at the screen again.
 *
 * For the same reason the window list refreshes, and it took longer to see:
 * the shapes are a photograph of the screen taken when the picker opened, and
 * a screen does not hold still. A chat view appending a line, a page finishing
 * its layout, a video playing, anything animating — and every rectangle still
 * describes where that content *was*. The geometry is perfect and it is in the
 * wrong place, which reads as a coordinate bug and is not one.
 *
 * Slower than the window list because a scan costs ~150 ms against that one's
 * ~20 ms: fast enough to keep up with a scrolling view, slow enough to leave
 * the machine alone while somebody decides what to record.
 */
const SHAPE_REFRESH_MS = 900;

/**
 * Finds the AVFoundation camera behind a label the panel picked up from
 * `navigator.mediaDevices`.
 *
 * Exported for tests: this is the join between two device namespaces that do
 * not agree, and getting it wrong means the camera is silently absent.
 */
export function matchCamera(label: string, cameras: NativeCamera[]): NativeCamera | undefined {
  const stripped = withoutDeviceIds(label);
  return (
    cameras.find((camera) => camera.name === label) ??
    cameras.find((camera) => camera.name === stripped) ??
    // Last resort: some names differ by more than the suffix, but Chromium
    // always builds its label by extending the native one.
    cameras.find((camera) => stripped.startsWith(camera.name))
  );
}

/**
 * App icons for a set of window targets, keyed by `CGWindowID`.
 *
 * Goes via each window's owning bundle rather than `desktopCapturer`, whose
 * `appIcon` is 32×32 and looks it at any size worth drawing.
 */
async function windowIcons(targets: Target[]): Promise<Map<number, string>> {
  const windows = targets.filter((target) => target.kind === "Window" && target.appPath);
  const byBundle = await iconsFor(windows.map((target) => target.appPath));

  const icons = new Map<number, string>();
  for (const target of windows) {
    const icon = byBundle.get(target.appPath);
    if (icon) icons.set(target.id, icon);
  }
  return icons;
}

/**
 * The prompter, as the flow needs it.
 *
 * A structural type rather than the `Teleprompter` class, so the flow — and
 * its tests, which mock `electron` down to four names — never import the
 * controller and everything it drags in.
 */
export interface TeleprompterDeps {
  /** Creates the island without showing it, so its id exists to be excluded. */
  prepare: () => BrowserWindow;
  /** Shows or hides the island to match the panel and the preference. */
  sync: (panelVisible: boolean) => void;
  recordingStarted: () => void;
  recordingStopped: () => void;
  openScript: () => void;
}

export interface CaptureFlowOptions {
  session: RecordingSession;
  dock: DockWindow;
  camera: CameraWindow;
  teleprompter: TeleprompterDeps;
  selection: SelectionOverlay;
  preferences: Preferences;
  onChange: (state: DockState) => void;
  /**
   * The app window: the Projects grid, and the editor.
   *
   * Called with a directory to land on that recording, without one to land on
   * the grid. Injected rather than imported so the flow stays testable without
   * Electron, and so a failure to open the window cannot take the stop path
   * down with it.
   */
  workspace?: {
    open: (dir?: string) => void;
    openSection: (section: WorkspaceSection) => void;
    /**
     * Brings the editor back to the recording it was already on, and tells it to
     * read the recording again.
     *
     * Not `open`: the route does not change across an extend — it is the same
     * recording — so navigating to it would remount nothing and the editor would
     * go on showing a manifest one take out of date.
     */
    resumeEditing: (dir: string) => void;
    /** The window itself, for the capture's exclusion list. */
    browserWindow: () => BrowserWindow | null;
    /** Puts it away, for Record Now — see `recordNow`. */
    close: () => void;
  };
  /**
   * The card a finished capture lands in.
   *
   * Injected like the workspace and optional for the same reason: nothing
   * about capture depends on it existing, and without one a finished take goes
   * straight to the editor the way it always did.
   */
  quickView?: {
    show: (capture: QuickViewCapture) => void;
    hide: () => void;
    /** The window itself, for the capture's exclusion list. */
    browserWindow: () => BrowserWindow | null;
  };
  /**
   * The welcome window, for closing it once the flow is finished.
   *
   * Injected for the same reasons as `workspace`, and optional for the same
   * reason: nothing about capture depends on it existing.
   */
  welcome?: { close: () => void };
  /**
   * The update window, for the tray to reach through the flow.
   *
   * Injected for the same reasons as the two above, and optional for the same
   * reason: nothing about capture depends on it existing.
   */
  updates?: { open: () => void };
  /**
   * Looks for a newer version, if nothing has looked recently.
   *
   * Called when the panel opens, which for a menu-bar app is the only regular
   * moment there is: the launch check is the only other one, and an instance
   * running since a fortnight ago has asked exactly once. Injected rather than
   * imported so the flow stays testable without Electron, like everything else
   * here — `main/update.ts` owns both the throttle and the decision to stay
   * quiet about what it finds.
   */
  checkForUpdates?: () => void;
  /**
   * Takes Escape off the system, and gives it back.
   *
   * Held for exactly as long as the panel is up and nothing is recording — see
   * `syncEscape`. Globally, because the panel is a non-activating panel and
   * never has the keyboard: a key it cannot hear is a key it cannot act on, and
   * every other surface that could hear it instead would need a handler saying
   * what the panel meant.
   *
   * Injected rather than imported so the flow stays testable without Electron,
   * like everything else here.
   */
  grabEscape?: (onEscape: () => void) => void;
  releaseEscape?: () => void;

  /**
   * Takes the pause chord, and gives it back.
   *
   * Held for exactly as long as a take is running — see `syncPause`. It was
   * held from launch to quit, which took ⇧⌘P off every other app for as long
   * as Prequel was in the menu bar: the command palette in three editors and a
   * private window in Firefox, broken by a recorder that was not recording.
   *
   * Injected rather than imported for the same reason as Escape above.
   */
  grabPause?: (accelerator: string, onPause: () => void) => void;
  releasePause?: (accelerator: string) => void;
}

/**
 * What a single take may override, without it becoming a setting.
 *
 * The camera and the microphone are not here on purpose: they are written to
 * `RecordingPreferences` by whoever asks for them, so the panel on screen agrees
 * with what is being recorded and there is one answer to "is the camera on". A
 * frame rate is not shown anywhere and is nobody's remembered choice, so it
 * travels with the take instead.
 */
export interface CaptureOptions {
  fps?: number;
  /**
   * Record the Mac's own audio. On unless this says otherwise.
   *
   * A take override rather than a setting, which is the opposite of the camera
   * above, because there is nothing on the panel for it to disagree with. There
   * used to be a setting, and it gated *capture*: switched off there was no
   * `system.m4a`, so the editor's own System audio section — the one that mutes
   * a take and sets its volume — had no track to show and never appeared. One
   * recording made without it could not be given it back, and the switch that
   * did that was the only one most people ever found.
   */
  systemAudio?: boolean;
  /**
   * Keep the recorder's own windows off the screen for this take.
   *
   * For a recording nobody is watching being made. An agent records a demo of
   * somebody's app, and the floating pill and the camera bubble are two pieces
   * of Prequel's furniture laid over the screen it is capturing — excluded from
   * the video, which is exactly what makes them pointless here: the only person
   * who could read them is the one who did not ask for them.
   *
   * The tray still shows the take and still stops it, so a recording started
   * this way is never one a person cannot see or end.
   */
  quiet?: boolean;
}

/**
 * How often to ask whether a frame has arrived yet.
 *
 * Cheap: a `try_lock` and a counter read. The cost of asking often is nothing,
 * and the cost of asking rarely is a longer wait before a broken recording is
 * caught.
 */
const FRAME_CHECK_MS = 400;

/**
 * How many empty answers in a row mean the stream is not going to deliver.
 *
 * Four checks, so about 1.6 seconds. Long enough that a slow first frame on a
 * cold display is not called a failure, short enough that nobody has said
 * anything they will have to say again.
 */
const CHECKS_BEFORE_GIVING_UP = 4;

/**
 * Which picker reproduces a recording's own source.
 *
 * `"area"` is a display capture with a crop on it, so it opens the area picker —
 * pre-dragged where `SourceInfo.crop` was written down, and empty on a recording
 * made before it was.
 */
function modeOf(source: { kind: string }): ScreenMode {
  switch (source.kind) {
    case "window":
      return "window";
    case "area":
      return "area";
    default:
      return "screen";
  }
}

export class CaptureFlow {
  private pending: PendingSelection | null = null;
  private selecting = false;
  private cameraError: string | null = null;
  private activeMode: ScreenMode | null = null;
  /** Whether Escape is currently ours. See `syncEscape`. */
  private escapeHeld = false;
  /** The pause chord currently taken off the system, or null if none is. */
  private pauseHeld: string | null = null;
  private refreshing = false;
  /** Whether a shape scan is in flight. See `findShapes`. */
  private scanning = false;
  /**
   * What the last scan found, so a rescan that changed nothing says nothing.
   *
   * The picker rescans about once a second for as long as it is open, and a
   * line a second describing an unchanged screen would bury everything else in
   * the log.
   */
  private lastShapes = "";
  /**
   * Which selection is the current one.
   *
   * Choosing a mode while a picker is already up cancels the first, and that
   * cancellation resolves inside the *older* call — whose cleanup would
   * otherwise clear `selecting` for the picker that just replaced it.
   */
  private selectionRun = 0;
  /**
   * The recording a take is being added to, and where that take is landing.
   *
   * Set for the whole of an extend — the picker, the countdown, the take, the
   * merge — because every one of those steps behaves differently: the capture
   * writes into a subdirectory, the stop merges instead of opening an editor, and
   * a cancel goes back to the editor rather than to the grid.
   */
  private extending: { dir: string; takeDir: string; takes: number } | null = null;
  /**
   * Whether the take running was asked for with its UI kept off the screen.
   *
   * Held for the take rather than passed to `stop`, because every path out of a
   * recording puts the panel back — the stop, the watchdog, a failure — and a
   * quiet take that ended by any of them would flash the panel up at the end of
   * a recording nobody was watching.
   */
  private quiet = false;

  constructor(private readonly deps: CaptureFlowOptions) {
    // The panel renders session state too, so it has to follow it.
    this.deps.session.subscribe(() => this.emit());

    // The bubble is draggable, so where the user put it is a preference like
    // any other — it just happens to be expressed by moving a window.
    this.deps.camera.restore(this.deps.preferences.get().cameraPosition);
    this.deps.camera.onMove((cameraPosition) => {
      this.deps.preferences.update({ cameraPosition });
    });

    this.syncCamera();
  }

  /** What is remembered, as it stands. */
  preferences(): RecordingPreferences {
    return this.deps.preferences.get();
  }

  /** Where preferences are stored. */
  preferencesPath(): string {
    return this.deps.preferences.path;
  }

  /**
   * The welcome flow is finished: remember it, and get on with recording.
   *
   * The flag is written even when a permission was refused. It only answers
   * "has this been seen", and the window opens again on its own for as long as
   * Screen Recording is missing — so recording that fact twice would mean two
   * places to keep in step and one of them eventually wrong.
   */
  finishWelcome(): void {
    // Fired here rather than off the flag, because this is the transition. The
    // flag is a state and is already true on every launch afterwards.
    track("welcome_completed");
    this.deps.preferences.update({ welcomed: true });
    this.deps.welcome?.close();
    this.open();
  }

  /**
   * Opens Settings, which is a pane of the app window rather than a window.
   *
   * The tray never touches a window class directly — everything it does goes
   * through here, so there is one place that knows what opening a surface
   * entails.
   */
  openSettings(): void {
    this.deps.workspace?.openSection("settings");
  }

  /**
   * Opens the update window, or focuses the one already open.
   *
   * Any picker goes first, the way it does when the app window takes over. The
   * overlays sit at `screen-saver` level, so a window opened under one is a
   * window the user can neither see nor reach — and the panel's mode button
   * would go on reading as chosen for a source nobody is choosing any more.
   * Pressing Update is leaving the recording being set up, not adding to it.
   */
  openUpdate(): void {
    this.deps.selection.cancel();
    this.deps.updates?.open();
  }

  state(): DockState {
    const session = this.deps.session.snapshot();
    return {
      view: session.status === "idle" ? "setup" : ("recording" as DockView),
      preferences: this.deps.preferences.get(),
      activeMode: this.activeMode,
      selection: this.pending,
      session,
      selecting: this.selecting,
      // Read off the menu window rather than tracked here: it closes itself
      // when something in it is picked, and it is closed again by collapsing to
      // the recording view or hiding the panel. A copy of the flag kept here
      // would go stale on all three paths.
      openMenu: this.deps.dock.menu.openKind,
      cameraError: this.cameraError,
      // The clip count goes with it, for the badge the panel draws in place of
      // the capture switch while an addition is being set up.
      extending: this.extending && { takes: this.extending.takes },
      // While the panel is up, or while a recording is running — and at no
      // other time. The devices belong to the setup UI and to the capture, and
      // holding them open past both is what leaves the camera light on with
      // nothing on screen to explain it.
      devicesLive: this.watching,
    };
  }

  /**
   * Whether anything on screen is asking for a live device.
   *
   * The panel is up, or a recording is running. Named once because two things
   * read it and they must not disagree: the bubble's renderer opens the camera
   * only while this holds — see `devicesLive` — and `syncCamera` decides
   * whether to put the bubble on screen at all. Shown without it, the window
   * is a black circle over everything that nothing is able to fill.
   */
  private get watching(): boolean {
    return this.deps.dock.isVisible || this.deps.session.snapshot().status !== "idle";
  }

  /**
   * Brings the panel back without opening a picker.
   *
   * Separate from `open` because closing the editor should return the user to
   * the panel, not drop a full-screen overlay over the screen they were just
   * looking at.
   */
  showDock(): void {
    // Read before `show`, because this is the transition: `showDock` is also how
    // the panel is brought back to the front while it is already up, and a check
    // per press is not what "when the panel opens" means.
    //
    // Only from idle. The panel comes back during a recording too — closing an
    // editor, a start that failed — and somebody who is mid-take is the last
    // person with any use for an update.
    const opening = !this.deps.dock.isVisible && this.deps.session.snapshot().status === "idle";

    // The last capture's card, if it is still up. Setting up the next one is
    // the clearest statement there is that the previous one is finished with,
    // and leaving it on screen would put it in the recording about to start.
    this.deps.quickView?.hide();

    this.deps.dock.show();
    this.syncCamera();
    this.deps.teleprompter.sync(true);
    this.emit();

    // After the panel is up and the state is out. Nothing here is awaited, so
    // the check cannot delay the window somebody just asked for.
    if (opening) this.deps.checkForUpdates?.();
  }

  open(): void {
    this.showDock();

    // Opening Prequel is only ever a prelude to choosing something to record,
    // so go straight to the picker for whichever mode was used last rather than
    // making the user ask for it again.
    void this.chooseMode(this.deps.preferences.get().mode).catch((cause) => {
      console.warn("[flow] could not open the picker:", cause);
    });
  }

  /**
   * Opens the panel straight onto one kind of source.
   *
   * `open()` goes to whichever mode was used last, which is right for a button
   * that says "Start Recording". The tray's three are for saying which without
   * having gone through the panel first — the mode is a choice most people make
   * before they think about recording at all, and it was two clicks in.
   *
   * Remembered as the mode, because `chooseMode` writes it to preferences: a
   * screen recorded from the tray is what the panel offers next time.
   */
  openMode(mode: ScreenMode): void {
    this.showDock();

    void this.chooseMode(mode).catch((cause) => {
      console.warn("[flow] could not open the picker:", cause);
    });
  }

  /** Opens a recording for editing, hiding the recorder's floating UI. */
  openEditor(dir: string): void {
    this.deps.quickView?.hide();
    this.deps.workspace?.open(dir);
  }

  /**
   * Where a finished capture goes.
   *
   * The quick view, when there is one: a capture is far more often sent
   * somewhere than edited, and an editor window opening by itself over the
   * screen that was just recorded is the app deciding otherwise. Open in
   * Studio on the card is the way through to the editor.
   *
   * Without one — a build with no quick view wired, and every test of this
   * flow — the editor opens as it always did, so no capture can finish with
   * nothing on screen to say it did.
   */
  private presentCapture(dir: string, still: boolean): void {
    if (!this.deps.quickView) {
      this.openEditor(dir);
      return;
    }
    this.deps.quickView.show({ dir, name: basename(dir), still });
  }

  /**
   * Opens the library on one of its panes, for the tray to reach through the
   * flow.
   *
   * One call for all four rather than a branch for Projects. The branch sent
   * Projects down a path that named no pane at all, which is how the grid came
   * to be whichever pane the window was last closed on.
   */
  openProjects(section: WorkspaceSection = "projects"): void {
    this.deps.workspace?.openSection(section);
  }

  /**
   * Record Now, from the library's own sidebar.
   *
   * The panel comes up and the library goes away, which is the whole gesture:
   * the two are the app's two states — looking at what was made, and making
   * something — and the panel is for putting over the thing being recorded.
   * Leaving the library open behind it would mean the first thing anybody
   * records is a window full of their old recordings.
   *
   * `open` rather than merely showing the dock, so the picker for whichever
   * mode was used last is already up — the same thing the tray's own icon
   * does, because this is the same request made from somewhere else.
   */
  recordNow(): void {
    this.deps.workspace?.close();
    this.open();
  }

  /**
   * Brings the panel back so more footage can be added to a recording.
   *
   * The editor window stays open and is excluded from the capture instead —
   * `excludedIds` already does this for the panel, the bubble, the prompter and
   * the pickers, so the machinery exists. Exclusion only bites for a display or
   * an area; a window capture never saw the editor in the first place.
   *
   * Deliberately not through `workspaceOpened`/`workspaceClosed`: the panel has
   * to coexist with an open editor here, and those two exist to keep it from
   * doing so. The panel is `alwaysOnTop` at `"screen-saver"`, so it sits above
   * the window it is now sharing the screen with.
   */
  async extendRecording(dir: string): Promise<DockState> {
    if (this.extending) {
      // Said out loud rather than silently replacing the first: two extends in
      // flight would merge two takes onto one seam.
      log("warn", "add recording ignored: already adding one", { dir, to: this.extending.dir });
      return this.state();
    }
    if (this.deps.session.isBusy()) {
      log("warn", "add recording ignored: a session is already busy");
      return this.state();
    }

    let manifest: Manifest;
    try {
      manifest = parseManifest(readFileSync(join(dir, MANIFEST_FILE_NAME), "utf8"));
    } catch (cause) {
      console.error(`[flow] could not read ${dir} to add a recording:`, cause);
      return this.state();
    }

    // Allocated here rather than at `record`, because `record` can be reached
    // more than once for one extend — the picker starts it, a hotkey or the
    // panel may ask again — and a directory reserved per attempt would leave
    // empty numbered folders behind and discard the wrong one.
    this.extending = { dir, takeDir: newTakePath(dir), takes: manifest.takes.length };
    track("recording_extend_started");
    log("info", "adding a recording", { dir, takes: manifest.takes.length });

    // Never a still. A screenshot is a session of its own and `shoot` knows
    // nothing about an extend, so a hotkey pressed mid-addition against a
    // remembered "photo" would take a shot, open a card on it, and leave this
    // flag set for the next stop to merge something unrelated into this
    // recording. The card drops its screenshot button while an addition is
    // being set up — see `chooseMode` — and this covers the one way in that
    // does not go through the card.
    this.deps.preferences.update({ captureMode: "video" });

    this.showDock();

    // Defaulted to the source this recording was made of, and changeable: the
    // usual reason to add footage is to add more of the same thing. A window
    // that has since been closed, or an area grab from before the crop was
    // written down, falls back to an ordinary empty picker — refusing to let
    // somebody add footage because they closed a window would be the wrong
    // failure.
    const mode = modeOf(manifest.source);
    void this.chooseMode(mode).catch((cause) => {
      console.warn("[flow] could not open the picker:", cause);
    });

    return this.state();
  }

  /**
   * The app window took over. The panel, the bubble and any picker get out of
   * the way — they exist to set up a recording, and the user is now looking at
   * one that is already made.
   */
  workspaceOpened(): void {
    this.deps.selection.cancel();
    this.deps.dock.hide();
    this.deps.camera.hide();
    this.deps.teleprompter.sync(false);
    // Emitted because hiding is exactly when the renderers have to be told to
    // let the devices go — without this they keep them for the whole session.
    this.emit();
  }

  /**
   * The app window closed, so the panel comes back.
   *
   * Only when the window was opened by a finished take. Somebody who opened the
   * grid from the tray to look through it and closed it again did not ask for a
   * picker over the screen they were just looking at.
   */
  workspaceClosed(fromCapture: boolean): void {
    if (!fromCapture) return;
    this.showDock();
  }

  toggle(): void {
    if (this.deps.dock.isVisible) this.close();
    else this.open();
  }

  updatePreferences(patch: Partial<RecordingPreferences>): DockState {
    // A different camera — or none — gets a clean slate: the old device's
    // failure says nothing about the new one.
    if ("cameraId" in patch) this.cameraError = null;
    this.deps.preferences.update(patch);
    // Emit before syncing so the bubble's renderer already has the new device
    // when its window appears.
    this.emit();
    this.syncCamera();
    this.deps.teleprompter.sync(this.deps.dock.isVisible);
    return this.state();
  }

  /**
   * Remembers what the last capture was.
   *
   * No longer a switch anybody presses: the panel's two icons are gone, the
   * tray's three screenshot rows are gone, and the card over the picked source
   * asks instead. What is left is a memory, written by `confirmSelection` from
   * the button that was pressed, and `capture` is the one thing that reads
   * it — the hotkey and the library's Record button repeat whatever was done
   * last, which is the only sense a capture with no picker in front of it can
   * make.
   *
   * Nothing on screen follows it any more, and that is deliberate. The panel's
   * camera, microphone and prompter used to come off the strip for a
   * screenshot, which was right while a switch up here said which was being
   * set up; nothing knows now until the card is pressed, and hiding them on
   * the strength of the last capture left somebody who had taken one
   * screenshot unable to reach their camera at all.
   */
  setCaptureMode(captureMode: CaptureMode): DockState {
    if (this.deps.preferences.get().captureMode === captureMode) return this.state();

    this.deps.preferences.update({ captureMode });
    this.emit();

    return this.state();
  }

  /** Brings up the script window, for the panel and the island. */
  openScript(): void {
    this.deps.teleprompter.openScript();
  }

  /**
   * Records that the camera preview failed, or recovered.
   *
   * Reported by the bubble because it is the only part of the app that
   * actually opens the device: a camera can be listed and still refuse to
   * open, and the panel would otherwise show it as on.
   */
  reportCameraError(message: string | null): DockState {
    if (this.cameraError === message) return this.state();
    this.cameraError = message;
    this.emit();
    return this.state();
  }

  /** Sizes the panel to the width the renderer measured. */
  setPanelWidth(view: DockView, width: number): void {
    this.deps.dock.setContentWidth(view, width);
  }

  /**
   * Opens a drop-up above the panel, resolving with what was picked in it.
   *
   * Broadcast on the way in and the way out, so the trigger shows as pressed
   * for exactly as long as the menu is up — see `openMenu` on `DockState`.
   */
  async openMenu(menu: DockMenu): Promise<DockMenuPick | null> {
    // The renderer builds the menu but cannot see the displays, so the
    // prompter's list is filled in here on the way past.
    if (menu.kind === "teleprompter") {
      menu = { ...menu, displays: screen.getAllDisplays().map((display) => display.label) };
    }
    const picked = this.deps.dock.openMenu(menu);
    this.emit();
    const pick = await picked;
    this.emit();
    return pick;
  }

  /**
   * Shows or hides the camera bubble to match the chosen device.
   *
   * And to match the capture mode: a screenshot has no camera track, so the
   * bubble has nothing to preview and the light would be on for a frame nobody
   * is going to put a face in. The preference is left alone — switching back to
   * video finds the camera exactly as it was.
   */
  private syncCamera(): void {
    // The bubble is a preview, and a quiet take has nobody to preview to — the
    // camera *track* is written by the recorder either way, so hiding this
    // changes what is on the screen and nothing about the video.
    if (this.quiet) {
      this.deps.camera.hide();
      return;
    }

    const preferences = this.deps.preferences.get();
    // And only while there is somebody to preview *to*. The bubble cannot open
    // the device with the panel closed and nothing recording — that is what
    // keeps the camera light off — so putting it on screen then leaves a black
    // circle floating over everything with no panel to dismiss it from.
    //
    // Which is what every launch that does not open the panel used to do: this
    // runs when the flow is built, and an app started at login, or one that
    // goes to the welcome flow for a missing permission, never opens one. The
    // comment on that branch in `main/index.ts` names the bubble it was trying
    // to avoid.
    // Not gated on the capture mode any more. Nothing knows whether the next
    // press is a recording or a still until the card over the picked source is
    // pressed — see `SelectionSetup.offers` — and the bubble following what the
    // *last* capture was meant one screenshot took the preview away until a
    // recording brought it back. `shoot` hides it before it fires, which is
    // what kept it out of the picture before this and still does.
    const wanted = preferences.cameraId !== null;
    if (wanted && this.watching) this.deps.camera.show();
    else this.deps.camera.hide();
  }

  /**
   * Switches capture mode and opens the overlay for it.
   *
   * Every mode gets one, including "entire screen": it is what shows the
   * outline of exactly what will be recorded, at what resolution, before any
   * of it is committed — and on a second monitor it is the only way to say
   * which screen, rather than silently taking whichever one the cursor was on.
   */
  async chooseMode(mode: ScreenMode): Promise<DockState> {
    log("info", "choosing a source", { mode });
    this.deps.preferences.update({ mode });

    // The overlay covers the panel, so drop the stale selection first —
    // otherwise cancelling leaves the panel claiming a target from the old mode.
    // Before anything is measured. The picker draws in CSS pixels that are
    // meant to be screen points, and a take crops the region it drew — so this
    // is the last moment a zoom left on one of our own windows is still
    // harmless.
    pinZoom();

    const run = ++this.selectionRun;
    this.lastShapes = "";
    this.pending = null;
    this.activeMode = mode;
    this.selecting = true;
    this.emit();

    let start = false;
    /** Which button on the card was pressed, for the branch at the end. */
    let chosen: CaptureMode | null = null;
    // Both pickers describe something that moves underneath them: the window
    // picker a stack that reorders, the area picker a screen that redraws.
    // Only the display's own geometry is fixed while an overlay is up.
    const refresh =
      mode === "window"
        ? setInterval(() => void this.refreshTargets(), WINDOW_REFRESH_MS)
        : mode === "area"
          ? setInterval(() => void this.findShapes(run), SHAPE_REFRESH_MS)
          : null;

    try {
      const targets = this.pickable(await (await getRecorder()).listTargets());
      const opened = this.deps.selection.open(
        mode,
        // What the card may offer. Both, except while a clip is being added: a
        // screenshot is a session of its own and cannot be a clip of anything,
        // so offering it there would be a button that abandons the addition.
        // See `SelectionSetup.offers`.
        this.extending ? ["video"] : ["photo", "video"],
        targets,
        mode === "window" ? await windowIcons(targets) : undefined,
      );

      // After the overlay is up, never before it. The scan screenshots every
      // display and walks it, and awaiting that first would put a visible pause
      // between pressing the button and the picker appearing — for everyone,
      // including everyone who was going to drag a region by hand.
      if (mode === "area") void this.findShapes(run);

      const result = await opened;
      // Every outcome of the overlay, named. A cancel and a confirm look the
      // same from outside — the overlay disappears either way — and only one of
      // them goes on to record.
      //
      // The window count goes with it because a picker nobody could use and a
      // picker with nothing in it look identical from here: both are a run that
      // opened and was cancelled.
      log("info", "selection closed", {
        mode,
        outcome: result ? (result.start === true ? "record" : "chosen") : "cancelled",
        crop: result?.crop
          ? `${String(Math.round(result.crop.width))}×${String(Math.round(result.crop.height))}`
          : "none",
        windows: targets.filter((target) => target.kind === "Window").length,
      });

      if (result) {
        this.pending = { mode, target: result.target, crop: result.crop, label: result.label };
        start = result.start === true;
        chosen = result.capture ?? null;
      } else if (run === this.selectionRun) {
        // Cancelled. Nothing is chosen, so nothing should look chosen — and the
        // next attempt has to be asked for, rather than the panel sitting there
        // implying a source it does not have.
        this.activeMode = null;
        // Escape during the countdown is the common way here, and by then the
        // camera is open with its light on.
        this.releaseCamera();
      }
    } finally {
      if (refresh) clearInterval(refresh);
      // Only the newest selection owns the flag. An older one finishing later —
      // because a newer one cancelled it — must not report that nothing is
      // being chosen while its replacement is still on screen.
      if (run === this.selectionRun) {
        this.selecting = false;
        this.emit();
      }
    }

    // Likewise: a cancelled run must not go on to record or to overwrite the
    // newer selection's answer.
    if (run !== this.selectionRun) {
      log("info", "selection superseded; not recording", {
        run,
        current: this.selectionRun,
      });
      this.releaseCamera();
      return this.state();
    }

    // After `selecting` has been cleared, or the capture would begin against a
    // panel that still believes an overlay is up.
    //
    // Which of the two is carried on the result now rather than read off the
    // panel. It used to be the other way round, on the argument that the
    // overlay only says *that* it was confirmed and what confirming means is
    // the panel's own setting — but the panel has no such setting any more.
    // The card asks, so the press is the answer, and a stale preference cannot
    // record where a screenshot was asked for.
    //
    // Written back as well as read. It is what the panel's device row follows —
    // a screenshot has no camera and no microphone to offer — and without this
    // one still taken from the tray would leave every panel after it with those
    // controls missing and nothing on screen able to bring them back.
    if (start) {
      const capture = chosen ?? this.deps.preferences.get().captureMode;
      this.setCaptureMode(capture);
      return capture === "photo" ? this.shoot() : this.record();
    }

    // A source was chosen without starting, so the countdown never ran to a
    // recording. Anything it opened is stray.
    this.releaseCamera();
    return this.state();
  }

  /**
   * What the picker may offer, which is not quite everything on screen.
   *
   * While footage is being added the editor window is deliberately left up, and
   * it is the front-most ordinary window — the button that started this is
   * inside it. The picker takes the *first* window under the cursor, so leaving
   * it in the list lays a Prequel-shaped sheet over exactly the window more of
   * which is being recorded: hovering it highlights Prequel, and only whatever
   * strip the editor does not cover picks the right thing. That reads as a
   * picker that ignores the first press, because nothing the user aims at
   * responds.
   *
   * Only that one window, and only while extending. Recording Prequel is a real
   * thing to want — the editor is worth demonstrating — just not while it is the
   * window in the way.
   */
  private pickable(targets: Target[]): Target[] {
    if (!this.extending) return targets;

    const editor = this.deps.workspace?.browserWindow();
    const id = editor && !editor.isDestroyed() ? windowId(editor) : null;
    if (id === null) return targets;

    return targets.filter((target) => !(target.kind === "Window" && target.id === id));
  }

  /**
   * Finds the rectangles on every display and hands them to its overlay.
   *
   * Per display and in parallel: on a two-monitor desk the second screen's
   * scan must not wait on the first, or the shapes arrive on one overlay a
   * beat after the other for no reason the user can see.
   *
   * A failure is logged and otherwise ignored. There is nothing to recover —
   * an overlay with no shapes is the picker as it has always been, a region
   * you drag out yourself.
   */
  private async findShapes(run: number): Promise<void> {
    // Skipped while one is still in flight. A scan costs more than its
    // interval leaves spare on a busy machine, and queueing them up would make
    // the picker describe the screen further and further behind — the same
    // reasoning as `refreshTargets`.
    if (this.scanning) return;
    this.scanning = true;

    try {
      await this.scanShapes(run);
    } finally {
      this.scanning = false;
    }
  }

  private async scanShapes(run: number): Promise<void> {
    const recorder = await getRecorder();
    // The overlays are on screen by now and have to be kept out of the shot; a
    // sheet of dimming over the whole display has exactly one rectangle on it.
    //
    // And so does the rest of Prequel's own furniture. The panel is right there
    // over the screen being scanned, and its rounded cards are exactly what the
    // scan is looking for — so without this the first thing offered to record
    // is the app doing the recording, which is the one thing that cannot be in
    // the shot. Read rather than prepared: `prepare` would build the camera
    // bubble and the island just to leave them out of a screenshot.
    const excluded = this.excludedIds([
      this.deps.dock.browserWindow(),
      this.deps.camera.browserWindow(),
      this.deps.workspace?.browserWindow() ?? null,
    ]);

    await Promise.all(
      screen.getAllDisplays().map(async (display) => {
        try {
          const shapes = await recorder.findShapes(display.id, excluded);

          // What was found, and the two rulers it was measured with. A shape
          // that lands beside the thing it names is either a bad rectangle or a
          // good one in the wrong units, and those have different fixes — this
          // is the line that tells them apart without guessing from a
          // screenshot. Only when the answer changed: the picker rescans about
          // once a second, and a screen nobody is touching would otherwise
          // write the same line until it is the only thing in the log.
          const summary = shapes
            .slice(0, 4)
            .map(
              (s) =>
                `${String(Math.round(s.x))},${String(Math.round(s.y))} ` +
                `${String(Math.round(s.width))}×${String(Math.round(s.height))}`,
            );
          const signature = `${String(display.id)}:${String(shapes.length)}:${summary.join("|")}`;
          if (signature !== this.lastShapes) {
            this.lastShapes = signature;
            log("info", "shapes found", {
              display: display.id,
              bounds: `${String(display.bounds.width)}×${String(display.bounds.height)}`,
              scale: display.scaleFactor,
              count: shapes.length,
              first: summary,
            });
          }

          // The picker can close, or be replaced by a newer one, while a scan
          // is in flight — and shapes found on the screen as it looked then
          // would be drawn over the screen as it looks now.
          if (run !== this.selectionRun || !this.deps.selection.isOpen) return;
          this.deps.selection.setShapes(display.id, shapes);
        } catch (cause) {
          console.warn("[picker] could not find shapes:", cause);
        }
      }),
    );
  }

  /**
   * Pushes a fresh window list to an open picker.
   *
   * Skipped while a previous refresh is still in flight: listing is fast but
   * not instant, and queueing them up would make the picker lag further and
   * further behind the screen it is describing.
   */
  private async refreshTargets(): Promise<void> {
    if (this.refreshing || !this.deps.selection.isOpen) return;
    this.refreshing = true;

    try {
      const targets = this.pickable(await (await getRecorder()).listTargets());
      // Checked again: the overlay can close while the list is being read.
      if (!this.deps.selection.isOpen) return;
      this.deps.selection.update(targets, await windowIcons(targets));
    } catch (cause) {
      // A failed refresh just leaves the previous list up.
      console.warn("[picker] could not refresh windows:", cause);
    } finally {
      this.refreshing = false;
    }
  }

  /**
   * Starts a take on a target chosen from outside the app.
   *
   * The command line's way in, and the only path to `record` that does not go
   * through a picker: there is nobody at the screen to drag a region or click a
   * window, so the selection is handed over already made. Everything after that
   * is the ordinary flow — the same exclusions, the same first-frame watchdog,
   * the same merge on stop — because a recording made by an agent that took a
   * different route through capture would be a second recorder to keep working.
   *
   * `activeMode` is set with it so the panel, which may well be on screen,
   * describes what is actually being captured rather than the last thing a
   * person picked.
   */
  async recordTarget(selection: PendingSelection, options?: CaptureOptions): Promise<DockState> {
    if (this.deps.session.isBusy()) {
      throw new Error(`BUSY: a take is already ${this.deps.session.snapshot().status}`);
    }

    this.pending = selection;
    this.activeMode = selection.mode;
    this.quiet = options?.quiet === true;
    this.emit();

    try {
      return await this.record(options);
    } catch (cause) {
      // A start that threw is not a take, so nothing is holding the flag.
      this.quiet = false;
      throw cause;
    }
  }

  /** Starts recording whatever the panel is set up to capture. */
  async record(options?: CaptureOptions): Promise<DockState> {
    // Reachable without a picker — the command line and the shortcut both land
    // here — so this does not inherit `chooseMode`'s.
    pinZoom();

    // Every way out of this method that is not a recording says so. A record
    // button that silently does nothing is indistinguishable from a broken
    // one, and the difference is only visible in here.
    if (this.deps.session.isBusy()) {
      log("warn", "record ignored: a session is already busy", {
        status: this.deps.session.snapshot().status,
      });
      return this.state();
    }

    // Nothing chosen yet — fall back to the display the cursor is on rather
    // than making the user go and pick before they can press Record.
    const selection =
      this.pending ??
      ({
        mode: "screen",
        target: screenTargetFor(screen.getDisplayNearestPoint(screen.getCursorScreenPoint())),
        crop: null,
        label: "Entire screen",
      } satisfies PendingSelection);

    const preferences = this.deps.preferences.get();
    // Reached without the panel ever opening — the hotkey, or the tray — so the
    // card from the last capture can still be up. Hidden rather than excluded:
    // it is a picture of the previous take sitting over the next one.
    this.deps.quickView?.hide();
    // Created before capture starts so its id exists to be excluded; showing it
    // afterwards would put the panel in the first frames of the video.
    const dock = this.deps.dock.prepare();
    // Prepared even when hidden: a window created after capture starts cannot
    // be excluded, and the user may switch the camera on mid-recording.
    const camera = this.deps.camera.prepare();
    // The island likewise. It is the one window here whose whole purpose is
    // to be on screen and not in the file.
    const teleprompter = this.deps.teleprompter.prepare();

    log("info", "starting capture", {
      target: `${selection.target.kind} ${String(selection.target.id)}`,
      crop: selection.crop
        ? `${String(Math.round(selection.crop.width))}×${String(Math.round(selection.crop.height))}` +
          ` at ${String(Math.round(selection.crop.x))},${String(Math.round(selection.crop.y))}`
        : "none",
      bounds:
        `${String(Math.round(selection.target.bounds.width))}×` +
        `${String(Math.round(selection.target.bounds.height))}`,
    });

    // Shapes and switches only. The target's label names a window, which names
    // whatever the user happened to have open.
    track("recording_started", {
      mode: selection.mode,
      target: selection.target.kind,
      cropped: selection.crop !== null,
      camera: preferences.cameraId !== null,
      microphone: preferences.micId !== null,
      // Only ever false from the command line now, which is the one thing
      // about it worth counting.
      system_audio: options?.systemAudio ?? true,
      lossless_system_audio: preferences.losslessSystemAudio,
      capture_keys: preferences.captureKeys,
      capture_shortcuts: preferences.captureShortcuts,
      countdown: preferences.countdown,
      teleprompter: preferences.teleprompter,
      teleprompter_mode: preferences.teleprompter ? preferences.teleprompterMode : null,
      // Whether this is a take being added to a project rather than a new
      // recording. The two are the same capture and a different intent.
      extend: this.extending !== null,
    });

    try {
      await this.deps.session.start(
        {
          target: selection.target,
          crop: selection.crop,
          // Only when asked for. `RecordingSession.start` falls back to 60,
          // which is what the panel has always recorded at — so leaving this
          // out keeps one default rather than making the command line's the
          // app's.
          ...(options?.fps === undefined ? {} : { fps: options.fps }),
          captureKeys: preferences.captureKeys,
          captureShortcuts: preferences.captureShortcuts,
          // Always, unless this take asked otherwise. Whether it ends up in the
          // export is the editor's business — see `CaptureOptions.systemAudio`.
          systemAudio: options?.systemAudio ?? true,
          losslessSystemAudio: preferences.losslessSystemAudio,
          microphone: preferences.micId !== null,
          // The bubble is only a preview; this is what writes `camera.mp4`.
          camera: preferences.cameraId ? await this.nativeCameraId(preferences.cameraLabel) : null,
          // The editor window is on screen during an extend and must not be in
          // the footage. Harmless the rest of the time: `excludedIds` skips a
          // window that is not there.
          excludedWindowIds: this.excludedIds([
            dock,
            camera,
            teleprompter,
            this.deps.workspace?.browserWindow() ?? null,
            // Belt and braces: it is hidden above, and a window on its way off
            // screen is still a window for the frame the capture starts on.
            this.deps.quickView?.browserWindow() ?? null,
          ]),
        },
        // Into a subdirectory of the recording being extended, so the take is
        // captured exactly as a whole recording is — fixed names, its own
        // manifest — one level down. Merging it onto the parent's clock is
        // `mergeTake`'s job, at stop.
        this.extending?.takeDir ?? undefined,
      );
    } catch (cause) {
      // Said out loud, and the panel put back. A start that fails silently
      // leaves the app looking like it ignored the button — which is
      // indistinguishable from a bug in the button.
      console.error("[flow] could not start capturing:", cause);
      // Reported as well as logged. This is the one failure a user cannot work
      // around and cannot describe: the button did nothing, and whatever
      // ScreenCaptureKit said about why is in a file they do not know about.
      reportError("capture.start", cause);
      this.releaseCamera();
      this.deps.dock.setView("setup");
      // Not for a quiet take: the command that asked for it is told why it
      // failed, and a panel appearing over the screen is the surprise this
      // option exists to prevent.
      if (!this.quiet) this.deps.dock.show();
      this.emit();
      throw cause;
    }

    // The pill carries the prompter's switch when there is a microphone —
    // the same rule as the setup row's control — and is sized for it.
    this.deps.dock.setView("recording", { prompterControl: preferences.micId !== null });
    // Prepared either way — a window created after capture starts cannot be
    // excluded from it — and shown only when somebody is there to read it.
    // The bubble is *hidden* rather than left alone: the panel may well have
    // been open with a camera chosen when the command arrived, and a preview
    // already on screen does not take itself off.
    if (options?.quiet === true) {
      this.deps.dock.hide();
      this.syncCamera();
    } else {
      this.deps.dock.show();
    }
    this.deps.teleprompter.recordingStarted();
    this.emit();
    this.watchFirstFrames();
    return this.state();
  }

  /**
   * Takes a screenshot of whatever the panel is set up to capture.
   *
   * `record`'s counterpart, and deliberately a much shorter method: there is no
   * session to start, nothing to pause, nothing to stop and no first frame to
   * watch for. A still either lands on disk or it does not, and the one thing
   * that happens either way is that the panel goes away — the picker covered the
   * screen to choose the shot, and leaving the panel up over the thing that was
   * just captured is the app getting in the way of its own result.
   *
   * The windows are *prepared* before the capture, exactly as a recording
   * prepares them: a window created afterwards cannot be excluded, and the
   * panel is on screen over the very display being shot.
   */
  async shoot(): Promise<DockState> {
    pinZoom();

    // Nothing chosen yet — fall back to the display the cursor is on rather
    // than making the user go and pick before they can press the button.
    const selection =
      this.pending ??
      ({
        mode: "screen",
        target: screenTargetFor(screen.getDisplayNearestPoint(screen.getCursorScreenPoint())),
        crop: null,
        label: "Entire screen",
      } satisfies PendingSelection);

    // The panel first, and the camera bubble and the island with it. A
    // recording excludes our windows and leaves them up because they are the
    // controls for a take that is still running; a screenshot is over in one
    // frame, and exclusion is belt and braces for the moment they are still on
    // their way off screen.
    this.deps.dock.hide();
    this.deps.camera.hide();
    this.deps.teleprompter.sync(false);
    // And the card from the last capture, which is over the very screen being
    // shot — a screenshot with the previous screenshot in the corner of it.
    this.deps.quickView?.hide();

    const dock = this.deps.dock.prepare();
    const camera = this.deps.camera.prepare();
    const teleprompter = this.deps.teleprompter.prepare();

    // Shapes and switches only. The target's label names a window, which names
    // whatever the user happened to have open.
    track("screenshot_taken", {
      mode: selection.mode,
      target: selection.target.kind,
      cropped: selection.crop !== null,
    });

    const shot = await takeScreenshot({
      target: selection.target,
      crop: selection.crop,
      // The editor window as well, for the reason the recording path excludes
      // it: it is deliberately left up during an extend, and harmless the rest
      // of the time because a window that is not there is skipped.
      excludedWindowIds: this.excludedIds([
        dock,
        camera,
        teleprompter,
        this.deps.workspace?.browserWindow() ?? null,
        this.deps.quickView?.browserWindow() ?? null,
      ]),
      // Left out of the shot. See `StillOptions::show_cursor` for why this is
      // the opposite default from a recording's.
      showCursor: false,
    });

    this.emit();

    if (!shot) {
      // Said out loud and the panel put back, the same way a failed start is:
      // a button that silently does nothing is indistinguishable from a broken
      // one, and `takeScreenshot` has already logged why.
      reportError("capture.still", new Error("the screenshot could not be taken"));
      this.deps.dock.setView("setup");
      this.deps.dock.show();
      this.emit();
      return this.state();
    }

    try {
      this.presentCapture(shot.dir, true);
    } catch (cause) {
      // The shot itself is safe on disk; failing to show it is not worth
      // treating as a failed screenshot.
      console.warn("[flow] could not show the screenshot:", cause);
    }

    return this.state();
  }

  /**
   * Stops a recording that is not recording anything.
   *
   * ScreenCaptureKit can start a stream, report no error, and then deliver
   * nothing at all. It is what a stale Screen Recording permission looks like
   * from in here: the grant macOS hands a running app is the one it had at
   * launch, so a permission granted without restarting leaves a stream that is
   * alive and empty. macOS 15 and later can also revoke it part way through a
   * session and ask again, and a prompt nobody answered has the same shape.
   *
   * Nothing downstream noticed. The dock counted up, the camera wrote several
   * hundred megabytes, and the failure only surfaced at the stop, where the
   * screen writer refused to finish a file it had never been given a frame for.
   * One user recorded four minutes that way.
   *
   * Polled rather than asked once, because `frames_so_far` answers `-2` when the
   * delivery queue holds the capture lock, which at 60 fps is most of the time.
   * Every answer but a hard `0` is taken as alive.
   */
  private watchFirstFrames(): void {
    let checks = 0;

    const check = async (): Promise<void> => {
      checks += 1;

      let frames: number;
      try {
        frames = await this.deps.session.screenFramesSoFar();
      } catch {
        // The recorder is gone, or was never native. Either way this watcher
        // has nothing to say.
        clearInterval(tick);
        return;
      }

      // Recording ended on its own, or a frame arrived. Both are the end of
      // this, and the second is the common one.
      if (frames !== 0) {
        clearInterval(tick);
        return;
      }

      if (checks < CHECKS_BEFORE_GIVING_UP) return;
      clearInterval(tick);

      await this.abandonEmptyRecording();
    };

    const tick = setInterval(() => void check(), FRAME_CHECK_MS);

    tick.unref?.();
  }

  /**
   * Ends a recording that never received a frame, and says why.
   *
   * The recording is stopped rather than left running: what it is writing is a
   * camera track and nothing else, and every second more of it is a second the
   * user will not get back when they find out. The take stays on disk with a
   * manifest, which is what makes it openable at all.
   */
  private async abandonEmptyRecording(): Promise<void> {
    log("error", "no screen frames arrived; stopping the recording");
    reportError("capture.no_frames", "the screen stream delivered no frames");
    track("recording_no_frames");

    try {
      await this.stop();
    } catch (cause) {
      console.error("[flow] could not stop an empty recording:", cause);
    }

    const { response } = await dialog.showMessageBox({
      type: "error",
      message: "Prequel is not receiving your screen",
      detail:
        "The recording started, but macOS sent no picture of your screen, so there was nothing to record. " +
        "This is almost always the Screen Recording permission: macOS gives an app the answer it had when the app opened, " +
        "so granting it while Prequel is running does not take effect until you quit and open it again.\n\n" +
        "Anything your camera recorded has been kept.",
      buttons: ["Open Screen Recording settings", "Quit and reopen Prequel", "Close"],
      defaultId: 0,
      cancelId: 2,
    });

    if (response === 0) {
      await shell.openExternal(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
      );
      return;
    }

    if (response === 1) relaunchApp();
  }

  /** Pauses or resumes, whichever applies. */
  async togglePause(): Promise<void> {
    await this.deps.session.togglePause();
    this.emit();
  }

  close(): void {
    // Dismissing the panel dismisses the picker with it; leaving an overlay
    // covering the screen with nothing to drive it would be a trap.
    this.deps.selection.cancel();
    this.deps.dock.hide();
    this.deps.camera.hide();
    this.deps.teleprompter.sync(false);

    // An extend abandoned before it recorded anything. Somebody who dismissed
    // the panel came from the editor and expects to be back in it, not on the
    // grid — and the flag has to go or the next Add Recording is refused.
    const extending = this.extending;
    this.extending = null;

    this.emit();

    if (extending) {
      // The directory was reserved when the extend started and nothing was ever
      // written into it. Left behind it would be an empty numbered folder the
      // recovery pass on open has to walk past for ever.
      deleteRecording(extending.takeDir);
      this.deps.workspace?.resumeEditing(extending.dir);
    }
  }

  /**
   * Stops the take.
   *
   * `open` is how the command line stops one without a window appearing. An
   * agent that has just recorded a demo is about to render it and hand back a
   * file; an editor window opening over the screen in the middle of that is the
   * app taking the machine back off whoever was driving it. A person pressing
   * stop still gets the editor, which is the default.
   */
  async stop(options?: { open?: boolean }): Promise<void> {
    // Read before the stop clears it. `RecordingSession.stop()` resets the clock
    // in its `finally`, so asking afterwards reports zero for every recording
    // ever made — which looks like data rather than like a bug.
    const elapsedMs = this.deps.session.snapshot().elapsedMs;

    await this.deps.session.stop();
    this.deps.dock.setView("setup");
    // Back to ordinary behaviour before anything else can read it: the next
    // take is somebody pressing a button until it is not.
    this.quiet = false;
    this.deps.teleprompter.recordingStopped();
    this.emit();

    track("recording_stopped", { duration_ms: Math.round(elapsedMs) });

    // The take is on disk and nothing else in the app would ever show it, so
    // stopping opens the editor on it. Read from the session rather than
    // remembered here, because a stop that failed leaves no result and must not
    // open an editor onto a directory that has no manifest in it.
    const finished = this.deps.session.snapshot().lastResult;

    // Cleared here, not on the way out of each branch: an extend that got as far
    // as a stop is over however the merge goes, and a flag left set would refuse
    // the next Add Recording.
    const extending = this.extending;
    this.extending = null;

    if (extending) {
      // Never `openEditor(finished.outputPath)`: that path is the take directory,
      // and an editor opened on it would show the addition as a recording of its
      // own — which is exactly what Add Recording exists not to do.
      if (finished) {
        try {
          mergeTake(extending.dir, extending.takeDir);
        } catch (cause) {
          // The take's footage and its own manifest are on disk and the base
          // recording is untouched, so the next open picks it up — see
          // `mergeUnmergedTakes`.
          console.error("[flow] could not merge the new take:", cause);
        }
      }
      this.deps.workspace?.resumeEditing(extending.dir);
      return;
    }

    if (!finished) return;
    if (options?.open === false) return;

    try {
      this.presentCapture(finished.outputPath, false);
    } catch (cause) {
      // The recording itself is safe on disk; failing to show it is not worth
      // surfacing as a failed stop.
      console.warn("[flow] could not show the finished recording:", cause);
    }
  }

  /**
   * Stops the recording and deletes it, without opening an editor.
   *
   * The path is read *before* stopping. `RecordingSession.stop()` clears
   * `outputPath` in its `finally`, so reading it afterwards gives null on the
   * happy path and there would be nothing to delete — and a stop that threw
   * leaves no `lastResult` either, which is exactly the case where a
   * half-written directory most needs removing.
   *
   * Stop has to complete first regardless: the recorder still holds the files
   * open, and deleting underneath it leaves the writer failing into a directory
   * that is no longer there.
   */
  async discard(): Promise<void> {
    const { outputPath: path, elapsedMs } = this.deps.session.snapshot();

    track("recording_discarded", { duration_ms: Math.round(elapsedMs) });

    const extending = this.extending;
    this.extending = null;

    await this.deps.session.stop();
    this.deps.session.forgetLastResult();
    this.deps.dock.setView("setup");
    this.quiet = false;
    this.deps.teleprompter.recordingStopped();
    this.emit();

    // Only the take's own directory. The base recording has had nothing written
    // to it — the merge is the first write and it has not run — so discarding an
    // addition leaves the recording exactly as it was.
    if (path && deleteRecording(path)) {
      log("info", extending ? "added take discarded" : "recording discarded");
    }

    // Back where they came from. Somebody who discarded an addition is still in
    // the middle of editing the recording they were adding it to.
    if (extending) this.deps.workspace?.resumeEditing(extending.dir);
  }

  /**
   * Captures whatever the panel is set up for — a take, or one frame.
   *
   * One entry point rather than two exposed to the renderer and the shortcut,
   * because the switch is the panel's state and not theirs: a second channel
   * for "take a screenshot" would be a second place that has to agree with it,
   * and the one that got it wrong would record a take from a panel showing a
   * camera icon.
   */
  async capture(): Promise<DockState> {
    return this.deps.preferences.get().captureMode === "photo" ? this.shoot() : this.record();
  }

  /** Stops if recording, otherwise opens the panel ready to start. */
  async toggleRecording(): Promise<void> {
    if (this.deps.session.isBusy()) {
      await this.stop();
      return;
    }
    if (this.deps.selection.isOpen) {
      this.deps.selection.cancel();
      return;
    }
    this.open();
  }

  cancelSelection(): void {
    this.deps.selection.cancel();
  }

  /**
   * Opens the camera while the countdown is on screen.
   *
   * Three seconds of warm-up that were being spent anyway. An
   * `AVCaptureSession` calls itself running as soon as the pipeline is live,
   * which is well before the sensor has settled on an exposure — so a camera
   * opened at the instant recording starts writes a dark second or two first.
   *
   * Deliberately not awaited by the caller and never throws: this is an
   * optimisation, and a camera that will not open early is one `record` opens
   * itself, with the dark head it always had. Paired with `releaseCamera` on
   * every path that does not reach a recording, because the camera light comes
   * on here.
   */
  async warmCamera(): Promise<void> {
    const preferences = this.deps.preferences.get();
    if (!preferences.cameraId) return;

    try {
      const device = await this.nativeCameraId(preferences.cameraLabel);
      if (!device) return;
      await (await getRecorder()).prepareCamera(device);
    } catch (cause) {
      console.warn("[flow] could not open the camera early:", cause);
    }
  }

  /**
   * Closes a camera opened by `warmCamera`.
   *
   * Safe to call when nothing is open, which is why every path out of a
   * countdown calls it rather than working out whether it needs to. The cost of
   * missing one is the camera light left on with nothing recording.
   */
  private releaseCamera(): void {
    void (async () => {
      try {
        (await getRecorder()).releaseCamera();
      } catch (cause) {
        console.warn("[flow] could not close the early camera:", cause);
      }
    })();
  }

  chooseSelection(result: Parameters<SelectionOverlay["choose"]>[0]): void {
    this.deps.selection.choose(result);
  }

  private emit(): void {
    // Before the state goes out, so the keys and the panel can never disagree:
    // every path that shows, hides, records or stops ends here.
    this.syncEscape();
    this.syncPause();
    this.deps.onChange(this.state());
  }

  /**
   * Keeps Escape in step with the panel.
   *
   * Ours for as long as the panel is up and nothing is recording, and nobody
   * else's the rest of the time — held past that it would be Escape taken off
   * every other app with nothing on screen to explain it. During a take it is
   * deliberately let go: the panel is a pill with a stop button by then, and
   * backing out of a recording is not what the key means anywhere else.
   */
  private syncEscape(): void {
    const wanted = this.deps.dock.isVisible && this.deps.session.snapshot().status === "idle";
    if (wanted === this.escapeHeld) return;

    this.escapeHeld = wanted;
    if (wanted) this.deps.grabEscape?.(() => this.escape());
    else this.deps.releaseEscape?.();
  }

  /**
   * Keeps the pause chord in step with the take.
   *
   * The mirror image of `syncEscape`: ours while something is recording or
   * paused, and nobody else's the rest of the time. Pausing is meaningless
   * with nothing to pause, and a global chord held anyway is one taken off
   * every other app for nothing — which is exactly what ⇧⌘P was, from launch
   * to quit, for anybody who also uses an editor.
   *
   * A paused take still counts: resuming is the other half of what the chord
   * does, and letting it go at the pause would mean the key worked once.
   */
  private syncPause(): void {
    // The chord itself, not merely whether one is held: `updatePreferences`
    // ends in `emit` like everything else, so rebinding it during a take swaps
    // the registration here with nothing else to arrange.
    const wanted = this.deps.session.isBusy() ? this.deps.preferences.get().pauseShortcut : null;
    if (wanted === this.pauseHeld) return;

    // Off first, and by the name it was taken under — `register` over a chord
    // already held fails, and a rebind would otherwise leave the old one on.
    if (this.pauseHeld) this.deps.releasePause?.(this.pauseHeld);
    this.pauseHeld = wanted;
    if (wanted) this.deps.grabPause?.(wanted, () => void this.togglePause());
  }

  /**
   * What Escape means while the panel is up: one step back, each press.
   *
   * The picker first, then the source it chose, then the panel itself. Each
   * press undoes the last thing that happened rather than all of it — pressing
   * it over a chosen window used to dismiss the whole panel, which threw away a
   * camera, a microphone and a mode to take back a target.
   */
  escape(): void {
    if (this.deps.selection.isOpen) {
      this.deps.selection.cancel();
      return;
    }

    // A source already chosen, with no overlay up. Unchosen, and the panel
    // stays exactly as it is — `chooseMode` is one press away and every other
    // control on it is untouched.
    if (this.pending || this.activeMode) {
      this.pending = null;
      this.activeMode = null;
      this.emit();
      return;
    }

    this.close();
  }

  /**
   * Resolves the panel's camera label to an AVFoundation device.
   *
   * Returns null when nothing matches, and records why. Recording the screen
   * without the bubble beats refusing to record at all — the take is the part
   * that cannot be redone.
   */
  private async nativeCameraId(label: string | null): Promise<string | null> {
    if (!label) return null;

    const cameras = (await getRecorder()).listCameras();
    const match = matchCamera(label, cameras);
    if (match) return match.id;

    this.cameraError = `${label} is not available to record`;
    return null;
  }

  /**
   * `CGWindowID`s of every window of ours that could be on screen.
   *
   * `setContentProtection(true)` is not an option: it sets
   * `NSWindowSharingNone`, which ScreenCaptureKit deliberately ignores on
   * current macOS. Passing ids into the content filter is the only mechanism
   * that actually removes our UI from the recording.
   */
  private excludedIds(extra: (BrowserWindow | null)[]): number[] {
    const ids = new Set<number>();
    for (const window of [...extra, ...this.deps.selection.browserWindows()]) {
      if (!window || window.isDestroyed()) continue;
      const id = windowId(window);
      if (id !== null) ids.add(id);
    }
    return [...ids];
  }
}
