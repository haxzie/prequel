/**
 * The contract between main, preload and renderer.
 *
 * Deliberately free of any `electron` or Node import so all three bundles can
 * share it — the preload in particular must not pull main-process code in just
 * to learn a channel name.
 */
import type {
  RecordingResult,
  SoundBank,
  SoundCues,
  SoundEvents,
  SoundSample,
} from "@prequel/recorder";

import type {
  ClickSample,
  CursorSample,
  KeySpan,
  Manifest,
  MediaTime,
  Shortcut,
  TrackKind,
  TypingSample,
} from "./manifest.js";
import type { BlobTrack, CursorTrack, RenderPlan } from "./layout.js";
import type { Project, SliceSettings } from "./project.js";
import type { Transcript } from "./transcript.js";

export type { RecordingResult };
/**
 * The sound plan and its voices, in the addon's own shapes.
 *
 * Re-exported rather than mirrored: the arrays are exactly what the addon
 * builds and exactly what the export hands back to it, and a copy of the
 * interface here would be a second place for a field to go missing. Typed
 * arrays survive the structured clone IPC uses, so the shapes cross unchanged.
 */
export type { SoundBank, SoundCues, SoundEvents, SoundSample };

/**
 * Structural mirrors of the addon's types.
 *
 * The addon declares these as `const enum`s, which are awkward to consume under
 * `isolatedModules` and force a cast at every literal. Plain string unions are
 * runtime-identical and far easier to work with, so the app speaks these and
 * only the recorder facade touches the generated types.
 */
export type TargetKind = "Display" | "Window";

/**
 * `Undetermined` is Input Monitoring only: IOKit says "never asked" where
 * CoreGraphics only says yes or no, and that answer decides whether Allow
 * shows the prompt or opens System Settings.
 */
export type PermissionStatus = "Granted" | "Denied" | "Undetermined";

/**
 * The four things macOS has to allow before a recording is what it should be.
 *
 * `accessibility` is the one that surprises people, including us: the click tap
 * in `clicks.rs` is handed a *working* tap without it and then receives only
 * events aimed at Prequel itself — so a take comes back with two clicks in it
 * and nothing anywhere says why. Typing detection reads the Accessibility API
 * outright. Both feed the automatic zoom pass, which is why it is asked for
 * here rather than left to be discovered.
 */
export const PERMISSION_IDS = ["screen", "camera", "microphone", "accessibility", "input"] as const;

// A value rather than only a type, because main has to check a
// renderer-supplied string against the set at runtime — `media-protocol.ts`
// serves one icon per id, and a type alone erases before it can guard anything.
export type PermissionId = (typeof PERMISSION_IDS)[number];

export interface PermissionState {
  id: PermissionId;
  granted: boolean;
}

export interface Target {
  kind: TargetKind;
  /** `CGDirectDisplayID` for a display, `CGWindowID` for a window. */
  id: number;
  title: string;
  appName: string;
  /** Path to the owning app's bundle, or empty when unknown. */
  appPath: string;
  bounds: { x: number; y: number; width: number; height: number };
  /** Physical pixels per point. Only meaningful for displays. */
  scaleFactor: number;
}

/** How the user is choosing what to capture. */
export type ScreenMode = "screen" | "window" | "area";

/**
 * Whether the panel is set up to record or to take a screenshot.
 *
 * Orthogonal to `ScreenMode`, which is *what* is being captured: all three —
 * a display, a window, a dragged region — are shot the same way they are
 * recorded, through the same picker. This only decides what the confirm button
 * does, and therefore which half of the panel is relevant: a camera bubble, a
 * microphone and a teleprompter are about footage, and nothing to do with a
 * still frame.
 *
 * `"photo"` rather than `"screenshot"`, so it reads as the pair it is beside
 * `"video"` — two words of the same kind, which is what the switch in the panel
 * shows.
 */
export type CaptureMode = "video" | "photo";

/** What the app does with a take once recording stops. */
export type AfterRecording = "editor" | "finder" | "nothing";

/** Setup the panel remembers between recordings. */
export interface RecordingPreferences {
  mode: ScreenMode;
  /**
   * Record, or take a screenshot.
   *
   * Remembered like the mode, and for the same reason: which of the two
   * somebody is doing is a choice they make before they think about Prequel at
   * all, and resetting it every launch would mean reaching for the switch
   * before every shot.
   *
   * A flat leaf like everything else here. Nothing about the camera, the
   * microphone or the prompter is cleared when this is `"photo"` — the panel
   * stops *offering* them and the capture ignores them, so switching back finds
   * the setup exactly as it was left.
   */
  captureMode: CaptureMode;
  /** `deviceId` of the chosen camera, or null when the camera is off. */
  cameraId: string | null;
  /**
   * Label of the chosen camera, stored alongside its id.
   *
   * The label is the durable half of the pair, and it does two jobs. Chromium's
   * `deviceId` is salted and does not survive a restart, so a stored id stops
   * matching and the choice would be silently forgotten; and the id means
   * nothing to AVFoundation, whereas the label *is* `localizedName` on both
   * sides. So the panel restores the choice by label, heals the id back from
   * the current session, and hands the recorder the label.
   */
  cameraLabel: string | null;
  /** `deviceId` of the chosen microphone, or null when the mic is off. */
  micId: string | null;
  /** Label of the chosen microphone. Durable where the id is not — see above. */
  micLabel: string | null;
  /**
   * Note the moment and the class of each key press, for typing sounds.
   *
   * On by default. What a recording keeps of a key is a time and one of five
   * classes — letter, space, Return, Delete, modifier — never which letter;
   * `shared/manifest.ts` `KeyPress` is the whole of it. Off leaves only the
   * coarse typing spans the pointer hides behind, and the editor's Sounds
   * section then offers clicks alone.
   */
  captureKeys: boolean;
  /**
   * Note the shortcut chords, so the editor can show them on the picture.
   *
   * On by default, and a different question from `captureKeys`: that one
   * keeps how many keys and what sort, this one keeps *which*. Only a press
   * carrying Command, Control or Option is kept — so ⌘V is noted and nothing
   * anybody types is, with or without Shift. `shortcut` in
   * `crates/prequel-capture/src/clicks.rs` is the whole of the rule.
   *
   * Off leaves a recording with no record of which keys were pressed at all,
   * and the editor's Keyboard section then has nothing to draw.
   */
  captureShortcuts: boolean;
  /**
   * Record what the Mac is playing losslessly.
   *
   * Off by default. The system track is read back and re-encoded by the export,
   * so AAC here compresses the Mac's own sound twice before anyone hears it —
   * inaudible on speech and app sounds, audible on music. FLAC costs roughly
   * five times the disk for that track and spends it once.
   *
   * Off rather than on because most recordings are a voice over an app, where
   * the second compression cannot be heard and the disk can: defaulting it on
   * would charge every screen recording for a problem only music has.
   *
   * A flat leaf like everything else here, and the microphone deliberately has
   * no partner setting: its cleaned-up copy is a third generation and a
   * separate question.
   */
  losslessSystemAudio: boolean;
  /**
   * Where the user last put the camera bubble, as the *centre* of the circle
   * in screen points.
   *
   * The centre rather than a corner: resizing the bubble grows it from the
   * middle, so a corner would drift every time the size changed. Null until it
   * has been dragged, which is what keeps the default corner placement.
   */
  cameraPosition: { x: number; y: number } | null;
  /**
   * The global start/stop chord, as an Electron accelerator.
   *
   * Stored in the canonical spelling `normaliseAccelerator` produces, so a
   * rebind to the chord already in use compares equal instead of looking like
   * a conflict. Main is the only thing that registers it; every surface that
   * *draws* it reads this and formats it, rather than carrying its own copy.
   *
   * The default is ⇧⌘5, which macOS gives to its own screenshot toolbar. Prequel
   * switches that off to hold it and switches it back on when the shortcut moves
   * or the app quits — `main/system-hotkeys.ts` is where that happens and why.
   */
  toggleShortcut: string;
  /**
   * Pause and resume, while a take is running.
   *
   * Stored and spelled the same way as `toggleShortcut`, and rebindable for the
   * same reason.
   *
   * **The default has three modifiers on purpose.** It was ⇧⌘P, which is the
   * command palette in VS Code, Cursor, Sublime Text and Zed and a private
   * window in Firefox — so Prequel broke that key in the one application its
   * users are most likely to be recording, and the person who reported it had
   * been through their keymap, their profiles and every extension first.
   *
   * ⌃⇧⌘ and a letter is close to unclaimed: the only chords macOS puts in that
   * space are ⌃⇧⌘3 and ⌃⇧⌘4, which are digits. ⌃⌥ was the obvious alternative
   * and is worse — it is VoiceOver's own modifier, so a chord there is taken
   * from every VoiceOver user rather than from one editor.
   *
   * None of this can be checked. `globalShortcut.register` reports only
   * whether *this* process holds a chord, never another app — see the note at
   * the top of `main/shortcuts.ts` — so the real protection is that it is held
   * for the length of a take and can be moved.
   */
  pauseShortcut: string;
  /** Seconds counted down before capture starts. Zero begins immediately. */
  countdown: number;
  /**
   * Where recordings are written, or null for `~/Movies/Prequel`.
   *
   * Null rather than the resolved path, so the default follows the home
   * directory instead of being frozen into the file on first launch.
   */
  saveDirectory: string | null;
  /** What happens when a recording stops. */
  afterRecording: AfterRecording;
  /**
   * Whether the prompter shows while the panel is up.
   *
   * Flat leaves rather than a `teleprompter: {…}` group, for the reason
   * every setting here is flat: a group makes "is this set?" mean "is
   * anything in this group set?", and every per-control reset goes wrong.
   */
  teleprompter: boolean;
  teleprompterMode: TeleprompterMode;
  teleprompterSize: TeleprompterSize;
  teleprompterWidth: TeleprompterWidth;
  /**
   * Lines of script on show, between `TELEPROMPTER_MIN_LINES` and
   * `TELEPROMPTER_MAX_LINES`. Dragged by the handle under the island.
   *
   * Separate from `teleprompterSize`, which sets how big the text is: the two
   * answer different questions — how far away can I read it, and how much of
   * what is coming do I want to see.
   */
  teleprompterLines: number;
  /** Words per minute, for auto-scroll. Speech runs 120–160. */
  teleprompterSpeed: number;
  /**
   * The display the island goes on, by macOS's name for it, or null to
   * follow the camera — the built-in display while the lid is open.
   *
   * The name rather than the id, for the reason the camera is stored by
   * label: ids are handed out per connection, and a stored one stops matching
   * the next time the monitor is plugged in. A name that no longer matches
   * falls back to following the camera.
   */
  teleprompterDisplay: string | null;
  /**
   * Whether the welcome flow has been finished.
   *
   * Not recording setup, and the only thing in here that is not — but this file
   * is where the app already keeps what it remembers between launches, and a
   * second store for one boolean would be a second thing to load, sanitise and
   * keep in step. Missing permissions open the welcome window whatever this
   * says; the flag is what stops it opening a second time for someone who has
   * already granted everything.
   */
  welcomed: boolean;
  /**
   * How the Exports pane lays its files out.
   *
   * Kept here rather than in the window, because the window is reloaded — by a
   * navigation, by a rebuild in dev — and a layout that resets every time reads
   * as the toggle not having worked. Flat, like every leaf in this file.
   */
  exportsView: LibraryView;
  /**
   * The same, for Projects.
   *
   * Its own leaf rather than one setting shared by both panes: they hold
   * different things and are read for different reasons — a recording is found
   * by looking at it, an export by reading what it is called — so somebody who
   * wants tiles in one and rows in the other is not confused.
   */
  projectsView: LibraryView;
  /**
   * The language people speak in, as BCP-47 — what captions are transcribed in
   * and what the teleprompter listens for. Null follows the Mac's own.
   *
   * Remembered rather than asked per recording: whoever records in Spanish on
   * an English Mac does it every time, and picking it again on every recording
   * would mean an English pass first, every time, thrown away.
   */
  speechLanguage: string | null;
}

export const DEFAULT_PREFERENCES: RecordingPreferences = {
  mode: "screen",
  captureMode: "video",
  cameraId: null,
  cameraLabel: null,
  micId: null,
  micLabel: null,
  captureKeys: true,
  captureShortcuts: true,
  losslessSystemAudio: false,
  cameraPosition: null,
  toggleShortcut: "Shift+Cmd+5",
  pauseShortcut: "Ctrl+Shift+Cmd+P",
  countdown: 3,
  saveDirectory: null,
  afterRecording: "editor",
  teleprompter: false,
  teleprompterMode: "voice",
  teleprompterSize: "medium",
  teleprompterWidth: "normal",
  teleprompterLines: 4,
  teleprompterSpeed: 140,
  teleprompterDisplay: null,
  welcomed: false,
  exportsView: "list",
  projectsView: "grid",
  speechLanguage: null,
};

/**
 * How the prompter moves.
 *
 * `voice` follows what is said; `timed` scrolls at `teleprompterSpeed`;
 * `manual` moves only on the keys. Voice is the default and falls back to
 * timed on a machine with no on-device speech model — reported through
 * `TeleprompterState.listening`, never by rewriting the preference.
 */
