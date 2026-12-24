/**
 * Deterministic stand-in for the native recorder. Tests only.
 *
 * Imported directly by the suites that need it and handed to `setRecorder`.
 * There is deliberately no environment variable that swaps it in at runtime:
 * one that did meant a shell with a stale export in it could record nothing at
 * all, indistinguishably from the app being broken.
 *
 * It satisfies the same `Recorder` contract as the real addon — including the
 * same error codes for invalid transitions — so the tests exercise the real
 * error paths rather than a happy-path mock.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type { CursorSample, KeyPress, Manifest, Shortcut, Track } from "../shared/manifest.js";
import {
  CAMERA_MATTE_FILE_NAME,
  MANIFEST_FILE_NAME,
  MANIFEST_VERSION,
  TRACK_FILE_NAMES,
} from "../shared/manifest.js";
import type {
  Recorder,
  RecordingResult,
  RecordingState,
  StartRecordingRequest,
  Target,
} from "./recorder.js";

const NS_PER_MS = 1_000_000;

/** Smallest bytes that will pass as an M4A container. */
const STUB_M4A = Buffer.from(
  "AAAAIGZ0eXBNNEEgAAAAAE00QSBtcDQyaXNvbQAAAAhmcmVlAAAACG1kYXQ=",
  "base64",
);

const FAKE_TARGETS: Target[] = [
  {
    kind: "Display",
    id: 1,
    title: "Display 3024×1964",
    appName: "",
    appPath: "",
    bounds: { x: 0, y: 0, width: 1512, height: 982 },
    scaleFactor: 2,
  },
  {
    kind: "Display",
    id: 2,
    title: "Display 2560×1440",
    appName: "",
    appPath: "",
    bounds: { x: 1512, y: 0, width: 2560, height: 1440 },
    scaleFactor: 1,
  },
  {
    kind: "Window",
    id: 1001,
    title: "prequel — recorder.rs",
    appName: "Visual Studio Code",
    appPath: "/Applications/Visual Studio Code.app",
    bounds: { x: 120, y: 80, width: 1400, height: 900 },
    scaleFactor: 1,
  },
  {
    kind: "Window",
    id: 1002,
    title: "Inbox",
    appName: "Safari",
    appPath: "/Applications/Safari.app",
    bounds: { x: 300, y: 200, width: 1100, height: 800 },
    scaleFactor: 1,
  },
];

/**
 * Smallest bytes that decode as a PNG — one opaque pixel.
 *
 * Real bytes rather than a stub, unlike the two containers either side of it: a
 * still session's only picture *is* this file, and the editor draws it through
 * an `<img>` that either decodes or shows nothing at all. An invented
 * non-image would make a screenshot look like it worked and open an editor with
 * a hole in it.
 */
const STUB_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);

/** Smallest bytes that `ffprobe` and Finder will accept as an MP4 container. */
const STUB_MP4 = Buffer.from(
  "AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAAIZnJlZQAAAAhtZGF0",
  "base64",
);

/** The camera's plausible warm-up, matching `cameraStartMs` in the result. */
const CAMERA_START_MS = 250;

/**
 * The microphone's plausible warm-up.
 *
 * Non-zero for the same reason the camera's is. Every session media file is
 * written zero-based, so a track's late start exists only in the manifest —
 * and a transcript's word times are the provider's offsets into `mic.m4a` plus
 * exactly this number. A fake that started the microphone at zero would let
 * captions that are systematically a fifth of a second early pass every test
 * and every manual check on this machine.
 */
const MIC_START_MS = 180;

/**
 * Writes the session manifest, as the native recorder does on stop.
 *
 * The offsets matter more than the file bytes: the camera track starts late,
 * and anything reassembling the tracks has to honour that. A fake that wrote
 * every track starting at zero would let a sync bug pass unnoticed.
 */
