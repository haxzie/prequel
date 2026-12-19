/**
 * The edit: what was kept, and how it should look and sound.
 *
 * Also a file format — this is what `project.json` holds — so it carries a
 * version and is sanitised on the way in, the same discipline `session.json`
 * and the preferences file already follow.
 *
 * Deliberately free of any `electron` or Node import: main persists it, the
 * renderer edits it, and the exporter is handed what it resolves to.
 */
import type { Annotation } from "./annotations.js";
import type { CameraFrameId } from "./camera-frames.js";
import { sanitiseAnnotations } from "./annotations.js";
import type { ExportFormat } from "./contract.js";
import { filterId } from "./filters.js";
import type { KeyPosition } from "./keystrokes.js";
import { libraryRef } from "./library.js";
import { placement } from "./layout.js";
import type { MediaTime, SourceInfo } from "./manifest.js";
import {
  MAX_MUSIC_FADE,
  MAX_MUSIC_VOLUME,
  MIN_MUSIC_LENGTH,
  playableFile,
  type MusicFile,
  type MusicSlice,
} from "./music.js";
import { DEFAULT_PRESET_ID, evenSize } from "./presets.js";
import { textMotion, type TextMotionId } from "./text-motion.js";
import { isTranscriptWord, type TranscriptWord } from "./transcript.js";
import type { WallpaperSpec } from "./wallpapers.js";

export const PROJECT_VERSION = 1;

/**
 * The span a screenshot's one frame occupies on the session clock.
 *
 * A second, and the figure itself is arbitrary — nothing plays it and nothing
 * shows it. What matters is that it is not zero: a slice, a text overlay and a
 * framing zoom are all half-open ranges of source time, and every one of them
 * would be empty on a clock of no length. An empty slice is a project with no
 * clip in it, which is an editor with nothing to dress.
 *
 * Here rather than beside the capture that writes it, because three places need
 * it: `main/screenshot.ts` writes the manifest, the editor pins its playhead to
 * it, and the still export samples the plan at it.
 */
export const STILL_DURATION: Ns = 1_000_000_000;

/**
 * The moment on that clock a still is drawn at — the middle of it.
 *
 * Not zero. Several of a plan's spans are half-open ranges built to begin at
 * the start of the clip, so a frame sampled exactly on the boundary sits on
 * every one of those edges at once; the middle is unambiguously inside all of
 * them. The preview and the export both use this, so what is on screen is what
 * is written.
 */
export const STILL_AT: Ns = STILL_DURATION / 2;
export const PROJECT_FILE_NAME = "project.json";

/** Nanoseconds, matching the manifest's `MediaTime`. */
export type Ns = MediaTime;

// ── Settings ────────────────────────────────────────────────────────────────
//
// Every setting is a flat leaf. That is not a style choice: "is this
// overridden?" is answered by `key in overrides.section`, and a nested group
// would make that mean "something in this group is overridden" — so the reset
// button next to one control would silently clear its neighbours too.
//
// Geometry is stored as a fraction of the frame's shorter edge, never in
// pixels, so switching a 16:9 frame to 9:16 does not turn 40px of padding into
// a hairline.

/**
 * A named arrangement of the two pictures.
 *
 * This is the shape of the composition, and it replaced a `contain`/`cover`
 * choice that could only ever say how the screen filled a frame it always had
 * to itself. The arrangements where the two pictures *share* the frame — beside
 * each other, stacked, the full height of it apiece — were unreachable, because
 * neither picture was an object with a box of its own.
 *
 * `over-full` and `over-padded` own only the screen and leave the camera free,
 * which is the bubble as it has always behaved. Everything else owns both
 * boxes, `over-column` included — it stands the camera in a portrait column
 * over the right end of a padded screen, so it is an `over-*` by what the
 * camera does to the screen and not by what it leaves free. `custom` owns
 * neither and reads them off the settings; it is where a resize lands.
 *
 * A `-left` suffix says which side the *camera* takes, and nothing else: the
 * pair is one arrangement reflected, drawn by the same arithmetic through
 * `mirror` rather than by a second set of rules that could come to disagree.
 */
export type LayoutPreset =
  | "over-full"
  | "over-padded"
  | "over-cutout"
  // The cutout with the recording turned a few degrees away from whichever
  // corner the person is standing in, so the two stop reading as a flat
  // picture with a sticker on it. A `-left` suffix says which side the camera
  // takes, as it does everywhere else; the lean follows it rather than being a
  // second thing to set, and `screenYawFor` is what writes it.
  | "over-cutout-lean"
  | "over-cutout-lean-left"
  | "over-column"
  | "over-column-left"
  | "beside"
  | "beside-left"
  // The same row with both pictures run to the full height of the frame: the
  // camera a portrait panel down one side, the recording filling everything
  // left of it and cropped to do so. `beside` fits the recording whole and
  // lets the frame show round it; this one fills, so the pair reads as one
  // object rather than as two pictures on a background — and because the
  // recording is then showing a strip of itself, the window walks through it
  // to keep the pointer on screen. See `tracksTheCursor`.
  | "beside-fill"
  | "beside-fill-left"
  | "stacked"
  | "screen-full"
  | "screen-padded"
  | "screen-inset"
  | "camera-full"
  | "camera-padded"
  | "camera-inset"
  | "custom";

/**
 * `wide` keeps the camera's own proportions and only rounds its corners,
 * `portrait` stands the same crop on end for a frame that is taller than it is
 * wide; every other shape is square.
 *
 * `blob` is the exception to everything below: its outline comes from the
 * recording rather than from a radius — the person matte fitted to a handful of
 * circles, melted together, so the shape follows somebody and opens around a
 * raised hand instead of cropping it. It still writes a radius, because a
 * recording made before the fitter existed has no outline to draw and falls back
 * to the circle that radius describes.
 *
 * Every other shape sets the corner radius and nothing else —
 * picking one writes `cameraWidth`, and the geometry reads that. Deriving the
 * width from the shape instead would mean a resized bubble snapped back to a
 * square the next time anyone touched the shape control.
 */
export type CameraShape = "circle" | "squircle" | "rounded" | "wide" | "portrait" | "blob";

/**
 * How the camera's own edge is treated.
 *
 * `glass` is the loupe's rim on the bubble: the band just inside the outline
 * refracts the picture, splits its colour and catches the key light, so the
 * edge reads as thick glass the person is behind rather than as a cut-out.
 *
 * A named option rather than a switch, because the edge is one question with
 * one answer — a second treatment is another value here and not another toggle
 * that has to be made to disagree with this one.
 */
export type CameraEdge = "none" | "glass";

/**
 * The corner radius each shape stands for, as a fraction of the bubble's
 * shorter edge.
 *
 * Only ever *written* — by the shape control, and by the migration that fills
 * `cameraCornerRadius` in for a project saved before it existed. Nothing reads
 * it to draw with: the geometry reads `cameraCornerRadius` and only that, or
 * the shape would be a second answer to how round the bubble is and a
 * hand-dragged radius would snap back to its shape's whenever the two were
 * asked at once.
 *
 * A half is the degenerate rounded rect that is a circle, so `circle` needs no
 * special case. `wide` and `portrait` are modest because the point of both is
 * the whole picture — a heavy round starts eating the corners of what the shape
 * was chosen to show.
 */
/**
 * What a labelled pointer is called when nobody has said.
 *
 * Written by the picker when one of those styles is chosen with the name
 * empty, not stored as the leaf's default: the leaf is empty on every
 * recording and an empty one deliberately draws no tag, so a default here
 * would put a label beside every plain pointer in the app.
 *
 * "You" because that is what the tag is for — a recording is somebody showing
 * their own screen, and the pointer with a name on it is theirs.
 */
export const DEFAULT_CURSOR_NAME = "You";

export const SHAPE_RADIUS: Record<CameraShape, number> = {
  circle: 0.5,
  squircle: 0.5,
  rounded: 0.18,
  wide: 0.12,
  portrait: 0.12,
  // Halfway, which for this shape is not a corner radius at all: it is where
  // the Roundness control starts, and half is the useful middle of it — a
  // gentle egg at the top, lobed at the bottom, and no reason to open at either
  // extreme. See `BLOB_GAIN` in `shared/layout.ts`.
  //
  // It is still read as a corner radius on a recording with no fitted outline,
  // where the shape falls back to a bubble. That only happens to a saved look
  // carried onto an older recording — the shape cannot be picked on one — and a
  // rounded bubble is a better answer there than a circle pretending nothing is
  // missing.
  blob: 0.25,
};

/**
 * What a screenshot's focus area is drawn as, or nothing.
 *
 * Its own type rather than an inline union, for the reason `CameraShape` is
 * one: three places name it — the setting, the plan builder and the picker —
 * and a fourth value added in one of them should not compile in the other two.
 */
export type FocusMode = "none" | "loupe" | "lens";

