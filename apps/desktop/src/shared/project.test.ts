/**
 * Inheritance, and surviving a file that has been edited by hand.
 *
 * The override predicate is used three times over — the dot next to a control,
 * the reset button beside it, and the section reset — so if it is wrong they
 * are all wrong together, and in a way that quietly discards the user's edits.
 */
import { describe, expect, it } from "vitest";

import {
  clearOverride,
  clearSection,
  DEFAULT_LAYOUT,
  DEFAULT_SETTINGS,
  DEFAULT_TEXT_STYLE,
  DEFAULT_ZOOM,
  keySoundId,
  clickSoundId,
  MAX_SPEED,
  MAX_TEXT_TRACKS,
  hasOverrides,
  newProject,
  DEFAULT_SHORT_EDGE,
  outputFrame,
  overriddenKeys,
  PROJECT_VERSION,
  resolveSettings,
  sanitiseProject,
  setOverride,
  withSkips,
  MIN_SLICE_NS,
  type SliceOverrides,
  type TextSlice,
  type TextTrack,
  MIN_SPEED,
  SPEED_STOPS,
  speedLeaf,
  speedSlider,
} from "./project.js";
import { placement } from "./layout.js";
import { AUTO_PRESET_ID } from "./presets.js";

const S = 1_000_000_000;

/** A half-open range of source time, which is what a clip and a hole both are. */
interface Span {
  start: number;
  end: number;
}
const RECORDING = "2026-08-11T12-00-00";

describe("resolveSettings", () => {
  it("falls back to the project defaults", () => {
    expect(resolveSettings(DEFAULT_SETTINGS, {})).toEqual(DEFAULT_SETTINGS);
    expect(resolveSettings(DEFAULT_SETTINGS, undefined)).toEqual(DEFAULT_SETTINGS);
  });

  it("takes only the keys a slice overrides", () => {
    const overrides: SliceOverrides = { layout: { cameraX: 0.85 } };
    const resolved = resolveSettings(DEFAULT_SETTINGS, overrides);

    expect(resolved.layout.cameraX).toBe(0.85);
    // Everything else still follows the default.
    expect(resolved.layout.cameraHeight).toBe(DEFAULT_SETTINGS.layout.cameraHeight);
    expect(resolved.background).toEqual(DEFAULT_SETTINGS.background);
  });

  it("merges each section independently", () => {
    const resolved = resolveSettings(DEFAULT_SETTINGS, {
      layout: { cameraVisible: false },
      audio: { micMuted: true },
    });

    expect(resolved.layout.cameraVisible).toBe(false);
    expect(resolved.audio.micMuted).toBe(true);
    expect(resolved.audio.systemVolume).toBe(DEFAULT_SETTINGS.audio.systemVolume);
  });

  it("does not mutate the defaults it merges over", () => {
    const defaults = structuredClone(DEFAULT_SETTINGS);
    resolveSettings(defaults, { layout: { cameraVisible: false } });
    expect(defaults.layout.cameraVisible).toBe(true);
  });
});

describe("override bookkeeping", () => {
  it("records an override even when it equals the default", () => {
    // Anything cleverer means an edit the user made is silently not stored, and
    // the next change to the project defaults moves a slice they had decided
    // about.
    const overrides = setOverride(
      {},
      "layout",
      "cameraVisible",
      DEFAULT_SETTINGS.layout.cameraVisible,
    );

    expect(overriddenKeys(overrides, "layout").has("cameraVisible")).toBe(true);
  });

  it("reports exactly the keys that are set", () => {
    const overrides = setOverride(
      setOverride({}, "layout", "cameraHeight", 0.4),
      "layout",
      "cameraMirror",
      false,
    );

    expect([...overriddenKeys(overrides, "layout")].sort()).toEqual([
      "cameraHeight",
      "cameraMirror",
    ]);
    expect(overriddenKeys(overrides, "background").size).toBe(0);
  });

  it("clears one key without touching its neighbours", () => {
    // The reason every setting is a flat leaf: a nested group would make this
    // clear the whole group.
    const overrides = setOverride(
      setOverride({}, "layout", "cameraHeight", 0.4),
      "layout",
      "cameraMirror",
      false,
    );
    const cleared = clearOverride(overrides, "layout", "cameraHeight");

    expect(overriddenKeys(cleared, "layout").has("cameraHeight")).toBe(false);
    expect(overriddenKeys(cleared, "layout").has("cameraMirror")).toBe(true);
  });

  it("drops a section once its last key is cleared", () => {
    // So "does this slice override anything?" stays an emptiness check rather
    // than a walk looking for empty objects.
    const overrides = setOverride({}, "audio", "micMuted", true);
    const cleared = clearOverride(overrides, "audio", "micMuted");

    expect(cleared.audio).toBeUndefined();
    expect(hasOverrides(cleared)).toBe(false);
  });

  it("clears a whole section", () => {
    const overrides = setOverride(
      setOverride({}, "layout", "cameraHeight", 0.4),
      "audio",
      "micMuted",
      true,
    );
    const cleared = clearSection(overrides, "layout");

    expect(cleared.layout).toBeUndefined();
    expect(cleared.audio).toBeDefined();
  });

  it("clearing something not set is a no-op", () => {
    const overrides = setOverride({}, "layout", "cameraHeight", 0.4);
    expect(clearOverride(overrides, "layout", "cameraMirror")).toBe(overrides);
    expect(clearSection(overrides, "audio")).toBe(overrides);
  });

  it("does not mutate the overrides it is given", () => {
    const overrides = setOverride({}, "layout", "cameraHeight", 0.4);
    clearOverride(overrides, "layout", "cameraHeight");
    expect(overriddenKeys(overrides, "layout").has("cameraHeight")).toBe(true);
  });
});