export type TeleprompterMode = "voice" | "timed" | "manual";
export type TeleprompterSize = "small" | "medium" | "large";
export type TeleprompterWidth = "narrow" | "normal" | "wide";

/** Width of the island's visible panel, in points. */
export const TELEPROMPTER_WIDTHS: Record<TeleprompterWidth, number> = {
  narrow: 440,
  normal: 560,
  wide: 720,
};

/** Text size, in CSS pixels. Semibold, so it reads from arm's length. */
export const TELEPROMPTER_SIZES: Record<TeleprompterSize, number> = {
  small: 18,
  medium: 20,
  large: 24,
};

/**
 * How many lines of script the island shows, at each end of the handle.
 *
 * The height is dragged in whole lines rather than pixels: a line is the unit
 * the reader actually gets, and a height between two of them would show a
 * band of a line sliced off at the fade, which reads as a clipped panel
 * rather than a chosen size. Two is the fewest that still shows what comes
 * next — the reading line plus one — and eight is where the island starts
 * covering the top of what is being recorded.
 */
export const TELEPROMPTER_MIN_LINES = 2;
export const TELEPROMPTER_MAX_LINES = 8;

/** Line height as a multiple of the text size. */
export const TELEPROMPTER_LEADING = 1.35;

/** Footer strip under the text: meter, progress, mode. */
export const TELEPROMPTER_FOOTER = 22;

/** Padding inside the island, around the text. */
export const TELEPROMPTER_PADDING = 14;

/**
 * How long the island takes to slide up before its window is hidden.
 *
 * Main waits this long between telling the island and hiding the window;
 * the renderer's exit animation is exactly this long. A longer animation
 * would be cut off, a shorter one would leave a blank window on screen.
 */
export const TELEPROMPTER_EXIT_MS = 200;

/** Gap between the menu bar and the island on a display with no notch. */
export const TELEPROMPTER_TOP_GAP = 8;

/**
 * The island's visible height, in points.
 *
 * Main sizes the window with it and the island draws to it, so it lives here
 * for the reason `PANEL_INSET` does: the two drifting apart clips the last
 * line or leaves a dead band under the footer. `notchHeight` is the strip the
 * island shares with the notch on a display that has one, and zero elsewhere.
 */
export function teleprompterHeight(
  size: TeleprompterSize,
  notchHeight: number,
  lines: number,
): number {
  const text = lines * TELEPROMPTER_SIZES[size] * TELEPROMPTER_LEADING;
  return Math.round(notchHeight + TELEPROMPTER_PADDING * 2 + text + TELEPROMPTER_FOOTER);
}

/**
 * Where the microphone stands with the prompter.
 *
 * `unavailable` is a machine with no on-device model for the locale;
 * `denied` is Speech recognition refused in System Settings. Both are shown
 * in the island's footer and both mean auto-scroll is what happens instead.
 */
export type ListeningState = "off" | "starting" | "on" | "denied" | "unavailable" | "failed";

/**
 * What the island needs that `DockState` does not already carry.
 *
 * The preferences — mode, size, width, speed — stay in `DockState`, which
 * every window already receives; copying them here would be two places to
 * keep in step. The position is *not* here either: it moves several times a
 * second and goes to the island alone on `teleprompter:position`.
 */
export interface TeleprompterState {
  script: string;
  /** Whether auto-scroll or listening is paused by the key. */
  paused: boolean;
  listening: ListeningState;
  /**
   * Which display the island is on, so the island can draw a notch or not.
   * Null until it has been shown.
   */
  notch: { height: number; width: number } | null;
}

export const IDLE_TELEPROMPTER: TeleprompterState = {
  script: "",
  paused: false,
  listening: "off",
  notch: null,
};

/** The island's moving parts, sent to it alone. */
export interface TeleprompterPosition {
  /** Index of the next word to read. */
  position: number;
  /** The follower has not matched anything for a while. */
  lost: boolean;
  /**
   * Microphone level, 0–1.
   *
   * Not drawn: the footer showed it as three bars, and a breathing dot said
   * "listening" more plainly than a meter did. Still reported, because the
   * engine measures it for nothing and a meter is a cheap thing to bring back.
   */
  level: number;
}

/** How the keys move the position. */
export type TeleprompterJump = { to: number } | { sentences: number } | { to: "top" };

/**
 * The prompter's keys, bound only while the island is up.
 *
 * Fixed rather than rebindable, and here rather than in `main/shortcuts.ts`
 * because the settings pane draws them. Every one carries Control and Option:
 * plain arrows, and Option-arrows, are how text is moved through in the very
 * editor the reader is likely to be recording, and the island — a
 * non-activating panel that never has the keyboard — can only take keys from
 * the app in front.
 */
export const TELEPROMPTER_SHORTCUTS = {
  previous: "Ctrl+Alt+Up",
  next: "Ctrl+Alt+Down",
  pause: "Ctrl+Alt+Space",
  top: "Ctrl+Alt+0",
} as const;

export interface MediaDevice {
  deviceId: string;
  label: string;
}

/**
 * A device label with Chromium's USB ids stripped — `"FaceTime HD Camera
 * (05ac:8514)"` becomes `"FaceTime HD Camera"`.
 *
 * Chromium builds `MediaDeviceInfo.label` by appending those ids to the name
 * the system uses. They are noise in the panel, and they are the reason a
 * label never compares equal to AVFoundation's `localizedName` — so the same
 * rule has to serve both the display and the lookup.
 */
export function withoutDeviceIds(label: string): string {
  return label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, "").trim();
}

/**
 * Transparent margin, in points, between a floating window's edge and the
 * control drawn inside it.
 *
 * macOS shapes a window's own shadow to the window *rectangle*, so a pill or a
 * circle gets a square shadow around it. The shadow is therefore drawn in CSS
 * instead, and this is the room it needs. Main sizes the windows with it and
 * the renderer insets the content by it, so it has to live somewhere both can
 * see.
 */
export const PANEL_INSET = 18;

/** Height of the panel itself, in points. Both views share it. */
export const PANEL_HEIGHT = 44;

/**
 * The quick view's card, before its inset, in points.
 *
 * Wide enough that a 16:9 frame inside it is still readable at a glance — the
 * question the card answers is "is that the take I meant", and nothing finer
 * than that — and small enough to sit in the corner of a laptop screen
 * without covering what was recorded. It was half as wide again, which is a
 * window rather than a card: the capture is a whole screen, and at any size
 * this side of a window it is a thumbnail of one either way.
 *
 * Here rather than in the window that uses it, for the reason `PANEL_HEIGHT`
 * is here: the gallery draws the same card at the same size, and a second set
 * of numbers would be a documentation screenshot of a window the app does not
 * have.
 */
export const QUICK_VIEW_WIDTH = 288;
export const QUICK_VIEW_HEIGHT = 192;

/**
 * The transparent margin around the quick view's card, in points.
 *
 * `PANEL_INSET`'s job for this one window, and more than twice the size,
 * because the shadow is a different shadow: the dock's is a 8px blur that says
 * "this is a panel", and the card's is a wide soft one that says "this is
 * sitting on your desktop". macOS shapes a window's own shadow to its
 * rectangle, so the shadow is drawn in CSS and this is the room it needs —
 * short of it and the blur is cut off in a straight line down the side of the
 * card, which reads as a rendering fault rather than as a cropped shadow.
 *
 * Main sizes the window with it, `overCard` measures the clickable rectangle
 * with it, and the renderer insets the card by it.
 */
export const QUICK_VIEW_MARGIN = 40;

/**
 * The transparent band above the dock's panel, replacing `PANEL_INSET` on
 * that one side.
 *
 * The panel's tooltips are drawn here. They are DOM inside the dock's window,
 * and the window is exactly the panel plus its inset — so a label placed above
 * a button is clipped to a sliver unless the window stands taller than the
 * panel by the label's height. Sized for one line of 11px text, its padding
 * and hairline, a 6px gap, and the 3px it eases in over — with a little to
 * spare, since the row's buttons start 7px below the panel's top edge.
 *
 * Main sizes the window with it and the renderer insets the panel by it, for
 * the reason `PANEL_INSET` lives here: the two drifting apart clips the
 * label or leaves a dead band above the panel.
 */
export const DOCK_HEADROOM = 32;

/**
 * A drop-up the panel wants opened, as main needs it to build the menu.
 *
 * The menu is native — an `NSMenu` through Electron's `Menu.popup` — so main
 * builds it, but it cannot build it from `DockState`. The device lists live in
 * the dock *renderer* (`useMediaDevices`), not in main, and Chromium only fills
 * in device labels for a renderer that has already opened a stream: main has no
 * list of its own to draw from. So the dock hands over the list it already
 * has, and gets back what was picked in it.
 *
 * `anchor` is the top-left of the control that opened it, in dock-window
 * coordinates, which is the frame `Menu.popup` takes. Keeping the menu on the
 * screen is AppKit's job from there.
 */
export type DockMenu =
  | {
      kind: "camera" | "microphone";
      anchor: { x: number; y: number };
      devices: MediaDevice[];
      /** `null` means the device is switched off. */
      selectedId: string | null;
    }
  | { kind: "permissions"; anchor: { x: number; y: number }; missing: PermissionId[] }
  | {
      kind: "teleprompter";
      anchor: { x: number; y: number };
      /** Whether the prompter is showing. Off is an item in this menu. */
      enabled: boolean;
      mode: TeleprompterMode;
      size: TeleprompterSize;
      /**
       * The displays to offer, by name, and which is chosen (null: follow
       * the camera). Filled in by main on the way to the menu — the renderer
       * sends the list empty, since only main can see the displays.
       */
      displays: string[];
      display: string | null;
    };

/**
 * What was chosen in a drop-up.
 *
 * Handed back to the renderer that opened the menu rather than acted on in
 * main, because the renderer owns both halves of every outcome: the device
 * choice is a preference write it already makes for the toggle beside the
 * chevron, and a permission request has to go through its `usePermissions`,
 * which is what refreshes the warning — main asking macOS directly would grant
 * the permission and leave the panel's alert exactly where it was.
 */
export type DockMenuPick =
  | { kind: "camera" | "microphone"; device: MediaDevice | null }
  | { kind: "permission"; id: PermissionId }
  | { kind: "relaunch" }
  | { kind: "teleprompterEdit" }
  | { kind: "teleprompterEnabled"; enabled: boolean }
  | { kind: "teleprompterMode"; mode: TeleprompterMode }
  | { kind: "teleprompterSize"; size: TeleprompterSize }
  | { kind: "teleprompterDisplay"; display: string | null };

/** What the panel is currently showing. */
export type DockView = "setup" | "recording";

/** A region of a display, in points relative to that display's origin. */
export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The capture the panel is set up to make. */
export interface PendingSelection {
  mode: ScreenMode;
  target: Target;
  /** Set for area mode: the sub-region of the display to capture. */
  crop: Region | null;
  /** Human-readable summary for the panel, e.g. "Safari — Inbox". */
  label: string;
}

