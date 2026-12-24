/**
 * Facade over the native recorder addon.
 *
 * Everything in the main process talks to recording through this interface
 * rather than importing `@prequel/recorder` directly, so tests can substitute a
 * fake and end-to-end runs can avoid touching ScreenCaptureKit — and therefore
 * TCC — altogether.
 */
import type {
  DisplaySafeArea,
  ExportOptions,
  ExportProgress as NativeExportProgress,
  MediaProbe,
  RecordingResult,
  RecordingState,
  SoundBank,
  SoundCues,
  SoundEvents,
  SoundSample,
  SpeechAvailability,
  SpeechLanguage,
  TrackProbe,
  TranscribeOptions,
  TranscribeUpdate,
} from "@prequel/recorder";

import type { PermissionStatus, Region, Target, TargetKind } from "../shared/contract.js";

export type {
  DisplaySafeArea,
  ExportOptions,
  MediaProbe,
  NativeExportProgress,
  PermissionStatus,
  RecordingResult,
  RecordingState,
  SoundBank,
  SoundCues,
  SoundEvents,
  SoundSample,
  SpeechAvailability,
  SpeechLanguage,
  Target,
  TrackProbe,
  TranscribeOptions,
  TranscribeUpdate,
};

/**
 * What the addon needs to begin a recording.
 *
 * Mirrors the addon's generated `RecordRequest` but uses the app's plain string
 * unions. The single `as unknown as Recorder` cast in `getRecorder` is where
 * the two representations meet — they are runtime-identical.
 */
/** An audio input as AVFoundation names it. */
export interface NativeMicrophone {
  /** `AVCaptureDevice.uniqueID`. */
  id: string;
  /** `AVCaptureDevice.localizedName`. */
  name: string;
  /** Whether macOS treats this as the input to use, and so the one a take hears. */
  isDefault: boolean;
}

/** A camera as AVFoundation names it, which is not how Chromium names it. */
export interface NativeCamera {
  /** `AVCaptureDevice.uniqueID`. */
  id: string;
  /** `AVCaptureDevice.localizedName`. */
  name: string;
}

export interface StartRecordingRequest {
  targetKind: TargetKind;
  targetId: number;
  /** Target geometry in points, as already measured by the shell. */
  bounds: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
  /** Directory the session's tracks are written into. */
  outputPath: string;
  fps?: number;
  /** `"h264"` or `"hevc"`. */
  codec?: string;
  showCursor?: boolean;
  /** Keep the moment and class of each key press. Defaults to true in the addon. */
  captureKeys?: boolean;
  /** Keep the shortcut chords. Defaults to true in the addon. */
  captureShortcuts?: boolean;
  /** Sub-region of the target to capture, in points relative to its origin. */
  crop?: { x: number; y: number; width: number; height: number };
  systemAudio?: boolean;
  /** Write the system track as FLAC rather than AAC. Defaults to false in the addon. */
  losslessSystemAudio?: boolean;
  microphone?: boolean;
  /**
   * Camera to record as a fourth track, by `uniqueID` or exact
   * `localizedName`. Omit to record no camera.
   */
  camera?: string;
  /**
   * Wall-clock start as an ISO 8601 string, recorded in the manifest.
   *
   * For display only — synchronisation is answered by the per-track offsets,
   * which are on the session clock rather than the wall clock.
   */
  startedAt?: string;
  /**
   * `CGWindowID`s to keep out of the recording.
   *
   * Electron's `setContentProtection(true)` does *not* hide a window from
   * ScreenCaptureKit on current macOS, so this is the only mechanism that
   * works. Read the ids from `BrowserWindow.getMediaSourceId()`.
   */
  excludedWindowIds?: number[];
}

/**
 * What the addon needs to take one still frame.
 *
 * The overlapping half of `StartRecordingRequest`, and deliberately the same
 * field names: the panel hands the same selection to either, and two spellings
 * of "which target, cropped how" is one chance for a still and a recording of
 * the same thing to come out differently framed.
 */
export interface CaptureStillRequest {
  targetKind: TargetKind;
  targetId: number;
  /** Target geometry in points, as already measured by the shell. */
  bounds: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
  /** Where the PNG is written. Parent directories are created. */
  outputPath: string;
  /** Sub-region of the target, in points relative to its origin. */
  crop?: { x: number; y: number; width: number; height: number };
  /**
   * Bake the pointer into the shot. Defaults to false in the addon, which is
   * the opposite of a recording — see `StillOptions::show_cursor`.
   */
  showCursor?: boolean;
  /** `CGWindowID`s to keep out of the shot. Same necessity as above. */
  excludedWindowIds?: number[];
}

