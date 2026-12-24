import { useEffect, useRef, useState, type Dispatch } from "react";

import type { Annotation, AnnotationKind } from "../../../shared/annotations";
import { MASK_STRENGTH } from "../../../shared/annotations";
import { captionStyle } from "../../../shared/captions";
import {
  KEY_PLATES,
  KEY_PLATE_IDS,
  keyPlate,
  keySizeLeaf,
  keySizeSlider,
  type KeyPlate,
  type KeyPosition,
} from "../../../shared/keystrokes";
import { clickEffect, clickEffectId } from "../../../shared/click-effects";
import { cursorArrivesWith, cursorReach, cursorStyle, cursorTag } from "../../../shared/contract";
import type { SpeechLanguage } from "../../../shared/contract";
import { MAX_NAME } from "./cursorTag";
import {
  FILTER_SCALE_MAX,
  FILTER_SCALE_MIN,
  FILTERS,
  filterSpec,
  READY,
  type FilterId,
  type FilterParam,
  type FilterSpec,
} from "../../../shared/filters";
import {
  cameraFloats,
  cameraFollows,
  fillsTheFrame,
  FLUSH_CAMERA_RADIUS,
  FLUSH_PADDING,
  FLUSH_RADIUS,
  flushPair,
  LEAN_PADDING,
  screenYawFor,
  shapeAspect,
  type Size,
} from "../../../shared/layout";
import type { TrackKind } from "../../../shared/manifest";
import {
  CLICK_SOUNDS,
  clickSoundId,
  DEFAULT_CURSOR_NAME,
  DEFAULT_BACKGROUND,
  DEFAULT_LAYOUT,
  KEY_SOUNDS,
  keySoundId,
  LENS_FIGURES,
  isLens,
  maxLensSize,
  SPEED_STOPS,
  speedLeaf,
  speedSlider,
  SHAPE_RADIUS,
  SOUND_OFF,
  overriddenKeys,
  type Background,
  type BackgroundSettings,
  type CameraEdge,
  type CameraShape,
  type CaptionPlace,
  type CaptionSettings,
  type FocusMode,
  type LayoutPreset,
  type AudioSettings,
  type LayoutSettings,
  type MicDenoise,
  type SettingsSection,
  type SliceSettings,
  type TextStyle,
  type ZoomSlice,
  WALLPAPER_FILE_NAME,
} from "../../../shared/project";
import { FISHEYE_FOV_MAX, FISHEYE_FOV_MIN, LOUPE_HASTE } from "../../../shared/layout";
import type { WallpaperCatalogue, WallpaperSpec } from "../../../shared/wallpapers";
import type { Backgrounds } from "./useBackgrounds";
import { cameraShapeChoice, cameraShapePatch } from "./cameraShape";
import { CameraLookPicker } from "./controls/CameraLookPicker";
import { CameraShapePicker } from "./controls/CameraShapePicker";
import { CameraMap } from "./controls/CameraMap";
import { CaptionEditor, type CaptionEditing } from "./CaptionEditor";
import { CaptionStylePicker } from "./controls/CaptionStylePicker";
import { useTooltip } from "../components/Tooltip";
import { cn } from "../lib/cn";
import { ClickEffectPicker } from "./controls/ClickEffectPicker";
import { CursorPicker } from "./controls/CursorPicker";
import { EasingPad } from "./controls/EasingPad";
import { FontPicker } from "./controls/FontPicker";
import { Field, Section } from "./controls/Field";
import { MusicPanel, type MusicState } from "./MusicPanel";
import { LayoutPicker } from "./controls/LayoutPicker";
import { Dial } from "./controls/Dial";
import { PerspectivePlate } from "./controls/PerspectivePlate";
import {
  AberrationIcon,
  AngleIcon,
  AudioIcon,
  GlassEdgeIcon,
  KeyPlateIcon,
  FisheyeIcon,
  GlassIcon,
  GlassLightIcon,
  ImageIcon,
  LookIcon,
  PushInIcon,
  ReflectionIcon,
  BackIcon,
  BlurIcon,
  ArrowToolIcon,
  BorderIcon,
  BoxToolIcon,
  CameraIcon,
  CaptionsIcon,
  LanguageIcon,
  ClickMarkIcon,
  CircleIcon,
  ClockIcon,
  CloseIcon,
  CursorIcon,
  CutoutIcon,
  KeyboardIcon,
  MouseIcon,
  MoveIcon,
  NoneIcon,
  TextIcon,
  DepthIcon,
  DropletIcon,
  EllipseToolIcon,
  EyeIcon,
  FilterIcon,
  EyeOffIcon,
  FillIcon,
  FocusIcon,
  FontIcon,
  LayoutIcon,
  LeanIcon,
  LevelIcon,
  LinesIcon,
  HighlighterToolIcon,
  LineToolIcon,
  MicIcon,
  MusicIcon,
  WandIcon,
  MirrorIcon,
  RotateIcon,
  OffsetIcon,
  OpacityIcon,
  PaddingIcon,
  PenToolIcon,
  PencilIcon,
  MaskToolIcon,
  PanXIcon,
  PanYIcon,
  PerspectiveIcon,
  PlaceIcon,
  PortraitIcon,
  AddPresetIcon,
  ApplyAllIcon,
  CornerRadiusIcon,
  PresetsIcon,
  ResetIcon,
  ReturnIcon,
  WatermarkIcon,
  RoundedIcon,
  ScissorsIcon,
  ScreenIcon,
  ShadowIcon,
  ShadowOffsetIcon,
  SizeIcon,
  SmoothingIcon,
  SpeakerIcon,
  WaveformIcon,
  SpeedIcon,
  SquircleIcon,
  BlobIcon,
  TrashIcon,
  UndoIcon,
  StrengthIcon,
  TiltIcon,
  TypingIcon,
  VignetteIcon,
  WideIcon,
  YawIcon,
  ZoomIcon,
  ZoomOutIcon,
  ZoomInIcon,
} from "./icons";
import {
  ColorField,
  CONTROL_H,
  Dropdown,
  PushRow,
  percent,
  Segmented,
  Slider,
  SLIDE_MS,
  Tabs,
  PlaySampleButton,
  ToggleField,
  useTravelling,
} from "./controls/inputs";
import { GradientSwatches, ImageSwatches, SolidSwatches } from "./controls/Swatches";
import { PatternPalettes, PatternSwatches } from "./controls/PatternSwatches";
import { DEFAULT_GRADIENT_ANGLE } from "../../../shared/presets";
import { ScenePresetCard } from "./controls/ScenePresetCard";
import { PushedProvider, usePushedView } from "./controls/PushedView";
import { FLOATING } from "./surfaces";
import type { ScenePreset } from "../../../shared/scene-presets";
import {
  activeSettings,
  findMusic,
  findText,
  selectedSlice,
  slicesOf,
  type EditorAction,
  type EditorState,
  type SettingsPart,
} from "./state";
import {
  TEXT_TABS,
  TextStylePanel,
  TextMotionPanel,
  TextContentPanel,
  TextPositionPanel,
  type TextPatch,
  type TextTabId,
} from "./TextPanels";
import type { Fonts } from "./useFonts";
import type { FontPreview } from "./fontPreview";

export interface InspectorProps {
  state: EditorState;
  dispatch: Dispatch<EditorAction>;
  /** Which tracks the recording actually has, so absent ones are not offered. */
  present: Set<TrackKind>;
  /**
   * Whether the clip being edited has a camera of its own.
   *
   * Separate from `present`, which answers for the whole recording and is the
   * right answer everywhere else. An imported video has no camera track, so the
   * arrangements made of nothing but the camera are not offered on it — see
   * `cameraOnClip` in `Editor.tsx`.
   */
  cameraOnClip: boolean;
  /** Whether the pointer is a layer here, or already part of the picture. */
  hasCursor: boolean;
  /**
   * Whether the recording saw any presses. Opens the Cursor panel on its own:
   * a click mark goes on the picture, so a recording with the pointer baked
   * into its frames can still wear one.
   */
  hasClicks: boolean;
  /** Whether the recording kept any shortcut chords, for the Keyboard section. */
  hasShortcuts: boolean;
  /**
   * Whether this is a screenshot rather than a recording.
   *
   * Two things read it, and both are about words rather than controls: the
   * panel that dresses the picture is called Recording on a take and is not one
   * here, and the speed inside it is a rate for something that plays. Every
   * other difference falls out of the tracks a still does not have — no camera,
   * no pointer layer, nothing to caption — so there is nothing else to say.
   */
  still: boolean;
  /**
   * Whether the recording noted any key presses, so there is a keyboard sound
   * to offer. False for a take made with the Keyboard switch off, and for
   * every take made before presses were noted.
   *
   * Not `hasShortcuts`. That one is the chords, which are what the Keyboard
   * panel *draws*; this is every press, which is what it makes a sound for.
   * Somebody typing prose has the second and none of the first.
   */
  hasKeys: boolean;
  /**
   * Whether there is anything here to caption: a microphone, or a clip imported
   * into the recording — see `speechSegments`. Never the system audio of a take
   * that was recorded, which is whatever was coming out of the speakers.
   */
  hasSpeech: boolean;
  /**
   * How the microphone clean-up is getting on — see `useCleanMic`.
   *
   * The level itself is read off the project, like the frame: it is one
   * setting for the whole recording rather than a per-clip override.
   */
  denoise: { working: boolean; error: string | null };
  /**
   * Plays one voice of a profile, so a keyboard can be heard as it is chosen
   * rather than only once the edit is playing.
   */
  onAudition: (bus: "keys" | "clicks", profile: string) => void;
  /**
   * Plays a profile's whole demo at `volume` — the play button on each row of
   * a sound picker, for hearing a keyboard without choosing it.
   */
  onPlaySample: (profile: string, volume: number) => void;
  /** How the transcript is doing, so the captions panel can offer to make one. */
  captions: CaptionsState;
  /** The hosted background catalogue, or the shipped presets as a fallback. */
  backgrounds: Backgrounds;
  /** The background being downloaded, so its swatch can say so. */
  pendingBackground: string | null;
  /** The styles and palettes the pattern picker offers. */
  wallpapers: WallpaperCatalogue;
  /** The pattern being drawn, so its swatch can say so. */
  pendingPattern: WallpaperSpec | null;
  /** Output size, so the camera map can take the frame's own proportions. */
  frame: Size;
  /** The faces a text can be set in, and how to load one. */
  fonts: Fonts;
  /** The camera track's own dimensions, or null when there is no camera. */
  cameraSource: Size | null;
  /** Whether the camera came with a person matte, which the cutout needs. */
  cameraMatte: boolean;
  /**
   * Whether the recording fitted an outline, which the shape that follows
   * somebody needs.
   *
   * Its own answer rather than `cameraMatte`: the two were written at different
   * times, so a recording can have the mask and not the outline. Reading one for
   * the other would offer a shape that renders as a plain circle.
   */
  cameraBlobs: boolean;
  /**
   * Play the selected zoom's span once, to show what a control just changed.
   *
   * Called on every change and expected to settle on its own: the panel does not
   * know when a drag has finished, and a slider is a stream of changes rather
   * than one.
   */
  onPreviewZoom: () => void;
  /**
   * Play the selected text's entrance, exit or both, to show what a control
   * just changed. Debounced by the caller, like `onPreviewZoom`.
   */
  onPreviewText: (part: "enter" | "exit" | "all") => void;
  /**
   * Stand a hovered face in for the one the project carries, or clear it.
   *
   * Not `onPreviewText`'s sibling despite the name: that one replays a motion
   * the panel has already committed, and this one shows something the project
   * does not say. The editor holds it beside the project rather than in it —
   * see `FontPreview`.
   */
  /** The camera look to draw instead of the chosen one while a row is hovered. */
  onPreviewCameraLook: (id: string | null) => void;
  /**
   * What to draw instead of the chosen thing while a row of a list is hovered,
   * as the leaves picking it would write.
   *
   * A patch rather than a name, unlike the look's: these are not one leaf
   * each. A camera frame moves the bubble's proportions as well as its
   * outline, a plain shape its roundness too, and a pointer that arrives with
   * a mark writes that mark — so what the preview has to show is the whole
   * write and not the choice behind it.
   *
   * One prop for every such list. The camera shapes and the pointer styles
   * both come through here.
   */
  onPreviewLayout: (patch: Partial<LayoutSettings> | null) => void;
  onPreviewFont: (preview: FontPreview | null) => void;
  onPickWallpaper: () => void;
  onPickImage: () => void;
  /** Opens the file picker for a logo, and copies it into the recording. */
  onPickWatermark: () => void;
  onPickPreset: (file: string) => void;
  /** Draws a pattern at the frame's size and puts it behind the recording. */
  onPickPattern: (spec: WallpaperSpec) => void;
  /**
   * A file inside the recording, as something the renderer can load.
   *
   * One resolver rather than a URL for each picture. Three panels want one —
   * the desktop picture on its swatch, the pointer images on theirs, the
   * background behind every layout thumbnail — and which files those are is
   * decided by `CURSOR_STYLES`, by what the user dropped in, and by the
   * arrangement being drawn. None of that should reach this list of props.
   */
  fileUrl: (file: string) => string;
  /**
   * Put the panel away and drop the selection with it.
   *
   * Both, because they are one thing to the person doing it: the panel is only
   * ever showing something because that thing is selected, and leaving a clip
   * selected behind a closed panel leaves the timeline lit up over an editor
   * with no visible way to change it.
   */
  onClose: () => void;
  /**
   * Which panel is showing.
   *
   * Held by the editor rather than here, and for the same reason `panelOpen` is:
   * clicking the camera in the preview has to be able to open the Camera panel,
   * and a tab that lived in this component could only ever be set by this
   * component. Kept as one value with the rail rather than a "go here" request
   * alongside local state, because two sources for one answer is how a rail
   * comes to disagree with the panel under it.
   *
   * A tab naming a category this recording does not have is tolerated — see
   * `active` — so nothing outside has to know which categories exist.
   */
  tab: CategoryId;
  onTab: (tab: CategoryId) => void;
  /**
   * The saved looks, and what may be done with them.
   *
   * Bundled for the reason `captions` and `editing` are: every one of these
   * reaches something outside the reducer — the catalogue over IPC, the
   * preview's frame grab, the recording directory a wallpaper is fetched into —
   * and threading six props for one panel would put that knowledge here.
   */
  presets: PresetsState;
  /**
   * The music library, and what the music panel may do with it.
   *
   * Bundled for the reason `presets` is: every one of its callbacks reaches
   * something outside the reducer — the library over IPC, a file dialog, the
   * recording's own directory.
   */
  music: MusicState;
  /**
   * The words, and what the captions editor may do to them.
   *
   * Bundled for the reason `captions` is: the words are derived from the
   * session's transcript and the project together, and every one of the
   * callbacks reaches the playback clock, which lives outside the reducer.
   */
  editing: CaptionEditing;
}

/** What the presets panel shows, and what pressing a card does. */
export interface PresetsState {
  /** The ones saved on this machine, newest first. */
  mine: ScenePreset[];
  /** The id of the look whose wallpaper is being fetched, if any. */
  applying: string | null;
  /** False while there is nothing on screen to take a card from. */
  canSave: boolean;
  onApply: (preset: ScenePreset) => void;
  onSave: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}

/**
 * What the captions panel needs to know about the transcript, and how to start
 * one.
 *
 * Passed in rather than read here for the reason `hasCursor` is: the transcript
 * belongs to the session, and the session is deliberately not in `EditorState`.
 */
export interface CaptionsState {
  /** True once there is a usable transcript on disk. */
  ready: boolean;
  /** Non-null while one is being made. 0-1, or null when the stage has no measure. */
  progress: number | null;
  /** What is happening. */
  stage: "idle" | "preparing" | "transcribing" | "failed";
  /** Why the attempt failed, if it did. */
  error: string | null;
  /**
   * The language the words are in, or the next run will be — BCP-47. Null
   * until main has said, which is a moment after the editor opens.
   */
  language: string | null;
  /** What this Mac can transcribe. Empty where there is no engine to ask. */
  languages: SpeechLanguage[];
  /** Transcribe the whole recording again in another language. */
  onLanguage: (language: string) => void;
}

/**
 * The controls for whatever is selected.
 *
 * With a clip selected, every change becomes an override on that clip. With
 * nothing selected it edits the project defaults, which every clip that has not
 * overridden the key follows. The dot beside a control says which of the two
 * a value is currently coming from.
 */
/**
 * Wrapped so the lists that take the panel over share one "which is showing".
 *
 * Here rather than deeper in, because they are in different panels — a colour
 * in Recording, a font in Text, a sound in Audio — and the panel they take over
 * is this one. The provider also owns the slot their content is drawn into,
 * which only this component knows where to put.
 */
export function Inspector(props: InspectorProps) {
  return (
    <PushedProvider>
      <InspectorPanels {...props} />
    </PushedProvider>
  );
}

