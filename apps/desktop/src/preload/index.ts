import { contextBridge, ipcRenderer } from "electron";

import type {
  BackgroundsCatalogue,
  FontsCatalogue,
  AppInfo,
  AuthState,
  BackgroundImage,
  CaptureMode,
  CleanTrack,
  DockMenu,
  DockMenuPick,
  DockState,
  EditorSession,
  Entitlement,
  ExportFormat,
  ExportProgress,
  ExportRequest,
  ExportSummary,
  ImportedAudio,
  IpcResult,
  MusicCatalogue,
  PermissionId,
  PermissionState,
  PermissionStatus,
  ProjectComposition,
  ProjectDetails,
  ProjectPage,
  ProjectSummary,
  QuickExportOutcome,
  QuickViewCapture,
  RecordingPreferences,
  ScreenMode,
  SelectionResult,
  SelectionSetup,
  SessionDetails,
  ShareProgress,
  ShareRequest,
  SoundBank,
  SoundSample,
  SpeechLanguages,
  Target,
  TeleprompterJump,
  TeleprompterPosition,
  TeleprompterState,
  TranscribeProgress,
  UpdateState,
  WorkspaceSection,
} from "../shared/contract.js";
import { IPC_CHANNELS, type DockView } from "../shared/contract.js";
import type { ScenePreset } from "../shared/scene-presets.js";
import type { MicDenoise, Project } from "../shared/project.js";
import type { WallpaperCatalogue } from "../shared/wallpapers.js";

/**
 * Listens on a channel main broadcasts on, and hands back the way to stop.
 *
 * Every `on…` below goes through this so none can forget the `off`: a listener
 * left behind by an unmounted component fires into a dead closure for the life
 * of the window, and a remount adds a second one, so each broadcast then lands
 * twice. The event is dropped here too — it carries `sender`, which a renderer
 * has no business holding.
 */
function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: unknown, value: T) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.off(channel, handler);
}

export type {
  AppInfo,
  BackgroundImage,
  CaptureMode,
  CleanTrack,
  DockMenu,
  DockMenuPick,
  DockState,
  EditorSession,
  Entitlement,
  ExportFormat,
  ExportProgress,
  ExportRequest,
  ExportSummary,
  IpcResult,
  PermissionId,
  PermissionState,
  PermissionStatus,
  ProjectComposition,
  ProjectDetails,
  ProjectSummary,
  RecordingPreferences,
  ScreenMode,
  SelectionResult,
  SelectionSetup,
  SessionDetails,
  SpeechLanguages,
  Target,
  TeleprompterJump,
  TeleprompterPosition,
  TeleprompterState,
  TranscribeProgress,
  UpdateState,
  WorkspaceSection,
};