export const IPC_CHANNELS = {
  appInfo: "app:info",
  /** Every permission's current state, in one call. */
  permissionStates: "permissions:list",
  /** Asks macOS for one, and answers with every state afterwards. */
  requestPermission: "permissions:request",
  /** Whether macOS starts Prequel at login. */
  loginItem: "app:loginItem",
  /** Adds or removes the login item. */
  setLoginItem: "app:setLoginItem",
  /** Main → renderer: macOS may have changed it while a window sat open. */
  loginItemChanged: "app:loginItemChanged",
  /** Renderer → main: rebind the global start/stop chord. */
  setShortcut: "shortcut:set",
  setPauseShortcut: "shortcut:set-pause",
  /** Renderer → main: stop the recording and delete it. */
  sessionDiscard: "session:discard",
  /** Quits and comes back, which is what a new Screen Recording grant needs. */
  relaunchApp: "app:relaunch",
  /** The welcome flow finished. */
  welcomeDone: "welcome:done",
  listSources: "sources:list",
  sessionState: "session:state",
  sessionStart: "session:start",
  sessionStop: "session:stop",
  sessionTogglePause: "session:togglePause",
  revealRecordings: "library:reveal",
  closePopover: "popover:close",
  selectionChoose: "selection:choose",
  selectionCancel: "selection:cancel",
  /**
   * Renderer → main: the countdown has started, so open the camera now.
   *
   * The three seconds the countdown is on screen are the only warm-up an
   * `AVCaptureSession` gets — opened when recording starts instead, it writes a
   * dark second or two before the sensor settles. Main cannot infer this
   * moment: the countdown lives entirely in the selection renderer, and until
   * now it only ever said anything when it finished.
   */
  selectionCountdown: "selection:countdown",
  /** Main → selection renderer, once per overlay, and again on every refresh. */
  selectionSetup: "selection:setup",
  /**
   * Selection renderer → main: what should I be showing?
   *
   * The push above is sent when the page finishes loading, and the view behind
   * it is a `lazy()` chunk that has not been fetched by then — so it arrives
   * before anything is listening and `ipcRenderer` does not keep it. Window
   * mode hid that, because its refresh interval sends another a second later;
   * screen and area send exactly one, and losing it left a dimmed overlay with
   * no region to drag and no button to press.
   */
  selectionAskSetup: "selection:askSetup",
  chooseMode: "dock:chooseMode",
  startRecording: "dock:startRecording",
  /** Renderer → main: record, or take a screenshot. */
  preferences: "prefs:get",
  updatePreferences: "prefs:update",
  ensureDeviceAccess: "devices:ensureAccess",
  /** Renderer → main: open a drop-up. Resolves with what was picked, or `null`. */
  dockMenu: "dock:menu",
  /** Renderer → main: the panel's natural width, so the window can match it. */
  dockWidth: "dock:width",
  /** The library asking for the recording panel, and to get out of the way. */
  workspaceRecord: "workspace:record",
  /** Renderer → main: the camera preview failed, or recovered. */
  cameraError: "dock:cameraError",
  /**
   * Main → the bubble: whether the cursor is over it. The bubble is a drag
   * region, and a drag region gets no mouse events, so it cannot tell.
   */
  cameraHover: "camera:hover",
  /** Main → renderer broadcast. */
  dockChanged: "dock:changed",
  /**
   * The quick view: what it is showing, on request.
   *
   * Asked for rather than pushed on load, for the reason `workspaceReady`
   * exists: the view is a `lazy()` chunk that is not listening when the page
   * finishes loading, and a capture pushed then lands on nobody.
   */
  quickViewState: "quickview:state",
  /** Main → the quick view: a different capture, or none. */
  quickViewChanged: "quickview:changed",
  /** Quick view → main: dismiss me. */
  quickViewClose: "quickview:close",
  /** Quick view → main: open this capture in the editor. */
  quickViewEdit: "quickview:edit",
  /** Quick view → main: bring the panel back to add another take to it. */
  quickViewAddClip: "quickview:addClip",
  /**
   * Quick view → main: export this capture as it stands, into Downloads.
   *
   * No save sheet and no editor. A video is rendered with the first cut the
   * editor would have made, a screenshot is the picture itself — see
   * `main/quick-export.ts`. Progress arrives on `exportProgress` with every
   * other export's.
   */
  quickViewExport: "quickview:export",
  /** Quick view → main: put the capture on the pasteboard. */
  quickViewCopy: "quickview:copy",
  /** Quick view → main: show the finished file in Finder. */
  quickViewReveal: "quickview:reveal",
  /** The prompter's script and listening state, on request. */
  teleprompterState: "teleprompter:state",
  /** Main → renderer broadcast: script, pause or listening changed. Rare. */
  teleprompterChanged: "teleprompter:changed",
  /**
   * Main → the island only: where the reader is.
   *
   * Several times a second while someone reads, which is why it is not on the
   * broadcast — every window would wake for a number only one of them draws.
   */
  teleprompterPosition: "teleprompter:position",
  /** Script window → main: the text, on every edit. */
  teleprompterSetScript: "teleprompter:setScript",
  /** Renderer → main: bring up the script window. */
  teleprompterOpenScript: "teleprompter:openScript",
  /** Renderer → main: move the position — a word, a sentence, or the top. */
  teleprompterJump: "teleprompter:jump",
  teleprompterTogglePause: "teleprompter:togglePause",
  /**
   * Island → main, one-way: I have mounted, send me where the reader is.
   *
   * The position is pushed rather than fetched so it never has to live in the
   * broadcast state — and, as with `workspaceReady`, the island is a `lazy()`
   * chunk that is not listening when the page finishes loading.
   */
  teleprompterReady: "teleprompter:ready",
  /**
   * Island → main, one-way: the resize handle is held, or has been let go.
   *
   * The island is click-through everywhere the panel is not, decided by
   * polling the cursor against the panel's drawn height — so dragging the
   * handle *downwards* takes the cursor past that height and the window goes
   * click-through mid-drag, which drops the pointer and leaves the height
   * wherever it had got to. While the handle is held the hit test answers
   * yes for the whole window instead.
   */
  teleprompterGrab: "teleprompter:grab",
  /**
   * Main → the island only: it is being shown, or is about to be hidden.
   *
   * The island slides down on show and up on hide, and the renderer stays
   * mounted across both, so it has to be told. `false` arrives
   * `TELEPROMPTER_EXIT_MS` before the window goes, which is the slide's length.
   */
  teleprompterVisible: "teleprompter:visible",
  /** Main → renderer broadcast. */
  sessionChanged: "session:changed",
  /**
   * Editor renderer → main: the recording at this route, please.
   *
   * The route carries the recording's folder *name*, never its path — the same
   * identifier `prequel-media://` uses, resolved by main against the recordings
   * directory and refused if it lands outside. A path in a URL would put the
   * user's home directory in the window's address.
   *
   * This is also the moment main learns where the window has gone: the answer
   * commits the switch, flushing the edit being left behind before the next
   * recording loads.
   */
  editorSession: "editor:session",
  /**
   * Editor renderer → main: the rest of the recording, once it is on screen.
   *
   * A second call rather than more of the first, because the first is what the
   * editor is waiting on and this is not: the probe walks every media file and
   * the background may be a screenshot of the desktop or a download. Asked for
   * once the editor exists, so those arrive into a window that already has a
   * timeline, a panel and a transport. See `SessionDetails`.
   */
  editorSessionDetails: "editor:sessionDetails",
  /**
   * Renders the voices of one keyboard or mouse, by id.
   *
   * A separate call from the session because a bank is a few megabytes and
   * a project may name any of six; the editor asks for the ones it needs,
   * when it needs them, and main caches each.
   */
  editorSoundBank: "editor:soundBank",
  /**
   * A ready-mixed listen of one keyboard or mouse, by id.
   *
   * Separate from `editorSoundBank` because the picker's play button wants a
   * whole demo to start playing, not a bank of voices to place cues against.
   */
  editorSoundSample: "editor:soundSample",
  /**
   * Editor renderer → main: I have left the recording I was showing.
   *
   * Called from the route's own cleanup. Main flushes the held project and
   * forgets it, which is what keeps `editor-project`'s pending map from
   * outliving the screen it belongs to: a stale entry there is what a later
   * open, or a rename, would read in preference to the file on disk.
   */
  editorLeave: "editor:leave",
  /**
   * Editor renderer → main: put the panel back, I want to record more into this
   * recording.
   *
   * The renderer flushes its edit before asking, and main flushes again on this
   * side — the merge appends a clip to `project.json`, and a debounced save
   * landing after that would write the pre-merge project back over it.
   */
  editorAddRecording: "editor:addRecording",
  /**
   * Editor renderer → main: bring a video in from outside as another clip.
   *
   * `editorAddRecording`'s sibling, and it flushes for the same reason: an
   * import appends a clip to `project.json` the moment the copy finishes, and a
   * debounced save landing after that would write the pre-import project back
   * over it. What comes back says whether anything was added, so the editor can
   * tell a dismissed picker from a file it could not read.
   */
  editorImportVideo: "editor:importVideo",
  /**
   * Main → the editor: read this recording again.
   *
   * Carries the recording's name so an editor showing a different one ignores
   * it. The route does not change across an extend — it is the same recording —
   * so navigating to it would remount nothing and the editor would go on showing
   * a manifest one take out of date.
   */
  editorReload: "editor:reload",
  editorSaveProject: "editor:saveProject",
  /**
   * Editor → main: the cleaned version of this microphone file, please.
   *
   * Makes it if it is not already on disk, and answers with the name and URL
   * either way — so the editor asks the same question on a settings change and
   * on a reopen, and only the first one costs anything.
   */
  editorCleanMic: "editor:cleanMic",
  editorPeaks: "editor:peaks",
  editorWallpaper: "editor:wallpaper",
  editorPickImage: "editor:pickImage",
  editorPickWatermark: "editor:pickWatermark",
  editorPresetImage: "editor:presetImage",
  /**
   * Copies an audio file the user chose into the recording, for the music row.
   *
   * Beside the image pickers rather than with the music catalogue below: this
   * one opens a dialog and touches no network, which is the opposite of what
   * the two `music:*` channels do.
   */
  editorPickAudio: "editor:pickAudio",
  /**
   * Caption bitmaps, drawn in the renderer and written by main.
   *
   * The renderer is the only side with a font engine and main is the only side
   * with a filesystem, so a cue crosses here as pixels rather than as text.
   */
  /**
   * The hosted background catalogue, and the pictures in it.
   *
   * Every one of these is a main-process call because the editor's CSP is
   * `connect-src 'self' prequel-media:` — a window cannot reach the API at all.
   */
  backgroundsCatalogue: "backgrounds:catalogue",
  backgroundsThumbnail: "backgrounds:thumbnail",
  backgroundsEnsure: "backgrounds:ensure",
  /**
   * The drawn backgrounds: the hosted list of styles and palettes, and the
   * file one of them has been rasterised into.
   *
   * The bytes travel renderer → main, which is the other way round from every
   * other picture here. A drawing needs a rasteriser and main has none; a file
   * needs a filesystem and a window has none.
   */
  /**
   * The hosted music library, and the files in it.
   *
   * Here for the reason the backgrounds are: the renderer cannot reach the API,
   * so it asks over IPC and plays the result back through `prequel-media:`.
   */
  musicCatalogue: "music:catalogue",
  musicEnsure: "music:ensure",
  wallpapersCatalogue: "wallpapers:catalogue",
  wallpapersWrite: "wallpapers:write",
  fontsCatalogue: "fonts:catalogue",
  fontsEnsure: "fonts:ensure",
  /**
   * Workspace renderer → main: I am mounted, send me what I should show.
   *
   * Rather than main pushing on `did-finish-load`. Every view is a `lazy()`
   * chunk, so the page finishes loading a tick or two before the component that
   * listens exists — and `ipcRenderer` keeps nothing for a listener that is not
   * there yet. That lost the section, the arriving recording and its session all
   * at once, which is a window that opens on the library after a take.
   */
  workspaceReady: "workspace:ready",
  scenePresetsList: "scenePresets:list",
  scenePresetsSave: "scenePresets:save",
  scenePresetsRename: "scenePresets:rename",
  scenePresetsDelete: "scenePresets:delete",
  scenePresetsApplyImage: "scenePresets:applyImage",
  scenePresetsApplyWatermark: "scenePresets:applyWatermark",
  editorWriteBitmap: "editor:writeBitmap",
  editorWriteBitmaps: "editor:writeBitmaps",
  editorHaveBitmaps: "editor:haveBitmaps",
  editorSweepBitmaps: "editor:sweepBitmaps",
  /**
   * The local library.
   *
   * Named for the screen rather than for the window, because the window shows
   * two things and only one of them is a list of these.
   */
  projectsList: "projects:list",
  /**
   * Main → renderer: go to this route.
   *
   * The renderer navigates itself for anything the user clicks. This is for the
   * moves it cannot know about: the tray opening a recent recording, a finished
   * capture opening its take, and deleting the recording on screen taking the
   * window off it. All of those happen in main, to a window already loaded.
   */
  workspaceNavigate: "workspace:navigate",
  projectsRename: "projects:rename",
  projectsDelete: "projects:delete",
  /**
   * Several at once, behind one confirmation.
   *
   * Its own channel rather than the renderer calling the one above in a loop:
   * that would put a sheet in front of the user for every recording in the
   * selection, and the fifth of six is dismissed without being read.
   */
  projectsDeleteMany: "projects:deleteMany",
  /** Renderer → main: cache a still the grid just made. */
  projectsSavePoster: "projects:savePoster",
  /**
   * Everything the grid needs to draw one recording as its edit looks.
   *
   * Deliberately not `editorSession`: that one enters the recording in
   * `workspace` — which is what the held save and the flush on leaving hang
   * off — so asking for it a dozen times to draw a dozen tiles would have the
   * library claim to be editing every one of them.
   */
  projectsComposition: "projects:composition",
  projectsDetails: "projects:details",
  /**
   * Every export this Mac has written, newest first.
   *
   * Its own ledger rather than a folder scan: an export goes wherever the save
   * dialog pointed — Downloads, the Desktop, an external drive — so there is no
   * one directory to read, and the only record that a file was ever an export
   * is the one main keeps when it writes one.
   */
  exportsList: "exports:list",
  /** Renderer → main: open a finished export in whatever plays it. */
  exportsOpen: "exports:open",
  /** Renderer → main: cache a still the Exports pane just made. */
  exportsSaveThumbnail: "exports:saveThumbnail",
  /**
   * Renderer → main, one-way: hands a listed export to a native drag.
   *
   * `on` and not `handle`, for the reason `export:drag` is — `startDrag` only
   * takes hold while the mouse is still down. No icon comes with it: main
   * already has the cached thumbnail, and the renderer only ever holds a URL
   * for it rather than the bytes Electron needs.
   */
  exportsDrag: "exports:drag",
  /**
   * Main → renderer: show this pane of the library.
   *
   * The tray's Settings item is the only sender. Everything else about which
   * pane is showing is the renderer's own business — but the tray has no way to
   * reach into it, and Settings has no window of its own any more.
   */
  workspaceSection: "workspace:section",
  /**
   * Asks where the export should be written, with a save dialog.
   *
   * Separate from `exportStart` rather than folded into it, because the two
   * answer different questions: this one can come back empty — the user changed
   * their mind in the sheet — and that is not a failed export, it is no export.
   * Rolling them together would mean `start` resolving successfully having done
   * nothing, which the dialog cannot tell from a render about to begin.
   */
  exportChoose: "export:choose",
  exportStart: "export:start",
  /**
   * Saves a screenshot the renderer has already drawn.
   *
   * One channel rather than a choose/start pair, unlike a video: there is
   * nothing to render after the sheet — the bytes travel with the request — so
   * the two questions the split exists to separate have the same answer here.
   * Resolves false when the sheet was dismissed, which is not a failure.
   */
  exportStill: "export:still",
  exportCancel: "export:cancel",
  /** Main → renderer broadcast. */
  exportProgress: "export:progress",
  /** Puts a finished export on the pasteboard as a file. */
  exportCopy: "export:copy",
  /**
   * Renderer → main, one-way: hands a finished export to a native drag.
   *
   * Not `invoke`. `webContents.startDrag` has to be called while the mouse is
   * still down, and a round trip through a promise is long enough that the
   * button is often already up by the time it lands — which reads as a drag
   * that simply does not start.
   */
  exportDrag: "export:drag",
  transcribeStart: "transcribe:start",
  transcribeLanguages: "transcribe:languages",
  transcribeCancel: "transcribe:cancel",
  /** Main → renderer broadcast. */
  transcribeProgress: "transcribe:progress",
  /** Who is signed in, as much of it as a window is allowed to know. */
  authState: "auth:state",
  /** Opens the browser and waits for the deep link to come back. */
  authSignIn: "auth:signIn",
  authSignOut: "auth:signOut",
  /** Opens the team's library in the default browser. */
  authOpenDashboard: "auth:openDashboard",
  /** Main → renderer broadcast, since several surfaces show the account. */
  authChanged: "auth:changed",
  /** Where the update check has got to. */
  updateState: "update:state",
  /** Renderer → main: look for a newer version now. */
  updateCheck: "update:check",
  /** Renderer → main: start fetching the version already found. */
  updateDownload: "update:download",
  /** Renderer → main: quit and install what has been downloaded. */
  updateInstall: "update:install",
  /** Renderer → main: bring up the update window, which has room to explain. */
  updateOpen: "update:open",
  /** Main → renderer broadcast: the window, the tray and Settings all show it. */
  updateChanged: "update:changed",
  /** Whatever is already known about the licence, with no network call. */
  licenceState: "licence:state",
  /** Asks the server and answers with what it said. Pressed Export triggers it. */
  licenceCheck: "licence:check",
  /** Opens the billing page in the browser. */
  licenceUpgrade: "licence:upgrade",
  /**
   * Renderer → main, fire and forget: the upgrade prompt went up.
   *
   * `send`, not `invoke`, and the only licence channel that is. Nothing is
   * being asked for and there is no answer to wait on — a window reporting
   * something main cannot see for itself. Main knows the verdict it returned
   * from `licence:check`; it does not know a window chose to put a dialog in
   * front of somebody because of it, and every check but this one leads
   * somewhere else.
   */
  licencePrompted: "licence:prompted",
  /** Main → renderer broadcast, when the verdict changes under a window. */
  licenceChanged: "licence:changed",
  /**
   * Sends a bug report typed into the editor.
   *
   * In main like every other remote call — the renderer's CSP forbids the
   * network — and it answers only once the report has actually been delivered,
   * because the dialog's whole job is to say whether somebody will read it.
   */
  feedbackSend: "feedback:send",
  /**
   * Sends the stars under a finished export, and any note with them.
   *
   * Separate from `feedbackSend` rather than a field on it: this one needs no
   * account, carries no log, and is answered by a number rather than a reply.
   * One channel taking both would have to be told which it was being used as.
   */
  feedbackRate: "feedback:rate",
  /** Uploads a finished export and answers with a link. */
  shareStart: "share:start",
  shareCancel: "share:cancel",
  /** Main → renderer broadcast. */
  shareProgress: "share:progress",
} as const;