function writeManifest(
  request: StartRecordingRequest,
  target: Target,
  summary: { durationMs: number; width: number; height: number; camera: boolean },
): void {
  const duration = summary.durationMs * NS_PER_MS;
  const fps = request.fps ?? 60;

  // One segment per track, as a fresh capture always writes: this is a single
  // take, whether it is the first of a recording or one main is about to merge
  // into an existing session.
  const tracks: Track[] = [
    {
      kind: "screen",
      segments: [
        {
          file_name: TRACK_FILE_NAMES.screen,
          // The screen anchors the clock, so it starts at zero by construction.
          start: 0,
          end: duration,
          width: summary.width,
          height: summary.height,
          samples: Math.round((summary.durationMs / 1000) * fps),
          dropped: 0,
        },
      ],
    },
  ];

  if (summary.camera) {
    tracks.push({
      kind: "camera",
      segments: [
        {
          file_name: TRACK_FILE_NAMES.camera,
          start: CAMERA_START_MS * NS_PER_MS,
          end: duration,
          width: 1280,
          height: 720,
          samples: Math.round((summary.durationMs / 1000) * 30),
          dropped: 0,
          // A matte beside every fake camera, as the native pipeline writes one
          // beside every real one: without it no end-to-end run ever sees the
          // "Remove background" control enabled.
          matte: {
            file_name: CAMERA_MATTE_FILE_NAME,
            width: 512,
            height: 288,
            samples: Math.round((summary.durationMs / 1000) * 30),
            dropped: 0,
          },
        },
      ],
    });
  }

  for (const kind of ["system_audio", "microphone"] as const) {
    const requested = kind === "system_audio" ? request.systemAudio : request.microphone;
    if (!requested) continue;

    // System audio is tapped from the same stream as the screen and starts with
    // it; the microphone is a device and has to open first.
    const start = kind === "microphone" ? MIC_START_MS * NS_PER_MS : 0;

    tracks.push({
      kind,
      segments: [
        {
          file_name: TRACK_FILE_NAMES[kind],
          start,
          end: duration,
          samples: Math.round(((summary.durationMs - start / NS_PER_MS) / 1000) * 48_000),
          dropped: 0,
        },
      ],
    });
  }

  // Optional on the addon's request type, though the session always stamps it.
  // Falling back keeps the fake from writing a manifest with `undefined` in it.
  const startedAt = request.startedAt ?? new Date().toISOString();

  const manifest: Manifest = {
    version: MANIFEST_VERSION,
    id: startedAt,
    started_at: startedAt,
    duration,
    source: {
      kind: target.kind === "Display" ? "display" : "window",
      id: target.id,
      title: target.title,
      app_name: target.appName,
      scale_factor: target.scaleFactor,
    },
    tracks,
    // One take, spanning the whole of it.
    takes: [{ dir: "", start: 0, end: duration }],
    // Not baked, so the editor offers the pointer as a layer. Without this the
    // Cursor panel never appears and the fake cannot drive the part of the UI
    // it exists to drive.
    cursor_baked: false,
    cursor: fakeCursor(summary.durationMs),
    // A click and some typing, so the Sounds section has something to play.
    // Omitted when the switch was off, exactly as the addon omits them.
    clicks: [{ at: Math.round(summary.durationMs * 0.2) * NS_PER_MS, x: 0.3, y: 0.3 }],
    ...(request.captureKeys === false ? {} : { key_presses: fakeTyping(summary.durationMs) }),
    ...(request.captureShortcuts === false ? {} : { shortcuts: fakeShortcuts(summary.durationMs) }),
  };

  writeFileSync(join(request.outputPath, MANIFEST_FILE_NAME), JSON.stringify(manifest, null, 2));
}

/**
 * A pointer that crosses the frame and hovers something on the way.
 *
 * The hover is the point of it: the middle third is marked as the link cursor,
 * so the editor's shape swap — arrow, hand, arrow — is exercised by a run that
 * needs no Screen Recording grant. A diagonal sweep rather than anything
 * cleverer, because what is being driven is the panel, not the path.
 */
function fakeCursor(durationMs: number): CursorSample[] {
  const steps = Math.max(2, Math.round(durationMs / 100));

  return Array.from({ length: steps + 1 }, (_, step) => {
    const through = step / steps;

    return {
      at: Math.round(through * durationMs) * NS_PER_MS,
      x: 0.1 + through * 0.8,
      y: 0.15 + through * 0.7,
      hand: through > 1 / 3 && through < 2 / 3,
    };
  });
}

/**
 * A short sentence typed through the middle of the take.
 *
 * A word, a space, a word, Return — enough that every class the sounds tell
 * apart is heard once, at a cadence a real typist has, and nothing longer: the
 * fake exists to drive the panel, not to be listened to.
 */