export interface LayoutSettings {
  preset: LayoutPreset;
  /**
   * The screen box's *centre*, as a fraction of the frame, and its size as a
   * fraction of the shorter edge. Read only under `custom`; every other preset
   * works the box out from the frame, so these hold the last dragged shape
   * without fighting it.
   *
   * The shorter edge for both edges of the box rather than width for one and
   * height for the other, so the box keeps its shape through a 16:9 -> 9:16
   * switch instead of being squashed into the new frame.
   */
  screenX: number;
  screenY: number;
  screenWidth: number;
  screenHeight: number;
  screenOffsetX: number;
  screenOffsetY: number;
  /**
   * How far into the recording's own picture to crop.
   *
   * 1 shows all of it; above that tightens in on the middle, which with
   * `screenOffsetX/Y` is how a region of the take is chosen. The exact twin of
   * `cameraZoom`, down to the arithmetic in `place` — it crops the source
   * rather than resizing the box, which is `screenWidth`/`screenHeight`.
   *
   * Deliberately not a slider, and that is the whole of why it is named a crop:
   * the static screen *zoom* was taken out because how far into the recording
   * to push is what a zoom moment answers, and two controls for one question
   * are two ways for the preview and the timeline to disagree. See `NO_ZOOM` in
   * `shared/layout.ts`. This is written only by the crop tool, which is a
   * statement about which pixels of the take are in play at all, and a zoom
   * moment pushes into whatever it leaves.
   */
  screenCrop: number;
  /**
   * What is being drawn attention to, or nothing.
   *
   * A screenshot's own, and there is no static equivalent on a recording for
   * the reason there is no static zoom: a recording says "look here" on the
   * timeline, where the moment it says it is half the statement. A still has
   * one moment, so the whole statement is in the picture.
   *
   * `loupe` lays a glass over the area and magnifies what is under it, leaving
   * the rest of the shot readable. `lens` leaves the picture alone and softens
   * and darkens everything that is not the area — the same depth of field and
   * vignette a zoom carries. They are two answers to one question, which is why
   * they are one control and not two.
   */
  focusMode: FocusMode;
  /** The middle of the area, as fractions of the frame. */
  focusX: number;
  focusY: number;
  /**
   * How wide the area is, as a fraction of the frame's shorter edge.
   *
   * One number for both treatments, because it is one thing: how much of the
   * picture is being pointed at. The glass is that wide across, and the sharp
   * patch inside a lens is that wide across.
   */
  focusSize: number;
  /** How far into the glass the loupe looks. 1 is the picture at its own size. */
  focusMagnify: number;
  /** How soft everything outside a lens's area goes, 0 to 1. */
  focusBlur: number;
  /** How hard a lens darkens the frame's edges, 0 to 1. */
  focusVignette: number;
  /**
   * How far the screen picture leans, in degrees, about each axis.
   *
   * The same pair a zoom carries and in the same units — a perspective tilt
   * rather than a rotation, so the far edge is genuinely further away. Static:
   * these are the pose the picture is drawn in for the length of the clip
   * rather than one it moves into.
   *
   * On a recording and on a screenshot both. A lean is not a moment the way a
   * lens is — it is how the clip is presented, beside the padding and the
   * corner — so it is a clip's setting and not a zoom's. A zoom that states an
   * angle of its own still replaces it while the shot is in; one that states
   * none keeps it. See `shotTrack` in `shared/layout.ts`.
   */
  screenRotateX: number;
  screenRotateY: number;
  /**
   * How strong that perspective is, 0 to 1, independent of the angle.
   *
   * The mirror of `ZoomLook.perspective`: at 0 the eye is far enough away that
   * a tilt reads as a squeeze, and at 1 it is close enough that the near edge
   * looms. Read only where one of the two angles is non-zero.
   */
  screenPerspective: number;
  /**
   * How far the picture is turned in the frame, in degrees clockwise.
   *
   * The roll to the two angles above: those lean the plane away from the eye,
   * and this turns the finished picture about its own middle. Applied after
   * them, which is the order they read in — a leaning card tipped on its side
   * is the same card.
   *
   * The box stays upright. `screenX`/`screenY` and the two sizes describe it
   * and the editor's handles are drawn around it, exactly as the camera's are
   * — see `cameraRotation`, which this is the screen's twin of.
   *
   * It leaves the background showing in the corners of a picture that fills its
   * box, which is why there was no control here for a long time. That is a
   * composition rather than a mistake: size the recording past the frame and
   * the corners stay covered.
   *
   * Zero is square on and is what every project saved before this existed reads
   * back as, so no migration — `sanitiseProject` spreads the file over these
   * defaults.
   */
  screenRotation: number;
  cameraVisible: boolean;
  cameraShape: CameraShape;
  /** The bubble's size, both edges as fractions of the frame's shorter edge. */
  cameraWidth: number;
  cameraHeight: number;
  /**
   * Dress the camera as a card rather than as a bubble. Read only under
   * `custom`; every other arrangement knows which of the two it wants.
   *
   * Carried rather than assumed, because `custom` is arrived at from both. A
   * camera dragged out of `beside` was a square-cornered card standing beside
   * the screen, and one dragged out of `over-padded` was a round bubble on top
   * of it — picking either as the answer for both turns the *other* one into a
   * different shape the instant the screen is touched, which reads as the
   * camera breaking rather than as the arrangement changing.
   */
  cameraCard: boolean;
  /**
   * How far into the camera's own picture to crop.
   *
   * 1 shows all of it; above that tightens in on the middle, which is how a
   * webcam sitting too far back is made to look like a headshot. Distinct from
   * `cameraHeight`, which is how big the bubble is on screen — one changes the
   * shot, the other changes the frame it sits in.
   */
  cameraZoom: number;
  /**
   * Where the bubble's *centre* sits, as a fraction of the frame.
   *
   * The centre rather than a corner, for the same reason the recorder stores
   * the bubble's position that way: resizing grows it from the middle, so a
   * corner would drift every time the size changed.
   *
   * A free position rather than one of four corners — the bubble is dragged
   * around the preview, and a corner plus a margin cannot express "just off
   * centre, over the empty half of the slide".
   */
  cameraX: number;
  cameraY: number;
  /** Pan within the camera's crop window, the mirror of `screenOffsetX/Y`. */
  cameraOffsetX: number;
  cameraOffsetY: number;
  /**
   * Shrink the bubble while a zoom is pushed in.
   *
   * A zoom brings the picture closer without changing the bubble, so the bubble
   * takes a larger share of a frame that has less room in it — and covers more
   * of the thing the zoom exists to show.
   *
   * Only ever applies to a camera floating *over* the screen. One of two cards
   * sharing a frame cannot shrink without leaving a hole where it was, which is
   * why `cameraFloats` in `shared/layout.ts` gates this rather than the setting
   * standing on its own.
   */
  cameraShrinkOnZoom: boolean;
  /**
   * How big the bubble gets while a zoom is in, as a fraction of its own size.
   *
   * A fraction of itself rather than of the frame, so it means the same thing
   * whatever size the bubble is — and so changing the bubble's size does not
   * silently change how far it shrinks.
   *
   * One size for every zoom, not one per zoom depth: a 4x zoom does not want a
   * smaller bubble than a 2x one, it wants the same bubble out of the way.
   */
  cameraShrinkTo: number;
  /**
   * Mirrored by default, because the bubble the user watched while recording
   * was mirrored. An un-mirrored edit reads as flipped against the take.
   */
  cameraMirror: boolean;
  /**
   * How far the bubble is turned, in degrees clockwise, about its own middle.
   *
   * Degrees rather than the fraction every length in here is: a length is a
   * share of an edge and survives a reframe because of it, where an angle is
   * an angle in any frame. Held to a half turn either way, so the same tilt is
   * always the same number — see `normaliseAngle`.
   *
   * About its middle rather than a corner, which is what makes the box the
   * settings store still true: `cameraX`, `cameraY`, `cameraWidth` and
   * `cameraHeight` describe the upright bubble, and this turns what is drawn
   * in it. Nothing else has to know.
   *
   * Zero is upright and is what every project saved before this existed reads
   * back as, so no migration — `sanitiseProject` spreads the file over these
   * defaults.
   */
  cameraRotation: number;
  /**
   * The colour look the camera wears, by id from `CAMERA_LOOKS`.
   *
   * On the camera alone, not on the frame: the two pictures are lit by
   * different things — a room with a window in it, and a display — and a grade
   * that suited the face would be plainly wrong on the screen beside it. The
   * whole-frame looks are `effects.filter`, and they stay that.
   *
   * An id rather than the numbers, so a look can be retuned in one place and
   * every project made before gets the better version. `none` is the default
   * and means the camera is drawn as it was recorded.
   */
  cameraLook: string;
  /** How much of it, 0 to 1. The levers are signed, so this is a plain fade
      towards the untouched picture. */
  cameraLookStrength: number;
  /**
   * Draw only the person: the camera's matte cuts the background away and the
   * whole frame lands over the wallpaper with no shape, shadow or border —
   * there is no card edge left to dress.
   *
   * Needs a matte beside the camera, which every recording made since the
   * pipeline wrote one has. The inspector greys the control out on the rest.
   */
  cameraCutout: boolean;
  /**
   * The bubble's corner radius, as a fraction of *its own* shorter edge.
   *
   * Its own rather than the frame's, because that is the edge the corners are
   * on: measured off the frame, the same number would round a small bubble
   * nearly to a circle and leave a large one nearly square, so the look would
   * not survive resizing the camera.
   *
   * Written by the shape control rather than derived from it, exactly as
   * `cameraWidth` is — see `cameraShape`. Deriving it instead is what made a
   * hand-set radius snap back the moment anyone touched the shape again.
   */
  cameraCornerRadius: number;
  /**
   * The plate the bubble is dressed in — a polaroid, a window, a stamp, a
   * television — or `none`. See `CAMERA_FRAMES`.
   *
   * A name rather than the plate's number, for the reason a click mark is one:
   * a frame this build has never heard of draws no plate, which is what a
   * project written by a newer build should look like here.
   *
   * It takes the corner radius over while it is on — the hole is part of the
   * picture of the object — and `cameraCornerRadius` is deliberately left
   * alone underneath, so taking the frame off puts back the roundness that was
   * dialled in before it went on.
   *
   * Every shape but the cutout and the one that follows somebody. Both replace
   * the camera's edge with the person's own, and a polaroid round a silhouette
   * frames nothing.
   */
  cameraFrame: CameraFrameId;
  /**
   * The glass rim on the camera's edge, or none.
   *
   * Every shape but the cutout: the rim is a treatment of an edge, and a person
   * standing on the wallpaper has none — the same reason the shape, the shadow
   * and the border all go away there.
   */
  cameraEdge: CameraEdge;
  /**
   * How deep the glass is, 0 to 1. 0 is no glass at all, whatever `cameraEdge`
   * says.
   *
   * The lens's own curvature — `loupeCurvature` is the same quantity on the
   * loupe, and the glass is the same glass: how much of the camera's own radius
   * is rolled over, between flat almost to the edge and turned over through half
   * of itself. A fraction rather than a length, because the shape's radius is
   * different in every direction on anything but a circle.
   */
  cameraEdgeDepth: number;
  /**
   * How much colour the glass splits out at its edge, 0 to 1.
   *
   * Dispersion: the three channels are refracted by different amounts, so a
   * high-contrast edge under the rim comes apart into colour. At 0 the glass
   * still bends the picture and catches the light — it simply does it without
   * a spectrum, which is what plain glass looks like.
   */
  cameraEdgeFringe: number;
  /**
   * A border round the bubble, as a fraction of the frame's shorter edge.
   *
   * Its own setting rather than the screen's, which is the only reason it can
   * exist at all: the frame's border belongs to the screen recording, and a
   * ring drawn round somebody's face is a different decision from framing a
   * picture. Sharing the screen's slider would have meant framing a screenshot
   * also drew on a face.
   *
   * Outside the picture like the screen's, for the same reason — a frame goes
   * around a picture, not over it. So an arrangement that fills the frame with
   * the camera has nowhere to put it, exactly as full bleed has nowhere for the
   * screen's.
   */
  cameraBorderWidth: number;
  cameraBorderColor: string;
  /** How opaque that border is, 0 to 1. A tinted edge rather than a solid one. */
  cameraBorderOpacity: number;
  /**
   * Draw the pointer over the screen recording.
   *
   * Only possible when the recording was captured with the system cursor
   * switched off — otherwise the pointer is part of the picture and this would
   * put a second one on top of it. The editor hides the control in that case
   * rather than letting the setting quietly do nothing.
   */
  cursorVisible: boolean;
  /** Pointer height, as a fraction of the frame's shorter edge. */
  cursorSize: number;
  /**
   * How much of the recorded path's stepping to take out, from 0 to 1.
   *
   * The pointer is sampled from the video callback — 30 Hz at best, and nothing
   * at all while the screen holds still — so drawn exactly as recorded it turns
   * a corner at every sample and crosses each gap at one constant speed. This
   * is how far behind its own recording the drawn pointer is allowed to run in
   * exchange for a continuous path; 0 draws the samples as they were taken.
   */
  cursorSmoothing: number;
  /**
   * How far the pointer smears along its own travel, from 0 to 1.
   *
   * A pointer flung across the screen is drawn as crisply as one standing
   * still, which is the one thing about it that never happens in real footage —
   * and next to a smoothed path a hard sprite moving fast reads as a sticker
   * sliding over the picture rather than as something in it.
   *
   * A share of a full shutter rather than a length: the streak's length comes
   * from how fast the pointer is actually going, and what this chooses is how
   * much of that speed is allowed to show. 0 draws it as sharp as it ever was.
   */
  cursorMotionBlur: number;
  /**
   * How far the pointer leans into its own direction of travel, from 0 to 1.
   *
   * A share of a small maximum angle rather than an angle itself, shown the
   * way Smoothing and Motion blur above are: a pointer is an arrow with a
   * fixed "up", not a dart, so this only ever tips it a little — aiming it
   * fully along the path would read as the pointer keeling over rather than
   * hurrying.
   */
  cursorTilt: number;
  /** How opaque the pointer's drop shadow is, from 0 to 1. */
  cursorShadowOpacity: number;
  /** Pointer shadow blur, as a fraction of the frame's shorter edge. */
  cursorShadowBlur: number;
  /** Pointer shadow's vertical drop, as a fraction of the frame's shorter edge. */
  cursorShadowY: number;
  /**
   * Which pointer to draw. See `CURSOR_STYLES`.
   *
   * A tone rather than a shape: the arrow becomes a hand over anything the
   * recording says the system showed one for, so this chooses black or white,
   * not what the pointer is doing. A string rather than the union so a project
   * written by a build with styles this one does not have still loads —
   * `cursorStyle()` falls back rather than throwing.
   */
  cursorStyle: string;
  /**
   * The name on the pointer's tag, for a style that has one — see
   * `cursorTag`. Kept whatever the style, so switching to a plain pointer
   * and back does not lose it. Empty draws no tag: a coloured pointer with
   * an empty label beside it would say something was missing.
   */
  cursorName: string;
  /**
   * Hide the pointer once it has been still for a while.
   *
   * A pointer parked in the middle of a slide for thirty seconds is the thing
   * a viewer's eye keeps returning to, and it is saying nothing. It comes back
   * the instant it moves.
   */
  cursorAutoHide: boolean;
  /** How long it has to be still first, in seconds. */
  cursorHideAfter: number;
  /**
   * Hide the pointer while somebody is typing.
   *
   * A pointer parked over a text field through a paragraph of typing is the
   * thing an eye keeps returning to while the words it should be reading go in
   * somewhere else. It comes back the moment the pointer moves, so it is never
   * missing when it is being used.
   *
   * Only recordings made once the capture started noting when typing happened
   * carry the spans this needs; an older one draws the pointer throughout
   * whatever this says.
   */
  cursorHideWhileTyping: boolean;
  /**
   * Show the shortcuts the recording saw, as rows of key caps.
   *
   * Off by default, and deliberately: a recording *carries* its chords
   * whenever the switch in Settings is on, and drawing them on the picture is
   * a separate decision somebody makes per video. A feature that turned itself
   * on would put a ⌘Q on the end of every export.
   *
   * Nothing is drawn on a recording made before the chords were recorded, or
   * one made with that switch off — there is nothing to draw, and the panel
   * says so rather than offering controls over an empty list.
   */
  keysVisible: boolean;
  /**
   * How big one cap is, as a fraction of the frame's shorter edge.
   *
   * The cap's *height* — the side of one square key — rather than the row's or
   * the font's, because that is the thing being judged when the slider moves.
   * See `KEY_SIZE_MIN`.
   */
  keysSize: number;
  /** Which edge of the frame the row sits against. */
  keysPosition: KeyPosition;
  /**
   * How the caps are dressed. See `KEY_PLATES`.
   *
   * A string rather than the union, for the reason `cursorStyle` is one: a
   * project written by a build with plates this one does not have still opens,
   * and `keyPlate()` falls back rather than throwing.
   */
  keysPlate: string;
  /**
   * The legends' colour, as hex — the letters on the caps, not the caps.
   *
   * The plate behind them is a fixed near-black: a cap on a video is read
   * against whatever footage is behind it, and the one backing that works on
   * all of it is a dark one with the lettering light. `keysOpacity` is how
   * much of that backing there is, which is the question somebody has.
   */
  keysColor: string;
  /** How opaque the dark plate behind them is, 0 to 1. */
  keysOpacity: number;
  /**
   * The mark drawn where the recording was clicked. See `CLICK_EFFECTS`.
   *
   * `"none"` draws nothing, which is what every project saved before this
   * existed drew. A string rather than the union for the reason `cursorStyle`
   * is one: a project written by a build with marks this one does not have
   * still loads — `clickEffect()` falls back rather than throwing.
   *
   * Independent of `cursorVisible`, and of whether the pointer was kept out
   * of the frames at all: a press is recorded either way, and the mark goes
   * on the picture, not on the pointer.
   */
  clickEffect: string;
  /** The mark's colour, as hex. Multiplied into whatever alpha the mark has. */
  clickColor: string;
  /**
   * How far the mark reaches, as a fraction of the frame's shorter edge.
   *
   * The widest the mark gets, not where it starts: a ripple grows to this
   * and a press closes down from it.
   */
  clickSize: number;
}

export type Background =
  | { kind: "solid"; color: string }
  | { kind: "gradient"; from: string; to: string; angle: number }
  /** `path` is relative to the session directory — the image is copied in, so a
      recording stays self-contained and exports the same video tomorrow. */
  | { kind: "image"; source: "wallpaper" | "file" | "preset"; path: string }
  /**
   * A background that was drawn rather than downloaded — see `wallpapers.ts`.
   *
   * Still an image, and deliberately: the file beside the recording is what the
   * preview samples and what the exporter rasterises, so a drawn background
   * goes through the pipeline as the same thing a JPEG does and neither
   * rasteriser learns a fourth kind of paint. `pattern` rides along so the
   * editor can draw the file again at a new size when the frame changes, which
   * a path alone could not say.
   */
  | { kind: "image"; source: "pattern"; path: string; pattern: WallpaperSpec };

export interface BackgroundSettings {
  /** The one setting that is not a flat leaf: a discriminated union only makes
      sense as a whole, so it is treated as a single key. */
  background: Background;
  /**
   * How far the background picture is thrown out of focus, as a fraction of the
   * frame's shorter edge.
   *
   * A fraction like every other distance here, so a look survives a change of
   * frame — and so the same number means the same softness whatever the picture
   * behind it happens to be.
   *
   * Only an image is blurred. A solid has nothing to soften, and a gradient is
   * already a smooth ramp: blurring either moves a slider and changes no pixels.
   *
   * Zero by default, which is also what every project saved before this existed
   * reads back as — `sanitiseProject` spreads what is on disk over the defaults,
   * so an absent key lands here rather than needing a `before*` guard of its own.
   */
  backgroundBlur: number;
  padding: number;
  cornerRadius: number;
  borderWidth: number;
  borderColor: string;
  /** How opaque the border is, 0 to 1. A tinted edge rather than a solid one. */
  borderOpacity: number;
  shadowOpacity: number;
  shadowBlur: number;
  shadowY: number;
}

/**
 * How much work is done on the microphone before anything hears it.
 *
 * Four states rather than a slider, because each one is a file: the pass runs
 * offline and writes a track beside the recording — see `crates/prequel-voice`
 * for why it cannot be a filter on the way out — so a value that moved
 * continuously would be a render per pixel dragged.
 *
 * One axis, not two. `light` and `strong` are how hard the room is taken out;
 * `studio` is that plus the tone, the sibilance, the level and a broadcast
 * loudness. A separate switch for the finishing would be the more literal
 * shape and the wrong one: there is no reason to want the shaping without the
 * cleaning, and two leaves would have to answer what their four combinations
 * mean.
 */
export type MicDenoise = "off" | "light" | "strong" | "studio";

export const MIC_DENOISE: MicDenoise[] = ["off", "light", "strong", "studio"];

export interface AudioSettings {
  micVolume: number;
  micMuted: boolean;
  systemVolume: number;
  systemMuted: boolean;
  /**
   * Which keyboard the typing sounds are of, or `"off"`. See `KEY_SOUNDS`.
   *
   * A string rather than the union, for the reason `cursorStyle` is one: a
   * project written by a build with keyboards this one does not have still
   * opens, and `keySoundId()` falls back rather than throwing. `"off"` lives
   * in the same field rather than beside it as a `muted` flag because, unlike
   * a microphone, there is nothing to "include" — no keyboard is silence.
   */
  keySound: string;
  /** Typing sound level, 0 to 2, like the track volumes. */
  keySoundVolume: number;
  /** Which mouse the click sounds are of, or `"off"`. See `CLICK_SOUNDS`. */
  clickSound: string;
  clickSoundVolume: number;
}

/** No sound at all — the value both `keySound` and `clickSound` use for it. */
export const SOUND_OFF = "off";

/**
 * The keyboards the editor offers, in the order the menu shows them.
 *
 * The ids are the profile names in `crates/prequel-keysound`; the addon
 * renders a bank by id and the exporter selects one by id, so this list and
 * that crate's `KeyProfile::from_id` agree or a choice here plays nothing.
 */
export const KEY_SOUNDS = [
  { id: "tactile", label: "Tactile" },
  { id: "linear", label: "Linear" },
  { id: "clicky", label: "Clicky" },
  { id: "thock", label: "Thock" },
  // Not a mechanical keyboard: the iPhone's own click, fitted to a recording
  // of it. Last, after the four that are.
  { id: "phone", label: "iPhone" },
] as const;

/**
 * The click sounds the editor offers, quietest first.
 *
 * Ordered by how much of a recording they take up rather than by family: the
 * first five can be left on under a voiceover, and `Pop` and `Quack` are last
 * because they are jokes. Same id contract as `KEY_SOUNDS`.
 *
 * `Blackboard` sits where it does because it is the biggest of the serious
 * ones: a knock on a board is below a hundred hertz and rings for a tenth of a
 * second, where every other mouse here is a switch.
 */
export const CLICK_SOUNDS = [
  { id: "hush", label: "Hush" },
  { id: "soft", label: "Soft" },
  { id: "walnut", label: "Walnut" },
  { id: "tok", label: "Tok" },
  { id: "beige", label: "Beige" },
  { id: "mechanical", label: "Mechanical" },
  { id: "pebble", label: "Pebble" },
  { id: "tink", label: "Tink" },
  { id: "blackboard", label: "Blackboard" },
  { id: "pop", label: "Pop" },
  { id: "quack", label: "Quack" },
] as const;

/** A stored keyboard id, or `"off"` for one this build does not know. */
export function keySoundId(value: string): string {
  return KEY_SOUNDS.some((sound) => sound.id === value) ? value : SOUND_OFF;
}

export function clickSoundId(value: string): string {
  return CLICK_SOUNDS.some((sound) => sound.id === value) ? value : SOUND_OFF;
}

/** Where a cue sits against the frame. */
export type CaptionPlace = "top" | "middle" | "bottom";