describe("outputFrame", () => {
  it("scales the shorter edge, whichever edge that is", () => {
    // The whole point of measuring the shorter edge: "720p" has to be the same
    // amount of detail in portrait as in landscape. Pinning the height instead
    // would make the 9:16 export four times the pixels of the 16:9 one under
    // the same label.
    expect(outputFrame({ width: 1920, height: 1080 }, 720)).toEqual({ width: 1280, height: 720 });
    expect(outputFrame({ width: 1080, height: 1920 }, 720)).toEqual({ width: 720, height: 1280 });
  });

  it("never upscales", () => {
    // Four times the encode for pixels that carry no more detail than the
    // frame already had.
    expect(outputFrame({ width: 1280, height: 720 }, 1080)).toEqual({ width: 1280, height: 720 });
    expect(outputFrame({ width: 1280, height: 720 }, null)).toEqual({ width: 1280, height: 720 });
  });

  it("always lands on even dimensions", () => {
    // H.264 chroma subsampling needs them, and encoders round silently — which
    // shows up much later as an export one pixel narrower than its plan.
    const scaled = outputFrame({ width: 1918, height: 1078 }, 480);

    expect(scaled.width % 2).toBe(0);
    expect(scaled.height % 2).toBe(0);
  });

  it("caps a Retina capture at 4K and leaves everything smaller alone", () => {
    // The reason the default is a number rather than `null`. A 16-inch
    // display captured at 2x is 6014×3074 — 18.5 megapixels, nine times a
    // 1080p frame — and exporting an hour of it took hours.
    const retina = outputFrame({ width: 6014, height: 3074 }, DEFAULT_SHORT_EDGE);
    expect(retina.height).toBe(2160);
    expect((retina.width * retina.height) / 1_000_000).toBeLessThan(10);

    // And the cap is only ever a cap: a smaller capture comes out at its own
    // size, exactly as it did when the default was "the frame's own size".
    expect(outputFrame({ width: 1512, height: 982 }, DEFAULT_SHORT_EDGE)).toEqual({
      width: 1512,
      height: 982,
    });
    expect(outputFrame({ width: 2560, height: 1440 }, DEFAULT_SHORT_EDGE)).toEqual({
      width: 2560,
      height: 1440,
    });
  });
});

describe("newProject", () => {
  it("starts as one slice covering the whole take", () => {
    const project = newProject(RECORDING, 10 * S);
    const slices = project.tracks[0]!.slices;

    expect(slices).toHaveLength(1);
    expect(slices[0]!.source).toEqual({ start: 0, end: 10 * S });
    expect(slices[0]!.overrides).toEqual({});
  });

  it("opens on a frame that follows the recording", () => {
    // Automatic, so the footage fits the frame end to end rather than being
    // letterboxed into a fixed 16:9 the moment the editor opens. The size here
    // is only a placeholder — the editor fills it in from the screen track.
    expect(newProject(RECORDING, S).frame.presetId).toBe(AUTO_PRESET_ID);
  });

  it("gives each project its own settings to mutate", () => {
    const a = newProject(RECORDING, S);
    const b = newProject(RECORDING, S);

    a.defaults.layout.cameraVisible = false;
    expect(b.defaults.layout.cameraVisible).toBe(true);
  });

  it("opens a whole screen filling the frame", () => {
    // A window or a region is an object with edges and reads as one when it is
    // inset on a background. A whole screen already fills the frame it was
    // recorded in, and insetting it puts a border of desktop picture around a
    // picture of a desktop while shrinking the thing being demonstrated.
    const project = newProject(RECORDING, S, { fullScreen: true, still: false, window: null });

    expect(project.defaults.background.padding).toBe(0);
    // The radius goes with it. Kept on a full-bleed picture it cuts four
    // notches out of the corners with the background showing through, which
    // reads as a bug rather than as a choice.
    expect(project.defaults.background.cornerRadius).toBe(0);
  });

  it("still frames anything else on a background", () => {
    const project = newProject(RECORDING, S, { fullScreen: false, still: false, window: null });

    expect(project.defaults.background.padding).toBeGreaterThan(0);
    expect(project.defaults.background.cornerRadius).toBeGreaterThan(0);
  });

  it("rounds a window to its own corners", () => {
    // The capture leaves a window's corners transparent and the file has them
    // black. Rounded less than the window, the picture shows a black wedge
    // between its border and its edge — so the picture's radius, in the plan
    // the editor draws from, has to be the window's scaled into the frame.
    const window = { width: 2560, height: 1640, cornerRadius: 36 };
    const project = newProject(RECORDING, S, { fullScreen: false, still: false, window });
    const { layout, background } = project.defaults;

    const frame = { width: window.width, height: window.height };
    const placed = placement(frame, layout, background, { screen: window, camera: null }, "screen");
    if (!placed) throw new Error("the screen has a place in the default layout");

    const drawn = background.cornerRadius * Math.min(frame.width, frame.height);
    const scale = placed.dstRect.width / window.width;
    // A pixel inside the window's edge, so its antialiased hairline is under
    // the mask rather than showing dark along the arc.
    expect(drawn).toBeCloseTo((window.cornerRadius + 1) * scale, 6);
    expect(drawn).toBeGreaterThan(window.cornerRadius * scale);
  });

  it("keeps the stock radius for a window whose corners are not known", () => {
    // Absent from the manifest means not measured, never square: a recording
    // made before the radius was recorded still opens on the default.
    const stock = newProject(RECORDING, S).defaults.background.cornerRadius;
    const project = newProject(RECORDING, S, { fullScreen: false, still: false, window: null });

    expect(project.defaults.background.cornerRadius).toBe(stock);
  });

  it("holds a window's radius within the slider", () => {
    // A radius that ran past the control's range would show the control at
    // its stop while the picture used a number nobody can see.
    const window = { width: 200, height: 200, cornerRadius: 100 };
    const project = newProject(RECORDING, S, { fullScreen: false, still: false, window });

    expect(project.defaults.background.cornerRadius).toBeLessThanOrEqual(0.1);
  });

  it("starts newer projects with a restrained cursor shadow", () => {
    expect(newProject(RECORDING, S).defaults.layout).toMatchObject({
      cursorShadowOpacity: 0.2,
      cursorShadowBlur: 0.01,
      cursorShadowY: 0.01,
    });
  });
});