/**
 * Which file a slice plays for one kind, and where that file's zero sits.
 *
 * A recording can be extended with another take, so "the screen track" is a
 * list of files laid end to end on one session clock and a source time alone no
 * longer names one.
 */
export interface ExportSliceMedia {
  /**
   * The manifest's `Segment.file_name`, relative to the recording's directory.
   *
   * Relative, and checked as such by the addon before it is joined: this is the
   * one renderer-supplied string in an export request that names a file on disk.
   */
  file: string;
  /**
   * Nanoseconds into the session at which this file's first sample lands.
   *
   * Per file rather than per track, which is the whole reason the four
   * request-level offsets went: take two's camera opens a couple of hundred
   * milliseconds after take two's screen, exactly as take one's did.
   */
  offset: MediaTime;
  /** The camera's matte, at the camera's own offset. Absent when there is none. */
  matte?: string;
}

/** One kept span, resolved and ready to render. */
export interface ExportSlice {
  /** Source-time range, in nanoseconds. */
  start: MediaTime;
  end: MediaTime;
  /**
   * Which file each kind plays for this slice.
   *
   * Resolved in the renderer rather than in Rust. A slice may never span a seam
   * between two takes, so exactly one segment per kind covers it — and resolving
   * it on this side keeps one implementation of the segment lookup, in
   * `editor/segments.ts`, where it is tested. A kind is absent when no take
   * recorded it over this slice, which the exporter renders as no picture and
   * silence rather than as the nearest take's.
   */
  media: Partial<Record<TrackKind, ExportSliceMedia>>;
  /**
   * The drawing plan for this slice, in absolute output pixels.
   *
   * Built by `shared/layout.ts`, which owns the geometry — the exporter
   * rasterises it rather than working any of it out again. Two implementations
   * of "where does the camera sit" is how a preview and an export come to
   * disagree.
   */
  plan: RenderPlan;
  /** Playback rate. 1 is unchanged; the exporter mirrors `timeline.ts`'s scaling. */
  speed: number;
  micVolume: number;
  systemVolume: number;
  /** A keyboard id from `KEY_SOUNDS`, or `"off"`. */
  keySound: string;
  keySoundVolume: number;
  /** A mouse id from `CLICK_SOUNDS`, or `"off"`. */
  clickSound: string;
  clickSoundVolume: number;
}

/**
 * What an export is written as.
 *
 * A format rather than a codec, because GIF is not one: it carries no audio and
 * is encoded on the CPU. The extension follows from this, and is worked out in
 * exactly one place — `exportFileName` in `main/export.ts`.
 */
export type ExportFormat = "h264" | "hevc" | "gif";

/**
 * Extensions an export is shown as a picture rather than played.
 *
 * A GIF, and the PNG a screenshot is written as. In the contract rather than
 * beside either reader because both of them need it — main, listing the Exports
 * pane, and the renderer, deciding what the export dialog points at the file —
 * and a `<video>` aimed at either shows nothing at all.
 */
const IMAGE_EXPORTS = [".gif", ".png"];

/** Whether a finished export is a picture rather than something to play. */
export function isImageExport(name: string): boolean {
  const lower = name.toLowerCase();
  return IMAGE_EXPORTS.some((suffix) => lower.endsWith(suffix));
}

/**
 * What a finished export is, as a media type.
 *
 * Off the same list `isImageExport` reads, because the two answers have to
 * agree: a file shown as a picture and uploaded as `video/mp4` is a share link
 * whose page puts a `<video>` on a PNG — a black rectangle with controls, no
 * error anywhere. The API only accepts the three below.
 */
export function exportContentType(name: string): "video/mp4" | "image/gif" | "image/png" {
  const lower = name.toLowerCase();
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".png")) return "image/png";
  return "video/mp4";
}

export interface ExportRequest {
  /** The recording's directory — where the source media is read from. */
  dir: string;
  /**
   * Absolute path of the file to write, as chosen in the save dialog.
   *
   * Comes from `exportChoose`, which is the only thing that ever builds one:
   * the extension has to agree with `format`, and a second place deciding it is
   * how a GIF comes to be written into a file called `.mp4`.
   */
  output: string;
  width: number;
  height: number;
  fps: number;
  format: ExportFormat;
  slices: ExportSlice[];
  /**
   * The recording's sound plan — `EditorSession.sound`, passed straight back.
   *
   * The same cues the preview played, so the export places the same voices
   * at the same moments. Null for a recording with nothing to play.
   */
  sound: SoundCues | null;
  /**
   * The music row, already on the finished video's clock.
   *
   * Flat, and in project time, because that is what a bed is — unlike every
   * other field here it is not resolved per slice. The exporter walks the mix
   * in output samples, which *is* project time, so a bed is mixed in wherever
   * the two overlap and crosses as many cuts as it reaches.
   */
  music: ExportMusic[];
}

/** One bed on the music row, as the exporter needs it. */
export interface ExportMusic {
  /**
   * Its name inside the recording's directory.
   *
   * The second renderer-supplied string in an export request that names a file
   * on disk, and checked as relative by the addon before it is joined — see
   * `ExportSliceMedia.file`.
   */
  file: string;
  /** Project time it begins at, in nanoseconds. */
  start: MediaTime;
  /** Project time it ends at. */
  end: MediaTime;
  /** Nanoseconds into the file that `start` plays. */
  offset: MediaTime;
  /** A plain multiply, the same arithmetic the preview's gain node does. */
  volume: number;
  fadeIn: MediaTime;
  fadeOut: MediaTime;
  /** Whether the file starts again when it runs out. */
  repeat: boolean;
}

export interface ExportProgress {
  stage: "preparing" | "rendering" | "finalising" | "done" | "failed" | "cancelled";
  framesDone: number;
  framesTotal: number;
  outputPath: string | null;
  error: { code: string | null; message: string } | null;
  /**
   * How big the finished file is, in bytes. Present only on `done`.
   *
   * Measured in main, where the file is. The renderer cannot stat a path — it
   * only ever sees the export through `prequel-media:` — and asking for the
   * size over HEAD afterwards would put a second round trip between the export
   * landing and the dialog being able to say anything about it.
   */
  bytes?: number;
  /**
   * A `prequel-media:` URL for the finished file. Present only on `done`.
   *
   * Built in main, because only main knows the id the export route registered
   * the file under — an export lives wherever the save dialog pointed, so the
   * route is an allow-list rather than a resolver and the renderer has no way
   * to name an entry in it.
   */
  url?: string;
}

/**
 * How a transcription is going.
 *
 * The same shape as `ExportProgress` in the one way that matters: completion is
 * a terminal stage on this channel rather than a resolved promise, so there is
 * one channel and no race between "finished" arriving twice by two routes.
 *
 * `preparing` covers everything before any audio has been read — asking for
 * permission, and fetching a speech model the machine does not have yet. It is
 * its own stage because the second of those is a download, and a bar that has
 * not moved for a minute needs to be able to say why.
 */
export interface TranscribeProgress {
  /** Which recording this is about; the editor ignores progress for others. */
  dir: string;
  stage: "preparing" | "transcribing" | "done" | "failed" | "cancelled";
  /**
   * How far through, 0-1, or null when the stage has no measure.
   *
   * Honest rather than invented: null draws an indeterminate bar, and a stage
   * that cannot say how far along it is reports null rather than a number that
   * sits still for a minute.
   */
  progress: number | null;
  error: { code: string | null; message: string } | null;
  /** Present only on `done`. */
  transcript?: Transcript;
}

/**
 * One background as the API describes it.
 *
 * `thumbnail` and `raw` are paths on the API rather than URLs the renderer
 * could use — it cannot reach the network. They are here because main needs
 * them and this is the shape the API sends.
 */
export interface BackgroundListing {
  id: string;
  label: string;
  category: string;
  /** The file name, which is what a project stores and what a recording holds. */
  file: string;
  md5: string;
  bytes: number;
  width: number;
  height: number;
  /** Drawn while the thumbnail is still being fetched. */
  blurhash: string;
  thumbnail: string;
  raw: string;
}

/**
 * One track in the hosted music library, as the API describes it.
 *
 * Re-declared here rather than imported from `@prequel/api`, as the
 * backgrounds and the fonts are: the HTTP shape is the contract, and a shared
 * package spanning the three apps would be the second reason to change
 * `shared/` that the rule exists to prevent.
 */
export interface MusicListing {
  id: string;
  label: string;
  category: string;
  /** The file name, which is what a project stores and a recording holds. */
  file: string;
  md5: string;
  bytes: number;
  /**
   * How long the track is, in nanoseconds.
   *
   * In the catalogue so the picker can show a length, and so a bed can be
   * placed at the right width the moment it is chosen — before the file has
   * finished downloading. The alternative is a bar that resizes itself under
   * the pointer a second after it appears.
   */
  duration: MediaTime;
  /** Who made it, where the licence asks for a credit. Empty where it does not. */
  attribution: string;
  /** A path on the API rather than a URL the renderer could use. */
  raw: string;
}