function InspectorPanels(props: InspectorProps) {
  const { state, dispatch, tab, onTab } = props;
  /**
   * A list that has taken the panel over — a colour, a font, a sound.
   *
   * The same shape as `editingCaptions` and `tuningFilter` further down, and
   * treated the same way: the header becomes its own with a way back, and the
   * body is the slot its content is portalled into. It is not a third flag of
   * the same kind only because the control that owns the content is somewhere
   * else entirely, so what travels is a title and a place to draw.
   *
   * Up here with the rest of the hooks because all three of this component's
   * render paths need it, and two of them return before the others are reached.
   */
  const pushed = usePushedView();
  const [zoomTab, setZoomTab] = useState<ZoomTabId>("motion");
  // Above the early returns, for the reason `naming` below gives.
  const [textTab, setTextTab] = useState<TextTabId>("style");
  /**
   * Which of the captions category's two views is showing.
   *
   * Local, like the tab: it is navigation, not an edit, and it is put back to
   * the options whenever the panel changes what it is about — another tab, a
   * zoom taking the panel over, the panel being closed. Coming back to the
   * captions tab and finding the editor still open, with its selection band
   * on the timeline, reads as the panel having remembered the wrong thing.
   */
  const [captionView, setCaptionView] = useState<"options" | "edit">("options");
  /**
   * Which of the filters category's two views is showing.
   *
   * Local, and put back for the reasons `captionView` above is. The picker is
   * a grid that grows with the catalogue and a look's own controls run to six;
   * side by side in one column the controls were already below the fold at
   * eleven looks, and every look added pushed them further. So choosing one
   * pushes a view of its own, the way editing captions does.
   */
  const [filterView, setFilterView] = useState<"picker" | "options">("picker");
  /**
   * Whether the presets panel is asking what to call the look being saved.
   *
   * Local, like `captionView`: it is navigation, not an edit.
   *
   * Up here with the other hooks, and *above* the selected-zoom branch below,
   * which returns early. A hook after that return is only reached on some
   * renders — selecting a zoom then leaves React with fewer hooks than it had,
   * which is not a warning but a throw that takes the whole panel down.
   */
  const [naming, setNaming] = useState(false);
  useEffect(() => {
    if (state.selectedZoomId !== null || state.selectedTextId !== null) {
      setCaptionView("options");
      setFilterView("picker");
    }
  }, [state.selectedZoomId, state.selectedTextId]);

  const settings = activeSettings(state);
  const slice = selectedSlice(state);
  const scoped = slice !== undefined;

  const set = (section: SettingsSection, key: string, value: unknown) =>
    dispatch({ type: "setSetting", section, key, value });

  // Only a selected clip can override anything; with nothing selected the
  // inspector *is* the defaults, and marking a field would be claiming
  // otherwise. There is no per-field reset — the section header has one.
  const field = <S extends SettingsSection>(section: S, key: keyof SliceSettings[S]) => ({
    overridden: scoped && overriddenKeys(slice?.overrides, section).has(key),
  });

  // `keys` narrows both halves of the button to part of a section: whether it
  // is offered at all, and what it puts back. Background and Recording are two
  // panels over the one `background` section, and either header resetting the
  // whole of it would undo edits the person cannot see from where they are.
  //
  // A list because a panel is not a section. Recording dresses the picture out
  // of `background` and leans it out of `layout`, and one button over the two
  // of them has to put back everything under it or it is a Reset that half
  // worked.
  const sectionReset = (parts: readonly SettingsPart[]) => {
    const touched = parts.some((part) => {
      const overridden = Object.keys(slice?.overrides[part.section] ?? {});
      return part.keys ? overridden.some((key) => part.keys!.includes(key)) : overridden.length > 0;
    });
    return scoped && touched ? () => dispatch({ type: "resetSection", parts }) : undefined;
  };

  // A selected zoom takes over the panel: it is not a clip, and none of the
  // clip's questions — what does it override, what does it inherit — apply.
  const zoom = state.project.zooms.find((candidate) => candidate.id === state.selectedZoomId);
  if (zoom) {
    // Every zoom control funnels through here, so this is the one place the
    // preview has to be triggered from.
    const change = (patch: Partial<ZoomSlice>) => {
      dispatch({ type: "setZoom", zoomId: zoom.id, patch });
      props.onPreviewZoom();
    };
    const panel = { zoom, frame: props.frame, hasCursor: props.hasCursor, onChange: change };
    const tabs = zoomTabs(zoom.method);
    // Falls back to the first, which is what happens the moment the method is
    // switched: the tab that was showing may not be in the new rail at all, and
    // the panel then shows Zoom rather than nothing.
    const showingZoomTab = tabs.find((entry) => entry.id === zoomTab) ?? tabs[0]!;

    return (
      <div className={SHELL}>
        <Rail
          items={tabs}
          value={showingZoomTab.id}
          onChange={(id) => {
            setZoomTab(id);
            pushed.close();
          }}
        />

        <aside className={PANEL}>
          <div className="flex min-w-0 flex-1 flex-col">
            {/* This path has no list in it today. It gets the slot anyway, for
                the reason the other two needed it: a control that opens one is
                a `ColorField` away, and the failure is silent — a trigger that
                does nothing at all. */}
            {pushed.id !== null && (
              <PushedPanel
                icon={<showingZoomTab.Icon />}
                clips={slicesOf(state.project).length}
                onClose={props.onClose}
              />
            )}

            <div
              className={cn(
                // `min-h-0` is not decoration. This wrapper has visible
                // overflow, so its automatic minimum size is its content's
                // height — it grows past the panel and the scroller below it is
                // never bounded by anything, which is a panel that simply does
                // not scroll. The scroller used to be a direct child here and
                // needed none of this: a flex item that is itself a scroll
                // container already resolves its own minimum to zero.
                "flex min-h-0 min-w-0 flex-1 flex-col",
                pushed.id !== null && "hidden",
              )}
            >
              <PanelHeader
                // The tab that is showing, not the word "Zoom": the header names
                // the section the panel is displaying, which is what the rail's
                // glyphs cannot say for themselves.
                title={showingZoomTab.label}
                icon={<showingZoomTab.Icon />}
                clips={slicesOf(state.project).length}
                onClose={props.onClose}
              />
              {/* Keyed on the tab, so React replaces the view rather than
                  reconciling one panel's controls into another's and the
                  animation has something to run on. The key is on the scroller
                  rather than the view inside it, for the reason the clip
                  panel's is — see there. */}
              <div
                key={showingZoomTab.id}
                className="sleek-scrollbar flex min-w-0 flex-1 flex-col overflow-y-auto"
              >
                <div className="flex min-w-0 flex-1 flex-col animate-view-in">
                  {showingZoomTab.id === "motion" && <ZoomMotionPanel {...panel} />}
                  {showingZoomTab.id === "perspective" && <ZoomPerspectivePanel {...panel} />}
                  {showingZoomTab.id === "focus" && <ZoomFocusPanel {...panel} />}
                  {showingZoomTab.id === "glass" && <ZoomGlassPanel {...panel} />}
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    );
  }

  // A selected bed takes the panel over the way a zoom and a text do, and for
  // the same reason: none of a clip's questions apply to a piece of music.
  const bed = findMusic(state.project, state.selectedMusicId);
  if (bed) {
    return (
      <div className={SHELL}>
        {/* One tab, and it gets a rail anyway — see the note on the mark path.
            There is one question here and the rail is the panel's left edge on
            every other path. */}
        <Rail
          items={[{ id: "music" as const, label: "Audio", Icon: MusicIcon }]}
          value="music"
          onChange={() => undefined}
        />

        <aside className={PANEL}>
          <div className="flex min-w-0 flex-1 flex-col">
            {/* The slot the file list is portalled into. Without it the
                dropdown's trigger does nothing at all — see the note on the
                zoom path. */}
            {pushed.id !== null && (
              <PushedPanel
                icon={<MusicIcon />}
                clips={slicesOf(state.project).length}
                onClose={props.onClose}
              />
            )}

            <div
              className={cn("flex min-h-0 min-w-0 flex-1 flex-col", pushed.id !== null && "hidden")}
            >
              <PanelHeader
                title="Audio"
                icon={<MusicIcon />}
                clips={slicesOf(state.project).length}
                onClose={props.onClose}
              />
              <div
                key={bed.id}
                className="sleek-scrollbar flex min-w-0 flex-1 flex-col overflow-y-auto"
              >
                <div className="flex min-w-0 flex-1 flex-col animate-view-in">
                  <MusicPanel
                    bed={bed}
                    files={state.project.musicFiles}
                    music={props.music}
                    onChange={(patch) => dispatch({ type: "setMusic", musicId: bed.id, patch })}
                    onBeginEdit={() => dispatch({ type: "beginEdit" })}
                  />
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    );
  }

  // A selected mark takes the panel over the way a zoom does, and for the same
  // reason. The toolbar at the bottom of the window sets what the *next* mark
  // is drawn in; this is where the one already drawn is changed.
  const mark = state.project.annotations.find(
    (candidate) => candidate.id === state.selectedAnnotationId,
  );
  if (mark) {
    const change = (patch: Partial<Annotation>) =>
      dispatch({ type: "setAnnotation", annotationId: mark.id, patch });
    // `!` because `noUncheckedIndexedAccess` widens a total `Record`'s lookup,
    // and `AnnotationKind` is exactly this table's key set.
    const MarkGlyph = MARK_ICONS[mark.kind]!;

    return (
      <div className={SHELL}>
        {/* One tab, and it gets a rail anyway. The rail is the panel's left
            edge on every other path — the icons sit on the board with the glow
            running under them — and a panel without one would be the only
            surface in the editor that starts at the board's edge. */}
        <Rail
          items={[{ id: "mark" as const, label: MARK_LABELS[mark.kind]!, Icon: MarkGlyph }]}
          value="mark"
          onChange={() => undefined}
        />

        <aside className={PANEL}>
          <div className="flex min-w-0 flex-1 flex-col">
            {/* The slot, for the colour field below, which portals its list out
                of this subtree. Without it the trigger does nothing at all —
                see the note on the zoom path. */}
            {pushed.id !== null && (
              <PushedPanel
                icon={<MarkGlyph />}
                clips={slicesOf(state.project).length}
                onClose={props.onClose}
              />
            )}

            <div
              className={cn("flex min-h-0 min-w-0 flex-1 flex-col", pushed.id !== null && "hidden")}
            >
              <PanelHeader
                title={MARK_LABELS[mark.kind]!}
                icon={<MarkGlyph />}
                clips={slicesOf(state.project).length}
                onClose={props.onClose}
              />
              <div
                key={mark.id}
                className="sleek-scrollbar flex min-w-0 flex-1 flex-col overflow-y-auto"
              >
                <div className="flex min-w-0 flex-1 flex-col animate-view-in">
                  {/* A mask has nothing in common with the other six. They are
                      ink — a colour, a thickness, an opacity — and this is a
                      hole in the picture: what it needs said is which way it
                      hides what is under it and how hard. A column of colour
                      and thickness controls doing nothing to it would be the
                      panel claiming otherwise. */}
                  {mark.kind === "mask" ? (
                    <Section>
                      <Field icon={<MaskToolIcon />} label="Hide with">
                        <Segmented
                          value={mark.mask ?? "blur"}
                          options={[
                            { value: "blur", label: "Blur", icon: <BlurIcon /> },
                            { value: "pixelate", label: "Pixelate", icon: <MaskToolIcon /> },
                          ]}
                          onChange={(value) => change({ mask: value })}
                        />
                      </Field>

                      <Slider
                        icon={<StrengthIcon />}
                        label="Strength"
                        value={mark.strength ?? MASK_STRENGTH}
                        min={0}
                        max={1}
                        step={0.01}
                        format={percent}
                        onChange={(strength) => change({ strength })}
                      />
                    </Section>
                  ) : (
                    <Section>
                      <ColorField
                        icon={<DropletIcon />}
                        label="Colour"
                        value={mark.color}
                        onChange={(color) => change({ color })}
                      />

                      <Slider
                        icon={<BorderIcon />}
                        label="Thickness"
                        value={mark.width}
                        min={0.001}
                        max={mark.kind === "highlight" ? 0.12 : 0.016}
                        step={0.0005}
                        // As a fraction of the frame's shorter edge, read out as
                        // the pixels it comes to in the export — which is the
                        // number anybody judging a stroke is actually looking at.
                        format={(value) =>
                          `${String(Math.max(1, Math.round(value * Math.min(props.frame.width, props.frame.height))))} px`
                        }
                        onChange={(width) => change({ width })}
                      />

                      <Slider
                        icon={<OpacityIcon />}
                        label="Opacity"
                        value={mark.opacity}
                        min={0.05}
                        max={1}
                        format={percent}
                        onChange={(opacity) => change({ opacity })}
                      />
                    </Section>
                  )}
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    );
  }

  // A selected text takes the panel over the way a zoom does, and for the
  // same reason: none of a clip's questions apply to it.
  const text = findText(state.project, state.selectedTextId);
  if (text) {
    const panel = {
      text,
      still: props.still,
      frame: props.frame,
      fonts: props.fonts,
      onChange: (patch: TextPatch) => {
        dispatch({ type: "setText", textId: text.id, patch });
        // Only the motions replay. Position and width are dragged with the
        // eye on the text where it is, and playback under the hand would
        // pull the text away from it.
        if ("enter" in patch || "enterMs" in patch) props.onPreviewText("enter");
        else if ("exit" in patch || "exitMs" in patch) props.onPreviewText("exit");
      },
      onField: (index: number, patch: { text?: string; style?: Partial<TextStyle> }) =>
        dispatch({ type: "setTextField", textId: text.id, index, patch }),
      onPreviewFont: (index: number, style: { font: string; weight: number } | null) =>
        props.onPreviewFont(
          style === null ? null : { what: "text", textId: text.id, field: index, ...style },
        ),
      onTemplate: (templateId: string) => {
        dispatch({ type: "applyTextTemplate", textId: text.id, templateId });
        props.onPreviewText("all");
      },
      onBeginEdit: () => dispatch({ type: "beginEdit" }),
    };
    // Not Animate on a screenshot. A motion is a thing that happens over a
    // span, and a still is one moment: every control on that tab would change a
    // picture nobody can play — and the text is given no entrance there at all,
    // because the moment a still is drawn at is the one its entrance begins on.
    // See the note on the `addTextNear` action.
    const textTabs = props.still ? TEXT_TABS.filter((entry) => entry.id !== "animate") : TEXT_TABS;
    const showingTextTab = textTabs.find((entry) => entry.id === textTab) ?? textTabs[0]!;

    return (
      <div className={SHELL}>
        <Rail
          items={textTabs}
          value={showingTextTab.id}
          onChange={(id) => {
            setTextTab(id);
            pushed.close();
          }}
        />

        <aside className={PANEL}>
          <div className="flex min-w-0 flex-1 flex-col">
            {pushed.id !== null && (
              <PushedPanel
                icon={<showingTextTab.Icon />}
                clips={slicesOf(state.project).length}
                onClose={props.onClose}
              />
            )}

            {/* Hidden rather than unmounted: the font picker and the four
                colour fields in here own the lists they open, and portal the
                content out of this subtree. */}
            <div
              className={cn(
                // `min-h-0` is not decoration. This wrapper has visible
                // overflow, so its automatic minimum size is its content's
                // height — it grows past the panel and the scroller below it is
                // never bounded by anything, which is a panel that simply does
                // not scroll. The scroller used to be a direct child here and
                // needed none of this: a flex item that is itself a scroll
                // container already resolves its own minimum to zero.
                "flex min-h-0 min-w-0 flex-1 flex-col",
                pushed.id !== null && "hidden",
              )}
            >
              <PanelHeader
                title={showingTextTab.label}
                icon={<showingTextTab.Icon />}
                clips={slicesOf(state.project).length}
                onClose={props.onClose}
              />
              {/* Keyed on the tab and the text, so switching either replaces
                  the view rather than reconciling one text's controls into
                  another's — a textarea kept across texts would keep its caret
                  in words that are no longer there. On the scroller, for the
                  reason the clip panel's is. */}
              <div
                key={`${showingTextTab.id}:${text.id}`}
                className="sleek-scrollbar flex min-w-0 flex-1 flex-col overflow-y-auto"
              >
                <div className="flex min-w-0 flex-1 flex-col animate-view-in">
                  {showingTextTab.id === "text" && <TextContentPanel {...panel} />}
                  {showingTextTab.id === "style" && <TextStylePanel {...panel} />}
                  {showingTextTab.id === "animate" && <TextMotionPanel {...panel} />}
                  {showingTextTab.id === "position" && <TextPositionPanel {...panel} />}
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    );
  }

  const categories: Category[] = [
    // First, and above the sections. A preset is not one of them — it is where
    // a whole set of them comes from, so it reads as the thing you reach for
    // before you start rather than as another group of controls.
    { id: "presets", label: "Presets", Icon: PresetsIcon },
    // Not on a screenshot. Every arrangement in that picker is about where the
    // two pictures sit, and a still has one: the camera halves are dead, and
    // the three screen-only cells are a choice between three paddings that the
    // Screenshot panel's own slider already makes properly. A still opens as
    // the padded card and stays one — see `newProject`.
    ...(props.still ? [] : [{ id: "layout" as const, label: "Layout", Icon: LayoutIcon }]),
    // A picture, not a palette: the palette glyph went to the text panel's
    // Style tab, where a look is chosen, and what this panel mostly holds is
    // wallpapers.
    { id: "background", label: "Background", Icon: ImageIcon },
    // "Recording", not "Frame". Everything in it — the padding, the corner, the
    // border, the shadow — is how the recording is presented, and `frame` is
    // already the output's own dimensions two lines above `FrameBar`. One word
    // meaning two things in one editor is one too many.
    // "Screenshot" on a still, because it is not a recording — and the panel
    // names what it dresses. "Recording", not "Frame", on a take: `frame` is
    // already the output's own dimensions two lines above `FrameBar`, and one
    // word meaning two things in one editor is one too many.
    { id: "recording", label: props.still ? "Screenshot" : "Recording", Icon: ScreenIcon },
    // Straight after the panel that dresses the picture, because it is about the
    // same picture: what it is pointing at.
    //
    // A screenshot's alone, and this is the one place in the editor where that
    // is not simply "a still has less". A recording says "look here" on the
    // timeline, where *when* it is said is half the statement, and a static
    // lens beside it would be a second answer to the same question — which is
    // what `NO_ZOOM` in `shared/layout.ts` is a note about.
    //
    // There is no Angle beside it. A lean is not a moment the way a lens is —
    // it is the pose the clip is drawn in, next to its padding and its
    // corner — so it sits in the panel that dresses the picture rather than in
    // one of its own.
    ...(props.still ? [{ id: "focus" as const, label: "Focus", Icon: FocusIcon }] : []),
    ...(props.present.has("camera")
      ? [{ id: "camera" as const, label: "Camera", Icon: CameraIcon }]
      : []),
    // Tracks only. The synthetic sounds used to open this panel too — a silent
    // take with typing in it had an Audio panel's worth of choices with no
    // track to fade — and they have gone to the panels they belong to: the
    // click to Cursor, the keyboard to Keyboard. This is faders for what was
    // recorded again.
    ...(props.present.has("microphone") || props.present.has("system_audio")
      ? [{ id: "audio" as const, label: "Audio", Icon: AudioIcon }]
      : []),
    ...(props.hasCursor || props.hasClicks
      ? [{ id: "cursor" as const, label: "Cursor", Icon: CursorIcon }]
      : []),
    // A chord to draw, or a press to make a sound for. The same rule the two
    // above follow, and for the reason Captions gives: a panel whose every
    // control is dead reads as something broken rather than as something this
    // take has nothing for.
    //
    // Either, not both. The two halves of the panel answer to different
    // questions of the manifest — see `hasKeys` — and a recording of somebody
    // typing prose has presses and no chords, which is exactly the recording
    // the keyboard sound is for.
    ...(props.hasShortcuts || props.hasKeys
      ? [{ id: "keyboard" as const, label: "Keyboard", Icon: KeyboardIcon }]
      : []),
    // Only where there is a voice to caption. A recording with no microphone
    // and no imported clip has nothing to transcribe, and offering the panel
    // anyway would be a section whose every control is dead.
    ...(props.hasSpeech
      ? [{ id: "captions" as const, label: "Captions", Icon: CaptionsIcon }]
      : []),
    // Past the conditional ones, and beside the logo rather than among the
    // panels above. Everything above dresses a picture the recording already
    // has; these two are laid *over* the finished composition and belong to
    // none of them.
    { id: "filters", label: "Filters", Icon: FilterIcon },
    // Only a recording. A screenshot is covered with the mask tool on the bar
    // under the picture — one rectangle, dragged where it is wanted — and this
    // panel is about a reader finding them for you across a take.
    //
    // Unconditional on a recording even when nothing was found: a panel that
    // appeared only when there was something to show is a panel nobody knows
    // exists, and "nothing was found" is the most reassuring thing it can say.
    // Last. A logo is a thing added to the video, so it reads as the end of the
    // list rather than as another property of the picture.
    { id: "watermark", label: "Logo", Icon: WatermarkIcon },
  ];

  // What each category's Reset puts back.
  //
  // Here rather than inside the panels because the button is in the header now,
  // and the header does not know which panel is under it beyond its id. The
  // pairs that are not one-to-one are the reason this is a table: Background
  // and Frame are two panels over the one `background` section and must reset
  // only their own half of it, and three of them are views onto `layout`.
  // What each panel is a view onto.
  //
  // One table behind both the Reset and the apply-to-all, so the two can never
  // disagree about what a panel owns. The pairs that are not one-to-one are the
  // reason it is a table: Background and Recording are two panels over the one
  // `background` section and must each act on only their own half, and three of
  // them are views onto `layout`.
  //
  // Null for Presets, which owns no section — it applies them wholesale, and
  // undo is what takes one off.
  const OWNS: Record<CategoryId, readonly SettingsPart[] | null> = {
    presets: null,
    layout: [{ section: "layout" }],
    background: [{ section: "background", keys: PAINT_KEYS }],
    // Two sections, and the only panel with two. Everything in it is how the
    // picture is presented — the padding and the border out of `background`,
    // the lean out of `layout` — and the split between the sections is about
    // where a value is stored rather than about anything on screen.
    recording: [
      { section: "background", keys: FRAME_KEYS },
      { section: "layout", keys: TILT_KEYS },
    ],
    // Views onto `layout` that reset only their own keys: Focus sits over the
    // same section as Camera and Cursor do, and a Reset that put the whole of
    // it back would take the arrangement with it.
    focus: [{ section: "layout", keys: FOCUS_KEYS }],
    filters: [{ section: "effects" }],
    watermark: [{ section: "watermark" }],
    camera: [{ section: "layout" }],
    // The faders for the recorded tracks, and no longer the whole section:
    // the two synthetic sounds live in Cursor and Keyboard now, and an Audio
    // Reset that put them back would undo an edit made in a panel this one
    // does not show.
    audio: [{ section: "audio", keys: TRACK_KEYS }],
    // Two sections each, for the same reason Recording has two: the panel is
    // everything about the pointer, and where a value happens to be stored —
    // `layout` for what is drawn, `audio` for what is heard — is not something
    // a Reset should make the reader think about.
    cursor: [
      { section: "layout", keys: CURSOR_KEYS },
      { section: "audio", keys: CLICK_SOUND_KEYS },
    ],
    keyboard: [
      { section: "layout", keys: KEYBOARD_KEYS },
      { section: "audio", keys: KEY_SOUND_KEYS },
    ],
    captions: [{ section: "captions" }],
    // Owns no `SliceSettings` section, like `presets`: covers are a list on the
    // project rather than settings on a clip, so Reset and apply-to-all have
    // nothing here to act on.
  };

  // A category can disappear — open a recording with no camera while Camera is
  // showing — so the fallback is the one that is always there rather than a
  // blank panel. Layout for a recording; a screenshot has none, and the panel
  // that dresses its picture is the one it should land on.
  const fallback: CategoryId = props.still ? "recording" : "layout";
  const active = categories.some((category) => category.id === tab) ? tab : fallback;
  // `active` is resolved against this same list above, so the fallback is
  // unreachable — it exists to keep this total rather than to be taken.
  const showing = categories.find((category) => category.id === active) ?? categories[0]!;
  const editingCaptions = active === "captions" && captionView === "edit";
  // Only with a look actually on: `filterView` survives the look being cleared
  // from somewhere else — a preset, an undo — and a pushed view of nothing is a
  // back button over an empty column.
  const tuningFilter =
    active === "filters" &&
    filterView === "options" &&
    filterSpec(settings.effects.filter) !== null;

  /**
   * Whether the panel showing scrolls itself rather than being scrolled.
   *
   * Only Background, and only when it is actually the thing on screen — the
   * caption editor and the filter options take the same slot and are ordinary
   * scrolling columns. One flag rather than the condition written out at the
   * three places it is needed, because they have to agree: the box stops
   * scrolling, the fade at its top goes with it, and the column between them
   * gains the `min-h-0` that lets the panel's own scroller be bounded.
   */
  const ownsScroll =
    !editingCaptions && !tuningFilter && pushed.id === null && active === "background";

  const close = () => {
    setCaptionView("options");
    setFilterView("picker");
    pushed.close();
    props.onClose();
  };

  return (
    <div className={SHELL}>
      <Rail
        items={categories}
        value={active}
        onChange={(id) => {
          onTab(id);
          setCaptionView("options");
          setFilterView("picker");
          pushed.close();
          // Both views put back when the panel changes what it is about, so
          // coming back to a category never finds it mid-something.
          setNaming(false);
        }}
      />

      <aside className={PANEL}>
        {/* The header sits outside the scroller rather than sticking to the top
            of it. Sticky would hold it in place too, but the tab row inside
            wants to pin *under* the header — and a second `sticky top-0` lands
            on top of the first unless the header's height is written in as a
            number. Out here the header is simply not scrollable, and the tabs
            pin at `top-0` of whatever is left. */}
        <div className="flex min-w-0 flex-1 flex-col">
          {pushed.id !== null && (
            <PushedPanel
              icon={<showing.Icon />}
              clips={slicesOf(state.project).length}
              onClose={close}
            />
          )}

          {/* Hidden rather than unmounted while a list is over it. The control
              that owns the list lives in here and portals its content out, so
              unmounting this would take the list with it — the same trap the
              scroller's key note below describes. */}
          <div
            className={cn(
              // `min-h-0` is not decoration. This wrapper has visible
              // overflow, so its automatic minimum size is its content's
              // height — it grows past the panel and the scroller below it is
              // never bounded by anything, which is a panel that simply does
              // not scroll. The scroller used to be a direct child here and
              // needed none of this: a flex item that is itself a scroll
              // container already resolves its own minimum to zero.
              "flex min-h-0 min-w-0 flex-1 flex-col",
              pushed.id !== null && "hidden",
            )}
          >
            {editingCaptions ? (
              // The editor is about the words, not about the selected clip, so
              // the header says so rather than "Clip" — and offers no delete,
              // because Backspace in here already means something.
              <PanelHeader
                title="Edit captions"
                icon={<CaptionsIcon />}
                onBack={() => setCaptionView("options")}
                // The two things that happen to footage rather than to words,
                // up here because they act on what is selected in the text
                // below and not on a setting — and because Backspace, which
                // cuts, is not a thing anybody finds by trying it.
                action={
                  <>
                    {/* The label says what to do when there is nothing to act
                        on yet. "Cut the selected words" over a button that
                        will not press answers the wrong question — the one
                        being asked is why not. */}
                    <HeaderButton
                      label={
                        props.editing.selection?.live === true
                          ? "Cut the selected words out of the recording"
                          : "Select words in the text to cut them out"
                      }
                      inert={props.editing.selection?.live !== true}
                      keepSelection
                      onClick={() => {
                        const span = props.editing.selection;
                        if (span) props.editing.onCut(span);
                      }}
                    >
                      <ScissorsIcon />
                    </HeaderButton>
                    <HeaderButton
                      label={
                        props.editing.selection?.cut === true
                          ? "Put the selected words back into the recording"
                          : "Select struck-through words to put them back"
                      }
                      inert={props.editing.selection?.cut !== true}
                      keepSelection
                      onClick={() => {
                        const span = props.editing.selection;
                        if (span) props.editing.onRestore(span);
                      }}
                    >
                      <UndoIcon />
                    </HeaderButton>
                  </>
                }
                // The same button in the same place as every other panel's, and
                // absent for the same reason: nothing edited is nothing to put
                // back. It was a word here while the panels had words of their
                // own, and a lone word among icons once they stopped.
                onReset={props.editing.edited ? props.editing.onReset : undefined}
                clips={slicesOf(state.project).length}
                onClose={close}
              />
            ) : (
              <PanelHeader
                // The category that is showing. The rail is a column of glyphs
                // with no labels — a tooltip is the only way to find out what one
                // means — so the panel it opens says the word.
                title={showing.label}
                icon={<showing.Icon />}
                // The one view with a control of its own. Saving is not a setting,
                // so it belongs beside the title rather than among the cards it
                // would otherwise be mistaken for.
                action={
                  active === "presets" ? (
                    <button
                      type="button"
                      title={naming ? "Cancel" : "Save this look…"}
                      aria-label={naming ? "Cancel saving" : "Save this look…"}
                      aria-expanded={naming}
                      disabled={!props.presets.canSave}
                      className={cn(
                        "grid size-6 place-items-center rounded-md text-editor-muted [&_svg]:size-3.5",
                        props.presets.canSave
                          ? "hover:bg-white/10 hover:text-editor-fg"
                          : "cursor-default opacity-40",
                        // A cross is a plus turned an eighth of a turn, so the one
                        // glyph can be both — and turning rather than swapping
                        // says the second state is the first one undone, which is
                        // exactly what cancelling is.
                        "transition-transform duration-150 motion-reduce:transition-none",
                        naming && "rotate-45",
                      )}
                      onClick={() => setNaming(!naming)}
                    >
                      <AddPresetIcon />
                    </button>
                  ) : undefined
                }
                onReset={OWNS[showing.id] ? sectionReset(OWNS[showing.id]!) : undefined}
                // Only from a selected clip, and only onto others: with nothing
                // selected the panel is already editing what every clip follows,
                // and with one clip there is nowhere for it to go.
                onApplyToAll={
                  scoped && OWNS[showing.id] && slicesOf(state.project).length > 1
                    ? () => dispatch({ type: "applyToAll", parts: OWNS[showing.id]! })
                    : undefined
                }
                clips={slicesOf(state.project).length}
                onClose={close}
              />
            )}

            {/* Keyed on what it shows, and the key is on the *scroller*, not on
              the view inside it. Keyed one level down, the column that scrolls
              survived every switch and kept its `scrollTop`, so a panel opened
              after scrolling another was already scrolled to wherever that one
              had been left — the top of the new panel out of sight, for no
              reason anyone could see. A remounted scroller opens at the top. */}
            {/* Most panels are a column of sections that this scrolls. One is
              not: Background pins a tab row above its list and a blur slider
              below it, so the list is the only part that moves and the panel
              has to own the scrolling to say where it stops. This stands aside
              for it — `overflow-hidden` and a `min-h-0` chain down to the
              panel, which is what lets a scroller inside it be bounded by the
              window rather than by its own content. */}
            {/* Deliberately *not* keyed on the pushed list. The key remounts the
              column, and the control that owns a pushed list lives in it — on
              the frame the list opened, that control would come back as a new
              instance with a new generated id, no longer the one the panel was
              told to show, and the body would be empty with the header still
              naming it. The scroll position surviving a list opening over it is
              the right answer anyway. */}
            <div
              key={editingCaptions ? "captions-editor" : tuningFilter ? "filter-options" : active}
              className={cn(
                "sleek-scrollbar flex min-w-0 flex-1 flex-col",
                ownsScroll ? "min-h-0 overflow-hidden" : "overflow-y-auto",
              )}
            >
              {/* The panel's content, faded in on the way to a new one.
                `animate-view-in` is the dock's own swap, reused: opacity and
                nothing else, which matters more here than it does there. A
                keyframe that moved the content would make this wrapper a
                containing block for the length of it, and the background
                panel's tab row is `sticky` — it would come unpinned for
                200ms every time you opened it.

                Fading in and not out. An outgoing panel would have to stay
                mounted and float over the incoming one, and these are a
                scrolling column of very different heights: the two would have
                to agree on a size neither has. */}
              <div
                className={cn(
                  "flex min-w-0 flex-1 flex-col animate-view-in",
                  ownsScroll && "min-h-0",
                )}
              >
                {editingCaptions && <CaptionEditor {...props.editing} />}

                {active === "presets" && (
                  <PresetsPanel presets={props.presets} naming={naming} onNaming={setNaming} />
                )}

                {active === "layout" && (
                  <LayoutPanel
                    settings={settings}
                    frame={props.frame}
                    cameraSource={props.cameraSource}
                    cameraPresent={props.cameraOnClip}
                    cameraMatte={props.cameraMatte}
                    fileUrl={props.fileUrl}
                    field={field}
                    set={set}
                  />
                )}

                {active === "background" && (
                  <BackgroundPanel
                    settings={settings}
                    field={field}
                    set={set}
                    onPickWallpaper={props.onPickWallpaper}
                    onPickImage={props.onPickImage}
                    onPickPreset={props.onPickPreset}
                    onPickPattern={props.onPickPattern}
                    backgrounds={props.backgrounds}
                    wallpapers={props.wallpapers}
                    pendingBackground={props.pendingBackground}
                    pendingPattern={props.pendingPattern}
                    wallpaperUrl={props.fileUrl(WALLPAPER_FILE_NAME)}
                  />
                )}

                {active === "recording" && (
                  <RecordingPanel
                    settings={settings}
                    field={field}
                    set={set}
                    // A direct `Slice` field rather than one of `settings`'
                    // sections — speed moves where everything else on the
                    // timeline sits, which `set`'s overrides machinery does not
                    // expect of anything it writes. Undefined with nothing
                    // selected: there is no "every clip's speed" the way there
                    // is a default padding, so the control disables rather than
                    // inventing one.
                    // Absent on a screenshot, which takes the Speed group off
                    // the panel: a rate is for something that plays.
                    still={props.still}
                    speed={selectedSlice(state)?.speed}
                    onChangeSpeed={(speed) => {
                      const slice = selectedSlice(state);
                      if (slice) dispatch({ type: "setSliceSpeed", sliceId: slice.id, speed });
                    }}
                  />
                )}

                {active === "focus" && (
                  <ScreenFocusPanel
                    settings={settings}
                    frame={props.frame}
                    field={field}
                    set={set}
                  />
                )}

                {active === "filters" && (
                  <FiltersPanel
                    settings={settings}
                    field={field}
                    set={set}
                    tuning={tuningFilter}
                    onTune={() => setFilterView("options")}
                    onBack={() => setFilterView("picker")}
                  />
                )}

                {active === "watermark" && (
                  <WatermarkPanel
                    settings={settings}
                    field={field}
                    set={set}
                    fileUrl={props.fileUrl}
                    onPick={props.onPickWatermark}
                  />
                )}

                {active === "camera" && (
                  <CameraPanel
                    settings={settings}
                    frame={props.frame}
                    cameraSource={props.cameraSource}
                    cameraMatte={props.cameraMatte}
                    cameraBlobs={props.cameraBlobs}
                    field={field}
                    set={set}
                    onPreviewCameraLook={props.onPreviewCameraLook}
                    onPreviewLayout={props.onPreviewLayout}
                  />
                )}

                {active === "audio" && (
                  <AudioPanel
                    settings={settings}
                    present={props.present}
                    field={field}
                    set={set}
                    denoise={props.denoise}
                    micDenoise={state.project.micDenoise}
                    onMicDenoise={(level) => dispatch({ type: "setMicDenoise", level })}
                  />
                )}

                {active === "cursor" && (
                  <CursorPanel
                    settings={settings}
                    field={field}
                    set={set}
                    cursorUrl={props.fileUrl}
                    hasCursor={props.hasCursor}
                    hasClicks={props.hasClicks}
                    onPreviewLayout={props.onPreviewLayout}
                    onAudition={props.onAudition}
                    onPlaySample={props.onPlaySample}
                  />
                )}

                {active === "keyboard" && (
                  <KeyboardPanel
                    settings={settings}
                    field={field}
                    set={set}
                    hasShortcuts={props.hasShortcuts}
                    hasKeys={props.hasKeys}
                    onAudition={props.onAudition}
                    onPlaySample={props.onPlaySample}
                  />
                )}

                {active === "captions" && !editingCaptions && (
                  <CaptionsPanel
                    settings={settings}
                    captions={props.captions}
                    field={field}
                    set={set}
                    onPreviewFont={props.onPreviewFont}
                    fonts={props.fonts}
                    onEdit={() => setCaptionView("edit")}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}

/**
 * The pair, run to the window's edges.
 *
 * No margin, so the panel is a full-height column meeting the timeline below it
 * rather than a card floating on the board. The spacing that used to be here
 * moved onto the rail, which still needs room around its icons — putting it on
 * the shell would push the panel off the edge again, which is the thing being
 * removed.
 *
 * `justify-end` anchors the controls to the window edge, so the panel does not
 * slide sideways when the rail is absent — which it is for a selected zoom.
 */
const SHELL = "flex flex-1 justify-end";

/**
 * The rail: icons over the editor's own background, with nothing behind them.
 *
 * It used to be a panel in its own right, which made two surfaces where the
 * eye only has one thing to find — and the smaller of the two was introducing
 * the larger. `self-start` is what keeps it the height of its own buttons: as
 * an ordinary flex item it would stretch to match the panel beside it and hold
 * a column of hover targets over nothing.
 */
/**
 * The rail: icons over the editor's own background, with nothing behind them.
 *
 * It is a surface again. It was one, then was not — two surfaces made the eye
 * hunt, and the smaller of them was only introducing the larger — but that was
 * while the inspector was a floating card too. The panel is a full-height column
 * against the window edge now, so there is one thing here that floats rather
 * than two, and the dock is it.
 *
 * `self-start` is what keeps it the height of its own buttons: as an ordinary
 * flex item it would stretch to match the panel beside it and hold a column of
 * hover targets over nothing.
 *
 * Marked the same way the background's tabs are, and for the same reason: two
 * pills behind the icons, one following the choice and one following the
 * pointer, moved by a transform so the mark reads as travelling to the icon
 * that was pressed rather than as one square going dark while another lights
 * up. Blue here where the tabs are grey — the rail chooses which of the clip's
 * settings you are editing, which is the app's own "this is the one".
 */
function Rail<T extends string>({
  items,
  value,
  onChange,
}: {
  items: readonly { id: T; label: string; Icon: () => React.ReactElement }[];
  value: T;
  onChange: (id: T) => void;
}) {
  const at = Math.max(
    0,
    items.findIndex((item) => item.id === value),
  );
  const [hovered, setHovered] = useState<number | null>(null);
  // Keeps the pointer's pill up until the blue one reaches it — see the hook.
  const travelling = useTravelling(at);

  // One step down the rail: a button (`size-9`) and the gap under it (`gap-1`).
  // The pills are positioned from the rail's own padding, so a whole number of
  // steps lands one exactly on a button.
  const step = (index: number) => ({ transform: `translateY(calc(${String(index)} * 2.5rem))` });
  // `rounded-full`: the mark travels down a column of round icons, and a
  // rounded square sliding between them reads as a different object arriving
  // rather than as the same mark moving.
  const pill =
    "pointer-events-none absolute top-1.5 left-1.5 size-9 rounded-full " +
    "transition-[transform,opacity] ease-out motion-reduce:transition-none";
  const slide = { transitionDuration: `${String(SLIDE_MS)}ms` };

  return (
    <nav
      className={cn(
        "relative flex flex-none flex-col gap-1 self-start",
        // A dock: a raised surface floating over the board rather than icons
        // lying directly on it. `self-start` keeps it the height of its own
        // buttons, which is what makes it read as an object placed on the
        // composition rather than as a column the window happens to have.
        //
        // The same material as the panel beside it, from the same constant —
        // see `FLOATING`. It was opaque `--editor-panel` on the argument that
        // the dock sits *on* the window where the panel is part of it, but both
        // float over a lit board now and an opaque chip in the middle of the
        // light was the one thing the glow did not reach.
        //
        // Fully round rather than concentric with its buttons: a 48px column of
        // round buttons has no corners of its own to be concentric with, and a
        // 10px radius around them read as a rounded rectangle that happened to
        // contain circles.
        "rounded-full",
        FLOATING,
        // Margin outside, padding in. Without the margin the dock's own corners
        // meet the panel's edge and the top of the row, which is the one thing
        // a floating object must not do.
        "my-2 mr-2 p-1.5",
      )}
      onPointerLeave={() => setHovered(null)}
    >
      {/* Parked under the choice while nothing is hovered, so it fades in where
          the pointer is rather than travelling the length of the rail to it. */}
      <span
        aria-hidden
        className={cn(pill, "bg-white/10")}
        style={{
          ...step(hovered ?? at),
          ...slide,
          opacity: hovered === null || (hovered === at && !travelling) ? 0 : 1,
        }}
      />
      <span aria-hidden className={cn(pill, "bg-selected")} style={{ ...step(at), ...slide }} />

      {items.map(({ id, label, Icon }, index) => (
        <RailButton
          key={id}
          label={label}
          current={id === value}
          onHover={() => setHovered(index)}
          onPress={() => onChange(id)}
        >
          <Icon />
        </RailButton>
      ))}
    </nav>
  );
}

/**
 * One of the rail's icons. A component of its own so each can own a tooltip,
 * which is a hook and cannot be called from inside `items.map`.
 */
function RailButton({
  label,
  current,
  onHover,
  onPress,
  children,
}: {
  label: string;
  current: boolean;
  onHover: () => void;
  onPress: () => void;
  children: React.ReactNode;
}) {
  // To the left: the rail sits against the panel, and the board is the only
  // side with room for a word.
  const tooltip = useTooltip(label, "left");

  return (
    <button
      type="button"
      aria-current={current}
      // The label the icon replaced, kept where it is still needed: as the
      // accessible name, and as the tooltip that is now the only way to find
      // out what a glyph means.
      aria-label={label}
      // Above the pills, which are painted behind the whole column. White
      // whether or not it is the one showing: with no surface behind the
      // rail there is nothing for a muted colour to read against, and a
      // dimmed icon on the editor's own background looks disabled rather
      // than merely unselected — so the fill behind the chosen one carries
      // that on its own. Tried at 45% with a lift on hover, and it still
      // read as a column of unavailable things.
      className="relative z-10 grid size-9 place-items-center rounded-full text-white [&_svg]:size-[18px]"
      {...tooltip}
      onPointerEnter={() => {
        tooltip.onPointerEnter();
        onHover();
      }}
      onClick={onPress}
    >
      {children}
    </button>
  );
}

/**
 * The panel itself: a full-height column against the window edge.
 *
 * It took `--editor-veil` for a long time, the timeline's near-solid surface,
 * so the two met as one continuous chrome down the right and along the bottom
 * rather than as two panels of slightly different greys. That argument was
 * right while this sat *beside* the board. It floats over it now, and over a
 * board lit by the background's own colours — so a surface at 93% is a panel
 * with a wash of colour stopping dead underneath it, which is the one thing
 * the glow was meant to avoid.
 *
 * `--editor-scrim` and a backdrop blur instead: the same tone the library
 * reads a grid of recordings against, so small text is still comfortably on a
 * surface, with just enough of the light coming through to say the panel is
 * sitting on something. The blur is what keeps it a material rather than a
 * tinted sheet — without it the gradient behind reads straight through as a
 * gradient, and the panel looks transparent rather than frosted.
 *
 * It floats, where it used to be flush. A left border and square corners were
 * right for a column that was part of the window; this one is an object resting
 * on a lit board, and the two things that say so are a border on all four sides
 * and daylight around it. `overflow-hidden` earns its place twice over now — it
 * keeps the scrolling content off the border *and* inside the rounding, without
 * which every list in the panel would square off its own corners.
 *
 * The margin is what the `PANEL_WIDTH` arithmetic has to account for; see the
 * note on it below.
 */
const PANEL =
  // `my-2 mr-2`, not `m-2`: the gap to the dock is the dock's own `mr-2` and
  // adding a left margin here would double it — and, because the container
  // this sits in is `overflow-hidden`, every pixel added beyond `PANEL_WIDTH`
  // comes off the right-hand side rather than out of the gap.
  "my-2 mr-2 flex w-80 flex-none overflow-hidden rounded-2xl " + FLOATING;

/**
 * What the pair occupies when open.
 *
 * The dock is 2.25rem of button, 0.75rem of padding, 0.125rem of border and
 * 0.5rem of margin beside the panel — 3.625rem — and the panel is 20rem plus
 * the 0.5rem it is now inset from the window edge by: 20.5rem. That is
 * 24.125rem, and this carries a little over it. The rest falls to the left of
 * the dock, the shell being `justify-end`, so slack here never moves the panel
 * off the window edge.
 *
 * It has to be *at least* the sum, and this is the second time that has caught
 * me out. The container this sizes is `overflow-hidden`, so a shortfall does
 * not crowd the pair — it takes the missing pixels off the panel's right-hand
 * side, which is the side against the window edge and the one nobody looks at
 * to check. The symptom of being eight pixels short is a panel whose inset
 * from the edge is mysteriously thinner than the dock's.
 */
export const PANEL_WIDTH = "24.5rem";

/** The inspector's destinations. */
export type CategoryId =
  | "presets"
  | "layout"
  | "background"
  | "recording"
  | "focus"
  | "camera"
  | "audio"
  | "cursor"
  | "keyboard"
  | "captions"
  | "filters"
  | "watermark";

/**
 * A selected zoom's destinations.
 *
 * Its own rail rather than more rows in one column. A zoom carries as many
 * controls as a clip does, and they divide the same way: what the shot does,
 * and two looks that are set once. Kept separate from `CategoryId` because the
 * two rails never coexist — a zoom takes over the panel — and a single union
 * would let a clip's tab be selected on a zoom and back again.
 */
type ZoomTabId = "motion" | "perspective" | "focus" | "glass";

/**
 * The rail a zoom gets, which depends on how it brings the picture closer.
 *
 * A lens does not tilt and has no depth of field — `rotateX`, the vignette and
 * the blur are all ignored while the method is `loupe` — so those two tabs are
 * absent rather than present and inert. A greyed-out panel reads as something
 * broken; a tab that is not there reads as a control that does not apply, which
 * is the same reasoning that keeps the Area map under Region only.
 *
 * `Glass` is the mirror of that: it is every control a lens has and a camera move
 * has none of.
 */
function zoomTabs(method: ZoomSlice["method"]): {
  id: ZoomTabId;
  label: string;
  Icon: () => React.ReactElement;
}[] {
  if (isLens(method)) {
    return [
      { id: "motion", label: "Zoom", Icon: ZoomIcon },
      { id: "glass", label: "Glass", Icon: GlassIcon },
    ];
  }

  return [
    { id: "motion", label: "Zoom", Icon: ZoomIcon },
    { id: "perspective", label: "Angle", Icon: PerspectiveIcon },
    { id: "focus", label: "Focus", Icon: FocusIcon },
  ];
}

/**
 * The method change, with the glass it implies.
 *
 * The two lenses are different objects — a loupe is held over a corner of the
 * screen, a fisheye is a port the whole picture is seen through — so the size
 * and the bow that make each read as itself come across with the choice.
 *
 * Only while the glass is still wearing the other one's figures, which is every
 * zoom nobody has opened the Glass tab on, including the camera move a lens is
 * usually picked from. Somebody who has dragged the size or the curvature has
 * said what they want, and picking a method is not a reason to throw it away —
 * only to bring it inside what the new method allows.
 */
function withLensFigures(zoom: ZoomSlice, method: ZoomSlice["method"]): Partial<ZoomSlice> {
  if (!isLens(method)) return { method };

  const other = LENS_FIGURES[method === "fisheye" ? "loupe" : "fisheye"];
  const untouched =
    zoom.loupeSize === other.loupeSize &&
    zoom.loupeCurvature === other.loupeCurvature &&
    zoom.loupeAberration === other.loupeAberration &&
    zoom.loupeReflection === other.loupeReflection;

  return untouched
    ? { method, ...LENS_FIGURES[method] }
    : { method, loupeSize: Math.min(zoom.loupeSize, maxLensSize(method)) };
}

/**
 * What the panel calls each kind of mark.
 *
 * The header names what is selected, and "Mark" for all six would make the
 * panel the one place in the editor that does not say what it is about.
 */
const MARK_LABELS: Record<AnnotationKind, string> = {
  arrow: "Arrow",
  line: "Line",
  pen: "Drawing",
  rect: "Box",
  ellipse: "Ellipse",
  highlight: "Highlighter",
  mask: "Mask",
};

/**
 * The glyph beside each, which is the toolbar's own.
 *
 * The same icon in the rail as on the button that drew it: the panel is about
 * the thing that tool made, and a second drawing of an arrow would be a second
 * thing to keep in step.
 */
const MARK_ICONS: Record<AnnotationKind, () => React.JSX.Element> = {
  arrow: ArrowToolIcon,
  line: LineToolIcon,
  pen: PenToolIcon,
  rect: BoxToolIcon,
  ellipse: EllipseToolIcon,
  highlight: HighlighterToolIcon,
  mask: MaskToolIcon,
};

interface Category {
  id: CategoryId;
  label: string;
  Icon: () => React.JSX.Element;
}

type FieldProps = <S extends SettingsSection>(
  section: S,
  key: keyof SliceSettings[S],
) => { overridden: boolean };

type Setter = (section: SettingsSection, key: string, value: unknown) => void;

/**
 * Arrangements the two pictures can be in.
 *
 * No zoom of its own: how far into the recording to push is what a zoom moment
 * answers, and a second, static control for the same question was one the
 * timeline knew nothing about.
 */
function LayoutPanel({
  settings,
  frame,
  cameraSource,
  cameraPresent,
  cameraMatte,
  fileUrl,
  field,
  set,
}: {
  settings: SliceSettings;
  frame: Size;
  cameraSource: Size | null;
  cameraPresent: boolean;
  /** Whether the recording has a person matte, which one arrangement needs. */
  cameraMatte: boolean;
  fileUrl: (file: string) => string;
  field: FieldProps;
  set: Setter;
}) {
  const { layout, background } = settings;

  return (
    <Section>
      {/* No label over it, for the reason the background's tabs have none: the
          panel header already says Layout, and a grid of arrangements is a
          control that shows what it is. The override this field marked is still
          reachable — the header carries Reset whenever anything here is set for
          the clip. */}
      <Field {...field("layout", "preset")}>
        <LayoutPicker
          frame={frame}
          // For the padding, which is what tells a padded arrangement from a
          // full-bleed one. Not for the paint: a cell is a diagram and is
          // drawn on a plate of its own — see `--layout-plate`.
          background={settings.background}
          value={layout.preset}
          cameraPresent={cameraPresent}
          // The cutout arrangement needs one, for the reason the Cutout
          // control does: without a matte there is nothing to cut the person
          // out of, and the frame would fill with the whole camera picture
          // spilling past its box.
          cameraMatte={cameraMatte}
          onChange={(preset) => {
            set("layout", "preset", preset);
            // The arrangement answers the shape, the same way it answers the
            // camera toggle below. It stays a control afterwards.
            const shape = cameraShapeFor(preset) ?? layout.cameraShape;
            // `|| layout.cameraCutout`, because a cutout has no shape: the
            // leaf underneath it has been sitting unused and may already read
            // as the one this arrangement wants, which would skip the radius
            // and leave a squircle wearing whatever roundness was last set.
            if (shape !== layout.cameraShape || layout.cameraCutout) {
              set("layout", "cameraShape", shape);
              // The roundness goes with it, for the reason the shape control
              // writes it: the geometry reads `cameraCornerRadius` and nothing
              // else, so an arrangement that moved the shape and left the radius
              // behind would show a card wearing the bubble's corners.
              //
              // Only when the shape actually moves, so a radius dialled in by
              // hand survives picking an arrangement it is already the shape of.
              set("layout", "cameraCornerRadius", SHAPE_RADIUS[shape]);
            }
            // Except in the pair that is cut with a hairline round, where the
            // shape's own radius is far too generous: `portrait` rounds by an
            // eighth of the panel's width, which on a panel the height of the
            // frame is a lozenge standing beside a square-cut recording.
            // Written whatever the shape did above, because the shape may
            // already have been `portrait` and skipped the write entirely.
            if (flushPair(preset)) {
              set("layout", "cameraCornerRadius", FLUSH_CAMERA_RADIUS);
            }
            // The toggle and the arrangement are two ways of asking the same
            // question, so picking a screen-only arrangement has to answer it
            // the same way — otherwise the Camera panel says the camera is on
            // while the frame plainly has no camera in it.
            set("layout", "cameraVisible", !SCREEN_ONLY.has(preset));

            // The cutout, which one arrangement is about and the rest are
            // not. Written both ways, like the camera toggle above: the
            // thumbnails promise a person standing on the wallpaper in one
            // cell and a bubble in the others, and a setting left behind makes
            // every cell after the cutout one a picture of something else.
            //
            // It is the shape control's twin — a cutout has no shape at all,
            // the matte is its outline — so leaving it on while the shape goes
            // back to a squircle is two controls describing different cameras.
            set("layout", "cameraCutout", cutoutFor(preset));

            // And straightened. An angle is the same kind of setting the
            // cutout is — part of the camera's form rather than of its
            // picture — and every cell in the grid draws an upright one, so a
            // tilt carried over from the last arrangement is the grid
            // promising something the pick does not give.
            //
            // Only when it is actually turned, so picking an arrangement does
            // not mark the angle as overridden on a clip that never set one.
            if (layout.cameraRotation !== 0) set("layout", "cameraRotation", 0);

            // And the recording's own lean, which two arrangements are about
            // and the rest are not. Written both ways like the cutout above:
            // every other cell in the grid draws the screen square on, so a
            // yaw carried over from the leaning pair would be the grid
            // promising something the pick does not give.
            //
            // The yaw and nothing else. The depth is the strength of the lean
            // rather than the lean itself, and somebody who has dialled one in
            // means it for the clip — so an arrangement that reset it would be
            // taking back a setting it was never asked about.
            //
            // Both written only when they move, so picking an arrangement does
            // not mark either as overridden on a clip that never set one.
            const yaw = screenYawFor(preset);
            if (layout.screenRotateY !== yaw) set("layout", "screenRotateY", yaw);

            // Room for the lean to be a lean of. A floor, not a value: picking
            // one of these out of a full-bleed arrangement has to give you the
            // padded card the cell shows, while a margin already wider than
            // this — or the one you get swapping to the other hand — is left
            // exactly as it is.
            if (yaw !== 0 && settings.background.padding < LEAN_PADDING) {
              set("background", "padding", LEAN_PADDING);
            }
            // Square on vertically. The pair lean side to side and the cells
            // draw them that way; a pitch left over from the Angle panel would
            // tip the picture in a direction no cell promised.
            if (yaw !== 0 && layout.screenRotateX !== 0) set("layout", "screenRotateX", 0);

            // And straightened, like the camera above and for the same reason:
            // every cell in the grid draws the recording square in its box, so
            // a roll carried over is the grid promising something the pick does
            // not give. Only when it is actually turned, so picking an
            // arrangement does not mark the angle as overridden on a clip that
            // never set one.
            if (layout.screenRotation !== 0) set("layout", "screenRotation", 0);

            // A full-frame arrangement starts flush to the edges, and square.
            //
            // `layoutBoxes` honours the padding under these two, so without this
            // the cell called "full frame" opens with a margin its own name
            // denies — and rounded corners cut off the four corners of a picture
            // that is meant to reach the edge of the frame, against nothing but
            // the background showing through them. Both written rather than
            // ignored, so the sliders still mean something afterwards: turn
            // either up and the picture follows.
            //
            // Nothing here touches the picker: its thumbnails are drawn at a
            // fixed padding precisely so a write like this cannot redraw
            // the grid.
            //
            // A full-bleed arrangement leaves the border alone. It stands
            // *outside* the picture, so at no padding there is nowhere for it
            // to be drawn and it falls off the edge on its own — clearing it as
            // well would discard a setting the arrangement has already
            // answered. The filled pair below is the one that does clear it,
            // and for the opposite reason: there is room for the ring there,
            // and it is drawn in the wrong place.
            if (fillsTheFrame(preset)) {
              set("background", "padding", 0);
              set("background", "cornerRadius", 0);
            } else if (flushPair(preset)) {
              // The hairline the pair is cut with, written rather than left to
              // whatever the arrangement before it had. The two pictures stand
              // a gap apart with their edges facing each other, and the ordinary
              // corner leaves that gap shaped like an hourglass — the round is
              // part of the arrangement here, the way the margin is part of the
              // inset ones.
              set("background", "cornerRadius", FLUSH_RADIUS);
              // And the tighter margin that goes with it. A ceiling, not a
              // value — the mirror of the lean pair's floor above: picking the
              // cell out of a generous arrangement gives the tight pair the
              // thumbnail draws, and a margin already narrower than this is
              // left exactly as it is. Zero is the one exception, because the
              // arrangement has a margin at all and a full-bleed pair has
              // nothing between the two pictures.
              if (background.padding === 0 || background.padding > FLUSH_PADDING) {
                set("background", "padding", FLUSH_PADDING);
              }
              // And no ring round the recording. The border stands *outside*
              // the picture, so in this pair it is drawn into the hair of a gap
              // the two pictures share — a line down the middle of the
              // composition on one side only, which reads as the recording
              // having an edge the camera beside it does not. Written like the
              // corner above: it is part of the arrangement, and the slider
              // still means something afterwards.
              set("background", "borderWidth", 0);
            } else {
              // And the other way round, which is the half that was missing.
              //
              // Picking Fill writes a zero, and nothing ever put one back — so
              // the next arrangement, whose whole point is standing in from the
              // edge, drew the very same flush, square-cornered picture its cell
              // had just promised a rounded gap around. The three screen-only
              // cells show three different margins and two of them delivered
              // none.
              //
              // Only from zero, each on its own. A number somebody dialled in is
              // an answer to "how much", and this is not that question — picking
              // an arrangement that has a margin at all is.
              if (background.padding === 0) {
                set("background", "padding", DEFAULT_BACKGROUND.padding);
              }
              if (background.cornerRadius === 0) {
                set("background", "cornerRadius", DEFAULT_BACKGROUND.cornerRadius);
              }
            }

            // Picking an arrangement starts it clean.
            //
            // Every crop, box and position is an answer to "how should this sit
            // in *that* arrangement", and none of them survive the question
            // changing: a zoom that framed a split's left half lands somewhere
            // arbitrary once the same picture is full-bleed, a bubble dragged
            // out of the way of one arrangement is in the way of the next, and
            // a box dragged in `custom` would otherwise sit in the settings
            // unread until the next resize snapped the picture back to it.
            //
            // So the cell delivers the picture on it, every time, and undo is
            // what puts a hand-made arrangement back.
            for (const [key, value] of Object.entries(
              freshFraming({ ...layout, cameraShape: shape }, cameraSource),
            )) {
              set("layout", key, value);
            }
          }}
        />
      </Field>
    </Section>
  );
}

/**
 * The arrangement to move to when the camera is switched on or off, if any.
 *
 * Null where the current one already agrees — the `over-*` arrangements own
 * only the screen, so the bubble simply appears and disappears within them.
 */
function cameraAgreement(preset: LayoutPreset, visible: boolean): LayoutPreset | null {
  if (visible) {
    if (preset === "screen-full") return "over-full";
    // `screen-inset` lands here too. There is no `over-*` standing that far
    // back, and the nearest arrangement that has a camera in it is the one that
    // pads the screen — a toggle that quietly did nothing would be worse than
    // one that gives up the extra margin.
    if (preset === "screen-padded" || preset === "screen-inset") return "over-padded";
    return null;
  }

  // Each camera-only arrangement hands over to the screen-only one that frames
  // the picture the same way, so switching the camera off changes what is in
  // the frame and nothing else about how it sits in it.
  if (preset === "camera-inset") return "screen-inset";
  if (preset === "camera-full" || SLOTTED.has(preset)) return "screen-padded";
  if (preset === "camera-padded") return "screen-padded";
  return null;
}

/**
 * Every framing key back at its default, for a change of arrangement.
 *
 * Picking a cell in the grid means "give me that picture", so it gives that
 * picture — nothing dragged, resized or nudged in the arrangement before it
 * survives the switch. Position included, which it was not: a bubble parked
 * bottom-left came back bottom-left in the next arrangement that left it free,
 * so the cell that promised a corner bubble delivered someone else's, and the
 * only way back to the picture on the thumbnail was to drag it there by hand.
 *
 * A clean slate is also what makes the grid honest. Every plate is drawn from
 * `DEFAULT_LAYOUT`, so any key kept across a switch is a key the thumbnail did
 * not draw.
 *
 * The camera's shape and whether it is mirrored are not framing and are not
 * here: they say what the picture *is*, not where it sits, and the arrangement
 * that wants a particular one says so where it is picked.
 */
function freshFraming(layout: LayoutSettings, cameraSource: Size | null): Partial<LayoutSettings> {
  return {
    screenOffsetX: DEFAULT_LAYOUT.screenOffsetX,
    screenOffsetY: DEFAULT_LAYOUT.screenOffsetY,
    screenX: DEFAULT_LAYOUT.screenX,
    screenY: DEFAULT_LAYOUT.screenY,
    screenWidth: DEFAULT_LAYOUT.screenWidth,
    screenHeight: DEFAULT_LAYOUT.screenHeight,
    cameraZoom: DEFAULT_LAYOUT.cameraZoom,
    cameraOffsetX: DEFAULT_LAYOUT.cameraOffsetX,
    cameraOffsetY: DEFAULT_LAYOUT.cameraOffsetY,
    cameraX: DEFAULT_LAYOUT.cameraX,
    cameraY: DEFAULT_LAYOUT.cameraY,
    cameraHeight: DEFAULT_LAYOUT.cameraHeight,
    // Off the shape rather than off the default, or a `wide` bubble would come
    // back square while the shape control still said wide.
    cameraWidth: DEFAULT_LAYOUT.cameraHeight * shapeAspect(layout.cameraShape, cameraSource),
    // Which dressing the camera takes under `custom`, which is the one
    // arrangement that reads it. Left behind, a column dragged loose from this
    // switch would be dressed as whatever the arrangement two switches ago was.
    cameraCard: DEFAULT_LAYOUT.cameraCard,
  };
}

/**
 * The camera's shape for an arrangement, at the moment it is picked.
 *
 * Only the corner is being decided here — `radiusFor` reads the shape, and
 * these two differ in nothing else: both are square, and `squircle` rounds by
 * half the edge where `rounded` takes a fraction of it.
 *
 * A bubble floating over the screen is round, because it is a picture of a
 * person and nothing else in the frame is that shape. A camera that stands *in*
 * the frame is a card, and a card is cut the way the screen beside it is cut —
 * a squircle at three quarters of the frame's height is a blob rather than a
 * shape, and a circle there is a porthole.
 *
 * The camera-only arrangements take the rectangle corner. There the camera is
 * not a picture of a person sitting in a frame — it *is* the frame's picture,
 * filling it the way a screen recording does, and a squircle's radius of half
 * the shorter edge turns a 1920×1080 picture into a lozenge. `wide` is the
 * rectangle whose aspect is the camera's own, so what it says about the shot is
 * "all of it", which is what these arrangements show.
 *
 * Null only where there is nothing to say: the screen-only cells have no camera
 * to shape, and `custom` is wherever a drag left things.
 */
function cameraShapeFor(preset: LayoutPreset): CameraShape | null {
  switch (preset) {
    case "over-full":
    case "over-padded":
      return "squircle";
    case "camera-full":
    case "camera-padded":
    case "camera-inset":
      return "wide";
    case "over-column":
    case "over-column-left":
    case "beside":
    case "beside-left":
    case "stacked":
      return "rounded";
    // The panel standing the full height of the frame, which is the camera's
    // own crop on end — the shape the arrangement is a picture of. Its corner
    // is not `SHAPE_RADIUS`'s: the pair is cut with a hairline round, and the
    // pick writes `FLUSH_CAMERA_RADIUS` over the top. See the handler.
    case "beside-fill":
    case "beside-fill-left":
      return "portrait";
    default:
      return null;
  }
}

/**
 * Whether an arrangement is about the camera's background being cut away.
 *
 * One arrangement, and a function rather than a `Set` so it reads like
 * `cameraShapeFor` beside it — both answer "what does picking this say about
 * the camera", and both are consulted in the same breath.
 */
function cutoutFor(preset: LayoutPreset): boolean {
  return (
    preset === "over-cutout" || preset === "over-cutout-lean" || preset === "over-cutout-lean-left"
  );
}

/** Arrangements with no camera in them. */
// Not the set that clears the padding — see `fillsTheFrame`. "Screen only,
// padded" is in this group and is the arrangement whose whole point is the
// margin, so clearing its padding would make it the cell above it.
const SCREEN_ONLY = new Set<LayoutPreset>(["screen-full", "screen-padded", "screen-inset"]);

/** Arrangements where the camera is a card beside the screen, not a bubble over it. */
/**
 * Arrangements that decide the camera's size for themselves.
 *
 * `stacked` is deliberately not one of them any more. In the others the camera
 * is the other half of a split and its size falls out of the space left over,
 * so a Size control would be a slider that visibly does nothing; there the
 * bubble is a separate object under the picture, and its own controls set it.
 */
const SLOTTED = new Set<LayoutPreset>([
  "beside",
  "beside-left",
  // The corner cutout decides where and how big as well — see `CUTOUT_CORNER`.
  // Dragging the person in the preview is how it is let loose.
  "over-cutout",
  // The column's height is the frame's and its width follows from that, so
  // both the Size slider and the Position map would be controls visibly doing
  // nothing. Dragging it in the preview is how it is let loose.
  "over-column",
  "over-column-left",
  // Same again: the panel is the full height of the padded area and its width
  // is that height at a fixed shape, so there is nothing left for either
  // control to say.
  "beside-fill",
  "beside-fill-left",
]);

/**
 * Arrangements that decide where the camera goes.
 *
 * Every arrangement that sizes the camera also places it, which is why this
 * was one set for a long time. The leaning pair is what split them: it stands
 * the person flush to the bottom of the frame in a fixed corner — the whole
 * look — while leaving how *big* they are to the camera's own slider. One set
 * would have meant either a Size slider that did nothing or a Position map
 * that did, and a control that answers a drag with nothing is the thing both
 * of these exist to prevent.
 *
 * Dragging the person in the preview still lets them loose, into `custom`.
 */
const PLACED = new Set<LayoutPreset>([...SLOTTED, "over-cutout-lean", "over-cutout-lean-left"]);

/** The webcam bubble. Only reachable when the recording has one. */
function CameraPanel({
  settings,
  frame,
  cameraSource,
  cameraMatte,
  cameraBlobs,
  field,
  set,
  onPreviewCameraLook,
  onPreviewLayout,
}: {
  settings: SliceSettings;
  frame: Size;
  /** The camera's own dimensions, for the `wide` shape's proportions. */
  cameraSource: Size | null;
  /** Whether the recording has a person matte beside the camera. */
  cameraMatte: boolean;
  /** Whether it fitted an outline, which the shape that follows somebody needs. */
  cameraBlobs: boolean;
  field: FieldProps;
  set: Setter;
  /** The look to draw instead of the chosen one while a row is hovered. */
  onPreviewCameraLook: (id: string | null) => void;
  /** The shape to draw instead of the chosen one while a row is hovered. */
  onPreviewLayout: (patch: Partial<LayoutSettings> | null) => void;
}) {
  const { layout } = settings;
  // Disabled rather than hidden. Controls that vanish take the panel's shape
  // with them, so turning the camera off and on again moves everything below —
  // and hides what turning it back on is going to do.
  const off = !layout.cameraVisible;
  // A cutout has no shape, corners or ring — the matte is its outline — so the
  // controls that dress a card edge are greyed while it is on, for the reason
  // the Border section gives below: in place, they still say what turning the
  // cutout off would give back.
  const cutout = layout.cameraCutout;
  // The shape fitted to whoever is on camera, which is the one that cannot be
  // turned — the outline is sampled from the footage and placed in the frame's
  // own pixels. A cutout turns: its matte is sampled in the picture's own uv.
  const follows = cameraFollows(layout, cameraBlobs);
  /**
   * Whether a plate is on, which is the third answer the shape row can hold.
   *
   * Not a shape: the leaf stays where it was underneath, exactly as the
   * cutout's does, so taking the frame off puts back the shape and the
   * roundness that were chosen before it went on.
   */
  const framed = !cutout && layout.cameraFrame !== "none";
  // Where the camera is a card beside the screen, the arrangement decides how
  // big it is and where it sits — so those controls are unavailable rather than
  // visibly doing nothing. Shape is not among them: the camera is round because
  // it is a camera, in every arrangement, and nothing in the Frame panel
  // reaches it.
  //
  // `custom` is either a card or a bubble, depending on what it was dragged out
  // of, which is exactly what `cameraCard` records.
  const slotted = SLOTTED.has(layout.preset) || (layout.preset === "custom" && layout.cameraCard);
  const placed = PLACED.has(layout.preset) || (layout.preset === "custom" && layout.cameraCard);
  // Not `!slotted`, which is a different question: `camera-*` is neither a card
  // beside the screen nor a bubble over it — it *is* the picture, and a picture
  // that shrank away from a zoom would leave the frame empty.
  const floats = cameraFloats(layout);
  const aspect = layout.cameraWidth / Math.max(layout.cameraHeight, 0.0001);

  return (
    <>
      <Section>
        <ToggleField
          icon={<CameraIcon />}
          label="Camera"
          {...field("layout", "cameraVisible")}
          value={layout.cameraVisible}
          onChange={(value) => {
            set("layout", "cameraVisible", value);
            // The arrangement has to agree. Switching the camera off inside one
            // built around it would leave the screen alone in half a frame, and
            // switching it back on inside a screen-only one would do nothing at
            // all — a toggle that visibly does nothing is worse than no toggle.
            const answer = cameraAgreement(layout.preset, value);
            if (answer) set("layout", "preset", answer);
          }}
        />

        {/* The cutout and the frames are offered as shapes, though each is
            stored in a leaf of its own beside the shape. All three answer the
            one question — what outline does the camera have — and asking it in
            three controls that greyed each other out is what this row replaced.
            The leaves stay underneath because the geometry reads them, and
            because each keeps what was chosen before the other went on: pick a
            plain shape and the frame simply lets go of it. */}
        <Field
          icon={<SquircleIcon />}
          // No label on the row, for the reason the look's list has none: the
          // control already says what it is, because the name of the shape
          // that is on is written on it.
          // Set for the clip if any of the three leaves behind the row is.
          overridden={
            field("layout", "cameraShape").overridden ||
            field("layout", "cameraCutout").overridden ||
            field("layout", "cameraFrame").overridden
          }
        >
          <CameraShapePicker
            value={cameraShapeChoice(layout)}
            disabled={off}
            icons={{
              cutout: <CutoutIcon />,
              blob: <BlobIcon />,
              circle: <CircleIcon />,
              squircle: <SquircleIcon />,
              rounded: <RoundedIcon />,
              wide: <WideIcon />,
              portrait: <PortraitIcon />,
            }}
            // Greyed rather than hidden where the *recording* cannot offer one,
            // with the reason in place of the note: the row still says the
            // shape exists, which a row that vanished would not, and the line
            // under it is where a reason can be read rather than hunted for in
            // a tooltip.
            options={{
              cutout: cameraMatte
                ? undefined
                : {
                    disabled: true,
                    note: "This recording was made before backgrounds could be removed.",
                  },
              blob: cameraBlobs
                ? undefined
                : {
                    disabled: true,
                    note: "This recording was made before the camera could be shaped this way.",
                  },
            }}
            onPreview={(choice) =>
              onPreviewLayout(
                choice === null ? null : cameraShapePatch(choice, layout, cameraSource),
              )
            }
            onChange={(choice) => {
              // Through the same patch the preview is drawn from, so what a
              // click does is what hovering showed.
              for (const [key, leaf] of Object.entries(
                cameraShapePatch(choice, layout, cameraSource),
              )) {
                set("layout", key, leaf);
              }
            }}
          />
        </Field>

        {/* The shape control writes this; the slider is how it is taken off the
          five it offers. A circle is the top of the range rather than a case of
          its own — half the shorter edge is a rounded rectangle with nothing
          straight left in it.

          Under Follow me it is the same word for a different quantity: that
          shape has no corners, so what is left for "roundness" to mean is how
          near a circle it stays. At the top it is a gentle egg, and winding it
          down lets the lobes of the silhouette through. Picking the shape puts
          it at the top.

          Greyed under a frame, where the hole in the art is the shape and
          there is nothing left for this to round. Greyed rather than hidden,
          like every other control one setting takes away — and the leaf it
          writes is deliberately left untouched underneath, so taking the frame
          off puts the slider back exactly where it was. */}
        <Slider
          icon={<CornerRadiusIcon />}
          label="Roundness"
          {...field("layout", "cameraCornerRadius")}
          value={layout.cameraCornerRadius}
          min={0}
          max={0.5}
          format={(value) => `${Math.round((value / 0.5) * 100)}%`}
          disabled={off || cutout || framed}
          onChange={(value) => set("layout", "cameraCornerRadius", value)}
        />

        <Slider
          icon={<SizeIcon />}
          label="Size"
          {...field("layout", "cameraHeight")}
          value={layout.cameraHeight}
          min={0.05}
          max={0.6}
          format={percent}
          disabled={off || slotted}
          onChange={(value) => {
            set("layout", "cameraHeight", value);
            // Both edges together, so resizing keeps whatever proportions the
            // bubble has rather than squaring it off.
            set("layout", "cameraWidth", value * aspect);
          }}
        />

        <Slider
          icon={<ZoomIcon />}
          label="Zoom"
          {...field("layout", "cameraZoom")}
          value={layout.cameraZoom}
          min={1}
          max={3}
          step={0.01}
          format={(value) => `${value.toFixed(2)}×`}
          disabled={off}
          onChange={(value) => set("layout", "cameraZoom", value)}
        />
      </Section>

      {/* Its own section, and above Position, because it is the only thing in
          this panel about how the person *looks* rather than about where the
          bubble sits and what shape it is. At the foot of Position it read as
          one more placement control, and was below the fold besides.

          On the camera, and only the camera. The whole-frame looks live in the
          Filters panel; this is a different question, because the two pictures
          are lit by different things — a room with a window in it, and a
          display — and a grade that flattered the face would be plainly wrong
          on the screen beside it. */}
      <Section title="Effects">
        {/* No label on the row: the section heading above it already says
            Effects, and the Position map below sets the precedent for a field
            whose name is its section's. */}
        <Field icon={<LookIcon />} {...field("layout", "cameraLook")}>
          <CameraLookPicker
            value={layout.cameraLook}
            disabled={off}
            onChange={(id) => set("layout", "cameraLook", id)}
            onPreview={onPreviewCameraLook}
          />
        </Field>

        {/* Only once a look is on. At "None" it is a slider for the strength of
            nothing — and the row is the one place the panel can say that the
            look is adjustable at all, so it appears with the look rather than
            sitting greyed above it. */}
        {layout.cameraLook !== "none" && (
          <Slider
            icon={<StrengthIcon />}
            label="Amount"
            {...field("layout", "cameraLookStrength")}
            value={layout.cameraLookStrength}
            min={0}
            max={1}
            step={0.01}
            disabled={off}
            format={percent}
            onChange={(value) => set("layout", "cameraLookStrength", value)}
          />
        )}

        {/* The lens's edge, on the camera.

            Labelled, unlike the look above it: that row is a grid of swatches
            that says what it is, and this one is two words in a pill that could
            be anything. Greyed under No background rather than taken away,
            the same trade the Border width makes — a person on the wallpaper has
            no edge to put glass on, and a row that vanishes takes the fact that
            the option exists with it. */}
        <Field icon={<GlassEdgeIcon />} label="Edge" {...field("layout", "cameraEdge")}>
          <Segmented<CameraEdge>
            value={layout.cameraEdge}
            disabled={off || cutout}
            options={[
              { value: "none", label: "None" },
              {
                value: "glass",
                label: "Glass",
                title: "A thick glass edge, the loupe's, round the camera",
              },
            ]}
            onChange={(value) => set("layout", "cameraEdge", value)}
          />
        </Field>

        {/* Only once there is glass, for the reason the look's Amount is: at
            None it is a slider for the depth of nothing. */}
        {layout.cameraEdge === "glass" && (
          <Slider
            icon={<StrengthIcon />}
            label="Depth"
            {...field("layout", "cameraEdgeDepth")}
            value={layout.cameraEdgeDepth}
            min={0}
            max={1}
            step={0.01}
            disabled={off || cutout}
            format={percent}
            onChange={(value) => set("layout", "cameraEdgeDepth", value)}
          />
        )}

        {/* Beside Depth rather than folded into it: one says how much glass
            there is and the other what it does to the light. At nothing the
            edge still bends the picture and catches the key light — it does it
            without a spectrum, which is what plain glass looks like. */}
        {layout.cameraEdge === "glass" && (
          <Slider
            icon={<AberrationIcon />}
            label="Fringing"
            {...field("layout", "cameraEdgeFringe")}
            value={layout.cameraEdgeFringe}
            min={0}
            max={1}
            step={0.01}
            disabled={off || cutout}
            format={percent}
            onChange={(value) => set("layout", "cameraEdgeFringe", value)}
          />
        )}
      </Section>

      <Section title="Position">
        <Field icon={<PlaceIcon />} {...field("layout", "cameraX")}>
          <CameraMap
            frame={frame}
            shape={layout.cameraShape}
            size={layout.cameraHeight}
            aspect={aspect}
            x={layout.cameraX}
            y={layout.cameraY}
            disabled={off || placed}
            onChange={(x, y) => {
              set("layout", "cameraX", x);
              set("layout", "cameraY", y);
            }}
          />
        </Field>

        {/* The same leaf a drag outside the bubble's corners writes, which is
            the way it is usually set — this is where it is read, nudged a
            degree at a time, and reset.

            Greyed on the shape that follows somebody: that outline is placed
            in the frame's own pixels and stays upright, so the bubble refuses
            to turn — see the note on `turn` in `buildRenderPlan`. Greyed
            rather than hidden, like every other control in here that one
            setting takes away — a slider that vanished would take the panel's
            shape with it. */}
        <Slider
          icon={<RotateIcon />}
          label="Rotation"
          {...field("layout", "cameraRotation")}
          value={layout.cameraRotation}
          min={-180}
          max={180}
          step={1}
          format={(value) => `${value.toFixed(0)}°`}
          disabled={off || follows}
          onChange={(value) => set("layout", "cameraRotation", value)}
        />

        <ToggleField
          icon={<MirrorIcon />}
          label="Mirror"
          {...field("layout", "cameraMirror")}
          value={layout.cameraMirror}
          disabled={off}
          // On by default because the bubble the user watched while recording
          // was mirrored; off reads as flipped against it.
          onChange={(value) => set("layout", "cameraMirror", value)}
        />
      </Section>

      {/* The camera's own, deliberately not the Frame panel's.
        
        The border there belongs to the screen recording, and it used to be the
        only one there was — so the camera wore none at all rather than have
        somebody framing a screenshot also draw a ring round a face. Its own
        leaves, in its own panel, are what make the ring askable-for without
        making it a side effect of dressing the screen. */}
      <Section title="Border">
        <Slider
          icon={<BorderIcon />}
          label="Width"
          {...field("layout", "cameraBorderWidth")}
          value={layout.cameraBorderWidth}
          min={0}
          max={0.02}
          format={percent}
          disabled={off || cutout}
          onChange={(value) => set("layout", "cameraBorderWidth", value)}
        />

        {/* Greyed at zero width rather than taken away.
          
          Both do say the same thing — there is nothing to dress — but only one
          of them says it *in place*. Hidden, the two rows collapse and the
          section silently changes height as the width slider crosses zero, which
          reads as the panel glitching; and with them gone there is nothing left
          to tell anyone the edge has a colour at all. Disabled, the answer to
          "what else could this do?" stays on screen. */}
        <ColorField
          icon={<DropletIcon />}
          label="Colour"
          {...field("layout", "cameraBorderColor")}
          value={layout.cameraBorderColor}
          disabled={off || cutout || layout.cameraBorderWidth === 0}
          onChange={(value) => set("layout", "cameraBorderColor", value)}
        />

        <Slider
          icon={<OpacityIcon />}
          label="Opacity"
          {...field("layout", "cameraBorderOpacity")}
          value={layout.cameraBorderOpacity}
          min={0}
          max={1}
          format={percent}
          disabled={off || cutout || layout.cameraBorderWidth === 0}
          onChange={(value) => set("layout", "cameraBorderOpacity", value)}
        />
      </Section>

      <Section title="When zoomed">
        <ToggleField
          icon={<ZoomOutIcon />}
          label="Shrink on zoom"
          {...field("layout", "cameraShrinkOnZoom")}
          value={layout.cameraShrinkOnZoom}
          disabled={off || !floats}
          title={floats ? undefined : "Only a camera floating over the screen can shrink"}
          onChange={(value) => set("layout", "cameraShrinkOnZoom", value)}
        />

        <Slider
          icon={<ZoomInIcon />}
          label="Size while zoomed"
          {...field("layout", "cameraShrinkTo")}
          value={layout.cameraShrinkTo}
          min={0.2}
          max={1}
          format={percent}
          disabled={off || !floats || !layout.cameraShrinkOnZoom}
          onChange={(value) => set("layout", "cameraShrinkTo", value)}
        />
      </Section>
    </>
  );
}

/**
 * The saved looks.
 *
 * Ours first, then the user's own. Never interleaved and never sorted by
 * recency across the boundary: which of the two a look came from is the most
 * useful thing about it before you have applied one.
 *
 * The panel every other one in this rail is not — it applies whole sets of
 * settings rather than editing one, which is why it has no Reset and why
 * saving sits in the header rather than among the cards.
 */
function PresetsPanel({
  presets,
  naming,
  onNaming,
}: {
  presets: PresetsState;
  naming: boolean;
  onNaming: (naming: boolean) => void;
}) {
  const [name, setName] = useState("");
  const field = useRef<HTMLInputElement | null>(null);

  // Opened fresh every time, and focused. Cleared here rather than on the way
  // out because there are now two ways out — Escape, and the header's own
  // control — and only one of them can reach this component's state.
  useEffect(() => {
    if (!naming) return;
    setName("");
    field.current?.focus();
  }, [naming]);

  const stop = () => {
    onNaming(false);
    setName("");
  };

  const save = () => {
    const trimmed = name.trim();
    // Declined rather than saved under a placeholder: a list of looks all
    // called "Untitled" is a list nobody can read.
    if (trimmed === "") return;
    presets.onSave(trimmed);
    stop();
  };

  return (
    <>
      {naming && (
        // Inline rather than a dialog. Electron has no `prompt()` — it is
        // disabled in Chromium — and a modal for one short string would be a
        // window to dismiss over a panel that is already open.
        //
        // Titled, because a bare field appearing above a grid of looks does not
        // say what typing in it will do. The line under it says what is being
        // saved, which is the part that is not obvious: a look is everything
        // dressing the picture right now, not the recording.
        <Section title="Save this look">
          <p className="-mt-1 text-[11px] text-editor-muted">
            Save the current video styles as a preset.
          </p>

          <div className="relative">
            <input
              ref={field}
              value={name}
              placeholder="Name this look"
              maxLength={40}
              className={cn(
                // Room on the right for the return key sitting in the field.
                "w-full rounded-full bg-white/5 pr-8 pl-3 text-xs outline-none",
                CONTROL_H,
                "placeholder:text-editor-muted focus:bg-white/10",
              )}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") save();
                // Backs out of naming without closing the panel — the cards are
                // still what the user came for. The header's own control does
                // the same thing, so there are two ways out and no way to lose
                // what was typed by clicking elsewhere.
                if (event.key === "Escape") {
                  event.stopPropagation();
                  stop();
                }
              }}
            />

            {/* Inside the field rather than beside it: it is not a second
                control, it is the key that already works, drawn where the
                typing is. Greyed until there is a name, because that is when
                pressing it would do nothing. */}
            <button
              type="button"
              title="Save"
              aria-label="Save this look"
              disabled={name.trim() === ""}
              className={cn(
                "absolute top-1/2 right-1 grid size-5 -translate-y-1/2 place-items-center",
                "rounded text-editor-muted [&_svg]:size-3",
                name.trim() === "" ? "opacity-30" : "hover:bg-white/10 hover:text-editor-fg",
              )}
              onClick={save}
            >
              <ReturnIcon />
            </button>
          </div>
        </Section>
      )}

      {/* Kept even when it is empty, which is the opposite of the rule the
          background picker follows about headings with nothing under them.
          There, an empty group means a category that failed to arrive; here the
          empty state *is* the invitation, and a panel that simply did not
          mention saving would not teach anybody it was possible. */}
      <Section title="Yours">
        {presets.mine.length === 0 ? (
          <p className="text-[11px] text-editor-muted">
            Nothing saved yet. Dress a recording the way you like it, then save the look.
          </p>
        ) : (
          <PresetGrid presets={presets.mine} state={presets} />
        )}
      </Section>
    </>
  );
}

/** One group's looks, two across. */
function PresetGrid({ presets, state }: { presets: ScenePreset[]; state: PresetsState }) {
  return (
    <ul className="grid grid-cols-2 gap-2">
      {presets.map((preset) => (
        <li key={preset.id}>
          <ScenePresetCard
            preset={preset}
            busy={state.applying === preset.id}
            onApply={() => state.onApply(preset)}
            onRename={(name) => state.onRename(preset.id, name)}
            onDelete={() => state.onDelete(preset.id)}
          />
        </li>
      ))}
    </ul>
  );
}

/**
 * A logo laid over the composition.
 *
 * Its own panel because it is its own object: not a property of either picture,
 * and not part of the frame around one. Everything here is off when there is no
 * file — a position and a size for a mark that does not exist are three sliders
 * describing nothing.
 */
/**
 * The look laid over the finished frame.
 *
 * A grid of small pictures over a list of names, for the reason `LayoutPicker`
 * is one: "colour splitting that grows towards the edges" is a sentence nobody
 * reads twice, and a square with its channels pulled apart is understood before
 * it has finished being looked at.
 *
 * The tiles are drawn in CSS rather than rendered. There is no offscreen
 * preview machinery here, and building one would mean either a WebGL context
 * per tile or eleven full renders a frame — for a picture that is answered
 * better anyway by the canvas two inches to the left, which shows the look on
 * the actual recording the moment a tile is clicked.
 *
 * Only the controls the chosen look reads are shown, under that look's own
 * words. Six leaves serve the whole catalogue — see `shared/filters.ts` — and
 * `uses` and `labels` are what keep a shared vocabulary from feeling shared.
 */
function FiltersPanel({
  settings,
  field,
  set,
  tuning,
  onTune,
  onBack,
}: {
  settings: SliceSettings;
  field: FieldProps;
  set: Setter;
  /** Whether the chosen look's own controls are showing rather than the grid. */
  tuning: boolean;
  onTune: () => void;
  onBack: () => void;
}) {
  const effects = settings.effects;
  const spec = filterSpec(effects.filter);

  /**
   * Choosing a look writes its own defaults with it, in one edit.
   *
   * The same move `freshFraming` makes when the arrangement changes, and for
   * the same reason: a strength dialled in for a halftone means something else
   * entirely to a fisheye, and arriving at a look that is obviously itself
   * beats arriving at one that happens to be invisible. One edit, so one undo
   * step takes the whole thing back off.
   */
  const choose = (id: FilterId | null) => {
    if (!id) {
      set("effects", "filter", null);
      return;
    }
    // Only when it is a different look. Coming back to the one already on and
    // having its controls snap to the defaults would undo whatever was dialled
    // in — and the way back in is a tap on the same tile.
    if (id !== effects.filter) {
      set("effects", "filter", id);
      for (const [key, value] of Object.entries(FILTERS[id].defaults)) {
        set("effects", key, value);
      }
    }
    onTune();
  };

  if (tuning && spec)
    return (
      <FilterOptions spec={spec} settings={settings} field={field} set={set} onBack={onBack} />
    );

  return (
    <>
      {/* No heading. The panel header already says Filters, and a section
          repeating the word the rail just opened is a label read by nobody —
          the same reason the logo's first group carries none. */}
      <Section>
        <div className={FILTER_GRID}>
          <button
            type="button"
            aria-label="No filter"
            title="No filter"
            aria-pressed={effects.filter === null}
            className={cn(FILTER_CELL, effects.filter === null && FILTER_CHOSEN)}
            onClick={() => choose(null)}
          >
            <span className={FILTER_SWATCH} style={{ background: NO_FILTER_SWATCH }} />
            <span className={FILTER_LABEL}>None</span>
          </button>

          {READY.map((id) => (
            <button
              key={id}
              type="button"
              aria-label={`${FILTERS[id].label} — ${FILTERS[id].hint}`}
              title={FILTERS[id].hint}
              aria-pressed={effects.filter === id}
              className={cn(FILTER_CELL, effects.filter === id && FILTER_CHOSEN)}
              onClick={() => choose(id)}
            >
              <span className={FILTER_SWATCH} style={{ background: FILTER_SWATCHES[id] }} />
              {effects.filter === id && (
                <span className={FILTER_EDIT} aria-hidden>
                  <PencilIcon />
                </span>
              )}
              <span className={FILTER_LABEL}>{FILTERS[id].label}</span>
            </button>
          ))}
        </div>
      </Section>
    </>
  );
}

/**
 * One look's own controls, pushed over the grid.
 *
 * The card at the top is what says which look this is and how to leave it. A
 * swatch rather than only a name, because the grid is a wall of pictures and
 * coming back to a word would make you read to find out where you are.
 *
 * The back arrow lives in the card rather than in the panel header, which is
 * where the captions editor puts its own. The header here still says Filters —
 * true of both views — so the card carries the whole of what changed, and there
 * is one way back rather than two.
 */
function FilterOptions({
  spec,
  settings,
  field,
  set,
  onBack,
}: {
  spec: FilterSpec;
  settings: SliceSettings;
  field: FieldProps;
  set: Setter;
  onBack: () => void;
}) {
  const effects = settings.effects;
  const id = effects.filter as FilterId;
  const uses = (param: FilterParam) => spec.uses.includes(param);
  const says = (param: FilterParam, fallback: string) => spec.labels[param] ?? fallback;

  return (
    <>
      <Section>
        <div className={cn("flex items-center gap-2 rounded-lg bg-white/5 p-1.5")}>
          <button
            type="button"
            aria-label="All filters"
            title="All filters"
            className={cn(
              "grid size-7 flex-none place-items-center rounded-md text-editor-muted",
              "hover:bg-white/10 hover:text-editor-fg [&_svg]:size-4",
            )}
            onClick={onBack}
          >
            <BackIcon />
          </button>

          <span
            className="block h-9 w-12 flex-none overflow-hidden rounded-[4px]"
            style={{ background: FILTER_SWATCHES[id] }}
            aria-hidden
          />

          <span className="min-w-0 flex-1 truncate text-[13px] text-editor-fg">{spec.label}</span>

          {/* Taking the look off, from the one place that is only ever reached
              with a look on. The grid can do it too — None is a tile like any
              other — but getting back to the grid to press it is the long way
              round from here, and these controls are where somebody decides
              they do not want it after all.

              Muted until reached for, then red: the same treatment the scene
              presets' delete gets, rather than a button sitting shouting beside
              the name of the thing it removes. */}
          <button
            type="button"
            aria-label="Remove filter"
            title="Remove filter"
            className={cn(
              "grid size-7 flex-none place-items-center rounded-md text-editor-muted",
              "transition-colors hover:bg-cut/20 hover:text-cut [&_svg]:size-4",
            )}
            onClick={() => {
              set("effects", "filter", null);
              // And back to the grid. The look's own controls are what this
              // view is, and with no look there are none — left here it would
              // fall through to the grid anyway, one frame later and by
              // accident rather than because anybody said so.
              onBack();
            }}
          >
            <TrashIcon />
          </button>
        </div>
      </Section>

      <Section>
        {spec.variants.length > 0 &&
          (spec.variants.length <= 3 ? (
            <Field label={says("variant", "Style")} {...field("effects", "filterVariant")}>
              <Segmented
                value={effects.filterVariant}
                options={spec.variants.map((v) => ({ value: v.id, label: v.label }))}
                onChange={(value) => set("effects", "filterVariant", value)}
              />
            </Field>
          ) : (
            <Field label={says("variant", "Style")} {...field("effects", "filterVariant")}>
              <Dropdown
                label={says("variant", "Style")}
                value={effects.filterVariant}
                options={spec.variants.map((v) => ({ value: v.id, label: v.label }))}
                onChange={(value) => set("effects", "filterVariant", value)}
              />
            </Field>
          ))}

        {uses("strength") && (
          <Slider
            icon={<StrengthIcon />}
            label={says("strength", "Strength")}
            value={effects.filterStrength}
            min={0}
            max={1}
            format={percent}
            {...field("effects", "filterStrength")}
            onChange={(value) => set("effects", "filterStrength", value)}
          />
        )}

        {uses("scale") && (
          <Slider
            icon={<SizeIcon />}
            label={says("scale", "Size")}
            value={effects.filterScale}
            min={FILTER_SCALE_MIN}
            max={FILTER_SCALE_MAX}
            step={0.0005}
            // Against the frame, because a bare 0.008 means nothing — but with
            // a decimal below ten per cent, because `percent` rounds and the
            // fine end of this range is where the ruled looks live. A CRT triad
            // at 0.008 and an LCD cell at 0.012 both read "1%" rounded, and so
            // does everything between them: the slider moves and the number
            // does not.
            format={fraction}
            {...field("effects", "filterScale")}
            onChange={(value) => set("effects", "filterScale", value)}
          />
        )}

        {uses("angle") && (
          <Slider
            icon={<AngleIcon />}
            label={says("angle", "Angle")}
            value={effects.filterAngle}
            min={0}
            max={360}
            step={1}
            format={(value) => `${Math.round(value)}°`}
            {...field("effects", "filterAngle")}
            onChange={(value) => set("effects", "filterAngle", value)}
          />
        )}

        {uses("tint") && (
          <ColorField
            icon={<DropletIcon />}
            label={says("tint", "Colour")}
            value={effects.filterTint}
            {...field("effects", "filterTint")}
            onChange={(value) => set("effects", "filterTint", value)}
          />
        )}

        {uses("animated") && (
          <ToggleField
            icon={<MoveIcon />}
            label={says("animated", "Animate")}
            value={effects.filterAnimated}
            {...field("effects", "filterAnimated")}
            onChange={(value) => set("effects", "filterAnimated", value)}
          />
        )}
      </Section>
    </>
  );
}

/**
 * A fraction of the frame, as a percentage that can be read at the fine end.
 *
 * `percent` rounds to whole numbers, which is right for a strength running 0 to
 * 1 and wrong for a pitch running 0.001 to 0.2 — seven of the catalogue's own
 * defaults land on "0%" or "1%" through it.
 */
function fraction(value: number): string {
  return value < 0.1 ? `${(value * 100).toFixed(1)}%` : `${Math.round(value * 100)}%`;
}

/** Three across, matching the layout picker's grid. */
const FILTER_GRID = "grid grid-cols-3 gap-1";

// No border. The fill is what makes a tile a tile, and it is the same fill a
// slider's track carries — these sit in the same panels as those and reading
// as one family of surface is worth more than an outline each. An edge as well
// drew a box around something that was already a shape, and twelve of them in a
// grid read as a table.
const FILTER_CELL =
  "relative flex flex-col items-center gap-1.5 rounded-lg " +
  "bg-white/5 p-2 hover:bg-white/10 disabled:pointer-events-none disabled:opacity-30";

const FILTER_CHOSEN = "ring-2 ring-selected ring-inset";

const FILTER_SWATCH = "block h-10 w-full rounded-[3px] overflow-hidden";

const FILTER_LABEL = "text-[9px] leading-tight text-editor-muted text-center";

/**
 * The pencil on the look that is on.
 *
 * Always there rather than on hover, and it is the one tile where that is
 * right: the ring already says which look is chosen, and this says the tile
 * does something *else* now — tapping it opens the look's own controls rather
 * than choosing it again. A hover-only badge would be a second action nobody
 * knew was there.
 *
 * Frosted, on the same black wash the scene presets' menu button uses, because
 * it sits over a swatch whose colour is the whole point of the tile and is
 * different on every one of them. A solid chip would be a hole punched in the
 * picture it is annotating.
 *
 * Laid over the swatch rather than the cell: the cell is padded and carries a
 * label underneath, so centring on it would put the pencil over the words.
 * `top-2` is that padding, `h-10` the swatch's own height.
 *
 * Nothing to click. The whole tile is the button, and a badge that swallowed
 * the press would leave a dead spot in the middle of it.
 */
const FILTER_EDIT =
  "pointer-events-none absolute inset-x-0 top-2 grid h-10 place-items-center " +
  "[&>svg]:size-3.5 [&>svg]:rounded-full [&>svg]:bg-black/55 [&>svg]:p-[3px] " +
  "[&>svg]:box-content [&>svg]:text-white/90 [&>svg]:backdrop-blur-sm";

/**
 * A pale block on a dark field: a picture with nothing done to it.
 *
 * One edge either side, and nothing else. Every look's tile is this same
 * picture with that look applied, so a tile can be held against "None" and the
 * difference is the whole of what the look does — which a repeating pattern
 * cannot do, because a pattern of its own reads as the subject rather than as
 * the treatment.
 */
const NO_FILTER_SWATCH = "linear-gradient(90deg, #4b5563 0 34%, #cbd5e1 34% 66%, #4b5563 66%)";

/**
 * What each look does, as a picture made of gradients.
 *
 * A suggestion rather than a rendering — `NO_FILTER_SWATCH`'s block with the
 * look's own signature on it, so the grid reads as one picture treated eleven
 * ways and every tile is directly comparable with "None".
 */
const FILTER_SWATCHES: Partial<Record<FilterId, string>> = {
  // The same block, with red left of its leading edge and cyan right of its
  // trailing one. Red and *cyan* rather than red and blue: the red channel is
  // displaced one way and both the others the other, so what a real split
  // leaves on the far edge is green and blue together. Blue alone is the thing
  // people draw when they have not looked at one.
  aberration:
    "linear-gradient(90deg, #4b5563 0 30%, #d1585d 30% 34%, #cbd5e1 34% 66%, #4ecdc4 66% 70%, #4b5563 70%)",

  // The block warmed and the field cooled, which is the split every grade in
  // the set is some version of.
  grade: "linear-gradient(90deg, #4a5b6b 0 34%, #e0c9a6 34% 66%, #4a5b6b 66%)",

  // The same edges, stepped, and only two of them. Drawn as hard stops rather
  // than a gradient, because the whole of what this does is remove the
  // in-between.
  dither: "repeating-conic-gradient(#0d0d0d 0% 25%, #f2f2f2 0% 50%) 0 0 / 5px 5px, " + "#0d0d0d",

  // The four palettes, each drawn in its own colours.
  //
  // Nothing clever: a tile whose job is to answer "which machine" has to be the
  // colours, and any shape laid over them competes with the only information
  // they carry. Stepped, because the look is a picture with nothing between
  // these.
  pico8:
    "linear-gradient(90deg, #1D2B53 0 20%, #7E2553 20% 40%, #FF004D 40% 60%, " +
    "#FFA300 60% 80%, #FFF1E8 80%)",
  gameboy: "linear-gradient(90deg, #0F380F 0 25%, #306230 25% 50%, #8BAC0F 50% 75%, #9BBC0F 75%)",
  c64:
    "linear-gradient(90deg, #0000AA 0 20%, #CC44CC 20% 40%, #DD8855 40% 60%, " +
    "#AAFF66 60% 80%, #BBBBBB 80%)",
  riso:
    "linear-gradient(90deg, #2a2a2a 0 20%, #FF4858 20% 40%, #FFD23F 40% 60%, " +
    "#1B9AAA 60% 80%, #F6F4E6 80%)",

  // The block gone soft and warm, spilling past where it ends, on a field that
  // never reaches black.
  //
  // No hard edge anywhere in it, which is what tells it apart from the glow's
  // tile: that one is a bright centre with a dark surround, and this one has a
  // lifted surround because lifting the blacks is half of what it does.
  dream:
    "radial-gradient(ellipse 80% 130% at 50% 45%, rgba(255,255,255,0.92) 0 14%, " +
    "rgba(255,217,232,0.72) 42%, rgba(196,186,214,0.55) 72%, rgba(120,116,150,0.5) 100%), " +
    "#6a6782",

  // An even grid of dots on paper. Tiled with a background-size rather than a
  // repeating-radial-gradient, which draws concentric rings from one centre —
  // a target, not a screen.
  halftone:
    "radial-gradient(circle, #1c1c1e 0 1.3px, transparent 1.6px) 0 0 / 5px 5px, " + "#e8e6e1",

  // The block cut into subpixel stripes, on a black that never quite arrives.
  lcd:
    "repeating-linear-gradient(90deg, #ff5a5a 0 2px, #5aff8a 2px 4px, #5a8aff 4px 6px), " +
    "#12181f",

  // The block bowed: the same two edges, pushed apart in the middle.
  fisheye: "radial-gradient(ellipse 150% 100% at 50% 50%, #cbd5e1 0 30%, #4b5563 52%)",

  // Scanlines over a triad, with the corners falling away.
  //
  // Coarser stripes and harder scanlines than the LCD tile, and a vignette it
  // does not have. The two looks are both RGB triads up close, so the tiles
  // have to differ by the things that actually tell them apart: a tube is
  // curved, banded and dark at the edges where a panel is flat and even.
  crt:
    "radial-gradient(ellipse 120% 120% at 50% 50%, transparent 40%, rgba(0,0,0,0.75) 100%), " +
    "repeating-linear-gradient(0deg, rgba(0,0,0,0.70) 0 1.5px, transparent 1.5px 4px), " +
    "repeating-linear-gradient(90deg, #ff4d4d 0 3px, #4dff7a 3px 6px, #4d7aff 6px 9px)",

  // The block torn sideways, a line at a time, with the colour arriving late.
  //
  // The tear is listed *first*: in CSS the first background layer is the one on
  // top, so putting the opaque block first painted straight over it and the
  // tile came out identical to "None".
  vhs:
    "repeating-linear-gradient(0deg, rgba(255,90,140,0.45) 0 2px, rgba(90,200,255,0.4) 2px 4px, transparent 4px 7px), " +
    "linear-gradient(90deg, #4b5563 0 28%, #cbd5e1 28% 60%, #4b5563 60%)",

  // A warm block with its highlight bleeding into the field, under fine grain.
  //
  // The grain is barely there on purpose. At the alpha it reads properly on a
  // frame it becomes a woven texture at tile size, and the tile stops being a
  // picture of film and becomes a picture of cloth.
  film:
    "repeating-conic-gradient(rgba(255,255,255,0.055) 0% 25%, transparent 0% 50%) 0 0 / 2px 2px, " +
    "linear-gradient(90deg, #4a4239 0 28%, #ffb07a 28% 33%, #ede0cd 33% 67%, #ffb07a 67% 72%, #4a4239 72%)",

  // The block spilling light past where it ends.
  bloom:
    "radial-gradient(ellipse 60% 120% at 50% 50%, #ffffff 0 24%, rgba(255,230,180,0.55) 46%, #3b4450 72%)",

  // Slats across the whole field, warm where the light lands and cool where it
  // does not — the split the shader itself is built on.
  "window-light":
    "repeating-linear-gradient(115deg, rgba(255,217,160,0.85) 0 7px, rgba(70,86,120,0.9) 7px 15px), " +
    "#6b7280",

  // Soft at the rim, warm through the middle, with the lines still in it.
  //
  // The scanlines are listed first and kept faint. They are what separates this
  // tile from the glow's, which is otherwise the same bright centre falling
  // away to a dark edge.
  "lost-signal":
    "repeating-linear-gradient(0deg, rgba(0,0,0,0.45) 0 1px, transparent 1px 3px), " +
    "radial-gradient(ellipse 85% 120% at 50% 50%, #ffd7a8 0 18%, #ff8a3c 45%, #2a1408 85%)",
};

function WatermarkPanel({
  settings,
  field,
  set,
  fileUrl,
  onPick,
}: {
  settings: SliceSettings;
  field: FieldProps;
  set: Setter;
  fileUrl: (file: string) => string;
  onPick: () => void;
}) {
  const mark = settings.watermark;
  const off = mark.watermark === null;

  return (
    <>
      {/* No heading over it. The panel header already says Logo, and a section
          repeating the word the rail just opened is a label read by nobody —
          the same reason the background's first group carries none. */}
      <Section>
        <Field icon={<WatermarkIcon />} {...field("watermark", "watermark")}>
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              className={cn(
                "relative grid h-24 w-full place-items-center overflow-hidden rounded-lg",
                "border border-dashed border-white/20 bg-white/5 hover:border-white/35",
              )}
              onClick={onPick}
            >
              {mark.watermark ? (
                // Contained, and on a chequer of nothing: a logo is usually
                // transparent, and a preview that filled the plate would hide
                // exactly the part that matters.
                <span
                  aria-hidden
                  className="absolute inset-2 bg-contain bg-center bg-no-repeat"
                  style={{ backgroundImage: `url("${fileUrl(mark.watermark)}")` }}
                />
              ) : (
                <span className="text-[11px] text-editor-muted">Choose an image…</span>
              )}
            </button>

            {mark.watermark && (
              <button
                type="button"
                className="self-start rounded px-1 text-[11px] text-editor-muted hover:text-editor-fg"
                onClick={() => set("watermark", "watermark", null)}
              >
                Remove
              </button>
            )}
          </div>
        </Field>
      </Section>

      <Section title="Placement">
        <Slider
          icon={<SizeIcon />}
          label="Size"
          {...field("watermark", "watermarkWidth")}
          value={mark.watermarkWidth}
          min={0.02}
          max={0.5}
          format={percent}
          disabled={off}
          onChange={(value) => {
            // Both edges together, so resizing keeps the proportions the mark
            // was placed with rather than squaring it off — the same rule the
            // camera's Size slider follows.
            const aspect = mark.watermarkWidth / Math.max(mark.watermarkHeight, 0.001);
            set("watermark", "watermarkWidth", value);
            set("watermark", "watermarkHeight", value / aspect);
          }}
        />

        <Slider
          icon={<CornerRadiusIcon />}
          label="Corner radius"
          {...field("watermark", "watermarkRadius")}
          value={mark.watermarkRadius}
          min={0}
          // Half the mark's shorter edge, where a square one has become a
          // circle. The background's radius stops at a tenth because it is
          // measured against the frame and a tenth of that is already a very
          // round corner; this is measured against the mark itself, so the
          // whole range is reachable and worth offering.
          max={0.5}
          format={percent}
          disabled={off}
          onChange={(value) => set("watermark", "watermarkRadius", value)}
        />

        <Slider
          icon={<OpacityIcon />}
          label="Opacity"
          {...field("watermark", "watermarkOpacity")}
          value={mark.watermarkOpacity}
          min={0}
          max={1}
          format={percent}
          disabled={off}
          onChange={(value) => set("watermark", "watermarkOpacity", value)}
        />

        {/* The logo's ring. Zero by default, like its radius — a mark drawn to
            the edges of its own file wants neither, and both are here for the
            one that is a card or a screenshot. */}
        <Slider
          icon={<BorderIcon />}
          label="Border"
          {...field("watermark", "watermarkBorderWidth")}
          value={mark.watermarkBorderWidth}
          min={0}
          // The camera's ceiling, and for the same reason: this is a fraction
          // of the frame, and two per cent of it is already a heavy line.
          max={0.02}
          format={percent}
          disabled={off}
          onChange={(value) => set("watermark", "watermarkBorderWidth", value)}
        />

        {/* Greyed at zero width rather than taken away, the way the camera's
            is: hidden, the section changes height as the slider crosses zero
            and nothing is left to say the edge has a colour at all. */}
        <ColorField
          icon={<DropletIcon />}
          label="Border colour"
          {...field("watermark", "watermarkBorderColor")}
          value={mark.watermarkBorderColor}
          disabled={off || mark.watermarkBorderWidth === 0}
          onChange={(value) => set("watermark", "watermarkBorderColor", value)}
        />

        {/* One control, not the background's three. How dark it is is the only
            part anybody has an opinion about under a logo; the blur and the
            drop are worked out from the mark's own size — see
            `WATERMARK_SHADOW_BLUR`. */}
        <Slider
          icon={<ShadowIcon />}
          label="Shadow"
          {...field("watermark", "watermarkShadow")}
          value={mark.watermarkShadow}
          min={0}
          max={1}
          format={percent}
          disabled={off}
          onChange={(value) => set("watermark", "watermarkShadow", value)}
        />

        {/* The map at the foot of the group rather than the head of it. Every
            other panel leads with one because position is the first thing
            asked of a picture the recording placed; a logo is dropped in and
            then *tuned* — how big, how round, how present — and the corner it
            sits in is usually the one it was put in. Reading order follows the
            work rather than the geometry. */}
        <Field icon={<PlaceIcon />} {...field("watermark", "watermarkX")}>
          <CameraMap
            frame={{ width: 16, height: 9 }}
            shape="rounded"
            size={mark.watermarkWidth}
            aspect={mark.watermarkWidth / Math.max(mark.watermarkHeight, 0.001)}
            x={mark.watermarkX}
            y={mark.watermarkY}
            disabled={off}
            onChange={(x, y) => {
              set("watermark", "watermarkX", x);
              set("watermark", "watermarkY", y);
            }}
          />
        </Field>
      </Section>
    </>
  );
}

/**
 * The pointer, composited from the positions sampled during capture.
 *
 * Only reachable when the recording was made with the system cursor switched
 * off — otherwise the pointer is part of the picture and none of this applies.
 */

/**
 * The shortcuts the recording saw, as rows of key caps.
 *
 * Its own panel rather than a section under Cursor, where it started: the two
 * are both about what the *input* left on the picture, but a chord is not a
 * pointer — it has its own typeface, its own plate and its own place in the
 * frame, which is a panel's worth of choices rather than a group at the foot
 * of somebody else's.
 *
 * Only offered where the recording kept a chord, so there is no empty state
 * to write: the rail leaves the tab out instead. See `categories`.
 */
function KeyboardPanel({
  settings,
  field,
  set,
  hasShortcuts,
  hasKeys,
  onAudition,
  onPlaySample,
}: {
  settings: SliceSettings;
  field: FieldProps;
  set: Setter;
  /** Whether the recording kept a chord worth drawing. */
  hasShortcuts: boolean;
  /** Whether it kept a press worth making a sound for — see `hasKeys`. */
  hasKeys: boolean;
  onAudition: (bus: "keys" | "clicks", profile: string) => void;
  onPlaySample: (profile: string, volume: number) => void;
}) {
  const { layout, audio } = settings;

  // Through the same fallback the preview and the export use, so a keyboard
  // this build does not know shows as Off rather than as a blank menu.
  const keySound = keySoundId(audio.keySound);

  // The caps on the picture, which a recording with no chord in it has nothing
  // to draw. The sound below applies to every press, so it stands whether or
  // not this does — see the rail's note.
  const caps = hasShortcuts && (
    <Section>
      <ToggleField
        icon={<KeyboardIcon />}
        label="Show shortcuts"
        {...field("layout", "keysVisible")}
        value={layout.keysVisible}
        onChange={(value) => set("layout", "keysVisible", value)}
      />

      <Field icon={<KeyPlateIcon />} label="Keys" {...field("layout", "keysPlate")}>
        <Segmented<KeyPlate>
          value={keyPlate(layout.keysPlate)}
          disabled={!layout.keysVisible}
          options={KEY_PLATE_IDS.map((id) => ({
            value: id,
            label: KEY_PLATES[id].label,
            title: KEY_PLATES[id].hint,
          }))}
          onChange={(value) => set("layout", "keysPlate", value)}
        />
      </Field>

      {/* The lettering and the backing are two controls because they are two
          questions, and only one of them is a colour: the backing is always
          dark — see `keysColor` — and what is adjustable about it is how much
          of the recording shows through. */}
      <ColorField
        icon={<DropletIcon />}
        label="Text"
        overridden={field("layout", "keysColor").overridden}
        disabled={!layout.keysVisible}
        value={layout.keysColor}
        onChange={(value) => set("layout", "keysColor", value)}
      />

      {/* Greyed under Plain, which is the one dressing with nothing behind the
          letters to fade — the slider would move and the picture would not,
          which reads as a broken control rather than as a style that has no
          backing. Greyed rather than hidden, like every other control in the
          panel that one setting takes away. */}
      <Slider
        icon={<OpacityIcon />}
        label="BG opacity"
        {...field("layout", "keysOpacity")}
        value={layout.keysOpacity}
        min={0}
        max={1}
        format={percent}
        disabled={!layout.keysVisible || keyPlate(layout.keysPlate) === "plain"}
        onChange={(value) => set("layout", "keysOpacity", value)}
      />

      {/* Across the useful range rather than across the frame — see
          `keySizeSlider`. The leaf underneath is still a fraction of the
          frame's shorter edge, like every other geometry leaf; it is only the
          control that is in the units somebody is thinking in. */}
      <Slider
        icon={<SizeIcon />}
        label="Size"
        {...field("layout", "keysSize")}
        value={keySizeSlider(layout.keysSize)}
        min={0}
        max={1}
        format={percent}
        disabled={!layout.keysVisible}
        onChange={(value) => set("layout", "keysSize", keySizeLeaf(value))}
      />

      <Field icon={<PlaceIcon />} label="Position" {...field("layout", "keysPosition")}>
        <Segmented<KeyPosition>
          value={layout.keysPosition}
          disabled={!layout.keysVisible}
          options={[
            { value: "top", label: "Top" },
            { value: "bottom", label: "Bottom" },
          ]}
          onChange={(value) => set("layout", "keysPosition", value)}
        />
      </Field>
    </Section>
  );

  return (
    <>
      {caps}

      {/* The sound every press makes.
          Here rather than under Audio, where it lived with the click's: this
          panel is what the keyboard does in the video, and what it does is
          show the chords and make a noise. Audio is the faders for the tracks
          the recording actually caught.

          Its own section under the caps, because it answers to a different
          question of the recording — every press, not the chords — and on a
          take of somebody typing prose it is the only thing in the panel.

          Headed even when it is the only section, unlike the usual rule that a
          heading over one control is the panel's name said twice. The row
          below has no label of its own now, so without this a panel called
          Keyboard would offer a waveform and the word "Off" and nothing
          saying which of the keyboard's several properties that is.

          "Typing sound" rather than "Sound", because what it makes a noise for
          is every press — not the chords the section above draws. The two
          halves of this panel answer to different questions of the recording,
          and the heading is where that is said. */}
      {hasKeys && (
        <Section title="Typing sound">
          <Field icon={<WaveformIcon />} {...field("audio", "keySound")}>
            <Dropdown
              label="Typing sound"
              value={keySound}
              options={[
                { value: SOUND_OFF, label: "Off" },
                ...KEY_SOUNDS.map((sound) => ({ value: sound.id, label: sound.label })),
              ]}
              // The keyboard again on every row, the way the field above the
              // list carries it: once the list has taken the panel over, the
              // header is the only thing left saying what these ten names are
              // names of. Off is the one row that is not a keyboard.
              icon={(option) => (option.value === SOUND_OFF ? <NoneIcon /> : <KeyboardIcon />)}
              // Every row but Off, which has nothing to play.
              action={(option) =>
                option.value === SOUND_OFF ? null : (
                  <PlaySampleButton
                    label={option.label}
                    onClick={() => onPlaySample(option.value, audio.keySoundVolume)}
                  />
                )
              }
              onChange={(value) => {
                set("audio", "keySound", value);
                if (value !== SOUND_OFF) onAudition("keys", value);
              }}
            />
          </Field>

          <Slider
            icon={<SpeakerIcon />}
            label="Volume"
            {...field("audio", "keySoundVolume")}
            value={audio.keySoundVolume}
            min={0}
            max={2}
            format={percent}
            disabled={keySound === SOUND_OFF}
            onChange={(value) => set("audio", "keySoundVolume", value)}
          />
        </Section>
      )}
    </>
  );
}

/**
 * The layout leaves picking a pointer style writes.
 *
 * One function, read by both the commit and the hover preview, so what a tile
 * shows under the pointer is exactly what pressing it does. That is the rule
 * `withLayoutPreview` exists to keep: a preview computed separately from the
 * write is a preview that will eventually lie, and the lie is only found after
 * the click.
 *
 * The sound is **not** here, and that is deliberate rather than an omission:
 * it is an audio leaf, and a grid that played a sound for every tile the
 * pointer crossed on the way to the one being aimed at would be unusable. The
 * commit writes it separately.
 */
function cursorStyleLeaves(id: string, layout: LayoutSettings): Partial<LayoutSettings> {
  const patch: Partial<LayoutSettings> = { cursorStyle: id };

  // A tag with nothing on it draws nothing — see `cursorName` — so picking one
  // of the labelled pointers with no name set lands a pointer that looks
  // exactly like the plain one beside it, and the control that would say why
  // is a row further down. It arrives named instead, and named the one thing
  // that is true of every recording.
  //
  // Only when there is nothing there: a name typed once is kept through every
  // style change, and writing over it would make this the one picker that
  // throws work away.
  if (cursorTag(id) !== null && layout.cursorName.trim() === "") {
    patch.cursorName = DEFAULT_CURSOR_NAME;
  }

  // A style that arrives with a mark writes it — the stick is a prop, and a
  // prop that lands on the picture and leaves nothing behind is half of one.
  // The mark's own colour goes with it, the way choosing that mark directly
  // would write it.
  const arrives = cursorArrivesWith(id);
  if (arrives) {
    patch.clickEffect = arrives.mark;
    const spec = clickEffect(arrives.mark);
    if (spec) patch.clickColor = spec.color;
  }

  return patch;
}

function CursorPanel({
  settings,
  field,
  set,
  cursorUrl,
  hasCursor,
  hasClicks,
  onPreviewLayout,
  onAudition,
  onPlaySample,
}: {
  settings: SliceSettings;
  field: FieldProps;
  set: Setter;
  cursorUrl: (file: string) => string;
  /**
   * Whether the pointer is a layer here. False leaves only the click marks:
   * a recording with the pointer baked into its frames still has its presses,
   * and every other control in here would be dead.
   */
  hasCursor: boolean;
  /** Whether there is a press for a mark to land on. */
  hasClicks: boolean;
  /** The pointer style under the cursor in the style grid, as leaves. */
  onPreviewLayout: (patch: Partial<LayoutSettings> | null) => void;
  /** Plays a sound on the bus it belongs to, so a choice is heard in place. */
  onAudition: (bus: "keys" | "clicks", profile: string) => void;
  /** Plays one sample on its own, for a row of the list. */
  onPlaySample: (profile: string, volume: number) => void;
}) {
  const { layout, audio } = settings;
  const off = !layout.cursorVisible;
  const noMark = layout.clickEffect === "none";

  // Through the same fallback the preview and the export use, so a sound this
  // build does not know shows as Off rather than as a blank menu — and a
  // choice made here is always one the addon can render.
  const clickSound = clickSoundId(audio.clickSound);

  // Under the pointer's own group when there is one, on its own when there is
  // not. One value in two places rather than two copies of the controls.
  const marks = hasClicks && (
    <Section title="Click">
      {/* No label: the row names the mark it is showing, under a heading that
          already says Click. The trade is the one the `Field` note describes —
          nowhere to show the clip overrides it, the panel's Reset being the
          tell instead. Same as the pointer's row above. */}
      <Field icon={<ClickMarkIcon />} {...field("layout", "clickEffect")}>
        <ClickEffectPicker
          // Resolved rather than passed straight through, for the reason the
          // pointer style is: a project naming a mark this build no longer
          // ships shows none chosen rather than a selection off the grid.
          value={clickEffectId(layout.clickEffect)}
          // Choosing a mark writes its own colour with it, the way a filter
          // writes its defaults — and only when it is a different mark, so
          // a tap on the tile already on does not undo a colour dialled in.
          onChange={(value) => {
            if (value === layout.clickEffect) return;
            set("layout", "clickEffect", value);
            const spec = clickEffect(value);
            if (spec) set("layout", "clickColor", spec.color);
          }}
        />
      </Field>

      <ColorField
        icon={<DropletIcon />}
        label="Colour"
        overridden={field("layout", "clickColor").overridden}
        disabled={noMark}
        value={layout.clickColor}
        onChange={(value) => set("layout", "clickColor", value)}
      />

      <Slider
        icon={<SizeIcon />}
        label="Size"
        {...field("layout", "clickSize")}
        value={layout.clickSize}
        min={0.03}
        max={0.25}
        step={0.005}
        disabled={noMark}
        format={percent}
        onChange={(value) => set("layout", "clickSize", value)}
      />

      {/* The sound a press makes, beside the mark it makes.
          It lived under Audio, with the keyboard's, on the grounds that both
          are sounds. They are — and so is the music row, which is not there
          either. What somebody is doing when they reach for this is dressing
          a click: the mark, its colour, its size and its sound are one
          decision taken in one sitting, and two of them being a panel away
          made the pair of them something to go and find. Audio is the faders
          for what the recording actually caught. */}
      <Field icon={<WaveformIcon />} {...field("audio", "clickSound")}>
        <Dropdown
          label="Click sound"
          value={clickSound}
          options={[
            { value: SOUND_OFF, label: "Off" },
            ...CLICK_SOUNDS.map((sound) => ({ value: sound.id, label: sound.label })),
          ]}
          icon={(option) => (option.value === SOUND_OFF ? <NoneIcon /> : <MouseIcon />)}
          // Every row but Off, which has nothing to play.
          action={(option) =>
            option.value === SOUND_OFF ? null : (
              <PlaySampleButton
                label={option.label}
                onClick={() => onPlaySample(option.value, audio.clickSoundVolume)}
              />
            )
          }
          onChange={(value) => {
            set("audio", "clickSound", value);
            if (value !== SOUND_OFF) onAudition("clicks", value);
          }}
        />
      </Field>

      <Slider
        icon={<SpeakerIcon />}
        label="Volume"
        {...field("audio", "clickSoundVolume")}
        value={audio.clickSoundVolume}
        min={0}
        max={2}
        format={percent}
        disabled={clickSound === SOUND_OFF}
        onChange={(value) => set("audio", "clickSoundVolume", value)}
      />
    </Section>
  );

  return (
    <>
      {/* Click marks with no pointer layer: a baked-in pointer still has its
          presses, and every other section in here would be dead. */}
      {!hasCursor && marks}
      {hasCursor && (
        <>
          <Section>
            <ToggleField
              icon={<EyeIcon />}
              label="Pointer"
              {...field("layout", "cursorVisible")}
              value={layout.cursorVisible}
              onChange={(value) => set("layout", "cursorVisible", value)}
            />

            {/* No label: the row names the pointer it is showing, and a word
            over it said the same thing twice. The trade is the one the `Field`
            note describes — nowhere to show the clip overrides it, the panel's
            Reset being the tell instead. */}
            <Field icon={<CursorIcon />} {...field("layout", "cursorStyle")}>
              <CursorPicker
                // Resolved rather than passed straight through, so a project naming a
                // style this build no longer ships shows the one actually being drawn
                // instead of no selection at all.
                value={cursorStyle(layout.cursorStyle).id}
                imageUrl={cursorUrl}
                disabled={off}
                // Only on a *different* style, so pressing the tile already on
                // does not undo a mark dialled in afterwards. Same shape as
                // the mark picker below, and for the same reason.
                onChange={(value) => {
                  if (value === cursorStyle(layout.cursorStyle).id) return;
                  for (const [key, leaf] of Object.entries(cursorStyleLeaves(value, layout))) {
                    set("layout", key, leaf);
                  }

                  // The sound, which is the one thing a style brings that is
                  // not a layout leaf — and the one thing the hover preview
                  // deliberately leaves out. See `cursorStyleLeaves`.
                  const arrives = cursorArrivesWith(value);
                  if (arrives) set("audio", "clickSound", arrives.sound);
                }}
                onPreview={(value) =>
                  onPreviewLayout(value === null ? null : cursorStyleLeaves(value, layout))
                }
              />
            </Field>

            {/* Only under a style that wears one. The name is kept when the
            style changes — see `cursorName` — so this comes back filled in,
            and a style picked with nothing in it arrives named.

            No label: the box is a text box with the name already in it, and a
            word over it said the same thing twice. The trade is the one the
            `Field` note describes — nowhere to show the clip overrides it, the
            panel's Reset being the tell instead. */}
            {cursorTag(layout.cursorStyle) !== null && (
              <Field icon={<TextIcon />} {...field("layout", "cursorName")}>
                <input
                  value={layout.cursorName}
                  placeholder="Who is pointing"
                  maxLength={MAX_NAME}
                  disabled={off}
                  spellCheck={false}
                  className={cn(
                    "w-full rounded-full bg-white/5 px-3 text-xs outline-none",
                    CONTROL_H,
                    "placeholder:text-editor-muted focus:bg-white/10 disabled:opacity-40",
                  )}
                  onChange={(event) => set("layout", "cursorName", event.target.value)}
                  // Return leaves the field; the value is already saved on every
                  // keystroke. The editor's shortcuts already stand down for an
                  // `INPUT`, so nothing typed here is read as a command.
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                />
              </Field>
            )}

            <Slider
              icon={<SizeIcon />}
              label="Size"
              {...field("layout", "cursorSize")}
              value={layout.cursorSize}
              // The stick cannot be drawn smaller than the length that gets its
              // handle off the frame — see `reachingSize` — so its slider stops
              // where the drawing does. Left at 0.015 it would be half a
              // control's travel with nothing on the other end of it.
              min={cursorReach(layout.cursorStyle) === null ? 0.015 : 0.035}
              max={0.12}
              step={0.001}
              disabled={off}
              // Shown against the default rather than as a fraction: 0.035 of the
              // shorter edge means nothing to anyone.
              format={(value) => `${(value / 0.035).toFixed(1)}×`}
              onChange={(value) => set("layout", "cursorSize", value)}
            />
          </Section>

          {marks}

          <Section title="Motion">
            <Slider
              icon={<SmoothingIcon />}
              label="Smoothing"
              {...field("layout", "cursorSmoothing")}
              value={layout.cursorSmoothing}
              min={0}
              max={1}
              step={0.05}
              disabled={off}
              // A share of the smoothing rather than the lag in milliseconds it
              // buys: what anyone is judging is the path on screen, and nobody
              // picks a pointer by how far behind their hand it runs.
              format={(value) => (value === 0 ? "Off" : `${Math.round(value * 100)}%`)}
              onChange={(value) => set("layout", "cursorSmoothing", value)}
            />

            <Slider
              icon={<BlurIcon />}
              label="Motion blur"
              {...field("layout", "cursorMotionBlur")}
              value={layout.cursorMotionBlur}
              min={0}
              max={1}
              step={0.05}
              disabled={off}
              // A share of a full shutter, shown the way Smoothing above is: the
              // streak's length comes from how fast the pointer is actually going,
              // and a figure in pixels would be a number nobody can picture.
              format={(value) => (value === 0 ? "Off" : `${Math.round(value * 100)}%`)}
              onChange={(value) => set("layout", "cursorMotionBlur", value)}
            />

            <Slider
              icon={<LeanIcon />}
              label="Lean"
              {...field("layout", "cursorTilt")}
              value={layout.cursorTilt}
              min={0}
              max={1}
              step={0.05}
              // Off for the stick, which is drawn at one angle and leaned about
              // its fingertip: a lean that nudges an arrow's tail swings two
              // frames of handle across the picture. `cursorItems` drops it
              // too — this is the control saying so rather than going quiet.
              disabled={off || cursorReach(layout.cursorStyle) !== null}
              // A share of the small maximum angle rather than the angle itself,
              // shown the way Smoothing and Motion blur above are.
              format={(value) => (value === 0 ? "Off" : `${Math.round(value * 100)}%`)}
              onChange={(value) => set("layout", "cursorTilt", value)}
            />
          </Section>

          <Section title="Shadow">
            <Slider
              icon={<ShadowIcon />}
              label="Opacity"
              {...field("layout", "cursorShadowOpacity")}
              value={layout.cursorShadowOpacity}
              min={0}
              max={1}
              format={percent}
              disabled={off}
              onChange={(value) => set("layout", "cursorShadowOpacity", value)}
            />

            <Slider
              icon={<BlurIcon />}
              label="Blur"
              {...field("layout", "cursorShadowBlur")}
              value={layout.cursorShadowBlur}
              min={0}
              max={0.05}
              format={percent}
              disabled={off || layout.cursorShadowOpacity === 0}
              onChange={(value) => set("layout", "cursorShadowBlur", value)}
            />

            <Slider
              icon={<ShadowOffsetIcon />}
              label="Offset"
              {...field("layout", "cursorShadowY")}
              value={layout.cursorShadowY}
              min={0}
              max={0.03}
              format={percent}
              disabled={off || layout.cursorShadowOpacity === 0}
              onChange={(value) => set("layout", "cursorShadowY", value)}
            />
          </Section>

          <Section title="Hiding">
            <ToggleField
              icon={<TypingIcon />}
              label="Hide while typing"
              {...field("layout", "cursorHideWhileTyping")}
              value={layout.cursorHideWhileTyping}
              disabled={off}
              onChange={(value) => set("layout", "cursorHideWhileTyping", value)}
            />

            <ToggleField
              icon={<EyeOffIcon />}
              label="Hide when still"
              {...field("layout", "cursorAutoHide")}
              value={layout.cursorAutoHide}
              disabled={off}
              onChange={(value) => set("layout", "cursorAutoHide", value)}
            />

            <Slider
              icon={<ClockIcon />}
              label="After"
              {...field("layout", "cursorHideAfter")}
              value={layout.cursorHideAfter}
              min={0.5}
              max={10}
              step={0.5}
              disabled={off || !layout.cursorAutoHide}
              format={(value) => `${value}s`}
              onChange={(value) => set("layout", "cursorHideAfter", value)}
            />
          </Section>
        </>
      )}
    </>
  );
}

/**
 * Captions, drawn from what was said.
 *
 * The one panel whose controls need something made before they do anything, so
 * the transcript's own state sits above them rather than in a dialog: with no
 * transcript there is nothing to style, and the button that makes one is the
 * first thing the eye should land on.
 */
function CaptionsPanel({
  settings,
  captions,
  field,
  set,
  onPreviewFont,
  fonts,
  onEdit,
}: {
  settings: SliceSettings;
  captions: CaptionsState;
  field: FieldProps;
  set: Setter;
  onPreviewFont: (preview: FontPreview | null) => void;
  /** The hosted faces, which captions are offered as well as the shipped ones. */
  fonts: Fonts;
  /** Open the words for correction. */
  onEdit: () => void;
}) {
  const values: CaptionSettings = settings.captions;
  // Off when captions are switched off *or* when there is nothing to draw. Both
  // are the same thing to the controls, and a live style picker over a
  // recording with no words is a promise the preview will not keep.
  const off = !values.captionsOn || !captions.ready;

  return (
    <>
      <Section>
        <Transcription captions={captions} />

        {/* First, because it is the question every control below depends on:
          with captions off, nothing else here changes the picture. */}
        <ToggleField
          icon={<EyeIcon />}
          label="Show captions"
          {...field("captions", "captionsOn")}
          value={values.captionsOn}
          disabled={!captions.ready}
          title={captions.ready ? undefined : "Generate captions first"}
          onChange={(value) => set("captions", "captionsOn", value)}
        />

        <LanguageField captions={captions} />

        {/* A row shaped like the language picker above it, because both push a
          view over the panel — one a list, one the words. A misheard word is
          the first thing anyone notices about captions, so it sits above the
          styling. Dead until there are words, for the reason the switch is. */}
        <Field icon={<PencilIcon />}>
          <PushRow
            label="Edit captions"
            disabled={!captions.ready}
            title={captions.ready ? undefined : "Generate captions first"}
            onClick={onEdit}
          />
        </Field>

        <Field icon={<CaptionsIcon />} {...field("captions", "captionStyle")}>
          <CaptionStylePicker
            // Resolved rather than passed through, so a project naming a look this
            // build no longer ships shows the one actually being drawn instead of
            // no selection at all.
            value={captionStyle(values.captionStyle).id}
            accent={values.captionAccent}
            disabled={off}
            onChange={(value) => set("captions", "captionStyle", value)}
          />
        </Field>
      </Section>

      <Section title="Text">
        <Field icon={<FontIcon />} {...field("captions", "captionFont")}>
          <FontPicker
            value={values.captionFont}
            disabled={!values.captionsOn}
            fonts={fonts}
            // Only while there are words to set in it. With captions off the
            // picker is dead anyway, but a recording with no speech draws no
            // cues either, and a hover there would re-rasterise nothing at all
            // on every row crossed.
            onPreview={
              off
                ? undefined
                : (font) => onPreviewFont(font === null ? null : { what: "captions", font })
            }
            onChange={(id) => set("captions", "captionFont", id)}
          />
        </Field>

        <Slider
          icon={<SizeIcon />}
          label="Size"
          {...field("captions", "captionSize")}
          value={values.captionSize}
          min={0.025}
          max={0.11}
          step={0.001}
          disabled={off}
          // Against the default rather than as a fraction, the way the pointer's
          // size is: 0.05 of the shorter edge means nothing to anyone.
          format={(value) => `${(value / 0.05).toFixed(1)}×`}
          onChange={(value) => set("captions", "captionSize", value)}
        />
      </Section>

      <Section title="Placement">
        <Field icon={<PlaceIcon />} {...field("captions", "captionPlace")}>
          <Segmented<CaptionPlace>
            value={values.captionPlace}
            options={[
              { value: "top", label: "Top" },
              { value: "middle", label: "Middle" },
              { value: "bottom", label: "Bottom" },
            ]}
            disabled={off}
            onChange={(value) => set("captions", "captionPlace", value)}
          />
        </Field>

        <Slider
          icon={<OffsetIcon />}
          label="Distance from edge"
          {...field("captions", "captionOffset")}
          value={values.captionOffset}
          min={0}
          max={0.25}
          step={0.005}
          // Middle has no edge to be measured from, so the control says so by
          // going dead rather than by moving nothing.
          disabled={off || values.captionPlace === "middle"}
          format={percent}
          onChange={(value) => set("captions", "captionOffset", value)}
        />

        <Slider
          icon={<LinesIcon />}
          label="Lines"
          {...field("captions", "captionLines")}
          value={values.captionLines}
          min={1}
          max={3}
          step={1}
          // A look that shows one word at a time has no line to fill, so this
          // would move a number nothing reads. Dead rather than missing: the
          // control belongs to captions, not to one look.
          disabled={off || captionStyle(values.captionStyle).perWord}
          format={(value) => (value === 1 ? "1 line" : `${value} lines`)}
          onChange={(value) => set("captions", "captionLines", value)}
        />

        <ColorField
          icon={<DropletIcon />}
          label="Spoken word"
          {...field("captions", "captionAccent")}
          value={values.captionAccent}
          onChange={(value) => set("captions", "captionAccent", value)}
        />
      </Section>
    </>
  );
}

/**
 * Which language the captions are heard in.
 *
 * Changing it starts again from nothing in the new one, because there is no
 * other meaning a change could have: the words already here are in the old
 * language, and every file has been listened to. It is remembered too, so the
 * next recording is transcribed in it from the start rather than in English
 * first and then again.
 *
 * Dead while a run is going. A second run is refused by main anyway, and a
 * picker that changed and then did nothing would say the change had worked.
 */
function LanguageField({ captions }: { captions: CaptionsState }) {
  const running = captions.stage === "preparing" || captions.stage === "transcribing";
  if (captions.languages.length === 0 || captions.language === null) return null;

  const options = languageOptions(captions.languages, captions.language);

  return (
    // No label: the value is a language's name, which says what the row is,
    // and the list's own header says "Language" once it is open.
    <Field icon={<LanguageIcon />}>
      <Dropdown
        label="Language"
        value={captions.language}
        options={options}
        disabled={running}
        onChange={(language) => {
          if (language !== captions.language) captions.onLanguage(language);
        }}
      />
    </Field>
  );
}

/**
 * The rows, named and grouped: on this Mac first, then what downloads.
 *
 * Grouped because a language that downloads first is a wait of a minute or
 * more under "Getting ready", and saying so before it is picked is what makes
 * that wait expected rather than a hang. The language in force is always a
 * row, even when the list does not carry it — a transcript from an older
 * engine, or a model since removed — or the control would show a value it
 * cannot show.
 */
function languageOptions(
  languages: readonly SpeechLanguage[],
  current: string,
): { value: string; label: string; group?: string }[] {
  const listed = languages.some((language) => language.id === current)
    ? languages
    : [{ id: current, installed: true }, ...languages];

  const named = listed.map((language) => ({
    value: language.id,
    label: languageName(language.id),
    installed: language.installed,
  }));
  const byName = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);
  const here = named.filter((row) => row.installed).sort(byName);
  const later = named.filter((row) => !row.installed).sort(byName);
  // Headings only when there are two kinds of row. A list that is all one kind
  // has its name in the header already.
  const grouped = here.length > 0 && later.length > 0;

  return [
    ...here.map(({ value, label }) => ({ value, label, ...(grouped && { group: "On this Mac" }) })),
    ...later.map(({ value, label }) => ({
      value,
      label,
      ...(grouped && { group: "Downloads when picked" }),
    })),
  ];
}