const api = {
  getAppInfo: (): Promise<AppInfo> => ipcRenderer.invoke(IPC_CHANNELS.appInfo),

  permissions: {
    /** Every permission's state. One call, so a list cannot be half-refreshed. */
    list: (): Promise<PermissionState[]> => ipcRenderer.invoke(IPC_CHANNELS.permissionStates),

    /** Asks for one, and answers with all of them as they stand afterwards. */
    request: (id: PermissionId): Promise<PermissionState[]> =>
      ipcRenderer.invoke(IPC_CHANNELS.requestPermission, id),

    /** Prompts for camera or mic access; device labels depend on it. */
    ensureDevice: (kind: "camera" | "microphone"): Promise<boolean> =>
      ipcRenderer.invoke(IPC_CHANNELS.ensureDeviceAccess, kind),
  },

  welcome: {
    /** Closes the welcome window and opens the panel. */
    done: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.welcomeDone),

    /** Quits and comes back, which is what a new Screen Recording grant needs. */
    relaunch: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.relaunchApp),
  },

  loginItem: {
    /** Whether macOS starts Prequel when the user logs in. */
    get: (): Promise<boolean | null> => ipcRenderer.invoke(IPC_CHANNELS.loginItem),

    /**
     * Adds or removes the login item, and answers with what macOS ended up with.
     *
     * The answer rather than the request: under `pnpm dev` there is no bundle to
     * register, so the switch has to show what actually happened instead of
     * what was asked for.
     */
    set: (enabled: boolean): Promise<boolean> =>
      ipcRenderer.invoke(IPC_CHANNELS.setLoginItem, enabled),

    /**
     * Subscribes to the value macOS holds. Returns an unsubscribe function.
     *
     * A settings window stays open while the user can go and change Login Items
     * in System Settings, so the switch has to be told to look again rather
     * than trusting what it read when it mounted.
     */
    onChange: (listener: (enabled: boolean) => void): (() => void) =>
      subscribe(IPC_CHANNELS.loginItemChanged, listener),
  },

  settings: {
    /**
     * Rebinds the global start/stop chord.
     *
     * Fails rather than throws when the combination is taken — the old binding
     * is still live at that point, and the window says so.
     */
    setShortcut: (accelerator: string): Promise<IpcResult<string>> =>
      ipcRenderer.invoke(IPC_CHANNELS.setShortcut, accelerator),
    setPauseShortcut: (accelerator: string): Promise<IpcResult<string>> =>
      ipcRenderer.invoke(IPC_CHANNELS.setPauseShortcut, accelerator),
  },

  dock: {
    state: (): Promise<DockState> => ipcRenderer.invoke(IPC_CHANNELS.sessionState),
    chooseMode: (mode: ScreenMode): Promise<IpcResult<DockState>> =>
      ipcRenderer.invoke(IPC_CHANNELS.chooseMode, mode),
    updatePreferences: (patch: Partial<RecordingPreferences>): Promise<DockState> =>
      ipcRenderer.invoke(IPC_CHANNELS.updatePreferences, patch),
    /**
     * Captures whatever the panel is set up for — a take, or one frame.
     *
     * Still named `record` on this side because that is what the button in the
     * recording view is for, and the one in the setup row is the picker's. Which
     * of the two it turns into is main's answer, not this one's.
     */
    record: (): Promise<IpcResult<DockState>> => ipcRenderer.invoke(IPC_CHANNELS.startRecording),
    stop: (): Promise<IpcResult<void>> => ipcRenderer.invoke(IPC_CHANNELS.sessionStop),
    /** Stops and deletes the take. There is no undo. */
    discard: (): Promise<IpcResult<void>> => ipcRenderer.invoke(IPC_CHANNELS.sessionDiscard),
    togglePause: (): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC_CHANNELS.sessionTogglePause),
    close: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.closePopover),

    /**
     * Opens a drop-up above the panel, resolving with what was picked in it —
     * or with `null` when it was dismissed.
     *
     * The menu is native, so main needs its whole content and not just the
     * fact that one is open — see `DockMenu`.
     */
    openMenu: (menu: DockMenu): Promise<DockMenuPick | null> =>
      ipcRenderer.invoke(IPC_CHANNELS.dockMenu, menu),

    /**
     * Reports how wide the panel wants to be.
     *
     * The window cannot work this out for itself — device names vary from
     * "Camera" to "MacBook Pro Microphone (Built-in)" — so the renderer
     * measures and main resizes to match.
     */
    setWidth: (view: DockView, width: number): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.dockWidth, view, width),

    /** Reports that the camera preview failed, or recovered (`null`). */
    reportCameraError: (message: string | null): Promise<DockState> =>
      ipcRenderer.invoke(IPC_CHANNELS.cameraError, message),

    /**
     * Whether the cursor is over the bubble, from main. Returns an unsubscribe
     * function. The bubble is a drag region and so never sees the cursor
     * itself — see `HOVER_POLL_MS` in main's camera window.
     */
    onCameraHover: (listener: (hovered: boolean) => void): (() => void) =>
      subscribe(IPC_CHANNELS.cameraHover, listener),

    /** Subscribes to panel state. Returns an unsubscribe function. */
    onChange: (listener: (state: DockState) => void): (() => void) =>
      subscribe(IPC_CHANNELS.dockChanged, listener),
  },

  teleprompter: {
    state: (): Promise<TeleprompterState> => ipcRenderer.invoke(IPC_CHANNELS.teleprompterState),
    /** The whole script, on every edit. Main debounces nothing; the store is cheap. */
    setScript: (text: string): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.teleprompterSetScript, text),
    openScript: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.teleprompterOpenScript),
    jump: (jump: TeleprompterJump): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.teleprompterJump, jump),
    togglePause: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.teleprompterTogglePause),
    /** One-way: the island has mounted and wants its first position. */
    ready: (): void => ipcRenderer.send(IPC_CHANNELS.teleprompterReady),
    /** One-way: the resize handle is held, so the island keeps the mouse. */
    grab: (grabbed: boolean): void => ipcRenderer.send(IPC_CHANNELS.teleprompterGrab, grabbed),

    /** Subscribes to the script, pause and listening state. Returns an unsubscribe function. */
    onChange: (listener: (state: TeleprompterState) => void): (() => void) =>
      subscribe(IPC_CHANNELS.teleprompterChanged, listener),

    /** Whether the island is being shown or is about to be hidden — its cue to slide. */
    onVisible: (listener: (visible: boolean) => void): (() => void) =>
      subscribe(IPC_CHANNELS.teleprompterVisible, listener),

    /** Subscribes to the reader's position. Sent to the island alone, often. */
    onPosition: (listener: (position: TeleprompterPosition) => void): (() => void) =>
      subscribe(IPC_CHANNELS.teleprompterPosition, listener),
  },

  selection: {
    /** Fires once per overlay, with that display's geometry. */
    onSetup: (listener: (setup: SelectionSetup) => void): (() => void) =>
      subscribe(IPC_CHANNELS.selectionSetup, listener),
    /**
     * What this overlay should be showing.
     *
     * Paired with `onSetup` through `follow`: the push arrives before the
     * lazily-loaded view is listening, so subscribing alone leaves the overlay
     * blank for ever in the two modes that never push again.
     */
    setup: (): Promise<SelectionSetup | null> => ipcRenderer.invoke(IPC_CHANNELS.selectionAskSetup),
    choose: (result: SelectionResult): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.selectionChoose, result),
    cancel: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.selectionCancel),
    /** The countdown has started; main opens the camera so it can warm up. */
    countdown: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.selectionCountdown),
  },

  editor: {
    /**
     * The recording this route is for.
     *
     * `null` inside a successful result means the name resolved to nothing in
     * the library: a recording deleted while its route was still in the window,
     * or a hash that was never ours. The route says so rather than treating it
     * as a failure.
     *
     * Asking is also how main learns the window is on this recording, so it is
     * called once per visit and not per render.
     */
    session: (name: string): Promise<IpcResult<EditorSession | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.editorSession, name),

    /**
     * The rest of the recording, asked for once the editor is on screen.
     *
     * Separate from `session` because this is the slow half — the media probe
     * and the background's picture — and the editor is drawn without it. See
     * `SessionDetails`.
     */
    details: (name: string): Promise<IpcResult<SessionDetails | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.editorSessionDetails, name),

    /**
     * Says this route is done with its recording.
     *
     * From the route's cleanup, so it runs whether the user pressed Back, the
     * window navigated somewhere else, or React unmounted the editor to put a
     * different one in its place. Main flushes the edit on the strength of it.
     */
    leave: (): Promise<IpcResult<void>> => ipcRenderer.invoke(IPC_CHANNELS.editorLeave),

    /**
     * Asks for the panel back, to record more into this recording.
     *
     * No directory: the renderer knows a recording's name and nothing about where
     * it lives, and main already holds which one is open. Flush the edit first —
     * the merge appends a clip to `project.json`.
     */
    addRecording: (): Promise<IpcResult<null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.editorAddRecording),

    /**
     * Brings a video in from outside as another clip on this recording.
     *
     * Main opens the picker, copies the file in and merges it, then tells the
     * editor to read the recording again — so what comes back is only whether
     * anything was added. False for a dismissed picker and for a file that held
     * no video; either way the editor has nothing to do.
     */
    importVideo: (): Promise<IpcResult<boolean>> =>
      ipcRenderer.invoke(IPC_CHANNELS.editorImportVideo),

    /**
     * Main says a recording has changed on disk and should be read again.
     *
     * What a finished Add Recording lands on. The route does not change across
     * one — it is the same recording — so nothing else would tell the editor that
     * the manifest it is holding is a take out of date.
     */
    onReload: (listener: (name: string) => void): (() => void) =>
      subscribe(IPC_CHANNELS.editorReload, listener),

    /**
     * The voices of one keyboard or mouse, by id, for the preview to place.
     *
     * The renderer asks for banks and places cues; it never plans a sound
     * itself. See `EditorSession.sound`.
     */
    soundBank: (profile: string): Promise<IpcResult<SoundBank>> =>
      ipcRenderer.invoke(IPC_CHANNELS.editorSoundBank, profile),

    /**
     * A ready-mixed listen of one keyboard or mouse, by id, for the picker's
     * play button.
     */
    soundSample: (profile: string): Promise<IpcResult<SoundSample>> =>
      ipcRenderer.invoke(IPC_CHANNELS.editorSoundSample, profile),

    /** Persists the edit. Debounced by the renderer, which owns it. */
    saveProject: (dir: string, project: Project): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC_CHANNELS.editorSaveProject, dir, project),

    /**
     * The cleaned version of one microphone file, made if it is not there.
     *
     * At `off`, the file in one channel for a take recorded wider than that —
     * an audio interface's pair, with the voice on one side — and the take
     * itself for every other.
     *
     * Cheap to ask twice: main answers a file that already exists with a
     * `stat`, so the editor can call this on every settings change and every
     * reopen without deciding which of them is the first.
     */
    cleanMic: (dir: string, file: string, level: MicDenoise): Promise<IpcResult<CleanTrack>> =>
      ipcRenderer.invoke(IPC_CHANNELS.editorCleanMic, dir, file, level),

    /**
     * The waveform's peaks for one audio file of the recording: the loudest
     * sample in each 50 ms, raw 0–1, twenty a second.
     *
     * Cheap to ask twice, the way `cleanMic` is: main keeps the answer in a
     * file beside the track and reads that back on every open after the
     * first.
     */
    peaks: (dir: string, file: string): Promise<IpcResult<Float32Array>> =>
      ipcRenderer.invoke(IPC_CHANNELS.editorPeaks, dir, file),

    /** Copies the current desktop picture into the recording. */
    wallpaper: (dir: string): Promise<IpcResult<BackgroundImage | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.editorWallpaper, dir),

    /** Opens a file picker and copies the chosen image into the recording. */
    pickImage: (dir: string): Promise<IpcResult<BackgroundImage | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.editorPickImage, dir),

    /** Copies a logo into the recording, to be laid over the composition. */
    pickWatermark: (dir: string): Promise<IpcResult<BackgroundImage | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.editorPickWatermark, dir),

    /**
     * Opens a file picker and copies the chosen audio into the recording.
     *
     * Null when the sheet was dismissed, and also when the file turned out to
     * have no sound in it — see `pickAudioFile`.
     */
    pickAudio: (dir: string): Promise<IpcResult<ImportedAudio | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.editorPickAudio, dir),

    /** Copies one of the shipped wallpapers into the recording. */
    presetImage: (dir: string, presetId: string): Promise<IpcResult<BackgroundImage | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.editorPresetImage, dir, presetId),

    export: {
      /**
       * Asks where to write the export, with a save dialog.
       *
       * Resolves to null when the sheet was dismissed, which is not a failure —
       * nothing was started and nothing needs reporting.
       */
      choose: (format: ExportFormat): Promise<IpcResult<string | null>> =>
        ipcRenderer.invoke(IPC_CHANNELS.exportChoose, format),

      start: (request: ExportRequest): Promise<IpcResult<void>> =>
        ipcRenderer.invoke(IPC_CHANNELS.exportStart, request),

      /**
       * Saves a screenshot the renderer has already drawn.
       *
       * The bytes go with the request rather than a plan, because a still is
       * composited here — see `stillPng.ts`. False when the sheet was
       * dismissed; the file's own progress arrives on `onProgress` with
       * everything else.
       */
      still: (dir: string, bytes: Uint8Array): Promise<IpcResult<boolean>> =>
        ipcRenderer.invoke(IPC_CHANNELS.exportStill, dir, bytes),
      cancel: (): Promise<IpcResult<void>> => ipcRenderer.invoke(IPC_CHANNELS.exportCancel),

      /**
       * Subscribes to export progress.
       *
       * Completion arrives here as a terminal stage rather than as a resolved
       * promise from `start`, so there is one channel and no race between
       * "done" and the tick before it.
       */
      onProgress: (listener: (progress: ExportProgress) => void): (() => void) =>
        subscribe(IPC_CHANNELS.exportProgress, listener),

      /** Puts a finished export on the pasteboard as a file, not as its path. */
      copy: (path: string): Promise<IpcResult<void>> =>
        ipcRenderer.invoke(IPC_CHANNELS.exportCopy, path),

      /**
       * Starts a native drag carrying a finished export.
       *
       * `send` rather than `invoke`, and called straight from `dragstart`:
       * `webContents.startDrag` only takes hold while the mouse is still down,
       * and a promise round trip is long enough to miss that window.
       *
       * `icon` is a PNG data URL and must not be empty — Electron throws on an
       * empty one, and macOS shows nothing under the pointer without it.
       */
      drag: (path: string, icon: string): void => {
        ipcRenderer.send(IPC_CHANNELS.exportDrag, path, icon);
      },
    },

    share: {
      /**
       * Uploads a finished export to the team's library.
       *
       * Resolves once the upload has been *accepted*, not once it has finished.
       * The link arrives on `onProgress` with the terminal stage, so a dialog
       * that is closed mid-upload and reopened sees where it got to rather than
       * having missed the only notification.
       */
      start: (request: ShareRequest): Promise<IpcResult<void>> =>
        ipcRenderer.invoke(IPC_CHANNELS.shareStart, request),

      cancel: (): Promise<IpcResult<void>> => ipcRenderer.invoke(IPC_CHANNELS.shareCancel),

      onProgress: (listener: (progress: ShareProgress) => void): (() => void) =>
        subscribe(IPC_CHANNELS.shareProgress, listener),
    },

    transcribe: {
      /** With a language, starts again in it and remembers it; without, extends in the remembered one. */
      start: (dir: string, language?: string): Promise<IpcResult<void>> =>
        ipcRenderer.invoke(IPC_CHANNELS.transcribeStart, dir, language),
      languages: (): Promise<IpcResult<SpeechLanguages>> =>
        ipcRenderer.invoke(IPC_CHANNELS.transcribeLanguages),
      cancel: (): Promise<IpcResult<void>> => ipcRenderer.invoke(IPC_CHANNELS.transcribeCancel),

      /**
       * Subscribes to transcription progress.
       *
       * The finished transcript arrives on the terminal event rather than from
       * `start`, for the same reason the export's does: one channel, and no
       * race between the result and the tick before it.
       */
      onProgress: (listener: (progress: TranscribeProgress) => void): (() => void) =>
        subscribe(IPC_CHANNELS.transcribeProgress, listener),
    },

    backgrounds: {
      /**
       * The hosted catalogue, or null when there is neither a cache nor a
       * network — the picker then falls back to what the app ships.
       */
      catalogue: (): Promise<IpcResult<BackgroundsCatalogue | null>> =>
        ipcRenderer.invoke(IPC_CHANNELS.backgroundsCatalogue),

      /** Caches one thumbnail. Answers whether it can be drawn now. */
      thumbnail: (file: string): Promise<IpcResult<boolean>> =>
        ipcRenderer.invoke(IPC_CHANNELS.backgroundsThumbnail, file),

      /**
       * Puts the full picture in the library, so it can be drawn, and answers
       * the reference to store — `@library/backgrounds/…`, or null when it
       * could not be had. Null rather than a name, so a caller cannot write a
       * pointer to a picture that is not there.
       */
      ensure: (file: string): Promise<IpcResult<string | null>> =>
        ipcRenderer.invoke(IPC_CHANNELS.backgroundsEnsure, file),
    },

    music: {
      /**
       * The hosted library, or null when there is neither a cache nor a
       * network — the picker then offers only what this recording holds.
       */
      catalogue: (): Promise<IpcResult<MusicCatalogue | null>> =>
        ipcRenderer.invoke(IPC_CHANNELS.musicCatalogue),

      /**
       * Puts one track in the library, so it can be played, and answers the
       * reference to store — the same contract the backgrounds' own `ensure`
       * holds.
       */
      ensure: (file: string): Promise<IpcResult<string | null>> =>
        ipcRenderer.invoke(IPC_CHANNELS.musicEnsure, file),
    },

    wallpapers: {
      /**
       * The hosted styles and palettes, or null when there is neither a cache
       * nor a network — the picker then offers the ones the app was built with,
       * which draw just as well.
       */
      catalogue: (): Promise<IpcResult<WallpaperCatalogue | null>> =>
        ipcRenderer.invoke(IPC_CHANNELS.wallpapersCatalogue),

      /**
       * Puts a drawn background inside the recording.
       *
       * The one call here that sends pixels the other way. Main cannot
       * rasterise and a window cannot write a file, so the drawing crosses as
       * PNG bytes — a few hundred kilobytes, once, when a pattern is chosen or
       * the frame changes size.
       */
      write: (dir: string, file: string, bytes: ArrayBuffer): Promise<IpcResult<boolean>> =>
        ipcRenderer.invoke(IPC_CHANNELS.wallpapersWrite, dir, file, bytes),
    },

    fonts: {
      /** The hosted catalogue, or null when there is neither a cache nor a
          network — the picker then offers the macOS faces alone. */
      catalogue: (): Promise<IpcResult<FontsCatalogue | null>> =>
        ipcRenderer.invoke(IPC_CHANNELS.fontsCatalogue),

      /** Caches one font file. Answers whether `prequel-media://font/` can
          serve it now. */
      ensure: (file: string): Promise<IpcResult<boolean>> =>
        ipcRenderer.invoke(IPC_CHANNELS.fontsEnsure, file),
    },

    scenePresets: {
      /** The looks saved on this machine, newest first. */
      list: (): Promise<IpcResult<ScenePreset[]>> =>
        ipcRenderer.invoke(IPC_CHANNELS.scenePresetsList),

      /**
       * Saves a look, its card and any picture it carries, and answers with the
       * whole list — one call, because a preset whose card never arrived is a
       * cell that will not draw and nothing to say why.
       */
      save: (
        preset: ScenePreset,
        card: string,
        sessionDir: string | null,
        sourceFile: string | null,
        watermarkFile: string | null,
      ): Promise<IpcResult<ScenePreset[]>> =>
        ipcRenderer.invoke(
          IPC_CHANNELS.scenePresetsSave,
          preset,
          card,
          sessionDir,
          sourceFile,
          watermarkFile,
        ),

      rename: (id: string, name: string): Promise<IpcResult<ScenePreset[]>> =>
        ipcRenderer.invoke(IPC_CHANNELS.scenePresetsRename, id, name),

      remove: (id: string): Promise<IpcResult<ScenePreset[]>> =>
        ipcRenderer.invoke(IPC_CHANNELS.scenePresetsDelete, id),

      /**
       * Copies a look's own picture into the recording, answering with the name
       * it landed under — which is what the background setting then holds.
       */
      applyImage: (id: string, dir: string): Promise<IpcResult<string | null>> =>
        ipcRenderer.invoke(IPC_CHANNELS.scenePresetsApplyImage, id, dir),

      /** Copies a look's logo in, under the name it already carries. */
      applyWatermark: (id: string, dir: string, file: string): Promise<IpcResult<boolean>> =>
        ipcRenderer.invoke(IPC_CHANNELS.scenePresetsApplyWatermark, id, dir, file),
    },

    bitmaps: {
      /**
       * Hands main one cue's, one text field's or one pointer tag's pixels to
       * write into the recording. `kind` is the folder: "captions", "texts"
       * or "cursor".
       *
       * Answers with the path it wrote, or null if it could not — a missing
       * bitmap is a plainer video, and the rest are still worth drawing.
       */
      write: (
        kind: "captions" | "texts" | "cursor" | "keys",
        dir: string,
        file: string,
        bytes: Uint8Array,
      ): Promise<IpcResult<string | null>> =>
        ipcRenderer.invoke(IPC_CHANNELS.editorWriteBitmap, kind, dir, file, bytes),

      /**
       * The same, for a batch. One round trip for a chunk of cues rather than
       * one per layer — see `writeBitmaps`, where the round trip is the cost.
       */
      writeMany: (
        kind: "captions" | "texts" | "cursor" | "keys",
        dir: string,
        files: { file: string; bytes: Uint8Array }[],
      ): Promise<IpcResult<(string | null)[]>> =>
        ipcRenderer.invoke(IPC_CHANNELS.editorWriteBitmaps, kind, dir, files),

      /**
       * Which of these are already written, so the renderer can skip drawing
       * them. Answers with the subset that is there.
       */
      have: (
        kind: "captions" | "texts" | "cursor" | "keys",
        dir: string,
        files: string[],
      ): Promise<IpcResult<string[]>> =>
        ipcRenderer.invoke(IPC_CHANNELS.editorHaveBitmaps, kind, dir, files),

      sweep: (
        kind: "captions" | "texts" | "cursor" | "keys",
        dir: string,
        keep: string[],
      ): Promise<IpcResult<void>> =>
        ipcRenderer.invoke(IPC_CHANNELS.editorSweepBitmaps, kind, dir, keep),
    },
  },

  sources: {
    list: (): Promise<IpcResult<Target[]>> => ipcRenderer.invoke(IPC_CHANNELS.listSources),
  },

  library: {
    reveal: (path?: string): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.revealRecordings, path),
  },

  /**
   * The card a finished capture lands in.
   *
   * Every action is performed on whatever main says the card is showing, so
   * nothing here takes a directory: a window that could name one would be a
   * channel that exports and copies any path it liked.
   */
  quickView: {
    /**
     * What the card should be showing, asked for on mount.
     *
     * The push below arrives when the capture changes, which for the first one
     * is before this chunk has finished loading — see `workspaceReady` for the
     * same shape and the same reason.
     */
    state: (): Promise<QuickViewCapture | null> => ipcRenderer.invoke(IPC_CHANNELS.quickViewState),

    onChanged: (listener: (capture: QuickViewCapture | null) => void): (() => void) =>
      subscribe(IPC_CHANNELS.quickViewChanged, listener),

    close: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.quickViewClose),

    /** Opens the capture in the editor, and dismisses the card. */
    edit: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.quickViewEdit),

    /** Brings the panel back to record another take into this recording. */
    addClip: (): Promise<IpcResult<void>> => ipcRenderer.invoke(IPC_CHANNELS.quickViewAddClip),

    /**
     * Exports the capture into Downloads, with the first cut already made.
     *
     * Resolves when the file is written. How far along it is arrives on
     * `export.onProgress` with every other export's, which is what the card
     * counts while this is in flight.
     */
    export: (): Promise<IpcResult<QuickExportOutcome>> =>
      ipcRenderer.invoke(IPC_CHANNELS.quickViewExport),

    /** The picture for a shot, the finished file for a video. */
    copy: (exported: string | null): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC_CHANNELS.quickViewCopy, exported),

    reveal: (path: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC_CHANNELS.quickViewReveal, path),
  },

  /**
   * The local library, as the Projects grid works with it.
   *
   * Reading and writing only. Moving the window between the library and an
   * editor is navigation now: the grid sets the route, and the editor route
   * fetches what it needs through `editor.session`.
   */
  projects: {
    /**
     * One page of recordings, newest first.
     *
     * Paged rather than whole because the answer is built by opening files: a
     * library of a thousand takes is four thousand syscalls on the main process
     * before the grid can draw the twelve it is about to show. `total` counts
     * candidate folders, so the grid knows whether to keep asking.
     */
    list: (
      limit?: number,
      offset?: number,
      /** True for the screenshots, false for the recordings, absent for both. */
      still?: boolean,
    ): Promise<IpcResult<ProjectPage>> =>
      ipcRenderer.invoke(IPC_CHANNELS.projectsList, limit, offset, still),

    rename: (dir: string, name: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC_CHANNELS.projectsRename, dir, name),

    /**
     * Moves the whole recording to the Trash.
     *
     * Resolves false when the user declines the confirmation, so the caller can
     * tell "did not happen" from "failed".
     */
    delete: (dir: string): Promise<IpcResult<boolean>> =>
      ipcRenderer.invoke(IPC_CHANNELS.projectsDelete, dir),

    /**
     * Moves several to the Trash, behind one confirmation.
     *
     * Resolves with the directories that actually went — empty when the user
     * declined, so the caller can tell "did not happen" from "failed", and
     * short of what it asked for when one of them would not move.
     */
    deleteMany: (dirs: string[]): Promise<IpcResult<string[]>> =>
      ipcRenderer.invoke(IPC_CHANNELS.projectsDeleteMany, dirs),

    /** Caches a still the grid made, so the next open does not have to. */
    savePoster: (dir: string, dataUrl: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC_CHANNELS.projectsSavePoster, dir, dataUrl),

    /**
     * The edit, reduced to the one frame a tile draws.
     *
     * Null for a directory holding no readable recording, which is a tile that
     * keeps its placeholder rather than a failure.
     */
    composition: (dir: string): Promise<IpcResult<ProjectComposition | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.projectsComposition, dir),

    /**
     * What the inspector reads out: when it was made, how big it is, where it
     * lives.
     *
     * Every one of those is a syscall, and a renderer can make none of them.
     * Null for a directory holding no readable recording.
     */
    details: (dir: string): Promise<IpcResult<ProjectDetails | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.projectsDetails, dir),
  },

  /**
   * Every video this Mac has exported.
   *
   * Whole rather than paged, unlike the recordings: an entry is read with one
   * `stat` where a recording costs four syscalls, and the ledger is capped.
   */
  exports: {
    list: (): Promise<IpcResult<ExportSummary[]>> => ipcRenderer.invoke(IPC_CHANNELS.exportsList),

    /**
     * Opens the file in whatever the Mac plays it with.
     *
     * A renderer cannot do this for itself — it can only reach an export
     * through `prequel-media:`, which plays it inside the app rather than
     * handing it to QuickTime.
     */
    open: (path: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC_CHANNELS.exportsOpen, path),

    /** Caches a still the pane made, so the next open does not have to. */
    saveThumbnail: (path: string, dataUrl: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC_CHANNELS.exportsSaveThumbnail, path, dataUrl),

    /**
     * Starts a native drag carrying the export, so a row can be dropped into
     * Finder, Slack or anywhere else that takes a file.
     *
     * `send` rather than `invoke`, and called straight from `dragstart`, for
     * the reason the editor's own drag is: `webContents.startDrag` only takes
     * hold while the mouse is still down. No icon travels with it — main reads
     * the cached still, which the renderer only has a URL for.
     */
    drag: (path: string): void => {
      ipcRenderer.send(IPC_CHANNELS.exportsDrag, path);
    },
  },

  /**
   * The app window itself.
   *
   * Only the sidebar, and only in one direction: which pane is showing is the
   * renderer's own business right up until the tray asks for Settings, which
   * has no window of its own to open any more.
   */
  workspace: {
    /**
     * Main asking the window to go somewhere.
     *
     * For the moves the renderer cannot know about: the tray opening a
     * recording, a finished capture opening its take, and a delete taking the
     * window off what it just removed.
     */
    onNavigate: (listener: (route: string) => void): (() => void) =>
      subscribe(IPC_CHANNELS.workspaceNavigate, listener),

    onSection: (listener: (section: WorkspaceSection) => void): (() => void) =>
      subscribe(IPC_CHANNELS.workspaceSection, listener),

    /**
     * Says the view is mounted, so main can send what it should be showing.
     *
     * Called after the subscriptions above are in place and never before: this
     * exists precisely because a push that arrives first is a push nobody hears.
     */
    ready: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.workspaceReady),

    /**
     * Asks for the recording panel, and for this window to get out of the way.
     *
     * Both halves in main, not here: the window cannot close itself and leave
     * the panel to open afterwards — see `recordNow`.
     */
    record: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.workspaceRecord),
  },

  /**
   * Whether this Mac may export.
   *
   * `state` is what is already known and answers instantly; `check` asks the
   * server. The Export button calls `check`, because that is the one moment
   * the answer matters and the user is already waiting through it.
   */
  licence: {
    state: (): Promise<Entitlement> => ipcRenderer.invoke(IPC_CHANNELS.licenceState),
    check: (): Promise<Entitlement> => ipcRenderer.invoke(IPC_CHANNELS.licenceCheck),
    /** Opens the billing page in the default browser. */
    upgrade: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.licenceUpgrade),
    /**
     * Reports that the upgrade prompt was shown. Returns nothing and awaits
     * nothing — an analytics call that a click had to wait on would be an
     * analytics call that can make Export feel slow.
     */
    prompted: (): void => ipcRenderer.send(IPC_CHANNELS.licencePrompted),
    onChange: (listener: (entitlement: Entitlement) => void): (() => void) =>
      subscribe(IPC_CHANNELS.licenceChanged, listener),
  },

  auth: {
    /** The account, redacted. The device token never crosses this boundary. */
    state: (): Promise<AuthState> => ipcRenderer.invoke(IPC_CHANNELS.authState),

    /**
     * Opens the browser.
     *
     * Resolves once it is open, not once the sign-in is done — that answer comes
     * back through `onChange`, because it depends on a person and a second
     * application and may never arrive at all.
     */
    signIn: (): Promise<IpcResult<void>> => ipcRenderer.invoke(IPC_CHANNELS.authSignIn),

    signOut: (): Promise<IpcResult<void>> => ipcRenderer.invoke(IPC_CHANNELS.authSignOut),

    /** The team's library, in the default browser. */
    openDashboard: (): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC_CHANNELS.authOpenDashboard),

    onChange: (listener: (state: AuthState) => void): (() => void) =>
      subscribe(IPC_CHANNELS.authChanged, listener),
  },

  feedback: {
    /**
     * Sends a bug report, and answers only once somebody can read it.
     *
     * The result is the dialog's whole answer: it resolves after the report has
     * reached the channel, and fails with the reason when it has not. A window
     * that said "Sent" on the request leaving would be saying it about nothing.
     */
    send: (message: string, withLog: boolean): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC_CHANNELS.feedbackSend, message, withLog),

    /**
     * Sends the stars under a finished export, with whatever was typed.
     *
     * Resolves once the rating has reached the channel, like `send` — the row
     * of stars turns into a thank-you on this answering, and it should not do
     * that over a message that went nowhere.
     */
    rate: (rating: number, message: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC_CHANNELS.feedbackRate, rating, message),
  },

  update: {
    /** How far along an update is, including the version running now. */
    state: (): Promise<UpdateState> => ipcRenderer.invoke(IPC_CHANNELS.updateState),

    /** Looks for a newer version. Resolves with the state the check ended in. */
    check: (): Promise<UpdateState> => ipcRenderer.invoke(IPC_CHANNELS.updateCheck),

    /**
     * Starts the download.
     *
     * Resolves when it finishes, but nothing should wait on that — progress
     * arrives on `onChange` many times a second, and that is what to draw.
     */
    download: (): Promise<UpdateState> => ipcRenderer.invoke(IPC_CHANNELS.updateDownload),

    /**
     * Quits and comes back on the new version.
     *
     * Or opens the download page, when Squirrel cannot replace this build —
     * which an unsigned copy never can. One call because the window offers one
     * button either way, and only main can tell the two apart.
     */
    install: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.updateInstall),

    /** Brings up the update window, which has room for notes and progress. */
    open: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.updateOpen),

    onChange: (listener: (state: UpdateState) => void): (() => void) =>
      subscribe(IPC_CHANNELS.updateChanged, listener),
  },
};

export type DesktopApi = typeof api;

contextBridge.exposeInMainWorld("prequel", api);