export interface MusicCatalogue {
  version: number;
  updated: string;
  categories: { id: string; label: string }[];
  tracks: MusicListing[];
}

/** An audio file copied into a recording, as the music picker needs it. */
export interface ImportedAudio {
  /** Its name inside the recording's directory. */
  file: string;
  /** The name it had on disk, which is what the picker shows. */
  label: string;
  /** Nanoseconds, from the probe. */
  duration: MediaTime;
}

export interface BackgroundsCatalogue {
  version: number;
  updated: string;
  categories: { id: string; label: string }[];
  backgrounds: BackgroundListing[];
}

/**
 * One hosted font family as the API describes it.
 *
 * Re-declared here rather than imported from `@prequel/api`, as the
 * backgrounds are: the HTTP shape is the contract, and a shared package would
 * be a second reason for either side to change.
 */
export interface FontVariantListing {
  /** 100 to 900, in hundreds. Only the weights that really exist are listed. */
  weight: number;
  italic: boolean;
  /** The file name, which is what the cache stores it under. */
  file: string;
  md5: string;
  bytes: number;
  /** A path on the API rather than a URL the renderer could use. */
  url: string;
}

export interface FontFamilyListing {
  /** What a project's `TextStyle.font` stores. */
  id: string;
  label: string;
  category: string;
  variants: FontVariantListing[];
}

export interface FontsCatalogue {
  version: number;
  updated: string;
  categories: { id: string; label: string }[];
  families: FontFamilyListing[];
}

/**
 * The signed-in account, as the renderer is allowed to see it.
 *
 * Redacted on purpose. The device token lives in `auth.json` in main and never
 * crosses this boundary — a window has no use for a bearer credential.
 *
 * No avatar URL either. The provider's photo is never drawn: the renderer's CSP
 * is `img-src 'self' data: prequel-media:`, so a remote picture is blocked and
 * renders an empty box, and the account may have no photo at all. Everyone gets
 * a marble generated from their address instead — see `components/Avatar.tsx`.
 */
export interface AuthAccount {
  name: string;
  email: string;
  /** The team a share would go to. Null until onboarding has run. */
  teamName: string | null;
}

/**
 * Whether anybody is signed in.
 *
 * `waiting` is its own state rather than a boolean beside `signed-out`: the
 * browser is open and the app is expecting a deep link, which can take as long
 * as the user takes and can end in nothing at all. A button that says "Sign in"
 * throughout that is a button people press twice.
 */
export type AuthState =
  { status: "signed-out" } | { status: "waiting" } | { status: "signed-in"; account: AuthAccount };

/** What to upload, and what to call it. */
/**
 * Whether this Mac may export.
 *
 * Five states rather than a boolean, because the four that are not "paid" want
 * four different things said to the user. `unknown` is the one that looks like
 * an omission and is not: signed in, never successfully checked — offline on a
 * first run — and the only safe reading of it is to let the export run.
 *
 * Derived in `main/licence.ts` from what `/v1/desktop/entitlement` returns. The
 * trial runs from the account's sign-up date, so it is not restarted by a
 * reinstall.
 */
export type Entitlement =
  | { status: "paid" }
  | { status: "trial"; daysLeft: number }
  | { status: "expired" }
  | { status: "signed-out" }
  | { status: "unknown" };

/** Whether a status is one that may export. */
export function mayExport(entitlement: Entitlement): boolean {
  return (
    entitlement.status === "paid" ||
    entitlement.status === "trial" ||
    entitlement.status === "unknown"
  );
}

/** One language captions can be transcribed in on this Mac. */
export interface SpeechLanguage {
  /** BCP-47. */
  id: string;
  /** False when macOS downloads the model the first time it is used. */
  installed: boolean;
}

/** What the captions panel offers, and which of it is in force. */
export interface SpeechLanguages {
  languages: SpeechLanguage[];
  /** What the next transcription runs in when nobody picks: the remembered one, or the Mac's. */
  current: string;
}

/**
 * What was said in the finished file, for the share page's chapters.
 *
 * Milliseconds into the *export*, not nanoseconds on the session clock: every
 * cut has already been applied and every word in cut-out footage is already
 * gone, so the API and the player never see the edit. `apps/api` validates
 * exactly this shape.
 */
export interface ShareTranscript {
  /** BCP-47, as the transcriber reported it. */
  language: string;
  words: { at: number; end: number; text: string }[];
}

export interface ShareRequest {
  /** Absolute path of the finished export. */
  path: string;
  /** A still for the library and the link preview, as a data URL. Optional. */
  poster: string | null;
  title: string;
  durationMs: number;
  width: number;
  height: number;
  /** What the Export dialog was set to, kept on the library row. */
  fps: number;
  /** The Quality picker: the shorter edge, or null for the frame's own size. */
  shortEdge: number | null;
  /** Null when the recording was never transcribed; the link then has no chapters. */
  transcript: ShareTranscript | null;
}

/**
 * How an upload is going.
 *
 * Bytes rather than a percentage, and the same reasoning as `ExportProgress`:
 * completion is a terminal stage on this channel rather than a resolved
 * promise, so there is one path for "finished" and nothing to race.
 */
export interface ShareProgress {
  /** Which export this is about; a dialog ignores progress for any other. */
  path: string;
  stage: "preparing" | "uploading" | "finalising" | "done" | "failed" | "cancelled";
  bytesSent: number;
  bytesTotal: number;
  /** Present only on `done`. */
  url: string | null;
  error: { code: string | null; message: string } | null;
}

/** An image copied into a recording, ready to be used as a background. */
export interface BackgroundImage {
  /** File name relative to the session directory, as `project.json` stores it. */
  path: string;
  /** A `prequel-media://` URL for the same file. */
  url: string;
}

/**
 * The result shape every handler returns for operations that can fail in ways
 * the UI should handle — a denied permission, nothing recording, a window that
 * closed. Rejecting instead would surface as an unhandled promise rejection
 * with no recovery path.
 */
export type IpcResult<T> =
  { ok: true; value: T } | { ok: false; code: string | null; message: string };

export type SessionStatus = "idle" | "starting" | "recording" | "paused" | "stopping";

export interface SessionState {
  status: SessionStatus;
  /** What is being recorded, once a recording is under way. */
  target: Target | null;
  /** Media milliseconds elapsed, excluding paused spans. */
  elapsedMs: number;
  outputPath: string | null;
  error: { code: string | null; message: string } | null;
  lastResult: (RecordingResult & { outputPath: string }) | null;
  /**
   * `CGWindowID`s of our own windows kept out of the recording.
   *
   * Surfaced because a silently-empty list is the failure mode here: the
   * recording still works, it just has Prequel's UI baked into it.
   */
  excludedWindowIds: number[];
}

export interface StartOptions {
  target: Target;
  /** Sub-region of the target to capture, in points. Null captures all of it. */
  crop?: Region | null;
  fps?: number;
  systemAudio?: boolean;
  /** Write the system track as FLAC. See `RecordingPreferences`. */
  losslessSystemAudio?: boolean;
  microphone?: boolean;
  /** Camera to record as its own track, by `localizedName`. */
  camera?: string | null;
  showCursor?: boolean;
  /** Keep per-press key timing for typing sounds. See `RecordingPreferences`. */
  captureKeys?: boolean;
  /** Keep the shortcut chords. See `RecordingPreferences`. */
  captureShortcuts?: boolean;
  /** `CGWindowID`s of our own windows, so they stay out of the recording. */
  excludedWindowIds?: number[];
}

/** A window as the picker overlay should draw it, in local CSS pixels. */
export interface PickerWindow {
  target: Target;
  rect: { x: number; y: number; width: number; height: number };
  /**
   * The owning app's icon as a data URL, when one could be found.
   *
   * A data URL rather than a path: the overlay runs in a sandboxed renderer
   * with no filesystem access, and an app bundle's icon is not a web-reachable
   * resource anyway.
   */
  icon?: string;
}

/** Everything one selection overlay needs to render its display. */
export interface SelectionSetup {
  mode: ScreenMode;
  /**
   * What confirming may do, in the order the card offers it.
   *
   * A list rather than the one mode this used to carry, because the choice is
   * made here now: the panel had a switch deciding what a confirm meant before
   * a source had even been picked, and the question only makes sense once you
   * are looking at the thing — the same window is worth a screenshot one minute
   * and a recording the next.
   *
   * Usually both. One entry where the ask was already specific — the tray's
   * "Screenshot a Window" has said both halves — and one entry while a clip is
   * being added, where a screenshot is not a clip of anything. Never empty.
   */
  offers: readonly CaptureMode[];
  displayId: number;
  /** Human name for this display, e.g. "Built-in Retina Display". */
  displayLabel: string;
  width: number;
  height: number;
  scaleFactor: number;
  screenTarget: Target;
  windows: PickerWindow[];
  /**
   * The rectangles found on this display, for the area picker to snap to.
   *
   * Empty until they have been looked for — the overlay opens immediately and
   * the scan takes a screenshot, so the first setup an overlay is given never
   * has them and a second one arrives with them filled in. An empty list is
   * also the honest answer for a screen with nothing rectangular on it, and
   * the picker treats the two the same: drag a region by hand.
   */
  shapes: Region[];
}

/** What the user picked in a selection overlay. */
export interface SelectionResult {
  target: Target;
  crop: Region | null;
  label: string;
  /**
   * Start capturing immediately rather than returning to the panel.
   *
   * Set by the card's own buttons, which say what they do. Clicking the window
   * itself still only chooses it, so the camera and microphone can be changed
   * before the take begins.
   */
  start?: boolean;
  /**
   * Which of the card's buttons was pressed.
   *
   * Absent wherever nothing was started, because then nothing was asked: a
   * click on a window chooses it and says nothing about what will be done with
   * it. Read in `confirmSelection`, which used to take this off the panel's own
   * switch — there is no switch now, and the answer belongs to the press that
   * gave it.
   */
  capture?: CaptureMode;
}

/**
 * What the quick view is showing, or null when it is showing nothing.
 *
 * The capture that has just been made, named by its folder the way every other
 * route names one — never by path, so the window's address stays clear of the
 * user's home directory.
 */
export interface QuickViewCapture {
  /** The session directory, which is what every action here is performed on. */
  dir: string;
  /** The folder's name, for the editor route and for a label. */
  name: string;
  /** One frame rather than a take: no Add Clip, and Copy is the picture. */
  still: boolean;
}

/**
 * What a quick export did.
 *
 * `path` is the finished file. `needsUpgrade` is the one refusal that is not a
 * failure — the licence does not cover exporting — and it carries no path,
 * because nothing was written.
 */
export interface QuickExportOutcome {
  path: string | null;
  needsUpgrade: boolean;
}

/**
 * The recording a take is being added to, as the panel needs to show it.
 *
 * Deliberately not the directory. The panel is broadcast to every window
 * inside `DockState`, and a path there would be the user's home directory and
 * the name of whatever they recorded — the same reasoning that keeps the
 * install id out of `RecordingPreferences`.
 */
export interface ExtendingState {
  /**
   * Clips the recording already has, before this one.
   *
   * What is on disk rather than what this take will make it, because a take
   * can be discarded: a badge that counted ahead would have been wrong for as
   * long as the panel was up.
   */
  takes: number;
}

/** The panel's full state, pushed from main. */
export interface DockState {
  view: DockView;
  preferences: RecordingPreferences;
  /**
   * The mode currently being chosen or already chosen, or null if none is.
   *
   * Separate from `preferences.mode`, which remembers the last mode used so
   * opening the app can go straight to it. This one drives the highlight, and
   * cancelling a picker clears it — nothing is selected, so nothing should look
   * selected.
   */
  activeMode: ScreenMode | null;
  selection: PendingSelection | null;
  session: SessionState;
  /** Set while an overlay is up, so the panel can dim its own controls. */
  selecting: boolean;
  /**
   * Which drop-up is open, if any.
   *
   * Main owns this rather than the panel, because the menu is native and
   * closes itself — on a pick, or on a click anywhere else, which AppKit eats
   * — so only main hears it close. It is what draws the trigger as pressed
   * for exactly as long as the menu is up.
   *
   * The kind only. The menu's *content* travels on `dock:menu` instead, so a
   * device list is not broadcast to every window on every state change.
   */
  openMenu: DockMenu["kind"] | null;
  /**
   * Why the camera preview failed, if it did.
   *
   * A device can be listed and still refuse to open — access revoked, or
   * another app holding it exclusively. Reported by the bubble so the panel can
   * show the camera as errored rather than as merrily on.
   */
  cameraError: string | null;
  /**
   * The recording this take is being added to, or null for a new one.
   *
   * The panel's primary action and its dismiss both read differently when
   * there is one: the take is going into an open project, and cancelling
   * returns to the editor rather than to the grid. It carries the clip count
   * rather than being a flag, because the panel says which project it is
   * adding to the only way it can on a 44pt bar — a number.
   */
  extending: ExtendingState | null;
  /**
   * Whether the renderer should be holding the camera and microphone open.
   *
   * Hiding a window does not unmount its renderer, so a bubble that opened the
   * camera on mount keeps holding it — and the menu-bar recording indicator
   * stays lit — for as long as the app is running. Told rather than inferred:
   * `document.hidden` is not reliable for a hidden panel window, and the answer
   * also depends on things only main knows, like whether an editor has taken
   * over.
   */
  devicesLive: boolean;
}

