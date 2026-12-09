/**
 * Every `ipcMain` handler, in one place.
 *
 * Handlers never reject on an expected condition — a denied permission, nothing
 * recording, a cancelled selection. Those come back as a tagged result the
 * renderer can act on, so the UI can show a recovery path instead of an
 * unhandled promise rejection.
 */
import { app, BrowserWindow, ipcMain, systemPreferences } from "electron";

import { env } from "@prequel/env";

import type {
  CaptureMode,
  DockMenu,
  DockState,
  DockView,
  IpcResult,
  UpdateState,
  PermissionId,
  RecordingPreferences,
  ScreenMode,
  SelectionResult,
  TeleprompterJump,
  TeleprompterState,
} from "../shared/contract.js";
import { IPC_CHANNELS } from "../shared/contract.js";
import { toEveryWindow } from "./broadcast.js";
import type {
  AuthState,
  Entitlement,
  ExportFormat,
  ExportRequest,
  ShareRequest,
} from "../shared/contract.js";
import type { MicDenoise, Project } from "../shared/project.js";
import { authState, beginSignIn, openDashboard, signOut } from "./auth.js";
import type { CaptureFlow } from "./capture-flow.js";
import { chooseVideo, importVideo } from "./import-video.js";
import type { Teleprompter } from "./teleprompter/index.js";
import { saveProject } from "./editor-project.js";
import { audioPeaks } from "./peaks.js";
import { cleanMic } from "./voice.js";
import { isBindable } from "../shared/accelerator.js";
import { loginItemState, setOpensAtLogin } from "./login-item.js";
import { setToggleShortcut } from "./shortcuts.js";
import {
  cancelExport,
  chooseExportTarget,
  copyExport,
  dragExport,
  saveStill,
  startExport,
} from "./export.js";
import { entitlement, openUpgrade, refreshEntitlement, trackUpgradePrompt } from "./licence.js";
import { cancelShare, startShare } from "./share.js";
import {
  cancelTranscribe,
  resolveSpeechLocale,
  speechLanguages,
  startTranscribe,
} from "./transcribe/index.js";
import { permissionStates, relaunchApp, requestPermission } from "./permissions.js";
import { describeRecorderError, getRecorder } from "./recorder.js";
import { sendFeedback, sendRating } from "./feedback.js";
import {
  dragExport as dragListedExport,
  listExports,
  openExport,
  revealExport,
  saveExportThumbnail,
} from "./exports.js";
import { listProjects, renameProject, savePoster } from "./projects.js";
import { readComposition } from "./project-composition.js";
import { readDetails } from "./project-details.js";
import { RECORDINGS_DIR, recordingPath, revealRecordings } from "./session.js";
import { catalogue, ensureBackground, ensureThumbnail } from "./backgrounds.js";
import { catalogue as musicCatalogue, ensureMusic } from "./music.js";
import { pickAudioFile } from "./music-import.js";
import { wallpapers, writeWallpaper } from "./wallpapers.js";
import { catalogue as fontsCatalogue, ensureFont } from "./fonts.js";
import {
  applyImage as applyPresetImage,
  applyWatermark as applyPresetWatermark,
  mine,
  remove as removePreset,
  renamePreset,
  save as savePreset,
} from "./scene-presets.js";
import type { ScenePreset } from "../shared/scene-presets.js";
import { haveBitmaps, sweepBitmaps, writeBitmap, writeBitmaps } from "./captions.js";
import {
  captureWallpaper,
  copyPresetBackground,
  pickBackgroundImage,
  pickWatermarkImage,
} from "./wallpaper.js";
import {
  deleteRecording,
  deleteRecordings,
  readEditorSession,
  readSessionDetails,
  readSoundBank,
  readSoundSample,
} from "./editor-session.js";
import type { SelectionOverlay } from "./windows/selection.js";
import type { QuickViewWindow } from "./windows/quickview.js";
import { copyCapture, quickExport } from "./quick-export.js";
import type { WorkspaceWindow } from "./windows/workspace.js";
import {
  checkForUpdates,
  downloadUpdate,
  installUpdate,
  openDownloadPage,
  updateState,
} from "./update.js";

/** Runs an operation, turning a native failure into a tagged result. */
async function attempt<T>(operation: () => Promise<T> | T): Promise<IpcResult<T>> {
  try {
    return { ok: true, value: await operation() };
  } catch (cause) {
    return { ok: false, ...describeRecorderError(cause) };
  }
}

