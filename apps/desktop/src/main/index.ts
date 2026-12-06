import { app, nativeTheme, protocol } from "electron";

import { validateEnv } from "@prequel/env";

import { flush, track } from "./analytics.js";
import { authState, noteAppBlurred, noteAppFocused, onAuthChanged } from "./auth.js";
import { clearEntitlement, onEntitlementChanged, refreshEntitlement } from "./licence.js";
import { CaptureFlow } from "./capture-flow.js";
import { startCliServer } from "./cli/server.js";
import { installShim, shimExists } from "./cli/shim.js";
import { migrateLibrary } from "./library-migrate.js";
import { flushDeepLinks, handleDeepLinkArgv, registerDeepLinks } from "./deep-link.js";
import {
  broadcastAuthState,
  broadcastEntitlement,
  broadcastDockState,
  broadcastLoginItem,
  broadcastTeleprompter,
  broadcastUpdateState,
  registerIpc,
} from "./ipc.js";
import { watchForErrors } from "./errors.js";
import { initSentry } from "./sentry.js";
import { initLogging, log, logPath } from "./log.js";
import {
  loginItemState,
  seedLoginItem,
  startedForACommand,
  wasOpenedAtLogin,
} from "./login-item.js";
import { provideFrames } from "./frames.js";
import { missingPermissions } from "../shared/permissions.js";
import { permissionStates } from "./permissions.js";
import { getRecorder, type Recorder } from "./recorder.js";
import { MEDIA_SCHEME_PRIVILEGES, registerMediaProtocol } from "./media-protocol.js";
import { Preferences } from "./preferences.js";
import { RecordingSession, SESSIONS_DIR } from "./session.js";
import { recoverInterruptedTakes } from "./recover.js";
import {
  applyShortcuts,
  bindEscape,
  bindPause,
  bindTeleprompterKeys,
  teardownShortcuts,
  unbindEscape,
  unbindPause,
  unbindTeleprompterKeys,
} from "./shortcuts.js";
import { Teleprompter } from "./teleprompter/index.js";
import { ScriptStore } from "./teleprompter/script.js";
import { AppTray } from "./tray.js";
import { checkForUpdates, checkForUpdatesIfDue, onUpdateChanged } from "./update.js";
import { CameraWindow } from "./windows/camera.js";
import { DockWindow } from "./windows/dock.js";
import { QuickViewWindow } from "./windows/quickview.js";
import { WorkspaceWindow } from "./windows/workspace.js";
import { ScriptWindow } from "./windows/script.js";
import { SelectionOverlay } from "./windows/selection.js";
import { TeleprompterWindow } from "./windows/teleprompter.js";
import { UpdateWindow } from "./windows/update.js";
import { WelcomeWindow } from "./windows/welcome.js";

// Without this, an unpackaged build takes its name from package.json and
// stores settings under "@prequel/desktop" — a scoped-package path nobody
// would think to look in. Packaged builds get this from `productName`.
// Set before logging, which puts its file under the app's name.
app.setName("Prequel");

// Before anything that can fail, so a startup crash lands in the log rather
// than in a console no packaged build has.
initLogging();

// Before the handlers below, not after: `initSentry` installs the native crash
// reporter, and a process that dies before that is one nothing can report —
// which is precisely the class of failure most worth having.
initSentry();

// Straight after, and for the other half of the same job: the log is what one
// user can send us, and this is what tells us forty of them hit the same thing
// without anybody having to write in.
watchForErrors();

// Fail fast on a bad config rather than mid-session.
validateEnv();

// Before anything reads the library: the tray's recent list, an editor window
// restored from a previous run and the media protocol all resolve against the
// new layout, so a take still sitting in the old one would read as missing.
migrateLibrary();

// Only one instance may hold the tray icon and the global shortcut.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

// Must happen before `whenReady`, and at module scope rather than inside it:
// Chromium reads the privileged-scheme table while it starts up, and a
// registration afterwards is silently ignored. Without `stream` in particular
// the editor's video elements cannot seek.
protocol.registerSchemesAsPrivileged([MEDIA_SCHEME_PRIVILEGES]);