describe("the holes inside a clip", () => {
  const clip = (skips: { start: number; end: number }[]) =>
    withSkips({ source: { start: 0, end: 10 * S } } as { source: Span; skips?: Span[] }, skips);

  it("sorts and merges what it is given", () => {
    // Holes arrive from two cuts in either order and from a file somebody may
    // have edited; every reader downstream walks them expecting one shape.
    expect(
      clip([
        { start: 6 * S, end: 7 * S },
        { start: 2 * S, end: 3 * S },
        { start: 2.5 * S, end: 4 * S },
      ])?.skips,
    ).toEqual([
      { start: 2 * S, end: 4 * S },
      { start: 6 * S, end: 7 * S },
    ]);
  });

  it("joins two holes that meet", () => {
    // Nothing is played between them, so they are one hole. Left apart they
    // would put a run of no length between them for everything to trip over.
    expect(
      clip([
        { start: 2 * S, end: 3 * S },
        { start: 3 * S, end: 4 * S },
      ])?.skips,
    ).toEqual([{ start: 2 * S, end: 4 * S }]);
  });

  it("turns a hole against an edge into the edge", () => {
    expect(clip([{ start: 0, end: 2 * S }])).toEqual({ source: { start: 2 * S, end: 10 * S } });
    expect(clip([{ start: 8 * S, end: 10 * S }])).toEqual({ source: { start: 0, end: 8 * S } });
  });

  it("swallows a sliver too short to grab", () => {
    // The same rule a cut's remainder follows: what is left has to be big
    // enough to see and to grab, or it can only be fixed by deleting the clip.
    const sliver = clip([
      { start: 2 * S, end: 4 * S },
      { start: 4 * S + MIN_SLICE_NS / 2, end: 6 * S },
    ]);

    expect(sliver?.skips).toEqual([{ start: 2 * S, end: 6 * S }]);
  });

  it("swallows a sliver left behind by swallowing another", () => {
    // The second hole takes the sliver in front of it and becomes one with the
    // first, which leaves the clip's tail a sliver too. It used to survive, and
    // a second pass then swallowed it — which a reopen is, so the clip played
    // differently after one.
    const holes = [
      { start: 2 * S, end: 4 * S },
      { start: 4 * S + MIN_SLICE_NS / 2, end: 10 * S - MIN_SLICE_NS / 2 },
    ];
    const once = clip(holes);

    expect(once).toEqual({ source: { start: 0, end: 2 * S } });
    expect(withSkips(once!, once!.skips ?? [])).toEqual(once);
  });

  it("clamps a hole to the clip and drops one outside it", () => {
    expect(clip([{ start: -5 * S, end: 2 * S }])).toEqual({
      source: { start: 2 * S, end: 10 * S },
    });
    expect(clip([{ start: 20 * S, end: 30 * S }])).toEqual({
      source: { start: 0, end: 10 * S },
    });
  });

  it("is nothing at all when the holes leave nothing to play", () => {
    expect(clip([{ start: 0, end: 10 * S }])).toBeNull();
  });

  it("leaves a clip with no holes exactly as it was", () => {
    const whole = { source: { start: 0, end: 10 * S } };
    expect(withSkips(whole, [])).toEqual(whole);
    expect(withSkips(whole, [])).not.toHaveProperty("skips");
  });

  it("reads back the holes it saved", () => {
    const project = JSON.parse(
      JSON.stringify({
        ...newProject(RECORDING, 10 * S),
        tracks: [
          {
            id: "composite",
            kind: "composite",
            slices: [
              {
                id: "take",
                source: { start: 0, end: 10 * S },
                skips: [{ start: 4 * S, end: 6 * S }],
                speed: 1,
                overrides: {},
              },
            ],
          },
        ],
      }),
    ) as unknown;

    expect(sanitiseProject(project, RECORDING, 10 * S)!.tracks[0]!.slices[0]!.skips).toEqual([
      { start: 4 * S, end: 6 * S },
    ]);
  });
});

