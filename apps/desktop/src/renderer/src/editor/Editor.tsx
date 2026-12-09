import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
} from "react";

import {
  CURSOR_FILES,
  mayExport,
  type EditorSession,
  type MusicListing,
  type TrackMedia,
} from "../../../shared/contract";
import {
  isStill,
  seamsOf,
  speechSegments,
  takeAt,
  type MediaTime,
  type TrackKind,
} from "../../../shared/manifest";
import { CAMERA_FRAME_FILES } from "../../../shared/camera-frames";
import { libraryRef } from "../../../shared/library";
import { mediaUrl, recordingName } from "../../../shared/media-url";
import {
  clickSoundId,
  keySoundId,
  newProject,
  outputFrame,
  SOUND_OFF,
  STILL_AT,
  type Background,
  type LayoutSettings,
  type Project,
  type TextSlice,
  type ZoomSlice,
} from "../../../shared/project";
import {
  presetCarriesImage,
  presetNeedsBackground,
  type ScenePreset,
} from "../../../shared/scene-presets";
import { augmentZooms, autoZooms, momentsOf } from "../../../shared/autoedit";
import { AUTO_PRESET_ID, evenSize } from "../../../shared/presets";
import { cn } from "../lib/cn";
import { RenameField } from "../components/RenameField";
import { ANNOTATE_BAR, FRAME_BAR, TITLE_BAR } from "./surfaces";
import { BugIcon, FolderIcon, TrashIcon } from "./icons";
import type { Images } from "./webgl";
import type { CaptionEditing, CaptionSelection } from "./CaptionEditor";
import {
  cutBeside,
  editorWords,
  mergeWords,
  realignWords,
  survivingWords,
  wordsWithin,
} from "./captionText";
import { ExportButton } from "./ExportButton";
import { ExportDialog } from "./ExportDialog";
import { FeedbackDialog } from "./FeedbackDialog";
import { UpgradeDialog } from "./UpgradeDialog";
import { FrameBar } from "./FrameBar";
import { BarSwap } from "./BarSwap";
import { CropStage } from "./CropStage";
import { CropBar, PictureBar } from "./PictureBar";
import {
  boxPatch,
  clampCrop,
  cropPatch,
  flipCrop,
  type Grabbable,
  type RestingBoxes,
} from "./boxes";
import { Inspector, PANEL_WIDTH, type CategoryId } from "./Inspector";
import { PlaybackControls } from "./PlaybackControls";
import { maskRegions } from "../../../shared/annotations";
import type { PlanSource, Rect, Size } from "../../../shared/layout";
import { AnnotateBar, stillShortcut } from "./AnnotateBar";
import { Annotations } from "./Annotations";
import { Preview, type Grab, type Picked, type PictureContext } from "./Preview";
import { asCard } from "./poster";
import { previewReady } from "./ready";
import { matteKey, mediaKey, segmentAt, segmentsOf } from "./segments";
import { useScenePresets } from "./useScenePresets";
import { useBackgrounds } from "./useBackgrounds";
import { useMusic } from "./useMusic";
import { useMusicPeaks } from "./useMusicPeaks";
import { useWallpapers } from "./useWallpapers";
import { ensureWallpaper } from "./wallpaper";
import {
  wallpaperFile,
  type WallpaperCatalogue,
  type WallpaperSpec,
} from "../../../shared/wallpapers";
import { useCaptions } from "./useCaptions";
import { useCaptionImages } from "./useCaptionImages";
import { useFonts } from "./useFonts";
import {
  withCameraLookPreview,
  withLayoutPreview,
  withFontPreview,
  type FontPreview,
} from "./fontPreview";
import { useTextBitmaps } from "./useTextBitmaps";
import { useCursorTags } from "./useCursorTags";
import { useKeystrokes } from "./useKeystrokes";
import { useTranscription } from "./useTranscription";
import { transcriptForShare } from "./shareTranscript";
import {
  settingsOf,
  spanOf,
  canUndo,
  editorReducer,
  findText,
  initialState,
  musicSpanNear,
  placedSlices,
  slicesOf,
  textInProject,
  textSpanNear,
  zoomInProject,
  zoomSpanNear,
  type EditorAction,
  type EditorState,
} from "./state";
import { CLIP_FRAME_H, TimelineStrip } from "./TimelineStrip";
import { place, spanInProject, toProjectTime, toSourceTime } from "./timeline";
import { textOnClip, type PlacedText } from "../../../shared/layout";
import { MIN_MUSIC_LENGTH, type MusicFile } from "../../../shared/music";
import { useCleanMic } from "./useCleanMic";
import { useEditorPlayback } from "./useEditorPlayback";
import type { MediaKey } from "./segments";
import { useExport } from "./useExport";
import { useFilmstrip } from "./useFilmstrip";
import { useLicence } from "../hooks/useLicence";
import { useWaveforms } from "./useWaveforms";

/** How long editing pauses before the project is written. */
const SAVE_DEBOUNCE_MS = 600;

/**
 * How long a zoom's controls sit still before its span is played back.
 *
 * Long enough to cover the gap between two deliberate changes — nudging a slider
 * with the arrow keys, or picking a preset and then adjusting it — and short
 * enough that letting go of a drag is followed by the preview rather than by a
 * wait for it.
 */
const ZOOM_PREVIEW_SETTLE_MS = 400;

/** How much of the hold a text's replay shows either side of its motion. */
const TEXT_PREVIEW_HOLD_NS = 700_000_000;

/** A text no longer than this replays whole when its template changes. */
const TEXT_PREVIEW_WHOLE_NS = 6_000_000_000;

/**
 * The editor, one of the app window's two screens.
 *
 * The session is handed in rather than fetched: `Workspace` above owns which
 * recording is on show, and subscribing here as well would mean the push
 * arriving before this had mounted on a switch between two recordings.
 *
 * Mounted under a key of the recording's directory, so opening a second
 * recording is a fresh editor rather than a reducer carrying the first one's
 * selection, history and playhead into it.
 */