export interface CaptionSettings {
  /**
   * Draw captions at all.
   *
   * Off by default, and off for every project saved before captions existed —
   * see `beforeCaptions`. Turning it on with no transcript draws nothing rather
   * than erroring; the panel is what offers to make one.
   */
  captionsOn: boolean;
  /**
   * Which look to draw. See `CAPTION_STYLES`.
   *
   * A string rather than the union, for the same reason `cursorStyle` is one:
   * a project written by a build with looks this one does not have still opens,
   * because `captionStyle()` falls back rather than throwing.
   */
  captionStyle: string;
  /**
   * Which face to set them in. See `CAPTION_FONTS`.
   *
   * A string for the same reason `captionStyle` is one, and with the same
   * guard: `captionFont()` falls back rather than throwing, so a project
   * written against a longer list still opens against a shorter one.
   */
  captionFont: string;
  /** Cap height, as a fraction of the frame's shorter edge. */
  captionSize: number;
  captionPlace: CaptionPlace;
  /**
   * How far in from that edge, as a fraction of the shorter edge.
   *
   * Ignored by `middle`, which has no edge to be offset from.
   */
  captionOffset: number;
  /** The colour the spoken word is lit in. Looks with no lit layer ignore it. */
  captionAccent: string;
  /** How many lines a cue may fill before it breaks into another. */
  captionLines: number;
}

/**
 * What a cue's pixels depend on, as one string.
 *
 * Caption settings are per clip like every other section, but the cues are
 * *rasterised* — so two clips that agree on these five leaves can share one set
 * of bitmaps, and two that disagree need their own. Position and whether they
 * are shown at all are deliberately absent: neither changes a pixel of the
 * bitmap, so moving the captions up the frame must not redraw them.
 */
export function captionLook(captions: CaptionSettings): string {
  return [
    captions.captionStyle,
    // In the signature because the bitmaps are drawn with it: leave it out and
    // changing the face repaints nothing, the cues already on disk being taken
    // as still good.
    captions.captionFont,
    captions.captionSize.toFixed(4),
    captions.captionAccent,
    captions.captionLines,
  ].join("|");
}

/**
 * A picture laid over the composition — a logo, a handle, a channel mark.
 *
 * Its own section rather than more `layout` leaves. `layout` arranges the two
 * pictures a recording *is*, and every rule in it is about how those two share
 * a frame; a watermark is a third thing standing on top of both, owned by
 * nobody and arranged with neither. A section also gives it a panel, a Reset
 * and a line in a preset for free.
 *
 * `watermark` is the file name inside the recording, or null for none — the
 * same shape `Background`'s `path` has, and for the same reason: the picture is
 * copied in so a recording stays self-contained and exports the same video next
 * year.
 */
export interface WatermarkSettings {
  watermark: string | null;
  /**
   * Where its *centre* sits, as a fraction of the frame.
   *
   * The centre rather than a corner, for the reason the camera's position is
   * one: resizing grows it from the middle, so a corner would drift every time
   * the size changed.
   */
  watermarkX: number;
  watermarkY: number;
  /**
   * Its size, both edges as fractions of the frame's shorter edge.
   *
   * Both stored rather than one plus the picture's aspect, exactly as
   * `cameraWidth`/`cameraHeight` are: the plan is built without the image's own
   * dimensions to hand, and a height derived at draw time would snap a
   * hand-resized mark back the first time anything else was touched.
   */
  watermarkWidth: number;
  watermarkHeight: number;
  /** How opaque it is, 0 to 1. A watermark is usually not a solid thing. */
  watermarkOpacity: number;
  /**
   * How round its corners are, as a fraction of the mark's own shorter edge.
   *
   * Its own edge and not the frame's, which is the one place this parts
   * company with every other geometry leaf. A radius against the frame would
   * mean the same mark drawn at two sizes was two different shapes, and the
   * roundness of a logo is a property of the logo. Half is the most it can be,
   * which turns a square mark into a circle and a wide one into a pill.
   *
   * Zero by default, because a logo carries its own shape in its alpha: one
   * drawn to the edges of its file would have its corners cut off by a radius
   * nobody asked for. This is for the marks that are a screenshot or a solid
   * card, which is what asked for it.
   */
  watermarkRadius: number;
  /**
   * A ring around the mark, as a fraction of the *frame's* shorter edge.
   *
   * The frame's and not the mark's, unlike the radius above: a border is a
   * line of a chosen weight, and one measured against the mark would get
   * heavier every time the logo was made bigger — which is the one thing a
   * hairline must not do.
   *
   * Zero by default. Drawn around the mark's box, so it is for a logo that is
   * a card or a screenshot; one that carries its own shape in its alpha wants
   * nothing here, which is why nobody is given one by default.
   */
  watermarkBorderWidth: number;
  watermarkBorderColor: string;
  /** How opaque the ring is, 0 to 1 — a tinted edge rather than a solid one. */
  watermarkBorderOpacity: number;
  /**
   * How dark the mark's drop shadow is, 0 to 1. Zero draws none.
   *
   * One leaf rather than the background's three. Its blur and its drop are
   * worked out from the mark's own size in `buildRenderPlan`, because a logo is
   * a small thing standing on a big picture — the two numbers that look right
   * under it are a function of how big it is, and nobody wants to find that out
   * twice with two sliders.
   *
   * Cast by the box, like the border above, and zero by default for the same
   * reason: a shadow behind a transparent mark is a rectangle somebody can see.
   */
  watermarkShadow: number;
}

/**
 * A look laid over the finished frame — a CRT, a lens, light through a window.
 *
 * Its own section rather than more `background` leaves, and for a sharper
 * reason than the watermark's: every other section says how something is
 * *drawn*, and this says what happens to the frame once everything has been.
 * The background, the recording, the camera and the captions all go through it
 * together, which is what makes the picture read as being on a monitor rather
 * than as a screen layer wearing a costume.
 *
 * Six leaves for the whole catalogue, not four per effect. `shared/filters.ts`
 * is the table that says what each one means for the chosen look, and why they
 * are shared.
 */
export interface EffectsSettings {
  /**
   * The look, or null for none.
   *
   * A string rather than a union so a project written against a longer
   * catalogue still opens against a shorter one — the same guard `cursorStyle`
   * and `captionStyle` carry. `filterSpec()` answers with a look this build can
   * draw, or null, and null draws the frame plainly.
   */
  filter: string | null;
  /** How much of it is mixed in, 0 to 1. */
  filterStrength: number;
  /** Which sub-look — `"grille"`, `"blinds"`, `"sepia"`. Empty where the look
      has only one way to be worn. */
  filterVariant: string;
  /**
   * The look's own size, as a fraction of the frame's shorter edge — a scanline
   * pitch, a blind's spacing, a halftone dot, a bloom radius.
   *
   * A fraction and not pixels, for the reason every other geometry leaf is one,
   * and for a second: the preview rasterises at the size of the canvas on
   * screen and the export at the output resolution, so a pitch in pixels would
   * be three times as dense in one as in the other.
   */
  filterScale: number;
  /** Degrees. Where the light falls from, which way a screen is ruled. */
  filterAngle: number;
  /** The one colour the look has — a phosphor, an ink, sunlight, a glow. */
  filterTint: string;
  /**
   * Whether the parts that move, move.
   *
   * Off is a still look and a cheaper one, and it is the honest default: a
   * rolling bar is charming for five seconds and tiring for five minutes.
   */
  filterAnimated: boolean;
}

export interface SliceSettings {
  layout: LayoutSettings;
  background: BackgroundSettings;
  watermark: WatermarkSettings;
  audio: AudioSettings;
  captions: CaptionSettings;
  effects: EffectsSettings;
}

export type SettingsSection = keyof SliceSettings;

export type SliceOverrides = {
  [K in SettingsSection]?: Partial<SliceSettings[K]>;
};

// ── Project ─────────────────────────────────────────────────────────────────

/** Bounds a slice's speed is clamped to — wide enough for slow-mo and a fast montage. */
export const MIN_SPEED = 0.25;
export const MAX_SPEED = 10;

/** The quick-select stops under the speed slider, and what it snaps to. */
export const SPEED_STOPS = [0.25, 0.5, 1, 2, 4, 10] as const;

/**
 * The speed slider's travel, and back.
 *
 * Logarithmic, because the range is forty to one and the part of it anybody
 * drags through is the bottom of it — 0.5× to 2×. Laid out linearly, 1× sits a
 * fourteenth of the way along and the whole of slow motion is a few pixels
 * wide: raising the ceiling to 10× would have made the control unusable at the
 * speeds it is used at, which is the ceiling breaking the slider rather than
 * the ceiling being wrong. Here 1× is a bit over a third of the way along, and
 * a step is the same *proportion* of the speed under it wherever it is taken —
 * which is how a change of speed is actually heard and seen.
 *
 * The same trick `keySizeSlider` plays, for the same reason, and converted
 * here rather than at the panel so the two directions cannot drift apart.
 */
export function speedSlider(speed: number): number {
  return Math.log(speed / MIN_SPEED) / Math.log(MAX_SPEED / MIN_SPEED);
}

/**
 * Snapped to the stops, because a logarithmic track lands on a round number
 * almost never and a slider that reads 1.02× when it was dragged to the middle
 * is one nobody can set to 1. Within a fortieth of the stop, which is wider
 * than one step of the control — so every stop is reachable by dragging and
 * not only by pressing the button under it.
 */
export function speedLeaf(slider: number): number {
  const raw = MIN_SPEED * (MAX_SPEED / MIN_SPEED) ** slider;
  const stop = SPEED_STOPS.find((value) => Math.abs(raw - value) < value / 40);
  return stop ?? Number(raw.toFixed(2));
}

/** Shortest stretch of footage a cut may leave behind. Below this it cannot be grabbed. */
export const MIN_SLICE_NS: Ns = 100_000_000;

/**
 * A stretch inside a clip that it does not play.
 *
 * Half-open, in the same source time the clip's own range is in, and always
 * strictly inside it: a hole against either edge is a shorter clip, not a hole.
 */
export interface Skip {
  start: Ns;
  end: Ns;
}

export interface Slice {
  id: string;
  /** Half-open range of source time, on the manifest's clock. */
  source: { start: Ns; end: Ns };
  /**
   * The stretches of that range this clip steps over, in order.
   *
   * Taking a sentence out of the middle of a clip is a hole in that clip, not
   * two clips. Cutting from the transcript is how most footage leaves an edit,
   * and a cut per deleted sentence would turn one recording into twenty clips
   * on the strip — none of which anybody arranged, all of which have to be
   * selected, styled and dragged one at a time.
   *
   * Absent when there are none, so a project nobody has cut this way reads and
   * saves exactly as it did before. Normalised by `withSkips`: sorted, never
   * touching, never against an edge, and never leaving a sliver too short to
   * grab.
   */
  skips?: Skip[];
  /**
   * Playback rate. 1 is unchanged. Not a `SliceOverrides` section: every
   * section there is cosmetic and can change without moving anything else on
   * the timeline, but speed changes how much project time the slice's source
   * span takes up — the same kind of field `source` is, not a setting.
   */
  speed: number;
  overrides: SliceOverrides;
}

/**
 * The clip's edges and holes, tidied into the one shape every reader expects.
 *
 * One function for both the reducer and the file on disk, because the
 * invariants are the same either way and a project hand-edited into a shape
 * the arithmetic does not expect would be a clip that plays something nobody
 * can see on the strip.
 *
 * What it guarantees: holes sorted, clamped inside the clip, merged where they
 * meet, never against an edge — a hole on an edge is a trim, and keeping it as
 * a hole would make the clip's own range disagree with what it plays. A played
 * stretch shorter than `MIN_SLICE_NS` goes with the hole beside it, for the
 * reason a cut's remainder does: a sliver nobody can grab can only be fixed by
 * deleting the whole clip.
 *
 * Null when there is nothing left to play, which is a clip the caller drops.
 */
export function withSkips<T extends { source: { start: Ns; end: Ns }; skips?: Skip[] }>(
  slice: T,
  skips: readonly Skip[],
): T | null {
  const { start, end } = slice.source;

  const inside = skips
    .map((skip) => ({ start: Math.max(skip.start, start), end: Math.min(skip.end, end) }))
    .filter((skip) => skip.end > skip.start)
    .sort((a, b) => a.start - b.start);

  const merged: Skip[] = [];
  for (const skip of inside) {
    const last = merged.at(-1);
    // Touching counts as overlapping: two holes with nothing played between
    // them are one hole, and leaving them apart would put a zero-length run
    // between them for every reader to trip over.
    if (last && skip.start <= last.end) last.end = Math.max(last.end, skip.end);
    else merged.push({ ...skip });
  }

  // Swallow the slivers, from the front. A run too short to grab is given to
  // the hole in front of it — or, for the first run, to the one behind it,
  // which is the same thing said from the other end.
  let from = start;
  for (let index = 0; index < merged.length; index += 1) {
    const skip = merged[index]!;
    if (skip.start - from < MIN_SLICE_NS) {
      skip.start = from;
      const previous = merged[index - 1];
      if (previous && previous.end >= skip.start) {
        previous.end = skip.end;
        merged.splice(index, 1);
        index -= 1;
        // The next run starts where the hole now ends. Left where it was, the
        // next sliver check — and the tail's — measures from before the hole,
        // so a 50 ms run after it reads as long enough and survives. Running
        // this again then swallows it, and `sanitiseProject` does run it
        // again, so the clip would play differently after a reopen.
        from = previous.end;
        continue;
      }
    }
    from = skip.end;
  }
  if (merged.length > 0 && end - from < MIN_SLICE_NS) merged.at(-1)!.end = end;

  // A hole against an edge is the edge, moved.
  const head = merged[0]?.start === start ? merged.shift()!.end : start;
  const tail = merged.at(-1)?.end === end ? merged.pop()!.start : end;
  if (tail - head < MIN_SLICE_NS) return null;

  const next = { ...slice, source: { start: head, end: tail } };
  if (merged.length > 0) next.skips = merged;
  else delete next.skips;
  return next;
}

/**
 * The source stretches a clip plays, in order.
 *
 * Holes are assumed sorted, inside the range and clear of its edges — which is
 * what `withSkips` guarantees of everything that writes one. Here rather than
 * in `timeline.ts` because the three apps' worth of code that reads a project
 * without laying it out on a strip — the still's poster frame, a headless
 * render — needs the same answer.
 */
export function runsOf(slice: { source: { start: Ns; end: Ns }; skips?: readonly Skip[] }): {
  start: Ns;
  end: Ns;
}[] {
  const runs: { start: Ns; end: Ns }[] = [];
  let from = slice.source.start;

  for (const skip of slice.skips ?? []) {
    if (skip.start > from) runs.push({ start: from, end: skip.start });
    from = Math.max(from, skip.end);
  }
  if (slice.source.end > from) runs.push({ start: from, end: slice.source.end });

  return runs;
}

/** What a clip actually plays: its range with its holes taken out. */
export function playedSpan(slice: { source: { start: Ns; end: Ns }; skips?: readonly Skip[] }): Ns {
  const whole = Math.max(0, slice.source.end - slice.source.start);
  return (slice.skips ?? []).reduce((left, skip) => left - (skip.end - skip.start), whole);
}

/** Room for independent audio and overlay tracks later; only one kind today. */
export type ProjectTrackKind = "composite";

export interface ProjectTrack {
  id: string;
  kind: ProjectTrackKind;
  slices: Slice[];
}

/**
 * A span of the recording that is zoomed into.
 *
 * A separate list rather than another `ProjectTrack`: a track carries media
 * slices with inherited settings, and this carries neither. It is a track only
 * in the timeline's sense of the word — a row you can put things on.
 *
 * The span is where the picture is **in close**, and nothing else. The move in
 * happens in the time before `start` and the move out in the time after `end`,
 * so a two second slice is two seconds at full zoom rather than two seconds
 * with most of a move at each end of it.
 *
 * The span used to include its transitions, on the reasoning that a zoom should
 * not visibly begin outside the thing describing it. What that cost was worse:
 * a slice never showed the level it claimed, and two slices back to back each
 * had to pass through the un-zoomed frame at the boundary — so moving the shot
 * from one part of the screen to another pulled all the way out and pushed all
 * the way back in. `betweenZooms` in `shared/layout.ts` is where the moves are
 * placed now.
 */