describe("sanitiseProject", () => {
  const stored = () => JSON.parse(JSON.stringify(newProject(RECORDING, 10 * S))) as unknown;

  it("reads back what it wrote", () => {
    expect(sanitiseProject(stored(), RECORDING, 10 * S)).toEqual(newProject(RECORDING, 10 * S));
  });

  it("reads back a project saved before the music row existed", () => {
    const project = stored() as Record<string, unknown>;
    delete project.music;
    delete project.musicFiles;

    const read = sanitiseProject(project, RECORDING, 10 * S)!;
    // Empty, which is exactly what those projects sounded like.
    expect(read.music).toEqual([]);
    expect(read.musicFiles).toEqual([]);
  });

  it("drops a bed whose file the project does not list", () => {
    // A bar on the row that can never make a sound is worse than no bar: it
    // takes up the one lane and plays nothing, with nothing to say why.
    const project = stored() as Record<string, unknown>;
    project.music = [{ id: "music-0", at: 0, length: 5 * S, file: "gone.m4a", offset: 0 }];

    expect(sanitiseProject(project, RECORDING, 10 * S)!.music).toEqual([]);
  });

  it("refuses a file name that is not a bare audio name", () => {
    // The one string in a project that is joined onto a path. A name that is
    // not one of ours is not a name to be cleaned up.
    const project = stored() as Record<string, unknown>;
    project.musicFiles = [
      { file: "../../etc/passwd", label: "no", duration: S },
      { file: "track.ogg", label: "no", duration: S },
      { file: "wander.m4a", label: "Wander", duration: 60 * S },
    ];

    expect(sanitiseProject(project, RECORDING, 10 * S)!.musicFiles.map((f) => f.file)).toEqual([
      "wander.m4a",
    ]);
  });

  it("drops the later of two beds that overlap", () => {
    // Settled here, unlike the texts': a bed is measured in project time at
    // both ends, so nothing about the edit is needed to see the collision.
    const project = stored() as Record<string, unknown>;
    project.musicFiles = [{ file: "wander.m4a", label: "Wander", duration: 60 * S }];
    project.music = [
      { id: "a", at: 0, length: 6 * S, file: "wander.m4a", offset: 0 },
      { id: "b", at: 3 * S, length: 6 * S, file: "wander.m4a", offset: 0 },
    ];

    expect(sanitiseProject(project, RECORDING, 10 * S)!.music.map((bed) => bed.id)).toEqual(["a"]);
  });

  it("holds a bed's offset inside its own song", () => {
    // An offset past the end plays as silence with the bar still on the row.
    const project = stored() as Record<string, unknown>;
    project.musicFiles = [{ file: "wander.m4a", label: "Wander", duration: 4 * S }];
    project.music = [{ id: "a", at: 0, length: 4 * S, file: "wander.m4a", offset: 30 * S }];

    expect(sanitiseProject(project, RECORDING, 10 * S)!.music[0]!.offset).toBeLessThan(4 * S);
  });

  it("keeps a bed that reaches past the end of the edit", () => {
    // Clamping it would silently shorten somebody's music the first time they
    // trimmed the last clip and reopened the recording. It simply stops being
    // heard where the video stops.
    const project = stored() as Record<string, unknown>;
    project.musicFiles = [{ file: "wander.m4a", label: "Wander", duration: 60 * S }];
    project.music = [{ id: "a", at: 8 * S, length: 30 * S, file: "wander.m4a", offset: 0 }];

    expect(sanitiseProject(project, RECORDING, 10 * S)!.music[0]!.length).toBe(30 * S);
  });

  it("keeps cursor shadows off in projects written before they existed", () => {
    const project = stored() as { defaults: { layout: Record<string, unknown> } };
    delete project.defaults.layout.cursorShadowOpacity;
    delete project.defaults.layout.cursorShadowBlur;
    delete project.defaults.layout.cursorShadowY;

    expect(sanitiseProject(project, RECORDING, 10 * S)!.defaults.layout.cursorShadowOpacity).toBe(
      0,
    );
  });

  it("keeps sounds off in projects written before they existed, and clicks on in new ones", () => {
    const fresh = sanitiseProject(stored(), RECORDING, 10 * S)!.defaults.audio;
    expect(fresh.keySound).toBe("off");
    expect(fresh.clickSound).not.toBe("off");

    const project = stored() as { defaults: { audio: Record<string, unknown> } };
    delete project.defaults.audio.keySound;
    delete project.defaults.audio.keySoundVolume;
    delete project.defaults.audio.clickSound;
    delete project.defaults.audio.clickSoundVolume;

    const old = sanitiseProject(project, RECORDING, 10 * S)!.defaults.audio;
    expect(old.keySound).toBe("off");
    expect(old.clickSound).toBe("off");
    // The volumes fall through to their defaults, ready for the switch.
    expect(old.keySoundVolume).toBe(fresh.keySoundVolume);
  });

  it("plays nothing for a keyboard this build does not know", () => {
    // A project from a newer build names a profile; rather than refuse the
    // project or throw at the mixer, the choice reads as off.
    expect(keySoundId("box-white")).toBe("off");
    expect(keySoundId("thock")).toBe("thock");
    expect(clickSoundId("trackpad")).toBe("off");
    expect(clickSoundId("soft")).toBe("soft");
  });

  it("refuses a project from an incompatible version", () => {
    const project = stored() as { version: number };
    project.version = PROJECT_VERSION + 1;

    expect(sanitiseProject(project, RECORDING, 10 * S)).toBeNull();
  });

  it("refuses a project belonging to a different recording", () => {
    // Cuts measured against a timeline this take does not have.
    expect(sanitiseProject(stored(), "some-other-recording", 10 * S)).toBeNull();
  });

  it("refuses something that is not an object at all", () => {
    expect(sanitiseProject(null, RECORDING, S)).toBeNull();
    expect(sanitiseProject("{}", RECORDING, S)).toBeNull();
  });

  it("keeps an edited transcript it can read, in time order", () => {
    const project = stored() as { transcript: unknown };
    const late = { at: 2 * S, end: 3 * S, text: "world", confidence: 1 };
    const early = { at: S, end: 2 * S, text: "hello", confidence: 0.9 };
    project.transcript = { words: [late, early] };

    expect(sanitiseProject(project, RECORDING, 10 * S)!.transcript).toEqual({
      words: [early, late],
    });
  });

  it("drops an edited transcript with one malformed word, rather than half of it", () => {
    // Captions built from the words that survived would silently omit what
    // was said. Falling back to the generated transcript loses the edit, but
    // loses nothing that was spoken.
    const project = stored() as { transcript: unknown };
    project.transcript = {
      words: [
        { at: S, end: 2 * S, text: "hello", confidence: 1 },
        { at: 2 * S, end: S, text: "backwards", confidence: 1 },
      ],
    };

    expect(sanitiseProject(project, RECORDING, 10 * S)!.transcript).toBeNull();
  });

  it("reads no edited transcript from a project written before there was one", () => {
    const project = stored() as { transcript?: unknown };
    delete project.transcript;

    expect(sanitiseProject(project, RECORDING, 10 * S)!.transcript).toBeNull();
  });

  it("translates an arrangement that has been taken out of the grid", () => {
    // `layoutBoxes` answers for the arrangements that exist. A project naming
    // one that does not gets no boxes at all — the editor opens on an empty
    // frame, which reads as lost footage rather than as a preset that was
    // removed. So the name is translated on the way in, in the defaults and in
    // a slice's overrides alike.
    const project = stored() as {
      defaults: { layout: { preset: string } };
      tracks: { slices: { overrides: { layout?: { preset: string } } }[] }[];
    };
    project.defaults.layout.preset = "beside-flush";
    project.tracks[0]!.slices[0]!.overrides.layout = { preset: "split-stacked" };

    const repaired = sanitiseProject(project, RECORDING, 10 * S)!;

    expect(repaired.defaults.layout.preset).toBe("beside");
    expect(repaired.tracks[0]!.slices[0]!.overrides.layout?.preset).toBe("stacked");
  });

  it("translates the halves onto the pair that replaced them", () => {
    // The one anybody is actually holding: the frame cut down the middle was
    // in the grid until the filled pair arrived, and the two are the same
    // picture — both run to the full height of the frame and both crop to fill.
    const project = stored() as {
      defaults: { layout: { preset: string } };
      tracks: { slices: { overrides: { layout?: { preset: string } } }[] }[];
    };
    project.defaults.layout.preset = "split";
    project.tracks[0]!.slices[0]!.overrides.layout = { preset: "split" };

    const repaired = sanitiseProject(project, RECORDING, 10 * S)!;

    expect(repaired.defaults.layout.preset).toBe("beside-fill");
    expect(repaired.tracks[0]!.slices[0]!.overrides.layout?.preset).toBe("beside-fill");
  });

  it("opens a project saved before the camera could be cut out as a bubble", () => {
    // The leaf is new; every project on disk lacks it. It has to read back as
    // off — anything else would turn every old take's bubble into a cutout
    // it may have no matte for.
    const project = stored() as { defaults: { layout: Record<string, unknown> } };
    delete project.defaults.layout.cameraCutout;

    const repaired = sanitiseProject(project, RECORDING, 10 * S)!;
    expect(repaired.defaults.layout.cameraCutout).toBe(false);
  });

  it("repairs a frame size rather than refusing the file", () => {
    const project = stored() as { frame: { width: unknown; height: unknown } };
    project.frame.width = "wide";
    project.frame.height = 1081; // odd — H.264 cannot encode it

    const repaired = sanitiseProject(project, RECORDING, 10 * S)!;

    expect(repaired.frame.width).toBe(1920);
    expect(repaired.frame.height).toBe(1080);
  });

  it("clamps slices to the recording that actually exists", () => {
    // A project written against a longer take — or a truncated recording.
    const project = stored() as { tracks: { slices: { source: { end: number } }[] }[] };
    project.tracks[0]!.slices[0]!.source.end = 999 * S;

    const repaired = sanitiseProject(project, RECORDING, 10 * S)!;

    expect(repaired.tracks[0]!.slices[0]!.source.end).toBe(10 * S);
  });

  it("drops slices that clamp to nothing", () => {
    const project = stored() as { tracks: { slices: unknown[] }[] };
    project.tracks[0]!.slices = [
      { id: "empty", source: { start: 5 * S, end: 5 * S }, speed: 1, overrides: {} },
      { id: "real", source: { start: 0, end: 4 * S }, speed: 1, overrides: {} },
    ];

    const repaired = sanitiseProject(project, RECORDING, 10 * S)!;

    expect(repaired.tracks[0]!.slices.map((slice) => slice.id)).toEqual(["real"]);
  });

  it("falls back to the whole take when every slice is unusable", () => {
    // Everything cut away is recoverable by adding slices back; a project with
    // none at all is not something the editor can show.
    const project = stored() as { tracks: { slices: unknown[] }[] };
    project.tracks[0]!.slices = [];

    const repaired = sanitiseProject(project, RECORDING, 10 * S)!;

    expect(repaired.tracks[0]!.slices).toHaveLength(1);
    expect(repaired.tracks[0]!.slices[0]!.source).toEqual({ start: 0, end: 10 * S });
  });

  it("splits a stored slice that spans a seam, keeping both halves in order", () => {
    // A project saved before the recording was extended: its one clip covers
    // footage from both takes. Left whole it would resolve to the first take's
    // file and play that over the new footage, which reads as the addition
    // never having been made.
    const project = stored() as { tracks: { slices: unknown[] }[] };
    project.tracks[0]!.slices = [
      { id: "take", source: { start: 0, end: 16 * S }, speed: 1, overrides: {} },
    ];

    const repaired = sanitiseProject(project, RECORDING, 16 * S, [10 * S])!;

    expect(repaired.tracks[0]!.slices.map((slice) => slice.source)).toEqual([
      { start: 0, end: 10 * S },
      { start: 10 * S, end: 16 * S },
    ]);
    // The first half keeps the id, so a selection survives the reload.
    expect(repaired.tracks[0]!.slices[0]!.id).toBe("take");
    expect(repaired.tracks[0]!.slices[1]!.id).not.toBe("take");
  });

  it("leaves a slice that stops at a seam alone", () => {
    // Half-open, like every other span here: a clip ending exactly on the seam
    // is entirely within its own take and must not be cut into two.
    const project = stored() as { tracks: { slices: unknown[] }[] };
    project.tracks[0]!.slices = [
      { id: "a", source: { start: 0, end: 10 * S }, speed: 1, overrides: {} },
      { id: "b", source: { start: 10 * S, end: 16 * S }, speed: 1, overrides: {} },
    ];

    const repaired = sanitiseProject(project, RECORDING, 16 * S, [10 * S])!;

    expect(repaired.tracks[0]!.slices.map((slice) => slice.id)).toEqual(["a", "b"]);
  });

  it("gives a fresh project one slice per take", () => {
    // Nothing has been edited, and the clip list still has to obey the rule: a
    // recording extended twice opens as three clips, not one spanning the lot.
    const project = newProject(
      RECORDING,
      16 * S,
      { fullScreen: false, still: false, window: null },
      [10 * S],
    );

    expect(project.tracks[0]!.slices.map((slice) => slice.source)).toEqual([
      { start: 0, end: 10 * S },
      { start: 10 * S, end: 16 * S },
    ]);
  });

  it("reads a slice saved before speed existed at its recorded rate", () => {
    const project = stored() as { tracks: { slices: unknown[] }[] };
    project.tracks[0]!.slices = [{ id: "a", source: { start: 0, end: 4 * S }, overrides: {} }];

    const repaired = sanitiseProject(project, RECORDING, 10 * S)!;

    expect(repaired.tracks[0]!.slices[0]!.speed).toBe(1);
  });

  it("clamps a slice speed outside the range the editor offers", () => {
    const project = stored() as { tracks: { slices: unknown[] }[] };
    project.tracks[0]!.slices = [
      { id: "a", source: { start: 0, end: 4 * S }, speed: 100, overrides: {} },
    ];

    const repaired = sanitiseProject(project, RECORDING, 10 * S)!;

    expect(repaired.tracks[0]!.slices[0]!.speed).toBe(MAX_SPEED);
  });

  it("fills in settings a partial file is missing", () => {
    const project = stored() as { defaults: { layout: unknown; background?: unknown } };
    project.defaults.layout = { cameraX: 0.85 };
    delete project.defaults.background;

    const repaired = sanitiseProject(project, RECORDING, 10 * S)!;

    expect(repaired.defaults.layout.cameraX).toBe(0.85);
    expect(repaired.defaults.layout.cameraHeight).toBe(DEFAULT_SETTINGS.layout.cameraHeight);
    expect(repaired.defaults.background).toEqual(DEFAULT_SETTINGS.background);
  });

  it("clamps an implausible frame rate and unknown format", () => {
    const project = stored() as { output: { fps: number; format: string } };
    project.output = { fps: 100_000, format: "vp9" };

    const repaired = sanitiseProject(project, RECORDING, 10 * S)!;

    expect(repaired.output.fps).toBe(120);
    expect(repaired.output.format).toBe("h264");
  });

  it("holds a GIF to a size the format can carry", () => {
    // A GIF stores a whole frame at a time, so "Full" on a 4K recording is a
    // file measured in gigabytes. The dialog does not offer it; this stops a
    // project that names it anyway from exporting one.
    const project = stored() as { output: unknown };
    project.output = { fps: 20, format: "gif", shortEdge: null };

    expect(sanitiseProject(project, RECORDING, 10 * S)!.output.shortEdge).toBe(720);
  });

  it("reads a pre-GIF project's codec as its format", () => {
    // `format` was called `codec` before GIF joined it. Ignoring the old key
    // would not fail anything — it would quietly move every existing HEVC
    // project back to H.264 the first time it was opened.
    const project = stored() as { output: unknown };
    project.output = { fps: 60, codec: "hevc" };

    expect(sanitiseProject(project, RECORDING, 10 * S)!.output.format).toBe("hevc");
  });

  it("keeps per-slice overrides across a round trip", () => {
    const project = newProject(RECORDING, 10 * S);
    project.tracks[0]!.slices[0]!.overrides = { layout: { cameraX: 0.85 } };

    const repaired = sanitiseProject(JSON.parse(JSON.stringify(project)), RECORDING, 10 * S)!;

    expect(repaired.tracks[0]!.slices[0]!.overrides).toEqual({
      layout: { cameraX: 0.85 },
    });
  });
});