// Also before `whenReady`, and for a related reason: launching the app *by*
// following a `prequel://` link fires `open-url` before the app is ready, and a
// listener attached later never hears the event that started the process. The
// URLs are queued until `flushDeepLinks` below.
registerDeepLinks();

const session = new RecordingSession();
const dock = new DockWindow();
const camera = new CameraWindow();
// No Escape hooks of its own. The key is held by the flow for as long as the
// panel is up, overlay or no overlay, because what it means there is a chain —
// the picker, then the source it chose, then the panel — and two owners
// registering the same accelerator is one of them silently winning. See
// `CaptureFlow.escape`.
const selection = new SelectionOverlay();
// Where a finished capture lands. Created at module scope with the other
// always-there windows, because the tray can stop a recording before anything
// in `whenReady` has run.
const quickView = new QuickViewWindow();
// Reads `NSScreen` through the addon, which is loaded lazily; until it is, the
// island falls back to inferring the notch from the menu bar's height.
const island = new TeleprompterWindow({
  safeArea: (id) => nativeRecorder?.displaySafeArea(id) ?? null,
});
let nativeRecorder: Recorder | null = null;

let tray: AppTray | null = null;
let flow: CaptureFlow | null = null;
let prompter: Teleprompter | null = null;

/**
 * True from `before-quit` onwards, so teardown is not mistaken for ordinary use.
 *
 * Quitting closes every window, and closing the last editor window normally
 * means "the user finished editing, bring the recorder back". During a quit it
 * means nothing of the sort, and acting on it reaches for a camera bubble
 * Electron has already destroyed — which throws *between* `before-quit` and
 * `will-quit`, and an exception there abandons the quit and strands the app
 * running with no way out but `kill -9`.
 */
let quitting = false;
/**
 * True while the quit is waiting for a take to finish.
 *
 * `before-quit` fires again for the `app.quit()` that follows the stop, and
 * without this the second pass would start another one — the session is idle
 * by then, but a stop that is still in flight is not, and the app would sit
 * there cancelling its own quit.
 */
let stopping = false;

/**
 * Whether a real window of ours is on screen.
 *
 * A menu-bar app has no Dock icon, which is right until it owns a window the
 * user has to be able to get back to — there is no Cmd-Tab entry either. The
 * app window and the welcome window both need one, so the icon is shown while
 * any of them is open and hidden only once none is.
 */
function syncDockIcon(): void {
  if (workspace.isOpen || welcome.isOpen || updates.isOpen || script.isOpen) {
    void app.dock?.show();
  } else {
    app.dock?.hide();
  }
}

const welcome = new WelcomeWindow({
  onOpen: () => syncDockIcon(),
  onClose: () => syncDockIcon(),
});

const updates = new UpdateWindow({
  onOpen: () => syncDockIcon(),
  onClose: () => syncDockIcon(),
});

const script = new ScriptWindow({
  onOpen: () => syncDockIcon(),
  onClose: () => syncDockIcon(),
  // An Escape meant for the picker, which this window took because it had
  // the keyboard. A no-op when no picker is open.
  onEscape: () => flow?.cancelSelection(),
});

const workspace = new WorkspaceWindow({
  // Open at login lives in macOS, so it can change while the Settings pane is
  // open in this window.
  onFocus: () => broadcastLoginItem(loginItemState()),
  onOpen: () => {
    flow?.workspaceOpened();
    syncDockIcon();
  },
  onClose: (fromCapture) => {
    // The project is still flushed on the way out — that happens in the
    // window's own `closed` handler, which runs either way.
    if (quitting) return;

    flow?.workspaceClosed(fromCapture);
    syncDockIcon();
  },
});

// Menu-bar app: no Dock icon, no window on launch. In a packaged build
// `LSUIElement` in Info.plist does this before the app even draws; calling
// `app.dock.hide()` covers `pnpm dev`, where there is no packaged plist.
if (!app.isPackaged) {
  app.dock?.hide();
}