export interface ZoomSlice {
  id: string;
  /** Half-open range of source time, on the recording's own timeline. */
  source: { start: Ns; end: Ns };
  /**
   * How the picture is brought closer.
   *
   * `camera` pushes the whole frame in — the shot every field below describes.
   * `loupe` leaves the frame where it is and lays a glass lens on it, so the
   * area being looked at is magnified and the rest of the screen stays put and
   * stays readable. `fisheye` is the same glass nailed to the middle of the
   * picture: it never travels, and what it is aimed at is brought *under* it,
   * so the pointer sits dead centre in the lens however far across the screen
   * it has wandered.
   *
   * All three share `target`, `x`, `y`, `level`, `speed` and the ease, because
   * those are the same questions for each: where is it, how far in, how long
   * does it take to get there. Nothing else crosses — a lens does not tilt and
   * has no depth of field, and `rotateX`, `vignette` and `blur` are ignored
   * while this is either lens.
   *
   * Absent in every project written before the lens existed, which reads back as
   * `camera` — so all of them look exactly as they did.
   */
  method: "camera" | "loupe" | "fisheye";
  /**
   * `cursor` keeps the pointer in the middle of the shot for the whole span;
   * `typing` frames whatever field has keyboard focus; `region` holds still on
   * a place picked in advance.
   *
   * `typing` falls back to the pointer wherever nothing was focused — which is
   * most of a recording, and all of one made without the Accessibility grant.
   */
  target: "cursor" | "region" | "typing";
  /** Centre of the region, as fractions of the frame. Ignored for `cursor`. */
  x: number;
  y: number;
  /** How far in. 2 shows half the width and half the height. */
  level: number;
  /** Seconds the move in and the move out each take. */
  speed: number;
  /**
   * The easing curve, as a cubic bézier's two control points.
   *
   * The same shape CSS `cubic-bezier()` describes, and read the same way: the
   * first point governs how the move leaves rest, the second how it arrives —
   * the entry and the exit of the move. Applied to the move in and the move out
   * alike, so `speed` still says how long each takes and this says what each
   * one feels like.
   *
   * Four flat numbers rather than a nested pair of points, matching every other
   * field here — and each is separately clamped on the way in, which a nested
   * object would have made a special case.
   */
  easeInX: number;
  easeInY: number;
  easeOutX: number;
  easeOutY: number;
  /**
   * Pitch, in degrees. Positive leans the top of the picture away.
   *
   * A perspective tilt rather than a rotation: the far edge is genuinely
   * further away, so it is drawn smaller and the picture converges. That is
   * what makes it read as a camera looking at a screen rather than as a flat
   * image on a slant.
   */
  rotateX: number;
  /** Yaw, in degrees. Positive swings the right edge away. */
  rotateY: number;
  /**
   * How strong the perspective is, 0 to 1, independent of the angle.
   *
   * The angle says which way the picture is turned; this says how much being
   * turned costs it. At 0 the eye is far enough away that a tilt reads as an
   * orthographic lean with the near and far edges near enough the same length;
   * at 1 it is close, and the same angle splays the near edge dramatically.
   *
   * Two controls rather than one because they are genuinely independent — the
   * same 12° looks like a product shot or like a caricature depending only on
   * this — and folding them together was what made the lean impossible to
   * predict from the numbers.
   */
  perspective: number;
  /**
   * Darken the frame towards its edges, 0 to 1.
   *
   * Eased in with the move, like the blur, so a zoom arrives with its vignette
   * rather than wearing one the whole time. Zero by default: it is a look, and
   * one applied to a screen recording without being asked for reads as the
   * export having gone wrong rather than as a choice.
   */
  vignette: number;
  /**
   * Soften everything outside the area being zoomed to.
   *
   * Depth of field, in effect: the shot is looking at one thing, and the rest
   * of the screen is what it is looking past. Off by default — on a screen
   * recording it is a strong effect, and one that hides content someone may
   * have been reading.
   */
  blur: boolean;
  /** How far from the middle stays sharp, as a fraction of the frame. */
  blurSafe: number;
  /** How soft it gets beyond that, as a fraction of the frame's shorter edge. */
  blurStrength: number;
  /**
   * How wide the lens is across, as a fraction of the frame's shorter edge.
   *
   * The shorter edge like every other length here, so a loupe is the same size
   * on screen in a 16:9 export and a 9:16 one.
   */
  loupeSize: number;
  /**
   * How deep the glass is, 0 to 1.
   *
   * The thickness of the lens, which decides how much of the picture is
   * squeezed into the rim: a nearly flat pane magnifies evenly and joins the
   * screen abruptly, a fat one bows the last third of the way out. It is one
   * control because the surface is one sphere — see the lens in
   * `shaders.metal`, where this is the cap's depth over its own radius.
   */
  loupeCurvature: number;
  /**
   * How far the glass splits colour at the rim, 0 to 1.
   *
   * Dispersion: the lens is given a slightly different index per channel, so
   * blue bends harder than red and the fringes appear where the bending is
   * strongest. Zero is a perfectly corrected lens, which no real glass is.
   */
  loupeAberration: number;
  /**
   * How much the glass reflects, 0 to 1.
   *
   * Both halves of what makes it read as glass rather than as a hole: the rim
   * mirrors what is beside the lens, strongest where the surface turns away from
   * the eye, and a highlight sits where a key light would catch it.
   */
  loupeReflection: number;
  /**
   * How much light the glass throws onto the frame beside it, 0 to 1.
   *
   * A lens does not block the light it is under, it gathers it and puts it down
   * again across itself — so what lies beside a loupe is a pool a little
   * brighter than the frame, carrying the colour of whatever the glass is over.
   * At 0 the lens sits flat against the picture.
   */
  loupeLight: number;
  /**
   * How far the picture inside the glass smears as the lens travels, 0 to 1.
   *
   * On the contents, not on the glass. A lens is a hard-edged object and a
   * blurred rim would read as the whole thing being out of focus; what moves
   * against the frame is what is *seen through* it, and smearing that is what
   * stops a lens chasing a quick hand from strobing across the picture.
   */
  loupeBlur: number;
}

/**
 * Whether a zoom lays glass on the frame rather than moving the picture.
 *
 * Asked in a dozen places — which track the zoom joins, which tabs the panel
 * shows, how quickly the move runs — and every one of them wants "is this a
 * lens", not "is this a loupe". Written out at each site, adding the fisheye
 * meant finding all of them, and the one that was missed would have been a
 * fisheye quietly dragging the whole picture about.
 */
export function isLens(method: ZoomSlice["method"]): method is LensMethod {
  return method === "loupe" || method === "fisheye";
}

/** The two methods that lay glass on the frame. */
export type LensMethod = Exclude<ZoomSlice["method"], "camera">;

/**
 * How wide the glass is across and how hard it bows, for each of the two lenses.
 *
 * They are different objects. A loupe is held in a hand over one corner of the
 * screen, so it is under half the frame; a fisheye is a port the whole picture
 * is seen through, and covers the frame to its corners.
 *
 * Curvature says a different thing of each, because the two surfaces have one
 * number each to describe them and it is not the same number: on a magnifier it
 * is how much of the radius is rolled over at the rim, and on a fisheye it is
 * how wide the thing sees. High on the fisheye, which is where a fisheye looks
 * like one — straight lines arriving at the rim as most of a semicircle.
 *
 * Carried as a pair so switching between the two lenses in the panel can bring
 * the other one's figures across. See `ZoomMotionPanel`.
 */
export const LENS_FIGURES = {
  // A tenth of the radius rolled at the rim, and a quiet reflection. The glass
  // is there to be read through: at the old four tenths the bow ate a third of
  // what was under it, and at half the reflection laid a bright band over the
  // text somebody had zoomed in to show. Both are still on the controls for
  // anyone who wants the heavier object.
  loupe: { loupeSize: 0.44, loupeCurvature: 0.1, loupeAberration: 0.45, loupeReflection: 0.15 },
  // Reflective in the same measure, for a different reason: a fisheye's front
  // element is coated, and it has to be — it is pointing at a whole hemisphere,
  // so an uncoated one would be looking at its own housing from every angle at
  // once. A thick white band of reflected room round the rim read as a ring
  // stuck on the picture.
  fisheye: { loupeSize: 1.15, loupeCurvature: 0.8, loupeAberration: 0.15, loupeReflection: 0.18 },
} as const;

/** The widest each lens may be set, as a fraction of the frame's shorter edge. */
export function maxLensSize(method: ZoomSlice["method"]): number {
  // A loupe past this is doing a camera move's job badly. A fisheye is meant to
  // run off the edges — the dark corners outside the circle are the look.
  return method === "fisheye" ? 1.4 : 0.9;
}

/**
 * The part of a zoom that is a look rather than a shot.
 *
 * How the move feels, and nothing about where it goes. `target`, `x` and `y`
 * are left out together and deliberately: a region on one recording's screen is
 * nothing on another's, and carrying `target: "region"` without coordinates
 * would point every new zoom at dead centre — a wrong shot rather than a wrong
 * look. `level` is in, because "punchy" is how far as well as how fast.
 *
 * This is what a project's `zoomDefaults` holds and what a scene preset
 * carries.
 */
export type ZoomDefaults = Omit<ZoomSlice, "id" | "source" | "target" | "x" | "y">;

export const DEFAULT_ZOOM = {
  target: "cursor",
  x: 0.5,
  y: 0.5,
  // The shot, not the lens. A zoom dropped on the timeline is the camera move
  // every recording before this one got, so nothing about an existing project
  // changes and the lens is something picked on purpose.
  method: "camera",
  level: 2,
  // Long enough to read as a camera move rather than a cut, short enough not to
  // spend the first second of a two-second zoom still arriving.
  speed: 0.6,
  // Exactly the `smoothstep` this replaced, not an approximation of it. With
  // x at a third and two thirds the bézier's own x(t) reduces to t, so y(x)
  // becomes 3x² − 2x³ — the same polynomial, to the last bit. Every project made
  // before the control existed therefore moves precisely as it did.
  easeInX: 1 / 3,
  easeInY: 0,
  easeOutX: 2 / 3,
  easeOutY: 1,
  rotateX: 0,
  rotateY: 0,
  // The eye distance this was fixed at before the control existed, so every
  // project made until now looks exactly as it did.
  perspective: 0.5,
  blur: false,
  blurSafe: 0.28,
  blurStrength: 0.012,
  vignette: 0,
  // The loupe's own figures, because that is the lens a zoom dropped on the
  // timeline becomes if it becomes one at all: a bit under half the shorter
  // edge, with just enough roll at the rim to say there is glass there. Read
  // from `LENS_FIGURES` rather than written again, so the opening value and the
  // one the panel brings back cannot drift apart.
  loupeSize: LENS_FIGURES.loupe.loupeSize,
  loupeCurvature: LENS_FIGURES.loupe.loupeCurvature,
  // Present, and not slight. The rim is where a lens shows what it is — the
  // picture stretched and split into colour as the glass thickens — and with
  // this near zero the glass is a clean circle of picture, which reads as a
  // crop rather than as something resting on the screen.
  loupeAberration: LENS_FIGURES.loupe.loupeAberration,
  loupeReflection: LENS_FIGURES.loupe.loupeReflection,
  // Half. The top of the control is as much light as a lens this size can
  // plausibly gather, and anywhere near it the frame reads as lit from behind
  // the glass rather than as having a glass on it.
  loupeLight: 0.5,
  // On, and moderate. A lens follows the pointer exactly, so it moves whenever
  // the hand does — and at thirty frames a second an unsmeared one steps rather
  // than travels.
  loupeBlur: 0.6,
} as const;

const { target: _target, x: _x, y: _y, ...ZOOM_LOOK } = DEFAULT_ZOOM;

/**
 * The half of `DEFAULT_ZOOM` a project is allowed to disagree with.
 *
 * Destructured rather than written out a second time, so the two cannot drift —
 * `DEFAULT_ZOOM` stays the one place a zoom's opening values are decided, and
 * the three keys a look does not carry are dropped in exactly one place.
 */
export const DEFAULT_ZOOM_LOOK: ZoomDefaults = ZOOM_LOOK;

/** How long a zoom is when it is first dropped on the timeline. */
export const DEFAULT_ZOOM_LENGTH: Ns = 2_000_000_000;

// ── Text overlays ───────────────────────────────────────────────────────────
//
// A text is a project-level list like a zoom, not a settings section: it is
// content placed at a moment, not a look a clip inherits. So none of the
// override machinery applies to it, and a scene preset does not carry one.

export type TextRole = "overline" | "heading" | "subheading" | "body";
export type TextAlign = "left" | "center" | "right";

/**
 * How one field of a text is set.
 *
 * Flat leaves for the reason every setting is. Every length is a fraction —
 * of the frame's shorter edge for `size`, of the font size for the rest — so
 * a look survives a change of frame the way captions do.
 */
export interface TextStyle {
  /** A font id: one of the macOS faces in `controls/fonts.ts`, or a hosted
      family's id from the catalogue. */
  font: string;
  /** 100 to 900. Only the weights the family really has are offered, so the
      engine never has to fake one. */
  weight: number;
  italic: boolean;
  /** Cap height as a fraction of the frame's shorter edge. */
  size: number;
  color: string;
  caps: boolean;
  /** Letter spacing as a fraction of the font size. */
  tracking: number;
  /** Baseline to baseline, as a multiple of the font size. */
  lineHeight: number;
  strokeColor: string;
  /** As a fraction of the font size. 0 draws no outline. */
  strokeWidth: number;
  shadowColor: string;
  /** Both as fractions of the font size. A blur of 0 draws no shadow. */
  shadowBlur: number;
  shadowDy: number;
  /** Null draws no plate behind the field. */
  plateColor: string | null;
  /** As fractions of the font size. */
  plateRadius: number;
  platePadX: number;
  platePadY: number;
}

export interface TextField {
  role: TextRole;
  text: string;
  style: TextStyle;
}

/**
 * One text on the timeline, in source time like a zoom.
 *
 * Pinned to the footage rather than to the output's clock: a title over a
 * moment stays over that moment when the clips before it are trimmed, and
 * goes with the footage when that stretch is cut.
 */
export interface TextSlice {
  id: string;
  /**
   * Where it is pinned, on the **recording's** clock.
   *
   * Anchored to the footage rather than to the finished film, so a title stays
   * over the moment it is about: trim the clip before it, reorder the clips,
   * and it travels with the shot it annotates. The same reasoning zooms are
   * stored this way — most texts here are a callout about what is on screen.
   */
  at: Ns;
  /**
   * How long it is on screen, in the **finished video**.
   *
   * The other clock, deliberately, and this pairing is the whole model. A
   * length in source time means "three seconds of the original recording",
   * which on an edit cut down to two-second clips is not a thing anybody
   * wanted: the bar took the width of whatever clip it landed on, the part
   * hanging past the clip sat in footage nobody would ever see, and the
   * entrance was spread over time that is never played.
   *
   * A length in project time is simply how long the viewer reads it for. It
   * spans a cut without noticing, and the entrance plays because project time
   * is continuous by definition.
   */
  length: Ns;
  /** Which template it was made from. Kept so the gallery can show it. */
  templateId: string;
  fields: TextField[];
  /** The block's centre, as fractions of the frame's width and height. */
  x: number;
  y: number;
  /** How wide a line may run before it wraps, as a fraction of the frame's
      width. */
  width: number;
  align: TextAlign;
  /** Between one field and the next, as a fraction of the shorter edge. */
  gap: number;
  enter: TextMotionId;
  exit: TextMotionId;
  enterMs: number;
  exitMs: number;
}

/**
 * One row of texts. Sorted by where each is pinned, and kept from overlapping
 * by the reducer — which, unlike the sanitiser, can see the edit a length is
 * measured against.
 */
export interface TextTrack {
  id: string;
  slices: TextSlice[];
}

/**
 * How many rows the timeline will stack.
 *
 * A row appears above the last one that holds a text, so the count only ever
 * grows by being used — this is where it stops.
 */
export const MAX_TEXT_TRACKS = 5;

/** How long a text is when it is first dropped on the timeline. */
export const DEFAULT_TEXT_LENGTH: Ns = 3_000_000_000;

/** The shortest a text may be made, in project time. */
export const MIN_TEXT_LENGTH: Ns = 200_000_000;

export const DEFAULT_TEXT_STYLE: TextStyle = {
  font: "system",
  weight: 700,
  italic: false,
  size: 0.06,
  color: "#ffffff",
  caps: false,
  tracking: 0,
  lineHeight: 1.2,
  strokeColor: "#000000",
  strokeWidth: 0,
  shadowColor: "rgba(0, 0, 0, 0.5)",
  shadowBlur: 0,
  shadowDy: 0,
  plateColor: null,
  plateRadius: 0.3,
  platePadX: 0.6,
  platePadY: 0.3,
};