/** What a still turned out to be, in pixels. */
export interface CaptureStillResult {
  width: number;
  height: number;
}

export interface ListenOptions {
  /** BCP-47. The engine may resolve it to a near neighbour it does have. */
  locale: string;
  /**
   * Words the engine should expect — the script's own vocabulary. Product
   * names and proper nouns are what generic recognition gets wrong, and both
   * engines take a list to favour.
   */
  vocabulary: string[];
  /**
   * The microphone to listen with, by label — the same `localizedName` the
   * recorder is handed. Omitted, the listener opens the system default, which
   * is the wrong microphone whenever the user chose another.
   */
  microphone?: string;
}

export interface ListenUpdate {
  /**
   * `listening` once the microphone is open; `level` ten times a second while
   * it is; `partial` and `final` carry a hypothesis; `failed` ends it with a
   * code; `stopped` acknowledges the stop.
   */
  stage: "listening" | "level" | "partial" | "final" | "failed" | "stopped";
  /** The whole of what the current session has heard, as text. */
  text?: string;
  /**
   * Which session the hypothesis belongs to. The engine restarts itself now
   * and then — `SFSpeechRecognizer` caps a request at about a minute — and
   * each restart begins a new hypothesis from nothing.
   */
  session?: number;
  /** Microphone level, 0–1, for the island's meter. */
  level?: number;
  code?: string;
  message?: string;
}

export interface Recorder {
  /** Current Screen Recording grant. Does not prompt. */
  screenAccessStatus(): PermissionStatus;
  /** Shows the macOS Screen Recording prompt. Only ever fires once per app. */
  requestScreenAccess(): PermissionStatus;
  /** The Input Monitoring grant — what lets the tap see keys. See `permission.rs`. */
  inputMonitoringStatus(): PermissionStatus;
  /** Shows the Input Monitoring prompt, once per app, and lists the app in the pane. */
  requestInputMonitoring(): PermissionStatus;
  /** Displays and on-screen windows available to record. */
  listTargets(): Promise<Target[]>;
  /** Cameras as AVFoundation sees them. Does not prompt or open anything. */
  listCameras(): NativeCamera[];
  /**
   * Audio inputs, with the one macOS treats as the default marked.
   *
   * Main's only way to name a microphone: the panel's picker is populated from
   * `navigator.mediaDevices` in a renderer, which a command line cannot reach.
   * Listing is not choosing — a take records the default input, because
   * ScreenCaptureKit captures the microphone rather than a device the app
   * opens.
   */
  listMicrophones(): NativeMicrophone[];

  /**
   * The strip a display's notch and menu bar occupy, or null for an unknown id.
   *
   * Electron's `Display` has no safe area, and the teleprompter is drawn as
   * the notch grown outwards, so it needs the notch's height and edges. Read
   * from `NSScreen`, which is why this is synchronous: napi runs on the AppKit
   * main thread already.
   */
  displaySafeArea(displayId: number): DisplaySafeArea | null;

  /**
   * Opens a camera before there is anything to record with it.
   *
   * Called when the countdown appears, so the sensor has settled on an exposure
   * by the time the first frame is written — a camera opened at the instant
   * recording starts spends its first second or two dark. Turns the camera
   * light on, so it is paired with `releaseCamera` on every path that does not
   * reach a recording.
   *
   * Never fatal: `startRecording` opens the camera itself if this was not
   * called, failed, or was called for a camera the user then changed.
   */
  prepareCamera(device: string): Promise<void>;
  /** Closes a camera opened by `prepareCamera`, if one is still open. */
  releaseCamera(): void;

  startRecording(request: StartRecordingRequest): Promise<void>;
  /**
   * Screen frames delivered so far, or a negative number meaning "no answer":
   * `-1` when nothing is recording, `-2` when the capture lock was busy.
   *
   * Only `0` says the stream has delivered nothing, which is the one thing
   * worth acting on. See `CaptureFlow.watchFirstFrames`.
   */
  screenFramesSoFar(): number;
  stopRecording(): Promise<RecordingResult>;
  pauseRecording(): void;
  resumeRecording(): void;
  recordingState(): RecordingState;

  /**
   * Reads back what a finished session's files actually contain.
   *
   * The manifest describes what the recorder believed it wrote; this is the
   * media's own account of its dimensions and duration. Tracks whose files are
   * absent are simply omitted — a silent microphone writes no file, and that is
   * a normal recording.
   */
  probeSession(dir: string): Promise<TrackProbe[]>;