describe("reading a project written before the camera could shrink", () => {
  /**
   * `cameraShrinkOnZoom` is on for a new project — it is the better default and
   * the reason it exists. But `sanitiseProject` spreads what is on disk over
   * `DEFAULT_LAYOUT`, so a key nobody ever wrote takes that default, and every
   * recording already edited would reopen with its bubble moving in a way its
   * author never asked for. The rule `perspective` and `vignette` were
   * defaulted by holds here: a new field reads back the way the project looked
   * when it was saved.
   */
  const opened = (layout: Record<string, unknown>) => {
    const project = JSON.parse(JSON.stringify(newProject(RECORDING, 10 * S)));
    project.defaults.layout = layout;
    return sanitiseProject(project, RECORDING, 10 * S)!.defaults.layout;
  };

  it("leaves a project that predates it looking the way it did", () => {
    const { cameraShrinkOnZoom: _dropped, ...before } = newProject(RECORDING, 10 * S).defaults
      .layout as unknown as Record<string, unknown>;

    expect(opened(before).cameraShrinkOnZoom).toBe(false);
    // Still the default, so switching it on reads as the size it would have.
    expect(opened(before).cameraShrinkTo).toBe(DEFAULT_LAYOUT.cameraShrinkTo);
  });

  it("keeps what a project written since then says, either way", () => {
    expect(opened({ cameraShrinkOnZoom: true }).cameraShrinkOnZoom).toBe(true);
    expect(opened({ cameraShrinkOnZoom: false }).cameraShrinkOnZoom).toBe(false);
  });

  it("starts a new project with it on", () => {
    expect(newProject(RECORDING, 10 * S).defaults.layout.cameraShrinkOnZoom).toBe(true);
  });

  it("does not make every slice look like it overrides it", () => {
    // `migrateLayout` runs over a slice's overrides as well as the defaults, so
    // writing the key there would make `key in overrides.layout` answer yes for
    // a clip that overrides nothing — and the panel would show a shrink set on
    // clips nobody touched.
    const project = JSON.parse(JSON.stringify(newProject(RECORDING, 10 * S)));
    project.tracks[0].slices[0].overrides = { layout: { cameraZoom: 1.5 } };

    const slice = sanitiseProject(project, RECORDING, 10 * S)!.tracks[0]!.slices[0]!;
    expect(Object.keys(slice.overrides.layout ?? {})).toEqual(["cameraZoom"]);
  });
});