/**
 * Repairs one field's style.
 *
 * Every number is clamped to what its control can produce, so a hand-edited
 * file cannot ask the rasteriser for a negative font size or a mile of
 * tracking. Strings are taken as they are: a colour the parser cannot read
 * draws transparent, which is visible and harmless.
 */
export function sanitiseTextStyle(stored: unknown, fallback: TextStyle): TextStyle {
  const style = (stored ?? {}) as Record<string, unknown>;
  const text = (key: string, or: string) =>
    typeof style[key] === "string" ? (style[key] as string) : or;

  return {
    font: text("font", fallback.font),
    weight: clamp(Math.round(number(style["weight"], fallback.weight) / 100) * 100, 100, 900),
    italic: typeof style["italic"] === "boolean" ? style["italic"] : fallback.italic,
    size: clamp(number(style["size"], fallback.size), 0.01, 0.5),
    color: text("color", fallback.color),
    caps: typeof style["caps"] === "boolean" ? style["caps"] : fallback.caps,
    tracking: clamp(number(style["tracking"], fallback.tracking), -0.1, 0.5),
    lineHeight: clamp(number(style["lineHeight"], fallback.lineHeight), 0.8, 2.5),
    strokeColor: text("strokeColor", fallback.strokeColor),
    strokeWidth: clamp(number(style["strokeWidth"], fallback.strokeWidth), 0, 0.2),
    shadowColor: text("shadowColor", fallback.shadowColor),
    shadowBlur: clamp(number(style["shadowBlur"], fallback.shadowBlur), 0, 0.5),
    shadowDy: clamp(number(style["shadowDy"], fallback.shadowDy), -0.3, 0.3),
    plateColor:
      style["plateColor"] === null
        ? null
        : typeof style["plateColor"] === "string"
          ? style["plateColor"]
          : fallback.plateColor,
    plateRadius: clamp(number(style["plateRadius"], fallback.plateRadius), 0, 2),
    platePadX: clamp(number(style["platePadX"], fallback.platePadX), 0, 2),
    platePadY: clamp(number(style["platePadY"], fallback.platePadY), 0, 2),
  };
}

function textRole(stored: unknown): TextRole {
  return stored === "overline" || stored === "subheading" || stored === "body" ? stored : "heading";
}

function textAlign(stored: unknown): TextAlign {
  return stored === "left" || stored === "right" ? stored : "center";
}

/**
 * Repairs a stored text.
 *
 * Null for one with nothing to draw: no fields, or a span clamping has
 * emptied. Its fields are kept as stored rather than reconciled with the
 * template, because the text in them is the user's — a template that has
 * since gained a field must not overwrite what was typed.
 */
function sanitiseText(stored: unknown, duration: Ns, index: number): TextSlice | null {
  const text = (stored ?? {}) as Record<string, unknown>;
  const source = (text["source"] ?? {}) as Record<string, unknown>;

  const fields = Array.isArray(text["fields"])
    ? (text["fields"] as unknown[]).map((field): TextField => {
        const entry = (field ?? {}) as Record<string, unknown>;
        return {
          role: textRole(entry["role"]),
          text: typeof entry["text"] === "string" ? entry["text"] : "",
          style: sanitiseTextStyle(entry["style"], DEFAULT_TEXT_STYLE),
        };
      })
    : [];
  if (fields.length === 0) return null;

  // Both shapes, because a project saved before the two clocks were separated
  // carries `source: { start, end }` with *both* on the recording's.
  //
  // The old end becomes the new length as it stands, rather than being measured
  // through the cuts it may cross. A text that spanned cut footage was being
  // drawn short and played wrong; giving it the length it was authored with is
  // the repair, not a change of mind about it.
  const at = clamp(number(text["at"], number(source["start"], 0)), 0, duration);
  const held = number(text["length"], number(source["end"], 0) - number(source["start"], 0));
  const length = Math.max(held, MIN_TEXT_LENGTH);
  if (!Number.isFinite(at) || !Number.isFinite(length)) return null;

  return {
    id: typeof text["id"] === "string" ? text["id"] : `text-${index}`,
    at,
    length,
    templateId: typeof text["templateId"] === "string" ? text["templateId"] : "title",
    fields,
    x: clamp(number(text["x"], 0.5), 0, 1),
    y: clamp(number(text["y"], 0.5), 0, 1),
    width: clamp(number(text["width"], 0.8), 0.1, 1),
    align: textAlign(text["align"]),
    gap: clamp(number(text["gap"], 0.02), 0, 0.2),
    enter: textMotion(text["enter"]),
    exit: textMotion(text["exit"]),
    enterMs: clamp(number(text["enterMs"], 500), 0, 3000),
    exitMs: clamp(number(text["exitMs"], 400), 0, 3000),
  };
}

/**
 * Repairs the stored rows of texts.
 *
 * The same rule as zooms within a row — sorted, and anything overlapping what
 * came before it dropped — and two more across rows: never more than
 * `MAX_TEXT_TRACKS`, and no empty row after the last one with something on
 * it, because an empty row is what the timeline conjures for itself.
 */
function sanitiseTexts(stored: unknown, duration: Ns): TextTrack[] {
  if (!Array.isArray(stored)) return [];

  const tracks = (stored as unknown[]).slice(0, MAX_TEXT_TRACKS).map((entry, row): TextTrack => {
    const track = (entry ?? {}) as Record<string, unknown>;
    const slices = (Array.isArray(track["slices"]) ? (track["slices"] as unknown[]) : [])
      .map((text, index) => sanitiseText(text, duration, row * 1000 + index))
      .filter((text): text is TextSlice => text !== null)
      .sort((a, b) => a.at - b.at);

    return {
      id: typeof track["id"] === "string" ? track["id"] : `texts-${row}`,
      // Only the pathological case is dropped here — two texts pinned to the
      // very same moment. Whether a row's texts *overlap* is a question about
      // the finished video, because that is where a length is measured, and
      // this function has the recording and not the edit. The reducer is where
      // it is answered, and it has the clips to answer it with.
      slices: slices.filter((text, index) => index === 0 || text.at > slices[index - 1]!.at),
    };
  });

  while (tracks.length > 0 && tracks[tracks.length - 1]!.slices.length === 0) tracks.pop();
  return tracks;
}

/**
 * Repairs the stored list of audio files.
 *
 * A file whose name is not a bare audio name is dropped rather than repaired:
 * it is the one string in a project that is joined onto a path, and a name
 * that is not one of ours is not a name to be cleaned up. One entry per file,
 * so a project hand-edited into listing the same song twice offers it once.
 */
function sanitiseMusicFiles(stored: unknown): MusicFile[] {
  if (!Array.isArray(stored)) return [];

  const seen = new Set<string>();
  const files: MusicFile[] = [];

  for (const value of stored as unknown[]) {
    const entry = (value ?? {}) as Record<string, unknown>;
    const file = typeof entry["file"] === "string" ? entry["file"] : "";
    // Either a name inside the recording or a reference to one of ours — see
    // `playableFile`. Checked rather than trusted, because a hand-edited
    // `project.json` is a thing that happens.
    if (!playableFile(file) || seen.has(file)) continue;
    seen.add(file);

    const duration = number(entry["duration"], 0);
    files.push({
      file,
      label: typeof entry["label"] === "string" && entry["label"] !== "" ? entry["label"] : file,
      duration: Number.isFinite(duration) ? Math.max(0, duration) : 0,
      ...(typeof entry["libraryId"] === "string" ? { libraryId: entry["libraryId"] } : {}),
    });
  }

  return files;
}

/**
 * Repairs the stored music row.
 *
 * Sorted, and anything overlapping what came before it dropped — the same rule
 * the zoom row follows, and for the same reason: two beds over one moment is
 * two songs at once, which no control in the editor could put right.
 *
 * Unlike the texts, the overlap *can* be settled here: a bed is measured in
 * project time at both ends, so nothing about the edit is needed to know
 * whether two of them collide.
 *
 * Not clamped against the edit's duration. A bed hanging past the end of the
 * video simply stops being heard, and clamping it would silently shorten
 * somebody's music the first time they trimmed the last clip and reopened.
 */
function sanitiseMusic(stored: unknown, files: readonly MusicFile[]): MusicSlice[] {
  if (!Array.isArray(stored)) return [];

  const beds = (stored as unknown[])
    .map((value, index): MusicSlice | null => {
      const bed = (value ?? {}) as Record<string, unknown>;
      const file = typeof bed["file"] === "string" ? bed["file"] : "";
      // A bed whose file this project does not list has nothing to play. It is
      // dropped rather than silenced: a bar on the row that can never make a
      // sound is worse than no bar at all.
      const known = files.find((entry) => entry.file === file);
      if (!known) return null;

      const at = Math.max(0, number(bed["at"], 0));
      const length = Math.max(MIN_MUSIC_LENGTH, number(bed["length"], known.duration));
      if (!Number.isFinite(at) || !Number.isFinite(length)) return null;

      return {
        id: typeof bed["id"] === "string" ? bed["id"] : `music-${String(index)}`,
        at,
        length,
        file,
        // Held inside the file, so a bed cannot begin past the end of its own
        // song — which plays as silence with the bar still on the row.
        offset: clamp(number(bed["offset"], 0), 0, Math.max(0, known.duration - 1)),
        volume: clamp(number(bed["volume"], 1), 0, MAX_MUSIC_VOLUME),
        muted: bed["muted"] === true,
        fadeIn: clamp(number(bed["fadeIn"], 0), 0, MAX_MUSIC_FADE),
        fadeOut: clamp(number(bed["fadeOut"], 0), 0, MAX_MUSIC_FADE),
        repeat: bed["repeat"] === true,
      };
    })
    .filter((bed): bed is MusicSlice => bed !== null)
    .sort((a, b) => a.at - b.at);

  return beds.filter(
    (bed, index) => index === 0 || bed.at >= beds[index - 1]!.at + beds[index - 1]!.length,
  );
}

export interface OutputSettings {
  fps: number;
  format: ExportFormat;
  /**
   * What the frame's *shorter* edge is scaled to, or null to export at the
   * frame's own size.
   *
   * The shorter edge rather than the height, for the same reason every geometry
   * setting is a fraction of it: "720p" has to mean the same amount of detail
   * whether the frame is 16:9 or 9:16, and pinning the height would make a
   * portrait export four times the pixels of a landscape one at the same label.
   */
  shortEdge: number | null;
}

/**
 * The largest shorter edge a GIF is written at.
 *
 * Not a limit of the encoder — it will write any size — but a GIF stores a
 * whole quantised frame each time, with no inter-frame prediction, so a minute
 * of 1080p is gigabytes. Enforced here rather than only in the dialog so a
 * project that arrives with a bigger size cannot start an export nobody would
 * have asked for.
 */
export const GIF_MAX_SHORT_EDGE = 720;

/**
 * The shorter edge a new project exports at, and in practice a 4K ceiling.
 *
 * `outputFrame` never upscales, so this is only ever a *cap*: a 1512×982
 * capture has a shorter edge of 982 and comes out at its own size exactly as
 * it did when the default was `null`. It bites on one thing, which is the one
 * thing it is for — a Retina capture of a large display, where "the frame's
 * own size" is 6014×3074. That is 18.5 megapixels, nine times a 1080p frame,
 * and the exporter decodes, composes and encodes every one of them in turn: an
 * hour of footage is hours of export, which is what it was reported as.
 *
 * Full is still on the row and still means what it says. It is the default
 * that changed, because the default is what somebody gets without choosing —
 * and a frame twice the area of 4K is not something to be given unasked.
 *
 * Only for projects made from here on. A stored `shortEdge` is read back as it
 * was written, `null` included: a setting somebody picked is theirs, and the
 * export dialog warns about the size instead of overruling it.
 */
export const DEFAULT_SHORT_EDGE = 2160;

/**
 * The frame an export is actually written at.
 *
 * Scaling here rather than anywhere downstream is what keeps the look intact:
 * `buildRenderPlan` is handed this size and lays the composition out inside it,
 * and every geometry setting is a fraction of the shorter edge — so a 720p
 * export is the same picture as the 1080p one, not a cropped or re-composed
 * version of it. Rescaling the plan's absolute pixels afterwards would be the
 * second implementation of the geometry that `shared/layout.ts` exists to
 * prevent.
 */
export function outputFrame(
  frame: { width: number; height: number },
  shortEdge: number | null,
): { width: number; height: number } {
  const shorter = Math.min(frame.width, frame.height);
  // Never upscaled: asking for 1080p from a 720p frame would spend four times
  // the encode on pixels that carry no more detail.
  if (!shortEdge || shortEdge >= shorter) {
    return { width: evenSize(frame.width), height: evenSize(frame.height) };
  }

  const scale = shortEdge / shorter;
  return {
    width: evenSize(frame.width * scale),
    height: evenSize(frame.height * scale),
  };
}

export interface Project {
  version: number;
  /** The manifest `id` this edits. A project beside a different recording is
      worth catching rather than silently applying. */
  recordingId: string;
  /**
   * What the library calls this recording. Absent means the folder's own name.
   *
   * Kept here rather than in the directory name so a rename never moves the
   * folder: `prequel-media://` URLs are built from its basename, `manifest.id`
   * repeats it, and the transcript is discarded when the two disagree. Renaming
   * on disk would invalidate all three to change a label.
   */
  name?: string;
  frame: { width: number; height: number; presetId: string | null };
  /** Every slice inherits from these. */
  defaults: SliceSettings;
  tracks: ProjectTrack[];
  /** Zoom spans, in source time. Sorted, and never overlapping. */
  zooms: ZoomSlice[];
  /**
   * What a zoom dropped on this project starts as.
   *
   * `DEFAULT_ZOOM` is still the floor underneath it — this only says where a
   * project disagrees, which is what lets a scene preset carry a zoom feel.
   *
   * Deliberately without a `before*` guard, unlike every other field added to a
   * project since: a zoom already on the timeline carries its own values and is
   * never read through this, so a default here cannot change how anything
   * already saved plays back. There is nothing to protect.
   */
  zoomDefaults: ZoomDefaults;
  /**
   * Rows of text overlays, the first nearest the clips. Each row is sorted
   * and never overlaps itself; rows may overlap each other freely — a higher
   * row draws over a lower one.
   */
  texts: TextTrack[];
  /**
   * The music row: beds laid under the finished film, in project time.
   *
   * Sorted by where each begins, and never overlapping — one row, because one
   * bed at a time is what a bed is. Empty on every project saved before the
   * row existed, which is exactly what they sounded like.
   */
  music: MusicSlice[];
  /**
   * Every audio file this recording has had brought into it, by name.
   *
   * Kept beside the beds rather than derived from them, so the picker can
   * still offer a file after the bed that referenced it has been pointed
   * somewhere else — "the other things I imported for this video" is the list
   * somebody is looking for, and a list that forgot a file the moment it
   * stopped being used would not be it.
   *
   * It is also where a file's length and its name live: a bed stores neither,
   * because two beds cut from one song must not be able to disagree about how
   * long the song is.
   */
  musicFiles: MusicFile[];
  /**
   * Marks drawn over a screenshot — arrows, boxes, freehand, highlighter.
   *
   * In drawing order, so a later mark covers an earlier one. Empty on every
   * recording and on every project saved before they existed.
   *
   * **Screenshots only**, and `shared/annotations.ts` says why: they are drawn
   * by one 2D painter the preview and the still export share, rather than by
   * the two rasterisers a plan goes through. A mark on a recording would show
   * in the preview and be missing from the export, so the editor does not offer
   * them on one — and this list stays empty there rather than being refused,
   * because a project is data and the editor is the thing with the rule.
   */
  annotations: Annotation[];
  output: OutputSettings;
  /**
   * Whether the microphone is cleaned up, and how hard.
   *
   * On the project rather than in `defaults.audio`, where every other sound
   * setting lives, because it is not a mix value: each level is a whole second
   * file written beside the recording, and one slice of a take cannot play a
   * different file from the next without the preview holding a decoder for
   * each. Recording-wide is also what somebody means by it.
   *
   * Absent on every project saved before this existed, which read back as
   * `"off"` — exactly what they sounded like.
   */
  micDenoise: MicDenoise;
  /**
   * The words as corrected in the captions panel, or null to caption from the
   * recording's own transcript.
   *
   * An overlay here rather than a rewrite of `transcript.json`: that file is
   * derived and regenerable, so an edit written into it would be lost the
   * moment the recording was transcribed again, and there would be nothing to
   * put back when Reset is pressed. Null rather than a copy of the generated
   * words, so "has this been edited" is one null check.
   */
  transcript: { words: TranscriptWord[] } | null;
}