  /**
   * Reads what one file — any file, from anywhere — actually holds.
   *
   * `probeSession`'s opposite number, for the import: that one walks a
   * directory of files this app wrote and reports one track each, and this one
   * is handed a file nobody here made and has to say whether it has a picture,
   * whether it has sound, and how long it runs. Whether it has sound is the
   * answer that matters most — see `import-video.ts`.
   */
  probeMedia(path: string): Promise<MediaProbe>;

  /**
   * Plans a recording's typing and click sounds from what it noted.
   *
   * Synchronous and cheap — a pass over the presses. The plan is drawn from
   * the seed, so the same recording plans the same sounds every time it is
   * opened, and the export given these cues places the same voices.
   */
  soundCues(events: SoundEvents): SoundCues;

  /**
   * Renders every voice of one keyboard or mouse, by id.
   *
   * A few milliseconds and a few megabytes per bank; main caches them. Throws
   * for an id the addon does not know.
   */
  soundBank(profile: string): SoundBank;

  /**
   * A ready-mixed listen of one keyboard or mouse, by id.
   *
   * For the picker's play button, before a profile has recorded anything of
   * its own to preview: a few seconds of typing for a keyboard, one click for
   * a mouse. Throws for an id the addon does not know.
   */
  soundSample(profile: string): SoundSample;

  /**
   * Screenshots the current desktop picture to `path`, as a PNG.
   *
   * `displayId` of 0 means the main display. A screenshot rather than a file
   * lookup because macOS 14+ does not reliably name the wallpaper file, and a
   * dynamic or video wallpaper has no still image to name.
   */
  captureWallpaper(displayId: number, path: string): Promise<void>;

  /**
   * The rectangles drawn on a display, for the area picker to snap to.
   *
   * One screenshot and a walk over it, so it runs on a worker thread. Points
   * relative to the display's own origin, which is what an overlay draws in.
   *
   * `excludedWindowIds` keeps windows out of the shot — pass the picker's own
   * overlays, or the only rectangle found is a sheet of dimming.
   */
  findShapes(displayId: number, excludedWindowIds: number[]): Promise<Region[]>;

  /**
   * Writes one frame of a display, a window or a region to a PNG.
   *
   * The screenshot path, and separate from `startRecording` because
   * `SCScreenshotManager` hands over a single sample buffer and is done — there
   * is no session to start, pause or stop, and nothing is held between calls.
   *
   * Returns the picture's own size, rather than leaving it to be read back off
   * the file: the caller writes a `session.json` naming the shot, and an image
   * decoded twice is two answers to how big it is.
   */
  captureStill(request: CaptureStillRequest): Promise<CaptureStillResult>;

  /**
   * Renders an edit to a single MP4.
   *
   * Returns immediately; progress arrives on the callback, and completion is a
   * terminal progress event rather than a resolved promise — one channel means
   * "done" cannot overtake the tick before it.
   */
  startExport(
    options: ExportOptions,
    onProgress: (error: Error | null, progress: NativeExportProgress) => void,
  ): void;

  /** Asks the running export to stop. Safe when nothing is running. */
  cancelExport(): void;

  /**
   * What macOS can transcribe here, without asking anyone for permission.
   *
   * Cheap and prompt-free on purpose: the editor calls it to decide whether to
   * offer captions at all, and a TCC dialog nobody asked for is worse than a
   * button that says it cannot.
   */
  speechAvailability(locale: string): SpeechAvailability;

  /**
   * The languages `startTranscribe` accepts here, from whichever engine it
   * would run. Prompt-free, like `speechAvailability`.
   */
  speechLanguages(): Promise<SpeechLanguage[]>;

  /**
   * Starts an on-device transcription. Same shape as `startExport`, and for the
   * same reasons — a long job on its own thread, with completion arriving as a
   * terminal update rather than a resolved promise.
   */
  startTranscribe(
    options: TranscribeOptions,
    onProgress: (error: Error | null, update: TranscribeUpdate) => void,
  ): void;

  /** Asks the running transcription to stop. Safe when nothing is running. */
  cancelTranscribe(): void;

  /**
  /**
   * Whether this machine has Apple's voice isolation unit.
   *
   * macOS 13 and up, and the app needs 14 — so this is only false if the
   * component is ever dropped. Asked anyway, because the editor draws a
   * control either way and a control that does nothing is worse than none.
   */
  canEnhanceVoice(): boolean;

  /**
   * Cleans a microphone track into a second file, and says how many
   * milliseconds of audio it wrote.
   *
   * A promise rather than `startExport`'s thread-and-callback: it renders
   * about ninety times faster than real time — half that at `Studio`, which
   * passes over the track twice — so the longest take anyone has is seconds of
   * work with no fraction worth drawing.
   */
  enhanceVoice(
    input: string,
    output: string,
    level: "Light" | "Strong" | "Studio",
  ): Promise<number>;