export function Editor({ session, onBack }: { session: EditorSession; onBack: () => void }) {
  // Seeded from the recording rather than from a placeholder. Effects in the
  // first commit all read the state of the render that committed them, so
  // anything the reducer is seeded with is what every one of them decides from
  // — and seeding it with an empty project meant they were deciding about a
  // recording that does not exist. That is how the first cut came to replace a
  // saved project's zooms on every reopen.
  const [state, dispatch] = useReducer(editorReducer, session, (opened) =>
    initialState(opened.project, opened.manifest.duration, seamsOf(opened.manifest)),
  );
  const [images, setImages] = useState<Images>(new Map());
  /**
   * Whether this is a screenshot rather than footage.
   *
   * One frame and no clock. Everything that would otherwise reach for a
   * decoder, draw a transport or offer to split a clip reads this — see
   * `isStill`, and `main/screenshot.ts` for why a still is a session at all.
   */
  const still = isStill(session.manifest);
  /**
   * The shot itself, as something the compositor can sample.
   *
   * An `<img>` rather than a `<video>`: the file is a PNG, and an element asked
   * to demux one reports an error and never produces a frame — which is a
   * composition drawn on a background with a hole in it, and nothing on screen
   * to say so. Held in state rather than a ref because the draw loop is handed
   * it as a prop and has to be re-handed it once it has decoded.
   */
  const [shot, setShot] = useState<HTMLImageElement | null>(null);
  /**
   * Video tracks whose first frame has decoded.
   *
   * Reported by the elements themselves, because nothing else here knows. A
   * track can be current, sized and seeking with no picture in it yet, and the
   * compositor draws what it is given — so on a cold open the first frames it
   * drew were a background with a hole where the recording goes.
   *
   * Reset with the recording, not accumulated: a second recording's elements
   * are new and have decoded nothing.
   */
  const [decoded, setDecoded] = useState<Set<MediaKey>>(new Set());
  /**
   * Image paths that have finished trying — loaded, or failed for good.
   *
   * Apart from `images` because the two answer different questions. The canvas
   * draws from `images` and a picture that would not decode must never reach
   * it; `ready` asks only whether there is still something worth waiting for,
   * and a file that is never going to arrive is not. Gating the reveal on
   * `images` instead meant one missing background held the preview behind the
   * loading screen for the life of the editor.
   */
  const [settledImages, setSettledImages] = useState<Set<string>>(new Set());

  useEffect(() => {
    setDecoded(new Set());
    setSettledImages(new Set());
  }, [session.dir]);

  const markDecoded = useCallback((key: MediaKey) => {
    setDecoded((current) => (current.has(key) ? current : new Set(current).add(key)));
  }, []);

  const markImageSettled = useCallback((path: string) => {
    setSettledImages((current) => (current.has(path) ? current : new Set(current).add(path)));
  }, []);

  /**
   * The pointer images to load, which is none at all without a pointer layer.
   *
   * The same condition `cursorLayer` uses in main, and it has to be: that is
   * what decides whether the files are ever copied into the recording. A take
   * with the pointer baked into its frames, or one where the pointer never
   * moved, gets none of them — and asking for all 28 anyway meant 28 requests
   * that could only 404, 28 warnings in the log, and a preview that waited for
   * every one of them.
   */
  const cursorFiles = useMemo(
    () => (session.cursor === null ? [] : CURSOR_FILES),
    [session.cursor],
  );

  /**
   * Every camera segment that came with a person matte.
   *
   * One `<video>` per matte rather than one for the recording: a matte is
   * written beside its own take's camera, at that camera's dimensions and
   * timestamps, and a mask from the wrong take is a silhouette hanging off the
   * person entirely.
   */
  const mattes = useMemo(
    () =>
      session.media.filter(
        (track): track is TrackMedia & { matteUrl: string } =>
          track.kind === "camera" && track.matteUrl !== null,
      ),
    [session],
  );
  /** The matte of the recording's first take, which is what the reveal waits on. */
  const matteUrl = useMemo(
    () => mattes.find((track) => track.segment === 0)?.matteUrl ?? null,
    [mattes],
  );
  /** Whether the camera came with a person matte — the cutout needs one. */
  const cameraMatte = matteUrl !== null;
  // Shown by default: the panel is where the editing happens, and an editor
  // that opens with its controls put away is a puzzle.
  const [panelOpen, setPanelOpen] = useState(true);
  /**
   * Which inspector panel is showing.
   *
   * Here rather than inside `Inspector` so that clicking a picture in the
   * preview can open the panel that dresses it — see `showPanelFor`.
   */
  // Layout for a recording, and the panel that dresses the picture for a
  // screenshot — a still has no Layout, so opening on it would land on a tab
  // that is not in the rail and fall back a render later.
  const [panelTab, setPanelTab] = useState<CategoryId>(still ? "recording" : "layout");

  /**
   * Opens the panel for a picture that has just been clicked.
   *
   * The ring says *what* is selected and the corner handles say it can be
   * resized, but everything else about the thing — a bubble's shape, a
   * recording's padding and border — was still a hunt through the rail. Clicking
   * it now answers both questions at once.
   *
   * The camera and the captions each have a panel named after them. The
   * screen's is `recording`, which is the one holding the padding, the corner,
   * the border and the shadow — the frame *around* the recording. Not `layout`:
   * that is where the two pictures are arranged relative to each other, which is
   * a statement about the pair rather than about the one that was clicked.
   *
   * Opens the panel as well as switching it, and drops any selected zoom. Both
   * for the same reason: a selected zoom takes the inspector over entirely, and
   * a closed panel shows nothing — so without either, clicking something would
   * set a tab nobody could see and look like it had done nothing at all.
   */
  const showPanelFor = useCallback(
    (target: Picked) => {
      setPanelTab(PANEL_FOR[target]);
      setPanelOpen(true);
      // Both, for the reason the zoom is dropped: a selected text takes the
      // panel over the same way, and the tab just set would be behind it.
      dispatch({ type: "selectZoom", zoomId: null });
      dispatch({ type: "selectText", textId: null });
    },
    [dispatch],
  );

  /**
   * A text was clicked in the preview, or picked on the timeline.
   *
   * Selecting it is what shows its panel — the inspector reads the selection
   * — so this only has to open the panel, and seek to the text where the
   * playhead is not already on it: a text you cannot see is one you cannot
   * place.
   */
  const pickText = useCallback(
    (textId: string) => {
      dispatch({ type: "selectText", textId });
      setPanelOpen(true);
    },
    [dispatch],
  );
  /**
   * A mark was clicked in the preview.
   *
   * The same two lines a text gets, and for the same reason: selecting it is
   * what shows its panel, so this only has to make sure there is a panel to
   * show it in. Without the open, clicking an arrow set a selection behind a
   * closed panel — a ring appeared and nothing else did, which reads as a click
   * that half worked.
   *
   * Null is a deselect and must *not* open anything: clicking the background is
   * how a ring is taken off, and a panel that sprang open on that would be the
   * one gesture in the editor that reveals a panel by being told to show
   * nothing.
   */
  const pickMark = useCallback(
    (annotationId: string | null) => {
      dispatch({ type: "selectAnnotation", annotationId });
      if (annotationId !== null) setPanelOpen(true);
    },
    [dispatch],
  );
  /**
   * The masks among this screenshot's marks, in the frame's own pixels.
   *
   * Memoised because the preview's plan is cached on identity: a new array on
   * every render would rebuild the whole plan sixty times a second, which on a
   * 6K screenshot is the one thing that cache exists to prevent.
   */
  const masks = useMemo(
    () => (still ? maskRegions(state.project.frame, state.project.annotations) : undefined),
    [still, state.project.frame, state.project.annotations],
  );
  /**
   * What the panel is showing, and so what brings it back.
   *
   * The panel's own close button is the only way to put it away, and closing it
   * clears the selection — so selecting anything again is both the natural way
   * to want it back and proof that it is wanted. Without this, a click on a clip
   * put that clip's settings somewhere the user could no longer reach, and the
   * click read as doing nothing at all.
   */
  const selected =
    state.selectedSliceId ?? state.selectedZoomId ?? state.selectedTextId ?? state.selectedMusicId;
  const [exportOpen, setExportOpen] = useState(false);
  /**
   * Whether the dialog is open *now*, for the licence reply to read.
   *
   * Written during render rather than in an effect: the reply lands outside
   * React's own sequencing and a state value closed over by the press that
   * started it would answer for the moment the button went down, not the
   * moment the server answered.
   */
  const exportOpenNow = useRef(exportOpen);
  exportOpenNow.current = exportOpen;
  /** True while the Export press is waiting on the licence check. */
  const [checking, setChecking] = useState(false);
  /**
   * The upgrade prompt, which stands in for the export dialog rather than
   * sitting over it. Only one of the two is ever open.
   */
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  /** The bug report box. Opens over whatever is on screen and blocks nothing. */
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const { entitlement, check: checkLicence } = useLicence();
  /** A still of the composition, taken when the export dialog opens. */
  const [poster, setPoster] = useState<string | null>(null);
  const grab = useRef<Grab | null>(null);

  // The manifest's duration, which is the only place the recording's real
  // length is known — the project itself does not carry one, and every trim is
  // clamped against this. Re-run when the session changes because main re-sends
  // it on every load, which is what restores the edit after an HMR round trip.
  //
  // Keyed on the two things it reads and not on the session, which is a new
  // object once more: the route merges `SessionDetails` into it a moment after
  // the editor mounts. On `[session]` that merge reseeded the reducer, throwing
  // away everything done in between — including the automatic first cut, whose
  // zooms are dispatched on mount and so always land inside that window.
  useEffect(() => {
    dispatch({
      type: "load",
      project: session.project,
      duration: session.manifest.duration,
      seams: seamsOf(session.manifest),
    });
  }, [session.project, session.manifest]);

  // The default background's picture turned out not to be beside the recording —
  // see `provideBackground`. Dispatched rather than folded into the project main
  // sent, because by the time that answer arrives the reducer is seeded and
  // reseeding it would throw away the first cut. Idempotent: the action only
  // replaces an image background, so a second run finds a gradient and does
  // nothing.
  useEffect(() => {
    if (session.backgroundMissing) dispatch({ type: "backgroundMissing" });
  }, [session.backgroundMissing]);

  const slices = useMemo(() => slicesOf(state.project), [state.project]);

  // The microphone the editor actually plays: the recorded track, or the
  // cleaned one beside it. Swapped here rather than in three places, because
  // the preview, the waveforms and the export all read the same `media` list
  // — see `useCleanMic`.
  const clean = useCleanMic(session, state.project.micDenoise);
  const heard = clean.session;
  // The music row. A fresh object every render is deliberately fine: the loop
  // reads it through a ref rather than closing over it, precisely so that
  // dragging a fade slider does not rebuild the loop on every step.
  const media = useEditorPlayback(heard, slices, {
    beds: state.project.music,
    files: state.project.musicFiles,
  });

  const present = useMemo(
    () => new Set<TrackKind>(session.media.map((track) => track.kind)),
    [session],
  );

  // Off the manifest rather than off `session.sound`: the control is offered
  // on the strength of what the recording noted, and a plan that failed to be
  // made — the addon still loading — is a warning in the log, not a missing
  // section. The gallery, which has no addon, gets the section the same way.
  //
  // Presses, not chords. The Keyboard panel draws the chords and makes a sound
  // for every press, and the two are different questions of the manifest: a
  // recording of somebody typing prose has hundreds of presses and not one
  // chord. Asked separately, because reading `shortcuts` for both is how the
  // key sound would go missing on exactly the recording it is for.
  const hasKeys = (session.manifest.key_presses?.length ?? 0) > 0;

  // Off the manifest for the same reason, and through the one function that
  // answers it: a microphone, or a clip imported into this recording. The
  // transcription asks the same question of the same code, so the panel cannot
  // be offered over something nothing will listen to.
  const hasSpeech = useMemo(() => speechSegments(session.manifest).length > 0, [session]);

  // The settings the playhead is currently under, which is not necessarily the
  // ones the inspector is showing — the preview follows the video, the panel
  // follows the selection.
  //
  // Keyed off `media.sliceId`, which the playback loop updates as the playhead
  // crosses a cut. It used to read `playback.position()` inside a memo that
  // depended on the project, so it was resolved once per edit and then frozen:
  // every clip after the first drew with whatever layout happened to be under
  // the playhead when the project last changed. Per-slice layouts were being
  // saved and exported correctly the whole time and simply never shown.
  const previewSettings = useMemo(
    () => settingsOf(state.project, media.sliceId),
    [state.project, media.sliceId],
  );

  /** The face under the pointer in a font list, if one is. See `FontPreview`. */
  const [fontPreview, setFontPreview] = useState<FontPreview | null>(null);
  /** The camera look under the pointer in the Effects list, if any. */
  const [lookPreview, setLookPreview] = useState<string | null>(null);
  /**
   * Whatever list is being hovered, as the layout leaves a click there would
   * write — the camera shape, the pointer style.
   *
   * The leaves rather than the choice, so this file needs no table of shapes
   * or pointers and the preview is literally what the click commits. One
   * channel rather than one per list, because they are all the same statement:
   * draw the project with these leaves standing in.
   */
  const [layoutPreview, setLayoutPreview] = useState<Partial<LayoutSettings> | null>(null);

  /**
   * The project as the preview draws it, which is not quite the project.
   *
   * The only difference is a hovered face, and it exists for exactly as long as
   * the pointer is on a row. Everything that *reads* the project — the
   * inspector, the saver, `savePreset` — keeps `state.project`, because a look
   * saved mid-hover would carry a font nobody chose, and a panel reading from
   * here would show the hovered row as the setting and so as the thing to
   * reset.
   *
   * Identical to `state.project` by identity when nothing is hovered, which is
   * nearly always; see `withFontPreview`.
   */
  const drawnProject = useMemo(
    () =>
      withLayoutPreview(
        withCameraLookPreview(withFontPreview(state.project, fontPreview), lookPreview),
        layoutPreview,
      ),
    [state.project, fontPreview, lookPreview, layoutPreview],
  );

  /** `previewSettings`, with the hovered face standing in. What is on screen. */
  const drawnSettings = useMemo(
    () => settingsOf(drawnProject, media.sliceId),
    [drawnProject, media.sliceId],
  );

  /**
   * The stretch of recording the clip under the playhead covers.
   *
   * What the preview's plan is narrowed to — see `buildRenderPlanWithin`. Off
   * `state.project` rather than `drawnProject`: a hovered face or a font
   * preview changes how the clip is drawn and not which part of the recording
   * it is, and taking it from the previewed project would rebuild the plan on
   * every hover for an identical pair of numbers.
   */
  const drawnSpan = useMemo(
    () => spanOf(state.project, media.sliceId),
    [state.project, media.sliceId],
  );

  /**
   * Whether the preview has everything it draws with.
   *
   * Both halves arrive late and independently: a video decodes its first frame
   * some way after the element is handed a source, and the background, the
   * pointer images and the caption bitmaps are fetched over `prequel-media:`
   * with a retry ladder behind them. The compositor draws whatever it has, so
   * until both are in, what it paints is a background with the recording
   * missing from it.
   *
   * Every video track, not just the screen. Revealing on the first one to
   * decode would swap one flash for another on any recording with a camera in
   * it.
   *
   * The images are checked against what this project actually asks for, so a
   * composition on a solid colour is ready the moment its video is: there is no
   * background file to wait for. Settled rather than loaded — see
   * `settledImages`, and note that every clause here has to be able to finish
   * badly, or the reveal never happens at all.
   */
  const ready = useMemo(
    () =>
      previewReady({
        // The first take's video only. Every take's elements are in the DOM at
        // once, and waiting for all of them would hold a three-take recording
        // behind "Loading the recording…" until every one had buffered — while
        // the playhead starts at zero, which is always the first take.
        videoKinds: session.media
          .filter(
            (track) => track.segment === 0 && (track.kind === "screen" || track.kind === "camera"),
          )
          .map((track) => mediaKey(track.kind, track.segment)),
        matte: matteUrl !== null,
        decoded,
        wanted: imagePaths(state.project, cursorFiles),
        settled: settledImages,
      }),
    [session.media, matteUrl, decoded, state.project, settledImages, cursorFiles],
  );

  /**
   * What the slice under the playhead is arriving from.
   *
   * Null on the first slice, which has nothing behind it to travel from. The
   * plan is rebuilt every frame from this, so the camera's move is drawn by the
   * preview and rasterised by the exporter off the same keyframes — the
   * transition is in the plan rather than in either renderer.
   */
  const previewEnter = useMemo(() => {
    const index = slices.findIndex((slice) => slice.id === media.sliceId);
    const previous = index > 0 ? slices[index - 1] : undefined;
    const current = index >= 0 ? slices[index] : undefined;

    if (!previous || !current) return null;
    return { from: settingsOf(state.project, previous.id), source: current.source };
  }, [state.project, slices, media.sliceId]);

  // Latest, so the debounced preview below plays the zoom as it is when the
  // timer fires rather than as it was when the first change landed.
  const zoomToPreview = useRef<ZoomSlice | null>(null);
  zoomToPreview.current =
    state.project.zooms.find((candidate) => candidate.id === state.selectedZoomId) ?? null;

  const previewTimer = useRef<number | null>(null);

  /**
   * Plays the selected zoom's span once, a moment after its controls settle.
   *
   * Debounced because a slider is a stream of changes, not one: playing on each
   * would restart the span sixty times a second and never show any of it. The
   * wait is what makes this read as "let go and watch it" rather than as
   * playback fighting the drag.
   */
  const previewZoom = useCallback(() => {
    if (previewTimer.current !== null) window.clearTimeout(previewTimer.current);

    previewTimer.current = window.setTimeout(() => {
      previewTimer.current = null;

      const zoom = zoomToPreview.current;
      if (!zoom) return;

      // Null where the zoom straddles a cut, and there is no single span to play.
      const span = zoomInProject(state.project, zoom);
      if (span) media.playback.playRange(span.start, span.end);
    }, ZOOM_PREVIEW_SETTLE_MS);
  }, [state.project, media.playback]);

  /**
   * Plays the selected text's motion once, a moment after its controls settle.
   *
   * The zoom's replay for a text, debounced for the same reason. Not the whole
   * span, though: a title can sit on screen for a minute, and what changed is
   * how it arrives or how it leaves — so the entrance plays with a beat of the
   * hold after it, or the exit with a beat before, whichever the control was
   * about. A template changes both, and plays the whole text where it is
   * short enough to sit through.
   */
  const textToPreview = useRef<TextSlice | null>(null);
  textToPreview.current = findText(state.project, state.selectedTextId) ?? null;

  const previewText = useCallback(
    (part: "enter" | "exit" | "all") => {
      if (previewTimer.current !== null) window.clearTimeout(previewTimer.current);

      previewTimer.current = window.setTimeout(() => {
        previewTimer.current = null;

        const text = textToPreview.current;
        if (!text) return;
        // Null where the text straddles a cut, and there is no one span to play.
        const span = textInProject(state.project, text);
        if (!span) return;

        // The same halving `textKeys` applies, so a short text's entrance and
        // exit are played as they are drawn.
        const length = span.end - span.start;
        const enter = Math.min(text.enterMs * 1_000_000, length / 2);
        const exit = Math.min(text.exitMs * 1_000_000, length / 2);
        const short = length <= TEXT_PREVIEW_WHOLE_NS;

        const from =
          part === "exit"
            ? Math.max(span.start, span.end - exit - TEXT_PREVIEW_HOLD_NS)
            : span.start;
        const to =
          part === "enter" || (part === "all" && !short)
            ? Math.min(span.end, span.start + enter + TEXT_PREVIEW_HOLD_NS)
            : span.end;
        media.playback.playRange(from, to);
      }, ZOOM_PREVIEW_SETTLE_MS);
    },
    [state.project, media.playback],
  );

  // Or a preview fires against an editor that has already been left.
  useEffect(
    () => () => {
      if (previewTimer.current !== null) window.clearTimeout(previewTimer.current);
    },
    [],
  );

  /**
   * Set by both ways of adding a text, and cleared by the seek below.
   *
   * A flag and an effect rather than doing the work at the call site: the text
   * does not exist until the reducer has run, so the seek has to happen on the
   * render that follows the dispatch. A timeout would also get there, by
   * guessing at how long a render takes.
   */
  const added = useRef(false);

  /**
   * Puts the playhead where a new text is first fully itself.
   *
   * A text begins at the playhead and its entrance begins at nothing, so the
   * frame you are parked on when you add one is the single frame of its life
   * where it is invisible — add a title and the picture does not change, which
   * reads as the feature being broken.
   *
   * So the playhead moves to the end of the entrance: the first moment the text
   * is at rest and wholly on screen. Not played through, which was the earlier
   * answer to this — starting playback because somebody added a title is a
   * second thing happening that nobody asked for, and it leaves the playhead
   * wherever the beat after the entrance ended rather than at a moment that
   * means anything.
   */
  useEffect(() => {
    if (!added.current) return;
    added.current = false;

    const text = findText(state.project, state.selectedTextId);
    if (!text) return;
    const span = textInProject(state.project, text);
    if (!span) return;

    // The same halving `textKeys` applies, so a text too short to hold its
    // whole entrance is met where its entrance actually ends.
    const enter = Math.min(text.enterMs * 1_000_000, (span.end - span.start) / 2);
    media.playback.seek(Math.min(span.end, span.start + enter));
  }, [state.selectedTextId, state.project, media.playback]);

  // Drawn against the export frame rather than the editor's, so one set of
  // bitmaps serves the preview and the export and the preview only samples
  // them down. `useExport` lays its plan out in this frame too.
  const captionFrame = useMemo(
    () => outputFrame(state.project.frame, state.project.output.shortEdge),
    [state.project.frame, state.project.output.shortEdge],
  );

  // A new language drops the corrections, as Reset does and as its own undo
  // step: they were typed over the old language's words, and undoing the
  // change of language is a fair way to get them back.
  const transcription = useTranscription(session, () => {
    dispatch({ type: "beginEdit" });
    dispatch({ type: "setTranscript", words: null });
  });
  /**
   * The words in force: the panel's corrections laid over what was recognised.
   *
   * The live transcript, not the session's: a run that finishes while the
   * editor is open delivers it here, and the session snapshot never changes.
   * The corrections are the project's, so they are saved with the cuts and
   * come back with them; the generated words stay on disk untouched for Reset
   * to go back to.
   */
  const transcript = useMemo(() => {
    const generated = transcription.transcript;
    const edited = state.project.transcript;
    return generated && edited ? { ...generated, words: edited.words } : generated;
  }, [transcription.transcript, state.project.transcript]);

  const backgrounds = useBackgrounds();
  /** The background being downloaded, so its swatch can say so. */
  const [pendingBackground, setPendingBackground] = useState<string | null>(null);

  const library = useMusic();
  /** The track being fetched, so the row that was chosen can say so. */
  /**
   * The tracks being fetched, by the reference a project names them with.
   *
   * A set rather than one name: laying a bed and then changing its song puts
   * two downloads in flight, and the second finishing is not a reason to stop
   * saying the first is still going.
   */
  const [fetchingMusic, setFetchingMusic] = useState<ReadonlySet<string>>(new Set());

  /**
   * What a library track is called before a byte of it has arrived.
   *
   * Everything a bed needs to be laid: the catalogue knows the label and the
   * length — the upload script reads the length off the bytes it writes — and
   * the reference is the one main will answer with, because both sides build
   * it the same way. So the bar can go down now and the file can land under
   * it.
   */
  const trackFile = useCallback(
    (track: MusicListing): MusicFile => ({
      file: libraryRef("music", track.file),
      label: track.label,
      duration: track.duration,
      libraryId: track.id,
    }),
    [],
  );

  /**
   * Puts one library track on the shelf, with the bed already on the timeline.
   *
   * It used to fetch first and lay the bed second, which meant pressing Add
   * Audio did nothing at all for as long as the download took — a couple of
   * megabytes of nothing happening, on the one gesture whose whole point is
   * that something appears. Now the bar arrives at once and shimmers until the
   * song is under it; `undo` is what the failure runs, because a bar that
   * plays nothing is worse than no bar.
   */
  const fetchTrack = useCallback(async (track: MusicListing, undo: () => void): Promise<void> => {
    const reference = libraryRef("music", track.file);
    setFetchingMusic((current) => new Set(current).add(reference));

    const result = await window.prequel.editor.music.ensure(track.file);

    setFetchingMusic((current) => {
      const next = new Set(current);
      next.delete(reference);
      return next;
    });

    if (!result.ok || !result.value) {
      console.warn(`[editor] could not fetch ${track.file}`);
      undo();
    }
  }, []);

  /**
   * The track Add Ambient Music lays down.
   *
   * The first of the library's first group, which the catalogue's own order
   * decides — so which song that is stays a question about the library rather
   * than about this file. Nothing is asked first: the bed arrives selected and
   * the panel that opens on it is where the song is chosen, which is one press
   * instead of a menu as long as the library.
   */
  const ambient = library.groups[0]?.items[0] ?? null;

  const addMusic = useCallback(
    (source: MusicFile, at?: MediaTime) =>
      dispatch({
        type: "addMusic",
        // Where the row was pressed, or the playhead for the button in the
        // transport — which has no position of its own to offer.
        at: at ?? media.playback.position(),
        source,
        // The edit's own length, which is the clock a bed is measured on. The
        // reducer holds the *recording's* duration and cannot work this out.
        duration: media.duration,
      }),
    [media.playback, media.duration],
  );

  const addAmbient = useCallback(
    (at?: MediaTime) => {
      if (!ambient) return;

      // Laid first and fetched second. The bed is drawn from what the
      // catalogue already knows — see `trackFile` — and removed again if the
      // song never turns up.
      const source = trackFile(ambient);
      addMusic(source, at);
      void fetchTrack(ambient, () => dispatch({ type: "dropMusicFile", file: source.file }));
    },
    [ambient, trackFile, addMusic, fetchTrack],
  );

  const importAudio = useCallback(async () => {
    const result = await window.prequel.editor.pickAudio(session.dir);
    if (!result.ok) {
      console.error("[editor] could not import audio:", result.message);
      return;
    }
    // Null for a dismissed sheet, and for a file with no sound in it. Neither
    // is worth saying out loud here — main has logged the second.
    if (result.value) addMusic(result.value);
  }, [session.dir, addMusic]);

  /**
   * The track being auditioned in the picker, and the element playing it.
   *
   * One element, made on demand rather than rendered: a preview is a thing
   * that happens while a list is open, not a track of the edit, and giving it
   * an `<audio>` in the tree would put a second decoder on every file in
   * `musicFiles` whether or not anybody ever pressed play.
   *
   * Deliberately not routed through the mixer. Its music gains belong to the
   * beds on the row — the playback loop writes their envelopes every frame —
   * and an audition borrowing one would be faded by a bar it has nothing to do
   * with, or silenced outright by a muted bed.
   */
  const audition = useRef<HTMLAudioElement | null>(null);
  const [playingMusic, setPlayingMusic] = useState<string | null>(null);

  const stopMusicPreview = useCallback(() => {
    audition.current?.pause();
    audition.current = null;
    setPlayingMusic(null);
  }, []);

  // On the way out, and whenever the panel stops being about this bed. A
  // preview left running behind a closed list is a song nobody can find to
  // stop — the button that would stop it is in the list that has gone.
  useEffect(() => stopMusicPreview, [stopMusicPreview, state.selectedMusicId]);

  const previewMusic = useCallback(
    async (file: string | null) => {
      stopMusicPreview();
      if (file === null) return;

      // Fetched first where it has to be, and this one really does have to:
      // nothing is being laid down, so there is no bar to shimmer while the
      // bytes arrive — the only thing this gesture does is make a sound.
      //
      // A catalogue row has nothing on disk until somebody asks for it, and
      // `prequel-media:` would answer the element with a 404 it reports as a
      // decode failure.
      const listed = library.groups
        .flatMap((group) => group.items)
        .find((track) => track.file === file || libraryRef("music", track.file) === file);

      if (listed) {
        const got = await window.prequel.editor.music.ensure(listed.file);
        if (!got.ok || !got.value) {
          console.warn(`[editor] could not fetch ${listed.file}`);
          return;
        }
      }

      // Under the name it is actually kept by: a library row names a bare file
      // and the shelf is where it lives — see `shared/library.ts`.
      const element = new Audio(
        mediaUrl(recordingName(session.dir), listed ? libraryRef("music", listed.file) : file),
      );
      // At its own level, not the bed's: this is being listened to as a song
      // rather than as a bed, and a muted bar would audition in silence.
      element.volume = 1;
      element.onended = () => setPlayingMusic((current) => (current === file ? null : current));
      element.onerror = () => {
        console.warn(`[editor] could not play ${file}`);
        setPlayingMusic((current) => (current === file ? null : current));
      };

      void element.play().catch(() => undefined);
      audition.current = element;
      setPlayingMusic(file);
    },
    [stopMusicPreview, library, session.dir],
  );

  /**
   * Points the selected bed at a different song.
   *
   * Both of these take the bed from the selection rather than as an argument:
   * the control that calls them is the dropdown at the top of that bed's own
   * panel, which is only on screen because it is selected.
   */
  const pickMusic = useCallback(
    (track: MusicListing) => {
      const musicId = state.selectedMusicId;
      if (!musicId) return;

      // Whatever was being auditioned stops. The choice is made, and the bed
      // itself is now the thing to listen to.
      stopMusicPreview();

      // Pointed at the new song straight away, so the bar says which track it
      // is while the file is still coming. The one it was on is kept, because
      // that is what a failed download has to put back — a bed left naming a
      // song that never arrived would play nothing with nothing to say why.
      const was = state.project.musicFiles.find(
        (file) => file.file === state.project.music.find((bed) => bed.id === musicId)?.file,
      );

      dispatch({ type: "setMusicFile", musicId, source: trackFile(track) });
      void fetchTrack(track, () => {
        if (was) dispatch({ type: "setMusicFile", musicId, source: was });
      });
    },
    [
      state.selectedMusicId,
      state.project.music,
      state.project.musicFiles,
      trackFile,
      fetchTrack,
      stopMusicPreview,
    ],
  );

  const importForMusic = useCallback(async () => {
    const musicId = state.selectedMusicId;
    if (!musicId) return;

    const result = await window.prequel.editor.pickAudio(session.dir);
    if (!result.ok) {
      console.error("[editor] could not import audio:", result.message);
      return;
    }
    if (result.value) dispatch({ type: "setMusicFile", musicId, source: result.value });
  }, [state.selectedMusicId, session.dir]);

  const wallpapers = useWallpapers();
  /** The pattern being drawn, so its swatch can say so. */
  const [pendingPattern, setPendingPattern] = useState<WallpaperSpec | null>(null);

  /**
   * Draws a pattern at the frame's size and puts it behind the recording.
   *
   * Drawn first, applied second, for the reason `onPickPreset` downloads
   * first: a background that names a file which is not there yet is a
   * composition that goes dark for as long as it takes, and the picture
   * already on screen is a better thing to look at than nothing.
   */
  const pickPattern = useCallback(
    async (spec: WallpaperSpec) => {
      setPendingPattern(spec);
      const file = await ensureWallpaper(session.dir, spec, state.project.frame, wallpapers);
      setPendingPattern((current) => (current === spec ? null : current));

      if (!file) {
        console.warn(`[editor] could not draw the ${spec.style} pattern`);
        return;
      }

      dispatch({
        type: "setSetting",
        section: "background",
        key: "background",
        value: { kind: "image", source: "pattern", path: file, pattern: spec },
      });
    },
    [session.dir, state.project.frame, wallpapers, dispatch],
  );

  usePatternRedraw(session.dir, state.project, wallpapers, dispatch);

  const scenePresets = useScenePresets();
  const { setMine: setSavedPresets } = scenePresets;

  /**
   * Applies a look, having first made sure its picture is on disk.
   *
   * All or nothing. `onPickPreset` below carries the same rule for the same
   * reason: applied before the download finishes, the composition goes dark for
   * as long as it takes. What is different here is that a look is a *bundle* —
   * applying everything except the background would leave the user unable to
   * tell which half had landed, which is worse than nothing happening.
   */
  const applyPreset = useCallback(
    async (preset: ScenePreset) => {
      const token = (applyToken.current += 1);
      const stale = () => token !== applyToken.current;
      let ready = preset;

      const wallpaper = presetNeedsBackground(preset);
      if (wallpaper) {
        setApplyingPreset(preset.id);
        const result = await window.prequel.editor.backgrounds.ensure(wallpaper);
        if (stale()) return;
        setApplyingPreset(null);

        if (!result.ok || !result.value) {
          // A picture that has been withdrawn from the catalogue, or no network.
          // Nothing is applied; the look that is working is left alone.
          console.warn(`[editor] could not fetch ${wallpaper} for ${preset.id}`);
          return;
        }

        // Named the way the shelf names it, which is not always the way the
        // look did: one saved before the library existed carries a bare name,
        // and a project that applied it would then point at a picture its own
        // folder does not hold.
        ready = {
          ...preset,
          background: {
            ...preset.background,
            background: { kind: "image", source: "preset", path: result.value },
          },
        };
      } else if (presetCarriesImage(preset)) {
        setApplyingPreset(preset.id);
        const result = await window.prequel.editor.scenePresets.applyImage(preset.id, session.dir);
        if (stale()) return;
        setApplyingPreset(null);

        if (!result.ok || !result.value) {
          console.warn(`[editor] could not copy ${preset.id}'s own picture in`);
          return;
        }

        // Named for the preset once it is inside the recording, so two looks
        // applied to one recording cannot land on the same file.
        ready = {
          ...preset,
          background: {
            ...preset.background,
            background: { kind: "image", source: "file", path: result.value },
          },
        };
      }

      // The logo, copied in under the name it already carries. Done after the
      // background rather than instead of it: a look can carry both, and they
      // are two files.
      const logo = ready.watermark.watermark;
      if (logo) {
        const copied = await window.prequel.editor.scenePresets.applyWatermark(
          preset.id,
          session.dir,
          logo,
        );
        if (stale()) return;

        if (!copied.ok || !copied.value) {
          // Applied without it rather than not at all: everything else about
          // the look is still what was asked for, and a mark that will not copy
          // is one missing picture rather than a broken preset.
          console.warn(`[editor] could not copy ${preset.id}'s logo in`);
          ready = {
            ...ready,
            watermark: { ...ready.watermark, watermark: null },
          };
        }
      }

      // A look saved from a take with a matte, applied to one without, would
      // ask for a cutout this recording cannot supply and draw the camera as a
      // bare rectangle. Everything else about the look still applies.
      if (ready.layout.cameraCutout && !cameraMatte) {
        ready = { ...ready, layout: { ...ready.layout, cameraCutout: false } };
      }

      if (stale()) return;
      dispatch({ type: "applyPreset", preset: ready });
    },
    [session.dir, cameraMatte],
  );

  /**
   * Renames a saved look, and forgets one.
   *
   * Both answer with the whole list rather than patching the one that changed,
   * which is what main hands back — the disk is what decides, and a renderer
   * that edited its own copy could come to disagree with it.
   */
  const renamePreset = useCallback(
    async (id: string, name: string) => {
      const result = await window.prequel.editor.scenePresets.rename(id, name);
      if (result.ok) setSavedPresets(result.value);
    },
    [setSavedPresets],
  );

  const deletePreset = useCallback(
    async (id: string) => {
      const result = await window.prequel.editor.scenePresets.remove(id);
      if (result.ok) setSavedPresets(result.value);
    },
    [setSavedPresets],
  );

  /**
   * Saves what is on screen as a look.
   *
   * The card is the preview's own frame, grabbed through `Grab` — which resolves
   * from inside the draw loop, because the WebGL context has no
   * `preserveDrawingBuffer` and a read from here would come back transparent.
   * It answers null rather than throwing when the loop is not running, and a
   * look with no card is a cell that never draws, so that is declined.
   */
  const savePreset = useCallback(
    async (name: string) => {
      // `grabbed`, not `still`: this is the frame the preview handed back, and
      // the flag of that name a few lines up is whether this is a screenshot.
      const grabbed = await grab.current?.();
      const card = grabbed && (await asCard(grabbed));
      if (!card) {
        console.warn("[editor] the preview had no frame to save as a card");
        return;
      }

      const { captionsOn: _on, ...captions } = previewSettings.captions;
      const { background } = previewSettings.background;
      // A picture chosen in this recording travels as bytes, not as a name:
      // `background-custom.png` means a different photograph in every folder.
      const carried =
        background.kind === "image" && background.source === "file" ? background.path : null;

      const result = await window.prequel.editor.scenePresets.save(
        {
          id: `look-${Date.now().toString(36)}`,
          name,
          savedAt: Date.now(),
          // Which editor it came from, so the two libraries stay apart — see
          // `ScenePreset.still`.
          ...(still ? { still: true } : {}),
          frame: {
            width: state.project.frame.width,
            height: state.project.frame.height,
            // Resolved to the size it actually is. `auto` is not a size, and a
            // preset carrying it has its frame written straight back over.
            presetId:
              state.project.frame.presetId === AUTO_PRESET_ID ? null : state.project.frame.presetId,
          },
          layout: previewSettings.layout,
          background: previewSettings.background,
          effects: previewSettings.effects,
          captions,
          watermark: previewSettings.watermark,
          zoom: state.project.zoomDefaults,
        },
        card,
        // The session is needed whenever *either* picture has to be carried.
        carried || previewSettings.watermark.watermark ? session.dir : null,
        carried,
        previewSettings.watermark.watermark,
      );

      if (result.ok) setSavedPresets(result.value);
    },
    [
      previewSettings,
      session.dir,
      setSavedPresets,
      state.project.frame,
      state.project.zoomDefaults,
      still,
    ],
  );
  /** The look whose wallpaper is being fetched, so its card can say so. */
  const [applyingPreset, setApplyingPreset] = useState<string | null>(null);
  /**
   * Which apply is the current one.
   *
   * Two looks clicked in quick succession are two downloads in flight, and
   * without this both land — the slower one last, so the winner is whichever
   * finished rather than whichever was asked for. Bumped on every apply and
   * checked before anything is dispatched.
   */
  const applyToken = useRef(0);
  // The project defaults rather than the playhead's settings: captions are
  // project-wide, and reading them off whichever clip the playhead is under
  // would re-rasterise every cue on every cut.
  // Before the captions, which are set in these too.
  const fonts = useFonts();
  const captions = useCaptions(
    session,
    transcript,
    // The whole project, not one clip's settings: caption looks are per clip,
    // so this has to see every override to know which sets to draw.
    //
    // The drawn project rather than the real one, so a hovered face is
    // rasterised and appears on the cues. The rasteriser is debounced, which is
    // what makes that affordable: crossing a list of forty faces asks for one
    // set of bitmaps, for the row the pointer came to rest on.
    drawnProject,
    captionFrame,
    fonts,
    // Only to decide what to draw first. Passed as a getter, not a value: this
    // moves sixty times a second during playback and nothing about the pixels
    // depends on it, so it must not be a reason to redraw anything.
    media.sourceAt,
  );
  const textBitmaps = useTextBitmaps(session, drawnProject, captionFrame, fonts);
  const cursorTags = useCursorTags(session, state.project, setImages);
  // The shortcut chords, drawn once each. Nothing is rasterised while the row
  // is switched off, which is most recordings.
  const keystrokes = useKeystrokes(session, drawnProject, fonts, setImages);
  /**
   * Every text's bitmaps by when it is on screen, for the image cache.
   *
   * Rebuilt only when the rows or the bitmaps change; a drag along the
   * timeline changes the rows and is cheap, a slider in the panel changes
   * neither until the settle redraws.
   */
  /**
   * Every text resolved onto the clip the playhead is on.
   *
   * A text is pinned to the recording and measured in the finished video, and
   * both rasterisers sample a plan on the recording's clock — so the crossing
   * is made here, once, and nothing below has to know there were two clocks.
   * See `PlacedText`.
   *
   * Against the clip under the playhead because that is the one the preview is
   * drawing. The export does the same per clip, in `buildSlices`.
   */
  const placedTexts = useMemo((): readonly (readonly PlacedText[])[] => {
    const placed = placedSlices(state.project);
    const clip = placed.find((slice) => slice.id === media.sliceId) ?? placed[0];
    if (!clip) return [];

    return state.project.texts.map((row) =>
      row.slices.flatMap((text) => {
        const from = toProjectTime(placed, text.at);
        if (from === null) return [];
        const span = textOnClip(from, text.length, clip);
        return span ? [{ text, span }] : [];
      }),
    );
  }, [state.project, media.sliceId]);

  const textImages = useMemo(
    () =>
      state.project.texts.flatMap((track) =>
        track.slices.flatMap((text) => {
          const drawn = textBitmaps.rendered.get(text.id);
          // The window this feeds is compared against source time, and a text
          // is pinned there — so its anchor is the moment to be near. The reach
          // either side is `REACH_NS`, which is wider than any text's own
          // length, so bounding this by the length would only ever narrow a
          // window that is already generous.
          return drawn
            ? [
                {
                  at: text.at,
                  end: text.at,
                  paths: drawn.fields.map((field) => field.path),
                },
              ]
            : [];
        }),
      ),
    [state.project.texts, textBitmaps.rendered],
  );
  useCaptionImages(session, captions.byLook, textImages, media, setImages);

  // Keyed on the slices rather than the project, so typing a correction —
  // which changes the project — does not lay the clips out again and hand the
  // editor a fresh word list to rebuild from on every keystroke.
  const placed = useMemo(() => place(slices), [slices]);

  /**
   * The clip under the playhead is the clip being edited.
   *
   * `media.sliceId` already tracks which one that is, and it follows a seek and
   * playback alike — so both "click the timeline" and "let it play into the
   * next clip" fall out of watching it, rather than each seek site having to
   * remember to select as well.
   *
   * Not while a zoom is selected. `select` clears the zoom — the inspector
   * shows one thing at a time — so without this guard, previewing a zoom would
   * close the panel you were previewing it from the moment the head crossed a
   * cut. The head moving is not a request to stop editing the zoom.
   */
  useEffect(() => {
    // Nothing to follow while the panel is shut. Closing it dispatches a
    // deselect, which lands in this effect's own dependencies — so without this
    // the head is still over a clip, that clip is selected again on the spot,
    // and the effect below reopens the panel on it. The close button looked
    // dead: one frame out, one frame back, with the same clip in it.
    if (!panelOpen) return;
    if (!media.sliceId || media.sliceId === state.selectedSliceId) return;
    // Nor a text, for the same reason: scrubbing across a cut while a title
    // is being typed must not swap the panel out from under the keyboard.
    //
    // Nor a mark. A still never scrubs, but `media.sliceId` arrives for the
    // first time a frame or two after the editor mounts — which on a screenshot
    // is exactly when somebody has just drawn something — and this took the
    // selection straight back off it: the ring vanished and the inspector
    // dropped to Layout the instant a mark landed.
    //
    // Nor a bed. A bed spans cuts by definition, so playing across one while
    // its fades are being shaped would take the panel away mid-drag.
    if (
      state.selectedZoomId ||
      state.selectedTextId ||
      state.selectedMusicId ||
      state.selectedAnnotationId
    ) {
      return;
    }

    dispatch({ type: "select", sliceId: media.sliceId });
  }, [
    panelOpen,
    media.sliceId,
    state.selectedSliceId,
    state.selectedZoomId,
    state.selectedTextId,
    state.selectedMusicId,
    state.selectedAnnotationId,
  ]);

  /**
   * Seeks to a text the moment it is selected, when the playhead is not on it.
   *
   * On the selection changing rather than in `pickText`: the timeline selects
   * a text by dispatching, and having every path that selects one also seek
   * would be the same rule in three places. Just past the entrance, so what
   * comes up is the text at rest rather than the first frame of its arrival.
   */
  useEffect(() => {
    const text = findText(state.project, state.selectedTextId);
    if (!text) return;
    // The playhead, not `media.sourceAt()`, which answers the *hovered* moment
    // while the pointer is on the strip: a text drawn out rightwards is
    // released with the pointer on its end — outside a half-open span — so
    // the hover said "not on it" and the head, already on the text's start,
    // was moved anyway. And the whole span, not only the hold: a text added
    // at the press starts exactly there, and moving the head off the moment
    // just pressed read as the head jumping on its own. Press play and it
    // arrives; scrub and it is there.
    const span = textInProject(state.project, text);
    if (!span) return;
    const now = media.playback.position();
    if (now >= span.start && now < span.end) return;
    const enter = Math.min(text.enterMs * 1_000_000, text.length / 2);
    media.playback.seek(Math.min(span.start + enter, span.end));
    // Only on the selection: the text's span moving under the playhead is a
    // drag, and seeking during one would fight the hand doing it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.selectedTextId]);
  /**
   * The words the captions editor shows, and the ones it does not.
   *
   * Scoped to the selection, like every other panel: a clip in hand means that
   * clip's words. `rest` is everything left out — the words in cut-out
   * footage and the words of the other clips — and it goes back in on every
   * edit, or correcting one sentence would delete the rest of the recording.
   */
  const spoken = useMemo(() => {
    if (!transcript) return null;

    const { visible, hidden } = survivingWords(transcript.words, placed);
    const clip = slices.find((slice) => slice.id === state.selectedSliceId);
    const { shown, rest } = wordsWithin(visible, clip?.source ?? null);
    // The cut words of the holes on either side of this clip, shown struck
    // through among its own: a cut is a thing to read and put back, not a hole
    // in the text. They are in `rest` as well — every hidden word is — because
    // that is what carries them through an edit.
    const cut = cutBeside(
      hidden,
      clip?.source ?? null,
      slices.map((slice) => slice.source),
    );

    return { shown, words: editorWords(shown, cut), rest: [...hidden, ...rest] };
  }, [transcript, placed, slices, state.selectedSliceId]);
  /** The footage under the words selected in the captions editor. */
  const [captionRange, setCaptionRange] = useState<CaptionSelection | null>(null);
  /** Where a word sits in the edit, for the times over the captions editor's blocks. */
  const projectAt = useCallback((source: MediaTime) => toProjectTime(placed, source), [placed]);

  const editing: CaptionEditing = {
    words: spoken?.words ?? [],
    selection: captionRange,
    edited: state.project.transcript !== null,
    onEdit: (text) => {
      if (!spoken) return;
      const next = realignWords(spoken.shown, text);
      // The same words back means nothing but whitespace changed.
      if (next === spoken.shown) return;
      // The editor only ever showed some of the words; the rest go back in, or
      // an edit here would take the other clips' captions with it.
      dispatch({ type: "setTranscript", words: mergeWords(spoken.rest, next) });
    },
    onBeginEdit: () => dispatch({ type: "beginEdit" }),
    onReset: () => {
      // Its own undo step, not the tail of whatever was being typed.
      dispatch({ type: "beginEdit" });
      dispatch({ type: "setTranscript", words: null });
    },
    onUndo: () => dispatch({ type: "undo" }),
    onSelect: setCaptionRange,
    onCut: (range) => {
      // Worked out before the cut: where the range began is exactly where the
      // footage after it lands once it is gone, so the playhead goes there.
      const at = spanInProject(placed, range)?.start;
      dispatch({ type: "deleteRange", source: range });
      setCaptionRange(null);
      if (at === undefined) return;
      media.onInteract();
      media.playback.seek(at);
    },
    onRestore: (range) => {
      dispatch({ type: "restoreRange", source: range });
      setCaptionRange(null);
      // No seek, unlike the cut. Where the restored footage lands in project
      // time is only known once the slices hold it, and nothing has gone
      // missing from under the playhead — a cut has to move it because the
      // frame it was on is no longer in the edit.
    },
    onSeek: (source) => {
      const at = toProjectTime(placed, source);
      if (at === null) return;
      media.onInteract();
      media.playback.seek(at);
    },
    projectAt,
    sourceAt: media.sourceAt,
  };

  const exportState = useExport(
    heard,
    state.project,
    state.project.output,
    captions,
    textBitmaps,
    cursorTags,
    keystrokes,
    // Present only for a screenshot, which is what sends the export down the
    // still path: one frame drawn here rather than a video rendered by the
    // addon. Null while the shot is still decoding, so Export cannot write a
    // picture of a background with a hole in it.
    shot,
    images,
  );

  /**
   * Lands on the clip a just-finished Add Recording appended.
   *
   * Selected and seeked to, so the editor comes back showing the footage that
   * was just added rather than the head of the recording. Once per session,
   * because `focusSliceId` describes that addition and not the recording — main
   * clears it as the editor reads it, and the editor remounts across an extend so
   * there is one open per merge.
   */
  useEffect(() => {
    const id = session.focusSliceId;
    if (!id) return;

    const found = placed.find((slice) => slice.id === id);
    if (!found) return;

    dispatch({ type: "select", sliceId: id });
    media.playback.seek(found.timelineStart);
    // Deliberately not depending on `placed`, which is rebuilt on every edit:
    // this is the arrival, and running it again after the user has moved the
    // playhead would drag them back to the new clip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  /**
   * Puts the panel back so more footage can be recorded into this project.
   *
   * The edit is flushed *first* and awaited. Saving is debounced, so pressing
   * this straight after a drag leaves a write in flight — and the merge is about
   * to append a clip to the same file, which that write would then land on top
   * of. Main flushes its own side too; both are cheap and the failure is a lost
   * clip.
   */
  /**
   * Whether the project in this component is about to be replaced wholesale.
   *
   * Set once a take has been merged. Main appends a clip for the new footage
   * and writes `project.json` itself, and this component is then remounted
   * around the grown session — so everything it is still holding predates that
   * append, and writing any of it back would take the new clip off the
   * timeline. Which is exactly what happened: the footage recorded, the
   * manifest grew, and the clip never appeared.
   *
   * Nothing is lost by going quiet. The edits made before the button was
   * pressed were saved and awaited at the top of `addRecording`, and are what
   * main appended *to*; anything after that is replaced by the reload whether
   * it is written or not.
   */
  const superseded = useRef(false);

  const addRecording = useCallback(async () => {
    // Paused first. The panel is about to cover the screen and the recording is
    // about to start; a preview still playing behind it is four media elements
    // and a canvas competing with the capture for the same frame budget.
    media.playback.pause();

    const saved = await window.prequel.editor.saveProject(session.dir, state.project);
    if (!saved.ok) {
      // Said out loud and not gone ahead with. Adding footage to a project whose
      // last edits were not written would look like the edits were the thing
      // that was lost.
      console.error("[editor] could not save before adding a recording:", saved.message);
      return;
    }

    const result = await window.prequel.editor.addRecording();
    if (!result.ok) {
      console.error("[editor] could not add a recording:", result.message);
      return;
    }

    // Before the reload, and only on the way out of a merge that worked: from
    // here the file on disk is ahead of anything this component holds.
    superseded.current = true;
  }, [media, session.dir, state.project]);

  /**
   * Brings a video in from outside as another clip on this recording.
   *
   * `addRecording`'s twin, and everything it does for the same reasons: the
   * preview is paused because the copy and the probe are about to take the
   * disk, the edit is flushed because main is about to append a clip to the
   * same file, and the component goes quiet on the way out because what it
   * holds now predates that append.
   *
   * Nothing happens for a dismissed picker, which is what `false` means — the
   * editor is showing exactly what it was, and reloading it would throw away the
   * playhead and the selection for nothing.
   */
  const importVideo = useCallback(async () => {
    media.playback.pause();

    const saved = await window.prequel.editor.saveProject(session.dir, state.project);
    if (!saved.ok) {
      console.error("[editor] could not save before importing a video:", saved.message);
      return;
    }

    // Before the call, not after it. Main copies the file in, merges it,
    // appends a clip to `project.json` and tells this window to read the
    // recording again — all of it before this promise resolves. Setting the
    // flag afterwards is too late by a whole reload: the remount unmounts this
    // component, whose cleanup writes the project it is still holding, and that
    // project predates the clip main just added.
    //
    // Which is exactly what happened. The file copied, the manifest grew, the
    // transcript picked it up — and the clip was never on the timeline, because
    // the editor had written the timeline back as it was a moment earlier. The
    // import looked like it had silently failed.
    //
    // `addRecording` sets the same flag on the way out and is safe there: its
    // reload comes minutes later, when the panel is done.
    superseded.current = true;

    const result = await window.prequel.editor.importVideo();

    // Nothing was added — a dismissed picker, or a file with no video in it.
    // This component is still the live one and has to be allowed to save again;
    // the file dialog is a sheet on this window, so there are no edits made
    // while it was up to lose.
    if (!result.ok || !result.value) superseded.current = false;

    if (!result.ok) console.error("[editor] could not import a video:", result.message);
  }, [media, session.dir, state.project]);

  /**
   * The words as the finished file will have them, for the share page's
   * chapters. Computed live, like `durationMs`: the dialog is what stops the
   * edit changing between the export and the share.
   */
  const shareTranscript = useMemo(
    () => transcriptForShare(transcript, placed),
    [transcript, placed],
  );

  /**
   * Opens the dialog, then fills its picture in.
   *
   * The still cannot be taken by the dialog itself — it has to come out of the
   * preview's own draw loop, which is the only place the WebGL buffer still
   * holds anything. Opening first rather than awaiting first is deliberate: the
   * grab resolves on the next drawn frame, and a preview that is not drawing
   * would otherwise mean a button that does nothing at all.
   *
   * **A screenshot skips the dialog and exports.** Every control on that sheet
   * is for a video: a format, a rate and a size, and a PNG has none of them —
   * see `ExportDialog`. What was left was a dialog containing one button
   * called Export, opened by a button called Export. So the press does the
   * thing: the file is drawn, the save sheet asks where, and the dialog comes
   * back by itself once there is a finished picture to offer.
   */
  const { start: startExport } = exportState;

  const showExport = useCallback(async () => {
    if (still) {
      // Closed first, for the press that lands while the last screenshot's
      // finished card is still up. Without it the dialog would sit there
      // through the render showing the one-button sheet this exists to skip.
      setExportOpen(false);
      void startExport();
      setPoster((await grab.current?.()) ?? null);
      return;
    }

    setExportOpen(true);
    setPoster((await grab.current?.()) ?? null);
    // `exportState` itself is a fresh object every render; `start` is the
    // memoised callback inside it, so this stays stable between edits.
  }, [still, startExport]);

  /**
   * The dialog, once a screenshot has something to show.
   *
   * It is not opened by the press any more, so this is what brings it back:
   * the finished picture, with Copy, Show in Finder and the share link on it,
   * or the one failure a user cannot otherwise see. A dismissed save sheet
   * leaves `progress` null and opens nothing, which is right — choosing not to
   * save is not an outcome worth a dialog.
   */
  const stillStage = still ? exportState.progress?.stage : undefined;

  useEffect(() => {
    if (stillStage === "done" || stillStage === "failed") setExportOpen(true);
  }, [stillStage]);

  /**
   * The upgrade dialog getting out of the way.
   *
   * Signing in or paying happens in a browser and comes back as a broadcast
   * minutes later, in a window nobody is looking at. Leaving the prompt up with
   * an Upgrade button that is no longer true would read as the payment having
   * failed — so the moment the answer says otherwise, this becomes the export
   * the user pressed for in the first place.
   */
  useEffect(() => {
    if (!upgradeOpen || !mayExport(entitlement)) return;
    setUpgradeOpen(false);
    void showExport();
  }, [upgradeOpen, entitlement, showExport]);

  /**
   * What the Export button actually does: open on what is known, then confirm.
   *
   * The licence is checked here rather than watched continuously, because this
   * is the one moment the answer decides anything — and it is the moment
   * somebody has just paid on the website and come back. A stale "expired"
   * shown to a paying customer is the worst version of this feature.
   *
   * The dialog no longer waits for that answer. `apiFetch` has no timeout, so
   * the request takes as long as the network takes: on a slow connection the
   * Export button sat there for several seconds with nothing on screen, which
   * reads as a press that missed. The already-known entitlement opens the
   * dialog immediately — it is the same answer in all but the rarest case —
   * and the reply swaps in the upgrade prompt if it disagrees.
   */
  const openExport = () => {
    const known = mayExport(entitlement);
    if (known) void showExport();
    // The button says so only where the wait is visible — with the dialog
    // already up, a spinner on a control behind it has nothing to report to
    // anybody. This is the refused-from-cache path, where the press does
    // nothing at all until the server answers.
    else setChecking(true);

    void checkLicence()
      .then((licence) => {
        if (mayExport(licence)) {
          // Refused from what was cached, allowed by the server: somebody who
          // has just paid, which is exactly the case the check exists for.
          if (!known) void showExport();
          return;
        }

        // Nothing to correct if the dialog has already been closed — the press
        // this answers is over, and an upgrade prompt appearing by itself
        // seconds later belongs to no click at all.
        //
        // Except for a screenshot, which never opened one: the press exports
        // straight away, so there is no dialog for this answer to correct and
        // the test above would swallow every refusal. This check is the only
        // gate there is — main does not re-check — so swallowing it would let
        // an expired licence keep taking screenshots for as long as the
        // cached answer stayed stale.
        //
        // The picture already written is the cost of starting optimistically,
        // and it is one file rather than a standing permission: the prompt is
        // up, and the next press meets a cache that now agrees with the
        // server.
        if (known && !exportOpenNow.current && !still) return;

        setExportOpen(false);
        setUpgradeOpen(true);
        // Reported here rather than from a mount effect inside `UpgradeDialog`,
        // which would keep the dialog the pure presentational thing it is and
        // then have to re-derive the status from a prop that lags this answer
        // by a render. This is the only path that opens it, and the moment the
        // verdict arrives is the moment it is true.
        window.prequel.licence.prompted();
      })
      // A check that cannot be made leaves the cached verdict standing, which
      // is main's own policy for an unreachable server. Refused is what was
      // already known here, so this press gets the same prompt it would have
      // got — and never a button that spins for ever.
      .catch(() => {
        if (known) return;
        setUpgradeOpen(true);
        window.prequel.licence.prompted();
      })
      .finally(() => setChecking(false));
  };
  // Against the recording's own length rather than the edit's: the peaks are
  // indexed by source time, so cutting the edit shorter must not move them.
  const peaks = useWaveforms(heard.dir, heard.media, heard.manifest.duration);
  // Per file, and not merged into the line above: a music file has nothing to
  // do with the session's clock — see `useMusicPeaks`.
  // Not the ones still arriving: asking for the peaks of a file that is not
  // there yet is an error in the log and a wave that never appears — the hook
  // is keyed on the files it was given, so a file that answered "missing"
  // once would never be asked about again. Dropping them until they land
  // changes that key, which is what sends it back for the wave.
  const musicPeaks = useMusicPeaks(
    session.dir,
    useMemo(
      () => state.project.musicFiles.filter((file) => !fetchingMusic.has(file.file)),
      [state.project.musicFiles, fetchingMusic],
    ),
  );
  // Indexed by source time for the same reason, so a cut neither moves the
  // thumbnails nor asks for them to be extracted again.
  //
  // Held back until the picture is up. Building the sheet is up to 240 seeks on a
  // decoder of its own, and started on mount it competes with the four elements
  // the preview is waiting for — the strip arrives a little sooner and the thing
  // the user opened the app to see arrives later, which is the wrong trade for
  // decoration.
  const frames = useFilmstrip(session.media, session.manifest.duration, CLIP_FRAME_H, ready);

  // The span the camera actually covers, not just whether one was recorded.
  // It opens a few hundred ms after the screen, so a clip cut from the very
  // start of the take genuinely has no camera in it and should not claim to.
  // One span per take that recorded a camera: the row has to show a gap where a
  // take was recorded without one, not a bar spanning the whole recording.
  const cameraSpans = useMemo(
    () =>
      session.media
        .filter((candidate) => candidate.kind === "camera")
        .map((track) => ({ start: track.offset, end: track.offset + track.duration })),
    [session],
  );

  // Press times alone, for the clips to mark. The strip never asks where a
  // click landed — that is the zooms' question — and a fresh array per render
  // would miss every clip's memo on a row of fifty.
  const clickTimes = useMemo(() => session.clicks.map((click) => click.at), [session.clicks]);

  // From the manifest rather than the video element: the inspector needs it to
  // shape the `wide` bubble before the element has necessarily loaded.
  // The first take's, for both. These shape the inspector's controls and the
  // automatic output frame — decisions about the recording rather than about the
  // moment — and the picture itself is laid out per slice from the segment that
  // slice plays, in `Preview` and in `useExport`.
  const cameraSource = useMemo(() => sizeOf(session.media, "camera"), [session]);

  /**
   * Whether the clip being edited has a camera of its own.
   *
   * `present` answers for the *recording*, which is right for every panel and
   * every timeline row — a camera recorded in one take is a camera this editor
   * has. The arrangement is a per-clip decision, and a video imported into a
   * recording brings no camera with it, so the arrangements that are nothing
   * but the camera have no picture to draw on that clip.
   *
   * Through the same lookup the preview and the exporter resolve a clip's media
   * with, bounded by the clip's own take, so "has this clip a camera" cannot be
   * answered one way here and another where it is drawn.
   *
   * With nothing selected it is the recording's answer: the pick lands on the
   * project defaults, which every clip reads.
   */
  const cameraOnClip = useMemo(() => {
    const slice = slices.find((candidate) => candidate.id === state.selectedSliceId);
    if (!slice) return present.has("camera");

    return (
      segmentAt(
        segmentsOf(session.media, "camera"),
        slice.source.start,
        takeAt(session.manifest.takes, slice.source.start),
      ) !== null
    );
  }, [session, slices, state.selectedSliceId, present]);

  const screenSource = useMemo(() => sizeOf(session.media, "screen"), [session]);
  /**
   * The screen's first segment, which for a still is the whole of it.
   *
   * Only the `<img>` reads it, and only for a still — a recording's screen
   * elements come off `session.media` with the rest of the tracks.
   */
  const screenTrack = useMemo(
    () => session.media.find((track) => track.kind === "screen" && track.segment === 0) ?? null,
    [session.media],
  );

  /**
   * Which picture in the composition is ringed, or null.
   *
   * Here rather than inside `Preview`, where it was for a long time, for the
   * reason `panelTab` is here: something outside the preview acts on it now.
   * The bar over the picture is the ringed picture's own controls, and Done and
   * Cancel on that bar take the ring off.
   */
  const [picture, setPicture] = useState<Grabbable | null>(null);
  /**
   * The project as it was when the ring went on, for Cancel to restore.
   *
   * A whole project rather than the handful of leaves the bar writes — see the
   * `revert` action, which spells out why putting the numbers back is not the
   * same as putting the project back.
   */
  const beforePicture = useRef<Project | null>(null);
  /** Read by the handlers below, which must not close over a stale project. */
  const projectNow = useRef(state.project);
  projectNow.current = state.project;
  const ringed = useRef<Grabbable | null>(null);
  ringed.current = picture;

  /**
   * The crop in progress, or null.
   *
   * Everything the commit needs, taken when the surface opens rather than read
   * as it closes: the crop surface is the only thing on the board while it is
   * up — no timeline, no inspector, no transport — so the box the picture rests
   * in and the arrangement it is in cannot change underneath it. Reading them
   * at the end would be two chances for them to be different numbers for no
   * gain.
   */
  const [cropping, setCropping] = useState<{
    target: PlanSource;
    /** The take's own dimensions, which is the space `crop` is measured in. */
    size: Size;
    /** Where the picture rests, for `cropPatch` to shape its box inside. */
    drawn: Rect;
    rest: RestingBoxes;
    /**
     * Whether the take is drawn the other way round.
     *
     * The camera usually is. Carried rather than read at the end, like
     * everything else here, and it is what makes the rectangle below mean
     * something: a crop is in the coordinates of the picture it was dragged
     * on, and those are the file's own only when nothing flipped it.
     */
    mirrored: boolean;
    /**
     * The region that stays, in the coordinates of what is *drawn*. Dragged on
     * the surface, typed in the bar, and reflected into the file's own on the
     * way to a setting — see `flipCrop`.
     */
    crop: Rect;
  } | null>(null);

  /** One dispatch per key, because that is what the override bookkeeping counts
      in: a gesture that writes five keys has to mark five keys as set for this
      clip, or resetting one of them would take its neighbours with it. */
  const writeSettings = useCallback(
    (section: "background" | "layout" | "watermark", patch: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(patch)) {
        dispatch({ type: "setSetting", section, key, value });
      }
    },
    [dispatch],
  );

  /**
   * A picture was ringed, or the ring was taken off by a press on the board.
   *
   * The snapshot is taken here and nowhere else, which is what makes Cancel
   * mean "since you selected it". Only on the way in from nothing: clicking
   * straight from the recording to the camera is one session of placing things,
   * and a second snapshot would make Cancel undo half of it.
   */
  const pickPicture = useCallback((next: Grabbable | null) => {
    if (next === null) beforePicture.current = null;
    else if (ringed.current === null) beforePicture.current = projectNow.current;

    setPicture(next);
  }, []);

  /** Done: keep it. The ring comes off, which is what puts the frame bar back. */
  const donePicture = useCallback(() => pickPicture(null), [pickPicture]);

  const cancelPicture = useCallback(() => {
    const was = beforePicture.current;
    // Nothing was touched, or the snapshot is already the project — `revert`
    // declines a no-op anyway, and this keeps an undo entry off the stack.
    if (was && was !== projectNow.current) dispatch({ type: "revert", project: was });
    pickPicture(null);
  }, [dispatch, pickPicture]);

  /**
   * Done on the crop: the region becomes the picture's, and the board comes
   * back.
   *
   * One patch through `cropPatch`, which writes the box and the crop together —
   * see the note there on why writing one without the other draws the wrong
   * region in the wrong shape.
   */
  const doneCrop = useCallback(() => {
    if (!cropping) return;

    const { section, patch } = cropPatch(
      cropping.target,
      cropping.mirrored ? flipCrop(cropping.crop, cropping.size) : cropping.crop,
      cropping.size,
      cropping.drawn,
      state.project.frame,
      previewSettings.layout,
      cropping.rest,
    );
    writeSettings(section, patch);
    setCropping(null);
  }, [cropping, state.project.frame, previewSettings.layout, writeSettings]);

  /**
   * Escape backs out of a crop, and Enter keeps it.
   *
   * The two keys the surface is modal enough to owe: with the timeline, the
   * transport and the inspector all off the board, a crop somebody opened by
   * accident has two buttons and no keyboard without this. On the window
   * rather than the surface, because the surface rarely has focus — the press
   * that opened the crop was on the bar.
   */
  useEffect(() => {
    if (!cropping) return;

    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCropping(null);
      if (event.key === "Enter") doneCrop();
    };

    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [cropping, doneCrop]);

  // Paused on the way in. The transport is not on the board while the crop is,
  // so a recording left running would play on behind a surface with no way to
  // stop it — and its sound would carry on with nothing on screen to explain
  // where it was coming from.
  useEffect(() => {
    if (cropping) media.playback.pause();
  }, [cropping, media.playback]);

  /**
   * The bar over the picture: the frame's, the ringed picture's, or the crop's.
   *
   * One slot, three bars, and never two at once — they are the same pill in the
   * same place asking about a narrower subject each time. See `toolbar` in
   * `Preview` for why it hangs off the composition rather than off the window.
   */
  const pictureToolbar = useCallback(
    (picked: PictureContext | null) => (
      // Keyed on which bar *and* which picture, so clicking from the recording
      // to the camera animates too — the glyph and the name change, and a
      // swap that happened on one frame there would read as the bar glitching
      // rather than as the selection moving.
      <BarSwap id={picked ? `picture:${picked.target}` : "frame"}>
        {picked ? (
          <PictureBar
            target={picked.target}
            box={picked.box}
            canCrop={picked.source.width > 0}
            onBox={(box, resize) => {
              const { section, patch } = boxPatch(
                picked.target,
                resize,
                box,
                state.project.frame,
                previewSettings.layout,
                picked.rest,
              );
              writeSettings(section, patch);
            }}
            onCrop={() => {
              const mirrored = picked.target === "camera" && previewSettings.layout.cameraMirror;
              const window = clampCrop(picked.window, picked.source);

              setCropping({
                target: picked.target,
                size: picked.source,
                drawn: picked.box,
                rest: picked.rest,
                mirrored,
                // Whatever is on show now, so the surface opens on the picture
                // the user is already looking at rather than on the whole take —
                // reflected like the picture itself, because that is the space
                // the surface works in.
                crop: mirrored ? flipCrop(window, picked.source) : window,
              });
            }}
            onDone={donePicture}
            onCancel={cancelPicture}
          />
        ) : (
          <FrameBar
            frame={state.project.frame}
            recorded={screenSource}
            onChange={(frame) => dispatch({ type: "setFrame", frame })}
          />
        )}
      </BarSwap>
    ),
    [
      state.project.frame,
      previewSettings.layout,
      screenSource,
      writeSettings,
      donePicture,
      cancelPicture,
      dispatch,
    ],
  );

  useAutoFrame(state.project.frame, screenSource, dispatch);
  useFirstCut(session, state, dispatch);
  usePersistence(session, state.project, state.revision, superseded);
  useAudioMix(media, state, session);
  useSoundBanks(media, state.project);
  const playSample = useCallback(
    (profile: string, volume: number) => {
      // Fetched on demand rather than preloaded like the banks `useSoundBanks`
      // keeps: a demo is only ever wanted the moment someone presses play, and
      // main caches it the same way, so pressing the same row twice is free.
      void window.prequel.editor.soundSample(profile).then((result) => {
        if (result.ok) {
          media.playSample(result.value, volume);
        } else {
          console.warn(`[editor] could not load the sound sample ${profile}:`, result.message);
        }
      });
    },
    [media],
  );
  useEditorImages(session, state.project, cursorFiles, setImages, markImageSettled);
  useShortcuts(
    media,
    dispatch,
    state,
    still,
    () => void addRecording(),
    () => {
      added.current = true;
    },
  );

  useEffect(() => {
    if (selected !== null) setPanelOpen(true);
  }, [selected]);

  return (
    <Shell
      // The project's own name where it has been given one, and the folder's
      // otherwise — the same fallback the library reads it by, so the two
      // cannot show different names for one recording.
      name={state.project.name ?? session.name}
      still={still}
      onBack={onBack}
      onRename={(next) => dispatch({ type: "rename", name: next })}
      trailing={
        <button
          type="button"
          title="Move this recording to the Trash"
          aria-label="Move this recording to the Trash"
          className="no-drag grid size-6 flex-none place-items-center rounded-full text-editor-muted hover:bg-cut/20 hover:text-editor-fg [&_svg]:size-3.5"
          onClick={() => void window.prequel.projects.delete(session.dir)}
        >
          <TrashIcon />
        </button>
      }
      actions={
        <>
          {/* Text as well as the glyph, unlike every other button on this bar.
              The others are things somebody came here to do and will find by
              looking; this one has to be noticed by somebody who was not
              looking for it, in the moment the app has just done something
              wrong. An unlabelled bug is a button nobody presses.

              No surface of its own, like the breadcrumb: the only thing on
              this bar that brings one is Export, which is the only thing on it
              that is a decision rather than a label. */}
          <button
            type="button"
            title="Tell us what went wrong"
            className={cn(
              "no-drag flex h-7 flex-none items-center gap-1.5 rounded-full px-2.5",
              "text-[12px] text-editor-fg/75 hover:bg-white/10 hover:text-editor-fg [&_svg]:size-3.5",
            )}
            onClick={() => setFeedbackOpen(true)}
          >
            <BugIcon />
            Found a bug?
          </button>
          {/* No plate under this one. Export is the only thing on the bar that
              is already a surface — a filled button in the app's own green —
              and putting it on another would be a button on a button. */}
          {/* The spinner carries a screenshot's whole render now that no
              dialog opens over it: the press draws the file and only then
              asks where to put it, and `settled` can hold that for as long as
              the text bitmaps take. */}
          <ExportButton busy={checking || (still && exportState.running)} onOpen={openExport} />
        </>
      }
    >
      {/* The transport and the timeline run the full width under both panes.
          A timeline is a ruler for the whole edit, and boxing it into the
          column beside the inspector made it narrower than the thing it
          measures — the zoom had to work harder for no reason. */}
      <div className="flex min-h-0 flex-1 flex-col">
        {/* The dots and the fill are on the row rather than on the column
            below, so the surface runs under the inspector as well as under the
            composition — one board with the panels sitting on it, rather than a
            patterned area and a plain one meeting at a seam. A child painting
            its own background would cover the pattern, which is why neither
            column has one.

            Frosted only slightly: the wallpaper reads as depth behind the
            board, and any more of it competes with the composition, which is
            the one thing in this window being looked at. */}
        {/* `relative`, because the panel on the right floats over this rather
            than sitting beside it — see the note on it below. */}
        <div className="dot-grid relative flex min-h-0 flex-1 bg-editor-scrim">
          {/* `min-h-0` as well as `min-w-0`: a flex item defaults to
            `min-height: auto`, so this column refuses to shrink below its
            content — and the canvas reports an intrinsic 1920×1080. Without it
            the column grows past the row and the timeline is clipped away by
            the shell's `overflow-hidden`. */}
          {/* The frame bar and the composition share one surface, so the bar
              reads as part of the canvas rather than as chrome above it.

              It floats over that surface rather than taking a row above it.
              As a row it was a strip of board the composition could not reach
              and the glow behind the composition could not cross, so the wash
              ended in a straight horizontal line a third of the way up the
              window — which reads as a rendering fault rather than as light.
              Over the top, the board is one continuous surface and the bar sits
              on it; the stage below carries the headroom the bar needs, so
              nothing is ever behind it. */}
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            {/* The bar that was pinned here, under the title bar, is anchored
                to the composition now — see `toolbar` on `Preview`. It sat up
                here for as long as the only thing on it was the frame's own
                size, which is a statement about the window; once it became the
                selected picture's controls it had to be beside the picture. On
                a 9:16 composition the two were most of the board apart.

                The strip it lived in is gone with it, and so is the inset that
                kept it clear of the panel: the bar is centred on the picture,
                which the stage already holds out from under the panel. */}
            {cropping ? (
              <CropStage
                source={
                  cropping.target === "camera"
                    ? media.getElement("camera")
                    : (shot ?? media.getElement("screen"))
                }
                size={cropping.size}
                crop={cropping.crop}
                mirrored={cropping.mirrored}
                onChange={(crop) => setCropping((held) => (held ? { ...held, crop } : held))}
                headroom={`calc(${TITLE_BAR} + ${FRAME_BAR} + 1.5rem)`}
                footroom="3rem"
                toolbar={
                  <CropBar
                    target={cropping.target}
                    crop={cropping.crop}
                    size={cropping.size}
                    onCropChange={(crop) =>
                      setCropping((held) =>
                        held ? { ...held, crop: clampCrop(crop, held.size) } : held,
                      )
                    }
                    onReset={() =>
                      setCropping((held) =>
                        held ? { ...held, crop: { x: 0, y: 0, ...held.size } } : held,
                      )
                    }
                    onDone={doneCrop}
                    // Nothing to put back: the crop lives in this component's
                    // own state and the project has not been touched.
                    onCancel={() => setCropping(null)}
                  />
                }
              />
            ) : (
              <Preview
                toolbar={pictureToolbar}
                picture={picture}
                onPickPicture={pickPicture}
                // The room the floating panel needs. The stage keeps the picture
                // out from under it while the board itself runs the whole width.
                inset={panelOpen ? PANEL_WIDTH : undefined}
                // The room the two bars above need, and then the same gutter the
                // picture has from the transport below it. Written as one sum so
                // the two gaps are the same number rather than two numbers that
                // happen to agree: the space over the picture and the space under
                // it are read together, and a window where they differ by four
                // pixels looks like it is sagging.
                headroom={`calc(${TITLE_BAR} + ${FRAME_BAR} + 1.5rem)`}
                // And the room the tool row needs, on a screenshot: it floats
                // over the board too, so the picture has to clear it the way it
                // clears the frame bar. Its own gutter plus the one it is
                // anchored at — `bottom-6` on the strip above — so the gap over
                // the bar is the gap under it.
                footroom={still ? `calc(${ANNOTATE_BAR} + 3rem)` : "1.5rem"}
                ready={ready}
                frame={state.project.frame}
                // `drawnSettings`, not `previewSettings`: the compositor looks the
                // cue bitmaps up by `captionLook(settings.captions)`, so handing
                // it the project's font while `useCaptions` rasterised the
                // hovered one would miss the key and fall through to the stale
                // set — the hover would cost the work and show nothing.
                settings={drawnSettings}
                span={drawnSpan}
                enter={previewEnter}
                media={media}
                shot={shot}
                // Only for a screenshot. A mark is drawn by one 2D painter the
                // preview and the still export share, and a recording's export
                // goes through Rust — which does not share it. On a recording the
                // marks would be in the preview and missing from the file; see
                // `shared/annotations.ts`.
                overlay={
                  still
                    ? (drawing) => (
                        <Annotations
                          // The *project's* frame, which is what the picture
                          // beside it is drawn at — not the export's, which is
                          // the same shape scaled. Every coordinate here is a
                          // fraction, so the two would agree; the one that
                          // matches the canvas is the one to paint in.
                          frame={state.project.frame}
                          annotations={state.project.annotations}
                          drawing={drawing}
                          ink={state.ink}
                        />
                      )
                    : undefined
                }
                // The marks themselves go to the preview, which is where every
                // gesture on the picture is worked out — see `Preview.marks`.
                // Only on a screenshot: a recording has none, and handing it an
                // empty list would put a hit test on every frame of one.
                marks={still ? state.project.annotations : undefined}
                tool={still ? state.tool : null}
                selectedMarkId={state.selectedAnnotationId}
                // The masks among them, resolved to the frame the preview draws.
                // `maskRegions` is the only thing that puts a mark in a plan, and
                // this is the only call that reaches the preview's — see the note
                // on `buildSlices`'s own flag for what must never be handed one.
                masks={masks}
                onPickMark={pickMark}
                onDrawMark={(kind, points) => {
                  dispatch({ type: "addAnnotation", kind, points });
                  // The tool is put down once it has drawn, so the mark can be
                  // nudged and recoloured straight away. Drawing three arrows is
                  // three presses of the tool, which is the trade: the
                  // alternative leaves somebody who has finished drawing unable
                  // to click anything without drawing again.
                  dispatch({ type: "pickTool", tool: null });
                }}
                onDragMark={(annotationId, drag) => {
                  // A fresh gesture gets its own undo entry rather than joining
                  // the last one's — see `beginEdit`.
                  if (drag.kind === "move") {
                    dispatch({ type: "moveAnnotation", annotationId, by: drag.by });
                  } else {
                    dispatch({
                      type: "setAnnotation",
                      annotationId,
                      patch: { points: drag.points },
                    });
                  }
                }}
                images={images}
                cursor={session.cursor}
                clicks={session.clicks}
                chords={keystrokes.chords}
                blobs={session.blobs}
                zooms={state.project.zooms}
                cues={captions.byLook}
                texts={placedTexts}
                rendered={textBitmaps.rendered}
                tags={cursorTags}
                selectedTextId={state.selectedTextId}
                grab={grab}
                onPick={showPanelFor}
                onPickText={pickText}
                onDragText={(textId, drag) => {
                  if (drag.kind === "move") {
                    dispatch({ type: "setText", textId, patch: { x: drag.x, y: drag.y } });
                  } else {
                    dispatch({ type: "sizeText", textId, sizes: drag.sizes });
                  }
                }}
                onDrag={writeSettings}
              />
            )}

            {/* The still's verbs, floating over the board at the bottom in the
                same material the frame picker wears at the top — see
                `AnnotateBar` for why this is not the strip the transport is.

                Inset by the panel and anchored to the bottom, which is the
                frame bar's arrangement mirrored: `pointer-events-none` on the
                full-width strip and `auto` on the pill, or the invisible half
                would swallow every press meant for the board underneath,
                including the one that deselects. */}
            {still && !cropping && (
              <div
                className={
                  "pointer-events-none absolute inset-x-0 bottom-6 z-20 flex justify-center " +
                  "transition-[padding] duration-200 ease-out"
                }
                style={{ paddingRight: panelOpen ? PANEL_WIDTH : 0 }}
              >
                <span className="pointer-events-auto">
                  <AnnotateBar
                    tool={state.tool}
                    ink={state.ink}
                    canDelete={state.selectedAnnotationId !== null || state.selectedTextId !== null}
                    canUndo={canUndo(state)}
                    // Asked from the middle of the still's clock, which is where the
                    // playhead is pinned — see `STILL_AT`. There is always room on a
                    // still: one text per row and five rows.
                    canAddText={textSpanNear(state.project, STILL_AT) !== null}
                    onAddText={() => {
                      dispatch({ type: "addTextNear", at: STILL_AT, still: true });
                      // Adding text with a drawing tool in hand would leave the next
                      // click on the picture drawing an arrow rather than editing the
                      // words that have just appeared.
                      dispatch({ type: "pickTool", tool: null });
                    }}
                    onDelete={() => {
                      if (state.selectedAnnotationId) {
                        dispatch({
                          type: "deleteAnnotation",
                          annotationId: state.selectedAnnotationId,
                        });
                      } else if (state.selectedTextId) {
                        dispatch({ type: "deleteText", textId: state.selectedTextId });
                      }
                    }}
                    onUndo={() => dispatch({ type: "undo" })}
                    dispatch={dispatch}
                  />
                </span>
              </div>
            )}
          </div>

          {/* Always mounted, so it has something to animate out of. Width is
              what moves rather than a transform: the composition beside it has
              to take the space back as it goes, and a panel that slid away
              leaving a gap would be worse than one that simply vanished.
              `overflow-hidden` keeps the content its full width throughout, so
              nothing reflows on the way past.

              Floating over the board rather than sitting beside it, and the
              reason is the rail: those icons are drawn on the editor's own
              background with nothing behind them, so as a column of its own the
              rail was a vertical strip the glow could not cross and the wash
              stopped dead at it. Over the board, the light runs underneath and
              the icons sit in it. The composition still takes the space back —
              through the stage's padding now rather than through this width,
              which is why both carry the same transition. */}
          {/* Put away entirely while a crop is in progress, rather than
              disabled. The crop is a decision about the footage, and a column
              of controls for the padding, the background and the bubble beside
              it is a page of answers to a question nobody is asking yet — all
              of which would move the thing being judged. It comes back with the
              picture, showing the same tab it was on. */}
          <div
            aria-hidden={!panelOpen || cropping !== null}
            // Named by attribute for the documentation screenshots, which clip
            // to this box: `gallery/shots.tsx` finds it this way rather than by
            // class, so the utilities above can be rearranged without moving
            // the crop. Same convention as `data-panel='setup'` on the dock.
            data-panel="inspector"
            className={cn(
              "absolute right-0 bottom-0 z-30 flex overflow-hidden",
              "transition-[width,opacity] duration-200 ease-out",
              panelOpen && !cropping ? "opacity-100" : "pointer-events-none opacity-0",
            )}
            // `top` rather than `inset-y-0`: the board reaches the top of the
            // window and this must not, or it would slide up behind the title
            // bar's own controls.
            style={{ top: TITLE_BAR, width: panelOpen && !cropping ? PANEL_WIDTH : 0 }}
          >
            <Inspector
              state={state}
              dispatch={dispatch}
              present={present}
              still={still}
              hasCursor={session.cursor !== null}
              hasShortcuts={session.shortcuts.length > 0}
              hasClicks={session.clicks.length > 0}
              hasKeys={hasKeys}
              hasSpeech={hasSpeech}
              denoise={{ working: clean.working, error: clean.error }}
              onAudition={media.audition}
              onPlaySample={playSample}
              captions={transcription}
              editing={editing}
              backgrounds={backgrounds}
              pendingBackground={pendingBackground}
              music={{
                library,
                pending: fetchingMusic,
                onPick: (track) => void pickMusic(track),
                onChoose: (source) => {
                  stopMusicPreview();
                  const musicId = state.selectedMusicId;
                  if (musicId) dispatch({ type: "setMusicFile", musicId, source });
                },
                onImport: () => void importForMusic(),
                onPreview: (file) => void previewMusic(file),
                playing: playingMusic,
              }}
              wallpapers={wallpapers}
              pendingPattern={pendingPattern}
              onPickPattern={pickPattern}
              frame={state.project.frame}
              cameraSource={cameraSource}
              cameraOnClip={cameraOnClip}
              cameraMatte={cameraMatte}
              cameraBlobs={session.blobs !== null}
              tab={panelTab}
              onTab={setPanelTab}
              presets={{
                // Only the looks saved from the same kind of editor. A
                // recording's look offers a still an arrangement it cannot be
                // in and a camera it does not have, and the other way round —
                // see `ScenePreset.still`.
                mine: scenePresets.mine.filter((preset) => (preset.still ?? false) === still),
                applying: applyingPreset,
                // Nothing under the playhead is nothing drawn, and a look is
                // saved from what is on screen.
                canSave: media.sliceId !== null,
                onApply: applyPreset,
                onSave: savePreset,
                onRename: renamePreset,
                onDelete: deletePreset,
              }}
              fonts={fonts}
              onPreviewZoom={previewZoom}
              onPreviewText={previewText}
              onPreviewCameraLook={setLookPreview}
              onPreviewLayout={setLayoutPreview}
              onPreviewFont={setFontPreview}
              // Deselects both kinds, rather than working out which one the
              // panel is showing: only one can be set at a time, and clearing
              // the other is free where asking which is live is a branch that
              // has to be kept right.
              onClose={() => {
                dispatch({ type: "select", sliceId: null });
                dispatch({ type: "selectZoom", zoomId: null });
                dispatch({ type: "selectText", textId: null });
                setPanelOpen(false);
              }}
              // Everything the panels draw comes out of the session
              // directory: the desktop picture, the background images copied
              // in when they were chosen, and every pointer image, which
              // `cursorLayer` copies whether or not it is the chosen one. The
              // same files the preview composites, rather than second copies
              // bundled for the panel to show.
              fileUrl={(file) => mediaUrl(recordingName(session.dir), file)}
              onPickWallpaper={async () => {
                const result = await window.prequel.editor.wallpaper(session.dir);
                if (result.ok && result.value) {
                  dispatch({
                    type: "setSetting",
                    section: "background",
                    key: "background",
                    value: { kind: "image", source: "wallpaper", path: result.value.path },
                  });
                }
              }}
              onPickPreset={async (file) => {
                // Fetched first, applied second. Applying straight away named a
                // file that was not there yet, so the composition went dark for
                // as long as the download took — the picture that is already on
                // screen is a better thing to look at than nothing. The spinner
                // on the swatch is what says the choice was registered.
                setPendingBackground(file);
                const result = await window.prequel.editor.backgrounds.ensure(file);
                setPendingBackground((current) => (current === file ? null : current));

                if (!result.ok || !result.value) {
                  // Nothing is applied. A background that cannot be fetched
                  // leaves the one that is working alone.
                  console.warn(`[editor] could not fetch ${file}`);
                  return;
                }

                dispatch({
                  type: "setSetting",
                  section: "background",
                  key: "background",
                  // The reference, not the name: the picture lives once for
                  // the machine and the project points at it — so switching
                  // between wallpapers leaves nothing behind in the recording.
                  value: { kind: "image", source: "preset", path: result.value },
                });
              }}
              onPickWatermark={async () => {
                const result = await window.prequel.editor.pickWatermark(session.dir);
                if (result.ok && result.value) {
                  dispatch({
                    type: "setSetting",
                    section: "watermark",
                    key: "watermark",
                    value: result.value.path,
                  });
                }
              }}
              onPickImage={async () => {
                const result = await window.prequel.editor.pickImage(session.dir);
                if (result.ok && result.value) {
                  dispatch({
                    type: "setSetting",
                    section: "background",
                    key: "background",
                    value: { kind: "image", source: "file", path: result.value.path },
                  });
                }
              }}
            />
          </div>
        </div>

        {/* Neither for a screenshot. A transport over one frame is a play
            button that does nothing, a timecode that never moves and a split
            that cannot be made; a timeline is a ruler for a clip with no
            length. Absent rather than disabled, so the picture takes the room
            back — a still is one composition being looked at, and the two rows
            are a third of the window. */}
        {!still && !cropping && (
          <>
            <PlaybackControls
              media={media}
              tool={state.timelineTool}
              // Whichever of the four is selected — they are mutually
              // exclusive, so there is never a question of which one Delete
              // means.
              canDelete={
                state.selectedSliceId !== null ||
                state.selectedZoomId !== null ||
                state.selectedTextId !== null ||
                state.selectedMusicId !== null
              }
              // Asked from the start rather than from the playhead, which is not
              // React state and could not re-enable the button as it moved. The
              // search covers every gap whatever it is given, so any one answer
              // is the answer for all of them.
              canAddZoom={zoomSpanNear(state.project, 0) !== null}
              canAddText={textSpanNear(state.project, 0) !== null}
              // Asked from the start, like the other two: the search covers
              // every gap in the row, so one answer is the answer for all of
              // them.
              canAddMusic={
                musicSpanNear(state.project, media.duration, 0, MIN_MUSIC_LENGTH) !== null
              }
              hasLibrary={ambient !== null}
              // Off while an export is running. Recording fights the exporter for
              // the same GPU and the same encoder, and either way of adding a clip
              // rewrites the project the running export is reading from.
              canAddClip={!exportState.running}
              canUndo={canUndo(state)}
              onAddZoom={() => dispatch({ type: "addZoomNear", at: media.playback.position() })}
              onAddText={() => {
                dispatch({ type: "addTextNear", at: media.playback.position() });
                // And the playhead follows it — see the effect beside `previewText`.
                added.current = true;
              }}
              onAddAmbient={() => void addAmbient()}
              onImportAudio={() => void importAudio()}
              onAddRecording={() => void addRecording()}
              onImportVideo={() => void importVideo()}
              onDelete={() => {
                if (state.selectedMusicId) {
                  dispatch({ type: "deleteMusic", musicId: state.selectedMusicId });
                } else if (state.selectedTextId) {
                  dispatch({ type: "deleteText", textId: state.selectedTextId });
                } else if (state.selectedZoomId) {
                  dispatch({ type: "deleteZoom", zoomId: state.selectedZoomId });
                } else if (state.selectedSliceId) {
                  dispatch({ type: "deleteSlice", sliceId: state.selectedSliceId });
                }
              }}
              onUndo={() => dispatch({ type: "undo" })}
              dispatch={dispatch}
            />
            <TimelineStrip
              state={state}
              dispatch={dispatch}
              media={media}
              peaks={peaks}
              musicPeaks={musicPeaks}
              fetchingMusic={fetchingMusic}
              onAddMusic={ambient ? (at) => void addAmbient(at) : undefined}
              filmstrip={frames.strip}
              framesPending={frames.pending}
              cameraSpans={cameraSpans}
              captionRange={captionRange}
              clicks={clickTimes}
            />
          </>
        )}
      </div>

      {/* Off screen rather than hidden: a `display: none` video is not
          guaranteed to decode, and the compositor draws from these elements.

          `crossOrigin` on every one of them. `prequel-media:` is a different
          origin from the renderer, and without this the element loads in
          no-CORS mode and is tainted whatever headers come back — which costs
          the audio entirely, because a tainted element routed through
          `createMediaElementSource` outputs silence rather than failing. The
          video elements are marked too: they are drawn to a canvas, and a
          tainted one poisons anything that later reads pixels back off it. */}
      <div className="pointer-events-none absolute -top-px size-px overflow-hidden opacity-0">
        {/* A screenshot's one frame, as an `<img>`. Its key is the same
            `screen:0` the loading gate waits for, so the reveal works exactly
            as it does for a recording — and `onError` settles it too, for the
            reason the videos below do: a file that will not decode must not
            hold the editor behind "Loading the recording…" for ever. */}
        {still && screenTrack && (
          <img
            key={mediaKey("screen", 0)}
            ref={setShot}
            src={screenTrack.url}
            crossOrigin="anonymous"
            alt=""
            onLoad={() => markDecoded(mediaKey("screen", 0))}
            onError={() => {
              console.error(`[editor] ${screenTrack.file} would not open`);
              markDecoded(mediaKey("screen", 0));
            }}
          />
        )}
        {session.media.map((track) =>
          // A still's screen track is the `<img>` above, never a `<video>`.
          // Registering a PNG with the playback loop would also put an element
          // it cannot seek on the clock.
          (track.kind === "screen" && !still) || track.kind === "camera" ? (
            <video
              key={mediaKey(track.kind, track.segment)}
              ref={media.register(mediaKey(track.kind, track.segment))}
              src={track.url}
              crossOrigin="anonymous"
              muted
              playsInline
              preload="auto"
              // The first frame having decoded, which is not the same as the
              // track being on screen: `media.visible` says a track *covers*
              // this moment, and it says so before there are any pixels to
              // draw. Compositing then paints a background with nothing on it,
              // which is the flash this reports away.
              onLoadedData={() => markDecoded(mediaKey(track.kind, track.segment))}
              // Counted as decoded on failure too, for the reason the matte
              // below is: `ready` waits for every video track, and a track
              // that will not open never sends `loadeddata`. Without this the
              // editor sits on "Loading the recording…" for ever — the
              // timeline, the panel and the export all work, and the one thing
              // the user came for never appears, with nothing anywhere to say
              // why. Revealing a composition with a track missing from it is
              // the lesser fault, and the warning names which one.
              onError={(event) => {
                const failure = event.currentTarget.error;
                console.error(
                  `[editor] ${track.file} would not open:`,
                  failure ? `${failure.code}: ${failure.message}` : "no reason given",
                );
                markDecoded(mediaKey(track.kind, track.segment));
              }}
            />
          ) : (
            <audio
              key={mediaKey(track.kind, track.segment)}
              ref={media.register(mediaKey(track.kind, track.segment))}
              src={track.url}
              crossOrigin="anonymous"
              preload="auto"
            />
          ),
        )}
        {/* The music row's files, one element per file.

            Per file and not per bed: two beds cut from one song are two spans
            driving the same element, and a second element on the same file
            would be a second decoder playing the same thing a frame apart.

            Only the files some bed actually names. A song that was imported
            and then swapped out stays in `musicFiles` so the picker can offer
            it again, and keeping a decoder open for it would be a megabyte of
            audio held for a list entry.

            Nothing for a file still being fetched. An element pointed at a
            file that is not there yet fails to load and stays failed — React
            keeps it across the render that would fix it, because neither its
            key nor its `src` has changed — so the bed would be silent for the
            rest of the session. Mounted when the song lands instead.

            `crossOrigin` for the reason every element here carries it: without
            it the element is tainted whatever headers come back, and a tainted
            element routed through `createMediaElementSource` outputs silence
            rather than failing. */}
        {[...new Set(state.project.music.map((bed) => bed.file))]
          .filter((file) => !fetchingMusic.has(file))
          .map((file) => (
            <audio
              key={file}
              ref={media.registerMusic(file)}
              src={mediaUrl(recordingName(session.dir), file)}
              crossOrigin="anonymous"
              preload="auto"
              onError={(event) => {
                const failure = event.currentTarget.error;
                console.error(
                  `[editor] ${file} would not open:`,
                  failure ? `${String(failure.code)}: ${failure.message}` : "no reason given",
                );
              }}
            />
          ))}
        {mattes.map((track) => (
          <video
            key={matteKey(track.segment)}
            ref={media.register(matteKey(track.segment))}
            src={track.matteUrl}
            crossOrigin="anonymous"
            muted
            playsInline
            preload="auto"
            onLoadedData={() => markDecoded(matteKey(track.segment))}
            // Counted as decoded on failure as well: a sidecar that will not
            // open must not hold the whole editor behind the loading screen.
            // The camera then draws whole, which is what the preview does for
            // any matte that is not there.
            onError={() => markDecoded(matteKey(track.segment))}
          />
        ))}
      </div>

      {/* Unmounted when closed rather than hidden. Its preview is a playing
          `<video>` of the finished export, and one left decoding behind a
          dismissed dialog is a whole media element's worth of work spent on
          something nobody can see. */}
      {upgradeOpen && (
        <UpgradeDialog
          entitlement={entitlement}
          onUpgrade={() => void window.prequel.licence.upgrade()}
          onSignIn={() => void window.prequel.auth.signIn()}
          onClose={() => setUpgradeOpen(false)}
        />
      )}

      {/* Unmounted when closed, like the two below it: what was typed into a
          dismissed report is not something to keep and offer back later. */}
      {feedbackOpen && <FeedbackDialog onClose={() => setFeedbackOpen(false)} />}

      {exportOpen && (
        <ExportDialog
          state={exportState}
          output={state.project.output}
          still={still}
          poster={poster}
          transcript={shareTranscript}
          onChange={(output) => dispatch({ type: "setOutput", output })}
          onClose={() => {
            setExportOpen(false);
            // A render still going keeps its progress, so pressing Export again
            // reopens onto it rather than onto a fresh set of options. A
            // finished one has been seen — closing is the acknowledgement, and
            // without this the next open would still be showing the last file.
            if (!exportState.running) exportState.dismiss();
          }}
        />
      )}
    </Shell>
  );
}

function Shell({
  name,
  still,
  onBack,
  onRename,
  trailing,
  actions,
  children,
}: {
  name: string;
  /** Which pane of the library this came out of, in the words the library uses. */
  still: boolean;
  onBack: () => void;
  /** Renames the recording. The name is the one thing on this bar that is also an edit. */
  onRename: (name: string) => void;
  /** Sits inside the breadcrumb group, at its end. */
  trailing?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [renaming, setRenaming] = useState(false);

  return (
    // `min-h-0 flex-1` rather than `h-full`: this is a flex child of `#root`,
    // and a flex item that cannot shrink below its content pushes the bottom of
    // the window out of view instead of letting the middle give way.
    <div className="editor-theme relative flex min-h-0 flex-1 flex-col overflow-hidden bg-editor-glass text-editor-fg">
      {/* No surface of its own. It was a nearly-solid band, matching the
          transport at the other end so the two read as the frame around the
          work — and that stopped being the arrangement when the panels inside
          lifted off the board. A solid bar above a window of floating things is
          the one thing left that is still a wall.

          So the bar is the shell showing through, and what sits on it is three
          groups on the same material everything else here floats on. Dragging
          it still moves the window; each group opts back out.

          The groups are also what let the breadcrumb keep `--editor-muted`.
          That tone was chosen against an opaque surface and at the shell's own
          frost it had the wallpaper coming up through it — which was the whole
          argument for the solid bar, and is answered by giving the text a
          surface of its own rather than giving the window one. */}
      {/* `pl-20` is the room macOS's own traffic lights need, at the inset
          `hiddenInset` puts them at. Room and nothing else — they had a plate
          of their own for a while, matching the groups beside them, and it was
          never quite right: their position is the system's to choose and it
          moves with the title bar's height, so a plate sized to them here is a
          number that only holds until something changes it. Bare, they sit on
          the board like any other floating thing. */}
      <header
        className="drag absolute inset-x-0 top-0 z-40 flex items-center gap-2 pr-2 pl-20"
        style={{ height: TITLE_BAR }}
      >
        {/* Where this recording is and what can be done to it, as one object.
            The bin is in here rather than out with Export because it acts on
            the thing this group names — and at the far end of the bar it was a
            destructive button sitting beside the one everybody reaches for. */}
        {/* No surface. These are the window saying where you are, not controls
            waiting to be used, and a plate under them made the bar read as
            three objects competing with the picture below it. Each part lights
            up on hover, which is the only moment it is a control. */}
        <div className="flex min-w-0 items-center gap-1">
          {/* `no-drag`, or this moves the window instead of navigating — the
              one mistake this bar makes easy to make. */}
          <button
            type="button"
            onClick={onBack}
            // "Back to the library" rather than naming the pane, which the
            // word beside it does. The two panes are one destination as far as
            // this button is concerned: it navigates to the library and the
            // library decides which pane it opens on, so a tooltip promising
            // Screenshots would be promising something this does not control.
            title="Back to the library"
            // Not `--editor-muted`, for the reason the frame bar's readings are
            // not: that tone was chosen against an opaque bar, and with no
            // surface left under it the wallpaper comes up through it. A step
            // below the name beside it is enough to say which is which.
            className="no-drag flex flex-none items-center gap-1.5 rounded-full px-2 py-1 text-[13px] text-editor-fg/75 hover:bg-white/10 hover:text-editor-fg [&_svg]:size-3.5"
          >
            <FolderIcon />
            {/* The pane this came from, named as the library names it — see
                `SECTIONS` in `Library.tsx`. A screenshot sat under
                "Recordings", which is the one word in the breadcrumb a user
                reads to work out where they are. */}
            {still ? "Screenshots" : "Recordings"}
          </button>
          <span aria-hidden className="flex-none text-[13px] text-editor-fg/40">
            /
          </span>
          {/* The name, which is also where it is renamed — the library's pencil
              has no counterpart up here, and a recording open in the editor is
              exactly when somebody knows what to call it.

              `no-drag` on both halves. Without it a click lands on the title
              bar's drag region and moves the window instead of opening the
              field, and the field itself cannot be clicked into at all. */}
          {renaming ? (
            <RenameField
              name={name}
              onDone={(next) => {
                setRenaming(false);
                onRename(next);
              }}
              onCancel={() => setRenaming(false)}
              className="no-drag min-w-0 flex-1 rounded border border-editor-accent/60 bg-editor-panel px-1 py-0.5 text-[13px] font-medium outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => setRenaming(true)}
              title="Rename this recording"
              className="no-drag min-w-0 truncate rounded-full px-1 text-[13px] font-medium hover:bg-white/10"
            >
              {name}
            </button>
          )}
          {trailing}
        </div>

        {/* Everything after this is pushed to the far end. */}
        <span className="flex-1" />

        {actions}
      </header>
      {children}
    </div>
  );
}

/**
 * Keeps an automatic frame the size of the recording.
 *
 * The frame is stored as dimensions, not as a rule, because everything
 * downstream — the plan, the exporter, the preview — wants a number. This is
 * what turns the rule back into numbers, once, when the recording opens and
 * again if it is ever reopened at a different size.
 *
 * Revision 0 is the project as loaded, so filling the size in here does not
 * count as an edit and does not create a `project.json` for a recording nobody
 * has touched — `usePersistence` ignores it.
 */
function useAutoFrame(
  frame: Project["frame"],
  recorded: { width: number; height: number } | null,
  dispatch: Dispatch<EditorAction>,
) {
  useEffect(() => {
    if (frame.presetId !== AUTO_PRESET_ID || !recorded) return;

    const width = evenSize(recorded.width);
    const height = evenSize(recorded.height);
    // Guarded, or this dispatches on every render — the reducer returns a new
    // project each time and the effect would see a new frame object.
    if (frame.width === width && frame.height === height) return;

    dispatch({ type: "setFrame", frame: { width, height, presetId: AUTO_PRESET_ID } });
  }, [frame, recorded, dispatch]);
}

/**
 * Draws a pattern background again whenever it no longer matches the frame.
 *
 * The reason patterns exist. Every other background is a fixed number of
 * pixels scaled to cover the frame, so switching a recording from 16:9 to 9:16
 * stretches it; a pattern is a recipe, and the file it draws into is named
 * after the recipe, the catalogue version and the size — so "the frame
 * changed" and "this file is not the one we want" are the same statement, and
 * this is what acts on it.
 *
 * It runs on open as well as on a change, which is what picks up a palette the
 * API has since recoloured and a recording copied from a machine that never
 * drew the file at all.
 *
 * Nothing stops drawing if it fails: the project keeps naming the old file,
 * which is still there and still a mat, and the compositor scales it the way
 * it scales every other picture. A wrong-sized grid is a worse background; a
 * missing one is a black frame.
 */
function usePatternRedraw(
  dir: string,
  project: Project,
  catalogue: WallpaperCatalogue,
  dispatch: Dispatch<EditorAction>,
) {
  const frame = project.frame;

  const stale = useMemo(() => {
    const wanted: { was: string; spec: WallpaperSpec }[] = [];

    const check = (background: Background | undefined) => {
      if (background?.kind !== "image" || background.source !== "pattern") return;
      if (wallpaperFile(background.pattern, frame, catalogue.version) === background.path) return;
      wanted.push({ was: background.path, spec: background.pattern });
    };

    check(project.defaults.background.background);
    for (const track of project.tracks) {
      for (const slice of track.slices) check(slice.overrides.background?.background);
    }

    return wanted;
  }, [project, frame, catalogue.version]);

  // What the effect below actually turns on. `stale` is a new array on every
  // edit — a dragged slider rebuilds the project — and re-running a 4K
  // rasterise on each one would make the window stutter for as long as a
  // redraw was outstanding.
  const key = stale.map((entry) => `${entry.was}`).join("|");

  useEffect(() => {
    if (stale.length === 0 || frame.width < 2 || frame.height < 2) return;

    let cancelled = false;

    void (async () => {
      for (const entry of stale) {
        const file = await ensureWallpaper(dir, entry.spec, frame, catalogue);
        if (cancelled || !file) continue;
        dispatch({ type: "patternRedrawn", was: entry.was, path: file });
      }
    })();

    return () => {
      cancelled = true;
    };
    // `stale` is read inside and deliberately not listed — see `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, dir, frame.width, frame.height, catalogue, dispatch]);
}

/**
 * What happened in the recording, in the form the automatic pass reads.
 *
 * Shared by the first cut and the wand, so the two can never disagree about
 * what counts as a moment.
 */

/**
 * Makes the first cut, once — and runs it again, scoped, when a take lands.
 *
 * On a project nobody has touched: revision 0, and no zooms of its own. Both
 * conditions matter — the first stops it running again on every reopen, and
 * the second means a recording whose zooms were all deleted stays that way
 * rather than growing them back, which would be the app arguing.
 *
 * A take Add Recording just merged in is different: `session.focusSliceId`
 * names it, and it is by construction footage with no zoom of its own yet —
 * nothing could have covered a span that did not exist a moment ago. Without
 * this, only the very first take of a project ever got the automatic pass, and
 * every one added afterwards sat there unzoomed until somebody noticed and
 * pressed the wand button by hand. Run through `augmentZooms` rather than
 * `autoZooms`, and scoped to the new slice's span rather than the whole
 * recording — the whole-recording pass is the wand button, and re-running it
 * here on every merge would grow back a zoom somebody deliberately deleted
 * from the *older* footage.
 *
 * Everything it adds is an ordinary zoom, so disagreeing with it is dragging or
 * deleting, not undoing something opaque.
 */
function useFirstCut(
  session: EditorSession | null,
  state: EditorState,
  dispatch: Dispatch<EditorAction>,
) {
  const made = useRef(false);

  useEffect(() => {
    if (!session || made.current) return;
    // Marked up front rather than beside each dispatch below: both branches
    // this effect can take are "once per mount", and the mount is what a merge
    // remounts — see `EditorRoute`'s `key` bump on `editorReload`.
    made.current = true;

    if (session.focusSliceId) {
      const added = session.project.tracks[0]?.slices.find(
        (slice) => slice.id === session.focusSliceId,
      );
      if (!added) return;

      // Source time, the same clock `moment.at` is on — a slice's `source` and
      // a manifest sample were shifted onto it by the same merge.
      const moments = momentsOf(session.manifest).filter(
        (moment) => moment.at >= added.source.start && moment.at < added.source.end,
      );
      if (moments.length === 0) return;

      const zooms = augmentZooms(session.project.zooms, moments, {
        duration: added.source.end,
        hasCursor: session.cursor !== null,
      });
      if (zooms.length > session.project.zooms.length) dispatch({ type: "setZooms", zooms });
      return;
    }

    // Asked of the project as it was loaded, never of the reducer's copy. The
    // two are the same now that the reducer is seeded from the session, and
    // this is deliberately not relying on that: a guard on `state` was what
    // made this run against a placeholder, and the project on disk is the thing
    // the question is actually about.
    if (state.revision !== 0 || session.project.zooms.length > 0) return;

    const moments = momentsOf(session.manifest);
    if (moments.length === 0) return;

    const zooms = autoZooms(moments, {
      duration: session.manifest.duration,
      hasCursor: session.cursor !== null,
    });
    if (zooms.length > 0) dispatch({ type: "setZooms", zooms });
  }, [session, state.revision, dispatch]);
}

/**
 * Writes the project after editing pauses.
 *
 * Debounced because dragging a slider is a 60 Hz stream of changes, and a write
 * per frame would be hard on the disk for no benefit. Flushed on the way out so
 * leaving cannot lose the last edit — `beforeunload` is synchronous, which is
 * exactly what is needed when the window is closing.
 */
function usePersistence(
  session: EditorSession | null,
  project: unknown,
  revision: number,
  /** See `superseded` in `Editor`: true once main's copy is ahead of this one. */
  superseded: RefObject<boolean>,
) {
  const latest = useRef({ session, project, revision });
  latest.current = { session, project, revision };

  useEffect(() => {
    // Revision 0 is the project as loaded. Saving it would create a
    // `project.json` for a recording nobody has edited.
    if (!session || revision === 0 || superseded.current) return;

    const timer = setTimeout(() => {
      void window.prequel.editor.saveProject(session.dir, project as never);
    }, SAVE_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [session, project, revision]);

  // Mounted once, deliberately: the cleanup *is* the unmount flush, and a
  // dependency here would make it run on every edit and undo the debounce
  // above. Everything it needs is read off the ref.
  useEffect(() => {
    const flush = () => {
      const { session: current, project: pending, revision: at } = latest.current;
      if (current && at > 0 && !superseded.current) {
        void window.prequel.editor.saveProject(current.dir, pending as never);
      }
    };

    window.addEventListener("beforeunload", flush);

    return () => {
      window.removeEventListener("beforeunload", flush);
      // Going back to the grid is not an unload, so `beforeunload` never fires
      // — and the debounce above cancels its own pending write on the way out.
      // Without this the last edit before the click is simply gone, which is
      // the kind of loss nobody notices until they reopen the recording.
      flush();
    };
  }, []);
}

/**
 * Pushes the resolved audio settings into the live graph.
 *
 * Keyed to the slice under the playhead, not the selected one. Following the
 * selection meant the mix answered a question nobody was asking: what is being
 * *edited*, rather than what is being *heard*. Two ways that showed:
 *
 * Selecting a zoom clears the clip selection — the inspector shows one thing at
 * a time — so the mix fell back to the project defaults, and a clip whose audio
 * had been muted played at full volume for the whole of the zoom preview. The
 * mute was still saved and still exported; only the thing you were listening to
 * ignored it.
 *
 * And during ordinary playback across a cut, the mix stayed on whichever clip
 * happened to be selected rather than the one making the sound.
 *
 * Nothing is lost by the change: a fader is dragged while paused, where there is
 * no audio either way, and once playing the clip you can hear is the one the
 * playhead is in. The gains are ramped in `AudioMixer.set`, so a change at a
 * boundary slides rather than clicks.
 */
function useAudioMix(
  media: ReturnType<typeof useEditorPlayback>,
  state: ReturnType<typeof initialState>,
  session: EditorSession | null,
) {
  const { audio } = settingsOf(state.project, media.sliceId);

  // The four values rather than the object they came out of: `settingsOf`
  // resolves a fresh one every render, so depending on it would push the whole
  // mix into the graph on every frame of every drag.
  useEffect(() => {
    if (!session) return;

    media.setGain("microphone", { volume: audio.micVolume, muted: audio.micMuted });
    media.setGain("system_audio", { volume: audio.systemVolume, muted: audio.systemMuted });
    // The sounds' volume is a bus gain like the tracks', and for the same
    // reason: a fader dragged while a press is already armed has to be heard,
    // and the bus is the one thing a slider can still reach by then. Which
    // keyboard plays is decided per cue instead — see `useSoundBanks`.
    media.setGain("keys", {
      volume: audio.keySoundVolume,
      muted: keySoundId(audio.keySound) === SOUND_OFF,
    });
    media.setGain("clicks", {
      volume: audio.clickSoundVolume,
      muted: clickSoundId(audio.clickSound) === SOUND_OFF,
    });
  }, [
    media,
    session,
    audio.micVolume,
    audio.micMuted,
    audio.systemVolume,
    audio.systemMuted,
    audio.keySound,
    audio.keySoundVolume,
    audio.clickSound,
    audio.clickSoundVolume,
  ]);
}

/**
 * Keeps the mixer holding a bank for every keyboard and mouse the edit names.
 *
 * The project's defaults and every clip's overrides can each name a profile,
 * so the set is collected across all of them rather than read off the clip
 * under the playhead — a cue is armed up to 400 ms ahead, in a clip that may
 * use a different keyboard. Banks are asked of main once each and kept for
 * the editor's life; switching back to a keyboard already heard is free.
 *
 * The resolver handed to the loop reads `settingsOf` for the cue's clip, so
 * changing a clip's keyboard takes effect on the next press without anything
 * being re-planned.
 */
function useSoundBanks(media: ReturnType<typeof useEditorPlayback>, project: Project) {
  const loaded = useRef(new Set<string>());

  const wanted = useMemo(() => {
    const ids = new Set<string>();
    const add = (audio: { keySound?: string; clickSound?: string } | undefined) => {
      if (!audio) return;
      if (audio.keySound !== undefined) ids.add(keySoundId(audio.keySound));
      if (audio.clickSound !== undefined) ids.add(clickSoundId(audio.clickSound));
    };
    add(project.defaults.audio);
    for (const slice of slicesOf(project)) add(slice.overrides.audio);
    ids.delete(SOUND_OFF);
    // A stable key, so the effect below runs when the set changes and not
    // when the project object does.
    return [...ids].sort().join(",");
  }, [project]);

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;

    for (const profile of wanted.split(",")) {
      if (loaded.current.has(profile)) continue;
      loaded.current.add(profile);

      void window.prequel.editor.soundBank(profile).then((result) => {
        if (cancelled) return;
        if (result.ok) {
          media.setSoundBank(profile, result.value);
        } else {
          // Forgotten so a later render asks again; a bank that failed once
          // — the addon still loading — is not a bank that always will.
          loaded.current.delete(profile);
          console.warn(`[editor] could not load the sound bank ${profile}:`, result.message);
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [media, wanted]);

  useEffect(() => {
    media.setSoundChoice((sliceId) => {
      const { audio } = settingsOf(project, sliceId);
      const keys = keySoundId(audio.keySound);
      const clicks = clickSoundId(audio.clickSound);
      return {
        keys: keys === SOUND_OFF ? null : keys,
        clicks: clicks === SOUND_OFF ? null : clicks,
      };
    });
  }, [media, project]);
}

/**
 * Loads every image the plan will ask for.
 *
 * Backgrounds *and* the pointer, keyed by the path the plan names them by. Not
 * just the project default background either: a clip can override its own, and
 * loading only the default would leave that clip drawing a flat placeholder for
 * the whole of its span.
 *
 * The pointer belongs here for the same reason. The canvas skips an image it
 * was never given rather than drawing a black square, which is right — but it
 * means an omission shows up as something quietly missing from the picture and
 * nowhere else. That is exactly how the pointer came to be absent from both the
 * preview and the export while every other part of it worked.
 *
 * A failed load is retried, because this effect is keyed on the *set* of paths
 * and choosing the same background again does not change it. Without the retry
 * one failure was permanent for the life of the editor: main would fetch the
 * bytes correctly on the next attempt and the picture would still never appear,
 * which is how a single bad download turned into a dozen backgrounds that
 * "do not get set".
 */
/** Every frame's artwork, by the path a plan names it with. */
const FRAME_ART = CAMERA_FRAME_FILES.map((file) => libraryRef("frames", file));

function useEditorImages(
  session: EditorSession | null,
  project: ReturnType<typeof newProject>,
  /** The same list `ready` waits on, or the two would disagree about the wait. */
  cursors: readonly string[],
  setImages: (update: (images: Images) => Images) => void,
  /** Called once a path has finished trying, whether or not it arrived. */
  onSettled: (path: string) => void,
) {
  // Joined so the effect re-runs when the set changes rather than on every
  // edit — a project object is new on each keystroke.
  // The frame artwork beside what the composition names.
  //
  // Every frame, not only the one that is on: which plate is drawn is a
  // setting that changes on a click, and loading one then would mean the
  // camera lost its frame for as long as the picture took to arrive — the same
  // reason every pointer image is collected. They come off the shelf, so this
  // is a local read whatever the project names.
  //
  // Here rather than in `imagePaths`, which is also what the reveal waits on.
  // A frame is a decoration: holding "Loading the recording…" up while three
  // megabytes of paper decode — or worse, through a retry ladder because the
  // shelf was never seeded — would let a camera frame delay the whole editor,
  // which nothing about it earns.
  const paths = [...imagePaths(project, cursors), ...FRAME_ART].join("\u0000");

  useEffect(() => {
    if (!session || !paths) return;

    let cancelled = false;
    const loaded: Images = new Map();
    const timers: ReturnType<typeof setTimeout>[] = [];
    const wanted = paths.split("\u0000");

    const load = (path: string, attempt: number) => {
      const image = new Image();
      // Before `src`, or the request is already in flight without it. The same
      // reason the media elements carry it: `prequel-media:` is a different
      // origin, and an image fetched without CORS is tainted. Canvas 2D merely
      // taints the canvas back; WebGL *throws* on `texImage2D`, and the throw
      // takes the whole frame down with it — a blank preview, from a missing
      // attribute on a background nobody was looking at.
      image.crossOrigin = "anonymous";
      // The query is a cache-buster and nothing more: `resolveMediaPath` reads
      // only the pathname, so it never reaches the file lookup. Without it a
      // retry can be answered from Chromium's cache with the same failure.
      const url = mediaUrl(recordingName(session.dir), path);
      image.src = attempt === 0 ? url : `${url}?retry=${attempt}`;

      image.onload = () => {
        if (cancelled) return;
        loaded.set(path, image);
        // A fresh Map each time, because the canvas reads it by identity — but
        // merged into what is already there rather than replacing it. The
        // caption bitmaps live in the same map and are put there by
        // `useCaptionImages`, so replacing it wholesale drops every caption the
        // moment a background or a pointer image finishes loading.
        setImages((images) => {
          const next = new Map(images);
          for (const [file, picture] of loaded) next.set(file, picture);
          return next;
        });
        onSettled(path);
      };

      image.onerror = () => {
        if (cancelled) return;
        if (attempt >= RETRY_DELAYS.length) {
          console.warn(`[editor] could not load ${path}`);
          // Settled, not loaded: the picture is missing from the composition
          // either way, and the preview has to reveal without it rather than
          // wait for a file the ladder has just proved is not coming.
          onSettled(path);
          return;
        }
        timers.push(setTimeout(() => load(path, attempt + 1), RETRY_DELAYS[attempt]!));
      };
    };

    for (const path of wanted) load(path, 0);

    return () => {
      cancelled = true;
      for (const timer of timers) clearTimeout(timer);
    };
  }, [session, paths, setImages, onSettled]);
}

/**
 * How long to wait before each retry of a failed image load.
 *
 * Long enough at the end to cover a background still being downloaded on a slow
 * connection, and bounded so a genuinely missing file settles rather than
 * retrying for ever.
 */
const RETRY_DELAYS = [300, 900, 2500, 6000] as const;

/** Every distinct image path the plan can name, across defaults and clips. */
function imagePaths(project: ReturnType<typeof newProject>, cursors: readonly string[]): string[] {
  // Every pointer image, because which one is drawn is a setting that can change
  // without the recording changing — and the hand is not a setting at all — and
  // they are tiny.
  const paths = new Set<string>(cursors);

  const add = (background: { kind: string; path?: string } | undefined) => {
    if (background?.kind === "image" && background.path) paths.add(background.path);
  };

  add(project.defaults.background.background);
  for (const track of project.tracks) {
    for (const slice of track.slices) add(slice.overrides.background?.background);
  }

  // The watermark, from the defaults and from every clip that sets its own. A
  // path collected here is a path `useEditorImages` loads — one left out is a
  // logo the preview simply never draws, with nothing to say why.
  const mark = (file: string | null | undefined) => {
    if (file) paths.add(file);
  };
  mark(project.defaults.watermark.watermark);
  for (const track of project.tracks) {
    for (const slice of track.slices) mark(slice.overrides.watermark?.watermark);
  }

  // Every frame's artwork, not only the one that is on. Which plate is drawn
  // is a setting that changes on a click, and loading one then would mean the
  // camera lost its frame for as long as the picture took to arrive — the same
  // reason every pointer image is collected above. They come off the shelf,
  // so this is a local read whatever the project names.
  for (const file of CAMERA_FRAME_FILES) paths.add(libraryRef("frames", file));

  return [...paths];
}

/**
 * The panel behind each thing the preview can be clicked on.
 *
 * A table rather than a conditional, so adding something to the composition
 * that can be clicked is a line here and a compile error until it is.
 */
const PANEL_FOR: Record<Picked, CategoryId> = {
  camera: "camera",
  screen: "recording",
  watermark: "watermark",
  captions: "captions",
};

/** The shortcuts worth having before there is a menu bar. */
function useShortcuts(
  media: ReturnType<typeof useEditorPlayback>,
  dispatch: Dispatch<EditorAction>,
  state: EditorState,
  /** Whether this is a screenshot, which has no clock for most of these. */
  still: boolean,
  onAddRecording: () => void,
  /** A text has just been added, so the playhead can go and meet it. */
  onAddedText: () => void,
) {
  // Read through a ref so the listener is bound once rather than rebound on
  // every edit — the selection and tool change constantly.
  const latest = useRef(state);
  latest.current = state;
  // Through a ref for the same reason, and it matters more here: this closure
  // holds the project it saves, so a stale one would write an edit from several
  // keystrokes ago over the current one.
  const addRecording = useRef(onAddRecording);
  addRecording.current = onAddRecording;
  const addedText = useRef(onAddedText);
  addedText.current = onAddedText;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Never while typing in a field, or a space would toggle playback instead
      // of being a space, and D would change tool mid-word.
      // `TEXTAREA` too: the text panel types into one, and without it a
      // space toggled playback mid-sentence and T added a second title.
      const target = event.target as HTMLElement | null;
      if (
        target?.tagName === "INPUT" ||
        target?.tagName === "SELECT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable
      ) {
        return;
      }
      // Escape, before the chord guard: it has no modifier to be confused with
      // and it is the way out of three states at once. The tool first and the
      // selection second, because one press should undo one of them — somebody
      // holding the arrow tool who presses Escape wants the pointer back, not
      // to lose the ring they had before they picked it up.
      //
      // The blade is in the same clause as the drawing tools and not a branch
      // of its own: Escape means "put down whatever is in my hand", and which
      // hand it was in depends only on which surface is open.
      if (event.key === "Escape") {
        const { tool, timelineTool, selectedAnnotationId } = latest.current;
        if (tool !== null) dispatch({ type: "pickTool", tool: null });
        else if (timelineTool !== "select") {
          dispatch({ type: "pickTimelineTool", tool: "select" });
        } else if (selectedAnnotationId !== null) {
          dispatch({ type: "selectAnnotation", annotationId: null });
        }
        return;
      }

      // Before the guard below, which exists to keep single-key shortcuts from
      // firing on system chords — and ⌘Z is exactly such a chord.
      if ((event.metaKey || event.ctrlKey) && event.code === "KeyZ" && !event.shiftKey) {
        event.preventDefault();
        dispatch({ type: "undo" });
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;

      // A screenshot's own keys, which are the toolbar's.
      //
      // Their own branch rather than more cases below, because the two sets
      // barely overlap: R records more footage on a take and draws a box on a
      // still, and a switch holding both would be one `still &&` per case for
      // a row of keys that only exists on one of them. The letters are the
      // ones every drawing tool has used for twenty years — V, A, L, R, O, P —
      // which is the whole reason a shortcut is worth having here.
      if (still) {
        const shot = stillShortcut(event, latest.current);
        if (shot) {
          event.preventDefault();
          dispatch(shot);
          return;
        }
      }

      // Every shortcut below but T and Backspace is about a clock, and a
      // screenshot has none: Space would play one second of a still picture,
      // S would cut it, Z would push into it over a span nothing can scrub,
      // and R would add footage to something that is not footage. The
      // transport and the timeline are absent for the same reason, so these
      // would be the only way to reach any of them.
      if (still && event.code !== "KeyT" && event.code !== "Backspace" && event.code !== "Delete") {
        return;
      }

      switch (event.code) {
        case "Space":
          event.preventDefault();
          media.onInteract();
          media.playback.toggle();
          return;

        // The two timeline tools, on the keys every editor has used for them:
        // V for the pointer, C for the blade. The same V the screenshot's
        // toolbar uses for its pointer, deliberately — the two surfaces are
        // never open together, and one key for "stop holding the thing" is one
        // less to remember.
        //
        // C puts the blade down again as well as picking it up, which is what
        // the button does: a key that only ever goes one way leaves Escape or V
        // as the only exit from a mode a single keystroke entered.
        case "KeyV":
          event.preventDefault();
          dispatch({ type: "pickTimelineTool", tool: "select" });
          return;

        case "KeyC":
          event.preventDefault();
          dispatch({
            type: "pickTimelineTool",
            tool: latest.current.timelineTool === "slice" ? "select" : "slice",
          });
          return;

        // Cuts where the playhead is, wherever the blade happens to be aimed —
        // the cut you make while watching, rather than the one you aim at a bar.
        case "KeyS":
          event.preventDefault();
          dispatch({ type: "split", at: media.playback.position() });
          return;

        // Adds a zoom where the playhead is, for the same reason S cuts there.
        case "KeyZ":
          event.preventDefault();
          dispatch({ type: "addZoomNear", at: media.playback.position() });
          return;

        // Adds a text where the playhead is, for the same reason Z adds a zoom.
        // The playhead then moves to the end of its entrance — see the effect
        // beside `previewText`.
        //
        // On a still the playhead never moves, so the moment is the one the
        // picture is drawn at rather than wherever the clock happens to sit.
        case "KeyT":
          event.preventDefault();
          dispatch({
            type: "addTextNear",
            at: still ? STILL_AT : media.playback.position(),
            still,
          });
          addedText.current();
          return;

        // Records more into this project. Beside Z and T because it is the third
        // thing the transport's pill adds, even though this one leaves the editor
        // to do it.
        case "KeyR":
          event.preventDefault();
          addRecording.current();
          return;

        case "Backspace":
        case "Delete": {
          // Whichever of the five is selected — they are mutually exclusive,
          // so there is never a question of which one Backspace means.
          const {
            selectedSliceId,
            selectedZoomId,
            selectedTextId,
            selectedMusicId,
            selectedAnnotationId,
          } = latest.current;
          if (selectedAnnotationId) {
            event.preventDefault();
            dispatch({ type: "deleteAnnotation", annotationId: selectedAnnotationId });
            return;
          }
          if (selectedMusicId) {
            event.preventDefault();
            dispatch({ type: "deleteMusic", musicId: selectedMusicId });
            return;
          }
          if (selectedTextId) {
            event.preventDefault();
            dispatch({ type: "deleteText", textId: selectedTextId });
            return;
          }
          if (selectedZoomId) {
            event.preventDefault();
            dispatch({ type: "deleteZoom", zoomId: selectedZoomId });
            return;
          }
          if (!selectedSliceId) return;
          event.preventDefault();
          dispatch({ type: "deleteSlice", sliceId: selectedSliceId });
          return;
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [media, dispatch, still]);
}

/**
 * The first take's dimensions for one kind, or null.
 *
 * The first take's because these shape the inspector's stock controls and the
 * automatic output frame — decisions about the recording, made once. The picture
 * is laid out per slice from the segment that slice plays, which is what lets a
 * second take at a different resolution compose correctly.
 */
function sizeOf(
  media: readonly TrackMedia[],
  kind: TrackKind,
): { width: number; height: number } | null {
  const track = media.find((candidate) => candidate.kind === kind && candidate.segment === 0);
  return track?.width && track.height ? { width: track.width, height: track.height } : null;
}