// ── Defaults ────────────────────────────────────────────────────────────────

export const DEFAULT_LAYOUT: LayoutSettings = {
  preset: "over-padded",
  // The whole frame, which is what `custom` opens on if it is ever reached
  // from a preset that had the screen full-bleed. Only ever read there.
  screenX: 0.5,
  screenY: 0.5,
  screenWidth: 1,
  screenHeight: 1,
  screenOffsetX: 0,
  screenOffsetY: 0,
  // The whole recording, which is every project until the crop tool is used.
  screenCrop: 1,
  // Flat, unfocused, and inert at every one of these defaults — so a plan built
  // from a project that has never seen them is the plan it always was.
  focusMode: "none",
  focusX: 0.5,
  focusY: 0.5,
  // Getting on for half the shorter edge, which on a screenshot of a whole
  // display is about one window. Small enough to point at something, large
  // enough that what it points at can be read.
  focusSize: 0.44,
  focusMagnify: 1.8,
  focusBlur: 0.5,
  focusVignette: 0.35,
  screenRotateX: 0,
  screenRotateY: 0,
  screenPerspective: 0.5,
  screenRotation: 0,
  cameraVisible: true,
  cameraShape: "squircle",
  cameraWidth: 0.35,
  cameraHeight: 0.35,
  // The default arrangement floats the camera over the screen.
  cameraCard: false,
  cameraZoom: 1,
  // Bottom right, standing off both edges by about a sixteenth of the frame.
  //
  // The pointer spends most of a demonstration on the left and in the middle —
  // menus, sidebars, the thing being clicked — so the far corner is the one
  // least often in the way of the point being made.
  //
  // Read against `cameraHeight`, not on their own: the position is the bubble's
  // *centre*, so the margin is whatever is left after half a bubble. At 0.85
  // and this size the centre was past the point where a whole bubble still
  // fits, `cameraRect` clamped it, and it sat flush on the bottom edge with a
  // shadow it had nowhere to cast. Changing one of the three without the
  // others puts it back against the edge.
  cameraX: 0.87,
  cameraY: 0.77,
  cameraOffsetX: 0,
  cameraOffsetY: 0,
  cameraShrinkOnZoom: true,
  // Small enough to give the picture back a visible amount of room, large
  // enough that whoever is on camera is still legible rather than a thumbnail.
  cameraShrinkTo: 0.7,
  cameraMirror: true,
  // Straight, which is both the sensible default and what every project made
  // before the handle existed draws.
  cameraRotation: 0,
  // Nothing, and deliberately. A grade applied to somebody's face without being
  // asked for is a strong change to how a person looks, and the one effect in
  // here they would be right to be annoyed about finding switched on.
  cameraLook: "none",
  cameraLookStrength: 1,
  // Off, so every project saved before the matte existed reads back drawing
  // what it drew.
  cameraCutout: false,
  // In step with `cameraShape: "squircle"` above, because the shape control is
  // what writes this. The two have to open agreeing or the first touch of the
  // shape control would visibly re-round a bubble nobody had asked it to.
  cameraCornerRadius: 0.5,
  // No plate, for the reason the glass edge is `none`: a frame is a strong look
  // somebody chooses, and this is also what every project saved before frames
  // existed reads back as with no migration — `sanitiseProject` spreads the
  // file over these defaults and a bare bubble is what it drew.
  cameraFrame: "none",
  // No glass, for the reason the border is off: it is a look somebody chooses,
  // and `none` is also what every project saved before the rim existed reads
  // back as, with no migration — `sanitiseProject` spreads the file over these
  // defaults and a plain edge is what it drew.
  cameraEdge: "none",
  // A quarter of the camera's radius rolled over: enough to read as glass, and
  // no further in than it has to be.
  //
  // Lower than `loupeCurvature`, which is the same quantity on the lens, because
  // the two are not looked at the same way. A loupe is the thing being looked
  // at; a camera has somebody's face in it, and the fold is undivided by any
  // magnification here — so the same setting reaches further into the picture
  // and lands on the person rather than on the edge.
  cameraEdgeDepth: 0.25,
  // Enough to read as glass rather than as a soft edge, which is what the
  // numbers behind it were tuned to. The control is there for a look that wants
  // more of it, and for one that wants none.
  cameraEdgeFringe: 1,
  // Off, unlike the screen's border.
  //
  // The screen's earns its default by lifting a flat screenshot off a dark
  // wallpaper by catching its edge. A bubble is already an object with a
  // silhouette and a shadow, and a ring round a face that nobody asked for is
  // the first thing anybody turns back off. Off also means every project made
  // before this existed reads back unchanged with no migration: `sanitiseProject`
  // spreads what is on disk over these defaults, and zero is what it drew.
  cameraBorderWidth: 0,
  cameraBorderColor: "#ffffff",
  cameraBorderOpacity: 0.6,
  cursorVisible: true,
  // About the size the pointer appears on screen in a 1080p frame, so an export
  // looks like the recording rather than like a diagram of it.
  cursorSize: 0.035,
  // Enough to take the 30 Hz corners out of an ordinary move without the
  // pointer visibly trailing the hand that made it.
  cursorSmoothing: 0.4,
  // Enough to soften a fast flick without the pointer smearing while it is
  // being read. Deliberately below half a shutter: the pointer is the one thing
  // on screen a viewer is actively following, and a streak long enough to
  // notice is a streak long enough to lose it in.
  cursorMotionBlur: 0.4,
  // Higher than Smoothing and Motion blur's own defaults above: those two
  // erase a fault, so a little goes a long way, but a lean is meant to be
  // seen, and `TILT_MAX_DEG`/`TILT_REF_SPEED` are already the restrained
  // side of that — see `cursorTilt`'s own comment for why it never reaches
  // for the dart a full aim-along-the-path would draw.
  cursorTilt: 0.6,
  // Off in the shared fallback so projects written before cursor shadows stay
  // unchanged. `newProject` opts newer projects into the restrained default.
  cursorShadowOpacity: 0,
  cursorShadowBlur: 0.012,
  cursorShadowY: 0.006,
  // Only what a *new* project starts with. An existing `project.json` names its
  // own style and keeps it, so nobody's edit changes shape underneath them.
  cursorStyle: "modern-black",
  cursorName: "",
  cursorAutoHide: false,
  cursorHideAfter: 2,
  cursorHideWhileTyping: true,
  // Off, for the reason on the leaf: a recording keeps its chords, and
  // drawing them is a decision per video. Also what every project saved
  // before this existed drew, so there is no migration.
  keysVisible: false,
  // A cap about the height of a line of captions at the same frame size:
  // legible at a glance on a phone, and not a banner.
  keysSize: 0.045,
  // The bottom, which is where a viewer's eye already is on a captioned video
  // and where the menus a shortcut just opened are not.
  keysPosition: "bottom",
  keysPlate: "keys",
  // White lettering on the dark plate, which is the pair that reads on any
  // footage — see `keysColor`.
  keysColor: "#ffffff",
  // Enough plate to hold the lettering off the picture, little enough to see
  // the recording through it. A solid plate reads as a bar stuck on the video
  // rather than as something laid over it.
  keysOpacity: 0.62,
  // No mark. A choice like a filter is, and like a filter a new project starts
  // without one; and no `before*` guard is needed, because nothing is what
  // every project saved before this existed drew.
  clickEffect: "none",
  // White reads on a light page and a dark one. A brand colour is one picker
  // away.
  clickColor: "#ffffff",
  // About twice the pointer. Big enough to be seen on a phone, small enough
  // not to cover the thing that was clicked.
  clickSize: 0.08,
};

/** The wallpaper file main copies into a recording. */
export const WALLPAPER_FILE_NAME = "background.png";

/**
 * What a background falls back to when the desktop picture cannot be captured.
 *
 * Kept separate from `DEFAULT_BACKGROUND` because main substitutes it while
 * building a fresh project, and a missing image would otherwise render as a
 * flat placeholder that looks like a bug.
 */
export const FALLBACK_BACKGROUND: Background = {
  kind: "gradient",
  from: "#5433ff",
  to: "#20bdff",
  angle: 135,
};

export const DEFAULT_BACKGROUND: BackgroundSettings = {
  // A shipped picture rather than the user's own desktop.
  //
  // The desktop was the better idea — a recording sitting on the wallpaper it
  // was taken against reads as one image rather than a screenshot pasted onto
  // something — but capturing it is not reliable enough to open on. It depends
  // on finding the desktop behind every window, and when that fails the first
  // thing anyone sees is a blank frame. This is still there under `My
  // wallpaper` for anyone who wants it.
  //
  // Named rather than held, like every other picture of ours — the one every
  // recording opens on is the one that was worth not copying: it was on this
  // machine a hundred and seventy-eight times before the library existed. See
  // `shared/library.ts`.
  background: { kind: "image", source: "preset", path: libraryRef("backgrounds", "monterey.jpg") },
  // Sharp. The wallpaper is chosen to be looked at, and a recording that opened
  // on a blurred one would look like a picture that had failed to load.
  backgroundBlur: 0,
  padding: 0.06,
  cornerRadius: 0.02,
  // A hairline of white at low opacity, which is what a border is for here: it
  // lifts the picture off a dark wallpaper by catching its edge, rather than
  // drawing a frame round it. A solid one at full opacity reads as a border
  // *added to* the recording and is the first thing anybody turns back off.
  //
  // It needs somewhere to go — the border sits outside the picture, so at zero
  // padding it falls off the edge and a default that draws nothing would be
  // worse than no default at all. `padding` above is what makes room for it.
  borderWidth: 0.009,
  borderColor: "#ffffff",
  borderOpacity: 0.131,
  shadowOpacity: 0.45,
  shadowBlur: 0.05,
  shadowY: 0.015,
};

export const DEFAULT_WATERMARK: WatermarkSettings = {
  // None. A recording that opened with a mark on it would be putting somebody
  // else's logo on somebody's video.
  watermark: null,
  // Bottom right, standing off both edges — where a channel mark goes, and the
  // corner the pointer spends least time in. Read against the size below: the
  // position is the mark's *centre*, so the margin is whatever is left after
  // half of it.
  watermarkX: 0.88,
  watermarkY: 0.86,
  watermarkWidth: 0.12,
  watermarkHeight: 0.12,
  // Present but not shouting, which is what a watermark is for. Solid enough to
  // read on a busy frame, faint enough not to compete with the recording.
  watermarkOpacity: 0.75,
  // Square. See the note on the field: rounding a logo that is already the
  // shape it wants to be is the damaging default, not the safe one.
  watermarkRadius: 0,
  // All three off. A mark is the picture in its file until somebody says
  // otherwise — see the fields.
  watermarkBorderWidth: 0,
  watermarkBorderColor: "#ffffff",
  watermarkBorderOpacity: 1,
  watermarkShadow: 0,
};

export const DEFAULT_AUDIO: AudioSettings = {
  micVolume: 1,
  micMuted: false,
  systemVolume: 1,
  systemMuted: false,
  // Clicks on, typing off, for a new project. A click sound is a small thing
  // under a voice and shows the feature exists; a whole take of typing is a
  // choice of keyboard nobody has made yet, so it waits to be chosen. The
  // volume is kept at the level the switch will want when it is. Projects
  // saved before the fields existed stay silent — see `beforeSounds`.
  keySound: SOUND_OFF,
  keySoundVolume: 0.6,
  clickSound: "soft",
  clickSoundVolume: 0.5,
};

export const DEFAULT_CAPTIONS: CaptionSettings = {
  // On. A recording with a microphone transcribes itself when it is opened, so
  // by the time anyone looks there are captions to show — and a switch that is
  // off by default on a feature that ran anyway is friction for nothing.
  //
  // Only new projects. One saved before this keeps whatever it had, which is
  // what stops a build changing how somebody's finished edit looks.
  captionsOn: true,
  captionStyle: "blur",
  // SF, which is what captions were set in before the face was a choice — so
  // this changes nothing about a project that never touches it.
  captionFont: "system",
  // Broadcast subtitle proportions: about a twenty-fifth of the shorter edge.
  // Large enough to read on a phone, small enough that two lines do not take a
  // quarter of the frame. Only new projects get this — one saved before the
  // change keeps whatever size it was given.
  captionSize: 0.04,
  captionPlace: "bottom",
  captionOffset: 0.08,
  captionAccent: "#ffd60a",
  captionLines: 1,
};

export const DEFAULT_EFFECTS: EffectsSettings = {
  // None. A recording that opened wearing a CRT would be a bug report, and the
  // whole point of the section is that it is reached for deliberately.
  filter: null,
  // The rest are what the picker overwrites the moment a look is chosen — see
  // `FilterSpec.defaults`. They are here so the section is a complete object
  // even with no look on it, which is what keeps `key in overrides.effects`
  // answerable for every leaf.
  filterStrength: 0.5,
  filterVariant: "",
  filterScale: 0.01,
  filterAngle: 0,
  filterTint: "#ffffff",
  filterAnimated: false,
};

export const DEFAULT_SETTINGS: SliceSettings = {
  layout: DEFAULT_LAYOUT,
  background: DEFAULT_BACKGROUND,
  watermark: DEFAULT_WATERMARK,
  audio: DEFAULT_AUDIO,
  captions: DEFAULT_CAPTIONS,
  effects: DEFAULT_EFFECTS,
};

/**
 * Repairs a stored zoom list.
 *
 * Clamped to the recording, sorted, and stripped of anything that overlaps what
 * came before it. Overlaps are the one thing that cannot be rendered — two
 * zooms covering the same moment have no defined answer — so they are dropped
 * here rather than guarded at every point that reads the list.
 */
function zoomTarget(stored: unknown): ZoomSlice["target"] {
  return stored === "region" || stored === "typing" ? stored : "cursor";
}

/**
 * Repairs the part of a zoom that is a *look* rather than a shot.
 *
 * Its own function because two things read it: a zoom off `project.json`, and
 * the project's `zoomDefaults` — which is what a scene preset carries. One
 * clamp table rather than two, or a preset could come to hold a level no
 * control can produce and no zoom could ever have been dragged to.
 *
 * `fallback` is what an absent or unusable value lands on: `DEFAULT_ZOOM` for a
 * stored zoom, and the project's own defaults for one being dropped now.
 */