describe("reading a project written before the perspective rename", () => {
  /**
   * `tilt`, `yaw` and `depth` are what `rotateX`, `rotateY` and `perspective`
   * were called on disk until they were renamed for the axes they turn about.
   *
   * The version is deliberately not bumped, for the reason the block below
   * gives: a mismatch makes `sanitiseProject` start fresh, and throwing away
   * every project on disk to rename three keys is a far worse outcome than
   * reading both spellings. Without the fallback the values stay in the file
   * and nothing reads them — so a recording somebody leaned by hand reopens
   * flat, with no error and no way to tell what happened.
   */
  const zoomedBy = (zoom: Record<string, unknown>) => {
    const project = JSON.parse(JSON.stringify(newProject(RECORDING, 10 * S)));
    project.zooms = [{ id: "z1", source: { start: 0, end: 2 * S }, ...zoom }];
    return sanitiseProject(project, RECORDING, 10 * S)!.zooms[0]!;
  };

  it("reads the old names", () => {
    const zoom = zoomedBy({ tilt: 12, yaw: -14, depth: 0.8 });

    expect(zoom.rotateX).toBe(12);
    expect(zoom.rotateY).toBe(-14);
    expect(zoom.perspective).toBe(0.8);
  });

  it("prefers the new name when a project carries both", () => {
    // What a project written by this build and then opened by an older one and
    // written again would look like. The new name is the one being maintained.
    const zoom = zoomedBy({ tilt: 12, rotateX: 4, yaw: -14, rotateY: -2, depth: 0.8 });

    expect(zoom.rotateX).toBe(4);
    expect(zoom.rotateY).toBe(-2);
  });

  it("still clamps a value that arrives under the old name", () => {
    // The fallback feeds the same clamp, or an old file could set an angle the
    // interface cannot reach and the picture becomes foreshortening.
    expect(zoomedBy({ tilt: 400 }).rotateX).toBe(45);
    expect(zoomedBy({ depth: -3 }).perspective).toBe(0);
  });

  it("falls back to the default when neither name is there", () => {
    const zoom = zoomedBy({});

    expect(zoom.rotateX).toBe(DEFAULT_ZOOM.rotateX);
    expect(zoom.perspective).toBe(DEFAULT_ZOOM.perspective);
  });
});

describe("reading a project written before layouts", () => {
  // The version is deliberately not bumped for this — a mismatch makes
  // `sanitiseProject` start fresh, which would throw away every project on disk
  // to rename two keys. So the old names have to be understood here instead,
  // and every one of these is a look somebody had already settled on.
  const before = (layout: Record<string, unknown>) => {
    const project = JSON.parse(JSON.stringify(newProject(RECORDING, 10 * S)));
    project.defaults.layout = layout;
    return sanitiseProject(project, RECORDING, 10 * S)!;
  };

  it("reads Fill as the full-bleed arrangement", () => {
    expect(before({ screenFit: "cover" }).defaults.layout.preset).toBe("over-full");
  });

  it("reads Fit as the padded one", () => {
    expect(before({ screenFit: "contain" }).defaults.layout.preset).toBe("over-padded");
  });

  it("reads a hidden camera as the screen-only arrangement", () => {
    // Both draw the same picture, but only one of them lights the cell in the
    // picker that matches what is on screen.
    expect(before({ screenFit: "contain", cameraVisible: false }).defaults.layout.preset).toBe(
      "screen-padded",
    );
    expect(before({ screenFit: "cover", cameraVisible: false }).defaults.layout.preset).toBe(
      "screen-full",
    );
  });

  it("gives the bubble the size it had, and the width its shape implied", () => {
    const square = before({ cameraSize: 0.42, cameraShape: "squircle" }).defaults.layout;
    expect(square.cameraHeight).toBe(0.42);
    expect(square.cameraWidth).toBe(0.42);

    const wide = before({ cameraSize: 0.42, cameraShape: "wide" }).defaults.layout;
    expect(wide.cameraHeight).toBe(0.42);
    expect(wide.cameraWidth).toBeCloseTo((0.42 * 16) / 9);
  });

  it("leaves the old keys behind rather than carrying them along", () => {
    const layout = before({ screenFit: "cover", cameraSize: 0.42 }).defaults.layout;

    expect(layout).not.toHaveProperty("screenFit");
    expect(layout).not.toHaveProperty("cameraSize");
  });

  it("carries a slice's own choice across, and nothing else with it", () => {
    const project = JSON.parse(JSON.stringify(newProject(RECORDING, 10 * S)));
    project.tracks[0].slices[0].overrides = {
      layout: { screenFit: "cover", cameraSize: 0.5 },
      audio: { micMuted: true },
    };

    const { overrides } = sanitiseProject(project, RECORDING, 10 * S)!.tracks[0]!.slices[0]!;

    // Still overridden, so resetting one of them is still a thing this slice
    // can do — a migration that dropped them would quietly move the clip back
    // to whatever the project defaults happen to say.
    expect([...overriddenKeys(overrides, "layout")].sort()).toEqual([
      "cameraHeight",
      "cameraWidth",
      "preset",
    ]);
    expect(overrides.layout!.preset).toBe("over-full");
    expect(overrides.audio).toEqual({ micMuted: true });
  });

  it("does not invent an override for a slice that had none", () => {
    const project = JSON.parse(JSON.stringify(newProject(RECORDING, 10 * S)));
    project.tracks[0].slices[0].overrides = { layout: {} };

    const { overrides } = sanitiseProject(project, RECORDING, 10 * S)!.tracks[0]!.slices[0]!;

    expect(overrides.layout).toBeUndefined();
  });
});