/** "Spanish (Mexico)" for `es-MX`, in English like the rest of the app. */
const LANGUAGE_NAMES = new Intl.DisplayNames(["en"], { type: "language" });

function languageName(id: string): string {
  try {
    return LANGUAGE_NAMES.of(id) ?? id;
  } catch {
    // `of` throws on a tag it cannot parse, rather than returning the code.
    return id;
  }
}

/**
 * How the transcript is coming along.
 *
 * Reports, rather than offers. A recording with a microphone transcribes itself
 * when it is opened — there is nothing to decide, so there is no button — and
 * this exists to say why the controls below are dead for the few seconds that
 * takes, and to say so plainly if it could not be done at all.
 *
 * A bar rather than a spinner because a long take is minutes of work, and a
 * spinner over minutes is indistinguishable from a hang.
 */
function Transcription({ captions }: { captions: CaptionsState }) {
  const running = captions.stage === "preparing" || captions.stage === "transcribing";

  if (captions.ready && !running && captions.stage !== "failed") return null;

  return (
    <div className="mb-3 flex flex-col gap-2 rounded-lg border border-editor-line bg-white/5 p-2">
      <span className="text-[11px] text-editor-muted">
        {captions.stage === "failed"
          ? "No captions"
          : captions.stage === "preparing"
            ? "Getting ready to transcribe…"
            : running
              ? "Transcribing…"
              : "No speech to caption"}
      </span>

      {running && (
        <div className="h-1 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-editor-accent transition-[width] duration-200"
            // An indeterminate stage gets a third of the bar rather than none:
            // the model is being fetched or the file opened, and an empty bar
            // over that reads as nothing happening.
            style={{ width: `${Math.round((captions.progress ?? 0.33) * 100)}%` }}
          />
        </div>
      )}

      {captions.stage === "failed" && captions.error && (
        <p className="text-[11px] text-red-300">{captions.error}</p>
      )}
    </div>
  );
}