/**
 * Everything the editor window needs to open a recording.
 *
 * Pushed by main on `did-finish-load` rather than encoded into the route, the
 * same way a selection overlay is set up: a hash route has to survive a reload
 * and an HMR round trip, and a serialised manifest in it would not.
 */
/**
 * The angle every reaching pointer's artwork is leaned onto, in degrees.
 *
 * A copy of `STICK_TILT` in `scripts/make-cursor.mjs`, which is where it is
 * decided — that file is a build script and cannot be imported by anything
 * shipped, and `layout.ts` has to know the angle to work out where an arm's
 * sleeve would leave the frame. `cursors.test.ts` imports the script and pins
 * the two together, which is what stops this copy drifting into an arm that
 * stands up by the wrong amount and crosses the edge it was standing up to
 * avoid.
 */
export const REACHING_LEAN_DEG = 28.96383792059517;

/**
 * The pointers the editor can draw, and where each one actually points.
 *
 * The hotspot is the part that acts, and it differs by shape: an arrow points
 * with its tip, a hand with its fingertip, a circle with its middle. These
 * numbers come from `scripts/make-cursor.mjs`, which prints them when it draws
 * the images — change the artwork there and these follow.
 *
 * A style is a *tone*, not a shape. The two arrows each carry a `hand` of the
 * same tone, drawn wherever the recording says the system was showing the link
 * cursor — so choosing white does not also mean choosing to lose the hand. The
 * circle has none: it is a marker for where the pointer is rather than a
 * pointer, and there is nothing for it to become.
 *
 * `reach` and `swatch` belong to one style between them and are documented
 * where it is, at the bottom.
 */
export const CURSOR_STYLES = [
  // First, and so the default: `cursorStyle` falls back to this entry for any
  // id it does not recognise, which is every recording made before the pointer
  // had a shape to choose at all.
  {
    id: "modern-black",
    label: "Black",
    shapes: {
      // Hotspot from `scripts/make-cursor.mjs`, which measures it off the
      // artwork rather than assuming the corner — this tip is rounded, so the
      // bounding box's corner is a couple of pixels outside the pointer.
      arrow: { file: "cursor-modern-black.png", hotspot: { x: 0.0696, y: 0.0752 } },
      // The other four are shared with the classic set in the same tone,
      // deliberately. A style is a tone rather than a shape, and the pointer
      // still has to become a hand over a link and an I-beam in text. The
      // resize pointers are drawn from the same icon family as this arrow and
      // the hand from another — `scripts/make-cursor.mjs` says which and why.
      hand: { file: "cursor-black-hand.png", hotspot: { x: 0.347, y: 0.055 } },
      text: { file: "cursor-black-text.png", hotspot: { x: 0.5, y: 0.5 } },
      "resize-h": { file: "cursor-black-resize-h.png", hotspot: { x: 0.5, y: 0.5 } },
      "resize-v": { file: "cursor-black-resize-v.png", hotspot: { x: 0.5, y: 0.5 } },
    },
  },
  {
    id: "modern-white",
    label: "White",
    shapes: {
      arrow: { file: "cursor-modern-white.png", hotspot: { x: 0.0696, y: 0.0752 } },
      hand: { file: "cursor-white-hand.png", hotspot: { x: 0.347, y: 0.055 } },
      text: { file: "cursor-white-text.png", hotspot: { x: 0.5, y: 0.5 } },
      "resize-h": { file: "cursor-white-resize-h.png", hotspot: { x: 0.5, y: 0.5 } },
      "resize-v": { file: "cursor-white-resize-v.png", hotspot: { x: 0.5, y: 0.5 } },
    },
  },
  {
    id: "black",
    label: "Classic Black",
    shapes: {
      arrow: { file: "cursor-black.png", hotspot: { x: 0.055, y: 0.055 } },
      hand: { file: "cursor-black-hand.png", hotspot: { x: 0.347, y: 0.055 } },
      text: { file: "cursor-black-text.png", hotspot: { x: 0.5, y: 0.5 } },
      "resize-h": { file: "cursor-black-resize-h.png", hotspot: { x: 0.5, y: 0.5 } },
      "resize-v": { file: "cursor-black-resize-v.png", hotspot: { x: 0.5, y: 0.5 } },
    },
  },
  {
    id: "white",
    label: "Classic White",
    shapes: {
      arrow: { file: "cursor-white.png", hotspot: { x: 0.055, y: 0.055 } },
      hand: { file: "cursor-white-hand.png", hotspot: { x: 0.347, y: 0.055 } },
      text: { file: "cursor-white-text.png", hotspot: { x: 0.5, y: 0.5 } },
      "resize-h": { file: "cursor-white-resize-h.png", hotspot: { x: 0.5, y: 0.5 } },
      "resize-v": { file: "cursor-white-resize-v.png", hotspot: { x: 0.5, y: 0.5 } },
    },
  },
  {
    id: "circle",
    label: "Circle",
    // One image and no others, deliberately. The circle is a marker for where
    // the pointer is rather than a pointer, and there is nothing for it to
    // become — an I-beam version of a dot is just a dot.
    shapes: {
      arrow: { file: "cursor-circle.png", hotspot: { x: 0.5, y: 0.5 } },
    },
  },

  // ── The reaching pointers ─────────────────────────────────────────────────
  //
  // Something held, rather than something drawn: a hand at the top of a shaft
  // that runs off the bottom of the picture, so the far end never has an end
  // anybody can see. One image each, for the emoji's reason below — a prop has
  // no I-beam.
  //
  // Photographs rather than drawn shapes, so they come through
  // `scripts/make-stick-cursors.mjs` instead of `make-cursor.mjs`. The white
  // stick used to be drawn there, in three flat tones, and the reason it is
  // not any more is the reason the others exist: a glove, a varnished dowel, a
  // satin bow and worsted suiting are materials, and a material is shading,
  // which a distance field cannot express at any number of tones.
  //
  // The arm leads, because it is the one anybody demonstrating software
  // actually wants — the other five are a teacher's pointer, which is a prop
  // for a lesson. Then the sticks in pairs: the white glove and its black twin,
  // because between them they suit any recording; then the wooden one; then the
  // pink and the fuzzy blue, which are frankly toys and are where somebody goes
  // looking for one.
  //
  // The arm is also the only one whose shaft is not a rod. A sleeve has a
  // forearm in it, so it cannot be a hundred rows repeated the way a dowel is
  // — `sleeveStriper` in that script is the whole of that difference, and the
  // artwork has to end on a straight stretch for it to have anything to repeat.
  //
  // Leaned onto the default pointer's own angle, which that script takes from
  // `STICK_TILT` rather than picking: hand and handle share one axis, pointing
  // up and to the left exactly as the arrow does. It is the same pointer with a
  // handle on it, and at any other angle it would be a second pointer that
  // happens to be in the same list. The lean is also why these switch the
  // pointer's own lean off — see `cursorItems`.
  //
  // `reach` is why they are styles at all: the shaft has to leave the frame
  // from anywhere in the frame, which is a length nothing about the Size
  // control can promise. It is that length, as a multiple of the frame's
  // shorter edge, and `cursorItems` sizes the whole sprite from it.
  //
  // 2.2 is the worst case with room to spare. The shaft spans more than the
  // sprite's own side, and the furthest a line at this lean travels inside a
  // frame before leaving it is twice the shorter edge — a tall 9:16 frame,
  // pointer in the top corner, leaving by the side rather than the bottom. The
  // rest is for a tilted picture, which is drawn smaller at its far edge.
  //
  // Big, therefore: the sprite is twice the frame's shorter edge, which is a
  // quad of some millions of fragments a frame on top of the picture's own.
  // Noticeable in an export and nowhere else, and only for somebody who picked
  // one.
  //
  // Every one carries a `swatch`. The sprite is a fifteenth hand and the rest
  // shaft, so a tile cut from it is a hairline across an empty square — and
  // the picker's tiles are the only caption a pointer has.
  //
  // And each arrives with a mark and a sound. These are props rather than
  // pointers, and the two things a prop does — leave something where it taps,
  // and make the noise of doing it — are a click mark and a click sound this
  // app already has somewhere else. Choosing the pointer and then hunting down
  // two more settings to make it a pointer is a choice nobody would thank us
  // for.
  //
  // The mark is `chalk` on all five sticks, and that is the point of it: it is
  // what a stick *does* to the thing it touches, and a pointer that knocked a
  // puff of dust loose in one material and drew a heart in another would be
  // five props rather than one in five finishes. White, because chalk is — the
  // picker writes the mark's own colour along with it, so the tone comes free.
  //
  // The arm gets `tap` for the same reason read the other way: a finger leaves
  // no dust. It presses the thing it touches, which is the mark drawn for a
  // touch-screen and already in the table.
  //
  // The sound is still each one's own, because that is the other half: a dense
  // rubber glove, a lathe-turned dowel, a satin bow, a handful of fur and a
  // fingertip on glass do not land alike. `hush` on the arm is the quietest in
  // the list and is described as the one to leave on under a voiceover, which
  // is what a finger tapping a screen has to be.
  //
  // Written on choosing it, like the colour a click mark arrives in: the three
  // are the user's from then on, and picking the pointer again puts them back.
  // See `cursorArrivesWith`, and the panel's `CursorPicker`.
  {
    // Photographed, lengthened and leaned by `make-stick-cursors.mjs` like the
    // sticks under it, and sharing their fingertip so that all six point at the
    // same place — `cursors.test.ts` pins that.
    id: "arm-suit",
    label: "Pointing arm",
    reach: 2.2,
    lean: REACHING_LEAN_DEG,
    swatch: "cursor-arm-suit-swatch.png",
    arrives: { mark: "tap", sound: "hush" },
    shapes: {
      arrow: { file: "cursor-arm-suit.png", hotspot: { x: 0.045, y: 0.025 } },
    },
  },
  {
    // The id the drawn stick had, kept: a project that chose the stick before
    // this goes on to be a different picture rather than a missing one.
    id: "stick",
    label: "White pointer",
    reach: 2.2,
    swatch: "cursor-stick-swatch.png",
    arrives: { mark: "chalk", sound: "blackboard" },
    shapes: {
      // The fingertip, placed rather than measured — `make-stick-cursors.mjs`
      // puts it here and prints it back. Shared by all four, because one pair
      // of shapes in that script draws every one of them.
      arrow: { file: "cursor-stick.png", hotspot: { x: 0.045, y: 0.025 } },
    },
  },
  {
    id: "stick-black",
    label: "Black pointer",
    reach: 2.2,
    swatch: "cursor-stick-black-swatch.png",
    arrives: { mark: "chalk", sound: "tok" },
    shapes: {
      arrow: { file: "cursor-stick-black.png", hotspot: { x: 0.045, y: 0.025 } },
    },
  },
  {
    id: "stick-wood",
    label: "Wooden pointer",
    reach: 2.2,
    swatch: "cursor-stick-wood-swatch.png",
    arrives: { mark: "chalk", sound: "walnut" },
    shapes: {
      arrow: { file: "cursor-stick-wood.png", hotspot: { x: 0.045, y: 0.025 } },
    },
  },
  {
    id: "stick-pink",
    label: "Pink pointer",
    reach: 2.2,
    swatch: "cursor-stick-pink-swatch.png",
    arrives: { mark: "chalk", sound: "pop" },
    shapes: {
      arrow: { file: "cursor-stick-pink.png", hotspot: { x: 0.045, y: 0.025 } },
    },
  },
  {
    id: "stick-blue",
    label: "Fuzzy pointer",
    reach: 2.2,
    swatch: "cursor-stick-blue-swatch.png",
    arrives: { mark: "chalk", sound: "soft" },
    shapes: {
      arrow: { file: "cursor-stick-blue.png", hotspot: { x: 0.045, y: 0.025 } },
    },
  },

  // ── The emoji set ─────────────────────────────────────────────────────────
  //
  // Finished artwork rather than drawn shapes, so these come from SVG through
  // `scripts/make-emoji-cursors.swift` instead of `make-cursor.mjs`.
  //
  // One image each, for the circle's reason above: an emoji is a marker for
  // where the pointer is, and there is no I-beam version of a frog. Everything
  // else follows for free — `cursorImages` draws the arrow for every kind the
  // style does not ship, and `pressScale` dips every pointer on a click without
  // any of them asking for it.
  //
  // Centred hotspots, because none of them points at anything: a picture of a
  // fish has no tip, and the middle is the only place a reader would guess.
  // The pointing-hand emoji that used to head this row is gone — the stick
  // above is the same gesture drawn properly, and two pointing hands side by
  // side was a choice with no answer.
  {
    id: "hammer",
    label: "Hammer",
    shapes: {
      arrow: { file: "cursor-hammer.png", hotspot: { x: 0.5, y: 0.5 } },
    },
  },
  {
    id: "wrench",
    label: "Wrench",
    shapes: {
      arrow: { file: "cursor-wrench.png", hotspot: { x: 0.5, y: 0.5 } },
    },
  },
  {
    id: "cooking",
    label: "Cooking",
    shapes: {
      arrow: { file: "cursor-cooking.png", hotspot: { x: 0.5, y: 0.5 } },
    },
  },
  {
    id: "bottle",
    label: "Baby bottle",
    shapes: {
      arrow: { file: "cursor-bottle.png", hotspot: { x: 0.5, y: 0.5 } },
    },
  },
  {
    id: "corn",
    label: "Corn",
    shapes: {
      arrow: { file: "cursor-corn.png", hotspot: { x: 0.5, y: 0.5 } },
    },
  },
  {
    id: "fish",
    label: "Fish",
    shapes: {
      arrow: { file: "cursor-fish.png", hotspot: { x: 0.5, y: 0.5 } },
    },
  },
  {
    id: "frog",
    label: "Frog",
    shapes: {
      arrow: { file: "cursor-frog.png", hotspot: { x: 0.5, y: 0.5 } },
    },
  },
  {
    id: "hamster",
    label: "Hamster",
    shapes: {
      arrow: { file: "cursor-hamster.png", hotspot: { x: 0.5, y: 0.5 } },
    },
  },
  {
    id: "football",
    label: "Football",
    shapes: {
      arrow: { file: "cursor-football.png", hotspot: { x: 0.5, y: 0.5 } },
    },
  },

  // ── The named set ─────────────────────────────────────────────────────────
  //
  // A collaborator's cursor, as a multiplayer canvas draws one: the modern
  // pointer in a colour, and a tag beside it with a name in it. `tag` is the
  // colour, and is what tells the editor a style takes a name at all — the
  // panel shows the name field for a style that has one, and the plan carries
  // a second pointer image, the tag, drawn at the same points.
  //
  // One image each, like the emoji: the tag says who is pointing, and a hand
  // or an I-beam in a colour would be a different thing to read.
  {
    id: "tag-blue",
    label: "Blue name tag",
    tag: "#0d99ff",
    shapes: {
      arrow: { file: "cursor-tag-blue.png", hotspot: { x: 0.0696, y: 0.0752 } },
    },
  },
  {
    id: "tag-purple",
    label: "Purple name tag",
    tag: "#9747ff",
    shapes: {
      arrow: { file: "cursor-tag-purple.png", hotspot: { x: 0.0696, y: 0.0752 } },
    },
  },
  {
    id: "tag-pink",
    label: "Pink name tag",
    tag: "#ff24bd",
    shapes: {
      arrow: { file: "cursor-tag-pink.png", hotspot: { x: 0.0696, y: 0.0752 } },
    },
  },
  {
    id: "tag-orange",
    label: "Orange name tag",
    tag: "#ff7a00",
    shapes: {
      arrow: { file: "cursor-tag-orange.png", hotspot: { x: 0.0696, y: 0.0752 } },
    },
  },
  {
    id: "tag-green",
    label: "Green name tag",
    tag: "#14ae5c",
    shapes: {
      arrow: { file: "cursor-tag-green.png", hotspot: { x: 0.0696, y: 0.0752 } },
    },
  },
] as const;