describe("sanitising texts", () => {
  const stored = () =>
    JSON.parse(JSON.stringify(newProject(RECORDING, 10 * S))) as Record<string, unknown>;

  const text = (id: string, at: number, end: number): TextSlice => ({
    id,
    at,
    length: end - at,
    templateId: "title",
    fields: [{ role: "heading", text: id, style: { ...DEFAULT_TEXT_STYLE } }],
    x: 0.5,
    y: 0.5,
    width: 0.8,
    align: "center",
    gap: 0.02,
    enter: "rise",
    exit: "fade",
    enterMs: 500,
    exitMs: 400,
  });

  const withTexts = (texts: unknown) => {
    const project = stored();
    project["texts"] = texts;
    return sanitiseProject(project, RECORDING, 10 * S)!.texts;
  };

  it("reads a project written before texts existed as having none", () => {
    const project = stored();
    delete project["texts"];
    expect(sanitiseProject(project, RECORDING, 10 * S)).toEqual(newProject(RECORDING, 10 * S));
  });

  it("reads back what it wrote", () => {
    const tracks: TextTrack[] = [
      { id: "row-0", slices: [text("a", S, 3 * S), text("b", 4 * S, 5 * S)] },
    ];
    expect(withTexts(JSON.parse(JSON.stringify(tracks)))).toEqual(tracks);
  });

  it("sorts a row by where each text is pinned", () => {
    const rows = withTexts([
      {
        id: "row-0",
        slices: [text("late", 4 * S, 6 * S), text("early", S, 3 * S), text("over", 2 * S, 5 * S)],
      },
    ]);
    // All three kept. Whether two of them overlap is a question about the
    // finished video, which is where a length is measured, and this function
    // has the recording — so it orders them and leaves the answer to the
    // reducer, which can see the edit.
    expect(rows[0]!.slices.map((entry) => entry.id)).toEqual(["early", "over", "late"]);
  });

  it("drops a second text pinned to the very same moment", () => {
    const rows = withTexts([
      { id: "row-0", slices: [text("a", 2 * S, 4 * S), text("b", 2 * S, 3 * S)] },
    ]);
    expect(rows[0]!.slices.map((entry) => entry.id)).toEqual(["a"]);
  });

  it("clamps where a text is pinned, and leaves how long it runs alone", () => {
    const rows = withTexts([
      { id: "row-0", slices: [text("past", 12 * S, 14 * S), text("long", 8 * S, 20 * S)] },
    ]);
    // The anchor is on the recording, so it cannot sit past the end of one.
    // The length is on the finished video's clock and is not the recording's
    // business: a text that outruns the end of the edit is simply cut off when
    // it is drawn, the way one that outruns a clip always was.
    expect(rows[0]!.slices.map((entry) => [entry.at, entry.length])).toEqual([
      [8 * S, 12 * S],
      [10 * S, 2 * S],
    ]);
  });

  it("drops trailing empty rows and caps the count", () => {
    const rows = Array.from({ length: MAX_TEXT_TRACKS + 3 }, (_, index) => ({
      id: `row-${index}`,
      slices: index < 2 ? [text(`t${index}`, S, 2 * S)] : [],
    }));
    expect(withTexts(rows)).toHaveLength(2);

    const full = rows.map((row, index) => ({ ...row, slices: [text(`t${index}`, S, 2 * S)] }));
    expect(withTexts(full)).toHaveLength(MAX_TEXT_TRACKS);
  });

  it("keeps an empty row that sits under one with a text", () => {
    expect(
      withTexts([
        { id: "row-0", slices: [] },
        { id: "row-1", slices: [text("a", S, 2 * S)] },
      ]),
    ).toHaveLength(2);
  });

  it("never yields an overlap, a bad range or a bad style, whatever it is fed", () => {
    // A deterministic scramble rather than a real generator: enough to cover
    // out-of-range, reversed, overlapping and non-numeric input.
    let seed = 7;
    const random = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    const junk = () => {
      const pick = random();
      if (pick < 0.2) return "no";
      if (pick < 0.4) return null;
      return (random() - 0.2) * 14 * S;
    };

    for (let round = 0; round < 200; round += 1) {
      const rows = Array.from({ length: Math.floor(random() * 8) }, (_, row) => ({
        id: row,
        slices: Array.from({ length: Math.floor(random() * 6) }, () => ({
          source: { start: junk(), end: junk() },
          fields: [
            {
              role: "heading",
              text: "x",
              style: { size: junk(), weight: junk(), tracking: junk() },
            },
          ],
          x: junk(),
          y: junk(),
        })),
      }));

      const tracks = withTexts(rows);
      expect(tracks.length).toBeLessThanOrEqual(MAX_TEXT_TRACKS);
      if (tracks.length > 0) expect(tracks[tracks.length - 1]!.slices.length).toBeGreaterThan(0);

      for (const track of tracks) {
        for (const [index, slice] of track.slices.entries()) {
          expect(slice.at).toBeGreaterThanOrEqual(0);
          expect(slice.at).toBeLessThanOrEqual(10 * S);
          expect(slice.length).toBeGreaterThan(0);
          if (index > 0) expect(slice.at).toBeGreaterThan(track.slices[index - 1]!.at);
          expect(slice.x).toBeGreaterThanOrEqual(0);
          expect(slice.x).toBeLessThanOrEqual(1);
          const style = slice.fields[0]!.style;
          expect(style.size).toBeGreaterThan(0);
          expect(style.weight % 100).toBe(0);
          expect(style.weight).toBeGreaterThanOrEqual(100);
          expect(style.weight).toBeLessThanOrEqual(900);
        }
      }
    }
  });
});