/**
 * Which grid the panel is showing.
 *
 * Not `Background["kind"]`, which is what it used to be: a pattern *is* an
 * image — the same file behind the recording, the same blur slider — and the
 * tab is the one place that has to tell the two apart, because the question
 * "what am I choosing from" has a different answer for each.
 */
type PaintTab = "image" | "pattern" | "solid" | "gradient";

function paintTab(paint: Background): PaintTab {
  if (paint.kind === "image" && paint.source === "pattern") return "pattern";
  return paint.kind;
}

function BackgroundPanel({
  settings,
  field,
  set,
  onPickWallpaper,
  onPickImage,
  onPickPreset,
  onPickPattern,
  backgrounds,
  wallpapers,
  pendingBackground,
  pendingPattern,
  wallpaperUrl,
}: {
  settings: SliceSettings;
  field: FieldProps;
  set: Setter;
  onPickWallpaper: () => void;
  onPickImage: () => void;
  onPickPreset: (file: string) => void;
  onPickPattern: (spec: WallpaperSpec) => void;
  backgrounds: Backgrounds;
  wallpapers: WallpaperCatalogue;
  pendingBackground: string | null;
  pendingPattern: WallpaperSpec | null;
  wallpaperUrl: string;
}) {
  const { background } = settings;
  const paint = background.background;

  const setPaint = (value: Background) => set("background", "background", value);

  /**
   * Which style's swatches are on show, which is not the same as which is
   * applied.
   *
   * Switching to Solid used to *set* a solid background, so looking at what the
   * colours were would replace the image you had — and the only way back was
   * undo. The tabs now only change what the grid holds; pressing a swatch is
   * the single thing that changes the frame.
   */
  const applied = paintTab(paint);
  const [style, setStyle] = useState<PaintTab>(applied);

  // Follows the project when the background changes from somewhere else — a
  // different clip selected, a section reset, an undo — so the panel is never
  // showing one style while the frame draws another.
  useEffect(() => setStyle(applied), [applied]);

  return (
    /**
     * Three parts, and only the middle one moves.
     *
     * This panel is the one that holds a list long enough to scroll — four
     * categories of wallpaper — and the two controls around it are the two you
     * want *while looking at the list*. Scrolling them away was what made both
     * of them awkward: the tabs had to be pinned, which cost an opaque band
     * across the top of the panel, and the blur was reachable only by scrolling
     * past everything it acts on.
     *
     * So the row is above the scroller and the slider below it, and the list
     * between them is clipped by its own `overflow-y-auto` — which is why
     * neither needs a surface to hide anything behind. `min-h-0` on this column
     * and on the scroller both: a flex child will not shrink below its content
     * otherwise, and a four-category grid is very much taller than the panel.
     */
    <div className="flex min-h-0 flex-1 flex-col">
      {/* No label over the tabs. "Style" restated what three tabs reading
          Image, Solid and Gradient already say, and a tab row is the one
          control in this panel that names itself. The override this field
          would have marked is still reachable: the panel header carries Reset
          whenever anything in this section is set for the clip.

          No icons either. Three words that short are read as words, and a glyph
          beside each one was a second thing to look at saying nothing the word
          did not. */}
      {/* A rule under the row, and a hard edge for the list below it.
          There was a progressive blur here — content softening as it passed out
          of sight — which is the right answer when a list runs *under* its
          controls and no answer at all now that it stops at them. What is left
          to say is where one thing ends and the next begins, and a line says
          that in a pixel without putting a gradient over the first row of
          swatches. */}
      <div className="flex-none border-b border-editor-line px-4 pt-3 pb-2">
        <Tabs
          value={style}
          options={[
            { value: "image", label: "Image" },
            { value: "pattern", label: "Pattern" },
            { value: "solid", label: "Solid" },
            { value: "gradient", label: "Gradient" },
          ]}
          onChange={setStyle}
        />
      </div>

      <div className="sleek-scrollbar relative flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pt-1 pb-4">
        {/* Each grid is passed the applied value only when it is that grid's own
          style. Otherwise nothing is marked as chosen — a colour highlighted
          while the frame is showing an image would be claiming something
          untrue. */}
        {style === "solid" && (
          <SolidSwatches
            value={paint.kind === "solid" ? paint.color : null}
            // A whole background rather than a patch of the old one: what is
            // applied may not be a solid, so there is nothing to spread.
            onChange={(color) => setPaint({ kind: "solid", color })}
          />
        )}

        {style === "gradient" && (
          <>
            <GradientSwatches
              value={paint.kind === "gradient" ? paint : null}
              onChange={(preset) => setPaint({ kind: "gradient", ...preset })}
            />
            {/* Greyed until one is applied, rather than absent. An angle slider
              for a gradient that is not on screen has nothing to turn — but a
              row that appears the moment you pick a swatch is a panel that
              changes height under the hand that is still choosing, and the
              rest of this inspector greys its dependent controls rather than
              removing them. The reading falls back to the angle every preset
              here carries, so the disabled slider is not sitting at zero. */}
            <Slider
              icon={<AngleIcon />}
              label="Angle"
              value={paint.kind === "gradient" ? paint.angle : DEFAULT_GRADIENT_ANGLE}
              min={0}
              max={360}
              step={1}
              format={(value) => `${Math.round(value)}°`}
              disabled={paint.kind !== "gradient"}
              onChange={(angle) => {
                if (paint.kind === "gradient") setPaint({ ...paint, angle });
              }}
            />
          </>
        )}

        {style === "pattern" && (
          <PatternSwatches
            value={paint.kind === "image" && paint.source === "pattern" ? paint.pattern : null}
            catalogue={wallpapers}
            pending={pendingPattern}
            onChange={onPickPattern}
          />
        )}

        {style === "image" && (
          // No label: the tab above already says Image, and what follows is
          // pictures.
          <Field>
            <div className="flex flex-col gap-1.5">
              <ImageSwatches
                path={paint.kind === "image" ? paint.path : null}
                wallpaper={wallpaperUrl}
                onPickWallpaper={onPickWallpaper}
                onPickPreset={onPickPreset}
                backgrounds={backgrounds}
                pending={pendingBackground}
                onPickImage={onPickImage}
              />

              <p
                className="truncate text-[11px] text-editor-muted"
                title={paint.kind === "image" ? paint.path : undefined}
              >
                {paint.kind === "image" && paint.path
                  ? // Copied into the recording, so the export is the same
                    // tomorrow even after the desktop picture changes.
                    paint.path
                  : "No image chosen yet"}
              </p>
            </div>
          </Field>
        )}
      </div>

      {/* Blur, at the foot and always on screen. Shown only under Image: a
          solid has nothing to soften and a gradient is already a smooth ramp,
          so on those two the control is not disabled so much as absent — the
          tab is a mode, and blur is not one of the things this mode has.

          A rule above it rather than a surface behind it. The list is clipped
          by the scroller, so nothing ever reaches this row; the line is there
          to say the row is not the last thing in the list. */}
      {/* The same row, and a different control in it. A pattern is drawn at the
          frame's size, so blurring one throws away the only thing that makes
          it worth drawing — and the question it leaves room for is the one
          worth having on screen the whole time the grid is being chosen.
          Pressing a colour repaints the tiles above as well as the frame. */}
      {style === "pattern" && (
        <div className="flex-none border-t border-editor-line px-4 py-3">
          <PatternPalettes
            value={paint.kind === "image" && paint.source === "pattern" ? paint.pattern : null}
            catalogue={wallpapers}
            pending={pendingPattern}
            onChange={onPickPattern}
          />
        </div>
      )}

      {style === "image" && (
        <div className="flex-none border-t border-editor-line px-4 py-3">
          <Slider
            icon={<BlurIcon />}
            label="Blur"
            {...field("background", "backgroundBlur")}
            value={background.backgroundBlur}
            min={0}
            max={0.08}
            format={percent}
            // A drawn background is never blurred — see `toPaint` — so with
            // one applied this is greyed rather than left to move and change
            // no pixels. Greyed rather than hidden, like every other dependent
            // control in this inspector.
            disabled={paint.kind !== "image" || paint.source === "pattern"}
            onChange={(value) => set("background", "backgroundBlur", value)}
          />
        </div>
      )}
    </div>
  );
}