export function sanitiseZoomLook(stored: unknown, fallback: ZoomDefaults): ZoomDefaults {
  const zoom = (stored ?? {}) as Record<string, unknown>;

  // Only the two lenses by name; anything else is the camera move. A project
  // from before either existed carries nothing here and reads back as the shot
  // it was.
  //
  // Resolved before the object rather than inside it, because `loupeSize` is
  // clamped against it: a fisheye is allowed to run off the frame and a loupe
  // is not, and reading the raw field twice is how the two answers come to
  // disagree.
  const method: ZoomSlice["method"] =
    zoom["method"] === "loupe" || zoom["method"] === "fisheye" ? zoom["method"] : "camera";

  return {
    method,
    level: clamp(number(zoom["level"], fallback.level), 1, 8),
    speed: clamp(number(zoom["speed"], fallback.speed), 0, 5),
    // Both to the unit square. x because a bézier whose control points run
    // backwards is not a timing function — it doubles back, and a zoom that
    // briefly un-zooms mid-move is not something the control should be able to
    // ask for.
    //
    // y for two reasons that agree. A value past the ends is overshoot, which
    // would take the picture beyond the level the zoom says it reaches; and it
    // would put the handle outside the pad that sets it, so the control could
    // be dragged into a state it cannot then show. Anticipation and bounce are
    // a real look, but they need a taller pad and a level that means "peak"
    // rather than "arrival" — a bigger change than this one.
    easeInX: clamp(number(zoom["easeInX"], fallback.easeInX), 0, 1),
    easeInY: clamp(number(zoom["easeInY"], fallback.easeInY), 0, 1),
    easeOutX: clamp(number(zoom["easeOutX"], fallback.easeOutX), 0, 1),
    easeOutY: clamp(number(zoom["easeOutY"], fallback.easeOutY), 0, 1),
    // Past about thirty degrees the far edge is short enough that the
    // picture is more foreshortening than content.
    //
    // `tilt`, `yaw` and `depth` are what these three were called until they
    // were renamed for the axes they actually turn about. Read as a fallback
    // rather than migrated in place: a project is rewritten only when
    // something in it is edited, so a rename with no fallback would leave
    // every recording made before it silently flat — the values are still
    // there in the file, and nothing would be reading them.
    rotateX: clamp(number(zoom["rotateX"] ?? zoom["tilt"], fallback.rotateX), -45, 45),
    rotateY: clamp(number(zoom["rotateY"] ?? zoom["yaw"], fallback.rotateY), -45, 45),
    // Absent in every project written before this existed, which is what the
    // fallback is for: they read back at the distance they were drawn at.
    perspective: clamp(number(zoom["perspective"] ?? zoom["depth"], fallback.perspective), 0, 1),
    // Absent in every project written before this existed, and the default is
    // no vignette — so those all read back looking exactly as they did.
    vignette: clamp(number(zoom["vignette"], fallback.vignette), 0, 1),
    // Only `true` is on, so a missing key is off whatever the fallback says —
    // which is the one place a look deliberately does not inherit. A preset that
    // turned the depth-of-field on for every zoom afterwards would be a strong
    // effect arriving without being asked for, and it hides content.
    blur: zoom["blur"] === true,
    blurSafe: clamp(number(zoom["blurSafe"], fallback.blurSafe), 0.05, 0.9),
    blurStrength: clamp(number(zoom["blurStrength"], fallback.blurStrength), 0, 0.04),
    // The lens. Its floor is a glass big enough to hold a word of interface;
    // its ceiling is the method's, which `maxLensSize` decides.
    loupeSize: clamp(
      number(zoom["loupeSize"], fallback.loupeSize),
      0.15,
      // Against the method this zoom just resolved to, not the stored one: a
      // fisheye reads back at the width it was drawn at, and a loupe can never
      // come back wider than a loupe may be dragged to.
      maxLensSize(zoom["method"] === "fisheye" ? "fisheye" : "camera"),
    ),
    loupeCurvature: clamp(number(zoom["loupeCurvature"], fallback.loupeCurvature), 0, 1),
    loupeAberration: clamp(number(zoom["loupeAberration"], fallback.loupeAberration), 0, 1),
    loupeReflection: clamp(number(zoom["loupeReflection"], fallback.loupeReflection), 0, 1),
    loupeLight: clamp(number(zoom["loupeLight"], fallback.loupeLight), 0, 1),
    loupeBlur: clamp(number(zoom["loupeBlur"], fallback.loupeBlur), 0, 1),
  };
}

function sanitiseZooms(stored: unknown, duration: Ns): ZoomSlice[] {
  if (!Array.isArray(stored)) return [];

  const zooms = (stored as Record<string, never>[])
    .map((zoom, index) => ({
      id: typeof zoom?.["id"] === "string" ? (zoom["id"] as string) : `zoom-${index}`,
      source: {
        start: clamp(number((zoom?.["source"] as never)?.["start"], 0), 0, duration),
        end: clamp(number((zoom?.["source"] as never)?.["end"], 0), 0, duration),
      },
      target: zoomTarget(zoom?.["target"]),
      x: clamp(number(zoom?.["x"], DEFAULT_ZOOM.x), 0, 1),
      y: clamp(number(zoom?.["y"], DEFAULT_ZOOM.y), 0, 1),
      ...sanitiseZoomLook(zoom, DEFAULT_ZOOM),
    }))
    .filter((zoom) => zoom.source.end > zoom.source.start)
    .sort((a, b) => a.source.start - b.source.start);

  return nonOverlapping(zooms);
}

/**
 * A sorted list with everything that overlaps what was kept before it dropped.
 *
 * Against the last one *kept*, not the previous one in the list. Comparing
 * neighbours threw away a span that only overlapped one already discarded —
 * three zooms at 1–3, 2–5 and 4–6 lost the third, which touched nothing that
 * survived.
 */
function nonOverlapping<T extends { source: { start: Ns; end: Ns } }>(sorted: T[]): T[] {
  const kept: T[] = [];
  for (const entry of sorted) {
    const last = kept[kept.length - 1];
    if (!last || entry.source.start >= last.source.end) kept.push(entry);
  }
  return kept;
}

/**
 * What was recorded, as far as a fresh project's defaults care.
 *
 * Only consulted by `newProject`: a project on disk already has its answers.
 */
export interface SourceShape {
  /** A whole display, which opens full-bleed — see `newProject`. */
  fullScreen: boolean;
  /**
   * A screenshot, which opens as a padded card whatever was captured.
   *
   * Overrides `fullScreen`. A whole-screen *recording* opens full-bleed because
   * it is a demonstration and the padding only shrinks what is being
   * demonstrated; a screenshot is a picture somebody is about to put in a
   * document or a message, and the point of opening it here at all is the card
   * — the padding, the corner, the border and the shadow that make a flat
   * screen grab look like an object.
   */
  still: boolean;
  /**
   * A recorded window's screen track and its own corner radius, all in the
   * track's pixels. Null for a display, an area, and a window whose radius the
   * recorder could not read — the manifest leaves `corner_radius` out for all
   * three, and "not known" keeps the stock radius rather than squaring it off.
   */
  window: { width: number; height: number; cornerRadius: number } | null;
}

/**
 * What a fresh project should know about a recording, from its manifest.
 *
 * `area` and `window` both keep the card; only a whole screen drops it. A
 * window brings its corner radius along with the screen track's size, in the
 * same pixels, because the radius is meaningless without the picture it is a
 * fraction of. `screen` is the track as the editor will measure it — probed
 * where main can probe, the manifest's own numbers where it cannot — and it
 * has to be the same size the automatic frame is filled from, or the radius
 * is worked out for a picture of the wrong size.
 *
 * Here rather than beside either caller because two of them read a session
 * — main, and the gallery that cannot import `electron` — and "what shape is
 * the source" answered twice is answered differently eventually.
 */
export function sourceShape(
  source: SourceInfo,
  screen: { width: number | null; height: number | null } | undefined,
  /** Whether this session is a screenshot — `isStill` on the manifest. */
  still = false,
): SourceShape {
  const radius = source.corner_radius;
  const window =
    source.kind === "window" &&
    screen?.width != null &&
    screen.height != null &&
    typeof radius === "number" &&
    Number.isFinite(radius) &&
    radius >= 0
      ? { width: screen.width, height: screen.height, cornerRadius: radius }
      : null;
  return { fullScreen: source.kind === "display", still, window };
}

/**
 * A fresh project for a recording that has never been edited.
 *
 * The frame opens on `auto`, which carries no size of its own — the editor
 * fills it in from the screen track as soon as the recording is open. These
 * dimensions are only what it holds until then, and are what it keeps if the
 * recording turns out to have no screen track to measure.
 *
 * `fullScreen` opens a whole-screen recording without the card treatment. A
 * window or a region is an object with edges, and inset on a background it
 * reads as one; a whole screen already fills the frame it was recorded in, and
 * insetting it only shrinks the thing being demonstrated and puts a border of
 * desktop picture around a picture of a desktop. The corner radius goes with
 * the padding rather than staying behind — kept on a full-bleed picture it cuts
 * four notches out of the corners with the background showing through, which
 * looks like a bug rather than like a choice.
 *
 * A window opens rounded to its own corners. The capture leaves them
 * transparent and the file has them black, so a picture rounded less than the
 * window is shows a black wedge between its border and its edge — a pixel or
 * two on most windows at the stock radius, and more on a Tahoe window or at a
 * narrow padding, and either way the first thing anyone sees. Rounded to
 * match, the border hugs the window.
 */
/**
 * What a reader is asked for on a fresh recording.
 *
 * Addresses, money and credentials. Faces are off: they are a second pass over
 * every frame and most recordings have nobody in them, so the cost is paid by
 * everybody for the benefit of a few — and a face is the one category a user
 * can see for themselves without being told.
 */

export function newProject(
  recordingId: string,
  duration: Ns,
  source: SourceShape = { fullScreen: false, still: false, window: null },
  seams: readonly Ns[] = [],
): Project {
  const defaults = structuredClone(DEFAULT_SETTINGS);
  // New projects get a restrained lift from the recording without turning the
  // pointer into a sticker. Existing project files do not pass through this
  // factory, so their missing shadow fields remain off in `sanitiseProject`.
  defaults.layout.cursorShadowOpacity = 0.2;
  defaults.layout.cursorShadowBlur = 0.01;
  defaults.layout.cursorShadowY = 0.01;
  if (source.still) {
    // The padded card, and the only arrangement a screenshot is ever in: there
    // is no camera to place, so the rest of the picker is about something a
    // still does not have. `DEFAULT_BACKGROUND`'s padding and corner are what
    // it keeps — the stock card — rather than the full bleed a whole-screen
    // recording opens on.
    defaults.layout.preset = "screen-padded";
  } else if (source.fullScreen) {
    defaults.layout.preset = "over-full";
    defaults.background.padding = 0;
    defaults.background.cornerRadius = 0;
  } else if (source.window) {
    defaults.background.cornerRadius = windowCornerRadius(defaults, source.window);
  }

  return {
    version: PROJECT_VERSION,
    recordingId,
    frame: { width: 1920, height: 1080, presetId: DEFAULT_PRESET_ID },
    defaults,
    zooms: [],
    texts: [],
    music: [],
    musicFiles: [],
    annotations: [],
    zoomDefaults: { ...DEFAULT_ZOOM_LOOK },
    tracks: [
      {
        id: "composite",
        kind: "composite",
        // One slice per take, because a slice may never span a seam: a clip has
        // to resolve to exactly one file per kind, and one spanning a seam would
        // have to play two.
        slices: cutAtSeams(
          [{ id: "take", source: { start: 0, end: duration }, speed: 1, overrides: {} }],
          seams,
        ),
      },
    ],
    output: { fps: 60, format: "h264", shortEdge: DEFAULT_SHORT_EDGE },
    micDenoise: "off",
    transcript: null,
  };
}

/**
 * The window's corner radius as the fraction the background setting stores.
 *
 * Worked out through `placement`, the same arithmetic the plan draws with,
 * against the frame the editor is about to fill in — the recording's own size,
 * which is what `auto` resolves to. The picture is scaled into that frame by
 * the padding, so the radius scales with it, and the setting is that many
 * output pixels over the frame's shorter edge. Deriving it any other way is a
 * second answer to "how big is the picture", which is what the plan exists to
 * prevent.
 *
 * One source pixel is added before scaling. The measured radius is a whole
 * number of pixels and the window's edge is antialiased across one, so a mask
 * at exactly the radius leaves the blended hairline showing dark along the
 * arc; a pixel inside it does not.
 *
 * Only the default is set. Change the padding afterwards and the picture is a
 * different size while the fraction stays put — more rounding than the window
 * at a wider padding, which is harmless, and slightly less at a narrower one.
 * A slider that could not go below the window's radius would be the other
 * answer, and is not this one.
 */
function windowCornerRadius(
  defaults: SliceSettings,
  window: { width: number; height: number; cornerRadius: number },
): number {
  const frame = { width: evenSize(window.width), height: evenSize(window.height) };
  const placed = placement(
    frame,
    defaults.layout,
    defaults.background,
    { screen: window, camera: null },
    "screen",
  );
  if (!placed || placed.srcRect.width <= 0) return defaults.background.cornerRadius;

  const scale = placed.dstRect.width / placed.srcRect.width;
  const unit = Math.min(frame.width, frame.height);
  // Held to the slider's range, so the control reads the number in use.
  return clamp(((window.cornerRadius + 1) * scale) / unit, 0, 0.1);
}

// ── Inheritance ─────────────────────────────────────────────────────────────

/**
 * A slice's effective settings.
 *
 * One level, shallow merge per section. Anything deeper would make "overridden"
 * ambiguous, which is the whole reason the settings are flat.
 */
export function resolveSettings(
  defaults: SliceSettings,
  overrides: SliceOverrides | undefined,
): SliceSettings {
  return {
    layout: { ...defaults.layout, ...overrides?.layout },
    background: { ...defaults.background, ...overrides?.background },
    watermark: { ...defaults.watermark, ...overrides?.watermark },
    audio: { ...defaults.audio, ...overrides?.audio },
    captions: { ...defaults.captions, ...overrides?.captions },
    effects: { ...defaults.effects, ...overrides?.effects },
  };
}

/**
 * Which keys in a section this slice sets for itself.
 *
 * The single predicate behind the override dot, the per-control reset and the
 * section reset — so all three can never disagree about what is overridden.
 */
export function overriddenKeys<S extends SettingsSection>(
  overrides: SliceOverrides | undefined,
  section: S,
): Set<keyof SliceSettings[S]> {
  return new Set(Object.keys(overrides?.[section] ?? {}) as (keyof SliceSettings[S])[]);
}

/**
 * Sets one key as an override on a slice.
 *
 * Always records it, even when the value equals the default. Anything cleverer
 * means an edit the user made is silently not stored, and the next change to
 * the project defaults moves a slice they had already decided about.
 */
export function setOverride<S extends SettingsSection, K extends keyof SliceSettings[S]>(
  overrides: SliceOverrides,
  section: S,
  key: K,
  value: SliceSettings[S][K],
): SliceOverrides {
  return { ...overrides, [section]: { ...overrides[section], [key]: value } };
}

/** Clears one overridden key, so the slice follows the project default again. */
export function clearOverride<S extends SettingsSection>(
  overrides: SliceOverrides,
  section: S,
  key: keyof SliceSettings[S],
): SliceOverrides {
  const current = overrides[section];
  if (!current || !(key in current)) return overrides;

  const { [key as string]: _dropped, ...rest } = current as Record<string, unknown>;
  const next = { ...overrides };

  // An empty section is removed rather than left as `{}`, so "does this slice
  // override anything?" stays a simple emptiness check.
  if (Object.keys(rest).length === 0) delete next[section];
  else next[section] = rest as SliceOverrides[S];

  return next;
}

/** Clears a whole section's overrides. */
export function clearSection(overrides: SliceOverrides, section: SettingsSection): SliceOverrides {
  if (!overrides[section]) return overrides;
  const next = { ...overrides };
  delete next[section];
  return next;
}

export function hasOverrides(overrides: SliceOverrides | undefined): boolean {
  return Object.values(overrides ?? {}).some(
    (section) => section && Object.keys(section).length > 0,
  );
}

// ── Reading a stored project ────────────────────────────────────────────────

/**
 * Repairs a project read off disk.
 *
 * A hand-edited or partially-written `project.json` must not brick the editor:
 * anything unrecognised falls back to a default rather than throwing, and only
 * a version mismatch is fatal. Same posture as the preferences file.
 *
 * Returns null when the file cannot be used at all, so the caller can start
 * fresh instead of guessing.
 */