// Relaunching a menu-bar app should reveal it rather than do nothing — there is
// no Dock icon to click.
//
// The argv is not ignored any more: macOS delivers a deep link this way when a
// second copy is launched to follow one while this instance holds the lock,
// which is the ordinary case for signing in with the app already running.
/**
 * Opened while it is already running — the Dock, Launchpad, Spotlight, or the
 * Finder.
 *
 * macOS does not start a second copy for an app that is up: it sends the
 * running one a reopen event, which Electron surfaces here. Without this,
 * opening Prequel the way anybody opens an app did nothing whatsoever — there
 * is no Dock icon to bounce and no window to raise, so the only sign it was
 * running at all was the tray.
 *
 * Not while a take is in flight. The panel is the window for that, it is
 * already on screen, and a library of past recordings thrown over the thing
 * being recorded is the one place this window must never appear.
 */
app.on("activate", () => {
  if (flow && flow.state().session.status !== "idle") return;
  flow?.openProjects();
});

app.on("second-instance", (_event, argv) => {
  const link = handleDeepLinkArgv(argv);
  // A deep link has somewhere of its own to go and has just been sent there.
  // Everything else is somebody opening the app while it is already running —
  // from the Finder, from Spotlight, from the launcher — which means the same
  // thing as opening it cold, and gets the same window.
  if (!link) flow?.openProjects();
});