/**
 * The edge around the screen recording: how far it is inset, and what is drawn
 * on it.
 *
 * The screen's, and only the screen's. The camera keeps its own shape in every
 * arrangement — see the note in `buildRenderPlan` — so nothing here rounds a
 * face or draws a ring round one.
 *
 * Its own panel rather than more fields under Background, though the two write
 * to the same settings section. What paints behind the picture and what the
 * picture's own edge looks like are separate decisions — someone rounding the
 * corners is not choosing a wallpaper — and one column holding both was long
 * enough that the frame controls were reached by scrolling past colours.
 *
 * Every value here is a fraction of the frame's shorter edge, so a look
 * survives 16:9 becoming 9:16.
 */

/**
 * What Cursor owns of `layout`, and what Keyboard does.
 *
 * Spelled out rather than left as the whole section, which is what Cursor used
 * to take: the two panels now sit over the same section, and a Reset that put
 * the whole of it back would take the other one's settings with it — along
 * with the arrangement, the camera and everything else in `layout`.
 */
const CURSOR_KEYS: (keyof LayoutSettings)[] = [
  "cursorVisible",
  "cursorSize",
  "cursorSmoothing",
  "cursorMotionBlur",
  "cursorTilt",
  "cursorShadowOpacity",
  "cursorShadowBlur",
  "cursorShadowY",
  "cursorStyle",
  "cursorName",
  "cursorAutoHide",
  "cursorHideAfter",
  "cursorHideWhileTyping",
  "clickEffect",
  "clickColor",
  "clickSize",
];