/** One image, and the point of it that lands on the pointer's position. */
export interface CursorShape {
  path: string;
  hotspot: { x: number; y: number };
}

/**
 * Falls back to the first style rather than throwing, so a project naming one
 * this build no longer ships — every recording made before the pointer became a
 * tone rather than a shape names `light`, `dark`, `hand` or `dot` — opens with
 * the default drawn instead of with no pointer at all.
 */
export function cursorStyle(id: string): (typeof CURSOR_STYLES)[number] {
  return CURSOR_STYLES.find((style) => style.id === id) ?? CURSOR_STYLES[0];
}

/**
 * The image the picker shows for a style.
 *
 * Its own artwork where a style has one, and the pointer itself everywhere
 * else. Answered here rather than by the picker reading `swatch` itself, for
 * the reason `cursorTag` below is: it is one question, and a second place
 * deciding what absent means is a second place to get it wrong.
 */
export function cursorSwatch(id: string): string {
  const style = cursorStyle(id);
  return "swatch" in style ? style.swatch : style.shapes.arrow.file;
}

/**
 * The mark and the sound a style arrives with, or null for one that arrives
 * with nothing — which is every style but the sticks.
 *
 * Ids rather than a mark and a voice: the catalogues they name live in
 * `click-effects.ts` and `project.ts`, and this file knowing either of them
 * would be a third place that has to be edited when one gains an entry.
 * `cursors.test.ts` checks the names resolve, which is what stops a typo here
 * being a pointer that silently arrives with nothing.
 */
export function cursorArrivesWith(id: string): { mark: string; sound: string } | null {
  const style = cursorStyle(id);
  return "arrives" in style ? style.arrives : null;
}

/**
 * The angle a reaching pointer may stand up out of, or null for one that is
 * drawn at one angle and stays there.
 *
 * Only the arm. See `withStanding` in `layout.ts` for what it does with it,
 * and `REACHING_LEAN_DEG` for why the number is written twice.
 */
export function cursorLean(id: string): number | null {
  const style = cursorStyle(id);
  return "lean" in style ? style.lean : null;
}

/**
 * How far a style's pointer has to reach past the frame, or null for one that
 * does not have to reach anywhere — which is all of them but the sticks.
 *
 * The one question two places ask: `cursorItems`, to size the sprite, and the
 * panel, to stop the Size slider below the length the sprite cannot go under.
 * Answered here for `cursorTag`'s reason.
 */
export function cursorReach(id: string): number | null {
  const style = cursorStyle(id);
  return "reach" in style ? style.reach : null;
}

/**
 * The colour of a style's name tag, or null for a style that has none.
 *
 * The one question three places ask — the panel, to show the name field; the
 * preview and the export, to draw the tag — so it is answered here rather
 * than by each reading `tag` off the style and agreeing on what absent means.
 */
export function cursorTag(id: string): string | null {
  const style = cursorStyle(id);
  return "tag" in style ? style.tag : null;
}

/**
 * Every image any style may ask for, which is what has to reach a recording.
 *
 * The swatches too. They are never composited, but the picker draws them
 * through the same `prequel-media:` url as everything else in the panel — it
 * has no other way to reach a file — so a swatch left out of here is a tile
 * that 404s.
 */
export const CURSOR_FILES: readonly string[] = [
  ...new Set(
    CURSOR_STYLES.flatMap((style) => [
      ...Object.values(style.shapes).map((shape) => shape.file),
      ...("swatch" in style ? [style.swatch] : []),
    ]),
  ),
];

/**
 * The image half of a pointer track, for a style id.
 *
 * Here rather than at both call sites: the preview and the export build the
 * same track from the same setting, and a style that resolved differently in
 * one of them is a preview that does not match the file it promised.
 *
 * `arrow` is always present; the rest are whatever the style ships. A kind with
 * no image of its own is drawn as the arrow, which is what every style did for
 * every kind before there were any.
 */
export function cursorImages(id: string): Pick<CursorTrack, "shapes" | "reach" | "lean"> {
  const style = cursorStyle(id);

  const shapes = Object.fromEntries(
    Object.entries(style.shapes).map(([kind, shape]) => [
      kind,
      { path: shape.file, hotspot: shape.hotspot },
    ]),
  ) as CursorTrack["shapes"];

  // Absent for every style but the sticks and the arm, which is what leaves the
  // Size control meaning what it means everywhere else. `lean` is narrower
  // still — the arm alone, which is the only one that may stand up out of the
  // angle it was drawn at.
  if (!("reach" in style)) return { shapes };
  return "lean" in style
    ? { shapes, reach: style.reach, lean: style.lean }
    : { shapes, reach: style.reach };
}

/** The pointer track, ready for the editor to lay out. */
export interface CursorLayer {
  /** Positions of every press, in source time, for the click animation. */
  clicks: MediaTime[];
  /** Positions as fractions of the captured frame, in source time. */
  samples: CursorSample[];
  /**
   * Focused text areas, for a zoom that follows typing.
   *
   * On this layer because a typing zoom needs both tracks: the field when there
   * is one, and the pointer for the stretches where nothing is focused.
   */
  typing: TypingSample[];
  /**
   * Stretches somebody was typing through, for hiding the pointer.
   *
   * Empty on every recording made before the capture noted them, which is not
   * the same as nobody having typed — the setting simply has nothing to act on.
   */
  keys: KeySpan[];
}

export interface EditorSession {
  /** Absolute path to the recording's directory. */
  dir: string;
  /** The directory's own name, which is what the title bar shows. */
  name: string;
  manifest: Manifest;
  /**
   * One entry per (kind, segment), in manifest order.
   *
   * Flat rather than grouped by kind because it is exactly what the playback
   * loop's element map wants, and because a `TrackKind` alone stopped
   * identifying one file the moment a recording could be extended with a
   * second take.
   */
  media: TrackMedia[];
  /**
   * The pointer, or null when there is none to draw.
   *
   * Null covers both "the recording has no samples" and "the pointer is
   * already in the picture" — from the editor's side those are the same thing,
   * which is that it has no layer to offer.
   */
  cursor: CursorLayer | null;
  /**
   * Every press the recording saw, with where it landed.
   *
   * Beside `cursor` rather than on it, because the two are not the same
   * layer: the pointer is offered only when it was kept out of the frames,
   * and a press is recorded either way. A click mark goes on the picture, so
   * a recording with the pointer baked in still gets one. Empty when nothing
   * was pressed, or the recording predates the tap.
   */
  clicks: ClickSample[];
  /**
   * The shortcut chords the recording saw, if any were kept.
   *
   * Beside `clicks` and for the same reason. Empty covers three things the
   * editor treats alike — the switch in Settings was off, the recording
   * predates the chord record, or nobody used one — and the Keyboard section
   * says so rather than offering controls over nothing.
   *
   * Only chords: see `Manifest.shortcuts`, which is where what is and is not
   * kept is spelled out.
   */
  shortcuts: Shortcut[];
  /**
   * The camera's fitted outline, or null when the recording has none.
   *
   * Null covers a recording made before the fitter existed and one whose camera
   * was switched off — from the editor's side those are the same thing, which is
   * that the shape that follows somebody has nothing to follow and the control
   * for it has to say so.
   *
   * Built in main rather than read from the manifest by the renderer, for the
   * reason the pointer's layer is: several takes each fitted their own camera,
   * and stitching them onto one session clock is main's job.
   */
  blobs: BlobTrack | null;
  /** The edit, loaded from `project.json` or freshly made. */
  project: Project;
  /**
   * What was said, or null when the recording has not been transcribed.
   *
   * Null also covers a transcript this build cannot read and one that belongs
   * to a different recording — from the editor's side those are the same thing,
   * which is that it has no words to offer and should ask for some.
   */
  transcript: Transcript | null;
  /**
   * The typing and click sounds, planned, or null when the recording noted
   * neither a press nor a click.
   *
   * Planned in main by the addon — see `main/editor-session.ts` — and never
   * by the renderer, which only places the voices. Built from the manifest
   * rather than from `cursor`, which is null when the pointer is baked and
   * would take the clicks with it.
   */
  sound: SoundCues | null;
  /**
   * The clip a just-finished Add Recording appended, or null.
   *
   * Selected and scrolled to on the open that follows the merge, so the new
   * footage is what the editor comes back showing. Cleared as it is read,
   * because it describes an event rather than a property of the recording — kept
   * anywhere durable it would move the selection on every open for ever.
   */
  focusSliceId: string | null;
  /**
   * Whether the default background's picture turned out not to be there.
   *
   * False on the way in and only ever set by `SessionDetails`, because the
   * answer is not known until the picture has been looked for — and looking for
   * it can mean a screenshot of the desktop or a download. The editor falls back
   * to a gradient on it; see `provideBackground`.
   */
  backgroundMissing: boolean;
}

/**
 * The part of a recording that is not worth waiting for to open it.
 *
 * Fetched after `EditorSession` and merged into it. Everything here either
 * refines something the manifest already answers — the probe's durations and
 * dimensions, which the manifest carries too — or concerns a file that has to be
 * put beside the recording before it can be drawn. Both used to be awaited
 * inside `editor:session`, which held the whole editor behind a desktop
 * screenshot and a pass over every media file: the window showed "Opening …"
 * and not one control of the editor existed until they were done.
 */
export interface SessionDetails {
  /** The recording this describes, so a late answer for another is ignored. */
  dir: string;
  /** `EditorSession.media`, with each first-take file's own account preferred. */
  media: TrackMedia[];
  /** See `EditorSession.backgroundMissing`. */
  backgroundMissing: boolean;
}