void app.whenReady().then(() => {
  registerMediaProtocol();

  // The camera frames onto the library shelf, before anything can ask for one.
  // Here rather than when an editor opens, because the library grid composes
  // its tiles through the same plan and draws them first — a recording wearing
  // a polaroid would have shown as a bare bubble until its editor had been
  // opened once. Four content comparisons, once a launch.
  provideFrames();

  // The editor's palette is dark whatever the system theme is; the workspace
  // window's vibrancy is not. An `NSVisualEffectView` takes its material from
  // the app's `NSAppearance`, so under a light system theme `under-window`
  // returns a pale frosted white for dark chrome to sit on — a bright halo
  // around the window and hairlines that vanish into it. Forcing the
  // appearance is the only lever there is: Electron has no per-window
  // equivalent, and the material cannot be told to disagree with its app.
  //
  // Nothing else moves. `--muted` in the camera bubble and in the unknown-route
  // fallback are the only two things in the tree reading the global light/dark
  // tokens, and both already sit on a dark surface.
  nativeTheme.themeSource = "dark";

  // Routes the addon's `tracing` output into the same file, so a Rust-side
  // warning during an export is not silently dropped.
  void getRecorder()
    .then((recorder) => {
      nativeRecorder = recorder;
      recorder.setLogFile(logPath());
    })
    .catch((cause) => console.warn("[log] could not route native logs:", cause));

  // Constructed here: `Preferences` reads `app.getPath`, which throws earlier.
  const preferences = new Preferences();

  prompter = new Teleprompter({
    island,
    script,
    store: new ScriptStore(),
    preferences: () => preferences.get(),
    onChange: broadcastTeleprompter,
    keys: { bind: bindTeleprompterKeys, unbind: unbindTeleprompterKeys },
  });

  flow = new CaptureFlow({
    session,
    dock,
    camera,
    teleprompter: prompter,
    selection,
    preferences,
    onChange: broadcastDockState,
    workspace,
    quickView,
    welcome,
    updates,
    // Every time the panel opens, throttled inside `update.ts`. The launch
    // check below is the only other one, and a menu-bar app can go weeks
    // between launches.
    checkForUpdates: checkForUpdatesIfDue,
    // Escape, for as long as the panel is up — see `bindEscape` for why it has
    // to be taken off the system rather than listened for in a window.
    //
    // Except while the script window has the keyboard. That one is focusable
    // and often open beside the panel, and Escape pressed into a script being
    // written belongs to the script — it has its own handler for the picker
    // (`onEscape` above), which is the only part of the chain that makes sense
    // from in there.
    grabEscape: (onEscape) =>
      bindEscape(() => {
        if (script.isFocused) {
          flow?.cancelSelection();
          return;
        }
        onEscape();
      }),
    releaseEscape: () => unbindEscape(),

    // Bound for the length of a take rather than from launch, so ⇧⌘P belongs
    // to whatever the user is recording the rest of the time.
    grabPause: (accelerator, onPause) => bindPause(accelerator, onPause),
    releasePause: (accelerator) => unbindPause(accelerator),
  });

  registerIpc({ flow, selection, workspace, quickView, teleprompter: prompter });
  tray = new AppTray(session, flow);

  // The command line, which is also how an agent drives the app. Started after
  // the flow exists, because every command that records goes through it — and
  // before anything that can take time, so a `prequel` waiting on the socket
  // does not sit through a permission check and an update request first.
  startCliServer({ flow, session, preferences });

  // Rewritten on every launch so the shim in `~/.local/bin` points at *this*
  // copy of the app. An update that unpacks elsewhere, or a drag from Downloads
  // to Applications, otherwise leaves a `prequel` that worked yesterday naming
  // a bundle that is no longer there. Does nothing when the file is already
  // right, and nothing at all if it was never installed.
  if (shimExists()) installShim();

  // Several surfaces show the account, so they hear about it rather than each
  // polling for it.
  onAuthChanged(broadcastAuthState);

  // A sign-in that has gone quiet is one the user walked away from. Both halves
  // are needed: the blur is what proves the browser ever had the screen, so the
  // focus the app already holds when the button is pressed does not count as
  // coming back from it.
  app.on("browser-window-blur", () => noteAppBlurred());
  app.on("browser-window-focus", () => noteAppFocused());
  onEntitlementChanged(broadcastEntitlement);

  // The licence follows the account. Signing out drops what was known about the
  // old one — otherwise signing out of a paid account and into a free one would
  // go on exporting on the previous answer — and signing in asks straight away,
  // so the first Export press after a sign-in is not the one that waits on a
  // round trip.
  onAuthChanged((state) => {
    if (state.status === "signed-out") clearEntitlement();
    else if (state.status === "signed-in") void refreshEntitlement();
  });

  // And once for a copy that was already signed in when it launched. Signing in
  // is a transition, and the handler above only ever fires on one — so an
  // install signed in last week has never asked, `entitlement()` answers
  // `unknown` for as long as it runs, and the sidebar cannot tell a trial from
  // a paid team. Export was the only thing that ever asked, which was enough
  // while export was the only thing that cared.
  //
  // One request per launch, not a poll: it costs a menu-bar app that is started
  // rarely almost nothing, and the answer changes about twice in a lifetime.
  if (authState().status === "signed-in") void refreshEntitlement();

  // The tray menu reads this directly when it is built, but the update window
  // and the Settings pane stay open across a whole download and have to be told.
  onUpdateChanged(broadcastUpdateState);

  // Now that `completeSignIn` has somewhere to report to. Covers both a link
  // that arrived before this point and the cold-launch case, where the URL is in
  // this process's own argv rather than in an event.
  flushDeepLinks();
  handleDeepLinkArgv(process.argv);

  /**
   * The panel, or the welcome window in front of it.
   *
   * Launching a menu-bar app is a deliberate act, and the only reason to do it
   * is to record something — so show the panel rather than making the user go
   * and find the tray icon first. `open` uses `showInactive`, so this still
   * does not steal focus from whatever they were doing.
   *
   * Unless a permission a recording needs is missing. Without Screen Recording
   * every part of the panel is present and none of it works; without
   * Accessibility it all works and quietly produces a take with one click in it
   * and no automatic zooms. Both read as a broken app rather than as a missing
   * permission — so the welcome window goes first, on the step that is the
   * reason it opened, and the panel follows when it is done.
   *
   * Checked on every launch rather than only the first: a permission can be
   * taken away again in System Settings, and replacing the bundle in place is
   * enough to strand one.
   */
  // A Mac that has never run Prequel gets the login item, so the recorder is
  // already in the menu bar the next time something worth capturing happens —
  // nobody goes looking for a screen recorder *before* the thing they wanted to
  // record. Seeded only while the welcome flow is unfinished, which is what
  // stops it reinstating itself after someone has turned it off.
  if (!preferences.get().welcomed) seedLoginItem();

  /**
   * Whatever the last run was part way through, finished.
   *
   * Before anything can list the library: a take the app never finished has
   * its tracks on disk and no manifest, which makes it invisible to the grid
   * and to the editor both. This writes the manifest the stop never got to —
   * see `recover.ts` — and the recording turns up in the library as an
   * ordinary one.
   *
   * Not awaited, and nothing waits on it: it reads a handful of directories
   * and probes the files in them, and a library the user has to refresh once
   * is a far smaller cost than a launch held behind the disk.
   */
  void recoverInterruptedTakes(SESSIONS_DIR).catch((cause) => {
    console.error("[main] could not recover interrupted takes:", cause);
  });

  void (async () => {
    const states = await permissionStates();
    const granted = states.find((state) => state.id === "screen")?.granted;
    const chosen = preferences.get();

    /**
     * The same rule the panel's warning uses, from the same function.
     *
     * Not "anything ungranted": a camera nobody has switched on needs no camera
     * grant, and a window on every launch about a permission the user has
     * deliberately never wanted is one they learn to dismiss without reading —
     * which costs the two that matter their only way of being seen.
     */
    const missing = missingPermissions(states, {
      camera: chosen.cameraId !== null,
      microphone: chosen.micId !== null,
    });

    // The one event that answers the questions nothing here could: how many
    // installs there are, how many ever get past the Screen Recording prompt,
    // and which versions are still running. `first_launch` is read off
    // `welcomed` rather than a flag of its own — there is exactly one piece of
    // first-run state and a second one would eventually disagree with it.
    track("app_launched", {
      first_launch: !chosen.welcomed,
      opened_at_login: wasOpenedAtLogin(),
      screen_permission: granted === true,
    });

    // Never seen it: the whole flow, from the top.
    if (!chosen.welcomed) {
      welcome.open();
      return;
    }

    // Seen it, and something is still missing. Straight to the permissions
    // step — a returning user does not need to be welcomed to an app they
    // have been using.
    if (missing.length > 0) {
      log("info", `opening the welcome flow: ${missing.join(", ")} not granted`);
      welcome.open("permissions");
      return;
    }

    // At startup the app is running because the Mac is, not because anyone
    // asked it to — so it takes its place in the menu bar and stays out of the
    // way, and the tray icon opens the panel when there is something to record.
    // A panel and a camera bubble over the desktop every time the machine boots
    // is something to be dismissed, which is the opposite of what opening at
    // login is for.
    //
    // A launch somebody meant opens the library, not the recording panel.
    // This app has no Dock icon, so double-clicking it in Applications or
    // picking it out of Spotlight used to do nothing visible at all on a
    // default install: opening at login is on, `startedByItself` is therefore
    // true however the app was launched, and the branch above swallowed every
    // manual launch. The library is also the better answer for the launches
    // that did get through — somebody opening a recorder from the Finder is
    // as likely to be after a take they made as a take they are about to
    // make, and the panel is one press away in the menu bar either way.
    //
    // `wasOpenedAtLogin`, not `startedByItself`. That one is also true whenever
    // the login item is merely *enabled*, which is the default — so it
    // swallowed every manual launch on a default install, and changing what
    // this branch opened changed nothing at all. The broader test is right for
    // the recording panel, whose comment above explains why; it is wrong for
    // a window somebody asked to see.
    //
    // What that gives up is the restart case: a Mac that reopens its apps
    // relaunches Prequel through Launch Services, which sends no login event,
    // so the library opens once after a restart. A window of your own
    // recordings is a far smaller imposition than a recording panel and a
    // camera bubble over the desktop, which is what the broader test exists to
    // prevent.
    if (wasOpenedAtLogin() || startedForACommand()) {
      log("info", "started by the system: staying in the menu bar");
    } else flow!.openProjects();

    /**
     * Then, quietly, whether there is a newer version.
     *
     * The window is shown on every launch while an update is pending rather
     * than once per version: launching is the only moment this app has anyone's
     * attention, and a recorder people open twice a week would otherwise take
     * months to notice.
     *
     * Not at startup, though — the rule above applies to this too, and a window
     * over the desktop every time the machine boots is something to be
     * dismissed rather than read. The check still runs, so the tray item has
     * the answer; only the window waits for a launch somebody meant.
     *
     * `wasOpenedAtLogin` and not `startedByItself`, which is the question the
     * line above it asks and the wrong one here. That one is true whenever the
     * login item is *enabled*, however the app was launched — deliberately, so
     * the recording panel stays off the screen of somebody whose Prequel is
     * always already running. Opening at login is on by default, so reusing it
     * here meant the condition was never true on a default install: the window
     * never opened for anyone, `autoDownload` is false, and the only remaining
     * path to an update was noticing the tray's secondary menu. Users sat on
     * the build they first installed — one support log has the updater finding
     * eight newer versions over seven weeks and the app never leaving 0.0.13,
     * which also put them behind the release that added crash reporting, so we
     * had nothing from them but the log they sent by hand.
     *
     * The welcome flow never reaches here at all, which is right: that user is
     * installing a fresh copy and has nothing to update.
     */
    const update = await checkForUpdates();
    if (update.status === "available" && !wasOpenedAtLogin()) updates.open();
  })();

  // The tray title and the panel both show elapsed time, so it has to tick even
  // when nothing else is happening — and both have to be pushed, because
  // neither of them hears about a second passing on its own.
  const ticker = setInterval(() => {
    if (!session.isBusy()) return;
    broadcastDockState(flow!.state());
    tray?.refresh();
  }, 1000);
  app.on("will-quit", () => clearInterval(ticker));

  applyShortcuts(preferences.get().toggleShortcut, {
    onToggle: () => void flow?.toggleRecording(),
  });
});