/**
 * What each panel owns of `audio`, now that the section is shared out.
 *
 * Three panels write to it: Audio the faders for what was recorded, Cursor the
 * click's sound, Keyboard the keyboard's. Spelled out rather than left as
 * whole-section ownership, because a Reset is the one control that acts on
 * things the panel is not showing — and the first version of this gave Audio
 * the lot, so resetting a microphone fader also silenced a keyboard chosen
 * two panels away.
 */
const TRACK_KEYS: (keyof AudioSettings)[] = [
  "micVolume",
  "micMuted",
  "systemVolume",
  "systemMuted",
];

const CLICK_SOUND_KEYS: (keyof AudioSettings)[] = ["clickSound", "clickSoundVolume"];

const KEY_SOUND_KEYS: (keyof AudioSettings)[] = ["keySound", "keySoundVolume"];

const KEYBOARD_KEYS: (keyof LayoutSettings)[] = [
  "keysVisible",
  "keysSize",
  "keysPosition",
  "keysPlate",
  "keysColor",
  "keysOpacity",
];

/** What Focus owns of `layout`, for its Reset and its apply-to-all. */
const FOCUS_KEYS: (keyof LayoutSettings)[] = [
  "focusMode",
  "focusX",
  "focusY",
  "focusSize",
  "focusMagnify",
  "focusBlur",
  "focusVignette",
];