export interface IpcDeps {
  flow: CaptureFlow;
  /** The overlays, so one can ask what it should be showing. See `setupFor`. */
  selection: SelectionOverlay;
  /**
   * The app window, for the handlers that move it between its two screens.
   *
   * Reached directly rather than through the flow, unlike every other surface:
   * these are not capture commands, and routing "go back to the grid" through
   * the object that owns the recording lifecycle would put the library in it.
   */
  workspace: WorkspaceWindow;
  /**
   * The card a finished capture lands in.
   *
   * Reached directly for what it shows and dismisses; everything on it that
   * leads back into capture — Open in Studio, Add Clip — goes through the flow,
   * which is the one thing that knows what else has to move out of the way.
   */
  quickView: QuickViewWindow;
  /**
   * The prompter, reached directly for the same reason the workspace is:
   * moving through a script is not a capture command.
   */
  teleprompter: Teleprompter;
}

export function registerIpc({
  flow,
  selection,
  workspace,
  quickView,
  teleprompter,
}: IpcDeps): void {
  ipcMain.handle(IPC_CHANNELS.appInfo, () => ({
    name: env.NEXT_PUBLIC_APP_NAME,
    url: env.NEXT_PUBLIC_APP_URL,
    nodeEnv: env.NODE_ENV,
    version: app.getVersion(),
    recordingsDir: RECORDINGS_DIR,
    preferencesFile: flow.preferencesPath(),
  }));

  // ── permissions and the welcome flow ─────────────────────────────────────
  ipcMain.handle(IPC_CHANNELS.permissionStates, () => permissionStates());

  ipcMain.handle(IPC_CHANNELS.requestPermission, (_event, id: PermissionId) =>
    requestPermission(id),
  );

  ipcMain.handle(IPC_CHANNELS.relaunchApp, () => relaunchApp());

  // Read through to macOS rather than from a stored copy: Login Items is a
  // System Settings pane the user can change at any time, and a remembered
  // answer would start disagreeing with it the moment they did.
  ipcMain.handle(IPC_CHANNELS.loginItem, () => loginItemState());

  /**
   * Rebind the start/stop chord.
   *
   * Returns a result rather than throwing: an accelerator another application
   * already owns is an expected condition, not a fault, and the window needs to
   * say which one failed while the old binding carries on working.
   */
  ipcMain.handle(IPC_CHANNELS.setShortcut, (_event, accelerator: string) => {
    if (!isBindable(accelerator)) {
      return {
        ok: false,
        code: "SHORTCUT_UNBINDABLE",
        message: "Use at least one of Command, Control or Option.",
      } satisfies IpcResult<never>;
    }
    if (!setToggleShortcut(accelerator)) {
      return {
        ok: false,
        code: "SHORTCUT_TAKEN",
        // macOS gives us a boolean and no owner, so nothing here guesses one.
        message: "Something else on your Mac is already using that shortcut.",
      } satisfies IpcResult<never>;
    }
    const stored = flow.updatePreferences({ toggleShortcut: accelerator });
    return { ok: true, value: stored.preferences.toggleShortcut } satisfies IpcResult<string>;
  });

  /**
   * Rebind the pause chord.
   *
   * Nothing is registered here, unlike the start/stop handler above: the chord
   * is only held while a take is running, and `syncPause` picks the stored
   * value up on the next emit — which `updatePreferences` is. So this stores
   * and the flow binds, including mid-take.
   *
   * No "already taken" branch either, and not an omission. `register` tells us
   * only whether *this* process holds a chord, never whether another app does
   * — see the note at the top of `shortcuts.ts` — so a refusal here could only
   * ever be invented.
   */
  ipcMain.handle(IPC_CHANNELS.setPauseShortcut, (_event, accelerator: string) => {
    if (!isBindable(accelerator)) {
      return {
        ok: false,
        code: "SHORTCUT_UNBINDABLE",
        message: "Use at least one of Command, Control or Option.",
      } satisfies IpcResult<never>;
    }
    const stored = flow.updatePreferences({ pauseShortcut: accelerator });
    return { ok: true, value: stored.preferences.pauseShortcut } satisfies IpcResult<string>;
  });

  ipcMain.handle(IPC_CHANNELS.setLoginItem, (_event, enabled: boolean) => {
    setOpensAtLogin(enabled);
    return loginItemState();
  });

  ipcMain.handle(IPC_CHANNELS.welcomeDone, () => flow.finishWelcome());

  ipcMain.handle(IPC_CHANNELS.listSources, () =>
    attempt(async () => (await getRecorder()).listTargets()),
  );

  // ── the panel ────────────────────────────────────────────────────────────
  ipcMain.handle(IPC_CHANNELS.sessionState, () => flow.state());
  ipcMain.handle(IPC_CHANNELS.preferences, () => flow.state().preferences);

  ipcMain.handle(
    IPC_CHANNELS.updatePreferences,
    (_event, patch: Partial<RecordingPreferences>): DockState => flow.updatePreferences(patch),
  );

  ipcMain.handle(IPC_CHANNELS.chooseMode, (_event, mode: ScreenMode) =>
    attempt(() => flow.chooseMode(mode)),
  );

  // `capture`, not `record`: what this does is whatever the last capture was,
  // and a channel that named one of the two would be a second place that has to
  // agree with it — see `CaptureFlow.capture`.
  ipcMain.handle(IPC_CHANNELS.startRecording, () => attempt(() => flow.capture()));

  ipcMain.handle(IPC_CHANNELS.sessionStop, () => attempt(() => flow.stop()));
  ipcMain.handle(IPC_CHANNELS.sessionDiscard, () => attempt(() => flow.discard()));
  ipcMain.handle(IPC_CHANNELS.sessionTogglePause, () => attempt(() => flow.togglePause()));

  ipcMain.handle(IPC_CHANNELS.selectionChoose, (_event, result: SelectionResult) =>
    flow.chooseSelection(result),
  );
  ipcMain.handle(IPC_CHANNELS.selectionCancel, () => flow.cancelSelection());
  ipcMain.handle(IPC_CHANNELS.selectionAskSetup, (event) => selection.setupFor(event.sender));
  ipcMain.handle(IPC_CHANNELS.selectionCountdown, () => flow.warmCamera());

  /**
   * Asks macOS for camera or mic access.
   *
   * Device *labels* are only exposed to `enumerateDevices` once access is
   * granted, so the dropups would otherwise show a list of anonymous entries.
   */
  ipcMain.handle(
    IPC_CHANNELS.ensureDeviceAccess,
    async (_event, kind: "camera" | "microphone"): Promise<boolean> => {
      if (systemPreferences.getMediaAccessStatus(kind) === "granted") return true;
      return systemPreferences.askForMediaAccess(kind);
    },
  );

  ipcMain.handle(IPC_CHANNELS.workspaceRecord, () => flow.recordNow());

  ipcMain.handle(IPC_CHANNELS.dockMenu, (_event, menu: DockMenu) => flow.openMenu(menu));

  ipcMain.handle(IPC_CHANNELS.dockWidth, (_event, view: DockView, width: number) =>
    flow.setPanelWidth(view, width),
  );

  ipcMain.handle(IPC_CHANNELS.cameraError, (_event, message: string | null) =>
    flow.reportCameraError(message),
  );

  ipcMain.handle(IPC_CHANNELS.revealRecordings, (_event, path?: string) => revealRecordings(path));

  ipcMain.handle(IPC_CHANNELS.closePopover, () => flow.close());

  // ── the teleprompter ─────────────────────────────────────────────────────
  ipcMain.handle(IPC_CHANNELS.teleprompterState, () => teleprompter.snapshot());

  ipcMain.handle(IPC_CHANNELS.teleprompterSetScript, (_event, text: string) =>
    teleprompter.setScript(text),
  );

  ipcMain.handle(IPC_CHANNELS.teleprompterOpenScript, () => flow.openScript());

  ipcMain.handle(IPC_CHANNELS.teleprompterJump, (_event, jump: TeleprompterJump) =>
    teleprompter.jump(jump),
  );

  ipcMain.handle(IPC_CHANNELS.teleprompterTogglePause, () => teleprompter.togglePause());

  // One-way: the island has mounted and wants its first position. Push, not
  // pull, so the position is never in the broadcast state.
  ipcMain.on(IPC_CHANNELS.teleprompterReady, () => teleprompter.ready());

  // One-way, and deliberately not a preference: the handle being held changes
  // nothing that is drawn or stored, only which window the mouse lands on.
  ipcMain.on(IPC_CHANNELS.teleprompterGrab, (_event, grabbed: boolean) =>
    teleprompter.grab(grabbed),
  );

  // ── the editor ───────────────────────────────────────────────────────────
  //
  // Debounced by the renderer, which owns the edit — see `editor/state.ts` for
  // why the project does not live in main.
  ipcMain.handle(
    IPC_CHANNELS.editorCleanMic,
    (_event, dir: string, file: string, level: Exclude<MicDenoise, "off">) =>
      attempt(() => cleanMic(dir, file, level)),
  );

  ipcMain.handle(IPC_CHANNELS.editorPeaks, (_event, dir: string, file: string) =>
    attempt(() => audioPeaks(dir, file)),
  );

  ipcMain.handle(IPC_CHANNELS.editorSaveProject, (_event, dir: string, project: Project) =>
    attempt(() => saveProject(dir, project)),
  );

  ipcMain.handle(IPC_CHANNELS.editorWallpaper, (_event, dir: string) =>
    attempt(() => captureWallpaper(dir)),
  );

  ipcMain.handle(IPC_CHANNELS.editorPickWatermark, (_event, dir: string) =>
    attempt(() => pickWatermarkImage(dir)),
  );

  ipcMain.handle(IPC_CHANNELS.editorPickImage, (_event, dir: string) =>
    attempt(() => pickBackgroundImage(dir)),
  );

  ipcMain.handle(IPC_CHANNELS.editorPresetImage, (_event, dir: string, presetId: string) =>
    attempt(() => copyPresetBackground(dir, presetId)),
  );

  ipcMain.handle(IPC_CHANNELS.editorPickAudio, (_event, dir: string) =>
    attempt(() => pickAudioFile(dir)),
  );

  // ── backgrounds ──────────────────────────────────────────────────────────
  //
  // The renderer cannot fetch these itself: its CSP is
  // `connect-src 'self' prequel-media:`.
  ipcMain.handle(IPC_CHANNELS.backgroundsCatalogue, () => attempt(() => catalogue()));

  ipcMain.handle(IPC_CHANNELS.backgroundsThumbnail, (_event, file: string) =>
    attempt(() => ensureThumbnail(file)),
  );

  // No directory: these live once for the machine now — see `main/library.ts`
  // — and the handler answers the reference a project stores.
  ipcMain.handle(IPC_CHANNELS.backgroundsEnsure, (_event, file: string) =>
    attempt(() => ensureBackground(file)),
  );

  ipcMain.handle(IPC_CHANNELS.musicCatalogue, () => attempt(() => musicCatalogue()));

  ipcMain.handle(IPC_CHANNELS.musicEnsure, (_event, file: string) =>
    attempt(() => ensureMusic(file)),
  );

  ipcMain.handle(IPC_CHANNELS.wallpapersCatalogue, () => attempt(() => wallpapers()));

  ipcMain.handle(
    IPC_CHANNELS.wallpapersWrite,
    (_event, dir: string, file: string, bytes: ArrayBuffer) =>
      attempt(() => writeWallpaper(dir, file, bytes)),
  );

  ipcMain.handle(IPC_CHANNELS.fontsCatalogue, () => attempt(() => fontsCatalogue()));
  ipcMain.handle(IPC_CHANNELS.fontsEnsure, (_event, file: string) =>
    attempt(() => ensureFont(file)),
  );

  // ── scene presets ────────────────────────────────────────────────────────
  //
  // Saved looks, all of them the user's own. Here rather than in the renderer
  // because a window cannot read a file.
  // The window says when it is mounted; main answers with the screen it should
  // be on. See `ready` on `WorkspaceWindow` for why this is not a push.
  ipcMain.handle(IPC_CHANNELS.workspaceReady, () => workspace.ready());

  ipcMain.handle(IPC_CHANNELS.scenePresetsList, () => attempt(() => mine()));

  // The card crosses as a data URL, as the library's posters do — see
  // `poster.ts` on why it is a JPEG by the time it gets here.
  ipcMain.handle(
    IPC_CHANNELS.scenePresetsSave,
    (
      _event,
      preset: ScenePreset,
      card: string,
      sessionDir: string | null,
      sourceFile: string | null,
      watermarkFile: string | null,
    ) => attempt(() => savePreset(preset, card, sessionDir, sourceFile, watermarkFile)),
  );

  ipcMain.handle(IPC_CHANNELS.scenePresetsRename, (_event, id: string, name: string) =>
    attempt(() => renamePreset(id, name)),
  );

  ipcMain.handle(IPC_CHANNELS.scenePresetsDelete, (_event, id: string) =>
    attempt(() => removePreset(id)),
  );

  ipcMain.handle(IPC_CHANNELS.scenePresetsApplyImage, (_event, id: string, dir: string) =>
    attempt(() => applyPresetImage(id, dir)),
  );

  ipcMain.handle(
    IPC_CHANNELS.scenePresetsApplyWatermark,
    (_event, id: string, dir: string, file: string) =>
      attempt(() => applyPresetWatermark(id, dir, file)),
  );

  ipcMain.handle(
    IPC_CHANNELS.editorWriteBitmap,
    (_event, kind: string, dir: string, file: string, bytes: Uint8Array) =>
      attempt(() => writeBitmap(kind, dir, file, bytes)),
  );

  ipcMain.handle(
    IPC_CHANNELS.editorWriteBitmaps,
    (_event, kind: string, dir: string, files: { file: string; bytes: Uint8Array }[]) =>
      attempt(() => writeBitmaps(kind, dir, files)),
  );

  ipcMain.handle(
    IPC_CHANNELS.editorHaveBitmaps,
    (_event, kind: string, dir: string, files: string[]) =>
      attempt(() => Promise.resolve(haveBitmaps(kind, dir, files))),
  );

  ipcMain.handle(
    IPC_CHANNELS.editorSweepBitmaps,
    (_event, kind: string, dir: string, keep: string[]) =>
      attempt(() => sweepBitmaps(kind, dir, keep)),
  );

  // ── the library ──────────────────────────────────────────────────────────
  //
  // Tagged like the rest of them, and not because the scan throws — it already
  // answers with an empty list for an unreadable folder. The renderer reads
  // `result.ok` before `result.value`, so a bare array here is a grid that says
  // "No recordings yet" over a folder with a hundred takes in it, with nothing
  // logged on either side. `ipcMain.handle` does not check what its callback
  // returns and `invoke` answers `any`, so nothing but this catches it.
  ipcMain.handle(
    IPC_CHANNELS.projectsList,
    // `still` says which library is asking: the recordings, the screenshots,
    // or — absent — everything, which is what the command line lists.
    (_event, limit?: number, offset?: number, still?: boolean) =>
      attempt(() => listProjects(limit, offset, still)),
  );

  /**
   * The recording behind a route, and the record that the window is on it.
   *
   * One call for both, because they are one event: this promise resolving is
   * what the editor renders from, and main cannot learn where the window went
   * any earlier than the window asking.
   *
   * `null` rather than a throw for a name that resolves nowhere. The route puts
   * up "this recording could not be opened"; an error here would be reported by
   * nothing, since there is no longer a grid on screen waiting for an answer.
   */
  ipcMain.handle(IPC_CHANNELS.editorSession, (_event, name: string) =>
    attempt(async () => {
      const dir = workspace.enterRecording(name);
      return dir ? await readEditorSession(dir) : null;
    }),
  );

  /**
   * The rest of the recording, once its editor is drawn.
   *
   * Resolved against the recordings folder the same way `editorSession` is, and
   * deliberately *without* entering the recording: the window is already on it,
   * and entering again would flush an edit in the middle of one.
   *
   * `null` for a name that resolves nowhere, which is a recording trashed in the
   * moment between the two calls. The editor keeps the manifest's numbers.
   */
  ipcMain.handle(IPC_CHANNELS.editorSessionDetails, (_event, name: string) =>
    attempt(async () => {
      const dir = recordingPath(name);
      return dir ? await readSessionDetails(dir) : null;
    }),
  );

  ipcMain.handle(IPC_CHANNELS.editorLeave, () => attempt(() => workspace.leaveRecording()));

  /**
   * More footage for the recording being edited.
   *
   * Flushed here as well as in the renderer, because the merge is about to append
   * a clip to `project.json`: a save still held on this side would be written
   * over the merged one the moment anything asked for it.
   *
   * The directory comes from `workspace`, never from the renderer — the renderer
   * knows a recording's name and nothing about where it lives, which is the rule
   * every other editor channel follows.
   */
  ipcMain.handle(IPC_CHANNELS.editorAddRecording, () =>
    attempt(async () => {
      const dir = workspace.currentDir;
      if (!dir) return null;

      workspace.flush();
      await flow.extendRecording(dir);
      return null;
    }),
  );

  /**
   * A video from outside, as another clip on this recording.
   *
   * The same two flushes `editorAddRecording` does, and the same rule about the
   * directory: it comes from `workspace`, never from the renderer. The picker is
   * opened here rather than in the renderer because a renderer cannot open one —
   * and answering `false` for a dismissed picker is what keeps the editor from
   * reloading itself for nothing.
   */
  ipcMain.handle(IPC_CHANNELS.editorImportVideo, () =>
    attempt(async () => {
      const dir = workspace.currentDir;
      if (!dir) return false;

      const source = await chooseVideo(workspace.browserWindow());
      if (!source) return false;

      workspace.flush();

      const merged = await importVideo(dir, source);
      // Reloaded from here, exactly as a finished take is: the editor is holding
      // a manifest that is now a take out of date, and the route does not change.
      if (merged) workspace.resumeEditing(dir);
      return merged !== null;
    }),
  );

  ipcMain.handle(IPC_CHANNELS.editorSoundBank, (_event, profile: string) =>
    attempt(() => readSoundBank(profile)),
  );

  ipcMain.handle(IPC_CHANNELS.editorSoundSample, (_event, profile: string) =>
    attempt(() => readSoundSample(profile)),
  );

  ipcMain.handle(IPC_CHANNELS.projectsRename, (_event, dir: string, name: string) =>
    attempt(() => renameProject(dir, name)),
  );

  ipcMain.handle(IPC_CHANNELS.projectsDelete, (event, dir: string) =>
    attempt(async () => {
      const deleted = await deleteRecording(dir, BrowserWindow.fromWebContents(event.sender));
      // Back to the grid rather than closing: the editor and the grid share one
      // window, and closing it over a delete would take the whole app off
      // screen. Only when it was this recording on show — a delete from the
      // grid leaves the grid exactly where it is.
      if (deleted && workspace.currentDir === dir) workspace.showProjects();
      return deleted;
    }),
  );

  /**
   * The whole selection, behind one sheet.
   *
   * Answers with the directories that actually went, so the grid can drop them
   * without re-listing — and so a decline, which is an empty array, is not
   * mistaken for a failure.
   */
  ipcMain.handle(IPC_CHANNELS.projectsDeleteMany, (event, dirs: string[]) =>
    attempt(async () => {
      const deleted = await deleteRecordings(dirs, BrowserWindow.fromWebContents(event.sender));
      // Back to the grid if the recording on screen was among them, for the
      // reason the single delete does it: the editor and the grid share one
      // window, and closing it would take the whole app off screen.
      if (workspace.currentDir && deleted.includes(workspace.currentDir)) workspace.showProjects();
      return deleted;
    }),
  );

  ipcMain.handle(IPC_CHANNELS.projectsSavePoster, (_event, dir: string, dataUrl: string) =>
    attempt(() => savePoster(dir, dataUrl)),
  );

  ipcMain.handle(IPC_CHANNELS.projectsComposition, (_event, dir: string) =>
    attempt(() => readComposition(dir)),
  );

  ipcMain.handle(IPC_CHANNELS.projectsDetails, (_event, dir: string) =>
    attempt(() => readDetails(dir)),
  );

  // ── finished exports ─────────────────────────────────────────────────────
  //
  // Tagged like the library's own listing, and for the same reason: the pane
  // reads `result.ok` before `result.value`, so a bare array here is an empty
  // pane over a ledger with a hundred entries in it.
  ipcMain.handle(IPC_CHANNELS.exportsList, () => attempt(() => listExports()));

  ipcMain.handle(IPC_CHANNELS.exportsOpen, (_event, path: string) =>
    attempt(() => openExport(path)),
  );

  ipcMain.handle(IPC_CHANNELS.exportsSaveThumbnail, (_event, path: string, dataUrl: string) =>
    attempt(() => saveExportThumbnail(path, dataUrl)),
  );

  // The sheet hangs off the window that asked, so it cannot open behind the
  // editor it belongs to.
  ipcMain.handle(IPC_CHANNELS.exportChoose, (event, format: ExportFormat) =>
    attempt(() => chooseExportTarget(format, BrowserWindow.fromWebContents(event.sender))),
  );

  ipcMain.handle(IPC_CHANNELS.exportStart, (_event, request: ExportRequest) =>
    attempt(() => startExport(request)),
  );

  // The sheet hangs off the asking window here too, for the same reason.
  ipcMain.handle(IPC_CHANNELS.exportStill, (event, dir: string, bytes: Uint8Array) =>
    attempt(() => saveStill(dir, bytes, BrowserWindow.fromWebContents(event.sender))),
  );

  ipcMain.handle(IPC_CHANNELS.exportCancel, () => attempt(() => cancelExport()));

  ipcMain.handle(IPC_CHANNELS.exportCopy, (_event, path: string) =>
    attempt(() => copyExport(path)),
  );

  // ── the quick view ───────────────────────────────────────────────────────
  //
  // Everything here is performed on the capture the card is showing rather
  // than on a directory the window names. The renderer holds one either way,
  // and reading it from main is what keeps the card's buttons from being a
  // channel that exports, copies or reveals any path a window cares to send.
  ipcMain.handle(IPC_CHANNELS.quickViewState, () => quickView.current());

  ipcMain.handle(IPC_CHANNELS.quickViewClose, () => quickView.hide());

  ipcMain.handle(IPC_CHANNELS.quickViewEdit, () => {
    const capture = quickView.current();
    if (capture) flow.openEditor(capture.dir);
  });

  ipcMain.handle(IPC_CHANNELS.quickViewAddClip, () =>
    attempt(async () => {
      const capture = quickView.current();
      // Never a screenshot: a still has no clock for a second take to land on,
      // and the card does not offer it.
      if (!capture || capture.still) return;
      await flow.extendRecording(capture.dir);
    }),
  );

  ipcMain.handle(IPC_CHANNELS.quickViewExport, () =>
    attempt(() => {
      const capture = quickView.current();
      if (!capture) return { path: null, needsUpgrade: false };
      return quickExport(capture.dir, capture.still);
    }),
  );

  // The finished file for a video, the picture itself for a shot — see
  // `copyCapture`. The path comes from the renderer because it is the one that
  // knows whether this card's export has finished.
  ipcMain.handle(IPC_CHANNELS.quickViewCopy, (_event, exported: string | null) =>
    attempt(() => {
      const capture = quickView.current();
      if (capture) copyCapture(capture.dir, capture.still, exported);
    }),
  );

  // Only a path the app wrote, which `revealExport` is what checks: this is
  // Finder reached from a click, and the path comes from a window.
  ipcMain.handle(IPC_CHANNELS.quickViewReveal, (_event, path: string) =>
    attempt(() => revealExport(path)),
  );

  // A language is passed only when somebody picks one, and picking one is both
  // a choice to remember and a request to start again in it. Without one the
  // run extends whatever is there in the remembered language.
  ipcMain.handle(IPC_CHANNELS.transcribeStart, (_event, dir: string, language?: string) =>
    attempt(async () => {
      if (language) flow.updatePreferences({ speechLanguage: language });
      const locale = language ?? (await resolveSpeechLocale(flow.preferences().speechLanguage));
      await startTranscribe(dir, { locale, replace: language !== undefined });
    }),
  );

  ipcMain.handle(IPC_CHANNELS.transcribeLanguages, () =>
    attempt(() => speechLanguages(flow.preferences().speechLanguage)),
  );

  ipcMain.handle(IPC_CHANNELS.transcribeCancel, () => attempt(() => cancelTranscribe()));

  ipcMain.handle(IPC_CHANNELS.authState, () => authState());

  // Answers as soon as the browser is open, not when the sign-in finishes. The
  // result comes back on `authChanged`, because the user may take minutes over
  // it or never come back at all — and a promise awaiting that would leave the
  // button that called it spinning for ever.
  ipcMain.handle(IPC_CHANNELS.authSignIn, () => attempt(() => beginSignIn()));

  ipcMain.handle(IPC_CHANNELS.authSignOut, () => attempt(() => signOut()));

  ipcMain.handle(IPC_CHANNELS.authOpenDashboard, () => attempt(() => openDashboard()));

  // Wrapped in `attempt` and awaited to the end, unlike the sign-in above: the
  // dialog holds its Send button until this answers, and the answer is the
  // whole point — a report that did not arrive must not read as one that did.
  ipcMain.handle(IPC_CHANNELS.feedbackSend, (_event, message: string, withLog: boolean) =>
    attempt(() => sendFeedback(message, withLog)),
  );

  ipcMain.handle(IPC_CHANNELS.feedbackRate, (_event, rating: number, message: string) =>
    attempt(() => sendRating(rating, message)),
  );

  // ── updates ─────────────────────────────────────────────────────────────
  ipcMain.handle(IPC_CHANNELS.updateState, () => updateState());

  ipcMain.handle(IPC_CHANNELS.updateCheck, () => checkForUpdates());

  // Answers when the download finishes, but nothing waits on it: progress
  // arrives on `updateChanged` many times a second, and that is what the window
  // draws from.
  ipcMain.handle(IPC_CHANNELS.updateDownload, () => downloadUpdate());

  // Two outcomes on one channel because the window offers one button either
  // way: install what was downloaded, or — when Squirrel cannot replace this
  // build, which an unsigned copy never can — open the download page instead.
  ipcMain.handle(IPC_CHANNELS.updateInstall, () => {
    if (updateState().status === "ready") installUpdate();
    else openDownloadPage();
  });

  // Through the flow, like every other request for a surface — one place knows
  // what opening a window entails.
  ipcMain.handle(IPC_CHANNELS.updateOpen, () => flow.openUpdate());

  // ── the licence ─────────────────────────────────────────────────────────
  ipcMain.handle(IPC_CHANNELS.licenceState, () => entitlement());

  // Not wrapped in `attempt`: a failed check is not a failed call. `licence.ts`
  // answers with the last thing it knew, so the renderer always receives a
  // verdict rather than a result it has to decide how to read.
  ipcMain.handle(IPC_CHANNELS.licenceCheck, () => refreshEntitlement());

  ipcMain.handle(IPC_CHANNELS.licenceUpgrade, () => openUpgrade());

  // `on`, not `handle`, like `export:drag` below — and cleaned up by the same
  // `removeAllListeners`, without which a second `registerIpc` would count
  // every prompt twice.
  ipcMain.on(IPC_CHANNELS.licencePrompted, () => trackUpgradePrompt());

  ipcMain.handle(IPC_CHANNELS.shareStart, (_event, share: ShareRequest) =>
    attempt(() => startShare(share)),
  );

  ipcMain.handle(IPC_CHANNELS.shareCancel, () => attempt(() => cancelShare()));

  // `on`, not `handle`: see the channel's own note. This one is cleaned up by
  // `removeIpc`'s `removeAllListeners`, which `removeHandler` does not cover.
  ipcMain.on(IPC_CHANNELS.exportDrag, (event, path: string, icon: string) => {
    dragExport(event.sender, path, icon);
  });

  // The same, for a row in the Exports pane. A channel of its own rather than
  // the one above because the icon comes from somewhere else: the pane holds a
  // URL for the cached still and not its bytes, so main reads the file.
  ipcMain.on(IPC_CHANNELS.exportsDrag, (event, path: string) => {
    dragListedExport(event.sender, path);
  });
}