  /**
   * Writes a microphone track's voice as one channel, if it has more than one.
   *
   * False, having written nothing, for a take that is already one channel —
   * every take on a Mac's own microphone. True for an audio interface's pair,
   * which records the voice on one side only and would play in one ear.
   */
  foldVoice(input: string, output: string): Promise<boolean>;

  /**
   * The loudest sample in each 50 ms of an audio file, raw 0–1 amplitude.
   *
   * Streamed through AVFoundation at a low rate, so the memory it holds does
   * not grow with the length of the take. This is the whole reason the editor
   * does not decode the file itself: `decodeAudioData` holds the entire file
   * as PCM, and an hour of it was enough to kill the renderer on open.
   */
  audioPeaks(path: string): Promise<Float32Array>;

  /**
   * Starts listening to the microphone and reporting what is heard, live.
   *
   * For the teleprompter. The same on-device engines as `startTranscribe`,
   * fed from the default input rather than a file, and reporting each
   * hypothesis as it changes. `stopListening` is the only way it ends; a
   * `failed` update says why it could not start or carry on.
   */
  startListening(
    options: ListenOptions,
    onUpdate: (error: Error | null, update: ListenUpdate) => void,
  ): void;

  /** Stops listening. Safe when nothing is listening. */
  stopListening(): void;

  /**
   * Points the native side's diagnostics at the app's log file.
   *
   * Every Rust crate here logs through `tracing`, which discards everything
   * unless a subscriber is installed — so without this a skipped background or
   * an unreadable track is reported to nobody.
   */
  setLogFile(path: string): void;
}

/** Error codes the native layer prefixes onto its messages. */
export const RecorderErrorCode = {
  ScreenAccessDenied: "SCREEN_ACCESS_DENIED",
  Timeout: "TIMEOUT",
  DisplayNotFound: "DISPLAY_NOT_FOUND",
  DisplayAsleep: "DISPLAY_ASLEEP",
  WindowNotFound: "WINDOW_NOT_FOUND",
  ScreenCaptureKit: "SCREEN_CAPTURE_KIT",
  /**
   * The stream started and then delivered nothing.
   *
   * Noticed twice: while the recording runs, by `watchFirstFrames`, and again
   * at the stop, where the native side has an empty screen track and says so
   * under this code rather than as the encoder failure it used to be.
   */
  NoScreenFrames: "NO_SCREEN_FRAMES",
  Encode: "ENCODE",
  AlreadyRecording: "ALREADY_RECORDING",
  NotRecording: "NOT_RECORDING",
  UnknownCodec: "UNKNOWN_CODEC",
  CameraNotFound: "CAMERA_NOT_FOUND",
  CameraUnavailable: "CAMERA_UNAVAILABLE",
  RecorderPoisoned: "RECORDER_POISONED",
  AlreadyTranscribing: "ALREADY_TRANSCRIBING",
} as const;

export type RecorderErrorCode = (typeof RecorderErrorCode)[keyof typeof RecorderErrorCode];

/**
 * Splits a native error into its machine-readable code and human message.
 *
 * The Rust side formats errors as `CODE: message`; the code lets the UI branch
 * (e.g. show a "grant permission" flow) without matching on prose.
 */
export function describeRecorderError(error: unknown): {
  code: RecorderErrorCode | null;
  message: string;
} {
  const raw = error instanceof Error ? error.message : String(error);
  const separator = raw.indexOf(": ");
  if (separator === -1) return { code: null, message: raw };

  const candidate = raw.slice(0, separator);
  return Object.values(RecorderErrorCode).includes(candidate as RecorderErrorCode)
    ? { code: candidate as RecorderErrorCode, message: raw.slice(separator + 2) }
    : { code: null, message: raw };
}

let cached: Recorder | null = null;

/**
 * Loads the native recorder.
 *
 * There is no stub behind an environment variable any more. Tests that need a
 * stand-in build one themselves and hand it to `setRecorder` below, which is
 * both explicit at the call site and impossible to leave switched on by a stray
 * variable in a shell that then records nothing for the rest of the afternoon.
 */
export async function getRecorder(): Promise<Recorder> {
  if (cached) return cached;

  cached = (await import("@prequel/recorder")) as unknown as Recorder;

  return cached;
}

/** Replaces the recorder. Tests only. */
export function setRecorder(recorder: Recorder | null): void {
  cached = recorder;
}