/**
 * And what Recording's Angle group owns of it.
 *
 * `layout` keys under a panel that is otherwise `background`, which is why
 * `OWNS` holds a list: the header's Reset has to put back both halves of what
 * is on screen under it.
 */
const TILT_KEYS: (keyof LayoutSettings)[] = [
  "screenRotateX",
  "screenRotateY",
  "screenPerspective",
  "screenRotation",
];

/**
 * What a screenshot is drawing attention to.
 *
 * Two treatments of one idea, which is why they are one control: a loupe lays a
 * glass on the area and magnifies what is under it, and a lens leaves the
 * picture alone and softens everything that is *not* the area. Both answer
 * "look here"; they differ in what they do to the rest of the shot, and that is
 * the choice worth putting in front of somebody.
 *
 * There is no Zoom beside this. A screenshot's picture is resized by dragging a
 * corner, so a slider that made it bigger would be the same statement twice —
 * see `NO_ZOOM` in `shared/layout.ts`.
 */
function ScreenFocusPanel({
  settings,
  frame,
  field,
  set,
}: {
  settings: SliceSettings;
  frame: Size;
  field: FieldProps;
  set: Setter;
}) {
  const { layout } = settings;
  const off = layout.focusMode === "none";

  return (
    <Section>
      <Field icon={<FocusIcon />} label="Focus">
        <Segmented<FocusMode>
          value={layout.focusMode}
          options={[
            { value: "none", label: "None", icon: <NoneIcon /> },
            { value: "loupe", label: "Loupe", icon: <GlassIcon /> },
            { value: "lens", label: "Lens", icon: <BlurIcon /> },
          ]}
          onChange={(value) => set("layout", "focusMode", value)}
        />
      </Field>

      {/* The map, not two sliders. A position in a rectangle is not two
          independent quantities and nobody thinks about one that way — the same
          argument `CameraMap` already makes for the bubble and for a zoom's
          area, and the same control. Hidden rather than disabled while there is
          no area: a map of where nothing is would be the panel's largest
          control saying nothing at all. */}
      {!off && (
        <Field icon={<PlaceIcon />} label="Area">
          <CameraMap
            frame={frame}
            shape="circle"
            // A point, for the reason a zoom's area is one: a box is clamped so
            // its own edges stay on the map, which puts every corner of the
            // frame out of reach — and a focus area in a corner is exactly what
            // somebody pointing at a menu wants.
            point
            // Still passed: the outline behind the dot is drawn at the area's
            // real size, so the map shows how much of the picture this covers.
            size={layout.focusSize}
            aspect={1}
            x={layout.focusX}
            y={layout.focusY}
            onChange={(x, y) => {
              set("layout", "focusX", x);
              set("layout", "focusY", y);
            }}
          />
        </Field>
      )}

      <Slider
        icon={<SizeIcon />}
        label="Size"
        {...field("layout", "focusSize")}
        value={layout.focusSize}
        min={0.15}
        max={0.9}
        step={0.01}
        disabled={off}
        // Against the frame's shorter edge, which is what the setting is a
        // fraction of — "a third of the frame across" is the thing anyone has
        // an opinion about.
        format={percent}
        onChange={(value) => set("layout", "focusSize", value)}
      />

      {layout.focusMode === "loupe" && (
        <Slider
          icon={<LevelIcon />}
          label="Level"
          {...field("layout", "focusMagnify")}
          value={layout.focusMagnify}
          min={1}
          max={4}
          step={0.1}
          // From 1 rather than from 1.2, as a zoom's lens is: at 1 the glass is
          // still a glass, bending the picture at its rim, and that is the
          // setting that reads most like something set down on the screen.
          format={(value) => `${value.toFixed(1)}×`}
          onChange={(value) => set("layout", "focusMagnify", value)}
        />
      )}

      {layout.focusMode === "lens" && (
        <>
          <Slider
            icon={<BlurIcon />}
            label="Blur around"
            {...field("layout", "focusBlur")}
            value={layout.focusBlur}
            min={0}
            max={1}
            step={0.01}
            format={(value) => (value === 0 ? "Off" : percent(value))}
            onChange={(value) => set("layout", "focusBlur", value)}
          />

          {/* Beside the blur because the two are the same kind of thing — what
              the lens does to everything that is not the subject — and on its
              own switch-free row for the reason the zoom's is: a vignette of
              zero is already off, so a toggle in front of it would be a second
              way to say the same thing. */}
          <Slider
            icon={<VignetteIcon />}
            label="Vignette"
            {...field("layout", "focusVignette")}
            value={layout.focusVignette}
            min={0}
            max={1}
            step={0.01}
            format={(value) => (value === 0 ? "Off" : percent(value))}
            onChange={(value) => set("layout", "focusVignette", value)}
          />
        </>
      )}
    </Section>
  );
}

/** Drops the trailing zeros `toFixed` leaves — `1.00×` reads as a typo, `1×` doesn't. */
function formatSpeed(value: number): string {
  return `${String(Number(value.toFixed(2)))}×`;
}

function RecordingPanel({
  settings,
  field,
  set,
  still,
  speed,
  onChangeSpeed,
}: {
  settings: SliceSettings;
  field: FieldProps;
  set: Setter;
  /** Whether this dresses a screenshot, which has no rate to set. */
  still: boolean;
  /** The selected clip's playback rate, or undefined with nothing selected. */
  speed: number | undefined;
  onChangeSpeed: (speed: number) => void;
}) {
  const { background, layout } = settings;

  return (
    // Five groups rather than one long column. The panel is how the recording
    // is presented, and most of what is in here belongs to the border, the
    // shadow or the lean rather than to the frame itself — read as a flat list,
    // "Blur" sitting under "Border opacity" is anyone's guess as to what it
    // blurs.
    //
    // In the order the picture is built up: its size and corners, then the
    // edge drawn round it, then the angle the whole thing is turned to, then
    // what it casts. The lean comes after the border because the border is
    // part of the object being leaned — see `keyFor`, which projects the ring
    // as its own rectangle through the same tilt.
    //
    // Headings earn their place here for the reason they do not on the panels
    // with one group: these name something the panel header does not.
    <>
      {/* Absent on a screenshot. A rate is for something that plays, and a
          disabled slider would be the panel offering a choice that cannot
          apply rather than one that does not exist here. */}
      {!still && (
        <Section title="Speed">
          {/* Along the slider's own travel rather than along the speed — see
              `speedSlider`. The leaf underneath is still the rate, and it is
              the rate the control shows; it is only where the handle sits that
              is logarithmic. */}
          <Slider
            icon={<SpeedIcon />}
            label="Speed"
            value={speedSlider(speed ?? 1)}
            min={0}
            max={1}
            step={0.005}
            format={(value) => formatSpeed(speedLeaf(value))}
            disabled={speed === undefined}
            onChange={(value) => onChangeSpeed(speedLeaf(value))}
          />

          {/* Stops for the common cases, so reaching for 2x is a click rather
              than a drag landing near enough. Highlighted only on an exact
              match — a value the slider carried to, say, 0.73x is not "close
              to 0.5x", and a preset lit for it would say otherwise. */}
          <div className="grid grid-cols-6 gap-1">
            {SPEED_STOPS.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={speed === undefined}
                className={cn(
                  "rounded-full px-1 py-1.5 text-center text-[11px] tabular-nums transition-colors",
                  "disabled:pointer-events-none disabled:opacity-40",
                  preset === speed
                    ? "bg-white/15 text-white"
                    : "text-editor-muted hover:bg-white/10",
                )}
                onClick={() => onChangeSpeed(preset)}
              >
                {formatSpeed(preset)}
              </button>
            ))}
          </div>
        </Section>
      )}

      <Section>
        <Slider
          icon={<PaddingIcon />}
          label="Padding"
          {...field("background", "padding")}
          value={background.padding}
          min={0}
          max={0.25}
          format={percent}
          onChange={(value) => set("background", "padding", value)}
        />

        <Slider
          icon={<CornerRadiusIcon />}
          label="Corner radius"
          {...field("background", "cornerRadius")}
          value={background.cornerRadius}
          min={0}
          max={0.1}
          format={percent}
          onChange={(value) => set("background", "cornerRadius", value)}
        />
      </Section>

      <Section title="Border">
        <Slider
          icon={<BorderIcon />}
          label="Width"
          {...field("background", "borderWidth")}
          value={background.borderWidth}
          min={0}
          max={0.02}
          format={percent}
          onChange={(value) => set("background", "borderWidth", value)}
        />

        {/* Greyed at zero width rather than taken away.
        
          Both say the same thing — there is nothing to dress — but only one of
          them says it in place. Hidden, the section changes height as the width
          slider crosses zero, which reads as the panel glitching; and with them
          gone there is nothing left to tell anyone the edge has a colour at
          all. It is also what every other dependent control in this inspector
          does: the pointer's hide-after, the camera's shrink, a zoom's focus
          are all greyed by their switch, not removed by it. */}
        <ColorField
          icon={<DropletIcon />}
          label="Colour"
          {...field("background", "borderColor")}
          value={background.borderColor}
          disabled={background.borderWidth === 0}
          onChange={(value) => set("background", "borderColor", value)}
        />

        {/* Opacity rather than transparency, because that is the number the
          slider holds: 100% is the solid edge, and a control that read
          "0%" for an opaque border would be the wrong way round. */}
        <Slider
          icon={<OpacityIcon />}
          label="Opacity"
          {...field("background", "borderOpacity")}
          value={background.borderOpacity}
          min={0}
          max={1}
          format={percent}
          disabled={background.borderWidth === 0}
          onChange={(value) => set("background", "borderOpacity", value)}
        />
      </Section>

      {/* Here rather than on a rail of its own. A lean is not a moment the way
          a zoom or a lens is — it is the pose the clip is drawn in, beside its
          padding and its corner — and a panel holding three dials was a
          destination in the rail that nobody had a reason to visit twice.

          The one group in here reaching outside `background`: these three are
          `layout` keys. See `OWNS`, which is what keeps the header's Reset
          honest across the two. */}
      <Section title="Angle">
        {/* Three dials rather than three bars. The panel is a column of
            horizontal fills, and any of these drawn as one more read as another
            length — a padding, an opacity — rather than as a turn. Side by side
            they also say what they are: one pose, measured three ways.

            The row of named angles that used to be here is gone. Six buttons
            spent the room this row needs to say the same six things and a great
            many more, and double-clicking a dial is the one of them anybody
            reached for — back to flat. */}
        <Field icon={<PerspectiveIcon />}>
          <div className="grid grid-cols-3 gap-2">
            {/* Dragged up and down, because a pitch is read by pulling the near
                edge of the picture towards you. */}
            <Dial
              label="Tilt"
              icon={<TiltIcon />}
              axis="vertical"
              {...field("layout", "screenRotateX")}
              value={layout.screenRotateX}
              min={-TILT_LIMIT}
              max={TILT_LIMIT}
              // Degrees, and signed: the sign is the whole difference between
              // leaning towards the viewer and away from them.
              format={(value: number) => `${value > 0 ? "+" : ""}${value.toFixed(0)}°`}
              onChange={(value: number) => set("layout", "screenRotateX", value)}
            />
            {/* And side to side, because a yaw swings the far edge across. The
                two gestures are the two turns, which is what keeps a row of
                identical circles from needing to be read before being used. */}
            <Dial
              label="Yaw"
              icon={<YawIcon />}
              axis="horizontal"
              {...field("layout", "screenRotateY")}
              value={layout.screenRotateY}
              min={-TILT_LIMIT}
              max={TILT_LIMIT}
              format={(value: number) => `${value > 0 ? "+" : ""}${value.toFixed(0)}°`}
              onChange={(value: number) => set("layout", "screenRotateY", value)}
            />
            {/* Unsigned, so this one only ever fills clockwise — there is no
                less than flat. Vertical like the tilt, because it is an amount
                and more is up.

                Live even while the picture is flat, which it was not: a depth
                is the strength of a perspective and there is no perspective at
                no angle, so this used to grey itself out. That is true and it
                was the wrong thing to do — a control that answers a drag with
                nothing reads as broken, and the panel never said why. It takes
                the setting now and the line below says what it is waiting
                for. */}
            <Dial
              label="Depth"
              icon={<DepthIcon />}
              axis="vertical"
              {...field("layout", "screenPerspective")}
              value={layout.screenPerspective}
              min={0}
              max={1}
              step={0.01}
              format={(value: number) => (value < 0.02 ? "Flat" : percent(value))}
              onChange={(value: number) => set("layout", "screenPerspective", value)}
            />
          </div>
        </Field>

        {/* Only while there is nothing for the depth to be the strength of.
            Under the row rather than in a tooltip, because the question it
            answers — "why is nothing happening?" — is asked by somebody who is
            already dragging and is not going to hover and wait. */}
        {layout.screenRotateX === 0 && layout.screenRotateY === 0 && (
          <p className="-mt-1 text-[11px] text-editor-muted">
            Depth needs an angle. Set a tilt or a yaw and it takes effect.
          </p>
        )}

        {/* The roll, and a bar rather than a fourth dial in the row above.
            Four of those is wider than this panel, and the three up there share
            a range of 45° either side of flat where this one goes all the way
            round — the same sweep would mean two different things side by side.

            It is the camera's Rotation slider, to the degree: the same leaf
            shape, the same range, the same reading, and the same drag outside
            the picture's corners writes it. Somebody who has turned the bubble
            has learned this one.

            Turning the recording shows the background in its corners. That is
            the look, and the way out of it is the size handles — a recording
            dragged past the frame covers them again. */}
        <Slider
          icon={<RotateIcon />}
          label="Rotation"
          {...field("layout", "screenRotation")}
          value={layout.screenRotation}
          min={-180}
          max={180}
          step={1}
          format={(value) => `${value.toFixed(0)}°`}
          onChange={(value) => set("layout", "screenRotation", value)}
        />
      </Section>

      <Section title="Shadow">
        <Slider
          icon={<ShadowIcon />}
          label="Opacity"
          {...field("background", "shadowOpacity")}
          value={background.shadowOpacity}
          min={0}
          max={1}
          format={percent}
          onChange={(value) => set("background", "shadowOpacity", value)}
        />

        {/* The two that shape the shadow, greyed while there is none to shape.
          `shadowBlur` and `shadowY` had no controls at all while these fields
          lived under Background, for want of column — which is the other way to
          lose a setting, and the reason to keep these on screen now they have
          one. */}
        <Slider
          icon={<BlurIcon />}
          label="Blur"
          {...field("background", "shadowBlur")}
          value={background.shadowBlur}
          min={0}
          max={0.15}
          format={percent}
          disabled={background.shadowOpacity === 0}
          onChange={(value) => set("background", "shadowBlur", value)}
        />

        <Slider
          icon={<ShadowOffsetIcon />}
          label="Offset"
          {...field("background", "shadowY")}
          value={background.shadowY}
          min={0}
          max={0.08}
          format={percent}
          disabled={background.shadowOpacity === 0}
          onChange={(value) => set("background", "shadowY", value)}
        />
      </Section>
    </>
  );
}

/**
 * The `background` section, split the way the two panels above split it.
 *
 * Named here rather than inline so the two lists are visibly exhaustive: a key
 * added to `BackgroundSettings` and left out of both would sit in a clip's
 * overrides with no Reset that clears it.
 */
const PAINT_KEYS: (keyof BackgroundSettings)[] = ["background", "backgroundBlur"];

const FRAME_KEYS: (keyof BackgroundSettings)[] = [
  "padding",
  "cornerRadius",
  "borderWidth",
  "borderColor",
  "borderOpacity",
  "shadowOpacity",
  "shadowBlur",
  "shadowY",
];

/**
 * The play button on a sound picker's row: that sound, without choosing it —
 * a few seconds of typing for a keyboard, a single click for a mouse.
 *
 * Its own button beside the row's radio rather than part of it, so pressing it
 * neither selects the row nor closes the list — a list of keyboards is meant
 * to be tried one after another before one is settled on.
 */
function AudioPanel({
  settings,
  present,
  field,
  set,
  denoise,
  micDenoise,
  onMicDenoise,
}: {
  settings: SliceSettings;
  present: Set<TrackKind>;
  field: FieldProps;
  set: Setter;
  denoise: { working: boolean; error: string | null };
  micDenoise: MicDenoise;
  onMicDenoise: (level: MicDenoise) => void;
}) {
  const { audio } = settings;
  const hasTracks = present.has("microphone") || present.has("system_audio");

  // A silent track writes no file and no manifest entry, so its absence is the
  // honest answer to "was the mic on?" — and a fader for it would be a lie.
  if (!hasTracks) {
    return (
      <Section>
        <p className="text-[11px] text-editor-muted">This recording has no audio tracks.</p>
      </Section>
    );
  }

  // A group per source. The two used to be one list of four, where each row had
  // to name its own track — "Microphone volume" under a switch called
  // "Microphone" — and the mic glyph appeared twice in four rows saying two
  // different things. The heading carries the track now, so the rows say only
  // what they are and the icons can go back to meaning one thing each.
  return (
    <>
      {present.has("microphone") && (
        <Section title="Microphone">
          <ToggleField
            icon={<MicIcon />}
            label="Include"
            {...field("audio", "micMuted")}
            value={!audio.micMuted}
            onChange={(value) => set("audio", "micMuted", !value)}
          />
          <Slider
            icon={<SpeakerIcon />}
            label="Volume"
            {...field("audio", "micVolume")}
            value={audio.micVolume}
            min={0}
            max={2}
            format={percent}
            disabled={audio.micMuted}
            onChange={(value) => set("audio", "micVolume", value)}
          />

          {/* No override dot and no `field(…)`: this one is the recording's,
              not the clip's — see `Project.micDenoise`. Changing it writes a
              file, which is why it is three buttons and not a fader. */}
          <Field icon={<WandIcon />} label="Voice">
            <Segmented<MicDenoise>
              value={micDenoise}
              disabled={audio.micMuted}
              options={[
                { value: "off", label: "Off", title: "Use the microphone as recorded" },
                {
                  value: "light",
                  label: "Light",
                  title: "Take the room down and leave the voice alone",
                },
                {
                  value: "strong",
                  label: "Strong",
                  title: "Remove everything that is not your voice",
                },
                {
                  value: "studio",
                  label: "Studio",
                  title: "Clean it up, then even out the level and warm up the tone",
                },
              ]}
              onChange={onMicDenoise}
            />
          </Field>
          {/* Named after the setting rather than one line for all of them:
              "Reducing the noise" under Studio describes a quarter of what is
              running, and it is the slowest of the four. */}
          {/* Nothing at Off: the pass there is a fold that takes a moment and
              that nobody asked for, so a line about it would only flicker. */}
          {denoise.working && micDenoise !== "off" && (
            <p className="text-[11px] text-editor-muted">
              {micDenoise === "studio" ? "Finishing the voice…" : "Reducing the noise…"}
            </p>
          )}
          {/* Said plainly, because the fallback is the microphone exactly as it
              was recorded — which is indistinguishable from the control having
              done nothing. */}
          {denoise.error && !denoise.working && (
            <p className="text-[11px] text-editor-danger">
              {micDenoise === "off"
                ? "Couldn’t put the microphone in both ears."
                : micDenoise === "studio"
                  ? "Couldn’t finish the voice."
                  : "Couldn’t reduce the noise."}{" "}
              Playing the microphone as recorded.
            </p>
          )}
        </Section>
      )}

      {present.has("system_audio") && (
        <Section title="System audio">
          <ToggleField
            icon={<ScreenIcon />}
            label="Include"
            {...field("audio", "systemMuted")}
            value={!audio.systemMuted}
            onChange={(value) => set("audio", "systemMuted", !value)}
          />
          <Slider
            icon={<SpeakerIcon />}
            label="Volume"
            {...field("audio", "systemVolume")}
            disabled={audio.systemMuted}
            value={audio.systemVolume}
            min={0}
            max={2}
            format={percent}
            onChange={(value) => set("audio", "systemVolume", value)}
          />
        </Section>
      )}
    </>
  );
}

/**
 * Perspective presets.
 *
 * Small angles on purpose. Past about fifteen degrees a screen recording stops
 * being readable and starts being a picture of a screen — which is a fine
 * effect for a title card and a poor one for the thing being demonstrated.
 */
/**
 * The bar at the top of the panel: what is selected, and how to get rid of it.
 *
 * One line, no explanation. The description that used to sit under the title
 * said the same thing on every recording, which is the definition of something
 * nobody reads after the first time — and it cost a third of the panel's height
 * before any control appeared.
 *
 * The colour is carried by the chip behind the icon, in whatever the thing is
 * drawn in on the timeline, so the panel and the chip it belongs to agree at a
 * glance. The glyph itself stays white: at 14px a tinted stroke on a tinted
 * ground is two washes of the same hue and reads as neither.
 */
/**
 * Round, like everything else that lights up under the pointer here.
 *
 * These are the panel's own three — back, reset, apply to all, close — and they
 * sit in a row of round things on a round panel. A rounded square filling in
 * under the pointer beside a pill reads as a different kind of control, which
 * is the whole of the reason the shapes are being made to agree.
 */
/**
 * The panel, while a list has taken it over.
 *
 * Its own component because the inspector has *three* render paths — a selected
 * zoom, a selected text, and the clip — and a list can be opened from any of
 * them. It was written into the clip's path alone first, which is why the font
 * picker and every colour field did nothing at all: both live in the text
 * panel, `PushedView` found no slot to draw into, and the trigger appeared
 * dead. A list that can be opened from three places needs somewhere to land in
 * all three.
 *
 * No reset and no apply-to-all in the header: this is a choice being made, not
 * a section with settings in it, and the control it belongs to carries both of
 * those on the row it came from.
 */
function PushedPanel({
  icon,
  clips,
  onClose,
}: {
  icon: React.ReactNode;
  clips: number;
  onClose: () => void;
}) {
  const pushed = usePushedView();

  return (
    <>
      <PanelHeader
        title={pushed.title}
        icon={icon}
        onBack={pushed.close}
        clips={clips}
        onClose={onClose}
      />
      <div
        ref={pushed.setSlot}
        className="sleek-scrollbar flex min-w-0 flex-1 flex-col overflow-y-auto p-1 animate-view-in"
      />
    </>
  );
}

/**
 * One of the panel header's icon buttons.
 *
 * The app's own bubble rather than `title`, for the reason the rail and the
 * dock use it: a row of unlabelled glyphs has to explain itself in the same
 * voice and at the same speed as every other icon in the window, and
 * Chromium's own tooltip is neither — it waits a second and a half and then
 * draws a system label over the panel.
 *
 * `inert` rather than `disabled`, and it is not a style preference: Chromium
 * fires no pointer events on a disabled button, so neither its `title` nor
 * this bubble ever appears. A control whose whole job is to teach you that
 * selecting words cuts the recording would be silent at exactly the moment
 * somebody asks what it is.
 */