/** One segment of one track, as the renderer plays it. */
export interface TrackMedia {
  kind: TrackKind;
  /**
   * Index of this segment within its track, which is also its take's index.
   *
   * Part of the element key, so a recording extended with a second take gets a
   * second `<video>` rather than one whose `src` is swapped at the seam — a
   * swap is a `load()`, and a torn-down decoder is a black frame at every join.
   */
  segment: number;
  /**
   * The manifest's `Segment.file_name`, relative to the session directory.
   *
   * Carried through so the export can name the file a slice plays without
   * re-deriving it from the URL, which is main's to build and the renderer's
   * only to fetch.
   */
  file: string;
  /**
   * A `prequel-media://` URL.
   *
   * Built by main so the renderer never constructs — or is trusted with — a
   * filesystem path.
   */
  url: string;
  /**
   * Nanoseconds into the session at which this track's first sample lands.
   *
   * The camera routinely opens a few hundred milliseconds after the screen.
   * Taken from the manifest, which is the only place it is recorded: every
   * session file is written zero-based, so the media cannot say when its own
   * track began.
   */
  offset: MediaTime;
  /** Nanoseconds of media in the file. */
  duration: MediaTime;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  /**
   * A `prequel-media://` URL for the camera's person matte, a sidecar of the
   * camera track. `null` on every other track, and on a camera recorded
   * before the matte existed. It shares this track's `offset`: the matte was
   * written at the camera's timestamps from the camera's origin.
   */
  matteUrl: string | null;
  /**
   * The matte's `Segment.file_name`, relative to the recording's directory.
   *
   * Beside `matteUrl` because the two answer different questions: the renderer
   * fetches the URL, and the export names the file for Rust to open. Null
   * wherever `matteUrl` is.
   */
  matteFile: string | null;
}

/**
 * Where the cleaned version of a microphone track is.
 *
 * Both forms, for the reason `matteUrl` and `matteFile` are both carried: the
 * renderer fetches the URL to play it, and the export hands the name to Rust
 * to open.
 */
export interface CleanTrack {
  /** Relative to the recording's directory, the way `TrackMedia.file` is. */
  file: string;
  url: string;
}

/**
 * One recording, as the Projects grid and the tray's Open Recent menu list it.
 *
 * Not `Project` — that name is taken by the *edit*, in `shared/project.ts`.
 * This is the card: enough to draw the tile and open the thing, and nothing
 * that would need the manifest parsed to produce.
 */
/**
 * One page of the library, and how many recordings there are to page through.
 *
 * `total` counts candidate folders rather than confirmed recordings: it comes
 * from a `readdir`, where confirming one means opening its manifest. A page
 * that turns out to hold a broken take therefore comes back shorter than it
 * asked for, and the caller keeps going until it has walked `total`.
 */
export interface ProjectPage {
  projects: ProjectSummary[];
  total: number;
}

export interface ProjectSummary {
  /** Absolute path to the recording's directory. */
  dir: string;
  /** The name in `project.json` where one was set, else the folder's own. */
  name: string;
  /**
   * Epoch milliseconds, newest first.
   *
   * The manifest's mtime, which is when the take finished — `session.json` is
   * written once, at the end. Read rather than parsed: a long recording's
   * manifest carries tens of thousands of cursor samples, and parsing every one
   * of them to draw a grid costs more than the field is worth.
   */
  createdAt: number;
  /**
   * When the edit was last saved, or null for a recording nobody has opened.
   *
   * Free to read: the listing already stats `project.json` to decide whether
   * the cached still is still the edit's picture, so this is the mtime it
   * already had rather than a syscall added to a loop that counts them.
   */
  editedAt: number | null;
  /**
   * A `prequel-media:` URL for the cached still, or null when there is none
   * yet — or when the one on disk is older than the edit it pictures. The grid
   * makes the missing ones and asks main to keep them.
   */
  poster: string | null;
  /**
   * Whether this session is a screenshot rather than a take.
   *
   * What splits the library in two. Read off the picture on disk rather than
   * out of the manifest, which is where `isStill` would answer properly: this
   * listing deliberately opens no `session.json` at all — a recording's carries
   * tens of thousands of cursor samples, and parsing every one of them to draw
   * a grid is what `createdAt` has a paragraph about.
   */
  still: boolean;
}

/**
 * One recording's edit, reduced to what it takes to draw a single frame of it.
 *
 * The library's tile used to be a frame of the raw screen track, which is the
 * one picture the recording does not end up looking like: no background, no
 * padding, no camera, the wrong aspect ratio. This is what the tile composites
 * instead — the same `buildRenderPlan` the preview and the exporter run,
 * against the recording's own settings.
 *
 * Small on purpose. `EditorSession` carries the cursor samples, the transcript
 * and the sound plan, none of which a still needs, and a page of the grid is a
 * dozen of these.
 */
export interface ProjectComposition {
  /**
   * Output pixels. Zero when the frame is automatic, which means "the size of
   * the screen track" — the renderer has the decoded video and main does not,
   * so it fills that in the way `useAutoFrame` does.
   */
  frame: { width: number; height: number; auto: boolean };
  /** Resolved for the clip the still is taken from, defaults and all. */
  settings: SliceSettings;
  /**
   * The screen track, seeked to seconds into its own file.
   *
   * `until` is where the clip that moment belongs to ends, in the same clock.
   * The tile ignores it — one frame has no end — and the inspector's preview
   * loops between the two, so a recording that was cut never plays footage the
   * video no longer contains.
   */
  screen: { url: string; at: number; until: number } | null;
  /**
   * Whether the screen is a still picture rather than a video.
   *
   * True for a screenshot — see `Manifest.still`. The tile opens an `<img>`
   * rather than a `<video>` on it, and `at` means nothing: one frame has no
   * moment to seek to.
   *
   * On the composition rather than left to the tile to guess from the file's
   * extension, which is the sort of second answer this module exists to avoid.
   */
  stillScreen: boolean;
  /**
   * The camera, when the recording has one. `at` is that file's own clock:
   * session media is zero-based, so the track's late start is taken off here
   * and never probed from the file.
   */
  camera: { url: string; matteUrl: string | null; at: number; until: number } | null;
  /**
   * The pictures the plan names by path — the background, the logo — with the
   * URL to fetch each one over. Keyed by path, because that is the name the
   * plan uses and so the key the compositor looks up.
   */
  images: { path: string; url: string }[];
}

/**
 * One finished export, as the Exports pane lists it.
 *
 * Every field is read in main. The renderer cannot stat a path, cannot open a
 * file and cannot reach anything outside `prequel-media:` — so the size, the
 * age and both URLs are worked out where the file is, and the path travels
 * only so it can be handed straight back for a reveal, a drag or an open.
 */
export interface ExportSummary {
  /** Absolute path, which is what Finder, the pasteboard and the drag take. */
  path: string;
  /**
   * The recording this came out of, or null for one written before the ledger
   * started keeping it.
   *
   * Recorded and not yet shown anywhere, which is deliberate rather than an
   * oversight: nothing about an export says where it came from — it is written
   * wherever the save dialog pointed, and from then on it is an ordinary video
   * in an ordinary folder — so the moment it finishes is the only moment the
   * fact exists. Dropping the field would make every export written between
   * now and the day something wants it permanently unattributable, where
   * keeping it costs one string. Null is never guessed at for the same reason:
   * attaching an export to a likely-looking recording by its date would be a
   * guess presented as a fact.
   */
  dir: string | null;
  /** The file's own name, which is what the row is labelled with. */
  name: string;
  /**
   * The folder it is in, written the way a Mac writes one — `~/Downloads`.
   *
   * Its own field rather than left for the renderer to cut out of `path`,
   * because the home directory has to be found to abbreviate it and a renderer
   * has no way to ask. It is the column that answers the question this pane
   * exists for: exports scatter across Downloads, the Desktop and wherever
   * else the save sheet was last pointed, and which one this went to is the
   * thing nobody remembers a week later.
   */
  folder: string;
  /** Epoch milliseconds, newest first. When the export finished. */
  createdAt: number;
  /**
   * How long the file runs, in milliseconds, or null.
   *
   * Worked out from what the exporter actually wrote — the frames it rendered
   * over the rate it rendered them at — rather than from the recording's own
   * length, which is a different number the moment anything is cut out or a
   * clip is sped up.
   *
   * Null for an export written before this was recorded. The column shows a
   * dash rather than a zero: "not known" and "instant" are the same number,
   * and one of the two is a lie about a video that plays for a minute.
   */
  durationMs: number | null;
  /** How big the file is now, re-read on every listing rather than stored. */
  bytes: number;
  /**
   * Whether this is a picture rather than something to play — a GIF, or a PNG
   * written out of the screenshot editor.
   *
   * Read off the extension in main for the reason the export dialog reads it
   * off the extension: a `<video>` pointed at either shows nothing at all.
   *
   * One flag rather than a format, because the only thing anything downstream
   * asks is which element to point at it. A list of extensions here would be a
   * second place that has to agree with `IMAGE_EXPORTS`.
   */
  isImage: boolean;
  /** A `prequel-media:` URL for the file, which is the only way to show it. */
  url: string;
  /**
   * A `prequel-media:` URL for the cached thumbnail, or null when there is
   * none yet. The pane makes the missing ones and asks main to keep them,
   * exactly as the Projects grid does with its posters.
   */
  thumbnail: string | null;
}

/**
 * One recording, as the library's inspector reads it out.
 *
 * Every field is read in main, for `ExportSummary`'s reason: a renderer cannot
 * stat a path and cannot reach anything outside `prequel-media:`. The path
 * travels only so it can be handed straight back for a reveal.
 */
export interface ProjectDetails {
  /** Absolute path to the recording's directory. */
  dir: string;
  /** The folder it is in, written the way a Mac writes one — `~/Movies/…`. */
  folder: string;
  /** Epoch milliseconds. The manifest's mtime — when the take finished. */
  createdAt: number;
  /** When the edit was last saved, or null for one nobody has opened. */
  editedAt: number | null;
  /**
   * Every byte the recording occupies, the whole directory over.
   *
   * The directory and not the screen track: a take is its tracks, its mattes,
   * its pointer images, its cached still and its project file, and the number
   * somebody is looking for when they open this is how much space deleting it
   * would give back.
   */
  bytes: number;
  /** How long the take runs, in milliseconds. Zero for a screenshot. */
  durationMs: number;
  /** The source's own dimensions, or null when the manifest records none. */
  source: { width: number; height: number } | null;
  /** Whether this is a screenshot rather than a take. */
  still: boolean;
  /** How many clips the edit has, which is one for a take nobody has cut. */
  clips: number;
}

/**
 * Whether a library pane is a column of rows or a grid of tiles.
 *
 * One type for both panes rather than one each. They are the same choice about
 * the same kind of thing, the toggle that sets them is one component, and two
 * identical string unions would be two places to add a third layout to.
 */
export type LibraryView = "list" | "grid";

/**
 * Which pane of the app window's library is showing.
 *
 * Not a route. The window loads `/workspace` and is told what to show, for the
 * same reason the editor is — see `windows/workspace.ts` — and this is the
 * vocabulary the tray uses to ask.
 *
 * The account is deliberately absent. It is reported at the foot of the sidebar
 * rather than being a pane, so there is nothing for anything to ask to be shown.
 */
/**
 * Which pane the app window is showing.
 *
 * `projects` is the recordings, and keeps its name: it is a persisted
 * preference and an IPC channel, and renaming it would strand both for a word
 * nobody reads. `screenshots` is the stills, which are a separate library
 * rather than a filter over the same one — see `ProjectSummary.still`.
 */
export type WorkspaceSection = "projects" | "screenshots" | "exports" | "settings";

/**
 * How far along an update is.
 *
 * `idle` is also "checked, and there is nothing" — the two are not worth telling
 * apart anywhere they are shown, and a separate state for the second would have
 * every surface handle both identically.
 */
export type UpdateStatus = "idle" | "checking" | "available" | "downloading" | "ready" | "error";

export interface UpdateState {
  status: UpdateStatus;
  /** The version running now. */
  current: string;
  /** The version on offer. Set from `available` onwards. */
  version: string | null;
  /**
   * The release body, for the window.
   *
   * Fetched separately from the version itself and allowed to fail on its own —
   * a changelog that did not arrive is a window without a changelog, not a
   * failed check.
   */
  notes: string | null;
  /** 0–100 while downloading. */
  percent: number;
  /** Set only on `error`, and already a sentence to put in front of a user. */
  message: string | null;
}

/**
 * Nothing happening, and no version read yet.
 *
 * `current` is empty rather than a placeholder version: `app.getVersion()`
 * throws before the app is ready, so main fills it in on the way out and a
 * plausible-looking `0.0.0` here would only ever be wrong somewhere.
 */
export const IDLE_UPDATE: UpdateState = {
  status: "idle",
  current: "",
  version: null,
  notes: null,
  percent: 0,
  message: null,
};

export interface AppInfo {
  name: string;
  url: string;
  nodeEnv: string;
  version: string;
  recordingsDir: string;
  preferencesFile: string;
}

export const IDLE_SESSION: SessionState = {
  status: "idle",
  target: null,
  elapsedMs: 0,
  outputPath: null,
  error: null,
  lastResult: null,
  excludedWindowIds: [],
};