function fakeTyping(durationMs: number): KeyPress[] {
  const classes: KeyPress["class"][] = [
    ...Array<KeyPress["class"]>(5).fill("letter"),
    "space",
    ...Array<KeyPress["class"]>(4).fill("letter"),
    "backspace",
    "letter",
    "enter",
  ];
  let at = Math.round(durationMs * 0.4);

  return classes.map((cls, index) => {
    const press = { at: at * NS_PER_MS, class: cls };
    at += 90 + (index % 3) * 25;
    return press;
  });
}

/**
 * A handful of shortcuts, spread across the take.
 *
 * Enough shapes that the Keyboard section can be seen doing its work without a
 * real capture: a two-cap chord, a three, and one whose key is a symbol rather
 * than a letter.
 */
function fakeShortcuts(durationMs: number): Shortcut[] {
  const chords = [
    ["⌘", "C"],
    ["⌘", "V"],
    ["⇧", "⌘", "P"],
    ["⌘", "⇥"],
    ["⌃", "⌥", "⌘", "4"],
  ];

  return chords.map((keys, index) => ({
    at: Math.round(durationMs * (0.15 + index * 0.17)) * NS_PER_MS,
    keys,
  }));
}

export function createFakeRecorder(): Recorder {
  let state: RecordingState = "Idle" as RecordingState;
  let request: StartRecordingRequest | null = null;
  let startedAt = 0;
  let pausedAt = 0;
  let pausedTotal = 0;

  return {
    screenAccessStatus: () => "Granted",
    requestScreenAccess: () => "Granted",
    inputMonitoringStatus: () => "Granted",
    requestInputMonitoring: () => "Granted",

    listTargets: async () =>
      FAKE_TARGETS.map((target) => ({ ...target, bounds: { ...target.bounds } })),

    // Named as AVFoundation would, without Chromium's trailing USB ids, so the
    // name-matching the real flow depends on is exercised rather than bypassed.
    listCameras: () => [{ id: "fake-camera-0", name: "FaceTime HD Camera" }],
    listMicrophones: () => [{ id: "fake-mic-0", name: "MacBook Pro Microphone", isDefault: true }],
    // No AppKit to ask, and null is what an external display answers too.
    displaySafeArea: () => null,
    // No device to warm, and nothing that could fail: the fake exists so the
    // whole flow runs on a machine with no camera at all.
    prepareCamera: () => Promise.resolve(),
    releaseCamera: () => {},

    startRecording: async (next) => {
      if (state !== "Idle") {
        throw new Error("ALREADY_RECORDING: a recording is already in progress");
      }
      request = next;
      startedAt = Date.now();
      pausedTotal = 0;
      state = "Recording" as RecordingState;
    },

    pauseRecording: () => {
      if (state !== "Recording") throw new Error("NOT_RECORDING: nothing is being recorded");
      pausedAt = Date.now();
      state = "Paused" as RecordingState;
    },

    resumeRecording: () => {
      if (state !== "Paused") throw new Error("NOT_RECORDING: nothing is being recorded");
      pausedTotal += Date.now() - pausedAt;
      state = "Recording" as RecordingState;
    },

    // A fake is always delivering frames. A test that wants the opposite
    // overrides this, which is what `capture-flow.test.ts` does.
    screenFramesSoFar: () => 60,

    stopRecording: async (): Promise<RecordingResult> => {
      if (state === "Idle" || !request) {
        throw new Error("NOT_RECORDING: nothing is being recorded");
      }
      if (state === "Paused") pausedTotal += Date.now() - pausedAt;

      const durationMs = Math.max(0, Date.now() - startedAt - pausedTotal);
      const fps = request.fps ?? 60;
      const target =
        FAKE_TARGETS.find((t) => t.id === request!.targetId) ?? (FAKE_TARGETS[0] as Target);

      // Produce a real session directory so the UI's "reveal in Finder" path
      // is exercised the same way it is with the native recorder.
      mkdirSync(request.outputPath, { recursive: true });
      writeFileSync(join(request.outputPath, "screen.mp4"), STUB_MP4);

      // A camera produces a second file, as it does natively — otherwise an
      // end-to-end run would pass against a session that is missing a track.
      const camera = request.camera ?? null;
      if (camera) {
        writeFileSync(join(request.outputPath, "camera.mp4"), STUB_MP4);
        writeFileSync(join(request.outputPath, CAMERA_MATTE_FILE_NAME), STUB_MP4);
      }

      const width = Math.round(target.bounds.width * target.scaleFactor) & ~1;
      const height = Math.round(target.bounds.height * target.scaleFactor) & ~1;

      // A requested-but-silent audio track produces no file natively, so the
      // fake only writes one where a device was actually asked for.
      if (request.systemAudio) {
        writeFileSync(join(request.outputPath, TRACK_FILE_NAMES.system_audio), STUB_M4A);
      }
      if (request.microphone) {
        writeFileSync(join(request.outputPath, TRACK_FILE_NAMES.microphone), STUB_M4A);
      }

      // The manifest is what makes a session openable at all — without it the
      // editor has nothing describing how the tracks line up, and an end-to-end
      // run would never get past opening the window.
      writeManifest(request, target, { durationMs, width, height, camera: camera !== null });

      state = "Idle" as RecordingState;
      request = null;

      return {
        frames: Math.round((durationMs / 1000) * fps),
        durationMs,
        width,
        height,
        idleFrames: 0,
        droppedFrames: 0,
        pausedFrames: 0,
        systemAudioSamples: 0,
        microphoneSamples: 0,
        cameraFrames: camera ? Math.round((durationMs / 1000) * 30) : 0,
        // A plausible warm-up, so anything consuming the offset is exercised
        // rather than always seeing a convenient zero.
        cameraStartMs: camera ? CAMERA_START_MS : 0,
        cameraWidth: camera ? 1280 : 0,
        cameraHeight: camera ? 720 : 0,
        cameraMatteFrames: camera ? Math.round((durationMs / 1000) * 30) : 0,
        cameraMatteDropped: 0,
      };
    },

    recordingState: () => state,

    // No screen to look at, so nothing rectangular on it. An empty list is a
    // real answer rather than a failure — it is what the picker gets for a
    // screen with nothing on it — so the area overlay behaves as it always did
    // and the region is dragged out by hand.
    findShapes: async () => [],

    // There is no desktop to screenshot without a real display and grant, and
    // an invented image would make the wallpaper option look like it worked.
    captureWallpaper: async () => {
      throw new Error("WALLPAPER: the fake recorder cannot capture a desktop");
    },

    // Unlike the wallpaper, this one writes a file. The difference is what the
    // picture is for: a wallpaper stands behind a recording and a wrong one is
    // a wrong-looking background, where a still *is* the recording — a
    // screenshot flow with nothing on disk could not be followed as far as an
    // editor at all.
    captureStill: async (request) => {
      mkdirSync(dirname(request.outputPath), { recursive: true });
      writeFileSync(request.outputPath, STUB_PNG);
      // The file's own size, which is one pixel — not the region's, however
      // much more useful a test asserting on dimensions would find that. The
      // caller writes a manifest describing this file, and a manifest that
      // claimed 3024×1964 for a 1×1 PNG would be exactly the
      // manifest-disagrees-with-media state the probe exists to catch.
      return { width: 1, height: 1 };
    },

    // The stub media has no frames to composite, so there is nothing to render.
    // Reported as a failure rather than a silent success, which would leave the
    // editor claiming an export that does not exist.
    startExport: (_options, onProgress) => {
      setTimeout(
        () =>
          onProgress(null, {
            stage: "failed",
            framesDone: 0,
            framesTotal: 0,
            outputPath: undefined,
            message: "the fake recorder cannot export",
          }),
        0,
      );
    },

    cancelExport: () => undefined,

    // No engine behind the fake, so captions are reported as unavailable
    // rather than as present-but-broken — which is what the editor already
    // knows how to say.
    speechAvailability: (locale) => ({ analyzer: false, recogniser: false, locale }),
    speechLanguages: async () => [],

    // Failed rather than silently done, for the same reason the export is: an
    // editor left waiting on a transcript that will never arrive is a spinner
    // that never stops.
    startTranscribe: (_options, onProgress) => {
      setTimeout(
        () =>
          onProgress(null, {
            stage: "failed",
            code: "NO_LOCAL_MODEL",
            message: "the fake recorder cannot transcribe",
          }),
        0,
      );
    },

    cancelTranscribe: () => undefined,

    // No audio unit behind the fake. Reported as absent rather than as a pass
    // that writes nothing, so the editor hides the control instead of offering
    // one that leaves the track exactly as it was.
    canEnhanceVoice: () => false,

    enhanceVoice: () =>
      Promise.reject(new Error("DENOISE_FAILED: the fake recorder cannot clean audio")),

    // Every fake take is one channel, which is the answer that leaves the
    // microphone playing the file it was recorded to.
    foldVoice: () => Promise.resolve(false),

    // No decoder behind the fake. A flat line is what a recording without
    // audio draws, and is what a test that opens the editor should see.
    audioPeaks: () => Promise.resolve(new Float32Array(0)),

    // No microphone behind the fake. Reported as no model rather than as a
    // silent success, so the island says auto-scroll is what it will do.
    startListening: (_options, onUpdate) => {
      setTimeout(
        () =>
          onUpdate(null, {
            stage: "failed",
            code: "NO_LOCAL_MODEL",
            message: "the fake recorder cannot listen",
          }),
        0,
      );
    },

    stopListening: () => undefined,

    // Nothing native to route; the fake's own warnings go through console.
    setLogFile: () => undefined,

    // A plan with the right shape and no variety: every press is variant 0 at
    // unity, centred. The real scheduler lives in `prequel-keysound` and this
    // is deliberately not a second one — the fake exists so the Sounds section
    // renders and the export request carries cues, not so anyone listens.
    soundCues: (events) => {
      const count = events.pressAt.length + events.clickAt.length;
      const at = new Float64Array(count);
      const kind = new Uint8Array(count);
      at.set(events.pressAt);
      kind.set(events.pressClass);
      at.set(events.clickAt, events.pressAt.length);
      kind.fill(5, events.pressAt.length);
      return {
        at,
        kind,
        variant: new Uint8Array(count),
        gain: new Float32Array(count).fill(1),
        pan: new Float32Array(count),
      };
    },

    // No voices at all: a bank with no kinds, which the preview plays as
    // silence. Nothing here can synthesise, and a stand-in tone would be a
    // second opinion about what a keystroke sounds like.
    soundBank: () => ({
      sampleRate: 48_000,
      onset: 0,
      kinds: new Uint8Array(0),
      variants: 0,
      offsets: new Uint32Array([0]),
      samples: new Float32Array(0),
    }),

    // Silence, for the same reason `soundBank` is: the fake exists so the
    // play button has something to call, not so anyone listens to it.
    soundSample: () => ({
      sampleRate: 48_000,
      channels: 2,
      samples: new Float32Array(0),
    }),

    // A fixed answer, because there is nothing here that can decode a file.
    // Everything an import does with it — the manifest it writes, the merge, the
    // clip that lands on the timeline — is exercised by these numbers as well
    // as by real ones, and a test that needs a different shape passes its own
    // through `importedManifest`.
    probeMedia: async () => ({
      duration: 3_000 * NS_PER_MS,
      hasVideo: true,
      hasAudio: true,
      width: 1920,
      height: 1080,
      frameRate: 30,
    }),

    // Reads the manifest the fake itself wrote, so the shape the editor
    // receives matches the native probe's without needing real media.
    probeSession: async (dir) => {
      let manifest: Manifest;
      try {
        manifest = JSON.parse(readFileSync(join(dir, MANIFEST_FILE_NAME), "utf8")) as Manifest;
      } catch {
        return [];
      }

      // The first segment of each track, which is what the native probe walks:
      // it looks for the fixed names at the session root, and a later take's
      // files are in a subdirectory of their own.
      return manifest.tracks.flatMap((track) => {
        const segment = track.segments[0];
        if (!segment) return [];
        return [
          {
            kind: track.kind,
            fileName: segment.file_name,
            // Zero, as every real session file is — the late start lives in the
            // manifest, and a fake that reported it here would let a double
            // correction pass unnoticed.
            start: 0,
            duration: segment.end - segment.start,
            width: segment.width,
            height: segment.height,
            frameRate: track.kind === "screen" ? 60 : track.kind === "camera" ? 30 : undefined,
          },
        ];
      });
    },
  };
}