/**
 * Tells every window how far along an update is.
 *
 * Broadcast because four surfaces show it — the update window, the tray menu,
 * the Settings pane and the recording panel — and the download progress that
 * drives it arrives many times a second from a place none of them can see.
 */
export function broadcastUpdateState(state: UpdateState): void {
  toEveryWindow(IPC_CHANNELS.updateChanged, state);
}

/** Tells every open window what macOS now says about opening at login. */
export function broadcastLoginItem(enabled: boolean | null): void {
  toEveryWindow(IPC_CHANNELS.loginItemChanged, enabled);
}

/** Pushes panel state to every live renderer. */
export function broadcastDockState(state: DockState): void {
  toEveryWindow(IPC_CHANNELS.dockChanged, state);
}

/** The prompter's rare changes: script, pause, listening. The position is not here. */
export function broadcastTeleprompter(state: TeleprompterState): void {
  toEveryWindow(IPC_CHANNELS.teleprompterChanged, state);
}

/**
 * Tells every window who is signed in.
 *
 * Broadcast because three surfaces show it — the welcome flow, the settings
 * pane and the export dialog's Share button — and two of them being open at
 * once with different answers is exactly the disagreement a broadcast exists to
 * prevent.
 */
export function broadcastAuthState(state: AuthState): void {
  toEveryWindow(IPC_CHANNELS.authChanged, state);
}

/**
 * Tells every window whether this Mac may export.
 *
 * Broadcast for the same reason the auth state is: the verdict changes while a
 * browser is open somewhere else, and the upgrade dialog waiting on it is not
 * necessarily in the window that opened the browser.
 */
export function broadcastEntitlement(value: Entitlement): void {
  toEveryWindow(IPC_CHANNELS.licenceChanged, value);
}

export function removeIpc(): void {
  for (const channel of Object.values(IPC_CHANNELS)) {
    ipcMain.removeHandler(channel);
    // `removeHandler` only undoes `handle`. A channel registered with `on`
    // would survive it and be registered a second time on the next
    // `registerIpc`, so every drag would then start twice.
    ipcMain.removeAllListeners(channel);
  }
  for (const window of BrowserWindow.getAllWindows()) window.destroy();
}