describe("a project written before the two clocks", () => {
  const S = 1_000_000_000;
  const RECORDING = "2026-08-11T12-00-00";

  const opened = (texts: unknown) => {
    const project = JSON.parse(JSON.stringify(newProject(RECORDING, 10 * S))) as Record<
      string,
      unknown
    >;
    project["texts"] = texts;
    return sanitiseProject(project, RECORDING, 10 * S)!.texts;
  };

  /** Exactly what used to be written: both ends on the recording's clock. */
  const old = (id: string, start: number, end: number) => ({
    id,
    source: { start, end },
    templateId: "title",
    fields: [{ role: "heading", text: id, style: { ...DEFAULT_TEXT_STYLE } }],
    x: 0.5,
    y: 0.5,
    width: 0.8,
    align: "centre",
    gap: 0.02,
    enter: "fade",
    exit: "fade",
    enterMs: 500,
    exitMs: 500,
  });

  it("takes the old start as where it is pinned and the old span as how long it runs", () => {
    const rows = opened([{ id: "row-0", slices: [old("a", 2 * S, 5 * S)] }]);

    expect(rows[0]!.slices[0]!.at).toBe(2 * S);
    expect(rows[0]!.slices[0]!.length).toBe(3 * S);
  });

  it("gives back the length it was authored with, not the part that survived", () => {
    // A text that spanned footage since cut away was being drawn short and
    // played wrong. Reading the old span as a length restores what whoever
    // made it asked for, which is the repair — not a change of mind about it.
    const rows = opened([{ id: "row-0", slices: [old("long", S, 9 * S)] }]);

    expect(rows[0]!.slices[0]!.length).toBe(8 * S);
  });

  it("reads a text already written on the new clocks unchanged", () => {
    const rows = opened([
      { id: "row-0", slices: [{ ...old("a", 2 * S, 5 * S), at: 7 * S, length: 2 * S }] },
    ]);

    expect(rows[0]!.slices[0]!.at).toBe(7 * S);
    expect(rows[0]!.slices[0]!.length).toBe(2 * S);
  });
});

describe("a screenshot's marks through a save and a reopen", () => {
  it("survives the round trip", () => {
    const project = {
      ...newProject("rec", 1_000_000_000),
      annotations: [
        {
          id: "mark-0",
          kind: "arrow" as const,
          points: [
            { x: 0.2, y: 0.3 },
            { x: 0.7, y: 0.8 },
          ],
          color: "#3b82f6",
          width: 0.006,
          opacity: 1,
        },
      ],
    };

    const read = sanitiseProject(JSON.parse(JSON.stringify(project)), "rec", 1_000_000_000);

    expect(read?.annotations).toEqual(project.annotations);
  });

  it("reads back empty on every project saved before marks existed", () => {
    const { annotations: _dropped, ...before } = newProject("rec", 1_000_000_000);

    // Absent, not empty — which is what every project file on disk today holds.
    // A missing list reaching the painter as `undefined` is a screenshot that
    // will not draw at all.
    const read = sanitiseProject(JSON.parse(JSON.stringify(before)), "rec", 1_000_000_000);

    expect(read?.annotations).toEqual([]);
  });
});

describe("a fresh project for a screenshot", () => {
  it("opens as the padded card whatever was captured", () => {
    // A whole-screen *recording* opens full-bleed, because the padding only
    // shrinks the thing being demonstrated. A screenshot of the same display
    // does not: the card is the reason to open it in an editor at all.
    const project = newProject(RECORDING, S, { fullScreen: true, still: true, window: null });

    expect(project.defaults.layout.preset).toBe("screen-padded");
    expect(project.defaults.background.padding).toBeGreaterThan(0);
    expect(project.defaults.background.cornerRadius).toBeGreaterThan(0);
  });

  it("leaves a recording of the same display full-bleed", () => {
    const project = newProject(RECORDING, S, { fullScreen: true, still: false, window: null });

    expect(project.defaults.layout.preset).toBe("over-full");
    expect(project.defaults.background.padding).toBe(0);
  });

  it("is the card for a window shot too, with no room left for the camera", () => {
    // `screen-padded` owns the whole frame, so there is no arrangement in which
    // a still has a camera — which is why the Layout picker is not offered.
    const project = newProject(RECORDING, S, {
      fullScreen: false,
      still: true,
      window: { width: 1400, height: 900, cornerRadius: 24 },
    });

    expect(project.defaults.layout.preset).toBe("screen-padded");
  });
});

describe("the speed the slider shows", () => {
  it("puts the speeds anybody drags through across most of the travel", () => {
    // The whole reason the track is logarithmic. Laid out linearly against a
    // ceiling of 10×, 1× sits at a fourteenth of the way along and slow motion
    // is a few pixels of it — so the slider would have been ruined by raising
    // the ceiling rather than helped. Asserted as the thing somebody feels:
    // getting from half speed to double takes a third of the control.
    expect(speedSlider(1)).toBeGreaterThan(0.3);
    expect(speedSlider(1)).toBeLessThan(0.45);
    expect(speedSlider(2) - speedSlider(0.5)).toBeGreaterThan(0.3);
  });

  it("ends at the ends", () => {
    expect(speedSlider(MIN_SPEED)).toBeCloseTo(0, 10);
    expect(speedSlider(MAX_SPEED)).toBeCloseTo(1, 10);
    expect(speedLeaf(0)).toBe(MIN_SPEED);
    expect(speedLeaf(1)).toBe(MAX_SPEED);
  });

  it("round-trips, so a drag writes back what it showed", () => {
    // Two directions that disagree is a slider that walks as it is dragged.
    // Taken away from the stops, which snap on purpose — see below.
    for (const at of [0.1, 0.3, 0.62, 0.9]) {
      expect(speedSlider(speedLeaf(at))).toBeCloseTo(at, 1);
    }
  });

  it("can be dragged onto every stop, not only pressed onto one", () => {
    // A logarithmic track lands on a round number almost never, so without the
    // snap the slider could read 1.02× in the middle and 1× would be reachable
    // only by the button under it. Every stop has to be within reach of some
    // step of the control.
    const step = 0.005;
    for (const stop of SPEED_STOPS) {
      const landed = new Set<number>();
      for (let at = 0; at <= 1 + 1e-9; at += step) landed.add(speedLeaf(Math.min(at, 1)));
      expect(landed.has(stop)).toBe(true);
    }
  });

  it("never writes a speed outside what the exporter will play", () => {
    // `timeline.rs` clamps to the same two numbers, so a leaf past them is a
    // preview and an export that disagree about how long the clip is.
    for (let at = 0; at <= 1 + 1e-9; at += 0.01) {
      const speed = speedLeaf(Math.min(at, 1));
      expect(speed).toBeGreaterThanOrEqual(MIN_SPEED);
      expect(speed).toBeLessThanOrEqual(MAX_SPEED);
    }
  });
});