function HeaderButton({
  label,
  onClick,
  active = false,
  inert = false,
  expanded,
  keepSelection = false,
  children,
}: {
  label: string;
  onClick: () => void;
  /** Held open, as the apply-to-all button is while it is asking. */
  active?: boolean;
  /** There is nothing for it to act on, so it is drawn back and does nothing. */
  inert?: boolean;
  expanded?: boolean;
  /**
   * Swallow the mousedown, so pressing the button does not move focus.
   *
   * For the two that act on what is selected in the text below: focus leaving
   * the editor collapses the selection and clears it before the click lands,
   * so the control would act on nothing, every time.
   */
  keepSelection?: boolean;
  children: React.ReactNode;
}) {
  const tooltip = useTooltip(label, "left");

  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={inert || undefined}
      aria-expanded={expanded}
      className={cn(
        "grid size-6 flex-none place-items-center rounded-full",
        "transition-colors [&_svg]:size-3.5",
        inert
          ? "text-editor-muted opacity-35"
          : active
            ? "bg-white/10 text-editor-fg"
            : "text-editor-muted hover:bg-white/10 hover:text-editor-fg",
      )}
      {...tooltip}
      onMouseDown={keepSelection ? (event) => event.preventDefault() : undefined}
      onClick={() => {
        if (!inert) onClick();
      }}
    >
      {children}
    </button>
  );
}

function PanelHeader({
  title,
  icon,
  onBack,
  action,
  onReset,
  onApplyToAll,
  clips,
  onClose,
}: {
  title: string;
  icon: React.ReactNode;
  /**
   * Present when this is a view pushed over the panel, which puts a way back
   * at the near end. Leading rather than trailing because that is where every
   * pushed view on the platform keeps it, and close stays in its corner.
   */
  onBack?: () => void;
  /** A view's own control, between the title and the corner. */
  action?: React.ReactNode;
  /**
   * Puts this panel's section back to the project defaults.
   *
   * Absent when nothing in it is overridden, which hides the button — so its
   * presence is also the answer to "has this clip been changed here?".
   */
  onReset?: () => void;
  /**
   * Gives every clip this panel's settings, taken from the selected one.
   *
   * Absent when there is nothing to copy *from* — with no clip selected the
   * panel is already editing what every clip follows — or nothing to copy *to*,
   * which is a recording that has never been cut.
   */
  onApplyToAll?: () => void;
  /** How many clips there are, so the confirmation can say what it will touch. */
  clips: number;
  onClose: () => void;
}) {
  /**
   * Whether the confirmation is showing.
   *
   * Asked rather than done, because this is the one control here that changes
   * clips the user is not looking at — Reset acts on the panel in front of
   * them, and every other button acts on nothing at all. An undo covers it, but
   * only if they notice, and the whole failure is not noticing.
   */
  const [confirming, setConfirming] = useState(false);
  return (
    // No rule under it. The header is already told apart from the panel by
    // being the row with the controls in it, and on a tabbed panel the tabs
    // bring their own — two rules a few pixels apart read as a boxed-in strip
    // rather than as a heading over its content.
    // `relative`, because the confirmation hangs off the button below.
    // A rule along the bottom. The list below this is cut off against it
    // rather than faded under it — see the note where the tab row carries the
    // same line — so the edge has to be drawn rather than implied.
    <header className="relative flex flex-none items-center gap-2.5 border-b border-editor-line px-3 py-2.5">
      {onBack && (
        // The one button with a nudge of its own: it sits against the panel's
        // edge rather than in the row of controls in the corner.
        <span className="-ml-1 flex-none">
          <HeaderButton label="Back to caption options" onClick={onBack}>
            <BackIcon />
          </HeaderButton>
        </span>
      )}

      {/* Bare, at the text's own colour. It used to be a chip tinted from the
          timeline's palette — purple for a clip, blue for a zoom — which made
          the header a second place the selection was colour-coded, competing
          with the timeline itself. Naming the section beside it says more than
          the tint did, and an icon that is simply part of the label needs no
          surface to sit on. */}
      <span className="flex-none [&_svg]:size-4" aria-hidden>
        {icon}
      </span>

      <p className="min-w-0 flex-1 truncate text-[13px] font-medium">{title}</p>

      {action}

      {/* Before delete, which is before close: the three run from the least
          destructive to the most reversible-by-habit. Reset used to be a word
          inside the panel, on a row of its own beneath a heading that repeated
          the title — moving it up here took that row out and put every control
          that acts on the panel in one place. */}
      {onReset && (
        <HeaderButton label="Reset to the project defaults" onClick={onReset}>
          <ResetIcon />
        </HeaderButton>
      )}

      {/* Where the delete button used to be, and deliberately not another
          destructive control in the corner: removing a clip is a timeline
          gesture now, on the clip itself, rather than a button in a panel that
          is otherwise entirely about how one looks. */}
      {onApplyToAll && (
        <HeaderButton
          label="Apply these settings to every clip"
          active={confirming}
          expanded={confirming}
          onClick={() => setConfirming((was) => !was)}
        >
          <ApplyAllIcon />
        </HeaderButton>
      )}

      {confirming && onApplyToAll && (
        <>
          {/* Click-away, the same shape the frame bar's menu uses. */}
          <div className="fixed inset-0 z-10" onClick={() => setConfirming(false)} />
          <div
            className={
              "absolute top-full right-2 z-20 w-56 rounded-lg border border-editor-line " +
              "bg-editor-panel p-2.5 shadow-[0_8px_28px_rgba(0,0,0,0.5)]"
            }
          >
            <p className="text-[11px] text-editor-muted">
              Give all {clips} clips these {title.toLowerCase()} settings? This replaces whatever
              they are set to now.
            </p>

            <div className="mt-2 flex justify-end gap-1.5">
              <button
                type="button"
                className="rounded-md px-2 py-1 text-xs text-editor-muted hover:bg-white/10"
                onClick={() => setConfirming(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded-md bg-white/12 px-2 py-1 text-xs hover:bg-white/20"
                onClick={() => {
                  onApplyToAll();
                  setConfirming(false);
                }}
              >
                Apply
              </button>
            </div>
          </div>
        </>
      )}

      <HeaderButton label="Close the panel" onClick={onClose}>
        <CloseIcon />
      </HeaderButton>
    </header>
  );
}

/** What `sanitiseZooms` clamps an angle to, so a dial cannot set one it drops. */
const TILT_LIMIT = 45;

/**
 * How much the preset thumbnails splay.
 *
 * Fixed, and shallow: a 28px plate at the near end of the depth range turns
 * into a wedge with one edge a couple of pixels tall, which reads as a
 * rendering mistake rather than as an angle.
 */
const THUMB_PERSPECTIVE = 220;

/**
 * The named looks under a zoom's dials, and only under a zoom's.
 *
 * All three numbers each, because a look is the angle *and* how hard it is
 * sold: `Hero` is a hard lean through a near lens, and the same two angles at
 * the flat end of the depth range are a different picture. See the row itself
 * in `ZoomPerspectivePanel` for why the clip's own Angle group has none.
 *
 * `Flat` carries the default depth rather than zero: it is there to undo an
 * angle, and dropping the lens to its flattest on the way out would be a second
 * thing nobody asked for.
 */
const TILTS = [
  { label: "Flat", rotateX: 0, rotateY: 0, perspective: 0.5 },
  { label: "Lean back", rotateX: 8, rotateY: 0, perspective: 0.45 },
  { label: "Lean in", rotateX: -8, rotateY: 0, perspective: 0.45 },
  { label: "Left", rotateX: 4, rotateY: -10, perspective: 0.5 },
  { label: "Right", rotateX: 4, rotateY: 10, perspective: 0.5 },
  { label: "Hero", rotateX: 12, rotateY: -14, perspective: 0.72 },
] as const;

/**
 * The named eases, and the control points behind each.
 *
 * Presets because "ease out" is what anyone actually wants, and a pair of
 * control points is what the renderer needs — asking for the second to express
 * the first is the gap the pad alone would leave. Nudging a preset lands on
 * control points no preset matches, which is what `easingName` reports.
 */
const EASINGS = [
  {
    name: "smooth" as const,
    label: "Smooth",
    // The `smoothstep` this control replaced, exactly. Also the default, so the
    // segmented control reads as "Smooth" on every zoom made before it existed.
    curve: { easeInX: 1 / 3, easeInY: 0, easeOutX: 2 / 3, easeOutY: 1 },
  },
  {
    name: "linear" as const,
    label: "Linear",
    curve: { easeInX: 0, easeInY: 0, easeOutX: 1, easeOutY: 1 },
  },
  {
    // Slow to leave, arriving at speed. Reads as the camera being pulled.
    name: "in" as const,
    label: "Slow in",
    curve: { easeInX: 0.42, easeInY: 0, easeOutX: 1, easeOutY: 1 },
  },
  {
    // Off the mark immediately and settling. The most useful of the four for a
    // zoom that has to keep up with a click.
    name: "out" as const,
    label: "Slow out",
    curve: { easeInX: 0, easeInY: 0, easeOutX: 0.58, easeOutY: 1 },
  },
];

type EasingName = (typeof EASINGS)[number]["name"] | "custom";

/** Which preset a zoom's curve is, or `custom` once it has been dragged. */
function easingName(curve: {
  easeInX: number;
  easeInY: number;
  easeOutX: number;
  easeOutY: number;
}): EasingName {
  const match = EASINGS.find(
    (preset) =>
      // A pad drag lands on floats, so exact equality would never match and the
      // row would forget which preset it started from. A thousandth is finer
      // than the pad can resolve at this size.
      Math.abs(preset.curve.easeInX - curve.easeInX) < 1e-3 &&
      Math.abs(preset.curve.easeInY - curve.easeInY) < 1e-3 &&
      Math.abs(preset.curve.easeOutX - curve.easeOutX) < 1e-3 &&
      Math.abs(preset.curve.easeOutY - curve.easeOutY) < 1e-3,
  );

  return match?.name ?? "custom";
}

/**
 * One zoom span's settings.
 *
 * `cursor` is the default because it is what a screen recording usually wants:
 * the thing worth looking at is wherever the pointer just went. A region is the
 * answer when the interesting part of the frame is not where the pointer is —
 * a chart being talked about, a line of output.
 */
/**
 * Where the shot goes and how fast it gets there.
 *
 * The tab that opens, because a zoom that points at nothing is not a zoom
 * yet — the look of it only matters once there is something to look at.
 */
function ZoomMotionPanel({
  zoom,
  frame,
  hasCursor,
  onChange,
}: {
  zoom: ZoomSlice;
  frame: Size;
  /** Whether this recording has a pointer track to follow. */
  hasCursor: boolean;
  onChange: (patch: Partial<ZoomSlice>) => void;
}) {
  return (
    <Section>
      {/* No `typing` option. It needs the Accessibility grant to have anything
          to aim at and is absent without it, so most of the time it was a third
          choice that silently behaved as the first. The automatic pass still
          produces `typing` zooms where the track exists, and they keep working
          — this only stops it being offered as something to pick by hand. */}
      <Field icon={<CursorIcon />} label="Follow">
        <Segmented
          value={zoom.target}
          options={[
            {
              value: "cursor",
              label: "Cursor",
              title: hasCursor
                ? "Keep the pointer in the middle of the shot"
                : "This recording has no pointer track",
              icon: <CursorIcon />,
            },
            { value: "region", label: "Region", icon: <FillIcon /> },
          ]}
          onChange={(target) => onChange({ target })}
        />
      </Field>

      {/* Directly under Follow, because the two read as one sentence: what the
          shot is aimed at, and what happens when it gets there. Both options
          carry a glyph, like Follow's above — a frame closing on its subject
          against a glass lying on one that has not moved, which is the whole
          difference between the two in one picture. */}
      <Field icon={<GlassIcon />} label="Method">
        <Segmented
          value={zoom.method}
          options={[
            {
              value: "camera",
              label: "Camera",
              title: "Push the whole picture in",
              icon: <PushInIcon />,
            },
            {
              value: "loupe",
              label: "Loupe",
              title: "Lay a glass lens on the frame and leave the rest readable",
              icon: <GlassIcon />,
            },
            {
              value: "fisheye",
              label: "Fisheye",
              title: "Hold the lens in the middle and bring what it follows under it",
              icon: <FisheyeIcon />,
            },
          ]}
          onChange={(method) => onChange(withLensFigures(zoom, method))}
        />
      </Field>

      {/* Only under Region. Following the cursor means the pointer decides
          where the shot sits, so a map of somewhere to put it is answering a
          question that is not being asked — it used to sit there greyed out,
          which reads as something broken rather than something irrelevant. */}
      {zoom.target === "region" && (
        <Field icon={<PlaceIcon />} label="Area">
          <CameraMap
            frame={frame}
            shape="rounded"
            // A point, not a box. The box could not be dragged into a corner —
            // its own edges were clamped to the map — so the one thing this
            // control existed to do was the one thing it refused.
            point
            // Still passed: the outline behind the dot draws the share of the
            // frame the shot will show.
            size={1 / Math.max(1, zoom.level)}
            aspect={frame.width / frame.height}
            radius="5px"
            x={zoom.x}
            y={zoom.y}
            onChange={(x, y) => onChange({ x, y })}
          />
        </Field>
      )}

      <Slider
        icon={<LevelIcon />}
        label="Level"
        value={zoom.level}
        // A lens goes down to 1, where a camera move stops at 1.2. At 1 a zoom
        // that moves the picture does nothing at all and the control would have
        // a dead end on it; a lens at 1 is still a lens — the glass is there,
        // bending the picture at its rim — and it is the setting that reads
        // most like a piece of glass set down on the screen.
        min={isLens(zoom.method) ? 1 : 1.2}
        max={4}
        step={0.1}
        format={(value) => `${value.toFixed(1)}×`}
        onChange={(level) => onChange({ level })}
      />

      <Slider
        icon={<SpeedIcon />}
        label="Speed"
        value={zoom.speed}
        min={0}
        max={2}
        step={0.05}
        // Seconds, not a rate: "how long does it take" is the question anyone
        // actually has about a camera move. Resolved through `LOUPE_HASTE` for a
        // lens, which moves quicker than a camera at the same setting — the
        // control has to show the seconds it will really take, or the one number
        // on it would be the one thing about the move that is not true.
        format={(value) =>
          value === 0 ? "Cut" : `${(value * (isLens(zoom.method) ? LOUPE_HASTE : 1)).toFixed(2)}s`
        }
        onChange={(speed) => onChange({ speed })}
      />

      {/* Under the timing, because they answer halves of one question: that
          says how long the move takes, this says what it feels like over that
          time. Presets first: most people want "ease out"
          rather than a particular pair of control points, and the curve then
          shows what they picked and can be nudged from there. */}
      <Field icon={<SmoothingIcon />} label="Ease">
        <div className="flex flex-col gap-2">
          <Segmented
            value={easingName(zoom)}
            options={EASINGS.map((preset) => ({ value: preset.name, label: preset.label }))}
            onChange={(name) => {
              const preset = EASINGS.find((candidate) => candidate.name === name);
              if (preset) onChange(preset.curve);
            }}
          />
          <EasingPad curve={zoom} onChange={onChange} />
        </div>
      </Field>
    </Section>
  );
}

/**
 * Which way the picture is turned, and how hard the turn is sold.
 *
 * Its own tab rather than five more rows under the motion controls. Every
 * one of these is a look, set once and rarely returned to, while `Level`
 * and `Speed` are what a zoom is adjusted by — and a column that mixes the
 * two makes the frequent controls something to scroll past.
 */
function ZoomPerspectivePanel({
  zoom,
  onChange,
}: {
  zoom: ZoomSlice;
  onChange: (patch: Partial<ZoomSlice>) => void;
}) {
  return (
    <Section>
      {/* The same three the Recording panel's Angle group carries, and
          deliberately the same control: a tilt is a tilt whether it arrives
          with a shot or is the pose the clip is already in, and somebody who
          has learned one of the two has learned both.

          The pad and the six named angles that were here are gone. The pad
          could only be dragged, so it had two sliders under it to say what it
          had set; a dial is both at once, and the presets were spending three
          rows on six of the points this row reaches. */}
      <Field icon={<PerspectiveIcon />}>
        <div className="grid grid-cols-3 gap-2">
          <Dial
            label="Tilt"
            icon={<TiltIcon />}
            axis="vertical"
            value={zoom.rotateX}
            min={-TILT_LIMIT}
            max={TILT_LIMIT}
            format={(value: number) => `${value > 0 ? "+" : ""}${value.toFixed(0)}°`}
            onChange={(rotateX: number) => onChange({ rotateX })}
          />
          <Dial
            label="Yaw"
            icon={<YawIcon />}
            axis="horizontal"
            value={zoom.rotateY}
            min={-TILT_LIMIT}
            max={TILT_LIMIT}
            format={(value: number) => `${value > 0 ? "+" : ""}${value.toFixed(0)}°`}
            onChange={(rotateY: number) => onChange({ rotateY })}
          />
          {/* The control the panel was missing. The angle says which way the
              picture is turned; this says how much being turned costs it, and
              the same 12° is a product shot at one end and a caricature at the
              other. Every 3D tool separates the two — it is Rotato's
              "Perspective" and a camera's field of view. */}
          <Dial
            label="Depth"
            icon={<DepthIcon />}
            axis="vertical"
            value={zoom.perspective}
            min={0}
            max={1}
            step={0.01}
            format={(value: number) => (value < 0.02 ? "Flat" : percent(value))}
            onChange={(perspective: number) => onChange({ perspective })}
          />
        </div>
      </Field>

      {/* Every zoom the first cut lays down is square on — see `DEFAULT_ZOOM` —
          so this is the state a zoom is in when somebody opens this tab for the
          first time, and the depth greying itself out there was the control
          looking broken on first contact. */}
      {zoom.rotateX === 0 && zoom.rotateY === 0 && (
        <p className="-mt-1 text-[11px] text-editor-muted">
          Depth needs an angle. Set a tilt or a yaw, or pick one below.
        </p>
      )}

      {/* Named looks, and only here.
          A zoom is a moment somebody is composing — they are reaching for "the
          hero shot", not for −14° of yaw — so a row that names six of them is
          worth the space it costs. The clip's own Angle group has no such row
          on purpose: a clip's lean is the pose it sits in for its whole length,
          set once and left, and a wall of named poses in front of three dials
          would be the panel shouting about the setting somebody is least likely
          to be hunting for.

          Each shows the angle it sets rather than only naming it. "Hero" and
          "Lean back" are labels you have to have learned; the plate above them
          is the same rotation the renderer will apply, so the row can be read
          instead of memorised.

          They carry the depth as well as the two angles, which is what makes
          them looks rather than shortcuts: `Hero` is a hard lean seen through a
          near lens, and the same angles at the flat end of the depth range are
          a different picture entirely. It is also why pressing one is a single
          change to all three — see `onChange`, which takes a patch. */}
      <Field icon={<AngleIcon />} label="Angles">
        <div className="grid grid-cols-3 gap-1">
          {TILTS.map((preset) => {
            const here =
              Math.abs(zoom.rotateX - preset.rotateX) < 0.5 &&
              Math.abs(zoom.rotateY - preset.rotateY) < 0.5 &&
              Math.abs(zoom.perspective - preset.perspective) < 0.02;

            return (
              <button
                key={preset.label}
                type="button"
                aria-pressed={here}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-md px-1 py-1.5",
                  "text-[10px] transition-colors",
                  here
                    ? "bg-selected text-white"
                    : "bg-white/5 text-editor-muted hover:bg-white/10",
                )}
                onClick={() =>
                  onChange({
                    rotateX: preset.rotateX,
                    rotateY: preset.rotateY,
                    perspective: preset.perspective,
                  })
                }
              >
                {/* Fixed and shallower than the dials imply. A thumbnail is
                    showing the angle alone, and letting it splay with the
                    zoom's own depth would make six buttons twitch whenever that
                    dial was turned. */}
                <span
                  className="grid h-6 w-full place-items-center"
                  style={{ perspective: THUMB_PERSPECTIVE }}
                  aria-hidden="true"
                >
                  <PerspectivePlate
                    rotateX={preset.rotateX}
                    rotateY={preset.rotateY}
                    className={cn(
                      "h-4 w-7 rounded-[2px] border",
                      here ? "border-white/70 bg-white/25" : "border-white/25 bg-white/10",
                    )}
                  />
                </span>
                {preset.label}
              </button>
            );
          })}
        </div>
      </Field>
    </Section>
  );
}

/**
 * What sort of glass the lens is.
 *
 * Its own tab rather than more rows under the motion controls, for the reason
 * Angle is one: the Zoom tab is where a zoom is aimed, and every control here
 * exists only under a lens. A column that mixed the two put rows in front of
 * everyone that apply to one method in three.
 *
 * `Lens size` leads, and it is the one control here reached for often. It
 * sat under Method on the Zoom tab, appearing and vanishing as the method
 * changed — a row that moves everything below it whenever a segment is pressed.
 * Size is the first thing said about a piece of glass, so it says it here, at
 * the top of the tab that is only there when there is glass to size.
 *
 * Then the glass itself: four decisions — its shape, what it does to colour,
 * what it reflects and what it throws back onto the frame — and how much it
 * smears when it moves. Every one of them is physical — the shader refracts,
 * disperses, reflects and casts rather than drawing an effect — which is why
 * none of them has an "amount".
 *
 * The shape is renamed under a fisheye, and that is not cosmetic: the two
 * surfaces have one number each to describe them and it is not the same number.
 * On a magnifier it is how much of the radius is rolled over at the rim; on a
 * fisheye there is no rolled rim at all and it is how wide the thing sees. One
 * label over two meanings would be the panel saying something untrue about
 * whichever lens was not selected.
 */
function ZoomGlassPanel({
  zoom,
  onChange,
}: {
  zoom: ZoomSlice;
  onChange: (patch: Partial<ZoomSlice>) => void;
}) {
  return (
    <Section>
      <Slider
        icon={<GlassIcon />}
        label="Lens size"
        value={zoom.loupeSize}
        min={0.15}
        // The fisheye's ceiling is past the frame, where the circle runs off
        // the edges and only the corners are left outside it. That is the
        // look; a loupe stops where there is still a screen around it.
        max={maxLensSize(zoom.method)}
        step={0.01}
        // Against the frame's shorter edge, which is what the setting is a
        // fraction of — "a third of the frame across" is the thing anyone has
        // an opinion about.
        format={percent}
        onChange={(loupeSize) => onChange({ loupeSize })}
      />

      <Slider
        icon={zoom.method === "fisheye" ? <FisheyeIcon /> : <GlassIcon />}
        label={zoom.method === "fisheye" ? "Angle" : "Curvature"}
        value={zoom.loupeCurvature}
        min={0}
        max={1}
        step={0.01}
        // Degrees on a fisheye, and the whole angle across rather than the half
        // angle the shader works in: a fisheye is described by how wide it sees
        // — "a 160" — and nothing in photography has ever been described as a
        // percentage of a half angle.
        // On a magnifier the two ends are what the control does rather than
        // numbers at all: at the bottom a flat pane that magnifies evenly, at
        // the top a ball that bows the last third of the picture into its rim.
        format={(value) =>
          zoom.method === "fisheye"
            ? `${Math.round(((FISHEYE_FOV_MIN + value * (FISHEYE_FOV_MAX - FISHEYE_FOV_MIN)) * 360) / Math.PI)}°`
            : value < 0.02
              ? "Flat"
              : percent(value)
        }
        onChange={(loupeCurvature) => onChange({ loupeCurvature })}
      />

      <Slider
        icon={<AberrationIcon />}
        label="Fringing"
        value={zoom.loupeAberration}
        min={0}
        max={1}
        step={0.01}
        // Named for what is seen rather than for dispersion, which is the
        // mechanism. "Fringing" is the word anyone who has looked through a
        // cheap lens already has for it.
        format={(value) => (value === 0 ? "None" : percent(value))}
        onChange={(loupeAberration) => onChange({ loupeAberration })}
      />

      <Slider
        icon={<ReflectionIcon />}
        label="Reflection"
        value={zoom.loupeReflection}
        min={0}
        max={1}
        step={0.01}
        format={(value) => (value === 0 ? "None" : percent(value))}
        onChange={(loupeReflection) => onChange({ loupeReflection })}
      />

      <Slider
        icon={<GlassLightIcon />}
        label="Light"
        value={zoom.loupeLight}
        min={0}
        max={1}
        step={0.01}
        format={(value) => (value === 0 ? "None" : percent(value))}
        onChange={(loupeLight) => onChange({ loupeLight })}
      />

      {/* Last, because it is the one glass control about the move rather than
          the material: what the lens smears into while it travels. It sat under
          Speed with the camera-move controls, where a lens's look was the last
          thing anyone went looking for. */}
      <Slider
        icon={<BlurIcon />}
        label="Motion blur"
        value={zoom.loupeBlur}
        min={0}
        max={1}
        step={0.01}
        format={(value) => (value === 0 ? "Off" : percent(value))}
        onChange={(loupeBlur) => onChange({ loupeBlur })}
      />
    </Section>
  );
}

/**
 * What the shot does to everything that is not the subject.
 *
 * Blur and vignette together under one heading, which is the grouping the
 * code already argued for where the two sat adjacent. Called Focus rather
 * than Blur: a vignette darkens, it does not blur, and a tab that names
 * one of its two controls is a tab you look in the wrong place for.
 */
function ZoomFocusPanel({
  zoom,
  frame,
  hasCursor,
  onChange,
}: {
  zoom: ZoomSlice;
  frame: Size;
  /** Whether this recording has a pointer track to follow. */
  hasCursor: boolean;
  onChange: (patch: Partial<ZoomSlice>) => void;
}) {
  return (
    <Section>
      <ToggleField
        icon={<BlurIcon />}
        label="Blur around"
        value={zoom.blur}
        onChange={(blur) => onChange({ blur })}
      />

      <Slider
        icon={<FocusIcon />}
        label="Sharp area"
        value={zoom.blurSafe}
        min={0.05}
        max={0.9}
        step={0.01}
        disabled={!zoom.blur}
        format={percent}
        onChange={(blurSafe) => onChange({ blurSafe })}
      />

      <Slider
        icon={<StrengthIcon />}
        label="Strength"
        value={zoom.blurStrength}
        min={0}
        max={0.04}
        step={0.001}
        disabled={!zoom.blur}
        // Against the default rather than as a fraction of the shorter edge,
        // which is not a number anyone has an opinion about.
        format={(value) => `${(value / 0.012).toFixed(1)}×`}
        onChange={(blurStrength) => onChange({ blurStrength })}
      />

      {/* Beside the blur because the two are the same kind of thing — what the
          shot does to everything that is not the subject — but on its own
          switch-free row: a vignette of zero is already off, so a toggle in
          front of it would be a second way to say the same thing. */}
      <Slider
        icon={<VignetteIcon />}
        label="Vignette"
        value={zoom.vignette}
        min={0}
        max={1}
        step={0.01}
        format={(value) => (value === 0 ? "Off" : percent(value))}
        onChange={(vignette) => onChange({ vignette })}
      />
    </Section>
  );
}