export function sanitiseProject(
  value: unknown,
  recordingId: string,
  duration: Ns,
  seams: readonly Ns[] = [],
): Project | null {
  if (typeof value !== "object" || value === null) return null;

  const stored = value as Partial<Project>;
  if (stored.version !== PROJECT_VERSION) return null;
  // A project beside a different recording would apply cuts measured against a
  // timeline this take does not have.
  if (stored.recordingId !== recordingId) return null;

  const fresh = newProject(
    recordingId,
    duration,
    { fullScreen: false, still: false, window: null },
    seams,
  );

  const width = evenSize(number(stored.frame?.width, fresh.frame.width));
  const height = evenSize(number(stored.frame?.height, fresh.frame.height));

  const slices = (stored.tracks?.[0]?.slices ?? [])
    .filter((slice): slice is Slice => typeof slice?.id === "string")
    .map((slice) =>
      // Through `withSkips` rather than taken as written: the holes come off
      // the disk, and every reader downstream — the strip, the player, the
      // exporter — assumes them sorted, inside the clip and clear of its
      // edges. Null is a clip with nothing left to play, which is dropped
      // below along with one that clamped to nothing.
      withSkips(
        {
          id: slice.id,
          source: {
            start: clamp(number(slice.source?.start, 0), 0, duration),
            end: clamp(number(slice.source?.end, duration), 0, duration),
          },
          // Absent on every project saved before speed existed, which must read
          // back at the rate it was recorded rather than silently sped up.
          speed: clamp(number(slice.speed, 1), MIN_SPEED, MAX_SPEED),
          overrides: migrateOverrides((slice.overrides ?? {}) as SliceOverrides),
        },
        (Array.isArray(slice.skips) ? slice.skips : []).map((skip) => ({
          start: clamp(number((skip as Skip | undefined)?.start, 0), 0, duration),
          end: clamp(number((skip as Skip | undefined)?.end, 0), 0, duration),
        })),
      ),
    )
    // A slice that survived clamping as empty cannot be drawn or rendered.
    .filter((slice): slice is Slice => slice !== null && slice.source.end > slice.source.start);

  // Cut at every seam the recording was extended at. A slice must resolve to
  // exactly one file per kind, so one spanning a seam would have to play two —
  // and what it actually did was play whichever take its start fell in, for its
  // whole length, which reads as the new footage never having been added.
  const whole = cutAtSeams(slices, seams);

  // The files before the beds: a bed naming a file this project does not list
  // has nothing to play, and `sanitiseMusic` needs the list to say so.
  const musicFiles = sanitiseMusicFiles(stored.musicFiles);

  return {
    version: PROJECT_VERSION,
    recordingId,
    // Optional, and left off entirely when it is not a usable string — a
    // project that never had one must keep reporting the folder's name rather
    // than an empty label.
    ...(typeof stored.name === "string" && stored.name.trim() !== ""
      ? { name: stored.name.trim() }
      : {}),
    frame: { width, height, presetId: stored.frame?.presetId ?? null },
    zooms: sanitiseZooms(stored.zooms, duration),
    zoomDefaults: sanitiseZoomLook(stored.zoomDefaults, DEFAULT_ZOOM),
    texts: sanitiseTexts(stored.texts, duration),
    musicFiles,
    music: sanitiseMusic(stored.music, musicFiles),
    annotations: sanitiseAnnotations(stored.annotations),
    defaults: {
      layout: {
        ...DEFAULT_LAYOUT,
        ...beforeShrinking(stored.defaults?.layout),
        ...beforeSmoothing(stored.defaults?.layout),
        ...beforeMotionBlur(stored.defaults?.layout),
        ...beforeTilt(stored.defaults?.layout),
        ...beforeCursorShadow(stored.defaults?.layout),
        ...beforeCameraRadius(stored.defaults?.layout),
        ...migrateLayout(stored.defaults?.layout),
      },
      background: { ...DEFAULT_BACKGROUND, ...stored.defaults?.background },
      // No `before*` guard: the default is no mark at all, which is exactly
      // what every project saved before this existed drew.
      watermark: { ...DEFAULT_WATERMARK, ...stored.defaults?.watermark },
      audio: {
        ...DEFAULT_AUDIO,
        ...beforeSounds(stored.defaults?.audio),
        ...stored.defaults?.audio,
      },
      captions: { ...DEFAULT_CAPTIONS, ...stored.defaults?.captions },
      effects: {
        ...DEFAULT_EFFECTS,
        ...stored.defaults?.effects,
        // Normalised to a look this build can draw, rather than left to fall
        // back at draw time. `filterSpec()` already answers with a real look or
        // none either way — what this stops is an unknown id sitting in the
        // stored defaults, where it would outlive the build that wrote it and
        // silently come back the day the name was reused for something else.
        filter: filterId(stored.defaults?.effects?.filter),
      },
    },
    tracks: [
      {
        id: "composite",
        kind: "composite",
        // Everything cut away is recoverable by adding slices back; a project
        // with none at all is not something the editor can show.
        slices: whole.length > 0 ? whole : fresh.tracks[0]!.slices,
      },
    ],
    output: outputSettings(stored.output),
    // Normalised rather than spread: a level this build does not know would
    // otherwise sit in the project asking main for a file that can never be
    // made, and the editor would spin on every open.
    micDenoise: MIC_DENOISE.includes(stored.micDenoise as MicDenoise)
      ? (stored.micDenoise as MicDenoise)
      : "off",
    transcript: sanitiseTranscriptEdit(stored.transcript),
  };
}

/**
 * Splits any slice that spans a seam, in place in the running order.
 *
 * The one rule that makes a per-slice segment lookup sound: a clip resolves to
 * exactly one file per kind from its start, so a clip that crossed a seam would
 * play the whole of itself out of the earlier take's file — which looks like
 * footage rather than like a bug, and is why this is enforced rather than
 * assumed. `trimSlice` clamps for the same reason; this covers a project written
 * before the rule and one edited by hand.
 *
 * Ids of the extra halves are derived from the original's so they stay stable
 * across a reload: an id that changed every open would break a selection the
 * moment the editor was reopened.
 */
export function cutAtSeams(slices: readonly Slice[], seams: readonly Ns[]): Slice[] {
  if (seams.length === 0) return slices.map((slice) => ({ ...slice }));

  return slices.flatMap((slice) => {
    const inside = seams
      .filter((seam) => seam > slice.source.start && seam < slice.source.end)
      .sort((a, b) => a - b);
    if (inside.length === 0) return [{ ...slice }];

    const edges = [slice.source.start, ...inside, slice.source.end];
    return edges.slice(0, -1).flatMap((start, index) => {
      // Each piece keeps the holes that fall in it. A hole across the seam is
      // clamped into both pieces by `withSkips`, which is right: the footage
      // either side of it is skipped either side of the seam too.
      const piece = withSkips(
        {
          ...slice,
          id: index === 0 ? slice.id : `${slice.id}-t${String(index)}`,
          source: { start, end: edges[index + 1]! },
        },
        slice.skips ?? [],
      );
      return piece ? [piece] : [];
    });
  });
}

/**
 * The edited words, or null when they cannot be used as they stand.
 *
 * All or nothing, the way `parseTranscript` treats the original: captions
 * built from the words that survived a filter would silently omit what was
 * said, which is worse than falling back to the generated transcript.
 */
function sanitiseTranscriptEdit(value: unknown): Project["transcript"] {
  if (typeof value !== "object" || value === null) return null;

  const stored = value as { words?: unknown };
  if (!Array.isArray(stored.words)) return null;
  if (!stored.words.every(isTranscriptWord)) return null;

  return { words: [...stored.words].sort((a, b) => a.at - b.at) };
}

/**
 * Switches the camera's shrink off for a project written before it existed.
 *
 * New projects start with it on — it is the better default and the reason it
 * was added. But `sanitiseProject` spreads what is on disk over
 * `DEFAULT_LAYOUT`, so a key nobody ever wrote takes that default, and every
 * recording already edited would come back with its bubble moving in a way its
 * author never asked for. The rule `perspective` and `vignette` were defaulted
 * by holds here too: a new field must read back the way the project looked when
 * it was saved.
 *
 * Deliberately *not* part of `migrateLayout`, which is also run over a slice's
 * overrides — writing the key there would make `key in overrides.layout` answer
 * yes for every slice, and the panel would show a shrink overridden on clips
 * that override nothing.
 */
function beforeShrinking(
  stored: Partial<LayoutSettings> | undefined,
): Partial<LayoutSettings> | undefined {
  if (!stored || "cameraShrinkOnZoom" in stored) return undefined;
  return { cameraShrinkOnZoom: false };
}

/**
 * Leaves the pointer unsmoothed in a project written before smoothing existed.
 *
 * `beforeShrinking`'s rule, for the same reason: a new default that changes how
 * an edit already on disk plays back is a project that came back different from
 * the one its author saved. New recordings get the smoothing; an old one is one
 * slider away from it.
 */
function beforeSmoothing(
  stored: Partial<LayoutSettings> | undefined,
): Partial<LayoutSettings> | undefined {
  if (!stored || "cursorSmoothing" in stored) return undefined;
  return { cursorSmoothing: 0 };
}

/**
 * Leaves the pointer sharp in a project written before motion blur existed.
 *
 * `beforeSmoothing`'s rule, and for the third time the same reason: a new
 * default that changes how an edit already on disk plays back is a project that
 * came back different from the one its author saved. New recordings get the
 * blur; an old one is one slider away from it.
 */
function beforeMotionBlur(
  stored: Partial<LayoutSettings> | undefined,
): Partial<LayoutSettings> | undefined {
  if (!stored || "cursorMotionBlur" in stored) return undefined;
  return { cursorMotionBlur: 0 };
}

/**
 * Leaves the pointer upright in a project written before it could lean.
 *
 * `beforeMotionBlur`'s rule, for the fourth time the same reason: a new
 * default that changes how an edit already on disk plays back is a project
 * that came back different from the one its author saved. New recordings get
 * the lean; an old one is one slider away from it.
 */
function beforeTilt(
  stored: Partial<LayoutSettings> | undefined,
): Partial<LayoutSettings> | undefined {
  if (!stored || "cursorTilt" in stored) return undefined;
  return { cursorTilt: 0 };
}

/**
 * Leaves the pointer shadow off in a project written before cursor shadows
 * existed.
 *
 * New projects start with a restrained shadow, but spreading a new default
 * over an old project would change every existing export without anybody
 * touching the cursor panel. The opacity is the switch, so only it needs a
 * hold; the new blur and offset are harmless while that switch is zero.
 */
function beforeCursorShadow(
  stored: Partial<LayoutSettings> | undefined,
): Partial<LayoutSettings> | undefined {
  if (!stored || "cursorShadowOpacity" in stored) return undefined;
  return { cursorShadowOpacity: 0 };
}

/**
 * Keeps typing and click sounds off in projects written before they existed.
 *
 * `beforeCursorShadow`'s rule: the default is on for a *new* project, and
 * spreading that over an old one would put keystrokes into the next export of
 * every recording somebody had already finished, without them touching the
 * Audio panel. The two profile fields are the switches, so only they need a
 * hold; the volumes are harmless while the switches are off.
 */
function beforeSounds(
  stored: Partial<AudioSettings> | undefined,
): Partial<AudioSettings> | undefined {
  if (!stored || "keySound" in stored) return undefined;
  return { keySound: SOUND_OFF, clickSound: SOUND_OFF };
}

/**
 * Gives the bubble the radius its shape used to imply.
 *
 * `beforeShrinking`'s rule again, and the one case where it is not about a
 * default being wrong: the radius used to be *computed* from `cameraShape` on
 * every frame, so a project on disk has no radius of its own at all. Spreading
 * `DEFAULT_LAYOUT` over it would hand a `rounded` bubble the squircle's half,
 * which is a camera that comes back visibly a different shape from the one its
 * author saved.
 *
 * `SHAPE_RADIUS` is the same table the old computation used, so every existing
 * project reads back drawing exactly as it did.
 *
 * Deliberately not part of `migrateLayout`, which is also run over a slice's
 * overrides — writing the key there would make `key in overrides.layout` answer
 * yes for every slice, and the panel would show a radius overridden on clips
 * that override nothing.
 */
function beforeCameraRadius(
  stored: Partial<LayoutSettings> | undefined,
): Partial<LayoutSettings> | undefined {
  if (!stored || "cameraCornerRadius" in stored) return undefined;
  const shape = stored.cameraShape;
  return {
    cameraCornerRadius:
      shape !== undefined && shape in SHAPE_RADIUS
        ? SHAPE_RADIUS[shape]
        : DEFAULT_LAYOUT.cameraCornerRadius,
  };
}

/**
 * Reads a layout block written before the composition became an arrangement.
 *
 * The version is deliberately *not* bumped for this: `sanitiseProject` treats a
 * mismatch as unusable and starts fresh, so a bump would throw away every
 * project on disk to rename two keys. The old names are read here instead and
 * translated, and the new ones win wherever both are present.
 *
 * Returns a partial, because it is spread over `DEFAULT_LAYOUT` — a key nobody
 * ever wrote must fall through to its default rather than arrive as undefined.
 *
 * It is also where a key that has been *removed* is stripped, for the same
 * reason and without a version bump.
 */
function migrateLayout(
  stored: Partial<LayoutSettings> | undefined,
): Partial<LayoutSettings> | undefined {
  if (!stored) return stored;

  const legacy = stored as Partial<LayoutSettings> & {
    screenFit?: unknown;
    cameraSize?: unknown;
  };
  const migrated: Partial<LayoutSettings> = { ...stored };
  delete (migrated as { screenFit?: unknown }).screenFit;
  delete (migrated as { cameraSize?: unknown }).cameraSize;
  // The screen's own zoom, removed once the zoom moments made it a second
  // answer to the same question. Dropped rather than left to sit unread: a
  // slice that overrode it would otherwise keep `key in overrides.layout`
  // answering yes for a setting no control can reach, and the Screen section
  // would offer a Reset for something invisible.
  delete (migrated as { screenZoom?: unknown }).screenZoom;

  // The face the key caps were drawn in, removed once there was only ever one
  // answer: a shortcut is a keyboard legend, and a keyboard legend is the
  // system face. Dropped rather than left to sit unread, for the reason above
  // — a slice that overrode it would keep `key in overrides.layout` answering
  // yes for a setting no control can reach.
  delete (migrated as { keysFont?: unknown }).keysFont;

  // Arrangements that have been taken out of the grid. Translated rather than
  // left to sit on disk: `layoutBoxes` answers for the arrangements that exist,
  // and a project naming one that does not gets no boxes at all — a recording
  // that opens showing nothing, which reads as lost footage rather than as a
  // removed preset. Each lands on the survivor it differed from least.
  const removed: Record<string, LayoutPreset> = {
    "beside-flush": "beside",
    "split-stacked": "stacked",
    // The frame cut in two equal halves, taken out of the grid once the filled
    // pair arrived: both are two pictures run to the full height of the frame
    // and both crop to fill, and the only thing the halves added was a camera
    // exactly as wide as the recording — which at a frame's width is a person
    // the size of what they are demonstrating.
    //
    // The filled pair is offered only in a frame wider than it is tall, where
    // the halves were offered in any. A project that was holding one in a
    // vertical frame lands there and is moved on to `over-padded` by `framed`,
    // which is the same path a column switched into a vertical frame takes.
    split: "beside-fill",
  };
  const replacement = removed[legacy.preset as string];
  if (replacement !== undefined) migrated.preset = replacement;

  if (migrated.preset === undefined && legacy.screenFit !== undefined) {
    const full = legacy.screenFit === "cover";
    // A hidden camera becomes the screen-only arrangement rather than an
    // `over-*` one with the bubble switched off. Both draw the same picture,
    // but only one of them lights the cell in the picker that matches it.
    migrated.preset =
      legacy.cameraVisible === false
        ? full
          ? "screen-full"
          : "screen-padded"
        : full
          ? "over-full"
          : "over-padded";
  }

  // `cameraSize` was the bubble's height whatever its shape, and the width came
  // from the shape. The width is stored now, so it has to be worked out once,
  // here. The camera's real proportions are not known when a file is read off
  // disk — 16:9 is what all but a handful of webcams record, and being wrong
  // costs a `wide` bubble a few per cent of its width.
  if (typeof legacy.cameraSize === "number") {
    const height = legacy.cameraSize;
    if (migrated.cameraHeight === undefined) migrated.cameraHeight = height;
    if (migrated.cameraWidth === undefined) {
      migrated.cameraWidth = legacy.cameraShape === "wide" ? (height * 16) / 9 : height;
    }
  }

  return migrated;
}

/** The same translation, for the keys a slice set for itself. */
function migrateOverrides(overrides: SliceOverrides): SliceOverrides {
  if (!overrides.layout) return overrides;

  const layout = migrateLayout(overrides.layout);
  // An empty block would make `key in overrides.layout` answer "yes, something"
  // for a slice that overrides nothing, which is the one thing the flat-leaf
  // rule exists to keep true.
  if (!layout || Object.keys(layout).length === 0) {
    const { layout: _dropped, ...rest } = overrides;
    return rest;
  }

  return { ...overrides, layout };
}

/** Repairs the output block, keeping the format and its limits consistent. */
function outputSettings(stored: Partial<OutputSettings> | undefined): OutputSettings {
  // `codec` is what `format` was called before GIF joined it. Read as a
  // fallback so a project written by an older build keeps its HEVC choice
  // rather than quietly reverting to H.264.
  const format = exportFormat(stored?.format ?? (stored as { codec?: unknown } | undefined)?.codec);

  const shortEdge =
    typeof stored?.shortEdge === "number" ? clamp(Math.round(stored.shortEdge), 64, 4320) : null;

  return {
    fps: clamp(number(stored?.fps, 60), 1, 120),
    format,
    shortEdge:
      format === "gif" ? Math.min(shortEdge ?? GIF_MAX_SHORT_EDGE, GIF_MAX_SHORT_EDGE) : shortEdge,
  };
}

/** Narrows a stored string to a format, defaulting to the one everything plays. */
function exportFormat(value: unknown): ExportFormat {
  return value === "hevc" || value === "gif" ? value : "h264";
}

function number(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