/**
 * Teardown, step by step.
 *
 * Each step is isolated: an exception thrown out of `will-quit` aborts the
 * quit, which strands the app running with no way out — exactly the failure
 * this logging exists to catch. Whatever goes wrong here, the app still exits,
 * and the log says what it was.
 */
app.on("will-quit", () => {
  log("info", "will-quit: tearing down");

  for (const [name, teardown] of [
    ["shortcuts", () => teardownShortcuts()],
    // First among the windows: it holds the microphone, and the engine must
    // let go before the island it reports to is gone.
    ["listening", () => prompter?.stopListening()],
    ["selection", () => selection.close()],
    ["camera", () => camera.destroy()],
    ["teleprompter", () => island.destroy()],
    ["dock", () => dock.destroy()],
    ["quick view", () => quickView.destroy()],
    ["workspace", () => workspace.close()],
    ["welcome", () => welcome.close()],
    ["updates", () => updates.close()],
    ["script", () => script.close()],
    ["tray", () => tray?.destroy()],
  ] as const) {
    try {
      teardown();
    } catch (cause) {
      log("error", `will-quit: ${name} teardown failed`, cause);
    }
  }

  log("info", "will-quit: done");
});

// Set here rather than in `will-quit`: the windows are closed between the two,
// and it is those closures that must not be read as the user finishing up.
app.on("before-quit", (event) => {
  quitting = true;
  log("info", "before-quit");

  // A take still running is finished before the app goes, and the quit waits
  // for it. Without this the writers are never finalised: the frames are on
  // disk, but what lines the tracks up is in memory and goes with the process,
  // so every deliberate quit mid-recording cost the recording. `recover.ts`
  // can rebuild one from the files, and a take that was stopped properly keeps
  // its pointer track, its clicks and its typing — which recovery cannot.
  if (session.isBusy() && !stopping) {
    event.preventDefault();
    stopping = true;
    log("info", "before-quit: stopping the recording first");
    void session
      .stop()
      .catch((cause) => console.error("[main] could not stop the recording to quit:", cause))
      .finally(() => app.quit());
    return;
  }

  // Started, not awaited. `before-quit` and `will-quit` must not throw and must
  // not block — an exception here abandons the quit and strands the app with no
  // way out but `kill -9` — so whatever has not been sent by now is lost, which
  // is the right trade for an analytics event.
  track("app_quit");
  void flush();
});
app.on("quit", (_event, code) => log("info", `quit with code ${code}`));

// A menu-bar app has no windows most of the time; closing them must not quit.
app.on("window-all-closed", () => log("info", "window-all-closed (staying alive)"));

/**
 * Quits on a terminate signal.
 *
 * Electron installs no handler, so `kill` on a menu-bar app does nothing and
 * the only way out is `kill -9` — which skips teardown entirely and leaves a
 * half-written project behind.
 */
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    log("info", `${signal} received, quitting`);
    app.quit();
  });
}
